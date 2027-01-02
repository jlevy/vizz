"""Offline integration tests for God-View Dossier `--deps` and `vizz serve --deps`."""

from __future__ import annotations

import contextlib
import http.client
import io
import json
import re
import socket
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path
from typing import Any, cast
from unittest import mock

import pytest

from vizz import build_deps, cli, deps, serve
from vizz.build_dossier import (
    build_dossier_html,
    render_dossier_html,
    render_live_dossier_html,
)
from vizz.build_dossier import main as build_dossier_main
from vizz.deps.models import DepsOptions
from vizz.extract_dossier import extract_dossier
from vizz.extract_dossier import main as extract_dossier_main


def _write_polyglot_repo(root: Path) -> None:
    """Create a small polyglot repository (Cargo + uv + npm + README + source)."""
    (root / "README.md").write_text(
        "# Polyglot Demo\n\nMinimal repository for Dossier `--deps` integration tests.\n",
        encoding="utf-8",
    )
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
    (root / "src").mkdir()
    (root / "src" / "lib.rs").write_text("pub fn answer() -> i32 { 42 }\n", encoding="utf-8")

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
    (py_dir / "app.py").write_text("def greet() -> str:\n    return 'hello'\n", encoding="utf-8")

    web_dir = root / "web"
    web_dir.mkdir()
    (web_dir / "package.json").write_text(
        json.dumps(
            {
                "name": "demo-web",
                "version": "1.0.0",
                "dependencies": {"commander": "^14.0.0"},
            }
        ),
        encoding="utf-8",
    )
    (web_dir / "package-lock.json").write_text(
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


def _extract_embedded_standalone_dossier(html_text: str) -> dict[str, Any]:
    match = re.search(
        r"<script>\s*window\.__VIZZ_DOSSIER__\s*=\s*([\s\S]*?);\s*</script>",
        html_text,
    )
    assert match is not None, "Missing window.__VIZZ_DOSSIER__ script block"
    parsed: Any = json.loads(match.group(1))
    assert isinstance(parsed, dict)
    return cast("dict[str, Any]", parsed)


def _extract_embedded_live_dossier(html_text: str) -> dict[str, Any]:
    match = re.search(
        r'<script id="dossier-data" type="application/json">([\s\S]*?)</script>',
        html_text,
    )
    assert match is not None, "Missing #dossier-data JSON block"
    parsed: Any = json.loads(match.group(1))
    assert isinstance(parsed, dict)
    return cast("dict[str, Any]", parsed)


def test_default_extract_and_build_omit_deps_and_never_call_extract_deps(tmp_path: Path) -> None:
    repo = tmp_path / "default-offline"
    repo.mkdir()
    _write_polyglot_repo(repo)
    font_cache = tmp_path / "empty-fonts"

    with mock.patch.object(
        deps, "extract_deps", side_effect=AssertionError("extract_deps must not run by default")
    ):
        dossier = extract_dossier(repo, content_mode="none")
        assert dossier["schema"] == "vizz.dossier/2"
        assert "externalDeps" not in dossier

        out_html = tmp_path / "dist" / "default-dossier.html"
        built = build_dossier_html(
            repo,
            out_html,
            content_mode="none",
            fontset="system",
            font_cache=font_cache,
        )
        assert "externalDeps" not in built

        html_text = out_html.read_text(encoding="utf-8")
        assert 'id="band-supply-chain"' not in html_text
        assert "/* === deps.css === */" not in html_text
        assert "/* === deps_plates.js === */" not in html_text
        assert "/* === deps_app.js === */" not in html_text
        assert '"externalDeps"' not in html_text
        assert (
            '<section class="dossier-band band-docs" id="band-docs" '
            'aria-labelledby="h-docs"></section>\n'
            '      <footer class="dossier-footer" id="dossier-footer"></footer>'
        ) in html_text

        live_html = render_live_dossier_html(dossier, fontset="system", font_cache=font_cache)
        assert 'id="band-supply-chain"' not in live_html
        assert "/assets/deps.css" not in live_html
        assert "/assets/deps_plates.js" not in live_html
        assert "/assets/deps_app.js" not in live_html
        _assert_no_inline_executable_scripts(live_html)


def test_extract_dossier_with_include_deps_attaches_valid_vizz_deps_v1(tmp_path: Path) -> None:
    repo = tmp_path / "poly-extract"
    repo.mkdir()
    _write_polyglot_repo(repo)
    deps_cache = tmp_path / "deps-cache"

    opts = DepsOptions(offline=True, use_cargo_metadata=False, cache_dir=deps_cache)
    d_plain = extract_dossier(repo, content_mode="none")
    d_deps = extract_dossier(
        repo,
        content_mode="none",
        include_deps=True,
        deps_options=opts,
    )

    assert "externalDeps" not in d_plain
    assert "externalDeps" in d_deps
    ext = build_deps.validate_deps_payload(d_deps["externalDeps"], source="externalDeps")
    assert ext["schema"] == "vizz.deps/1"
    assert set(ext["ecosystems"]) == {"cargo", "npm", "pypi"}
    assert "pkg:cargo/serde@1.0.210" in ext["nodes"]
    assert "pkg:pypi/httpx@0.27.2" in ext["nodes"]
    assert "pkg:npm/commander@14.0.2" in ext["nodes"]
    assert ext["metrics"]["enrichmentStats"]["offline"] is True
    assert ext["metrics"]["enrichmentStats"]["httpRequests"] == 0

    # Core dossier sections stay identical whether or not --deps is requested
    assert d_deps["kpis"] == d_plain["kpis"]
    assert d_deps["files"] == d_plain["files"]
    assert d_deps["edges"] == d_plain["edges"]


def test_build_dossier_html_with_deps_band_assets_ordering_and_xss_escaping(
    tmp_path: Path,
) -> None:
    repo = tmp_path / "poly-build"
    repo.mkdir()
    _write_polyglot_repo(repo)
    deps_cache = tmp_path / "deps-cache"
    font_cache = tmp_path / "empty-fonts"
    out_html = tmp_path / "dist" / "poly-dossier-deps.html"

    opts = DepsOptions(offline=True, use_cargo_metadata=False, cache_dir=deps_cache)
    dossier = build_dossier_html(
        repo,
        out_html,
        content_mode="none",
        include_deps=True,
        deps_options=opts,
        fontset="system",
        font_cache=font_cache,
    )
    assert out_html.is_file()
    assert isinstance(dossier.get("externalDeps"), dict)

    html_text = out_html.read_text(encoding="utf-8")
    band_tag = (
        '<section class="dossier-band" id="band-supply-chain" '
        'aria-labelledby="h-supply-chain"></section>'
    )
    assert band_tag in html_text
    idx_docs = html_text.index('id="band-docs"')
    idx_supply = html_text.index(band_tag)
    idx_footer = html_text.index('id="dossier-footer"')
    assert idx_docs < idx_supply < idx_footer

    # CSS order: atlas -> dossier.css -> deps.css
    idx_dossier_css = html_text.index("/* === dossier.css === */")
    idx_deps_css = html_text.index("/* === deps.css === */")
    assert idx_dossier_css < idx_deps_css

    # JS order: web-kit -> dossier plates -> deps_plates.js -> deps_app.js -> dossier_app.js
    idx_pr = html_text.index("/* === plate_registry.js === */")
    idx_dplates = html_text.index("/* === dossier_plates.js === */")
    idx_deps_plates = html_text.index("/* === deps_plates.js === */")
    idx_deps_app = html_text.index("/* === deps_app.js === */")
    idx_dossier_app = html_text.index("/* === dossier_app.js === */")
    assert idx_pr < idx_dplates < idx_deps_plates < idx_deps_app < idx_dossier_app

    embedded = _extract_embedded_standalone_dossier(html_text)
    assert embedded["externalDeps"]["schema"] == "vizz.deps/1"
    assert "pkg:cargo/serde@1.0.210" in embedded["externalDeps"]["nodes"]

    # Verify strict JSON/script escaping on untrusted advisory payloads in both standalone & live HTML
    xss_summary = "Breakout </script><script>alert(1)</script> & \u2028\u2029"
    xss_dossier = json.loads(json.dumps(dossier))
    xss_dossier["externalDeps"]["advisories"]["GHSA-xss-1"] = {
        "id": "GHSA-xss-1",
        "severity": "HIGH",
        "summary": xss_summary,
    }
    standalone_xss = render_dossier_html(xss_dossier, fontset="system", font_cache=font_cache)
    m_standalone = re.search(
        r"<script>\s*window\.__VIZZ_DOSSIER__\s*=\s*([\s\S]*?);\s*</script>",
        standalone_xss,
    )
    assert m_standalone is not None
    assert "</script>" not in m_standalone.group(1).lower()
    assert "\\u003c/script\\u003e" in m_standalone.group(1)
    assert "\\u2028" in m_standalone.group(1)
    assert "\\u2029" in m_standalone.group(1)
    assert (
        json.loads(m_standalone.group(1))["externalDeps"]["advisories"]["GHSA-xss-1"]["summary"]
        == xss_summary
    )

    live_xss = render_live_dossier_html(xss_dossier, fontset="system", font_cache=font_cache)
    _assert_no_inline_executable_scripts(live_xss)
    assert '<link rel="stylesheet" href="/assets/deps.css">' in live_xss
    idx_live_dp = live_xss.index('<script src="/assets/deps_plates.js"></script>')
    idx_live_da = live_xss.index('<script src="/assets/deps_app.js"></script>')
    idx_live_app = live_xss.index('<script src="/assets/dossier_app.js"></script>')
    assert idx_live_dp < idx_live_da < idx_live_app
    assert band_tag in live_xss
    live_parsed = _extract_embedded_live_dossier(live_xss)
    assert live_parsed["externalDeps"]["advisories"]["GHSA-xss-1"]["summary"] == xss_summary


def test_build_dossier_html_preloaded_json_preserves_or_attaches_deps(tmp_path: Path) -> None:
    repo = tmp_path / "preload-repo"
    repo.mkdir()
    _write_polyglot_repo(repo)
    deps_cache = tmp_path / "deps-cache"
    font_cache = tmp_path / "empty-fonts"
    opts = DepsOptions(offline=True, use_cargo_metadata=False, cache_dir=deps_cache)

    # 1. Pre-extracted JSON already has externalDeps -> preserved even with include_deps=False
    with_deps_data = extract_dossier(
        repo, content_mode="none", include_deps=True, deps_options=opts
    )
    json_with_deps = tmp_path / "with-deps.json"
    json_with_deps.write_text(json.dumps(with_deps_data), encoding="utf-8")

    out_preserved = tmp_path / "preserved.html"
    with mock.patch.object(
        deps, "extract_deps", side_effect=AssertionError("must preserve existing externalDeps")
    ):
        built_preserved = build_dossier_html(
            repo,
            out_preserved,
            dossier_json_path=json_with_deps,
            include_deps=False,
            fontset="system",
            font_cache=font_cache,
        )
    assert built_preserved["externalDeps"]["schema"] == "vizz.deps/1"
    preserved_html = out_preserved.read_text(encoding="utf-8")
    assert 'id="band-supply-chain"' in preserved_html
    assert "/* === deps.css === */" in preserved_html
    assert "/* === deps_app.js === */" in preserved_html

    # 2. Pre-extracted JSON lacks externalDeps + include_deps=True -> extracts and attaches
    plain_data = extract_dossier(repo, content_mode="none")
    json_plain = tmp_path / "plain.json"
    json_plain.write_text(json.dumps(plain_data), encoding="utf-8")

    out_attached = tmp_path / "attached.html"
    built_attached = build_dossier_html(
        repo,
        out_attached,
        dossier_json_path=json_plain,
        include_deps=True,
        deps_options=opts,
        fontset="system",
        font_cache=font_cache,
    )
    assert built_attached["externalDeps"]["schema"] == "vizz.deps/1"
    assert "pkg:pypi/httpx@0.27.2" in built_attached["externalDeps"]["nodes"]
    attached_html = out_attached.read_text(encoding="utf-8")
    assert 'id="band-supply-chain"' in attached_html
    assert "/* === deps_plates.js === */" in attached_html
    assert "/* === deps_app.js === */" in attached_html

    # 3. Pre-extracted JSON lacks externalDeps + include_deps=False -> stays clean & offline
    out_plain = tmp_path / "plain.html"
    with mock.patch.object(
        deps, "extract_deps", side_effect=AssertionError("must not extract when include_deps=False")
    ):
        built_plain = build_dossier_html(
            repo,
            out_plain,
            dossier_json_path=json_plain,
            include_deps=False,
            fontset="system",
            font_cache=font_cache,
        )
    assert "externalDeps" not in built_plain
    plain_html = out_plain.read_text(encoding="utf-8")
    assert 'id="band-supply-chain"' not in plain_html
    assert "/* === deps_app.js === */" not in plain_html


def test_cli_extract_build_and_serve_deps_flags_end_to_end(tmp_path: Path) -> None:
    # 1. Verify --help exposes --deps / --no-deps / --deps-offline / --deps-cache-dir
    for subcmd in ("extract", "build", "serve"):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf), pytest.raises(SystemExit) as exc:
            cli.main([subcmd, "--help"])
        assert exc.value.code == 0
        help_text = buf.getvalue()
        for flag in ("--deps", "--no-deps", "--deps-offline", "--deps-cache-dir"):
            assert flag in help_text, f"Missing {flag} in `vizz {subcmd} --help`"

    # 2. Reject invalid flag pairings with non-dossier formats/modes
    for bad_argv in (
        ["extract", "--format", "graph", "--deps"],
        ["extract", "--format", "graph", "--deps-offline"],
        ["serve", "--mode", "mathlib", "--deps"],
        ["serve", "--mode", "mathlib", "--deps-cache-dir", str(tmp_path)],
    ):
        err = io.StringIO()
        with contextlib.redirect_stderr(err), pytest.raises(SystemExit) as exc:
            cli.main(bad_argv)
        assert exc.value.code == 2

    repo = tmp_path / "cli-poly"
    repo.mkdir()
    _write_polyglot_repo(repo)
    deps_cache = tmp_path / "deps-cache"
    font_cache = tmp_path / "empty-fonts"

    # 3. `vizz extract --deps --deps-offline` attaches valid vizz.deps/1
    out_json = tmp_path / "out" / "dossier-deps.json"
    buf_ext = io.StringIO()
    with contextlib.redirect_stdout(buf_ext):
        rc_ext = cli.main(
            [
                "extract",
                str(repo),
                "--out",
                str(out_json),
                "--content-mode",
                "none",
                "--deps",
                "--deps-offline",
                "--deps-cache-dir",
                str(deps_cache),
            ]
        )
    assert rc_ext == 0
    assert out_json.is_file()
    ext_data = json.loads(out_json.read_text(encoding="utf-8"))
    assert ext_data["schema"] == "vizz.dossier/2"
    assert ext_data["externalDeps"]["schema"] == "vizz.deps/1"
    assert "pkg:npm/commander@14.0.2" in ext_data["externalDeps"]["nodes"]
    assert ext_data["externalDeps"]["metrics"]["enrichmentStats"]["offline"] is True

    # 4. `vizz extract --no-deps` omits externalDeps completely
    out_plain_json = tmp_path / "out" / "dossier-plain.json"
    with (
        mock.patch.object(
            deps, "extract_deps", side_effect=AssertionError("must not call extract_deps")
        ),
        contextlib.redirect_stdout(io.StringIO()),
    ):
        rc_plain = cli.main(
            [
                "extract",
                str(repo),
                "--out",
                str(out_plain_json),
                "--content-mode",
                "none",
                "--no-deps",
            ]
        )
    assert rc_plain == 0
    assert "externalDeps" not in json.loads(out_plain_json.read_text(encoding="utf-8"))

    # 5. `vizz build --deps --deps-offline` produces Band 08 standalone HTML
    out_html = tmp_path / "out" / "dossier-deps.html"
    buf_build = io.StringIO()
    with contextlib.redirect_stdout(buf_build):
        rc_build = cli.main(
            [
                "build",
                str(repo),
                "--out",
                str(out_html),
                "--content-mode",
                "none",
                "--deps",
                "--deps-offline",
                "--deps-cache-dir",
                str(deps_cache),
                "--fontset",
                "system",
                "--font-cache",
                str(font_cache),
            ]
        )
    assert rc_build == 0
    assert out_html.is_file()
    html_text = out_html.read_text(encoding="utf-8")
    assert 'id="band-supply-chain"' in html_text
    assert "/* === deps.css === */" in html_text
    assert "/* === deps_plates.js === */" in html_text
    assert "/* === deps_app.js === */" in html_text
    embedded = _extract_embedded_standalone_dossier(html_text)
    assert embedded["externalDeps"]["schema"] == "vizz.deps/1"

    # 6. `vizz serve --deps --deps-offline --no-open` wires include_deps + DepsOptions cleanly
    serve_out = io.StringIO()
    with (
        mock.patch.object(serve.VizzServer, "serve_forever", side_effect=KeyboardInterrupt),
        mock.patch.object(serve.webbrowser, "open") as mock_open,
        contextlib.redirect_stdout(serve_out),
    ):
        rc_srv = cli.main(
            [
                "serve",
                str(repo),
                "--port",
                "0",
                "--no-open",
                "--deps",
                "--deps-offline",
                "--deps-cache-dir",
                str(deps_cache),
                "--fontset",
                "system",
                "--font-cache",
                str(font_cache),
            ]
        )
    assert rc_srv == 0
    mock_open.assert_not_called()
    assert re.search(r"http://127\.0\.0\.1:\d+/", serve_out.getvalue()) is not None


