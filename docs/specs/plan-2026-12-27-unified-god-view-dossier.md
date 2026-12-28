# Plan: Unified 7-Band “God View” Repository Orientation Dossier

**Date:** 2026-12-27

**Author:** vizz project

**Status:** Active

**Tracking:** Epic `vz-xre0` (Layers: `vz-8y9l`, `vz-kyvx`, `vz-x94w`, `vz-4uoe`)

**Baseline:** Merged Stack #15 (`213ad37`) in `jlevy/vizz`, audited against sibling
`jlevy/metabrowser`

## Overview

Engineers, reviewers, and coding agents arriving at an unfamiliar repository need a
single, calm, high-density orientation page that unites two capabilities that currently
live apart: **MetaBrowser’s grounded folder-overview telemetry** (conserved
unignored/ignored population totals, `Files`/`Bytes` breakdowns, interactive squarified
treemaps, file-age freshness, rendered `README.md` with docked table of contents, recent
commits, pull requests, native stacks, and domain collections) and **`vizz`’s deep
structural and evolutionary visualizations** (multi-layer dependency topology, complexity
contour terrains, whole-repository object-mnemonic walls, symbol-DNA karyotypes,
scrubbable `CodeRiver` storylines, and continuous five-scale `VizDoc` reading down to
exact source lines).

Merged Stack #15 (`213ad37`, PRs `#11`–`#14` and `#16`) proved the foundation in
`explorations/repo-dossier/`: a deterministic `vizz.dossier/1` extractor powered by
`fdu >= 0.8.0`, an uneven `vizz.dossier.overlay/2` Review Lens, four `PlateRegistry`
Canvas2D stages, embedded KPress typography, and zero-overlay generalization verified on
`jlevy/vizz`, `jlevy/fdu`, and `jlevy/metabrowser`.
This specification defines the next architecture step—upgrading the dossier to a
**Unified 7-Band “God View” Repository Orientation Dossier** (`vizz.dossier/2`) that
achieves full parity with MetaBrowser’s overview surfaces and consolidates all 19 `vizz`
visualization paradigms (`01`–`13` and `M1`–`M6`) into seven orthogonal analytical bands
without stacking redundant canvases.

See [the repository orientation dossier research brief](../research/research-2026-12-25-repo-orientation-dossier.md)
for the 11-dimension (50-question) orientation taxonomy, the empirical dogfood audit of
`jlevy/vizz`, and the three-tier signal model (`measured`, `heuristic`, `curated`); this
plan builds directly on those findings without repeating them.

**Exploration and Graduation Boundary:** Layers 1 through 4 (`vz-8y9l`, `vz-kyvx`,
`vz-x94w`, `vz-4uoe`) are implemented, contract-tested, and visually verified inside
`explorations/repo-dossier/` atop `@vizz/web-kit` (`VizDoc`, `VizCanvas`, `CodeRiver`,
`TooltipDock`, `CanvasMotion`, `AtlasShell`, `PlateRegistry`) with zero new runtime
dependencies.
Once proven across `vizz`, `fdu`, `metabrowser`, and `staxtrace`, Layer 5 graduates the
extractor and 7-band shell into `vizz serve --mode dossier` and
`plugins/metabrowser-atlas/`.

## Goals

- **Complete MetaBrowser Overview parity:** Deliver conserved `Files / Ignored / Total`
  population accounting, atomic `LOC | Files | Bytes` measure switching, `.filter-check`
  `Show ignored`, 6-group `Group -> Family -> Ext` breakdown tables, docked `15rem`
  right-rail legends with linked `DistributionHover`, inline `220 px` and full drillable
  squarified treemaps, 6-tier OKLCH File-Age freshness, recent commits with ref chips
  and collapsible diff summaries, optional open PRs and native stacks, KPress-rendered
  `README.md` with docked TOC, and conditional SoftSchema, Lean 4, and agent-harness
  collection panels.
- **100% coverage of `vizz`’s 19 visualization paradigms without vertical bloat:** Map
  every core atlas plate (`01`–`13`) and every Mathlib4 plate (`M1`–`M6`) onto seven
  orthogonal vertical bands paired with quiet per-band `PlateRegistry` horizontal lens
  switchers.
- **Strict adherence to shared visual and interaction invariants:** Uphold all seven
  principles in [docs/design-principles.md](../design-principles.md) and MetaBrowser’s
  OKLCH design system (`Source Sans 3 Variable` for data and chrome, `PT Serif` for
  documents and editorial titles, `0 px` architectural frames, unified `@container
  (width >= 70rem)` `15rem` right rail, vertical-only `scaleY(2)` hover lift, and
  identity-preserving hover filters).
- **Strict separation of measured structure and uneven review annotations:** Keep
  `vizz.dossier/2` strictly objective (`measured` and `heuristic` telemetry with zero
  blanket per-file verdicts) and layer `vizz.dossier.overlay/2` spatial annotations
  unevenly on top behind a global Review Lens toggle.
- **Continuous four-level zoom into full native reading:** Connect every mark, table
  row, treemap cell, commit diff entry, search hit, and sidenote to `TooltipDock` (`L2
  FitStrip`), universal `1×–4×` vector zoom and full-screen plate focus (`⤢`), and the
  upgraded `VizDoc` Reader (`L2 FitStrip` ↔ `L3 TileRibbon`, 8-slider LOD and VRAM
  telemetry drawer, and WebKit-safe `L4 DomReader`).
- **Backwards-compatible wire schema (`vizz.dossier/2`):** Add all new top-level fields
  and per-file 20-bin symbol DNA (`bar`) purely additively so every `vizz.dossier/1`
  consumer continues to work and the UI degrades cleanly on v1 payloads.

## Non-Goals

- Adding external JavaScript bundlers, frameworks, or runtime npm/PyPI dependencies.
  Everything remains zero-runtime-dependency ES2020 and strictly typed Python on
  `fdu >= 0.8.0`.
- Stacking 20+ independent Canvas2D panels vertically on one page.
  Alternate visual metaphors live strictly inside per-band `PlateRegistry` horizontal
  lenses.
- Injecting synthetic Lean 4, SoftSchema, GitHub PR, or agent-harness data on
  repositories where those artifacts do not exist.
  Every conditional panel renders strictly from present repository evidence and stays
  absent otherwise.
- Replacing native browser DOM reading, find-in-page (`⌘F`), copy, or print at `L4`
  with a Canvas2D text editor.
- Embedding machine-dependent wall-clock timing assertions into CI.
  Deterministic structural contract tests gate CI; real-hardware frame and extraction
  timings are measured locally during Layer 4 QA.

## Design Thesis: Reveal Natural Complexity, Eliminate Accidental Complexity

### Why Naive 25-Panel Stacking Fails

A naive attempt to merge MetaBrowser’s Overview surfaces (totals, file-type breakdown,
treemap, file age, commits, PRs, README, collections) with `vizz`’s 19 plates produces
a 25-panel scrolling wall that defeats orientation:

1. **Redundant questions masquerade as new insight:** Plotting subsystem file sizes as
   a treemap, a karyotype, a radial mandala, a blueprint wall, and small multiples one
   after another forces the reader to decode five layouts that answer the same question.
2. **Competing legends and disconnected filters fracture trust:** When one panel counts
   gitignored build caches, another counts generated `.claude/` harness scripts, and a
   third silently drops zero-edge docs, numbers contradict each other across scroll
   positions.
3. **Unbounded Canvas2D surfaces exhaust GPU VRAM:** Mounting two dozen high-DPR
   canvases simultaneously pushes macOS WebKit and Chromium backing stores past safe GPU
   memory limits before the reader even reaches the middle of the page.

### The 2-Axis Architecture: 7 Vertical Bands × Horizontal `PlateRegistry` Lenses

The God-View Dossier eliminates accidental visual sprawl by organizing every view along
two orthogonal axes:

- **Vertical axis (7 orthogonal analytical bands):** Each band answers one distinct
  orientation question in narrative order—from *what is on disk and how fresh is it*
  (Band 01) through *boundaries* (Band 02), *complexity and judgment* (Band 03),
  *whole-repo anatomy* (Band 04), *dependency gravity* (Band 05), *temporal evolution
  and live git/PR activity* (Band 06), down to *authoritative documentation and domain
  collections* (Band 07).
  Scrolling downward always moves to a genuinely new analytical dimension.
- **Horizontal axis (quiet per-band `PlateRegistry` lens switchers):** Whenever a
  vertical band admits multiple rich visual paradigms (for instance, whole-repo anatomy
  as a `mnemonic_wall`, a `karyotype_genome`, or an `itol_radial_tree`), those paradigms
  register as peer lenses on that band’s `PlateRegistry` slot behind quiet `.tab-btn`
  controls.
  Only the active lens mounts and rasterizes its Canvas2D stage, sharing one global
  state (`measure`, `showIgnored`, `colorAxis`, `playheadT`, `reviewLens`,
  `activeFilter`, and `TooltipDock`) so switching lenses re-encodes the exact same
  filtered population without changing vertical scroll position or multiplying VRAM.

### Complete Coverage Matrix: MetaBrowser Overview and All 19 `vizz` Plates

Every MetaBrowser Overview surface and every shipping `vizz` plate (`01`–`13` from
`atlas_app.js` and `M1`–`M6` from `mathlib4_app.js`) has one explicit home:

