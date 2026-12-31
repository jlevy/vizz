# Vizz Design System

This specification defines the tokens, typography, geometry, control families, and
Canvas2D visualization contracts shared across standalone `vizz` atlases, the
orientation dossier workbench, `vizz serve`, `@vizz/web-kit`, `VizDoc`, and MetaBrowser
host plugins.

## Scope and Inheritance from MetaBrowser

`vizz` incorporates MetaBrowser’s `docs/design-system.md` by reference for every
overlapping UI primitive, color semantic, optical font calibration rule, focus ring,
scrollbar treatment, motion duration, reader message convention, and accessibility
requirement. Where both tools draw the same concept, `vizz` uses MetaBrowser’s exact
token values and interaction rules so standalone atlases and embedded MetaBrowser
plugins behave as one workbench.

The design system is organized into three tiers:

1. **Inherited from MetaBrowser:** OKLCH palette semantics, cross-theme hue invariance,
   `Fontset/v1` optical calibration with `Public` as default, 9-rung weight vocabulary,
   joined pill choosers, square color swatches, inset focus rings, `@supports`-gated
   slim scrollbars, `forced-colors: active` overrides, and restrained motion durations.
2. **Vizz Aliases and Host Plugin Bridge:** Short semantic aliases on `:root`
   (`--surface`, `--accent`, `--danger`, `--warn`, `--ok`) mapped to MetaBrowser’s
   tokens, paired with a strict Host Plugin Token Contract so `plugins/metabrowser-atlas/`
   and `plugins/metabrowser-vizdoc/` read MetaBrowser’s live custom properties directly
   without light-hex leakage in dark mode.
3. **Vizz Visualization Extensions:** Canvas2D palette normalization and `fontEpoch`
   re-measurement, `CanvasMotion` dual-buffer transitions, `TooltipDock` 2-slot
   stage-docked interactive previews, `VizDoc` `L0`–`L4` physical-pixel LOD and VRAM
   budgets, `CodeRiver` PR lineage overlays, Complexity Contour Terrain and Cycle
   Inspector, and the 7-Band Workbench with Plate Focus Modal.

### Stylesheet Layer Map

| File | Scope | Ownership |
| --- | --- | --- |
| [tokens.css](../typescript/src/styles/tokens.css) | Layer 1 | Light and dark OKLCH palette, file-age, size, git-ref, syntax, typography, spacing, geometry, z-index, scrollbar, and motion tokens |
| [layout.css](../typescript/src/styles/layout.css) | Layer 2 | Base reset, inline `code` scale, zero-specificity focus base, `@supports`-gated scrollbars, `forced-colors` tokens, sticky deck, hero, distribution bar, and plate framing |
| [components.css](../typescript/src/styles/components.css) | Layer 3 | Shared controls (`.seg`, `.zoom-ctl`, `.cat-pill`, `.rail-mode-seg`, `.vd-presets`), `TooltipDock` panel, `VizDoc` reader, `.md-reader`, syntax tokens, `forced-colors`, and reduced-motion safety net |
| [atlas.css](../typescript/src/atlas.css) | Bundled | Exact byte-for-byte concatenation of `tokens.css`, `layout.css`, and `components.css` (enforced by contract tests) |
| [dossier.css](../explorations/repo-dossier/dossier.css) | Workbench | 7-Band orientation dossier, left Atlas Directory sidebar, `.seg-group`, unified zoom groups, README card, commits and PR activity strip, Cycle Inspector, and Plate Focus Modal |
| [plugins/metabrowser-atlas/styles.css](../plugins/metabrowser-atlas/styles.css) | Host plugin | `.mb-vizz-atlas-*` styles bound to MetaBrowser host tokens with OKLCH-only fallbacks |
| [plugins/metabrowser-vizdoc/styles.css](../plugins/metabrowser-vizdoc/styles.css) | Host plugin | `.mb-vizdoc-*` styles bound to MetaBrowser host tokens with OKLCH-only fallbacks |

See [Design Principles](design-principles.md) for the twelve cross-product invariants
motivating these rules.

## Color Tokens, MetaBrowser Alias Map, and Plugin Host Token Contract