def test_serve_dossier_with_deps_routes_csp_assets_and_offline_409(tmp_path: Path) -> None:
    repo = tmp_path / "serve-dossier-deps"
    repo.mkdir()
    _write_polyglot_repo(repo)
    deps_cache = tmp_path / "deps-cache"
    font_cache = tmp_path / "empty-fonts"
    opts = DepsOptions(offline=True, use_cargo_metadata=False, cache_dir=deps_cache)

    # include_deps=True is rejected for non-dossier modes
    with pytest.raises(ValueError, match="include_deps is only supported"):
        serve.create_server(repo, port=0, mode="mathlib", include_deps=True)
    with pytest.raises(ValueError, match="include_deps is only supported"):
        serve.create_server(repo, port=0, mode="deps", include_deps=True, deps_options=opts)

    with serve.create_server(
        repo,
        port=0,
        mode="dossier",
        include_deps=True,
        deps_options=opts,
        fontset="public",
        font_cache=font_cache,
    ) as server:
        assert server.mode == "dossier"

        # 1. GET / serves strict-CSP live Dossier HTML with Band 08 & deps assets
        st_root, hdr_root, body_root = _http_request(server.port, "/")
        assert st_root == 200
        _assert_strict_csp_and_security_headers(hdr_root)
        html_text = body_root.decode("utf-8")
        _assert_no_inline_executable_scripts(html_text)
        assert (
            '<section class="dossier-band" id="band-supply-chain" '
            'aria-labelledby="h-supply-chain"></section>'
        ) in html_text
        idx_dcss = html_text.index('<link rel="stylesheet" href="/assets/dossier.css">')
        idx_deps_css = html_text.index('<link rel="stylesheet" href="/assets/deps.css">')
        assert idx_dcss < idx_deps_css

        idx_bridge = html_text.index(
            f'<script src="/assets/{serve.LIVE_BRIDGE_ASSET_NAME}"></script>'
        )
        idx_pr = html_text.index('<script src="/assets/plate_registry.js"></script>')
        idx_dp = html_text.index('<script src="/assets/deps_plates.js"></script>')
        idx_da = html_text.index('<script src="/assets/deps_app.js"></script>')
        idx_app = html_text.index('<script src="/assets/dossier_app.js"></script>')
        assert idx_bridge < idx_pr < idx_dp < idx_da < idx_app

        embedded = _extract_embedded_live_dossier(html_text)
        assert embedded["schema"] == "vizz.dossier/2"
        assert embedded["externalDeps"]["schema"] == "vizz.deps/1"
        assert "pkg:cargo/serde@1.0.210" in embedded["externalDeps"]["nodes"]

        # 2. Static deps assets resolve 200 OK with expected MIME types
        for fname, mime in (
            ("deps.css", "text/css; charset=utf-8"),
            ("deps_plates.js", "text/javascript; charset=utf-8"),
            ("deps_app.js", "text/javascript; charset=utf-8"),
        ):
            st_a, hdr_a, body_a = _http_request(server.port, f"/assets/{fname}")
            assert st_a == 200
            _assert_strict_csp_and_security_headers(hdr_a)
            assert hdr_a.get("Content-Type") == mime
            assert len(body_a) > 0

        # 3. GET /api/meta reflects dossier + deps inventory
        st_meta, hdr_meta, body_meta = _http_request(server.port, "/api/meta")
        assert st_meta == 200
        _assert_strict_csp_and_security_headers(hdr_meta)
        meta = json.loads(body_meta.decode("utf-8"))
        assert meta["mode"] == "dossier"
        assert meta["datasets"] == ["dossier", "deps"]
        assert meta["depsOffline"] is True

        # 4. GET /api/deps and HEAD /api/deps return 200 OK vizz.deps/1 JSON
        st_deps, hdr_deps, body_deps = _http_request(server.port, "/api/deps")
        assert st_deps == 200
        _assert_strict_csp_and_security_headers(hdr_deps)
        assert hdr_deps.get("Content-Type") == "application/json; charset=utf-8"
        deps_data = json.loads(body_deps.decode("utf-8"))
        assert deps_data["schema"] == "vizz.deps/1"
        assert "pkg:pypi/httpx@0.27.2" in deps_data["nodes"]

        st_head, hdr_head, body_head = _http_request(server.port, "/api/deps", method="HEAD")
        assert st_head == 200
        assert body_head == b""
        assert int(hdr_head.get("Content-Length", "0")) == len(body_deps)

        # Cross-origin GET /api/deps is rejected 403
        for bad_hdrs in (
            {"Origin": "https://evil.example"},
            {"Sec-Fetch-Site": "cross-site"},
        ):
            st_x, hdr_x, _ = _http_request(server.port, "/api/deps", headers=bad_hdrs)
            assert st_x == 403
            _assert_strict_csp_and_security_headers(hdr_x)

        # 5. Dossier on-demand /api/file continues serving indexed repo files safely
        st_file, hdr_file, body_file = _http_request(server.port, "/api/file?path=README.md")
        assert st_file == 200
        _assert_strict_csp_and_security_headers(hdr_file)
        assert b"Polyglot Demo" in body_file

        # 6. GET /api/deps/refresh-advisories -> 405 Method Not Allowed (Allow: POST)
        st_get_ref, hdr_get_ref, _ = _http_request(server.port, "/api/deps/refresh-advisories")
        assert st_get_ref == 405
        assert hdr_get_ref.get("Allow") == "POST"
        _assert_strict_csp_and_security_headers(hdr_get_ref)

        # 7. POST /api/deps/refresh-advisories in offline mode -> 409 Conflict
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


