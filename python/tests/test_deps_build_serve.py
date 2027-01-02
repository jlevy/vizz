"""Offline tests for `build_deps`, `serve(..., mode="deps")`, and `vizz deps build|serve`."""

from __future__ import annotations

import base64
import contextlib
import hashlib
import http.client
import io
import json
import re
import socket
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any
from unittest import mock

import pytest

from vizz import build_deps, cli, deps, fonts, serve
from vizz.deps.models import DepsOptions
from vizz.html_assets import WEB_DIR


def _write_polyglot_fixture(root: Path) -> None:
    """Create a 3-ecosystem fixture (Cargo + uv + npm) in *root*."""
    (root / "Cargo.toml").write_text(
        '[package]\nname = "demo-rs"\nversion = "0.1.0"\nedition = "2024"\n\n'
        '[dependencies]\nserde = "1.0"\n\n'
        '[dev-dependencies]\ntempfile = "3.10"\n',
        encoding="utf-8",
    )
    (root / "Cargo.lock").write_text(
        "version = 4\n\n"
        '[[package]]\nname = "demo-rs"\nversion = "0.1.0"\n'
        'dependencies = ["serde", "tempfile"]\n\n'
        '[[package]]\nname = "serde"\nversion = "1.0.210"\n'
        'source = "registry+https://github.com/rust-lang/crates.io-index"\n\n'
        '[[package]]\nname = "tempfile"\nversion = "3.10.1"\n'
        'source = "registry+https://github.com/rust-lang/crates.io-index"\n',
        encoding="utf-8",
    )

    py_dir = root / "python"
    py_dir.mkdir()
    (py_dir / "pyproject.toml").write_text(
        '[project]\nname = "demo-py"\nversion = "0.2.0"\ndependencies = ["httpx>=0.27"]\n',
        encoding="utf-8",
    )
    (py_dir / "uv.lock").write_text(
        'version = 1\nrevision = 5\nrequires-python = ">=3.12"\n\n'
        '[[package]]\nname = "demo-py"\nversion = "0.2.0"\nsource = { editable = "." }\n'
        'dependencies = [{ name = "httpx" }]\n\n'
        '[[package]]\nname = "httpx"\nversion = "0.27.2"\n'
        'source = { registry = "https://pypi.org/simple" }\n'
        'wheels = [{ url = "https://files.pythonhosted.org/httpx-0.27.2-py3-none-any.whl", '
        'hash = "sha256:abc", size = 76000, upload-time = "2026-11-01T10:00:00Z" }]\n',
        encoding="utf-8",
    )

    ts_dir = root / "web"
    ts_dir.mkdir()
    (ts_dir / "package.json").write_text(
        json.dumps(
            {
                "name": "demo-web",
                "version": "1.0.0",
                "dependencies": {"commander": "^14.0.0"},
            }
        ),
        encoding="utf-8",
    )
    (ts_dir / "package-lock.json").write_text(
        json.dumps(
            {
                "name": "demo-web",
                "version": "1.0.0",
                "lockfileVersion": 3,
                "packages": {
                    "": {
                        "name": "demo-web",
                        "version": "1.0.0",
                        "dependencies": {"commander": "^14.0.0"},
                    },
                    "node_modules/commander": {
                        "version": "14.0.2",
                        "license": "MIT",
                    },
                },
            }
        ),
        encoding="utf-8",
    )


def _create_fake_assets_dir(base: Path) -> Path:
    """Create a self-contained synthetic web asset directory with deterministic markers."""
    assets = base / "web-assets"
    (assets / "styles").mkdir(parents=True)
    (assets / "styles" / "tokens.css").write_text(
        "/* MARKER:atlas-tokens */\n:root { --accent: oklch(54% 0.13 246); }\n",
        encoding="utf-8",
    )
    (assets / "styles" / "layout.css").write_text(
        "/* MARKER:atlas-layout */\nbody { margin: 0; }\n",
        encoding="utf-8",
    )
    (assets / "styles" / "components.css").write_text(
        "/* MARKER:atlas-components */\n.hover-panel { position: fixed; }\n",
        encoding="utf-8",
    )
    (assets / "atlas.css").write_text(
        "/* MARKER:atlas-bundle */\n:root { --accent: oklch(54% 0.13 246); }\n",
        encoding="utf-8",
    )
    (assets / "deps.css").write_text(
        "/* MARKER:deps-css */\n/* test closing tag guard: </style> */\n.deps-deck { display: flex; }\n",
        encoding="utf-8",
    )
    for fn in (*build_deps.DEPS_WEB_KIT_SCRIPTS, *build_deps.DEPS_UI_SCRIPTS):
        (assets / fn).write_text(
            f"/* MARKER:{fn} */\n// guard </script> and <!-- comment\nwindow.__LOADED__ = window.__LOADED__ || [];\n"
            f'window.__LOADED__.push("{fn}");\n',
            encoding="utf-8",
        )
    return assets


def _http_request(
    port: int,
    target: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    body: bytes | None = None,
    host: str = "127.0.0.1",
) -> tuple[int, http.client.HTTPMessage, bytes]:
    with contextlib.closing(http.client.HTTPConnection(host, port, timeout=10)) as conn:
        conn.request(method, target, body=body, headers=headers or {})
        resp = conn.getresponse()
        return resp.status, resp.headers, resp.read()


def _raw_tcp_exchange(
    port: int,
    payload: bytes,
    *,
    host: str = "127.0.0.1",
    timeout: float = 5.0,
) -> bytes:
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


def _assert_strict_csp_and_security_headers(headers: http.client.HTTPMessage) -> None:
    assert headers.get("X-Content-Type-Options") == "nosniff"
    assert headers.get("Cache-Control") == "no-store"
    assert headers.get("Referrer-Policy") == "no-referrer"
    csp = headers.get("Content-Security-Policy")
    assert csp is not None
    assert "default-src 'none'" in csp
    assert "script-src 'self';" in csp
    assert "connect-src 'self'" in csp
    assert "frame-ancestors 'none'" in csp
    script_src = re.search(r"script-src\s+([^;]+)", csp)
    assert script_src is not None
    assert "'unsafe-inline'" not in script_src.group(1)
    assert "'unsafe-eval'" not in script_src.group(1)