All colors in `vizz` stylesheets use OKLCH (`oklch(L% C H)` or `oklch(L% C H / A)`) or
`color-mix(...)`. Raw `#hex`, `rgb()`, and `hsl()` literals are prohibited in
stylesheets. Three perceptual rules govern every palette token:

- **Hue invariance across themes:** Light and dark overrides adjust lightness (`L`) and
  chroma (`C`) for contrast against their surface without rotating semantic hue. Status
  error stays at `27.2°`, warning at `50°`, success at `149.18°`, accent/link at
  `246.71°`, and Markdown (`--ft-md`) at `246.71°` (aligned with
  `file-type-registry-v5`).
- **Separate text inks and graphical fills:** Semantic status text tokens (`--danger`,
  `--warn`, `--ok`, aliased as `--status-{error,warning,success}-text`) meet WCAG AA
  (`>= 4.5:1`) on `--surface` in both light and dark themes. Graphical fills
  (`--status-{error,warning,success}-fill`) remain slightly brighter where bar segments
  or markers carry area rather than small text.
- **Solid-accent foreground ink:** `--on-accent` pairs `oklch(100% 0 89.9)` in light
  mode with `oklch(18.2% 0 89.9)` in dark mode so text on solid `--accent` fills clears
  WCAG AA/AAA in both themes.

### Normative Token and Alias Map

| Role | Vizz Token (`tokens.css`) | MetaBrowser Host Token | Light Value | Dark Value |
| --- | --- | --- | --- | --- |
| Primary surface | `--surface` / `--surface-plate` | `--viz-surface` / `--bg` | `oklch(100% 0 89.9)` | `oklch(25.8% 0.019 266.8)` / `20.6%` |
| Page ground | `--bg` | `--viz-surface-raised` / `--bg` | `oklch(98.5% 0 89.9)` | `oklch(20.6% 0.014 270.6)` |
| Raised toolbar / sidebar | `--surface-raised` | `--sidebar-bg` / `--header-bg` | `oklch(98.44% 0.0015 247.84)` | `oklch(23.7% 0.018 269.4)` |
| Sunken track / well | `--bg-subtle` | `--viz-surface-sunken` | `oklch(96.8% 0.003 264.5)` | `oklch(22.7% 0.017 268.1)` |
| Hover fill | `--hover-bg` | `--hover-bg` | `oklch(95.4% 0 89.9)` | `oklch(32.72% 0.0235 266.85)` |
| Clickable chip hover overlay | `--chip-hover-overlay` | `--chip-hover-overlay` | `oklch(0% 0 0 / 0.06)` | `oklch(100% 0 0 / 0.12)` |
| Standard border | `--border` | `--viz-border` / `--border` | `oklch(91.6% 0 89.9)` | `oklch(35.9% 0.021 264.3)` |
| Interior divider | `--border-subtle` | `--viz-border-subtle` | `oklch(92.8% 0.006 264.5)` | `oklch(35.1% 0.019 261.4)` |
| Emphasized border | `--border-strong` | `--viz-border-strong` | `oklch(87.2% 0.009 258.3)` | `oklch(43.4% 0.025 261.4)` |
| Primary text | `--text` | `--viz-text` / `--text` | `oklch(18.2% 0 89.9)` | `oklch(93.7% 0.007 247.9)` |
| Secondary text | `--text-sec` | `--viz-text-meta` | `oklch(37.6% 0.031 259.8)` | `oklch(80.5% 0.018 259.9)` |
| Muted metadata | `--text-muted` | `--muted` / `--viz-text-muted` | `oklch(55.03% 0.0235 264.36)` | `oklch(74.1% 0.019 256.7)` |
| Link and active accent | `--accent` / `--link` | `--link` | `oklch(54.14% 0.1337 246.71)` | `oklch(75% 0.1241 246.71)` |
| Active selection tint | `--highlight-bg` | `--highlight-bg` | `10%` mix of `--accent` | `10%` mix of `--accent` |
| Ink on solid accent | `--on-accent` | (upstream `vz-r50y`) | `oklch(100% 0 89.9)` | `oklch(18.2% 0 89.9)` |
| Modal backdrop | `--modal-scrim` | `--modal-scrim` | `28%` mix of `--text` | `28%` mix of `--text` |
| Error text / fill | `--danger` / `--status-error-fill` | `--status-error-text` / `--status-error` | `oklch(55% 0.2 27.2)` / `57.9%` | `oklch(72% 0.18 27.2)` |
| Warning text / fill | `--warn` / `--status-warning-fill` | `--status-warning-text` / `--status-warning` | `oklch(54% 0.17 50)` / `66.88% 57.96` | `oklch(78% 0.15 50)` |
| Success text / fill | `--ok` / `--status-success-fill` | `--status-success-text` / `--status-success` | `oklch(51% 0.15 149.18)` / `62.3%` | `oklch(72% 0.16 149.18)` |
| File-age ramp (6 stops) | `--file-age-{live,min,hr,day,wk,old}` | `--file-age-*` | `72°` amber, `97.5°`–`107.8°` yellow | Lifted `69.7%`–`89%` L, same hues |
| File-size ink | `--size-color`, `--size-color-bold` | `--size-color`, `--size-color-bold` | `oklch(54.2% 0.093 269.1)` / `44.9%` | `oklch(75% 0.059 269.1)` / `82.3%` |
| Git refs and status | `--git-ref-{remote,local,tag,bg}`, `--git-status-*` | `--git-ref-*`, `--git-status-*` | Remote `C 0.08`, local `C 0.065`, tag `71.1°` | Remote/local `L 74%`, tag `L 76%` |
| Markdown family | `--ft-md` | `file-type-registry-v5` | `oklch(53.00% 0.1386 246.71)` | `oklch(66.00% 0.1546 246.71)` |

