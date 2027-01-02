"""Build a self-contained offline or live Cross-Ecosystem Dependency Workbench HTML file.

Bundles @vizz/web-kit CSS layers, five @vizz/web-kit zero-dependency runtime
modules (VizCanvas, TooltipDock, CanvasMotion, AtlasShell, PlateRegistry), the
dependency workbench stylesheet and interactive plates/app scripts, offline
MetaBrowser Fontset/v1 CSS, and the extracted ``vizz.deps/1`` JSON payload into
one standalone HTML document (or a strict-CSP live loopback document referencing
``/assets/*`` and ``/api/fonts/fontsets/*``).
"""

from __future__ import annotations

import base64
import hashlib
import html
import json
import re
import urllib.parse
from pathlib import Path
from typing import Any, cast

from vizz import deps, fonts
from vizz.atomic_write import write_text_atomic
from vizz.deps.models import SCHEMA_VERSION, DepsOptions
from vizz.html_assets import (
    WEB_DIR,
    escape_json_script,
    load_atlas_css,
    resolve_embedded_font_css,
)

DEPS_WEB_KIT_SCRIPTS: tuple[str, ...] = (
    "viz_canvas.js",
    "tooltip_dock.js",
    "canvas_motion.js",
    "atlas_shell.js",
    "plate_registry.js",
)

DEPS_UI_SCRIPTS: tuple[str, ...] = (
    "deps_plates.js",
    "deps_app.js",
)


def _safe_inline_script(source: str) -> str:
    """Guard literal closing script tags and HTML comment openers inside inlined JS."""
    guarded = re.sub(r"</(script)", r"<\/\1", source, flags=re.IGNORECASE)
    return guarded.replace("<!--", r"<\!--")


def _safe_inline_style(source: str) -> str:
    """Guard literal closing style tags inside inlined CSS files."""
    return re.sub(r"</(style)", r"<\/\1", source, flags=re.IGNORECASE)


def validate_deps_payload(payload: Any, *, source: str = "payload") -> dict[str, Any]:
    """Validate that *payload* is a JSON object conforming to ``vizz.deps/1``."""
    if not isinstance(payload, dict):
        raise ValueError(f"Expected JSON object in {source}")
    data = cast("dict[str, Any]", payload)
    schema = data.get("schema")
    if schema != SCHEMA_VERSION:
        raise ValueError(
            f"Unsupported dependency graph schema {schema!r} in {source}; "
            f"expected {SCHEMA_VERSION!r}"
        )
    raw_nodes = data.get("nodes")
    if raw_nodes is not None and not isinstance(raw_nodes, dict):
        raise ValueError(f"Expected 'nodes' to be a JSON object in {source}")
    raw_edges = data.get("edges")
    if raw_edges is not None and not isinstance(raw_edges, list):
        raise ValueError(f"Expected 'edges' to be a JSON array in {source}")
    raw_advisories = data.get("advisories")
    if raw_advisories is not None and not isinstance(raw_advisories, dict):
        raise ValueError(f"Expected 'advisories' to be a JSON object in {source}")
    raw_metrics = data.get("metrics")
    if raw_metrics is not None and not isinstance(raw_metrics, dict):
        raise ValueError(f"Expected 'metrics' to be a JSON object in {source}")
    return data


def load_deps_json(deps_json_path: Path) -> dict[str, Any]:
    """Read and validate a pre-extracted ``vizz.deps/1`` JSON file."""
    try:
        raw_text = deps_json_path.read_text(encoding="utf-8")
        loaded: Any = json.loads(raw_text)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError(f"Invalid JSON in {deps_json_path.name}: {exc}") from exc
    return validate_deps_payload(loaded, source=deps_json_path.name)


def _deps_page_title(payload: dict[str, Any]) -> str:
    repo_label = str(payload.get("repoName") or "Repository").strip() or "Repository"
    return html.escape(f"{repo_label} · Dependency Graph Workbench")


