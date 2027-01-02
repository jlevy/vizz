"""Build a self-contained offline or live One-Page Repository Orientation Dossier HTML file.

Bundles @vizz/web-kit CSS layers, all seven @vizz/web-kit zero-dependency runtime
modules (VizDoc, VizCanvas, TooltipDock, CanvasMotion, AtlasShell, CodeRiver,
PlateRegistry), the dossier stylesheet and interactive plates/app scripts, and the
extracted ``vizz.dossier/2`` JSON payload into one standalone HTML document (or
a live loopback document referencing ``/assets/*`` and ``/api/fonts/*``).
"""

from __future__ import annotations

import argparse
import html
import json
import re
from collections.abc import Sequence
from pathlib import Path
from typing import TYPE_CHECKING, Any, cast

from vizz import fonts
from vizz.atomic_write import write_text_atomic
from vizz.extract_dossier import ContentMode, extract_dossier
from vizz.html_assets import (
    WEB_DIR,
    discover_fonts_dir,
    escape_json_script,
    load_atlas_css,
    resolve_embedded_font_css,
)

if TYPE_CHECKING:
    from vizz.deps.models import DepsOptions

WEB_KIT_SCRIPTS: tuple[str, ...] = (
    "vizdoc.js",
    "viz_canvas.js",
    "tooltip_dock.js",
    "canvas_motion.js",
    "atlas_shell.js",
    "code_river.js",
    "plate_registry.js",
)

DOSSIER_SCRIPTS: tuple[str, ...] = (
    "dossier_plates_arch.js",
    "dossier_plates_code.js",
    "dossier_plate_treemap.js",
    "dossier_plates_lenses_a1.js",
    "dossier_plates_lenses_a2.js",
    "dossier_plates_lenses_b.js",
    "dossier_plates_lenses_c.js",
    "dossier_plates_lenses_d.js",
    "dossier_plates.js",
    "dossier_app.js",
)

DOSSIER_DEPS_SCRIPTS: tuple[str, ...] = (
    "deps_plates.js",
    "deps_app.js",
)


def dossier_script_names(*, include_deps: bool = False) -> tuple[str, ...]:
    """Return ordered JS asset filenames for Dossier HTML (with optional Band 08 deps UI)."""
    if not include_deps:
        return (*WEB_KIT_SCRIPTS, *DOSSIER_SCRIPTS)
    before_app = tuple(fn for fn in DOSSIER_SCRIPTS if fn != "dossier_app.js")
    return (*WEB_KIT_SCRIPTS, *before_app, *DOSSIER_DEPS_SCRIPTS, "dossier_app.js")


def _safe_inline_script(source: str) -> str:
    """Guard literal closing script tags and HTML comment openers inside inlined JS."""
    guarded = re.sub(r"</(script)", r"<\/\1", source, flags=re.IGNORECASE)
    return guarded.replace("<!--", r"<\!--")


def _safe_inline_style(source: str) -> str:
    """Guard literal closing style tags inside inlined CSS files."""
    return re.sub(r"</(style)", r"<\/\1", source, flags=re.IGNORECASE)


def _dossier_page_title(dossier: dict[str, Any]) -> str:
    repo_raw = dossier.get("repo")
    repo_info: dict[str, Any] = (
        cast("dict[str, Any]", repo_raw) if isinstance(repo_raw, dict) else {}
    )
    repo_label = str(repo_info.get("fullName") or repo_info.get("name") or "Repository")
    head_sha = str(repo_info.get("headSha") or "")
    title_suffix = f" ({head_sha})" if head_sha else ""
    return html.escape(f"{repo_label}{title_suffix} · Repository Orientation Dossier")


