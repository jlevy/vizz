"""Tests for vizz.fonts (Fontset/v1 catalog, downloader, cache, CSS compiler, and CLI)."""

from __future__ import annotations

import base64
import dataclasses
import errno
import hashlib
import http.server
import json
import os
import threading
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast

import pytest

from vizz import cli, fonts, html_assets
from vizz.fonts import cache as fonts_cache

FAKE_WOFF2_A = b"wOF2\x00\x01\x00\x00fake-public-sans-normal"
FAKE_WOFF2_B = b"wOF2\x00\x01\x00\x00fake-arimo-numerals"
FAKE_WOFF2_C = b"wOF2\x00\x01\x00\x00fake-gelasio-serif"
FAKE_WOFF2_D = b"wOF2\x00\x01\x00\x00fake-google-sans-code"


class _LoopbackFontServer:
    """Minimal local HTTP server for testing allowlisted downloads and redirect guards."""

    def __init__(self, routes: dict[str, tuple[int, dict[str, str], bytes]]) -> None:
        self.routes = routes
        self.seen_user_agents: list[str] = []
        outer = self

        class _Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                outer.seen_user_agents.append(self.headers.get("User-Agent", ""))
                entry = outer.routes.get(self.path)
                if entry is None:
                    self.send_response(404)
                    self.end_headers()
                    return
                status, headers, body = entry
                self.send_response(status)
                for k, v in headers.items():
                    self.send_header(k, v)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, format: str, *args: object) -> None:
                return

        self._server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
        self.port = self._server.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}"
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)

    def __enter__(self) -> _LoopbackFontServer:
        self._thread.start()
        return self

    def __exit__(self, *_args: object) -> None:
        self._server.shutdown()
        self._server.server_close()
        self._thread.join(timeout=5)


def test_builtin_catalog_valid_and_matches_catalog_meta() -> None:
    meta_path = fonts.FONTSET_DATA_DIR / "catalog_meta.json"
    meta = cast(dict[str, Any], json.loads(meta_path.read_text(encoding="utf-8")))
    assert meta["contract"] == fonts.FONTSET_CONTRACT_ID
    assert meta["default_fontset_id"] == "public"
    assert tuple(meta["builtin_order"]) == fonts.BUILTIN_FONTSET_IDS

    files_meta = cast(dict[str, dict[str, str]], meta["files"])
    for fid in fonts.BUILTIN_FONTSET_IDS:
        raw = fonts.load_builtin_fontset_text(fid)
        fs = fonts.load_builtin_fontset(fid)
        assert fs.id == fid
        info = files_meta[f"{fid}.fontset.json"]
        assert hashlib.sha256(raw.encode("utf-8")).hexdigest() == info["sha256"]
        assert fs.sources_digest() == info["sources_digest"]

    # Exact parity with MetaBrowser's canonical FontsetSpec.sources_digest() on `public`.
    public = fonts.load_builtin_fontset("public")
    assert (
        public.sources_digest()
        == "79e383aabd75e8cad76d4937257cd3449a9fe6c5d0b3e644d2fc60d40151e324"
    )
    assert public.roles.sans.family == "Public Sans"
    assert public.roles.sans.overrides[0].family == "Arimo"
    assert public.roles.sans.overrides[0].size_adjust == "105.1%"
    assert public.roles.serif.family == "Gelasio"
    assert public.roles.mono.family == "Google Sans Code"
    assert public.weights.sans_medium == 550
    assert public.weights.prose_bold == 610
    assert public.weights.mono_bold == 580


def test_schema_rejects_unsafe_urls_css_injection_and_bad_delivery() -> None:
    base = fonts.load_builtin_fontset("system").to_dict()

    bad_family = json.loads(json.dumps(base))
    bad_family["roles"]["sans"]["family"] = "Evil; } body { background: red"
    with pytest.raises(ValueError, match=r"unsupported CSS characters|CSS syntax"):
        fonts.parse_fontset_dict(bad_family)

    bad_host = json.loads(json.dumps(base))
    bad_host["delivery"] = "cached"
    bad_host["roles"]["sans"]["google_css"] = "https://evil.example.com/css2?family=Foo"
    with pytest.raises(ValueError, match=r"fonts\.googleapis\.com"):
        fonts.parse_fontset_dict(bad_host)

    http_downgrade = json.loads(json.dumps(base))
    http_downgrade["delivery"] = "cached"
    http_downgrade["roles"]["sans"]["google_css"] = "http://fonts.googleapis.com/css2?family=Foo"
    with pytest.raises(ValueError, match=r"fonts\.googleapis\.com"):
        fonts.parse_fontset_dict(http_downgrade)

    system_with_remote = json.loads(json.dumps(base))
    system_with_remote["roles"]["sans"]["faces"] = [
        {"url": "https://cdn.jsdelivr.net/font.woff2", "weight": "400"}
    ]
    with pytest.raises(ValueError, match="delivery='system'"):
        fonts.parse_fontset_dict(system_with_remote)

    bad_extra = json.loads(json.dumps(base))
    bad_extra["unknown_key"] = 123
    with pytest.raises(ValueError, match="unexpected field"):
        fonts.parse_fontset_dict(bad_extra)