| Band | Core Question | Default Organic Visual | Alternate `PlateRegistry` Lenses | MetaBrowser Surfaces Covered | `vizz` Plates Covered |
| --- | --- | --- | --- | --- | --- |
| **Band 01** | Identity, population, and disk footprint | Masthead, 3-row `Files / Ignored / Total` table, docked Legend, inline `220 px` Treemap, 6-tier File-Age strip, Role and Language stratigraphy, and Reading Spine | Full drillable Squarified Treemap (`treemap_full`) | File Overview controls (`Files`/`Bytes` and `Show ignored`), 3-row totals, 6-group `Group -> Family -> Ext` Details, `15rem` right-rail Legend, `DistributionHover`, compact and full Treemap, 6-tier File Age | `11 spine_ribs` (Reading Spine and category stratigraphy), `M2` L0/L1 directory rollups |
| **Band 02** | System boundaries, packaging, and interface seams | `arch_blueprint` (layered package cards, delivery modes, supply-chain metadata, typed seams) | `coupling_matrix` (Directed N×N Coupling Matrix), `pcb_backplane` (PCB / VLSI Backplane) | Package/manifest inventory and cross-boundary seam diagnostics | `03 boundary_blueprint`, `06 pcb`, `M3 axiomatic_backbone` (N×N Coupling Matrix) |
| **Band 03** | Structural complexity and spatial review lens | `complexity_terrain` (`log(Mass)` × `Coupling \| Churn \| Depth`, uneven `annotations[]` lassos, and docked Tufte Sidenotes) | `geological_tectonics` (Geological Tectonics), `subsystem_xray_multiples` (Tufte Subsystem Small-Multiples X-Ray) | Right-rail editorial margin alignment (`15rem` column) | `10 scatter_terrain`, `M5 pr_terrain`, `05 tectonics`, `08 small_multiples` |
| **Band 04** | Whole-repo anatomy and object-mnemonic map | `mnemonic_wall` (shared `L1 CardAtlas`, Click-a-Bay semantic zoom, and hover arcs) | `karyotype_genome` (Codebase Karyotype and Micro-Locus Magnifier), `itol_radial_tree` (iTOL Radial Tree-of-Code with 5 Concentric Trait Rings) | `VizDoc` Retina thumbnails and folder/module semantic drill | `02 blueprint_wall`, `M2 multi_granularity`, `01 genome`, `13 itol_mandala`, `M6 phylo_mandala` |
| **Band 05** | Dependency gravity, topology, and blast radius | `bowtie_loom` (5 toggleable edge layers, code-only Tarjan SCC, isolated Doc Cycle Ring, live BFS blast radius) | `watershed_basin` (Hydrological Watershed River Basin), `radial_hive_plot` (Radial 4-Axis Hive Plot) | Multi-layer code-vs-doc isolation and transitive impact readout | `04 bowtie`, `07 watershed`, `12 hive_loom` |
| **Band 06** | Evolution, commits, PRs, and live activity | Scrubbable `CodeRiver` (`Cumulative LOC \| Churn Δ LOC \| Depth Strata \| PR Kinds`, Shockwave Beacons, Playhead), Recent Commits Swimlane, and Open PRs and Native Stacks Strip | `subsystem_mini_rivers` (Subsystem Mini-River Multiples) | Git Commits history (ref chips, relative File-Age ink, diff summary), GitHub Pull Requests, and Native Stacks readiness | `09 chronicle_strata`, `M1 living_river`, `M3` (Depth Strata), `M4 domain_multiples` |
| **Band 07** | Documentation, authoritative README, and conditional domain collections | Collapsible KPress-rendered `README.md` with docked `15rem` right-rail TOC, Folded-Paper `VizDoc` Docs Strip, staleness drift audit, and conditional SoftSchema, Lean 4, and Agent Harness panels | Inline Docs filter (`All prose \| Drifting \| High centrality`) | Folder Overview KPress `README.md` card and TOC rail, SoftSchema collection tables, Agent harness/log accounting | `VizDoc` Markdown miniatures, Lean 4 `sorry`/axiom summary (`M1`–`M6` domain diagnostics) |

### MetaBrowser OKLCH Design System and Unified Right-Rail Geometry

The dossier stylesheet (`dossier.css` layered over `@vizz/web-kit`
`styles/{tokens,layout,components}.css`) enforces six non-negotiable MetaBrowser and
[docs/design-principles.md](../design-principles.md) invariants:

1. **OKLCH Semantic Token Purity (Light and Dark Parity):** Every surface, hairline,
   ink, file-type family (`file-type-registry-v5` via `metabrowser_palette.py`), file
   age stop, and status token resolves through CSS custom properties with matched hues
   across Light and Dark themes.
   Literal hex colors in layout or component CSS are forbidden; translucent washes derive
   strictly from `color-mix(...)` over semantic tokens.
2. **Typography (“Serif Is for Documents”):** `Source Sans 3 Variable` with
   `font-variant-numeric: tabular-nums` renders all UI chrome, KPIs, tables, legend
   entries, badges, tooltips, filenames, paths, and Tufte sidenotes.
   `PT Serif` (with KPress quotes) is reserved strictly for rendered repository Markdown
   prose (Band 07 `README.md`, `VizDoc` previews, `DomReader`) and editorial page or
   band titles.
   System monospace (`ui-monospace`, `SF Mono`, `Menlo`) renders source code, schema
   keys, and x-height-scaled short commit SHAs (`calc(12px * 0.90)`).
3. **Architectural Geometry:** `0 px` border radius (`--radius-chrome`,
   `--radius-document`) for every plate, panel, treemap frame, tooltip, modal, and
   rendered document sheet; `3 px` (`--radius-tag`, `--radius-btn`) for compact tags,
   ref chips, and buttons; `999 px` (`--radius-pill`) strictly for toggleable filter
   pills and circled annotation numerals.
4. **Unified `@container (width >= 70rem)` `15rem` Right-Rail Column:** The dossier
   establishes one outer named container (`container-type: inline-size`) matching
   MetaBrowser’s `@container kpress-doc (width >= 70rem)` breakpoint.
   At `width >= 70rem`, every band with marginalia reserves the exact same **`15rem`
   right-rail track** offset by KPress’s **`3rem` gutter** past the primary card/plate
   measure.
   Three surfaces snap onto that single vertical axis:
   - **Band 01:** Docked Family Legend (one entry per line, color dot aligned to the
     TOC entry mark line, family name aligned to level-1 TOC text, percentage share
     right-aligned to the rail’s trailing edge).
   - **Band 03:** Tufte Sidenotes for `annotations[]`, anchored by vertical sightlines
     to the Complexity Contour Terrain on the left.
   - **Band 07:** Authoritative `README.md` Table of Contents, aligned edge-for-edge
     with Band 01’s Legend and Band 03’s Sidenotes.
   Below `70rem`, Band 01’s Legend wraps cleanly beneath the three tally bars (entries
   wrap whole without splitting dot from label), Band 03’s Sidenotes flow beneath the
   terrain plate, and Band 07’s README TOC collapses behind a trailing floating toggle
   gutter without breaking the card edge.
5. **Vertical-Only `scaleY(2)` Hover Lift and Identity-Preserving Hover:** Distribution
   segments in tally rows and Details bars lift purely vertically on hover via
   `transform: scaleY(var(--viz-hover-grow))` (`--viz-hover-grow: 2`) transitioned on
   `--viz-hover-grow-duration` (`180 ms`), never shifting horizontal neighbors or
   mutating column widths.
   Across both DOM bars and Canvas2D plates (`CanvasMotion`), hovered marks never turn
   generic blue; they preserve their OKLCH identity hue via
   `--viz-data-mark-hover-filter` (deepening in Light theme, lifting in Dark theme) and
   a crisp outline ring.
   Every transition respects `prefers-reduced-motion: reduce`.
6. **Single-Source Linked `DistributionHover`:** One shared hover controller coordinates
   Band 01’s `Files / Ignored / Total` segments, the docked `15rem` Family Legend,
   collapsible Details rows, and both the `220 px` inline and full Treemaps:
   - Hovering a **tally segment** or **treemap cell** names one concrete value, so it
     marks only that segment or cell and displays one anchored tooltip naming the
     category, family, and exact metric (`LOC`, `Files`, and `Bytes`).
   - Hovering a **legend entry** names the family globally, so it marks that family’s
     segment in `Files`, `Ignored`, and `Total`, its parent row in open Details (not
     individual extension sub-rows), and every matching cell in the Treemap, while
     tinting the legend label via `--mb-distribution-ink-share` (`>= 4.5:1` contrast in
     both themes) without resizing or moving the text.
   - Neutral **Other** answers no hover and is never highlighted, since it represents
     heterogeneous small or unclaimed families rather than one coherent identity.

### Strict Two-Layer Data Separation: Structural Base Versus Spatial Review Lens

The dossier maintains a hard schema and rendering boundary between objective facts and
nuanced engineering judgment:

- **Pure structural base (`vizz.dossier/2`):** Every file, directory, commit, and edge
  carries strictly deterministic Tier 1 (`"measured"`) and Tier 2 (`"heuristic"`)
  fields: exact line counts, bytes, ignored status, file-type group/family/extension,
  role, symbols, 20-bin `bar`, multi-layer code/doc edges, code-only Tarjan SCC and
  `wsiCode`/`wsoCode`, import depth, git birth/modification timestamps, and commit
  churn.
  No file receives a blanket directory-inherited complexity stamp, and zero-overlay
  builds remain complete and authoritative on any repository.
- **Uneven spatial Review Lens (`vizz.dossier.overlay/2`):** Review observations
  (`annotations[]`) attach unevenly only where real structural contours warrant
  commentary—a single god module, a multi-file wrapper quad, a private cross-package
  piercing seam, or a mock-only verification gap.
  Tier 2 heuristic annotations fire automatically; optional Tier 3 curated overlays
  carry `commit` and `reviewedAt` stamps (surfacing a quiet commit-drift badge when
  lagging behind `HEAD`) and supersede overlapping heuristics explicitly via
  `replaces`.
  Toggling the global **Review Lens** control turns every lasso, focal halo, review
  badge, and Band 03 Tufte Sidenote on or off without shifting a single pixel of base
  layout geometry.

## The 7-Band God-View Blueprint

Every band below obeys one uniform structural contract: a single-sentence question
header with a quiet right-aligned `PlateRegistry` lens switcher (when alternate lenses
exist), an organic default visual respecting `0 px` framing and OKLCH chroma
discipline, shared filter and hover wiring, and direct drill into `TooltipDock` and the
`VizDoc` Reader.

### Band 01: Identity, Population, and Disk Footprint

- **Question answered:** *What is this repository, how large is its true on-disk and
  authored footprint (including gitignored artifacts), what languages and roles dominate,
  how fresh are its files, and how should I navigate the dossier?*
