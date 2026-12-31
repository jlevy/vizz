#!/usr/bin/env python3
"""Assemble the 14-plate Repository Visualization Atlas into a single
self-contained, zero-dependency standalone HTML file."""

from __future__ import annotations

import argparse
import base64
import gzip
import json
import re
from collections.abc import Sequence
from pathlib import Path

from vizz import atlas_data, extract_fdu_graph
from vizz.atomic_write import write_text_atomic
from vizz.html_assets import (
    CSS_LAYERS as CSS_LAYERS,
)
from vizz.html_assets import (
    WEB_DIR as WEB_DIR,
)
from vizz.html_assets import (
    build_embedded_font_css as build_embedded_font_css,
)
from vizz.html_assets import (
    discover_fonts_dir as discover_fonts_dir,
)
from vizz.html_assets import (
    escape_json_script as escape_json_script,
)
from vizz.html_assets import (
    load_atlas_css as load_atlas_css,
)
from vizz.html_assets import (
    resolve_embedded_font_css as resolve_embedded_font_css,
)

HERE = Path(__file__).resolve().parent
REPO_ROOT = Path.cwd()

DEFAULT_OUT_PATH = Path.cwd() / "dist" / "vizz-atlas.html"
DEFAULT_FIXTURES_DIR = Path.cwd() / "fixtures"


