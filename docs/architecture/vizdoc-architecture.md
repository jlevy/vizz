# VizDoc Multi-Scale Retina Document Rendering

## Overview

VizDoc is a standalone, zero-dependency JavaScript rendering engine that binds one
document across five visual scales—from sub-30 px contact-sheet marks to full native DOM
reading—using one semantic intermediate representation (`vizdoc-ir/1`) and a
physical-pixel Level-of-Detail (LOD) policy (`physPx = cssFontPx * zoom * dpr`).

Large repositories mix Markdown specifications, architectural guides, structured data
files, and 10,000-line source files.
Jumping directly from an uncached miniature thumbnail to a full DOM reader causes
duplicate parsing, GPU memory exhaustion across hundreds of cards, abrupt CSS-pixel
legibility cutoffs across `1×`/`2×`/`3×` displays, and main-thread stalls on large
files. VizDoc separates sub-reading spatial rendering (`L0` through `L3`, Canvas2D under
explicit GPU memory budgets) from full reading (`L4`, native HTML DOM with deferred
layout and WebKit-bounded text nodes), keeping browser find-in-page, selection, copy,
accessibility, and print intact at full scale.

The reference implementation lives in `typescript/src/vizdoc.js` with zero dependencies
on `fdu-core`, `fdu-py`, or atlas plate renderers.
This boundary keeps VizDoc standalone as a reusable library and deployable as a
JavaScript-only `metabrowser` plugin.

## Goals and Non-Goals

### Goals

- **Five-scale continuity (`L0` to `L4`):** Render one `DisplayList` consistently across
  `L0: Mark`, `L1: Card`, `L2: FitStrip`, `L3: TileRibbon`, and `L4: DomReader` with
  monotonic `[lineStart, lineEnd]` coverage and bidirectional `O(log B)` `LineWindow`
  synchronization (`<= 0.5%` viewport alignment error in Chromium and macOS WebKit).
- **Physical-pixel, per-element `LodPolicy`:** Resolve eight independent element classes
  (`title`, `frontmatter`, `heading`, `codeLandmark`, `table`, `diagram`, `prose`,
  `code`) in physical device pixels with a continuous cross-fade ramp
  (`omit -> sketch -> blend -> text`).
- **Explicit browser resource ceilings:** Enforce hard GPU VRAM pools through
  `SurfaceBudget` (`64 MiB` `CardAtlas`, `24 MiB` `TileCache`, `8 MiB` `FitStrip`),
  fixed `512 CSS px` tiles (`<= 1,536` device px at `3×` DPR), O(1) character clipping
  without inner-loop `ctx.measureText()`, font-batched Canvas2D passes, and bounded DOM
  surfaces at `L4`.
- **Dual-engine parity:** Run identically in Chromium and macOS WebKit (`WKWebView` /
  Safari) without relying on Chromium-only APIs, while preserving native DOM text
  ergonomics at `L4`.
- **Clean host and plugin boundary:** Accept plain document descriptors, injectable
  content and theme adapters, and idempotent lifecycle handles (`cancelPending()`,
  `dispose()`) compatible with standalone embedding and the `metabrowser` Plugin SDK.

### Non-Goals

- Replacing native DOM reading, selection, find-in-page, or print with a Canvas2D text
  editor.
- Adding Rust crates, Python packages, or compile-time build features to `fdu-core`,
  `fdu`, or `fdu-py`.
- Implementing a full CSS, LaTeX, or Mermaid layout engine in Canvas2D; diagrams and
  figures render as labeled structural frames at `L1`–`L3` and native DOM at `L4`.
- Enforcing wall-clock timing thresholds inside shared CI runners; CI verifies
  deterministic structural invariants while local harnesses record hardware timings.

## System Context

VizDoc sits strictly behind a narrow host boundary.
A host supplies document descriptors, lazy raw text, and a theme palette; VizDoc owns
parsing, LOD resolution, GPU surface budgeting, `L1`–`L3` rasterization, and `L4`
section and chunk partitioning.

