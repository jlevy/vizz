"""Shared HTML, CSS, fontset embedding, and JSON-script escaping helpers for vizz."""

from __future__ import annotations

import base64
import importlib.util
import os
import sys
from pathlib import Path

from vizz import fonts
from vizz._assets import web_dir

WEB_DIR: Path = web_dir()

CSS_LAYERS: tuple[str, ...] = (
    "styles/tokens.css",
    "styles/layout.css",
    "styles/components.css",
)


def load_atlas_css(assets_dir: Path | None = None) -> str:
    """Load the layered OKLCH atlas stylesheet (tokens -> layout -> components).

    Falls back to the concatenated `atlas.css` bundle when `styles/` is absent.
    """
    root = assets_dir if assets_dir is not None else WEB_DIR
    layer_paths = [root / rel for rel in CSS_LAYERS]
    if all(p.is_file() for p in layer_paths):
        return "".join(p.read_text(encoding="utf-8") for p in layer_paths)
    return (root / "atlas.css").read_text(encoding="utf-8")


def discover_fonts_dir(explicit: Path | None = None) -> Path | None:
    """Locate optional local WOFF2 webfonts without hardcoding any machine path.

    Checks in order:
      1. Explicit --fonts-dir argument
      2. ATLAS_FONTS_DIR environment variable
      3. Installed `kpress` Python package (if present in the active environment)
    Returns None if unavailable, allowing clean offline fallback to system fonts.
    """
    candidates: list[Path] = []
    if explicit is not None:
        candidates.append(explicit)
    env_dir = os.environ.get("ATLAS_FONTS_DIR")
    if env_dir:
        candidates.append(Path(env_dir))
    spec = importlib.util.find_spec("kpress")
    if spec and spec.origin:
        candidates.append(Path(spec.origin).resolve().parent / "format" / "static" / "fonts")

    for cand in candidates:
        if cand.is_dir():
            return cand
    return None


def build_embedded_font_css(fonts_dir: Path | None) -> str:
    """Embed optional Source Sans 3 Variable, PT Serif, and KPress Quotes WOFF2
    faces as inline data URIs when a local fonts directory is available.
    """
    if fonts_dir is None or not fonts_dir.is_dir():
        return ""
    specs = [
        (
            "KPress Quotes",
            "normal",
            "400",
            "woff2",
            "kpress-quotes.woff2",
            "U+0022, U+0027, U+2018, U+2019, U+201C, U+201D",
        ),
        (
            "Source Sans 3 Variable",
            "normal",
            "200 900",
            "woff2",
            "source-sans-3-latin-wght-normal.woff2",
            "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
        ),
        (
            "Source Sans 3 Variable",
            "italic",
            "200 900",
            "woff2",
            "source-sans-3-latin-wght-italic.woff2",
            "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
        ),
        (
            "PT Serif",
            "normal",
            "400",
            "woff2",
            "pt-serif-latin-400-normal.woff2",
            "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
        ),
        (
            "PT Serif",
            "normal",
            "700",
            "woff2",
            "pt-serif-latin-700-normal.woff2",
            "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
        ),
        (
            "PT Serif",
            "italic",
            "400",
            "woff2",
            "pt-serif-latin-400-italic.woff2",
            "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
        ),
    ]
    blocks: list[str] = []
    for fam, style, weight, fmt, fname, urange in specs:
        fp = fonts_dir / fname
        if not fp.exists():
            continue
        b64 = base64.b64encode(fp.read_bytes()).decode("ascii")
        blocks.append(
            f"@font-face {{\n"
            f'  font-family: "{fam}";\n'
            f"  font-style: {style};\n"
            f"  font-weight: {weight};\n"
            f"  font-display: block;\n"
            f'  src: url("data:font/woff2;base64,{b64}") format("{fmt}");\n'
            f"  unicode-range: {urange};\n"
            f"}}"
        )
    return "\n".join(blocks)


def resolve_embedded_font_css(
    *,
    fontset: str | Path | None = None,
    font_cache: Path | None = None,
    fonts_dir: Path | None = None,
) -> tuple[str, str]:
    """Resolve and compile offline fontset CSS for standalone HTML embedding.

    Defaults to MetaBrowser's ``public`` fontset (or ``VIZZ_FONTSET`` env var),
    reading cached WOFF2 blobs read-only from ``--font-cache``, ``~/.cache/vizz/fonts``,
    or ``~/.cache/metabrowser/fonts``. Preserves legacy ``--fonts-dir`` /
    ``ATLAS_FONTS_DIR`` as a deprecated KPress fallback. Never makes network calls.
    """
    entry = fonts.resolve_fontset(fontset, cache_dir=font_cache)
    if entry.status == "system":
        return (
            fonts.compile_entry_css(entry, embed_data_uris=True),
            f"fontset '{entry.id}' (system stacks)",
        )

    if entry.status in ("cached", "stale") and entry.manifest is not None:
        css = fonts.compile_entry_css(entry, embed_data_uris=True)
        face_cnt = len(entry.manifest.faces)
        return (
            css,
            f"fontset '{entry.id}' ({face_cnt} embedded faces from {entry.cache_source} cache)",
        )

    # Deprecated KPress fallback when --fonts-dir / ATLAS_FONTS_DIR / installed kpress is supplied.
    resolved_legacy = discover_fonts_dir(fonts_dir)
    if resolved_legacy is not None and (fonts_dir is not None or entry.id == "kpress"):
        if fonts_dir is not None and entry.id != "kpress":
            print(
                f"note: --fonts-dir is deprecated and only bundles KPress faces; "
                f"run `vizz fonts pull {entry.id}` to cache fontset '{entry.id}'.",
                file=sys.stderr,
            )
        legacy_css = build_embedded_font_css(resolved_legacy)
        if legacy_css:
            kpress_tokens = fonts.compile_fontset_css(
                fonts.load_builtin_fontset("kpress"), None, embed_data_uris=True
            )
            return (
                legacy_css + "\n\n" + kpress_tokens,
                f"legacy embedded KPress fonts from {resolved_legacy.name}/",
            )

    print(
        f"hint: fontset '{entry.id}' is not cached locally; run `vizz fonts pull {entry.id}` "
        f"(or `python devtools/fetch_fonts.py {entry.id}`) to embed offline webfonts.",
        file=sys.stderr,
    )
    return (
        fonts.compile_entry_css(entry, embed_data_uris=True),
        f"fontset '{entry.id}' (system font fallback, not cached)",
    )


def escape_json_script(raw: str) -> str:
    """Escape JSON text so it is safe inside an HTML ``<script>`` element."""
    return (
        raw.replace("<", "\\u003c")
        .replace(">", "\\u003e")
        .replace("&", "\\u0026")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )


__all__ = [
    "CSS_LAYERS",
    "WEB_DIR",
    "build_embedded_font_css",
    "discover_fonts_dir",
    "escape_json_script",
    "load_atlas_css",
    "resolve_embedded_font_css",
]
