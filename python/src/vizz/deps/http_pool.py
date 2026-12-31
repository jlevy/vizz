"""Per-host rate-limited HTTPS client pool with keep-alive connections and retry backoff."""

from __future__ import annotations

import concurrent.futures
import contextlib
import email.utils
import http.client
import ipaddress
import json
import random
import re
import socket
import ssl
import threading
import time
import urllib.parse
import zlib
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from types import TracebackType
from typing import Any, Protocol, TypeVar

from vizz._assets import __version__

T = TypeVar("T")
R = TypeVar("R")

DEFAULT_USER_AGENT = f"vizz/{__version__} (+https://github.com/jlevy/vizz)"
DEFAULT_MAX_WIRE_BYTES = 32 * 1024 * 1024
DEFAULT_MAX_DECODED_BYTES = 32 * 1024 * 1024
RETRYABLE_STATUS_CODES: frozenset[int] = frozenset({429, 502, 503, 504})
REDIRECT_STATUS_CODES: frozenset[int] = frozenset({301, 302, 303, 307, 308})
_RECONNECT_ERRORS: tuple[type[BaseException], ...] = (
    http.client.RemoteDisconnected,
    http.client.BadStatusLine,
    http.client.CannotSendRequest,
    ConnectionResetError,
    BrokenPipeError,
)


@dataclass(frozen=True, slots=True)
class HostRateConfig:
    """Rate limit, concurrency cap, and default batch size for one remote host."""

    rate: float
    burst: float
    max_concurrency: int
    batch_size: int = 1


DEFAULT_HOST_CONFIGS: dict[str, HostRateConfig] = {
    "api.deps.dev": HostRateConfig(rate=10.0, burst=20.0, max_concurrency=8, batch_size=500),
    "api.osv.dev": HostRateConfig(rate=10.0, burst=15.0, max_concurrency=6, batch_size=500),
    "index.crates.io": HostRateConfig(rate=15.0, burst=30.0, max_concurrency=12, batch_size=1),
    "crates.io": HostRateConfig(rate=1.0, burst=1.0, max_concurrency=1, batch_size=1),
    "pypi.org": HostRateConfig(rate=10.0, burst=20.0, max_concurrency=10, batch_size=1),
    "files.pythonhosted.org": HostRateConfig(
        rate=15.0, burst=30.0, max_concurrency=12, batch_size=1
    ),
    "registry.npmjs.org": HostRateConfig(rate=10.0, burst=20.0, max_concurrency=10, batch_size=1),
    "reservoir.lean-lang.org": HostRateConfig(
        rate=10.0, burst=20.0, max_concurrency=8, batch_size=1
    ),
    "raw.githubusercontent.com": HostRateConfig(
        rate=15.0, burst=30.0, max_concurrency=10, batch_size=1
    ),
    "api.github.com": HostRateConfig(rate=2.0, burst=5.0, max_concurrency=2, batch_size=1),
}

DEFAULT_FALLBACK_HOST_CONFIG = HostRateConfig(rate=5.0, burst=10.0, max_concurrency=4, batch_size=1)


