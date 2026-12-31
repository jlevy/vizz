#!/usr/bin/env python3
"""Build the standalone offline Mathlib4 Multi-Granularity & Code River Atlas HTML.

Reuses the shared OKLCH design system (atlas.css), VizDoc (vizdoc.js), standalone
CodeRiver (code_river.js), and the 6 Mathlib4 plates (mathlib4_views_a.js,
mathlib4_views_b.js, mathlib4_app.js). Writes atomically via scripts/atomic_write.py.
"""

from __future__ import annotations

import argparse
import json
import re
from collections.abc import Sequence
from pathlib import Path

from vizz import extract_mathlib4
from vizz.atomic_write import write_text_atomic
from vizz.html_assets import (
    WEB_DIR as WEB_DIR,
)
from vizz.html_assets import (
    escape_json_script,
    load_atlas_css,
    resolve_embedded_font_css,
)

HERE = Path(__file__).resolve().parent


MATHLIB_EXTRA_CSS = """
/* Mathlib4 Atlas minimal extensions on top of shared atlas.css.
 * Page framing (.deck, .deck-row, .page, .hero, .dist-box, .jump-strip,
 * .plates-stack, .plate, .plate-head, .plate-toolbar, .plate-stage),
 * anchored tooltips (.hover-panel, .hover-thumb-col, .hover-text-col),
 * modals (.modal-head), and the VizDoc reader (.reader-head, .reader-body,
 * .reader-minimap-col, .reader-ribbon-host) all reuse atlas.css verbatim.
 */
.dist-seg {
  cursor: pointer;
}
button.dist-item {
  appearance: none;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--radius-tag);
  padding: 2px 6px;
  font-family: var(--font-sans);
  font-size: 12px;
  cursor: pointer;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    color var(--transition-fast);
}
button.dist-item:hover {
  background: var(--hover-bg);
  border-color: var(--border);
}
button.dist-item.is-active {
  background: var(--accent-soft);
  border-color: var(--accent-border);
  color: var(--accent);
}
.hover-panel {
  max-width: min(536px, calc(100vw - 20px));
}
.hover-text-col {
  min-width: 220px;
  max-width: min(356px, calc(100vw - 24px));
}
.ht-path {
  word-break: normal;
  overflow-wrap: anywhere;
}
.ht-path:empty {
  display: none;
}
.code-reader {
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.5;
  padding: 12px 14px;
}
.code-ln-row {
  display: flex;
  gap: 12px;
  white-space: pre;
}
.code-ln-num {
  width: 44px;
  text-align: right;
  color: var(--text-muted);
  user-select: none;
  flex-shrink: 0;
}
.lean-plain-pre {
  margin: 0;
  padding: 14px 16px;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.48;
  white-space: pre;
  overflow-x: auto;
}
"""

