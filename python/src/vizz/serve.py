"""Local HTTP server for interactive vizz visualizations with on-demand file loading.

Serves the 22-view God-View Repository Orientation Dossier (`mode="dossier"`,
default), the 6-plate Mathlib4 Code River Atlas (`mode="mathlib"`), or the
Cross-Ecosystem Dependency Graph Workbench (`mode="deps"`) directly over loopback
HTTP using Python's standard library (`http.server.ThreadingHTTPServer`), loading
full repository file contents on demand via `/api/file?path=<relpath>` instead of
gzipping the repository upfront.
"""

from __future__ import annotations

import contextlib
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
from collections.abc import Callable, Mapping
from dataclasses import dataclass, replace
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import MappingProxyType
from typing import Any, Literal, cast

import fdu

from vizz import (
    build_mathlib4_atlas,
    deps,
    extract_mathlib4,
    fonts,
    html_assets,
)
from vizz._assets import __version__, web_dir
from vizz.build_deps import (
    load_deps_json,
    render_live_deps_html,
    validate_deps_payload,
)
from vizz.build_dossier import (
    DOSSIER_SCRIPTS,
    WEB_KIT_SCRIPTS,
    dossier_script_names,
    render_live_dossier_html,
)
from vizz.extract_dossier import _is_secret_path, extract_dossier

ServeMode = Literal["dossier", "mathlib", "deps"]
DepsRefresher = Callable[[Path, deps.DepsOptions], deps.DepsGraph | dict[str, Any]]

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 0
MAX_FILE_BYTES = 2 * 1024 * 1024  # 2 MiB ceiling for on-demand /api/file reads
MAX_ASSET_BYTES = 4 * 1024 * 1024  # 4 MiB ceiling for static /assets/* reads
MAX_POST_BODY_BYTES = 64 * 1024  # 64 KiB ceiling for POST API bodies
MAX_CONCURRENT_REQUESTS = 32  # Bounded handler concurrency on ThreadingHTTPServer
MAX_KEEPALIVE_REQUESTS = 100  # Bounded requests per persistent HTTP/1.1 connection
DEFAULT_MATHLIB_EMBED_FILES = 180  # Preserves flagship .lean reader archive on Layer 2

LIVE_BRIDGE_ASSET_NAME = "_vizz_live_bridge.js"

ASSET_MIME_TYPES: dict[str, str] = {
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".woff2": "font/woff2",
}