def test_serve_dossier_with_deps_refresh_advisories_security_atomic_update_and_single_flight(
    tmp_path: Path,
) -> None:
    repo = tmp_path / "serve-dossier-refresh"
    repo.mkdir()
    _write_polyglot_repo(repo)
    deps_cache = tmp_path / "deps-cache"
    font_cache = tmp_path / "empty-fonts"

    initial_payload = deps.extract_deps(
        repo,
        options=DepsOptions(offline=True, use_cargo_metadata=False, cache_dir=deps_cache),
    ).to_dict()
    assert initial_payload["advisories"] == {}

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
        adv_id = f"RUSTSEC-2026-900{n}"
        updated["advisories"][adv_id] = {
            "id": adv_id,
            "aliases": ["GHSA-dossier-refresh"],
            "summary": f"Synthetic refreshed dossier advisory #{n}",
            "severity": "CRITICAL",
            "cvssScore": 9.4,
            "published": "2026-12-30T00:00:00Z",
            "modifiedUs": "2026-12-30T00:00:00.000000Z",
            "fixedVersions": ["1.0.211"],
            "references": [],
        }
        updated["nodes"]["pkg:cargo/serde@1.0.210"]["advisoryIds"] = [adv_id]
        return updated

    # Perform initial snapshot strictly offline while keeping server deps_options.offline=False
    real_extract_deps = deps.extract_deps

    def offline_initial_extract(
        root: Path,
        *,
        options: DepsOptions | None = None,
        pool: deps.RateLimitedHttpPool | None = None,
        now: Any = None,
    ) -> deps.DepsGraph:
        eff = replace(options, offline=True) if options is not None else DepsOptions(offline=True)
        return real_extract_deps(root, options=eff, pool=pool, now=now)

    online_opts = DepsOptions(offline=False, use_cargo_metadata=False, cache_dir=deps_cache)
    with mock.patch.object(deps, "extract_deps", side_effect=offline_initial_extract):
        server = serve.create_server(
            repo,
            port=0,
            mode="dossier",
            include_deps=True,
            deps_options=online_opts,
            deps_refresher=fake_refresher,
            fontset="system",
            font_cache=font_cache,
        )

    with server:
        # 1. Cross-origin Origin headers -> 403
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

        # 2. Cross-site Sec-Fetch-Site -> 403
        for bad_sfs in ("cross-site", "same-site"):
            st, hdr, _ = _http_request(
                server.port,
                "/api/deps/refresh-advisories",
                method="POST",
                headers={"Sec-Fetch-Site": bad_sfs},
            )
            assert st == 403
            _assert_strict_csp_and_security_headers(hdr)

        # 3. Evil Host header -> 403
        st_host, hdr_host, _ = _http_request(
            server.port,
            "/api/deps/refresh-advisories",
            method="POST",
            headers={"Host": "evil.example"},
        )
        assert st_host == 403
        _assert_strict_csp_and_security_headers(hdr_host)

        # 4. Oversized body (> 64 KiB) -> 413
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

        assert call_count == 0

        # 5. Valid same-origin POST -> 200 OK and atomically updates /api/deps, /api/dataset, and /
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
        assert "RUSTSEC-2026-9001" in refreshed["advisories"]
        assert refreshed["nodes"]["pkg:cargo/serde@1.0.210"]["advisoryIds"] == ["RUSTSEC-2026-9001"]
        assert len(seen_opts) == 1
        assert seen_opts[0].refresh_advisories is True
        assert seen_opts[0].offline is False

        # GET /api/deps reflects updated advisories
        st_deps, hdr_deps, body_deps = _http_request(server.port, "/api/deps")
        assert st_deps == 200
        _assert_strict_csp_and_security_headers(hdr_deps)
        assert "RUSTSEC-2026-9001" in json.loads(body_deps.decode("utf-8"))["advisories"]

        # GET /api/dataset reflects updated dossier["externalDeps"]
        st_ds, hdr_ds, body_ds = _http_request(server.port, "/api/dataset")
        assert st_ds == 200
        _assert_strict_csp_and_security_headers(hdr_ds)
        ds_after = json.loads(body_ds.decode("utf-8"))
        assert "RUSTSEC-2026-9001" in ds_after["externalDeps"]["advisories"]

        # GET / live HTML re-rendered cleanly with updated externalDeps & strict CSP
        st_html, hdr_html, body_html = _http_request(server.port, "/")
        assert st_html == 200
        _assert_strict_csp_and_security_headers(hdr_html)
        html_after = body_html.decode("utf-8")
        _assert_no_inline_executable_scripts(html_after)
        assert 'id="band-supply-chain"' in html_after
        assert '<link rel="stylesheet" href="/assets/deps.css">' in html_after
        assert '<script src="/assets/deps_plates.js"></script>' in html_after
        assert '<script src="/assets/deps_app.js"></script>' in html_after
        embedded_after = _extract_embedded_live_dossier(html_after)
        assert "RUSTSEC-2026-9001" in embedded_after["externalDeps"]["advisories"]

        # 6. Single-flight coalescing: 4 concurrent POSTs invoke refresher only ONCE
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
        expected_adv = f"RUSTSEC-2026-900{call_count}"
        assert all(expected_adv in payload["advisories"] for _, payload in results)
        # GET / reflects the coalesced advisory as well
        st_final, _, body_final = _http_request(server.port, "/")
        assert st_final == 200
        assert (
            expected_adv
            in _extract_embedded_live_dossier(body_final.decode("utf-8"))["externalDeps"][
                "advisories"
            ]
        )


