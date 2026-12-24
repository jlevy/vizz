"""Local HTTP server for interactive vizz visualizations with on-demand file loading.

Serves the 13-plate Deep Code & Lean Visualization Atlas (`mode="atlas"`) or the
6-plate Mathlib4 Code River Atlas (`mode="mathlib"`) directly over loopback HTTP
using Python's standard library (`http.server.ThreadingHTTPServer`), loading full
repository file contents on demand via `/api/file?path=<relpath>` instead of
gzipping the repository upfront.
"""

from __future__ import annotations

import errno
import ipaddress
import json
import os
import re
import socket
import stat
import sys
import tempfile
import threading
import urllib.parse
import webbrowser
from dataclasses import dataclass
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Literal, cast

import fdu

from vizz import (
    __version__,
    atlas_data,
    build_atlas,
    build_mathlib4_atlas,
    extract_fdu_graph,
    extract_mathlib4,
)
from vizz._assets import web_dir

ServeMode = Literal["atlas", "mathlib"]

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 0
MAX_FILE_BYTES = 2 * 1024 * 1024  # 2 MiB ceiling for on-demand /api/file reads

ASSET_MIME_TYPES: dict[str, str] = {
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".woff2": "font/woff2",
}

ATLAS_JS_FILES: tuple[str, ...] = (
    "vizdoc.js",
    "viz_canvas.js",
    "tooltip_dock.js",
    "canvas_motion.js",
    "atlas_shell.js",
    "atlas_views_a.js",
    "atlas_views_b.js",
    "atlas_views_c.js",
    "atlas_views_d.js",
    "atlas_app.js",
)

MATHLIB_JS_FILES: tuple[str, ...] = (
    "vizdoc.js",
    "viz_canvas.js",
    "tooltip_dock.js",
    "canvas_motion.js",
    "atlas_shell.js",
    "code_river.js",
    "mathlib4_views_a.js",
    "mathlib4_views_b.js",
    "mathlib4_app.js",
)

CONTENT_SECURITY_POLICY = (
    "default-src 'none'; "
    "script-src 'self' 'unsafe-inline'; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob:; "
    "font-src 'self' data:; "
    "connect-src 'self'; "
    "object-src 'none'; "
    "base-uri 'none'; "
    "form-action 'none'; "
    "frame-ancestors 'none'"
)

_ASSET_SEGMENT_RE = re.compile(r"^[A-Za-z0-9._-]+$")
_LOOPBACK_IPV4_OR_NAME_RE = re.compile(r"^(127\.0\.0\.1|localhost)(?::([0-9]+))?$", re.IGNORECASE)
_LOOPBACK_IPV6_RE = re.compile(r"^\[::1\](?::([0-9]+))?$")

_LIVE_API_BRIDGE_SCRIPT = """<script>
window.__VIZZ_LIVE_API__ = "/api";
(function () {
  const MAX_CACHE = 256;
  const cache = new Map();
  window.AtlasContentProvider = async function (ck) {
    if (typeof ck !== "string" || !ck || ck.startsWith("lean:")) return null;
    if (cache.has(ck)) return cache.get(ck);
    try {
      const res = await fetch(
        window.__VIZZ_LIVE_API__ + "/file?path=" + encodeURIComponent(ck),
        { credentials: "same-origin" }
      );
      if (!res.ok) return null;
      const text = await res.text();
      if (cache.size >= MAX_CACHE) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(ck, text);
      return text;
    } catch (_err) {
      return null;
    }
  };
})();
</script>"""