```text
Host Application (fdu Code Viz Atlas | Standalone App | Metabrowser Plugin)
  │  docDesc + rawText + theme + LodPolicy + LineWindow callbacks
  ▼
VizDocRegistry (shared per view session)
  ├─ SurfaceBudget ───────── Hard VRAM caps + LRU eviction (zeroes canvas backing store)
  ├─ CardAtlas (L1) ──────── Shared 1024×1024 GPU AtlasPages, geometric MipSteps, 6 ms slices
  ├─ FitStrip Cache (L2) ─── Whole-document monotonic overview bitmaps (<= 8 MiB)
  ├─ TileCache / Ribbon (L3) Virtualized 512 CSS px RetinaTiles (<= 16 tiles, <= 24 MiB)
  └─ DisplayList Cache ───── Immutable vizdoc-ir/1 IR (<= 64 docs) + O(log B) LineIndex
                                │
                                ▼
                       L4 DomReader Helpers
                         ├─ groupMarkdownSections (~128-line content-visibility: auto)
                         └─ splitTextChunks (<= 65,536 UTF-16 code units, grapheme-safe)
```

## Design

### Components

#### `VizDocRegistry`

**Responsibility:** Coordinates shared caches (`DisplayList` LRU up to 64 entries keyed
by document identity and content fingerprint, `SurfaceBudget`, `CardAtlas`, `FitStrip`
geometry map) and aggregates live telemetry (`displayListHits`, `displayListMisses`,
`atlasHits`, `tileHits`, `fitRasterMs`, `budget.evictions`).

**Interfaces:** `createRegistry(opts)` returns
`{ budget, telemetry, atlas, getDisplayList, getAtlas, getTelemetry, clear, dispose }`.

#### `DisplayList` (`vizdoc-ir/1`)

**Responsibility:** Compiles a document lazily once into a read-only, monotonic array of
typed `DocBlock`s covering lines `1..N`, elevated `MetaField[]` entries, and a
`Float32Array` `LineIndex` of cumulative base heights (treat the returned `DisplayList`
and its `blocks` array as read-only when shared through `VizDocRegistry`). When full
text has not yet decompressed or fetched, `buildDisplayList` synthesizes a coarse
fallback `DisplayList` from optional summary fields (`doc`, `syms`, `dat`) with
`complete: false` and upgrades cleanly once raw text arrives.

**Interfaces:** `buildDisplayList(docDesc, rawText)` returns a `DisplayList` exposing
`lineToY(line, zoom)`, `yToLine(y, zoom)`, and `findBlockRangeForY(y0, y1, zoom)`, each
executing in `O(log B)` via binary search over `blocks` or `lineIndex`.

#### `LodPolicy` and `ElementRule`

**Responsibility:** Maps `(elementClass, cssFontPx, zoom)` to physical device pixels
(`physPx = cssFontPx * zoom * dpr`) and resolves a smooth four-state transition: `omit`,
`sketch`, `blend` (`textAlpha` `0 -> 1`, `sketchAlpha` `1 -> 0` over `rampPhysPx`), and
`text`.

**Interfaces:** `createLodPolicy(presetOrOpt, dpr)` returns
`{ resolve, setRule, cloneWith, toJSON, hash }`. Changing any rule invalidates `hash()`,
which participates in `CardAtlas`, `FitStrip`, and `TileCache` cache keys.

#### `SurfaceBudget`

**Responsibility:** Tracks exact GPU backing-store bytes (`width * height * 4`) across
three isolated pools (`atlas`, `tile`, `fit`), enforces hard byte caps through
deterministic LRU eviction, and zeroes `canvas.width = canvas.height = 0` on every
eviction or `clearPool`/`clearAll`/`dispose` call so both Chromium and WebKit release
GPU surfaces promptly.

**Interfaces:** `createSurfaceBudget(limits)` returns
`{ get, has, put, delete, clearPool, clearAll, dispose, stats, caps }`.

#### Scale Renderers (`L0` through `L4`)

| Scale | Width / Zoom | Surface | Cache Key and Ceiling | Role |
| --- | --- | --- | --- | --- |
| **`L0: Mark`** | `< 28 px` | Host Canvas2D | Stateless; `0` bytes | Whole-repo glyphs, strata bricks, scatter points |
| **`L1: Card`** | `36–130 px` | `CardAtlas` (`1024×1024` pages) | Caller-supplied `cardKey` (typically `(docId, complete, mipStep, w, h, lodHash, themeKey, accent)`); `<= 64 MiB` | Contact-sheet cards (Plate 02) and stratigraphic bricks (Plate 05) |
| **`L2: FitStrip`** | `130–200 px` | Offscreen bitmap and `LineWindow` overlay | `(docId, complete, contentStamp, w, h, dpr, lodHash, themeKey, accent)`; `<= 8 MiB` | Anchored hover thumbnails and Reader overview rail |
| **`L3: TileRibbon`** | `180–460 px` (`15%–85%`) | Sticky viewport `<canvas>` over virtual spacer blitting `512 CSS px` `RetinaTile`s | `(scopePrefix, docId, complete, contentStamp, tileCssW, zoomBucket, tileIdx, lodHash, themeKey, accent)`; `<= 16` tiles, `<= 24 MiB` | Lossless scrollable, zoomable intermediate document view |
| **`L4: DomReader`** | `>= 520 px` | Native HTML DOM | `~128`-line `DomSection`s (`content-visibility: auto`); `TextChunk`s `<= 65,536` UTF-16 units; `SYNTAX_HIGHLIGHT_MAX_BYTES = 256 KiB` | Full reading, `⌘F` find-in-page, selection, copy, print |