def _render_deps_document(
    *,
    page_title: str,
    head_styles: str,
    body_scripts: str,
    html_attrs: str = "",
    head_meta: str = "",
) -> str:
    meta_block = f"{head_meta}\n" if head_meta else ""
    return f"""<!DOCTYPE html>
<html lang="en" data-theme="light"{html_attrs}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{meta_block}<title>{page_title}</title>
{head_styles}
</head>
<body>
<header class="deps-deck" id="deps-deck" role="banner"></header>

<main class="deps-page" id="deps-page"></main>

<div class="hover-panel" id="deps-hover-panel" role="dialog" aria-label="Package preview">
  <div class="hover-text-col">
    <div class="ht-top-row">
      <div>
        <div class="ht-title" id="deps-ht-title"></div>
        <div class="ht-path" id="deps-ht-path"></div>
      </div>
      <div style="display:inline-flex;align-items:center;gap:4px;flex-shrink:0">
        <button type="button" class="ht-unpin-btn ht-pin-btn" id="deps-ht-pin-btn" aria-label="Pin preview card">Pin</button>
        <div class="ht-pin-row">
          <span class="ht-pin-badge">Pinned</span>
          <button type="button" class="ht-unpin-btn" id="deps-ht-unpin-btn" aria-label="Close pinned preview">&times;</button>
        </div>
      </div>
    </div>
    <div class="ht-meta" id="deps-ht-meta"></div>
  </div>
</div>

<div class="deps-cmdk-bg" id="deps-cmdk-bg" role="dialog" aria-modal="true" aria-label="Search packages and advisories">
  <div class="deps-cmdk-card">
    <div class="deps-cmdk-input-row">
      <input type="search" class="deps-cmdk-input" id="deps-cmdk-input" placeholder="Search packages, versions, licenses, or CVE IDs..." autocomplete="off" spellcheck="false">
      <span class="deps-kbd">ESC</span>
    </div>
    <div class="deps-cmdk-stats" id="deps-cmdk-stats"></div>
    <div class="deps-cmdk-results" id="deps-cmdk-results" role="listbox"></div>
  </div>
</div>

<div class="deps-plate-modal" id="deps-plate-modal" role="dialog" aria-modal="true" aria-hidden="true"></div>

{body_scripts}
</body>
</html>
"""