- **Default organic visual:**
  1. **Editorial Masthead and Telemetry Strip:** Repository identity (`fullName`, default
     branch, x-height-scaled `headSha`, license and copyleft badge, release/registry
     status, provenance badges, CI job count, optional GitHub social proof, and Tier 3
     purpose pitch when present).
  2. **File Overview Control Row:** Single atomic measure switch (**`LOC | Files |
     Bytes`**, defaulting to `LOC` for orientation and switching the entire population
     table, legend, Details table, and Treemap as one transaction with zero competing
     metric columns) paired with the `.filter-check` **`Show ignored`** checkbox
     (checked by default when ignored totals are present; changes only the counted
     population between `Total` and `Files`).
  3. **Three-Row Conserved Population Table (`Files`, `Ignored`, `Total`):** Aligned to
     one shared label-column width (`--file-type-summary-label-width`) with `Total` set
     off by a crisp hairline and `Ignored` dimmed via `--dimmed-content-opacity`.
     Every row renders one exact tabular value plus a horizontal track segmented by
     top-level families in identical order across all three rows; conservation holds
     strictly (`Files + Ignored === Total` for `files`, `bytes`, and `loc`, with zero
     metrics rendering a neutral track and no division artifacts).
  4. **Docked `15rem` Right-Rail Legend:** At `@container (width >= 70rem)`, docks in
     the unified right rail aligned with Band 03 Sidenotes and Band 07 README TOC;
     below `70rem`, wraps cleanly beneath the three tally bars.
     Names at most `LEGEND_TYPE_LIMIT` (`9`) largest families meeting
     `LEGEND_MINIMUM_SHARE_PERCENT` (`1.0%`), plus one trailing neutral **Other** (at
     most 10 entries total).
  5. **Collapsible 6-Group `Group -> Family -> Ext` Details Table:** Starts closed
     behind a bold **Details** toggle (matching MetaBrowser’s **N more** trigger
     grammar).
     Groups all files into six conserved categories (**Code**, **Data**,
     **Documentation**, **Media**, **Archives**, **Other**), nesting families inside
     groups and extensions (plus `(none)` for extensionless files) inside families,
     folding long tails below `LEGEND_MINIMUM_SHARE_PERCENT` into expandable **N more**
     rows, with bold scan-anchor labels and aligned metric bars.
  6. **Inline `220 px` Compact Squarified Treemap:** Sits immediately beneath the
     breakdown inside the primary card width (`height: 220px`, Canvas2D painted with
     `16 px` spatial hit-grid buckets), colored by the exact same family OKLCH palette
     and sharing `DistributionHover` with the bars and legend.
  7. **6-Tier OKLCH File-Age Freshness and Recent Burst Strip:** Displays the
     repository’s elapsed-age distribution across MetaBrowser’s exact six freshness
     tiers—**`< 1m` (`sec`/`live`)**, **`< 1h` (`min`)**, **`< 1d` (`hr`)**, **`< 1w`
     (`day`)**, **`< 1mo` (`wk`)**, and **`>= 1mo` (`old`)**—rendered with
     `--file-age-*` foreground ink and `--file-age-fill-*` translucent fills (text
     color is the sole age hue signal, with zero adjacent color dots and clear hue
     separation from warning orange), accompanied by a compact **Recent Burst** strip
     listing the freshest touched files.
  8. **6-Role and Language Stratigraphy plus Reading Spine:** Honest role bar
     separating `authored-source`, `test`, `doc`, `config-ci`, `fixture`, and
     `generated-harness` (exposing harness/fixture distortion transparently) and a
     compact clickable **Reading Spine** (folding `11 spine_ribs` cues) jumping cleanly
     to Bands 02–07 or curated Tier 3 reading-path steps.
- **Pluggable alternate `PlateRegistry` lens:**
  - `treemap_full` (**Full Drillable Squarified Treemap**): Expands the inline `220 px`
    compact map into a full-stage interactive folder treemap with clickable folder
    drill-down, a labeled **Zoom out** breadcrumb naming the destination folder,
    ignored-entry dimming (`--dimmed-content-opacity`), live `LOC | Files | Bytes`
    re-squarification (`180 ms` layout transition), and linked `DistributionHover`.
- **MetaBrowser parity checklist:** 3-row `Files / Ignored / Total` table; single
  measure switch plus `.filter-check` `Show ignored`; 6-group `Group -> Family -> Ext`
  conserved Details table closed on mount; `<= 10`-entry docked `15rem` Legend;
  vertical-only `scaleY(2)` hover lift; shared `DistributionHover` (`Other` unhoverable);
  `220 px` inline treemap and full drillable treemap; 6-tier OKLCH File-Age primitive
  with single-source freshness ink.
- **Interactive hover, click, and filter contract:**
  - Hovering any tally segment, legend entry, Details row, or treemap cell drives
    linked `DistributionHover`; hovering a Recent Burst file or Reading Spine step opens
    `TooltipDock` (`L2 FitStrip`).
  - Clicking a family in the Legend or Details table sets a global `activeFamilyFilter`
    chip in the Control Deck, highlighting matching files across Bands 02–07.
  - Clicking a treemap folder drills into that subtree; clicking a treemap leaf file or
    Recent Burst row opens the Level-3 `VizDoc` Reader.
  - Clicking a role segment toggles harness/fixture isolation globally.

### Band 02: System Boundaries, Packaging, and Interface Seams

- **Question answered:** *How is this repository divided into packages, runtime layers,
  and distributable artifacts, what supply-chain rules govern it, and where do cross-
  package seams stay crisp versus pierce private internals?*
- **Default organic visual:** `arch_blueprint` (upgraded from Stack #15
  `makeArchBlueprintPlate`):
  - Multi-tier architectural blueprint arranging discovered packages (`python/`,
    `typescript/`, `crates/*`, `plugins/*`, `apps/*`, `docs/`) by runtime tier
    (build/tooling, core engine/library, CLI/server, browser/plugin hosts, external
    engines), wrapping cleanly across repositories with `15+` packages and deduplicating
    repeated external seam pills.
  - Each package card displays ecosystem, delivery mode badges (CLI, library, wheel,
    npm, loopback server, host plugin, offline HTML), verified maturity tone (when
    present), file/LOC mass, test-to-source ratio, and supply-chain markers (lockfile,
    cool-off policy, CI jobs).
  - Cross-package arrows are typed and color-coded via `SEAM_COLORS`: **`declared-seam`**
    (public imports), **`clean-piercing`** (intentional build/asset bridges such as
    `hatch_build.py -> ../typescript/src`), **`fuzzy-piercing`** (unexported scripts
    mixed into package roots), **`private-piercing`** (cross-package imports of
    `_private` symbols), and **`external`** runtime dependencies.
- **Pluggable alternate `PlateRegistry` lenses:**
  - `coupling_matrix` (**Directed N×N Coupling Matrix**, adapted from `M3
    axiomatic_backbone`): Ordered package/subsystem adjacency matrix plotting directed
    outbound rows against inbound columns, highlighting the lower-triangle DAG flow
    band versus upper-triangle feedback arcs, encoding cell density by edge count and
    tagging cells containing `private-piercing` seams with a high-contrast corner tick.
  - `pcb_backplane` (**PCB / VLSI Architectural Backplane**, adapted from `06 pcb`):
    Orthogonal trunk-and-pin bus routing across system zones showing shared bedrock
    buses (such as `_assets.py` or core utility crates), pin fan-out counts, and
    cross-zone bus congestion.
- **MetaBrowser parity checklist:** Preserves `0 px` architectural enclosures, neutral
  passive framing, OKLCH identity colors when no overlay is loaded, and `120 ms`
  identity-preserving hover highlights via `CanvasMotion`.
- **Interactive hover, click, and filter contract:**
  - Hovering a package card, matrix cell, or PCB bus trace highlights all directly
    connected packages and seams, dims unrelated nodes softly, and surfaces exact edge
    counts and piercing evidence in `TooltipDock`.
  - Clicking a package card sets `activePackageFilter` across Bands 03–06 (reflected as
    a dismissible filter chip in the Global Control Deck); clicking again clears it.
  - Clicking a `private-piercing` or `clean-piercing` seam arc or matrix cell opens the
    piercing source file in the `VizDoc` Reader scrolled directly to the offending
    import `lineRange`.

### Band 03: Structural Complexity and Spatial Review Lens

- **Question answered:** *Where is structural mass, coupling, churn, or import depth
  concentrated, and which exact files, clusters, or seams warrant senior-engineer
  attention (distinguishing essential complexity and clean piercings from accidental
  overengineering)?*
- **Default organic visual:** `complexity_terrain` (upgraded from Stack #15
  `makeComplexityTerrainPlate`, fusing `10 scatter_terrain` and `M5 pr_terrain`) paired
  with **docked Tufte Sidenotes** in the unified `15rem` right rail:
  - Pure structural scatter canvas plotting every authored file on `log(Mass)` (X-axis,
    following active `LOC | Files | Bytes` measure where applicable) against a live
    Y-axis switcher: **`Coupling`** (`log(inCode + outCode + 1)`, default), **`Churn`**
    (`log(commits + 1)`), or **`Depth`** (`layerCode` import depth `L0 -> Lmax`).
  - Glyphs encode file role by shape (circle for source, diamond for test/entry, square
    for config/data, folded mark for doc), size by symbol density, and fill by the
    global Color Axis (OKLCH file-type family by default).
  - When **Review Lens** is enabled, uneven `annotations[]` render organically over the
    terrain as soft convex-hull cluster lassos, focal halos, and circled numerals
    (`1..N`) anchored by quiet horizontal/curved sightlines to matching numbered **Tufte
    Sidenotes** in the `15rem` right rail (`essential-core`, `clean-piercing`,
    `possible-accidental`, `boundary-friction`, `transitional-overlap`,
    `verification-gap`, `structural-note`), each carrying its `measured`/`heuristic`/
    `curated` provenance tag.
- **Pluggable alternate `PlateRegistry` lenses:**
  - `geological_tectonics` (**Geological Tectonics and Stratigraphic Cross-Section**,
    adapted from `05 tectonics`): Horizontal sedimentary strata ordered by architectural
    depth (`L0` bedrock at bottom to entrypoints/plugins at top), where monolith
    hotspots (`>= 1,000` physical LOC) and high-tangle hubs (`fi × fo`) surface as
    tectonic ridges and fault lines with churn heat ticks.
  - `subsystem_xray_multiples` (**Tufte Subsystem Small-Multiples X-Ray**, adapted from
    `08 small_multiples`): Synchronized grid of compact per-subsystem/package micro-
    cards displaying uniform-scale LOC distribution, symbol density, code-only tangle
    distribution, test-to-source ratio, and maturity posture side by side so outliers
    jump out visually without reading tables.
