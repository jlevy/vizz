# Visual Design Principles for Codebase and Lean Visualization

A working set of design principles developed for the Deep Code and Lean Visualization
Atlas (and future `fdu` and `metabrowser` visual lenses).
Every plate, miniature thumbnail, control, and tooltip in this exploration upholds these
seven invariants.

## 1. Zoomability Into Actual Content

Wherever information exists beneath a visual mark, the reader must be able to zoom
deeper without losing spatial orientation:

- **Deliberate Multi-Level Object Expansion:** Zooming into a file should feel like
  expanding the same object across three continuous levels of granularity, never like an
  accidental modal triggered by pointer hover:
  - *Level 1 (Plate Mark):* Miniature card, glyph, band, or brick in full-repo context.
  - *Level 2 (Anchored Peek and Pin):* Hovering opens an anchored tooltip with a
    high-fidelity **Tall Long-Thumbnail** (real `PT Serif` headings, opening prose,
    landmark declarations, and schema keys).
    Clicking a file mark pins the tooltip so the pointer can travel freely; hovering the
    thumbnail previews expansion without auto-opening a modal.
  - *Level 3 (Continuous FLIP Expansion to Full Content):* Clicking the thumbnail
    document (or clicking a pinned mark a second time) spatially expands that thumbnail
    via a FLIP morph into a near-full-height (`94 vh`) **Full-Document Reader** showing
    the complete syntax-highlighted source file, rendered Markdown prose (with tables,
    lists, frontmatter, and code fences), or structured data, flanked by the same
    thumbnail as a synchronized scroll minimap on the left and clickable outline and
    dependency navigation on the right.
- **Vector Plate Zoom and Pan:** Every visualization stage supports live vector zoom
  (`1× → 4×` via `+`/`−` controls or `⌘/Ctrl + Wheel`) and drag-to-pan so dense
  miniature objects re-render crisply at native Retina resolution instead of pixelating.
- **Multi-Granularity Structural Drill:** Architectural views support moving from System
  Zones to Subsystem Modules to Individual Files to actual lines and declarations.

## 2. Prominence Is Proportional

Visual weight—size, contrast, stroke width, font weight, and color saturation—must scale
strictly with structural significance:

- **Typographic Hierarchy Inside Thumbnails:** Even at miniature scales, H1 headings
  dominate in bold dark `PT Serif`, H2 headings sit clearly subordinate below H1, H3
  subheadings below H2, and paragraph body lines or code blocks recede into quiet
  low-contrast archival washes (`--code-bg`, whisper-light ink) rather than dark boxes
  that compete with titles.
- **Structural Spine Over Noise in Code:** Primary declarations (`struct`, `trait`,
  `enum`, `class`, `theorem`, `axiom`, `sorry`) receive full ink and inline landmark
  text while internal helper lines recede.
- **Chroma Discipline:** Saturated color is reserved for meaningful distinctions such as
  file-type identity, architectural hubs, active focus sightlines, and alerts (`sorry`,
  SCC cycles). Passive framing, borders, and zero-edge periphery stay neutral.

## 3. Visibility

If two visual encodings are possible and one communicates more real information
immediately without overwhelming the eye, prefer the higher-information encoding—subject
to Principle 2 (**Prominence Is Proportional**):

- **Self-Explaining Overview:** Surface the repository’s live file-type distribution bar
  and top family legend at rest so the color language requires no guesswork.
- **Customizable Level-of-Detail (LOD) Micro-Rendering:** Do not hardcode a single
  cutoff where text turns into gray bars.
  Expose independent physical-pixel resolution rules (`VizDoc.LOD_PRESETS`: `retina`,
  `ultra`, `sketch` via `createLodPolicy(preset, dpr)`) controlling per-element
  `sketchPhysPx`, `textPhysPx`, and shared `rampPhysPx` across `title`, `frontmatter`,
  `heading`, `codeLandmark`, `table`, `diagram`, `prose`, and `code` (resolving down to
  `1.8–2.2 px` CSS at `2×` DPR using O(1) character clipping `clipMicro`). Pack vertical
  minimaps monotonically across the full line span with zero blank voids and synchronize
  the viewport indicator against actual rendered source line ranges.
- **Prominent Key Metadata:** Surface high-signal metadata fields—lines, symbol counts,
  direct coupling, blast radius, cycle or `sorry` alerts, and key YAML frontmatter
  fields (`status`, `verdict`, `outcome`, `date`, `bead`, `regime`)—in structured KPI
  strips at the top of tooltips and document headers rather than burying them in prose.
- **Honest Whole-Repo Accounting:** Never silently drop or randomly cap files.
  Account for every active file—including zero-edge docs and data—through structured
  strips, lagoons, or satellite halos.

## 4. Calm 2-Slot Stage Docking and Safe-Triangle Reachability

Extended from `metabrowser`’s “A Tooltip Holds Still” invariant for rich interactive
VizDoc preview cards on dense canvases (`tooltip_dock.js`):

- **Never track raw mouse coordinates or re-anchor per tiny item.** Small 1–2 px pointer
  movements inside an item, and sweeps across sibling rows, bars, cells, or stream
  slices on the same side of a plate, produce `0.00 px` tooltip movement.
- **Calm 2-Slot Stage Dock with Sticky-Slot Hysteresis:** Each plate parks its floating
  preview card in one calm visible corner of the stage (top-right when hovering left
  items, top-left when hovering right items, falling back to bottom corners on narrow
  viewports when top corners would cover an upper-center pointer).
  Once visible on a plate, the card holds completely still in that slot and glides once
  via GPU `transform` (`180 ms`) only when the pointer leaves the corridor and hovers a
  new item that actually collides with the docked card.