def test_dossier_deps_and_build_gracefully_fallback_when_no_lockfiles_exist(
    tmp_path: Path,
) -> None:
    repo = tmp_path / "unlocked-only"
    repo.mkdir()
    (repo / "app.py").write_text("def greet() -> str:\n    return 'hello'\n", encoding="utf-8")
    (repo / "pyproject.toml").write_text(
        '[project]\nname = "unlocked-only"\nversion = "0.1.0"\ndependencies = ["requests"]\n',
        encoding="utf-8",
    )
    (repo / "requirements.txt").write_text("requests>=2.31\n", encoding="utf-8")
    deps_cache = tmp_path / "deps-cache"
    font_cache = tmp_path / "font-cache"
    out_dossier = tmp_path / "dist" / "unlocked-dossier.html"
    out_deps = tmp_path / "dist" / "unlocked-deps.html"

    # Dossier extraction and static build succeed with zero network calls and an honest warning
    opts = DepsOptions(offline=False, cache_dir=deps_cache)
    dossier = extract_dossier(
        repo,
        content_mode="none",
        include_deps=True,
        deps_options=opts,
    )
    ext = build_deps.validate_deps_payload(dossier["externalDeps"], source="externalDeps")
    assert ext["lockfiles"] == []
    assert ext["nodes"] == {}
    assert ext["metrics"]["enrichmentStats"]["httpRequests"] == 0
    assert any(
        "unlocked manifest(s)" in w and "pyproject.toml" in w and "requirements.txt" in w
        for w in ext.get("warnings", [])
    )

    built_dossier = build_dossier_html(
        repo,
        out_dossier,
        content_mode="none",
        include_deps=True,
        deps_options=opts,
        fontset="system",
        font_cache=font_cache,
    )
    assert built_dossier["externalDeps"]["lockfiles"] == []
    dossier_html = out_dossier.read_text(encoding="utf-8")
    assert 'id="band-supply-chain"' in dossier_html
    assert "unlocked manifest(s)" in dossier_html

    # Standalone deps HTML build also falls back cleanly
    built_deps = build_deps.build_deps_html(
        repo,
        out_deps,
        options=opts,
        fontset="system",
        font_cache=font_cache,
    )
    assert built_deps["lockfiles"] == []
    deps_html = out_deps.read_text(encoding="utf-8")
    assert "unlocked manifest(s)" in deps_html