### Host Plugin Token Contract

MetaBrowser’s host stylesheet does not define `--surface`, `--surface-raised`,
`--bg-subtle`, `--text-sec`, `--text-muted`, `--accent`, `--danger`, `--warn`, or
`--ok`. A plugin that reads those names with light hex fallbacks renders white cards and
dark ink inside MetaBrowser dark mode.

Every CSS rule in `plugins/metabrowser-atlas/styles.css` and
`plugins/metabrowser-vizdoc/styles.css` follows two rules:

1. **Read real MetaBrowser host tokens first:**
   - Surfaces: `var(--viz-surface, var(--bg, oklch(100% 0 89.9)))`,
     `var(--viz-surface-raised, var(--sidebar-bg, oklch(98.5% 0 89.9)))`,
     `var(--viz-surface-sunken, var(--header-bg, oklch(96.8% 0 89.9)))`.
   - Borders: `var(--viz-border, var(--border, oklch(91.6% 0 89.9)))`,
     `var(--viz-border-subtle, var(--border, oklch(94.4% 0 89.9)))`,
     `var(--viz-border-strong, var(--border, oklch(87.2% 0.009 258.3)))`.
   - Text and selection: `var(--viz-text, var(--text, oklch(21.6% 0 89.9)))`,
     `var(--viz-text-meta, var(--text, oklch(37.6% 0.031 259.8)))`,
     `var(--muted, var(--viz-text-muted, oklch(48% 0 89.9)))`,
     `var(--link, oklch(54.14% 0.1657 254.99))`,
     `var(--highlight-bg, color-mix(in srgb, var(--link, oklch(54.14% 0.1657 254.99)) 10%, transparent))`.
   - Status: `var(--status-error-text, oklch(55% 0.2 27.2))`,
     `var(--status-warning-text, oklch(54% 0.17 50))`,
     `var(--status-success-text, oklch(51% 0.15 149.18))`.
   - Focus: `var(--focus-ring-width, 2px)`,
     `var(--focus-ring-color, var(--link, oklch(54.14% 0.1657 254.99)))`,
     `var(--focus-ring-offset, -2px)`.
2. **Use OKLCH-only fallbacks in CSS and host-first priority chains in JS:**
   `readHostTheme(doc)` in `plugins/metabrowser-atlas/index.js` checks MetaBrowser host
   tokens before Vizz aliases (for example, `["--viz-surface", "--surface", "--bg"]`,
   `["--link", "--accent"]`, `["--status-error-text", "--danger"]`) and normalizes
   OKLCH, RGB, or hex strings to Canvas2D-safe `#rrggbb`.

## Typography

### Fontset/v1 Inheritance and Offline Delivery