def test_parse_google_fonts_css_filters_subsets_and_validates_descriptors() -> None:
    css = """
    /* cyrillic */
    @font-face {
      font-family: 'Public Sans';
      font-style: normal;
      font-weight: 300 800;
      src: url(https://fonts.gstatic.com/s/publicsans/cyrillic.woff2) format('woff2');
      unicode-range: U+0301, U+0400-045F;
    }
    /* latin */
    @font-face {
      font-family: 'Public Sans';
      font-style: normal;
      font-weight: 300 800;
      font-stretch: 100%;
      src: url(https://fonts.gstatic.com/s/publicsans/latin.woff2) format('woff2');
      unicode-range: U+0000-00FF, U+FEFF;
    }
    """
    faces = fonts.parse_google_fonts_css(
        css, base_url="https://fonts.googleapis.com/css2?family=Public+Sans", subsets=("latin",)
    )
    assert len(faces) == 1
    assert faces[0].subset == "latin"
    assert faces[0].url.endswith("latin.woff2")
    assert faces[0].weight == "300 800"
    assert faces[0].stretch == "100%"
    assert faces[0].unicode_range == "U+0000-00FF, U+FEFF"

    with pytest.raises(fonts.FontDownloadError, match="invalid font-weight range"):
        fonts.parse_google_fonts_css(
            "/* latin */ @font-face { font-weight: 800 300; src: url(a.woff2) format('woff2'); }",
            base_url="https://fonts.googleapis.com/css2",
        )


def test_loopback_pull_cache_compile_and_remove(tmp_path: Path) -> None:
    css_sans = (
        b"/* latin */\n"
        b"@font-face { font-style: normal; font-weight: 300 800; "
        b"src: url(/fonts/sans.woff2) format('woff2'); unicode-range: U+0000-00FF; }\n"
    )
    css_ov = (
        b"/* latin */\n"
        b"@font-face { font-style: normal; font-weight: 400 700; "
        b"src: url(/fonts/arimo.woff2) format('woff2'); unicode-range: U+0000-00FF; }\n"
    )
    css_serif = (
        b"/* latin */\n"
        b"@font-face { font-style: normal; font-weight: 400 700; "
        b"src: url(/fonts/serif.woff2) format('woff2'); unicode-range: U+0000-00FF; }\n"
    )
    css_mono = (
        b"/* latin */\n"
        b"@font-face { font-style: normal; font-weight: 300 800; "
        b"src: url(/fonts/mono.woff2) format('woff2'); unicode-range: U+0000-00FF; }\n"
    )

    routes = {
        "/css/sans": (200, {"Content-Type": "text/css"}, css_sans),
        "/css/arimo": (200, {"Content-Type": "text/css"}, css_ov),
        "/css/serif": (200, {"Content-Type": "text/css"}, css_serif),
        "/css/mono": (200, {"Content-Type": "text/css"}, css_mono),
        "/fonts/sans.woff2": (200, {"Content-Type": "font/woff2"}, FAKE_WOFF2_A),
        "/fonts/arimo.woff2": (200, {"Content-Type": "font/woff2"}, FAKE_WOFF2_B),
        "/fonts/serif.woff2": (200, {"Content-Type": "font/woff2"}, FAKE_WOFF2_C),
        "/fonts/mono.woff2": (200, {"Content-Type": "font/woff2"}, FAKE_WOFF2_D),
        "/redirect-evil": (302, {"Location": "https://evil.example.com/a.woff2"}, b""),
        "/bad-magic.woff2": (200, {"Content-Type": "font/woff2"}, b"NOT_WOFF2_BYTES"),
    }

    with _LoopbackFontServer(routes) as srv:
        raw = {
            "softschema": {"contract": fonts.FONTSET_CONTRACT_ID},
            "id": "demo-public",
            "label": "Demo Public",
            "description": "Loopback test fontset.",
            "delivery": "cached",
            "roles": {
                "sans": {
                    "family": "Public Sans",
                    "fallback": "system-ui, sans-serif",
                    "variable_weight": True,
                    "google_css": f"{srv.base_url}/css/sans",
                    "subsets": ["latin"],
                    "overrides": [
                        {
                            "family": "Arimo",
                            "unicode_range": "U+0030-0039",
                            "size_adjust": "105.1%",
                            "google_css": f"{srv.base_url}/css/arimo",
                            "subsets": ["latin"],
                        }
                    ],
                },
                "serif": {
                    "family": "Gelasio",
                    "fallback": "Georgia, serif",
                    "variable_weight": True,
                    "size_adjust": "103.4%",
                    "google_css": f"{srv.base_url}/css/serif",
                    "subsets": ["latin"],
                },
                "mono": {
                    "family": "Google Sans Code",
                    "fallback": "ui-monospace, monospace",
                    "variable_weight": True,
                    "size_adjust": "98.8%",
                    "feature_settings": '"ss01" 1',
                    "google_css": f"{srv.base_url}/css/mono",
                    "subsets": ["latin"],
                },
            },
            "metrics": {
                "sans_ex_height": 0.517,
                "sans_char_advance": 0.477,
                "serif_char_advance": 0.474,
            },
            "sizes": {"label_caps_scale": 0.91, "prose_line_height": 1.58},
            "weights": {
                "sans_light": 350,
                "sans_regular": 400,
                "sans_medium": 550,
                "sans_bold": 700,
                "prose_regular": 400,
                "prose_headings": 400,
                "prose_bold": 610,
                "mono_regular": 400,
                "mono_bold": 580,
            },
        }
        fs = fonts.parse_fontset_dict(raw, allow_loopback=True)
        cache_dir = tmp_path / "vizz-cache"

        # Initial pull downloads all 4 faces atomically.
        res1 = fonts.pull_fontset(fs, cache_dir=cache_dir, allow_loopback=True)
        assert res1.status == "cached"
        assert res1.face_count == 4
        assert res1.downloaded_bytes == (
            len(FAKE_WOFF2_A) + len(FAKE_WOFF2_B) + len(FAKE_WOFF2_C) + len(FAKE_WOFF2_D)
        )
        assert res1.manifest_path is not None and res1.manifest_path.is_file()
        assert res1.installed_path is not None and res1.installed_path.is_file()
        assert any("Chrome/" in ua for ua in srv.seen_user_agents)

        # Second pull is idempotent (0 bytes downloaded, no network hit).
        calls_before = len(srv.seen_user_agents)
        res2 = fonts.pull_fontset(fs, cache_dir=cache_dir, allow_loopback=True)
        assert res2.downloaded_bytes == 0
        assert res2.face_count == 4
        assert len(srv.seen_user_agents) == calls_before

        # Compile standalone data-URI CSS and verify override ordering + tokens.
        entry = fonts.resolve_fontset("demo-public", cache_dir=cache_dir, allow_loopback=True)
        assert entry.status == "cached"
        assert entry.cache_source == "explicit"
        inline_css = fonts.compile_entry_css(entry, embed_data_uris=True)
        assert 'font-family: "Arimo (vizz embedded, sans override)";' in inline_css
        assert 'font-family: "Public Sans (vizz embedded)";' in inline_css
        assert (
            '--font-sans: "Arimo (vizz embedded, sans override)", '
            '"Public Sans (vizz embedded)", system-ui, sans-serif;'
        ) in inline_css
        assert "size-adjust: 105.1%;" in inline_css
        assert "unicode-range: U+0030-0039;" in inline_css
        assert 'font-feature-settings: "ss01" 1;' in inline_css
        assert "--weight-medium: 550;" in inline_css
        assert "--mb-prose-bold-weight: 610;" in inline_css
        assert "--mb-mono-bold-weight: 580;" in inline_css
        assert "--label-caps-scale: 0.91;" in inline_css
        assert (
            f"data:font/woff2;base64,{base64.b64encode(FAKE_WOFF2_A).decode('ascii')}" in inline_css
        )
        assert 'format("woff2")' in inline_css
        assert "woff2-variations" not in inline_css

        # Compile live-server HTTP CSS and verify blob URL + selector scoping.
        http_css = fonts.compile_entry_css(entry, embed_data_uris=False)
        sha_a = hashlib.sha256(FAKE_WOFF2_A).hexdigest()
        assert f'src: url("/api/fonts/blobs/{sha_a}.woff2") format("woff2");' in http_css
        assert 'html[data-app-font="demo-public"] {' in http_css
        assert "--font-serif:" in http_css

        # Off-allowlist redirect is rejected.
        bad_redir = json.loads(json.dumps(raw))
        bad_redir["id"] = "bad-redir"
        bad_redir["roles"]["sans"].pop("google_css")
        bad_redir["roles"]["sans"].pop("overrides")
        bad_redir["roles"]["sans"]["faces"] = [{"url": f"{srv.base_url}/redirect-evil"}]
        fs_redir = fonts.parse_fontset_dict(bad_redir, allow_loopback=True)
        with pytest.raises(fonts.FontDownloadError, match="not an allowlisted font URL"):
            fonts.pull_fontset(fs_redir, cache_dir=cache_dir, allow_loopback=True)

        # Non-wOF2 binary magic is rejected.
        bad_magic = json.loads(json.dumps(raw))
        bad_magic["id"] = "bad-magic"
        bad_magic["roles"]["sans"].pop("google_css")
        bad_magic["roles"]["sans"].pop("overrides")
        bad_magic["roles"]["sans"]["faces"] = [{"url": f"{srv.base_url}/bad-magic.woff2"}]
        fs_magic = fonts.parse_fontset_dict(bad_magic, allow_loopback=True)
        with pytest.raises(fonts.FontDownloadError, match="not a valid WOFF2 binary"):
            fonts.pull_fontset(fs_magic, cache_dir=cache_dir, allow_loopback=True)

        # Removing the fontset deletes its manifest, installed JSON, and sweeps all 4 blobs.
        rem = fonts.remove_fontset("demo-public", cache_dir=cache_dir)
        assert rem.removed_manifest is True
        assert rem.removed_installed is True
        assert len(rem.swept_blobs) == 4
        assert list((cache_dir / "blobs").glob("*.woff2")) == []