class _HttpError(Exception):
    """Structured HTTP error converted into a JSON error response with security headers."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


@dataclass(frozen=True)
class _DatasetSnapshot:
    """Immutable snapshot swapped atomically on initial load and ?refresh=1 rebuilds."""

    dataset: dict[str, Any]
    dataset_bytes: bytes
    meta: dict[str, Any]
    meta_bytes: bytes
    html_bytes: bytes


def _is_loopback_host(host: str) -> bool:
    """Return True when the bind host targets the local loopback interface."""
    normalized = host.strip().lower()
    if normalized in ("127.0.0.1", "localhost", "::1", "[::1]"):
        return True
    stripped = (
        normalized[1:-1] if normalized.startswith("[") and normalized.endswith("]") else normalized
    )
    try:
        return ipaddress.ip_address(stripped).is_loopback
    except ValueError:
        return False


def _is_ipv6_host(host: str) -> bool:
    """Return True when host is a literal IPv6 address."""
    stripped = host.strip()
    if stripped.startswith("[") and stripped.endswith("]"):
        stripped = stripped[1:-1]
    try:
        return isinstance(ipaddress.ip_address(stripped), ipaddress.IPv6Address)
    except ValueError:
        return False


def _validate_loopback_host_header(host_headers: list[str] | None, bound_port: int) -> bool:
    """Strictly validate HTTP Host header against loopback hostnames and bound port."""
    if not host_headers or len(host_headers) != 1:
        return False
    raw = host_headers[0].strip()
    if not raw or any(ch.isspace() or ord(ch) < 0x20 for ch in raw):
        return False

    match_v6 = _LOOPBACK_IPV6_RE.fullmatch(raw)
    if match_v6 is not None:
        port_str = match_v6.group(1)
        return port_str is None or port_str == str(bound_port)

    match_v4 = _LOOPBACK_IPV4_OR_NAME_RE.fullmatch(raw)
    if match_v4 is not None:
        port_str = match_v4.group(2)
        return port_str is None or port_str == str(bound_port)

    return False


def _format_server_url(host: str, port: int) -> str:
    """Format a clean HTTP base URL for IPv4, hostname, or IPv6 binds."""
    if _is_ipv6_host(host):
        bare = host[1:-1] if host.startswith("[") and host.endswith("]") else host
        return f"http://[{bare}]:{port}/"
    return f"http://{host}:{port}/"


def _render_live_atlas_html(datasets: dict[str, Any], fonts_dir: Path | None) -> str:
    """Render the live 13-plate atlas HTML referencing /assets/* with on-demand /api/file."""
    resolved_fonts = build_atlas.discover_fonts_dir(fonts_dir)
    font_css = build_atlas.build_embedded_font_css(resolved_fonts)
    if "</style" in font_css.lower():
        raise ValueError("Embedded font CSS contains a closing </style tag sequence")

    style_block = "<style>\n__CSS__\n</style>"
    script_block = "<script>\n__JS__\n</script>"
    if build_atlas.HTML_TEMPLATE.count(style_block) != 1:
        raise ValueError("Expected atlas HTML template style block exactly once")
    if build_atlas.HTML_TEMPLATE.count(script_block) != 1:
        raise ValueError("Expected atlas HTML template script block exactly once")

    css_tags = (
        f'<style>\n{font_css}\n</style>\n<link rel="stylesheet" href="/assets/atlas.css" />'
        if font_css
        else '<link rel="stylesheet" href="/assets/atlas.css" />'
    )
    js_tags = "\n".join(
        [
            _LIVE_API_BRIDGE_SCRIPT,
            *(f'<script src="/assets/{fn}"></script>' for fn in ATLAS_JS_FILES),
        ]
    )

    live_template = build_atlas.HTML_TEMPLATE.replace(style_block, css_tags, 1).replace(
        script_block, js_tags, 1
    )

    data_json = build_atlas.escape_json_script(json.dumps(datasets, separators=(",", ":")))
    sf = datasets["fdu_full"]["stats"]
    sc = datasets["fdu_crates"]["stats"]
    sl = datasets["lean_full"]["stats"]

    repl_map = {
        "__DATA_JSON__": data_json,
        "__CONTENT_GZ__": "",
        "__FDU_FULL_BADGE__": f"{sf['files']:,}f · {sf['symbols']:,} syms",
        "__FDU_CRATES_BADGE__": f"{sc['files']:,}f · {sc['symbols']:,} syms",
        "__LEAN_BADGE__": f"{sl['files']:,}f · {sl['symbols']:,} decls",
        "__FDU_FULL_FILES__": f"{sf['files']:,}",
        "__FDU_FULL_SYMS__": f"{sf['symbols']:,}",
        "__LEAN_FILES__": f"{sl['files']:,}",
        "__LEAN_DECLS__": f"{sl['symbols']:,}",
    }
    for tok in repl_map:
        if live_template.count(tok) != 1:
            raise ValueError(f"Expected live atlas template placeholder {tok} exactly once")

    token_re = re.compile("|".join(re.escape(tok) for tok in repl_map))
    return token_re.sub(lambda m: repl_map[m.group(0)], live_template)


def _render_live_mathlib_html(data: dict[str, Any], fonts_dir: Path | None) -> str:
    """Render the live 6-plate Mathlib4 atlas HTML referencing /assets/* and /api."""
    resolved_fonts = build_atlas.discover_fonts_dir(fonts_dir)
    font_css = build_atlas.build_embedded_font_css(resolved_fonts)
    if "</style" in font_css.lower():
        raise ValueError("Embedded font CSS contains a closing </style tag sequence")
    extra_css = build_mathlib4_atlas.MATHLIB_EXTRA_CSS
    if "</style" in extra_css.lower():
        raise ValueError("Mathlib extra CSS contains a closing </style tag sequence")

    style_block = "<style>\n__FONTS_CSS__\n__BASE_CSS__\n__EXTRA_CSS__\n</style>"
    script_block = "<script>\n__JS_BUNDLE__\n</script>"
    if build_mathlib4_atlas.HTML_TEMPLATE.count(style_block) != 1:
        raise ValueError("Expected mathlib HTML template style block exactly once")
    if build_mathlib4_atlas.HTML_TEMPLATE.count(script_block) != 1:
        raise ValueError("Expected mathlib HTML template script block exactly once")

    css_tags = (
        '<link rel="stylesheet" href="/assets/atlas.css" />\n'
        "<style>\n__FONTS_CSS__\n__EXTRA_CSS__\n</style>"
    )
    js_tags = "\n".join(
        [
            _LIVE_API_BRIDGE_SCRIPT,
            *(f'<script src="/assets/{fn}"></script>' for fn in MATHLIB_JS_FILES),
        ]
    )

    live_template = build_mathlib4_atlas.HTML_TEMPLATE.replace(style_block, css_tags, 1).replace(
        script_block, js_tags, 1
    )

    raw_data = json.dumps(data, separators=(",", ":"))
    repl_map = {
        "__FONTS_CSS__": font_css,
        "__EXTRA_CSS__": extra_css,
        "__DATA_JSON__": build_atlas.escape_json_script(raw_data),
        "__CONTENT_GZ_B64__": "",
    }
    for tok in repl_map:
        if live_template.count(tok) != 1:
            raise ValueError(f"Expected live mathlib template placeholder {tok} exactly once")

    token_re = re.compile("|".join(re.escape(tok) for tok in repl_map))
    return token_re.sub(lambda m: repl_map[m.group(0)], live_template)


def _read_repo_file(repo_root: Path, rel_path: str) -> bytes:
    """Safely read a regular UTF-8 text file contained strictly inside repo_root."""
    if not rel_path or "\x00" in rel_path:
        raise _HttpError(HTTPStatus.BAD_REQUEST, "Invalid or empty file path")
    if (
        "\\" in rel_path
        or rel_path.startswith("/")
        or (len(rel_path) >= 2 and rel_path[1] == ":")
        or Path(rel_path).is_absolute()
        or ".." in Path(rel_path).parts
    ):
        raise _HttpError(HTTPStatus.FORBIDDEN, "Path traversal or absolute path is forbidden")

    resolved = atlas_data._resolve_contained_path(repo_root, rel_path)
    if resolved is None:
        # Distinguish symlink escape (403) from a missing file (404).
        try:
            cur = repo_root.resolve(strict=True)
        except OSError as exc:
            raise _HttpError(HTTPStatus.FORBIDDEN, "Repository root unavailable") from exc
        for part in Path(rel_path).parts:
            if part in ("", "."):
                continue
            cur = cur / part
            if cur.is_symlink():
                raise _HttpError(HTTPStatus.FORBIDDEN, "Symlinks are not permitted")
            if not cur.exists():
                raise _HttpError(HTTPStatus.NOT_FOUND, "File not found")
        raise _HttpError(HTTPStatus.FORBIDDEN, "Path is outside repository root")

    try:
        st = os.lstat(resolved)
    except FileNotFoundError as exc:
        raise _HttpError(HTTPStatus.NOT_FOUND, "File not found") from exc
    except PermissionError as exc:
        raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
    except OSError as exc:
        raise _HttpError(HTTPStatus.NOT_FOUND, "File not found") from exc

    if stat.S_ISLNK(st.st_mode):
        raise _HttpError(HTTPStatus.FORBIDDEN, "Symlinks are not permitted")
    if not stat.S_ISREG(st.st_mode):
        raise _HttpError(HTTPStatus.FORBIDDEN, "Only regular files may be served")
    if st.st_size > MAX_FILE_BYTES:
        raise _HttpError(
            HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
            f"File exceeds maximum size of {MAX_FILE_BYTES} bytes",
        )

    open_flags = (
        os.O_RDONLY
        | getattr(os, "O_NOFOLLOW", 0)
        | getattr(os, "O_NONBLOCK", 0)
        | getattr(os, "O_BINARY", 0)
    )
    try:
        fd = os.open(resolved, open_flags)
    except FileNotFoundError as exc:
        raise _HttpError(HTTPStatus.NOT_FOUND, "File not found") from exc
    except PermissionError as exc:
        raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
    except OSError as exc:
        if exc.errno == errno.ELOOP:
            raise _HttpError(HTTPStatus.FORBIDDEN, "Symlinks are not permitted") from exc
        raise _HttpError(HTTPStatus.FORBIDDEN, "Unable to open file") from exc

    try:
        fh = os.fdopen(fd, "rb")
    except Exception:
        os.close(fd)
        raise

    with fh:
        fst = os.fstat(fh.fileno())
        if not stat.S_ISREG(fst.st_mode):
            raise _HttpError(HTTPStatus.FORBIDDEN, "Only regular files may be served")
        if fst.st_size > MAX_FILE_BYTES:
            raise _HttpError(
                HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
                f"File exceeds maximum size of {MAX_FILE_BYTES} bytes",
            )
        raw = fh.read(MAX_FILE_BYTES + 1)

    if len(raw) > MAX_FILE_BYTES:
        raise _HttpError(
            HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
            f"File exceeds maximum size of {MAX_FILE_BYTES} bytes",
        )
    if b"\x00" in raw:
        raise _HttpError(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, "Binary files are not supported")

    return raw.decode("utf-8", errors="replace").encode("utf-8")


def _read_asset_file(web_root: Path, raw_segment: str) -> tuple[bytes, str]:
    """Safely read a single-segment static web asset directly inside web_dir()."""
    if not raw_segment or "/" in raw_segment or "\\" in raw_segment or "\x00" in raw_segment:
        raise _HttpError(HTTPStatus.BAD_REQUEST, "Invalid asset path")
    if ".." in raw_segment:
        raise _HttpError(HTTPStatus.BAD_REQUEST, "Invalid asset path")

    filename = urllib.parse.unquote(raw_segment)
    if (
        not filename
        or filename in (".", "..")
        or "/" in filename
        or "\\" in filename
        or "\x00" in filename
        or ".." in filename
        or _ASSET_SEGMENT_RE.fullmatch(filename) is None
    ):
        raise _HttpError(HTTPStatus.BAD_REQUEST, "Invalid asset filename")

    suffix = Path(filename).suffix.lower()
    mime = ASSET_MIME_TYPES.get(suffix)
    if mime is None:
        raise _HttpError(HTTPStatus.NOT_FOUND, "Asset not found")

    candidate = web_root / filename
    if candidate.is_symlink():
        raise _HttpError(HTTPStatus.FORBIDDEN, "Symlinks are not permitted")
    try:
        resolved = candidate.resolve(strict=True)
    except OSError as exc:
        raise _HttpError(HTTPStatus.NOT_FOUND, "Asset not found") from exc

    if resolved.parent != web_root or not resolved.is_file():
        raise _HttpError(HTTPStatus.NOT_FOUND, "Asset not found")

    try:
        return resolved.read_bytes(), mime
    except OSError as exc:
        raise _HttpError(HTTPStatus.NOT_FOUND, "Asset not found") from exc


class _ServerState:
    """Thread-safe dataset and rendered-HTML state owned by a VizzServer instance."""

    def __init__(
        self,
        *,
        repo_root: Path,
        mode: ServeMode,
        data_json: Path | None,
        use_fdu: bool,
        fonts_dir: Path | None,
        web_root: Path,
    ) -> None:
        self.repo_root = repo_root
        self.mode: ServeMode = mode
        self.data_json = data_json
        self.use_fdu = use_fdu
        self.fonts_dir = fonts_dir
        self.web_root = web_root
        self._state_lock = threading.Lock()
        self._refresh_lock = threading.Lock()
        self._snapshot = self._build_snapshot()

    def _build_snapshot(self) -> _DatasetSnapshot:
        fdu_version = str(getattr(fdu, "__version__", "unknown"))
        if self.mode == "atlas":
            with tempfile.TemporaryDirectory(prefix="vizz-serve-") as tmp:
                fixtures_dir = Path(tmp)
                extract_fdu_graph.extract_all(
                    repo_root=self.repo_root,
                    out_dir=fixtures_dir,
                    use_fdu=self.use_fdu,
                )
                dataset = atlas_data.build_all(
                    fixtures_dir=fixtures_dir,
                    repo_root=self.repo_root,
                )
            html = _render_live_atlas_html(dataset, self.fonts_dir)
            datasets_list = list(dataset.keys())
            fdu_full = dataset.get("fdu_full", {})
            stats = fdu_full.get("stats", {})
            file_count = int(stats.get("files", len(fdu_full.get("files", []))))
        else:
            if self.data_json is not None:
                raw_text = self.data_json.read_text(encoding="utf-8")
                parsed = json.loads(raw_text)
                if not isinstance(parsed, dict):
                    raise ValueError(f"Expected JSON object in {self.data_json.name}")
                dataset = cast(dict[str, Any], parsed)
            else:
                with tempfile.TemporaryDirectory(prefix="vizz-serve-mathlib-") as tmp:
                    out_json = Path(tmp) / "mathlib4-data.json"
                    dataset = extract_mathlib4.extract_mathlib4(
                        self.repo_root,
                        out_json,
                        max_embed_files=0,
                    )
            html = _render_live_mathlib_html(dataset, self.fonts_dir)
            datasets_list = ["mathlib4"]
            stats = dataset.get("stats", {})
            file_count = int(stats.get("files", len(dataset.get("files", []))))

        meta: dict[str, Any] = {
            "name": self.repo_root.name or "Repository",
            "mode": self.mode,
            "vizzVersion": __version__,
            "fduVersion": fdu_version,
            "datasets": datasets_list,
            "fileCount": file_count,
        }
        dataset_bytes = json.dumps(dataset, separators=(",", ":"), ensure_ascii=False).encode(
            "utf-8"
        )
        meta_bytes = json.dumps(meta, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        html_bytes = html.encode("utf-8")
        return _DatasetSnapshot(
            dataset=dataset,
            dataset_bytes=dataset_bytes,
            meta=meta,
            meta_bytes=meta_bytes,
            html_bytes=html_bytes,
        )

    def get_snapshot(self) -> _DatasetSnapshot:
        with self._state_lock:
            return self._snapshot

    def refresh(self) -> _DatasetSnapshot:
        with self._refresh_lock:
            fresh = self._build_snapshot()
            with self._state_lock:
                self._snapshot = fresh
            return fresh


class _VizzHTTPServer(ThreadingHTTPServer):
    """ThreadingHTTPServer carrying typed vizz server state and security config."""

    daemon_threads = True
    allow_reuse_address = True

    def __init__(
        self,
        server_address: tuple[str, int],
        state: _ServerState,
        *,
        enforce_loopback_host: bool,
        quiet: bool,
    ) -> None:
        if _is_ipv6_host(server_address[0]):
            self.address_family = socket.AF_INET6
        self.vizz_state = state
        self.enforce_loopback_host = enforce_loopback_host
        self.quiet = quiet
        super().__init__(server_address, _VizzRequestHandler)
        self.bound_host = str(self.server_address[0])
        self.bound_port = int(self.server_address[1])


class _VizzRequestHandler(BaseHTTPRequestHandler):
    """Strict local HTTP request handler for vizz live visualizations."""

    server_version = "vizz"
    sys_version = ""
    protocol_version = "HTTP/1.1"
    timeout = 10.0

    @property
    def _vizz_server(self) -> _VizzHTTPServer:
        return cast(_VizzHTTPServer, self.server)

    def log_message(self, format: str, *args: object) -> None:
        if not self._vizz_server.quiet:
            super().log_message(format, *args)

    def _send_bytes(
        self,
        status: int,
        content_type: str,
        body: bytes,
        *,
        send_body: bool = True,
        extra_headers: dict[str, str] | None = None,
    ) -> None:
        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Content-Security-Policy", CONTENT_SECURITY_POLICY)
            if extra_headers:
                for key, val in extra_headers.items():
                    self.send_header(key, val)
            self.end_headers()
            if send_body and body:
                self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _send_json_error(
        self,
        status: int,
        message: str,
        *,
        send_body: bool = True,
        extra_headers: dict[str, str] | None = None,
    ) -> None:
        payload = json.dumps({"error": message}, separators=(",", ":")).encode("utf-8")
        self._send_bytes(
            status,
            "application/json; charset=utf-8",
            payload,
            send_body=send_body,
            extra_headers=extra_headers,
        )

    def _check_host_header(self, *, send_body: bool) -> bool:
        srv = self._vizz_server
        if not srv.enforce_loopback_host:
            return True
        host_headers = self.headers.get_all("Host")
        if not _validate_loopback_host_header(host_headers, srv.bound_port):
            self._send_json_error(
                HTTPStatus.FORBIDDEN,
                "Forbidden Host header",
                send_body=send_body,
            )
            return False
        return True

    def _handle_request(self, *, send_body: bool) -> None:
        if not self._check_host_header(send_body=send_body):
            return

        srv = self._vizz_server
        state = srv.vizz_state
        parsed = urllib.parse.urlsplit(self.path)
        raw_path = parsed.path

        try:
            if raw_path == "/":
                snap = state.get_snapshot()
                self._send_bytes(
                    HTTPStatus.OK,
                    "text/html; charset=utf-8",
                    snap.html_bytes,
                    send_body=send_body,
                )
                return

            if raw_path == "/api/meta":
                snap = state.get_snapshot()
                self._send_bytes(
                    HTTPStatus.OK,
                    "application/json; charset=utf-8",
                    snap.meta_bytes,
                    send_body=send_body,
                )
                return

            if raw_path == "/api/dataset":
                params = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)
                refresh_vals = params.get("refresh", [])
                should_refresh = any(v.lower() in ("1", "true") for v in refresh_vals)
                snap = state.refresh() if should_refresh else state.get_snapshot()
                self._send_bytes(
                    HTTPStatus.OK,
                    "application/json; charset=utf-8",
                    snap.dataset_bytes,
                    send_body=send_body,
                )
                return

            if raw_path == "/api/file":
                params = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)
                path_vals = params.get("path")
                if not path_vals or len(path_vals) != 1:
                    raise _HttpError(
                        HTTPStatus.BAD_REQUEST,
                        "Query parameter 'path' is required exactly once",
                    )
                content_bytes = _read_repo_file(state.repo_root, path_vals[0])
                self._send_bytes(
                    HTTPStatus.OK,
                    "text/plain; charset=utf-8",
                    content_bytes,
                    send_body=send_body,
                )
                return

            if raw_path.startswith("/assets/"):
                raw_segment = raw_path[len("/assets/") :]
                asset_bytes, mime = _read_asset_file(state.web_root, raw_segment)
                self._send_bytes(
                    HTTPStatus.OK,
                    mime,
                    asset_bytes,
                    send_body=send_body,
                )
                return

            raise _HttpError(HTTPStatus.NOT_FOUND, "Not found")
        except _HttpError as err:
            self._send_json_error(err.status, err.message, send_body=send_body)
        except Exception:
            self._send_json_error(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                "Internal server error",
                send_body=send_body,
            )

    def do_GET(self) -> None:
        self._handle_request(send_body=True)

    def do_HEAD(self) -> None:
        self._handle_request(send_body=False)

    def _reject_method(self) -> None:
        if not self._check_host_header(send_body=True):
            return
        self._send_json_error(
            HTTPStatus.METHOD_NOT_ALLOWED,
            "Method not allowed",
            extra_headers={"Allow": "GET, HEAD"},
        )

    def do_POST(self) -> None:
        self._reject_method()

    def do_PUT(self) -> None:
        self._reject_method()

    def do_DELETE(self) -> None:
        self._reject_method()

    def do_PATCH(self) -> None:
        self._reject_method()

    def do_OPTIONS(self) -> None:
        self._reject_method()


class VizzServer:
    """Embeddable context-managed local HTTP server for vizz visualizations."""

    def __init__(self, httpd: _VizzHTTPServer, *, display_host: str) -> None:
        self._httpd = httpd
        self._display_host = display_host
        self._thread: threading.Thread | None = None
        self._lifecycle_lock = threading.Lock()
        self._closed = False

    @property
    def host(self) -> str:
        return self._display_host

    @property
    def port(self) -> int:
        return self._httpd.bound_port

    @property
    def url(self) -> str:
        return _format_server_url(self._display_host, self._httpd.bound_port)

    @property
    def mode(self) -> ServeMode:
        return self._httpd.vizz_state.mode

    @property
    def repo_root(self) -> Path:
        return self._httpd.vizz_state.repo_root

    def refresh(self) -> dict[str, Any]:
        """Trigger a thread-safe rescan/rebuild and return the updated dataset."""
        return self._httpd.vizz_state.refresh().dataset

    def start(self) -> VizzServer:
        """Start serving requests in a background daemon thread (idempotent)."""
        with self._lifecycle_lock:
            if self._closed:
                raise RuntimeError("Cannot start a closed VizzServer")
            if self._thread is None:
                thread = threading.Thread(
                    target=self._httpd.serve_forever,
                    kwargs={"poll_interval": 0.1},
                    name=f"vizz-serve-{self.port}",
                    daemon=True,
                )
                thread.start()
                self._thread = thread
        return self

    def serve_forever(self) -> None:
        """Serve requests synchronously on the current thread until interrupted or closed."""
        try:
            self._httpd.serve_forever(poll_interval=0.2)
        finally:
            self.close()

    def close(self) -> None:
        """Shut down the HTTP server and release its socket cleanly (idempotent)."""
        with self._lifecycle_lock:
            if self._closed:
                return
            self._closed = True
            thread = self._thread
            self._thread = None

        if thread is not None:
            self._httpd.shutdown()
            thread.join(timeout=5.0)
        self._httpd.server_close()

    def __enter__(self) -> VizzServer:
        return self.start()

    def __exit__(self, *_exc_info: object) -> None:
        self.close()


def create_server(
    repo_root: Path,
    *,
    host: str = DEFAULT_HOST,
    port: int = DEFAULT_PORT,
    mode: str = "atlas",
    data_json: Path | None = None,
    use_fdu: bool = True,
    fonts_dir: Path | None = None,
    quiet: bool = True,
) -> VizzServer:
    """Create and bind a local VizzServer without blocking or calling sys.exit."""
    if mode not in ("atlas", "mathlib"):
        raise ValueError(f"Invalid mode {mode!r}; expected 'atlas' or 'mathlib'")
    if not (0 <= port <= 65535):
        raise ValueError(f"Invalid port {port}; expected 0..65535")

    resolved_root = Path(repo_root).resolve()
    if not resolved_root.is_dir():
        raise FileNotFoundError(f"Directory not found: {resolved_root}")

    resolved_data_json: Path | None = None
    if data_json is not None:
        if mode != "mathlib":
            raise ValueError("data_json is only supported when mode='mathlib'")
        resolved_data_json = Path(data_json).resolve()
        if not resolved_data_json.is_file():
            raise FileNotFoundError(f"Data JSON file not found: {resolved_data_json}")

    web_root = web_dir().resolve(strict=True)
    state = _ServerState(
        repo_root=resolved_root,
        mode=mode,
        data_json=resolved_data_json,
        use_fdu=use_fdu,
        fonts_dir=fonts_dir,
        web_root=web_root,
    )

    bind_host = host.strip()
    if bind_host.startswith("[") and bind_host.endswith("]"):
        bind_host = bind_host[1:-1]
    enforce_loopback = _is_loopback_host(bind_host)

    httpd = _VizzHTTPServer(
        (bind_host, port),
        state,
        enforce_loopback_host=enforce_loopback,
        quiet=quiet,
    )
    display_host = "localhost" if bind_host.lower() == "localhost" else httpd.bound_host
    return VizzServer(httpd, display_host=display_host)


def serve_forever(
    repo_root: Path,
    *,
    host: str = DEFAULT_HOST,
    port: int = DEFAULT_PORT,
    mode: str = "atlas",
    data_json: Path | None = None,
    use_fdu: bool = True,
    fonts_dir: Path | None = None,
    open_browser: bool = True,
    quiet: bool = True,
) -> int:
    """Launch a foreground local vizz server, optionally opening a browser tab."""
    server = create_server(
        repo_root,
        host=host,
        port=port,
        mode=mode,
        data_json=data_json,
        use_fdu=use_fdu,
        fonts_dir=fonts_dir,
        quiet=quiet,
    )
    try:
        print(server.url, flush=True)
        if open_browser:
            try:
                webbrowser.open(server.url)
            except (webbrowser.Error, OSError) as exc:
                print(f"warning: could not launch browser: {exc}", file=sys.stderr, flush=True)
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down vizz server.", flush=True)
    finally:
        server.close()
    return 0