- **MetaBrowser parity checklist:** Docked `15rem` right-rail Sidenotes share the exact
  vertical axis and `3rem` gutter as Band 01’s Legend and Band 07’s README TOC;
  informative sidenote prose and evidence strings remain text-selectable
  (`user-select: text`).
- **Interactive hover, click, and filter contract:**
  - Hovering any terrain glyph, tectonic block, or small-multiple item parks
    `TooltipDock` (`L2 FitStrip`) and highlights any linked sidenote.
  - Hovering a Tufte Sidenote in the right rail illuminates its curved sightline, lifts
    every member file/seam in the terrain (or tectonic/X-ray lens), and opens the
    primary anchor file’s `TooltipDock` preview.
  - Toggling the global **Review Lens** off cleanly hides lassos, halos, numerals, and
    sidenotes while keeping base structural terrain coordinates `0.00 px` stationary.
  - Clicking a file glyph or sidenote file citation expands into the `VizDoc` Reader at
    `annotation.lineRange` (when present) or line 1.

### Band 04: Whole-Repo Anatomy and Object-Mnemonic Map

- **Question answered:** *What does every file in every subsystem physically look like
  at a glance—prose pages, symbol-dense engine modules, test suites, or schema
  configs—and how do internal declarations distribute from line 1 to line N?*
- **Default organic visual:** `mnemonic_wall` (upgraded from Stack #15
  `makeMnemonicWallPlate`, unifying `02 blueprint_wall` and `M2 multi_granularity`):
  - Proportional subsystem bays packing 100% of active files (never silently dropping
    zero-edge docs or configs) with distinct object mnemonics: folded-corner Retina
    `PT Serif` pages for Markdown documents, line-ordered symbol-DNA cards for source
    code, and schema-key ledgers for JSON/TOML/YAML.
  - Powered by **`VizDoc`’s shared `L1 CardAtlas`** (mip-stepped GPU texture pages
    capped at `64 MiB` VRAM via `SurfaceBudget`, rasterized incrementally during idle
    frames so pan and `1×–4×` vector zoom sustain smooth frame pacing even past `1,000`
    files).
  - Supports **Click-a-Bay Semantic Zoom** (`L0` Whole Repo → `L1` Focused Subsystem Bay
    filling the stage at elevated Retina LOD with a crisp `← All Bays` breadcrumb → `L2`
    Individual File via `TooltipDock` / `VizDoc` Reader), per-stage LOD preset selector
    (`Retina Text`, `Ultra Micro`, `Editorial Sketch`), and graceful hover-swept
    dependency arcs.
- **Pluggable alternate `PlateRegistry` lenses:**
  - `karyotype_genome` (**Codebase Karyotype / Genome and Micro-Locus Magnifier**,
    adapted from `01 genome`): Renders every subsystem as a horizontal chromosome track
    packing all active files (`√LOC` band widths), painting each file’s exact **20-bin
    symbol-DNA barcode (`file.bar`)** inside the band, synchronized inbound/outbound
    coupling ridge sparklines directly above the chromosome, cross-chromosome synteny
    ribbons on hover, and a pinned **Click-to-Magnify Micro-Locus Strip** along the
    bottom displaying every extracted declaration from line 1 to line N (highlighting
    Lean `sorry` or test loci cleanly).
  - `itol_radial_tree` (**iTOL Radial Tree-of-Code with 5 Concentric Trait Rings**,
    adapted from `13 itol_mandala` and `M6 phylo_mandala`): Hierarchical radial tree
    (`Root -> Package/Group -> Directory -> File`) around a hollow center carrying
    bundled dependency chords, ringed by five concentric data tracks: (1) File-Type
    OKLCH Family, (2) File Role, (3) Mass (`log(LOC)` or active measure), (4) Coupling
    and Transitive Blast Radius (`wsiCode`), and (5) File-Age Freshness / Alert ring
    (cycles, monoliths, or Lean `sorry` markers).
- **MetaBrowser parity checklist:** Respects global Color Axis (`File Type | Role |
  Coupling | Recency | Maturity`), preserves OKLCH identity hue on hover, enforces
  bounded `SurfaceBudget` VRAM, and accounts honestly for all files.
- **Interactive hover, click, and filter contract:**
  - Hovering any card, chromosome band, or radial leaf displays `TooltipDock` (`L2
    FitStrip`) and traces inbound/outbound dependency arcs or synteny chords across the
    active lens.
  - Clicking a bay header zooms into that bay (`mnemonic_wall`); clicking a file band
    in `karyotype_genome` populates the bottom Micro-Locus Magnifier strip where
    clicking any declaration jumps straight to its exact line in the `VizDoc` Reader;
    clicking a file card pins `TooltipDock`, and clicking the thumbnail or second-
    clicking opens the full `VizDoc` Reader.

### Band 05: Dependency Gravity, Topology, and Blast Radius

- **Question answered:** *What is the repository’s true core-to-periphery dependency
  topology across static imports, facades, browser globals, and build seams, are there
  real code cycles, and what is the transitive blast radius of editing any file?*
- **Default organic visual:** `bowtie_loom` (upgraded from Stack #15
  `makeBowTieLoomPlate` and `04 bowtie`):
  - Sweeping elliptical core-periphery layout placing **West** entrypoints and
    consumers, **Center** core spine/nucleus, **East** bedrock leaves sized by
    transitive inbound blast radius (`wsiCode`), and a **South Satellite Lagoon**
    accounting honestly for zero-edge files and unwired exports.
  - Exposes **5 independent edge-layer toggles** (`static-import`, `cjs-facade`,
    `browser-global`, `build-seam`, `doc-link`).
  - **Code-only Tarjan SCC by default:** SCC counts, bowtie shells, and cycle alerts
    run strictly across active code layers (`1`–`4`), proving a 0-cycle DAG cleanly even
    when Markdown docs link back and forth.
  - **Isolated Doc Cycle Ring:** Toggling `doc-link` on blooms mutual Markdown
    navigation loops inside a clearly labeled, visually distinct **Doc Cycle Ring**
    instead of polluting the code core or misclassifying code files into tendrils.
  - **Live BFS Transitive Blast Radius:** Hovering or pinning any node runs
    instantaneous BFS over the currently toggled edge layers, animating depth-attenuated
    upstream (`wsi`, “what breaks if this changes”) and downstream (`wso`, “what this
    depends on”) arcs and updating a crisp live watershed readout bar (`Direct in/out ·
    Transitive upstream files and LOC · Downstream closure · Cycle status`).
- **Pluggable alternate `PlateRegistry` lenses:**
  - `watershed_basin` (**Hydrological Watershed River Basin**, adapted from `07
    watershed`): Renders dependency flow as converging river tributaries flowing from
    upstream entrypoints through narrow chokepoint confluences into bedrock East
    aquifers, sizing channel widths by transitive dependent LOC (`wsl`) so high-blast-
    radius bottlenecks stand out immediately.
  - `radial_hive_plot` (**Radial 4-Axis Hive Plot**, adapted from `12 hive_loom`):
    Places every file deterministically on four radial axes—**Entrypoints / Consumers**,
    **Core Orchestrators (`in > 0, out > 0`)**, **Bedrock Leaves (`in > 0, out = 0`)**,
    and **Docs / Config / Satellites**—ordered radially by mass/coupling so cross-
    boundary links read as clean, reproducible bezier curves rather than force-directed
    hairballs.
- **MetaBrowser parity checklist:** Neutral periphery framing, zero silent file drops,
  distinct semantic status ink for genuine code cycles (`--status-danger`) versus
  harmless doc loops, and copyable watershed readout text (`user-select: text`).
- **Interactive hover, click, and filter contract:**
  - Toggling any of the 5 edge-layer pills recomputes live SCC counts and BFS blast
    radius immediately (`180 ms` layout transition) and updates the stage KPI pill.
  - Hovering a node traces its live BFS upstream/downstream cone and parks
    `TooltipDock` (`L2 FitStrip`); clicking pins the blast-radius cone so the reader can
    inspect individual impacted files or open any node directly in the `VizDoc` Reader.

### Band 06: Evolution, Commits, PRs, and Live Activity

- **Question answered:** *How has this repository evolved over time, which refactoring
  shockwaves reshaped it, what landed in the latest commits, and what open pull requests
  or stacked review waves are currently in flight?*
- **Default organic visual:** Three coordinated sub-surfaces inside one calm narrative
  band:
  1. **Scrubbable `CodeRiver` Storyline** (`typescript/src/code_river.js`, fusing `09
     chronicle_strata` and `M1 living_river`):
     - Metric switcher: **`Cumulative LOC`** (subsystem growth), **`Churn Δ LOC`**
       (bucketed additions/modifications), **`Depth Strata`** (import depth `L0 -> Lmax`
       evolution from `depthProfile`), and **`PR Kinds`** (`feat`, `fix`, `refactor`,
       `docs`, `test`, `chore` distribution from `prKinds`).
     - Layout switcher: `silhouette`, `wiggle`, `stacked`, `normalized`.
     - **Shockwave Beacons:** Crisp diamond markers rendered along the river rim for
       high-fan-out commits/refactors (`shockwaves[]`), displaying files touched, churn
       LOC, and commit title on hover.
     - **Interactive Timeline Playhead (`playheadT` `0..1`):** Click or drag across the
       river to scrub history; the playhead pill reserves top-rim space without
       colliding with milestone flags, updates a live time-slice readout, and optionally
       dims files born after the playhead across Bands 03–05.
  2. **Recent Commits Swimlane (MetaBrowser Git History Parity):**
     - Newest-first compact commit rows showing x-height-scaled monospace `shortSha`,
       subject, author, relative elapsed age rendered exclusively via the single-source
       6-tier OKLCH File-Age freshness class (`.age-live` … `.age-old`), and inline
       **ref chips** (`HEAD`, local/remote branches, release tags, `3 px` radius).
     - Each row carries a collapsible **Diff Summary** disclosure showing files changed,
       `+insertions / -deletions`, and per-file change rows with clickable paths that
       open straight into the `VizDoc` Reader.
  3. **Open PRs and Native Stacks Readiness Strip (MetaBrowser GitHub Parity):**
     - Rendered automatically when `githubPulls.available` is true (via `--github` or
       live host/sidekick metadata) and cleanly omitted with a quiet single-line offline
       note otherwise.
     - Groups stacked pull requests into **Native Stack** bands showing stack order,
       root base branch, and aggregate readiness alongside standalone open PRs, using
       MetaBrowser’s PR status vocabulary (Draft, Open, Review Ready, Checks
       Passing/Failing, Merge Conflict—keeping warning orange strictly separate from
       File-Age amber).
