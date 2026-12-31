"""Tests for vizz.fonts (Fontset/v1 catalog, downloader, cache, CSS compiler, and CLI)."""

from __future__ import annotations

import base64
import hashlib
import http.server
import json
import os
import threading
from pathlib import Path
from typing import Any, cast

import pytest

from vizz import build_atlas, cli, fonts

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
    css_uncached, note_uncached = build_atlas.resolve_embedded_font_css(font_cache=empty_cache)
    assert "public" in note_uncached
    assert "--font-sans-ex-height: 0.526;" in css_uncached

    # Explicit `system` produces zero @font-face and system stacks.
    css_sys, note_sys = build_atlas.resolve_embedded_font_css(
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
    css_cached, note_cached = build_atlas.resolve_embedded_font_css(font_cache=empty_cache)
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