- **Zero Magnetic Repulsion:** Pointer-exclusion (`14 px` clearance) applies only on
  initial reveal and on genuine colliding-item slot flips—never while staying on the
  active item or approaching the tooltip border to hover or click it.
- **Velocity-Gated Safe-Triangle Hover Corridor (`safePolygon`):** During brisk radial
  flight (`>= 200 px/s`) from the active item toward the docked tooltip inside the
  trapezoid corridor (`±14 px` origin buffer to `+16 px` panel halo)—even after an
  arbitrary reading pause—focus and canvas highlights stay frozen across intervening
  items so you can always glide onto the tooltip and click its VizDoc thumbnail.
  Non-advancing hops stay instant (`0 ms`), gentle browsing hops inside the cone release
  within `~32 ms`, and pulling away or pausing motionless releases within `<= 55 ms`.
- **Click-to-Pin and Direct Drill:** Clicking the thumbnail opens the full Reader
  immediately; pinning (`atlas_app.js`) or `Esc` gives explicit manual control.

## 5. Restrained Motion and Identity-Preserving Hover

Borrowed directly from `metabrowser`’s `static/styles.css` motion and data-mark hover
system (`--viz-hover-duration: 120ms`, `--viz-hover-ease: ease`,
`--viz-layout-duration: 180ms`, `--transition-fast: 150ms ease`,
`--motion-reveal: 180ms cubic-bezier(0.2, 0, 0, 1)`, and
`--viz-data-mark-hover-filter`), enforced across both DOM controls and Canvas2D plates
through the shared `CanvasMotion` compositor (`canvas_motion.js`):

- **Never Recolor an Item’s Identity Hue on Hover:** Hovering a green, copper, yellow,
  or violet data mark must never turn it into generic blue.
  Preserve the item’s natural hue and express hover focus by scaling larger, deepening
  its own hue in Light theme (`brightness(0.7) saturate(1.35)`) or lifting its own hue
  in Dark theme (`brightness(1.3) saturate(1.25)`), and framing it with a crisp
  high-contrast outline ring.
- **Consistent Token-Driven Transitions Everywhere:** Every interactive DOM control and
  distribution segment transitions via `--transition-fast` or `--viz-hover-duration`
  with zero un-transitioned `:hover` snaps, and every Canvas2D stage (both inline plates
  and full-screen modals across both atlases) cross-dissolves hover changes on
  `--viz-hover-duration` (`120 ms` CSS `ease`) and drill/axis/filter/theme transitions
  on `--viz-layout-duration` (`180 ms`), respecting `prefers-reduced-motion: reduce`.

## 6. Typography and Architectural Geometry

- **Faces (MetaBrowser Fontset/v1 and “Serif Is for Documents” Rule):** Pluggable
  MetaBrowser fontsets defaulting to **`Public`** (`Public Sans` with `Arimo` `0–9`
  tabular numerals, `Gelasio` serif, and `Google Sans Code` monospace), while also
  supporting `KPress` (`Source Sans 3` and `PT Serif`), `Hanken`, `Hyperlegible`,
  `Noto`, `Plex`, and `System`. `--font-sans` (with `--tabular-numerals`) governs all
  data information, telemetry, metrics, UI chrome, chrome prose, tooltips, tables,
  labels, badges, and filenames or paths; `--font-serif` is strictly for rendered
  repository document text (prose and document headings inside Markdown previews and
  readers) and editorial titles (page and plate titles); `--font-mono` (with optical
  `font-size-adjust`) governs source code and structured data literals.
- **Weight Tiers:** Use MetaBrowser’s three-tier UI weight tokens (`--weight-normal`,
  `--weight-medium`, `--weight-bold`) plus role-specific prose and monospace weights
  (`--mb-prose-*`, `--mb-mono-*`) rather than hardcoded numeric weights, and avoid
  `-webkit-font-smoothing: antialiased` so normal-weight strokes keep native stem
  density.
- **Corners:** Square architectural frames (`0 px` radius) for plates, enclosures,
  cards, bays, tooltips, modals, and document pages; rounded corners reserved for
  semantic shapes (`999 px` toggleable filter pills, `3 px` compact tags and buttons).
- **CSS-Colocated Design System Documentation:** Document token semantics, surface
  roles, border-radius rules, motion curves, and color-channel meanings directly in
  comments beside the CSS custom properties and rules in `atlas.css` so the stylesheet
  serves as the live source of truth rather than drifting from external prose.

## 7. Unified OKLCH UI and File-Type Color System

Mapped directly from `metabrowser`’s `color_oklch.py`, `recommended-file-types.toml`
(`file-type-registry-v5`), and `styles.css`:

- **Light and Dark Theme Parity:** Every file-type family uses its gamut-clamped
  `LIGHT_THEME` and `DARK_THEME` OKLCH band color (for example, Rust copper, Python
  blue, TypeScript yellow, Lean royal blue, Markdown blue, Runbook green, JSON teal,
  TOML sienna, YAML red-orange, JSONL emerald).
- **Consistent Semantic Scales:** Highlight.js syntax colors (`--color-syntax-*`) for
  declarations and source highlighting, the six-stop neutral-to-amber File-Age ramp for
  git recency, and `--status-*` tokens for cycles, `sorry` blocks, and verification
  states.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
