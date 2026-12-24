# Feature: VizDoc Multi-Scale Retina Document Rendering

**Date:** 2026-12-23 (last updated 2026-12-24)

**Author:** fdu project

**Status:** Completed

## Overview

Large repositories contain Markdown specifications, architectural guides, structured
data, and multi-thousand-line source files that readers need to inspect across several
scales: as dense cards on a whole-repository contact sheet, as anchored hover previews,
as scrollable high-density overviews, and as full native reading views.
Current miniature rendering jumps directly from a whole-document fit strip (squeezing
hundreds of lines into a narrow thumbnail) to a full-size DOM document, relies on
separate ad hoc parsers per view, and redraws contact-sheet cards per frame without
bounded GPU caching.

This plan specifies **VizDoc**, a systematic five-scale Retina document rendering engine
built on one semantic **DisplayList** IR (`vizdoc-ir/1`) and a **physical-pixel
Level-of-Detail (LOD) policy** (`physPx = cssFontPx * zoom * dpr`). Each **`VizDoc`**
binds one document across five named scales—**`Mark`**, **`Card`**, **`FitStrip`**,
**`TileRibbon`** (virtualized `512 px` Retina tiles with zero line-sampling loss), and
**`DomReader`** (full native DOM)—within strict, measured browser frame-time, DOM-node,
and GPU VRAM budgets.

**Exploration and Portability Boundary:** All of VizDoc is built and verified end to end
inside `explorations/code-viz-atlas/` as a strictly self-contained, zero-dependency
module (`vizdoc.js`) with pluggable content, theme, and LOD interfaces and zero coupling
to `fdu-core` internals or the 13 atlas plate renderers.
VizDoc may remain contained inside `fdu`, be extracted into a standalone package, or be
adopted by `metabrowser` as a plugin once validated.

Work proceeds in three phases with an explicit visual review gate before locking
architecture:

1. **Phase 1 (Prototype and Visual Review Gate):** Build and benchmark the complete
   five-scale `VizDoc` engine inside `explorations/code-viz-atlas/`, visually verify
   Retina captures across real small, medium, and 10,000+ line files, open the live
   prototype in the browser, and pause for user visual review.
2. **Phase 2 (Architecture Specification):** Incorporate Phase 1 visual feedback and
   empirical Chromium and WebKit measurements into a durable architecture specification
   pinning the `vizdoc-ir/1` schema, physical-pixel `LodPolicy` contract, memory and
   tile budgets, and standalone / `metabrowser`-plugin integration boundaries.
3. **Phase 3 (Production Implementation and Hardening):** Implement every visual,
   ergonomic, and performance improvement surfaced in Phases 1 and 2, harden Chromium
   and WebKit edge cases, expand structural contract tests, and finalize
   extraction-ready packaging.

## Goals

- **Continuous multi-scale document zoom (`L0` to `L4`):** Bind one coherent
  **`VizDoc`** object across five named scales—`Mark` (`< 28 px`), `Card` (`36–130 px`,
  packed in a shared `CardAtlas`), `FitStrip` (`130–200 px`), `TileRibbon`
  (`180–460 px`, virtualized `512 px` `RetinaTile`s), and `DomReader`
  (`>= 520 px`)—without blank voids, dropped regions, or abrupt structural jumps.
- **Single semantic `DisplayList` IR (`vizdoc-ir/1`):** Parse each file once into
  `MetaField[]`, monotonic `DocBlock[]` carrying exact `[lineStart, lineEnd]` line
  spans, and a `Float32Array` `LineIndex`, shared across `L1`–`L4` for `O(log B)`
  bidirectional `LineWindow` synchronization (`<= 0.5%` viewport alignment error) across
  Markdown, source code (Rust, Python, TypeScript, JavaScript, Lean 4), and structured
  data (JSON, JSONL, TOML, YAML).
- **Physical-pixel, independently customizable per-element `LodPolicy`:** Express
  resolution thresholds in physical device pixels (`physPx = cssFontPx * zoom * dpr`)
  with smooth cross-fade ramps (`omit -> sketch -> blend -> text`) and independent
  `ElementRule` controls for document titles (H1), section headings (H2 and H3), YAML
  frontmatter metadata, tables, diagrams and images, prose paragraphs, and source code
  lines.
- **Measured, bounded browser resource consumption:** Respect the empirical Chromium and
  macOS WebKit cost model—eliminating quadratic CSS wrapping, bounding appended DOM
  `TextChunk`s to WebKit’s `65,536` UTF-16 code-unit threshold, avoiding
  `ctx.measureText()` binary searches and `ctx.font` churn inside Canvas2D loops,
  staying under browser single-canvas `16,384 px` device-pixel ceilings, and enforcing
  explicit GPU VRAM caps through `SurfaceBudget` with deterministic LRU eviction.