- **Pluggable alternate `PlateRegistry` lens:**
  - `subsystem_mini_rivers` (**Subsystem Mini-River Multiples**, adapted from `M4
    domain_multiples` using `CodeRiver.drawMiniRiver`): Replaces the single wide river
    with a synchronized small-multiples grid of individual package/subsystem mini-rivers
    sharing one X-axis and synchronized Playhead scrub line so quiet bedrock modules and
    rapidly churning subsystems compare side by side without streamgraph occlusion.
- **MetaBrowser parity checklist:** Single-source 6-tier File-Age freshness ink on
  commit timestamps; x-height-scaled short SHAs (`calc(12px * 0.90)`); ref chips;
  collapsible diff summaries; Native Stacks grouping and PR status vocabulary without
  color collision against age amber.
- **Interactive hover, click, and filter contract:**
  - Hovering a river stream or mini-river highlights that subsystem and reports bucket
    totals; hovering a Shockwave Beacon surfaces the refactoring commit details;
    dragging the Playhead synchronizes `playheadT` in the Global Control Deck.
  - Clicking a commit row toggles its inline Diff Summary; clicking a diff file path
    opens the `VizDoc` Reader; hovering a diff file path opens `TooltipDock`.
  - Clicking an open PR or Native Stack member opens its external URL (when `url` is
    present) or filters touched files when available in live mode.

### Band 07: Documentation, Authoritative README, and Conditional Domain Collections

- **Question answered:** *What does the repository’s own authoritative `README.md` say,
  which supporting documents matter most (and which have drifted behind shipped code),
  and what domain-specific structured collections (SoftSchema, Lean 4, or agent
  harnesses) live in this repository?*
- **Default organic visual:** Three clean sub-surfaces sharing the unified layout grid:
  1. **Authoritative `README.md` Panel (MetaBrowser Overview Parity):**
     - Collapsible document sheet (expanded by default when a root `README.md` exists,
       collapsible to a compact header strip so deep structural inspection stays rapid)
       rendering `README.md` in `PT Serif` with KPress typography, tables, fenced code
       blocks, alerts, and preserved authored alignment (`align="center"` logos/titles)
       at the exact same reading measure and card edge as an opened Markdown document.
     - **Docked `15rem` Right-Rail Table of Contents:** At `@container (width >=
       70rem)`, the README’s hierarchical TOC docks into the unified `15rem` right rail
       (3rem past the document card), sharing the exact vertical column of Band 01’s
       Legend and Band 03’s Tufte Sidenotes; below `70rem`, it collapses behind a
       trailing toggle gutter.
       Clicking any TOC entry scrolls the README smoothly in place without leaving the
       dossier; a `⤢ Open in VizDoc Reader` action launches full-height reading.
  2. **Folded-Paper `VizDoc` Docs Contact Strip and Staleness Drift Audit:**
     - Prominence-ranked grid of miniature folded-paper Retina `VizDoc` Markdown
       thumbnails (`PT Serif` H1/H2/table/code skeletons via `L1`/`L2` rendering),
       strictly covering human-authored documentation (excluding legal `LICENSE`
       boilerplate and generated `.agents`/`.claude` skills by default).
     - Each miniature displays incoming link centrality, document role (`Architecture`,
       `Spec`, `Guide`, `Research`, `Reference`), line count, and quiet **staleness
       drift audit** ticks wherever deterministic checks detect prose lagging behind
       shipped code (such as `"planned"` labels on existing modules or stale test
       counts).
     - Quiet inline filter pills (`All prose | Drifting | High centrality`) plus
       `Show all N docs` expansion beyond the initial `32`-card cap.
  3. **Conditional Domain Collection Panels (Zero Synthetic Injection):** Each panel
     renders **strictly** when `collections.<domain>.available === true`:
     - **SoftSchema Collections Panel:** Structured table summarizing discovered
       SoftSchema frontmatter contracts (`contract` ID, document count, schema status,
       key frontmatter columns such as `status`, `date`, `verdict`, `owner`, and
       validation posture), where hovering a row peeks the Markdown doc via
       `TooltipDock` and clicking opens it in `VizDoc`.
     - **Lean 4 Formalization Panel:** Rendered only when `.lean` files or
       `lakefile.{toml,lean}` exist—summarizing Lean module count, theorem/lemma/def/
       axiom totals, axiomatic depth `L0 -> Lmax`, and a crisp **`sorry` Locus Alert
       Strip** linking straight to each exact `(file, line, declaration)` containing
       `sorry`.
     - **Agent Harness and Issue Ledger Panel:** Rendered when `.agents/`, `.claude/`,
       `.codex/`, or `.tbd/` directories exist—reporting honest harness file/LOC totals
       (explicitly separated from authored source), byte-identical duplicate hook/skill
       scripts across agent directories, parsed `AGENTS.md` policy grants, and `tbd`
       active/closed bead counts.
- **MetaBrowser parity checklist:** KPress-measure `README.md` sheet with `0 px`
  architectural borders and docked `15rem` TOC rail; in-place heading scroll; SoftSchema
  collection table presentation; explicit agent-harness inventory without distorting
  authored language metrics.
- **Interactive hover, click, and filter contract:**
  - Hovering any Docs Contact Strip thumbnail, SoftSchema record, or Lean `sorry` entry
    opens `TooltipDock` (`L2 FitStrip`); clicking opens the full `VizDoc` Reader
    scrolled to the target heading or exact `sorry` line.
  - Clicking a staleness drift badge opens the drifting document scrolled to the exact
    stale claim line.

## Universal Interaction and Reader Stack

### Global Control Deck

A single flat, translucent `--surface-raised` sticky top bar (`1 px` bottom hairline,
`user-select: none` on controls, `user-select: text` on repo identity and SHA) keeps
every global dimension synchronized across all seven bands:

- **Identity and Band Jump Nav:** Repo name, x-height-scaled short SHA, and quiet
  underline links (`01`–`07`) tracking active scroll position.
- **Measure (`LOC | Files | Bytes`):** Atomic selector synced bidirectionally with Band
  01’s File Overview controls and Treemap.
- **Population (`Show ignored` and Active Filter Chips):** Reflects Band 01’s ignored
  toggle and surfaces dismissible filter chips whenever a package, family, role, or
  time playhead filter is active, plus a one-click `Clear` reset.
- **Color Axis (`File Type | Role | Coupling | Recency | Maturity`):** Propagates
  through `VizzDossierPlates.resolveFileColor` across every Canvas2D lens.
- **Time Playhead Pill:** Appears whenever `playheadT < 1.0`, displaying the scrubbed
  date bucket and a one-click reset to `HEAD`.
- **Review Lens Toggle:** Globally enables or disables uneven spatial `annotations[]`,
  lassos, badges, and Band 03 Tufte Sidenotes.
- **`⌘K` / `/` Command Palette:** Unified fuzzy search modal indexing **five entity
  classes**:
  1. All files (path, role, family, LOC),
  2. All `fdu`-extracted symbols (name, kind, file, exact `[lineStart, lineEnd]`),
  3. All Markdown headings (including `README.md` and `docsCatalog` headings),
  4. Recent commits (`shortSha`, subject, author, ref chips), and
  5. Open PRs and Native Stacks (number, title, status, stack name, when available).
  Supports keyboard navigation (`↑`/`↓`, `Enter`, `Esc`), quick category filter chips,
  hover-to-peek, and direct jump to the exact line in the `VizDoc` Reader (or Band 06
  commit/PR expansion).
- **Theme Toggle (`Light` / `Dark`):** Switches OKLCH token themes atomically across
  DOM surfaces and every mounted Canvas2D stage via `AtlasShell`.

### `TooltipDock` 2-Slot Hover Preview and Click-to-Pin

All seven bands share one `TooltipDock` controller (`typescript/src/tooltip_dock.js`)
enforcing Principle 4 of [docs/design-principles.md](../design-principles.md):

- **Calm 2-slot stage parking:** Docks in the opposite visible corner of the active
  stage (`0.00 px` jitter during intra-item movement or same-side sweeps), gliding once
  via `180 ms` GPU `transform` only on genuine colliding-item slot flips.
- **Velocity-gated safe-triangle corridor:** Brisk radial flight (`>= 200 px/s`) inside
  the `±14 px` origin to `+16 px` panel trapezoid freezes active focus so the reader can
  always glide onto the docked card and click its thumbnail without intervening items
  stealing hover.
- **Rich `L2 FitStrip` preview card:** Displays a structured KPI strip (lines, bytes,
  symbols, code coupling, blast radius, age, role, and promoted YAML frontmatter fields
  such as `status`, `verdict`, `date`, `bead`) beside a tall Retina `VizDoc` `L2
  FitStrip` miniature (`PT Serif` Markdown skeleton or landmark-highlighted code).
- **Click-to-pin:** Clicking any file mark pins the card (`is-pinned`); `Esc` or
  clicking outside unpins; clicking the thumbnail (or second-clicking a pinned mark)
  triggers continuous FLIP expansion into the Level-3 `VizDoc` Reader.

### Full-Screen Plate Focus Modal (`⤢`) and Universal `1×–4×` Vector Zoom and Pan

Every Canvas2D band (`Band 01` full treemap, `Bands 02`–`06`) mounts one standardized
stage chrome bar:

- **Quiet `PlateRegistry` Lens Tabs:** Left-aligned `.tab-btn` switches for that band’s
  registered lenses (`aria-selected` synced with `.active`).