def _render_dossier_document(
    *,
    page_title: str,
    head_styles: str,
    body_scripts: str,
    html_attrs: str = "",
    include_supply_chain_band: bool = False,
) -> str:
    supply_chain_band = (
        '\n      <section class="dossier-band" id="band-supply-chain" '
        'aria-labelledby="h-supply-chain"></section>'
        if include_supply_chain_band
        else ""
    )
    return f"""<!DOCTYPE html>
<html lang="en" data-theme="light"{html_attrs}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{page_title}</title>
{head_styles}
</head>
<body>
<header class="dossier-deck" id="dossier-deck" role="banner"></header>

<div class="workbench-shell" id="workbench-shell">
  <aside class="atlas-sidebar" id="atlas-sidebar" aria-label="Atlas View Directory"></aside>
  <div class="atlas-sidebar-backdrop" id="atlas-sidebar-backdrop"></div>
  <div class="workbench-main" id="workbench-main">
    <main class="dossier-page" id="dossier-page">
      <section class="dossier-band" id="band-overview" aria-labelledby="h-overview"></section>
      <section class="dossier-band" id="band-architecture" aria-labelledby="h-architecture"></section>
      <section class="dossier-band" id="band-complexity" aria-labelledby="h-complexity"></section>
      <section class="dossier-band" id="band-anatomy" aria-labelledby="h-anatomy"></section>
      <section class="dossier-band" id="band-dependencies" aria-labelledby="h-dependencies"></section>
      <section class="dossier-band" id="band-evolution" aria-labelledby="h-evolution"></section>
      <section class="dossier-band band-docs" id="band-docs" aria-labelledby="h-docs"></section>{supply_chain_band}
      <footer class="dossier-footer" id="dossier-footer"></footer>
    </main>
  </div>
</div>

<!-- Level 2: Calm 2-Slot Anchored Hover Preview Card (shared across all Canvas2D plates) -->
<div class="hover-panel" id="hover-panel" role="dialog" aria-label="File or component preview">
  <div class="hover-thumb-col is-empty" id="ht-thumb-col" tabindex="0" role="button" aria-label="Expand document in Source Reader">
    <div class="hover-thumb-frame">
      <canvas id="ht-thumb-canvas" width="156" height="232"></canvas>
      <div class="hover-thumb-overlay">Click to read full file</div>
    </div>
    <div class="hover-thumb-cap" id="ht-thumb-cap">Preview</div>
    <div class="hover-thumb-zoom-cta">Expand full reader &rarr;</div>
  </div>
  <div class="hover-text-col">
    <div class="ht-top-row">
      <div>
        <div class="ht-title" id="ht-title"></div>
        <div class="ht-path" id="ht-path"></div>
      </div>
      <div style="display:inline-flex;align-items:center;gap:4px;flex-shrink:0">
        <button type="button" class="ht-unpin-btn ht-pin-btn" id="ht-pin-btn" aria-label="Pin preview card" title="Pin preview (or Shift+Click mark)">Pin</button>
        <div class="ht-pin-row">
          <span class="ht-pin-badge">Pinned</span>
          <button type="button" class="ht-unpin-btn" id="ht-unpin-btn" aria-label="Close pinned preview">&times;</button>
        </div>
      </div>
    </div>
    <div class="ht-meta" id="ht-meta"></div>
    <div class="ht-actions is-empty" id="ht-actions">
      <button type="button" class="btn ht-zoom-btn" id="ht-zoom-btn">Open in Source Reader</button>
    </div>
  </div>
</div>

<!-- Instant ⌘K / / Command Palette (searches all files + all parsed symbols) -->
<div class="cmdk-bg" id="cmdk-bg" role="dialog" aria-modal="true" aria-label="Search files and symbols">
  <div class="cmdk-card">
    <div class="cmdk-input-row">
      <input type="search" class="cmdk-input" id="cmdk-input" placeholder="Jump to any view, file, function, class, type, or doc heading..." autocomplete="off" spellcheck="false">
      <span class="kbd-hint">ESC</span>
    </div>
    <div class="cmdk-stats" id="cmdk-stats"></div>
    <div class="cmdk-results" id="cmdk-results" role="listbox"></div>
  </div>
</div>

<!-- Full-Screen Plate Focus Modal (z-index 190, beneath TooltipDock 220 & Reader 260) -->
<div class="plate-modal" id="plate-modal" role="dialog" aria-modal="true" aria-labelledby="plate-modal-title" aria-hidden="true"></div>

<!-- Level 3: Continuous Full-Height VizDoc Document & Code Reader -->
<div class="reader-bg" id="reader-bg" role="dialog" aria-modal="true" aria-label="Full file reader">
  <div class="reader-card" id="reader-card">
    <div class="reader-head" id="reader-head"></div>
    <div class="lod-drawer" id="lod-drawer" hidden></div>
    <div class="reader-body is-ribbon" id="reader-body">
      <aside class="reader-minimap-col" aria-label="Synchronized file minimap">
        <div class="reader-minimap-bar" id="reader-minimap-bar">
          <button type="button" class="reader-fit-btn" id="reader-fit-btn" data-reader-rail="fit" aria-pressed="false" title="Toggle whole-file Fit overview">Fit</button>
          <div class="rail-zoom-group" id="reader-zoom-group" role="group" aria-label="Minimap zoom">
            <button type="button" id="reader-zoom-out" aria-label="Zoom out minimap">&minus;</button><span id="reader-zoom-pct">20%</span><button type="button" id="reader-zoom-in" aria-label="Zoom in minimap">+</button>
          </div>
          <span class="rail-zpct" id="reader-ribbon-meta"></span>
        </div>
        <div class="reader-ribbon-host" id="reader-ribbon-host"></div>
        <div class="reader-minimap-wrap" id="reader-fitstrip-host" hidden>
          <canvas id="reader-fitstrip-canvas"></canvas>
          <div class="reader-minimap-vp" id="reader-fitstrip-vp"></div>
        </div>
      </aside>
      <div class="reader-main" id="reader-main"></div>
      <aside class="reader-side" id="reader-side" aria-label="Outline and dependencies"></aside>
    </div>
  </div>
</div>

{body_scripts}
</body>
</html>
"""