def test_read_only_metabrowser_yaml_manifest_reuse(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Verify vizz reads MetaBrowser's PyYAML manifests/<id>.yml (including wrapped lines) read-only."""
    public = fonts.load_builtin_fontset("public")
    vizz_cache = tmp_path / "vizz-fonts"
    mb_root = tmp_path / "metabrowser-cache"
    mb_fonts = mb_root / "fonts"
    (mb_fonts / "blobs").mkdir(parents=True)
    (mb_fonts / "manifests").mkdir(parents=True)

    sha_sans = hashlib.sha256(FAKE_WOFF2_A).hexdigest()
    sha_ov = hashlib.sha256(FAKE_WOFF2_B).hexdigest()
    (mb_fonts / "blobs" / f"{sha_sans}.woff2").write_bytes(FAKE_WOFF2_A)
    (mb_fonts / "blobs" / f"{sha_ov}.woff2").write_bytes(FAKE_WOFF2_B)

    # Exact PyYAML folded-line layout emitted by MetaBrowser.
    yml = (
        "schema_version: 1\n"
        "fontset_id: public\n"
        f"sources_digest: {public.sources_digest()}\n"
        "pulled_at: '2026-12-29T22:28:02Z'\n"
        "faces:\n"
        "- role: sans\n"
        "  weight: 300 800\n"
        "  style: normal\n"
        "  unicode_range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC,\n"
        "    U+2000-206F, U+FEFF, U+FFFD\n"
        f"  sha256: {sha_sans}\n"
        f"  size_bytes: {len(FAKE_WOFF2_A)}\n"
        "  source_url: https://fonts.gstatic.com/s/publicsans/v21/test.woff2\n"
        "- role: sans\n"
        "  override_index: 0\n"
        "  weight: 400 700\n"
        "  style: normal\n"
        "  unicode_range: U+0030-0039\n"
        f"  sha256: {sha_ov}\n"
        f"  size_bytes: {len(FAKE_WOFF2_B)}\n"
        "  source_url: https://fonts.gstatic.com/s/arimo/v36/test.woff2\n"
    )
    (mb_fonts / "manifests" / "public.yml").write_text(yml, encoding="utf-8")

    monkeypatch.setenv("VIZZ_FONT_CACHE", str(vizz_cache))
    monkeypatch.setenv("METABROWSER_CACHE_DIR", str(mb_root))

    entry = fonts.resolve_fontset("public")
    assert entry.status == "cached"
    assert entry.cache_source == "metabrowser"
    assert entry.cache_dir == mb_fonts
    assert entry.manifest is not None
    assert len(entry.manifest.faces) == 2
    assert entry.manifest.faces[0].unicode_range == (
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+2000-206F, U+FEFF, U+FFFD"
    )
    assert entry.manifest.faces[1].override_index == 0

    css = fonts.compile_entry_css(entry, embed_data_uris=True)
    assert '"Arimo (vizz embedded, sans override)"' in css
    assert '"Public Sans (vizz embedded)"' in css
    # Vizz never created or mutated anything inside vizz_cache on read-only resolution.
    assert not vizz_cache.exists()


def test_uncached_fontset_emits_calibrated_system_fallback_css(tmp_path: Path) -> None:
    empty_cache = tmp_path / "empty-cache"
    entry = fonts.resolve_fontset("public", cache_dir=empty_cache)
    assert entry.status == "not_cached"
    assert entry.manifest is None
    css = fonts.compile_entry_css(entry, embed_data_uris=True)
    assert "@font-face" not in css
    # Fallback uses system optical metrics (0.526) instead of Public Sans (0.517) when uncached.
    assert "--font-sans-ex-height: 0.526;" in css
    assert "--weight-normal: 400;" in css


def test_symlink_blob_is_rejected_on_read(tmp_path: Path) -> None:
    cache_dir = tmp_path / "cache"
    (cache_dir / "blobs").mkdir(parents=True)
    outside = tmp_path / "outside.woff2"
    outside.write_bytes(FAKE_WOFF2_A)
    sha = hashlib.sha256(FAKE_WOFF2_A).hexdigest()
    os.symlink(outside, cache_dir / "blobs" / f"{sha}.woff2")
    with pytest.raises(OSError):
        fonts.read_blob_bytes(cache_dir, sha)


def test_cli_fonts_list_show_and_remove(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    cache_dir = tmp_path / "cli-cache"
    rc = cli.main(["fonts", "list", "--json", "--font-cache", str(cache_dir)])
    assert rc == 0
    data = json.loads(capsys.readouterr().out)
    assert data["default"] == "public"
    ids = [item["id"] for item in data["fontsets"]]
    assert ids == list(fonts.BUILTIN_FONTSET_IDS)

    rc2 = cli.main(["fonts", "show", "public", "--json", "--font-cache", str(cache_dir)])
    assert rc2 == 0
    shown = json.loads(capsys.readouterr().out)
    assert shown["id"] == "public"
    assert "Arimo 105.1%" in shown["roleSummary"]["sans"]

    rc3 = cli.main(["fonts", "remove", "public", "--font-cache", str(cache_dir)])
    assert rc3 == 0
    assert "already uncached: public" in capsys.readouterr().out


def test_resolve_embedded_font_css_defaults_to_public_and_supports_system_and_legacy(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    empty_cache = tmp_path / "empty-cache"
    monkeypatch.setenv("VIZZ_FONT_CACHE", str(empty_cache))
    monkeypatch.setenv("METABROWSER_CACHE_DIR", str(tmp_path / "no-mb"))

    # Default uncached `public` falls back cleanly with zero network and system metrics.
    css_uncached, note_uncached = html_assets.resolve_embedded_font_css(font_cache=empty_cache)
    assert "public" in note_uncached
    assert "--font-sans-ex-height: 0.526;" in css_uncached

    # Explicit `system` produces zero @font-face and system stacks.
    css_sys, note_sys = html_assets.resolve_embedded_font_css(
        fontset="system", font_cache=empty_cache
    )
    assert "system" in note_sys
    assert "@font-face" not in css_sys

    # Cached `public` embeds inline base64 WOFF2 faces with Arimo numeral override.
    public = fonts.load_builtin_fontset("public")
    (empty_cache / "blobs").mkdir(parents=True)
    (empty_cache / "manifests").mkdir(parents=True)
    sha_a = hashlib.sha256(FAKE_WOFF2_A).hexdigest()
    sha_b = hashlib.sha256(FAKE_WOFF2_B).hexdigest()
    (empty_cache / "blobs" / f"{sha_a}.woff2").write_bytes(FAKE_WOFF2_A)
    (empty_cache / "blobs" / f"{sha_b}.woff2").write_bytes(FAKE_WOFF2_B)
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
                sha256=sha_a,
                size_bytes=len(FAKE_WOFF2_A),
                source_url="https://fonts.gstatic.com/s/publicsans/a.woff2",
            ),
            fonts.ResolvedFontFace(
                role="sans",
                override_index=0,
                weight="400 700",
                style="normal",
                unicode_range="U+0030-0039",
                sha256=sha_b,
                size_bytes=len(FAKE_WOFF2_B),
                source_url="https://fonts.gstatic.com/s/arimo/b.woff2",
            ),
        ),
    )
    (empty_cache / "manifests" / "public.json").write_text(
        json.dumps(manifest.to_dict()), encoding="utf-8"
    )
    css_cached, note_cached = html_assets.resolve_embedded_font_css(font_cache=empty_cache)
    assert "2 embedded faces" in note_cached
    assert '"Arimo (vizz embedded, sans override)"' in css_cached
    assert '"Public Sans (vizz embedded)"' in css_cached
    assert "--weight-medium: 550;" in css_cached