def _assert_no_inline_executable_scripts(html_text: str) -> None:
    for match in re.finditer(r"<script\b([^>]*)>", html_text, re.IGNORECASE):
        attrs = match.group(1)
        has_src = re.search(r'\bsrc\s*=\s*"[^"]+"', attrs, re.IGNORECASE) is not None
        is_json = re.search(r'\btype\s*=\s*"application/json"', attrs, re.IGNORECASE) is not None
        assert has_src or is_json, f"Unexpected inline executable script: {match.group(0)!r}"


def _assert_shared_dom_contract(html_text: str) -> None:
    for required in (
        '<header class="deps-deck" id="deps-deck" role="banner"></header>',
        '<main class="deps-page" id="deps-page"></main>',
        'id="deps-hover-panel"',
        'id="deps-ht-title"',
        'id="deps-ht-path"',
        'id="deps-ht-meta"',
        'id="deps-ht-pin-btn"',
        'id="deps-ht-unpin-btn"',
        'class="deps-cmdk-bg" id="deps-cmdk-bg"',
        'id="deps-cmdk-input"',
        'id="deps-cmdk-stats"',
        'id="deps-cmdk-results"',
        'class="deps-plate-modal" id="deps-plate-modal"',
        '<script id="vizz-deps-data" type="application/json">',
    ):
        assert required in html_text, f"Missing DOM contract element: {required}"
    # PR #54 A2 & design system: zero unprefixed Dossier chrome classes & zero native title attributes
    assert 'class="cmdk-bg"' not in html_text
    assert 'class="plate-modal"' not in html_text
    assert 'class="kbd-hint"' not in html_text
    assert 'title="' not in html_text


def _seed_cached_public_fontset(font_cache: Path) -> str:
    """Seed one fake WOFF2 blob for the `public` fontset into *font_cache*."""
    fake_woff2 = b"wOF2\x00\x01\x00\x00deps-builder-test-blob"
    sha = hashlib.sha256(fake_woff2).hexdigest()
    public = fonts.load_builtin_fontset("public")
    (font_cache / "blobs").mkdir(parents=True, exist_ok=True)
    (font_cache / "manifests").mkdir(parents=True, exist_ok=True)
    (font_cache / "blobs" / f"{sha}.woff2").write_bytes(fake_woff2)
    manifest = fonts.FontsetManifest(
        fontset_id="public",
        sources_digest=public.sources_digest(),
        pulled_at="2026-12-31T00:00:00Z",
        faces=(
            fonts.ResolvedFontFace(
                role="sans",
                weight="300 800",
                style="normal",
                unicode_range="U+0000-00FF",
                sha256=sha,
                size_bytes=len(fake_woff2),
                source_url="https://fonts.gstatic.com/s/publicsans/test.woff2",
            ),
        ),
    )
    (font_cache / "manifests" / "public.json").write_text(
        json.dumps(manifest.to_dict()), encoding="utf-8"
    )
    return sha


def test_build_deps_html_from_polyglot_repo_and_embedded_fontset(tmp_path: Path) -> None:
    repo = tmp_path / "poly-repo"
    repo.mkdir()
    _write_polyglot_fixture(repo)
    assets = _create_fake_assets_dir(tmp_path)
    font_cache = tmp_path / "font-cache"
    _seed_cached_public_fontset(font_cache)
    deps_cache = tmp_path / "deps-cache"
    out_html = tmp_path / "dist" / "poly-deps.html"

    payload = build_deps.build_deps_html(
        repo,
        out_html,
        options=DepsOptions(offline=True, use_cargo_metadata=False, cache_dir=deps_cache),
        fontset="public",
        font_cache=font_cache,
        assets_dir=assets,
    )
    assert payload["schema"] == "vizz.deps/1"
    assert set(payload["ecosystems"]) == {"cargo", "npm", "pypi"}
    assert out_html.is_file()

    html_text = out_html.read_text(encoding="utf-8")
    _assert_shared_dom_contract(html_text)
    assert 'id="vizz-fontset-css"' in html_text
    assert "data:font/woff2;base64," in html_text

    # Style ordering: atlas.css layers -> fontset CSS -> deps.css
    idx_atlas = html_text.index("MARKER:atlas-tokens")
    idx_font = html_text.index('<style id="vizz-fontset-css">')
    idx_deps_css = html_text.index("MARKER:deps-css")
    assert idx_atlas < idx_font < idx_deps_css

    # Inline style/script closing tag guards neutralize raw </style>, </script>, <!--
    assert "<\\/style>" in html_text
    assert "<\\/script>" in html_text
    assert r"<\!-- comment" in html_text

    # Script ordering: exact DEPS_WEB_KIT_SCRIPTS then DEPS_UI_SCRIPTS
    ordered_scripts = (*build_deps.DEPS_WEB_KIT_SCRIPTS, *build_deps.DEPS_UI_SCRIPTS)
    positions = [html_text.index(f"MARKER:{fn}") for fn in ordered_scripts]
    assert positions == sorted(positions)

    # Embedded vizz.deps/1 JSON parses identically
    match = re.search(
        r'<script id="vizz-deps-data" type="application/json">([\s\S]*?)</script>',
        html_text,
    )
    assert match is not None
    embedded = json.loads(match.group(1))
    assert embedded["schema"] == "vizz.deps/1"
    assert "pkg:cargo/serde@1.0.210" in embedded["nodes"]
    assert "pkg:pypi/httpx@0.27.2" in embedded["nodes"]
    assert "pkg:npm/commander@14.0.2" in embedded["nodes"]

    # B3: Standalone offline HTML emits defense-in-depth <meta> CSP matching exact inline script SHA-256
    csp_match = re.search(
        r'<meta http-equiv="Content-Security-Policy" content="([^"]+)">',
        html_text,
    )
    assert csp_match is not None, "Standalone HTML must emit <meta> CSP"
    csp_val = csp_match.group(1).replace("&#x27;", "'")
    assert "default-src 'none'" in csp_val
    assert "connect-src 'none'" in csp_val
    assert "object-src 'none'" in csp_val
    assert "base-uri 'none'" in csp_val
    assert "form-action 'none'" in csp_val
    sha_match = re.search(r"script-src 'sha256-([A-Za-z0-9+/=]+)'", csp_val)
    assert sha_match is not None
    inline_script_match = re.search(r"<script>([\s\S]*?)</script>\s*</body>", html_text)
    assert inline_script_match is not None
    computed_digest = base64.b64encode(
        hashlib.sha256(inline_script_match.group(1).encode("utf-8")).digest()
    ).decode("ascii")
    assert sha_match.group(1) == computed_digest