`vizz` implements MetaBrowser’s `Fontset/v1` catalog in `python/src/vizz/fonts/`,
shipping seven curated fontsets (`public` default, `kpress`, `hanken`, `hyperlegible`,
`noto`, `plex`, and `system`). Every build and server is offline by default. Opt-in
`vizz fonts pull` populates `${XDG_CACHE_HOME:-~/.cache}/vizz/fonts` atomically and
reuses MetaBrowser’s local font cache read-only before falling back to `system`.
Compiled `@font-face` rules tag family names with their provenance so local OS fonts
cannot shadow calibrated `size-adjust` or `U+0030-0039` numeral overrides.

### Nine-Rung Public Defaults and Weight Rules

`tokens.css` declares all nine calibrated numeric weight tokens for the default
`Public` fontset (`Public Sans` with `Arimo` `0–9` numerals, `Gelasio` serif,
`Google Sans Code` monospace) directly on `:root` so standalone pages and plugins read
valid numbers before dynamic fontset CSS loads:

| Token | Public Default | Role |
| --- | ---: | --- |
| `--weight-normal` | `400` | Body copy, data cells, secondary prose |
| `--weight-medium` | `550` | Controls, joined choosers, filter pills, links, subheadings |
| `--weight-bold` | `700` | Section labels, KPI values, table headers, emphasized counts |
| `--mb-sans-light-weight` | `350` | Optional display-light sans accents |
| `--mb-prose-body-weight` | `400` | Rendered Markdown body prose |
| `--mb-prose-heading-weight` | `400` | Editorial titles (`.hero h1`, `.plate-title`, `.masthead-title`, `.band-title`) and document `h1`/`h2` (`h2` italic) |
| `--mb-prose-bold-weight` | `610` | Bold spans inside serif prose |
| `--mb-mono-body-weight` | `400` | Source code and inline `code` |
| `--mb-mono-bold-weight` | `580` | Syntax keywords, titles, keys, and bold inline code |

Two mechanical invariants apply to every stylesheet (`atlas.css` and `dossier.css`):

- **Zero hardcoded numeric `font-weight` literals outside `:root`:** Every rule references
  `var(--weight-*)` or `var(--mb-*-weight)`.
- **Zero `-webkit-font-smoothing` declarations:** macOS CoreText stroke dilation stays
  enabled so regular `400` weight text does not thin.

### Content Roles, Tabular Numerals, Measure, and Optical Normalization

- **Sans with tabular numerals (`--font-sans` and `var(--tabular-numerals)`):** All UI
  chrome, file paths, telemetry strips, zoom readouts (`.zoom-pct`, `.rail-zpct`,
  `.rail-zoom-group span`, `.band-zoom-group span`), slider readouts (`.vd-row-val`,
  `.lod-slider-val`), LOD telemetry (`.vd-metric strong`, `.lod-telemetry-cell strong`),
  cycle metric pills (`.cycle-metric-pill`), pull-request numbers (`.pr-num`), and
  playhead readouts (`.playhead-readout`). Numeric column alignment never justifies
  monospace.
- **Serif for documents and editorial titles (`--font-serif`):** Rendered repository
  Markdown (`.md-reader`, `.readme-body`, `VizDoc` document surfaces) and primary
  editorial headings.
- **Monospace for literal code and short SHAs (`--font-mono`):** Source tables, fenced
  blocks, inline `code`, and short commit IDs (`.commit-sha`, `.dossier-sha-tag`).
  Inline `code` scales optically via `font-size: calc(var(--inline-code-scale, 0.92) * 1em)`
  without applying `--mono-block-font-size-adjust`, while `pre code` resets
  `font-size: inherit; font-size-adjust: none;` so nested blocks do not compound.
  Short commit SHAs apply `font-size-adjust: var(--font-sans-ex-height)` so monospace
  digits match adjacent sans x-height.
- **Character-based reading measure:** Document columns (`.md-reader`, `.readme-body > *`)
  set `max-width: var(--doc-measure)`, derived from
  `calc(var(--document-body-font-size) * var(--doc-max-chars) * var(--doc-char-advance))`
  (`--doc-max-chars: 68`, `--doc-char-advance: 0.474` for `Public`) rather than CSS `ch`.
