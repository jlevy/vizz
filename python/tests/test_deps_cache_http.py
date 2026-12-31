"""Offline unit tests for dependency cache, HTTP pool, Tier-1 enrichment, and SBOM export."""

from __future__ import annotations

import concurrent.futures
import gzip
import http.server
import json
import os
import re
import socket
import threading
import urllib.parse
from collections.abc import Callable, Mapping
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

from vizz._assets import __version__
from vizz.deps.cache import (
    CACHEDIR_TAG_CONTENT,
    DEFAULT_NAMESPACES,
    DepsCache,
    default_cache_dir,
)
from vizz.deps.enrich import (
    EnrichStats,
    enrich_graph_tier1,
    parse_cvss_score,
)
from vizz.deps.export import export_cyclonedx, export_spdx
from vizz.deps.http_pool import (
    DEFAULT_HOST_CONFIGS,
    HostRateConfig,
    HttpResponse,
    KeepAliveHttpsTransport,
    RateLimitedHttpPool,
    TokenBucket,
    is_non_public_host,
    parse_retry_after,
)
from vizz.deps.models import (
    Advisory,
    DepEdge,
    DepNode,
    DepsGraph,
    DepsOptions,
    Ecosystem,
    make_purl,
)


class FakeClock:
    """Deterministic monotonic/epoch clock paired with an advancing sleep function."""

    def __init__(self, start: float = 1_700_000_000.0) -> None:
        self.now = start
        self.sleeps: list[float] = []
        self._lock = threading.Lock()

    def clock(self) -> float:
        with self._lock:
            return self.now

    def sleep(self, seconds: float) -> None:
        with self._lock:
            self.sleeps.append(seconds)
            self.now += seconds

    def advance(self, seconds: float) -> None:
        with self._lock:
            self.now += seconds


HandlerFn = Callable[[str, str, Mapping[str, str], bytes | None], HttpResponse]


class FakeTransport:
    """Thread-safe programmable in-memory HTTP transport for deterministic offline tests."""

    def __init__(self, handler: HandlerFn) -> None:
        self._handler = handler
        self._lock = threading.Lock()
        self.calls: list[dict[str, Any]] = []
        self.closed = False

    def request(
        self,
        method: str,
        url: str,
        *,
        headers: Mapping[str, str],
        body: bytes | None,
        timeout: float,
    ) -> HttpResponse:
        with self._lock:
            self.calls.append(
                {
                    "method": method,
                    "url": url,
                    "headers": dict(headers),
                    "body": body,
                    "timeout": timeout,
                }
            )
        return self._handler(method, url, headers, body)

    def close(self) -> None:
        self.closed = True


def _json_response(
    payload: Any,
    *,
    status: int = 200,
    headers: dict[str, str] | None = None,
) -> HttpResponse:
    raw = json.dumps(payload).encode("utf-8")
    merged = {"Content-Type": "application/json"}
    if headers:
        merged.update(headers)
    return HttpResponse(status=status, headers=merged, body=raw, wire_bytes=len(raw))


def _make_node(
    ecosystem: Ecosystem,
    name: str,
    version: str,
    *,
    is_root: bool = False,
    is_workspace: bool = False,
    source_kind: str = "registry",
) -> DepNode:
    return DepNode(
        purl=make_purl(ecosystem, name, version),
        ecosystem=ecosystem,
        name=name,
        version=version,
        is_root=is_root,
        is_workspace=is_workspace,
        source_kind=source_kind,
    )


def _make_pool(
    transport: FakeTransport,
    *,
    clock: FakeClock | None = None,
    wall_clock: Callable[[], datetime] | None = None,
    max_retries: int = 3,
    host_configs: dict[str, HostRateConfig] | None = None,
) -> RateLimitedHttpPool:
    fake_clock = clock if clock is not None else FakeClock(start=0.0)
    return RateLimitedHttpPool(
        transport=transport,
        host_configs=host_configs,
        max_retries=max_retries,
        clock_fn=fake_clock.clock,
        sleep_fn=fake_clock.sleep,
        rand_fn=lambda lo, hi: (lo + hi) / 2.0,
        wall_clock_fn=wall_clock,
    )


# ── DepsCache Tests ───────────────────────────────────────────────────────────