- **Native ergonomics preserved at `L4` (`DomReader`):** Keep the full reading surface
  in native HTML and DOM so browser find-in-page, drag selection, copy, accessibility,
  and print continue to work; confine Canvas2D rendering strictly to sub-reading scales
  (`L0`–`L3`).
- **Standalone and plugin-ready packaging:** Keep `vizdoc.js` decoupled from `fdu` and
  atlas globals (accepting plain `{ id, name, path, kind, ft, loc, meta }` descriptors,
  a pluggable `contentProvider`, and a `theme` palette) so it can stay contained here,
  extract into its own package, or drop into `metabrowser` as a plugin.
- **Incremental, always-working commits:** Land each passing milestone cleanly in Git
  history with verified tests and CI so no working visual piece is ever lost.

## Non-Goals

- Replacing native DOM source, Markdown, diff, or table views in `metabrowser` with a
  Canvas2D text editor.
- Adding runtime dependencies, crates, or build features to `fdu-core`, `fdu`, or
  `fdu-py`. VizDoc stays self-contained inside `explorations/code-viz-atlas/`.
- Reimplementing a browser HTML, LaTeX, or Mermaid layout engine inside Canvas2D;
  diagrams and figures render as structured architectural boxes (or cached snapshots
  when available) at `L1`–`L3` and native DOM at `L4`.
- Putting machine-dependent wall-clock timing assertions into CI. Deterministic
  structural contract tests (bounded VRAM, bounded tile counts, bounded DOM nodes,
  monotonic line coverage, zero blank bands) run locally via `test_vizdoc.mjs` and
  `test_atlas.py` during exploration and promote into CI with the module; timing
  benchmarks run locally on real hardware and are recorded alongside measurements.

## Background

### Present State in `explorations/code-viz-atlas/`

The standalone Deep Code and Lean Visualization Atlas on draft PR #502 already proves
several key ingredients:

- A lazily decompressed gzipped content archive (`#atlas-content-gz`, warmed via
  `requestIdleCallback` and `DecompressionStream("gzip")`) embeds 1,419 complete files
  up to 650 KiB each, including 5,623-line Markdown specifications and 10,571-line Rust
  modules (`scan.rs`, `index.rs`).
- Deliberate multi-level object expansion separates hover (`148 px` anchored Tall
  Long-Thumbnail), first-click pin (`is-pinned`), and thumbnail click (FLIP morph into a
  `94 vh` Full-Document Reader).
- `DOC_LOD_PRESETS` (`Retina Text`, `Ultra Micro`, `Editorial Sketch`) with `clipMicro`
  achieves 10/10 non-blank vertical bands and line-accurate minimap viewport alignment
  (`vpAlignErr: 0.001`) using `[data-ln-start]`/`[data-ln-end]` block tags.
- Prominent metadata surfaces in tooltip KPI strips (`.ht-kpis`), Reader headers
  (`.reader-kpi`), and color-coded YAML frontmatter strips (`.md-meta-strip`).

### Five Structural Ceilings to Solve

1. **Duplicate parsing across surfaces:** `atlas_data.py` (`_extract_doc_skeleton`),
   `atlas_views_c.js` (`parseRawDocLines`), and `atlas_app.js` (`renderFullMarkdownHtml`
   and `mountFullCodeViewer`) each parse files separately with different block models.
2. **Missing intermediate zoom scale (`L3` `TileRibbon`):** A `134 px` whole-document
   minimap compresses roughly 25 lines per vertical band on a 5,600-line document.
   Readers cannot zoom smoothly into a scrollable `220–420 px` Retina ribbon to inspect
   every heading, table, figure, and code block across a long file without jumping all
   the way to dozens of full-size screens.
3. **Uncached contact-sheet redraws (`L1` `CardAtlas`):** Plate 02 (`blueprint_wall`)
   draws cards directly each frame during pan and zoom.
   Scaling to 1,000+ detailed Retina cards requires mip-cached shared GPU texture
   atlases with idle rasterization and bounded VRAM.
4. **CSS-pixel LOD cutoffs:** Thresholds expressed in CSS pixels resolve differently on
   `1×` displays than on `2×` or `3×` Retina MacBooks, and binary cutoffs pop abruptly
   instead of cross-fading smoothly across magnification.
5. **Large-file DOM scaling at `L4` (`DomReader`):** `mountFullCodeViewer` inserts
   `<tr>` nodes via 500-line HTML chunks without WebKit text-node bounding
   (`TEXT_NODE_MAX_LENGTH`), and `renderFullMarkdownHtml` mounts all blocks eagerly
   without `content-visibility: auto` deferred layout.

### Empirical Browser Rendering Physics