- **Type scale and optical cap alignment:** Core chrome sizes are `--body-font-size: 14px`,
  `--tooltip-font-size: 14px`, `--nav-font-size: 13px`, `--ui-small-font-size: 12px`,
  `--kbd-font-size: 12px`, `--micro-font-size: 10px`, `--page-title-font-size: 24px`,
  `--label-font-size: calc(var(--ui-small-font-size) * var(--label-caps-scale))`
  (`0.91` for `Public`), and `--git-ref-font-size: calc(0.85 * var(--nav-font-size))`.
  `--text-box-trim: trim-both cap alphabetic` is available on block containers and inner
  label spans for capital-band centering.

## Geometry, Elevation, Z-Index Stack, Focus Rings, Scrollbars, and Forced Colors

### Corner-Radius Grammar and Swatches

| Token | Value | Use |
| --- | --- | --- |
| `--radius-chrome`, `--radius-document` | `0` | Plates, panels, cards, toolbars, modals, tooltips, drawers, document sheets, inputs, zoom groups, frameless icon buttons |
| `--swatch-radius` | `var(--radius-chrome)` (`0`) | All color swatches (`.dot`, `.ft-dot`, `.river-pr-file-dot`, `.loc-swatch`, `.mb-vizz-atlas-swatch`, `.mb-vizz-atlas-file-swatch`) at `--swatch-size: 8px` |
| `--radius-tag`, `--radius-btn` | `3px` | Compact tags, provenance chips, readiness chips, git ref chips, standalone buttons |
| `--radius-pill` | `999px` | Joined exclusive choosers and multi-select filter pills |
| `--radius-circle` | `50%` | Reserved for avatars, graph vertices, spinners, and circular dismiss icons |

### Four-Stop Elevation Stack

| Token | Light | Dark | Surface Role |
| --- | --- | --- | --- |
| `--shadow-sm` | `0 1px 2px oklch(0% 0 0 / 0.04)` | `0 1px 2px oklch(0% 0 0 / 0.30)` | Resting framing and hairline separation |
| `--shadow-md` | `0 2px 6px oklch(0% 0 0 / 0.12)` | `0 2px 8px oklch(0% 0 0 / 0.35)` | Plates, hover lift, pane boundaries |
| `--shadow-lg` | `0 4px 12px oklch(0% 0 0 / 0.12)` | `0 8px 24px oklch(0% 0 0 / 0.40)` | Detached tooltips, modals, drawers, command palette |
| `--shadow-pinned` | `0 6px 22px oklch(0% 0 0 / 0.18)` | `0 10px 28px oklch(0% 0 0 / 0.55)` | User-pinned interactive `TooltipDock` preview card |

### Workbench Z-Index Stack

| Token | Value | Layer |
| --- | ---: | --- |
| `--z-pane` | `20` | Sticky desktop Atlas Directory sidebar |
| `--z-deck` | `70` | Sticky top control deck (`.deck`, `.dossier-deck`) |
| `--z-sidebar` | `140` | Mobile slide-over Atlas Directory drawer |
| `--z-plate-modal` | `190` | Full-screen Plate Focus Modal (`.modal-bg`, `.plate-modal`) |
| `--z-hover-panel` | `220` | Stage-docked `TooltipDock` preview (`.hover-panel`, `.mb-vizz-atlas-tooltip`) |
| `--z-cycle-inspector` | `240` | SCC Cycle Inspector popover (`.cycle-inspector-bg`) |
| `--z-reader` | `260` | Full-document `VizDoc` Reader (`.reader-bg`) |
| `--z-cmdk` | `300` | `⌘K` Command Palette (`.cmdk-bg`) |
| `--z-drawer` | `310` | `VizDoc` LOD and Surface Budget drawer (`.vizdoc-drawer`) |
| `--z-tooltip` | `350` | Topmost chrome tooltips above drawers |

### Focus Rings

`layout.css` defines a zero-specificity fallback for unstyled buttons and summaries:

```css
:where(button:focus-visible, summary:focus-visible) {
  outline: var(--focus-ring-width) solid var(--focus-ring-color);
  outline-offset: var(--focus-ring-offset);
}
```

