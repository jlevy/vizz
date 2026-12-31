"""Tests for shared HTML, CSS, fontset embedding, and JSON-script escaping helpers."""

from __future__ import annotations

import base64
import hashlib
import io
import json
from contextlib import redirect_stderr
from pathlib import Path

import pytest

from vizz import fonts, html_assets
from vizz._assets import web_dir

WEB_DIR = web_dir()
FAKE_WOFF2_A = b"wOF2\x00\x01\x00\x00fake-html-assets-sans"
FAKE_WOFF2_B = b"wOF2\x00\x01\x00\x00fake-html-assets-arimo"


def test_escape_json_script_neutralizes_html_and_line_separators() -> None:
    raw = '{"html":"</script><img src=x>&","ls":"\u2028","ps":"\u2029"}'
    escaped = html_assets.escape_json_script(raw)
    assert "<" not in escaped
    assert ">" not in escaped
    assert "&" not in escaped
    assert "\u2028" not in escaped
    assert "\u2029" not in escaped
    assert "\\u003c/script\\u003e" in escaped
    assert "\\u0026" in escaped
    assert "\\u2028" in escaped
    assert "\\u2029" in escaped
    assert json.loads(escaped) == json.loads(raw)


def test_load_atlas_css_concatenates_layers_and_falls_back_when_styles_absent(
    tmp_path: Path,
) -> None:
    expected = "".join(
        (WEB_DIR / rel).read_text(encoding="utf-8") for rel in html_assets.CSS_LAYERS
    )
    bundled = (WEB_DIR / "atlas.css").read_text(encoding="utf-8")
    assert expected == bundled
    assert html_assets.load_atlas_css(WEB_DIR) == bundled

    # Fallback to concatenated atlas.css when styles/ directory is absent
    fallback_dir = tmp_path / "web"
    fallback_dir.mkdir()
    (fallback_dir / "atlas.css").write_text(":root { --bg: oklch(98% 0 0); }\n", encoding="utf-8")
    assert html_assets.load_atlas_css(fallback_dir) == ":root { --bg: oklch(98% 0 0); }\n"


def _no_find_spec(_name: str) -> None:
    return None


def test_discover_fonts_dir_precedence_and_missing_fallback(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    explicit_dir = tmp_path / "explicit-fonts"
    env_dir = tmp_path / "env-fonts"
    explicit_dir.mkdir()
    env_dir.mkdir()

    monkeypatch.setenv("ATLAS_FONTS_DIR", str(env_dir))
    assert html_assets.discover_fonts_dir(explicit_dir) == explicit_dir
    assert html_assets.discover_fonts_dir(None) == env_dir

    # Nonexistent explicit path falls through to env var
    assert html_assets.discover_fonts_dir(tmp_path / "does-not-exist") == env_dir

    monkeypatch.delenv("ATLAS_FONTS_DIR", raising=False)
    monkeypatch.setattr(html_assets.importlib.util, "find_spec", _no_find_spec)
    assert html_assets.discover_fonts_dir(None) is None
    assert html_assets.discover_fonts_dir(tmp_path / "missing") is None


def test_build_embedded_font_css_handles_empty_missing_and_woff2_files(tmp_path: Path) -> None:
    assert html_assets.build_embedded_font_css(None) == ""
    assert html_assets.build_embedded_font_css(tmp_path / "missing") == ""

    empty_dir = tmp_path / "empty-fonts"
    empty_dir.mkdir()
    assert html_assets.build_embedded_font_css(empty_dir) == ""

    fonts_dir = tmp_path / "kpress-fonts"
    fonts_dir.mkdir()
    (fonts_dir / "source-sans-3-latin-wght-normal.woff2").write_bytes(FAKE_WOFF2_A)
    (fonts_dir / "pt-serif-latin-400-normal.woff2").write_bytes(FAKE_WOFF2_B)

    css = html_assets.build_embedded_font_css(fonts_dir)
    assert 'font-family: "Source Sans 3 Variable";' in css
    assert 'font-family: "PT Serif";' in css
    assert base64.b64encode(FAKE_WOFF2_A).decode("ascii") in css
    assert base64.b64encode(FAKE_WOFF2_B).decode("ascii") in css


def test_resolve_embedded_font_css_caching_system_offline_and_legacy_fallback(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    empty_cache = tmp_path / "empty-cache"
    monkeypatch.setenv("VIZZ_FONT_CACHE", str(empty_cache))
    monkeypatch.setenv("METABROWSER_CACHE_DIR", str(tmp_path / "no-mb"))
    monkeypatch.delenv("ATLAS_FONTS_DIR", raising=False)
    monkeypatch.setattr(html_assets.importlib.util, "find_spec", _no_find_spec)

    # 1. Uncached default `public` emits offline fallback with system metrics + hint on stderr
    err_buf = io.StringIO()
    with redirect_stderr(err_buf):
        css_uncached, note_uncached = html_assets.resolve_embedded_font_css(font_cache=empty_cache)
    assert "public" in note_uncached
    assert "not cached" in note_uncached
    assert "--font-sans-ex-height: 0.526;" in css_uncached
    assert "vizz fonts pull public" in err_buf.getvalue()

    # 2. Explicit `system` produces zero @font-face rules and no hint
    err_sys = io.StringIO()
    with redirect_stderr(err_sys):
        css_sys, note_sys = html_assets.resolve_embedded_font_css(
            fontset="system", font_cache=empty_cache
        )
    assert "system" in note_sys
    assert "@font-face" not in css_sys
    assert err_sys.getvalue() == ""

    # 3. Legacy --fonts-dir KPress fallback works and emits deprecation note for non-kpress fontset
    legacy_dir = tmp_path / "legacy-kpress"
    legacy_dir.mkdir()
    (legacy_dir / "source-sans-3-latin-wght-normal.woff2").write_bytes(FAKE_WOFF2_A)
    err_legacy = io.StringIO()
    with redirect_stderr(err_legacy):
        css_legacy, note_legacy = html_assets.resolve_embedded_font_css(
            fontset="public", font_cache=empty_cache, fonts_dir=legacy_dir
        )
    assert "legacy embedded KPress fonts" in note_legacy
    assert 'font-family: "Source Sans 3 Variable";' in css_legacy
    assert "--fonts-dir is deprecated" in err_legacy.getvalue()

    # 4. Cached `public` embeds inline base64 WOFF2 faces with Arimo numeral override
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