The design adopts the measured browser cost model recorded in `metabrowser`’s
`docs/arch-large-content-rendering.md`:

- **I/O is not the bottleneck:** Reading 8 MiB locally takes `4.6 ms`; browser layout,
  DOM node count, and GPU backing-store memory are the real ceilings.
- **CSS wrapping one long run is quadratic:** Wrapping a single unwrapped run grows
  roughly `3.9×` per doubling (`43 ms` at 32 KiB, `2.17 s` at 256 KiB, `33.3 s` at 1
  MiB). Natural-line `<pre>` surfaces avoid this path completely.
- **WebKit text-node layout ceiling:** WebKit lays out a single multi-megabyte text node
  `2.5–4.5×` slower than nodes split at `TEXT_NODE_MAX_LENGTH = 65,536` UTF-16 code
  units (its HTML parser’s natural chunk size), while copy, selection, and find work
  seamlessly across adjacent text nodes.
- **Syntax highlighting spends DOM spans and main-thread time:** Highlight.js over 512
  KiB to 2 MiB emits `50,900` to `681,500` `<span>` nodes (`340 ms` to `4.45 s`).
  Bounding highlighted prefixes and degrading uniformly protects responsiveness.
- **Deferred layout via `content-visibility: auto`:** Grouping rendered DOM blocks into
  roughly `128`-line `DomSection`s with explicit `contain-intrinsic-size` reduces 1 MiB
  first paint from `633 ms` to `50 ms` and holds scroll-to-middle on 8 MiB to `105 ms`
  while keeping native find, selection, and print.
- **Canvas2D height and VRAM ceilings:** Single canvases clamp near `16,384–32,767`
  device pixels (`~5,460 CSS px` at `3×` DPR), and raw per-file Retina canvases multiply
  VRAM by `dpr²` (1,000 live `150 × 260 px` canvases at `2×` DPR consume roughly
  `624 MiB` of GPU memory).
  Fixed-size virtualized `RetinaTile`s and shared LRU `CardAtlas` pages eliminate both
  ceilings.

## Design

### Object Graph and Vocabulary

Every container and atomic element in VizDoc has one distinct, non-overlapping noun:

```text
VizDocRegistry (shared across many documents)
 ├─ SurfaceBudget            — Global GPU canvas VRAM cap and LRU evictor
 ├─ CardAtlas                — Shared GPU texture pages for contact sheets
 │   └─ AtlasPage            — One 1024×1024 or 2048×2048 OffscreenCanvas
 │       └─ AtlasSlot        — One packed card rect at a quantized MipStep
 └─ VizDoc (per document)    — Ties one document together across all five scales
     ├─ DisplayList          — Single parsed IR (schema: vizdoc-ir/1)
     │   ├─ MetaField[]      — Elevated metadata KPIs (status, verdict, LOC, sorry)
     │   ├─ DocBlock[]       — Monotonic typed blocks [lineStart, lineEnd]
     │   └─ LineIndex        — Float32Array prefix sums for O(log B) line <-> Y mapping
     ├─ LodPolicy            — Physical-pixel ElementRules (physPx = cssPx * zoom * dpr)
     │   └─ ElementRule[]    — Per-block-kind { sketchPhysPx, textPhysPx, rampPhysPx }
     │                         resolving to RenderState: omit | sketch | blend | text
     ├─ LineWindow           — Canonical sync currency { topLine, bottomLine, totalLines }
     └─ Scale Levels (ordered coarsest to finest):
         ├─ L0: Mark         — (< 28 px) inline OKLCH glyph / swatch
         ├─ L1: Card         — (36–130 px) AtlasSlot reference inside CardAtlas
         ├─ L2: FitStrip     — (130–200 px) whole-doc cached bitmap of merged Bands
         ├─ L3: TileRibbon   — (180–460 px) virtualized scrollable 512 px RetinaTiles
         │                     cached in TileCache keyed by ZoomBucket
         └─ L4: DomReader    — (>= 520 px) native HTML DomSections and TextChunks
```

### The Five VizDoc Scales