def render_dossier_html(
    dossier: dict[str, Any],
    *,
    fontset: str | Path | None = None,
    font_cache: Path | None = None,
    fonts_dir: Path | None = None,
    assets_dir: Path | None = None,
) -> str:
    """Assemble the standalone offline One-Page Repository Orientation Dossier HTML."""
    has_deps = isinstance(dossier.get("externalDeps"), dict)
    root = assets_dir if assets_dir is not None else WEB_DIR
    css_parts: list[str] = [
        "/* === @vizz/web-kit layered CSS === */\n" + load_atlas_css(root),
    ]
    embedded_fonts, _font_desc = resolve_embedded_font_css(
        fontset=fontset, font_cache=font_cache, fonts_dir=fonts_dir
    )
    if embedded_fonts:
        css_parts.append("/* === compiled MetaBrowser Fontset/v1 CSS === */\n" + embedded_fonts)
    css_parts.append(
        "/* === dossier.css === */\n" + (root / "dossier.css").read_text(encoding="utf-8")
    )
    if has_deps:
        css_parts.append(
            "/* === deps.css === */\n" + (root / "deps.css").read_text(encoding="utf-8")
        )
    combined_css = _safe_inline_style("\n\n".join(css_parts))

    js_parts: list[str] = []
    for rel in dossier_script_names(include_deps=has_deps):
        js_parts.append(f"/* === {rel} === */\n" + (root / rel).read_text(encoding="utf-8"))
    combined_js = _safe_inline_script("\n\n;\n".join(js_parts))

    json_blob = escape_json_script(json.dumps(dossier, ensure_ascii=False, separators=(",", ":")))
    body_scripts = (
        f"<script>\nwindow.__VIZZ_DOSSIER__ = {json_blob};\n</script>\n"
        f"<script>\n{combined_js}\n</script>\n"
        "<script>\n"
        'if (window.VizzDossierApp && typeof window.VizzDossierApp.mount === "function") {\n'
        "  window.VizzDossierApp.mount(window.__VIZZ_DOSSIER__);\n"
        "}\n"
        "</script>"
    )
    return _render_dossier_document(
        page_title=_dossier_page_title(dossier),
        head_styles=f"<style>\n{combined_css}\n</style>",
        body_scripts=body_scripts,
        include_supply_chain_band=has_deps,
    )


def render_live_dossier_html(
    dossier: dict[str, Any],
    *,
    fontset: str | Path | None = None,
    font_cache: Path | None = None,
    fonts_dir: Path | None = None,
    css_urls: Sequence[str] | None = None,
    script_urls: Sequence[str] | None = None,
    data_element_id: str = "dossier-data",
) -> str:
    """Render live-server dossier HTML referencing external stylesheets and scripts.

    Embeds the dossier payload in a non-executable ``type="application/json"`` script
    element and emits only external ``<script src="...">`` tags so strict
    ``script-src 'self'`` Content-Security-Policy headers are satisfied.
    """
    has_deps = isinstance(dossier.get("externalDeps"), dict)
    entry = fonts.resolve_fontset(fontset, cache_dir=font_cache)
    use_legacy_inline = (
        entry.status == "not_cached"
        and fonts_dir is not None
        and discover_fonts_dir(fonts_dir) is not None
    )
    if use_legacy_inline:
        font_css, _font_desc = resolve_embedded_font_css(
            fontset=fontset, font_cache=font_cache, fonts_dir=fonts_dir
        )
        font_tag = f"<style>\n{_safe_inline_style(font_css)}\n</style>"
    else:
        font_tag = (
            f'<link rel="stylesheet" id="vizz-fontset-css" '
            f'href="{html.escape(entry.css_url, quote=True)}">'
        )

    if css_urls is not None:
        style_tags = [
            *(f'<link rel="stylesheet" href="{html.escape(u, quote=True)}">' for u in css_urls),
            font_tag,
        ]
    else:
        style_tags = [
            '<link rel="stylesheet" href="/assets/atlas.css">',
            font_tag,
            '<link rel="stylesheet" href="/assets/dossier.css">',
        ]
        if has_deps:
            style_tags.append('<link rel="stylesheet" href="/assets/deps.css">')

    resolved_scripts = (
        list(script_urls)
        if script_urls is not None
        else [f"/assets/{fn}" for fn in dossier_script_names(include_deps=has_deps)]
    )
    json_blob = escape_json_script(json.dumps(dossier, ensure_ascii=False, separators=(",", ":")))
    script_tags = [
        f'<script id="{html.escape(data_element_id, quote=True)}" type="application/json">{json_blob}</script>',
        *(f'<script src="{html.escape(u, quote=True)}"></script>' for u in resolved_scripts),
    ]
    return _render_dossier_document(
        page_title=_dossier_page_title(dossier),
        head_styles="\n".join(style_tags),
        body_scripts="\n".join(script_tags),
        html_attrs=f' data-app-font="{html.escape(entry.id, quote=True)}"',
        include_supply_chain_band=has_deps,
    )


