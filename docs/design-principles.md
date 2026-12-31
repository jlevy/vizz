# Design Principles for Complex Information Products

Complex information products—code browsers, codebase atlases, filesystem analyzers,
technical document readers, and analytical workbenches—fail differently from consumer
apps. Their readers arrive with specific questions about large, uneven, living systems:
tens of thousands of files, nested histories, dense schemas, long prose, and live
updates. Simplifying away the subject matter produces toys that hide the answer; dumping
raw data without hierarchy produces walls of noise that exhaust the eye.

These twelve principles define the design, interaction, typography, and performance
invariants shared across MetaBrowser, `vizz`, `fdu`, and future workbenches, spanning
**Web performance**, **App and engine performance**, **UX design and information
architecture**, and **Typography and visual craft**.

## Principles at a Glance

| Part | # | Principle | Core Rule |
| --- | ---: | --- | --- |
| [**I. Truth and Structure**](#part-i-truth-structure-and-mental-models) | 1 | [Reveal Natural Complexity; Eliminate Accidental Complexity](#1-reveal-natural-complexity-eliminate-accidental-complexity) | Fit defaults, models, and views to real domain contours; strip generic dashboards and chrome debt. |
|  | 2 | [Consistency by Default; Intentional Departure to Reveal Structure](#2-consistency-by-default-intentional-departure-to-reveal-structure) | Share one chrome, token, and control vocabulary; depart deliberately on canvases when geometry clarifies data. |
|  | 3 | [Separate Factual Structure from Interpretive Overlays](#3-separate-factual-structure-from-interpretive-overlays) | Render the complete empirical base first; layer sparse, provenance-tagged overlays and explicit bounds on top. |
| [**II. Orientation and Ergonomics**](#part-ii-orientation-density-and-interaction-ergonomics) | 4 | [Systematic Orientation and Continuous Depth](#4-systematic-orientation-and-continuous-depth) | Anchor multi-view tools in one overview workbench with continuous zoom from overview mark to exact source lines. |
|  | 5 | [High Helpful Density with Low Interaction Friction](#5-high-helpful-density-with-low-interaction-friction) | Keep content primary, inspect on hover, update and paginate automatically, and leave all informational text selectable. |
|  | 6 | [Stable, Reachable Interactive Affordances](#6-stable-reachable-interactive-affordances) | Anchor tooltips to objects, hold them still once visible, make interactive preview cards reachable, and unify dismissal. |
|  | 7 | [Respect the Viewport at Every Width](#7-respect-the-viewport-at-every-width) | Use deliberate margins, character-based reading measures, wide companion rails, and clean narrow stacking without clipping. |
| [**III. Craft, Type, and Motion**](#part-iii-visual-craft-typography-and-motion) | 8 | [Typography That Serves Reading, Scanning, and Precision](#8-typography-that-serves-reading-scanning-and-precision) | Assign faces by content role, keep sizes and weights sparse, calibrate glyph outlines optically, and preserve stem weight. |
|  | 9 | [Perceptual Color Discipline and Proportional Prominence](#9-perceptual-color-discipline-and-proportional-prominence) | Define semantic OKLCH palettes with cross-theme hue invariance, proportional visual weight, and multi-cue states. |
|  | 10 | [Graceful Geometry, Restrained Motion, and Silent Waiting](#10-graceful-geometry-restrained-motion-and-silent-waiting) | Use translucent curved arcs, calm token-driven transitions, shape-based waiting, and plain single-sentence error copy. |
| [**IV. Speed and Boundaries**](#part-iv-speed-scale-and-honest-boundaries) | 11 | [Speed by Architecture, Bounded by Measurement](#11-speed-by-architecture-bounded-by-measurement) | Eliminate quadratic paths, retain live surfaces across navigations, and gate every optimization on paired measurements. |
|  | 12 | [Offline-First Delivery and Mechanical Enforcement](#12-offline-first-delivery-and-mechanical-enforcement) | Never silently phone home, enforce strict filesystem and trust boundaries, and back every rule with automated checks. |

See also the [Vizz Design System](design-system.md) for normative CSS tokens, control
families, and host plugin contracts, the
[Review Checklist](#review-checklist-for-new-views-and-components) for pre-ship
verification, and the
[Reference Implementation in `vizz`](#reference-implementation-in-vizz) for concrete
modules, tokens, and files.

* * *

## Part I: Truth, Structure, and Mental Models

### 1. Reveal Natural Complexity; Eliminate Accidental Complexity

**Fit the interface and the engine to the real contours of the problem: never flatten
domain structure into generic dashboards or repetitive tables, and keep accidental
complexity out of chrome, defaults, and data models.**

#### Why It Matters

Engineers, reviewers, and researchers open an analytical tool because the subject itself
is uneven. A codebase mixes clean bedrock leaves with tangled hub modules; a repository
mixes authored source with generated agent harnesses and test fixtures; a filesystem
mixes tiny manifests with multi-gigabyte caches.
Flattening those contours into uniform cards or alphabetical top-ten lists discards the
signal the reader came to see.
At the same time, every extra border, redundant summary box, leaked internal wrapper, or
uncomposable flag adds cognitive debt that has nothing to do with the data.

#### Concrete Engineering Practice

- **UX design and information architecture:** Derive every default from a question you
  can state in one sentence, and check how defaults compose rather than judging each in
  isolation. Name-ascending order works in `ls` and `find` because those tools print
  every entry; combining name order with a ten-row cap returns an arbitrary alphabetical
  prefix that answers no real question.
  Keep one faithful object model across densities: show workflow milestones (landed
  pull-request stacks, releases, merged pull requests) first while folding low-level ref
  plumbing behind a pre-collapsed disclosure, and lead remote event logs with the real
  CLI command rather than an internal job-wrapper name.
  Classify files accurately by role (`source`, `test`, `fixture`, `doc`, `config`,
  `harness`) and separate code dependency edges from documentation cross-links so mutual
  Markdown links never fabricate circular code dependencies.
- **App and engine performance:** Model every foundational concept—request, delivery
  policy, stored-state identity, measured values, provenance, and answer—explicitly in
  one place inside the engine so routes and surfaces never re-derive rules and drift.
  Project multiple views from one consistent scanned state (`one scan, many views`), and
  require every grouped roll-up to partition its population completely so rows sum to
  the total and uncategorized items (such as extensionless files like `Makefile` or
  `README`) land in an explicit `(none)` bucket rather than vanishing from arithmetic.
  Before adding a new flag or view, verify it cannot be expressed as a composition of
  existing axes.
- **Web performance:** Reject naive multi-panel stacking that piles twenty canvases
  vertically to ask the same size question five ways.
  Organize analytical dimensions into orthogonal vertical bands paired with horizontal
  peer lens switchers, mounting and rasterizing only the active lens so collapsed or
  inactive views consume zero DOM nodes, zero paint time, and zero GPU texture memory.
- **Typography and visual craft:** Avoid decorative uniformity: shaded cards around
  every block, nested hairline boxes, arbitrary drop shadows, and bottom-underline tab
  bars stacked inside toolbars.
  Set section headings directly on the page ground (`--bg`) above a single bottom rule,
  use crisp joined pill choosers for exclusive options, and reserve visual enclosures
  for real boundaries such as rendered document sheets, plates, and notices.

#### What Breaks When Violated

- Mixing Markdown links into a static code dependency graph turns a cycle-free codebase
  into a fake cyclic core and pushes authored source files into outer tendrils.
- Leaving agent harness directories (such as `.agents/` or `.claude/`) or test fixtures
  mixed into authored totals can make a Python/JavaScript repository appear to contain
  4% Shell and a phantom Rust module.
- Duplicating defaults across a CLI, a Python wrapper, and a web client causes surfaces
  to drift and return conflicting answers to the same query.
- Dropping uncategorized items out of a grouped table makes column sums disagree with
  the headline total, eroding trust in every other number on the page.

* * *

### 2. Consistency by Default; Intentional Departure to Reveal Structure

**Share one vocabulary of tokens, controls, icons, and interactions across every view by
default, and depart deliberately whenever a domain’s geometry calls for a specialized
visual form.**

#### Why It Matters

Uniform chrome lowers learning cost: once a reader learns what a chevron, a fold bar, a
joined chooser, a color swatch, or a keyboard verb means in one pane, they know it
everywhere. Consistency is a baseline, however, not an end in itself.
Forcing dependency gravity, commit evolution, byte-level file anatomy, and package seams
into identical tables hides patterns that a domain-matched spatial form makes obvious in
one glance. Keeping the shared token, typography, color, and interaction substrate
underneath lets diverse visual forms behave like instruments inside one workbench rather
than unrelated prototypes.

#### Concrete Engineering Practice

- **UX design and information architecture:** Assign every interactive control to one
  role-specific family and make selection kind visible before the click:
  - Joined segmented pill groups (`radiogroup`, `aria-checked`) for bounded exclusive
    choices (`Split | Unified`, `LOC | Files | Bytes`).
  - Wrapping independent pill clusters (`group`, `aria-pressed`) for additive
    multi-select sets.
  - Labelled checkboxes when boolean polarity must be unmistakable (“Show ignored”),
    because a pressed pill reading “Gitignored” never tells the reader whether ignored
    rows are shown or hidden.
  - Shared custom menu triggers over one floating menu primitive for long lists rather
    than raw native `<select>` elements whose geometry diverges across operating
    systems. Standardize action verbs by user-visible effect: **Refresh** (re-read the
    current view in place), **Fetch** (first read of absent remote data), **Retry**
    (repeat a failed read), and **Reload page** (full browser reload when the served
    revision changed). Maintain one icon catalog where every concept maps to one glyph: a
    rotating chevron for hierarchy disclosures, an opposing expand/contract pair
    (`chevrons-up-down` and `chevrons-down-up`) for in-place content folds, and distinct
    source-kind marks for a root versus an ordinary subfolder.
    Follow one keyboard grammar: memorable letters for fixed views, reusable verbs
    (`J`/`K` for rows, `V`/`S` for rendered versus source), digits `1`–`9` for
    situational controls in reading order, `0` for Home, and never capture browser or OS
    command chords (`⌘`/`Ctrl`). When the data warrants it, depart boldly in the content
    canvas—a scrubbable commit-evolution streamgraph, a squarified treemap for
    hierarchical mass, a directed N×N matrix or circuit-board backplane for coupling
    seams, a stratigraphic cross-section for architectural depth, a bow-tie gravity well
    for core-periphery topology, or a radial phylogenetic tree with concentric trait
    rings—while preserving the exact same hover, filter, and zoom contract.
- **Typography and visual craft:** Anchor every specialized plate and table to the same
  OKLCH file-type palette, fontset tokens, motion durations, and corner-radius grammar:
  square `0 px` architectural frames for plates, cards, tooltips, modals, and document
  sheets; `3 px` for compact tags, ref chips, and compact buttons; full pills (`999 px`)
  for interactive filter toggles; and square color swatches (`--swatch-radius`) for
  every chart and legend key, reserving circles strictly for avatars, graph vertices,
  spinners, and circular remove buttons.
- **Web performance:** Build shared UI families (chips, menus, tooltips, fold bars,
  progress shapes, motion compositors, and tooltip docks—such as `vizz`’s `CanvasMotion`
  and `TooltipDock`) once inside a host SDK or web kit, and load domain-specific glyphs
  and chart renderers only with the plugin or lens that draws them.
  Every glyph added to an eager startup icon registry is paid by every cold page load;
  keep single-view glyphs beside their view.
- **App and engine performance:** Enforce “one engine, and surfaces that cannot
  disagree.” Put every capability, default, and value grammar in the core library so the
  CLI invents nothing—enforced at compile time when the CLI lives in a separate crate or
  package that imports only the engine’s public API—and replay one shared golden corpus
  across CLI, library bindings, and web routes so drift fails CI.

#### What Breaks When Violated

- Forking slightly different filter pills, tab bars, or reload labels (“Reload”, “Sync”,
  “Refresh”) across views forces readers to re-learn basic actions on every screen and
  breaks keyboard focus predictability.
- Drawing circular legend dots beside circular commit nodes and circular status
  indicators blurs data keys with graph entities.
- Putting a capability directly in a CLI or one web route leaves library callers and
  automation unable to reach it without scraping output.

* * *

### 3. Separate Factual Structure from Interpretive Overlays

**Present the complete, empirical structure of the system first as an unopinionated base
layer, and layer heuristic anomalies or editorial judgments unevenly on top—with
explicit provenance, honest bounds, and zero silent lies.**

#### Why It Matters

Raw metrics alone rarely explain *why* a boundary exists, while ungrounded narrative
drifts and hides contradictory facts.
Worse, stamping every row of a table with a blanket verdict column (such as forcing
every file into `essential` versus `accidental`) distorts the reader’s judgment and
penalizes files that need no editorial comment.
Separating objective observation from sparse, toggleable interpretation lets the reader
verify the raw shape of the system first, inspect exactly where a heuristic fired or a
reviewer left a note, and judge whether a cross-boundary reach is a pragmatic shortcut
or an accidental entanglement.

#### Concrete Engineering Practice

- **UX design and information architecture:** Render 100% of items in the base layer
  using strictly measurable attributes (file-type family, mass, symbols, coupling,
  recency, role, package boundary) with zero directory-inherited verdicts.
  Attach interpretive commentary as an uneven spatial overlay—convex-hull cluster
  lassos, focal halos, and numbered margin sidenotes—strictly where structural contours
  merit attention (an unused exported registry, a high wrapper-to-logic ceremony ratio,
  private cross-package imports, an entangled hub module, or a mock-only verification
  gap). Tag every claim with its signal tier: `measured` (deterministic extraction),
  `heuristic` (automated structural rule with inspectable explanation), or `curated`
  (optional human or agent judgment stamped with its reviewed commit SHA so commit drift
  surfaces automatically).
  Truncate freely when output is large, never silently: state every bound in exact
  counts (“… 192,861 more”, “counted as text”), make every presentation bound liftable,
  show lower bounds (“34+”, “at least”) when counting partial sets, and ensure filters
  never report “none” over an incomplete list or flicker rows whose attributes are still
  pending.
- **App and engine performance:** Hold fast to **caching improves performance, never
  semantics**. A request (root, scope, analyzers, selection, views) determines the
  answer; delivery (cache policy, workers, watch, serialization format) determines only
  cost and provenance.
  Record full request identity in every cached tier, validate entries with `size`,
  `mtime`, `ctime`, and `inode` rather than `mtime` alone (which tools can roll back),
  fail closed on corrupt or unrecognized snapshots, and serve stale or partial data only
  when explicitly requested and visibly labelled (`freshness`, `complete`, `source`).
  When a watcher or change journal loses precision, escalate to subtree invalidation and
  re-verify against the source of truth rather than guessing.
- **Web performance:** Split staleness validators cleanly between content revalidation
  (conditional `If-None-Match` where `304 Not Modified` resumes a retained surface in
  place) and forced re-render (when an embedded asset, theme, fontset, or child listing
  changed despite a `304` on the parent file).
  Toggling an interpretive overlay on or off must keep base coordinates `0.00 px`
  stationary and trigger only an overlay layer repaint, never a data refetch or full
  layout pass.
- **Typography and visual craft:** Keep passive framing, borders, and unannotated
  periphery neutral so interpretive highlights and real alerts (dependency cycles, merge
  conflicts, or incomplete proof placeholders such as Lean `sorry`) stand out cleanly
  without saturating the page.
  Render provenance tags as quiet micro-badges and keep unmeasured values explicitly
  absent (`null`, muted dash, or “not observed”) rather than printing misleading zeros.

#### What Breaks When Violated

- Reusing a wider cached analysis for a narrower query without projecting away
  unrequested fields silently injects unasked metrics and breaks totals after edits.
- Treating a missing or pending attribute as a filter non-match causes rows to blink out
  of view and back in during progressive loading.
- Blanket per-row judgment columns train readers to distrust automated audits whenever a
  legitimately complex core renderer or an intentional build bridge gets flagged red.

* * *

## Part II: Orientation, Density, and Interaction Ergonomics

### 4. Systematic Orientation and Continuous Depth

**Organize multi-view products around a single orientation entry surface that summarizes
and links to every peer view, and provide continuous spatial zoom from whole-system
overview down to individual records and exact source lines.**

#### Why It Matters

Complex tools accumulate specialized views: trees, treemaps, dependency graphs,
timelines, tables, diffs, and document readers.
Without a coherent overview workbench, newcomers wander through disconnected tabs
without knowing what exists, which numbers belong together, or how to trace a high-level
anomaly back to the exact line of code that caused it.
Conversely, jumping straight from an overview bar to a raw file without intermediate
spatial scales breaks spatial memory.

#### Concrete Engineering Practice

- **UX design and information architecture:** Build a structured workbench with one root
  overview surface whose collapsible panels are briefer projections of peer detail tabs,
  constructed from the same primitives, tokens, and uniform preview limits.
  Pair it with a collapsible directory sidebar that lists every view with sensible
  open/closed defaults and user-controlled expansion presets (`Default | All | Min`),
  persisting preference without locking out direct exploration.
  Enforce one multi-scale zoom grammar from every mark, table row, commit entry, and
  search hit:
  1. **Overview mark (`L0` / `L1`):** Compact glyph, card, bar segment, or cell in
     whole-system context, with live `1×–4×` vector zoom and pan on dense stages.
  2. **Anchored peek and pin (`L2`):** Hovering displays a high-fidelity tall miniature
     document preview (real heading hierarchy, opening prose, landmark declarations, and
     structured KPI strip); clicking pins it so the pointer travels freely.
  3. **Lossless scrollable overview (`L3`):** Virtualized high-DPI tile ribbon
     (`15%–85%` zoom) spanning long files without line-sampling gaps.
  4. **Native full-height reader (`L4`):** Clicking the thumbnail or hitting a symbol
     citation expands into full syntax-highlighted source or rendered Markdown flanked
     by a synchronized scroll minimap and clickable outline, preserving native find
     (`⌘F`), selection, copy, and print.
     Whenever the reader reaches an item by any route (search, link, breadcrumb, Back,
     or shortcut), reveal that item in the navigation pane by bringing its tab forward,
     opening its enclosing folder or stack, selecting its row, and scrolling it into
     view without stealing keyboard focus from the reading pane.
     Bind `0` and the root title to **Home**, resetting filters, tabs, and scroll while
     keeping warm in-memory caches.
- **Web performance:** Collapsed panels and non-default view tabs pay zero layout and
  raster cost until expanded.
  For dense multi-file contact sheets (`L1`), pack card thumbnails into shared GPU
  texture pages (`1024×1024`) behind hard VRAM pools (for example, `64 MiB` card atlas,
  `24 MiB` tile cache, and `8 MiB` fit-strip cache), rasterizing incrementally in `6 ms`
  frame slices and zeroing `canvas.width =
  canvas.height = 0` on LRU eviction so Chromium and WebKit release GPU backing memory
  immediately. When revealing an item inside a 10,000-entry folder, mount only the single
  200-row page containing the target bracketed by top and bottom continuation rows,
  avoiding multi-second stalls from mounting every preceding page (measured at ~2.75 s
  on a 10,000-entry directory).
  When syncing a minimap against a `content-visibility: auto` DOM reader
  ([Principle 11](#11-speed-by-architecture-bounded-by-measurement)), use a **two-level
  section-first binary search**: locate the outer section box via its retained
  `contain-intrinsic-size`, then refine within its laid-out children, because offscreen
  children inside skipped sections report zero height and collapse naive child lookups.
- **App and engine performance:** Evaluate `.gitignore` rules hierarchically as
  directories are visited rather than running a full-tree pre-walk, so root rows land on
  screen immediately while deep subtrees continue indexing.
  Expose bounded paging and progressive reads over the native index so front ends and
  language bindings fetch only the rows near the viewport rather than eagerly
  serializing the full inventory.
- **Typography and visual craft:** Drive miniature rendering with a physical-pixel
  Level-of-Detail policy (`physPx = cssFontPx * zoom * dpr`) configured per element
  class (`title`, `frontmatter`, `heading`, `codeLandmark`, `table`, `diagram`, `prose`,
  `code`) with a smooth `omit → sketch → blend → text` ramp resolving real legible text
  down to `1.8–2.2 px` CSS on `2×` Retina displays.
  Preserve clear typographic hierarchy even inside thumbnails: bold dark serif H1
  dominating H2 and H3, code landmarks in full ink, and body paragraphs or code fills
  receding into quiet archival washes.

#### What Breaks When Violated

- Naive child-element binary search inside `content-visibility: auto` sections produces
  wild scroll-minimap drift (`> 60×` alignment error) because skipped children report
  `offsetTop === 0` and `height === 0`.
- Hardcoding a single CSS-pixel cutoff for thumbnail text turns crisp text into blurry
  gray bars on `2×`/`3×` Retina displays or paints illegible sub-pixel smears on `1×`
  screens.
- Stealing keyboard focus into the navigation tree on every in-document link click
  breaks page-scroll keys and forces the reader to tab back to what they were reading.

* * *

### 5. High Helpful Density with Low Interaction Friction

**Keep the active content primary, prefer the higher-information encoding when it stays
scannable, and update or paginate automatically whenever the reader’s intent is
clear—reserving explicit clicks for safety caps, deliberate pins, and error recovery.**

#### Why It Matters

Analytical readers scan across dozens of files, commits, rows, and metrics in a single
session. Every mandatory click to reveal basic metadata, every “Load more” button at the
foot of a feed, every banner withholding ready live updates behind a “Show 3 new rows”
button, and every pixel wasted on tall chrome headers multiplies friction across the
session.

#### Concrete Engineering Practice

- **UX design and information architecture:** Keep navigation rows compact (at most two
  lines) and view headers thin so real content starts above the fold.
  In report and atlas browsing, make **hover-first inspection** the norm: hovering a
  mark, row, sidenote, or file mention surfaces rich structured telemetry immediately,
  reserving clicks for drilling into full content or pinning a filter.
  Update live views automatically in place while preserving the reader’s scroll position
  (`scrollTop` anchored to the first visible element when rows insert above it), and
  paginate every scrollable list, feed, table, and dropdown automatically via a
  lookahead `IntersectionObserver` sentinel rather than manual “Show more” buttons.
  Permit manual clicks only for three real boundaries:
  1. Huge raw-file byte-decoding safety caps, placing the continuation control at **both
     ends** of the partial content (top and bottom) so a reader who reaches the end
     never scrolls back up, and retiring the control once nothing remains.
  2. Explicit user pins or pauses (a paused live table or a backtracked historical
     comparison).
  3. Error recovery (**Retry** beside a one-sentence failure notice).
     Keep informational text selectable everywhere: real DOM text in the browser
     (reserving Canvas for charts and sub-reading spatial views) and surface-level text
     selection opt-ins (such as SwiftUI `.textSelection` in native macOS panes),
     applying `user-select: none` and `-webkit-user-select: none` strictly to disclosure
     toggles and click controls so double-clicking a toggle leaves no stray selection.
     Keep hover-revealed controls (such as copy buttons) in the keyboard Tab order using
     `opacity` and `pointer-events`, never `visibility: hidden`. In a list item that
     contains a smaller disclosure line, clicking the toggle line toggles; clicking
     anywhere else on the item opens the item.
- **Web performance:** Prepare the reader’s likely next destination before the click
  lands: run low-priority post-paint warm-up inside a unified idle queue, trigger
  intent-delayed hover prefetch (`100–150 ms`), start immediate preparation on
  `pointerdown`, and coalesce concurrent requests in single-flight maps.
  Enforce a strict **cache-key alignment invariant** so prefetch and click reads always
  build the exact same normalized key (path, query, ETag, trust mode, source pin) and a
  click never misses a warm prefetch.
  Guard infinite-scroll sentinels with an ancestor-visibility check (confirming no
  ancestor hides the element via `display:
  none`, `hidden`, or `content-visibility: hidden`) so suspended or hidden tabs never
  fire offscreen page fetches.
- **App and engine performance:** Serve interactive list and detail routes immediately
  from warm local indexes
  ([Principle 11](#11-speed-by-architecture-bounded-by-measurement)) while refreshing
  upstream sources asynchronously on budgeted background lanes.
  Push live invalidations over one scoped Server-Sent Events stream per tab with bounded
  per-connection queues: when a slow client falls behind a burst, drop its backlog, emit
  an explicit `resync_required` event, and let the client recover cleanly without
  unbounded server memory growth.
- **Typography and visual craft:** Make dense rows scannable down one vertical line by
  giving every column a predictable anchor: right-align sizes and counts at the trailing
  edge of a row (outranking ages when both appear, since scanning sizes down one column
  yields higher signal); right-align ages when no size is present; bold numbers and mute
  separators (`·`, `,`) in count summaries (“**19** files changed · **10 A**, **5 D**,
  **4 M**”) so figures jump off the line without needing stat cards; and surface
  high-signal metadata fields in structured KPI strips rather than burying them in
  sentences.

#### What Breaks When Violated

- A single continuation button in a pane header forces readers of a long file to scroll
  through thousands of lines to fetch the next chunk, making the control harder to reach
  the more they read.
- Putting `user-select: none` on a broad container because most of its children are
  buttons silently prevents readers from copying commit SHAs, file paths, or error
  identifiers.
- A minor cache-key mismatch between hover prefetch and click fetch (such as query
  parameter ordering or missing revision scope) doubles request traffic and turns an
  instant click into a slow network wait.

* * *

### 6. Stable, Reachable Interactive Affordances

**Anchor every tooltip and popover to the object it describes, hold it completely still
once visible, guarantee that the user can reach interactive preview cards without
triggering magnetic flight or accidental hover switches, and close every menu alike.**

#### Why It Matters

In dense visualizations, trees, and tables, small marks sit pixels apart.
A tooltip that follows the mouse cursor jitters on every pixel of movement, obscures
adjacent data, and fails to say *which* small mark it describes.
Worse, when a tooltip contains rich or clickable content (such as an expandable document
thumbnail or action link), a naive pointer-exclusion rule pushes the tooltip away the
moment the user tries to move onto it, or hovering across intervening cells destroys the
card before the cursor arrives.

#### Concrete Engineering Practice

- **UX design and information architecture:** Follow six rules for tooltips and
  overlays:
  1. **One tooltip system, zero native `title` collisions:** Ban HTML `title` attributes
     across all application-owned markup so two tooltips never appear side by side on
     different timers.
  2. **Tooltips add information or stay absent:** Never repeat visible text.
     Earn a tooltip only by naming a glyph-only control, expanding an abbreviation or
     status letter, revealing an exact value behind a rounded or relative one
     (`1,234 bytes` behind `1.2 KB`; exact UTC timestamp behind `3d ago`), stating a
     non-obvious destination or side effect, or showing the full text of an ellipsized
     label (and suppress the tooltip automatically whenever the label is not
     overflowing).
  3. **Pointer-only modality for supplementary tooltips:** Keyboard focus already marks
     the active control through the focus ring and accessible name (`aria-label`); focus
     must never pop up a tooltip that covers adjacent content, and tooltips may never
     hold required information unavailable elsewhere.
  4. **Hold completely still once shown:** Compute position once from the anchor (never
     from raw mouse coordinates) and never mutate markup or box dimensions while a
     tooltip is visible; late-arriving details wait for the next hover.
  5. **Calm 2-slot stage docking and velocity-gated safe-triangle reachability for rich
     interactive previews:** On dense visual stages, park rich preview cards in a quiet
     corner slot opposite the hovered side (falling back to bottom corners on narrow
     viewports) with sticky-slot hysteresis so sweeping across sibling items produces
     `0.00 px` card movement.
     Apply pointer-exclusion clearance (`14 px`) only on initial reveal or
     colliding-item slot flips, never while the pointer approaches the card to interact
     with it. When the pointer moves briskly (`>= 200 px/s`) inside the trapezoid hover
     corridor (`safePolygon`) from the active item toward the docked card, freeze focus
     and canvas highlights across intervening items so the reader can glide straight
     onto the card and click; release gentle browsing hops quickly (`~32 ms`) and
     motionless pauses promptly (`<= 55 ms`). Support explicit click-to-pin and `Esc`
     dismissal.
  6. **Own your tooltip and unify overlay dismissal:** A repainting or disposed surface
     hides only tooltips anchored inside its own root (`hide(within)`), never wiping out
     another pane’s hovered tooltip.
     Every menu, anchored popup, and modal dialog shares one overlay controller: at most
     one anchored menu open at once; clicking outside closes the menu and lets the click
     act on what it landed on; `Escape` closes the topmost surface and restores focus to
     its trigger; and modals mark background content `inert`.
- **Web performance:** Load rich link-preview card code lazily on the page’s first
  pointer rest over a registered link so pages whose links are never hovered fetch zero
  preview bytes. Cap hover metadata reads to at most one in-flight request without
  aborting prior reads needlessly, and use GPU `transform` on the shared layout motion
  token ([Principle 10](#10-graceful-geometry-restrained-motion-and-silent-waiting)) for
  rare slot flips so docking never triggers layout recalculation.
- **App and engine performance:** Back hover cards and link previews with O(1) indexed
  lookups against local metadata catalogs and retained caches rather than triggering
  directory walks or remote API calls per hover.
- **Typography and visual craft:** Set tooltips at full body reading size
  (`--tooltip-font-size`), not small-control size: a tooltip is prose the reader paused
  to read, and its secondary detail lines inherit that size in muted ink.
  Allow long unbroken file paths and identifiers inside tooltips to wrap anywhere
  (`overflow-wrap: anywhere`) so text never overflows or clips against the tooltip edge.
  Order link-card lines consistently: object mark plus identity, known title, optional
  quoted author title, and size/age/availability detail, omitting any line that repeats
  the link’s visible text.

#### What Breaks When Violated

- A repainting summary bar calling a global `tooltip.hide()` cancels a hovered sidebar
  tree row’s tooltip every time a background scan tick lands.
- Mutating a visible tooltip’s DOM when an async title arrives expands a top-flipped
  card downward directly over its anchor and shifts lines mid-read.
- Using a cursor-tracking tooltip on a stacked bar or treemap makes adjacent narrow
  segments impossible to distinguish visually.

* * *

### 7. Respect the Viewport at Every Width

**Give content deliberate margins, readable line lengths, and internal breathing room on
wide and narrow viewports alike—spreading complementary information across wide panes
and stacking or wrapping cleanly without clipping or nested scrollboxes when space
tightens.**

#### Why It Matters

Complex tools run everywhere from 32-inch ultrawide monitors down to split-screen laptop
panes, dragged-narrow sidebars, and 200% browser zoom.
Fixed pixel layouts waste half of a wide monitor in empty white margins while clipping
controls or crushing prose against borders on narrow screens.
Even small defects—a heading touching a card border, a tooltip crammed against the
viewport edge, or a scrollbar appearing and shifting a whole column sideways—make an
otherwise strong tool feel unfinished.

#### Concrete Engineering Practice

- **UX design and information architecture:** Establish one shared outer viewport gutter
  keyed to window width (never to the main pane’s width, so toggling a sidebar never
  causes the gutter to jump) and assign every view to one of three width roles:
  **reading column** (documents, overviews, discussions), **wide dashboard** (charts,
  treemaps, activity feeds), or **full pane** (source code, diffs, data tables, logs).
  Use `@container` queries (`width >= 70rem`) to spread complementary information
  horizontally on wide panes: place legends, margin sidenotes, tables of contents, and
  metadata rails in one aligned in-flow companion right rail (`15rem` wide, `3rem` past
  the primary column, never `position: absolute` stranded across an empty viewport
  void), and place peer charts or branch/tag lists side by side.
  When the reader hides the navigation pane in a wide window, center the reading column
  and its companion rail together so reclaimed space balances both sides.
  Below the wide breakpoint, stack companion surfaces cleanly with zero clipping and
  keep one vertical scroll owner per pane (avoiding nested full-height scrollboxes).
  Let narrow navigation toolbars wrap cleanly between controls on a uniform grid,
  switching joined segmented groups into wrapping pill clusters by measuring a joined
  reference copy so layouts never oscillate near the break width.
  Keep vertical spacing between header, tabs, and body independent of content length
  (`align-content: start`), and ensure every modal and tooltip clamps inside the
  viewport with margin clearance.
  Provide a clean print adapter that hides host chrome, forces light paper regardless of
  active screen theme, waits briefly for lazy images and print faces, and avoids
  orphaned headings.
- **Web performance:** Animate sidebar hide/show using a single compositor `transform`
  on the main frame so long documents reflow at most once per toggle rather than on
  every animation frame.
  Reserve scrollbar gutters with `scrollbar-gutter: stable` on primary scroll panes so
  content growing past one screen height never shifts lines horizontally.
  Never write measured bar heights onto a root ancestor container whose mutation forces
  the browser to restyle the entire open document; scope dynamic layout custom
  properties strictly to the elements that read them.
- **App and engine performance:** Fit data tables to the pane automatically by hiding
  overflowing default columns from the right (with a toolbar count opening the Columns
  menu) while keeping user-chosen columns visible behind horizontal scrolling with a
  pinned first column.
  Bound table page responses by total cells (`rows × columns`), not just row count, so
  wide tables never overwhelm serialization or DOM layout.
- **Typography and visual craft:** Express readable prose width in **characters**
  (`45–75` characters by default, user-adjustable per WCAG 2.2 SC 1.4.8) rather than raw
  pixels, converting `--doc-max-chars` to `--doc-measure` using each reading typeface’s
  measured average glyph advance per em rather than CSS `ch` (which measures `"0"` and
  overstates proportional faces).
  Give every bordered prose box, card, and overlay one shared inline padding token
  (`--boxed-prose-padding-inline`) so headings never crowd a border, and tighten top
  margins on tables, quotes, and figures immediately following a heading so headings
  always sit closer to the section they open than to the section before.
  Unify scrollbars across every pane and embedded surface with slim transparent tracks
  and content-box-clipped inset pill thumbs, gating standard `scrollbar-width` inside
  `@supports not selector(::-webkit-scrollbar)` so Chromium and WebKit retain slim
  custom geometry while Firefox renders cleanly.

#### What Breaks When Violated

- Setting a pane gutter from container width makes the entire document jump sideways
  every time the reader collapses or restores the sidebar.
- Using CSS Grid on a full-height flex body without `align-content: start` stretches the
  gap between header, tabs, and body across empty viewport height on short pages.
- Pinning a right-hand table of contents or legend to the viewport’s right edge leaves
  an unreadable chasm between prose and marginalia on large monitors.

* * *

## Part III: Visual Craft, Typography, and Motion

### 8. Typography That Serves Reading, Scanning, and Precision

**Choose every typeface by what the text *is*, keep font sizes and weights sparse,
calibrate optical metrics across roles and engines, and preserve natural stroke weight
and metadata legibility.**

#### Why It Matters

Information products are mostly text.
Three quiet typography mistakes ruin clarity faster than any layout bug: forcing
`-webkit-font-smoothing: antialiased` on macOS (which disables CoreText stem dilation
and thins regular `400` strokes by ~15–20%), mixing uncalibrated sans, serif, and
monospace faces so switching reading modes or embedding inline `<code>` makes letters
jump in height and darkness, and shrinking secondary metadata or scattering five
arbitrary weights until hierarchy dissolves.

#### Concrete Engineering Practice

- **Typography and visual craft:**
  - **Divide faces strictly by content role:** **Chrome is sans**—every label, menu,
    badge, tooltip, metric, file path (a path is navigation, not code), and chrome prose
    (PR descriptions, comments, commit messages).
    **Serif is for documents**—long-form repository prose and editorial titles
    (switching an italic serif H2 accent to upright automatically whenever prose renders
    in sans). **Monospace is for literal content** where column alignment carries
    meaning: highlighted source, inline code, schema literals, raw logs, and short
    commit IDs. Numeric alignment alone never justifies monospace: counts, sizes,
    durations, and timestamps stay sans with `font-variant-numeric: tabular-nums`.
  - **Keep sizes and weights sparse:** Use two chrome text sizes: body for the main pane
    and a compact list size for dense navigation panes.
    **Secondary metadata reads at the exact size of the text it accompanies** and
    recedes through muted ink, never smaller type.
    Collapse UI weights into three semantic tokens (`--weight-normal`,
    `--weight-medium`, `--weight-bold`) plus role-specific prose and monospace weights
    rather than scattering hardcoded `400`/`500`/`600`/`700` literals.
    Never apply `-webkit-font-smoothing: antialiased`.
  - **Normalize monospace optically across four roles with `font-size-adjust`:** Inline
    `<code>` (`~0.935×` enclosing sans height), prose `<pre>` blocks (one quiet step
    below inline code, resetting nested `pre code` to `inherit` so `1ex` never
    compounds), standalone chrome blocks (source, diffs, tables), and inline short
    commit IDs (`font-size-adjust: var(--font-sans-ex-height)`), resetting
    `font-size-adjust: none` on any sans badge nested inside a monospace container.
  - **Calibrate multi-role fontsets optically from real glyph outlines:** Do not mix
    independent sans, serif, and monospace faces at raw `100%` / `400` / `700`. Anchor
    each fontset to its sans regular `.woff2` outlines (actual inked uppercase `A`,
    lowercase `s`, vertical stem thickness, and ink density), then:
    1. Solve geometric-mean `@font-face` `size-adjust` for serif and standalone mono
       (where $A$ is inked uppercase cap height and $s$ is inked lowercase height):

       $$s_{\text{role}}^* = \sqrt{\frac{A_{\text{sans}}}{A_{\text{role}}} \cdot \frac{s_{\text{sans}}}{s_{\text{role}}}}$$

       Emit `size-adjust` whenever $s_{\text{role}}^*$ differs from `100%` by more than
       `0.5%`.

    2. Match variable serif regular `wght` by blending scaled stem and ink-density
       error; match variable mono regular `wght` in **`em`-relative** stem proportion so
       scaled-down inline `<code>` pills stay airy rather than heavy.

    3. Target uniform stem emboldening multipliers (`0.90×` light, `1.00×` regular,
       `1.22×` medium, `1.58×` bold) with a calmer bold monospace weight (`580–600`) so
       bold inline code balances beside bold prose.

    4. Normalize all-caps weighted UI labels via a cap-height scale factor
       (`C_ref / C_sans`) so taller-cap faces (`Public Sans` at `0.723 em`) match
       reference label height (`Source Sans 3` at `0.660 em`).

    5. Verify `>= 2.0 px` vertical clearance between wrapped inline `<code>` borders.

    6. Curate `U+0030-0039` numeral overrides only when native tabular digits are
       excessively wide (`Public Sans` at `0.700 em` → `Arimo` at `105.1%`) or clash in
       zero glyph (`Atkinson Hyperlegible Next`’s reverse-slashed zero → `Radio Canada`
       at `96.8%`), requiring `0.000 em` `400 → 700` tabular advance shift, matched stem
       density and italic slant, and **leaving `,` and `.` native to the host font** so
       OpenType `GPOS` kerning pairs (`T.`, `V.`, `W.`, `r,`) and dot shapes stay
       intact.
  - **Align text and glyphs optically:** Center labels inside chips, badges, tabs, and
    buttons on the capital band (`text-box: trim-both cap alphabetic` and
    `align-content:
    center` on block containers or inner text children, never directly on flex
    containers where `text-box-trim` is a no-op).
    Align mixed-size text on the same row along a shared alphabetic baseline
    (`align-self: baseline`) while keeping icon and chip boxes centered.
- **Web performance:** Preload only the active fontset’s primary sans `.woff2` face
  (never preload a face the selected stack does not use, such as the OS `System` font
  stack), use `font-display: optional` where sidebar reflow is unacceptable, load math
  composite font scripts only when math nodes appear in the DOM, and subscribe Canvas2D
  renderers to `document.fonts.ready` and a monotonic font-revision counter (such as
  `fontEpoch`) so plates re-measure and repaint cleanly as soon as webfonts decode or
  switch.
- **App and engine performance:** Compile fontset CSS deterministically at build time or
  on the server with scoped `ETag` validators, immutable content-addressed `.woff2`
  serving, and offline outline calibration via `fontTools` and HarfBuzz rather than
  runtime heuristics.
- **UX design and information architecture:** Never use a font-weight change to signal
  selection on tabs or chips, because bolding widens glyphs and shifts neighboring
  controls. Keep constant `--weight-medium` across rest, hover, and selected states,
  signaling selection through surface/ink change plus a pre-budgeted leading checkmark
  slot (`0.00 px` horizontal shift).
  Ensure every header row envelope uses registered line and control heights rather than
  hardcoded pixels so raised browser minimum-font preferences never clip or collide.

#### What Breaks When Violated

- Extending a numeral `unicode-range` override to include `,` and `.` silently destroys
  18–23 kerning pairs per typeface and mixes round periods into a square-dot font.
- Omitting `document.fonts.ready` invalidation in Canvas2D stages leaves charts painted
  in fallback system fonts with stale `measureText` widths even after webfonts load.
- Signaling tab or filter selection by switching from `400` to `700` shifts every
  neighboring label horizontally on click.

* * *

### 9. Perceptual Color Discipline and Proportional Prominence

**Give every color one semantic meaning in perceptually uniform OKLCH across light and
dark themes, scale visual weight strictly with structural significance, and distinguish
every meaningful state across more than one dimension.**

#### Why It Matters

In HSL or raw hex, lightness and chroma vary wildly by hue: a yellow and a blue at the
same HSL lightness differ dramatically in readability, and light/dark theme overrides
drift silently into unrelated colors.
Worse, interfaces that encode status solely through color fail monochrome displays and
readers with color-vision deficiencies, while turning every hovered data mark into
generic blue destroys the categorical identity the reader was just decoding.

#### Concrete Engineering Practice

- **Typography and visual craft:** Declare every color token in `oklch()`, banning raw
  hex, `rgb()`, and `hsl()` literals outside documented third-party data exceptions
  (such as verbatim external issue-tracker label colors).
  Enforce **cross-theme hue invariance**: a chromatic token present in both light and
  dark themes names one color against two grounds, keeping identical hue while tuning
  lightness and chroma (dark surfaces generally need less chroma) and clamping chroma
  into sRGB without shifting hue or lightness.
  Exempt only near-neutrals below perceptible chroma so cool dark grays need not mimic
  warm light grays. Separate **status text inks** (held to `>= 4.5:1` WCAG AA contrast
  against page and hover grounds) from **status fills** (bars, dots, borders).
  Keep domain ramps single-source and mutually distinct:
  - **Recency / File Age:** Six-stop ramp from bold amber (`Live` / `< 1m`) through
    yellow and yellow-green to warm neutral, with text color as the sole cue (no extra
    dot) and clear hue clearance from warning orange so fresh files never read as
    warnings.
  - **Latency:** Green → calm yellow → bold golden yellow for slow durations, never red
    (reserved for errors).
  - **Categorical File Types:** Declare only tool-neutral hues in the shared type
    registry (preserving familiar community hues like Ruby red and Python blue, with
    explicit documented deviations where collisions hurt, such as yellow for TypeScript
    beside blue Python); map each theme through a perceptual tone band (lightness and
    chroma envelope) meeting a minimum pairwise `ΔE` floor and keeping neutral `Other`
    clear of every family.
    Derive compact glyph ink by mixing each fill toward `--text` in OKLab by a shared
    ink-mix factor so small icons stay crisp on every background.
    Carry notice severity on the **border alone** over the ordinary `--bg` surface;
    never paint a colored tint under a differently colored warning or error border.
    Preserve data-mark identity hue on hover: deepen it in Light theme (`brightness(0.7)
  saturate(1.35)`) and lift it in Dark theme (`brightness(1.3) saturate(1.25)`) instead
    of painting generic blue, and never dim or desaturate unselected neighbors (dimming
    implies exclusion and pulls the eye across the entire view).
- **UX design and information architecture:** Scale prominence strictly with structural
  significance: neutral passive framing and zero-edge periphery, full ink for primary
  landmarks and real alerts, and quiet washes for supporting prose or code blocks.
  Make every real state distinction unmistakable across at least two coordinated
  dimensions: merged versus closed unmerged pull requests differ by hue, shape, and
  completion mark (`✓` versus `×`); selection chips combine surface/ink shift with a
  pre-budgeted checkmark; clickable chips separate from static tags by semantic radius
  ([Principle 2](#2-consistency-by-default-intentional-departure-to-reveal-structure))
  and a single composited `--chip-hover-overlay` (darkening fill and ink together in
  light mode and lightening both in dark mode while holding `>= 4.5:1` contrast over any
  fill), never by link underlines; and `forced-colors: active` maps masked glyphs and
  thumbs to system colors (`CanvasText`, `Highlight`, `Canvas`).
- **Web performance:** Emit both light and dark family colors onto distribution marks as
  custom properties (`--color-light`, `--color-dark`) so switching themes is an instant
  CSS selector flip with zero DOM teardown or API refetch.
  For Canvas2D and canvas-backed chart views, read resolved CSS custom properties once
  per theme change rather than querying `getComputedStyle` inside render loops.
- **App and engine performance:** Generate themed OKLCH palettes from one shared
  server/engine authority consumed by trees, legends, treemaps, charts, and plugins, and
  validate AA contrast, sRGB gamut bounds, cross-theme hue equality, and pairwise
  categorical separation in fast unit tests on every build.

#### What Breaks When Violated

- Setting text color to an unsuffixed status fill token (`--status-warning`) passes in
  one theme and drops below readable contrast in the other.
- Dimming 99 sibling marks when hovering 1 mark makes the entire stage flash as the
  cursor sweeps across a chart.

* * *

### 10. Graceful Geometry, Restrained Motion, and Silent Waiting

**Use anti-aliased curved geometry for relational arcs, apply calm token-driven
transitions consistently across DOM and Canvas2D, and express waiting, refreshing, and
errors through quiet shapes and plain single-sentence copy rather than noisy status
prose.**

#### Why It Matters

Visual harshness and anxious chrome drain attention during long analytical sessions.
Opaque straight dependency lines create noisy cross-hatching; un-transitioned hover
snaps make charts feel brittle while slow transitions on dense lists make scrolling feel
sluggish; and painting “Loading…” or “Refreshing…” sentences onto pages for 50 ms local
reads turns fast software into flickering theater.

#### Concrete Engineering Practice

- **Typography and visual craft:** Draw relational connectors (dependency arcs, sidenote
  sightlines, cross-version alignment ribbons) as anti-aliased, partially translucent
  curved Bezier trajectories rather than harsh opaque straight segments.
  When highlighting a bar segment or chart mark on hover, grow it via `transform`
  **strictly on the axis that carries no data**: a horizontal bar segment grows taller
  (`scaleY`) centered on its baseline without altering its value-encoding width;
  vertical bars (height is data) and treemap cells (2D area is data, and raising a
  container paints over nested children) take color lift alone without scaling.
  Pair hover lift on small handles with a calm, compositor-only pseudo-element sheen
  (`opacity`), never a frantic pulse.
  Write every reader message in calm, plain prose with typographic quotes and terminal
  periods: start failures with “Could not” (never “Failed to”, “Error:”, or “Oops”),
  omit exclamation marks and “please” or “unfortunately”, and name the failing object
  rather than blaming the reader.
- **UX design and information architecture:** Drive motion from one small token set
  across DOM and Canvas2D (`120 ms` viz hover cross-dissolve, `150 ms` control hover,
  `180 ms` layout/reveal easing without spring overshoot).
  Let intentional reveals (such as a held-Shift shortcut overlay) ease in smoothly and
  vanish instantly on release so fading badges never linger over the target being
  clicked. Deliberately omit hover and selection transitions on high-churn navigational
  list rows so feedback tracks rapid cursor movement at 0 ms lag.
  Animate disclosures only when the user triggered the toggle; land programmatic path
  reveals instantly so deep navigation does not slide rows unprompted.
  Respect `prefers-reduced-motion: reduce` everywhere by dropping motion while keeping
  static visual states clear.
  Treat **loading states as shapes, never status prose**:
  1. **Quiet period (`--loading-state-delay`):** Work finishing within the quiet period
     paints zero loading chrome.
  2. **Missing content:** Reserve exact layout space immediately with neutral breathing
     placeholders.
  3. **Visible content refreshing:** Keep existing content usable; either gently breathe
     an existing factual timestamp/label or mount one delayed neutral spinner.
     Reserve visible words beside a spinner strictly for measured numeric progress
     (“~1,200 files scanned”), never “Loading…”, “Refreshing…”, or “Fetching…”. Apply a
     **two-tier error grammar**: while healthy local or cached content already renders,
     route ambient connectivity, rate-limit, and upstream hiccups to one quiet header
     status control (opening a diagnostic popover with live telemetry and event logs)
     rather than painting banners across usable content; reserve calm inline notices
     (one sentence, at most one real action button) for empty views, corrupt saved
     state, or required setup.
     Never print commit SHAs, internal file paths, stack traces, schema paths, or raw
     HTTP codes in reader-facing copy; keep full detail in structured JSON, diagnostic
     views, and logs.
- **Web performance:** Animate strictly on compositor properties (`opacity`,
  `transform`). Bound shimmering hover marks to small handle sets (for example, lift all
  treemap cells of a hovered family without giving hundreds of cells individual animated
  layers). On atomic preview swaps, apply a brief foreground opacity ease on arrival
  while never animating the pane background (preventing pale theme flashes).
  Across repaints and document re-entry, preserve existing `<img>` nodes where the
  address is unchanged, and mark already-loaded or window-remounted images
  `loading="eager"` so WebKit draws from memory on frame 1 instead of blanking for
  several frames on a lazy re-fetch.
- **App and engine performance:** Issue monotonic mount-claim tokens (where each async
  request captures a claim ID and discards its result if a newer navigation invalidated
  it) for every asynchronous view replacement so stale callbacks dispose silently
  without flashing obsolete content onto the active pane.
  Record operational refresh failures once as structured event-log records (carrying
  action, scope, and outcome code) without generating repeated events on status polls.

#### What Breaks When Violated

- Animating hover backgrounds on 200-row sidebar trees leaves a smear of trailing
  highlights behind fast mouse sweeps.
- Scaling a treemap cell or vertical bar on hover misstates the quantitative value its
  area or height encodes.
- Printing `HTTP 502: UpstreamError in pull_cores.py:412` inside a page banner makes a
  transient background hiccup look like application corruption while giving the reader
  nothing actionable to do.
- Re-inserting an unchanged `<img>` element with `loading="lazy"` causes WebKit to blank
  the image for multiple frames on every re-entry into a cached view.

* * *

## Part IV: Speed, Scale, and Honest Boundaries

### 11. Speed by Architecture, Bounded by Measurement

**Treat speed as a primary product invariant: fix quadratic mechanisms and hot-path
multiplication before tuning limits, keep startup minimal, retain live surfaces across
navigations, and accept every optimization or ceiling only on paired, evidence-gated
measurements.**

#### Why It Matters

A visible loading state is a failure to plan, not a neutral pause.
Complex tools open whatever sits on disk: 300,000-entry trees, 16 MiB log files, and
8,000-line diffs. Arbitrary limits guessed by feel fail one way or the other: a ceiling
too high freezes the main thread, while a chunk too small turns routine inspection into
dozens of clicks. Speed bought by skipping validation, silently breaking native
find-in-page, or trading away responsiveness elsewhere is not a win.

#### Concrete Engineering Practice

- **Web performance:**
  - **Keep eager startup tiny across four loading tiers:** Partition scripts and styles
    into *eager*, *idle-prefetched* (through one unified idle-scheduling queue using
    `requestIdleCallback` on Chromium and a post-paint fallback on WebKit, where
    `requestIdleCallback` is absent), *on-demand* (deduplicated classic bundles and
    dynamic ES module chunks), and *page-specific inline*. Gate `<head>` request count
    and gzipped transfer bytes in CI.
  - **Zero-flash navigation via staged handoff and unified surface retention:** Keep the
    outgoing view visible and interactive while mounting the incoming view in an inert,
    transparent stage, swapping atomically once its `ready` promise settles.
    Reserve every region’s box from first paint using line units or control struts
    (never single-engine pixel measurements) so late data moves nothing.
    Retain visited surfaces in a claim-verified store across two tiers: **Tier 1
    (connected-hidden)** using in-flow `content-visibility: hidden` and `inert` so
    layout caches survive, and **Tier 2 (detached DOM)** for views with global SVG or
    heading IDs that would collide if kept connected.
    Enforce reversible `suspend()` (pausing observers and timers and zeroing HiDPI
    canvases), `resume()`, bounded `trim()`, and single-run `dispose()` under aggregate
    DOM, payload, and GPU memory caps.
  - **Climb the large-content rendering ladder only as far as measurement requires:**
    1. *Natural lines:* Put newline-delimited source in `white-space: pre` (layout is
       linear in line count; a single unbroken 1 MiB run asked to CSS-wrap takes ~33.3 s
       because line breaking is `O(n²)`).
    2. *Pre-broken lines:* Compute column breaks yourself for unbroken byte streams
       (drops 1 MiB layout from ~33.3 s to ~633 ms).
    3. *`content-visibility: auto` with `contain-intrinsic-size`:* Group lines into
       ~128-line blocks so offscreen layout skips cleanly (drops 1 MiB first paint to
       ~50 ms while keeping native find, selection, copy, and print; omitting
       `contain-intrinsic-size` causes scrollbar thrash and broken deep links).
    4. *Windowed virtualization:* Render only the viewport over a spacer (flat ~33 ms
       from 1 MiB through multi-gigabyte inputs) only when row counts or memory demand
       it, explicitly documenting what replaces native find, select-all, copy, and
       print, and downscaling scrollbars past Chromium’s `16,777,214 CSS px` (`2×` DPR)
       element-height clamp.
       Split appended text into bounded nodes (`<= 65,536` UTF-16 code units, aligned to
       newlines or grapheme boundaries) because WebKit lays out multi-megabyte single
       text nodes `2.5–4.5×` slower than Chrome.
       Ensure every visual fold is a **DOM fold** (collapsed diff rows are never
       mounted), append chunks rather than re-rendering existing text, fingerprint
       chunked reads so modified files restart cleanly, and degrade enhancements (syntax
       highlighting, byte accents) **uniformly across the whole visible view** rather
       than dropping color midway down the screen.
  - **Verify with evidence-first performance loops:** Refuse any browser profile that
    lacks full tab visibility, trusted user input across the loading window, completion
    and correctness checks, zero page errors, and unoverflowed timing buffers.
    Grade stateful click-walk transitions against the 100 ms RAIL response threshold
    (classifying each transition as instant, slow, missed prefetch, or busy), counting
    exact painted-ready latency, blank or busy frames, and post-click requests.
    Gate freezes and correctness on every single run, and gate shared-host wall-clock
    latency via paired median and tail ratios across interleaved runs, always checking
    anti-tradeoff metrics (Long Tasks, Long Animation Frames or WebKit
    `requestAnimationFrame` gaps, CLS, and post-GC retained heap).
- **App and engine performance:**
  - **Obey the per-entry rule:** Nothing runs once per discovered filesystem entry
    without a measured reason: at 300,000 entries, `1 µs` per entry is `0.3 s`. Keep
    contract conversions on bounded query outputs rather than inside the walker loop.
  - **Fix the mechanism before tuning the constant, and count before timing:** Check
    syscalls, requests, allocations, and DOM nodes first (stable across machines), then
    confirm with interleaved ABBA wall-clock benchmarks.
    Optimize against the measured machine floor (one enumeration and one metadata stat
    per entry), record which platform and cache regime produced each tuning constant,
    and attribute blocked time into I/O, CPU, lock wait, and handoff rather than one
    opaque total.
  - **Layer accelerators over a fast portable path:** Keep correctness on the portable
    path and treat OS APIs (`getattrlistbulk`, `statx`, `io_uring`, FSEvents) as
    optional speedups. Never let a mere stat trigger a kernel automount
    (`AT_NO_AUTOMOUNT` on Linux; check `/proc/self/mountinfo` or `getfsstat(MNT_NOWAIT)`
    before capacity calls).
  - **Bound server work and isolate untrusted inputs:** Keep CLI imports deferred; skip
    gzip CPU overhead on loopback connections while keeping it on remote paths; check
    `If-None-Match` `304`
    ([Principle 3](#3-separate-factual-structure-from-interpretive-overlays)) before
    decompressing archives or streaming Git blobs; coalesce concurrent expensive
    roll-ups behind shielded single-flight tasks; store indexed metadata in SQLite WAL
    and heavy detail payloads in sharded blobs; and run untrusted parsing or database
    reads in isolated child processes with opcode, memory, and wall-clock deadlines.
- **UX design and information architecture:** Keep navigation responsive without flash
  by retaining the previous screen until the next is painted-ready, opening large files
  with a small fast first chunk that doubles on each explicit continuation up to a
  measured cap, and stating every protective cap openly so bounded views never look
  broken or complete by mistake.
- **Typography and visual craft:** Batch Canvas2D text passes by font string to minimize
  context switches, use O(1) character clipping instead of inner-loop `ctx.measureText`
  calls inside tight loops, render source line-number gutters as one `white-space: pre`
  text surface rather than one DOM element per line, and hold line and gutter slots
  steady so growing digit widths or loading webfonts never jolt adjacent columns.

#### What Breaks When Violated

- Passing an unbroken minified file to `overflow-wrap: break-word` triggers `O(n²)` line
  breaking that freezes the tab for half a minute on a single megabyte.
- Re-rendering the full buffer on every “Load more” click turns linear loading into
  quadratic work that passes quick one-click tests and collapses on real files.
- Carrying a tuning constant measured on a warm local SSD into a cold network regime
  without noting its provenance hides regressions under a number that looks settled.

* * *

### 12. Offline-First Delivery and Mechanical Enforcement

**Never silently phone home at build or serve time, treat security and trust isolation
as design invariants, and back every important design rule with an automated structural
check rather than trusting prose and memory.**

#### Why It Matters

Developer tools run on private repositories, air-gapped laptops, metered connections,
and archived HTML exports.
A tool that silently hotlinks third-party CDNs leaks browsing metadata, breaks offline,
and changes appearance whenever an upstream font URL shifts.
Likewise, design principles that live only in a Markdown guide erode as code evolves:
one inline hex literal, one raw `title` attribute, one “Loading…” string, or one
unverified cache write slips through review and establishes a new bad precedent.

#### Concrete Engineering Practice

- **App and engine performance:** Keep every build, static export, and local server
  **strictly offline by default**. Populate external assets such as curated fontsets
  only through an explicit opt-in pull command (such as `fonts pull`) into a
  content-addressed local cache (`blobs/<sha256>.woff2` and `manifests/<id>.json`
  carrying a deterministic `sources_digest` hash for automatic staleness checks).
  Enforce strict download security: allowlisted HTTPS hosts only, redirect guards
  blocking off-allowlist hops or HTTPS downgrades, 4-byte `wOF2` binary magic-header
  verification, response byte caps, and atomic publication (write to a same-directory
  temp file, flush and sync, rename over target with owner-only `0o600`/`0o700` POSIX
  permissions) so crashes never leave torn files.
  Allow sibling tools to reuse an already-populated local cache **read-only** without
  cross-process write coupling.
  Enforce safe filesystem and parser boundaries everywhere: loopback-only default binds,
  directory-descriptor (`dir_fd`) and `O_NOFOLLOW` reads that eliminate symlink race
  windows (TOCTOU), scrubbed subprocess environments, never sizing an allocation from an
  untrusted declared count before checking available bytes, and keeping heavy optional
  build features strictly additive and deletable.
- **Web performance:** Serve cached `.woff2` binaries exclusively from same-origin
  manifest-allowlisted routes with `Cache-Control: public, max-age=31536000, immutable`
  and `X-Content-Type-Options: nosniff` in live servers, or inline one selected fontset
  as base64 data URIs (~320 KiB for a complete 8-face calibrated family) with
  `font-display: block` inside standalone single-file HTML artifacts.
  Scope compiled `@font-face` family names with a provenance tag
  (`"Public Sans (cache)"` or `"Public Sans (embedded)"`) so locally installed system
  copies never shadow calibrated `size-adjust` or `unicode-range` overrides
  ([Principle 8](#8-typography-that-serves-reading-scanning-and-precision)).
- **UX design and information architecture:** Degrade gracefully when offline or when an
  optional fontset has not been pulled yet: fall back cleanly to the OS `System` font
  stack without layout collapse, emit one actionable command hint naming how to pull the
  asset, disable uncached choices in live choosers with an explanatory tooltip, and
  provide an explicit **Work offline** toggle for network-backed tools.
  Stamp application-owned delegated controls (such as copy or print buttons placed near
  rendered documents) with a per-page owner token so untrusted repository Markdown
  cannot forge active application controls.
  Back every structural rule with fast, machine-checked tests—not wall-clock timing
  assertions that flake—verifying:
  - OKLCH-only declarations, cross-theme hue invariance, and WCAG AA contrast
    ([Principle 9](#9-perceptual-color-discipline-and-proportional-prominence)).
  - Zero raw `title` attributes and zero duplicate tooltip literals
    ([Principle 6](#6-stable-reachable-interactive-affordances)).
  - Zero visible progressive status prose (“Loading…”, “Refreshing…”)
    ([Principle 10](#10-graceful-geometry-restrained-motion-and-silent-waiting)).
  - Constant selection weight, neutral borders, and `0.00 px` toggle shift on selection
    chips ([Principle 8](#8-typography-that-serves-reading-scanning-and-precision)).
  - Startup script byte and request ceilings and idle-work discipline
    ([Principle 11](#11-speed-by-architecture-bounded-by-measurement)).
  - Atomic file writes, single-authority ETag validators
    ([Principle 3](#3-separate-factual-structure-from-interpretive-overlays)), and
    cross-surface golden parity
    ([Principle 2](#2-consistency-by-default-intentional-departure-to-reveal-structure)).
- **Typography and visual craft:** Colocate token rationale, surface roles, border
  radii, motion curves, and calibration measurements in comments directly beside the CSS
  custom properties and code constants that define them, so stylesheets and source files
  remain the live source of truth and external prose never duplicates magic numbers.
  Provenance-tagged `@font-face` family names let any engineer inspect DevTools and
  confirm both the typeface and its local cache origin at a glance.

#### What Breaks When Violated

- Hotlinking Google Fonts or CDN scripts inside exported HTML dossiers breaks air-gapped
  review and leaks private repository inspection times to third-party servers.
- Unscoped `@font-face` names like `"Public Sans"` get shadowed by whatever static
  version sits in a user’s local font library, silently disabling `size-adjust` and
  tabular-numeral overrides
  ([Principle 8](#8-typography-that-serves-reading-scanning-and-precision)).

* * *

## Review Checklist for New Views and Components

Before shipping a new view, plate, plugin, or control, verify these ten gates:

1. **Reuse before inventing**
   ([Principles 1–2](#1-reveal-natural-complexity-eliminate-accidental-complexity)):
   Consume existing OKLCH tokens, control families, icon entries, and shared motion or
   overlay primitives; add a token or glyph only for a distinct new concept.
2. **Honest accounting and defaults**
   ([Principles 1, 3](#3-separate-factual-structure-from-interpretive-overlays)):
   Confirm every default answers one statable question, every roll-up partitions its
   population completely, every bound announces itself, and factual structure stays
   separated from interpretive overlays.
3. **Viewport resilience** ([Principle 7](#7-respect-the-viewport-at-every-width)):
   Exercise wide (`>= 70rem` companion rail), default, narrow (wrapped toolbars and
   stacked rails), and 200% zoom layouts with long unbroken paths, empty data, malformed
   data, and huge data.
4. **Typography and contrast**
   ([Principles 8–9](#8-typography-that-serves-reading-scanning-and-precision)): Check
   light theme, dark theme, forced colors, and monochrome legibility; verify
   role-assigned faces, tabular numerals, constant selection weight, and zero
   `-webkit-font-smoothing: antialiased`.
5. **Interaction ergonomics**
   ([Principles 5–6](#5-high-helpful-density-with-low-interaction-friction)): Confirm
   hover-first clarity, stationary reachable tooltips (zero native `title`), automatic
   live updates and scroll pagination, top-and-bottom continuation on capped raw
   content, and selectable informational text.
6. **Keyboard and accessibility**
   ([Principles 2, 6, 10](#2-consistency-by-default-intentional-departure-to-reveal-structure)):
   Verify Tab order, one Tab stop per row collection, shared focus ring, accurate
   `aria-expanded`/`aria-checked`/`aria-pressed` states, reduced motion, and print
   output.
7. **Calm states and copy**
   ([Principle 10](#10-graceful-geometry-restrained-motion-and-silent-waiting)): Verify
   silent loading inside the quiet period, shape-based placeholders or breathing factual
   ages past it, zero “Loading…” prose, and plain one-sentence error messages with zero
   leaked internals.
8. **Lifecycle and retention**
   ([Principles 4, 11](#11-speed-by-architecture-bounded-by-measurement)): Confirm
   reversible `suspend()`/`resume()`, single-run `dispose()`, claim-verified async
   mounts, zero blank frames on switch, and bounded DOM and GPU memory.
9. **Offline and security hygiene**
   ([Principle 12](#12-offline-first-delivery-and-mechanical-enforcement)): Confirm zero
   implicit external network requests, safe escaping (`textContent` or sanitized HTML),
   atomic writes, and owner-stamped delegates.
10. **Mechanical guardrails**
    ([Principles 11–12](#12-offline-first-delivery-and-mechanical-enforcement)): Run
    structural contract tests, vocabulary lints, and paired performance checks for any
    change on a hot path.

* * *

## Reference Implementation in `vizz`

`vizz` implements these twelve principles across standalone offline HTML atlases, the
orientation dossier workbench, `vizz serve`, `@vizz/web-kit` Canvas2D plates, `VizDoc`,
and MetaBrowser host plugins:

| Principles | `vizz` Contract, Modules, and Living Files |
| --- | --- |
| [**1, 3**](#1-reveal-natural-complexity-eliminate-accidental-complexity) Structure and spatial review overlay | Deterministic `vizz.dossier/2` base (`measured` and `heuristic`, code-only Tarjan strongly connected components, five typed edge layers, role separation across authored source, tests, fixtures, and harnesses) strictly separated from optional commit-stamped `vizz.dossier.overlay/2` spatial `annotations[]` (`essential-core`, `clean-piercing`, `possible-accidental`, `boundary-friction`, `transitional-overlap`, `verification-gap`) behind a global Review Lens toggle. Implemented in [extract_dossier.py](../explorations/repo-dossier/extract_dossier.py), [graph_analysis.py](../python/src/vizz/graph_analysis.py), and [plan-2026-12-27-unified-god-view-dossier.md](specs/plan-2026-12-27-unified-god-view-dossier.md). |
| [**2, 7, 9**](#2-consistency-by-default-intentional-departure-to-reveal-structure) Unified OKLCH palette, geometry, and rails | Mapped from MetaBrowser’s `color_oklch.py` and `file-type-registry-v5` in [metabrowser_palette.py](../python/src/vizz/metabrowser_palette.py) and Highlight.js `--color-syntax-*` scales in [atlas_data.py](../python/src/vizz/atlas_data.py): Light and Dark gamut-clamped file-type families, six-stop File-Age ramp, `--status-*` alerts (cycles and Lean `sorry` stubs), CSS-colocated architectural geometry and tokens in [tokens.css](../typescript/src/styles/tokens.css) and [atlas.css](../typescript/src/atlas.css), responsive `15rem` right rails in [dossier.css](../explorations/repo-dossier/dossier.css), and specialized domain plates such as [code_river.js](../typescript/src/code_river.js). |
| [**4, 11**](#4-systematic-orientation-and-continuous-depth) Multi-scale zoom (`L0`–`L4`), vector plates, and budgets | `VizDoc` ([vizdoc.js](../typescript/src/vizdoc.js), [vizdoc-architecture.md](architecture/vizdoc-architecture.md)) compiles one `vizdoc-ir/1` `DisplayList` across `L0: Mark`, `L1: Card` (`CardAtlas`), `L2: FitStrip`, `L3: TileRibbon` (`512 CSS px` tiles), and `L4: DomReader` (section-first `LineWindow` sync within `<= 0.5%` error and grapheme-safe bounded text chunks). `VizDoc.LOD_PRESETS` (`retina`, `ultra`, `sketch` via `createLodPolicy(preset, dpr)`) drives eight element classes with O(1) `clipMicro` clipping and surfaces metrics plus YAML frontmatter fields (`status`, `verdict`, `outcome`, `date`, `bead`, `regime`) in structured KPI strips. |
| [**6**](#6-stable-reachable-interactive-affordances) Calm 2-slot docking and safe-triangle reachability | `TooltipDock` ([tooltip_dock.js](../typescript/src/tooltip_dock.js)) extends MetaBrowser’s stationary-tooltip contract for interactive `VizDoc` preview cards: 2-slot stage docking with sticky-slot hysteresis, reveal/flip-only pointer clearance, velocity-gated `safePolygon` corridor (`±14 px` origin to `+16 px` panel halo), click-to-pin, and FLIP expansion into the `94 vh` Full-Document Reader. |
| [**8, 12**](#8-typography-that-serves-reading-scanning-and-precision) Calibrated fontsets and offline-first delivery | Pluggable MetaBrowser `Fontset/v1` catalog ([python/src/vizz/fonts/](../python/src/vizz/fonts/), [plan-2026-12-30-metabrowser-fontsets-and-public-default.md](specs/plan-2026-12-30-metabrowser-fontsets-and-public-default.md)) defaulting to **`Public`** (`Public Sans` with `Arimo` `0–9`, `Gelasio` serif, `Google Sans Code` mono) alongside `KPress`, `Hanken`, `Hyperlegible`, `Noto`, `Plex`, and `System`. Semantic UI and role weight tokens (`--weight-*`, `--mb-prose-*`, `--mb-mono-*`, `--label-caps-scale`) live in [atlas.css](../typescript/src/atlas.css); `AtlasShell` ([atlas_shell.js](../typescript/src/atlas_shell.js)) drives live `fontEpoch` and `onFontsReady` invalidation. `vizz fonts pull` writes `${XDG_CACHE_HOME:-~/.cache}/vizz/fonts` via [atomic_write.py](../python/src/vizz/atomic_write.py), reusing MetaBrowser’s local cache read-only before falling back to `System`. |
| [**9, 10**](#10-graceful-geometry-restrained-motion-and-silent-waiting) Restrained motion and identity-preserving hover | `CanvasMotion` ([canvas_motion.js](../typescript/src/canvas_motion.js)) and [atlas.css](../typescript/src/atlas.css) share MetaBrowser’s `--viz-hover-duration`, `--viz-hover-ease`, `--viz-layout-duration`, `--transition-fast`, `--motion-reveal`, and `--viz-data-mark-hover-filter` tokens across DOM controls and Canvas2D stages while honoring `prefers-reduced-motion: reduce`. |

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