| Scale | Width / Zoom | Surface | Caching and Memory Strategy | Target Frame Budget | Primary Role |
| --- | --- | --- | --- | --- | --- |
| **`L0: Mark`** | `< 28 px` | Main Plate Canvas2D | Stateless draw; zero texture allocation | `< 0.5 ms` total | Whole-repo glyphs, strata bricks, scatter marks |
| **`L1: Card`** | `36–130 px` | Shared `CardAtlas` (`OffscreenCanvas` / `<canvas>`) | Discrete `MipStep`s (`1×`, `1.5×`, `2.25×`, `3.5×`); idle-budgeted raster (`<= 6 ms`/frame); `SurfaceBudget` cap `<= 64 MiB` | `~0.5–1.5 ms` blit for 200+ visible cards | Plate 02 contact sheet and zoomable architectural cards |
| **`L2: FitStrip`** | `130–200 px` | Cached Offscreen Bitmap and `LineWindow` Overlay | Monotonic whole-doc fit of priority-merged `Band`s keyed by `(docId, w, h, lodHash, theme)`; LRU cap `<= 8 MiB` | `3–6 ms` cold raster; `< 0.4 ms` scroll overlay | Anchored hover preview and Reader overview rail |
| **`L3: TileRibbon`** | `180–460 px` | Virtualized `512 px` `RetinaTile` Strip | Fixed `512 CSS px` tiles (`<= 1,536` device px at `3×` DPR); `TileCache` LRU `<= 16` tiles (`<= 24 MiB` VRAM); `1` overscan tile each side; geometric `ZoomBucket`s (`1.2×` step) | `2–5 ms` cold tile; `< 0.5 ms` cached scroll and zoom preview | Lossless scrollable, zoomable document ribbon (`0.15× -> 0.85×`) showing every heading, table, figure, and line |
| **`L4: DomReader`** | `>= 520 px` | Native HTML DOM | Markdown grouped in `~128`-line `DomSection`s (`content-visibility: auto` and `contain-intrinsic-size`); code uses single gutter, `TextChunk`s (`<= 65,536` UTF-16 units), and a uniform syntax-highlight ceiling | `< 50 ms` first paint; native 60 fps scroll | Full reading, `⌘F` find-in-page, selection, copy, and print |

### `DisplayList` IR (`vizdoc-ir/1`)

Each inspected document compiles lazily once into an immutable `DisplayList` cached in
`VizDocRegistry` (`MAX_DISPLAY_LISTS = 64`, keyed by `(docId, contentStamp)`). When full
text has not yet loaded, the builder synthesizes a compatible coarse `DisplayList` from
optional summary fields (`doc`, `syms`, `dat`) and upgrades it cleanly once full text
arrives.

- **`meta` (`MetaField[]` and counts):**
  `{ docId, path, kind ("doc" | "code" | "data"), ft, totalLines, byteLen, fields: [{ key, value, tone }], stats: { headings, tables, codeBlocks, images, symbols, alerts } }`.
- **`blocks[]` (`DocBlock[]`):** Monotonic, non-overlapping entries sorted by `l0`:
  - Common fields: `{ kind, l0, l1, weight, baseH }`.
  - Document kinds: `fm` (YAML frontmatter key-value strip), `h1`, `h2`, `h3`, `h4`,
    `para` (cleaned line array for lossless `TileRibbon` rendering), `list`, `quote`,
    `table` (header cells, column count, and row cell arrays), `code_fence` (language
    and raw lines), `diagram` (alt text, caption, or Mermaid kind), `hr`, `spacer`.
  - Code and data kinds: `code_run` and `data_run` (compact line slices carrying
    indentation offsets, semantic syntax tint codes, and landmark declaration flags for
    `struct`, `trait`, `enum`, `fn`, `class`, `theorem`, `axiom`, `sorry`).
- **`lineIndex` (`LineIndex`):** `Float32Array` prefix sums of cumulative base height at
  each block boundary, supporting `O(log B)` bidirectional queries `lineToY(line, zoom)`
  and `yToLine(y, zoom)` across `FitStrip`, `TileRibbon`, and `DomReader`.

### Physical-Pixel `LodPolicy` and `ElementRule` Contract

Thresholds are defined in **physical device pixels** rather than CSS pixels:

```text
physPx = cssFontPx * zoom * dpr
```

Each `ElementRule` (`title`, `heading`, `frontmatter`, `table`, `diagram`, `prose`,
`code`, `codeLandmark`) specifies two physical-pixel thresholds—`sketchPhysPx` and
`textPhysPx`—plus a shared transition ramp `rampPhysPx` (default `1.5 physPx`),
returning `{ mode: "omit" | "sketch" | "blend" | "text", textAlpha }`:

- `physPx < sketchPhysPx`: `omit` (or collapse into parent density wash).
- `sketchPhysPx <= physPx < textPhysPx`: `sketch` (proportional architectural wireframe:
  heading rule, table grid, diagram frame, indented code bar, or subtle prose stroke).
- `textPhysPx <= physPx < textPhysPx + rampPhysPx`: `blend` (linear cross-fade fading
  sketch out `1 -> 0` while crisp micro-text fades in `0 -> 1`, eliminating pop).
- `physPx >= textPhysPx + rampPhysPx`: `text` (full Retina micro-text at full ink).