class TokenBucket:
    """Thread-safe token bucket that never sleeps while holding its internal lock."""

    def __init__(
        self,
        rate: float,
        burst: float,
        *,
        clock_fn: Callable[[], float] = time.monotonic,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        if rate <= 0.0:
            raise ValueError(f"TokenBucket rate must be positive, got {rate}")
        if burst < 1.0:
            raise ValueError(f"TokenBucket burst must be >= 1.0, got {burst}")
        self._rate = float(rate)
        self._capacity = float(burst)
        self._tokens = float(burst)
        self._clock_fn = clock_fn
        self._sleep_fn = sleep_fn
        self._updated = float(clock_fn())
        self._lock = threading.Lock()

    def acquire(self, cost: float = 1.0) -> float:
        """Consume ``cost`` tokens, sleeping outside the lock if needed.

        Returns the total seconds slept waiting for tokens.
        """
        if cost <= 0.0:
            return 0.0
        if cost > self._capacity:
            raise ValueError(f"Requested cost {cost} exceeds bucket burst {self._capacity}")

        total_wait = 0.0
        while True:
            with self._lock:
                now = float(self._clock_fn())
                elapsed = max(0.0, now - self._updated)
                self._tokens = min(self._capacity, self._tokens + elapsed * self._rate)
                self._updated = now
                if self._tokens + 1e-12 >= cost:
                    self._tokens = max(0.0, self._tokens - cost)
                    return total_wait
                wait_seconds = (cost - self._tokens) / self._rate
            self._sleep_fn(wait_seconds)
            total_wait += wait_seconds


@dataclass(frozen=True, slots=True)
class HttpResponse:
    """Normalized HTTP response returned by a :class:`Transport`."""

    status: int
    headers: dict[str, str]
    body: bytes
    wire_bytes: int


class Transport(Protocol):
    """Low-level HTTP transport seam for keep-alive connections and offline test mocks."""

    def request(
        self,
        method: str,
        url: str,
        *,
        headers: Mapping[str, str],
        body: bytes | None,
        timeout: float,
    ) -> HttpResponse: ...


def parse_retry_after(header_value: str | None, *, now: datetime | None = None) -> float | None:
    """Parse an HTTP ``Retry-After`` header (delay-seconds or RFC 9110 HTTP-date)."""
    if not header_value:
        return None
    raw = header_value.strip()
    if not raw:
        return None
    try:
        return max(0.0, float(raw))
    except ValueError:
        pass
    try:
        target = email.utils.parsedate_to_datetime(raw)
    except (TypeError, ValueError):
        return None
    if target.tzinfo is None:
        target = target.replace(tzinfo=UTC)
    ref_now = now if now is not None else datetime.now(UTC)
    if ref_now.tzinfo is None:
        ref_now = ref_now.replace(tzinfo=UTC)
    return max(0.0, (target.astimezone(UTC) - ref_now.astimezone(UTC)).total_seconds())


class _ThreadConnections(threading.local):
    """Thread-local mapping of ``(scheme, host, port)`` to persistent connections."""

    conns: dict[tuple[str, str, int], http.client.HTTPConnection]

    def __init__(self) -> None:
        self.conns = {}


def _decompress_gzip_bounded(raw: bytes, *, max_decoded_bytes: int) -> bytes:
    """Incrementally decompress a gzip body while enforcing a hard decoded byte ceiling."""
    decompressor = zlib.decompressobj(16 + zlib.MAX_WBITS)
    chunks: list[bytes] = []
    total = 0
    view = memoryview(raw)
    offset = 0
    step = 65536
    while offset < len(view):
        piece = view[offset : offset + step]
        offset += step
        remaining = max_decoded_bytes - total
        out = decompressor.decompress(piece, remaining + 1)
        total += len(out)
        if total > max_decoded_bytes:
            raise ValueError(
                f"Gzip HTTP response exceeded max decoded limit ({max_decoded_bytes} bytes)"
            )
        if out:
            chunks.append(out)
        while decompressor.unconsumed_tail:
            remaining = max_decoded_bytes - total
            if remaining <= 0:
                raise ValueError(
                    f"Gzip HTTP response exceeded max decoded limit ({max_decoded_bytes} bytes)"
                )
            out = decompressor.decompress(decompressor.unconsumed_tail, remaining + 1)
            total += len(out)
            if total > max_decoded_bytes:
                raise ValueError(
                    f"Gzip HTTP response exceeded max decoded limit ({max_decoded_bytes} bytes)"
                )
            if out:
                chunks.append(out)
    tail = decompressor.flush()
    total += len(tail)
    if total > max_decoded_bytes:
        raise ValueError(
            f"Gzip HTTP response exceeded max decoded limit ({max_decoded_bytes} bytes)"
        )
    if tail:
        chunks.append(tail)
    return b"".join(chunks)


class KeepAliveHttpsTransport:
    """Stdlib ``http.client`` transport with thread-local persistent connections and bounded gzip."""

    def __init__(
        self,
        *,
        ssl_context: ssl.SSLContext | None = None,
        max_wire_bytes: int = DEFAULT_MAX_WIRE_BYTES,
        max_decoded_bytes: int = DEFAULT_MAX_DECODED_BYTES,
    ) -> None:
        self._ssl_ctx = ssl_context if ssl_context is not None else ssl.create_default_context()
        self._max_wire_bytes = max(1, int(max_wire_bytes))
        self._max_decoded_bytes = max(1, int(max_decoded_bytes))
        self._local = _ThreadConnections()
        self._all_conns: list[http.client.HTTPConnection] = []
        self._conns_lock = threading.Lock()

    def _get_conn(
        self,
        scheme: str,
        host: str,
        port: int,
        timeout: float,
    ) -> tuple[http.client.HTTPConnection, bool]:
        conns = self._local.conns
        key = (scheme, host, port)
        existing = conns.get(key)
        if existing is not None:
            existing.timeout = timeout
            return existing, True
        if scheme == "https":
            conn: http.client.HTTPConnection = http.client.HTTPSConnection(
                host, port, timeout=timeout, context=self._ssl_ctx
            )
        elif scheme == "http":
            conn = http.client.HTTPConnection(host, port, timeout=timeout)
        else:
            raise ValueError(f"Unsupported URL scheme: {scheme!r}")
        conns[key] = conn
        with self._conns_lock:
            self._all_conns.append(conn)
        return conn, False

    def _drop_conn(self, scheme: str, host: str, port: int) -> None:
        conn = self._local.conns.pop((scheme, host, port), None)
        if conn is not None:
            with self._conns_lock, contextlib.suppress(ValueError):
                self._all_conns.remove(conn)
            with contextlib.suppress(OSError):
                conn.close()

    def request(
        self,
        method: str,
        url: str,
        *,
        headers: Mapping[str, str],
        body: bytes | None,
        timeout: float,
    ) -> HttpResponse:
        parsed = urllib.parse.urlsplit(url)
        scheme = parsed.scheme.lower()
        host = parsed.hostname
        if not host:
            raise ValueError(f"URL is missing hostname: {url!r}")
        port = parsed.port or (443 if scheme == "https" else 80)
        path = parsed.path or "/"
        if parsed.query:
            path = f"{path}?{parsed.query}"

        req_headers = dict(headers)
        lower_keys = {k.lower() for k in req_headers}
        if "accept-encoding" not in lower_keys:
            req_headers["Accept-Encoding"] = "gzip"
        if "connection" not in lower_keys:
            req_headers["Connection"] = "keep-alive"

        for attempt in range(2):
            conn, reused = self._get_conn(scheme, host, port, timeout)
            try:
                conn.request(method, path, body=body, headers=req_headers)
                resp = conn.getresponse()
                raw_wire = resp.read(self._max_wire_bytes + 1)
                if len(raw_wire) > self._max_wire_bytes:
                    self._drop_conn(scheme, host, port)
                    raise ValueError(
                        f"HTTP response body exceeded max wire limit ({self._max_wire_bytes} bytes)"
                    )
                status = resp.status
                resp_headers = {k.lower(): v for k, v in resp.getheaders()}
                if resp_headers.get("connection", "").lower() == "close":
                    self._drop_conn(scheme, host, port)
            except _RECONNECT_ERRORS:
                self._drop_conn(scheme, host, port)
                if reused and attempt == 0:
                    continue
                raise
            except BaseException:
                self._drop_conn(scheme, host, port)
                raise

            decoded = raw_wire
            if resp_headers.get("content-encoding", "").lower() == "gzip" and raw_wire:
                try:
                    decoded = _decompress_gzip_bounded(
                        raw_wire, max_decoded_bytes=self._max_decoded_bytes
                    )
                except zlib.error:
                    decoded = raw_wire
            elif len(decoded) > self._max_decoded_bytes:
                raise ValueError(
                    f"HTTP response body exceeded max decoded limit ({self._max_decoded_bytes} bytes)"
                )

            return HttpResponse(
                status=status,
                headers=resp_headers,
                body=decoded,
                wire_bytes=len(raw_wire),
            )

        raise http.client.RemoteDisconnected("Persistent connection retry exhausted")

    def close(self) -> None:
        """Close all tracked persistent connections across worker threads."""
        with self._conns_lock:
            for conn in self._all_conns:
                with contextlib.suppress(OSError):
                    conn.close()
            self._all_conns.clear()
        self._local.conns.clear()


class HttpTelemetry:
    """Thread-safe telemetry counters for :class:`RateLimitedHttpPool`."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.requests: int = 0
        self.retries: int = 0
        self.status_304: int = 0
        self.wire_rx_bytes: int = 0
        self.decoded_rx_bytes: int = 0
        self.errors: int = 0
        self._requests_by_host: dict[str, int] = {}

    def record_response(
        self,
        host: str,
        status: int,
        wire_rx_bytes: int,
        decoded_rx_bytes: int,
    ) -> None:
        with self._lock:
            self.requests += 1
            if status == 304:
                self.status_304 += 1
            self.wire_rx_bytes += wire_rx_bytes
            self.decoded_rx_bytes += decoded_rx_bytes
            self._requests_by_host[host] = self._requests_by_host.get(host, 0) + 1

    def record_retry(self) -> None:
        with self._lock:
            self.retries += 1

    def record_error(self) -> None:
        with self._lock:
            self.errors += 1

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            return {
                "requests": self.requests,
                "retries": self.retries,
                "status_304": self.status_304,
                "wire_rx_bytes": self.wire_rx_bytes,
                "decoded_rx_bytes": self.decoded_rx_bytes,
                "errors": self.errors,
                "requests_by_host": dict(sorted(self._requests_by_host.items())),
            }


_SENSITIVE_REDIRECT_HEADERS = frozenset({"authorization", "cookie", "proxy-authorization"})
_REDIRECT_GET_DROP_HEADERS = frozenset(
    {"content-type", "content-length", "content-encoding", "transfer-encoding"}
)
_NUMERIC_IPV4_LABEL_RE = re.compile(r"^(?:0[xX][0-9A-Fa-f]+|0[0-7]*|[1-9][0-9]*)$")


def _is_non_public_ip(
    addr: ipaddress.IPv4Address | ipaddress.IPv6Address,
) -> bool:
    if (
        isinstance(addr, ipaddress.IPv6Address)
        and addr.ipv4_mapped is not None
        and not addr.ipv4_mapped.is_global
    ):
        return True
    return not addr.is_global


def _is_noncanonical_numeric_ip(host: str) -> bool:
    """Return True for legacy ``inet_aton`` numeric IPv4 forms (``127.1``, ``0x7f000001``, octal)."""
    parts = host.split(".")
    if not (1 <= len(parts) <= 4):
        return False
    return all(bool(_NUMERIC_IPV4_LABEL_RE.match(p)) for p in parts)


def is_non_public_host(host: str) -> bool:
    """Return True if ``host`` is localhost, a non-public/non-canonical IP, or resolves to one."""
    cleaned = host.strip().strip("[]").rstrip(".")
    if not cleaned:
        return True
    lower = cleaned.lower()
    if lower in ("localhost", "localhost.localdomain") or lower.endswith(".localhost"):
        return True
    ip_candidate = cleaned.split("%", 1)[0]
    try:
        addr = ipaddress.ip_address(ip_candidate)
    except ValueError:
        pass
    else:
        return _is_non_public_ip(addr)

    if _is_noncanonical_numeric_ip(cleaned):
        return True

    try:
        infos = socket.getaddrinfo(cleaned, None, type=socket.SOCK_STREAM)
    except (socket.gaierror, OSError):
        return False
    for info in infos:
        sockaddr = info[4]
        if not sockaddr:
            continue
        ip_str = str(sockaddr[0]).split("%", 1)[0]
        try:
            resolved_addr = ipaddress.ip_address(ip_str)
        except ValueError:
            continue
        if _is_non_public_ip(resolved_addr):
            return True
    return False


def _strip_redirect_get_headers(headers: Mapping[str, str] | None) -> dict[str, str]:
    if not headers:
        return {}
    return {k: v for k, v in headers.items() if k.lower() not in _REDIRECT_GET_DROP_HEADERS}


def _url_origin(parsed: urllib.parse.SplitResult) -> tuple[str, str, int]:
    scheme = parsed.scheme.lower()
    host = (parsed.hostname or "").lower()
    port = parsed.port or (443 if scheme == "https" else 80)
    return (scheme, host, port)


def _strip_sensitive_headers(headers: Mapping[str, str] | None) -> dict[str, str]:
    if not headers:
        return {}
    return {k: v for k, v in headers.items() if k.lower() not in _SENSITIVE_REDIRECT_HEADERS}


class RateLimitedHttpPool:
    """Per-host token-bucket & semaphore HTTP pool with retry backoff and worker mapping."""

    def __init__(
        self,
        *,
        transport: Transport | None = None,
        host_configs: Mapping[str, HostRateConfig] | None = None,
        timeout: float = 15.0,
        max_retries: int = 3,
        max_redirects: int = 3,
        max_backoff_seconds: float = 30.0,
        user_agent: str = DEFAULT_USER_AGENT,
        clock_fn: Callable[[], float] = time.monotonic,
        sleep_fn: Callable[[float], None] = time.sleep,
        rand_fn: Callable[[float, float], float] = random.uniform,
        wall_clock_fn: Callable[[], datetime] | None = None,
    ) -> None:
        self._transport: Transport = (
            transport if transport is not None else KeepAliveHttpsTransport()
        )
        merged_configs = dict(DEFAULT_HOST_CONFIGS)
        if host_configs:
            merged_configs.update(host_configs)
        self._host_configs = merged_configs
        self._timeout = float(timeout)
        self._max_retries = max(0, int(max_retries))
        self._max_redirects = max(0, int(max_redirects))
        self._max_backoff_seconds = max(0.0, float(max_backoff_seconds))
        self._user_agent = user_agent
        self._clock_fn = clock_fn
        self._sleep_fn = sleep_fn
        self._rand_fn = rand_fn
        self._wall_clock_fn = wall_clock_fn
        self._buckets: dict[str, TokenBucket] = {}
        self._semaphores: dict[str, threading.Semaphore] = {}
        self._controls_lock = threading.Lock()
        self.telemetry = HttpTelemetry()

    def host_config(self, host: str) -> HostRateConfig:
        """Return the effective :class:`HostRateConfig` for ``host``."""
        return self._host_configs.get(host.lower(), DEFAULT_FALLBACK_HOST_CONFIG)

    def _host_controls(self, host: str) -> tuple[TokenBucket, threading.Semaphore]:
        key = host.lower()
        with self._controls_lock:
            bucket = self._buckets.get(key)
            sem = self._semaphores.get(key)
            if bucket is None or sem is None:
                cfg = self.host_config(key)
                bucket = TokenBucket(
                    cfg.rate,
                    cfg.burst,
                    clock_fn=self._clock_fn,
                    sleep_fn=self._sleep_fn,
                )
                sem = threading.Semaphore(max(1, cfg.max_concurrency))
                self._buckets[key] = bucket
                self._semaphores[key] = sem
            return bucket, sem

    def _build_headers(self, caller_headers: Mapping[str, str] | None) -> dict[str, str]:
        merged: dict[str, str] = {
            "User-Agent": self._user_agent,
            "Accept-Encoding": "gzip",
        }
        if not caller_headers:
            return merged
        existing_lower = {k.lower(): k for k in merged}
        for key, value in caller_headers.items():
            lower = key.lower()
            if lower in existing_lower:
                del merged[existing_lower[lower]]
            merged[key] = value
            existing_lower[lower] = key
        return merged

    def _compute_backoff(self, attempt: int, retry_after_header: str | None) -> float:
        now = self._wall_clock_fn() if self._wall_clock_fn is not None else None
        parsed_ra = parse_retry_after(retry_after_header, now=now)
        if parsed_ra is not None:
            return min(self._max_backoff_seconds, parsed_ra)
        cap = min(self._max_backoff_seconds, 0.5 * (2**attempt))
        return max(0.0, float(self._rand_fn(0.0, cap)))

    def request(
        self,
        method: str,
        url: str,
        *,
        headers: Mapping[str, str] | None = None,
        body: bytes | None = None,
        timeout: float | None = None,
    ) -> HttpResponse:
        """Execute an HTTP request honoring per-host rate limits, redirects, and retries."""
        current_method = method.upper()
        current_url = url
        current_body = body
        current_headers: Mapping[str, str] | None = headers
        effective_timeout = self._timeout if timeout is None else float(timeout)

        for _redirect_step in range(self._max_redirects + 1):
            parsed = urllib.parse.urlsplit(current_url)
            host = parsed.hostname
            if not host:
                raise ValueError(f"URL is missing hostname: {current_url!r}")
            bucket, sem = self._host_controls(host)
            req_headers = self._build_headers(current_headers)

            redirected = False
            for attempt in range(self._max_retries + 1):
                bucket.acquire()
                try:
                    with sem:
                        raw_resp = self._transport.request(
                            current_method,
                            current_url,
                            headers=req_headers,
                            body=current_body,
                            timeout=effective_timeout,
                        )
                except (OSError, TimeoutError, http.client.HTTPException):
                    if attempt < self._max_retries:
                        self.telemetry.record_retry()
                        delay = self._compute_backoff(attempt, None)
                        if delay > 0.0:
                            self._sleep_fn(delay)
                        continue
                    self.telemetry.record_error()
                    raise

                norm_headers = {k.lower(): v for k, v in raw_resp.headers.items()}
                resp = HttpResponse(
                    status=raw_resp.status,
                    headers=norm_headers,
                    body=raw_resp.body,
                    wire_bytes=raw_resp.wire_bytes,
                )
                self.telemetry.record_response(host, resp.status, resp.wire_bytes, len(resp.body))

                if resp.status in REDIRECT_STATUS_CODES and "location" in norm_headers:
                    next_url = urllib.parse.urljoin(current_url, norm_headers["location"])
                    next_parsed = urllib.parse.urlsplit(next_url)
                    next_scheme = next_parsed.scheme.lower()
                    next_host = next_parsed.hostname or ""
                    if next_scheme not in ("http", "https") or not next_host:
                        self.telemetry.record_error()
                        raise ValueError(f"Refusing redirect to unsupported URL: {next_url!r}")
                    if parsed.scheme.lower() == "https" and next_scheme != "https":
                        self.telemetry.record_error()
                        raise ValueError(
                            f"Refusing HTTPS-to-{next_scheme.upper()} redirect: {next_url!r}"
                        )
                    host_norm = host.strip().strip("[]").rstrip(".").lower()
                    next_host_norm = next_host.strip().strip("[]").rstrip(".").lower()
                    if next_host_norm != host_norm and is_non_public_host(next_host):
                        self.telemetry.record_error()
                        raise ValueError(
                            f"Refusing redirect to non-public host {next_host!r}: {next_url!r}"
                        )
                    if _url_origin(parsed) != _url_origin(next_parsed):
                        current_headers = _strip_sensitive_headers(current_headers)
                    if (
                        resp.status == 303
                        or (resp.status in (301, 302) and current_method == "POST")
                    ) and current_method not in ("GET", "HEAD"):
                        current_method = "GET"
                        current_body = None
                        current_headers = _strip_redirect_get_headers(current_headers)
                    current_url = next_url
                    redirected = True
                    break

                if resp.status in RETRYABLE_STATUS_CODES and attempt < self._max_retries:
                    self.telemetry.record_retry()
                    delay = self._compute_backoff(attempt, norm_headers.get("retry-after"))
                    if delay > 0.0:
                        self._sleep_fn(delay)
                    continue

                if resp.status in RETRYABLE_STATUS_CODES or resp.status >= 500:
                    self.telemetry.record_error()
                return resp

            if not redirected:
                break

        self.telemetry.record_error()
        raise RuntimeError(f"Too many redirects ({self._max_redirects}) for {url}")

    def get_json(
        self,
        url: str,
        *,
        headers: Mapping[str, str] | None = None,
        timeout: float | None = None,
    ) -> tuple[int, dict[str, str], Any]:
        """Issue a ``GET`` request and decode JSON when status is 200 and body is non-empty."""
        resp = self.request("GET", url, headers=headers, timeout=timeout)
        if resp.status == 200 and resp.body:
            return resp.status, resp.headers, json.loads(resp.body.decode("utf-8"))
        return resp.status, resp.headers, None

    def post_json(
        self,
        url: str,
        payload: Any,
        *,
        headers: Mapping[str, str] | None = None,
        timeout: float | None = None,
    ) -> tuple[int, dict[str, str], Any]:
        """Issue a ``POST`` request with a JSON body and decode JSON on status 200."""
        req_headers = {"Content-Type": "application/json"}
        if headers:
            req_headers.update(headers)
        encoded = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        resp = self.request("POST", url, headers=req_headers, body=encoded, timeout=timeout)
        if resp.status == 200 and resp.body:
            return resp.status, resp.headers, json.loads(resp.body.decode("utf-8"))
        return resp.status, resp.headers, None

    def map_tasks(
        self,
        fn: Callable[[T], R],
        items: Iterable[T],
        *,
        max_workers: int = 8,
    ) -> list[R]:
        """Execute ``fn`` across ``items`` using a bounded thread pool, preserving order."""
        item_list = list(items)
        if not item_list:
            return []
        if len(item_list) == 1 or max_workers <= 1:
            return [fn(item) for item in item_list]
        workers = max(1, min(int(max_workers), len(item_list)))
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as executor:
            return list(executor.map(fn, item_list))

    def close(self) -> None:
        """Close the underlying transport if it supports cleanup."""
        close_fn = getattr(self._transport, "close", None)
        if callable(close_fn):
            close_fn()

    def __enter__(self) -> RateLimitedHttpPool:
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        self.close()


__all__ = [
    "DEFAULT_FALLBACK_HOST_CONFIG",
    "DEFAULT_HOST_CONFIGS",
    "DEFAULT_MAX_DECODED_BYTES",
    "DEFAULT_MAX_WIRE_BYTES",
    "DEFAULT_USER_AGENT",
    "REDIRECT_STATUS_CODES",
    "RETRYABLE_STATUS_CODES",
    "HostRateConfig",
    "HttpResponse",
    "HttpTelemetry",
    "KeepAliveHttpsTransport",
    "RateLimitedHttpPool",
    "TokenBucket",
    "Transport",
    "is_non_public_host",
    "parse_retry_after",
]