- **Universal `1×–4×` Vector Zoom and Pan:** `+`, `−`, live zoom readout (`1.0×`–`4.0×`),
  `Reset`, `⌘/Ctrl + Wheel` cursor-centered zoom, and pointer drag-to-pan.
  Zooming re-renders vector paths, text, and `CardAtlas` mips crisply at native device
  pixel ratio rather than scaling a blurry bitmap.
- **Full-Screen Plate Focus Modal (`⤢`):** Launches a `94 vw × 92 vh` `0 px`-framed
  focus overlay mounting the exact same `PlateRegistry` plate definition, active lens,
  zoom/pan transform, filter state, edge toggles, and `TooltipDock` instance—allowing
  deep inspection of dense repositories (`1,000+` files) without leaving the band, and
  closing cleanly on `Esc` with restored scroll position.

### Upgraded Level-3 `VizDoc` Reader

Clicking any `TooltipDock` thumbnail, file link, search hit, commit diff path, or
sidenote citation FLIP-expands into the `94 vh` native **Full-Document `VizDoc` Reader**
built directly on `typescript/src/vizdoc.js` and
[docs/architecture/vizdoc-architecture.md](../architecture/vizdoc-architecture.md):

1. **Left Rail (`L2 FitStrip` ↔ `L3 TileRibbon` Toggle):** Opens in `L2 FitStrip` for
   whole-document spatial orientation and switches instantaneously (via toggle button or
   wheel zoom) into **`L3 TileRibbon`**—virtualized `512 CSS px` Retina tiles (`15%–85%`
   zoom, zero line-sampling loss on `10,000+` line files, `<= 0.5%` bidirectional
   `LineWindow` sync against rendered DOM sections).
2. **Collapsible 8-Slider LOD and VRAM Telemetry Drawer:** A quiet drawer trigger in the
   Reader header reveals:
   - Preset buttons (`Retina Text`, `Ultra Micro`, `Editorial Sketch`),
   - **Eight independent physical-pixel `textPhysPx` sliders**—one per
     `VizDoc.ELEMENT_CLASSES` entry (`title`, `frontmatter`, `heading`, `codeLandmark`,
     `table`, `diagram`, `prose`, `code`)—driving `createLodPolicy` live across both
     `FitStrip` and `TileRibbon`, and
   - **Live `SurfaceBudget` VRAM Telemetry** displaying current versus ceiling usage for
     `CardAtlas` (`<= 64 MiB`), `TileRibbon` (`<= 24 MiB`), and `FitStrip`
     (`<= 8 MiB`), active cached tile count (`<= 16`), and atlas hit rate.
3. **WebKit-Safe and Chromium-Safe `L4 DomReader` Center Pane:** Preserves native
   browser `⌘F`, drag selection, copy, accessibility, and print while enforcing every
   empirical bound from `metabrowser/docs/arch-large-content-rendering.md`:
   - **500-line incremental code pager** appending chunks progressively on scroll (or
     jumping directly to the target chunk when opened at a specific symbol/line) with
     uniform syntax highlighting capped cleanly at `SYNTAX_HIGHLIGHT_MAX_BYTES`
     (`256 KiB`),
   - **64 KiB (`65,536` UTF-16 code units) WebKit-safe `TextChunk` splitting** via
     `VizDoc.splitTextChunks` without ever bisecting UTF-16 surrogate pairs, and
   - **`content-visibility: auto` Markdown sections** chunked every `128` lines
     (`MARKDOWN_SECTION_LINES`) carrying monotonic `[data-ln-start]` and `[data-ln-end]`
     attributes for exact `O(log B)` `LineWindow` viewport sync.
4. **Right Rail (Outline, Multi-Layer Dependencies, and Review Banner):** Clickable
   symbol or heading outline, multi-layer inbound and outbound dependency links (jumping
   directly to neighboring files), and a contextual Review Lens banner whenever the open
   file belongs to one or more `annotations[]`.

## `vizz.dossier/2` Wire Schema Contract

### Versioning and 100% Backwards Compatibility With `vizz.dossier/1`

- `schema` advances from `"vizz.dossier/1"` to **`"vizz.dossier/2"`**.
- **Strict additive evolution:** Every existing `vizz.dossier/1` top-level key
  (`generatedAt`, `repo`, `kpis`, `languages`, `roles`, `gitHistory`, `packages`,
  `seams`, `profile`, `zones`, `groups`, `files`, `edges`, `docsCatalog`,
  `complexityAudit`, `annotations`, `diagnostics`, `overlay`, `fileContentsGzB64`) and
  every existing per-file field retains its exact name, type, and semantics.
- **Graceful v1 client fallback:** `dossier_app.js` and all `PlateRegistry` lenses
  detect missing v2 keys cleanly—computing lightweight client-side fallbacks where
  possible (such as deriving unignored-only population and a basic `dirTree` from
  `files[]`) and hiding Git-diff, PR, or collection sub-surfaces when absent—so any
  archived `vizz.dossier/1` JSON continues to render without error.

### New Top-Level Fields in `vizz.dossier/2`

All new fields carry deterministic `"measured"` provenance (except `githubPulls`, which
is optional remote metadata with explicit `available: boolean` and `fetchedAt`
timestamp).

#### 1. `population` (Conserved `Files / Ignored / Total` and 6-Group Breakdown)

Powered by an `fdu` dual-scope or ignored-aware rollup so `unignored + ignored === all`
holds identically across `files`, `bytes`, and `loc` (for binary/ignored files without
line counts, `loc` is `0` while `files` and `bytes` remain exact):

```json
{
  "schema": "file-type-breakdown-v1",
  "totals": {
    "unignored": { "files": 141, "bytes": 2910827, "loc": 64564 },
    "ignored":   { "files": 812, "bytes": 48210432, "loc": 0 },
    "all":       { "files": 953, "bytes": 51121259, "loc": 64564 }
  },
  "legend": {
    "limit": 9,
    "minSharePct": 1.0
  },
  "groups": [
    {
      "id": "code",
      "label": "Code",
      "unignored": { "files": 86, "bytes": 2410000, "loc": 56960 },
      "all":       { "files": 102, "bytes": 2900000, "loc": 56960 },
      "families": [
        {
          "id": "python",
          "label": "Python",
          "colorLight": "#0285d5",
          "colorDark": "#5caef3",
          "unignored": { "files": 34, "bytes": 620000, "loc": 17475 },
          "all":       { "files": 34, "bytes": 620000, "loc": 17475 },
          "extensions": [
            {
              "ext": ".py",
              "unignored": { "files": 34, "bytes": 620000, "loc": 17475 },
              "all":       { "files": 34, "bytes": 620000, "loc": 17475 }
            }
          ]
        }
      ]
    }
  ]
}
```

- **Group ID invariant:** `groups[]` follows MetaBrowser’s conserved six-group order:
  `code`, `data`, `docs`, `media`, `archives`, `other`.
- **Conservation invariant:** For every measure `m` in `{files, bytes, loc}` and both
  populations `{unignored, all}`: `unignored[m] <= all[m]`, `sum(groups) === totals`,
  `sum(group.families) === group`, and `sum(family.extensions) === family`.
  Extensionless files record `"ext": "(none)"`; unclaimed types map to family `"other"`.

#### 2. `dirTree` (Compact Directory Tree for Inline and Full Squarified Treemaps)

```json
{
  "id": "d0",
  "name": "vizz",
  "path": "",
  "ignored": false,
  "unignored": { "files": 141, "bytes": 2910827, "loc": 64564 },
  "all":       { "files": 953, "bytes": 51121259, "loc": 64564 },
  "dominantFamily": "javascript",
  "familyBytes": { "javascript": 1240000, "python": 620000 },
  "children": [ "...nested DirNode[]" ],
  "fileIds": [0, 1, 2]
}
```

- **Bounded size invariant:** To prevent multi-megabyte JSON bloat on huge ignored trees
  (`node_modules/`, `target/`), ignored subtrees collapse beyond depth `3` (or
  `MAX_DIR_TREE_NODES = 2,500`) into exact aggregate directory nodes (`children: []`,
  `collapsed: true`) whose `all` totals remain 100% conserved.
- Unignored leaf files reference `fileIds[]` (indices into `files[]`), avoiding any
  duplication of file metadata.

#### 3. `recency` (6-Tier OKLCH File-Age Freshness and Recent Burst)

```json
{
  "referenceTs": 1766880000,
  "tiers": [
    { "id": "sec", "label": "< 1m",   "maxAgeSec": 60,       "files": 0,  "bytes": 0,       "loc": 0,     "sharePct": 0.0 },
    { "id": "min", "label": "< 1h",   "maxAgeSec": 3600,     "files": 4,  "bytes": 92100,   "loc": 2110,  "sharePct": 2.8 },
    { "id": "hr",  "label": "< 1d",   "maxAgeSec": 86400,    "files": 18, "bytes": 410000,  "loc": 9820,  "sharePct": 12.8 },
    { "id": "day", "label": "< 1w",   "maxAgeSec": 604800,   "files": 89, "bytes": 1900000, "loc": 42100, "sharePct": 63.1 },
    { "id": "wk",  "label": "< 1mo",  "maxAgeSec": 2592000,  "files": 22, "bytes": 390000,  "loc": 8134,  "sharePct": 15.6 },
    { "id": "old", "label": ">= 1mo", "maxAgeSec": null,     "files": 8,  "bytes": 118727,  "loc": 2400,  "sharePct": 5.7 }
  ],
  "recentBurst": [
    { "fileIdx": 12, "path": "explorations/repo-dossier/extract_dossier.py", "modTs": 1766879400, "tier": "min", "family": "python", "commits": 14 }
  ]
}
```

- `referenceTs` locks the extraction timestamp so static offline HTML snapshots preserve
  deterministic tier counts while live `vizz serve` / `metabrowser` views can re-tell
  elapsed ages relative to `Date.now()`.
- `recentBurst[]` holds at most `16` freshest authored/doc files ordered by descending
  `modTs`.

#### 4. `recentCommits` (Bounded Git Swimlane With Ref Chips and Diff Summaries)