| Element Class | Default `sketchPhysPx` | Default `textPhysPx` (`Retina Text`) | Effective CSS px at `2×` DPR | Effective CSS px at `3×` DPR | `Ultra Micro` `textPhysPx` | `Editorial Sketch` `textPhysPx` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `title` (H1) | `1.5` | `3.6` | `1.8 px` | `1.2 px` | `2.8` | `6.8` |
| `frontmatter` | `1.8` | `4.0` | `2.0 px` | `1.3 px` | `3.2` | `9.0` |
| `heading` (H2/H3) | `1.6` | `4.0` | `2.0 px` | `1.3 px` | `3.2` | `6.4` |
| `codeLandmark` | `1.6` | `3.8` | `1.9 px` | `1.3 px` | `3.0` | `7.2` |
| `table` (cells) | `2.0` (grid) | `4.2` | `2.1 px` | `1.4 px` | `3.4` | `9.6` |
| `diagram` (caption) | `4.0` (box) | `4.6` | `2.3 px` | `1.5 px` | `3.8` | `10.0` |
| `prose` | `1.6` | `4.4` | `2.2 px` | `1.5 px` | `3.4` | `11.6` |
| `code` (body lines) | `1.6` | `4.4` | `2.2 px` | `1.5 px` | `3.4` | `9.6` |

All `ElementRule` thresholds remain independently editable in the Phase 1 interactive
**VizDoc LOD and Perf Inspector** so visual tuning on real Retina displays informs Phase
2 defaults.

### Hot-Path Canvas2D and `SurfaceBudget` Discipline

- **Font-state batching:** Within every `RetinaTile`, `FitStrip`, or `AtlasSlot` raster
  pass, bucket text draws by a compact style key (`font`, `fillStyle`) so `ctx.font`
  assignments drop from `O(lines)` (hundreds per tile) to `O(elementClasses)` (under 10
  per tile).
- **Calibrated O(1) character clipping:** Measure average single-character advance once
  per `(fontFamily, weight)` after `document.fonts.ready` and clip micro-text in `O(1)`
  (`clipMicro`) with zero `ctx.measureText()` calls inside hot loops.
- **Geometric `ZoomBucket` caching with instant transform preview:** Quantize
  `CardAtlas` and `TileCache` keys onto geometric zoom steps
  (`zoomBucket = round(log(zoom) / log(1.2))`). During wheel or slider zoom, immediately
  blit the nearest cached bucket scaled to the exact fractional zoom, then rasterize
  visible target-bucket tiles on the next frame within a `6 ms` per-frame budget.
- **Explicit `SurfaceBudget` and WebKit surface release:** `SurfaceBudget` tracks
  allocated GPU bytes (`width * height * 4`), enforces `MAX_ATLAS_VRAM_BYTES = 64 MiB`,
  `MAX_TILE_VRAM_BYTES = 24 MiB`, and `MAX_FIT_VRAM_BYTES = 8 MiB`, evicts LRU entries
  deterministically, and zeroes `canvas.width = canvas.height = 0` on release so WebKit
  and Chromium reclaim GPU backing stores promptly.
- **Strict `RetinaTile` dimensions:** Each `TileRibbon` tile is `512 CSS px` tall
  (`1,024` device px at `2×` DPR, `1,536` device px at `3×` DPR)—an order of magnitude
  below the `16,384 px` browser Canvas2D ceiling regardless of document length.

### Components and Standalone Extraction Boundary

Phase 1 (self-contained in `explorations/code-viz-atlas/`):

- **`vizdoc.js` (new, standalone, zero host globals):** Implements `VizDocRegistry`,
  `buildDisplayList`, `LodPolicy`, `SurfaceBudget`, `CardAtlas`, `FitStrip`,
  `TileRibbon`, `DomReader` helpers (`groupMarkdownSections`, `splitTextChunks`), and
  live telemetry (`fitRasterMs`, `tileHits`, `tileMisses`, `atlasHits`, `atlasMisses`,
  `budget`, `displayListCount`). Works identically in browser globals (`window.VizDoc`),
  Node ESM (`vizdoc.mjs`), or CommonJS (`module.exports`) with zero dependency on
  `AtlasViews` or `fdu` schemas.
- **`atlas_views_c.js`:** Thin host adapter routing Plate 02 (`blueprint_wall`) cards
  through `CardAtlas` (progressive idle refill and fast mip blitting) and routing
  `drawLongThumbnail` through `FitStrip`.
- **`atlas_app.js` and `atlas.css`:**
  - Upgrades the Reader’s left rail to support seamless switching and continuous zoom
    between **`L2: FitStrip`** and **`L3: TileRibbon`** (`0.15×` to `0.75×` zoom) with
    synchronized `LineWindow` highlight, drag scrubbing, wheel zoom, and click-to-jump.
  - Adds a lightweight collapsible **VizDoc LOD and Perf Inspector** drawer (per-element
    `physPx` sliders, preset chooser, DPR readout, and live tile/atlas/VRAM telemetry).
  - Upgrades `L4: DomReader` with `~128`-line `content-visibility: auto` `DomSection`
    wrappers (`contain-intrinsic-size`) and WebKit-bounded `TextChunk` code surfaces
    (`TEXT_NODE_MAX_LENGTH = 65,536`, uniform syntax-highlight prefix cap at `256 KiB`).