HTML_TEMPLATE = """<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>An Atlas of High-Density Repository Visualizations</title>
<style>
__CSS__
</style>
</head>
<body>

<header class="deck">
  <div class="deck-row">
    <div class="brand">
      <span class="brand-badge">14</span>
      <span>Repository Visualization Atlas</span>
    </div>

    <div class="seg" role="group" aria-label="Switch dataset">
      <button type="button" class="seg-btn is-active" data-ds="fdu_full">
        <span class="dot" style="background:var(--mb-rust)"></span>
        <span>fdu Full Repo (__FDU_FULL_BADGE__)</span>
      </button>
      <button type="button" class="seg-btn" data-ds="fdu_crates">
        <span class="dot" style="background:var(--mb-python)"></span>
        <span>fdu Core crates/ (__FDU_CRATES_BADGE__)</span>
      </button>
      <button type="button" class="seg-btn" data-ds="lean_full">
        <span class="dot" style="background:var(--mb-lean)"></span>
        <span>Lean 4 Repo (__LEAN_BADGE__)</span>
      </button>
    </div>

    <div class="ctl-group" style="margin-left:auto">
      <span class="ctl-lbl">Color Axis</span>
      <select class="select" id="sel-color">
        <option value="group" selected>Subsystem / Domain</option>
        <option value="filetype">File Type</option>
        <option value="cat">Category (Code, Docs, Data)</option>
        <option value="heat">Coupling (Fan-In / Fan-Out)</option>
        <option value="time">Git Recency (File Age)</option>
        <option value="status">Cycles and Alerts</option>
      </select>
      <span class="ctl-lbl">Preview Detail</span>
      <select class="select" id="sel-lod" title="Resolution threshold for micro-text versus sketch lines on thumbnails and minimaps">
        <option value="retina" selected>Retina Text</option>
        <option value="ultra">Ultra Micro</option>
        <option value="sketch">Editorial Sketch</option>
      </select>
      <button type="button" class="btn" id="btn-vizdoc-lod" hidden title="Open preview detail and telemetry inspector">⚙ Inspector</button>
      <button type="button" class="btn" id="btn-theme">☾ Dark</button>
    </div>
  </div>

  <div class="deck-row">
    <div class="ctl-group">
      <span class="ctl-lbl">Categories</span>
      <button type="button" class="cat-pill is-on" data-cat="code"><span class="dot" style="background:var(--ft-code)"></span>Code</button>
      <button type="button" class="cat-pill is-on" data-cat="test"><span class="dot" style="background:var(--ft-jsonl)"></span>Tests</button>
      <button type="button" class="cat-pill is-on" data-cat="doc"><span class="dot" style="background:var(--ft-md)"></span>Docs</button>
      <button type="button" class="cat-pill is-on" data-cat="data"><span class="dot" style="background:var(--ft-yaml)"></span>Data</button>
      <button type="button" class="cat-pill is-on" data-cat="other"><span class="dot" style="background:var(--ft-text)"></span>Other</button>
    </div>

    <div class="time-ctl">
      <span class="ctl-lbl">Timeline</span>
      <button type="button" class="btn" id="btn-play">▶ Play History</button>
      <input type="range" id="time-slider" min="4" max="100" value="100" />
      <span class="time-readout" id="time-readout">All Time</span>
    </div>
  </div>
</header>

<main class="page">
  <section class="hero">
    <div class="eyebrow">14 Plates · Code Graphs, Documents, Data, and Git History</div>
    <h1>An Atlas of High-Density Repository Visualizations</h1>
    <p>
      Each plate plots all __FDU_FULL_FILES__ files and __FDU_FULL_SYMS__ symbols in the repository
      (with git timestamps, parsed Markdown outlines, and JSON/TOML schemas), alongside a
      __LEAN_FILES__-file, __LEAN_DECLS__-declaration Lean 4 repository.
      Hover a file on any plate to preview its document page, schema summary, or symbol outline, and click to open the full reader.
    </p>

    <div class="axis-ribbon">
      <div class="axis-card"><strong>1. Size and Complexity</strong><span>Line counts, byte size, symbol density, and proof depth across every file.</span></div>
      <div class="axis-card"><strong>2. Code, Docs, and Data</strong><span>Category filters and distinct visual encodings for source code, prose, and structured data.</span></div>
      <div class="axis-card"><strong>3. File Previews</strong><span>Markdown page outlines, JSON/TOML schema cards, and scrollable code previews on hover.</span></div>
      <div class="axis-card"><strong>4. Multi-Scale Coupling</strong><span>Switch between system zones, subsystems, files, and transitive dependency reach.</span></div>
      <div class="axis-card"><strong>5. Timestamps and History</strong><span>Git creation and edit timestamps driving timeline playback and streamgraph scrubbing.</span></div>
      <div class="axis-card"><strong>6. System Boundaries</strong><span>Architectural zones, interface ports, strongly connected components, and unproven Lean lemmas.</span></div>
    </div>

    <div class="dist-box" id="dist-box" aria-label="Active dataset file-type distribution">
      <div class="dist-bar" id="dist-bar"></div>
      <div class="dist-legend" id="dist-legend"></div>
    </div>

    <nav class="jump-strip" id="jump-strip" aria-label="Jump to plate"></nav>
  </section>

  <div class="plates-stack" id="plates-stack"></div>
</main>

<!-- Anchored file preview and click-to-open hover panel -->
<div class="hover-panel" id="hover-panel">
  <div class="hover-thumb-col is-empty" id="hover-thumb-col" role="button" tabindex="0" title="Click thumbnail to open full file reader">
    <div class="hover-thumb-frame">
      <canvas id="hover-thumb-canvas" width="164" height="250"></canvas>
      <div class="hover-thumb-overlay">⊕ Open Reader</div>
    </div>
    <div class="hover-thumb-cap" id="hover-thumb-cap"></div>
    <div class="hover-thumb-zoom-cta" id="hover-thumb-cta">Click thumbnail to read</div>
  </div>
  <div class="hover-text-col">
    <div class="ht-top-row">
      <div class="ht-title" id="ht-title"></div>
      <div class="ht-pin-row">
        <span class="ht-pin-badge" id="ht-pin-badge">Pinned</span>
        <button type="button" class="ht-unpin-btn" id="ht-unpin-btn" title="Unpin preview (Esc)">&times;</button>
      </div>
    </div>
    <div class="ht-path" id="ht-path"></div>
    <div class="ht-meta" id="ht-meta"></div>
    <div class="ht-actions" id="ht-actions">
      <button type="button" class="btn ht-zoom-btn" id="ht-zoom-btn">⊕ Open Full File</button>
    </div>
  </div>
</div>

<!-- Continuous FLIP-Expanded Full-Height Source / Document / Data Reader -->
<div class="reader-bg" id="reader-bg">
  <div class="reader-card" id="reader-card" role="dialog" aria-modal="true" aria-label="Full file content reader">
    <div class="reader-head">
      <div style="min-width:0">
        <div class="reader-title-row">
          <span class="reader-fam-pill" id="reader-fam-pill"></span>
          <span class="reader-title" id="reader-title"></span>
        </div>
        <div class="reader-path" id="reader-path"></div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
        <span class="reader-stats" id="reader-stats"></span>
        <button type="button" class="btn" id="reader-close">✕ Close (Esc)</button>
      </div>
    </div>
    <div class="reader-body is-ribbon" id="reader-body">
      <div class="reader-minimap-col" id="reader-minimap-col">
        <div class="reader-minimap-bar">
          <div class="rail-mode-seg" role="group" aria-label="Minimap overview mode">
            <button type="button" class="rail-mode-btn" id="rail-mode-fit" aria-pressed="false" title="Toggle whole-file Fit overview">Fit</button>
          </div>
          <div style="display:inline-flex;align-items:center;gap:3px">
            <select class="minimap-lod-sel" id="reader-lod-sel" aria-label="Minimap text resolution">
              <option value="retina">Retina</option>
              <option value="ultra">Ultra</option>
              <option value="sketch">Sketch</option>
            </select>
            <button type="button" class="rail-icon-btn" id="reader-lod-drawer-btn" hidden title="Tune preview detail and view telemetry">⚙</button>
          </div>
        </div>
        <div class="rail-zoom-bar" id="rail-zoom-bar">
          <button type="button" class="rail-zbtn" id="ribbon-z-out" title="Zoom out minimap">&minus;</button>
          <input type="range" class="rail-zslider" id="ribbon-z-slider" min="15" max="85" value="20" aria-label="Minimap zoom percent" />
          <button type="button" class="rail-zbtn" id="ribbon-z-in" title="Zoom in minimap">+</button>
          <span class="rail-zpct" id="ribbon-z-pct">20%</span>
        </div>
        <div class="reader-minimap-wrap" id="reader-minimap-wrap" style="display:none" title="Click or drag anywhere on the minimap overview to scroll">
          <canvas id="reader-minimap-canvas"></canvas>
          <div class="reader-minimap-vp" id="reader-minimap-vp"></div>
        </div>
        <div class="reader-ribbon-host" id="reader-ribbon-host" title="Synchronized file minimap · Click/drag to jump · ⌘/Ctrl+Wheel to zoom"></div>
      </div>
      <div class="reader-main" id="reader-main"></div>
      <aside class="reader-side" id="reader-side"></aside>
    </div>
  </div>
</div>

<!-- Collapsible Preview Detail & Telemetry Inspector Drawer (visible via ?debug=1) -->
<aside class="vizdoc-drawer" id="vizdoc-drawer" hidden aria-label="Preview detail and performance inspector">
  <div class="vd-head">
    <div>
      <div class="vd-title">Preview Detail &amp; Telemetry Inspector</div>
      <div class="vd-sub" id="vd-dpr-readout">physPx = cssPx &times; zoom &times; dpr</div>
    </div>
    <button type="button" class="ht-unpin-btn" id="vd-close-btn" title="Close inspector">&times;</button>
  </div>
  <div class="vd-presets" role="group" aria-label="Preview detail presets">
    <button type="button" class="btn vd-preset-btn is-active" data-vd-preset="retina">Retina Text</button>
    <button type="button" class="btn vd-preset-btn" data-vd-preset="ultra">Ultra Micro</button>
    <button type="button" class="btn vd-preset-btn" data-vd-preset="sketch">Editorial Sketch</button>
  </div>
  <div class="vd-sliders" id="vd-sliders"></div>
  <div class="vd-telemetry" id="vd-telemetry"></div>
</aside>

<!-- Full-Screen Plate Focus Modal -->
<div class="modal-bg" id="modal-bg" role="dialog" aria-modal="true" aria-label="Plate focus view">
  <div class="modal-card">
    <div class="modal-head">
      <div>
        <div style="font-size:17px;font-weight:700" id="modal-title"></div>
        <div style="font-size:12px;color:var(--text-muted)" id="modal-sub"></div>
      </div>
      <div style="display:flex;align-items:center;gap:8px">
        <div id="modal-tools" style="display:inline-flex;gap:6px"></div>
        <button type="button" class="btn" id="modal-close">✕ Close (Esc)</button>
      </div>
    </div>
    <div class="modal-stage" id="modal-stage"></div>
  </div>
</div>

<script id="atlas-data" type="application/json">__DATA_JSON__</script>
<script id="atlas-content-gz" type="application/gzip+base64">__CONTENT_GZ__</script>
<script>
__JS__
</script>
</body>
</html>
"""