def test_default_cache_dir_resolution(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    override = tmp_path / "explicit-cache"
    monkeypatch.setenv("VIZZ_DEPS_CACHE_DIR", str(tmp_path / "env-cache"))
    monkeypatch.setenv("XDG_CACHE_HOME", str(tmp_path / "xdg-cache"))

    assert default_cache_dir(override) == override
    assert default_cache_dir() == tmp_path / "env-cache"

    monkeypatch.delenv("VIZZ_DEPS_CACHE_DIR", raising=False)
    assert default_cache_dir() == tmp_path / "xdg-cache" / "vizz" / "deps"

    monkeypatch.delenv("XDG_CACHE_HOME", raising=False)
    assert default_cache_dir() == Path.home() / ".cache" / "vizz" / "deps"


def test_cache_init_creates_cachedir_tag_and_namespaces(tmp_path: Path) -> None:
    """A14 & PR #54 A5: lazy initialization creates directories/CACHEDIR.TAG only on write."""
    cache = DepsCache(tmp_path / "deps-cache")
    tag_file = cache.root / "CACHEDIR.TAG"
    assert not cache.root.exists()
    assert not tag_file.exists()
    assert cache.get("versions", "missing@1.0.0", ecosystem="cargo") is None
    assert cache.status()["totalFiles"] == 0
    assert cache.prune(3600.0) == {"removedFiles": 0, "removedBytes": 0}
    assert cache.clear() == {"removedFiles": 0, "removedBytes": 0}
    assert not cache.root.exists()

    # First write initializes namespaces and CACHEDIR.TAG
    cache.put("versions", "serde@1.0.0", {"ok": True}, ecosystem="cargo")
    assert tag_file.is_file()
    assert tag_file.read_text(encoding="utf-8") == CACHEDIR_TAG_CONTENT
    for ns in DEFAULT_NAMESPACES:
        assert (cache.v1_dir / ns).is_dir()


def test_cache_readonly_root_and_o_excl_temp_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A14, PR #54 A5, and B7: read-only offline cache works without writes; atomic temp uses O_EXCL."""
    ro_dir = tmp_path / "ro-cache"
    ro_dir.mkdir()
    os.chmod(ro_dir, 0o555)
    try:
        cache_ro = DepsCache(ro_dir)
        assert cache_ro.status()["totalFiles"] == 0
        node = _make_node("cargo", "serde", "1.0.210")
        graph = DepsGraph(generated_at="2026-06-01T00:00:00Z", nodes={node.purl: node})
        stats = enrich_graph_tier1(
            graph, cache=cache_ro, pool=None, options=DepsOptions(offline=True)
        )
        assert stats.http_calls == 0
        assert not (ro_dir / "CACHEDIR.TAG").exists()
    finally:
        os.chmod(ro_dir, 0o755)

    # Verify O_EXCL ("xb") refuses to follow a pre-planted temp symlink and retries with fresh token
    cache = DepsCache(tmp_path / "excl-cache")
    target_path = cache.entry_path("projects", "github.com/org/excl")
    target_path.parent.mkdir(parents=True, exist_ok=True)
    outside_victim = tmp_path / "victim.txt"
    outside_victim.write_text("UNTOUCHED", encoding="utf-8")
    planted_tmp = (
        target_path.parent
        / f".{target_path.name}.tmp.{os.getpid()}.{threading.get_ident()}.deadbeef0001"
    )
    planted_tmp.symlink_to(outside_victim)

    tokens = iter(["deadbeef0001", "cafebabe0002"])

    def _next_token(_n: int) -> str:
        return next(tokens)

    monkeypatch.setattr("vizz.deps.cache.secrets.token_hex", _next_token)
    cache.put("projects", "github.com/org/excl", {"safe": True})
    assert outside_victim.read_text(encoding="utf-8") == "UNTOUCHED"
    entry = cache.get("projects", "github.com/org/excl")
    assert entry is not None and entry.data == {"safe": True}


def test_cache_path_safe_and_case_collision_safe_keys(tmp_path: Path) -> None:
    cache = DepsCache(tmp_path / "cache")

    scoped_path = cache.put(
        "versions",
        "@scope/pkg@1.2.3",
        {"scoped": True},
        ecosystem="npm",
    )
    assert scoped_path.parent.parent == cache.v1_dir / "versions" / "npm"
    assert len(scoped_path.parent.name) == 2
    assert "@" not in scoped_path.name
    assert "/" not in scoped_path.name

    upper_path = cache.put("versions", "Foo@1.0.0", {"case": "upper"}, ecosystem="pypi")
    lower_path = cache.put("versions", "foo@1.0.0", {"case": "lower"}, ecosystem="pypi")
    assert upper_path != lower_path
    assert upper_path.name.lower() != lower_path.name.lower()

    upper_entry = cache.get("versions", "Foo@1.0.0", ecosystem="pypi")
    lower_entry = cache.get("versions", "foo@1.0.0", ecosystem="pypi")
    assert upper_entry is not None and upper_entry.data == {"case": "upper"}
    assert lower_entry is not None and lower_entry.data == {"case": "lower"}

    with pytest.raises(ValueError):
        cache.entry_path("../escape", "pkg@1.0.0")
    with pytest.raises(ValueError):
        cache.entry_path("versions", "pkg@1.0.0", ecosystem="../bad")


def test_cache_atomic_writes_concurrent_and_corrupt_recovery(tmp_path: Path) -> None:
    cache = DepsCache(tmp_path / "cache")

    def writer(idx: int) -> None:
        for step in range(8):
            cache.put("projects", "github.com/org/repo", {"writer": idx, "step": step})
            entry = cache.get("projects", "github.com/org/repo")
            assert entry is not None
            assert isinstance(entry.data, dict)

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
        futures = [executor.submit(writer, i) for i in range(6)]
        for fut in futures:
            fut.result()

    # No orphaned temporary files remain.
    stray_temps = [p for p in cache.v1_dir.rglob("*") if ".tmp." in p.name]
    assert stray_temps == []

    # Truncated / corrupt JSON returns None without raising.
    corrupt_path = cache.put("projects", "github.com/org/corrupt", {"ok": True})
    corrupt_path.write_text("{truncated json", encoding="utf-8")
    assert cache.get("projects", "github.com/org/corrupt") is None

    # Wrong envelope version or mismatched key also returns None.
    corrupt_path.write_text(
        json.dumps({"v": 99, "key": "github.com/org/corrupt", "fetchedAt": 1.0, "data": {}}),
        encoding="utf-8",
    )
    assert cache.get("projects", "github.com/org/corrupt") is None

    corrupt_path.write_text(
        json.dumps({"v": 1, "key": "other-key", "fetchedAt": 1.0, "data": {}}),
        encoding="utf-8",
    )
    assert cache.get("projects", "github.com/org/corrupt") is None


def test_cache_ttl_fresh_stale_and_headers(tmp_path: Path) -> None:
    clock = FakeClock(start=10_000.0)
    cache = DepsCache(tmp_path / "cache", clock_fn=clock.clock)

    cache.put(
        "packages",
        "serde",
        {"latest": "1.0.219"},
        ecosystem="cargo",
        etag='W/"abc123"',
        last_modified="Wed, 01 Jan 2025 00:00:00 GMT",
    )

    clock.advance(50.0)
    fresh = cache.get("packages", "serde", ecosystem="cargo", ttl_seconds=60.0)
    assert fresh is not None
    assert fresh.is_fresh is True
    assert fresh.data == {"latest": "1.0.219"}
    assert fresh.etag == 'W/"abc123"'
    assert fresh.last_modified == "Wed, 01 Jan 2025 00:00:00 GMT"

    clock.advance(20.0)
    assert cache.get("packages", "serde", ecosystem="cargo", ttl_seconds=60.0) is None

    stale = cache.get("packages", "serde", ecosystem="cargo", ttl_seconds=60.0, allow_stale=True)
    assert stale is not None
    assert stale.is_fresh is False
    assert stale.data == {"latest": "1.0.219"}


def test_cache_status_prune_and_clear(tmp_path: Path) -> None:
    clock = FakeClock(start=1_750_000_000.0)
    cache = DepsCache(tmp_path / "cache", clock_fn=clock.clock)

    old_file = cache.put("versions", "old-pkg@1.0.0", {"name": "old-pkg"}, ecosystem="cargo")
    new_file = cache.put("advisories/osv", "GHSA-1111-2222-3333", {"id": "GHSA-1111-2222-3333"})
    adv_file = cache.put("advisories", "rustix@1.1.4", {"vulns": []}, ecosystem="cargo")

    old_mtime = clock.now - 7200.0
    new_mtime = clock.now - 60.0
    os.utime(old_file, (old_mtime, old_mtime))
    os.utime(new_file, (new_mtime, new_mtime))
    os.utime(adv_file, (new_mtime, new_mtime))

    st = cache.status()
    assert st["root"] == str(cache.root)
    assert st["totalFiles"] == 3
    assert st["totalBytes"] > 0
    assert st["namespaces"]["versions"]["files"] == 1
    assert st["namespaces"]["advisories"]["files"] == 1
    assert st["namespaces"]["advisories/osv"]["files"] == 1
    assert st["oldestMtime"] == pytest.approx(old_mtime, abs=1.0)
    assert st["newestMtime"] == pytest.approx(new_mtime, abs=1.0)

    old_shard = old_file.parent
    pruned = cache.prune(older_than_seconds=3600.0)
    assert pruned["removedFiles"] == 1
    assert pruned["removedBytes"] > 0
    assert not old_file.exists()
    assert not old_shard.exists()
    assert new_file.exists()
    assert adv_file.exists()

    cleared = cache.clear()
    assert cleared["removedFiles"] == 2
    assert cleared["removedBytes"] > 0
    assert cache.status()["totalFiles"] == 0
    assert (cache.root / "CACHEDIR.TAG").read_text(encoding="utf-8") == CACHEDIR_TAG_CONTENT


# ── TokenBucket & RateLimitedHttpPool Tests ───────────────────────────────────


def test_default_host_configs_match_spec() -> None:
    expected = {
        "api.deps.dev": HostRateConfig(rate=10.0, burst=20.0, max_concurrency=8, batch_size=500),
        "api.osv.dev": HostRateConfig(rate=10.0, burst=15.0, max_concurrency=6, batch_size=500),
        "index.crates.io": HostRateConfig(rate=15.0, burst=30.0, max_concurrency=12, batch_size=1),
        "crates.io": HostRateConfig(rate=1.0, burst=1.0, max_concurrency=1, batch_size=1),
        "pypi.org": HostRateConfig(rate=10.0, burst=20.0, max_concurrency=10, batch_size=1),
        "files.pythonhosted.org": HostRateConfig(
            rate=15.0, burst=30.0, max_concurrency=12, batch_size=1
        ),
        "registry.npmjs.org": HostRateConfig(
            rate=10.0, burst=20.0, max_concurrency=10, batch_size=1
        ),
        "reservoir.lean-lang.org": HostRateConfig(
            rate=10.0, burst=20.0, max_concurrency=8, batch_size=1
        ),
        "raw.githubusercontent.com": HostRateConfig(
            rate=15.0, burst=30.0, max_concurrency=10, batch_size=1
        ),
        "api.github.com": HostRateConfig(rate=2.0, burst=5.0, max_concurrency=2, batch_size=1),
    }
    assert expected == DEFAULT_HOST_CONFIGS


def test_token_bucket_deterministic_pacing_and_thread_safety() -> None:
    clock = FakeClock(start=0.0)
    bucket = TokenBucket(rate=4.0, burst=2.0, clock_fn=clock.clock, sleep_fn=clock.sleep)

    # First two tokens come straight from burst capacity.
    assert bucket.acquire() == 0.0
    assert bucket.acquire() == 0.0
    assert clock.sleeps == []

    # Third and fourth wait exactly 0.25 s each.
    assert bucket.acquire() == pytest.approx(0.25)
    assert bucket.acquire() == pytest.approx(0.25)
    assert clock.sleeps == [pytest.approx(0.25), pytest.approx(0.25)]

    # Verify IEEE-754 non-power-of-two rate doesn't double-sleep.
    clock3 = FakeClock(start=0.0)
    bucket3 = TokenBucket(rate=3.0, burst=1.0, clock_fn=clock3.clock, sleep_fn=clock3.sleep)
    assert bucket3.acquire() == 0.0
    assert bucket3.acquire() == pytest.approx(1.0 / 3.0)
    assert len(clock3.sleeps) == 1

    with pytest.raises(ValueError):
        bucket3.acquire(cost=2.0)

    # Concurrent threads acquire without deadlock or sleeping under lock.
    conc_clock = FakeClock(start=0.0)
    conc_bucket = TokenBucket(
        rate=10.0, burst=4.0, clock_fn=conc_clock.clock, sleep_fn=conc_clock.sleep
    )

    def _acquire_once(_idx: int) -> float:
        return conc_bucket.acquire()

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as executor:
        waits = list(executor.map(_acquire_once, range(20)))
    assert len(waits) == 20
    assert sum(waits) >= 1.5


def test_parse_retry_after_seconds_and_http_date() -> None:
    now = datetime(2026, 6, 1, 12, 0, 0, tzinfo=UTC)
    assert parse_retry_after("7", now=now) == 7.0
    assert parse_retry_after("1.5", now=now) == 1.5
    assert parse_retry_after("-3", now=now) == 0.0

    future = now + timedelta(seconds=12)
    future_hdr = future.strftime("%a, %d %b %Y %H:%M:%S GMT")
    assert parse_retry_after(future_hdr, now=now) == pytest.approx(12.0)

    past = now - timedelta(seconds=30)
    past_hdr = past.strftime("%a, %d %b %Y %H:%M:%S GMT")
    assert parse_retry_after(past_hdr, now=now) == 0.0

    assert parse_retry_after("not-a-date", now=now) is None
    assert parse_retry_after("", now=now) is None
    assert parse_retry_after(None, now=now) is None


def test_http_pool_user_agent_retry_after_503_and_telemetry() -> None:
    clock = FakeClock(start=0.0)
    fixed_now = datetime(2026, 6, 1, 12, 0, 0, tzinfo=UTC)
    http_date = (fixed_now + timedelta(seconds=9)).strftime("%a, %d %b %Y %H:%M:%S GMT")

    responses = iter(
        [
            HttpResponse(status=429, headers={"Retry-After": "4"}, body=b"", wire_bytes=0),
            HttpResponse(status=429, headers={"Retry-After": http_date}, body=b"", wire_bytes=0),
            HttpResponse(status=503, headers={}, body=b"unavailable", wire_bytes=11),
            HttpResponse(
                status=200,
                headers={"X-Test": "ok", "ETag": '"v1"'},
                body=b'{"ok":true}',
                wire_bytes=6,
            ),
            HttpResponse(status=304, headers={"ETag": '"v1"'}, body=b"", wire_bytes=0),
        ]
    )

    transport = FakeTransport(lambda _m, _u, _h, _b: next(responses))
    pool = _make_pool(
        transport,
        clock=clock,
        wall_clock=lambda: fixed_now,
        max_retries=4,
    )

    status, headers, doc = pool.get_json("https://api.deps.dev/v3/test")
    assert status == 200
    assert doc == {"ok": True}
    assert headers["x-test"] == "ok"
    assert headers["etag"] == '"v1"'

    # Descriptive User-Agent header sent on every call.
    expected_ua = f"vizz/{__version__} (+https://github.com/jlevy/vizz)"
    assert all(call["headers"]["User-Agent"] == expected_ua for call in transport.calls)
    assert all(call["headers"]["Accept-Encoding"] == "gzip" for call in transport.calls)

    # Sleep schedule: 4.0s (int Retry-After), 9.0s (HTTP-date Retry-After), 1.0s (503 attempt 2).
    assert clock.sleeps == [pytest.approx(4.0), pytest.approx(9.0), pytest.approx(1.0)]

    # Follow-up 304 increments status_304 counter.
    resp_304 = pool.request(
        "GET", "https://api.deps.dev/v3/test", headers={"If-None-Match": '"v1"'}
    )
    assert resp_304.status == 304

    snap = pool.telemetry.snapshot()
    assert snap["requests"] == 5
    assert snap["retries"] == 3
    assert snap["status_304"] == 1
    assert snap["wire_rx_bytes"] == 17
    assert snap["decoded_rx_bytes"] == 22
    assert snap["errors"] == 0

    def _double(value: int) -> int:
        return value * 2

    # Verify bounded map_tasks preserves order across empty, 1-item, and multi-item inputs.
    assert pool.map_tasks(_double, []) == []
    assert pool.map_tasks(_double, [5]) == [10]
    assert pool.map_tasks(_double, [1, 2, 3, 4], max_workers=2) == [2, 4, 6, 8]
    pool.close()
    assert transport.closed is True


def test_http_pool_redirect_security_strips_auth_and_blocks_downgrade_or_ssrf(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: list[tuple[str, str, dict[str, str], bytes | None]] = []

    class _SecTransport:
        def request(
            self,
            method: str,
            url: str,
            *,
            headers: Mapping[str, str],
            body: bytes | None,
            timeout: float,
        ) -> HttpResponse:
            del timeout
            seen.append((method, url, {k.lower(): v for k, v in headers.items()}, body))
            if url == "https://api.github.com/start":
                return HttpResponse(
                    status=302,
                    headers={"location": "https://cdn.example.com/final"},
                    body=b"",
                    wire_bytes=0,
                )
            if url == "https://cdn.example.com/final":
                return HttpResponse(status=200, headers={}, body=b"ok", wire_bytes=2)
            if url == "https://api.github.com/downgrade":
                return HttpResponse(
                    status=301,
                    headers={"location": "http://api.github.com/plain"},
                    body=b"",
                    wire_bytes=0,
                )
            if url == "https://api.github.com/ssrf":
                return HttpResponse(
                    status=302,
                    headers={"location": "https://169.254.169.254/latest/meta-data"},
                    body=b"",
                    wire_bytes=0,
                )
            return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    pool = RateLimitedHttpPool(transport=_SecTransport(), sleep_fn=lambda _s: None)
    resp = pool.request(
        "POST",
        "https://api.github.com/start",
        headers={"Authorization": "Bearer secret-token", "Cookie": "sid=1", "X-Keep": "yes"},
        body=b"{}",
    )
    assert resp.status == 200
    assert seen[0][0] == "POST"
    assert seen[0][2]["authorization"] == "Bearer secret-token"
    assert seen[1][0] == "GET"  # 302 converted POST -> GET
    assert seen[1][3] is None
    assert "authorization" not in seen[1][2]
    assert "cookie" not in seen[1][2]
    assert seen[1][2]["x-keep"] == "yes"

    with pytest.raises(ValueError, match="HTTPS-to-HTTP"):
        pool.request("GET", "https://api.github.com/downgrade")
    with pytest.raises(ValueError, match="non-public host"):
        pool.request("GET", "https://api.github.com/ssrf")

    # Even if the origin host resolves to an internal/proxy IP (e.g. Azure/corporate DNS),
    # cross-host redirects to another non-public host (such as IMDS) must still be refused.
    orig_getaddrinfo = socket.getaddrinfo

    def _private_origin_getaddrinfo(host: str, port: Any, *args: Any, **kwargs: Any) -> list[Any]:
        if host == "api.github.com":
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.0.0.5", 0))]
        return orig_getaddrinfo(host, port, *args, **kwargs)

    monkeypatch.setattr(socket, "getaddrinfo", _private_origin_getaddrinfo)
    with pytest.raises(ValueError, match="non-public host"):
        pool.request("GET", "https://api.github.com/ssrf")
    pool.close()


def test_http_pool_redirects_and_exhausted_error_counting() -> None:
    clock = FakeClock(start=0.0)
    responses = iter(
        [
            HttpResponse(
                status=302,
                headers={"Location": "/v3/final"},
                body=b"",
                wire_bytes=0,
            ),
            HttpResponse(
                status=200,
                headers={},
                body=b'{"redirected":true}',
                wire_bytes=19,
            ),
            HttpResponse(status=503, headers={}, body=b"down", wire_bytes=4),
            HttpResponse(status=503, headers={}, body=b"down", wire_bytes=4),
        ]
    )
    transport = FakeTransport(lambda _m, _u, _h, _b: next(responses))
    pool = _make_pool(transport, clock=clock, max_retries=1)

    st, _hdrs, doc = pool.get_json("https://api.deps.dev/v3/start")
    assert st == 200
    assert doc == {"redirected": True}
    assert transport.calls[1]["url"] == "https://api.deps.dev/v3/final"

    resp_fail = pool.request("GET", "https://api.deps.dev/v3/down")
    assert resp_fail.status == 503
    snap = pool.telemetry.snapshot()
    assert snap["retries"] == 1
    assert snap["errors"] == 1


def test_keep_alive_transport_gzip_and_reconnect_on_loopback() -> None:
    """Exercise real KeepAliveHttpsTransport over an offline loopback HTTP server."""
    request_count = 0

    class LoopbackHandler(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def do_GET(self) -> None:
            nonlocal request_count
            request_count += 1
            if self.path == "/drop-once" and request_count == 2:
                # Close socket without sending a status line to simulate idle keep-alive drop.
                self.close_connection = True
                return
            raw = json.dumps({"path": self.path, "count": request_count}).encode("utf-8")
            compressed = gzip.compress(raw)
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Content-Length", str(len(compressed)))
            self.end_headers()
            self.wfile.write(compressed)

        def log_message(self, format: str, *args: Any) -> None:
            _ = (format, args)

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), LoopbackHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    transport = KeepAliveHttpsTransport()
    try:
        r1 = transport.request(
            "GET",
            f"http://127.0.0.1:{port}/first",
            headers={"User-Agent": "vizz-test"},
            body=None,
            timeout=5.0,
        )
        assert r1.status == 200
        assert json.loads(r1.body.decode("utf-8"))["path"] == "/first"
        assert r1.wire_bytes > 0

        # Second request hits abrupt server close on reused socket and reconnects cleanly.
        r2 = transport.request(
            "GET",
            f"http://127.0.0.1:{port}/drop-once",
            headers={"User-Agent": "vizz-test"},
            body=None,
            timeout=5.0,
        )
        assert r2.status == 200
        assert json.loads(r2.body.decode("utf-8"))["count"] == 3
    finally:
        transport.close()
        server.shutdown()
        server.server_close()


# ── Tier-1 Enrichment Tests (deps.dev + osv.dev) ──────────────────────────────


def test_enrich_tier1_multipage_versionbatch_and_projectbatch(tmp_path: Path) -> None:
    nodes: dict[str, DepNode] = {}
    ws_root = _make_node("cargo", "my-workspace", "0.1.0", is_root=True, is_workspace=True)
    local_dep = _make_node("cargo", "local-helper", "local", source_kind="path")
    nodes[ws_root.purl] = ws_root
    nodes[local_dep.purl] = local_dep

    # Create 125 registry nodes across ecosystems (>100 forces 2 pages in deps.dev!)
    # and 105 unique SOURCE_REPO IDs (>100 forces 2 pages in projectbatch!).
    ecosystems: tuple[Ecosystem, ...] = ("cargo", "pypi", "npm")
    for idx in range(125):
        eco = ecosystems[idx % 3]
        name = f"@acme/pkg-{idx}" if eco == "npm" and idx % 2 == 0 else f"pkg-{idx}"
        node = _make_node(eco, name, f"1.0.{idx}")
        nodes[node.purl] = node

    graph = DepsGraph(
        generated_at="2026-06-01T00:00:00Z",
        ecosystems=["cargo", "pypi", "npm"],
        roots=[ws_root.purl],
        nodes=nodes,
    )

    versionbatch_pages = 0
    projectbatch_pages = 0

    def handler(
        method: str,
        url: str,
        _headers: Mapping[str, str],
        body: bytes | None,
    ) -> HttpResponse:
        nonlocal versionbatch_pages, projectbatch_pages
        payload: dict[str, Any] = json.loads(body.decode("utf-8")) if body else {}

        if url == "https://api.deps.dev/v3alpha/versionbatch" and method == "POST":
            versionbatch_pages += 1
            reqs: list[dict[str, Any]] = payload["requests"]
            page_token = str(payload.get("pageToken", ""))
            start = int(page_token) if page_token else 0
            page = reqs[start : start + 100]
            responses: list[dict[str, Any]] = []
            for offset, req in enumerate(page):
                vk: dict[str, Any] = req["versionKey"]
                global_i = start + offset
                repo_id = f"github.com/org/repo-{global_i % 105}"
                responses.append(
                    {
                        "request": req,
                        "version": {
                            "versionKey": vk,
                            "publishedAt": "2026-05-01T00:00:00Z",
                            "isDefault": global_i % 2 == 0,
                            "isDeprecated": global_i == 0,
                            "deprecatedReason": "Use v2" if global_i == 0 else "",
                            "licenseDetails": [{"spdx": "MIT"}, {"spdx": "Apache-2.0"}],
                            "relatedProjects": [
                                {
                                    "projectKey": {"id": repo_id},
                                    "relationType": "SOURCE_REPO",
                                },
                                {
                                    "projectKey": {"id": "github.com/org/ignored-tracker"},
                                    "relationType": "ISSUE_TRACKER",
                                },
                            ],
                            "attestations": [
                                {"type": "pep740", "verified": True},
                                {"type": "unsigned", "verified": False},
                            ],
                            "slsaProvenances": [
                                {"sourceRepository": repo_id, "verified": True},
                            ],
                            "advisoryKeys": [],
                        },
                    }
                )
            next_tok = str(start + 100) if start + 100 < len(reqs) else ""
            return _json_response({"responses": responses, "nextPageToken": next_tok})

        if url == "https://api.deps.dev/v3alpha/projectbatch" and method == "POST":
            projectbatch_pages += 1
            proj_reqs: list[dict[str, Any]] = payload["requests"]
            page_token = str(payload.get("pageToken", ""))
            start = int(page_token) if page_token else 0
            proj_page = proj_reqs[start : start + 100]
            proj_responses: list[dict[str, Any]] = []
            for req in proj_page:
                pid = str(req["projectKey"]["id"])
                num = int(pid.rsplit("-", 1)[1])
                proj_responses.append(
                    {
                        "request": req,
                        "project": {
                            "projectKey": {"id": pid},
                            "starsCount": 100 + num,
                            "scorecard": {"overallScore": 7.5},
                        },
                    }
                )
            next_tok = str(start + 100) if start + 100 < len(proj_reqs) else ""
            return _json_response({"responses": proj_responses, "nextPageToken": next_tok})

        if url == "https://api.osv.dev/v1/querybatch" and method == "POST":
            queries: list[dict[str, Any]] = payload["queries"]
            return _json_response({"results": [{} for _ in queries]})

        return _json_response({"error": "unexpected"}, status=404)

    cache = DepsCache(tmp_path / "cache")
    transport = FakeTransport(handler)
    pool = _make_pool(transport)

    stats = enrich_graph_tier1(graph, cache=cache, pool=pool, options=DepsOptions())
    assert isinstance(stats, EnrichStats)
    assert versionbatch_pages == 2
    assert projectbatch_pages == 2
    assert stats.enriched_count == 125
    assert stats.warnings == []

    # Workspace and local-only nodes were skipped.
    assert ws_root.published_at is None
    assert local_dep.published_at is None

    # Every one of the 125 registry nodes was enriched across both pages!
    registry_nodes = [
        n for n in graph.nodes.values() if not n.is_workspace and n.version != "local"
    ]
    assert len(registry_nodes) == 125
    for node in registry_nodes:
        assert node.published_at == "2026-05-01T00:00:00Z"
        assert node.release_age_days == pytest.approx(31.0)
        assert node.licenses == ["MIT", "Apache-2.0"]
        assert node.attestations_verified == 2
        assert node.scorecard_score == 7.5
        assert node.stars is not None and node.stars >= 100
        assert node.source_repo is not None and node.source_repo.startswith("https://github.com/")

    # Confirm the deprecated node picked up reason.
    deprecated_nodes = [n for n in registry_nodes if n.deprecated]
    assert len(deprecated_nodes) == 1
    assert deprecated_nodes[0].deprecated_reason == "Use v2"


def test_enrich_tier1_v3alpha_404_fallback_to_stable_v3(tmp_path: Path) -> None:
    n_cargo = _make_node("cargo", "serde", "1.0.219")
    n_npm = _make_node("npm", "@types/node", "22.10.0")
    graph = DepsGraph(
        generated_at="2026-06-01T00:00:00Z",
        ecosystems=["cargo", "npm"],
        nodes={n_cargo.purl: n_cargo, n_npm.purl: n_npm},
    )

    seen_urls: list[str] = []

    def handler(
        method: str,
        url: str,
        _headers: Mapping[str, str],
        body: bytes | None,
    ) -> HttpResponse:
        seen_urls.append(url)
        if url == "https://api.deps.dev/v3alpha/versionbatch":
            return _json_response({"error": "gone"}, status=404)
        if url == "https://api.deps.dev/v3/systems/CARGO/packages/serde/versions/1.0.219":
            return _json_response(
                {
                    "publishedAt": "2026-04-01T00:00:00Z",
                    "isDefault": True,
                    "licenses": ["MIT"],
                    "relatedProjects": [
                        {
                            "projectKey": {"id": "github.com/serde-rs/serde"},
                            "relationType": "SOURCE_REPO",
                        }
                    ],
                }
            )
        if url == "https://api.deps.dev/v3/systems/NPM/packages/%40types%2Fnode/versions/22.10.0":
            return _json_response(
                {
                    "publishedAt": "2026-04-10T00:00:00Z",
                    "isDefault": False,
                    "licenses": ["MIT"],
                }
            )
        if url == "https://api.deps.dev/v3alpha/projectbatch":
            return _json_response({"error": "gone"}, status=410)
        if url == "https://api.deps.dev/v3/projects/github.com%2Fserde-rs%2Fserde":
            return _json_response({"starsCount": 9500, "scorecard": {"overallScore": 8.2}})
        if url == "https://api.osv.dev/v1/querybatch":
            payload: dict[str, Any] = json.loads(body.decode("utf-8")) if body else {}
            queries: list[dict[str, Any]] = payload.get("queries", [])
            return _json_response({"results": [{} for _ in queries]})
        return _json_response({}, status=404)

    cache = DepsCache(tmp_path / "cache")
    pool = _make_pool(FakeTransport(handler))
    stats = enrich_graph_tier1(graph, cache=cache, pool=pool, options=DepsOptions())

    assert stats.used_v3_fallback is True
    assert stats.enriched_count == 2
    assert stats.warnings == []
    assert n_cargo.licenses == ["MIT"]
    assert n_cargo.scorecard_score == 8.2
    assert n_cargo.stars == 9500
    assert n_npm.licenses == ["MIT"]
    assert n_npm.published_at == "2026-04-10T00:00:00Z"
    assert (
        "https://api.deps.dev/v3/systems/NPM/packages/%40types%2Fnode/versions/22.10.0" in seen_urls
    )


def test_enrich_tier1_osv_microsecond_normalization_and_refresh_advisories(
    tmp_path: Path,
) -> None:
    """Verify nanosecond vs microsecond OSV timestamps prevent spurious /v1/vulns re-fetches,
    while advancing modified_us triggers a fresh hydration AND --refresh-advisories sends 0 deps.dev calls.
    """
    cache = DepsCache(tmp_path / "cache")
    vuln_id = "RUSTSEC-2026-0486"
    state: dict[str, Any] = {
        "batch_modified": "2026-03-15T10:20:30.123456Z",  # microsecond precision
        "detail_modified": "2026-03-15T10:20:30.123456789Z",  # nanosecond precision!
        "detail_summary": "",  # forces fallback to first line of details
        "detail_details": "First line summary fallback.\nSecond line ignored.",
    }

    def handler(
        method: str,
        url: str,
        _headers: Mapping[str, str],
        body: bytes | None,
    ) -> HttpResponse:
        payload: dict[str, Any] = json.loads(body.decode("utf-8")) if body else {}
        if url == "https://api.deps.dev/v3alpha/versionbatch":
            reqs: list[dict[str, Any]] = payload["requests"]
            return _json_response(
                {
                    "responses": [
                        {
                            "request": r,
                            "version": {
                                "publishedAt": "2026-02-01T00:00:00Z",
                                "licenses": ["Apache-2.0"],
                                "advisoryKeys": [{"id": "GHSA-from-deps-dev"}],
                            },
                        }
                        for r in reqs
                    ]
                }
            )
        if url == "https://api.osv.dev/v1/querybatch":
            results: list[dict[str, Any]] = []
            queries: list[dict[str, Any]] = payload["queries"]
            for q in queries:
                if q.get("page_token") == "page2":
                    results.append(
                        {"vulns": [{"id": "RUSTSEC-2026-9999", "modified": "2026-03-10T00:00:00Z"}]}
                    )
                else:
                    results.append(
                        {
                            "vulns": [{"id": vuln_id, "modified": state["batch_modified"]}],
                            "next_page_token": "page2",
                        }
                    )
            return _json_response({"results": results})
        if url == f"https://api.osv.dev/v1/vulns/{vuln_id}":
            return _json_response(
                {
                    "id": vuln_id,
                    "aliases": ["GHSA-jh2m-fhpj-3vr7", "CVE-2026-12345"],
                    "summary": state["detail_summary"],
                    "details": state["detail_details"],
                    "severity": [
                        {
                            "type": "CVSS_V3",
                            "score": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
                        }
                    ],
                    "published": "2026-03-01T00:00:00Z",
                    "modified": state["detail_modified"],
                    "affected": [
                        {
                            "ranges": [
                                {
                                    "type": "SEMVER",
                                    "events": [{"introduced": "1.0.0"}, {"fixed": "1.1.6"}],
                                }
                            ]
                        }
                    ],
                    "references": [
                        {"type": "WEB", "url": f"https://example.org/ref-{i}"} for i in range(7)
                    ],
                }
            )
        if url == "https://api.osv.dev/v1/vulns/RUSTSEC-2026-9999":
            return _json_response(
                {
                    "id": "RUSTSEC-2026-9999",
                    "summary": "Paginated advisory",
                    "affected": [{"ecosystem_specific": {"severity": "LOW"}}],
                    "modified": "2026-03-10T00:00:00.000000000Z",
                }
            )
        if url == "https://api.osv.dev/v1/vulns/GHSA-from-deps-dev":
            return _json_response(
                {
                    "id": "GHSA-from-deps-dev",
                    "summary": "Advisory only listed by deps.dev",
                    "database_specific": {"severity": "MODERATE"},
                    "modified": "2026-03-05T00:00:00Z",
                }
            )
        return _json_response({}, status=404)

    # ── Run 1: Cold enrichment ──
    node1 = _make_node("cargo", "rustix", "1.1.4")
    graph1 = DepsGraph(generated_at="2026-06-01T00:00:00Z", nodes={node1.purl: node1})
    t1 = FakeTransport(handler)
    stats1 = enrich_graph_tier1(graph1, cache=cache, pool=_make_pool(t1), options=DepsOptions())
    assert stats1.enriched_count == 1
    assert node1.advisory_ids == ["GHSA-from-deps-dev", vuln_id, "RUSTSEC-2026-9999"]
    adv = graph1.advisories[vuln_id]
    assert adv.summary == "First line summary fallback."
    assert adv.severity == "CRITICAL"
    assert adv.cvss_score == pytest.approx(9.8)
    assert adv.modified_us == "2026-03-15T10:20:30.123456Z"
    assert adv.fixed_versions == ["1.1.6"]
    assert len(adv.references) == 5
    assert graph1.advisories["RUSTSEC-2026-9999"].severity == "LOW"
    assert graph1.advisories["GHSA-from-deps-dev"].severity == "MODERATE"

    # ── Run 2: --refresh-advisories with unchanged microsecond timestamp ──
    # Also include an uncached extra node to prove 0 deps.dev calls happen in refresh_advisories!
    node2 = _make_node("cargo", "rustix", "1.1.4")
    node_extra = _make_node("cargo", "uncached-crate", "0.1.0")
    graph2 = DepsGraph(
        generated_at="2026-06-01T00:00:00Z",
        nodes={node2.purl: node2, node_extra.purl: node_extra},
    )
    t2 = FakeTransport(handler)
    stats2 = enrich_graph_tier1(
        graph2,
        cache=cache,
        pool=_make_pool(t2),
        options=DepsOptions(refresh_advisories=True),
    )
    deps_dev_calls = [c for c in t2.calls if "api.deps.dev" in c["url"]]
    osv_detail_calls = [c for c in t2.calls if "/v1/vulns/" in c["url"]]
    osv_batch_calls = [c for c in t2.calls if "/v1/querybatch" in c["url"]]

    assert deps_dev_calls == []
    assert len(osv_batch_calls) >= 1
    assert osv_detail_calls == []  # ZERO spurious /v1/vulns/<id> re-fetches!
    assert stats2.http_calls == len(osv_batch_calls)

    # ── Run 3: --refresh-advisories when OSV modified_us advances ──
    state["batch_modified"] = "2026-03-15T10:20:31.000000Z"
    state["detail_modified"] = "2026-03-15T10:20:31.000000999Z"
    state["detail_summary"] = "Updated advisory summary"

    node3 = _make_node("cargo", "rustix", "1.1.4")
    graph3 = DepsGraph(generated_at="2026-06-01T00:00:00Z", nodes={node3.purl: node3})
    t3 = FakeTransport(handler)
    enrich_graph_tier1(
        graph3,
        cache=cache,
        pool=_make_pool(t3),
        options=DepsOptions(refresh_advisories=True),
    )
    fetched_detail_urls = [c["url"] for c in t3.calls if "/v1/vulns/" in c["url"]]
    assert fetched_detail_urls == [f"https://api.osv.dev/v1/vulns/{vuln_id}"]
    assert graph3.advisories[vuln_id].summary == "Updated advisory summary"
    assert graph3.advisories[vuln_id].modified_us == "2026-03-15T10:20:31.000000Z"


def test_enrich_tier1_offline_zero_http_calls_uses_stale_cache(tmp_path: Path) -> None:
    clock = FakeClock(start=1_700_000_000.0)
    cache = DepsCache(tmp_path / "cache", clock_fn=clock.clock)

    cache.put(
        "versions",
        "requests@2.32.3",
        {
            "purl": "pkg:pypi/requests@2.32.3",
            "found": True,
            "publishedAt": "2024-05-29T00:00:00Z",
            "isDefault": True,
            "isDeprecated": False,
            "deprecatedReason": None,
            "licenses": ["Apache-2.0"],
            "sourceRepo": "https://github.com/psf/requests",
            "sourceRepoProjectIds": ["github.com/psf/requests"],
            "attestationsVerified": 1,
            "advisoryKeys": [],
        },
        ecosystem="pypi",
    )
    cache.put(
        "projects",
        "github.com/psf/requests",
        {"projectId": "github.com/psf/requests", "scorecardScore": 8.4, "stars": 52000},
    )
    cache.put(
        "advisories",
        "requests@2.32.3",
        {
            "purl": "pkg:pypi/requests@2.32.3",
            "vulns": [{"id": "PYSEC-2026-0001", "modifiedUs": "2026-01-01T00:00:00.000000Z"}],
        },
        ecosystem="pypi",
    )
    cache.put(
        "advisories/osv",
        "PYSEC-2026-0001",
        {
            "id": "PYSEC-2026-0001",
            "aliases": [],
            "summary": "Cached offline advisory",
            "severity": "HIGH",
            "cvssScore": 7.8,
            "published": "2026-01-01T00:00:00Z",
            "modifiedUs": "2026-01-01T00:00:00.000000Z",
            "fixedVersions": ["2.32.4"],
            "references": ["https://example.org/advisory"],
        },
    )

    # Advance 90 days so every cache TTL is completely stale!
    clock.advance(90.0 * 86400.0)

    def forbidden_handler(
        _m: str, _u: str, _h: Mapping[str, str], _b: bytes | None
    ) -> HttpResponse:
        raise AssertionError("Network must NEVER be touched in offline mode!")

    transport = FakeTransport(forbidden_handler)
    pool = _make_pool(transport)

    node = _make_node("pypi", "requests", "2.32.3")
    graph = DepsGraph(generated_at="2026-06-01T00:00:00Z", nodes={node.purl: node})
    stats = enrich_graph_tier1(graph, cache=cache, pool=pool, options=DepsOptions(offline=True))

    assert transport.calls == []
    assert stats.http_calls == 0
    assert stats.enriched_count == 1
    assert node.licenses == ["Apache-2.0"]
    assert node.scorecard_score == 8.4
    assert node.stars == 52000
    assert node.advisory_ids == ["PYSEC-2026-0001"]
    assert graph.advisories["PYSEC-2026-0001"].severity == "HIGH"


def test_enrich_tier1_partial_failure_records_warnings_without_crashing(tmp_path: Path) -> None:
    def failing_handler(_m: str, url: str, _h: Mapping[str, str], _b: bytes | None) -> HttpResponse:
        if "api.deps.dev" in url:
            raise OSError("simulated network timeout")
        return _json_response({"error": "upstream down"}, status=500)

    node = _make_node("cargo", "anyhow", "1.0.95")
    graph = DepsGraph(generated_at="2026-06-01T00:00:00Z", nodes={node.purl: node})
    pool = _make_pool(FakeTransport(failing_handler), max_retries=0)
    stats = enrich_graph_tier1(
        graph,
        cache=DepsCache(tmp_path / "cache"),
        pool=pool,
        options=DepsOptions(),
    )
    assert stats.enriched_count == 0
    assert len(stats.warnings) == 2
    assert graph.warnings == stats.warnings


def test_enrich_tier1_refresh_bypasses_warm_ttls(tmp_path: Path) -> None:
    clock = FakeClock(start=1_750_000_000.0)
    cache = DepsCache(tmp_path / "cache", clock_fn=clock.clock)

    call_counts = {"versions": 0, "projects": 0, "osv": 0}
    license_label = "MIT"

    def handler(_m: str, url: str, _h: Mapping[str, str], body: bytes | None) -> HttpResponse:
        payload: dict[str, Any] = json.loads(body.decode("utf-8")) if body else {}
        if url == "https://api.deps.dev/v3alpha/versionbatch":
            call_counts["versions"] += 1
            reqs: list[dict[str, Any]] = payload["requests"]
            return _json_response(
                {
                    "responses": [
                        {
                            "request": req,
                            "version": {
                                "publishedAt": "2026-05-01T00:00:00Z",
                                "licenses": [license_label],
                                "relatedProjects": [
                                    {
                                        "projectKey": {"id": "github.com/org/lib"},
                                        "relationType": "SOURCE_REPO",
                                    }
                                ],
                            },
                        }
                        for req in reqs
                    ]
                }
            )
        if url == "https://api.deps.dev/v3alpha/projectbatch":
            call_counts["projects"] += 1
            proj_reqs: list[dict[str, Any]] = payload["requests"]
            return _json_response(
                {
                    "responses": [
                        {
                            "request": req,
                            "project": {"starsCount": 42, "scorecard": {"overallScore": 6.5}},
                        }
                        for req in proj_reqs
                    ]
                }
            )
        if url == "https://api.osv.dev/v1/querybatch":
            call_counts["osv"] += 1
            queries: list[dict[str, Any]] = payload["queries"]
            return _json_response({"results": [{} for _ in queries]})
        return _json_response({}, status=404)

    pool = _make_pool(FakeTransport(handler))

    # Cold run populates caches.
    g1 = DepsGraph(
        generated_at="2026-06-01T00:00:00Z",
        nodes={make_purl("cargo", "mylib", "1.0.0"): _make_node("cargo", "mylib", "1.0.0")},
    )
    enrich_graph_tier1(g1, cache=cache, pool=pool, options=DepsOptions())
    assert call_counts == {"versions": 1, "projects": 1, "osv": 1}

    # Warm run within TTL makes 0 HTTP calls.
    g2 = DepsGraph(
        generated_at="2026-06-01T00:00:00Z",
        nodes={make_purl("cargo", "mylib", "1.0.0"): _make_node("cargo", "mylib", "1.0.0")},
    )
    stats_warm = enrich_graph_tier1(g2, cache=cache, pool=pool, options=DepsOptions())
    assert stats_warm.http_calls == 0
    assert call_counts == {"versions": 1, "projects": 1, "osv": 1}

    # Refresh=True bypasses all three TTLs and picks up fresh data.
    license_label = "Apache-2.0"
    g3 = DepsGraph(
        generated_at="2026-06-01T00:00:00Z",
        nodes={make_purl("cargo", "mylib", "1.0.0"): _make_node("cargo", "mylib", "1.0.0")},
    )
    stats_ref = enrich_graph_tier1(g3, cache=cache, pool=pool, options=DepsOptions(refresh=True))
    assert stats_ref.http_calls == 3
    assert call_counts == {"versions": 2, "projects": 2, "osv": 2}
    assert g3.nodes[make_purl("cargo", "mylib", "1.0.0")].licenses == ["Apache-2.0"]


def test_parse_cvss_score_vectors_and_numbers() -> None:
    assert parse_cvss_score("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H") == pytest.approx(9.8)
    assert parse_cvss_score("CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N") == pytest.approx(6.1)
    assert parse_cvss_score("7.5") == pytest.approx(7.5)
    assert parse_cvss_score(4.3) == pytest.approx(4.3)
    assert parse_cvss_score("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N") == 0.0
    assert parse_cvss_score("invalid") is None
    assert parse_cvss_score(None) is None


# ── CycloneDX 1.6 & SPDX 2.3 Exporter Tests ──────────────────────────────────


def _sample_sbom_graph() -> DepsGraph:
    root = _make_node("cargo", "demo-app", "0.2.0", is_root=True, is_workspace=True)
    root.licenses = ["Apache-2.0"]
    root.runtime_reachable = True

    dep_rt = _make_node("cargo", "rustix", "1.1.4")
    dep_rt.licenses = ["Apache-2.0 OR MIT"]
    dep_rt.runtime_reachable = True
    dep_rt.scopes = ["runtime"]
    dep_rt.source_repo = "https://github.com/bytecodealliance/rustix"
    dep_rt.advisory_ids = ["RUSTSEC-2026-0486"]

    dep_dev = _make_node("npm", "@scope/linter", "3.1.0")
    dep_dev.licenses = ["MIT", "BSD-3-Clause"]
    dep_dev.runtime_reachable = False
    dep_dev.scopes = ["dev"]
    dep_dev.source_repo = "github.com/acme/linter"

    dep_build = _make_node("cargo", "cc", "1.2.0")
    dep_build.runtime_reachable = False
    dep_build.scopes = ["build"]

    dep_opt = _make_node("pypi", "orjson", "3.10.15")
    dep_opt.runtime_reachable = True
    dep_opt.scopes = ["optional"]

    adv = Advisory(
        id="RUSTSEC-2026-0486",
        aliases=["GHSA-jh2m-fhpj-3vr7"],
        summary="Memory safety bug in rustix",
        severity="MODERATE",
        cvss_score=5.9,
        published="2026-03-01T00:00:00Z",
        modified_us="2026-03-15T10:20:30.123456Z",
        fixed_versions=["1.1.6"],
        references=["https://rustsec.org/advisories/RUSTSEC-2026-0486.html"],
    )

    return DepsGraph(
        generated_at="2026-06-01T12:30:00Z",
        repo_name="demo-repo",
        ecosystems=["cargo", "npm", "pypi"],
        roots=[root.purl],
        nodes={
            root.purl: root,
            dep_rt.purl: dep_rt,
            dep_dev.purl: dep_dev,
            dep_build.purl: dep_build,
            dep_opt.purl: dep_opt,
        },
        edges=[
            DepEdge(source=root.purl, target=dep_rt.purl, scope="runtime"),
            DepEdge(source=root.purl, target=dep_dev.purl, scope="dev"),
            DepEdge(source=dep_rt.purl, target=dep_build.purl, scope="build"),
            DepEdge(source=root.purl, target=dep_opt.purl, scope="optional"),
        ],
        advisories={adv.id: adv},
    )


def test_export_cyclonedx_schema_and_invariants() -> None:
    graph = _sample_sbom_graph()
    bom = export_cyclonedx(graph)

    assert bom["bomFormat"] == "CycloneDX"
    assert bom["specVersion"] == "1.6"
    assert bom["version"] == 1
    assert bom["serialNumber"].startswith("urn:uuid:")
    assert bom["metadata"]["timestamp"] == "2026-06-01T12:30:00Z"
    assert bom["metadata"]["component"]["bom-ref"] == "pkg:cargo/demo-app@0.2.0"

    components = {c["bom-ref"]: c for c in bom["components"]}
    assert len(components) == 4
    assert "pkg:cargo/demo-app@0.2.0" not in components  # no duplicate bom-ref with metadata

    rustix = components["pkg:cargo/rustix@1.1.4"]
    assert rustix["purl"] == "pkg:cargo/rustix@1.1.4"
    assert rustix["scope"] == "required"
    assert rustix["licenses"] == [{"expression": "Apache-2.0 OR MIT"}]
    assert rustix["externalReferences"] == [
        {"type": "vcs", "url": "https://github.com/bytecodealliance/rustix"}
    ]

    linter = components[make_purl("npm", "@scope/linter", "3.1.0")]
    assert linter["scope"] == "optional"
    assert linter["licenses"] == [
        {"license": {"id": "MIT"}},
        {"license": {"id": "BSD-3-Clause"}},
    ]
    assert linter["externalReferences"] == [
        {"type": "vcs", "url": "https://github.com/acme/linter"}
    ]

    # Every dependency ref and dependsOn target exists in the BOM.
    valid_refs = set(components) | {bom["metadata"]["component"]["bom-ref"]}
    dep_map = {d["ref"]: d["dependsOn"] for d in bom["dependencies"]}
    assert set(dep_map) == valid_refs
    for targets in dep_map.values():
        assert set(targets).issubset(valid_refs)
    assert "pkg:cargo/rustix@1.1.4" in dep_map["pkg:cargo/demo-app@0.2.0"]
    assert dep_map["pkg:cargo/rustix@1.1.4"] == ["pkg:cargo/cc@1.2.0"]

    # Vulnerability links to affected bom-ref and maps MODERATE -> medium.
    assert len(bom["vulnerabilities"]) == 1
    vuln = bom["vulnerabilities"][0]
    assert vuln["id"] == "RUSTSEC-2026-0486"
    assert vuln["ratings"] == [{"severity": "medium", "score": 5.9, "method": "CVSSv3"}]
    assert vuln["affects"] == [{"ref": "pkg:cargo/rustix@1.1.4"}]
    assert "1.1.6" in vuln["recommendation"]


def test_export_cyclonedx_multi_root_workspace_has_unique_bom_refs() -> None:
    r1 = _make_node("cargo", "crate-a", "0.1.0", is_root=True, is_workspace=True)
    r2 = _make_node("pypi", "py-pkg", "0.1.0", is_root=True, is_workspace=True)
    dep = _make_node("cargo", "itoa", "1.0.14")
    graph = DepsGraph(
        generated_at="2026-06-01T00:00:00Z",
        repo_name="polyglot-monorepo",
        roots=[r1.purl, r2.purl],
        nodes={r1.purl: r1, r2.purl: r2, dep.purl: dep},
        edges=[DepEdge(source=r1.purl, target=dep.purl, scope="runtime")],
    )
    bom = export_cyclonedx(graph)
    meta_ref = bom["metadata"]["component"]["bom-ref"]
    assert meta_ref == "pkg:generic/polyglot-monorepo@0.0.0"
    comp_refs = [c["bom-ref"] for c in bom["components"]]
    assert len(comp_refs) == 3
    assert len(set(comp_refs)) == 3
    assert meta_ref not in comp_refs
    dep_map = {d["ref"]: d["dependsOn"] for d in bom["dependencies"]}
    assert sorted(dep_map[meta_ref]) == sorted([r1.purl, r2.purl])


def test_export_spdx_schema_and_relationships() -> None:
    graph = _sample_sbom_graph()
    doc = export_spdx(graph)

    assert doc["spdxVersion"] == "SPDX-2.3"
    assert doc["dataLicense"] == "CC0-1.0"
    assert doc["SPDXID"] == "SPDXRef-DOCUMENT"
    assert doc["documentNamespace"].startswith("https://spdx.org/spdxdocs/demo-repo-")
    assert doc["creationInfo"]["created"] == "2026-06-01T12:30:00Z"
    assert doc["creationInfo"]["creators"] == [f"Tool: vizz-{__version__}"]

    spdx_id_re = re.compile(r"^SPDXRef-[A-Za-z0-9.-]+$")
    by_purl: dict[str, dict[str, Any]] = {}
    for pkg in doc["packages"]:
        assert spdx_id_re.match(pkg["SPDXID"])
        purl_refs = [r for r in pkg["externalRefs"] if r["referenceType"] == "purl"]
        assert len(purl_refs) == 1
        assert purl_refs[0]["referenceCategory"] == "PACKAGE-MANAGER"
        by_purl[purl_refs[0]["referenceLocator"]] = pkg

    assert len(by_purl) == 5
    linter_purl = make_purl("npm", "@scope/linter", "3.1.0")
    assert by_purl[linter_purl]["licenseConcluded"] == "MIT AND BSD-3-Clause"
    assert by_purl["pkg:cargo/cc@1.2.0"]["licenseConcluded"] == "NOASSERTION"

    root_id = by_purl["pkg:cargo/demo-app@0.2.0"]["SPDXID"]
    rt_id = by_purl["pkg:cargo/rustix@1.1.4"]["SPDXID"]
    dev_id = by_purl[linter_purl]["SPDXID"]
    build_id = by_purl["pkg:cargo/cc@1.2.0"]["SPDXID"]
    opt_id = by_purl["pkg:pypi/orjson@3.10.15"]["SPDXID"]

    rels = {
        (r["spdxElementId"], r["relationshipType"], r["relatedSpdxElement"])
        for r in doc["relationships"]
    }
    assert ("SPDXRef-DOCUMENT", "DESCRIBES", root_id) in rels
    assert (root_id, "DEPENDS_ON", rt_id) in rels
    assert (dev_id, "DEV_DEPENDENCY_OF", root_id) in rels
    assert (build_id, "BUILD_DEPENDENCY_OF", rt_id) in rels
    assert (opt_id, "OPTIONAL_DEPENDENCY_OF", root_id) in rels

    # Ensure urllib.parse was used cleanly without unused imports; also check empty graph exports.
    empty = DepsGraph(generated_at="2026-06-01T00:00:00Z")
    empty_cdx = export_cyclonedx(empty)
    empty_spdx = export_spdx(empty)
    assert empty_cdx["components"] == []
    assert empty_cdx["vulnerabilities"] == []
    assert empty_spdx["packages"] == []
    assert urllib.parse.urlsplit(str(empty_spdx["documentNamespace"])).scheme == "https"


# ── Regression tests for B3, A11, A4, B6, B7, A7 ─────────────────────────────


def test_http_transport_wire_limit_and_gzip_bomb_blocked() -> None:
    """B3: KeepAliveHttpsTransport enforces wire and incremental gzip decoded caps."""
    gzip_bomb = gzip.compress(b"\x00" * (2 * 1024 * 1024))
    assert len(gzip_bomb) < 16_384

    class BombHandler(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def do_GET(self) -> None:
            if self.path == "/wire-big":
                payload = b"A" * 4096
                self.send_response(200)
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
            elif self.path == "/gzip-bomb":
                self.send_response(200)
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Content-Length", str(len(gzip_bomb)))
                self.end_headers()
                self.wfile.write(gzip_bomb)
            else:
                self.send_response(404)
                self.end_headers()

        def log_message(self, format: str, *args: Any) -> None:
            _ = (format, args)

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), BombHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    transport_wire = KeepAliveHttpsTransport(max_wire_bytes=1024, max_decoded_bytes=1024)
    transport_bomb = KeepAliveHttpsTransport(max_wire_bytes=65536, max_decoded_bytes=65536)
    try:
        with pytest.raises(ValueError, match="max wire limit"):
            transport_wire.request(
                "GET", f"http://127.0.0.1:{port}/wire-big", headers={}, body=None, timeout=5.0
            )
        with pytest.raises(ValueError, match="max decoded limit"):
            transport_bomb.request(
                "GET", f"http://127.0.0.1:{port}/gzip-bomb", headers={}, body=None, timeout=5.0
            )
    finally:
        transport_wire.close()
        transport_bomb.close()
        server.shutdown()
        server.server_close()


def test_is_non_public_host_hardening_and_dns_ssrf(monkeypatch: pytest.MonkeyPatch) -> None:
    """B3: trailing dots, non-canonical IPv4 literals, IPv4-mapped IPv6, and DNS resolution."""
    for blocked in (
        "localhost.",
        "foo.localhost.",
        "127.1",
        "0x7f000001",
        "2130706433",
        "0177.0.0.1",
        "::ffff:127.0.0.1",
        "::ffff:169.254.169.254",
    ):
        assert is_non_public_host(blocked) is True, f"expected {blocked!r} to be blocked"

    def fake_getaddrinfo(host: str, *_args: Any, **_kwargs: Any) -> list[Any]:
        if host == "rebind-v4.example":
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("169.254.169.254", 0))]
        if host == "rebind-v6.example":
            return [(socket.AF_INET6, socket.SOCK_STREAM, 6, "", ("::ffff:127.0.0.1", 0, 0, 0))]
        if host == "public.example":
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 0))]
        raise socket.gaierror("offline synthetic host")

    monkeypatch.setattr("vizz.deps.http_pool.socket.getaddrinfo", fake_getaddrinfo)
    assert is_non_public_host("rebind-v4.example") is True
    assert is_non_public_host("rebind-v6.example") is True
    assert is_non_public_host("public.example") is False
    assert is_non_public_host("unresolvable-mock.example") is False