def test_dossier_deps_cli_rejects_offline_or_cache_dir_without_deps(tmp_path: Path) -> None:
    repo = tmp_path / "flag-check"
    repo.mkdir()
    _write_polyglot_repo(repo)
    cache_dir = tmp_path / "deps-cache"
    out_json = tmp_path / "out" / "dossier.json"
    out_html = tmp_path / "out" / "dossier.html"

    bad_cli_cases = (
        ["build", str(repo), "--out", str(out_html), "--deps-offline"],
        ["build", str(repo), "--out", str(out_html), "--deps-cache-dir", str(cache_dir)],
        ["build", str(repo), "--out", str(out_html), "--no-deps", "--deps-offline"],
        ["extract", str(repo), "--out", str(out_json), "--deps-offline"],
        ["extract", str(repo), "--out", str(out_json), "--deps-cache-dir", str(cache_dir)],
        [
            "extract",
            str(repo),
            "--out",
            str(out_json),
            "--no-deps",
            "--deps-cache-dir",
            str(cache_dir),
        ],
        ["serve", str(repo), "--port", "0", "--no-open", "--deps-offline"],
        ["serve", str(repo), "--port", "0", "--no-open", "--deps-cache-dir", str(cache_dir)],
        ["serve", str(repo), "--port", "0", "--no-open", "--no-deps", "--deps-offline"],
    )
    for argv in bad_cli_cases:
        err = io.StringIO()
        with contextlib.redirect_stderr(err), pytest.raises(SystemExit) as exc:
            cli.main(argv)
        assert exc.value.code == 2, f"Expected exit 2 for {argv!r}"
        assert "--deps-offline and --deps-cache-dir require --deps" in err.getvalue()

    for argv in (
        [str(repo), "--out", str(out_html), "--deps-offline"],
        [str(repo), "--out", str(out_html), "--deps-cache-dir", str(cache_dir)],
        [str(repo), "--out", str(out_html), "--no-deps", "--deps-offline"],
    ):
        err = io.StringIO()
        with contextlib.redirect_stderr(err), pytest.raises(SystemExit) as exc:
            build_dossier_main(argv)
        assert exc.value.code == 2, f"Expected exit 2 for build_dossier.main({argv!r})"
        assert "--deps-offline and --deps-cache-dir require --deps" in err.getvalue()

    for argv in (
        [str(repo), "--out", str(out_json), "--deps-offline"],
        [str(repo), "--out", str(out_json), "--deps-cache-dir", str(cache_dir)],
        [str(repo), "--out", str(out_json), "--no-deps", "--deps-cache-dir", str(cache_dir)],
    ):
        err = io.StringIO()
        with contextlib.redirect_stderr(err), pytest.raises(SystemExit) as exc:
            extract_dossier_main(argv)
        assert exc.value.code == 2, f"Expected exit 2 for extract_dossier.main({argv!r})"
        assert "--deps-offline and --deps-cache-dir require --deps" in err.getvalue()