- **Bounded controls** (buttons, joined chooser segments, filter pills, zoom group
  buttons, selects, framed inputs, list rows) use inset focus rings
  (`--focus-ring-width: 2px`, `--focus-ring-color: var(--accent)`,
  `--focus-ring-offset: -2px`) so `overflow: hidden` frames never clip keyboard focus.
- **Joined pill end-caps** apply `calc(var(--radius-pill) - var(--chip-border))` to
  `:first-child` start corners and `:last-child` end corners, with
  `position: relative; z-index: 1;` on `:focus-visible`, so the inset ring traces the
  pill curve cleanly instead of clipping diagonally.
- **Bare links, checkboxes, and unframed inline triggers** use
  `--focus-ring-offset-outset: 2px`.

### Scrollbars, Forced Colors, and Motion

- **Unified slim scrollbars:** Chromium 121+ and WebKit ignore `::-webkit-scrollbar`
  when `scrollbar-width` is non-`auto`. Both `layout.css` and `dossier.css` gate
  `scrollbar-width: thin; scrollbar-color: var(--scrollbar-thumb) transparent;` inside
  `@supports not selector(::-webkit-scrollbar)` for Firefox while drawing transparent
  tracks and content-box-clipped inset pill thumbs (`--scrollbar-width: 7px`) via
  `::-webkit-scrollbar*` on Chromium and WebKit.
- **Forced colors (`@media (forced-colors: active)`):** System color keywords override
  `--scrollbar-thumb` (`ButtonText`), `--scrollbar-thumb-hover` (`Highlight`),
  `--scrollbar-thumb-border` (`Canvas`), `--chrome-rest-border` (`Canvas`), and
  `--chrome-hover-border` (`Highlight`). Active chooser segments and active filter pills
  switch to `background-color: Highlight; color: HighlightText; border-color: Highlight;`.
- **Restrained motion and reduced motion:** `--viz-hover-duration: 120ms` (`ease`)
  governs data-mark hover transitions, `--transition-fast: 150ms ease` governs chrome
  controls, `--motion-reveal: 180ms cubic-bezier(0.2, 0, 0, 1)` governs popovers and
  modals, and `--transition-theme: 180ms ease` governs theme switches. Data-mark hover
  uses `--viz-data-mark-hover-filter` (`brightness(0.7) saturate(1.35)` light;
  `brightness(1.3) saturate(1.25)` dark). Both `components.css` and `dossier.css` honor
  `@media (prefers-reduced-motion: reduce)`.

## Shared UI Control Families

Every interactive control belongs to one role-specific family:

| Control Family | Selectors | Outer Geometry | Selection / Active Contract | Focus and Disabled Contract |
| --- | --- | --- | --- | --- |
| **Joined Exclusive Chooser** | `.seg`, `.seg-group`, `.rail-mode-seg`, `.vd-presets`, `.reader-rail-toggle`, `.mb-vizz-atlas-switcher` | `border: var(--chip-border) solid var(--border); border-radius: var(--radius-pill); gap: 0; padding: 0; overflow: hidden;` | Constant `--weight-medium` across rest, hover, and active (`0 px` shift); `block-size: calc(var(--chip-height) - 2 * var(--chip-border))` (`24px` standard, `22px` compact rail); active fill `var(--highlight-bg)` with `var(--accent)` / `var(--link)` ink on `.is-active`, `[aria-checked="true"]`, `[aria-pressed="true"]`, `[aria-selected="true"]`; interior divider `:not([hidden]) ~ :not([hidden]) { border-left: 1px solid var(--border-subtle); }` | Pill end-cap inner radius on `:first-child`/`:last-child`; inset `-2px` ring with `z-index: 1`; disabled segments suppress hover and dim to `--dimmed-opacity` (`0.45`) |
| **Joined Square Action / Zoom Group** | `.zoom-ctl`, `.zoom-ctl-group`, `.rail-zoom-group`, `.band-zoom-group` | `border: 1px solid var(--border); border-radius: var(--radius-chrome); align-items: stretch; overflow: hidden;` | `:not([hidden]) ~ :not([hidden]) { border-left: 1px solid var(--border-subtle); }`; `%` readout uses `var(--font-sans)` and `tabular-nums` | Inset `-2px` focus ring with `z-index: 1`; `:hover:not(:disabled)`; disabled buttons dim to `--dimmed-opacity` |
| **Wrapping Multi-Select Filter Pill** | `.cat-pill`, `.dossier-pill`, `.mb-vizz-atlas-pill` | `border: 1px solid var(--border); border-radius: var(--radius-pill);` | Full `opacity: 1` when unselected; neutral `--border`; active state uses `var(--highlight-bg)` and `var(--accent)` / `var(--link)` (or semantic posture tint on `.is-{ok,warn,danger}-active`) | Inset `-2px` focus ring; `--dimmed-opacity` reserved strictly for disabled |
| **Standalone and Frameless Buttons** | `.btn`, `.reader-fit-btn`, `.icon-btn` | `.btn` / `.reader-fit-btn`: `3px` (`--radius-btn`); `.icon-btn`: `0` (`--radius-chrome`) with `--chrome-rest-border` (`transparent`) at rest | Constant `--weight-medium` across rest, hover, and active; `.icon-btn` surfaces `--hover-bg` and `--chrome-hover-border` only on hover, focus, or open state | Inset `-2px` focus ring; disabled buttons suppress hover |
| **Selects** | `.select`, `.lod-select`, `.deck-select`, `.minimap-lod-sel` | `border: 1px solid var(--border)` / `--border-strong`; square or `3px` | `--font-sans`, `--weight-medium`, `--surface` background | Inset `-2px` focus ring |
| **Badges and Ref Chips** | `.badge`, `.prov-tag`, `.readiness-chip`, `.ref-chip` | `border-radius: var(--radius-tag)` (`3px`) | `.ref-chip` uses `--git-ref-font-size` and `--git-ref-{local,remote,tag,bg}` with `.is-head` inverse fill; `.prov-tag` distinguishes `measured`, `heuristic`, and `curated` | Non-interactive metadata remains `user-select: text` |
| **Data Tables** | `.ft-table`, `.loc-table`, `.md-reader table`, `.src-table` | Flat hairlines (`--border`, `--border-subtle`) | Right-aligned `--font-sans` tabular numerals; `--font-mono` reserved for `.src-table` source lines | Row text stays copyable (`user-select: text`) |
| **Notices, Drawers, and Modals** | `.modal-bg`, `.plate-modal`, `.reader-bg`, `.cmdk-bg`, `.vizdoc-drawer`, `.mb-vizz-atlas-state` | Square `0px` architectural frame, `--modal-scrim`, `--shadow-lg` | Plain single-sentence error copy starting with “Could not” without raw stack traces or internal paths | `Escape` closes the topmost surface and restores focus |

**Ban on native `title="..."` attributes:** Application-owned markup omits HTML `title`
attributes so browser-delayed tooltips never collide with custom stationary tooltips.
Icon-only controls expose accessible names through `aria-label`.

## Vizz Visualization Extensions

`vizz` extends MetaBrowser’s document and list primitives with six Canvas2D and
multi-scale inspection subsystems:

1. **Canvas2D Theme and `Fontset/v1` Bridge (`atlas_shell.js`):**
   `AtlasShell.createThemeController` reads live CSS custom properties, normalizes
   OKLCH/RGB/hex tokens into Canvas2D-safe `#rrggbb` values (`readPalette()`), tracks a
   monotonic `fontEpoch` counter, awaits `document.fonts.ready`, and deduplicates paired
   `vizz:fontset-change` and `metabrowser:fontset-change` events so Canvas2D plates
   re-measure and redraw once per switch.
2. **Dual-Buffer Motion Compositor (`canvas_motion.js`):**
   `CanvasMotion.createStageCompositor` cross-dissolves Canvas2D stages across hover
   (`--viz-hover-duration`, `120ms`) and layout transitions (`--viz-layout-duration`,
   `180ms`) using offscreen buffers and snaps immediately under
   `prefers-reduced-motion: reduce`.
3. **Interactive Preview Docking (`tooltip_dock.js`):**
   `TooltipDock` anchors rich `VizDoc` preview cards in one of two opposite quiet stage
   corners with sticky-slot hysteresis (`0 px` card motion while sweeping sibling
   marks), applies `14 px` pointer clearance only on reveal or colliding-item slot flips,
   freezes focus inside a velocity-gated `safePolygon` corridor (`>= 200 px/s`) so the
   cursor reaches clickable thumbnails without accidental hover switches, and supports
   click-to-pin (`--shadow-pinned`) and FLIP expansion into the full-document reader.