```json
[
  {
    "sha": "213ad37f8c2a...",
    "shortSha": "213ad37",
    "author": "Joshua Levy",
    "ts": 1766878900,
    "subject": "Merge pull request #16 from jlevy/feat/vz-f9hy-dossier-multi-repo-scale",
    "refs": [
      { "kind": "head", "name": "main" },
      { "kind": "branch", "name": "origin/main" }
    ],
    "filesChanged": 7,
    "insertions": 412,
    "deletions": 118,
    "diffFiles": [
      { "path": "explorations/repo-dossier/dossier_plates_arch.js", "fileIdx": 14, "status": "M", "ins": 190, "del": 64 }
    ]
  }
]
```

- Bounded to the newest `50` commits (`MAX_RECENT_COMMITS = 50`) and at most `20`
  `diffFiles[]` entries per commit (plus `truncatedFiles: int` when exceeded) so huge
  vendor commits never bloat the payload.
  Non-Git directories emit `[]`.

#### 5. `shockwaves` (`CodeRiver` Refactoring and Milestone Beacons)

```json
[
  {
    "idx": 11,
    "bucketLabel": "2026-12-26",
    "sha": "e1a9b44...",
    "shortSha": "e1a9b44",
    "ts": 1766782200,
    "title": "Redesign dossier as hover-first Metabrowser report browser",
    "filesTouched": 19,
    "churnLoc": 3420,
    "kind": "refactor"
  }
]
```

- Deterministic detector selects up to `12` top high-fan-out or high-churn commits
  aligned to `gitHistory.buckets` indices (`idx`), feeding `CodeRiver.renderRiver`’s
  `overlays.shockwaves` directly.

#### 6. `prKinds` (Temporal Activity Classification for `CodeRiver`)

```json
{
  "buckets": ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"],
  "series": [
    { "id": "feat",     "label": "Features",  "values": [12, 8, 6, 4] },
    { "id": "fix",      "label": "Fixes",     "values": [4, 7, 9, 3] },
    { "id": "refactor", "label": "Refactors", "values": [2, 3, 5, 2] },
    { "id": "docs",     "label": "Docs",      "values": [5, 4, 2, 1] },
    { "id": "test",     "label": "Tests",     "values": [3, 4, 3, 2] },
    { "id": "chore",    "label": "Chore/CI",  "values": [4, 2, 1, 1] }
  ]
}
```

- Classified deterministically from conventional-commit prefixes (`feat`, `fix`,
  `refactor`, `docs`, `test`, `chore`/`ci`/`build`) with fallback heuristics based on
  touched file roles (`test`, `doc`, `config-ci`).

#### 7. `depthProfile` (Import-Depth Stratification `L0 -> Lmax`)

```json
{
  "maxDepth": 6,
  "layers": [
    { "depth": 0, "files": 28, "loc": 11240, "symbols": 412, "topFileIds": [3, 7, 19] },
    { "depth": 1, "files": 19, "loc": 9410,  "symbols": 388, "topFileIds": [11, 22] }
  ],
  "riverSeries": [
    { "id": "L0", "label": "L0 Bedrock", "values": [4200, 7800, 10100, 11240] }
  ]
}
```

- Computed strictly on the code-only DAG (`layerCode`), powering Band 03’s `Depth`
  Y-axis, Band 06’s `Depth Strata` river mode, and Band 07’s Lean 4 axiomatic depth
  summary.

#### 8. `githubPulls` (Optional Open PRs and Native Stacks)

```json
{
  "available": true,
  "fetchedAt": "2026-12-27T22:16:00Z",
  "pulls": [
    {
      "number": 17,
      "title": "feat(dossier): vizz.dossier/2 schema and extractor",
      "author": "jlevy",
      "state": "OPEN",
      "isDraft": true,
      "statusTone": "draft",
      "checksState": "pending",
      "updatedAt": "2026-12-27T22:10:00Z",
      "headRef": "feat/vz-8y9l-god-view-spec-and-dossier-v2",
      "baseRef": "main",
      "additions": 620,
      "deletions": 45,
      "changedFiles": 5,
      "labels": [{ "name": "dossier", "color": "0285d5" }],
      "url": "https://github.com/jlevy/vizz/pull/17",
      "stackId": "stack-1",
      "stackPos": 1
    }
  ],
  "stacks": [
    {
      "id": "stack-1",
      "title": "Unified 7-Band God-View Dossier",
      "rootBase": "main",
      "members": [17, 18, 19, 20],
      "readiness": "in-progress"
    }
  ]
}
```

- Populated strictly when `--github` (or live host GitHub plugin state) is enabled;
  offline runs emit `{ "available": false, "fetchedAt": null, "pulls": [], "stacks": [] }`.
- Native stacks are inferred deterministically from chained `baseRef -> headRef` open
  PR graphs (or explicit stack metadata when available).

#### 9. `readme` (Authoritative Root README Descriptor)

```json
{
  "present": true,
  "path": "README.md",
  "fileIdx": 0,
  "title": "vizz",
  "bytes": 4180,
  "loc": 88,
  "headings": [
    { "level": 2, "id": "quick-start", "text": "Quick Start", "line": 14 },
    { "level": 2, "id": "architecture", "text": "Architecture", "line": 39 }
  ],
  "excerpt": "Multi-scale Retina document rendering and zero-dependency codebase atlases."
}
```

- Full Markdown text is read from the embedded `fileContentsGzB64` archive (always
  prioritized at index 0 inside the 10 MiB archive budget) or `/api/file` in server
  mode, avoiding double storage inside the JSON payload.
- Searches standard root candidates (`README.md`, `README.markdown`, `README.rst`,
  `README.txt`, case-insensitively) and sets `present: false` if absent.

#### 10. `collections` (Conditional Domain Collection Summaries)

```json
{
  "softschema": {
    "available": false,
    "contracts": []
  },
  "lean": {
    "available": false,
    "leanFiles": 0,
    "theorems": 0,
    "lemmas": 0,
    "defs": 0,
    "axioms": 0,
    "sorryCount": 0,
    "sorryLoci": [],
    "maxDepth": 0
  },
  "agentHarness": {
    "available": true,
    "roots": [".agents", ".claude", ".codex", ".tbd"],
    "files": 23,
    "loc": 4193,
    "duplicates": [
      { "sha256Prefix": "8b41c2", "paths": [".claude/hooks/tbd-session.sh", ".codex/hooks/tbd-session.sh"], "loc": 238 }
    ],
    "policyGrants": [
      { "key": "pr-delivery", "value": "autonomous" },
      { "key": "github-stacked-prs", "value": "granted" }
    ],
    "activeBeads": 5,
    "closedBeads": 14
  }
}
```

- When `softschema.available` is true, each `contracts[]` item records `{ contractId,
  title, count, statusCounts, columns[], rows: [{ fileIdx, path, values }] }` (capped
  at `200` preview rows per contract).
- When `lean.available` is true, `sorryLoci[]` records up to `200` exact `{ fileIdx,
  path, line, decl }` pointers for Band 07 and Band 04 (`karyotype_genome`) alert
  highlighting.

#### 11. Per-File `bar` (20-Bin Symbol DNA) and `kc` Extension

Every entry in `files[]` gains two additive fields matching `python/src/vizz/atlas_data.py`
and `typescript/src/atlas_views_a.js` so `karyotype_genome` and `mnemonic_wall` render
real internal declaration anatomy without parsing file text at paint time:

- **`bar` (`int[20]`):** Twenty monotonic line-position bins partitioning lines
  `1..maxLine` (`bi = min(19, max(0, int(((line - 1) / maxLine) * 20)))`), initialized
  to `-1` (empty slice) and storing the highest-priority semantic symbol code present
  in that 5% vertical slice:
  - `-1`: empty (no symbol starts in this slice),
  - `0`: Type / structural landmark (`struct`, `enum`, `union`, `trait`, `interface`,
    `class`, `type_alias`, `protocol`) — priority `5`,
  - `4`: Test or alert locus (`test_*`, `Test*`, or Lean `sorry` locus) — priority `4`,
  - `1`: Block / namespace container (`impl`, `namespace`, `module`) — priority `3`,
  - `3`: Constant / axiom / field (`constant`, `axiom`, `field`, `macro`) — priority `2`,
  - `2`: Function / callable / proof (`function`, `method`, `constructor`, `theorem`,
    `lemma`, `def`, `opaque`) — priority `1`.
- **`kc` (`int[5]`):** Five-element count tuple `[types, blocks, callables, consts,
  testsOrAlerts]` aligned with codes `0..4`.
  Files with zero extracted symbols emit `bar: [-1, ... (-1 × 20)]` and `kc: [0, 0, 0,
  0, 0]`.

### `vizz.dossier.overlay/2` Compatibility

`vizz.dossier.overlay/2` remains unchanged and fully compatible with `vizz.dossier/2`.
Overlay loading validates `schema === "vizz.dossier.overlay/2"`, computes commit lag
against `repo.headSha`, applies `replaces` supersession deterministically over Tier 2
heuristic annotations, and exposes `overlay.staleCommits` so Band 01 and Band 03 can
flag outdated curated notes transparently.

## Staged Implementation Plan and Performance Budgets

Work lands as a four-layer GitHub-native stack under Epic `vz-xre0` (all inside
`explorations/repo-dossier/` plus this specification), followed by graduation in Layer 5.

### Layer 1 (`vz-8y9l`): God-View Spec and `vizz.dossier/2` Data Contract

- [ ] Publish this specification at
  `docs/specs/plan-2026-12-27-unified-god-view-dossier.md`.
- [ ] Upgrade `explorations/repo-dossier/extract_dossier.py` to emit `vizz.dossier/2`
  with conserved `population` (dual unignored and ignored `fdu` rollup and 6-group
  `Group -> Family -> Ext` breakdown), bounded `dirTree`, 6-tier `recency` and
  `recentBurst`, `recentCommits` (with ref chips and bounded `diffFiles`),
  `shockwaves`, `prKinds`, `depthProfile`, optional `githubPulls` (with Native Stack
  grouping), `readme` descriptor, conditional `collections` (`softschema`, `lean`,
  `agentHarness`), and per-file `bar` (20-bin symbol DNA) and `kc`.
- [ ] Ensure `build_dossier.py` always prioritizes `readme.path` inside the `10 MiB`
  gzipped content archive and remains deterministic (zeroed-mtime gzip, atomic writes,
  zero personal absolute paths).
