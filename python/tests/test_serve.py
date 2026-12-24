"""End-to-end, concurrency, and security tests for `vizz serve` local HTTP server."""

from __future__ import annotations

import contextlib
import http.client
import io
import json
import os
import re
import socket
import tempfile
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
    """Verify every response carries the mandatory security headers with no external CSP origins."""
    case.assertEqual(headers.get("X-Content-Type-Options"), "nosniff")
    case.assertEqual(headers.get("Cache-Control"), "no-store")
    case.assertEqual(headers.get("Referrer-Policy"), "no-referrer")
    csp = headers.get("Content-Security-Policy")
    case.assertIsNotNone(csp, "Missing Content-Security-Policy header")
    assert csp is not None
    case.assertIn("default-src 'none'", csp)
    case.assertIn("connect-src 'self'", csp)
    case.assertIn("frame-ancestors 'none'", csp)
    case.assertNotIn("http://", csp)
    case.assertNotIn("https://", csp)
    case.assertNotIn("*", csp)


def _http_request(
    port: int,
    target: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
) -> tuple[int, http.client.HTTPMessage, bytes]:
    """Perform a raw HTTP/1.1 request without client-side path normalization."""
    with contextlib.closing(http.client.HTTPConnection("127.0.0.1", port, timeout=10)) as conn:
        conn.request(method, target, headers=headers or {})
        resp = conn.getresponse()
        body = resp.read()
        return resp.status, resp.headers, body


def _create_sample_repo(base: Path) -> tuple[Path, Path]:
    """Create a small repository alongside an external secret file for containment tests."""
    outside = base / "outside.txt"
    outside.write_text("TOP_SECRET_OUTSIDE_REPO\n", encoding="utf-8")

    repo = base / "sample-repo"
    (repo / "src").mkdir(parents=True)
    (repo / "docs").mkdir(parents=True)
    (repo / "README.md").write_text("# Sample Repo\n\nHello from vizz serve.\n", encoding="utf-8")
    (repo / "src" / "app.py").write_text(
        '"""Demo module."""\n\ndef greet(name: str) -> str:\n    return f"hi {name}"\n',
        encoding="utf-8",
    )
    (repo / "docs" / "αβγ.md").write_text(
        "# Ελληνικά · αβγ\n\nUnicode UTF-8 content: αβγδε.\n",
        encoding="utf-8",
    )
    (repo / "docs" / "invalid_utf8.txt").write_bytes(b"prefix \xff\xfe suffix\n")
    (repo / "binary.dat").write_bytes(b"\x89PNG\r\n\x1a\n\x00\x01\x02binary")
    (repo / "escape_link.txt").symlink_to(outside)
    (repo / "internal_link.md").symlink_to(repo / "README.md")
    return repo, outside