def test_build_deps_html_from_pre_extracted_json_and_xss_escaping(tmp_path: Path) -> None:
    assets = _create_fake_assets_dir(tmp_path)
    empty_font_cache = tmp_path / "empty-fonts"

    xss_payload: dict[str, Any] = {
        "schema": "vizz.deps/1",
        "generatedAt": "2026-12-31T00:00:00Z",
        "repoName": "evil</title><script>alert(1)</script>&demo",
        "ecosystems": ["npm"],
        "lockfiles": ["package-lock.json"],
        "roots": ["pkg:npm/root@1.0.0"],
        "nodes": {
            "pkg:npm/evil-pkg@1.0.0": {
                "purl": "pkg:npm/evil-pkg@1.0.0",
                "ecosystem": "npm",
                "name": "</script><img src=x onerror=alert(1)>",
                "version": "1.0.0",
                "isRoot": False,
                "isWorkspace": False,
                "advisoryIds": ["GHSA-xss-1"],
            }
        },
        "edges": [],
        "advisories": {
            "GHSA-xss-1": {
                "id": "GHSA-xss-1",
                "severity": "HIGH",
                "summary": "Breakout </script><script>pwn()</script> & \u2028\u2029",
            }
        },
        "metrics": {"externalNodes": 1, "totalEdges": 0},
    }
    deps_json = tmp_path / "preextracted.json"
    deps_json.write_text(json.dumps(xss_payload), encoding="utf-8")

    out_html = tmp_path / "xss-safe.html"
    returned = build_deps.build_deps_html(
        tmp_path,
        out_html,
        deps_json_path=deps_json,
        fontset="system",
        font_cache=empty_font_cache,
        assets_dir=assets,
    )
    assert returned["repoName"] == xss_payload["repoName"]

    html_text = out_html.read_text(encoding="utf-8")
    # Title escapes HTML entities
    assert "<title>evil&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;&amp;demo" in html_text
    # JSON script block contains zero raw </script> breakout sequences
    match = re.search(
        r'<script id="vizz-deps-data" type="application/json">([\s\S]*?)</script>',
        html_text,
    )
    assert match is not None
    raw_block = match.group(1)
    assert "</script>" not in raw_block.lower()
    assert "\\u003c/script\\u003e" in raw_block
    assert "\\u2028" in raw_block
    assert "\\u2029" in raw_block
    # Round-trip JSON still preserves exact original text
    parsed = json.loads(raw_block)
    assert (
        parsed["advisories"]["GHSA-xss-1"]["summary"]
        == xss_payload["advisories"]["GHSA-xss-1"]["summary"]
    )


def test_build_deps_html_rejects_invalid_schema_json(tmp_path: Path) -> None:
    assets = _create_fake_assets_dir(tmp_path)
    out_html = tmp_path / "out.html"

    for bad_name, content in (
        ("wrong_schema.json", json.dumps({"schema": "vizz.dossier/2", "nodes": {}})),
        ("missing_schema.json", json.dumps({"nodes": {}, "edges": []})),
        ("not_object.json", json.dumps([1, 2, 3])),
        ("malformed.json", "{not valid json"),
        ("bad_nodes.json", json.dumps({"schema": "vizz.deps/1", "nodes": []})),
        ("bad_edges.json", json.dumps({"schema": "vizz.deps/1", "nodes": {}, "edges": {}})),
    ):
        bad_path = tmp_path / bad_name
        bad_path.write_text(content, encoding="utf-8")
        with pytest.raises(ValueError):
            build_deps.build_deps_html(
                tmp_path,
                out_html,
                deps_json_path=bad_path,
                fontset="system",
                assets_dir=assets,
            )


def test_render_live_deps_html_contract_and_strict_csp(tmp_path: Path) -> None:
    payload: dict[str, Any] = {
        "schema": "vizz.deps/1",
        "repoName": "live-demo",
        "ecosystems": ["cargo"],
        "lockfiles": ["Cargo.lock"],
        "roots": [],
        "nodes": {},
        "edges": [],
        "advisories": {},
        "metrics": {},
    }
    html_text = build_deps.render_live_deps_html(
        payload,
        fontset_id="public",
        fontset_etag="etag123",
    )
    assert '<html lang="en" data-theme="light" data-live="1" data-app-font="public">' in html_text
    _assert_shared_dom_contract(html_text)
    _assert_no_inline_executable_scripts(html_text)

    assert '<link rel="stylesheet" href="/assets/atlas.css">' in html_text
    assert (
        '<link rel="stylesheet" id="vizz-fontset-css" '
        'href="/api/fonts/fontsets/public.css?v=etag123">' in html_text
    )
    assert '<link rel="stylesheet" href="/assets/deps.css">' in html_text

    expected_scripts = [
        "/assets/_vizz_live_bridge.js",
        *(
            f"/assets/{fn}"
            for fn in (*build_deps.DEPS_WEB_KIT_SCRIPTS, *build_deps.DEPS_UI_SCRIPTS)
        ),
    ]
    script_positions = [html_text.index(f'<script src="{u}"></script>') for u in expected_scripts]
    assert script_positions == sorted(script_positions)

    # A10: legacy inline_font_css <style> omits id="vizz-fontset-css" so switcher never treats <style> as <link>
    inline_live_html = build_deps.render_live_deps_html(
        payload,
        fontset_id="public",
        inline_font_css="/* fallback font css */",
    )
    assert '<style id="vizz-fontset-css">' not in inline_live_html
    assert "<style>\n/* fallback font css */\n</style>" in inline_live_html

    # Invalid fontset IDs are rejected
    with pytest.raises(ValueError):
        build_deps.render_live_deps_html(payload, fontset_id="../evil")