- [ ] Expand `explorations/repo-dossier/test_extract_dossier.py` with conservation
  invariants (`unignored + ignored === all`, group/family/extension sums), `dirTree`
  collapse invariants, 6-tier `recency` bucketing, `bar` priority encoding, conditional
  collection detection (zero false positives on repos without Lean/SoftSchema), and
  `vizz.dossier/1` backwards-compatibility fixtures.

### Layer 2 (`vz-kyvx`): Band 01 and Band 07 MetaBrowser Overview Parity

- [ ] Implement the unified `@container (width >= 70rem)` `15rem` right-rail grid
  (`3rem` KPress gutter) in `explorations/repo-dossier/dossier.css`, aligning Band 01
  Legend, Band 03 Tufte Sidenotes, and Band 07 README TOC onto one vertical column.
- [ ] Build Band 01 MetaBrowser File Overview surfaces in `dossier_app.js` and
  `dossier_plates*.js`: atomic `LOC | Files | Bytes` switch, `.filter-check` `Show
  ignored`, 3-row `Files / Ignored / Total` table with vertical-only `scaleY(2)` hover
  lift, collapsible 6-group `Group -> Family -> Ext` Details table, docked `15rem`
  Legend, shared `DistributionHover` controller, inline `220 px` compact and full
  drillable Squarified Treemap (`treemap_full`), and 6-tier OKLCH File-Age Freshness
  and Recent Burst strip.
- [ ] Build Band 07 surfaces: collapsible KPress-rendered `README.md` with docked
  `15rem` TOC rail and in-place heading scroll, staleness drift audit badges on the
  Folded-Paper `VizDoc` Docs Strip, and conditional SoftSchema, Lean 4, and Agent
  Harness panels.
- [ ] Expand `explorations/repo-dossier/test_dossier_ui.mjs` to assert population
  conservation rendering, `DistributionHover` segment-vs-legend semantics, `Other`
  non-hoverability, conditional panel omission when `available === false`, and `v1`
  payload fallback.

### Layer 3 (`vz-x94w`): Per-Band `PlateRegistry` Lens Switchers, Band 06 Activity, Universal Zoom/Modal, and Upgraded `VizDoc` Reader

- [ ] Register all alternate horizontal lenses on `PlateRegistry` behind quiet per-band
  `.tab-btn` switchers:
  - Band 02: `coupling_matrix`, `pcb_backplane`,
  - Band 03: `Coupling | Churn | Depth` Y-axis on `complexity_terrain`, plus
    `geological_tectonics` and `subsystem_xray_multiples`,
  - Band 04: `L1 CardAtlas` backing `mnemonic_wall`, plus `karyotype_genome` (with
    bottom Micro-Locus Magnifier) and `itol_radial_tree` (5 Concentric Trait Rings),
  - Band 05: isolated Doc Cycle Ring and live BFS blast-radius readout on `bowtie_loom`,
    plus `watershed_basin` and `radial_hive_plot`,
  - Band 06: `CodeRiver` 4 metrics (`Cumulative LOC | Churn Δ LOC | Depth Strata | PR
    Kinds`), Shockwave Beacons, and Timeline Playhead sync, Recent Commits Swimlane (ref
    chips, File-Age ink, collapsible Diff Summary), Open PRs and Native Stacks strip, and
    `subsystem_mini_rivers`.
- [ ] Wire universal `1×–4×` vector zoom/pan and the `⤢` Full-Screen Plate Focus Modal
  across every Canvas2D stage, preserving live lens, filter, and `TooltipDock` state.
- [ ] Upgrade the Command Palette (`⌘K` / `/`) to index files, symbols, headings,
  commits, and PRs, and upgrade the Level-3 `VizDoc` Reader with `L2 FitStrip` ↔ `L3
  TileRibbon` toggle, the collapsible **8-slider LOD and `SurfaceBudget` VRAM Telemetry
  Drawer**, 500-line incremental code paging, 64 KiB WebKit-safe `TextChunk` splitting,
  and `content-visibility: auto` Markdown sections.
- [ ] Add browserless Node contract tests in `test_dossier_ui.mjs` covering every
  registered `PlateRegistry` lens (paint, hit-test, and empty/single-file edge cases),
  modal mount/unmount lifecycle, `⌘K` 5-entity search, and `VizDoc` 8-slider LOD and
  `SurfaceBudget` enforcement.

### Layer 4 (`vz-4uoe`): Multi-Repo Browser Visual QA, Independent Design Critic, and Code Review Polish

- [ ] Build offline God-View dossiers across four structurally distinct real
  repositories—**`jlevy/vizz`** (polyglot Python/JS with curated overlay),
  **`jlevy/fdu`** (Rust workspace with Python bindings and heavy gitignored `target/`
  footprint), **`jlevy/metabrowser`** (large Python/JS/macOS app with plugins and
  SoftSchema contracts), and **`staxtrace`** (external real-world test target)—plus a
  zero-overlay run of every target.
- [ ] Capture Light and Dark Retina screenshots in headless Chromium and macOS WebKit at
  wide (`>= 70rem`, verifying exact vertical alignment of Band 01 Legend, Band 03
  Sidenotes, and Band 07 README TOC) and narrow (`< 70rem`) viewports.
- [ ] Conduct an independent Design Critic pass (checking all seven principles in
  [docs/design-principles.md](../design-principles.md), WCAG `>= 4.5:1` contrast,
  vertical-only `scaleY(2)` hover, and zero label overlap across all lenses) and an
  independent Senior Code Review pass, resolving every high- and medium-severity finding
  before closing `vz-xre0`.

### Future Layer 5: Graduation Into Shipping `vizz` and `metabrowser`

Once `vz-xre0` passes visual QA and `make check`:

1. **Promote `vizz.dossier/2` extractor into `python/src/vizz/dossier/`** with strict
   `basedpyright`, `ruff`, and pytest coverage, retiring duplicate extraction code paths
   in `extract_fdu_graph.py`.
2. **Expose first-class CLI and loopback server commands:** `vizz dossier <path>`
   (single-file offline HTML with `--overlay`, `--fonts-dir`, `--github`) and
   **`vizz serve --mode dossier <path>`** (live loopback viewer serving on-demand file
   bodies via `/api/file` and live Git/PR refreshes without embedding a 10 MiB blob).
3. **Graduate into `plugins/metabrowser-atlas/`:** Expose the 7-band God-View Dossier as
   the default repository orientation view inside `metabrowser`, backed by a public
   `vizz.safe_fs` helper seam (eliminating `sidekick.py`’s five private `serve._*`
   imports) and verified inside a live `metabrowser` host boot pass.

### Performance and Resource Budgets

Deterministic structural invariants run in `make check` (`pytest` and `node --test`);
local hardware timing budgets are verified during Layer 4 QA on real repositories:

| Dimension | Budget / Ceiling | Enforcement Mechanism |
| --- | --- | --- |
| **Offline `vizz.dossier/2` extraction (`<= 2,000` unignored files)** | `<= 3.0 s` median locally (`fdu >= 0.8.0`, single-pass Git log) | Local benchmark across `vizz`, `fdu`, `metabrowser`, `staxtrace` |
| **Embedded offline content archive (`fileContentsGzB64`)** | `<= 10 MiB` gzipped (root `README.md`, manifests, and top 40 prominent prose docs prioritized first) | Deterministic unit test in `test_extract_dossier.py` |
| **`dirTree` and `recentCommits` JSON caps** | `<= 2,500` `dirTree` nodes (lossless collapsed totals), `<= 50` commits, `<= 20` diff files/commit | Deterministic unit test in `test_extract_dossier.py` |
| **Active Canvas2D VRAM (`VizDoc` `SurfaceBudget`)** | `CardAtlas <= 64 MiB`, `TileRibbon <= 24 MiB`, `FitStrip <= 8 MiB`; evicted canvases reset `width = height = 0` | Deterministic contract test in `test_dossier_ui.mjs` and `test_vizdoc.mjs` |
| **Single-canvas device-pixel height (`RetinaTile`)** | `<= 512 * dpr` device px (well below `16,384 px` Chromium/WebKit cap) | Deterministic contract test (`VizDoc.TILE_CSS_HEIGHT = 512`) |
| **Per-band lens VRAM isolation** | Exactly 1 active Canvas2D lens mounted per band at rest; switching lenses disposes inactive offscreen buffers | Deterministic `PlateRegistry` lifecycle test in `test_dossier_ui.mjs` |
| **Hover and pan/zoom frame budget** | `<= 16 ms` (`60 fps`) steady-state hover via memoized two-stage `PlateRegistry` paint and `CanvasMotion` (`120 ms` hover / `180 ms` layout) | Local Chromium/WebKit QA capture pass |
| **`L4 DomReader` large-file DOM bounds** | `500`-line incremental code chunks, `<= 65,536` UTF-16 code-unit `TextChunk`s (zero split surrogate pairs), `256 KiB` syntax-highlight ceiling, `128`-line `content-visibility: auto` Markdown sections, `<= 0.5%` `LineWindow` alignment error | Deterministic contract tests in `test_vizdoc.mjs` and `test_dossier_ui.mjs` |
| **Tooltip docking stability** | `0.00 px` tooltip movement during intra-item jitter and same-side sweeps; `>= 200 px/s` safe-triangle corridor | Deterministic state-machine tests in `test_tooltip_dock.mjs` and `test_dossier_ui.mjs` |

## References

- [Visual Design Principles](../design-principles.md)
- [VizDoc Multi-Scale Retina Document Rendering Plan](plan-2026-12-23-vizdoc-multiscale-document-rendering.md)
- [VizDoc Architecture Specification](../architecture/vizdoc-architecture.md)
- [Repository Orientation Dossier Research Brief](../research/research-2026-12-25-repo-orientation-dossier.md)
- [Repository Architecture Overview](../architecture.md)
- [Exploration Dossier README](../../explorations/repo-dossier/README.md)
- Sibling `jlevy/metabrowser` repository: `docs/design-system.md` (OKLCH palette,
  Aggregate Distributions, File Age, `@container kpress-doc (width >= 70rem)` right
  rail, and KPress README measure), `docs/arch-large-content-rendering.md` (Chromium and
  WebKit DOM bounds), `docs/reference-git-history.md`, `docs/reference-plugin-github.md`,
  and `docs/reference-files.md` (SoftSchema collections)

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