def test_dossier_deps_cli_enforces_zero_subprocess_defaults(tmp_path: Path) -> None:
    default_opts = DepsOptions()
    assert default_opts.use_cargo_metadata is False
    assert default_opts.use_local_git is False

    repo = tmp_path / "zero-subproc"
    repo.mkdir()
    _write_polyglot_repo(repo)
    cache_dir = tmp_path / "deps-cache"
    font_cache = tmp_path / "font-cache"

    real_extract = deps.extract_deps
    captured: list[tuple[str, DepsOptions]] = []

    def _spy_extract(
        repo_root: Path,
        *,
        options: DepsOptions | None = None,
        **kwargs: Any,
    ) -> deps.DepsGraph:
        eff = options if options is not None else DepsOptions()
        captured.append((current_label[0], eff))
        # Keep mocked calls strictly offline so test never touches the network
        return real_extract(repo_root, options=replace(eff, offline=True), **kwargs)

    current_label = [""]
    with (
        mock.patch.object(deps, "extract_deps", side_effect=_spy_extract),
        mock.patch.object(serve.VizzServer, "serve_forever", side_effect=KeyboardInterrupt),
        mock.patch.object(serve.webbrowser, "open"),
        contextlib.redirect_stdout(io.StringIO()),
    ):
        current_label[0] = "cli-extract-offline"
        assert (
            cli.main(
                [
                    "extract",
                    str(repo),
                    "--out",
                    str(tmp_path / "e1.json"),
                    "--content-mode",
                    "none",
                    "--deps",
                    "--deps-offline",
                    "--deps-cache-dir",
                    str(cache_dir),
                ]
            )
            == 0
        )

        current_label[0] = "cli-extract-online"
        assert (
            cli.main(
                [
                    "extract",
                    str(repo),
                    "--out",
                    str(tmp_path / "e2.json"),
                    "--content-mode",
                    "none",
                    "--deps",
                ]
            )
            == 0
        )

        current_label[0] = "cli-build-offline"
        assert (
            cli.main(
                [
                    "build",
                    str(repo),
                    "--out",
                    str(tmp_path / "b1.html"),
                    "--content-mode",
                    "none",
                    "--deps",
                    "--deps-offline",
                    "--deps-cache-dir",
                    str(cache_dir),
                    "--fontset",
                    "system",
                    "--font-cache",
                    str(font_cache),
                ]
            )
            == 0
        )

        current_label[0] = "cli-serve-offline"
        assert (
            cli.main(
                [
                    "serve",
                    str(repo),
                    "--port",
                    "0",
                    "--no-open",
                    "--deps",
                    "--deps-offline",
                    "--deps-cache-dir",
                    str(cache_dir),
                    "--fontset",
                    "system",
                    "--font-cache",
                    str(font_cache),
                ]
            )
            == 0
        )

        current_label[0] = "build_dossier-main"
        assert (
            build_dossier_main(
                [
                    str(repo),
                    "--out",
                    str(tmp_path / "b2.html"),
                    "--content-mode",
                    "none",
                    "--deps",
                    "--deps-offline",
                    "--deps-cache-dir",
                    str(cache_dir),
                    "--fontset",
                    "system",
                    "--font-cache",
                    str(font_cache),
                ]
            )
            == 0
        )

        current_label[0] = "extract_dossier-main"
        assert (
            extract_dossier_main(
                [
                    str(repo),
                    "--out",
                    str(tmp_path / "e3.json"),
                    "--content-mode",
                    "none",
                    "--deps",
                    "--deps-offline",
                    "--deps-cache-dir",
                    str(cache_dir),
                ]
            )
            == 0
        )

    assert len(captured) == 6
    for label, opt in captured:
        assert opt.use_cargo_metadata is False, f"{label} enabled use_cargo_metadata"
        assert opt.use_local_git is False, f"{label} enabled use_local_git"
