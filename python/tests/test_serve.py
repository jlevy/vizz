"""End-to-end, concurrency, and security tests for `vizz serve` local HTTP server."""

from __future__ import annotations

import base64
import contextlib
import errno
import gzip
import http.client
import io
import json
import os
import re
import socket
import tempfile
import threading
import time
import unittest
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any
from unittest import mock

import fdu

from vizz import __version__, cli, serve
from vizz._assets import web_dir


def _assert_security_headers(
    case: unittest.TestCase,
    headers: http.client.HTTPMessage,
) -> None:
    """Verify every response carries strict security headers with script-src 'self'."""
    case.assertEqual(headers.get("X-Content-Type-Options"), "nosniff")
    case.assertEqual(headers.get("Cache-Control"), "no-store")
    case.assertEqual(headers.get("Referrer-Policy"), "no-referrer")
    csp = headers.get("Content-Security-Policy")
    case.assertIsNotNone(csp, "Missing Content-Security-Policy header")
    assert csp is not None
    case.assertIn("default-src 'none'", csp)
    case.assertIn("script-src 'self';", csp)
    case.assertIn("connect-src 'self'", csp)
    case.assertIn("frame-ancestors 'none'", csp)
    case.assertNotIn("http://", csp)
    case.assertNotIn("https://", csp)
    case.assertNotIn("*", csp)
    # Extract script-src directive specifically and confirm no 'unsafe-inline'
    script_src_match = re.search(r"script-src\s+([^;]+)", csp)
    case.assertIsNotNone(script_src_match)
    assert script_src_match is not None
    case.assertNotIn("'unsafe-inline'", script_src_match.group(1))
    case.assertNotIn("'unsafe-eval'", script_src_match.group(1))


def _assert_no_inline_executable_scripts(case: unittest.TestCase, html: str) -> None:
    """Ensure rendered HTML contains zero inline executable <script> tags."""
    for match in re.finditer(r"<script\b([^>]*)>", html, re.IGNORECASE):
        attrs = match.group(1)
        has_src = re.search(r'\bsrc\s*=\s*"[^"]+"', attrs, re.IGNORECASE) is not None
        is_data_block = (
            re.search(
                r'\btype\s*=\s*"application/(?:json|gzip\+base64)"',
                attrs,
                re.IGNORECASE,
            )
            is not None
        )
        case.assertTrue(
            has_src or is_data_block,
            f"Found inline executable <script> tag in live HTML: {match.group(0)!r}",
        )


def _http_request(
    port: int,
    target: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    body: bytes | None = None,
    host: str = "127.0.0.1",
) -> tuple[int, http.client.HTTPMessage, bytes]:
    """Perform a raw HTTP/1.1 request without client-side path normalization."""
    with contextlib.closing(http.client.HTTPConnection(host, port, timeout=10)) as conn:
        conn.request(method, target, body=body, headers=headers or {})
        resp = conn.getresponse()
        resp_body = resp.read()
        return resp.status, resp.headers, resp_body


def _raw_tcp_exchange(
    port: int,
    payload: bytes,
    *,
    host: str = "127.0.0.1",
    timeout: float = 5.0,
) -> bytes:
    """Send raw bytes over TCP and read until EOF (connection close)."""
    with socket.create_connection((host, port), timeout=timeout) as sock:
        sock.settimeout(timeout)
        sock.sendall(payload)
        chunks: list[bytes] = []
        while True:
            try:
                chunk = sock.recv(4096)
            except TimeoutError:
                break
            if not chunk:
                break
            chunks.append(chunk)
        return b"".join(chunks)


def _create_sample_repo(base: Path) -> tuple[Path, Path]:
    """Create a small repository alongside an external secret file for containment tests."""
    outside = base / "outside.txt"
    outside.write_text("TOP_SECRET_OUTSIDE_REPO\n", encoding="utf-8")

    repo = base / "sample-repo"
    (repo / "src").mkdir(parents=True)
    (repo / "docs").mkdir(parents=True)
    (repo / "sub").mkdir(parents=True)
    (repo / ".git").mkdir(parents=True)
    (repo / ".git" / "config").write_text(
        '[remote "origin"]\n\turl = https://token:ghp_secret@example.com/repo.git\n',
        encoding="utf-8",
    )
    (repo / ".gitignore").write_text(".env\n.env.local\nsecrets/\n", encoding="utf-8")
    (repo / ".env").write_text("API_SECRET=supersecret\n", encoding="utf-8")
    (repo / ".env.local").write_text("LOCAL_SECRET=hidden\n", encoding="utf-8")
    (repo / "secrets").mkdir(parents=True)
    (repo / "secrets" / "key.pem").write_text("PRIVATE KEY MATERIAL\n", encoding="utf-8")
    (repo / "README.md").write_text("# Sample Repo\n\nHello from vizz serve.\n", encoding="utf-8")
    (repo / "src" / "app.py").write_text(
        '"""Demo module."""\n\ndef greet(name: str) -> str:\n    return f"hi {name}"\n',
        encoding="utf-8",
    )
    (repo / "sub" / "nested.txt").write_text("nested content\n", encoding="utf-8")
    (repo / "docs" / "αβγ.md").write_text(
        "# Ελληνικά · αβγ\n\nUnicode UTF-8 content: αβγδε.\n",
        encoding="utf-8",
    )
    (repo / "docs" / "invalid_utf8.txt").write_bytes(b"prefix \xff\xfe suffix\n")
    (repo / "binary.dat").write_bytes(b"\x89PNG\r\n\x1a\n\x00\x01\x02binary")
    (repo / "escape_link.txt").symlink_to(outside)
    (repo / "internal_link.md").symlink_to(repo / "README.md")
    return repo, outside


def _make_synthetic_mathlib(repo: Path) -> dict[str, Any]:
    return {
        "meta": {"repo": repo.name, "headSha": "deadbeef", "headDate": "2026-12-24"},
        "stats": {
            "files": 1,
            "edges": 0,
            "loc": 2,
            "decls": 1,
            "maxDepth": 0,
            "totalPrs": 1,
        },
        "continents": [
            {"id": "found", "label": "Foundations", "color": "#4f6d7a", "dark": "#7fa3b2"}
        ],
        "areas": [{"id": "Init", "label": "Init", "cont": 0}],
        "packages": [{"id": "Mathlib.Init"}],
        "subpackages": [{"id": "Mathlib.Init"}],
        "entityMeta": [{"id": "def", "label": "def", "color": "#2f6f4e", "dark": "#65b88a"}],
        "files": [
            [
                0,
                "Mathlib/Init.lean",
                0,
                0,
                0,
                2,
                1,
                0,
                0,
                0,
                0,
                1,
                1700000000,
                1700000000,
                [1],
                0,
                [],
            ]
        ],
        "edges": [],
        "timeline": [],
        "topHubs": [],
    }