def test_compile_fontset_css_emits_metabrowser_heading_ramp() -> None:
    """Verify compiled fontset CSS emits MetaBrowser + KPress H1-H6 heading weights and styles."""
    public = fonts.load_builtin_fontset("public")
    css = fonts.compile_fontset_css(public, None)
    assert ":where(.md-reader, .readme-body) h1 {" in css
    assert "font-weight: var(--mb-prose-heading-weight);" in css
    assert ":where(.md-reader, .readme-body) h2 {" in css
    assert "font-style: italic;" in css
    assert ":where(.md-reader, .readme-body) h3 {" in css
    assert "font-weight: var(--weight-medium);" in css
    assert ":where(.md-reader, .readme-body) h5 {" in css
    assert "font-weight: var(--mb-prose-bold-weight);" in css
    assert ":where(.md-reader, .readme-body) :is(strong, b) {" in css

    # KPress / System omit per-level headings dict -> still binds prose_headings cleanly.
    kpress = fonts.load_builtin_fontset("kpress")
    kpress_css = fonts.compile_fontset_css(kpress, None)
    assert ":where(.md-reader, .readme-body) :is(h1, h2, h6) {" in kpress_css
    assert "font-weight: var(--mb-prose-heading-weight);" in kpress_css


def _dummy_manifest(
    fontset_id: str,
    roles: tuple[fonts.FontRoleName, ...] = ("sans", "serif", "mono"),
) -> fonts.FontsetManifest:
    faces = tuple(
        fonts.ResolvedFontFace(
            role=role,
            weight="400",
            style="normal",
            sha256=hashlib.sha256(f"{fontset_id}:{role}".encode()).hexdigest(),
            size_bytes=1234,
            source_url=f"https://fonts.gstatic.com/{fontset_id}-{role}.woff2",
        )
        for role in roles
    )
    return fonts.FontsetManifest(
        fontset_id=fontset_id,
        sources_digest=hashlib.sha256(fontset_id.encode()).hexdigest(),
        pulled_at="2026-12-30T00:00:00Z",
        faces=faces,
    )