def test_real_web_dir_assets_exist_and_bundle_when_present(tmp_path: Path) -> None:
    # All 5 @vizz/web-kit scripts always exist in WEB_DIR
    for fn in build_deps.DEPS_WEB_KIT_SCRIPTS:
        assert (WEB_DIR / fn).is_file(), f"Missing web-kit script in WEB_DIR: {fn}"

    # If sibling deps UI assets are present in WEB_DIR, verify real end-to-end bundle too
    if all((WEB_DIR / fn).is_file() for fn in ("deps.css", *build_deps.DEPS_UI_SCRIPTS)):
        repo = tmp_path / "real-bundle"
        repo.mkdir()
        _write_polyglot_fixture(repo)
        out_html = tmp_path / "real-deps.html"
        build_deps.build_deps_html(
            repo,
            out_html,
            options=DepsOptions(
                offline=True, use_cargo_metadata=False, cache_dir=tmp_path / "cache"
            ),
            fontset="system",
        )
        assert out_html.is_file()
        _assert_shared_dom_contract(out_html.read_text(encoding="utf-8"))


def test_cli_deps_build_and_serve_help_and_end_to_end(tmp_path: Path) -> None:
    # 1. `vizz deps build --help`
    buf_build_help = io.StringIO()
    with contextlib.redirect_stdout(buf_build_help), pytest.raises(SystemExit) as exc_b:
        cli.main(["deps", "build", "--help"])
    assert exc_b.value.code == 0
    for flag in (
        "--out",
        "--deps-json",
        "--fontset",
        "--font-cache",
        "--fonts-dir",
        "--offline",
        "--ecosystems",
        "--cool-off-days",
        "--exempt-pkg",
        "--cache-dir",
    ):
        assert flag in buf_build_help.getvalue()

    # 2. `vizz deps serve --help`
    buf_serve_help = io.StringIO()
    with contextlib.redirect_stdout(buf_serve_help), pytest.raises(SystemExit) as exc_s:
        cli.main(["deps", "serve", "--help"])
    assert exc_s.value.code == 0
    for flag in (
        "--host",
        "--port",
        "--deps-json",
        "--fontset",
        "--font-cache",
        "--fonts-dir",
        "--open",
        "--no-open",
        "--offline",
        "--ecosystems",
        "--cache-dir",
    ):
        assert flag in buf_serve_help.getvalue()

    # 3. `vizz deps build` end-to-end
    repo = tmp_path / "cli-poly"
    repo.mkdir()
    _write_polyglot_fixture(repo)
    assets = _create_fake_assets_dir(tmp_path)
    out_html = tmp_path / "cli-out" / "deps.html"
    deps_cache = tmp_path / "deps-cache"
    font_cache = tmp_path / "font-cache"

    use_assets = (
        WEB_DIR
        if all((WEB_DIR / fn).is_file() for fn in ("deps.css", *build_deps.DEPS_UI_SCRIPTS))
        else assets
    )
    buf_out = io.StringIO()
    with (
        mock.patch.object(build_deps, "WEB_DIR", use_assets),
        contextlib.redirect_stdout(buf_out),
    ):
        rc = cli.main(
            [
                "deps",
                "build",
                str(repo),
                "--out",
                str(out_html),
                "--offline",
                "--no-cargo-metadata",
                "--fontset",
                "system",
                "--font-cache",
                str(font_cache),
                "--cache-dir",
                str(deps_cache),
            ]
        )
    assert rc == 0
    assert out_html.is_file()
    assert "Built " in buf_out.getvalue()
    assert "3 lockfile(s)" in buf_out.getvalue()

    # 4. `vizz deps build --deps-json` error handling returns exit code 2 without traceback
    bad_json = tmp_path / "bad.json"
    bad_json.write_text(json.dumps({"schema": "wrong/1"}), encoding="utf-8")
    err_buf = io.StringIO()
    with contextlib.redirect_stderr(err_buf):
        rc_bad = cli.main(
            ["deps", "build", str(repo), "--deps-json", str(bad_json), "--out", str(out_html)]
        )
    assert rc_bad == 2
    assert "error:" in err_buf.getvalue()
    assert "Traceback" not in err_buf.getvalue()

    # 5. `vizz deps serve --no-open --offline` starts cleanly and exits 0 on KeyboardInterrupt
    serve_out = io.StringIO()
    with (
        mock.patch.object(serve.VizzServer, "serve_forever", side_effect=KeyboardInterrupt),
        mock.patch.object(serve.webbrowser, "open") as mock_open,
        contextlib.redirect_stdout(serve_out),
    ):
        rc_srv = cli.main(
            [
                "deps",
                "serve",
                str(repo),
                "--port",
                "0",
                "--no-open",
                "--offline",
                "--no-cargo-metadata",
                "--fontset",
                "system",
                "--font-cache",
                str(font_cache),
                "--cache-dir",
                str(deps_cache),
            ]
        )
    assert rc_srv == 0
    mock_open.assert_not_called()
    assert re.search(r"http://127\.0\.0\.1:\d+/", serve_out.getvalue()) is not None