DOSSIER_JS_FILES: tuple[str, ...] = (
    *WEB_KIT_SCRIPTS,
    *DOSSIER_SCRIPTS,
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
    "script-src 'self'; "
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
_BASE64_ARCHIVE_RE = re.compile(r"^[A-Za-z0-9+/=\s]+$")

_SUPPORTS_POSIX_DIR_FD = (
    os.name == "posix"
    and os.open in os.supports_dir_fd
    and hasattr(os, "O_DIRECTORY")
    and hasattr(os, "O_NOFOLLOW")
)

_LIVE_API_BRIDGE_JS = """window.__VIZZ_LIVE_API__ = "/api";
window.__VIZZ_DEPS_LIVE_API__ = "/api";
(function () {
  const MAX_CACHE_ENTRIES = 256;
  const MAX_CACHE_BYTES = 16 * 1024 * 1024;
  const cache = new Map();
  let cachedBytes = 0;

  function touchLru(key, value) {
    if (cache.has(key)) {
      const prev = cache.get(key);
      if (typeof prev === "string") cachedBytes -= prev.length * 2;
      cache.delete(key);
    }
    const entryBytes = value.length * 2;
    if (entryBytes > MAX_CACHE_BYTES) return;
    while (cache.size >= MAX_CACHE_ENTRIES || cachedBytes + entryBytes > MAX_CACHE_BYTES) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestVal = cache.get(oldestKey);
      cache.delete(oldestKey);
      if (typeof oldestVal === "string") cachedBytes -= oldestVal.length * 2;
    }
    cache.set(key, value);
    cachedBytes += entryBytes;
  }

  window.AtlasContentProvider = async function (ck) {
    if (typeof ck !== "string" || !ck) return null;
    if (cache.has(ck)) {
      const hit = cache.get(ck);
      cache.delete(ck);
      cache.set(ck, hit);
      return hit;
    }
    try {
      const res = await fetch(
        window.__VIZZ_LIVE_API__ + "/file?path=" + encodeURIComponent(ck),
        { credentials: "same-origin" }
      );
      if (!res.ok) return null;
      const text = await res.text();
      touchLru(ck, text);
      return text;
    } catch (_err) {
      return null;
    }
  };

  // Offline-only live Fontset switcher backed by read-only /api/fonts/* endpoints.
  const FONTSET_STORAGE_KEY = "vizz-fontset";
  let cssLoadPromise = Promise.resolve();
  let cssLoadPending = false;
  let activePendingHref = "";
  let stylesheetRevision = 0;
  let switchSequence = 0;
  let cancelPendingStylesheet = null;

  function bumpFontEpoch() {
    const cur = Number(window.__metabrowserFontEpoch);
    const next = (Number.isFinite(cur) && cur > 0 ? Math.trunc(cur) : 0) + 1;
    window.__metabrowserFontEpoch = next;
    return next;
  }

  function updateStylesheet(nextHref) {
    const link = document.getElementById("vizz-fontset-css");
    if (!link) {
      ++stylesheetRevision;
      cancelPendingStylesheet?.();
      cancelPendingStylesheet = null;
      activePendingHref = "";
      cssLoadPending = false;
      cssLoadPromise = Promise.resolve();
      return { promise: cssLoadPromise, changed: false };
    }
    if (cssLoadPending && activePendingHref === nextHref) {
      return { promise: cssLoadPromise, changed: false };
    }
    if (link.getAttribute("href") === nextHref) {
      if (cssLoadPending) {
        ++stylesheetRevision;
        cancelPendingStylesheet?.();
        cancelPendingStylesheet = null;
        activePendingHref = "";
        cssLoadPending = false;
        cssLoadPromise = Promise.resolve();
        return { promise: cssLoadPromise, changed: true };
      }
      return { promise: cssLoadPromise, changed: false };
    }
    const revision = ++stylesheetRevision;
    cancelPendingStylesheet?.();
    cancelPendingStylesheet = null;
    activePendingHref = nextHref;
    cssLoadPending = true;

    // Swap in a fresh <link rel="stylesheet"> per revision when DOM creation is available
    // so a queued load/error event from a superseded href can never settle a newer switch.
    const parent = link.parentNode;
    if (typeof document.createElement === "function" && parent) {
      const nextLink = document.createElement("link");
      nextLink.setAttribute("rel", "stylesheet");
      nextLink.setAttribute("href", nextHref);
      cssLoadPromise = new Promise((resolve) => {
        const cleanupListeners = () => {
          nextLink.removeEventListener("load", finish);
          nextLink.removeEventListener("error", finish);
        };
        const finish = () => {
          cleanupListeners();
          if (stylesheetRevision !== revision) {
            nextLink.parentNode?.removeChild(nextLink);
            resolve();
            return;
          }
          cssLoadPending = false;
          activePendingHref = "";
          cancelPendingStylesheet = null;
          const currentLink = document.getElementById("vizz-fontset-css");
          if (currentLink && currentLink !== nextLink) {
            currentLink.removeAttribute("id");
            currentLink.parentNode?.removeChild(currentLink);
          }
          nextLink.setAttribute("id", "vizz-fontset-css");
          resolve();
        };
        cancelPendingStylesheet = () => {
          cleanupListeners();
          nextLink.parentNode?.removeChild(nextLink);
          resolve();
        };
        nextLink.addEventListener("load", finish, { once: true });
        nextLink.addEventListener("error", finish, { once: true });
      });
      parent.insertBefore(nextLink, link.nextSibling);
      return { promise: cssLoadPromise, changed: true };
    }

    // Minimal DOM fallback when createElement/parentNode are unavailable.
    cssLoadPromise = new Promise((resolve) => {
      const finish = () => {
        link.removeEventListener("load", finish);
        link.removeEventListener("error", finish);
        if (stylesheetRevision === revision) {
          cssLoadPending = false;
          activePendingHref = "";
          cancelPendingStylesheet = null;
        }
        resolve();
      };
      cancelPendingStylesheet = () => {
        link.removeEventListener("load", finish);
        link.removeEventListener("error", finish);
        resolve();
      };
      link.addEventListener("load", finish, { once: true });
      link.addEventListener("error", finish, { once: true });
    });
    link.setAttribute("href", nextHref);
    return { promise: cssLoadPromise, changed: true };
  }

  function notifyFontsetChange(id, epoch, cssReady, seq) {
    const dispatch = () => {
      if (switchSequence !== seq) return;
      if (typeof CustomEvent !== "function" || typeof window.dispatchEvent !== "function") {
        return;
      }
      const currentEpoch = window.__metabrowserFontEpoch || epoch;
      window.dispatchEvent(
        new CustomEvent("vizz:fontset-change", { detail: { id, epoch: currentEpoch } })
      );
      window.dispatchEvent(
        new CustomEvent("metabrowser:fontset-change", { detail: { id, epoch: currentEpoch } })
      );
    };
    const awaitFonts = () => {
      if (switchSequence !== seq) return;
      const fontsReady = document.fonts && document.fonts.ready;
      if (fontsReady && typeof fontsReady.then === "function") {
        fontsReady.then(dispatch, dispatch);
      } else {
        dispatch();
      }
    };
    if (!cssLoadPending) {
      awaitFonts();
      return;
    }
    void cssReady.then(awaitFonts, awaitFonts);
  }

  let fontsetsCatalogPromise = null;
  let loadedCatalog = null;
  let loadedById = Object.create(null);

  function loadFontsetsCatalog() {
    if (!document.getElementById("vizz-fontset-css")) {
      return Promise.resolve(null);
    }
    if (!fontsetsCatalogPromise) {
      fontsetsCatalogPromise = fetch(window.__VIZZ_LIVE_API__ + "/fonts/fontsets", {
        credentials: "same-origin",
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((payload) => {
          if (!payload || !Array.isArray(payload.fontsets)) return null;
          const byId = Object.create(null);
          for (const f of payload.fontsets) {
            if (f && typeof f.id === "string") byId[f.id] = f;
          }
          loadedCatalog = payload;
          loadedById = byId;
          return payload;
        })
        .catch(() => null);
    }
    return fontsetsCatalogPromise;
  }

  function applyFontset(id, persist) {
    const meta = loadedById[id];
    if (!meta || (meta.status !== "cached" && meta.status !== "stale" && meta.status !== "system")) {
      return false;
    }
    const root = document.documentElement;
    const previousFont = root.getAttribute("data-app-font");
    root.setAttribute("data-app-font", id);
    if (persist) {
      try { localStorage.setItem(FONTSET_STORAGE_KEY, id); } catch (_e) {}
    }
    const nextHref =
      meta.cssUrl ||
      (window.__VIZZ_LIVE_API__ + "/fonts/fontsets/" + encodeURIComponent(id) + ".css");
    const cssSwap = updateStylesheet(nextHref);
    const changed = previousFont !== id || cssSwap.changed;
    const epoch = changed ? bumpFontEpoch() : (window.__metabrowserFontEpoch || 0);
    if (changed) {
      const seq = ++switchSequence;
      notifyFontsetChange(id, epoch, cssSwap.promise, seq);
    }
    return changed;
  }

  window.VizzLiveFonts = {
    storageKey: FONTSET_STORAGE_KEY,
    load: loadFontsetsCatalog,
    getCatalog: () => loadedCatalog,
    getCurrent: () =>
      document.documentElement.getAttribute("data-app-font") ||
      (loadedCatalog && (loadedCatalog.active || loadedCatalog.default)) ||
      "public",
    apply: (id, persist) => applyFontset(id, persist !== false),
  };

  function mountLiveFontsetControl() {
    if (!document.getElementById("vizz-fontset-css")) return;
    loadFontsetsCatalog()
      .then((payload) => {
        if (!payload || !Array.isArray(payload.fontsets)) return;
        const usable = payload.fontsets.filter(
          (f) => f && (f.status === "cached" || f.status === "stale" || f.status === "system")
        );
        if (usable.length < 2) return;
        const targetHost =
          document.querySelector(".deck .ctl-group") ||
          document.querySelector(".deps-deck .ctl-group") ||
          document.querySelector(".deck-row");
        if (targetHost && !document.getElementById("sel-fontset")) {
          const lbl = document.createElement("span");
          lbl.className = "ctl-lbl";
          lbl.textContent = "Fontset";
          const sel = document.createElement("select");
          sel.className = "select";
          sel.id = "sel-fontset";
          sel.setAttribute("aria-label", "Select interface fontset");
          const current = document.documentElement.getAttribute("data-app-font") || payload.active || payload.default || "public";
          for (const f of payload.fontsets) {
            const opt = document.createElement("option");
            opt.value = f.id;
            const ready = f.status === "cached" || f.status === "stale" || f.status === "system";
            opt.textContent = ready ? f.label : f.label + " (not cached)";
            opt.disabled = !ready;
            if (!ready) opt.title = "Run: vizz fonts pull " + f.id;
            if (f.id === current) opt.selected = true;
            sel.appendChild(opt);
          }
          sel.addEventListener("change", () => applyFontset(sel.value, true));
          const themeBtn = document.getElementById("btn-theme");
          if (themeBtn && themeBtn.parentNode === targetHost) {
            targetHost.insertBefore(lbl, themeBtn);
            targetHost.insertBefore(sel, themeBtn);
          } else {
            targetHost.appendChild(lbl);
            targetHost.appendChild(sel);
          }
          try {
            const saved = localStorage.getItem(FONTSET_STORAGE_KEY);
            if (saved && loadedById[saved] && saved !== current) {
              let savedOpt = null;
              const opts = sel.options || [];
              for (let i = 0; i < opts.length; i += 1) {
                if (opts[i] && opts[i].value === saved && !opts[i].disabled) {
                  savedOpt = opts[i];
                  break;
                }
              }
              if (savedOpt) {
                sel.value = saved;
                applyFontset(saved, false);
              }
            }
          } catch (_e) {}
        }
      })
      .catch(() => {});
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountLiveFontsetControl, { once: true });
  } else {
    mountLiveFontsetControl();
  }
})();
"""
_LIVE_API_BRIDGE_BYTES = _LIVE_API_BRIDGE_JS.encode("utf-8")

_OVERLOADED_BODY = json.dumps(
    {"error": "Service temporarily unavailable"}, separators=(",", ":")
).encode("utf-8")
_OVERLOADED_RESPONSE = (
    b"HTTP/1.1 503 Service Unavailable\r\n"
    b"Server: vizz\r\n"
    b"Content-Type: application/json; charset=utf-8\r\n"
    + f"Content-Length: {len(_OVERLOADED_BODY)}\r\n".encode("ascii")
    + b"X-Content-Type-Options: nosniff\r\n"
    b"Cache-Control: no-store\r\n"
    b"Referrer-Policy: no-referrer\r\n"
    + f"Content-Security-Policy: {CONTENT_SECURITY_POLICY}\r\n".encode("ascii")
    + b"Retry-After: 1\r\n"
    b"Connection: close\r\n\r\n" + _OVERLOADED_BODY
)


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
    allowed_files: frozenset[str]
    synthetic_files: Mapping[str, bytes]
    deps_payload: dict[str, Any] | None = None
    deps_bytes: bytes | None = None


class _InFlightRefresh:
    """Single-flight coordination state shared by concurrent ?refresh=1 callers."""

    def __init__(self) -> None:
        self.done = threading.Event()
        self.snapshot: _DatasetSnapshot | None = None
        self.error: BaseException | None = None


def _strip_ipv6_brackets(host: str) -> str:
    stripped = host.strip()
    if stripped.startswith("[") and stripped.endswith("]"):
        return stripped[1:-1]
    return stripped


def _is_loopback_host(host: str) -> bool:
    """Return True when the host targets the local loopback interface."""
    normalized = host.strip().lower()
    if normalized in ("localhost", "localhost.", "127.0.0.1", "::1", "[::1]"):
        return True
    stripped = _strip_ipv6_brackets(normalized)
    if "%" in stripped:
        return False
    try:
        addr = ipaddress.ip_address(stripped)
    except ValueError:
        return False
    if addr.is_loopback:
        return True
    return (
        isinstance(addr, ipaddress.IPv6Address)
        and addr.ipv4_mapped is not None
        and addr.ipv4_mapped.is_loopback
    )


def _is_ipv6_host(host: str) -> bool:
    """Return True when host is a literal IPv6 address."""
    stripped = _strip_ipv6_brackets(host)
    if "%" in stripped:
        return False
    try:
        return isinstance(ipaddress.ip_address(stripped), ipaddress.IPv6Address)
    except ValueError:
        return False


def _is_unspecified_host(host: str) -> bool:
    """Return True for wildcard bind addresses such as 0.0.0.0 or ::."""
    stripped = _strip_ipv6_brackets(host)
    if "%" in stripped:
        return False
    try:
        return ipaddress.ip_address(stripped).is_unspecified
    except ValueError:
        return False


def _allowed_loopback_hosts(bound_host: str) -> frozenset[str]:
    """Return the exact set of allowed Host header authorities for a loopback bind."""
    allowed: set[str] = {"localhost", "localhost.", "127.0.0.1", "[::1]"}
    stripped = _strip_ipv6_brackets(bound_host)
    try:
        addr = ipaddress.ip_address(stripped)
    except ValueError:
        if stripped:
            allowed.add(stripped.lower())
        return frozenset(allowed)
    if isinstance(addr, ipaddress.IPv6Address):
        allowed.add(f"[{addr.compressed}]")
        if addr.ipv4_mapped is not None and addr.ipv4_mapped.is_loopback:
            allowed.add(str(addr.ipv4_mapped))
    else:
        allowed.add(str(addr))
    return frozenset(allowed)


def _parse_host_authority(raw: str) -> tuple[str, str | None] | None:
    """Parse an HTTP Host/Origin authority into (canonical_host, optional_port)."""
    if (
        not raw
        or "@" in raw
        or "/" in raw
        or any(ch.isspace() or ord(ch) < 0x20 or ord(ch) == 0x7F for ch in raw)
    ):
        return None

    if raw.startswith("["):
        close_idx = raw.find("]")
        if close_idx <= 1:
            return None
        ipv6_part = raw[1:close_idx]
        if "%" in ipv6_part:
            return None
        try:
            addr = ipaddress.IPv6Address(ipv6_part)
        except ValueError:
            return None
        rest = raw[close_idx + 1 :]
        if rest == "":
            return f"[{addr.compressed}]", None
        if rest.startswith(":"):
            port_str = rest[1:]
            if not port_str or not port_str.isascii() or not port_str.isdigit():
                return None
            return f"[{addr.compressed}]", port_str
        return None

    if raw.count(":") > 1:
        return None
    if ":" in raw:
        host_part, port_str = raw.split(":", 1)
        if not host_part or not port_str or not port_str.isascii() or not port_str.isdigit():
            return None
        return host_part.lower(), port_str
    return raw.lower(), None


def _validate_loopback_host_header(
    host_headers: list[str] | None,
    bound_port: int,
    allowed_hosts: frozenset[str] | None = None,
    *,
    require_port: bool = False,
) -> bool:
    """Strictly validate HTTP Host header against allowed loopback hosts and bound port.

    Portless loopback Host headers (e.g. `Host: 127.0.0.1`) are accepted when
    `require_port=False` to accommodate non-browser local HTTP clients; browsers
    always include `:port` for non-80 ports, and `Origin` checks set `require_port=True`
    whenever `bound_port != 80`.
    """
    if not host_headers or len(host_headers) != 1:
        return False
    parsed = _parse_host_authority(host_headers[0].strip())
    if parsed is None:
        return False
    host_key, port_str = parsed
    if port_str is None:
        if require_port:
            return False
    elif port_str != str(bound_port):
        return False
    allowed = (
        allowed_hosts
        if allowed_hosts is not None
        else frozenset({"localhost", "localhost.", "127.0.0.1", "[::1]"})
    )
    return host_key in allowed


def _validate_origin_header(
    origin: str,
    *,
    bound_port: int,
    enforce_loopback: bool,
    allowed_loopback_hosts: frozenset[str],
    request_host_headers: list[str] | None,
) -> bool:
    """Validate an HTTP Origin header matches this server's same-origin HTTP authority."""
    raw = origin.strip()
    if (
        not raw
        or raw.lower() == "null"
        or any(ch.isspace() or ord(ch) < 0x20 or ord(ch) == 0x7F for ch in raw)
    ):
        return False
    parsed = urllib.parse.urlsplit(raw)
    if (
        parsed.scheme.lower() != "http"
        or not parsed.netloc
        or parsed.path != ""
        or parsed.query != ""
        or parsed.fragment != ""
        or parsed.username is not None
        or parsed.password is not None
    ):
        return False
    if enforce_loopback:
        return _validate_loopback_host_header(
            [parsed.netloc],
            bound_port,
            allowed_loopback_hosts,
            require_port=(bound_port != 80),
        )
    if not request_host_headers or len(request_host_headers) != 1:
        return False
    origin_auth = _parse_host_authority(parsed.netloc)
    req_auth = _parse_host_authority(request_host_headers[0].strip())
    return origin_auth is not None and req_auth is not None and origin_auth == req_auth


_FORBIDDEN_POST_FORM_CONTENT_TYPES: frozenset[str] = frozenset(
    {
        "application/x-www-form-urlencoded",
        "multipart/form-data",
        "text/plain",
    }
)


def _validate_referer_header(
    referer: str,
    *,
    bound_port: int,
    enforce_loopback: bool,
    allowed_loopback_hosts: frozenset[str],
    request_host_headers: list[str] | None,
) -> bool:
    """Validate an HTTP Referer URL shares this server's same-origin HTTP authority."""
    raw = referer.strip()
    if not raw or any(ch.isspace() or ord(ch) < 0x20 or ord(ch) == 0x7F for ch in raw):
        return False
    parsed = urllib.parse.urlsplit(raw)
    if (
        parsed.scheme.lower() != "http"
        or not parsed.netloc
        or parsed.username is not None
        or parsed.password is not None
    ):
        return False
    return _validate_origin_header(
        f"{parsed.scheme.lower()}://{parsed.netloc}",
        bound_port=bound_port,
        enforce_loopback=enforce_loopback,
        allowed_loopback_hosts=allowed_loopback_hosts,
        request_host_headers=request_host_headers,
    )


def _format_server_url(host: str, port: int) -> str:
    """Format a clean HTTP base URL for IPv4, hostname, or IPv6 binds."""
    if _is_ipv6_host(host):
        bare = _strip_ipv6_brackets(host)
        return f"http://[{bare}]:{port}/"
    return f"http://{host}:{port}/"


def _validate_and_split_rel_path(rel_path: str) -> tuple[str, tuple[str, ...]]:
    """Validate a canonical POSIX relative path and reject traversal, absolutes, and .git."""
    if not rel_path or "\x00" in rel_path:
        raise _HttpError(HTTPStatus.BAD_REQUEST, "Invalid or empty file path")
    if (
        "\\" in rel_path
        or rel_path.startswith("/")
        or (len(rel_path) >= 2 and rel_path[1] == ":")
        or Path(rel_path).is_absolute()
    ):
        raise _HttpError(HTTPStatus.FORBIDDEN, "Path traversal or absolute path is forbidden")

    parts = rel_path.split("/")
    for part in parts:
        if part == "..":
            raise _HttpError(HTTPStatus.FORBIDDEN, "Path traversal or absolute path is forbidden")
        if part in ("", "."):
            raise _HttpError(HTTPStatus.FORBIDDEN, "Non-canonical file path is forbidden")
        if part.lower() == ".git":
            raise _HttpError(HTTPStatus.FORBIDDEN, "Access to .git paths is forbidden")

    return "/".join(parts), tuple(parts)


def _canonicalize_indexed_path(raw: str) -> str | None:
    """Normalize an indexed dataset path; return None for any unsafe or .git path."""
    if not raw or "\x00" in raw or "\\" in raw or raw.startswith("/"):
        return None
    if len(raw) >= 2 and raw[1] == ":":
        return None
    cleaned = raw[2:] if raw.startswith("./") else raw
    try:
        canonical, _parts = _validate_and_split_rel_path(cleaned)
    except _HttpError:
        return None
    return canonical


def _collect_dossier_allowed(dossier: dict[str, Any]) -> frozenset[str]:
    """Extract canonical, non-secret allowed repo paths from a vizz.dossier/2 payload."""
    allowed: set[str] = set()
    raw_files = dossier.get("files")
    if not isinstance(raw_files, list):
        return frozenset()
    for raw_entry in cast(list[Any], raw_files):
        if not isinstance(raw_entry, dict):
            continue
        entry = cast(dict[str, Any], raw_entry)
        raw_path = entry.get("path")
        if isinstance(raw_path, str):
            canonical = _canonicalize_indexed_path(raw_path)
            if canonical is not None and not _is_secret_path(canonical):
                allowed.add(canonical)
    return frozenset(allowed)


def _collect_mathlib_allowed(files_list: list[Any]) -> frozenset[str]:
    """Extract canonical allowed .lean relative paths from mathlib dataset['files'] rows."""
    allowed: set[str] = set()
    for row in files_list:
        candidate: Any = None
        if isinstance(row, (list, tuple)):
            seq = cast(list[Any] | tuple[Any, ...], row)
            if len(seq) >= 2:
                candidate = seq[1]
        elif isinstance(row, dict):
            row_dict = cast(dict[str, Any], row)
            candidate = row_dict.get("p")
        if isinstance(candidate, str):
            canonical = _canonicalize_indexed_path(candidate)
            if canonical is not None:
                allowed.add(canonical)
    return frozenset(allowed)


def _read_optional_mathlib_archive(data_json_path: Path) -> str:
    """Read and validate an optional sibling .content.gz.b64 archive beside a mathlib data JSON."""
    arch_path = data_json_path.with_suffix(".content.gz.b64")
    if not arch_path.is_file():
        return ""
    content_gz_b64 = arch_path.read_text(encoding="ascii").strip()
    if not content_gz_b64:
        return ""
    if _BASE64_ARCHIVE_RE.fullmatch(content_gz_b64) is None:
        raise ValueError(f"Invalid base64 characters in content archive: {arch_path.name}")
    if "</script" in content_gz_b64.lower():
        raise ValueError(f"Invalid closing script sequence in content archive: {arch_path.name}")
    return content_gz_b64


def _render_live_mathlib_html(
    data: dict[str, Any],
    fonts_dir: Path | None,
    *,
    fontset: str | Path | None = None,
    font_cache: Path | None = None,
    content_gz_b64: str = "",
) -> str:
    """Render the live 6-plate Mathlib4 atlas HTML referencing /assets/* and /api/fonts/*."""
    entry = fonts.resolve_fontset(fontset, cache_dir=font_cache)
    use_legacy_inline = (
        entry.status == "not_cached"
        and fonts_dir is not None
        and html_assets.discover_fonts_dir(fonts_dir) is not None
    )
    font_css = ""
    if use_legacy_inline:
        font_css, _font_desc = html_assets.resolve_embedded_font_css(
            fontset=fontset, font_cache=font_cache, fonts_dir=fonts_dir
        )
        if "</style" in font_css.lower():
            raise ValueError("Embedded font CSS contains a closing </style tag sequence")
    extra_css = build_mathlib4_atlas.MATHLIB_EXTRA_CSS
    if "</style" in extra_css.lower():
        raise ValueError("Mathlib extra CSS contains a closing </style tag sequence")
    if content_gz_b64 and (
        _BASE64_ARCHIVE_RE.fullmatch(content_gz_b64) is None or "</script" in content_gz_b64.lower()
    ):
        raise ValueError("Invalid mathlib content archive payload")

    style_block = "<style>\n__BASE_CSS__\n__FONTS_CSS__\n__EXTRA_CSS__\n</style>"
    script_block = "<script>\n__JS_BUNDLE__\n</script>"
    if build_mathlib4_atlas.HTML_TEMPLATE.count(style_block) != 1:
        raise ValueError("Expected mathlib HTML template style block exactly once")
    if build_mathlib4_atlas.HTML_TEMPLATE.count(script_block) != 1:
        raise ValueError("Expected mathlib HTML template script block exactly once")

    font_link = (
        ""
        if use_legacy_inline
        else f'<link rel="stylesheet" id="vizz-fontset-css" href="{entry.css_url}" />\n'
    )
    css_tags = (
        '<link rel="stylesheet" href="/assets/atlas.css" />\n'
        f"{font_link}"
        "<style>\n__FONTS_CSS__\n__EXTRA_CSS__\n</style>"
    )
    js_tags = "\n".join(
        [
            f'<script src="/assets/{LIVE_BRIDGE_ASSET_NAME}"></script>',
            *(f'<script src="/assets/{fn}"></script>' for fn in MATHLIB_JS_FILES),
        ]
    )

    live_template = (
        build_mathlib4_atlas.HTML_TEMPLATE.replace(
            '<html lang="en" data-theme="light">',
            f'<html lang="en" data-theme="light" data-app-font="{entry.id}">',
            1,
        )
        .replace(style_block, css_tags, 1)
        .replace(script_block, js_tags, 1)
    )

    raw_data = json.dumps(data, separators=(",", ":"))
    repl_map = {
        "__FONTS_CSS__": font_css,
        "__EXTRA_CSS__": extra_css,
        "__DATA_JSON__": html_assets.escape_json_script(raw_data),
        "__CONTENT_GZ_B64__": content_gz_b64,
    }
    for tok in repl_map:
        if live_template.count(tok) != 1:
            raise ValueError(f"Expected live mathlib template placeholder {tok} exactly once")

    token_re = re.compile("|".join(re.escape(tok) for tok in repl_map))
    return token_re.sub(lambda m: repl_map[m.group(0)], live_template)


def _open_repo_file_posix(repo_root: Path, parts: tuple[str, ...]) -> int:
    """Open a repo file by walking each path segment via dir_fd + O_NOFOLLOW (TOCTOU-free)."""
    dir_flags = os.O_RDONLY | os.O_DIRECTORY | getattr(os, "O_CLOEXEC", 0)
    step_dir_flags = dir_flags | os.O_NOFOLLOW
    leaf_flags = (
        os.O_RDONLY
        | os.O_NOFOLLOW
        | getattr(os, "O_NONBLOCK", 0)
        | getattr(os, "O_CLOEXEC", 0)
        | getattr(os, "O_BINARY", 0)
    )
    try:
        cur_fd = os.open(repo_root, dir_flags)
    except PermissionError as exc:
        raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
    except OSError as exc:
        raise _HttpError(HTTPStatus.FORBIDDEN, "Repository root unavailable") from exc

    try:
        for part in parts[:-1]:
            try:
                next_fd = os.open(part, step_dir_flags, dir_fd=cur_fd)
            except FileNotFoundError as exc:
                raise _HttpError(HTTPStatus.NOT_FOUND, "File not found") from exc
            except PermissionError as exc:
                raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
            except NotADirectoryError as exc:
                # BSD/macOS returns ENOTDIR (rather than ELOOP) for O_DIRECTORY | O_NOFOLLOW
                # on an intermediate symlink; distinguish symlinks (403) from regular files (404).
                # Use os.stat(..., follow_symlinks=False) rather than os.lstat because Python 3.12
                # lists os.stat (not os.lstat) in os.supports_dir_fd on macOS.
                if os.stat in os.supports_dir_fd and os.stat in os.supports_follow_symlinks:
                    try:
                        st = os.stat(part, dir_fd=cur_fd, follow_symlinks=False)
                    except PermissionError as perm_exc:
                        raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from perm_exc
                    except OSError:
                        st = None
                    if st is not None and stat.S_ISLNK(st.st_mode):
                        raise _HttpError(
                            HTTPStatus.FORBIDDEN, "Symlinks are not permitted"
                        ) from exc
                raise _HttpError(HTTPStatus.NOT_FOUND, "File not found") from exc
            except OSError as exc:
                if exc.errno in (errno.ELOOP, getattr(errno, "EMLINK", -1)):
                    raise _HttpError(HTTPStatus.FORBIDDEN, "Symlinks are not permitted") from exc
                if exc.errno in (errno.EACCES, errno.EPERM):
                    raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
                if exc.errno == errno.ENOENT:
                    raise _HttpError(HTTPStatus.NOT_FOUND, "File not found") from exc
                raise _HttpError(HTTPStatus.FORBIDDEN, "Unable to open file") from exc

            old_fd = cur_fd
            cur_fd = next_fd
            os.close(old_fd)

        leaf = parts[-1]
        try:
            return os.open(leaf, leaf_flags, dir_fd=cur_fd)
        except FileNotFoundError as exc:
            raise _HttpError(HTTPStatus.NOT_FOUND, "File not found") from exc
        except PermissionError as exc:
            raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
        except IsADirectoryError as exc:
            raise _HttpError(HTTPStatus.FORBIDDEN, "Only regular files may be served") from exc
        except OSError as exc:
            if exc.errno in (errno.ELOOP, getattr(errno, "EMLINK", -1)):
                raise _HttpError(HTTPStatus.FORBIDDEN, "Symlinks are not permitted") from exc
            if exc.errno in (errno.EISDIR, errno.ENXIO, errno.ENODEV):
                raise _HttpError(HTTPStatus.FORBIDDEN, "Only regular files may be served") from exc
            if exc.errno in (errno.EACCES, errno.EPERM):
                raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
            raise _HttpError(HTTPStatus.FORBIDDEN, "Unable to open file") from exc
    finally:
        if cur_fd >= 0:
            os.close(cur_fd)


def _open_repo_file_fallback(repo_root: Path, parts: tuple[str, ...]) -> int:
    """Fallback containment + O_NOFOLLOW open for platforms without POSIX dir_fd/O_DIRECTORY."""
    try:
        root_resolved = repo_root.resolve(strict=True)
    except PermissionError as exc:
        raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
    except OSError as exc:
        raise _HttpError(HTTPStatus.FORBIDDEN, "Repository root unavailable") from exc

    cur = root_resolved
    for part in parts:
        cur = cur / part
        try:
            if cur.is_symlink():
                raise _HttpError(HTTPStatus.FORBIDDEN, "Symlinks are not permitted")
        except PermissionError as exc:
            raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
        except OSError as exc:
            raise _HttpError(HTTPStatus.NOT_FOUND, "File not found") from exc

    try:
        resolved = cur.resolve(strict=True)
    except FileNotFoundError as exc:
        raise _HttpError(HTTPStatus.NOT_FOUND, "File not found") from exc
    except PermissionError as exc:
        raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
    except OSError as exc:
        raise _HttpError(HTTPStatus.NOT_FOUND, "File not found") from exc

    if not resolved.is_relative_to(root_resolved):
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
        return os.open(resolved, open_flags)
    except FileNotFoundError as exc:
        raise _HttpError(HTTPStatus.NOT_FOUND, "File not found") from exc
    except PermissionError as exc:
        raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
    except OSError as exc:
        if exc.errno == errno.ELOOP:
            raise _HttpError(HTTPStatus.FORBIDDEN, "Symlinks are not permitted") from exc
        if exc.errno in (errno.EACCES, errno.EPERM):
            raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
        raise _HttpError(HTTPStatus.FORBIDDEN, "Unable to open file") from exc


def _read_repo_file(repo_root: Path, rel_path: str) -> bytes:
    """Safely read a regular UTF-8 text file contained strictly inside repo_root."""
    _canonical_rel, parts = _validate_and_split_rel_path(rel_path)

    if _SUPPORTS_POSIX_DIR_FD:
        fd = _open_repo_file_posix(repo_root, parts)
    else:
        fd = _open_repo_file_fallback(repo_root, parts)

    try:
        fst = os.fstat(fd)
    except OSError as exc:
        os.close(fd)
        raise _HttpError(HTTPStatus.FORBIDDEN, "Unable to inspect file") from exc
    if not stat.S_ISREG(fst.st_mode):
        os.close(fd)
        raise _HttpError(HTTPStatus.FORBIDDEN, "Only regular files may be served")
    if fst.st_size > MAX_FILE_BYTES:
        os.close(fd)
        raise _HttpError(
            HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
            f"File exceeds maximum size of {MAX_FILE_BYTES} bytes",
        )

    try:
        fh = os.fdopen(fd, "rb")
    except Exception:
        os.close(fd)
        raise

    with fh:
        try:
            raw = fh.read(MAX_FILE_BYTES + 1)
        except PermissionError as exc:
            raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
        except OSError as exc:
            raise _HttpError(HTTPStatus.FORBIDDEN, "Unable to read file") from exc

    if len(raw) > MAX_FILE_BYTES:
        raise _HttpError(
            HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
            f"File exceeds maximum size of {MAX_FILE_BYTES} bytes",
        )
    if b"\x00" in raw:
        raise _HttpError(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, "Binary files are not supported")

    encoded = raw.decode("utf-8", errors="replace").encode("utf-8")
    if len(encoded) > MAX_FILE_BYTES:
        raise _HttpError(
            HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
            f"File exceeds maximum size of {MAX_FILE_BYTES} bytes",
        )
    return encoded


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

    leaf_flags = (
        os.O_RDONLY
        | getattr(os, "O_NOFOLLOW", 0)
        | getattr(os, "O_NONBLOCK", 0)
        | getattr(os, "O_CLOEXEC", 0)
        | getattr(os, "O_BINARY", 0)
    )

    if _SUPPORTS_POSIX_DIR_FD:
        dir_flags = os.O_RDONLY | os.O_DIRECTORY | getattr(os, "O_CLOEXEC", 0)
        try:
            dir_fd = os.open(web_root, dir_flags)
        except OSError as exc:
            raise _HttpError(HTTPStatus.NOT_FOUND, "Asset not found") from exc
        try:
            try:
                fd = os.open(filename, leaf_flags, dir_fd=dir_fd)
            except FileNotFoundError as exc:
                raise _HttpError(HTTPStatus.NOT_FOUND, "Asset not found") from exc
            except PermissionError as exc:
                raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
            except IsADirectoryError as exc:
                raise _HttpError(HTTPStatus.FORBIDDEN, "Only regular files may be served") from exc
            except OSError as exc:
                if exc.errno in (errno.ELOOP, getattr(errno, "EMLINK", -1)):
                    raise _HttpError(HTTPStatus.FORBIDDEN, "Symlinks are not permitted") from exc
                if exc.errno in (errno.EISDIR, errno.ENXIO, errno.ENODEV):
                    raise _HttpError(
                        HTTPStatus.FORBIDDEN, "Only regular files may be served"
                    ) from exc
                raise _HttpError(HTTPStatus.NOT_FOUND, "Asset not found") from exc
        finally:
            os.close(dir_fd)
    else:
        candidate = web_root / filename
        try:
            if candidate.is_symlink():
                raise _HttpError(HTTPStatus.FORBIDDEN, "Symlinks are not permitted")
            resolved = candidate.resolve(strict=True)
        except _HttpError:
            raise
        except PermissionError as exc:
            raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
        except OSError as exc:
            raise _HttpError(HTTPStatus.NOT_FOUND, "Asset not found") from exc

        if resolved.parent != web_root:
            raise _HttpError(HTTPStatus.NOT_FOUND, "Asset not found")
        try:
            fd = os.open(resolved, leaf_flags)
        except FileNotFoundError as exc:
            raise _HttpError(HTTPStatus.NOT_FOUND, "Asset not found") from exc
        except PermissionError as exc:
            raise _HttpError(HTTPStatus.FORBIDDEN, "Permission denied") from exc
        except OSError as exc:
            if exc.errno == errno.ELOOP:
                raise _HttpError(HTTPStatus.FORBIDDEN, "Symlinks are not permitted") from exc
            raise _HttpError(HTTPStatus.NOT_FOUND, "Asset not found") from exc

    try:
        fst = os.fstat(fd)
    except OSError as exc:
        os.close(fd)
        raise _HttpError(HTTPStatus.NOT_FOUND, "Asset not found") from exc
    if not stat.S_ISREG(fst.st_mode):
        os.close(fd)
        raise _HttpError(HTTPStatus.FORBIDDEN, "Only regular files may be served")
    if fst.st_size > MAX_ASSET_BYTES:
        os.close(fd)
        raise _HttpError(
            HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
            f"Asset exceeds maximum size of {MAX_ASSET_BYTES} bytes",
        )

    try:
        fh = os.fdopen(fd, "rb")
    except Exception:
        os.close(fd)
        raise

    with fh:
        try:
            data = fh.read(MAX_ASSET_BYTES + 1)
        except OSError as exc:
            raise _HttpError(HTTPStatus.NOT_FOUND, "Asset not found") from exc

    if len(data) > MAX_ASSET_BYTES:
        raise _HttpError(
            HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
            f"Asset exceeds maximum size of {MAX_ASSET_BYTES} bytes",
        )
    return data, mime


class _ServerState:
    """Thread-safe dataset and rendered-HTML state owned by a VizzServer instance."""

    def __init__(
        self,
        *,
        repo_root: Path,
        mode: ServeMode,
        data_json: Path | None,
        overlay_path: Path | None = None,
        query_github: bool = False,
        use_fdu: bool,
        fontset: str | Path | None = None,
        font_cache: Path | None = None,
        fonts_dir: Path | None,
        web_root: Path,
        include_deps: bool = False,
        deps_options: deps.DepsOptions | None = None,
        deps_json: Path | None = None,
        deps_refresher: DepsRefresher | None = None,
    ) -> None:
        self.repo_root = repo_root
        self.mode: ServeMode = mode
        self.data_json = data_json
        self.overlay_path = overlay_path
        self.query_github = query_github
        self.use_fdu = use_fdu
        self.fontset = fontset
        self.font_cache = font_cache
        self.fonts_dir = fonts_dir
        self.web_root = web_root
        self.include_deps = include_deps
        self.deps_options = deps_options
        self.deps_json = deps_json
        self.deps_refresher = deps_refresher
        self._state_lock = threading.Lock()
        self._snapshot_write_lock = threading.Lock()
        self._refresh_lock = threading.Lock()
        self._in_flight_refresh: _InFlightRefresh | None = None
        self._advisory_refresh_lock = threading.Lock()
        self._in_flight_advisory_refresh: _InFlightRefresh | None = None
        self._snapshot = self._build_snapshot()

    @property
    def deps_offline(self) -> bool:
        return bool(self.deps_options.offline) if self.deps_options is not None else False

    def _render_deps_live_html(self, payload: dict[str, Any]) -> str:
        entry = fonts.resolve_fontset(self.fontset, cache_dir=self.font_cache)
        use_legacy_inline = (
            entry.status == "not_cached"
            and self.fonts_dir is not None
            and html_assets.discover_fonts_dir(self.fonts_dir) is not None
        )
        inline_font_css: str | None = None
        if use_legacy_inline:
            inline_font_css, _font_desc = html_assets.resolve_embedded_font_css(
                fontset=self.fontset,
                font_cache=self.font_cache,
                fonts_dir=self.fonts_dir,
            )
        return render_live_deps_html(
            payload,
            fontset_id=entry.id,
            fontset_etag=entry.etag,
            inline_font_css=inline_font_css,
        )

    def _build_deps_snapshot(self, payload: dict[str, Any]) -> _DatasetSnapshot:
        validated = validate_deps_payload(payload)
        fdu_version = str(getattr(fdu, "__version__", "unknown"))
        nodes_raw = validated.get("nodes")
        node_count = len(cast(dict[str, Any], nodes_raw)) if isinstance(nodes_raw, dict) else 0
        repo_name_raw = validated.get("repoName")
        display_name = (
            repo_name_raw
            if isinstance(repo_name_raw, str) and repo_name_raw.strip()
            else (self.repo_root.name or "Repository")
        )
        meta: dict[str, Any] = {
            "name": display_name,
            "mode": "deps",
            "vizzVersion": __version__,
            "fduVersion": fdu_version,
            "datasets": ["deps"],
            "fileCount": 0,
            "nodeCount": node_count,
            "offline": self.deps_offline,
        }
        dataset_bytes = json.dumps(validated, separators=(",", ":"), ensure_ascii=False).encode(
            "utf-8"
        )
        meta_bytes = json.dumps(meta, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        html_bytes = self._render_deps_live_html(validated).encode("utf-8")
        empty_deps_synthetic: dict[str, bytes] = {}
        return _DatasetSnapshot(
            dataset=validated,
            dataset_bytes=dataset_bytes,
            meta=meta,
            meta_bytes=meta_bytes,
            html_bytes=html_bytes,
            allowed_files=frozenset(),
            synthetic_files=MappingProxyType(empty_deps_synthetic),
            deps_payload=validated,
            deps_bytes=dataset_bytes,
        )

    def _render_dossier_live_html(self, dataset: dict[str, Any]) -> str:
        has_deps = isinstance(dataset.get("externalDeps"), dict)
        return render_live_dossier_html(
            dataset,
            fontset=self.fontset,
            font_cache=self.font_cache,
            fonts_dir=self.fonts_dir,
            script_urls=[
                f"/assets/{LIVE_BRIDGE_ASSET_NAME}",
                *(f"/assets/{fn}" for fn in dossier_script_names(include_deps=has_deps)),
            ],
        )

    def _build_snapshot(self) -> _DatasetSnapshot:
        fdu_version = str(getattr(fdu, "__version__", "unknown"))
        if self.mode == "deps":
            if self.deps_json is not None:
                payload = load_deps_json(self.deps_json)
            else:
                payload = deps.extract_deps(
                    self.repo_root,
                    options=self.deps_options,
                ).to_dict()
            return self._build_deps_snapshot(payload)

        deps_payload: dict[str, Any] | None = None
        deps_bytes: bytes | None = None
        if self.mode == "dossier":
            dataset = extract_dossier(
                self.repo_root,
                overlay_path=self.overlay_path,
                include_github=self.query_github,
                content_mode="none",
                include_deps=self.include_deps,
                deps_options=self.deps_options if self.include_deps else None,
            )
            raw_ext_deps = dataset.get("externalDeps") if self.include_deps else None
            if isinstance(raw_ext_deps, dict):
                deps_payload = validate_deps_payload(raw_ext_deps, source="dossier.externalDeps")
                deps_bytes = json.dumps(
                    deps_payload, separators=(",", ":"), ensure_ascii=False
                ).encode("utf-8")
            html = self._render_dossier_live_html(dataset)
            datasets_list = ["dossier", "deps"] if deps_payload is not None else ["dossier"]
            raw_dossier_files = dataset.get("files")
            dossier_files: list[Any] = (
                cast(list[Any], raw_dossier_files) if isinstance(raw_dossier_files, list) else []
            )
            file_count = len(dossier_files)
            allowed_files = _collect_dossier_allowed(dataset)
            empty_dossier_synthetic: dict[str, bytes] = {}
            synthetic_files: Mapping[str, bytes] = MappingProxyType(empty_dossier_synthetic)
        else:
            content_gz_b64 = ""
            if self.data_json is not None:
                try:
                    raw_text = self.data_json.read_text(encoding="utf-8")
                    parsed = json.loads(raw_text)
                except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                    raise ValueError(f"Invalid JSON in {self.data_json.name}: {exc}") from exc
                if not isinstance(parsed, dict):
                    raise ValueError(f"Expected JSON object in {self.data_json.name}")
                dataset = cast(dict[str, Any], parsed)
                content_gz_b64 = _read_optional_mathlib_archive(self.data_json)
            else:
                with tempfile.TemporaryDirectory(prefix="vizz-serve-mathlib-") as tmp:
                    out_json = Path(tmp) / "mathlib4-data.json"
                    dataset = extract_mathlib4.extract_mathlib4(
                        self.repo_root,
                        out_json,
                        max_embed_files=DEFAULT_MATHLIB_EMBED_FILES,
                    )
                    content_gz_b64 = _read_optional_mathlib_archive(out_json)

            raw_stats = dataset.get("stats")
            if raw_stats is not None and not isinstance(raw_stats, dict):
                raise ValueError("Expected 'stats' to be a JSON object in mathlib dataset")
            stats_dict: dict[str, Any] = (
                cast(dict[str, Any], raw_stats) if isinstance(raw_stats, dict) else {}
            )
            raw_files = dataset.get("files")
            if raw_files is not None and not isinstance(raw_files, list):
                raise ValueError("Expected 'files' to be a JSON array in mathlib dataset")
            files_list: list[Any] = (
                cast(list[Any], raw_files) if isinstance(raw_files, list) else []
            )
            raw_file_count = stats_dict.get("files", len(files_list))
            if isinstance(raw_file_count, bool) or not isinstance(raw_file_count, int):
                raise ValueError("Expected 'stats.files' to be an integer in mathlib dataset")
            file_count = raw_file_count

            html = _render_live_mathlib_html(
                dataset,
                self.fonts_dir,
                fontset=self.fontset,
                font_cache=self.font_cache,
                content_gz_b64=content_gz_b64,
            )
            datasets_list = ["mathlib4"]
            allowed_files = _collect_mathlib_allowed(files_list)
            empty_mathlib_synthetic: dict[str, bytes] = {}
            synthetic_files = MappingProxyType(empty_mathlib_synthetic)

        meta: dict[str, Any] = {
            "name": self.repo_root.name or "Repository",
            "mode": self.mode,
            "vizzVersion": __version__,
            "fduVersion": fdu_version,
            "datasets": datasets_list,
            "fileCount": file_count,
        }
        if self.mode == "dossier" and deps_payload is not None:
            meta["depsOffline"] = self.deps_offline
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
            allowed_files=allowed_files,
            synthetic_files=synthetic_files,
            deps_payload=deps_payload,
            deps_bytes=deps_bytes,
        )

    def get_snapshot(self) -> _DatasetSnapshot:
        with self._state_lock:
            return self._snapshot

    def refresh(self) -> _DatasetSnapshot:
        """Rebuild the dataset snapshot with single-flight coalescing across concurrent callers."""
        with self._refresh_lock:
            flight = self._in_flight_refresh
            if flight is None:
                flight = _InFlightRefresh()
                self._in_flight_refresh = flight
                is_leader = True
            else:
                is_leader = False

        if not is_leader:
            flight.done.wait()
            if flight.error is not None:
                raise flight.error
            if flight.snapshot is None:
                raise RuntimeError("Coalesced refresh completed without a snapshot")
            return flight.snapshot

        try:
            with self._snapshot_write_lock:
                fresh = self._build_snapshot()
                with self._state_lock:
                    self._snapshot = fresh
            flight.snapshot = fresh
            return fresh
        except BaseException as exc:
            flight.error = exc
            raise
        finally:
            with self._refresh_lock:
                if self._in_flight_refresh is flight:
                    self._in_flight_refresh = None
            flight.done.set()

    def refresh_advisories(self) -> _DatasetSnapshot:
        """Run a single-flight OSV advisory refresh and swap the active deps payload atomically."""
        current = self.get_snapshot()
        if self.mode != "deps" and current.deps_payload is None:
            raise _HttpError(HTTPStatus.NOT_FOUND, "No dependency graph is loaded")
        if self.deps_offline:
            raise _HttpError(
                HTTPStatus.CONFLICT,
                "Advisory refresh is disabled in --offline mode",
            )
        if self.deps_json is not None and self.deps_refresher is None:
            raise _HttpError(
                HTTPStatus.CONFLICT,
                "Advisory refresh is unavailable for static --deps-json snapshots",
            )

        with self._advisory_refresh_lock:
            flight = self._in_flight_advisory_refresh
            if flight is None:
                flight = _InFlightRefresh()
                self._in_flight_advisory_refresh = flight
                is_leader = True
            else:
                is_leader = False

        if not is_leader:
            flight.done.wait()
            if flight.error is not None:
                raise flight.error
            if flight.snapshot is None:
                raise RuntimeError("Coalesced advisory refresh completed without a snapshot")
            return flight.snapshot

        try:
            base_opts = self.deps_options if self.deps_options is not None else deps.DepsOptions()
            refresh_opts = replace(
                base_opts,
                offline=False,
                refresh=False,
                refresh_advisories=True,
            )
            with self._snapshot_write_lock:
                if self.deps_refresher is not None:
                    raw_result = self.deps_refresher(self.repo_root, refresh_opts)
                    refreshed_payload = (
                        raw_result.to_dict()
                        if isinstance(raw_result, deps.DepsGraph)
                        else validate_deps_payload(raw_result, source="deps_refresher")
                    )
                else:
                    refreshed_payload = deps.extract_deps(
                        self.repo_root,
                        options=refresh_opts,
                    ).to_dict()

                if self.mode == "deps":
                    fresh = self._build_deps_snapshot(refreshed_payload)
                    with self._state_lock:
                        self._snapshot = fresh
                elif self.mode == "dossier":
                    refreshed_bytes = json.dumps(
                        refreshed_payload, separators=(",", ":"), ensure_ascii=False
                    ).encode("utf-8")
                    with self._state_lock:
                        prev = self._snapshot
                    updated_dataset: dict[str, Any] = {
                        **prev.dataset,
                        "externalDeps": refreshed_payload,
                    }
                    updated_dataset_bytes = json.dumps(
                        updated_dataset, separators=(",", ":"), ensure_ascii=False
                    ).encode("utf-8")
                    updated_html_bytes = self._render_dossier_live_html(updated_dataset).encode(
                        "utf-8"
                    )
                    fresh = replace(
                        prev,
                        dataset=updated_dataset,
                        dataset_bytes=updated_dataset_bytes,
                        html_bytes=updated_html_bytes,
                        deps_payload=refreshed_payload,
                        deps_bytes=refreshed_bytes,
                    )
                    with self._state_lock:
                        self._snapshot = fresh
                else:
                    refreshed_bytes = json.dumps(
                        refreshed_payload, separators=(",", ":"), ensure_ascii=False
                    ).encode("utf-8")
                    with self._state_lock:
                        prev = self._snapshot
                        fresh = replace(
                            prev,
                            deps_payload=refreshed_payload,
                            deps_bytes=refreshed_bytes,
                        )
                        self._snapshot = fresh
            flight.snapshot = fresh
            return fresh
        except BaseException as exc:
            flight.error = exc
            raise
        finally:
            with self._advisory_refresh_lock:
                if self._in_flight_advisory_refresh is flight:
                    self._in_flight_advisory_refresh = None
            flight.done.set()


class _VizzHTTPServer(ThreadingHTTPServer):
    """ThreadingHTTPServer carrying typed vizz server state, concurrency cap, and Host rules."""

    daemon_threads = True
    allow_reuse_address = True

    def __init__(
        self,
        server_address: tuple[str, int],
        state: _ServerState,
        *,
        quiet: bool,
        max_concurrent_requests: int = MAX_CONCURRENT_REQUESTS,
    ) -> None:
        if max_concurrent_requests < 1:
            raise ValueError("max_concurrent_requests must be >= 1")
        if _is_ipv6_host(server_address[0]):
            self.address_family = socket.AF_INET6
        self.vizz_state = state
        self.quiet = quiet
        self._request_semaphore = threading.BoundedSemaphore(max_concurrent_requests)
        super().__init__(server_address, _VizzRequestHandler)
        self.bound_host = str(self.server_address[0])
        self.bound_port = int(self.server_address[1])
        self.enforce_loopback_host = _is_loopback_host(self.bound_host)
        self.allowed_loopback_hosts: frozenset[str] = (
            _allowed_loopback_hosts(self.bound_host) if self.enforce_loopback_host else frozenset()
        )

    def _reject_overloaded_request(
        self, request: socket.socket | tuple[bytes, socket.socket]
    ) -> None:
        try:
            if isinstance(request, socket.socket):
                request.settimeout(0.5)
                request.sendall(_OVERLOADED_RESPONSE)
                with contextlib.suppress(OSError):
                    request.shutdown(socket.SHUT_WR)
                # Drain any pending client request bytes briefly to avoid a TCP RST
                # truncating the 503 response on BSD/macOS sockets.
                request.settimeout(0.05)
                with contextlib.suppress(OSError):
                    request.recv(4096)
        except OSError:
            pass
        finally:
            self.close_request(request)

    def process_request(
        self,
        request: socket.socket | tuple[bytes, socket.socket],
        client_address: Any,
    ) -> None:
        if not self._request_semaphore.acquire(blocking=False):
            self._reject_overloaded_request(request)
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self._request_semaphore.release()
            self.shutdown_request(request)
            raise

    def process_request_thread(
        self,
        request: socket.socket | tuple[bytes, socket.socket],
        client_address: Any,
    ) -> None:
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._request_semaphore.release()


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

    def send_error(
        self,
        code: int,
        message: str | None = None,
        explain: str | None = None,
    ) -> None:
        """Emit JSON error responses with full security headers and Connection: close."""
        _ = message, explain  # Never reflect untrusted request lines or raw error text
        try:
            safe_message = HTTPStatus(code).phrase
        except ValueError:
            safe_message = "HTTP error"
        self.log_error("code %d, message %s", code, safe_message)
        self.close_connection = True
        if not getattr(self, "request_version", None) or self.request_version == "HTTP/0.9":
            self.request_version = self.protocol_version
        if not hasattr(self, "requestline"):
            self.requestline = ""
        cmd = getattr(self, "command", None)
        send_body = cmd != "HEAD" and code >= 200 and code not in (204, 205, 304)
        self._send_json_error(int(code), safe_message, send_body=send_body)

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
            has_cache_control = bool(
                extra_headers and any(k.lower() == "cache-control" for k in extra_headers)
            )
            self.send_header("X-Content-Type-Options", "nosniff")
            if not has_cache_control:
                self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Content-Security-Policy", CONTENT_SECURITY_POLICY)
            has_connection_header = False
            if extra_headers:
                for key, val in extra_headers.items():
                    if key.lower() == "connection":
                        has_connection_header = True
                    self.send_header(key, val)
            if self.close_connection and not has_connection_header:
                self.send_header("Connection", "close")
            self.end_headers()
            if send_body and body:
                self.wfile.write(body)
        except (
            BrokenPipeError,
            ConnectionResetError,
            ConnectionAbortedError,
            TimeoutError,
            OSError,
        ):
            self.close_connection = True

    def _send_json_error(
        self,
        status: int,
        message: str,
        *,
        send_body: bool = True,
        extra_headers: dict[str, str] | None = None,
    ) -> None:
        self.close_connection = True
        merged_headers = dict(extra_headers) if extra_headers else {}
        if not any(k.lower() == "connection" for k in merged_headers):
            merged_headers["Connection"] = "close"
        payload = json.dumps({"error": message}, separators=(",", ":")).encode("utf-8")
        self._send_bytes(
            status,
            "application/json; charset=utf-8",
            payload,
            send_body=send_body,
            extra_headers=merged_headers,
        )

    def _check_host_header(self, *, send_body: bool) -> bool:
        srv = self._vizz_server
        if not srv.enforce_loopback_host:
            return True
        host_headers = self.headers.get_all("Host")
        if not _validate_loopback_host_header(
            host_headers,
            srv.bound_port,
            srv.allowed_loopback_hosts,
        ):
            self._send_json_error(
                HTTPStatus.FORBIDDEN,
                "Forbidden Host header",
                send_body=send_body,
            )
            return False
        return True

    def _check_same_origin_api_request(self) -> None:
        """Reject cross-site/cross-origin browser API requests while allowing headerless clients."""
        sfs_headers = self.headers.get_all("Sec-Fetch-Site")
        if sfs_headers and (
            len(sfs_headers) != 1 or sfs_headers[0].strip().lower() not in ("same-origin", "none")
        ):
            raise _HttpError(HTTPStatus.FORBIDDEN, "Cross-site API requests are forbidden")

        origin_headers = self.headers.get_all("Origin")
        if origin_headers:
            srv = self._vizz_server
            if len(origin_headers) != 1 or not _validate_origin_header(
                origin_headers[0],
                bound_port=srv.bound_port,
                enforce_loopback=srv.enforce_loopback_host,
                allowed_loopback_hosts=srv.allowed_loopback_hosts,
                request_host_headers=self.headers.get_all("Host"),
            ):
                raise _HttpError(HTTPStatus.FORBIDDEN, "Cross-origin API requests are forbidden")

    def handle_one_request(self) -> None:
        """Parse and dispatch one HTTP request with strict Host/method/error handling."""
        try:
            self.raw_requestline = self.rfile.readline(65537)
            if len(self.raw_requestline) > 65536:
                self.requestline = ""
                self.request_version = self.protocol_version
                self.command = ""
                self.send_error(HTTPStatus.REQUEST_URI_TOO_LONG)
                return
            if not self.raw_requestline:
                self.close_connection = True
                return
            # Reject HTTP/0.9 (`GET /path` with no version token) before parse_request(),
            # because Python 3.12's BaseHTTPRequestHandler.parse_request() calls parse_headers()
            # on HTTP/0.9 lines and would block waiting for a header terminator that never arrives.
            line_text = str(self.raw_requestline, "iso-8859-1").rstrip("\r\n")
            line_words = line_text.split()
            if len(line_words) == 2 and line_words[0] == "GET":
                self.requestline = line_text
                self.request_version = self.protocol_version
                self.command = "GET"
                self.send_error(HTTPStatus.HTTP_VERSION_NOT_SUPPORTED)
                return
            if not self.parse_request():
                self.close_connection = True
                return
            if self.request_version == "HTTP/0.9":
                self.request_version = self.protocol_version
                self.send_error(HTTPStatus.HTTP_VERSION_NOT_SUPPORTED)
                return

            req_count = getattr(self, "_requests_handled", 0) + 1
            self._requests_handled = req_count
            if req_count >= MAX_KEEPALIVE_REQUESTS:
                self.close_connection = True

            if self.command == "GET":
                self.do_GET()
            elif self.command == "HEAD":
                self.do_HEAD()
            elif self.command == "POST":
                self.do_POST()
            else:
                self._reject_method()

            self.wfile.flush()
        except (
            BrokenPipeError,
            ConnectionResetError,
            ConnectionAbortedError,
            TimeoutError,
            OSError,
        ):
            self.close_connection = True

    def _handle_request(self, *, send_body: bool) -> None:
        if not self._check_host_header(send_body=send_body):
            return

        # Close persistent connections after any GET/HEAD that carries an unexpected body framing
        # header so unconsumed body bytes can never desync subsequent requests on the socket.
        content_length = (self.headers.get("Content-Length") or "").strip()
        if "Transfer-Encoding" in self.headers or (content_length and content_length != "0"):
            self.close_connection = True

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
                self._check_same_origin_api_request()
                snap = state.get_snapshot()
                self._send_bytes(
                    HTTPStatus.OK,
                    "application/json; charset=utf-8",
                    snap.meta_bytes,
                    send_body=send_body,
                )
                return

            if raw_path == "/api/dataset":
                self._check_same_origin_api_request()
                params = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)
                refresh_vals = params.get("refresh", [])
                should_refresh = send_body and any(v.lower() in ("1", "true") for v in refresh_vals)
                snap = state.refresh() if should_refresh else state.get_snapshot()
                self._send_bytes(
                    HTTPStatus.OK,
                    "application/json; charset=utf-8",
                    snap.dataset_bytes,
                    send_body=send_body,
                )
                return

            if raw_path == "/api/deps":
                self._check_same_origin_api_request()
                snap = state.get_snapshot()
                if snap.deps_bytes is None:
                    raise _HttpError(HTTPStatus.NOT_FOUND, "No dependency graph is loaded")
                self._send_bytes(
                    HTTPStatus.OK,
                    "application/json; charset=utf-8",
                    snap.deps_bytes,
                    send_body=send_body,
                )
                return

            if raw_path == "/api/deps/refresh-advisories":
                self.close_connection = True
                self._send_json_error(
                    HTTPStatus.METHOD_NOT_ALLOWED,
                    "Method not allowed",
                    send_body=send_body,
                    extra_headers={"Allow": "POST"},
                )
                return

            if raw_path == "/api/file":
                self._check_same_origin_api_request()
                params = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)
                path_vals = params.get("path")
                if not path_vals or len(path_vals) != 1:
                    raise _HttpError(
                        HTTPStatus.BAD_REQUEST,
                        "Query parameter 'path' is required exactly once",
                    )
                req_path = path_vals[0]
                snap = state.get_snapshot()

                if req_path.startswith("lean:"):
                    if "\x00" in req_path:
                        raise _HttpError(HTTPStatus.BAD_REQUEST, "Invalid or empty file path")
                    synth_bytes = snap.synthetic_files.get(req_path)
                    if synth_bytes is None:
                        raise _HttpError(
                            HTTPStatus.FORBIDDEN,
                            "File is not in the indexed dataset",
                        )
                    self._send_bytes(
                        HTTPStatus.OK,
                        "text/plain; charset=utf-8",
                        synth_bytes,
                        send_body=send_body,
                    )
                    return

                canonical_rel, _parts = _validate_and_split_rel_path(req_path)
                if canonical_rel not in snap.allowed_files:
                    raise _HttpError(
                        HTTPStatus.FORBIDDEN,
                        "File is not in the indexed dataset",
                    )
                content_bytes = _read_repo_file(state.repo_root, canonical_rel)
                self._send_bytes(
                    HTTPStatus.OK,
                    "text/plain; charset=utf-8",
                    content_bytes,
                    send_body=send_body,
                )
                return

            if raw_path == "/api/fonts/fontsets":
                self._check_same_origin_api_request()
                entries = fonts.list_fontset_entries(cache_dir=state.font_cache)
                active_entry = fonts.resolve_fontset(state.fontset, cache_dir=state.font_cache)
                payload = json.dumps(
                    {
                        "default": fonts.DEFAULT_FONTSET_ID,
                        "active": active_entry.id,
                        "fontsets": [e.to_api_dict() for e in entries],
                    },
                    separators=(",", ":"),
                    ensure_ascii=False,
                ).encode("utf-8")
                self._send_bytes(
                    HTTPStatus.OK,
                    "application/json; charset=utf-8",
                    payload,
                    send_body=send_body,
                    extra_headers={"Cache-Control": "no-cache"},
                )
                return

            if raw_path.startswith("/api/fonts/fontsets/") and raw_path.endswith(".css"):
                fid = raw_path[len("/api/fonts/fontsets/") : -len(".css")]
                if fonts.FONTSET_ID_RE.fullmatch(fid) is None:
                    raise _HttpError(HTTPStatus.NOT_FOUND, "Invalid fontset id")
                try:
                    entry = fonts.resolve_fontset(fid, cache_dir=state.font_cache)
                except (ValueError, FileNotFoundError) as exc:
                    raise _HttpError(HTTPStatus.NOT_FOUND, "Unknown fontset") from exc
                etag_val = f'"fontset-css:{entry.id}:{entry.etag}"'
                inm = (self.headers.get("If-None-Match") or "").strip()
                if inm == etag_val or inm == f"W/{etag_val}":
                    self._send_bytes(
                        HTTPStatus.NOT_MODIFIED,
                        "text/css; charset=utf-8",
                        b"",
                        send_body=False,
                        extra_headers={"ETag": etag_val, "Cache-Control": "no-cache"},
                    )
                    return
                css_bytes = fonts.compile_entry_css(entry, embed_data_uris=False).encode("utf-8")
                self._send_bytes(
                    HTTPStatus.OK,
                    "text/css; charset=utf-8",
                    css_bytes,
                    send_body=send_body,
                    extra_headers={"ETag": etag_val, "Cache-Control": "no-cache"},
                )
                return

            if raw_path.startswith("/api/fonts/blobs/") and raw_path.endswith(".woff2"):
                sha = raw_path[len("/api/fonts/blobs/") : -len(".woff2")]
                if fonts.SHA256_HEX_RE.fullmatch(sha) is None:
                    raise _HttpError(HTTPStatus.NOT_FOUND, "Invalid font blob digest")
                blob_map = fonts.known_blob_digests(cache_dir=state.font_cache)
                owner_dir = blob_map.get(sha)
                if owner_dir is None:
                    raise _HttpError(HTTPStatus.NOT_FOUND, "Font blob not found")
                try:
                    blob_bytes = fonts.read_blob_bytes(owner_dir, sha)
                except (OSError, ValueError) as exc:
                    raise _HttpError(HTTPStatus.NOT_FOUND, "Font blob not found") from exc
                self._send_bytes(
                    HTTPStatus.OK,
                    "font/woff2",
                    blob_bytes,
                    send_body=send_body,
                    extra_headers={"Cache-Control": "public, max-age=31536000, immutable"},
                )
                return

            if raw_path.startswith("/assets/"):
                raw_segment = raw_path[len("/assets/") :]
                if raw_segment == LIVE_BRIDGE_ASSET_NAME:
                    self._send_bytes(
                        HTTPStatus.OK,
                        "text/javascript; charset=utf-8",
                        _LIVE_API_BRIDGE_BYTES,
                        send_body=send_body,
                    )
                    return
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
        self.close_connection = True
        if not self._check_host_header(send_body=True):
            return
        parsed = urllib.parse.urlsplit(self.path)
        allow = "POST" if parsed.path == "/api/deps/refresh-advisories" else "GET, HEAD"
        self._send_json_error(
            HTTPStatus.METHOD_NOT_ALLOWED,
            "Method not allowed",
            extra_headers={"Allow": allow},
        )

    def _check_post_csrf_guards(self) -> None:
        """Enforce Referer same-origin fallback (when Origin is absent) and reject form POSTs."""
        origin_headers = self.headers.get_all("Origin")
        if not origin_headers:
            referer_headers = self.headers.get_all("Referer")
            if referer_headers:
                srv = self._vizz_server
                if len(referer_headers) != 1 or not _validate_referer_header(
                    referer_headers[0],
                    bound_port=srv.bound_port,
                    enforce_loopback=srv.enforce_loopback_host,
                    allowed_loopback_hosts=srv.allowed_loopback_hosts,
                    request_host_headers=self.headers.get_all("Host"),
                ):
                    raise _HttpError(
                        HTTPStatus.FORBIDDEN,
                        "Cross-origin API requests are forbidden",
                    )

        ct_headers = self.headers.get_all("Content-Type")
        if ct_headers:
            for raw_ct in ct_headers:
                media_type = raw_ct.split(";", 1)[0].strip().lower()
                if media_type in _FORBIDDEN_POST_FORM_CONTENT_TYPES:
                    raise _HttpError(
                        HTTPStatus.UNSUPPORTED_MEDIA_TYPE,
                        "HTML form Content-Type is not accepted; use application/json",
                    )

    def _drain_bounded_post_body(self) -> None:
        """Validate Content-Length and drain a bounded POST body (<= 64 KiB)."""
        if "Transfer-Encoding" in self.headers:
            self.close_connection = True
            raise _HttpError(
                HTTPStatus.LENGTH_REQUIRED,
                "Transfer-Encoding is not supported; send an explicit Content-Length",
            )
        cl_headers = self.headers.get_all("Content-Length")
        if not cl_headers:
            return
        if len(cl_headers) != 1:
            self.close_connection = True
            raise _HttpError(HTTPStatus.BAD_REQUEST, "Invalid Content-Length header")
        raw_cl = cl_headers[0].strip()
        if not raw_cl or not raw_cl.isascii() or not raw_cl.isdigit():
            self.close_connection = True
            raise _HttpError(HTTPStatus.BAD_REQUEST, "Invalid Content-Length header")
        content_length = int(raw_cl)
        if content_length > MAX_POST_BODY_BYTES:
            self.close_connection = True
            raise _HttpError(
                HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
                f"Request body exceeds maximum size of {MAX_POST_BODY_BYTES} bytes",
            )
        if content_length > 0:
            body = self.rfile.read(content_length)
            if len(body) != content_length:
                self.close_connection = True
                raise _HttpError(HTTPStatus.BAD_REQUEST, "Incomplete request body")

    def do_POST(self) -> None:
        if not self._check_host_header(send_body=True):
            return
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path != "/api/deps/refresh-advisories":
            self._reject_method()
            return
        try:
            self._check_same_origin_api_request()
            self._check_post_csrf_guards()
            self._drain_bounded_post_body()
            state = self._vizz_server.vizz_state
            snap = state.refresh_advisories()
            if snap.deps_bytes is None:
                raise _HttpError(HTTPStatus.NOT_FOUND, "No dependency graph is loaded")
            self._send_bytes(
                HTTPStatus.OK,
                "application/json; charset=utf-8",
                snap.deps_bytes,
                send_body=True,
            )
        except _HttpError as err:
            self._send_json_error(err.status, err.message, send_body=True)
        except Exception:
            self._send_json_error(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                "Internal server error",
                send_body=True,
            )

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
        self._serving_thread: threading.Thread | None = None
        self._serving = False
        self._lifecycle_lock = threading.Lock()
        self._closed = False

    @property
    def host(self) -> str:
        return self._display_host

    @property
    def bound_host(self) -> str:
        return self._httpd.bound_host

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

    def refresh_advisories(self) -> dict[str, Any]:
        """Trigger a thread-safe OSV advisory refresh and return the updated vizz.deps/1 payload."""
        snap = self._httpd.vizz_state.refresh_advisories()
        if snap.deps_payload is None:
            raise RuntimeError("No dependency graph payload is loaded")
        return snap.deps_payload

    def _run_background_serve(self) -> None:
        try:
            self._httpd.serve_forever(poll_interval=0.1)
        finally:
            with self._lifecycle_lock:
                self._serving = False
                if self._serving_thread is threading.current_thread():
                    self._serving_thread = None

    def start(self) -> VizzServer:
        """Start serving requests in a background daemon thread (idempotent)."""
        with self._lifecycle_lock:
            if self._closed:
                raise RuntimeError("Cannot start a closed VizzServer")
            if self._serving and self._thread is None:
                raise RuntimeError("VizzServer is already serving synchronously")
            if self._thread is None:
                thread = threading.Thread(
                    target=self._run_background_serve,
                    name=f"vizz-serve-{self.port}",
                    daemon=True,
                )
                self._serving = True
                self._thread = thread
                self._serving_thread = thread
                try:
                    thread.start()
                except Exception:
                    self._serving = False
                    self._thread = None
                    self._serving_thread = None
                    raise
        return self

    def serve_forever(self) -> None:
        """Serve requests synchronously on the current thread until interrupted or closed."""
        with self._lifecycle_lock:
            if self._closed:
                raise RuntimeError("Cannot serve a closed VizzServer")
            if self._serving or self._thread is not None:
                raise RuntimeError("VizzServer is already serving")
            self._serving = True
            self._serving_thread = threading.current_thread()
        try:
            self._httpd.serve_forever(poll_interval=0.1)
        finally:
            with self._lifecycle_lock:
                self._serving = False
                if self._serving_thread is threading.current_thread():
                    self._serving_thread = None
            self.close()

    def close(self) -> None:
        """Shut down the HTTP server and release its socket cleanly (idempotent)."""
        with self._lifecycle_lock:
            if self._closed:
                return
            self._closed = True
            thread = self._thread
            serving = self._serving
            serving_thread = self._serving_thread
            self._thread = None

        if serving and serving_thread is not threading.current_thread():
            self._httpd.shutdown()
        if thread is not None and thread is not threading.current_thread():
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
    mode: str = "dossier",
    data_json: Path | None = None,
    overlay_path: Path | None = None,
    query_github: bool = False,
    use_fdu: bool = True,
    fontset: str | Path | None = None,
    font_cache: Path | None = None,
    fonts_dir: Path | None = None,
    include_deps: bool = False,
    deps_options: deps.DepsOptions | None = None,
    deps_json: Path | None = None,
    deps_refresher: DepsRefresher | None = None,
    assets_dir: Path | None = None,
    quiet: bool = True,
) -> VizzServer:
    """Create and bind a local VizzServer without blocking or calling sys.exit."""
    serve_mode: ServeMode
    if mode == "dossier":
        serve_mode = "dossier"
    elif mode == "mathlib":
        serve_mode = "mathlib"
    elif mode == "deps":
        serve_mode = "deps"
    else:
        raise ValueError(f"Invalid mode {mode!r}; expected 'dossier', 'mathlib', or 'deps'")
    if not (0 <= port <= 65535):
        raise ValueError(f"Invalid port {port}; expected 0..65535")

    bind_host = host.strip()
    if bind_host.startswith("[") and bind_host.endswith("]"):
        bind_host = bind_host[1:-1].strip()
    if not bind_host or any(ch.isspace() or ord(ch) < 0x20 or ord(ch) == 0x7F for ch in bind_host):
        raise ValueError(f"Invalid host {host!r}; host must be non-empty")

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

    resolved_overlay_path: Path | None = None
    if overlay_path is not None:
        if mode != "dossier":
            raise ValueError("overlay_path is only supported when mode='dossier'")
        resolved_overlay_path = Path(overlay_path).resolve()
        if not resolved_overlay_path.is_file():
            raise FileNotFoundError(f"Overlay JSON file not found: {resolved_overlay_path}")

    if include_deps and mode != "dossier":
        raise ValueError("include_deps is only supported when mode='dossier'")

    resolved_deps_json: Path | None = None
    if deps_json is not None:
        if mode != "deps":
            raise ValueError("deps_json is only supported when mode='deps'")
        resolved_deps_json = Path(deps_json).resolve()
        if not resolved_deps_json.is_file():
            raise FileNotFoundError(f"Deps JSON file not found: {resolved_deps_json}")

    web_root = (
        Path(assets_dir).resolve(strict=True)
        if assets_dir is not None
        else web_dir().resolve(strict=True)
    )
    state = _ServerState(
        repo_root=resolved_root,
        mode=serve_mode,
        data_json=resolved_data_json,
        overlay_path=resolved_overlay_path,
        query_github=query_github,
        use_fdu=use_fdu,
        fontset=fontset,
        font_cache=font_cache,
        fonts_dir=fonts_dir,
        web_root=web_root,
        include_deps=include_deps,
        deps_options=deps_options,
        deps_json=resolved_deps_json,
        deps_refresher=deps_refresher,
    )

    httpd = _VizzHTTPServer(
        (bind_host, port),
        state,
        quiet=quiet,
    )

    if not httpd.enforce_loopback_host:
        print(
            f"warning: binding vizz serve to non-loopback address {httpd.bound_host!r} "
            "disables loopback Host validation and exposes indexed repository files "
            "for unauthenticated read access.",
            file=sys.stderr,
            flush=True,
        )

    if bind_host.lower() in ("localhost", "localhost."):
        display_host = "localhost"
    elif _is_unspecified_host(httpd.bound_host):
        display_host = "::1" if _is_ipv6_host(httpd.bound_host) else "127.0.0.1"
    else:
        display_host = httpd.bound_host
    return VizzServer(httpd, display_host=display_host)


def serve_repository(
    repo_root: Path,
    *,
    host: str = DEFAULT_HOST,
    port: int = DEFAULT_PORT,
    mode: str = "dossier",
    data_json: Path | None = None,
    overlay_path: Path | None = None,
    query_github: bool = False,
    use_fdu: bool = True,
    fontset: str | Path | None = None,
    font_cache: Path | None = None,
    fonts_dir: Path | None = None,
    include_deps: bool = False,
    deps_options: deps.DepsOptions | None = None,
    deps_json: Path | None = None,
    deps_refresher: DepsRefresher | None = None,
    assets_dir: Path | None = None,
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
        overlay_path=overlay_path,
        query_github=query_github,
        use_fdu=use_fdu,
        fontset=fontset,
        font_cache=font_cache,
        fonts_dir=fonts_dir,
        include_deps=include_deps,
        deps_options=deps_options,
        deps_json=deps_json,
        deps_refresher=deps_refresher,
        assets_dir=assets_dir,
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


serve_forever = serve_repository