### Data Flow

```text
rawText (or coarse summary)
  └─► buildDisplayList(docDesc, rawText) ──► immutable DisplayList (vizdoc-ir/1)
        ├─► L1 CardAtlas: selectMipStep(scale) ─► pack AtlasSlot ─► 6 ms/frame idle fill ─► drawImage blit
        ├─► L2 FitStrip:  priority-pack all blocks into [0, H] ─► cached bitmap + LineWindow overlay
        ├─► L3 TileRibbon: findBlockRangeForY(tileY0, tileY1, bucketZoom) ─► DrawBatch ─► 512 px RetinaTile
        │                  └─► sticky canvas composites visible tiles + 1 overscan tile each side
        └─► L4 DomReader: groupMarkdownSections (128 L) / splitTextChunks (65,536 UTF-16 units)
                           └─► two-level section-first LineWindow sync ◄──► L2 FitStrip / L3 TileRibbon
```

### Data Model

#### `vizdoc-ir/1` `DisplayList` Schema

- `schema`: `"vizdoc-ir/1"`
- `complete`: `boolean` (`true` when built from full text, `false` when synthesized from
  summary metadata)
- `contentStamp`: full-content FNV-1a fingerprint (or explicit `docDesc.contentStamp`)
  propagated into `DisplayList`, `FitStrip`, and `TileCache` keys
- `docId`, `kind` (`"doc" | "code" | "data"`), `ft`, `totalLines`, `totalBaseH`,
  `parseMs`
- `meta`: `{ name, path, kind, ft, totalLines, byteLen, fields: MetaField[], stats }`
  where `MetaField` is
  `{ key, value, tone: "ok" | "warn" | "danger" | "accent" | "neutral" }`
- `blocks`: monotonic `DocBlock[]` covering `[1, totalLines]` with
  `{ kind, l0, l1, weight, baseH }` plus kind-specific payload:
  - Markdown: `fm`, `h1`–`h4`, `para`, `list`, `quote`, `table` (header and row cells),
    `code_fence` (pre-classified lines), `diagram` (Mermaid or image alt/caption), `hr`,
    `spacer`.
  - Code and data: `code_run` / `data_run` (`<= 32` lines per block), each line stored
    as a compact 4-tuple `[indent, tintCode, isLandmark, trimmedText]` with zero regex
    work during paint. Lean 4 lines additionally recognize modifier prefixes (`private`,
    `protected`, `noncomputable`, `unsafe`, `partial`, `scoped`, `local`, `meta`,
    `public`, `@[...]`), proof and type landmarks (`theorem`, `lemma`, `def`, `abbrev`,
    `structure`, `class`, `inductive`, `instance`, `axiom`, `opaque`, `macro`, `syntax`,
    `elab`, `simproc`), module-system imports (`public meta import`, `import all`,
    `module`), docstrings (`/-!`, `/--`), and active `sorry` alerts (ignoring `--`
    comments).
- `lineIndex`: `Float32Array(blocks.length + 1)` holding cumulative `baseH` offsets.

#### Refined Physical-Pixel `LodPolicy` Defaults

Validated across `1×`, `2×`, and `3×` DPR captures in Chromium and macOS WebKit, the
shipped `Retina Text` preset keeps `rampPhysPx = 1.5` and `minLinePitchPx = 2.8`:

| Element Class | `sketchPhysPx` | `textPhysPx` (`Retina Text`) | Effective CSS px at `2×` DPR | `Ultra Micro` `textPhysPx` | `Editorial Sketch` `textPhysPx` |
| --- | ---: | ---: | ---: | ---: | ---: |
| `title` (H1) | `1.5` | `3.6` | `1.8 px` | `2.8` | `6.8` |
| `frontmatter` | `1.8` | `4.0` | `2.0 px` | `3.2` | `9.0` |
| `heading` (H2/H3) | `1.6` | `4.0` | `2.0 px` | `3.2` | `6.4` |
| `codeLandmark` | `1.6` | `3.8` | `1.9 px` | `3.0` | `7.2` |
| `table` | `2.0` | `4.2` | `2.1 px` | `3.4` | `9.6` |
| `diagram` | `4.0` | `4.6` | `2.3 px` | `3.8` | `10.0` |
| `prose` | `1.6` | `4.4` | `2.2 px` | `3.4` | `11.6` |
| `code` | `1.6` | `4.4` | `2.2 px` | `3.4` | `9.6` |

### Interfaces

#### Standalone Module API (`vizdoc.js`, `vizdoc.mjs`, and `vizdoc.d.ts`)

`vizdoc.js` exports via both CommonJS (`module.exports`) and browser global
(`window.VizDoc`), paired with a thin Node ESM facade (`vizdoc.mjs`) and TypeScript
declarations (`vizdoc.d.ts`). Core entry points:

| Function | Signature | Notes |
| --- | --- | --- |
| `buildDisplayList` | `(docDesc, rawText?) => DisplayList` | Pure, zero DOM required; works in Node and Workers |
| `createLodPolicy` | `(presetOrOpts?, dpr?) => LodPolicy` | Mutable rule updates invalidate `hash()`; `toJSON()` round-trips |
| `createSurfaceBudget` | `(limits?) => SurfaceBudget` | Isolated `atlas` / `tile` / `fit` LRU pools; idempotent `dispose()` |
| `createRegistry` | `(opts?) => VizDocRegistry` | Owns shared budget, `CardAtlas`, `DisplayList` LRU, telemetry, `dispose()` |
| `createCardAtlas` | `(budget, telemetry?, opts?) => CardAtlas` | Frame-sliced (`6 ms`) shared `1024×1024` pages; owner-scoped `beginFrame(mip, ownerId)` |
| `renderFitStrip` | `(canvas, dl, theme, lod, opts?) => FitStripGeom` | Caches offscreen bitmap and monotonic line map |
| `renderRetinaTile` | `(dl, tileIdx, cssW, zoom, theme, lod, opts?) => RenderedTileResult` | Renders one `512 CSS px` tile via `DrawBatch` |
| `mountTileRibbon` | `(container, opts?) => TileRibbonHandle` | Returns `{ setDoc, setZoom, getZoom, setLodPolicy, setTheme, setLineWindow, resize, getTelemetry, cancelPending, dispose, destroy }` |
| `splitTextChunks` | `(text, maxCodeUnits = 65536) => string[]` | Newline-aligned, `Intl.Segmenter` grapheme-safe, and surrogate-safe |
| `groupMarkdownSections` | `(dl, targetLines = 128) => DomSectionSpec[]` | Deterministic intrinsic height estimates for `content-visibility: auto` |

#### Theme Palette Contract

`vizdoc.js` reads semantic colors and font stacks from a plain `ThemePalette` object
(`surface`, `bg`, `border`, `borderStrong`, `text`, `textMeta`, `textMuted`, `accent`,
`codeBg`, `tintColors`, `fontSans`, `fontSerif`, `fontMono`). Hosts map their CSS custom
properties (such as `metabrowser`’s OKLCH `--surface`, `--border`, `--text`, `--accent`,
and `--code-bg` tokens) into that plain object through a thin adapter like
`readHostTheme()` in `metabrowser-plugin-example/index.js`. The `TileRibbon` sticky
canvas must not inherit `height: 100%` from `.vz-ribbon-spacer`; its CSS box is pinned
explicitly to `viewW × viewH` in pixels so the sticky bitmap never stretches across
virtual document height.

#### Metabrowser Plugin Integration Boundary

VizDoc maps directly onto `metabrowser`’s JavaScript-only operator plugin model
(requiring no Python sidekick).
A runnable reference plugin lives under `plugins/metabrowser-vizdoc/`:

- **Manifest (`plugin.toml`):** Declares flat asset filenames
  `extra_scripts = ["vizdoc.js"]`, `styles.css`, and an ES module `index.js` exporting
  shared VizDoc helpers so other plugins can load them via `requires = ["vizdoc"]` and
  `await mb.plugins.load("vizdoc")`.
- **Views (`[[view]]`):** Attaches an optional `ribbon` tab or side-rail preview to
  built-in `markdown`, `source`, or `structured` kinds via
  `mb.registerView(kind, "vizdoc-ribbon", { render(container, ctx) { ... } })`.