class TestVizzServe(unittest.TestCase):
    def test_dossier_default_mode_routes_assets_on_demand_files_and_security(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-dossier-") as tmp:
            base = Path(tmp)
            repo, _outside = _create_sample_repo(base)
            before_entries = sorted(p.name for p in repo.iterdir())
            empty_fonts = base / "empty-font-cache"

            with serve.create_server(repo, port=0, font_cache=empty_fonts) as server:
                self.assertGreater(server.port, 0)
                self.assertEqual(server.url, f"http://127.0.0.1:{server.port}/")
                self.assertEqual(server.mode, "dossier")

                # GET / returns CSP-safe live dossier HTML with external scripts & zero inline JS
                with urllib.request.urlopen(server.url, timeout=10) as resp:
                    self.assertEqual(resp.status, 200)
                    _assert_security_headers(self, resp.headers)
                    self.assertIn("text/html", resp.headers.get("Content-Type", ""))
                    html = resp.read().decode("utf-8")

                _assert_no_inline_executable_scripts(self, html)
                self.assertIn('data-app-font="public"', html)
                self.assertIn('<link rel="stylesheet" href="/assets/atlas.css">', html)
                self.assertIn(
                    'id="vizz-fontset-css" href="/api/fonts/fontsets/public.css?v=',
                    html,
                )
                self.assertIn('<link rel="stylesheet" href="/assets/dossier.css">', html)
                self.assertIn(
                    f'<script src="/assets/{serve.LIVE_BRIDGE_ASSET_NAME}"></script>',
                    html,
                )
                for fn in serve.DOSSIER_JS_FILES:
                    self.assertIn(f'<script src="/assets/{fn}"></script>', html)

                # Non-executable JSON data block carries vizz.dossier/2 with content_mode="none"
                m_data = re.search(
                    r'<script id="dossier-data" type="application/json">([\s\S]*?)</script>',
                    html,
                )
                self.assertIsNotNone(m_data)
                assert m_data is not None
                embedded_dossier = json.loads(m_data.group(1))
                self.assertEqual(embedded_dossier["schema"], "vizz.dossier/2")
                self.assertEqual(embedded_dossier["fileContentsGzB64"], "")

                # GET /api/meta reports mode="dossier" and accurate fileCount
                with urllib.request.urlopen(f"{server.url}api/meta", timeout=10) as resp:
                    self.assertEqual(resp.status, 200)
                    _assert_security_headers(self, resp.headers)
                    meta = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(meta["name"], "sample-repo")
                self.assertEqual(meta["mode"], "dossier")
                self.assertEqual(meta["datasets"], ["dossier"])
                self.assertEqual(meta["fileCount"], len(embedded_dossier["files"]))

                # GET /api/dataset returns vizz.dossier/2 JSON and ?refresh=1 picks up new files
                with urllib.request.urlopen(f"{server.url}api/dataset", timeout=10) as resp:
                    self.assertEqual(resp.status, 200)
                    _assert_security_headers(self, resp.headers)
                    ds = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(ds["schema"], "vizz.dossier/2")
                self.assertEqual(ds["fileContentsGzB64"], "")
                ds_paths = {f["path"] for f in ds["files"]}
                self.assertIn("README.md", ds_paths)
                self.assertIn("src/app.py", ds_paths)

                # GET /api/file?path=<tracked> serves exact bytes on demand
                expected_readme = (repo / "README.md").read_bytes()
                with urllib.request.urlopen(
                    f"{server.url}api/file?path=README.md", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    _assert_security_headers(self, resp.headers)
                    self.assertEqual(resp.headers.get("Content-Type"), "text/plain; charset=utf-8")
                    self.assertEqual(resp.read(), expected_readme)

                expected_app = (repo / "src" / "app.py").read_bytes()
                with urllib.request.urlopen(
                    f"{server.url}api/file?path=src/app.py", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertEqual(resp.read(), expected_app)

                # Traversal, .git, and secrets (.env / secrets/key.pem) are rejected 403
                for forbidden in (
                    "../etc/passwd",
                    "../outside.txt",
                    ".git/config",
                    ".env",
                    ".env.local",
                    "secrets/key.pem",
                ):
                    st_f, hdr_f, body_f = _http_request(
                        server.port,
                        f"/api/file?path={urllib.parse.quote(forbidden, safe='')}",
                    )
                    self.assertEqual(st_f, 403, f"Expected 403 for {forbidden}, got {st_f}")
                    _assert_security_headers(self, hdr_f)
                    self.assertNotIn(b"TOP_SECRET_OUTSIDE_REPO", body_f)
                    self.assertNotIn(b"ghp_secret", body_f)
                    self.assertNotIn(b"supersecret", body_f)
                    self.assertNotIn(b"PRIVATE KEY MATERIAL", body_f)

                # Static assets: dossier.css, dossier_app.js, and _vizz_live_bridge.js
                assets_root = web_dir()
                for fname, expected_mime in (
                    ("dossier.css", "text/css; charset=utf-8"),
                    ("dossier_app.js", "text/javascript; charset=utf-8"),
                ):
                    with urllib.request.urlopen(f"{server.url}assets/{fname}", timeout=10) as resp:
                        self.assertEqual(resp.status, 200)
                        _assert_security_headers(self, resp.headers)
                        self.assertEqual(resp.headers.get("Content-Type"), expected_mime)
                        self.assertEqual(resp.read(), (assets_root / fname).read_bytes())

                with urllib.request.urlopen(
                    f"{server.url}assets/{serve.LIVE_BRIDGE_ASSET_NAME}", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    bridge_text = resp.read().decode("utf-8")
                self.assertIn("window.VizzLiveFonts", bridge_text)
                self.assertIn("window.AtlasContentProvider", bridge_text)

                # Fontset endpoints work identically in default dossier mode
                with urllib.request.urlopen(f"{server.url}api/fonts/fontsets", timeout=10) as resp:
                    self.assertEqual(resp.status, 200)
                    font_catalog = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(font_catalog["default"], "public")
                self.assertEqual(font_catalog["active"], "public")

                with urllib.request.urlopen(
                    f"{server.url}api/fonts/fontsets/public.css", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertIn("text/css", resp.headers.get("Content-Type", ""))
                    self.assertIn("--font-sans:", resp.read().decode("utf-8"))

                # ?refresh=1 picks up newly added tracked files into both dataset and allowlist
                (repo / "src" / "new_live.py").write_text("ANSWER = 42\n", encoding="utf-8")
                st_before, _, _ = _http_request(server.port, "/api/file?path=src/new_live.py")
                self.assertEqual(st_before, 403)
                with urllib.request.urlopen(
                    f"{server.url}api/dataset?refresh=1", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    refreshed = json.loads(resp.read().decode("utf-8"))
                self.assertIn("src/new_live.py", {f["path"] for f in refreshed["files"]})
                with urllib.request.urlopen(
                    f"{server.url}api/file?path=src/new_live.py", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertEqual(resp.read(), b"ANSWER = 42\n")

            # Optional overlay_path is wired cleanly into mode="dossier"
            overlay_file = base / "overlay.json"
            overlay_file.write_text(
                json.dumps(
                    {
                        "schema": "vizz.dossier.overlay/2",
                        "summary": "Custom live overlay summary",
                    }
                ),
                encoding="utf-8",
            )
            with serve.create_server(
                repo, port=0, overlay_path=overlay_file, font_cache=empty_fonts
            ) as overlay_srv:
                with urllib.request.urlopen(f"{overlay_srv.url}api/dataset", timeout=10) as resp:
                    ov_ds = json.loads(resp.read().decode("utf-8"))
                self.assertIsNotNone(ov_ds["overlay"])
                self.assertEqual(ov_ds["overlay"]["summary"], "Custom live overlay summary")

            # Cleanup added file before verifying repo directory hygiene
            (repo / "src" / "new_live.py").unlink()
            after_entries = sorted(p.name for p in repo.iterdir())
            self.assertEqual(after_entries, before_entries)

    def test_atlas_routes_assets_bridge_lean_synthetic_and_refresh(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-atlas-") as tmp:
            repo, _outside = _create_sample_repo(Path(tmp))
            before_entries = sorted(p.name for p in repo.iterdir())

            with serve.create_server(repo, port=0, mode="atlas", use_fdu=True) as server:
                self.assertGreater(server.port, 0)
                self.assertEqual(server.url, f"http://127.0.0.1:{server.port}/")
                self.assertEqual(server.mode, "atlas")

                # GET / serves live interactive atlas HTML with external bridge & strict CSP
                with urllib.request.urlopen(server.url, timeout=10) as resp:
                    self.assertEqual(resp.status, 200)
                    _assert_security_headers(self, resp.headers)
                    self.assertIn("text/html", resp.headers.get("Content-Type", ""))
                    html = resp.read().decode("utf-8")

                _assert_no_inline_executable_scripts(self, html)
                self.assertIn(
                    f'<script src="/assets/{serve.LIVE_BRIDGE_ASSET_NAME}"></script>',
                    html,
                )
                self.assertIn('<link rel="stylesheet" href="/assets/atlas.css" />', html)
                self.assertIn('<script src="/assets/vizdoc.js"></script>', html)
                self.assertIn('<script src="/assets/code_river.js"></script>', html)
                self.assertIn('<script src="/assets/atlas_app.js"></script>', html)
                self.assertIn(
                    '<script id="atlas-content-gz" type="application/gzip+base64"></script>',
                    html,
                )
                self.assertNotIn("__DATA_JSON__", html)
                self.assertNotIn("__JS__", html)
                self.assertNotIn("__CSS__", html)

                # External live bridge script is served cleanly from memory under /assets/
                with urllib.request.urlopen(
                    f"{server.url}assets/{serve.LIVE_BRIDGE_ASSET_NAME}", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    _assert_security_headers(self, resp.headers)
                    self.assertEqual(
                        resp.headers.get("Content-Type"), "text/javascript; charset=utf-8"
                    )
                    bridge_js = resp.read().decode("utf-8")
                self.assertIn('window.__VIZZ_LIVE_API__ = "/api";', bridge_js)
                self.assertIn("window.AtlasContentProvider", bridge_js)

                # HEAD / returns 200 with empty body and matching headers
                head_status, head_headers, head_body = _http_request(
                    server.port, "/", method="HEAD"
                )
                self.assertEqual(head_status, 200)
                self.assertEqual(head_body, b"")
                _assert_security_headers(self, head_headers)
                self.assertEqual(int(head_headers.get("Content-Length", "0")), len(html.encode()))

                # GET /api/meta
                with urllib.request.urlopen(f"{server.url}api/meta", timeout=10) as resp:
                    self.assertEqual(resp.status, 200)
                    _assert_security_headers(self, resp.headers)
                    self.assertEqual(
                        resp.headers.get("Content-Type"), "application/json; charset=utf-8"
                    )
                    meta = json.loads(resp.read().decode("utf-8"))

                self.assertEqual(meta["name"], "sample-repo")
                self.assertEqual(meta["mode"], "atlas")
                self.assertEqual(meta["vizzVersion"], __version__)
                self.assertEqual(meta["fduVersion"], str(getattr(fdu, "__version__", "unknown")))
                self.assertEqual(meta["datasets"], ["fdu_full", "fdu_crates", "lean_full"])
                initial_count = int(meta["fileCount"])
                self.assertGreaterEqual(initial_count, 3)

                # GET /api/dataset (cached)
                with urllib.request.urlopen(f"{server.url}api/dataset", timeout=10) as resp:
                    self.assertEqual(resp.status, 200)
                    _assert_security_headers(self, resp.headers)
                    dataset = json.loads(resp.read().decode("utf-8"))

                self.assertEqual(set(dataset.keys()), {"fdu_full", "fdu_crates", "lean_full"})
                initial_paths = {f["p"] for f in dataset["fdu_full"]["files"]}
                self.assertIn("README.md", initial_paths)
                self.assertIn("src/app.py", initial_paths)

                # Synthetic lean_full content keys (lean:...) are served on demand from snapshot
                first_lean_ck = dataset["lean_full"]["files"][0]["ck"]
                self.assertTrue(first_lean_ck.startswith("lean:"))
                lean_q = urllib.parse.quote(first_lean_ck, safe="")
                with urllib.request.urlopen(
                    f"{server.url}api/file?path={lean_q}", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    _assert_security_headers(self, resp.headers)
                    self.assertEqual(resp.headers.get("Content-Type"), "text/plain; charset=utf-8")
                    lean_body = resp.read().decode("utf-8")
                self.assertGreater(len(lean_body), 20)

                # Unknown or traversal lean: keys are rejected without touching disk
                for bad_lean in ("lean:does/not/exist.lean", "lean:../outside.txt"):
                    st_l, hdr_l, _ = _http_request(
                        server.port,
                        f"/api/file?path={urllib.parse.quote(bad_lean, safe='')}",
                    )
                    self.assertEqual(st_l, 403)
                    _assert_security_headers(self, hdr_l)

                # Adding a file is not visible until GET /api/dataset?refresh=1 triggers a rescan;
                # HEAD /api/dataset?refresh=1 must NEVER trigger a rebuild.
                (repo / "src" / "added_later.py").write_text("VALUE = 42\n", encoding="utf-8")
                head_ref_st, head_ref_hdr, head_ref_body = _http_request(
                    server.port, "/api/dataset?refresh=1", method="HEAD"
                )
                self.assertEqual(head_ref_st, 200)
                self.assertEqual(head_ref_body, b"")
                _assert_security_headers(self, head_ref_hdr)

                with urllib.request.urlopen(f"{server.url}api/dataset", timeout=10) as resp:
                    cached_ds = json.loads(resp.read().decode("utf-8"))
                self.assertNotIn(
                    "src/added_later.py",
                    {f["p"] for f in cached_ds["fdu_full"]["files"]},
                )
                # Newly added unindexed file cannot be read via /api/file prior to refresh
                st_unindexed, hdr_unindexed, _ = _http_request(
                    server.port, "/api/file?path=src/added_later.py"
                )
                self.assertEqual(st_unindexed, 403)
                _assert_security_headers(self, hdr_unindexed)

                with urllib.request.urlopen(
                    f"{server.url}api/dataset?refresh=1", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    _assert_security_headers(self, resp.headers)
                    refreshed_ds = json.loads(resp.read().decode("utf-8"))
                self.assertIn(
                    "src/added_later.py",
                    {f["p"] for f in refreshed_ds["fdu_full"]["files"]},
                )

                # After refresh, src/added_later.py is in allowed_files and readable
                with urllib.request.urlopen(
                    f"{server.url}api/file?path=src/added_later.py", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertIn("VALUE = 42", resp.read().decode("utf-8"))

                with urllib.request.urlopen(f"{server.url}api/meta", timeout=10) as resp:
                    refreshed_meta = json.loads(resp.read().decode("utf-8"))
                self.assertGreater(int(refreshed_meta["fileCount"]), initial_count)

                # GET /api/file for ASCII, non-ASCII UTF-8 filename, and invalid UTF-8 bytes
                with urllib.request.urlopen(
                    f"{server.url}api/file?path=README.md", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    _assert_security_headers(self, resp.headers)
                    self.assertEqual(resp.headers.get("Content-Type"), "text/plain; charset=utf-8")
                    self.assertIn("Hello from vizz serve.", resp.read().decode("utf-8"))

                unicode_q = urllib.parse.quote("docs/αβγ.md", safe="")
                with urllib.request.urlopen(
                    f"{server.url}api/file?path={unicode_q}", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    _assert_security_headers(self, resp.headers)
                    self.assertIn("Ελληνικά · αβγ", resp.read().decode("utf-8"))

                with urllib.request.urlopen(
                    f"{server.url}api/file?path=docs/invalid_utf8.txt", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    decoded = resp.read().decode("utf-8")
                    self.assertIn("\ufffd", decoded)
                    self.assertIn("prefix", decoded)

                # GET /assets/vizdoc.js, /assets/vizdoc.mjs, /assets/atlas.css
                assets_root = web_dir()
                for fname, expected_mime in (
                    ("vizdoc.js", "text/javascript; charset=utf-8"),
                    ("vizdoc.mjs", "text/javascript; charset=utf-8"),
                    ("atlas.css", "text/css; charset=utf-8"),
                ):
                    with urllib.request.urlopen(f"{server.url}assets/{fname}", timeout=10) as resp:
                        self.assertEqual(resp.status, 200)
                        _assert_security_headers(self, resp.headers)
                        self.assertEqual(resp.headers.get("Content-Type"), expected_mime)
                        self.assertEqual(resp.read(), (assets_root / fname).read_bytes())

                # Unknown route & disallowed method carry Connection: close + security headers
                status_404, headers_404, body_404 = _http_request(server.port, "/no-such-route")
                self.assertEqual(status_404, 404)
                self.assertEqual(headers_404.get("Connection"), "close")
                _assert_security_headers(self, headers_404)
                self.assertIn("error", json.loads(body_404.decode("utf-8")))

                status_405, headers_405, body_405 = _http_request(
                    server.port, "/api/meta", method="POST"
                )
                self.assertEqual(status_405, 405)
                self.assertEqual(headers_405.get("Connection"), "close")
                _assert_security_headers(self, headers_405)
                self.assertEqual(headers_405.get("Allow"), "GET, HEAD")
                self.assertIn("error", json.loads(body_405.decode("utf-8")))

            # Server leaves zero temporary fixture directories behind in repo_root
            after_entries = sorted(p.name for p in repo.iterdir())
            self.assertEqual(after_entries, before_entries)

    def test_security_allowlist_git_gitignore_toctou_limits_and_host_checks(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-sec-") as tmp:
            base = Path(tmp)
            repo, outside = _create_sample_repo(base)

            # Exact MAX_FILE_BYTES boundary (2 MiB) succeeds; 2 MiB + 1 byte returns 413
            at_limit = repo / "at_limit.txt"
            at_limit.write_bytes(b"x" * serve.MAX_FILE_BYTES)
            oversized = repo / "too_large.txt"
            oversized.write_bytes(b"a" * (serve.MAX_FILE_BYTES + 1))

            # Optional FIFO test on POSIX systems
            fifo_path = repo / "pipe.fifo"
            has_fifo = False
            if hasattr(os, "mkfifo"):
                os.mkfifo(fifo_path)
                has_fifo = True

            # Use fdu=True so .gitignore excludes .env, .env.local, and secrets/key.pem
            with serve.create_server(repo, port=0, use_fdu=True) as server:
                # 1. .git/config, .env, gitignored secrets, traversal, symlinks, non-regular files
                bad_file_cases: list[tuple[str, tuple[int, ...]]] = [
                    ("/api/file", (400,)),
                    ("/api/file?path=", (400,)),
                    ("/api/file?path=README.md&path=src/app.py", (400,)),
                    ("/api/file?path=README.md%00.txt", (400,)),
                    ("/api/file?path=.git/config", (403,)),
                    ("/api/file?path=.GIT/config", (403,)),
                    ("/api/file?path=sub/.git/HEAD", (403,)),
                    ("/api/file?path=.env", (403,)),
                    ("/api/file?path=.env.local", (403,)),
                    ("/api/file?path=secrets/key.pem", (403,)),
                    ("/api/file?path=../outside.txt", (403,)),
                    ("/api/file?path=%2e%2e%2foutside.txt", (403,)),
                    ("/api/file?path=src/%2e%2e/%2e%2e/outside.txt", (403,)),
                    ("/api/file?path=..%5coutside.txt", (403,)),
                    ("/api/file?path=/etc/passwd", (403,)),
                    (f"/api/file?path={urllib.parse.quote(str(outside), safe='')}", (403,)),
                    ("/api/file?path=escape_link.txt", (403,)),
                    ("/api/file?path=internal_link.md", (403,)),
                    ("/api/file?path=src", (403,)),
                    ("/api/file?path=.", (403,)),
                    ("/api/file?path=./README.md", (403,)),
                    ("/api/file?path=sub//nested.txt", (403,)),
                    ("/api/file?path=missing_file.txt", (403, 404)),
                ]
                if has_fifo:
                    bad_file_cases.append(("/api/file?path=pipe.fifo", (403,)))

                for target, allowed_codes in bad_file_cases:
                    status, headers, body = _http_request(server.port, target)
                    self.assertIn(
                        status,
                        allowed_codes,
                        f"Expected {allowed_codes} for {target}, got {status}: {body!r}",
                    )
                    self.assertEqual(headers.get("Connection"), "close")
                    _assert_security_headers(self, headers)
                    self.assertEqual(headers.get("Content-Type"), "application/json; charset=utf-8")
                    self.assertNotIn(b"TOP_SECRET_OUTSIDE_REPO", body)
                    self.assertNotIn(b"ghp_secret", body)
                    self.assertNotIn(b"supersecret", body)
                    self.assertNotIn(b"PRIVATE KEY MATERIAL", body)
                    self.assertIn("error", json.loads(body.decode("utf-8")))

                # 2. Post-index deletion returns 404 (indexed file removed from disk)
                (repo / "sub" / "nested.txt").unlink()
                st_del, hdr_del, _ = _http_request(server.port, "/api/file?path=sub/nested.txt")
                self.assertEqual(st_del, 404)
                _assert_security_headers(self, hdr_del)

                # 3. Post-index intermediate-directory symlink swap is blocked (TOCTOU defense)
                outside_dir = base / "outside-dir"
                outside_dir.mkdir()
                (outside_dir / "nested.txt").write_text(
                    "TOP_SECRET_OUTSIDE_REPO\n", encoding="utf-8"
                )
                (repo / "sub").rmdir()
                (repo / "sub").symlink_to(outside_dir)
                st_symdir, hdr_symdir, body_symdir = _http_request(
                    server.port, "/api/file?path=sub/nested.txt"
                )
                self.assertEqual(st_symdir, 403)
                _assert_security_headers(self, hdr_symdir)
                self.assertNotIn(b"TOP_SECRET_OUTSIDE_REPO", body_symdir)

                # 4. Binary file containing NUL bytes -> 415 Unsupported Media Type
                st_bin, hdr_bin, body_bin = _http_request(server.port, "/api/file?path=binary.dat")
                self.assertEqual(st_bin, 415)
                self.assertEqual(hdr_bin.get("Connection"), "close")
                _assert_security_headers(self, hdr_bin)
                self.assertIn("error", json.loads(body_bin.decode("utf-8")))

                # 5. Bounded read ceiling: exact 2 MiB succeeds, > 2 MiB -> 413 Payload Too Large
                st_lim, hdr_lim, body_lim = _http_request(
                    server.port, "/api/file?path=at_limit.txt"
                )
                self.assertEqual(st_lim, 200)
                _assert_security_headers(self, hdr_lim)
                self.assertEqual(len(body_lim), serve.MAX_FILE_BYTES)

                st_big, hdr_big, body_big = _http_request(
                    server.port, "/api/file?path=too_large.txt"
                )
                self.assertEqual(st_big, 413)
                self.assertEqual(hdr_big.get("Connection"), "close")
                _assert_security_headers(self, hdr_big)
                self.assertIn("error", json.loads(body_big.decode("utf-8")))

                # 6. Asset allowlist & path traversal rejection
                for asset_target, allowed_codes in (
                    ("/assets/../cli.py", (400, 404)),
                    ("/assets/%2e%2e%2fcli.py", (400, 404)),
                    ("/assets/..%5ccli.py", (400, 404)),
                    ("/assets/", (400, 404)),
                    ("/assets/vizdoc.d.ts", (404,)),
                    ("/assets/does-not-exist.js", (404,)),
                ):
                    st_a, hdr_a, body_a = _http_request(server.port, asset_target)
                    self.assertIn(
                        st_a,
                        allowed_codes,
                        f"Expected {allowed_codes} for {asset_target}, got {st_a}",
                    )
                    self.assertEqual(hdr_a.get("Connection"), "close")
                    _assert_security_headers(self, hdr_a)
                    self.assertIn("error", json.loads(body_a.decode("utf-8")))

                # 7. DNS-rebinding Host header protection (including 127.0.0.2 when bound to 127.0.0.1)
                for bad_host in (
                    "evil.example:12345",
                    "evil.example",
                    f"evil.example:{server.port}",
                    f"localhost.evil.example:{server.port}",
                    f"127.0.0.2:{server.port}",
                    "127.0.0.1:1",
                    f"127.0.0.1:0{server.port}",
                    "localhost:1",
                    "[::1]:1",
                    f"[::1%lo0]:{server.port}",
                    "127.0.0.1@evil.example",
                ):
                    st_h, hdr_h, body_h = _http_request(
                        server.port, "/api/meta", headers={"Host": bad_host}
                    )
                    self.assertEqual(st_h, 403, f"Expected 403 for Host={bad_host!r}, got {st_h}")
                    self.assertEqual(hdr_h.get("Connection"), "close")
                    _assert_security_headers(self, hdr_h)
                    self.assertIn("error", json.loads(body_h.decode("utf-8")))

                # 8. Missing Host header & duplicate Host headers over raw TCP socket -> 403 + close
                for raw_req in (
                    b"GET /api/meta HTTP/1.1\r\nConnection: keep-alive\r\n\r\n",
                    (
                        f"GET /api/meta HTTP/1.1\r\n"
                        f"Host: 127.0.0.1:{server.port}\r\n"
                        f"Host: evil.example\r\n"
                        f"Connection: keep-alive\r\n\r\n"
                    ).encode("ascii"),
                ):
                    raw_resp = _raw_tcp_exchange(server.port, raw_req).decode(
                        "utf-8", errors="replace"
                    )
                    self.assertTrue(
                        raw_resp.startswith("HTTP/1.1 403 "),
                        f"Expected 403 for raw request, got: {raw_resp[:120]!r}",
                    )
                    self.assertIn("X-Content-Type-Options: nosniff", raw_resp)
                    self.assertIn("Connection: close", raw_resp)
                    self.assertIn("script-src 'self';", raw_resp)

                # 9. Valid loopback Host variants succeed
                for good_host in (
                    f"127.0.0.1:{server.port}",
                    "127.0.0.1",
                    f"localhost:{server.port}",
                    f"localhost.:{server.port}",
                    "localhost",
                    f"[::1]:{server.port}",
                    "[::1]",
                ):
                    st_ok, _hdr_ok, _body_ok = _http_request(
                        server.port, "/api/meta", headers={"Host": good_host}
                    )
                    self.assertEqual(
                        st_ok, 200, f"Expected 200 for valid loopback Host={good_host!r}"
                    )

    def test_direct_read_repo_file_and_eacces_returns_403(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-direct-") as tmp:
            base = Path(tmp)
            repo, _outside = _create_sample_repo(base)

            # Direct _read_repo_file defense-in-depth rejects .git, symlinks, dirs, missing
            with self.assertRaises(serve._HttpError) as ctx_git:
                serve._read_repo_file(repo, ".git/config")
            self.assertEqual(ctx_git.exception.status, 403)

            with self.assertRaises(serve._HttpError) as ctx_sym:
                serve._read_repo_file(repo, "escape_link.txt")
            self.assertEqual(ctx_sym.exception.status, 403)

            with self.assertRaises(serve._HttpError) as ctx_dir:
                serve._read_repo_file(repo, "src")
            self.assertEqual(ctx_dir.exception.status, 403)

            with self.assertRaises(serve._HttpError) as ctx_miss:
                serve._read_repo_file(repo, "missing_file.txt")
            self.assertEqual(ctx_miss.exception.status, 404)

            # Intermediate-directory symlink rejected directly on BOTH POSIX dir_fd & fallback
            outside_dir = base / "outside-target"
            outside_dir.mkdir()
            (outside_dir / "leak.txt").write_text("LEAKED\n", encoding="utf-8")
            (repo / "symdir").symlink_to(outside_dir)

            with self.assertRaises(serve._HttpError) as ctx_posix_symdir:
                serve._read_repo_file(repo, "symdir/leak.txt")
            self.assertEqual(ctx_posix_symdir.exception.status, 403)

            with (
                mock.patch.object(serve, "_SUPPORTS_POSIX_DIR_FD", False),
                self.assertRaises(serve._HttpError) as ctx_fb_symdir,
            ):
                serve._read_repo_file(repo, "symdir/leak.txt")
            self.assertEqual(ctx_fb_symdir.exception.status, 403)

            # Mode-000 unreadable parent directory returns 403 (not 500) on POSIX non-root hosts
            if os.name == "posix" and hasattr(os, "geteuid") and os.geteuid() != 0:
                locked_dir = repo / "locked"
                locked_dir.mkdir()
                locked_file = locked_dir / "indexed.txt"
                locked_file.write_text("initially readable\n", encoding="utf-8")
                with serve.create_server(repo, port=0, use_fdu=True) as server:
                    os.chmod(locked_dir, 0o000)
                    try:
                        # Direct _read_repo_file via POSIX dir_fd -> 403
                        with self.assertRaises(serve._HttpError) as ctx_eacces:
                            serve._read_repo_file(repo, "locked/indexed.txt")
                        self.assertEqual(ctx_eacces.exception.status, 403)

                        # Direct _read_repo_file via fallback path -> 403
                        with (
                            mock.patch.object(serve, "_SUPPORTS_POSIX_DIR_FD", False),
                            self.assertRaises(serve._HttpError) as ctx_eacces_fb,
                        ):
                            serve._read_repo_file(repo, "locked/indexed.txt")
                        self.assertEqual(ctx_eacces_fb.exception.status, 403)

                        # Over HTTP for an already-indexed file whose parent became mode-000 -> 403
                        st_eacces, hdr_eacces, body_eacces = _http_request(
                            server.port, "/api/file?path=locked/indexed.txt"
                        )
                        self.assertEqual(st_eacces, 403)
                        _assert_security_headers(self, hdr_eacces)
                        self.assertIn("error", json.loads(body_eacces.decode("utf-8")))
                    finally:
                        os.chmod(locked_dir, 0o700)

    def test_unknown_methods_malformed_requests_send_error_and_keepalive_close(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-proto-") as tmp:
            repo, _outside = _create_sample_repo(Path(tmp))
            with serve.create_server(repo, port=0, use_fdu=False) as server:
                # 1. Unknown methods (TRACE, PROPFIND) with valid Host -> 405 JSON + security headers + close
                for method in ("TRACE", "PROPFIND", "CONNECT"):
                    raw_req = (
                        f"{method} /api/meta HTTP/1.1\r\n"
                        f"Host: 127.0.0.1:{server.port}\r\n"
                        f"Connection: keep-alive\r\n\r\n"
                    ).encode("ascii")
                    raw_resp = _raw_tcp_exchange(server.port, raw_req).decode(
                        "utf-8", errors="replace"
                    )
                    self.assertTrue(
                        raw_resp.startswith("HTTP/1.1 405 "),
                        f"Expected 405 for {method}, got: {raw_resp[:160]!r}",
                    )
                    self.assertIn("Allow: GET, HEAD", raw_resp)
                    self.assertIn("Connection: close", raw_resp)
                    self.assertIn("Content-Type: application/json; charset=utf-8", raw_resp)
                    self.assertIn("X-Content-Type-Options: nosniff", raw_resp)
                    self.assertIn("script-src 'self';", raw_resp)
                    self.assertNotIn("<html", raw_resp.lower())

                # 2. Unknown method with evil Host -> 403 (Host checked BEFORE method error!)
                raw_trace_evil = (
                    b"TRACE /api/meta HTTP/1.1\r\n"
                    b"Host: evil.example\r\n"
                    b"Connection: keep-alive\r\n\r\n"
                )
                resp_trace_evil = _raw_tcp_exchange(server.port, raw_trace_evil).decode(
                    "utf-8", errors="replace"
                )
                self.assertTrue(resp_trace_evil.startswith("HTTP/1.1 403 "))
                self.assertIn("Connection: close", resp_trace_evil)
                self.assertIn("X-Content-Type-Options: nosniff", resp_trace_evil)

                # 3. Malformed HTTP requests hit overridden send_error -> JSON + security headers + close
                for raw_bad, expected_prefix in (
                    (b"GARBAGE\r\n\r\n", "HTTP/1.1 400 "),
                    (b"GET / BADPROTO\r\n\r\n", "HTTP/1.1 400 "),
                    (b"GET / HTTP/2.0\r\nHost: 127.0.0.1\r\n\r\n", "HTTP/1.1 505 "),
                    (b"GET /\r\n", "HTTP/1.1 505 "),
                    (b"GET /" + b"a" * 66000 + b" HTTP/1.1\r\n\r\n", "HTTP/1.1 414 "),
                ):
                    raw_resp = _raw_tcp_exchange(server.port, raw_bad).decode(
                        "utf-8", errors="replace"
                    )
                    self.assertTrue(
                        raw_resp.startswith(expected_prefix),
                        f"Expected {expected_prefix!r} for malformed request, got {raw_resp[:160]!r}",
                    )
                    self.assertIn("Content-Type: application/json; charset=utf-8", raw_resp)
                    self.assertIn("X-Content-Type-Options: nosniff", raw_resp)
                    self.assertIn("Cache-Control: no-store", raw_resp)
                    self.assertIn("Referrer-Policy: no-referrer", raw_resp)
                    self.assertIn("script-src 'self';", raw_resp)
                    self.assertIn("Connection: close", raw_resp)
                    self.assertNotIn("<html", raw_resp.lower())

                # 4. Keep-alive desync prevention: POST with unread smuggled body must close after 405
                smuggled_body = (
                    f"GET /api/meta HTTP/1.1\r\nHost: 127.0.0.1:{server.port}\r\n\r\n"
                ).encode("ascii")
                post_with_body = (
                    f"POST /api/meta HTTP/1.1\r\n"
                    f"Host: 127.0.0.1:{server.port}\r\n"
                    f"Connection: keep-alive\r\n"
                    f"Content-Length: {len(smuggled_body)}\r\n\r\n"
                ).encode("ascii") + smuggled_body
                raw_post_resp = _raw_tcp_exchange(server.port, post_with_body).decode(
                    "utf-8", errors="replace"
                )
                self.assertTrue(raw_post_resp.startswith("HTTP/1.1 405 "))
                self.assertIn("Connection: close", raw_post_resp)
                # Confirm exactly ONE HTTP response was written (smuggled GET was NEVER processed)
                self.assertEqual(raw_post_resp.count("HTTP/1.1 "), 1)

    def test_cross_site_refresh_blocking_and_single_flight_coalescing(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-refresh-") as tmp:
            repo, _outside = _create_sample_repo(Path(tmp))
            with serve.create_server(repo, port=0, use_fdu=False) as server:
                # Cross-site Sec-Fetch-Site and cross-origin Origin headers rejected with 403
                for bad_headers in (
                    {"Sec-Fetch-Site": "cross-site"},
                    {"Sec-Fetch-Site": "same-site"},
                    {"Origin": "https://evil.example"},
                    {"Origin": "http://evil.example"},
                    {"Origin": f"https://127.0.0.1:{server.port}"},
                    {"Origin": "http://127.0.0.1:1"},
                    {"Origin": "http://127.0.0.1"},
                    {"Origin": "null"},
                ):
                    st, hdr, body = _http_request(
                        server.port, "/api/dataset?refresh=1", headers=bad_headers
                    )
                    self.assertEqual(st, 403, f"Expected 403 for headers={bad_headers!r}, got {st}")
                    self.assertEqual(hdr.get("Connection"), "close")
                    _assert_security_headers(self, hdr)
                    self.assertIn("error", json.loads(body.decode("utf-8")))

                # Same-origin Sec-Fetch-Site and matching loopback Origin succeed
                for ok_headers in (
                    {"Sec-Fetch-Site": "same-origin"},
                    {"Sec-Fetch-Site": "none"},
                    {"Origin": f"http://127.0.0.1:{server.port}"},
                    {"Origin": f"http://localhost:{server.port}"},
                ):
                    st, hdr, _ = _http_request(server.port, "/api/meta", headers=ok_headers)
                    self.assertEqual(st, 200, f"Expected 200 for headers={ok_headers!r}, got {st}")
                    _assert_security_headers(self, hdr)

                # Single-flight coalescing: 6 concurrent ?refresh=1 requests run only ONE rebuild
                state = server._httpd.vizz_state
                orig_build = state._build_snapshot
                build_calls = 0
                build_lock = threading.Lock()
                started = threading.Event()
                release = threading.Event()

                def slow_build() -> serve._DatasetSnapshot:
                    nonlocal build_calls
                    with build_lock:
                        build_calls += 1
                    started.set()
                    release.wait(timeout=5.0)
                    return orig_build()

                with mock.patch.object(state, "_build_snapshot", side_effect=slow_build):

                    def call_refresh(_i: int) -> int:
                        st, _hdr, body = _http_request(server.port, "/api/dataset?refresh=1")
                        json.loads(body.decode("utf-8"))
                        return st

                    with ThreadPoolExecutor(max_workers=6) as pool:
                        futures = [pool.submit(call_refresh, i) for i in range(6)]
                        self.assertTrue(started.wait(timeout=5.0))
                        # Let the remaining 5 concurrent HTTP requests attach to the in-flight rebuild
                        time.sleep(0.15)
                        release.set()
                        statuses = [f.result(timeout=10.0) for f in futures]

                self.assertEqual(statuses, [200] * 6)
                self.assertEqual(build_calls, 1)

    def test_host_validation_loopback_variants_and_non_loopback_warning(self) -> None:
        # Unit-test loopback helpers including 127.0.0.2, localhost., ::1, ::ffff:127.0.0.1
        self.assertTrue(serve._is_loopback_host("127.0.0.1"))
        self.assertTrue(serve._is_loopback_host("127.0.0.2"))
        self.assertTrue(serve._is_loopback_host("localhost"))
        self.assertTrue(serve._is_loopback_host("localhost."))
        self.assertTrue(serve._is_loopback_host("::1"))
        self.assertTrue(serve._is_loopback_host("[::1]"))
        self.assertTrue(serve._is_loopback_host("::ffff:127.0.0.1"))
        self.assertFalse(serve._is_loopback_host("0.0.0.0"))
        self.assertFalse(serve._is_loopback_host("::"))
        self.assertFalse(serve._is_loopback_host("192.168.1.10"))

        allowed_127_2 = serve._allowed_loopback_hosts("127.0.0.2")
        self.assertIn("127.0.0.2", allowed_127_2)
        self.assertTrue(
            serve._validate_loopback_host_header(["127.0.0.2:8080"], 8080, allowed_127_2)
        )
        self.assertFalse(serve._validate_loopback_host_header(["127.0.0.2:8080"], 8080))

        with tempfile.TemporaryDirectory(prefix="vizz-serve-hosts-") as tmp:
            repo, _outside = _create_sample_repo(Path(tmp))

            # Empty and whitespace-only hosts are rejected with ValueError
            for bad_bind_host in ("", "   ", "[]", "127.0.0.1 evil"):
                with self.assertRaises(ValueError):
                    serve.create_server(repo, host=bad_bind_host, use_fdu=False)

            # Trailing-dot --host localhost. enforces loopback DNS-rebinding Host checks!
            with serve.create_server(repo, host="localhost.", port=0, use_fdu=False) as srv_dot:
                self.assertTrue(srv_dot._httpd.enforce_loopback_host)
                self.assertEqual(srv_dot.url, f"http://localhost:{srv_dot.port}/")
                st_evil, _, _ = _http_request(
                    srv_dot.port, "/api/meta", headers={"Host": "evil.example"}
                )
                self.assertEqual(st_evil, 403)
                st_dot, _, _ = _http_request(
                    srv_dot.port, "/api/meta", headers={"Host": f"localhost.:{srv_dot.port}"}
                )
                self.assertEqual(st_dot, 200)

            # IPv6 loopback --host ::1
            try:
                srv_v6 = serve.create_server(repo, host="::1", port=0, use_fdu=False)
            except OSError:
                srv_v6 = None
            if srv_v6 is not None:
                with srv_v6:
                    self.assertTrue(srv_v6._httpd.enforce_loopback_host)
                    self.assertEqual(srv_v6.url, f"http://[::1]:{srv_v6.port}/")
                    st_v6, hdr_v6, _ = _http_request(
                        srv_v6.port,
                        "/api/meta",
                        host="::1",
                        headers={"Host": f"[::1]:{srv_v6.port}"},
                    )
                    self.assertEqual(st_v6, 200)
                    _assert_security_headers(self, hdr_v6)
                    st_v6_bad, _, _ = _http_request(
                        srv_v6.port,
                        "/api/meta",
                        host="::1",
                        headers={"Host": "evil.example"},
                    )
                    self.assertEqual(st_v6_bad, 403)

            # Non-127.0.0.1 loopback --host 127.0.0.2 (live test where host OS assigns 127.0.0.2)
            try:
                srv_127_2 = serve.create_server(repo, host="127.0.0.2", port=0, use_fdu=False)
            except OSError as exc:
                if exc.errno not in (errno.EADDRNOTAVAIL, errno.EACCES):
                    raise
                srv_127_2 = None
            if srv_127_2 is not None:
                with srv_127_2:
                    self.assertTrue(srv_127_2._httpd.enforce_loopback_host)
                    self.assertEqual(srv_127_2.url, f"http://127.0.0.2:{srv_127_2.port}/")
                    st_2, _, _ = _http_request(
                        srv_127_2.port,
                        "/api/meta",
                        host="127.0.0.2",
                        headers={"Host": f"127.0.0.2:{srv_127_2.port}"},
                    )
                    self.assertEqual(st_2, 200)
                    st_2_bad, _, _ = _http_request(
                        srv_127_2.port,
                        "/api/meta",
                        host="127.0.0.2",
                        headers={"Host": "evil.example"},
                    )
                    self.assertEqual(st_2_bad, 403)

            # Non-loopback wildcard bind (--host 0.0.0.0) emits stderr warning and formats usable URL
            stderr_buf = io.StringIO()
            with contextlib.redirect_stderr(stderr_buf):
                srv_wild = serve.create_server(repo, host="0.0.0.0", port=0, use_fdu=False)
            with srv_wild:
                self.assertFalse(srv_wild._httpd.enforce_loopback_host)
                self.assertEqual(srv_wild.bound_host, "0.0.0.0")
                self.assertEqual(srv_wild.url, f"http://127.0.0.1:{srv_wild.port}/")
                self.assertIn("warning:", stderr_buf.getvalue().lower())
                self.assertIn("0.0.0.0", stderr_buf.getvalue())

    def test_bounded_concurrency_rejects_overflow_with_503(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-cap-") as tmp:
            repo, _outside = _create_sample_repo(Path(tmp))
            with serve.create_server(repo, port=0, use_fdu=False) as server:
                # Replace semaphore with capacity=1 to deterministically exercise 503 overflow
                server._httpd._request_semaphore = threading.BoundedSemaphore(1)
                # Hold the 1 slot with an idle TCP connection
                with socket.create_connection(("127.0.0.1", server.port), timeout=5) as held:
                    # Send partial header so handler thread is actively occupying the 1 slot
                    held.sendall(b"GET /api/meta HTTP/1.1\r\n")
                    time.sleep(0.1)
                    raw_503 = _raw_tcp_exchange(
                        server.port,
                        f"GET /api/meta HTTP/1.1\r\nHost: 127.0.0.1:{server.port}\r\n\r\n".encode(
                            "ascii"
                        ),
                    ).decode("utf-8", errors="replace")
                    self.assertTrue(
                        raw_503.startswith("HTTP/1.1 503 "),
                        f"Expected 503 when saturated, got: {raw_503[:160]!r}",
                    )
                    self.assertIn("Connection: close", raw_503)
                    self.assertIn("X-Content-Type-Options: nosniff", raw_503)
                    self.assertIn("script-src 'self';", raw_503)

    def test_cross_thread_close_stops_synchronous_serve_forever(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-close-") as tmp:
            repo, _outside = _create_sample_repo(Path(tmp))
            server = serve.create_server(repo, port=0, use_fdu=False)
            errors: list[BaseException] = []
            ready = threading.Event()

            def run_sync() -> None:
                try:
                    ready.set()
                    server.serve_forever()
                except BaseException as exc:
                    errors.append(exc)

            worker = threading.Thread(target=run_sync, daemon=True)
            worker.start()
            self.assertTrue(ready.wait(timeout=5.0))

            # Wait briefly until server is accepting requests
            deadline = time.monotonic() + 5.0
            while time.monotonic() < deadline:
                try:
                    st, _, _ = _http_request(server.port, "/api/meta")
                    if st == 200:
                        break
                except OSError:
                    time.sleep(0.02)

            # Calling close() from another thread cleanly shuts down serve_forever()
            server.close()
            worker.join(timeout=5.0)
            self.assertFalse(worker.is_alive(), "serve_forever() thread did not stop on close()")
            self.assertEqual(errors, [])

            # Calling start() or serve_forever() after close() fails cleanly
            with self.assertRaises(RuntimeError):
                server.start()
            with self.assertRaises(RuntimeError):
                server.serve_forever()

    def test_concurrent_multithread_requests(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-conc-") as tmp:
            repo, _outside = _create_sample_repo(Path(tmp))
            with serve.create_server(repo, port=0, use_fdu=True) as server:
                unicode_q = urllib.parse.quote("docs/αβγ.md", safe="")
                targets = [
                    f"{server.url}api/meta",
                    f"{server.url}api/file?path=README.md",
                    f"{server.url}api/file?path=src/app.py",
                    f"{server.url}api/file?path={unicode_q}",
                    f"{server.url}api/dataset",
                    f"{server.url}assets/vizdoc.js",
                    f"{server.url}assets/{serve.LIVE_BRIDGE_ASSET_NAME}",
                    f"{server.url}api/meta",
                ]

                def fetch_one(idx: int) -> tuple[int, bytes]:
                    url = targets[idx % len(targets)]
                    with urllib.request.urlopen(url, timeout=10) as resp:
                        return resp.status, resp.read()

                with ThreadPoolExecutor(max_workers=8) as pool:
                    results = list(pool.map(fetch_one, range(32)))

                self.assertEqual(len(results), 32)
                for status, payload in results:
                    self.assertEqual(status, 200)
                    self.assertGreater(len(payload), 0)

                # Concurrent refresh + reads stay thread-safe
                def mixed_worker(idx: int) -> int:
                    url = (
                        f"{server.url}api/dataset?refresh=1"
                        if idx == 0
                        else f"{server.url}api/meta"
                    )
                    with urllib.request.urlopen(url, timeout=15) as resp:
                        json.loads(resp.read().decode("utf-8"))
                        return int(resp.status)

                with ThreadPoolExecutor(max_workers=8) as pool:
                    statuses = list(pool.map(mixed_worker, range(8)))
                self.assertEqual(statuses, [200] * 8)

    def test_mathlib_mode_archive_preservation_allowlist_and_validation(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-mathlib-") as tmp:
            base = Path(tmp)
            repo = base / "mathlib4-mini"
            (repo / "Mathlib").mkdir(parents=True)
            (repo / ".git").mkdir()
            (repo / ".git" / "config").write_text("[core]\n", encoding="utf-8")
            (repo / ".env").write_text("SECRET=1\n", encoding="utf-8")
            (repo / "Mathlib" / "Init.lean").write_text(
                "module\ndef demoConst : Nat := 7\n", encoding="utf-8"
            )
            data_json = base / "mathlib4-data.json"
            synthetic = _make_synthetic_mathlib(repo)
            # Even if a malicious data_json tries to sneak .git/config or ../outside.txt into files,
            # canonical allowlist filtering excludes them.
            synthetic["files"].append(
                [1, ".git/config", 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, [0], 0, []]
            )
            synthetic["files"].append(
                [2, "../outside.txt", 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, [0], 0, []]
            )
            data_json.write_text(json.dumps(synthetic), encoding="utf-8")

            # Sibling .content.gz.b64 archive is preserved in live HTML for Layer 2 compatibility
            raw_arch = json.dumps(
                {"Mathlib/Init.lean": "module\ndef demoConst : Nat := 7\n"}
            ).encode("utf-8")
            arch_b64 = base64.b64encode(gzip.compress(raw_arch, mtime=0)).decode("ascii")
            arch_path = data_json.with_suffix(".content.gz.b64")
            arch_path.write_text(arch_b64, encoding="ascii")

            with serve.create_server(repo, port=0, mode="mathlib", data_json=data_json) as server:
                self.assertEqual(server.mode, "mathlib")

                with urllib.request.urlopen(server.url, timeout=10) as resp:
                    self.assertEqual(resp.status, 200)
                    _assert_security_headers(self, resp.headers)
                    html = resp.read().decode("utf-8")

                _assert_no_inline_executable_scripts(self, html)
                self.assertIn('id="mathlib4-data"', html)
                self.assertIn(
                    f'<script id="mathlib4-content-gz" type="application/gzip+base64">{arch_b64}</script>',
                    html,
                )
                self.assertIn('<link rel="stylesheet" href="/assets/atlas.css" />', html)
                self.assertIn(
                    f'<script src="/assets/{serve.LIVE_BRIDGE_ASSET_NAME}"></script>',
                    html,
                )
                self.assertIn('<script src="/assets/code_river.js"></script>', html)
                self.assertIn('<script src="/assets/mathlib4_app.js"></script>', html)

                with urllib.request.urlopen(f"{server.url}api/meta", timeout=10) as resp:
                    meta = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(meta["mode"], "mathlib")
                self.assertEqual(meta["datasets"], ["mathlib4"])
                self.assertEqual(meta["fileCount"], 1)

                with urllib.request.urlopen(f"{server.url}api/dataset", timeout=10) as resp:
                    ds = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(ds["meta"]["headSha"], "deadbeef")

                # Refresh re-reads updated data_json from disk
                synthetic["meta"]["headSha"] = "cafebabe"
                data_json.write_text(json.dumps(synthetic), encoding="utf-8")
                with urllib.request.urlopen(
                    f"{server.url}api/dataset?refresh=1", timeout=10
                ) as resp:
                    refreshed = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(refreshed["meta"]["headSha"], "cafebabe")

                # On-demand .lean file serving works for indexed file, rejects .git & .env
                with urllib.request.urlopen(
                    f"{server.url}api/file?path=Mathlib/Init.lean", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertIn("def demoConst : Nat := 7", resp.read().decode("utf-8"))

                for forbidden in (".git/config", ".env", "../outside.txt"):
                    st_f, hdr_f, _ = _http_request(
                        server.port, f"/api/file?path={urllib.parse.quote(forbidden, safe='')}"
                    )
                    self.assertEqual(st_f, 403)
                    _assert_security_headers(self, hdr_f)

            # Defensive validation rejects malformed --data-json structures with ValueError
            for bad_payload in (
                "{not-valid-json",
                "[]",
                json.dumps({"stats": "not-a-dict", "files": []}),
                json.dumps({"stats": {"files": "not-an-int"}, "files": []}),
                json.dumps({"stats": {}, "files": "not-a-list"}),
            ):
                bad_json = base / "bad.json"
                bad_json.write_text(bad_payload, encoding="utf-8")
                with self.assertRaises(ValueError):
                    serve.create_server(repo, port=0, mode="mathlib", data_json=bad_json)

    def test_asset_hardening_and_mathlib_live_extraction(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-extra-") as tmp:
            base = Path(tmp)
            fake_web = base / "web"
            fake_web.mkdir()
            font_bytes = b"wOF2fakefontpayload"
            (fake_web / "demo.woff2").write_bytes(font_bytes)
            (fake_web / "sub").mkdir()
            (fake_web / "sub" / "nested.woff2").write_bytes(font_bytes)
            (fake_web / "link.woff2").symlink_to(fake_web / "demo.woff2")
            (fake_web / "dir.js").mkdir()
            (fake_web / "huge.js").write_bytes(b"x" * (serve.MAX_ASSET_BYTES + 1))

            data, mime = serve._read_asset_file(fake_web.resolve(), "demo.woff2")
            self.assertEqual(data, font_bytes)
            self.assertEqual(mime, "font/woff2")

            with self.assertRaises(serve._HttpError) as nested_ctx:
                serve._read_asset_file(fake_web.resolve(), "sub/nested.woff2")
            self.assertEqual(nested_ctx.exception.status, 400)

            with self.assertRaises(serve._HttpError) as link_ctx:
                serve._read_asset_file(fake_web.resolve(), "link.woff2")
            self.assertEqual(link_ctx.exception.status, 403)

            with self.assertRaises(serve._HttpError) as dir_ctx:
                serve._read_asset_file(fake_web.resolve(), "dir.js")
            self.assertEqual(dir_ctx.exception.status, 403)

            with self.assertRaises(serve._HttpError) as huge_ctx:
                serve._read_asset_file(fake_web.resolve(), "huge.js")
            self.assertEqual(huge_ctx.exception.status, 413)

            if hasattr(os, "mkfifo"):
                os.mkfifo(fake_web / "pipe.js")
                with self.assertRaises(serve._HttpError) as fifo_ctx:
                    serve._read_asset_file(fake_web.resolve(), "pipe.js")
                self.assertEqual(fifo_ctx.exception.status, 403)

            # mode="mathlib" without --data-json extracts live AND preserves embedded archive
            mrepo = base / "mathlib-live"
            (mrepo / "Mathlib").mkdir(parents=True)
            (mrepo / "Mathlib" / "Init.lean").write_text(
                "module\ndef liveConst : Nat := 1\n", encoding="utf-8"
            )
            with serve.create_server(mrepo, port=0, mode="mathlib") as server:
                with urllib.request.urlopen(server.url, timeout=10) as resp:
                    html = resp.read().decode("utf-8")
                _assert_no_inline_executable_scripts(self, html)
                # Flagship archive is non-empty so Layer 2 reader works standalone
                m_gz = re.search(
                    r'<script id="mathlib4-content-gz" type="application/gzip\+base64">([^<]+)</script>',
                    html,
                )
                self.assertIsNotNone(m_gz)
                assert m_gz is not None
                decompressed = json.loads(
                    gzip.decompress(base64.b64decode(m_gz.group(1))).decode("utf-8")
                )
                self.assertIn("Mathlib/Init.lean", decompressed)

                with urllib.request.urlopen(f"{server.url}api/meta", timeout=10) as resp:
                    meta = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(meta["mode"], "mathlib")
                self.assertEqual(meta["fileCount"], 1)
                with urllib.request.urlopen(
                    f"{server.url}api/file?path=Mathlib/Init.lean", timeout=10
                ) as resp:
                    self.assertIn("def liveConst : Nat := 1", resp.read().decode("utf-8"))

    def test_send_bytes_catches_timeout_and_connection_abort_cleanly(self) -> None:
        """Verify mid-write TimeoutError / ConnectionAbortedError close cleanly without 500."""
        for exc_cls in (
            TimeoutError,
            ConnectionAbortedError,
            BrokenPipeError,
            ConnectionResetError,
        ):
            handler = object.__new__(serve._VizzRequestHandler)
            handler.close_connection = False
            mock_wfile = mock.Mock()
            mock_wfile.write.side_effect = exc_cls("simulated socket failure")
            handler.wfile = mock_wfile
            with (
                mock.patch.object(handler, "send_response"),
                mock.patch.object(handler, "send_header"),
                mock.patch.object(handler, "end_headers"),
            ):
                handler._send_bytes(200, "text/plain; charset=utf-8", b"payload")
            self.assertTrue(handler.close_connection)

    def test_create_server_validation_errors(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-val-") as tmp:
            base = Path(tmp)
            missing = base / "does-not-exist"
            with self.assertRaises(ValueError):
                serve.create_server(base, mode="invalid")
            with self.assertRaises(ValueError):
                serve.create_server(base, port=70000)
            with self.assertRaises(ValueError):
                serve.create_server(base, port=-1)
            with self.assertRaises(ValueError):
                serve.create_server(base, host="")
            with self.assertRaises(FileNotFoundError):
                serve.create_server(missing)
            dummy_json = base / "d.json"
            dummy_json.write_text("{}", encoding="utf-8")
            with self.assertRaises(ValueError):
                serve.create_server(base, mode="dossier", data_json=dummy_json)
            with self.assertRaises(ValueError):
                serve.create_server(base, mode="atlas", data_json=dummy_json)
            with self.assertRaises(ValueError):
                serve.create_server(base, mode="atlas", overlay_path=dummy_json)
            with self.assertRaises(FileNotFoundError):
                serve.create_server(base, mode="dossier", overlay_path=base / "no-overlay.json")

    def test_cli_serve_help_errors_and_keyboard_interrupt(self) -> None:
        help_out = io.StringIO()
        with (
            contextlib.redirect_stdout(help_out),
            self.assertRaises(SystemExit) as ctx,
        ):
            cli.main(["serve", "--help"])
        self.assertEqual(ctx.exception.code, 0)
        help_text = help_out.getvalue()
        for flag in (
            "--host",
            "--port",
            "--mode",
            "--overlay",
            "--github",
            "--no-github",
            "--fontset",
            "--font-cache",
            "--data-json",
            "--fonts-dir",
            "--no-fdu",
            "--open",
            "--no-open",
        ):
            self.assertIn(flag, help_text)

        # --data-json with --mode atlas or --overlay with --mode atlas fails cleanly at parse time
        for bad_combo in (
            ["serve", "--mode", "atlas", "--data-json", "mathlib.json"],
            ["serve", "--mode", "atlas", "--overlay", "overlay.json"],
        ):
            err_out = io.StringIO()
            with (
                contextlib.redirect_stderr(err_out),
                self.assertRaises(SystemExit) as ctx_err,
            ):
                cli.main(bad_combo)
            self.assertEqual(ctx_err.exception.code, 2)

        # Clean CLI error handling (exit code 2, concise stderr, no traceback)
        with tempfile.TemporaryDirectory(prefix="vizz-serve-cli-") as tmp:
            base = Path(tmp)
            repo, _outside = _create_sample_repo(base)

            for bad_argv in (
                ["serve", str(base / "does-not-exist"), "--no-open"],
                ["serve", str(repo), "--port", "-1", "--no-open", "--no-fdu"],
                ["serve", str(repo), "--port", "70000", "--no-open", "--no-fdu"],
                ["serve", str(repo), "--host", "", "--no-open", "--no-fdu"],
            ):
                stderr_buf = io.StringIO()
                with contextlib.redirect_stderr(stderr_buf):
                    rc_bad = cli.main(bad_argv)
                self.assertEqual(rc_bad, 2, f"Expected rc=2 for {bad_argv}")
                self.assertIn("error:", stderr_buf.getvalue())
                self.assertNotIn("Traceback", stderr_buf.getvalue())

            # EADDRINUSE returns exit code 2 cleanly without traceback
            with serve.create_server(repo, port=0, use_fdu=False) as occupied:
                stderr_busy = io.StringIO()
                with contextlib.redirect_stderr(stderr_busy):
                    rc_busy = cli.main(
                        ["serve", str(repo), "--port", str(occupied.port), "--no-open", "--no-fdu"]
                    )
                self.assertEqual(rc_busy, 2)
                self.assertIn("error:", stderr_busy.getvalue())

            # Verify --no-open suppresses webbrowser.open and KeyboardInterrupt exits 0 cleanly
            stdout_buf = io.StringIO()
            with (
                mock.patch.object(serve.VizzServer, "serve_forever", side_effect=KeyboardInterrupt),
                mock.patch.object(serve.webbrowser, "open") as mock_open,
                contextlib.redirect_stdout(stdout_buf),
            ):
                rc = cli.main(["serve", str(repo), "--no-open", "--no-fdu"])
            self.assertEqual(rc, 0)
            mock_open.assert_not_called()
            printed = stdout_buf.getvalue()
            self.assertRegex(printed, re.compile(r"http://127\.0\.0\.1:\d+/"))
            self.assertIn("Shutting down", printed)

            # Default (--open) calls webbrowser.open with the bound URL
            stdout_buf2 = io.StringIO()
            with (
                mock.patch.object(serve.VizzServer, "serve_forever", side_effect=KeyboardInterrupt),
                mock.patch.object(serve.webbrowser, "open") as mock_open2,
                contextlib.redirect_stdout(stdout_buf2),
            ):
                rc2 = cli.main(["serve", str(repo), "--no-fdu"])
            self.assertEqual(rc2, 0)
            mock_open2.assert_called_once()
            opened_url = str(mock_open2.call_args[0][0])
            self.assertRegex(opened_url, re.compile(r"^http://127\.0\.0\.1:\d+/$"))


class TestServeFontsetEndpoints(unittest.TestCase):
    def test_fontsets_api_css_etag_and_blob_allowlist(self) -> None:
        import hashlib

        from vizz import fonts

        fake_woff2 = b"wOF2\x00\x01\x00\x00live-serve-public-blob"
        sha = hashlib.sha256(fake_woff2).hexdigest()
        public = fonts.load_builtin_fontset("public")

        with tempfile.TemporaryDirectory(prefix="vizz-serve-fonts-") as tmp:
            base = Path(tmp)
            repo, _outside = _create_sample_repo(base)
            cache_dir = base / "font-cache"
            (cache_dir / "blobs").mkdir(parents=True)
            (cache_dir / "manifests").mkdir(parents=True)
            (cache_dir / "blobs" / f"{sha}.woff2").write_bytes(fake_woff2)
            manifest = fonts.FontsetManifest(
                fontset_id="public",
                sources_digest=public.sources_digest(),
                pulled_at="2026-12-30T00:00:00Z",
                faces=(
                    fonts.ResolvedFontFace(
                        role="sans",
                        weight="300 800",
                        style="normal",
                        unicode_range="U+0000-00FF",
                        sha256=sha,
                        size_bytes=len(fake_woff2),
                        source_url="https://fonts.gstatic.com/s/publicsans/live.woff2",
                    ),
                ),
            )
            (cache_dir / "manifests" / "public.json").write_text(
                json.dumps(manifest.to_dict()), encoding="utf-8"
            )
            # Also plant an unreferenced blob to verify manifest allowlist refuses it.
            unreferenced = b"wOF2\x00\x01\x00\x00orphan-blob"
            orphan_sha = hashlib.sha256(unreferenced).hexdigest()
            (cache_dir / "blobs" / f"{orphan_sha}.woff2").write_bytes(unreferenced)

            with serve.create_server(
                repo, port=0, use_fdu=False, fontset="public", font_cache=cache_dir
            ) as srv:
                # HTML links /api/fonts/fontsets/public.css and sets data-app-font="public"
                status, _hdrs, html_body = _http_request(srv.port, "/")
                self.assertEqual(status, 200)
                html_text = html_body.decode("utf-8")
                self.assertIn('data-app-font="public"', html_text)
                self.assertIn('id="vizz-fontset-css"', html_text)
                self.assertIn("/api/fonts/fontsets/public.css?v=", html_text)

                # GET /api/fonts/fontsets returns curated inventory with public cached
                st_list, _h_list, list_body = _http_request(srv.port, "/api/fonts/fontsets")
                self.assertEqual(st_list, 200)
                list_json = json.loads(list_body.decode("utf-8"))
                self.assertEqual(list_json["default"], "public")
                self.assertEqual(list_json["active"], "public")
                by_id = {item["id"]: item for item in list_json["fontsets"]}
                self.assertEqual(by_id["public"]["status"], "cached")
                self.assertEqual(by_id["system"]["status"], "system")

                # GET /api/fonts/fontsets/public.css returns CSS + ETag, 304 on If-None-Match
                st_css, h_css, css_body = _http_request(srv.port, "/api/fonts/fontsets/public.css")
                self.assertEqual(st_css, 200)
                etag = h_css.get("ETag")
                self.assertIsNotNone(etag)
                css_text = css_body.decode("utf-8")
                self.assertIn(f"/api/fonts/blobs/{sha}.woff2", css_text)
                self.assertIn("--font-serif:", css_text)
                self.assertIn("--weight-medium: 550;", css_text)

                st_304, _h_304, body_304 = _http_request(
                    srv.port,
                    "/api/fonts/fontsets/public.css",
                    headers={"If-None-Match": str(etag)},
                )
                self.assertEqual(st_304, 304)
                self.assertEqual(body_304, b"")

                # GET /api/fonts/blobs/<sha>.woff2 returns verified bytes with immutable Cache-Control
                st_blob, h_blob, blob_body = _http_request(
                    srv.port, f"/api/fonts/blobs/{sha}.woff2"
                )
                self.assertEqual(st_blob, 200)
                self.assertEqual(blob_body, fake_woff2)
                self.assertIn("immutable", h_blob.get("Cache-Control") or "")
                self.assertEqual(h_blob.get("X-Content-Type-Options"), "nosniff")

                # Unreferenced blob and bad digests return 404
                st_orphan, _ho, _bo = _http_request(
                    srv.port, f"/api/fonts/blobs/{orphan_sha}.woff2"
                )
                self.assertEqual(st_orphan, 404)
                st_bad, _hb, _bb = _http_request(srv.port, "/api/fonts/blobs/../secret.woff2")
                self.assertEqual(st_bad, 404)

    def test_live_bridge_fontset_hardening_contract(self) -> None:
        bridge = serve._LIVE_API_BRIDGE_JS
        # Per-revision fresh <link> swap and monotonic epoch / sequence gating
        for required_snippet in (
            "let cssLoadPending = false;",
            'let activePendingHref = "";',
            "let stylesheetRevision = 0;",
            "let switchSequence = 0;",
            "let cancelPendingStylesheet = null;",
            "window.__metabrowserFontEpoch",
            "function bumpFontEpoch()",
            'document.createElement("link")',
            "parent.insertBefore(nextLink, link.nextSibling)",
            'currentLink.removeAttribute("id")',
            'nextLink.setAttribute("id", "vizz-fontset-css")',
            "if (switchSequence !== seq) return;",
            '"vizz:fontset-change"',
            '"metabrowser:fontset-change"',
            "epoch: currentEpoch",
            "sel.options",
        ):
            self.assertIn(required_snippet, bridge)

        # Hardened localStorage restore must never interpolate saved values into CSS selectors
        self.assertNotIn("sel.querySelector", bridge)
        self.assertNotIn('option[value="', bridge)
        self.assertEqual(serve._LIVE_API_BRIDGE_BYTES, bridge.encode("utf-8"))

        with tempfile.TemporaryDirectory(prefix="vizz-serve-bridge-") as tmp:
            repo, _outside = _create_sample_repo(Path(tmp))
            with serve.create_server(repo, port=0, use_fdu=False) as srv:
                st, hdrs, body = _http_request(srv.port, f"/assets/{serve.LIVE_BRIDGE_ASSET_NAME}")
                self.assertEqual(st, 200)
                _assert_security_headers(self, hdrs)
                self.assertEqual(body, serve._LIVE_API_BRIDGE_BYTES)


if __name__ == "__main__":
    unittest.main()