def test_serve_deps_mode_routes_csp_assets_and_offline_409(tmp_path: Path) -> None:
    repo = tmp_path / "serve-poly"
    repo.mkdir()
    _write_polyglot_fixture(repo)
    assets = _create_fake_assets_dir(tmp_path)
    font_cache = tmp_path / "empty-font-cache"
    deps_cache = tmp_path / "deps-cache"

    opts = DepsOptions(offline=True, use_cargo_metadata=False, cache_dir=deps_cache)
    with serve.create_server(
        repo,
        port=0,
        mode="deps",
        deps_options=opts,
        fontset="public",
        font_cache=font_cache,
        assets_dir=assets,
    ) as server:
        assert server.mode == "deps"

        # 1. GET / returns strict-CSP live HTML with zero inline executable JS
        st_root, hdr_root, body_root = _http_request(server.port, "/")
        assert st_root == 200
        _assert_strict_csp_and_security_headers(hdr_root)
        html_text = body_root.decode("utf-8")
        assert (
            '<html lang="en" data-theme="light" data-live="1" data-app-font="public">' in html_text
        )
        _assert_shared_dom_contract(html_text)
        _assert_no_inline_executable_scripts(html_text)

        # HEAD / matches GET / Content-Length with empty body
        st_head, hdr_head, body_head = _http_request(server.port, "/", method="HEAD")
        assert st_head == 200
        assert body_head == b""
        assert int(hdr_head.get("Content-Length", "0")) == len(body_root)

        # Live fontset link in HTML actually resolves 200 on the server
        m_font = re.search(r'id="vizz-fontset-css" href="([^"]+)"', html_text)
        assert m_font is not None
        st_fcss, hdr_fcss, body_fcss = _http_request(server.port, m_font.group(1))
        assert st_fcss == 200
        assert "text/css" in (hdr_fcss.get("Content-Type") or "")
        assert "--font-sans:" in body_fcss.decode("utf-8")

        # 2. Live bridge exposes window.__VIZZ_DEPS_LIVE_API__ = "/api"
        st_br, hdr_br, body_br = _http_request(
            server.port, f"/assets/{serve.LIVE_BRIDGE_ASSET_NAME}"
        )
        assert st_br == 200
        _assert_strict_csp_and_security_headers(hdr_br)
        bridge_js = body_br.decode("utf-8")
        assert 'window.__VIZZ_LIVE_API__ = "/api";' in bridge_js
        assert 'window.__VIZZ_DEPS_LIVE_API__ = "/api";' in bridge_js

        # 3. Static deps assets served with expected MIME types
        for fname, mime in (
            ("atlas.css", "text/css; charset=utf-8"),
            ("deps.css", "text/css; charset=utf-8"),
            ("deps_plates.js", "text/javascript; charset=utf-8"),
            ("deps_app.js", "text/javascript; charset=utf-8"),
        ):
            st_a, hdr_a, body_a = _http_request(server.port, f"/assets/{fname}")
            assert st_a == 200
            _assert_strict_csp_and_security_headers(hdr_a)
            assert hdr_a.get("Content-Type") == mime
            assert body_a == (assets / fname).read_bytes()

        # 4. GET /api/meta reports mode="deps"
        st_meta, hdr_meta, body_meta = _http_request(server.port, "/api/meta")
        assert st_meta == 200
        _assert_strict_csp_and_security_headers(hdr_meta)
        meta = json.loads(body_meta.decode("utf-8"))
        assert meta["mode"] == "deps"
        assert meta["datasets"] == ["deps"]
        assert meta["offline"] is True
        assert meta["nodeCount"] >= 3

        # 5. GET /api/deps returns vizz.deps/1 JSON with Cache-Control: no-store
        st_deps, hdr_deps, body_deps = _http_request(server.port, "/api/deps")
        assert st_deps == 200
        _assert_strict_csp_and_security_headers(hdr_deps)
        assert hdr_deps.get("Content-Type") == "application/json; charset=utf-8"
        deps_data = json.loads(body_deps.decode("utf-8"))
        assert deps_data["schema"] == "vizz.deps/1"
        assert "pkg:cargo/serde@1.0.210" in deps_data["nodes"]

        # HEAD /api/deps returns 200 with empty body and matching Content-Length
        st_dhead, hdr_dhead, body_dhead = _http_request(server.port, "/api/deps", method="HEAD")
        assert st_dhead == 200
        assert body_dhead == b""
        assert int(hdr_dhead.get("Content-Length", "0")) == len(body_deps)

        # GET /api/deps rejects cross-origin / cross-site browser requests with 403
        for bad_hdrs in (
            {"Origin": "https://evil.example"},
            {"Sec-Fetch-Site": "cross-site"},
        ):
            st_x, hdr_x, _ = _http_request(server.port, "/api/deps", headers=bad_hdrs)
            assert st_x == 403
            _assert_strict_csp_and_security_headers(hdr_x)

        # 6. Least privilege: /api/file never serves repo files in mode="deps"
        st_file, hdr_file, _ = _http_request(server.port, "/api/file?path=Cargo.toml")
        assert st_file == 403
        _assert_strict_csp_and_security_headers(hdr_file)

        # 7. GET/PUT/DELETE/PATCH/OPTIONS /api/deps/refresh-advisories -> 405 with Allow: POST
        for bad_method in ("GET", "PUT", "DELETE", "PATCH", "OPTIONS"):
            st_m, hdr_m, _ = _http_request(
                server.port, "/api/deps/refresh-advisories", method=bad_method
            )
            assert st_m == 405, f"Expected 405 for {bad_method}, got {st_m}"
            assert hdr_m.get("Allow") == "POST", f"Expected Allow: POST for {bad_method}"
            _assert_strict_csp_and_security_headers(hdr_m)

        # Other endpoints continue to advertise Allow: GET, HEAD on unsupported methods
        st_put_meta, hdr_put_meta, _ = _http_request(server.port, "/api/meta", method="PUT")
        assert st_put_meta == 405
        assert hdr_put_meta.get("Allow") == "GET, HEAD"

        # A10: unused DEPS_JS_FILES / DEPS_CSS_FILES constants removed from serve module
        assert not hasattr(serve, "DEPS_JS_FILES")
        assert not hasattr(serve, "DEPS_CSS_FILES")

        # 8. POST /api/deps/refresh-advisories in --offline mode -> 409 Conflict
        st_off, hdr_off, body_off = _http_request(
            server.port,
            "/api/deps/refresh-advisories",
            method="POST",
            headers={
                "Origin": f"http://127.0.0.1:{server.port}",
                "Sec-Fetch-Site": "same-origin",
            },
        )
        assert st_off == 409
        _assert_strict_csp_and_security_headers(hdr_off)
        assert json.loads(body_off.decode("utf-8")) == {
            "error": "Advisory refresh is disabled in --offline mode"
        }