def test_http_pool_post_to_get_redirect_strips_entity_headers() -> None:
    """A11: 301/302/303 POST->GET redirect strips Content-Type and body entity headers."""
    seen: list[tuple[str, dict[str, str], bytes | None]] = []

    def handler(
        method: str, url: str, headers: Mapping[str, str], body: bytes | None
    ) -> HttpResponse:
        seen.append((method, {k.lower(): v for k, v in headers.items()}, body))
        if url.endswith("/start"):
            return HttpResponse(
                status=303,
                headers={"location": "https://api.deps.dev/final"},
                body=b"",
                wire_bytes=0,
            )
        return _json_response({"ok": True})

    pool = _make_pool(FakeTransport(handler))
    st, _hdrs, doc = pool.post_json(
        "https://api.deps.dev/start",
        {"hello": "world"},
        headers={
            "Content-Length": "17",
            "Content-Encoding": "identity",
            "Transfer-Encoding": "chunked",
            "X-Keep": "1",
        },
    )
    assert st == 200 and doc == {"ok": True}
    assert seen[0][0] == "POST"
    assert seen[1][0] == "GET"
    assert seen[1][2] is None
    for dropped in ("content-type", "content-length", "content-encoding", "transfer-encoding"):
        assert dropped not in seen[1][1]
    assert seen[1][1]["x-keep"] == "1"