- **Lifecycle parity:** `mountTileRibbon` returns idempotent `cancelPending()` (stops
  prefetch `requestAnimationFrame` work while keeping DOM intact during staged handoff)
  and `dispose()` (removes listeners, clears the mount’s `TileCache` entries, and zeroes
  GPU backing stores), matching `metabrowser`’s staged-handoff contract.
- **Path and limit authority:** A `metabrowser` adapter passes `ctx.path` unchanged
  (preserving escaped `%25` / `%5C` path identities) and reads host ceilings such as
  `SYNTAX_HIGHLIGHT_MAX_BYTES` from `window.METABROWSER_SETTINGS` rather than
  duplicating them.

## Cross-Engine Empirical Measurements

Measured on bare-metal **Apple M1 Pro** (32 GiB RAM, macOS `26.5.2`) using local
uncommitted benchmark harnesses comparing headless **Google Chrome `159.0.8154.113`**
(CDP software raster) and native **macOS WebKit `605.1.15`** (`WKWebView`, 10-run mean
to resolve WebKit’s `1 ms` `performance.now()` coarsening).

| Metric | Chromium 159 (headless) | macOS WebKit 605.1.15 (`WKWebView`) | Ceiling / Target |
| --- | ---: | ---: | --- |
| `DisplayList` parse (6–8k-line Markdown) | `5.4–6.6 ms` (`8,038 L`, `4,838` blocks) | `3.7–4.5 ms` (`6,606 L`, `3,602` blocks) | `< 15 ms` once per doc |
| `DisplayList` parse (10–13k-line Rust) | `3.3–11.9 ms` (`13,200 L`, `413` blocks) | `1.4–1.6 ms` (`10,000 L`, `313` blocks) | `< 15 ms` once per doc |
| `L1: CardAtlas` Plate 02 hover sweep | `660` hits / `0` misses (`100%`), `12 MiB` | `58–77 ms` sweep, `0` errors | `<= 64 MiB` VRAM |
| `L2: FitStrip` cold raster (`2×` DPR) | `2.0–2.2 ms`, `10/10` filled bands | `0.2–0.6 ms` | `< 6 ms`, `<= 8 MiB` |
| `L3: RetinaTile` (`512 px`) cold (`1×` / `2×` / `3×` DPR) | `0.6–0.8 ms` / `2.7–6.7 ms` / `2.0–3.5 ms` | `0.4–1.2 ms` / `0.4–1.1 ms` / `0.3 ms` | `< 8 ms`, `<= 24 MiB` |
| `L3: RetinaTile` warm cache hit | `0.0–0.1 ms` | `< 0.02 ms` | `< 0.5 ms` |
| `L4: DomReader` `content-visibility: auto` `vpAlignErr` | `0.001–0.0016` (`62` `DomSection`s) | `0.0019` (`62` `DomSection`s) | `<= 0.005` (`0.5%`) |
| `L4: DomReader` `1.76 MiB` `<pre>` layout (1 node vs `65,536`-char chunks) | ~`0.95×` (Chrome parser does not split) | `65 ms` vs `52 ms` (`0.80×`; `0.22–0.39×` at 4–16 MiB) | `<= 65,536` UTF-16 units |
| `OffscreenCanvas` 2D support | `true` | `true` | Graceful `<canvas>` fallback |
| Plate 13 radial tooltip pointer-exclusion | `0` overlaps (`126–137` hits) | `0` overlaps (`10` hits) | `0` overlaps |

### Critical `content-visibility: auto` Geometry Lesson

When `DomReader` wraps Markdown blocks in `<section class="md-dom-section">` with
`content-visibility: auto`, offscreen child elements inside skipped sections report
`getBoundingClientRect().height === 0` and `offsetTop === 0` in both Chromium and
WebKit. A direct binary search over child `[data-ln-start]` elements collapses onto the
first or last section and produced `vpAlignErr: 61.89` during Phase 1 prototyping.
Both `computeVisibleLineSpan()` and `scrollReaderToLine()` must perform a **two-level
section-first lookup**:

1. Binary-search the `<section class="md-dom-section">` containers (whose outer boxes
   always retain valid `contain-intrinsic-size` geometry even while offscreen).
2. Refine within the active section’s laid-out child blocks, falling back to linear
   interpolation over `[sec.dataset.lnStart, sec.dataset.lnEnd]` if a newly scrolled-in
   section has not completed child layout yet.

This two-level lookup achieves `vpAlignErr = 0.001` in Chromium and `0.0019` in WebKit.