- **`build_atlas.py` and `test_atlas.py`:** Bundles `vizdoc.js` into the standalone
  offline HTML output and runs deterministic `VizDoc` structural contract tests.

Phase 2 (durable specification):

- **`docs/project/architecture/vizdoc-architecture.md` (new):** Authoritative
  architecture document produced via `tbd shortcut new-architecture-doc` once Phase 1
  visual review and empirical measurements complete, explicitly detailing the standalone
  package contract and `metabrowser` plugin adapter surface.

Phase 3 (production hardening and extraction packaging):

- Refinements to `vizdoc.js` and host integration based on Phase 1 review and Phase 2
  architecture decisions, optional Worker / `OffscreenCanvas` offloading if measured
  worthwhile, macOS WebKit parity verification, and clean packaging ready for contained
  use in `fdu`, standalone library extraction, or a `metabrowser` plugin.

### Public `VizDoc` Module API

No Rust, Python, or CLI API changes in `fdu-core`, `fdu`, or `fdu-py`. All public
surfaces live on `VizDoc` (`explorations/code-viz-atlas/vizdoc.js`):

- `VizDoc.buildDisplayList(docDesc, rawText)` -> `DisplayList` (`vizdoc-ir/1`)
- `VizDoc.createLodPolicy(presetOrOverrides, dpr)` -> `LodPolicy`
  (`resolve(elementKind, cssPx, zoom)`, `setRule`, `cloneWith`, `toJSON`, `hash`)
- `VizDoc.createSurfaceBudget(limits)` -> `SurfaceBudget`
- `VizDoc.createRegistry(opts)` -> `VizDocRegistry` (`getDisplayList`, `getAtlas`,
  `getTelemetry`, `clear`, `dispose`)
- `VizDoc.createCardAtlas(budget, telemetry?, opts?)` -> `CardAtlas` (`beginFrame`,
  `drawCard`, `cancelPending`, `invalidate`, `dispose`, `stats`)
- `VizDoc.renderFitStrip(canvas, displayList, theme, lodPolicy, opts)` -> `FitStripGeom`
- `VizDoc.mountTileRibbon(container, opts)` -> `TileRibbonHandle` (`setDoc`, `setZoom`,
  `getZoom`, `setLodPolicy`, `setTheme`, `setLineWindow`, `resize`, `getTelemetry`,
  `cancelPending`, `dispose`, `destroy`)
- `VizDoc.groupMarkdownSections(displayList, targetLines = 128)` -> `DomSectionSpec[]`
- `VizDoc.splitTextChunks(text, maxCodeUnits = 65536)` -> `string[]` (WebKit-safe
  line/grapheme splitter)

## Implementation Plan

### Phase 1: Full Five-Scale VizDoc Prototype and Visual Review Gate

Build the complete interactive `VizDoc` prototype inside `explorations/code-viz-atlas/`,
verify it empirically and visually, commit every working checkpoint cleanly, and pause
for user visual review.

- [x] **1.1 Core `DisplayList`, `LodPolicy`, and `SurfaceBudget` (`vizdoc.js`):**
  Implement `buildDisplayList` (`vizdoc-ir/1` for Markdown, code, and structured data
  with monotonic `DocBlock[]` and `Float32Array` `LineIndex`), `LodPolicy` (`physPx`
  `ElementRule`s, `1.5 physPx` blend ramp, and presets), calibrated O(1) `clipMicro`,
  font-batched Canvas2D helpers, `SurfaceBudget` LRU accounting with zero-sized canvas
  eviction, and `splitTextChunks`. Add Node and Python structural contract tests; commit
  passing checkpoint.
- [x] **1.2 `L1: CardAtlas` and `L2: FitStrip` Integration:** Implement `CardAtlas`
  (shared GPU `AtlasPage`s, geometric `MipStep`s, `<= 6 ms` idle raster slices,
  `<= 64 MiB` VRAM cap) wired into Plate 02 (`blueprint_wall`), and `FitStrip` backing
  `drawLongThumbnail` in anchored tooltips and Reader overview mode.
  Verify visually in headless Chrome; commit passing checkpoint.