def test_enrich_osv_repeated_token_truncated_results_and_max_pages(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A4 & B7: incomplete OSV pagination never caches, tracks failures, and bounds pages."""
    monkeypatch.setattr("vizz.deps.enrich.MAX_PAGINATION_PAGES", 3)

    # 1. Repeated next_page_token must NOT cache partial page-1 snapshot
    cache1 = DepsCache(tmp_path / "c1")
    n1 = _make_node("cargo", "foo", "1.0.0")
    g1 = DepsGraph(generated_at="2026-06-01T00:00:00Z", nodes={n1.purl: n1})

    def repeat_handler(
        _m: str, url: str, _h: Mapping[str, str], body: bytes | None
    ) -> HttpResponse:
        if "versionbatch" in url:
            assert body is not None
            reqs = json.loads(body.decode("utf-8"))["requests"]
            return _json_response({"responses": [{"request": r, "version": {}} for r in reqs]})
        if "querybatch" in url:
            return _json_response(
                {
                    "results": [
                        {
                            "vulns": [{"id": "GHSA-1", "modified": "2026-01-01T00:00:00Z"}],
                            "next_page_token": "loop-tok",
                        }
                    ]
                }
            )
        return _json_response({"id": "GHSA-1", "summary": "x"})

    st1 = enrich_graph_tier1(
        g1, cache=cache1, pool=_make_pool(FakeTransport(repeat_handler)), options=DepsOptions()
    )
    assert cache1.get("advisories", "foo@1.0.0", ecosystem="cargo") is None
    assert st1.osv_failed_count == 1
    assert st1.osv_unchecked_count == 1

    # 2. Truncated results[] warns and does not cache omitted node
    cache2 = DepsCache(tmp_path / "c2")
    na = _make_node("cargo", "alpha", "1.0.0")
    nb = _make_node("cargo", "beta", "1.0.0")
    g2 = DepsGraph(generated_at="2026-06-01T00:00:00Z", nodes={na.purl: na, nb.purl: nb})

    def trunc_handler(_m: str, url: str, _h: Mapping[str, str], body: bytes | None) -> HttpResponse:
        if "versionbatch" in url:
            assert body is not None
            reqs = json.loads(body.decode("utf-8"))["requests"]
            return _json_response({"responses": [{"request": r, "version": {}} for r in reqs]})
        if "querybatch" in url:
            # Return only 1 result for 2 queries!
            return _json_response({"results": [{"vulns": []}]})
        return _json_response({}, status=404)

    st2 = enrich_graph_tier1(
        g2, cache=cache2, pool=_make_pool(FakeTransport(trunc_handler)), options=DepsOptions()
    )
    assert cache2.get("advisories", "alpha@1.0.0", ecosystem="cargo") is not None
    assert cache2.get("advisories", "beta@1.0.0", ecosystem="cargo") is None
    assert st2.osv_failed_count == 1
    assert st2.osv_unchecked_count == 1
    assert any("returned 1 result(s) for 2 query(ies)" in w for w in st2.warnings)

    # 3. Unique incrementing page tokens capped at MAX_PAGINATION_PAGES (3) across all 3 endpoints
    cache3 = DepsCache(tmp_path / "c3")
    n3 = _make_node("cargo", "gamma", "1.0.0")
    g3 = DepsGraph(generated_at="2026-06-01T00:00:00Z", nodes={n3.purl: n3})
    page_counts = {"vb": 0, "pb": 0, "osv": 0}

    def endless_handler(
        _m: str, url: str, _h: Mapping[str, str], body: bytes | None
    ) -> HttpResponse:
        if "versionbatch" in url:
            page_counts["vb"] += 1
            assert body is not None
            reqs = json.loads(body.decode("utf-8"))["requests"]
            return _json_response(
                {
                    "responses": [
                        {
                            "request": reqs[0],
                            "version": {
                                "relatedProjects": [
                                    {
                                        "projectKey": {"id": "github.com/org/endless"},
                                        "relationType": "SOURCE_REPO",
                                    }
                                ]
                            },
                        }
                    ]
                    if page_counts["vb"] == 1
                    else [],
                    "nextPageToken": f"vb-tok-{page_counts['vb']}",
                }
            )
        if "projectbatch" in url:
            page_counts["pb"] += 1
            return _json_response({"responses": [], "nextPageToken": f"pb-tok-{page_counts['pb']}"})
        if "querybatch" in url:
            page_counts["osv"] += 1
            return _json_response(
                {"results": [{"next_page_token": f"osv-tok-{page_counts['osv']}"}]}
            )
        return _json_response({}, status=404)

    st3 = enrich_graph_tier1(
        g3, cache=cache3, pool=_make_pool(FakeTransport(endless_handler)), options=DepsOptions()
    )
    assert page_counts == {"vb": 3, "pb": 3, "osv": 3}
    assert any("max pagination limit" in w for w in st3.warnings)
    assert cache3.get("advisories", "gamma@1.0.0", ecosystem="cargo") is None


def test_enrich_source_repo_rejects_non_http_schemes(tmp_path: Path) -> None:
    """B6: malicious links[].url schemes (javascript:, data:, file:) are rejected."""
    n_js = _make_node("npm", "evil-link", "1.0.0")
    n_fb = _make_node("npm", "fallback-link", "1.0.0")
    graph = DepsGraph(generated_at="2026-06-01T00:00:00Z", nodes={n_js.purl: n_js, n_fb.purl: n_fb})

    def handler(_m: str, url: str, _h: Mapping[str, str], body: bytes | None) -> HttpResponse:
        if "versionbatch" in url:
            assert body is not None
            reqs = json.loads(body.decode("utf-8"))["requests"]
            responses: list[dict[str, Any]] = []
            for req in reqs:
                name = req["versionKey"]["name"]
                if name == "evil-link":
                    responses.append(
                        {
                            "request": req,
                            "version": {
                                "links": [{"label": "SOURCE_REPO", "url": "javascript:alert(1)"}]
                            },
                        }
                    )
                else:
                    responses.append(
                        {
                            "request": req,
                            "version": {
                                "links": [{"label": "SOURCE_REPO", "url": "data:text/html,xss"}],
                                "relatedProjects": [
                                    {
                                        "projectKey": {"id": "github.com/safe/repo"},
                                        "relationType": "SOURCE_REPO",
                                    }
                                ],
                            },
                        }
                    )
            return _json_response({"responses": responses})
        if "querybatch" in url:
            assert body is not None
            queries = json.loads(body.decode("utf-8"))["queries"]
            return _json_response({"results": [{} for _ in queries]})
        return _json_response({"responses": []})

    enrich_graph_tier1(
        graph,
        cache=DepsCache(tmp_path / "cache"),
        pool=_make_pool(FakeTransport(handler)),
        options=DepsOptions(include_scorecard=False),
    )
    assert n_js.source_repo is None
    assert n_fb.source_repo == "https://github.com/safe/repo"


def test_export_sbom_license_precedence_cdx_validity_and_vcs_urls() -> None:
    """A7 & B6: SPDX OR parenthesization, valid CDX 1.6 licenses, and VCS/HTTP URL normalization."""
    n1 = _make_node("npm", "pkg-compound", "1.0.0")
    n1.licenses = ["Apache-2.0 OR MIT", "BSD-3-Clause"]
    n1.source_repo = "git@github.com:org/foo.git"

    n2 = _make_node("npm", "pkg-freeform", "1.0.0")
    n2.licenses = ["SEE LICENSE IN LICENSE"]
    n2.source_repo = "git://github.com/org/bar.git"

    n3 = _make_node("npm", "pkg-ssh-shorthand", "1.0.0")
    n3.source_repo = "github:org/qux"

    n4 = _make_node("npm", "pkg-evil-url", "1.0.0")
    n4.source_repo = "javascript:alert(1)"

    graph = DepsGraph(
        generated_at="2026-06-01T00:00:00Z",
        repo_name="sbom-test",
        nodes={n.purl: n for n in (n1, n2, n3, n4)},
    )
    cdx = export_cyclonedx(graph)
    comps = {c["bom-ref"]: c for c in cdx["components"]}

    # Compound licenses become ONE expression (never mixed expression + license)
    assert comps[n1.purl]["licenses"] == [{"expression": "(Apache-2.0 OR MIT) AND BSD-3-Clause"}]
    assert comps[n1.purl]["externalReferences"] == [
        {"type": "vcs", "url": "https://github.com/org/foo"}
    ]
    # Free-form non-SPDX-ID uses license.name
    assert comps[n2.purl]["licenses"] == [{"license": {"name": "SEE LICENSE IN LICENSE"}}]
    assert comps[n2.purl]["externalReferences"] == [
        {"type": "vcs", "url": "https://github.com/org/bar"}
    ]
    assert comps[n3.purl]["externalReferences"] == [
        {"type": "vcs", "url": "https://github.com/org/qux"}
    ]
    assert "externalReferences" not in comps[n4.purl]

    spdx = export_spdx(graph)
    pkgs = {p["name"]: p for p in spdx["packages"]}
    assert pkgs["pkg-compound"]["licenseConcluded"] == "(Apache-2.0 OR MIT) AND BSD-3-Clause"
    assert pkgs["pkg-compound"]["downloadLocation"] == "https://github.com/org/foo"
    assert pkgs["pkg-evil-url"]["downloadLocation"] == "NOASSERTION"