def build_dossier_html(
    repo_root: Path,
    out_path: Path,
    *,
    overlay_path: Path | None = None,
    dossier_json_path: Path | None = None,
    include_github: bool = False,
    content_mode: ContentMode = "full",
    include_deps: bool = False,
    deps_options: DepsOptions | None = None,
    fontset: str | Path | None = None,
    font_cache: Path | None = None,
    fonts_dir: Path | None = None,
) -> dict[str, Any]:
    """Extract (or load) a ``vizz.dossier/2`` payload and emit standalone HTML."""
    if content_mode not in ("full", "none"):
        raise ValueError(f"Invalid content_mode {content_mode!r}; expected 'full' or 'none'")

    if dossier_json_path is not None:
        loaded: Any = json.loads(dossier_json_path.read_text(encoding="utf-8"))
        if not isinstance(loaded, dict):
            raise TypeError(f"Expected JSON object in {dossier_json_path}")
        dossier: dict[str, Any] = cast("dict[str, Any]", loaded)
        if content_mode == "none" and dossier.get("fileContentsGzB64"):
            dossier = {**dossier, "fileContentsGzB64": ""}
        if include_deps and not isinstance(dossier.get("externalDeps"), dict):
            from vizz import deps as deps_mod

            dossier = {
                **dossier,
                "externalDeps": deps_mod.extract_deps(repo_root, options=deps_options).to_dict(),
            }
    else:
        dossier = extract_dossier(
            repo_root,
            overlay_path=overlay_path,
            include_github=include_github,
            content_mode=content_mode,
            include_deps=include_deps,
            deps_options=deps_options,
        )
    html_text = render_dossier_html(
        dossier, fontset=fontset, font_cache=font_cache, fonts_dir=fonts_dir
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)
    write_text_atomic(out_path, html_text, encoding="utf-8")
    return dossier