def test_serve_deps_refresh_advisories_security_limits_and_single_flight(tmp_path: Path) -> None:
    repo = tmp_path / "refresh-poly"
    repo.mkdir()
    _write_polyglot_fixture(repo)
    assets = _create_fake_assets_dir(tmp_path)
    deps_cache = tmp_path / "deps-cache"

    # Extract initial snapshot strictly offline and save to deps_json
    initial_payload = deps.extract_deps(
        repo,
        options=DepsOptions(offline=True, use_cargo_metadata=False, cache_dir=deps_cache),
    ).to_dict()
    assert initial_payload["advisories"] == {}
    deps_json = tmp_path / "initial-deps.json"
    deps_json.write_text(json.dumps(initial_payload), encoding="utf-8")

    # Deterministic offline refresher that simulates OSV discovering one new HIGH advisory
    seen_opts: list[DepsOptions] = []
    call_count = 0
    call_lock = threading.Lock()
    gate_started = threading.Event()
    gate_release = threading.Event()
    use_gate = False

    def fake_refresher(_root: Path, refresh_opts: DepsOptions) -> dict[str, Any]:
        nonlocal call_count
        with call_lock:
            call_count += 1
            seen_opts.append(refresh_opts)
            n = call_count
        if use_gate:
            gate_started.set()
            gate_release.wait(timeout=5.0)
        updated: dict[str, Any] = json.loads(json.dumps(initial_payload))
        adv_id = f"RUSTSEC-2026-000{n}"
        updated["advisories"][adv_id] = {
            "id": adv_id,
            "aliases": ["GHSA-test-refresh"],
            "summary": f"Synthetic refreshed advisory #{n}",
            "severity": "HIGH",
            "cvssScore": 7.8,
            "published": "2026-12-30T00:00:00Z",
            "modifiedUs": "2026-12-30T00:00:00.000000Z",
            "fixedVersions": ["1.0.211"],
            "references": [],
        }
        updated["nodes"]["pkg:cargo/serde@1.0.210"]["advisoryIds"] = [adv_id]
        return updated

    # Online options (offline=False, refresh=True to verify A8 forces refresh=False on advisory-only refresh)
    online_opts = DepsOptions(
        offline=False,
        refresh=True,
        use_cargo_metadata=False,
        cache_dir=deps_cache,
    )
    with serve.create_server(
        repo,
        port=0,
        mode="deps",
        deps_options=online_opts,
        deps_json=deps_json,
        deps_refresher=fake_refresher,
        assets_dir=assets,
    ) as server:
        # 1. Cross-origin Origin headers MUST be rejected 403
        for bad_origin in (
            "https://evil.example",
            "http://evil.example",
            f"http://evil.example:{server.port}",
            f"https://127.0.0.1:{server.port}",
            "http://127.0.0.1:1",
            "http://127.0.0.1",
            "null",
        ):
            st, hdr, body = _http_request(
                server.port,
                "/api/deps/refresh-advisories",
                method="POST",
                headers={"Origin": bad_origin},
            )
            assert st == 403, f"Expected 403 for Origin={bad_origin!r}, got {st}"
            assert hdr.get("Connection") == "close"
            _assert_strict_csp_and_security_headers(hdr)
            assert "error" in json.loads(body.decode("utf-8"))

        # 2. Cross-site Sec-Fetch-Site MUST be rejected 403
        for bad_sfs in ("cross-site", "same-site"):
            st, hdr, body = _http_request(
                server.port,
                "/api/deps/refresh-advisories",
                method="POST",
                headers={"Sec-Fetch-Site": bad_sfs},
            )
            assert st == 403, f"Expected 403 for Sec-Fetch-Site={bad_sfs!r}, got {st}"
            assert hdr.get("Connection") == "close"
            _assert_strict_csp_and_security_headers(hdr)
            assert "error" in json.loads(body.decode("utf-8"))

        # 3. Evil Host header MUST be rejected 403
        st_host, hdr_host, _ = _http_request(
            server.port,
            "/api/deps/refresh-advisories",
            method="POST",
            headers={"Host": "evil.example"},
        )
        assert st_host == 403
        _assert_strict_csp_and_security_headers(hdr_host)

        # 4. Oversized body (> 64 KiB) MUST be rejected 413 with Connection: close
        oversized_req = (
            f"POST /api/deps/refresh-advisories HTTP/1.1\r\n"
            f"Host: 127.0.0.1:{server.port}\r\n"
            f"Origin: http://127.0.0.1:{server.port}\r\n"
            f"Content-Length: {serve.MAX_POST_BODY_BYTES + 1}\r\n"
            f"Connection: keep-alive\r\n\r\n"
        ).encode("ascii")
        raw_413 = _raw_tcp_exchange(server.port, oversized_req).decode("utf-8", errors="replace")
        assert raw_413.startswith("HTTP/1.1 413 ")
        assert "Connection: close" in raw_413
        assert "X-Content-Type-Options: nosniff" in raw_413

        # 5. Transfer-Encoding: chunked is rejected cleanly (411) without hanging
        chunked_req = (
            f"POST /api/deps/refresh-advisories HTTP/1.1\r\n"
            f"Host: 127.0.0.1:{server.port}\r\n"
            f"Origin: http://127.0.0.1:{server.port}\r\n"
            f"Transfer-Encoding: chunked\r\n\r\n0\r\n\r\n"
        ).encode("ascii")
        raw_411 = _raw_tcp_exchange(server.port, chunked_req).decode("utf-8", errors="replace")
        assert raw_411.startswith("HTTP/1.1 411 ")
        assert "Connection: close" in raw_411

        # Malformed or blank Content-Length returns 400 with Connection: close (A8 & B1)
        for bad_cl in ("notanint", "", "   "):
            bad_cl_req = (
                f"POST /api/deps/refresh-advisories HTTP/1.1\r\n"
                f"Host: 127.0.0.1:{server.port}\r\n"
                f"Origin: http://127.0.0.1:{server.port}\r\n"
                f"Content-Length: {bad_cl}\r\n\r\n"
            ).encode("ascii")
            raw_400 = _raw_tcp_exchange(server.port, bad_cl_req).decode("utf-8", errors="replace")
            assert raw_400.startswith("HTTP/1.1 400 "), (
                f"Expected 400 for Content-Length={bad_cl!r}, got {raw_400!r}"
            )
            assert "Connection: close" in raw_400

        # B1: Cross-origin Referer (when Origin is absent) MUST be rejected 403
        for bad_ref in (
            "https://evil.example/page",
            "http://evil.example/page",
            f"http://evil.example:{server.port}/page",
            f"https://127.0.0.1:{server.port}/",
            "http://127.0.0.1:1/",
            "",
        ):
            st_ref, hdr_ref, body_ref = _http_request(
                server.port,
                "/api/deps/refresh-advisories",
                method="POST",
                headers={"Referer": bad_ref},
            )
            assert st_ref == 403, f"Expected 403 for Referer={bad_ref!r}, got {st_ref}"
            assert hdr_ref.get("Connection") == "close"
            _assert_strict_csp_and_security_headers(hdr_ref)
            assert "error" in json.loads(body_ref.decode("utf-8"))

        # B1: HTML form Content-Type values MUST be rejected 415 Unsupported Media Type
        for form_ct in (
            "application/x-www-form-urlencoded",
            "application/x-www-form-urlencoded; charset=utf-8",
            "multipart/form-data; boundary=----vizz",
            "text/plain",
            "TEXT/PLAIN; charset=utf-8",
        ):
            st_ct, hdr_ct, body_ct = _http_request(
                server.port,
                "/api/deps/refresh-advisories",
                method="POST",
                headers={
                    "Origin": f"http://127.0.0.1:{server.port}",
                    "Content-Type": form_ct,
                },
                body=b"a=1",
            )
            assert st_ct == 415, f"Expected 415 for Content-Type={form_ct!r}, got {st_ct}"
            assert hdr_ct.get("Connection") == "close"
            _assert_strict_csp_and_security_headers(hdr_ct)
            assert "error" in json.loads(body_ct.decode("utf-8"))

        # Zero calls to refresher so far because every invalid request was blocked!
        assert call_count == 0

        # Same-origin Referer without Origin succeeds 200 OK (and headerless POST without Content-Type succeeds)
        st_same_ref, hdr_same_ref, _ = _http_request(
            server.port,
            "/api/deps/refresh-advisories",
            method="POST",
            headers={"Referer": f"http://127.0.0.1:{server.port}/?view=deps"},
        )
        assert st_same_ref == 200
        _assert_strict_csp_and_security_headers(hdr_same_ref)
        assert call_count == 1

        # Exact 64 KiB boundary body succeeds cleanly
        st_max, hdr_max, _ = _http_request(
            server.port,
            "/api/deps/refresh-advisories",
            method="POST",
            headers={"Origin": f"http://127.0.0.1:{server.port}"},
            body=b" " * serve.MAX_POST_BODY_BYTES,
        )
        assert st_max == 200
        _assert_strict_csp_and_security_headers(hdr_max)
        assert call_count == 2

        # 6. Valid same-origin POST succeeds (200 OK) and updates GET /api/deps AND GET /
        st_ok, hdr_ok, body_ok = _http_request(
            server.port,
            "/api/deps/refresh-advisories",
            method="POST",
            headers={
                "Origin": f"http://127.0.0.1:{server.port}",
                "Sec-Fetch-Site": "same-origin",
                "Content-Type": "application/json",
            },
            body=b"{}",
        )
        assert st_ok == 200
        _assert_strict_csp_and_security_headers(hdr_ok)
        refreshed = json.loads(body_ok.decode("utf-8"))
        assert "RUSTSEC-2026-0003" in refreshed["advisories"]
        assert refreshed["nodes"]["pkg:cargo/serde@1.0.210"]["advisoryIds"] == ["RUSTSEC-2026-0003"]
        assert len(seen_opts) == 3
        assert seen_opts[-1].refresh_advisories is True
        assert seen_opts[-1].refresh is False, "A8: advisory-only refresh must force refresh=False"
        assert seen_opts[-1].offline is False

        # Subsequent GET /api/deps reflects updated snapshot atomically
        st_after, hdr_after, body_after = _http_request(server.port, "/api/deps")
        assert st_after == 200
        _assert_strict_csp_and_security_headers(hdr_after)
        assert "RUSTSEC-2026-0003" in json.loads(body_after.decode("utf-8"))["advisories"]

        # Subsequent GET / also embeds the updated payload
        st_html, _, body_html = _http_request(server.port, "/")
        assert st_html == 200
        assert "RUSTSEC-2026-0003" in body_html.decode("utf-8")

        # Valid localhost and IPv6 loopback Origin headers with matching port also succeed
        for good_origin in (
            f"http://localhost:{server.port}",
            f"http://[::1]:{server.port}",
        ):
            st_g, hdr_g, _ = _http_request(
                server.port,
                "/api/deps/refresh-advisories",
                method="POST",
                headers={"Origin": good_origin, "Sec-Fetch-Site": "none"},
            )
            assert st_g == 200, f"Expected 200 for Origin={good_origin!r}, got {st_g}"
            _assert_strict_csp_and_security_headers(hdr_g)

        # 7. Single-flight coalescing: 4 concurrent POSTs invoke refresher only ONCE
        calls_before = call_count
        use_gate = True
        gate_started.clear()
        gate_release.clear()

        def call_post(_i: int) -> tuple[int, dict[str, Any]]:
            st, _hdr, b = _http_request(
                server.port,
                "/api/deps/refresh-advisories",
                method="POST",
                headers={"Origin": f"http://127.0.0.1:{server.port}"},
            )
            return st, json.loads(b.decode("utf-8"))

        with ThreadPoolExecutor(max_workers=4) as pool:
            futures = [pool.submit(call_post, i) for i in range(4)]
            assert gate_started.wait(timeout=5.0)
            time.sleep(0.15)
            gate_release.set()
            results = [f.result(timeout=10.0) for f in futures]

        assert all(st == 200 for st, _ in results)
        assert call_count == calls_before + 1
        expected_adv = f"RUSTSEC-2026-000{call_count}"
        assert all(expected_adv in payload["advisories"] for _, payload in results)