- [x] **1.3 `L3: TileRibbon`, LOD and Perf Inspector, and `L4: DomReader` Bounds:**
  Implement `TileRibbon` inside the Reader’s left rail (`0.15× -> 0.75×` zoom, seamless
  `FitStrip` ↔ `TileRibbon` toggle, geometric `ZoomBucket`s with instant transform
  preview, `<= 16`-tile `TileCache`, bidirectional `O(log B)` `LineWindow` sync with
  `DomReader`). Upgrade `DomReader` Markdown sections with `~128`-line
  `content-visibility: auto` and `contain-intrinsic-size`, and code surfaces with
  `TEXT_NODE_MAX_LENGTH = 65,536` and uniform syntax-highlight ceiling (`256 KiB`). Add
  the collapsible **VizDoc LOD and Perf Inspector** drawer.
  Commit passing checkpoint.
- [x] **1.4 Retina Benchmark Pass, Visual Inspection, and User Visual Review Gate:** Run
  headless Chrome benchmarks at `1×`, `2×`, and `3×` DPR across small (`~40 L`), medium
  (`~300 L` with tables and frontmatter), huge Markdown (`5,623 L`), huge Rust
  (`10,571 L` `index.rs`), and structured JSON/TOML files; inspect all Retina PNG
  captures visually; verify `test_atlas.py`, `make docs-format-check`, and CI green;
  open the built atlas in the user’s default browser; **pause for user visual review
  before starting Phase 2**.

### Phase 2: Durable VizDoc Architecture Specification

Translate Phase 1’s validated visual choices and measured Chromium and WebKit telemetry
into a formal architecture specification.

- [x] **2.1 Cross-Engine Measurements (Chromium and macOS WebKit):** Record comparative
  measurements on real hardware across Chromium and macOS WebKit (Safari / WKWebView)
  for `DisplayList` parse time, `CardAtlas` pan/zoom frame times, `TileRibbon` cold and
  cached tile rasterization, peak GPU VRAM, and `DomReader` first-paint and scroll costs
  on 5k–10k+ line files.
- [x] **2.2 Author `docs/project/architecture/vizdoc-architecture.md`:** Use
  `tbd shortcut new-architecture-doc` to pin the `vizdoc-ir/1` schema, refined
  physical-pixel `LodPolicy` defaults, VRAM and DOM ceilings with their measurements,
  WebKit fallback rules, and clean standalone / `metabrowser`-plugin integration
  boundaries. Record any unresolved design choices as explicit `tbd` decision beads.

### Phase 3: Production Implementation, Hardening, and Extraction Packaging

Implement all visual, UX, and performance improvements identified by Phase 1 review and
locked in Phase 2, then harden for standalone or plugin adoption.

- [x] **3.1 Visual and Ergonomic Refinements from Phase 1 Review:** Apply every
  threshold, typography, layout, interaction, and theme adjustment agreed during visual
  review and documented in Phase 2.
- [x] **3.2 Performance Hardening and Optional Off-Main-Thread Rasterization:** Evaluate
  Phase 1 and 2 telemetry; if `DisplayList` parsing or cold `RetinaTile` rasterization
  exceeds `8 ms` on target hardware, add a bounded Web Worker / `OffscreenCanvas`
  pipeline with graceful main-thread fallback for WebKit font parity.
  Verify zero memory leaks across 100+ file open/close and zoom cycles.
- [x] **3.3 Comprehensive Contract Test Suite and Extraction / Plugin Boundary:** Lock
  deterministic structural tests (`DisplayList` coverage, `LodPolicy` monotonicity,
  `SurfaceBudget` enforcement, `LineWindow` sync accuracy, zero blank bands, WebKit
  bounded `TextChunk`s) and verify `vizdoc.js` and its CSS custom-property contract can
  be lifted out cleanly into a standalone package or a `metabrowser` plugin with zero
  atlas-specific coupling.

## Testing Strategy

### Deterministic Structural Contract Tests

Executed locally via `node --test explorations/code-viz-atlas/test_vizdoc.mjs` and
`python3 -m unittest discover -s explorations/code-viz-atlas -p 'test_*.py'` while
VizDoc lives under `explorations/`, ready to wire directly into CI upon promotion:

- **`DisplayList` integrity:** Every line `1..N` in small, medium, and 10k-line
  Markdown, Rust, Lean 4, and JSON/TOML fixtures is accounted for monotonically by
  `DocBlock[]`; `yToLine(lineToY(L, z), z)` stays within `+-1` line across zoom scales.
- **Physical-pixel `LodPolicy` contract:** Verify `physPx = cssFontPx * zoom * dpr`
  produces monotonic transitions (`omit -> sketch -> blend -> text`) independently for
  each `ElementRule`, and respects `1×`, `2×`, and `3×` DPR scaling.