## Trade-offs and Alternatives

### Decision 1: Main-Thread Frame-Sliced Rasterization vs. Web Worker and `OffscreenCanvas`

**Chosen approach:** Keep `DisplayList` parsing and `CardAtlas`/`RetinaTile`
rasterization on the main thread with a `6 ms`/frame idle slice (`CardAtlas`), geometric
`ZoomBucket` transform previews, and an injectable `surfaceFactory`.

**Alternatives considered:**

- *Dedicated Web Worker with `OffscreenCanvas`:* Offloads raster work from the main
  thread. Rejected as the default path because Phase 2 measurements show cold `512 px`
  Retina tiles take `0.3–1.1 ms` in macOS WebKit and `2.7–6.7 ms` in headless software
  Chrome (warm hits `< 0.1 ms`), while a Worker pipeline adds structured-clone
  serialization of `DisplayList`, `ImageBitmap` transfer latency, and requires loading
  duplicate font faces into the Worker context for `PT Serif` / `Source Sans 3` parity.

**Rationale:** Measured main-thread costs sit comfortably inside a `16.6 ms` frame
budget on both engines without adding Worker complexity.
Because `buildDisplayList` is pure and DOM-free, a host that later serves files beyond
`50,000` lines can still run `buildDisplayList` in a Worker without changing
`vizdoc-ir/1`.

### Decision 2: Native DOM at `L4` vs. Canvas2D Full-Page Reader

**Chosen approach:** Restrict Canvas2D strictly to `L0`–`L3` and keep `L4` (`DomReader`)
in native HTML DOM with `128`-line `content-visibility: auto` sections and
`65,536`-character `TextChunk`s.

**Alternatives considered:**

- *Canvas2D full-screen document reader:* Uniform rendering pipeline across all scales.
  Rejected because Canvas2D forfeits native browser find-in-page (`⌘F`), text selection,
  clipboard copy, screen-reader semantics, and printing.

**Rationale:** Matches `metabrowser`’s large-content rendering ladder: native text is
kept wherever reading occurs, and bounded DOM mechanisms solve layout cost without
surrendering browser capabilities.

### Decision 3: Single-File Zero-Dependency UMD with Thin Node ESM Wrapper vs. Bundler Pipeline

**Chosen approach:** Author `vizdoc.js` as a dependency-free ES2020 module exporting
both `window.VizDoc` and `module.exports`, paired with a thin Node ESM facade
(`vizdoc.mjs`) and TypeScript declarations (`vizdoc.d.ts`).

**Alternatives considered:**

- *TypeScript source compiled via Vite/esbuild:* Adds Node build toolchain and
  supply-chain surface inside an exploration directory.

**Rationale:** Keeps `fdu`’s supply-chain footprint untouched, lets `build_dossier.py`
and `build_mathlib4_atlas.py` inline `vizdoc.js` directly into single-file offline HTML
artifacts, lets Node run `test_vizdoc.mjs` directly with zero compilation step, and lets
`metabrowser` load `vizdoc.js` directly via `extra_scripts` in `plugin.toml`.

## Security Considerations

- **No raw HTML emission inside `vizdoc.js`:** VizDoc’s `L0`–`L3` renderers draw text
  via Canvas2D `fillText` and set hover line labels via `textContent`. `L4` helpers
  (`splitTextChunks`, `groupMarkdownSections`) return plain strings and numeric indices;
  hosts must escape untrusted file paths, frontmatter values, and Markdown content
  before inserting into HTML or use DOM `textContent` / `document.createTextNode`.
- **Bounded memory against hostile inputs:** `SurfaceBudget` prevents adversarial file
  counts or extreme zoom levels from allocating unbounded GPU canvases; `MAX_SPACER_PX`
  (`6,000,000 px`) prevents `TileRibbon` from hitting Chromium’s `16,777,214 CSS px`
  (`2×` DPR) element-height clamp; `splitTextChunks` prevents WebKit single-text-node
  layout stalls.
- **No network fetches or dynamic code execution:** `vizdoc.js` performs zero network
  requests, never calls `eval` or `Function`, and respects `metabrowser`’s
  JavaScript-only operator plugin trust boundary.

## References

- [VizDoc Plan Spec](../specs/plan-2026-12-23-vizdoc-multiscale-document-rendering.md)
- [Visual Design Principles](../design-principles.md)
- [vizz README](../../README.md)
- [Metabrowser VizDoc Plugin](../../plugins/metabrowser-vizdoc/README.md)

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