def test_css_validators_reject_control_chars_html_breakout_and_unsafe_inputs() -> None:
    public = fonts.load_builtin_fontset("public")
    manifest = _dummy_manifest("public", ("sans",))

    for bad_url in (
        "",
        "/fonts/a\x0cb.woff2",
        "/fonts/a\x00b.woff2",
        "/fonts/a\x7fb.woff2",
        "/fonts/</style><script>alert(1)</script>",
        "javascript:alert(1)",
        "data:text/html;base64,PHNjcmlwdD4=",
        "data:font/woff2;base64,not valid!",
        "//evil.example/font.woff2",
        "/fonts/with space.woff2",
        'x") ; } body {',
    ):
        with pytest.raises(ValueError, match="unsafe CSS URL"):
            fonts.compile_fontset_css(public, manifest, face_src_fn=lambda _f, u=bad_url: u)

    for bad_base in (
        "//evil.example",
        "///evil",
        "https://a.example/ </style>",
        "javascript:alert(1)",
        "/a\x0cb",
        '/a"b',
        "/a\\b",
    ):
        with pytest.raises(ValueError, match="unsafe CSS URL"):
            fonts.compile_fontset_css(public, manifest, base_url=bad_base)

    for bad_sel in (
        "",
        "   ",
        ":root\x0c",
        ":root</style><script>",
        r"html\7b color:red\7d",
        "@import",
        'html[data-app-font="unclosed]',
        "html]a[",
        ":root { color: red }",
        ":root; body",
        ":root /* comment */",
    ):
        with pytest.raises(ValueError, match="root_selector"):
            fonts.compile_fontset_css(public, None, root_selector=bad_sel)

    for bad_tag in ("tag\x0c", "tag</style>", "bad(tag)", 'bad"tag'):
        with pytest.raises(ValueError, match="family_tag"):
            fonts.compile_fontset_css(public, None, family_tag=bad_tag)

    with pytest.raises(ValueError, match="font_display"):
        fonts.compile_fontset_css(public, None, font_display="bogus")

    # Empty family_tag is valid and emits bare family names without empty parens.
    bare_css = fonts.compile_fontset_css(public, manifest, family_tag="")
    assert 'font-family: "Public Sans";' in bare_css
    assert "()" not in bare_css

    # Trailing-slash normalization on base_url never produces scheme-relative "//api/...".
    slash_css = fonts.compile_fontset_css(public, manifest, base_url="/")
    assert 'src: url("/api/fonts/blobs/' in slash_css
    assert "//api/fonts/blobs/" not in slash_css

    origin_css = fonts.compile_fontset_css(public, manifest, base_url="https://cdn.example.com/")
    assert 'src: url("https://cdn.example.com/api/fonts/blobs/' in origin_css
    assert "cdn.example.com//api" not in origin_css

    subpath_css = fonts.compile_fontset_css(public, manifest, base_url="/sub/")
    assert 'src: url("/sub/api/fonts/blobs/' in subpath_css

    # Malicious fontset.label cannot break out of CSS comment or inline <style>.
    evil_label = dataclasses.replace(
        public, label='*/ </style><script>alert(1)</script> @import url("https://evil.example"); /*'
    )
    safe_css = fonts.compile_fontset_css(evil_label, None)
    assert "</style>" not in safe_css
    assert "<script>" not in safe_css
    assert "@import" not in safe_css
    assert "evil.example" not in safe_css

    # Programmatically constructed invalid fontset.id is also rejected.
    evil_id = dataclasses.replace(public, id='bad"</style>')
    with pytest.raises(ValueError, match=r"fontset\.id"):
        fonts.compile_fontset_css(evil_id, None)