class TestVizzServe(unittest.TestCase):
    def test_atlas_routes_assets_and_refresh(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-atlas-") as tmp:
            repo, _outside = _create_sample_repo(Path(tmp))
            before_entries = sorted(p.name for p in repo.iterdir())

            with serve.create_server(repo, port=0, use_fdu=True) as server:
                self.assertGreater(server.port, 0)
                self.assertEqual(server.url, f"http://127.0.0.1:{server.port}/")
                self.assertEqual(server.mode, "atlas")

                # GET / serves live interactive atlas HTML without upfront gzip archive
                with urllib.request.urlopen(server.url, timeout=10) as resp:
                    self.assertEqual(resp.status, 200)
                    _assert_security_headers(self, resp.headers)
                    self.assertIn("text/html", resp.headers.get("Content-Type", ""))
                    html = resp.read().decode("utf-8")

                self.assertIn('window.__VIZZ_LIVE_API__ = "/api";', html)
                self.assertIn("window.AtlasContentProvider", html)
                self.assertIn('<link rel="stylesheet" href="/assets/atlas.css" />', html)
                self.assertIn('<script src="/assets/vizdoc.js"></script>', html)
                self.assertIn('<script src="/assets/atlas_app.js"></script>', html)
                self.assertIn(
                    '<script id="atlas-content-gz" type="application/gzip+base64"></script>',
                    html,
                )
                self.assertNotIn("__DATA_JSON__", html)
                self.assertNotIn("__JS__", html)
                self.assertNotIn("__CSS__", html)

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

                # Adding a file is not visible until ?refresh=1 triggers a thread-safe rescan
                (repo / "src" / "added_later.py").write_text("VALUE = 42\n", encoding="utf-8")
                with urllib.request.urlopen(f"{server.url}api/dataset", timeout=10) as resp:
                    cached_ds = json.loads(resp.read().decode("utf-8"))
                self.assertNotIn(
                    "src/added_later.py",
                    {f["p"] for f in cached_ds["fdu_full"]["files"]},
                )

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

                # Unknown route & disallowed method
                status_404, headers_404, body_404 = _http_request(server.port, "/no-such-route")
                self.assertEqual(status_404, 404)
                _assert_security_headers(self, headers_404)
                self.assertIn("error", json.loads(body_404.decode("utf-8")))

                status_405, headers_405, body_405 = _http_request(
                    server.port, "/api/meta", method="POST"
                )
                self.assertEqual(status_405, 405)
                _assert_security_headers(self, headers_405)
                self.assertEqual(headers_405.get("Allow"), "GET, HEAD")
                self.assertIn("error", json.loads(body_405.decode("utf-8")))

            # Server leaves zero temporary fixture directories behind in repo_root
            after_entries = sorted(p.name for p in repo.iterdir())
            self.assertEqual(after_entries, before_entries)

    def test_security_containment_limits_assets_and_dns_rebinding(self) -> None:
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

            with serve.create_server(repo, port=0, use_fdu=False) as server:
                # 1. File containment, traversal, symlinks, non-regular files, empty/NUL
                bad_file_cases: list[tuple[str, tuple[int, ...]]] = [
                    ("/api/file", (400,)),
                    ("/api/file?path=", (400,)),
                    ("/api/file?path=README.md&path=src/app.py", (400,)),
                    ("/api/file?path=README.md%00.txt", (400,)),
                    ("/api/file?path=../outside.txt", (400, 403)),
                    ("/api/file?path=%2e%2e%2foutside.txt", (400, 403)),
                    ("/api/file?path=src/%2e%2e/%2e%2e/outside.txt", (400, 403)),
                    ("/api/file?path=..%5coutside.txt", (400, 403)),
                    ("/api/file?path=/etc/passwd", (400, 403)),
                    (f"/api/file?path={urllib.parse.quote(str(outside), safe='')}", (400, 403)),
                    ("/api/file?path=escape_link.txt", (400, 403)),
                    ("/api/file?path=internal_link.md", (400, 403)),
                    ("/api/file?path=src", (400, 403)),
                    ("/api/file?path=.", (400, 403)),
                    ("/api/file?path=missing_file.txt", (404,)),
                ]
                if has_fifo:
                    bad_file_cases.append(("/api/file?path=pipe.fifo", (400, 403)))

                for target, allowed_codes in bad_file_cases:
                    status, headers, body = _http_request(server.port, target)
                    self.assertIn(
                        status,
                        allowed_codes,
                        f"Expected {allowed_codes} for {target}, got {status}: {body!r}",
                    )
                    _assert_security_headers(self, headers)
                    self.assertEqual(headers.get("Content-Type"), "application/json; charset=utf-8")
                    self.assertNotIn(b"TOP_SECRET_OUTSIDE_REPO", body)
                    self.assertIn("error", json.loads(body.decode("utf-8")))

                # 2. Binary file containing NUL bytes -> 415 Unsupported Media Type
                st_bin, hdr_bin, body_bin = _http_request(server.port, "/api/file?path=binary.dat")
                self.assertEqual(st_bin, 415)
                _assert_security_headers(self, hdr_bin)
                self.assertIn("error", json.loads(body_bin.decode("utf-8")))

                # 3. Bounded read ceiling: exact 2 MiB succeeds, > 2 MiB -> 413 Payload Too Large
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
                _assert_security_headers(self, hdr_big)
                self.assertIn("error", json.loads(body_big.decode("utf-8")))

                # 4. Asset allowlist & path traversal rejection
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
                    _assert_security_headers(self, hdr_a)
                    self.assertIn("error", json.loads(body_a.decode("utf-8")))

                # 5. DNS-rebinding Host header protection
                for bad_host in (
                    "evil.example:12345",
                    "evil.example",
                    f"evil.example:{server.port}",
                    f"localhost.evil.example:{server.port}",
                    "127.0.0.1:1",
                    f"127.0.0.1:0{server.port}",
                    "localhost:1",
                    "[::1]:1",
                    "127.0.0.1@evil.example",
                ):
                    st_h, hdr_h, body_h = _http_request(
                        server.port, "/api/meta", headers={"Host": bad_host}
                    )
                    self.assertEqual(st_h, 403, f"Expected 403 for Host={bad_host!r}, got {st_h}")
                    _assert_security_headers(self, hdr_h)
                    self.assertIn("error", json.loads(body_h.decode("utf-8")))

                # Missing Host header & duplicate Host headers over raw TCP socket -> 403
                for raw_req in (
                    b"GET /api/meta HTTP/1.1\r\nConnection: close\r\n\r\n",
                    (
                        f"GET /api/meta HTTP/1.1\r\n"
                        f"Host: 127.0.0.1:{server.port}\r\n"
                        f"Host: evil.example\r\n"
                        f"Connection: close\r\n\r\n"
                    ).encode("ascii"),
                ):
                    with socket.create_connection(("127.0.0.1", server.port), timeout=5) as sock:
                        sock.sendall(raw_req)
                        chunks: list[bytes] = []
                        while True:
                            chunk = sock.recv(4096)
                            if not chunk:
                                break
                            chunks.append(chunk)
                        raw_resp = b"".join(chunks).decode("utf-8", errors="replace")
                    self.assertTrue(
                        raw_resp.startswith("HTTP/1.1 403 "),
                        f"Expected 403 for raw request, got: {raw_resp[:120]!r}",
                    )
                    self.assertIn("X-Content-Type-Options: nosniff", raw_resp)

                # Valid loopback Host variants succeed
                for good_host in (
                    f"127.0.0.1:{server.port}",
                    "127.0.0.1",
                    f"localhost:{server.port}",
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
                    f"{server.url}api/file?path=README.md",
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

    def test_mathlib_mode_with_synthetic_data_json(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-mathlib-") as tmp:
            base = Path(tmp)
            repo = base / "mathlib4-mini"
            (repo / "Mathlib").mkdir(parents=True)
            (repo / "Mathlib" / "Init.lean").write_text(
                "module\ndef demoConst : Nat := 7\n", encoding="utf-8"
            )
            data_json = base / "mathlib4-data.json"
            synthetic: dict[str, Any] = {
                "meta": {"repo": "mathlib4-mini", "headSha": "deadbeef", "headDate": "2026-12-24"},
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
                "entityMeta": [
                    {"id": "def", "label": "def", "color": "#2f6f4e", "dark": "#65b88a"}
                ],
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
            data_json.write_text(json.dumps(synthetic), encoding="utf-8")

            with serve.create_server(repo, port=0, mode="mathlib", data_json=data_json) as server:
                self.assertEqual(server.mode, "mathlib")

                with urllib.request.urlopen(server.url, timeout=10) as resp:
                    self.assertEqual(resp.status, 200)
                    _assert_security_headers(self, resp.headers)
                    html = resp.read().decode("utf-8")

                self.assertIn('id="mathlib4-data"', html)
                self.assertIn(
                    '<script id="mathlib4-content-gz" type="application/gzip+base64"></script>',
                    html,
                )
                self.assertIn('<link rel="stylesheet" href="/assets/atlas.css" />', html)
                self.assertIn('<script src="/assets/code_river.js"></script>', html)
                self.assertIn('<script src="/assets/mathlib4_app.js"></script>', html)
                self.assertIn('window.__VIZZ_LIVE_API__ = "/api";', html)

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

                # On-demand .lean file serving
                with urllib.request.urlopen(
                    f"{server.url}api/file?path=Mathlib/Init.lean", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertIn("def demoConst : Nat := 7", resp.read().decode("utf-8"))

    def test_woff2_asset_mime_and_mathlib_live_extraction(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-extra-") as tmp:
            base = Path(tmp)
            fake_web = base / "web"
            fake_web.mkdir()
            font_bytes = b"wOF2fakefontpayload"
            (fake_web / "demo.woff2").write_bytes(font_bytes)
            (fake_web / "sub").mkdir()
            (fake_web / "sub" / "nested.woff2").write_bytes(font_bytes)
            (fake_web / "link.woff2").symlink_to(fake_web / "demo.woff2")

            data, mime = serve._read_asset_file(fake_web.resolve(), "demo.woff2")
            self.assertEqual(data, font_bytes)
            self.assertEqual(mime, "font/woff2")

            with self.assertRaises(serve._HttpError) as nested_ctx:
                serve._read_asset_file(fake_web.resolve(), "sub/nested.woff2")
            self.assertEqual(nested_ctx.exception.status, 400)

            with self.assertRaises(serve._HttpError) as link_ctx:
                serve._read_asset_file(fake_web.resolve(), "link.woff2")
            self.assertEqual(link_ctx.exception.status, 403)

            # mode="mathlib" without --data-json extracts on the fly from a Mathlib/ repo
            mrepo = base / "mathlib-live"
            (mrepo / "Mathlib").mkdir(parents=True)
            (mrepo / "Mathlib" / "Init.lean").write_text(
                "module\ndef liveConst : Nat := 1\n", encoding="utf-8"
            )
            with serve.create_server(mrepo, port=0, mode="mathlib") as server:
                with urllib.request.urlopen(f"{server.url}api/meta", timeout=10) as resp:
                    meta = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(meta["mode"], "mathlib")
                self.assertEqual(meta["fileCount"], 1)
                with urllib.request.urlopen(
                    f"{server.url}api/file?path=Mathlib/Init.lean", timeout=10
                ) as resp:
                    self.assertIn("def liveConst : Nat := 1", resp.read().decode("utf-8"))

    def test_create_server_validation_errors(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-serve-val-") as tmp:
            base = Path(tmp)
            missing = base / "does-not-exist"
            with self.assertRaises(ValueError):
                serve.create_server(base, mode="invalid")
            with self.assertRaises(ValueError):
                serve.create_server(base, port=70000)
            with self.assertRaises(FileNotFoundError):
                serve.create_server(missing)
            dummy_json = base / "d.json"
            dummy_json.write_text("{}", encoding="utf-8")
            with self.assertRaises(ValueError):
                serve.create_server(base, mode="atlas", data_json=dummy_json)

    def test_cli_serve_help_and_keyboard_interrupt(self) -> None:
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
            "--data-json",
            "--fonts-dir",
            "--no-fdu",
            "--open",
            "--no-open",
        ):
            self.assertIn(flag, help_text)

        # --data-json with --mode atlas fails cleanly at CLI parse time
        err_out = io.StringIO()
        with (
            contextlib.redirect_stderr(err_out),
            self.assertRaises(SystemExit) as ctx_err,
        ):
            cli.main(["serve", "--mode", "atlas", "--data-json", "mathlib.json"])
        self.assertEqual(ctx_err.exception.code, 2)

        # Verify --no-open suppresses webbrowser.open and KeyboardInterrupt exits 0 cleanly
        with tempfile.TemporaryDirectory(prefix="vizz-serve-cli-") as tmp:
            repo, _outside = _create_sample_repo(Path(tmp))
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


if __name__ == "__main__":
    unittest.main()