HTML_TEMPLATE = """<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Mathlib4 Code River &amp; Multi-Granularity Atlas · 6 Full-Scale Lean 4 Plates</title>
<style>
__BASE_CSS__
__FONTS_CSS__
__EXTRA_CSS__
</style>
</head>
<body>

<header class="deck">
  <div class="deck-row">
    <div class="brand">
      <span class="brand-badge">6</span>
      <span>Mathlib4 Code River &amp; Multi-Granularity Atlas</span>
    </div>

    <div class="time-ctl" style="margin-left:auto">
      <span class="ctl-lbl">Timeline</span>
      <button type="button" id="time-play-btn" class="btn">▶ Play History</button>
      <input type="range" id="time-slider" min="2" max="100" value="100" aria-label="Historical month scrubber" />
      <span id="time-label" class="time-readout" style="min-width:136px">Full History</span>
      <button type="button" id="theme-btn" class="btn">☾ Dark</button>
    </div>
  </div>
</header>

<main class="page">
  <section class="hero">
    <div class="eyebrow">Real-World Lean 4 Case Study · Multi-Granularity &amp; Layered ThemeRiver</div>
    <h1>Mathlib4 Code River &amp; Multi-Granularity Atlas</h1>
    <p id="hero-meta">Loading Mathlib4 telemetry…</p>
  </section>

  <div class="dist-box">
    <div id="dist-bar" class="dist-bar" aria-label="Mathematical continent distribution"></div>
    <div id="dist-legend" class="dist-legend"></div>
  </div>

  <nav id="jump-strip" class="jump-strip" aria-label="Jump to plate"></nav>

  <div id="plate-grid" class="plates-stack"></div>
</main>

<div id="hover-panel" class="hover-panel" role="tooltip" aria-live="polite">
  <div id="hover-thumb-col" class="hover-thumb-col is-empty" role="button" tabindex="0" title="Click thumbnail to open full Lean 4 VizDoc Reader">
    <div class="hover-thumb-frame">
      <canvas id="hover-thumb-canvas" width="156" height="232"></canvas>
      <div class="hover-thumb-overlay">⊕ Read Source</div>
    </div>
    <div id="hover-thumb-cap" class="hover-thumb-cap">LEAN 4</div>
    <div class="hover-thumb-zoom-cta">Click thumbnail to read</div>
  </div>
  <div class="hover-text-col">
    <div id="ht-title" class="ht-title"></div>
    <div id="ht-path" class="ht-path"></div>
    <div id="ht-meta" class="ht-meta"></div>
  </div>
</div>

<div id="modal-bg" class="modal-bg" role="dialog" aria-modal="true">
  <div class="modal-card">
    <div class="modal-head">
      <h3 id="modal-title" style="margin:0;font-family:var(--font-serif);font-size:17px"></h3>
      <button type="button" id="modal-close-btn" class="btn">✕ Close (Esc)</button>
    </div>
    <div id="modal-stage" class="modal-stage"></div>
  </div>
</div>

<div id="reader-bg" class="reader-bg">
  <div id="reader-card" class="reader-card" role="dialog" aria-modal="true" aria-label="Full Lean 4 file content reader">
    <div class="reader-head">
      <div style="min-width:0">
        <div class="reader-title-row">
          <span class="reader-fam-pill" style="color:var(--mb-lean);border-color:var(--lean-border);background:var(--lean-soft)">LEAN 4</span>
          <span id="reader-title" class="reader-title"></span>
        </div>
        <div id="reader-path" class="reader-path"></div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;flex-wrap:wrap">
        <span id="reader-stats" class="reader-stats"></span>
        <button type="button" id="reader-close-btn" class="btn">✕ Close (Esc)</button>
      </div>
    </div>
    <div id="reader-body" class="reader-body is-ribbon">
      <aside class="reader-minimap-col">
        <div class="reader-minimap-bar">
          <div class="rail-mode-seg" role="group" aria-label="Left rail scale mode">
            <button type="button" id="reader-rail-fit-btn" class="rail-mode-btn" title="L2 FitStrip: whole file fitted monotonically">Fit</button>
            <button type="button" id="reader-rail-ribbon-btn" class="rail-mode-btn is-active" title="L3 TileRibbon: virtualized 512px Retina zoomable ribbon">Ribbon</button>
          </div>
          <button type="button" id="reader-rail-mode-btn" class="rail-icon-btn" title="Toggle L2 FitStrip / L3 TileRibbon">L3</button>
        </div>
        <div id="reader-zoom-bar" class="rail-zoom-bar">
          <input type="range" id="reader-zoom-slider" class="rail-zslider" min="18" max="80" value="42" aria-label="Ribbon zoom" />
          <span id="reader-zoom-val" class="rail-zpct">42%</span>
        </div>
        <div id="reader-fit-wrap" class="reader-minimap-wrap" style="display:none">
          <canvas id="reader-fit-canvas"></canvas>
          <div class="reader-minimap-vp" id="reader-fit-vp"></div>
        </div>
        <div id="reader-ribbon-host" class="reader-ribbon-host" title="Scrollable virtualized 512px Retina TileRibbon · Click to jump"></div>
      </aside>
      <div id="reader-main" class="reader-main"></div>
      <aside id="reader-side" class="reader-side"></aside>
    </div>
  </div>
</div>

<script id="mathlib4-data" type="application/json">__DATA_JSON__</script>
<script id="mathlib4-content-gz" type="application/gzip+base64">__CONTENT_GZ_B64__</script>
<script>
__JS_BUNDLE__
</script>
</body>
</html>
"""


def _guard_inline_asset(tag: str, text: str, label: str) -> str:
    if re.search(rf"</{tag}\b", text, re.IGNORECASE):
        raise ValueError(f"Inline {label} asset must not contain </{tag}> closing sequence")
    return text