def test_css_offline_fallback_gates_cached_serif_and_mono_extras() -> None:
    public = fonts.load_builtin_fontset("public")
    tuned = dataclasses.replace(
        public,
        roles=dataclasses.replace(
            public.roles,
            serif=dataclasses.replace(
                public.roles.serif,
                stretch="95%",
                feature_settings='"onum" 1',
            ),
            mono=dataclasses.replace(
                public.roles.mono,
                stretch="92%",
                feature_settings='"ss01" 1',
            ),
        ),
    )

    # Uncached (offline_fallback=True): cached-face serif extras, mono stretch, and cached
    # mono OpenType features are NOT applied to the system fallback fonts.
    offline_css = fonts.compile_fontset_css(tuned, None)
    assert "font-stretch: 95%;" not in offline_css
    assert 'font-feature-settings: "onum" 1;' not in offline_css
    assert "--font-mono-stretch: 100%;" in offline_css
    assert "--font-mono-stretch: 92%;" not in offline_css
    assert '--font-mono-features: "liga" 0, "calt" 0;' in offline_css
    assert '"ss01" 1' not in offline_css

    # Builtin noto also carries mono feature_settings ("ss01" 1) -> omitted offline.
    noto_offline = fonts.compile_fontset_css(fonts.load_builtin_fontset("noto"), None)
    assert '"ss01" 1' not in noto_offline

    # Cached with manifest (offline_fallback=False): all extras ARE applied.
    cached_css = fonts.compile_fontset_css(tuned, _dummy_manifest("public"))
    assert "font-stretch: 95%;" in cached_css
    assert 'font-feature-settings: "onum" 1;' in cached_css
    assert "--font-mono-stretch: 92%;" in cached_css
    assert '--font-mono-features: "liga" 0, "calt" 0, "ss01" 1;' in cached_css

    # System delivery is not an offline fallback -> configured extras still emit.
    system_fs = fonts.load_builtin_fontset("system")
    tuned_sys = dataclasses.replace(
        system_fs,
        roles=dataclasses.replace(
            system_fs.roles,
            serif=dataclasses.replace(system_fs.roles.serif, stretch="95%"),
            mono=dataclasses.replace(
                system_fs.roles.mono, stretch="92%", feature_settings='"ss01" 1'
            ),
        ),
    )
    sys_css = fonts.compile_fontset_css(tuned_sys, None)
    assert "font-stretch: 95%;" in sys_css
    assert "--font-mono-stretch: 92%;" in sys_css
    assert '"ss01" 1' in sys_css


def test_cachedir_tag_creation_repair_preservation_and_symlink_refusal(tmp_path: Path) -> None:
    cache_dir = tmp_path / "tag-cache"
    tag_path = cache_dir / fonts_cache.CACHEDIR_TAG_FILENAME

    # 1. Creates CACHEDIR.TAG atomically when missing.
    fonts_cache.ensure_cachedir_tag(cache_dir)
    assert tag_path.read_bytes() == fonts_cache.CACHEDIR_TAG_CONTENT

    # 2. Repairs corrupted / mismatched prefix atomically.
    tag_path.write_bytes(b"corrupted-tag")
    fonts_cache.ensure_cachedir_tag(cache_dir)
    assert tag_path.read_bytes() == fonts_cache.CACHEDIR_TAG_CONTENT

    # 3. Preserves valid >64-byte third-party tag with matching signature prefix.
    long_valid_tag = fonts_cache.CACHEDIR_TAG_SIGNATURE + b"\n# " + (b"comment-" * 20) + b"\n"
    assert len(long_valid_tag) > 64
    tag_path.write_bytes(long_valid_tag)
    fonts_cache.ensure_cachedir_tag(cache_dir)
    assert tag_path.read_bytes() == long_valid_tag

    # 4. Refuses symlinked CACHEDIR.TAG without touching symlink target.
    outside = tmp_path / "outside.txt"
    outside.write_bytes(b"do-not-overwrite")
    tag_path.unlink()
    os.symlink(outside, tag_path)
    with pytest.raises(OSError):
        fonts_cache.ensure_cachedir_tag(cache_dir)
    assert outside.read_bytes() == b"do-not-overwrite"

    # 5. pull_fontset ensures CACHEDIR.TAG in its writable cache directory.
    pull_dir = tmp_path / "pull-cache"
    raw = fonts.load_builtin_fontset("system").to_dict()
    raw["id"] = "tag-pull"
    raw["delivery"] = "cached"
    raw["roles"]["sans"]["faces"] = [
        {"url": "https://cdn.jsdelivr.net/font.woff2", "weight": "400"}
    ]
    fs = fonts.parse_fontset_dict(raw)
    res = fonts.pull_fontset(
        fs,
        cache_dir=pull_dir,
        fetch_bytes=lambda _url, _max: FAKE_WOFF2_A,
    )
    assert res.status == "cached"
    assert (pull_dir / fonts_cache.CACHEDIR_TAG_FILENAME).read_bytes() == (
        fonts_cache.CACHEDIR_TAG_CONTENT
    )