def test_serve_dossier_mode_returns_404_for_deps_endpoints(tmp_path: Path) -> None:
    repo = tmp_path / "dossier-only"
    repo.mkdir()
    (repo / "README.md").write_text("# Demo\n", encoding="utf-8")

    with serve.create_server(repo, port=0, mode="dossier", use_fdu=False) as server:
        st_get, hdr_get, body_get = _http_request(server.port, "/api/deps")
        assert st_get == 404
        _assert_strict_csp_and_security_headers(hdr_get)
        assert "error" in json.loads(body_get.decode("utf-8"))

        st_post, hdr_post, body_post = _http_request(
            server.port,
            "/api/deps/refresh-advisories",
            method="POST",
            headers={"Origin": f"http://127.0.0.1:{server.port}"},
        )
        assert st_post == 404
        _assert_strict_csp_and_security_headers(hdr_post)
        assert "error" in json.loads(body_post.decode("utf-8"))

    # Passing deps_json with mode="dossier" raises ValueError
    dummy = tmp_path / "dummy.json"
    dummy.write_text(json.dumps({"schema": "vizz.deps/1"}), encoding="utf-8")
    with pytest.raises(ValueError):
        serve.create_server(repo, port=0, mode="dossier", deps_json=dummy)


def test_serve_deps_static_deps_json_returns_409_and_serializes_refresh_swaps(
    tmp_path: Path,
) -> None:
    """A8: static --deps-json (deps_refresher=None) returns 409 Conflict; refresh() and refresh_advisories() serialize snapshot swaps."""
    repo = tmp_path / "static-json-poly"
    repo.mkdir()
    _write_polyglot_fixture(repo)
    assets = _create_fake_assets_dir(tmp_path)
    deps_cache = tmp_path / "deps-cache"

    initial_payload = deps.extract_deps(
        repo,
        options=DepsOptions(offline=True, use_cargo_metadata=False, cache_dir=deps_cache),
    ).to_dict()
    deps_json = tmp_path / "static-deps.json"
    deps_json.write_text(json.dumps(initial_payload), encoding="utf-8")

    # 1. Static --deps-json with offline=False and deps_refresher=None MUST return 409 Conflict
    online_opts = DepsOptions(offline=False, use_cargo_metadata=False, cache_dir=deps_cache)
    with serve.create_server(
        repo,
        port=0,
        mode="deps",
        deps_options=online_opts,
        deps_json=deps_json,
        deps_refresher=None,
        assets_dir=assets,
    ) as server:
        st_409, hdr_409, body_409 = _http_request(
            server.port,
            "/api/deps/refresh-advisories",
            method="POST",
            headers={
                "Origin": f"http://127.0.0.1:{server.port}",
                "Content-Type": "application/json",
            },
            body=b"{}",
        )
        assert st_409 == 409
        _assert_strict_csp_and_security_headers(hdr_409)
        assert json.loads(body_409.decode("utf-8")) == {
            "error": "Advisory refresh is unavailable for static --deps-json snapshots"
        }

    # 2. Concurrent GET /api/dataset?refresh=1 and POST /api/deps/refresh-advisories serialize cleanly
    real_extract = deps.extract_deps
    order: list[str] = []
    order_lock = threading.Lock()
    refresh_entered = threading.Event()
    refresh_release = threading.Event()

    def slow_extract(_root: Path, *, options: DepsOptions | None = None) -> deps.DepsGraph:
        with order_lock:
            call_num = len([x for x in order if x == "extract_start"]) + 1
            order.append("extract_start")
        if call_num >= 2:
            refresh_entered.set()
            refresh_release.wait(timeout=5.0)
        with order_lock:
            order.append("extract_end")
        return real_extract(
            repo,
            options=DepsOptions(offline=True, use_cargo_metadata=False, cache_dir=deps_cache),
        )

    def adv_refresher(_root: Path, _opts: DepsOptions) -> dict[str, Any]:
        with order_lock:
            order.append("adv_start")
        updated: dict[str, Any] = json.loads(json.dumps(initial_payload))
        updated["advisories"]["GHSA-serial-1"] = {
            "id": "GHSA-serial-1",
            "aliases": [],
            "summary": "Serialized advisory",
            "severity": "HIGH",
            "cvssScore": 8.0,
            "published": "2026-12-30T00:00:00Z",
            "modifiedUs": "2026-12-30T00:00:00.000000Z",
            "fixedVersions": [],
            "references": [],
        }
        with order_lock:
            order.append("adv_end")
        return updated

    with (
        mock.patch.object(serve.deps, "extract_deps", side_effect=slow_extract),
        serve.create_server(
            repo,
            port=0,
            mode="deps",
            deps_options=online_opts,
            deps_refresher=adv_refresher,
            assets_dir=assets,
        ) as server,
    ):
        with ThreadPoolExecutor(max_workers=2) as pool:
            f_ds = pool.submit(
                _http_request,
                server.port,
                "/api/dataset?refresh=1",
                headers={"Origin": f"http://127.0.0.1:{server.port}"},
            )
            assert refresh_entered.wait(timeout=5.0)
            f_adv = pool.submit(
                _http_request,
                server.port,
                "/api/deps/refresh-advisories",
                method="POST",
                headers={
                    "Origin": f"http://127.0.0.1:{server.port}",
                    "Content-Type": "application/json",
                },
                body=b"{}",
            )
            time.sleep(0.1)
            # While slow refresh() holds _snapshot_write_lock, adv_refresher must NOT have started yet
            with order_lock:
                assert "adv_start" not in order
            refresh_release.set()
            st_ds, _, _ = f_ds.result(timeout=10.0)
            st_adv, _, _ = f_adv.result(timeout=10.0)

        assert st_ds == 200
        assert st_adv == 200
        # Because refresh() finished before adv_refresher ran, refreshed advisories are preserved!
        st_final, _, body_final = _http_request(server.port, "/api/deps")
        assert st_final == 200
        assert "GHSA-serial-1" in json.loads(body_final.decode("utf-8"))["advisories"]