- **`SurfaceBudget` and `TileCache` ceilings:** Assert `SurfaceBudget` never exceeds
  `MAX_ATLAS_VRAM_BYTES`, `MAX_TILE_VRAM_BYTES`, or `MAX_FIT_VRAM_BYTES` across
  synthetic churn; assert evicted canvases have `width === 0 && height === 0`; assert no
  `RetinaTile` exceeds `512 * dpr` device px height.
- **`DomReader` bounds:** Assert `splitTextChunks` splits appended code text at
  `<= 65,536` UTF-16 code units without splitting UTF-16 surrogate pairs, disables
  per-line span highlighting uniformly above `SYNTAX_HIGHLIGHT_MAX_BYTES`, and tags
  every Markdown `DomSection` with `data-ln-start`, `data-ln-end`, and
  `content-visibility: auto`.
- **Host decoupling and repository hygiene:** Assert `vizdoc.js` loads cleanly in plain
  Node with zero DOM/Atlas globals, passes
  `python3 -m unittest discover -s explorations/code-viz-atlas -p 'test_*.py'`,
  `make atomic-writes`, `make docs-format-check`, `make portability`, and
  `make supply-chain`.

### Local Hardware Benchmarks and Visual Verification

- Headless Chrome CDP verification harness (`dpr = 1`, `2`, `3`) capturing Retina PNG
  screenshots and logging:
  - Plate 02 pan/zoom frame time (`ms`) and `CardAtlas` hit rate (`%`),
  - `FitStrip` tooltip raster time (`ms`) and non-blank vertical band count (`10/10`),
  - `TileRibbon` cold/warm `RetinaTile` raster time (`ms`), tile count, and peak VRAM
    (`MiB`),
  - `FitStrip` / `TileRibbon` ↔ `DomReader` `LineWindow` alignment error (`<= 0.005`),
  - `DomReader` first-paint and scroll smoothness on `5,623 L` Markdown and `10,571 L`
    Rust.
- Visual inspection of every captured Retina screenshot before user handoff.
- macOS WebKit verification in Phases 2 and 3 (confirming `OffscreenCanvas` fallback,
  GPU backing-store reclamation, and `TEXT_NODE_MAX_LENGTH` layout speed).

## Rollout Plan

- **Commit-as-we-go checkpoints:** Every sub-step (1.1, 1.2, 1.3, 1.4, and each Phase 2
  and 3 step) lands as a self-contained, test-verified commit pushed to Git so
  functioning visuals are never put at risk.
- **PR boundaries:**
  - **Draft PR #502 (`feat/exploration-deep-code-viz-atlas`):** Holds this plan spec and
    Phase 1 `VizDoc` prototype commits through the user visual review gate, isolated
    under `docs/project/specs/active/` and `explorations/code-viz-atlas/`.
  - **Follow-on PR(s) (separate or stacked after visual review):** Phase 2 `VizDoc`
    architecture specification and Phase 3 hardening and extraction-ready packaging.

## Settled Decisions

All four initial design questions were resolved by Phase 1 visual review and Phase 2
cross-engine measurements (detailed in
[vizdoc-architecture.md](../../architecture/vizdoc-architecture.md)):

1. **Default Reader left-rail mode:** Opens in `L2: FitStrip` for whole-document
   orientation with an instant toggle and wheel zoom into `L3: TileRibbon`.
2. **Retina micro-text floor:** Locked in the `Retina Text` preset (`title: 3.6`,
   `codeLandmark: 3.8`, `heading/frontmatter: 4.0`, `table: 4.2`, `prose/code: 4.4`,
   `diagram: 4.6`, `rampPhysPx: 1.5`).
3. **Main-thread time slicing versus Web Worker `OffscreenCanvas`:** Main-thread `6 ms`
   frame slicing remains the default because cold `512 px` Retina tiles measure
   `0.3–1.1 ms` in macOS WebKit and `2.7–6.7 ms` in headless software Chrome; pure
   `buildDisplayList` remains Worker-compatible for future >50k-line files.
4. **Standalone and `metabrowser` plugin boundary:** Delivered as zero-dependency
   `vizdoc.js`, Node ESM facade (`vizdoc.mjs`), TypeScript definitions (`vizdoc.d.ts`),
   and JavaScript-only `metabrowser-plugin-example/` implementing staged-handoff
   `cancelPending()` and `dispose()`.

## References

- [VizDoc Architecture Specification](../architecture/vizdoc-architecture.md)
- [Visual Design Principles](../design-principles.md)
- [vizz README](../../README.md)
- Upstream `fdu` repository: `docs/project/architecture/fdu-design-principles.md` and
  `docs/project/architecture/fdu-output-design.md`
- Sibling `metabrowser` repository: `docs/arch-large-content-rendering.md` (Chromium
  and WebKit large-content rendering bounds)
- Origin `jlevy/fdu` Draft PR #502 (`feat/exploration-deep-code-viz-atlas`)

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