def test_env_cache_path_validation(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    for var in ("VIZZ_FONT_CACHE", "METABROWSER_CACHE_DIR", "XDG_CACHE_HOME"):
        monkeypatch.delenv(var, raising=False)

    bad_values = (
        "",
        "   ",
        "/tmp/cache\nevil",
        "/tmp/cache\x1fevil",
        "/tmp/cache\x7fevil",
        "relative/cache",
        "/tmp/../escape",
        "~/../escape",
    )

    with pytest.raises(ValueError, match="VIZZ_FONT_CACHE"):
        fonts_cache._validate_env_cache_path("/tmp/cache\x00evil", "VIZZ_FONT_CACHE")

    for bad in bad_values:
        monkeypatch.setenv("VIZZ_FONT_CACHE", bad)
        with pytest.raises(ValueError, match="VIZZ_FONT_CACHE"):
            fonts.default_vizz_font_cache()
    monkeypatch.delenv("VIZZ_FONT_CACHE")

    for bad in bad_values:
        monkeypatch.setenv("METABROWSER_CACHE_DIR", bad)
        with pytest.raises(ValueError, match="METABROWSER_CACHE_DIR"):
            fonts.default_metabrowser_font_cache()
    monkeypatch.delenv("METABROWSER_CACHE_DIR")

    for bad in bad_values:
        monkeypatch.setenv("XDG_CACHE_HOME", bad)
        with pytest.raises(ValueError, match="XDG_CACHE_HOME"):
            fonts.default_vizz_font_cache()
        with pytest.raises(ValueError, match="XDG_CACHE_HOME"):
            fonts.default_metabrowser_font_cache()

    # Valid absolute and tilde paths are accepted.
    valid_dir = tmp_path / "valid-xdg"
    monkeypatch.setenv("XDG_CACHE_HOME", str(valid_dir))
    assert fonts.default_vizz_font_cache() == valid_dir / "vizz" / "fonts"
    assert fonts.default_metabrowser_font_cache() == valid_dir / "metabrowser" / "fonts"

    monkeypatch.setenv("VIZZ_FONT_CACHE", "~/vizz-fonts-test")
    assert fonts.default_vizz_font_cache() == Path.home() / "vizz-fonts-test"


def test_named_lock_fd_leak_guard_stabilization_and_windows_retry(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cache_dir = tmp_path / "lock-cache"
    cache_dir.mkdir(mode=0o700)

    # 1. FD leak guard when flock raises OSError.
    opened_fds: list[int] = []
    closed_fds: list[int] = []
    real_open = os.open
    real_close = os.close

    def tracking_open(*args: Any, **kwargs: Any) -> int:
        fd = real_open(*args, **kwargs)
        opened_fds.append(fd)
        return fd

    def tracking_close(fd: int) -> None:
        closed_fds.append(fd)
        real_close(fd)

    def failing_flock(_fd: int, _op: int) -> None:
        raise OSError(errno.EIO, "simulated flock failure")

    monkeypatch.setattr(os, "open", tracking_open)
    monkeypatch.setattr(os, "close", tracking_close)
    assert fonts_cache.fcntl is not None
    monkeypatch.setattr(fonts_cache.fcntl, "flock", failing_flock)

    with (
        pytest.raises(OSError, match="simulated flock failure"),
        fonts_cache._named_lock(cache_dir, "leak-test.lock"),
    ):
        pass
    assert opened_fds
    assert sorted(opened_fds) == sorted(closed_fds)

    # Restore normal flock for stabilization tests.
    monkeypatch.undo()

    # 2. Bounded 3-attempt stabilization retries FileNotFoundError and preserves __cause__.
    opened_fds.clear()
    closed_fds.clear()
    monkeypatch.setattr(os, "open", tracking_open)
    monkeypatch.setattr(os, "close", tracking_close)

    attempts = 0
    real_stat_entry = fonts_cache._stat_entry_in_dir_fd

    def flaky_stat_once(dfd: int | None, dir_path: Path, name: str) -> os.stat_result:
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            raise FileNotFoundError(errno.ENOENT, "unlinked concurrently", name)
        return real_stat_entry(dfd, dir_path, name)

    monkeypatch.setattr(fonts_cache, "_stat_entry_in_dir_fd", flaky_stat_once)
    with fonts_cache._named_lock(cache_dir, "retry-ok.lock"):
        pass
    assert attempts == 2
    assert sorted(opened_fds) == sorted(closed_fds)

    # Exhausting 3 FileNotFoundError retries raises OSError chained from FileNotFoundError.
    opened_fds.clear()
    closed_fds.clear()
    exhaust_attempts = 0

    def always_missing(_dfd: int | None, _dir_path: Path, name: str) -> os.stat_result:
        nonlocal exhaust_attempts
        exhaust_attempts += 1
        raise FileNotFoundError(errno.ENOENT, "still missing", name)

    monkeypatch.setattr(fonts_cache, "_stat_entry_in_dir_fd", always_missing)
    with (
        pytest.raises(OSError, match="could not stabilize") as exc_info,
        fonts_cache._named_lock(cache_dir, "retry-exhaust.lock"),
    ):
        pass
    assert exhaust_attempts == 3
    assert isinstance(exc_info.value.__cause__, FileNotFoundError)
    assert sorted(opened_fds) == sorted(closed_fds)

    # Non-FileNotFoundError fails immediately without retrying and without leaking FDs.
    opened_fds.clear()
    closed_fds.clear()
    perm_attempts = 0

    def always_perm(_dfd: int | None, _dir_path: Path, name: str) -> os.stat_result:
        nonlocal perm_attempts
        perm_attempts += 1
        raise PermissionError(errno.EACCES, "denied", name)

    monkeypatch.setattr(fonts_cache, "_stat_entry_in_dir_fd", always_perm)
    with pytest.raises(PermissionError), fonts_cache._named_lock(cache_dir, "perm-fail.lock"):
        pass
    assert perm_attempts == 1
    assert sorted(opened_fds) == sorted(closed_fds)

    # 3. Windows msvcrt.locking retries errno.EDEADLK and unlocks cleanly.
    monkeypatch.undo()
    lock_ops: list[int] = []
    deadlock_once = True

    def fake_locking(_fd: int, mode: int, _nbytes: int) -> None:
        nonlocal deadlock_once
        lock_ops.append(mode)
        if mode == 1 and deadlock_once:
            deadlock_once = False
            raise OSError(errno.EDEADLK, "resource deadlock avoided")

    fake_msvcrt = SimpleNamespace(LK_LOCK=1, LK_UNLCK=0, locking=fake_locking)
    monkeypatch.setattr(fonts_cache, "fcntl", None)
    monkeypatch.setattr(fonts_cache, "msvcrt", fake_msvcrt)
    with fonts_cache._named_lock(cache_dir, "win-lock.lock"):
        pass
    assert lock_ops == [1, 1, 0]


def test_pinned_dir_fd_symlinked_subdirs_hardlinks_fifo_and_nofollow_fallback(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sha = hashlib.sha256(FAKE_WOFF2_A).hexdigest()
    manifest = fonts.FontsetManifest(
        fontset_id="public",
        sources_digest=fonts.load_builtin_fontset("public").sources_digest(),
        pulled_at="2026-12-30T00:00:00Z",
        faces=(
            fonts.ResolvedFontFace(
                role="sans",
                weight="400",
                style="normal",
                sha256=sha,
                size_bytes=len(FAKE_WOFF2_A),
                source_url="https://fonts.gstatic.com/public.woff2",
            ),
        ),
    )

    # 1. Symlinked blobs/ and manifests/ subdirectories are refused cleanly.
    outside_blobs = tmp_path / "outside-blobs"
    outside_blobs.mkdir()
    (outside_blobs / f"{sha}.woff2").write_bytes(FAKE_WOFF2_A)

    outside_manifests = tmp_path / "outside-manifests"
    outside_manifests.mkdir()
    (outside_manifests / "public.json").write_text(json.dumps(manifest.to_dict()), encoding="utf-8")

    sym_cache = tmp_path / "sym-cache"
    sym_cache.mkdir()
    os.symlink(outside_blobs, sym_cache / "blobs")
    os.symlink(outside_manifests, sym_cache / "manifests")

    with pytest.raises(OSError):
        fonts.read_blob_bytes(sym_cache, sha)
    assert fonts_cache.manifest_blobs_present(sym_cache, manifest) is False
    assert fonts_cache._list_regular_names(sym_cache / "blobs") == []
    assert fonts_cache._unlink_regular_non_symlink(sym_cache / "blobs" / f"{sha}.woff2") is False
    assert (outside_blobs / f"{sha}.woff2").is_file()
    assert fonts.read_manifest(sym_cache, "public") is None

    # 2. Hardlinked cache blob is rejected, while read_bounded_file_bytes still allows hardlinked
    #    arbitrary user files.
    hl_cache = tmp_path / "hl-cache"
    (hl_cache / "blobs").mkdir(parents=True)
    blob_file = hl_cache / "blobs" / f"{sha}.woff2"
    blob_file.write_bytes(FAKE_WOFF2_A)
    os.link(blob_file, tmp_path / "blob-hardlink.woff2")
    with pytest.raises(OSError, match="hard links"):
        fonts.read_blob_bytes(hl_cache, sha)
    assert fonts_cache.manifest_blobs_present(hl_cache, manifest) is False

    user_json = tmp_path / "user.fontset.json"
    user_json.write_text(fonts.load_builtin_fontset_text("system"), encoding="utf-8")
    os.link(user_json, tmp_path / "user-hardlink.fontset.json")
    assert fonts.read_bounded_file_bytes(user_json, fonts.FONTSET_MAX_BYTES, nofollow=True)

    # 3. Leaf symlink refusal when os.O_NOFOLLOW is absent (Windows fallback path).
    win_cache = tmp_path / "win-fallback-cache"
    (win_cache / "blobs").mkdir(parents=True)
    (win_cache / "manifests").mkdir(parents=True)
    outside_blob = tmp_path / "outside-leaf.woff2"
    outside_blob.write_bytes(FAKE_WOFF2_A)
    outside_manifest = tmp_path / "outside-leaf.json"
    outside_manifest.write_text(json.dumps(manifest.to_dict()), encoding="utf-8")
    leaf_blob_link = win_cache / "blobs" / f"{sha}.woff2"
    leaf_manifest_link = win_cache / "manifests" / "public.json"
    os.symlink(outside_blob, leaf_blob_link)
    os.symlink(outside_manifest, leaf_manifest_link)

    monkeypatch.delattr(os, "O_NOFOLLOW", raising=False)
    with pytest.raises(OSError, match="symbolic link"):
        fonts.read_bounded_file_bytes(leaf_blob_link, fonts.MAX_FONT_FILE_BYTES, nofollow=True)
    with pytest.raises(OSError, match="symbolic link"):
        fonts.read_blob_bytes(win_cache, sha)
    assert fonts.read_manifest(win_cache, "public") is None
    assert fonts_cache.manifest_blobs_present(win_cache, manifest) is False

    # 4. Atomic replacement retry succeeds when inode changes once on the O_NOFOLLOW fallback path.
    leaf_blob_link.unlink()
    leaf_blob_link.write_bytes(FAKE_WOFF2_A)
    real_fstat = os.fstat
    fstat_calls = 0

    def flaky_fstat(fd: int) -> os.stat_result:
        nonlocal fstat_calls
        st = real_fstat(fd)
        fstat_calls += 1
        if fstat_calls == 1:
            return os.stat_result(
                (
                    st.st_mode,
                    st.st_ino + 999_999,
                    st.st_dev,
                    st.st_nlink,
                    st.st_uid,
                    st.st_gid,
                    st.st_size,
                    int(st.st_atime),
                    int(st.st_mtime),
                    int(st.st_ctime),
                )
            )
        return st

    monkeypatch.setattr(os, "fstat", flaky_fstat)
    assert fonts.read_blob_bytes(win_cache, sha) == FAKE_WOFF2_A
    assert fstat_calls >= 2
    monkeypatch.undo()

    # 5. FIFO (named pipe) fails immediately via O_NONBLOCK without blocking.
    if hasattr(os, "mkfifo"):
        fifo_cache = tmp_path / "fifo-cache"
        (fifo_cache / "blobs").mkdir(parents=True)
        fifo_path = fifo_cache / "blobs" / f"{sha}.woff2"
        os.mkfifo(fifo_path)
        with pytest.raises(OSError, match="regular file"):
            fonts.read_bounded_file_bytes(fifo_path, fonts.MAX_FONT_FILE_BYTES, nofollow=True)
        with pytest.raises(OSError, match="regular file"):
            fonts.read_blob_bytes(fifo_cache, sha)