def render_deps_html(
    payload: dict[str, Any],
    *,
    fontset: str | Path | None = None,
    font_cache: Path | None = None,
    fonts_dir: Path | None = None,
    assets_dir: Path | None = None,
) -> str:
    """Assemble the standalone offline Cross-Ecosystem Dependency Workbench HTML."""
    data = validate_deps_payload(payload)
    root = assets_dir if assets_dir is not None else WEB_DIR

    entry = fonts.resolve_fontset(fontset, cache_dir=font_cache)
    atlas_css = _safe_inline_style(load_atlas_css(root))
    embedded_fonts, _font_desc = resolve_embedded_font_css(
        fontset=fontset, font_cache=font_cache, fonts_dir=fonts_dir
    )
    deps_css = _safe_inline_style((root / "deps.css").read_text(encoding="utf-8"))

    # Order atlas.css -> fontset CSS -> deps.css so standalone `:root` fontset tokens
    # cleanly override atlas defaults while keeping `#vizz-fontset-css` addressable.
    style_blocks: list[str] = [
        f"<style>\n/* === @vizz/web-kit layered CSS === */\n{atlas_css}\n</style>",
    ]
    if embedded_fonts:
        safe_font_css = _safe_inline_style(embedded_fonts)
        style_blocks.append(
            f'<style id="vizz-fontset-css">\n'
            f"/* === compiled MetaBrowser Fontset/v1 CSS === */\n"
            f"{safe_font_css}\n</style>"
        )
    style_blocks.append(f"<style>\n/* === deps.css === */\n{deps_css}\n</style>")

    js_parts: list[str] = []
    for rel in (*DEPS_WEB_KIT_SCRIPTS, *DEPS_UI_SCRIPTS):
        js_parts.append(f"/* === {rel} === */\n" + (root / rel).read_text(encoding="utf-8"))
    combined_js = _safe_inline_script("\n\n;\n".join(js_parts))

    json_blob = escape_json_script(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    script_body = f"\n{combined_js}\n"
    script_digest = base64.b64encode(hashlib.sha256(script_body.encode("utf-8")).digest()).decode(
        "ascii"
    )
    standalone_csp = (
        "default-src 'none'; "
        f"script-src 'sha256-{script_digest}'; "
        "style-src 'unsafe-inline'; "
        "img-src data: blob:; "
        "font-src data:; "
        "connect-src 'none'; "
        "object-src 'none'; "
        "base-uri 'none'; "
        "form-action 'none';"
    )
    body_scripts = (
        f'<script id="vizz-deps-data" type="application/json">{json_blob}</script>\n'
        f"<script>{script_body}</script>"
    )
    return _render_deps_document(
        page_title=_deps_page_title(data),
        head_styles="\n".join(style_blocks),
        body_scripts=body_scripts,
        html_attrs=f' data-app-font="{html.escape(entry.id, quote=True)}"',
        head_meta=(
            f'<meta http-equiv="Content-Security-Policy" '
            f'content="{html.escape(standalone_csp, quote=True)}">'
        ),
    )


def render_live_deps_html(
    payload: dict[str, Any],
    *,
    fontset_id: str = fonts.DEFAULT_FONTSET_ID,
    fontset_etag: str = "",
    assets_prefix: str = "/assets",
    inline_font_css: str | None = None,
) -> str:
    """Render live-server Dependency Workbench HTML referencing external assets.

    Embeds the ``vizz.deps/1`` payload in a non-executable
    ``<script id="vizz-deps-data" type="application/json">`` block and emits only
    external ``<script src="...">`` tags (zero inline executable JS) so strict
    ``script-src 'self'`` Content-Security-Policy headers hold 100%.
    """
    data = validate_deps_payload(payload)
    if fonts.FONTSET_ID_RE.fullmatch(fontset_id) is None:
        raise ValueError(f"Invalid fontset_id {fontset_id!r}")

    prefix = assets_prefix.rstrip("/")
    if not prefix:
        prefix = "/assets"

    if inline_font_css is not None:
        font_tag = f"<style>\n{_safe_inline_style(inline_font_css)}\n</style>"
    else:
        etag_query = f"?v={urllib.parse.quote(fontset_etag, safe='')}" if fontset_etag else ""
        font_href = f"/api/fonts/fontsets/{fontset_id}.css{etag_query}"
        font_tag = (
            f'<link rel="stylesheet" id="vizz-fontset-css" '
            f'href="{html.escape(font_href, quote=True)}">'
        )

    style_tags = [
        f'<link rel="stylesheet" href="{html.escape(f"{prefix}/atlas.css", quote=True)}">',
        font_tag,
        f'<link rel="stylesheet" href="{html.escape(f"{prefix}/deps.css", quote=True)}">',
    ]

    script_urls = [
        f"{prefix}/_vizz_live_bridge.js",
        *(f"{prefix}/{fn}" for fn in (*DEPS_WEB_KIT_SCRIPTS, *DEPS_UI_SCRIPTS)),
    ]
    json_blob = escape_json_script(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    script_tags = [
        f'<script id="vizz-deps-data" type="application/json">{json_blob}</script>',
        *(f'<script src="{html.escape(u, quote=True)}"></script>' for u in script_urls),
    ]
    return _render_deps_document(
        page_title=_deps_page_title(data),
        head_styles="\n".join(style_tags),
        body_scripts="\n".join(script_tags),
        html_attrs=f' data-live="1" data-app-font="{html.escape(fontset_id, quote=True)}"',
    )


def build_deps_html(
    repo_root: Path,
    out_path: Path,
    *,
    deps_json_path: Path | None = None,
    options: DepsOptions | None = None,
    fontset: str | Path | None = None,
    font_cache: Path | None = None,
    fonts_dir: Path | None = None,
    assets_dir: Path | None = None,
) -> dict[str, Any]:
    """Extract (or load) a ``vizz.deps/1`` payload and emit standalone HTML atomically."""
    if deps_json_path is not None:
        payload = load_deps_json(deps_json_path)
    else:
        graph = deps.extract_deps(repo_root, options=options)
        payload = graph.to_dict()

    html_text = render_deps_html(
        payload,
        fontset=fontset,
        font_cache=font_cache,
        fonts_dir=fonts_dir,
        assets_dir=assets_dir,
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)
    write_text_atomic(out_path, html_text, encoding="utf-8")
    return payload


__all__ = [
    "DEPS_UI_SCRIPTS",
    "DEPS_WEB_KIT_SCRIPTS",
    "build_deps_html",
    "load_deps_json",
    "render_deps_html",
    "render_live_deps_html",
    "validate_deps_payload",
]