build_dossier = build_dossier_html


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Build a standalone One-Page Repository Orientation Dossier HTML file."
    )
    parser.add_argument("repo", type=Path, help="Path to the target Git repository.")
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("dist/vizz-dossier.html"),
        help="Destination HTML file path.",
    )
    parser.add_argument(
        "--overlay",
        type=Path,
        default=None,
        help="Optional path to a curated vizz.dossier.overlay/2 JSON file.",
    )
    parser.add_argument(
        "--dossier-json",
        type=Path,
        default=None,
        help="Optional pre-extracted vizz.dossier/2 (or /1) JSON file to render without re-extracting.",
    )
    parser.add_argument(
        "--fontset",
        type=str,
        default=None,
        help="Fontset ID or .fontset.json/.yml path (defaults to VIZZ_FONTSET or 'public').",
    )
    parser.add_argument(
        "--font-cache",
        type=Path,
        default=None,
        help="Optional local font cache directory (defaults to ~/.cache/vizz/fonts and MetaBrowser cache).",
    )
    parser.add_argument(
        "--fonts-dir",
        type=Path,
        default=None,
        help="Deprecated KPress-only WOFF2 fallback directory (or set ATLAS_FONTS_DIR).",
    )
    parser.add_argument(
        "--content-mode",
        choices=("full", "none"),
        default="full",
        help="Embed gzipped full text of repo files ('full', default) or skip archive ('none').",
    )
    parser.add_argument(
        "--github",
        dest="include_github",
        action="store_true",
        default=False,
        help="Query optional GitHub social-proof metadata and open PR readiness via `gh`.",
    )
    parser.add_argument(
        "--no-github",
        dest="include_github",
        action="store_false",
        help="Skip GitHub CLI metadata queries (offline mode, default).",
    )
    parser.add_argument(
        "--deps",
        action=argparse.BooleanOptionalAction,
        default=False,
        help="Embed cross-ecosystem external dependencies as Band 08 · Supply Chain (default: --no-deps).",
    )
    parser.add_argument(
        "--deps-offline",
        action="store_true",
        help="Read lockfiles and local cache only for --deps; make zero network calls.",
    )
    parser.add_argument(
        "--deps-cache-dir",
        type=Path,
        default=None,
        help="Override local dependency cache directory when --deps is enabled.",
    )
    args = parser.parse_args(argv)
    if not args.deps and (args.deps_offline or args.deps_cache_dir is not None):
        parser.error("--deps-offline and --deps-cache-dir require --deps")

    resolved_fonts_dir = args.fonts_dir.resolve() if args.fonts_dir else None
    resolved_cache = args.font_cache.resolve() if args.font_cache else None
    _font_css, font_note = resolve_embedded_font_css(
        fontset=args.fontset, font_cache=resolved_cache, fonts_dir=resolved_fonts_dir
    )
    deps_opts: DepsOptions | None = None
    if args.deps:
        from vizz.deps.models import DepsOptions as _DepsOptions

        deps_opts = _DepsOptions(
            offline=bool(args.deps_offline),
            cache_dir=args.deps_cache_dir.resolve() if args.deps_cache_dir is not None else None,
            use_cargo_metadata=False,
            use_local_git=False,
        )
    dossier = build_dossier_html(
        args.repo.resolve(),
        args.out.resolve(),
        overlay_path=args.overlay.resolve() if args.overlay else None,
        dossier_json_path=args.dossier_json.resolve() if args.dossier_json else None,
        include_github=args.include_github,
        content_mode=cast("ContentMode", args.content_mode),
        include_deps=bool(args.deps),
        deps_options=deps_opts,
        fontset=args.fontset,
        font_cache=resolved_cache,
        fonts_dir=resolved_fonts_dir,
    )
    size_kib = args.out.resolve().stat().st_size / 1024.0
    kpis_raw = dossier.get("kpis")
    kpis: dict[str, Any] = cast("dict[str, Any]", kpis_raw) if isinstance(kpis_raw, dict) else {}
    pop_raw = dossier.get("population")
    pop_dict: dict[str, Any] | None = (
        cast("dict[str, Any]", pop_raw) if isinstance(pop_raw, dict) else None
    )
    pop_metrics_raw = pop_dict.get("metrics") if pop_dict is not None else None
    pop_metrics: dict[str, Any] | None = (
        cast("dict[str, Any]", pop_metrics_raw) if isinstance(pop_metrics_raw, dict) else None
    )
    ign_note = ""
    if pop_metrics is not None:
        ign_raw = pop_metrics.get("ignored")
        ign_dict: dict[str, Any] | None = (
            cast("dict[str, Any]", ign_raw) if isinstance(ign_raw, dict) else None
        )
        if ign_dict is not None and int(ign_dict.get("files", 0)) > 0:
            ign_note = f" (+{int(ign_dict['files'])} ignored)"
    gh_pulls_raw = dossier.get("githubPulls")
    gh_pulls_dict: dict[str, Any] | None = (
        cast("dict[str, Any]", gh_pulls_raw) if isinstance(gh_pulls_raw, dict) else None
    )
    pr_note = ""
    if gh_pulls_dict is not None and gh_pulls_dict.get("available"):
        pulls_list = gh_pulls_dict.get("pulls")
        if isinstance(pulls_list, list):
            pr_note = f", {len(cast('list[Any]', pulls_list))} open PRs"
    print(
        f"Dossier built ({dossier.get('schema', 'vizz.dossier')}): {args.out} "
        f"({size_kib:.1f} KiB, {font_note}, "
        f"{kpis.get('totalFiles', 0)} files{ign_note}, {kpis.get('totalSymbols', 0)} symbols, "
        f"{len(dossier.get('packages') or [])} packages, "
        f"{len(dossier.get('annotations') or [])} spatial annotations, "
        f"{kpis.get('codeEdges', 0)} code edges, "
        f"{kpis.get('codeCycles', 0)} code cycles{pr_note})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