4. **Five-Scale Retina Document Rendering (`vizdoc.js`):**
   `VizDoc` compiles source, data, and Markdown into one `vizdoc-ir/1` `DisplayList`
   rendered across `L0: Mark`, `L1: Card` (`CardAtlas`), `L2: FitStrip`, `L3: TileRibbon`
   (`512 CSS px` tiles), and `L4: DomReader`. Physical-pixel LOD
   (`physPx = cssFontPx * zoom * dpr`) drives eight element classes across `retina`,
   `ultra`, and `sketch` presets under hard VRAM pools (`64 MiB` card atlas, `24 MiB`
   tile cache, `8 MiB` fit-strip cache) with immediate `canvas.width = canvas.height = 0`
   eviction. `L4` pairs `content-visibility: auto` sections with two-level section-first
   `LineWindow` sync and `<= 65,536` UTF-16 code-unit text chunks.
5. **CodeRiver and PR Merge-Line Lineage (`code_river.js`, `dossier.css`):**
   Stratigraphic commit-evolution streamgraph supporting Silhouette, Zero-base, and
   Share modes, optional PR merge-line markers, a pinned PR lineage bar, and clickable
   modified-file chips with square `--swatch-radius` indicators.
6. **Complexity Contour Terrain, Review Lens, Cycle Inspector, and 7-Band Workbench
   (`dossier.css`, `explorations/repo-dossier/`):**
   Separates the deterministic `vizz.dossier/2` empirical base from optional
   commit-stamped `vizz.dossier.overlay/2` spatial annotations behind a global Review
   Lens toggle, surfaces Tarjan strongly connected code cycles in `#cycle-inspector-popover`
   (`--z-cycle-inspector`), organizes analytical views into collapsible `.view-panel`
   bands with a left Atlas Directory sidebar (`Default | All | Min` presets) and aligned
   `15rem` companion right rails, and expands any plate into `.plate-modal`
   (`--z-plate-modal`) beneath `TooltipDock` (`--z-hover-panel`).

## Upstream MetaBrowser Handoff Items

Epic `vz-x1ul` tracks nine design-system improvements where `vizz` implements cleaner
behavior locally for upstream handoff to MetaBrowser:

| Bead | Area | Behavior Preserved in Vizz for Upstream Handoff |
| --- | --- | --- |
| `vz-3s57` | Joined `.chip-group` focus rings | Match end-cap inner radius (`calc(var(--radius-pill) - var(--chip-border))`) on `:first-child`/`:last-child` with `position: relative; z-index: 1` so inset `-2px` focus rings never clip diagonally |
| `vz-2dt5` | Hidden first chip divider | Use `:not([hidden]) ~ :not([hidden])` instead of `+` so hiding the first segment never leaves an orphan left vertical bar |
| `vz-3sln` | Static `:root` fontset defaults | Align static `:root` defaults with `Public` and declare fallback values for all six `--mb-*-weight` tokens before dynamic fontset CSS loads |
| `vz-r50y` | Solid-accent foreground ink | Provide `--on-accent` (proposed `--on-link`) in OKLCH for WCAG AA/AAA text on solid accent fills in both light and dark themes |
| `vz-0bbt` | Plugin host token contract | Document and expose a single semantic host token contract for external plugins so dark mode never falls back to light literals |
| `vz-demo` | Reduced motion and theme speed | Honor `prefers-reduced-motion: reduce` globally and keep `--transition-theme` at `180ms ease` |
| `vz-ggxx` | Canvas2D fontset event SDK | Emit monotonic `fontEpoch` and `metabrowser:fontset-change` after `document.fonts.ready` settles so Canvas2D plugins repaint cleanly |
| `vz-579p` | Markdown hue parity | Keep `--ft-md` at `246.71°` matching `file-type-registry-v5` |
| `vz-7v10` | Interactive preview elevation | Pair `--shadow-pinned` (4th elevation stop) with a velocity-gated `safePolygon` corridor for clickable preview cards |

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