def build_mathlib4_atlas(
    *,
    out_path: Path,
    data_json_path: Path | None = None,
    mathlib_repo: Path | None = None,
    fontset: str | Path | None = None,
    font_cache: Path | None = None,
    fonts_dir: Path | None = None,
    max_embed_files: int = 180,
) -> Path:
    if data_json_path is None:
        if mathlib_repo is None:
            raise ValueError("Provide either --data-json or --mathlib-repo")
        data_json_path = out_path.parent / "mathlib4-data.json"
        extract_mathlib4.extract_mathlib4(
            mathlib_repo, data_json_path, max_embed_files=max_embed_files
        )

    raw_data = data_json_path.read_text(encoding="utf-8")
    # Validate JSON parses cleanly before embedding
    json.loads(raw_data)

    arch_path = data_json_path.with_suffix(".content.gz.b64")
    content_gz_b64 = arch_path.read_text(encoding="ascii").strip() if arch_path.is_file() else ""
    if content_gz_b64 and not re.fullmatch(r"[A-Za-z0-9+/=\s]+", content_gz_b64):
        raise ValueError(f"Invalid base64 characters in content archive: {arch_path.name}")
    content_gz_b64 = _guard_inline_asset("script", content_gz_b64, "content archive")

    fonts_css, font_desc = resolve_embedded_font_css(
        fontset=fontset, font_cache=font_cache, fonts_dir=fonts_dir
    )
    fonts_css = _guard_inline_asset("style", fonts_css, "embedded fonts css")
    base_css = _guard_inline_asset("style", load_atlas_css(WEB_DIR), "atlas.css")
    extra_css = _guard_inline_asset("style", MATHLIB_EXTRA_CSS, "mathlib extra css")

    js_files = [
        "vizdoc.js",
        "viz_canvas.js",
        "tooltip_dock.js",
        "canvas_motion.js",
        "atlas_shell.js",
        "code_river.js",
        "mathlib4_views_a.js",
        "mathlib4_views_b.js",
        "mathlib4_app.js",
    ]
    js_parts = [
        _guard_inline_asset("script", (WEB_DIR / fn).read_text(encoding="utf-8"), fn)
        for fn in js_files
    ]
    js_bundle = "\n\n".join(js_parts)

    replacements = {
        "__FONTS_CSS__": fonts_css,
        "__BASE_CSS__": base_css,
        "__EXTRA_CSS__": extra_css,
        "__DATA_JSON__": escape_json_script(raw_data),
        "__CONTENT_GZ_B64__": content_gz_b64,
        "__JS_BUNDLE__": js_bundle,
    }
    for tok in replacements:
        if HTML_TEMPLATE.count(tok) != 1:
            raise ValueError(f"Expected template placeholder {tok} exactly once")

    token_re = re.compile("|".join(re.escape(k) for k in replacements))
    html = token_re.sub(lambda m: replacements[m.group(0)], HTML_TEMPLATE)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    write_text_atomic(out_path, html, encoding="utf-8")
    print(
        f"Mathlib4 Atlas built: {out_path} ({len(html.encode('utf-8')) / 1024:.1f} KiB raw, "
        f"data {len(raw_data.encode('utf-8')) / 1024:.1f} KiB, "
        f"gz {len(content_gz_b64) / 1024:.1f} KiB b64, {font_desc})"
    )
    return out_path


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Build standalone offline Mathlib4 Code River & Multi-Granularity Atlas HTML."
    )
    parser.add_argument(
        "--data-json", type=Path, default=None, help="Pre-extracted mathlib4-data.json path."
    )
    parser.add_argument(
        "--mathlib-repo",
        type=Path,
        default=None,
        help="Path to local leanprover-community/mathlib4 checkout.",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path.cwd() / "dist" / "mathlib4-atlas.html",
        help="Output standalone HTML path.",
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
        help="Optional local font cache directory.",
    )
    parser.add_argument(
        "--fonts-dir",
        type=Path,
        default=None,
        help="Deprecated KPress-only WOFF2 fallback directory.",
    )
    parser.add_argument(
        "--max-embed",
        type=int,
        default=180,
        help="Max flagship .lean source files to embed gzipped.",
    )
    args = parser.parse_args(argv)

    if args.data_json is None and args.mathlib_repo is None:
        parser.error("Provide either --data-json or --mathlib-repo")

    build_mathlib4_atlas(
        out_path=args.out,
        data_json_path=args.data_json,
        mathlib_repo=args.mathlib_repo,
        fontset=args.fontset,
        font_cache=args.font_cache,
        fonts_dir=args.fonts_dir,
        max_embed_files=args.max_embed,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