def build_atlas(
    *,
    out_path: Path = DEFAULT_OUT_PATH,
    fixtures_dir: Path = DEFAULT_FIXTURES_DIR,
    repo_root: Path = REPO_ROOT,
    fontset: str | Path | None = None,
    font_cache: Path | None = None,
    fonts_dir: Path | None = None,
    refresh_fixtures: bool = False,
    content_mode: str = "full",
    use_fdu: bool = True,
) -> Path:
    """Build the self-contained 14-plate HTML atlas atomically."""
    if content_mode not in ("full", "none"):
        raise ValueError(f"Invalid content_mode {content_mode!r}; expected 'full' or 'none'")

    needed = (fixtures_dir / "fdu-repo.graph.json", fixtures_dir / "fdu-crates.graph.json")
    if refresh_fixtures or not all(p.is_file() for p in needed):
        extract_fdu_graph.extract_all(repo_root=repo_root, out_dir=fixtures_dir, use_fdu=use_fdu)

    datasets = atlas_data.build_all(fixtures_dir=fixtures_dir, repo_root=repo_root)
    content_gz_b64 = ""
    archive_count = 0
    if content_mode == "full":
        archive = atlas_data.build_content_archive(datasets, repo_root=repo_root)
        archive_count = len(archive)
        raw_archive = json.dumps(archive, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        content_gz_b64 = base64.b64encode(
            gzip.compress(raw_archive, compresslevel=4, mtime=0)
        ).decode("ascii")

    font_css, font_note = resolve_embedded_font_css(
        fontset=fontset, font_cache=font_cache, fonts_dir=fonts_dir
    )
    # Place compiled fontset CSS after load_atlas_css() so its :root font stacks and
    # calibrated weight/scale tokens cleanly override tokens.css defaults.
    css = load_atlas_css(WEB_DIR) + ("\n\n" + font_css if font_css else "")
    js_files = (
        "vizdoc.js",
        "viz_canvas.js",
        "tooltip_dock.js",
        "canvas_motion.js",
        "atlas_shell.js",
        "code_river.js",
        "atlas_views_a.js",
        "atlas_views_b.js",
        "atlas_views_c.js",
        "atlas_views_d.js",
        "atlas_app.js",
    )
    js = "\n\n".join((WEB_DIR / fn).read_text(encoding="utf-8") for fn in js_files)
    data_json = escape_json_script(json.dumps(datasets, separators=(",", ":")))

    sf = datasets["fdu_full"]["stats"]
    sc = datasets["fdu_crates"]["stats"]
    sl = datasets["lean_full"]["stats"]

    if "</style" in css.lower():
        raise ValueError("Embedded CSS contains a closing </style tag sequence")
    if "</script" in js.lower():
        raise ValueError("Embedded JS contains a closing </script tag sequence")

    repl_map = {
        "__CSS__": css,
        "__DATA_JSON__": data_json,
        "__CONTENT_GZ__": content_gz_b64,
        "__JS__": js,
        "__FDU_FULL_BADGE__": f"{sf['files']:,}f · {sf['symbols']:,} syms",
        "__FDU_CRATES_BADGE__": f"{sc['files']:,}f · {sc['symbols']:,} syms",
        "__LEAN_BADGE__": f"{sl['files']:,}f · {sl['symbols']:,} decls",
        "__FDU_FULL_FILES__": f"{sf['files']:,}",
        "__FDU_FULL_SYMS__": f"{sf['symbols']:,}",
        "__LEAN_FILES__": f"{sl['files']:,}",
        "__LEAN_DECLS__": f"{sl['symbols']:,}",
    }

    for tok in repl_map:
        if HTML_TEMPLATE.count(tok) != 1:
            raise ValueError(f"Expected template placeholder {tok} exactly once")

    # Single-pass substitution prevents repo content (e.g. a symbol named __JS__)
    # from being re-scanned by subsequent placeholder replacements.
    token_re = re.compile("|".join(re.escape(tok) for tok in repl_map))
    html = token_re.sub(lambda m: repl_map[m.group(0)], HTML_TEMPLATE)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    write_text_atomic(out_path, html, encoding="utf-8")
    content_note = (
        f"{archive_count:,} full files gzipped ({len(content_gz_b64) / 1024:.0f} KiB b64)"
        if archive_count
        else "outline-only"
    )
    print(
        f"Atlas built: {out_path} ({len(html.encode('utf-8')) / 1024:.1f} KiB raw, {content_note}, {font_note})"
    )
    return out_path


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Build the 14-plate Repository Visualization Atlas."
    )
    parser.add_argument(
        "--out", type=Path, default=DEFAULT_OUT_PATH, help="Output standalone HTML path."
    )
    parser.add_argument(
        "--fixtures-dir",
        type=Path,
        default=DEFAULT_FIXTURES_DIR,
        help="Directory for extracted graph JSON fixtures.",
    )
    parser.add_argument(
        "--repo-root", type=Path, default=REPO_ROOT, help="Repository root to extract and inspect."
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
        help="Deprecated KPress-only WOFF2 fallback directory (prefer --fontset + `vizz fonts pull`).",
    )
    parser.add_argument(
        "--refresh-fixtures",
        action="store_true",
        help="Re-extract fdu-repo and fdu-crates fixtures before building.",
    )
    parser.add_argument(
        "--content-mode",
        choices=("full", "none"),
        default="full",
        help="Embed gzipped full text of all repo files ('full', default) or skip archive ('none').",
    )
    args = parser.parse_args(argv)

    build_atlas(
        out_path=args.out,
        fixtures_dir=args.fixtures_dir,
        repo_root=args.repo_root,
        fontset=args.fontset,
        font_cache=args.font_cache,
        fonts_dir=args.fonts_dir,
        refresh_fixtures=args.refresh_fixtures,
        content_mode=args.content_mode,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
