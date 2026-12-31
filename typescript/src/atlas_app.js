// Deep Code & Lean Visualization Atlas — Interactive Multi-Axis Application Shell
// Coordinates all 14 full-width plates, global Dataset / Category / Color-Axis / Timeline-Playback
// selectors, full-screen modal, 60fps GPU crossfade transitions, and strictly item/enclosing-anchored
// Tall Long-Thumbnail tooltips (ZERO mouse-pointer tracking or jiggle!).

((global) => {
  const PLATES = [
    {
      num: "01",
      id: "code_river",
      kicker: "TEMPORAL EVOLUTION & COMPOSITION STREAMGRAPH",
      title: "Living CodeRiver — Repository Evolution & Composition Streamgraph",
      sub: "Organic ThemeRiver storyline powered by real git birth and modification timestamps: trace how categories, subsystems, languages, and parsed entities evolve over time, layered over a live file-activity velocity histogram.",
      badges: ["4 storytelling axes", "Click stream to solo", "Drag to scrub timeline"],
      stageHeight: 440,
      segments: [
        {
          key: "riverAxis",
          label: "CodeRiver storytelling axis",
          resetKey: "riverSoloId",
          options: [
            { value: "categories", label: "Categories" },
            { value: "subsystems", label: "Subsystems" },
            { value: "languages", label: "Languages" },
            { value: "entities", label: "Entities" },
          ],
        },
        {
          key: "riverMode",
          label: "CodeRiver layout mode",
          options: [
            { value: "silhouette", label: "Silhouette" },
            { value: "wiggle", label: "Wiggle" },
            { value: "stacked", label: "Stacked" },
          ],
        },
      ],
      hint: "Hover any ribbon for a slice breakdown · Click any stream or legend swatch to solo · Drag across the river to scrub all 14 plates",
      detail: "Combines smooth monotone cubic ThemeRiver ribbons, proportional in-stream labels, bottom birth/edit velocity bars, and deconflicted burst milestones into a single zero-overlap historical overview.",
      insight: "Immediately reveals whether a codebase is growing symmetrically across code, tests, and docs or skewing toward a single subsystem — and in Lean 4 pinpoints exactly when the sorry frontier emerged.",
      axes: "Temporal Evolution · Categories · Subsystems · Languages · Parsed Entities",
    },
    {
      num: "02",
      id: "genome",
      kicker: "GENOMICS & MICRO/MACRO BARCODES",
      title: "Genome & Chromosome Synteny Browser (“Codebase Karyotype”)",
      sub: "Every subsystem as a chromosome track packing ALL active files with line-ordered symbol-DNA barcodes, synchronized coupling ridge sparklines, cross-chromosome synteny arcs, and a live click-to-magnify micro-locus sequence strip.",
      badges: ["100% of active files", "Full symbol / decl DNA", "Click-to-magnify locus"],
      hint: "Click ANY file band on any chromosome to magnify its line-1 → line-N declarations along the bottom strip",
      detail: "Encodes file mass (√LOC width), internal symbol anatomy (20-bin line-position barcode), inbound/outbound coupling (ridge sparkline), and cross-subsystem references (synteny ribbons) simultaneously.",
      insight: "Immediately separates symbol-dense engine chromosomes (fdu-core/engine, query) from prose/evidence chromosomes (docs) — and in Lean 4 lights up exact crimson sorry loci inside theorem chromosomes.",
      axes: "Size · Symbol Anatomy · Dependencies · Code/Doc/Data Categories",
    },
    {
      num: "03",
      id: "blueprint_wall",
      kicker: "OBJECT MNEMONICS & PAGE THUMBNAILS",
      title: "Whole-Repo Object-Mnemonic Contact Sheet & Pinboard Wall",
      sub: "Every object renders with a distinct visual identity: Code/Lean files as miniature line-ordered symbol outlines, Markdown docs as crisp Retina typeset page thumbnails (real H1/H2/table/code-fence skeletons), and JSON/TOML/YAML as structured schema ledgers.",
      badges: ["Distinct Code/Doc/Data mnemonics", "Retina .md page previews", "Hover sightlines"],
      toggle: { on: "Grouped by Category (Code/Doc/Data)", off: "Grouped by Logical System Zones", def: false },
      hint: "Hover ANY miniature page, ledger, or code outline — the Tall Long-Thumbnail docks stably outside the enclosing bay",
      detail: "Breaks the tyranny of uniform boxes: your eye recognizes Markdown specs, JSON experiment data, test suites, and Rust/Lean modules from their visual texture alone before reading a single character.",
      insight: "Reveals how documentation, schemas, tests, and code actually coexist inside each architectural zone — and hovering immediately previews full document/file length.",
      axes: "Object Mnemonics · Categories & Types · Logical Boundaries · Dependencies",
    },
    {
      num: "04",
      id: "boundary_blueprint",
      kicker: "SYSTEM BOUNDARIES & MULTI-GRANULARITY ZOOM",
      title: "Logical System-Boundary & Abstraction-Layer Blueprint",
      sub: "Makes inferred & annotated architectural zones explicit: high-traffic interface files dock directly onto each zone's outer Port Wall, exposing clean contracts vs. leaky cross-boundary reaches. Click any zone to drill from System → Module → File granularity.",
      badges: ["Inferred System Zones", "Interface Port Walls", "Click-to-Drill Granularity"],
      toggle: { on: "Granularity: Subsystem Modules", off: "Granularity: Macro System Zones", def: false },
      hint: "Click any System Zone enclosure to zoom into its internal modules & boundary ports · Toggle Macro ↔ Modules",
      detail: "Explicitly separates Encapsulated Internals from Public Boundary Ports, computing real internal cohesion % and flagging edges that pierce system boundaries unexpectedly.",
      insight: "Answers the architecture-review question flat graphs never answer: where are the true abstraction boundaries, which 5 files carry 80% of cross-zone traffic, and what violates encapsulation?",
      axes: "Logical System Boundaries · Multi-Granularity Zoom · Cross-Boundary Coupling",
    },
    {
      num: "05",
      id: "bowtie",
      kicker: "TOPOLOGICAL CORE-PERIPHERY PHYSICS",
      title: "Bow-Tie / Onion Core-Periphery Gravity Well",
      sub: "Decomposes ALL files by exact Tarjan SCC & hop distance into West Entry Consumers (CLI, Python, Tests) → Center Tangled Nucleus (the mutually coupled core SCC / Lean bottleneck spine) → East Pure Bedrock + Detached Satellite Halo.",
      badges: ["Real Tarjan SCC Nucleus", "Hop-distance shells", "Honest 0-edge accounting"],
      hint: "Hover any file in any wing or shell to fade in blue inbound & orange outbound trajectories across the gravity well",
      detail: "Plots every single file in its exact topological shell instead of mixing zero-edge evidence JSONs with core engine contracts; top ratio ribbon quantifies Entry : Nucleus : Bedrock : Satellites.",
      insight: "Exposes the true macro silhouette of fdu (a 135-file cyclic core fed by CLI/Py/Tests with pure platform bedrock on the right) vs. Lean 4 (a pure DAG funnel from Mathlib bedrock up to target theorems).",
      axes: "Macro Topology · Cycles & SCCs · Core vs Periphery · Full-Repo Accounting",
    },
    {
      num: "06",
      id: "tectonics",
      kicker: "STRATIGRAPHY & FAULT-LINE GEOLOGY",
      title: "Geological Tectonics & Stratigraphic Cross-Section",
      sub: "Sedimentary depth strata (Bedrock → Apex) × Subsystem columns, where every file is a micro-stratified masonry brick displaying its stacked symbol-kind mineral layers, pierced by vertical Hub Magma Conduits and crimson sorry Seismic Faults.",
      badges: ["Micro-stratified bricks", "Hub Magma Conduits", "Lean sorry Fault Zones"],
      hint: "Hover any masonry brick to trace vertical feeder lines; switch to Lean 4 to see the jagged crimson sorry seismic fault",
      detail: "Combines depth stratification with internal per-file symbol composition (types at brick base, impls middle, functions/lemmas upper, tests/sorries highlighted) and vertical hub plumes.",
      insight: "In Lean 4, immediately exposes the exact seismic fault plane where 4 unproven sorry files destabilize 50 downstream theorems sitting above them.",
      axes: "Abstraction Depth · Per-File Symbol Composition · Bottleneck Conduits · Fault Propagation",
    },
    {
      num: "07",
      id: "pcb",
      kicker: "VLSI FLOORPLAN & MANHATTAN SIGNAL BUS",
      title: "PCB / VLSI Architectural Backplane & Bus Routing",
      sub: "Turns subsystems into precision silicon IC packages (packed with real copper heat cells for every file + gold edge pins) wired across a dedicated central orthogonal Manhattan multi-lane signal bus — zero diagonal spaghetti.",
      badges: ["Zero diagonal crossings", "Multi-lane typed bus", "Copper heat cells"],
      toggle: { on: "Bus Filter: Type / Contract Nets Only", off: "Bus Filter: All Signal Lanes", def: false },
      hint: "Hover ANY horizontal bus trace or IC die cell — the tooltip docks cleanly outside the IC package",
      detail: "Routes cross-subsystem interfaces cleanly onto dedicated color-coded horizontal lanes (Teal = Type/Contract, Blue = Import/Proof, Red Dashed = Cycle) with via pads at every 90° turn.",
      insight: "Proves you can visualize heavy cross-subsystem wiring with hardware-schematic crispness and immediately audit which buses carry cycles vs clean type contracts.",
      axes: "Module-Level Dependencies · Edge Semantics · Coupling Density",
    },
    {
      num: "08",
      id: "watershed",
      kicker: "HYDROLOGY & STRAHLER STREAM ORDER",
      title: "Hydrological Watershed & Transitive Impact River Basin",
      sub: "Computes exact transitive reachability across the whole graph: leaf tributaries merge into widening main-stem rivers proportional to cumulative downstream LOC / proof mass, pinning Chokepoint Dams (or highest-leverage Lean sorrys).",
      badges: ["Exact transitive reachability", "Strahler river widths", "Chokepoint Dam callouts"],
      toggle: { on: "Granularity: Module Main-Stem Rivers", off: "Granularity: Full File Tributaries", def: false },
      hint: "Hover any stream or chokepoint dam to flood its exact transitive blast radius & cumulative downstream LOC",
      detail: "Replaces naive direct-edge degree with true cumulative watershed mass — showing how much total codebase or mathematical proof weight flows through a single file.",
      insight: "Immediately ranks the highest-leverage refactoring targets in fdu and the highest-leverage sorry lemmas in Lean 4 whose single proof unlocks the widest downstream theorem river.",
      axes: "Transitive Impact · Multi-Granularity Rollup · Leverage & Bottlenecks",
    },
    {
      num: "09",
      id: "small_multiples",
      kicker: "TUFTE SMALL MULTIPLES",
      title: "Tufte Small-Multiples Architectural X-Ray Atlas",
      sub: "Partitions the entire repo into uniform comparative subsystem X-Ray cards — each combining an internal file/symbol skyline, a corner N×N internal coupling spark-matrix, and category composition bar. Click any card to cross-filter every other card.",
      badges: ["Zero occlusion", "Corner spark-matrices", "Click-to-Cross-Filter"],
      hint: "Click ANY subsystem X-Ray card to cross-filter every other card's live incoming/outgoing connection badges",
      detail: "Embodies Edward Tufte's Small Multiples principle: identical micro-scales across all subsystems let your eye compare internal complexity, coupling knot density, and Code/Doc/Data ratios instantly.",
      insight: "Exposes stark structural contrast between tightly coupled internal matrices (fdu-core/engine, Project.Forest) and clean parallel leaf collections (tests/, docs/, scripts/).",
      axes: "Comparative Complexity · Internal vs External Coupling · Categories",
    },
    {
      num: "10",
      id: "chronicle_strata",
      kicker: "TEMPORAL EVOLUTION & TIMESTAMP PLAYBACK",
      title: "Temporal Evolution Chronicle & Growth Streamgraph",
      sub: "Driven by REAL git birth timestamps, modification recency, and commit churn (or Lean formalization timeline): watch files emerge, pulse warmly when modified, weave dependency filaments, and scrub the synchronized ThemeRiver streamgraph.",
      badges: ["Real Git Timestamps", "Animated Playback", "Interactive Stream Scrubber"],
      toggle: { on: "Streamgraph: By Subsystem", off: "Streamgraph: By Category (Code/Doc/Data)", def: false },
      hint: "Click ▶ Play in the top bar OR click/drag anywhere along the bottom ThemeRiver streamgraph to scrub repository history",
      detail: "Pairs an evolving spatial architecture field (pulsing rings on active edits at timestamp t) with a synchronized stacked growth river showing how Code, Tests, Docs, and Data grew over time.",
      insight: "Turns a static snapshot into a living history — showing which subsystems stabilized early, which hotspots keep churning, and how a Lean formalization frontier advances toward completion.",
      axes: "Temporal Evolution · Commit Churn · Categories · Dependencies Over Time",
    },
    {
      num: "11",
      id: "scatter_terrain",
      kicker: "MULTI-AXIS COMPLEXITY LANDSCAPE",
      title: "Size × Coupling × Churn Terrain with Category Glyphs",
      sub: "Maps ALL active files simultaneously across continuous logarithmic axes with soft 2D iso-density topographic contours, insight quadrants, and distinct category glyphs (code brackets, folded doc pages, data hexagons, test diamonds, sorry stars).",
      badges: ["ALL active files plotted", "Topographic iso-contours", "4-Axis Analytical View"],
      toggle: { on: "Y-Axis: Git Churn / Proof Stratum", off: "Y-Axis: Coupling Degree (log₂)", def: false },
      hint: "Hover any outlier glyph to cast curved dependency rays across quadrants · Toggle Y-Axis Coupling ↔ Churn/Depth",
      detail: "Immediately separates four distinct species of files: Tiny High-Leverage Contracts (top-left), God-File Titans (top-right), Massive Passive Docs/Data (bottom-right), and Quiet Leaves (bottom-left).",
      insight: "Surfaces anomalies invisible in tree maps — such as 40-line <code>query.rs</code> sitting at huge fan-in or 60,000-line JSON evidence files sitting at zero code coupling.",
      axes: "Relative Size & Complexity · Coupling · Churn · Category Glyphs",
    },
    {
      num: "12",
      id: "spine_ribs",
      kicker: "POWER-LAW ANATOMICAL SKELETON",
      title: "Architectural Vertebral Spine & Category Ribs",
      sub: "Embraces the real power-law asymmetry of codebases: places the ~24 true backbone hubs along a central Vertebral Spine (with internal symbol stacks & spinal arcs) while all dependent files fan outward as crisp horizontal category Ribs.",
      badges: ["Power-law native", "Backbone vs Periphery", "Clean Rib Tendons"],
      hint: "Hover any central vertebra to light up its entire rib cage, or hover any outer rib notch to trace its tendon into the spine",
      detail: "Stops wasting 90% of pixels on passive leaves and gives the ~24 architectural load-bearing files bold vertebral anatomy while keeping every peripheral test, doc, and helper cleanly anchored.",
      insight: "Shows at a glance which tiny handful of spine files actually carry the entire repository (e.g. <code>lib.rs</code>, <code>engine_contract.rs</code>, <code>scan.rs</code>, <code>index.rs</code>, or <code>TileStructure.lean</code>, <code>ForestOperator.lean</code>).",
      axes: "Backbone Hierarchy · Category Rib Grouping · Dependency Attachment",
    },
    {
      num: "13",
      id: "hive_loom",
      kicker: "KRZYWINSKI ANTI-HAIRBALL HIVE PLOT",
      title: "Radial 4-Axis Hive Plot & Cross-Boundary Loom",
      sub: "Deterministic, zero-jitter, mathematically reproducible Hive Plot placing ALL files on 4 radial System-Zone axes sorted by LOC (or Topological Depth), weaving silky inter-axis loom ribbons across adjacent boundaries.",
      badges: ["Zero randomness", "4 System-Zone Axes", "Reproducible comparison"],
      toggle: { on: "Radial Axis: Topological Depth (L0→Lmax)", off: "Radial Axis: File Size (log LOC)", def: false },
      hint: "Toggle radial axis between File Size and Topological Depth · Hover any point along an axis to isolate its loom arcs",
      detail: "Because every node sits at an exact metric coordinate along its zone's axis, two snapshots of a repo at different commits can be visually diffed without force-layout drift.",
      insight: "Reveals cross-zone structural patterns cleanly: e.g. small high-leverage Engine files linking across to large CLI/Test files, or Mathlib base theories weaving up into Project Frontier axes.",
      axes: "System Boundaries · Metric Positioning · Cross-Axis Dependencies",
    },
    {
      num: "14",
      id: "itol_mandala",
      kicker: "PHYLOGENETIC MULTI-TRACK MANDALA (iTOL / CIRCOS)",
      title: "iTOL Radial Tree-of-Code with 5 Concentric Trait Rings",
      sub: "Inspired by evolutionary biology's Interactive Tree of Life: inner radial hierarchy tree branching to ALL active files, wrapped in 5 synchronized outer data rings encoding Category, LOC Spikes, Symbol Density, Coupling Heat, and Churn / Cycles.",
      badges: ["6 dimensions at once", "5 outer data rings", "On-demand center chords"],
      hint: "Hover any radial wedge to read all 5 aligned traits and cast blue/orange dependency chords across the hollow core",
      detail: "Eliminates modal switching by aligning 5 quantitative tracks radially around every leaf — letting you spot high-LOC/zero-symbol data files, tiny/hot hub files, and churn clusters in one scan.",
      insight: "Compresses an entire multi-metric audit of every active file in fdu (or 210 Lean theories + sorry contamination beacons) into one crisp, publication-grade circular fingerprint.",
      axes: "Hierarchy · Size · Complexity · Coupling · Churn · Categories & Status",
    },
  ];

  function formatTs(ds, tNorm) {
    if (!ds.timeSpan) return `${Math.round(tNorm * 100)}%`;
    const ts = ds.timeSpan.minTs + (ds.timeSpan.maxTs - ds.timeSpan.minTs) * tNorm;
    const d = new Date(ts * 1000);
    return d.toISOString().slice(0, 10);
  }

  function prefersReducedMotion() {
    return typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function boot() {
    const dataEl = document.getElementById("atlas-data");
    if (!dataEl) return;
    let DATASETS = {};
    try {
      DATASETS = JSON.parse(dataEl.textContent || "{}");
    } catch (err) {
      const stack = document.getElementById("plates-stack");
      if (stack) {
        stack.innerHTML = `<div class="src-notice-bar" style="margin:24px">Failed to parse embedded atlas dataset: ${escHtml(err && err.message ? err.message : String(err))}</div>`;
      }
      return;
    }

    const Shell = global.AtlasShell;
    let activeDsKey = "fdu_full";
    let isDark = false;
    let colorMode = "group";
    let lodMode = "retina";
    const VZ = global.VizDoc || null;
    let activeLodPolicy = VZ ? VZ.createLodPolicy(lodMode, window.devicePixelRatio || 1) : null;
    let timeT = 1.0;
    let playing = false;
    const activeCats = { code: true, test: true, doc: true, data: true, other: true };

    const themeCtrl = Shell.createThemeController({
      doc: document,
      storageKey: "vizz-atlas-theme",
      onChange: (theme) => {
        isDark = theme === "dark";
        hideHoverNow();
        renderDistBar();
        redrawAll(true);
        if (readerOpen && readerActiveFile) {
          renderReaderMinimap(readerActiveFile, DATASETS[activeDsKey], readerActiveRawText);
        }
      },
    });
    isDark = themeCtrl.isDark();
    function getPalette() {
      return themeCtrl.readPalette();
    }

    const plateStates = new Map();
    const plateCtrls = new Map();
    for (const p of PLATES) {
      plateStates.set(p.id, {
        hoverIdx: null,
        hoverId: null,
        hoverBucket: null,
        hoverSeries: null,
        selFile: null,
        selGroup: null,
        zoomZone: null,
        optA: p.toggle ? !!p.toggle.def : false,
        riverAxis: "categories",
        riverMode: "silhouette",
        riverSoloId: null,
        colorMode,
        activeCats,
        timeT,
      });
    }

    // ── Live Metabrowser File-Type Distribution Bar (Immediate Visibility) ───
    const distBarEl = document.getElementById("dist-bar");
    const distLegendEl = document.getElementById("dist-legend");

    function renderDistBar() {
      if (!distBarEl || !distLegendEl) return;
      const ds = DATASETS[activeDsKey];
      const types = ds.topTypes || [];
      const total = Math.max(1, ds.stats?.files || ds.files.length);
      const modeKey = isDark ? "dark" : "light";

      distBarEl.innerHTML = types
        .map((t) => {
          const entry = ds.ftPalette?.[t.fam];
          const col = entry ? entry[modeKey] : "#6d767e";
          const pct = Math.max(0.4, (t.count / total) * 100);
          const lbl = escHtml(entry?.label || t.fam);
          return `<div class="dist-seg" style="width:${pct.toFixed(2)}%;background:${escHtml(col)}" title="${lbl}: ${t.count.toLocaleString()} files (${Math.round((t.count / total) * 100)}%)"></div>`;
        })
        .join("");

      const shownCount = types.reduce((s, t) => s + t.count, 0);
      const rem = Math.max(0, total - shownCount);
      const itemsHtml = types
        .slice(0, 9)
        .map((t) => {
          const entry = ds.ftPalette?.[t.fam];
          const col = entry ? entry[modeKey] : "#6d767e";
          const pct = Math.round((t.count / total) * 100);
          const pctStr = pct === 0 && t.count > 0 ? "&lt;1%" : `${pct}%`;
          return `<span class="dist-item"><span class="dot" style="background:${escHtml(col)}"></span><span>${escHtml(entry?.label || t.fam)}</span><span class="dist-pct">${t.count.toLocaleString()} (${pctStr})</span></span>`;
        })
        .join("");
      const remHtml =
        rem > 0
          ? `<span class="dist-item"><span class="dot" style="background:var(--text-muted)"></span><span>Other types</span><span class="dist-pct">${rem.toLocaleString()}</span></span>`
          : "";
      distLegendEl.innerHTML = itemsHtml + remHtml;
    }

    // ── Lazy Full-Document Content Provider (Shared AtlasShell ContentLoader) ─
    const hasCustomProvider = typeof global.AtlasContentProvider === "function";
    const liveApiBase = hasCustomProvider
      ? null
      : typeof global.__VIZZ_LIVE_API__ === "string" && global.__VIZZ_LIVE_API__.trim()
        ? global.__VIZZ_LIVE_API__
        : typeof global.ATLAS_LIVE_API_BASE === "string" && global.ATLAS_LIVE_API_BASE.trim()
          ? global.ATLAS_LIVE_API_BASE
          : null;
    const contentLoader = Shell.createContentLoader({
      embeddedGzBase64: () => {
        const el = document.getElementById("atlas-content-gz");
        return (el && el.textContent) || "";
      },
      customProvider: hasCustomProvider ? (relPath) => global.AtlasContentProvider(relPath) : null,
      liveApiBase,
    });

    function loadContentArchive() {
      return contentLoader.warmEmbedded();
    }

    function getCachedFullFileText(f) {
      if (!f) return null;
      const ck = f.ck || f.p;
      const cached = contentLoader.getCached(ck);
      if (cached !== null) return cached;
      return f.p && f.p !== ck && !String(ck).startsWith("lean:")
        ? contentLoader.getCached(f.p)
        : null;
    }

    async function loadFullFileText(f) {
      if (!f) return null;
      const ck = f.ck || f.p;
      const txt = await contentLoader.getText(ck);
      if (typeof txt === "string") return txt;
      if (f.p && f.p !== ck && !String(ck).startsWith("lean:")) {
        return contentLoader.getText(f.p);
      }
      return null;
    }

    // ── Continuous FLIP-Expanded Full-Height Source / Document / Data Reader ─
    const readerBg = document.getElementById("reader-bg");
    const readerCard = document.getElementById("reader-card");
    const readerBody = document.getElementById("reader-body");
    const readerFamPill = document.getElementById("reader-fam-pill");
    const readerTitle = document.getElementById("reader-title");
    const readerPath = document.getElementById("reader-path");
    const readerStats = document.getElementById("reader-stats");
    const readerMain = document.getElementById("reader-main");
    const readerSide = document.getElementById("reader-side");
    const readerCloseBtn = document.getElementById("reader-close");
    const readerMinimapWrap = document.getElementById("reader-minimap-wrap");
    const readerMinimapCanvas = document.getElementById("reader-minimap-canvas");
    const readerMinimapVp = document.getElementById("reader-minimap-vp");
    const readerRibbonHost = document.getElementById("reader-ribbon-host");
    const railModeFitBtn = document.getElementById("rail-mode-fit");
    const railZoomBar = document.getElementById("rail-zoom-bar");
    const ribbonZOutBtn = document.getElementById("ribbon-z-out");
    const ribbonZInBtn = document.getElementById("ribbon-z-in");
    const ribbonZSlider = document.getElementById("ribbon-z-slider");
    const ribbonZPct = document.getElementById("ribbon-z-pct");
    const readerLodDrawerBtn = document.getElementById("reader-lod-drawer-btn");
    const DEFAULT_RIBBON_ZOOM = 0.20;
    const ATLAS_HIGHLIGHT_MAX_BYTES = 2 * 1024 * 1024;
    const ATLAS_MAX_LINE_CHARS = 8192;
    let readerOpen = false;
    let readerOpenSeq = 0;
    let readerActiveFile = null;
    let readerActiveRawText = null;
    let readerLastOrigin = null;
    let activeCodePager = null;
    let minimapGeom = null;
    let readerDocBlocks = [];
    let readerDocSections = [];
    let railMode = "ribbon"; // "ribbon" (zoomed detail) | "fit" (whole-file overview)
    let tileRibbon = null;
    let ribbonZoom = DEFAULT_RIBBON_ZOOM;
    let activeDisplayList = null;

    const hasUnifiedTileRibbon = () => !!(tileRibbon && typeof tileRibbon.setFitMode === "function");

    function hasOversizedSourceLine(raw, maxLen) {
      const limit = Number(maxLen) > 0 ? Math.round(Number(maxLen)) : ATLAS_MAX_LINE_CHARS;
      const s = String(raw == null ? "" : raw);
      if (s.length <= limit) return false;
      let start = 0;
      const n = s.length;
      while (start < n) {
        const nl = s.indexOf("\n", start);
        if (nl < 0) return (n - start) > limit;
        if (nl - start > limit) return true;
        start = nl + 1;
      }
      return false;
    }

    function escHtml(s) {
      return String(s == null ? "" : s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }

    const ATLAS_BASE_KWS = new Set([
      "pub", "fn", "struct", "enum", "trait", "impl", "mod", "use", "let", "mut", "const",
      "type", "where", "match", "if", "else", "for", "while", "return", "async", "await",
      "def", "class", "import", "from", "export", "function", "interface", "theorem", "lemma",
      "structure", "inductive", "instance", "abbrev", "axiom", "macro", "syntax", "elab",
      "namespace", "open", "variable", "by", "have", "calc", "exact", "apply", "simp", "sorry",
      "try", "finally", "break", "continue", "in", "as", "self", "yield",
    ]);
    const ATLAS_PY_EXTRA_KWS = new Set([
      "elif", "except", "with", "pass", "raise", "lambda", "None", "True", "False",
      "not", "and", "or", "is", "assert", "cls", "del", "global", "nonlocal", "case",
    ]);
    const ATLAS_DECL_KWS = new Set([
      "fn", "struct", "enum", "trait", "def", "class", "function", "interface",
      "theorem", "lemma", "structure", "inductive", "instance", "abbrev", "axiom",
    ]);

    function advancePyTripleState(line, state) {
      const s = String(line == null ? "" : line);
      if (!state) return;
      if (!state.tripleQuote && !s.includes('"""') && !s.includes("'''")) return;
      let i = 0;
      const n = s.length;
      while (i < n) {
        if (state.tripleQuote) {
          const closeIdx = s.indexOf(state.tripleQuote, i);
          if (closeIdx < 0) return;
          state.tripleQuote = null;
          i = closeIdx + 3;
          continue;
        }
        const ch = s[i];
        if (ch === "#") return;
        if ((ch === '"' || ch === "'") && s.slice(i, i + 3) === ch + ch + ch) {
          state.tripleQuote = ch + ch + ch;
          i += 3;
          continue;
        }
        if (ch === '"' || ch === "'") {
          i++;
          while (i < n && s[i] !== ch) {
            if (s[i] === "\\") i++;
            i++;
          }
          if (i < n) i++;
          continue;
        }
        i++;
      }
    }

    function highlightCodeLine(line, ft, lexState) {
      const s = String(line || "");
      const lang = String(ft || "").trim().toLowerCase();
      const isPython = lang === "python" || lang === "py" || lang === "pyi" || lang === "python3";
      if (!s) return "";
      if (s.length > 2048) {
        if (isPython && lexState) advancePyTripleState(s, lexState);
        return escHtml(s);
      }
      if (isPython && lexState && lexState.tripleQuote) {
        const delim = lexState.tripleQuote;
        const closeIdx = s.indexOf(delim);
        if (closeIdx < 0) {
          return `<span class="tok-string">${escHtml(s)}</span>`;
        }
        const head = s.slice(0, closeIdx + 3);
        const tail = s.slice(closeIdx + 3);
        lexState.tripleQuote = null;
        return `<span class="tok-string">${escHtml(head)}</span>${tail ? highlightCodeLine(tail, ft, lexState) : ""}`;
      }
      const trim = s.trimStart();
      const hasHashComment =
        isPython ||
        lang === "shell" || lang === "sh" || lang === "bash" || lang === "zsh" ||
        lang === "toml" || lang === "yaml" || lang === "yml" ||
        lang === "make" || lang === "makefile";
      const hasDashComment = lang === "lean" || lang === "lean4" || lang === "sql" || lang === "haskell";
      if (
        trim.startsWith("//") ||
        (hasDashComment && trim.startsWith("--")) ||
        (hasHashComment && trim.startsWith("#"))
      ) {
        return `<span class="tok-comment">${escHtml(s)}</span>`;
      }
      if (lang === "json" || lang === "jsonl" || lang === "yaml" || lang === "yml" || lang === "toml") {
        if (lang === "toml" && /^\s*\[+[^\]]+\]+/.test(s)) {
          return `<span class="tok-title">${escHtml(s)}</span>`;
        }
        let prefix = "";
        let rest = s;
        const keyM = /^(\s*)("(?:\\.|[^"\\])*"|[A-Za-z0-9_.-]+)(\s*[:=])(.*)$/.exec(s);
        if (keyM) {
          prefix = `${escHtml(keyM[1])}<span class="tok-key">${escHtml(keyM[2])}</span>${escHtml(keyM[3])}`;
          rest = keyM[4];
        }
        const dataRe = hasHashComment
          ? /(#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(\d+(?:\.\d+)?)\b|\b(true|false|null)\b/g
          : /("(?:\\.|[^"\\])*")|\b(\d+(?:\.\d+)?)\b|\b(true|false|null)\b/g;
        let out = prefix, last = 0, dm;
        while ((dm = dataRe.exec(rest)) !== null) {
          if (dm.index > last) out += escHtml(rest.slice(last, dm.index));
          if (hasHashComment) {
            if (dm[1]) out += `<span class="tok-comment">${escHtml(dm[1])}</span>`;
            else if (dm[2]) out += `<span class="tok-string">${escHtml(dm[2])}</span>`;
            else if (dm[3]) out += `<span class="tok-number">${escHtml(dm[3])}</span>`;
            else if (dm[4]) out += `<span class="tok-keyword">${escHtml(dm[4])}</span>`;
          } else {
            if (dm[1]) out += `<span class="tok-string">${escHtml(dm[1])}</span>`;
            else if (dm[2]) out += `<span class="tok-number">${escHtml(dm[2])}</span>`;
            else if (dm[3]) out += `<span class="tok-keyword">${escHtml(dm[3])}</span>`;
          }
          last = dm.index + dm[0].length;
        }
        return last < rest.length ? out + escHtml(rest.slice(last)) : out;
      }

      const tokenizeSeg = (seg) => {
        const allowSingleQuote =
          isPython || lang === "javascript" || lang === "js" || lang === "jsx" ||
          lang === "typescript" || lang === "ts" || lang === "tsx" ||
          lang === "shell" || lang === "sh" || lang === "bash" || lang === "zsh" ||
          lang === "make" || lang === "makefile";
        const re = isPython
          ? /(#.*$)|((?:[rRbBuUfF]{1,2})?(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"""[\s\S]*$|'''[\s\S]*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))|\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)\b/g
          : hasHashComment
            ? /(#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)\b/g
            : hasDashComment
              ? /(\/\/.*$|--.*$)|("(?:\\.|[^"\\])*")|\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b|\b([A-Za-z_][A-Za-z0-9_']*)/g
              : allowSingleQuote
                ? /(\/\/.*$|\/\*.*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)\b/g
                : /(\/\/.*$|\/\*.*?\*\/)|("(?:\\.|[^"\\])*")|\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)\b/g;
        let res = "", last = 0, m, expectDeclName = false;
        while ((m = re.exec(seg)) !== null) {
          const gap = seg.slice(last, m.index);
          if (gap) {
            res += escHtml(gap);
            if (gap.trim() !== "") expectDeclName = false;
          }
          if (m[1]) {
            res += `<span class="tok-comment">${escHtml(m[1])}</span>`;
            expectDeclName = false;
          } else if (m[2]) {
            res += `<span class="tok-string">${escHtml(m[2])}</span>`;
            expectDeclName = false;
          } else if (m[3]) {
            res += `<span class="tok-number">${escHtml(m[3])}</span>`;
            expectDeclName = false;
          } else if (m[4]) {
            const ident = m[4];
            if (expectDeclName) {
              res += `<span class="tok-title">${escHtml(ident)}</span>`;
              expectDeclName = false;
            } else if (ATLAS_BASE_KWS.has(ident) || (isPython && ATLAS_PY_EXTRA_KWS.has(ident))) {
              res += `<span class="tok-keyword">${escHtml(ident)}</span>`;
              expectDeclName = ATLAS_DECL_KWS.has(ident);
            } else {
              res += escHtml(ident);
              expectDeclName = false;
            }
          }
          last = m.index + m[0].length;
        }
        return last < seg.length ? res + escHtml(seg.slice(last)) : res;
      };

      if (isPython) {
        const decM = /^(\s*)(@[A-Za-z_][\w.]*)(.*)$/.exec(s);
        if (decM) {
          if (lexState) advancePyTripleState(decM[3], lexState);
          return `${escHtml(decM[1])}<span class="tok-title">${escHtml(decM[2])}</span>${tokenizeSeg(decM[3])}`;
        }
        if (lexState) {
          const out = tokenizeSeg(s);
          advancePyTripleState(s, lexState);
          return out;
        }
        const tq = s.includes('"""') ? '"""' : (s.includes("'''") ? "'''" : "");
        if (tq) {
          const firstIdx = s.indexOf(tq);
          const secondIdx = s.indexOf(tq, firstIdx + 3);
          if (secondIdx < 0) {
            const before = s.slice(0, firstIdx);
            const after = s.slice(firstIdx + 3);
            const beforeTrim = before.trimStart();
            const looksLikeOpening =
              !beforeTrim ||
              beforeTrim.startsWith("#") ||
              /[=:(,\[\{]\s*(?:[rRbBuUfF]{1,2})?$/.test(before) ||
              /\b(?:return|yield|raise|assert)\s+(?:[rRbBuUfF]{1,2})?$/.test(before);
            if (!looksLikeOpening && /^\s*(?:[,)\]}]|#.*)?$/.test(after)) {
              const leadWs = before.slice(0, before.length - beforeTrim.length);
              return `${escHtml(leadWs)}<span class="tok-string">${escHtml(beforeTrim + tq)}</span>${tokenizeSeg(after)}`;
            }
          }
        }
      }
      return tokenizeSeg(s);
    }

    function formatInlineMd(raw) {
      const codeSlots = [];
      let out = escHtml(raw).replace(/`([^`]+)`/g, (_, c) => {
        codeSlots.push(`<code>${c}</code>`);
        return `\x00C${codeSlots.length - 1}\x00`;
      });
      out = out
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
        .replace(/\[([^\]]+)\]\(((?:[^()\s]+|\([^()\s]*\))+)\)/g, '<span style="color:var(--accent);text-decoration:underline;text-underline-offset:2px">$1</span>');
      return out.replace(/\x00C(\d+)\x00/g, (_, idx) => codeSlots[Number(idx)] || "");
    }

    function renderFrontmatterHtml(fmLines, endLn) {
      const important = ["status", "verdict", "outcome", "date", "type", "bead", "issue", "regime", "target", "delta", "effect", "author"];
      const kv = [];
      for (const ln of fmLines) {
        const m = ln.match(/^([A-Za-z0-9_-]+):\s*(.+)$/);
        if (!m) continue;
        const k = m[1].trim();
        const kl = k.toLowerCase();
        const v = m[2].trim().replace(/^['"]|['"]$/g, "");
        if (v && important.includes(kl)) kv.push({ k, kl, v });
      }
      const clsFor = (kl, v) => {
        const vl = v.toLowerCase();
        if (kl === "status" || kl === "verdict" || kl === "outcome") {
          if (/kept|pass|active|proved|complete|done|accept/.test(vl)) return " is-ok";
          if (/reject|fail|block|regress|sorry|error/.test(vl)) return " is-danger";
          if (/draft|pending|inconclusive|partial|warn/.test(vl)) return " is-warn";
          return " is-accent";
        }
        if (kl === "bead" || kl === "issue") return " is-accent";
        return "";
      };
      const strip = kv.length
        ? `<div class="md-meta-strip">${kv.map((x) => `<span class="md-meta-item"><span class="md-meta-key">${escHtml(x.k)}</span><span class="md-meta-val${clsFor(x.kl, x.v)}">${escHtml(x.v)}</span></span>`).join("")}</div>`
        : "";
      return `<details class="md-fm" data-ln-start="1" data-ln-end="${endLn}">${strip}<summary>Full YAML Frontmatter (${fmLines.length} lines)</summary><pre>${escHtml(fmLines.join("\n"))}</pre></details>`;
    }

    function renderFullMarkdownHtml(rawText, f) {
      const blockItems = [];
      const pushBlock = (l0, l1, html) => blockItems.push({ l0, l1: Math.max(l0, l1), html });
      const headings = [];
      let totalLines = Math.max(1, f.loc || 1);
      if (typeof rawText === "string" && rawText.length > 0) {
        const lines = rawText.replace(/\r\n/g, "\n").split("\n");
        totalLines = Math.max(1, lines.length);
        let idx = 0;

        if (lines[0] && lines[0].trim() === "---") {
          let fmEnd = -1;
          for (let j = 1; j < Math.min(lines.length, 80); j++) {
            if (lines[j].trim() === "---") { fmEnd = j; break; }
          }
          if (fmEnd > 0) {
            pushBlock(1, fmEnd + 1, renderFrontmatterHtml(lines.slice(1, fmEnd), fmEnd + 1));
            idx = fmEnd + 1;
          }
        }

        let inCode = false;
        let codeLang = "";
        let codeStartLn = 1;
        let codeBuf = [];
        let paraStartLn = 1;
        let paraBuf = [];
        let listType = null;
        let listStartLn = 1;
        let listItems = [];
        let quoteStartLn = 1;
        let quoteBuf = [];
        let tableStartLn = 1;
        let tableBuf = [];

        const flushPara = (endLn) => {
          if (paraBuf.length) {
            pushBlock(paraStartLn, endLn, `<p data-ln-start="${paraStartLn}" data-ln-end="${endLn}">${formatInlineMd(paraBuf.join(" "))}</p>`);
            paraBuf = [];
          }
        };
        const flushList = (endLn) => {
          if (listType && listItems.length) {
            pushBlock(listStartLn, endLn, `<${listType} data-ln-start="${listStartLn}" data-ln-end="${endLn}">${listItems.join("")}</${listType}>`);
            listType = null;
            listItems = [];
          }
        };
        const flushQuote = (endLn) => {
          if (quoteBuf.length) {
            pushBlock(quoteStartLn, endLn, `<blockquote data-ln-start="${quoteStartLn}" data-ln-end="${endLn}"><p>${formatInlineMd(quoteBuf.join(" "))}</p></blockquote>`);
            quoteBuf = [];
          }
        };
        const flushTable = (endLn) => {
          if (!tableBuf.length) return;
          const parseRow = (r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
          const rows = tableBuf.map(parseRow);
          let hasSep = rows.length >= 2 && rows[1].every((c) => /^:?-{2,}:?$/.test(c));
          const tParts = [`<table data-ln-start="${tableStartLn}" data-ln-end="${endLn}">`];
          if (hasSep) {
            tParts.push("<thead><tr>" + rows[0].map((c) => `<th>${formatInlineMd(c)}</th>`).join("") + "</tr></thead>");
            tParts.push("<tbody>");
            for (let r = 2; r < rows.length; r++) {
              tParts.push("<tr>" + rows[r].map((c) => `<td>${formatInlineMd(c)}</td>`).join("") + "</tr>");
            }
            tParts.push("</tbody>");
          } else {
            tParts.push("<tbody>");
            for (const row of rows) {
              tParts.push("<tr>" + row.map((c) => `<td>${formatInlineMd(c)}</td>`).join("") + "</tr>");
            }
            tParts.push("</tbody>");
          }
          tParts.push("</table>");
          pushBlock(tableStartLn, endLn, tParts.join(""));
          tableBuf = [];
        };
        const flushAll = (endLn) => { flushPara(endLn); flushList(endLn); flushQuote(endLn); flushTable(endLn); };

        for (; idx < lines.length; idx++) {
          const raw = lines[idx];
          const ln = idx + 1;
          const t = raw.trim();

          if (t.startsWith("```") || t.startsWith("~~~")) {
            flushAll(Math.max(1, ln - 1));
            if (!inCode) {
              inCode = true;
              codeStartLn = ln;
              codeLang = t.slice(3).trim().toLowerCase();
              codeBuf = [];
            } else {
              inCode = false;
              const hi = codeBuf.map((cl) => highlightCodeLine(cl, codeLang || "rust")).join("\n");
              pushBlock(codeStartLn, ln, `<pre data-ln-start="${codeStartLn}" data-ln-end="${ln}"><code>${hi}</code></pre>`);
            }
            continue;
          }
          if (inCode) { codeBuf.push(raw); continue; }
          if (t.startsWith("<!--") && t.endsWith("-->")) continue;

          if (!t) { flushAll(Math.max(1, ln - 1)); continue; }
          if (/^([-*_]){3,}$/.test(t)) { flushAll(Math.max(1, ln - 1)); pushBlock(ln, ln, `<hr data-ln-start="${ln}" data-ln-end="${ln}" />`); continue; }

          const hm = t.match(/^(#{1,4})\s+(.+)$/);
          if (hm) {
            flushAll(Math.max(1, ln - 1));
            const lvl = hm[1].length;
            const titleTxt = hm[2].trim();
            const secId = `sec-L${ln}`;
            headings.push({ lvl, ln, id: secId, text: titleTxt.replace(/`|\*\*/g, "") });
            pushBlock(ln, ln, `<h${lvl} id="${secId}" data-ln-start="${ln}" data-ln-end="${ln}">${formatInlineMd(titleTxt)}<span class="md-ln-tag">L${ln}</span></h${lvl}>`);
            continue;
          }

          if (t.startsWith("|") && t.includes("|", 1)) {
            flushPara(Math.max(1, ln - 1)); flushList(Math.max(1, ln - 1)); flushQuote(Math.max(1, ln - 1));
            if (!tableBuf.length) tableStartLn = ln;
            tableBuf.push(t);
            continue;
          }
          flushTable(Math.max(1, ln - 1));

          if (t.startsWith(">")) {
            flushPara(Math.max(1, ln - 1)); flushList(Math.max(1, ln - 1));
            if (!quoteBuf.length) quoteStartLn = ln;
            quoteBuf.push(t.replace(/^>\s?/, ""));
            continue;
          }
          flushQuote(Math.max(1, ln - 1));

          const ulm = t.match(/^[-*+]\s+(.+)$/);
          if (ulm) {
            flushPara(Math.max(1, ln - 1));
            if (listType !== "ul") { flushList(Math.max(1, ln - 1)); listType = "ul"; listStartLn = ln; }
            listItems.push(`<li>${formatInlineMd(ulm[1])}</li>`);
            continue;
          }
          const olm = t.match(/^\d+\.\s+(.+)$/);
          if (olm) {
            flushPara(Math.max(1, ln - 1));
            if (listType !== "ol") { flushList(Math.max(1, ln - 1)); listType = "ol"; listStartLn = ln; }
            listItems.push(`<li>${formatInlineMd(olm[1])}</li>`);
            continue;
          }
          flushList(Math.max(1, ln - 1));
          if (!paraBuf.length) paraStartLn = ln;
          paraBuf.push(t);
        }
        flushAll(lines.length);
        if (inCode && codeBuf.length) {
          pushBlock(codeStartLn, lines.length, `<pre data-ln-start="${codeStartLn}" data-ln-end="${lines.length}"><code>${escHtml(codeBuf.join("\n"))}</code></pre>`);
        }
      } else if (f.doc && f.doc.length > 0) {
        for (const [bType, l0, l1, txt] of f.doc) {
          const secId = `sec-L${l0}`;
          if (bType <= 2) headings.push({ lvl: bType + 1, ln: l0, id: secId, text: txt || f.n });
          if (bType === 0) pushBlock(l0, l1, `<h1 id="${secId}" data-ln-start="${l0}" data-ln-end="${l1}">${escHtml(txt || f.n)}<span class="md-ln-tag">L${l0}</span></h1>`);
          else if (bType === 1) pushBlock(l0, l1, `<h2 id="${secId}" data-ln-start="${l0}" data-ln-end="${l1}">${escHtml(txt || "Section")}<span class="md-ln-tag">L${l0}</span></h2>`);
          else if (bType === 2) pushBlock(l0, l1, `<h3 id="${secId}" data-ln-start="${l0}" data-ln-end="${l1}">${escHtml(txt || "Subsection")}<span class="md-ln-tag">L${l0}</span></h3>`);
          else if (bType === 4) pushBlock(l0, l1, `<pre data-ln-start="${l0}" data-ln-end="${l1}">// Code fence (lines ${l0}–${l1}${txt ? ` · ${escHtml(txt)}` : ""})</pre>`);
          else if (bType === 5) pushBlock(l0, l1, `<p data-ln-start="${l0}" data-ln-end="${l1}"><em>Structured Markdown table (lines ${l0}–${l1})</em></p>`);
          else pushBlock(l0, l1, `<p data-ln-start="${l0}" data-ln-end="${l1}" style="color:var(--text-muted)">${escHtml(txt || `Prose / list block · lines ${l0}–${l1}`)}</p>`);
        }
      } else {
        pushBlock(1, 1, `<h1 data-ln-start="1" data-ln-end="1">${escHtml(f.n)}</h1>`);
        pushBlock(1, totalLines, `<p data-ln-start="1" data-ln-end="${totalLines}">Document file (${f.loc.toLocaleString()} lines) at <code>${escHtml(f.p)}</code>.</p>`);
      }

      // L4 DomReader bound: group large Markdown documents into ~128-line content-visibility: auto
      // DomSections with contain-intrinsic-size so first paint stays fast while preserving ⌘F/copy/print.
      const secTarget = (VZ && VZ.MARKDOWN_SECTION_LINES) || 128;
      const parts = ['<article class="md-reader">'];
      if (totalLines > 200 && blockItems.length > 8) {
        let secStart = 0;
        for (let i = 0; i < blockItems.length; i++) {
          const span = blockItems[i].l1 - blockItems[secStart].l0 + 1;
          const isLast = i === blockItems.length - 1;
          const nextIsHdr = !isLast && /^<h[12]\b/.test(blockItems[i + 1].html);
          if (isLast || span >= secTarget || (span >= secTarget * 0.6 && nextIsHdr)) {
            const l0 = blockItems[secStart].l0;
            const l1 = blockItems[i].l1;
            const estPx = Math.max(80, Math.round((l1 - l0 + 1) * 19));
            parts.push(`<section class="md-dom-section" data-sec-start="${l0}" data-sec-end="${l1}" style="contain-intrinsic-size:auto ${estPx}px">`);
            for (let j = secStart; j <= i; j++) parts.push(blockItems[j].html);
            parts.push("</section>");
            secStart = i + 1;
          }
        }
      } else {
        for (let i = 0; i < blockItems.length; i++) parts.push(blockItems[i].html);
      }
      parts.push("</article>");
      return { html: parts.join(""), headings, totalLines };
    }

    function mountFullCodeViewer(rawText, f, ds, forceHighlight) {
      let normalized = null;
      let lines;
      if (typeof rawText === "string") {
        normalized = rawText.indexOf("\r") >= 0 ? rawText.replace(/\r\n/g, "\n") : rawText;
        lines = normalized.split("\n");
      } else {
        lines = [];
        if (f.syms && f.syms.length > 0) {
          lines.push(`// Extracted symbol outline for ${f.p} (${f.loc} LOC, ${f.sc} ${ds.isDag ? "decls" : "symbols"})`);
          for (const [code, l0, l1, name] of f.syms) {
            const kw = ds.isDag
              ? ["structure", "instance", "lemma", "theorem", "sorry", "axiom"][code] || "def"
              : ["struct", "impl", "fn", "const", "fn"][code] || "fn";
            lines.push(`${kw} ${name || "item"}  // lines ${l0}–${l1}`);
          }
        } else if (f.dat && f.dat.k && f.dat.k.length > 0) {
          lines.push(`# Structured ${f.dat.t || f.ft} schema (${f.dat.r || f.loc} rows/lines)`);
          f.dat.k.forEach((k) => lines.push(`"${k}": ...`));
        } else {
          lines.push(`// ${f.p} — ${f.loc.toLocaleString()} lines (${f.ft || f.cat})`);
        }
        normalized = lines.join("\n");
      }

      const hiLimit = Math.max(ATLAS_HIGHLIGHT_MAX_BYTES, (VZ && Number(VZ.SYNTAX_HIGHLIGHT_MAX_BYTES)) || 0);
      const chunkMax = (VZ && VZ.TEXT_NODE_MAX_LENGTH) || 65536;
      const isOversizedLine = hasOversizedSourceLine(normalized, ATLAS_MAX_LINE_CHARS);

      // L4 DomReader bound: files past 2 MiB (or minified lines > 8 KiB) degrade cleanly to a single-gutter
      // natural-line <pre> surface populated with WebKit-safe <=65,536-char TextChunks (zero <span> explosion,
      // zero quadratic CSS wrapping, and ALL lines immediately searchable via ⌘F!).
      if ((normalized.length > hiLimit || isOversizedLine) && !forceHighlight) {
        const kb = Math.round(normalized.length / 1024);
        const capReason = isOversizedLine
          ? `minified line &gt; ${Math.round(ATLAS_MAX_LINE_CHARS / 1024)} KiB`
          : `${kb.toLocaleString()} KiB &gt; ${Math.round(hiLimit / (1024 * 1024))} MiB syntax cap`;
        readerMain.innerHTML =
          `<div class="src-notice-bar">` +
          `<span><strong>VizDoc L4 Bounded Plain Surface</strong> · ${lines.length.toLocaleString()} lines (${capReason}) · WebKit-bounded 64 KiB text nodes · Full file searchable with ⌘F</span>` +
          `<button type="button" class="btn" id="src-force-hi-btn">Highlight 500-line chunks</button>` +
          `</div>` +
          `<div class="src-plain-shell"><pre class="src-plain-gutter" id="reader-plain-gutter"></pre><pre class="src-plain-code" id="reader-plain-code"></pre></div>`;

        const gutterEl = document.getElementById("reader-plain-gutter");
        const codeEl = document.getElementById("reader-plain-code");
        const numArr = new Array(lines.length);
        for (let i = 0; i < lines.length; i++) numArr[i] = String(i + 1);
        const gutterChunks = VZ ? VZ.splitTextChunks(numArr.join("\n"), chunkMax) : [numArr.join("\n")];
        const codeChunks = VZ ? VZ.splitTextChunks(normalized, chunkMax) : [normalized];
        for (const ch of gutterChunks) gutterEl.appendChild(document.createTextNode(ch));
        for (const ch of codeChunks) codeEl.appendChild(document.createTextNode(ch));

        const forceBtn = document.getElementById("src-force-hi-btn");
        if (forceBtn) {
          forceBtn.addEventListener("click", () => mountFullCodeViewer(rawText, f, ds, true));
        }

        activeCodePager = {
          mode: "plain",
          totalLines: lines.length,
          textNodeCount: codeChunks.length,
          codeEl,
          appendNext: () => {},
          ensureLine: () => {},
          hasMore: () => false,
          scrollToLine: (ln) => {
            const lh = Math.max(12, codeEl.scrollHeight / Math.max(1, lines.length));
            const top = relTopInReader(codeEl) + Math.max(0, ln - 1) * lh;
            readerMain.scrollTop = Math.max(0, top - readerMain.clientHeight * 0.25);
          },
        };
        syncMinimapViewport();
        return;
      }

      const CHUNK = 500;
      let renderedCount = 0;
      const ftLow = String(f.ft || "").trim().toLowerCase();
      const pyLexState = (ftLow === "python" || ftLow === "py" || ftLow === "pyi" || ftLow === "python3") ? { tripleQuote: null } : null;

      readerMain.innerHTML = `<div class="src-table-wrap"><table class="src-table"><tbody id="reader-src-tbody"></tbody></table></div><div class="src-more-bar" id="reader-src-more" style="display:none"><span id="reader-src-status"></span><button type="button" class="btn" id="reader-src-loadall">Load all ${lines.length.toLocaleString()} lines</button></div>`;
      const tbody = document.getElementById("reader-src-tbody");
      const moreBar = document.getElementById("reader-src-more");
      const statusEl = document.getElementById("reader-src-status");
      const loadAllBtn = document.getElementById("reader-src-loadall");

      function appendUntil(targetCount) {
        const end = Math.min(lines.length, targetCount);
        if (end <= renderedCount) return;
        const rowsHtml = [];
        for (let i = renderedCount; i < end; i++) {
          const ln = i + 1;
          const text = lines[i];
          const isSorry = ds.isDag && /\bsorry\b/.test(text);
          rowsHtml.push(`<tr id="L${ln}"${isSorry ? ' class="src-row-sorry"' : ""}><td class="src-ln">${ln}</td><td class="src-code">${highlightCodeLine(text, f.ft, pyLexState)}</td></tr>`);
        }
        tbody.insertAdjacentHTML("beforeend", rowsHtml.join(""));
        renderedCount = end;
        if (renderedCount < lines.length) {
          moreBar.style.display = "flex";
          statusEl.textContent = `Showing lines 1–${renderedCount.toLocaleString()} of ${lines.length.toLocaleString()} (scroll for more)`;
        } else {
          moreBar.style.display = "none";
        }
        syncMinimapViewport();
      }

      appendUntil(CHUNK);
      if (loadAllBtn) {
        loadAllBtn.addEventListener("click", () => appendUntil(lines.length));
      }

      activeCodePager = {
        mode: "table",
        totalLines: lines.length,
        appendNext: () => appendUntil(renderedCount + CHUNK),
        ensureLine: (ln) => appendUntil(Math.min(lines.length, Math.max(renderedCount, ln + 80))),
        hasMore: () => renderedCount < lines.length,
        scrollToLine: (ln) => {
          appendUntil(Math.min(lines.length, Math.max(renderedCount, ln + 80)));
          const rowEl = document.getElementById(`L${ln}`);
          if (rowEl) {
            readerMain.scrollTop = Math.max(0, relTopInReader(rowEl) - readerMain.clientHeight * 0.25);
          }
        },
      };
    }

    function relTopInReader(el) {
      if (!el || !readerMain) return 0;
      return el.getBoundingClientRect().top - readerMain.getBoundingClientRect().top + readerMain.scrollTop;
    }

    // ── Line-Accurate Bidirectional LineWindow Sync (L2 FitStrip & L3 TileRibbon <-> L4 DomReader) ─
    function computeVisibleLineSpan() {
      const total = Math.max(1, (minimapGeom && minimapGeom.totalLines) || (activeCodePager && activeCodePager.totalLines) || (readerActiveFile && readerActiveFile.loc) || 1);
      const scrollTop = readerMain.scrollTop;
      const viewH = Math.max(1, readerMain.clientHeight);
      const scrollBot = scrollTop + viewH;

      // 1a. Bounded plain <pre> surface (>2 MiB or oversized minified line): exact constant-span line height ratio
      if (activeCodePager && activeCodePager.mode === "plain" && activeCodePager.codeEl) {
        const codeEl = activeCodePager.codeEl;
        const avgRowH = Math.max(12, codeEl.scrollHeight / Math.max(1, total));
        const topOff = relTopInReader(codeEl);
        const visibleLines = Math.min(total, Math.max(1, viewH / avgRowH));
        const maxTopLn = Math.max(1, total - visibleLines + 1);
        const rawTopLn = 1 + Math.max(0, scrollTop - topOff) / avgRowH;
        const topLn = Math.max(1, Math.min(maxTopLn, rawTopLn));
        const botLn = topLn + visibleLines;
        return { topLn, botLn, total };
      }

      // 1b. Highlighted row-table code surface: measure rendered row height against FULL totalLines
      if (activeCodePager) {
        const tbody = document.getElementById("reader-src-tbody");
        const nRendered = tbody ? tbody.children.length : 0;
        if (tbody && nRendered > 0) {
          const avgRowH = Math.max(12, Math.min(48, tbody.offsetHeight / nRendered));
          const tableTop = relTopInReader(tbody);
          const visibleLines = Math.min(total, Math.max(1, viewH / avgRowH));
          const maxTopLn = Math.max(1, total - visibleLines + 1);
          const rawTopLn = 1 + Math.max(0, scrollTop - tableTop) / avgRowH;
          const topLn = Math.max(1, Math.min(maxTopLn, rawTopLn));
          const botLn = topLn + visibleLines;
          return { topLn, botLn, total };
        }
      }

      // 2. Markdown viewer: two-level lookup (DomSection first so content-visibility: auto skipped children
      // never break monotonicity, then pixel-exact leaf [data-ln-start] blocks inside the onscreen section!)
      if (readerDocSections.length > 0 || readerDocBlocks.length > 0) {
        const mainRectTop = readerMain.getBoundingClientRect().top;
        const lineAtY = (targetScrollY) => {
          const relY = targetScrollY - scrollTop;
          let searchBlocks = readerDocBlocks;
          if (readerDocSections.length > 0) {
            let slo = 0, shi = readerDocSections.length - 1;
            while (slo < shi) {
              const smid = (slo + shi) >> 1;
              const sRect = readerDocSections[smid].el.getBoundingClientRect();
              if (sRect.bottom - mainRectTop < relY) slo = smid + 1;
              else shi = smid;
            }
            const sec = readerDocSections[slo];
            const firstBlk = sec.blocks[0];
            const laidOut = firstBlk && firstBlk.el.getBoundingClientRect().height > 0;
            if (laidOut) {
              searchBlocks = sec.blocks;
            } else {
              const sr = sec.el.getBoundingClientRect();
              const frac = Math.max(0, Math.min(1, (relY - (sr.top - mainRectTop)) / Math.max(1, sr.height)));
              return sec.l0 + frac * Math.max(0, sec.l1 - sec.l0);
            }
          }
          let lo = 0, hi = searchBlocks.length - 1;
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            const bRect = searchBlocks[mid].el.getBoundingClientRect();
            const bBot = bRect.bottom - mainRectTop;
            if (bBot < relY) lo = mid + 1;
            else hi = mid;
          }
          const blk = searchBlocks[lo];
          const r = blk.el.getBoundingClientRect();
          const bTop = r.top - mainRectTop;
          const bH = Math.max(1, r.height);
          const frac = Math.max(0, Math.min(1, (relY - bTop) / bH));
          return blk.l0 + frac * Math.max(0, blk.l1 - blk.l0);
        };
        const topLn = Math.max(1, Math.min(total, lineAtY(scrollTop)));
        const botLn = Math.max(topLn + 1, Math.min(total, lineAtY(scrollBot)));
        return { topLn, botLn, total };
      }

      const sh = Math.max(1, readerMain.scrollHeight);
      const avgRowH = Math.max(1, sh / Math.max(1, total));
      const visibleLines = Math.min(total, Math.max(1, viewH / avgRowH));
      const maxTopLn = Math.max(1, total - visibleLines + 1);
      const topLn = Math.max(1, Math.min(maxTopLn, 1 + Math.max(0, scrollTop) / avgRowH));
      const botLn = topLn + visibleLines;
      return { topLn, botLn, total };
    }

    function scrollReaderToLine(targetLn) {
      const total = Math.max(1, (minimapGeom && minimapGeom.totalLines) || (activeCodePager && activeCodePager.totalLines) || 1);
      const ln = Math.max(1, Math.min(total, Math.round(targetLn || 1)));
      if (activeCodePager && typeof activeCodePager.scrollToLine === "function") {
        activeCodePager.scrollToLine(ln);
      } else if (readerDocSections.length > 0) {
        let sec = readerDocSections[0];
        for (let i = 0; i < readerDocSections.length; i++) {
          sec = readerDocSections[i];
          if (sec.l1 >= ln) break;
        }
        const sSpan = Math.max(1, sec.l1 - sec.l0);
        const intra = Math.max(0, Math.min(1, (ln - sec.l0) / sSpan));
        readerMain.scrollTop = Math.max(0, relTopInReader(sec.el) + intra * sec.el.offsetHeight - readerMain.clientHeight * 0.18);
      } else if (readerDocBlocks.length > 0) {
        let best = readerDocBlocks[0];
        for (let i = 0; i < readerDocBlocks.length; i++) {
          best = readerDocBlocks[i];
          if (best.l1 >= ln) break;
        }
        const bSpan = Math.max(1, best.l1 - best.l0);
        const intra = Math.max(0, Math.min(1, (ln - best.l0) / bSpan));
        readerMain.scrollTop = Math.max(0, relTopInReader(best.el) + intra * best.el.offsetHeight - readerMain.clientHeight * 0.18);
      } else {
        const frac = (ln - 1) / Math.max(1, total - 1);
        const maxScroll = Math.max(0, readerMain.scrollHeight - readerMain.clientHeight);
        readerMain.scrollTop = frac * maxScroll;
      }
      syncMinimapViewport();
    }

    function syncMinimapViewport() {
      if (!readerOpen) return;
      const { topLn, botLn, total } = computeVisibleLineSpan();

      if (tileRibbon && (railMode === "ribbon" || hasUnifiedTileRibbon())) {
        tileRibbon.setLineWindow({ topLine: topLn, bottomLine: botLn, totalLines: total });
        return;
      }

      if (!readerMinimapWrap || !readerMinimapVp) return;
      const mh = readerMinimapWrap.clientHeight || 300;
      const cTop = minimapGeom ? minimapGeom.contentTop : 18;
      const cBot = minimapGeom ? minimapGeom.contentBottom : mh - 15;
      const cH = Math.max(20, cBot - cTop);

      const fTop = Math.max(0, Math.min(1, (topLn - 1) / Math.max(1, total)));
      const rawH = (Math.max(1, botLn - topLn) / Math.max(1, total)) * cH;
      const vpH = Math.max(12, Math.min(cH, rawH));
      const maxTop = Math.max(cTop, cBot - vpH);
      const vpTop = Math.max(cTop, Math.min(maxTop, cTop + fTop * cH));

      readerMinimapVp.style.height = `${Math.round(vpH)}px`;
      readerMinimapVp.style.top = `${Math.round(vpTop)}px`;
    }

    function fileFitsAtZoom(dl, z) {
      if (!dl || !(Number(dl.totalBaseH) > 0)) return false;
      const hostH = Math.max(240, (readerRibbonHost && readerRibbonHost.clientHeight) || 560);
      return dl.totalBaseH * z <= hostH;
    }

    function syncRibbonZoomUI(z) {
      const pct = Math.round((z || ribbonZoom) * 100);
      if (ribbonZSlider && Number(ribbonZSlider.value) !== pct) ribbonZSlider.value = String(pct);
      if (ribbonZPct) ribbonZPct.textContent = railMode === "fit" ? "Fit" : `${pct}%`;
      if (railModeFitBtn) {
        const isFit = railMode === "fit";
        railModeFitBtn.classList.toggle("is-active", isFit);
        railModeFitBtn.setAttribute("aria-pressed", String(isFit));
      }
    }

    function getDisplayListForFile(f, ds, rawText) {
      const reg = global.AtlasViews && global.AtlasViews._vizRegistry;
      if (!VZ || !reg || !f) return null;
      const kind = f.cat === "doc" || (f.doc && f.doc.length > 0) ? "doc" : f.cat === "data" || f.dat ? "data" : "code";
      const dsId = (ds && (ds.id || ds.name)) || "ds";
      return reg.getDisplayList(
        {
          id: `${dsId}:${f.i}:${f.p || f.n}`,
          name: f.n,
          path: f.p,
          kind,
          cat: f.cat,
          ft: f.ft,
          loc: f.loc,
          bytes: f.b,
          doc: f.doc,
          syms: f.syms,
          dat: f.dat,
          lead: f.lead,
          isDag: !!(ds && ds.isDag),
        },
        typeof rawText === "string" ? rawText : getCachedFullFileText(f)
      );
    }

    function renderReaderMinimap(f, ds, rawText, renderOpts) {
      if (!f) return;
      const pal = getPalette();
      const txt = typeof rawText === "string" ? rawText : getCachedFullFileText(f);

      if (VZ && VZ.mountTileRibbon && readerRibbonHost) {
        const dl = getDisplayListForFile(f, ds, txt);
        if (dl) {
          activeDisplayList = dl;
          if (renderOpts && renderOpts.autoFit) {
            ribbonZoom = DEFAULT_RIBBON_ZOOM;
            railMode = fileFitsAtZoom(dl, DEFAULT_RIBBON_ZOOM) ? "fit" : "ribbon";
          }
          minimapGeom = { contentTop: 0, contentBottom: readerRibbonHost.clientHeight || 600, totalLines: dl.totalLines };
          const famEntry = ds && ds.ftPalette && ds.ftPalette[f.fam];
          const accent = famEntry ? (isDark ? famEntry.dark : famEntry.light) : pal.accent;
          const ftTag = String(f.ft || f.fam || f.cat || "code").slice(0, 4).toUpperCase();
          const symCount = Number(f.sc || (Array.isArray(f.syms) ? f.syms.length : 0)) || 0;
          if (!tileRibbon) {
            tileRibbon = VZ.mountTileRibbon(readerRibbonHost, {
              registry: global.AtlasViews._vizRegistry,
              theme: pal,
              lodPolicy: activeLodPolicy,
              accentColor: accent,
              initialZoom: ribbonZoom,
              initialFitMode: railMode === "fit",
              onJumpLine: (ln) => scrollReaderToLine(ln),
              onZoomChange: (nextZ) => {
                if (Number.isFinite(nextZ) && nextZ > 0) ribbonZoom = nextZ;
                syncRibbonZoomUI(ribbonZoom);
                refreshVizDocTelemetry();
              },
              onFitModeChange: (isFit) => {
                railMode = isFit ? "fit" : "ribbon";
                syncRibbonZoomUI(ribbonZoom);
                refreshVizDocTelemetry();
              },
            });
          }
          if (hasUnifiedTileRibbon() || railMode === "ribbon") {
            if (readerBody) readerBody.classList.add("is-ribbon");
            if (readerRibbonHost) readerRibbonHost.style.display = "block";
            if (readerMinimapWrap) readerMinimapWrap.style.display = "none";
            if (railZoomBar) railZoomBar.style.display = "flex";
            tileRibbon.setDoc(dl, { theme: pal, lodPolicy: activeLodPolicy, accentColor: accent, ftTag, symCount });
            if (hasUnifiedTileRibbon()) {
              tileRibbon.setFitMode(railMode === "fit");
              if (railMode !== "fit") tileRibbon.setZoom(ribbonZoom);
            }
            tileRibbon.resize();
            if (typeof tileRibbon.getZoom === "function") {
              const actualZ = tileRibbon.getZoom();
              if (Number.isFinite(actualZ) && actualZ > 0) ribbonZoom = actualZ;
            }
            syncRibbonZoomUI(ribbonZoom);
            syncMinimapViewport();
            refreshVizDocTelemetry();
            return;
          }
        }
      }

      if (!readerMinimapCanvas || !readerMinimapWrap || !global.AtlasViews.drawLongThumbnail) return;
      if (readerRibbonHost) readerRibbonHost.style.display = "none";
      if (readerMinimapWrap) readerMinimapWrap.style.display = "block";
      const h = Math.max(240, readerMinimapWrap.clientHeight || 620);
      minimapGeom = global.AtlasViews.drawLongThumbnail(readerMinimapCanvas, f, ds, pal, {
        width: 166,
        height: h,
        rawText: txt,
        lod: lodMode,
        lodPolicy: activeLodPolicy,
        isMinimap: true,
      });
      syncRibbonZoomUI(ribbonZoom);
      syncMinimapViewport();
      refreshVizDocTelemetry();
    }

    function setRailMode(nextMode) {
      railMode = nextMode === "fit" ? "fit" : "ribbon";
      const isFit = railMode === "fit";
      if (hasUnifiedTileRibbon()) {
        if (readerBody) readerBody.classList.add("is-ribbon");
        if (railZoomBar) railZoomBar.style.display = "flex";
        if (readerMinimapWrap) readerMinimapWrap.style.display = "none";
        if (readerRibbonHost) readerRibbonHost.style.display = "block";
        tileRibbon.setFitMode(isFit);
        if (!isFit) {
          tileRibbon.setZoom(ribbonZoom);
          tileRibbon.resize();
        }
        syncRibbonZoomUI(ribbonZoom);
        syncMinimapViewport();
        refreshVizDocTelemetry();
        return;
      }
      const isRib = !isFit;
      if (readerBody) readerBody.classList.toggle("is-ribbon", isRib);
      if (railZoomBar) railZoomBar.style.display = isRib ? "flex" : "none";
      if (readerMinimapWrap) readerMinimapWrap.style.display = isRib ? "none" : "block";
      if (readerRibbonHost) readerRibbonHost.style.display = isRib ? "block" : "none";
      syncRibbonZoomUI(ribbonZoom);

      if (readerOpen && readerActiveFile) {
        requestAnimationFrame(() => {
          renderReaderMinimap(readerActiveFile, DATASETS[activeDsKey], readerActiveRawText);
          if (isRib && tileRibbon) tileRibbon.resize();
        });
      }
    }

    if (railModeFitBtn) {
      railModeFitBtn.addEventListener("click", () => setRailMode(railMode === "fit" ? "ribbon" : "fit"));
    }
    if (ribbonZSlider) {
      ribbonZSlider.addEventListener("input", () => {
        const nextZ = Math.max(0.15, Math.min(0.85, Number(ribbonZSlider.value) / 100));
        ribbonZoom = nextZ;
        if (railMode === "fit") setRailMode("ribbon");
        else {
          syncRibbonZoomUI(nextZ);
          if (tileRibbon) {
            tileRibbon.setZoom(nextZ);
            refreshVizDocTelemetry();
          }
        }
      });
    }
    if (ribbonZOutBtn) {
      ribbonZOutBtn.addEventListener("click", () => {
        if (railMode === "fit") return;
        ribbonZoom = Math.max(0.15, ribbonZoom / 1.2);
        syncRibbonZoomUI(ribbonZoom);
        if (tileRibbon) { tileRibbon.setZoom(ribbonZoom); refreshVizDocTelemetry(); }
      });
    }
    if (ribbonZInBtn) {
      ribbonZInBtn.addEventListener("click", () => {
        if (railMode === "fit") {
          ribbonZoom = fileFitsAtZoom(activeDisplayList, DEFAULT_RIBBON_ZOOM)
            ? Math.min(0.85, Math.max(DEFAULT_RIBBON_ZOOM, ribbonZoom) * 1.25)
            : Math.max(DEFAULT_RIBBON_ZOOM, ribbonZoom);
          setRailMode("ribbon");
          return;
        }
        ribbonZoom = Math.min(0.85, ribbonZoom * 1.2);
        syncRibbonZoomUI(ribbonZoom);
        if (tileRibbon) { tileRibbon.setZoom(ribbonZoom); refreshVizDocTelemetry(); }
      });
    }

    let minimapDragging = false;
    function scrubReaderFromMinimap(clientY) {
      if (!readerMinimapWrap) return;
      const r = readerMinimapWrap.getBoundingClientRect();
      const cTop = minimapGeom ? minimapGeom.contentTop : 18;
      const cBot = minimapGeom ? minimapGeom.contentBottom : r.height - 15;
      const cH = Math.max(20, cBot - cTop);
      const frac = Math.max(0, Math.min(1, (clientY - r.top - cTop) / cH));
      const total = Math.max(1, (minimapGeom && minimapGeom.totalLines) || 1);
      const targetLn = Math.max(1, Math.min(total, Math.round(1 + frac * (total - 1))));
      scrollReaderToLine(targetLn);
    }
    if (readerMinimapWrap) {
      readerMinimapWrap.addEventListener("mousedown", (ev) => {
        minimapDragging = true;
        scrubReaderFromMinimap(ev.clientY);
      });
      window.addEventListener("mousemove", (ev) => {
        if (minimapDragging) scrubReaderFromMinimap(ev.clientY);
      });
      window.addEventListener("mouseup", () => { minimapDragging = false; });
    }

    if (readerMain) {
      readerMain.addEventListener("scroll", () => {
        if (
          activeCodePager &&
          activeCodePager.hasMore() &&
          readerMain.scrollTop + readerMain.clientHeight >= readerMain.scrollHeight - 480
        ) {
          activeCodePager.appendNext();
        }
        syncMinimapViewport();
      }, { passive: true });
    }

    let anchorHighlightTimer = null;
    function jumpToReaderAnchor(targetId, lineNum) {
      if (activeCodePager && activeCodePager.mode === "plain" && lineNum > 0) {
        scrollReaderToLine(lineNum);
        return;
      }
      if (activeCodePager && lineNum > 0) activeCodePager.ensureLine(lineNum);
      const el = document.getElementById(targetId);
      if (!el) {
        if (lineNum > 0) scrollReaderToLine(lineNum);
        return;
      }
      el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
      const cls = targetId.startsWith("L") ? "src-row-target" : "md-sec-target";
      readerMain.querySelectorAll(`.${cls}`).forEach((n) => n.classList.remove(cls));
      el.classList.add(cls);
      if (anchorHighlightTimer != null) clearTimeout(anchorHighlightTimer);
      anchorHighlightTimer = setTimeout(() => {
        anchorHighlightTimer = null;
        el.classList.remove(cls);
      }, 1600);
    }

    function runFlipExpand(originRect) {
      if (!readerCard || !originRect || prefersReducedMotion()) {
        if (readerCard) {
          readerCard.classList.remove("is-flipping");
          readerCard.style.transform = "";
          readerCard.style.opacity = "";
        }
        return;
      }
      const dst = readerCard.getBoundingClientRect();
      if (!dst.width || !dst.height) return;
      const sx = Math.max(0.08, originRect.width / dst.width);
      const sy = Math.max(0.08, originRect.height / dst.height);
      const dx = originRect.left - dst.left;
      const dy = originRect.top - dst.top;

      readerCard.classList.remove("is-flipping");
      readerCard.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
      readerCard.style.opacity = "0.55";
      void readerCard.offsetWidth;
      readerCard.classList.add("is-flipping");
      readerCard.style.transform = "translate3d(0, 0, 0) scale(1, 1)";
      readerCard.style.opacity = "1";
    }

    async function openFileReader(fileIdx, originRect) {
      const ds = DATASETS[activeDsKey];
      const f = ds?.files?.[fileIdx];
      if (!f || !readerBg) return;

      const seq = ++readerOpenSeq;
      const wasOpen = readerOpen;
      const thumbOrigin =
        originRect ||
        (!wasOpen && hoverPanel.classList.contains("is-vis") && !hoverThumbCol.classList.contains("is-empty")
          ? hoverThumbCol.getBoundingClientRect()
          : null);
      if (thumbOrigin) readerLastOrigin = thumbOrigin;

      hideHoverNow();
      activeCodePager = null;
      readerDocBlocks = [];
      readerDocSections = [];
      readerActiveFile = f;
      readerActiveRawText = getCachedFullFileText(f);

      const modeKey = isDark ? "dark" : "light";
      const famEntry = ds.ftPalette?.[f.fam];
      const famCol = famEntry ? famEntry[modeKey] : "#6d767e";
      const famLbl = famEntry?.label || f.ft || f.cat;

      readerFamPill.innerHTML = `<span class="dot" style="background:${escHtml(famCol)}"></span><span>${escHtml(famLbl)}</span>`;
      readerFamPill.style.color = famCol;
      readerTitle.textContent = f.n;
      readerPath.textContent = `${f.p}  ·  ${ds.groups[f.g]?.label || f.g}  ·  Stratum L${f.l} (${f.sh})`;
      const kpis = [
        `<span class="reader-kpi"><strong>${f.loc.toLocaleString()}</strong><span>LOC</span></span>`,
        f.sc > 0 ? `<span class="reader-kpi"><strong>${f.sc.toLocaleString()}</strong><span>${ds.isDag ? "Decls" : "Syms"}</span></span>` : "",
        `<span class="reader-kpi"><strong>↓${f.in} ↑${f.out}</strong><span>Direct</span></span>`,
        f.wsi > 0 ? `<span class="reader-kpi"><strong>${f.wsi}f</strong><span>Blast</span></span>` : "",
        f.st === "sorry"
          ? `<span class="reader-kpi is-alert"><strong>★ SORRY</strong></span>`
          : f.cyc
            ? `<span class="reader-kpi is-alert"><strong>↻ SCC</strong></span>`
            : "",
      ].filter(Boolean);
      readerStats.innerHTML = kpis.join("");

      readerMain.innerHTML = `<div style="padding:28px 0;color:var(--text-muted);font-size:13px">Loading full document…</div>`;
      readerMain.scrollTop = 0;

      readerOpen = true;
      readerBg.classList.add("is-open");
      if (!wasOpen) {
        runFlipExpand(thumbOrigin);
      }

      // Lazily decompress full document text (cached immediately after idle warm or first open!)
      const rawText = await loadFullFileText(f, ds);
      if (seq !== readerOpenSeq || !readerOpen) return;
      readerActiveRawText = rawText;

      let mdHeadings = [];
      if (f.cat === "doc") {
        const res = renderFullMarkdownHtml(rawText, f);
        readerMain.innerHTML = res.html;
        mdHeadings = res.headings;
        readerDocSections = Array.from(readerMain.querySelectorAll("section.md-dom-section")).map((el) => ({
          el,
          l0: Number(el.dataset.secStart) || 1,
          l1: Number(el.dataset.secEnd) || Number(el.dataset.secStart) || 1,
          blocks: Array.from(el.querySelectorAll("[data-ln-start]")).map((bel) => ({
            el: bel,
            l0: Number(bel.dataset.lnStart) || 1,
            l1: Number(bel.dataset.lnEnd) || Number(bel.dataset.lnStart) || 1,
          })),
        }));
        readerDocBlocks = Array.from(readerMain.querySelectorAll("[data-ln-start]")).map((el) => ({
          el,
          l0: Number(el.dataset.lnStart) || 1,
          l1: Number(el.dataset.lnEnd) || Number(el.dataset.lnStart) || 1,
        }));
      } else {
        mountFullCodeViewer(rawText, f, ds);
      }
      const contentArchiveError = contentLoader.getLastError();
      if (rawText == null && contentArchiveError) {
        const notice = document.createElement("div");
        notice.className = "src-notice-bar";
        notice.textContent = contentArchiveError;
        readerMain.prepend(notice);
      }
      readerMain.scrollTop = 0;

      // Render left-hand synchronized minimap from the ACTUAL full rawText!
      requestAnimationFrame(() => renderReaderMinimap(f, ds, rawText, { autoFit: true }));

      // Build Right Sidebar: Clickable Outline / TOC + Clickable Inbound/Outbound Dependencies
      const adj = global.AtlasViews._util.buildAdjacency(ds);
      const kCols = (isDark && ds.kindColorsDark) ? ds.kindColorsDark : ds.kindColors;
      const sideBlocks = [];

      if (f.cat === "doc" && mdHeadings.length > 0) {
        const items = mdHeadings
          .map((h) => `<button type="button" class="reader-outline-btn" data-jump-id="${h.id}" data-jump-ln="${h.ln}" style="padding-left:${Math.max(4, (h.lvl - 1) * 10 + 4)}px;font-weight:${h.lvl === 1 ? 700 : 600}"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(h.text)}</span><span style="color:var(--text-muted);font-family:var(--font-mono);font-size:10px;flex-shrink:0">L${h.ln}</span></button>`)
          .join("");
        sideBlocks.push(`<div class="reader-sec-block"><h4 class="reader-sec-hdr">Document Outline (${mdHeadings.length})</h4><div class="reader-outline-list">${items}</div></div>`);
      } else if (f.syms && f.syms.length > 0) {
        const items = f.syms
          .map(([code, l0, _l1, nm]) => {
            const c = kCols?.[code] || famCol;
            return `<button type="button" class="reader-outline-btn is-mono" data-jump-id="L${l0}" data-jump-ln="${l0}"><span style="color:${escHtml(c)};font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(nm || ds.kindLabels?.[code] || "sym")}</span><span style="color:var(--text-muted);flex-shrink:0">L${l0}</span></button>`;
          })
          .join("");
        sideBlocks.push(`<div class="reader-sec-block"><h4 class="reader-sec-hdr">Symbol Outline (${f.sc})</h4><div class="reader-outline-list">${items}</div></div>`);
      } else if (f.dat && f.dat.k && f.dat.k.length > 0) {
        const items = f.dat.k
          .slice(0, 16)
          .map((k) => `<div style="font-family:var(--font-mono);font-size:11px;padding:1px 0;color:var(--text-sec)">• ${escHtml(k)}</div>`)
          .join("");
        sideBlocks.push(`<div class="reader-sec-block"><h4 class="reader-sec-hdr">Schema Keys (${f.dat.n || f.dat.k.length})</h4>${items}</div>`);
      }

      const depSection = (title, edges, isIn) => {
        if (!edges || edges.length === 0) return "";
        const seen = new Set();
        const unique = [];
        for (const e of edges) {
          const oi = isIn ? e.f : e.t;
          if (!seen.has(oi) && ds.files[oi]) {
            seen.add(oi);
            unique.push({ f: ds.files[oi], w: e.w || 1, cyc: !!e.cyc });
          }
        }
        unique.sort((a, b) => (b.cyc ? 1000 : 0) + b.w - ((a.cyc ? 1000 : 0) + a.w));
        const btns = unique
          .slice(0, 16)
          .map(({ f: of, cyc }) => {
            const oEntry = ds.ftPalette?.[of.fam];
            const oCol = oEntry ? oEntry[modeKey] : "#6d767e";
            return `<button type="button" class="reader-dep-btn" data-open-file="${of.i}"><span style="display:inline-flex;align-items:center;gap:5px;min-width:0"><span class="dot" style="background:${escHtml(oCol)}"></span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(of.n)}</span></span><span style="color:${cyc ? "var(--danger)" : "var(--text-muted)"};font-family:var(--font-mono);font-size:10px;flex-shrink:0">${cyc ? "↻ " : ""}${of.loc}L</span></button>`;
          })
          .join("");
        return `<div class="reader-sec-block"><h4 class="reader-sec-hdr">${title} (${unique.length})</h4><div class="reader-dep-list">${btns}</div></div>`;
      };

      const inSec = depSection("Direct Callers (↓ In)", adj.inE[f.i], true);
      const outSec = depSection("Direct Dependencies (↑ Out)", adj.outE[f.i], false);
      if (inSec) sideBlocks.push(inSec);
      if (outSec) sideBlocks.push(outSec);

      if (f.wsi > 0 || f.wso > 0) {
        sideBlocks.push(
          `<div class="reader-sec-block"><h4 class="reader-sec-hdr">Transitive Watershed</h4>` +
            `<div style="font-size:11.5px;color:var(--text-sec);line-height:1.5">Downstream blast radius: <b>${f.wsi}</b> files (${(f.wsl || 0).toLocaleString()} LOC)<br/>Upstream prerequisites: <b>${f.wso || 0}</b> files</div></div>`
        );
      }

      readerSide.innerHTML = sideBlocks.join("") || `<div style="color:var(--text-muted)">Standalone file with no code edges.</div>`;
      readerSide.scrollTop = 0;
    }

    function closeFileReader() {
      if (!readerBg || !readerOpen) return;
      readerOpen = false;
      readerActiveFile = null;
      activeDisplayList = null;
      activeCodePager = null;
      if (tileRibbon) {
        tileRibbon.dispose();
        tileRibbon = null;
      }
      if (readerMinimapCanvas) {
        readerMinimapCanvas.width = 0;
        readerMinimapCanvas.height = 0;
      }
      if (readerCard && readerLastOrigin && !prefersReducedMotion()) {
        const dst = readerCard.getBoundingClientRect();
        if (dst.width && dst.height) {
          const sx = Math.max(0.08, readerLastOrigin.width / dst.width);
          const sy = Math.max(0.08, readerLastOrigin.height / dst.height);
          const dx = readerLastOrigin.left - dst.left;
          const dy = readerLastOrigin.top - dst.top;
          readerCard.classList.add("is-flipping");
          readerCard.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
          readerCard.style.opacity = "0";
        }
      }
      readerBg.classList.remove("is-open");
      setTimeout(() => {
        if (!readerOpen && readerCard) {
          readerCard.classList.remove("is-flipping");
          readerCard.style.transform = "";
          readerCard.style.opacity = "";
        }
      }, 240);
    }

    if (readerCloseBtn) readerCloseBtn.addEventListener("click", closeFileReader);
    if (readerBg) readerBg.addEventListener("click", (ev) => { if (ev.target === readerBg) closeFileReader(); });
    if (readerSide) {
      readerSide.addEventListener("click", (ev) => {
        const depBtn = ev.target.closest("button[data-open-file]");
        if (depBtn) { openFileReader(Number(depBtn.dataset.openFile)); return; }
        const jmpBtn = ev.target.closest("button[data-jump-id]");
        if (jmpBtn) jumpToReaderAnchor(jmpBtn.dataset.jumpId, Number(jmpBtn.dataset.jumpLn || 0));
      });
    }

    // ── Stable Item- & Enclosing-Region-Anchored Peek & Pin Hover Panel ─────
    // INVARIANTS:
    //   1. Zero-Jiggle: Tooltips NEVER derive (x, y) from ev.clientX / ev.clientY.
    //      Every candidate rect is computed strictly from hit.dock, hit.enclosing,
    //      hit.anchor, or viewport edges so micro pointer motion produces 0.00px jiggle.
    //   2. Pointer-Exclusion: ev.clientX / ev.clientY is passed ONLY as a forbidden-
    //      overlap predicate so a tooltip NEVER lands under the mouse pointer.
    // Deliberate 3-level object zoom (NEVER auto-opens a modal on hover!):
    //   1. Hover mark -> anchored Tall Long-Thumbnail (Level 2)
    //   2. Click mark -> pins tooltip in place so pointer can travel freely
    //   3. Click thumbnail (or Expand button) -> FLIP expands into tall full-doc Reader (Level 3)
    const hoverPanel = document.getElementById("hover-panel");
    const hoverThumbCol = document.getElementById("hover-thumb-col");
    const hoverThumbCanvas = document.getElementById("hover-thumb-canvas");
    const hoverThumbCap = document.getElementById("hover-thumb-cap");
    const hoverThumbCta = document.getElementById("hover-thumb-cta");
    const hoverTitle = document.getElementById("ht-title");
    const hoverPath = document.getElementById("ht-path");
    const hoverMeta = document.getElementById("ht-meta");
    const hoverActions = document.getElementById("ht-actions");
    const hoverZoomBtn = document.getElementById("ht-zoom-btn");
    const hoverUnpinBtn = document.getElementById("ht-unpin-btn");

    let lastThumbKey = null;
    let currentHoverFileIdx = null;
    const dockCtrl = Shell.createDockController({
      tooltipDock: global.TooltipDock,
      panelEl: hoverPanel,
      handleEscape: false,
      dwellMs: 55,
      hideDelayMs: 260,
      leaveHideDelayMs: 180,
      onPinChange: (pinned) => {
        if (hoverThumbCta) {
          hoverThumbCta.textContent = pinned ? "Click thumbnail to expand full doc" : "Click thumbnail to read";
        }
      },
      onVisibilityChange: (vis) => {
        if (!vis) {
          currentHoverFileIdx = null;
          lastThumbKey = null;
        }
      },
    });

    function setHoverPinned(val) {
      dockCtrl.setPinned(val);
    }

    function expandFromThumbnail() {
      if (currentHoverFileIdx == null) return;
      const origin = hoverThumbCol.getBoundingClientRect();
      openFileReader(currentHoverFileIdx, origin);
    }

    hoverThumbCol.addEventListener("click", expandFromThumbnail);
    hoverThumbCol.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        expandFromThumbnail();
      }
    });
    if (hoverZoomBtn) hoverZoomBtn.addEventListener("click", expandFromThumbnail);
    if (hoverUnpinBtn) hoverUnpinBtn.addEventListener("click", () => hideHoverNow());

    function hideHoverNow() {
      dockCtrl.hide();
      currentHoverFileIdx = null;
      lastThumbKey = null;
    }

    function scheduleHideHover(delayMs) {
      dockCtrl.scheduleHide(delayMs);
    }

    function shouldFreezeHoverCorridor(ptr, onDwellBreak) {
      return dockCtrl.shouldFreeze(ptr, onDwellBreak);
    }

    function showHover(hit, canvas, plateId, forceUpdate, pointer) {
      if (readerOpen) return;
      if ((dockCtrl.isPinned() || dockCtrl.isPanelHovered()) && !forceUpdate) return;
      if (!hit || !hit.tip || !canvas) {
        scheduleHideHover(260);
        return;
      }

      const ds = DATASETS[activeDsKey];
      const preferredSide = hit.dock && (hit.dock.side === "left" || hit.dock.side === "right")
        ? hit.dock.side
        : (hit.preferSide === "left" || hit.preferSide === "right" ? hit.preferSide : null);

      dockCtrl.show({
        hitId: hit.id,
        plateId,
        stageEl: canvas,
        pointer,
        preferredSide,
        force: !!forceUpdate,
        onRender: () => {
          hoverTitle.textContent = hit.tip.title || "";
          hoverPath.textContent = hit.tip.path || "";
          hoverMeta.innerHTML = hit.tip.html || "";

          // Render Tall Long-Thumbnail Scroll-Strip whenever hovering a real file object!
          const f = hit.idx != null ? ds.files[hit.idx] : null;
          currentHoverFileIdx = f ? f.i : null;
          if (hoverActions) hoverActions.classList.toggle("is-empty", !f);

          if (f && global.AtlasViews.drawLongThumbnail) {
            hoverThumbCol.classList.remove("is-empty");
            const rawTxt = getCachedFullFileText(f);
            const lodSig = activeLodPolicy ? activeLodPolicy.hash() : lodMode;
            const tKey = `${activeDsKey}:${f.i}:${isDark}:${lodSig}:${rawTxt !== null ? 1 : 0}`;
            if (tKey !== lastThumbKey) {
              lastThumbKey = tKey;
              global.AtlasViews.drawLongThumbnail(hoverThumbCanvas, f, ds, getPalette(), {
                rawText: rawTxt,
                lod: lodMode,
                lodPolicy: activeLodPolicy,
              });
              hoverThumbCap.textContent =
                f.cat === "doc"
                  ? `DOC PAGE · ${f.loc}L`
                  : f.cat === "data"
                    ? `DATA SCHEMA · ${f.loc}L`
                    : `${(f.ft || "CODE").toUpperCase()} OUTLINE · ${f.loc}L`;
            }
          } else {
            hoverThumbCol.classList.add("is-empty");
            lastThumbKey = null;
          }
        },
      });
    }

    // Dismiss anchored tooltip cleanly on page scroll so it never detaches from its plate
    window.addEventListener("scroll", hideHoverNow, { passive: true });

    function syncSharedState(st) {
      st.colorMode = colorMode;
      st.lodMode = lodMode;
      st.lodPolicy = activeLodPolicy;
      st.activeCats = activeCats;
      st.timeT = timeT;
    }

    // ── Canvas Binding with Live Vector Zoom/Pan (1× → 4×) & Unified CanvasMotion ──
    const CM = global.CanvasMotion;
    function bindCanvas(canvas, plateId, st, zoomReadoutEl) {
      const compositor = CM ? CM.createStageCompositor(canvas) : null;
      const fallbackCtx = canvas.getContext("2d");
      let lastCtrl = null;
      let repaintRaf = null;
      let leaveTimer = null;
      let repaintQueued = false;
      let destroyed = false;
      const repaintFn = () => {
        if (destroyed || repaintQueued) return;
        repaintQueued = true;
        repaintRaf = requestAnimationFrame(() => {
          repaintRaf = null;
          repaintQueued = false;
          if (!destroyed) draw({ transition: "none" });
        });
      };
      if (!st._repaintFns) st._repaintFns = new Set();
      st._repaintFns.add(repaintFn);
      st.requestRepaint = () => {
        for (const fn of st._repaintFns) fn();
      };
      let viewZoom = 1;
      let panX = 0;
      let panY = 0;
      let viewW = 300;
      let viewH = 240;

      function syncZoomUI() {
        if (zoomReadoutEl) zoomReadoutEl.textContent = `${Math.round(viewZoom * 100)}%`;
      }

      function clampPan() {
        if (viewZoom <= 1.001) {
          viewZoom = 1;
          panX = 0;
          panY = 0;
          return;
        }
        const minX = viewW - viewW * viewZoom;
        const minY = viewH - viewH * viewZoom;
        panX = Math.min(0, Math.max(minX, panX));
        panY = Math.min(0, Math.max(minY, panY));
      }

      function zoomTo(nextZoom, pivotX, pivotY) {
        const clamped = Math.max(1, Math.min(4, nextZoom));
        const px = pivotX != null ? pivotX : viewW * 0.5;
        const py = pivotY != null ? pivotY : viewH * 0.5;
        const wx = (px - panX) / viewZoom;
        const wy = (py - panY) / viewZoom;
        viewZoom = clamped;
        panX = px - wx * viewZoom;
        panY = py - wy * viewZoom;
        clampPan();
        syncZoomUI();
        hideHoverNow();
        draw({ animate: false });
      }

      function resetZoom() {
        viewZoom = 1;
        panX = 0;
        panY = 0;
        syncZoomUI();
        hideHoverNow();
        draw({ animate: false });
      }

      function projectHitToViewport(hit) {
        if (!hit || viewZoom <= 1.001) return hit;
        const xf = (r) =>
          r
            ? {
                ...r,
                x: r.x * viewZoom + panX,
                y: r.y * viewZoom + panY,
                w: r.w * viewZoom,
                h: r.h * viewZoom,
              }
            : null;
        return {
          ...hit,
          anchor: xf(hit.anchor),
          enclosing: xf(hit.enclosing),
        };
      }

      function draw(opts) {
        if (destroyed) return;
        syncSharedState(st);
        st.viewZoom = viewZoom;

        const rect = canvas.parentElement.getBoundingClientRect();
        const w = Math.max(300, Math.round(rect.width));
        const h = Math.max(240, Math.round(rect.height));
        viewW = w;
        viewH = h;
        clampPan();

        const dpr = Math.min(3, window.devicePixelRatio || 1);
        const tw = Math.round(w * dpr);
        const th = Math.round(h * dpr);
        const resized = canvas.width !== tw || canvas.height !== th;

        const fn = global.AtlasViews[plateId];
        if (!fn) return;

        let transition = "none";
        if (!playing && opts) {
          if (opts.transition) transition = opts.transition;
          else if (opts.animate) transition = opts.duration && opts.duration <= 150 ? "hover" : "layout";
        }

        const paint = (targetCtx) => {
          targetCtx.setTransform(dpr * viewZoom, 0, 0, dpr * viewZoom, panX * dpr, panY * dpr);
          return fn(targetCtx, w, h, DATASETS[activeDsKey], st, getPalette());
        };

        if (compositor) {
          lastCtrl = compositor.render({
            tw,
            th,
            resized,
            transition,
            duration: opts && opts.duration,
            paint,
          });
        } else {
          if (resized) {
            canvas.width = tw;
            canvas.height = th;
          }
          fallbackCtx.setTransform(1, 0, 0, 1, 0, 0);
          fallbackCtx.clearRect(0, 0, tw, th);
          lastCtrl = paint(fallbackCtx);
        }
      }

      let draggingScrub = false;
      let scrubDragged = false;
      let scrubStartX = 0;
      let scrubStartY = 0;
      let panning = false;
      let panStartX = 0;
      let panStartY = 0;
      let panOrigX = 0;
      let panOrigY = 0;
      let dragDist = 0;

      // Cmd/Ctrl + Wheel (or trackpad pinch) smoothly zooms canvas vector space around pointer!
      canvas.addEventListener(
        "wheel",
        (ev) => {
          if (!ev.ctrlKey && !ev.metaKey) return;
          ev.preventDefault();
          const rect = canvas.getBoundingClientRect();
          const factor = ev.deltaY < 0 ? 1.25 : 0.8;
          zoomTo(viewZoom * factor, ev.clientX - rect.left, ev.clientY - rect.top);
        },
        { passive: false }
      );

      canvas.addEventListener("mousedown", (ev) => {
        if (ev.button !== 0) return;
        const rect = canvas.getBoundingClientRect();
        const sx = ev.clientX - rect.left;
        const sy = ev.clientY - rect.top;
        const wx = (sx - panX) / viewZoom;
        const wy = (sy - panY) / viewZoom;
        dragDist = 0;
        scrubDragged = false;

        if (viewZoom <= 1.01 && lastCtrl && (lastCtrl.onDrag || lastCtrl.scrubToX)) {
          let inScrub = true;
          if (lastCtrl.scrubRect) {
            const sr = lastCtrl.scrubRect;
            inScrub = wx >= sr.x - 6 && wx <= sr.x + sr.w + 6 && wy >= sr.y - 10 && wy <= sr.y + sr.h + 10;
          }
          if (inScrub) {
            draggingScrub = true;
            scrubStartX = ev.clientX;
            scrubStartY = ev.clientY;
            return;
          }
        }

        if (viewZoom > 1.01) {
          panning = true;
          panStartX = ev.clientX;
          panStartY = ev.clientY;
          panOrigX = panX;
          panOrigY = panY;
          canvas.style.cursor = "grabbing";
          hideHoverNow();
        }
      });

      const onWindowMouseUp = () => {
        draggingScrub = false;
        if (panning) {
          panning = false;
          canvas.style.cursor = viewZoom > 1.01 ? "grab" : "default";
        }
      };
      window.addEventListener("mouseup", onWindowMouseUp);

      canvas.addEventListener("mousemove", (ev) => {
        const rect = canvas.getBoundingClientRect();
        const sx = ev.clientX - rect.left;
        const sy = ev.clientY - rect.top;

        if (panning) {
          const dx = ev.clientX - panStartX;
          const dy = ev.clientY - panStartY;
          dragDist = Math.hypot(dx, dy);
          panX = panOrigX + dx;
          panY = panOrigY + dy;
          clampPan();
          draw({ animate: false });
          return;
        }

        const wx = (sx - panX) / viewZoom;
        const wy = (sy - panY) / viewZoom;

        if (draggingScrub && lastCtrl && (lastCtrl.onDrag || lastCtrl.scrubToX)) {
          dragDist = Math.hypot(ev.clientX - scrubStartX, ev.clientY - scrubStartY);
          if (dragDist <= 4) return;
          scrubDragged = true;
          hideHoverNow();
          const prevT = st.timeT;
          let changed = false;
          if (typeof lastCtrl.scrubToX === "function") {
            lastCtrl.scrubToX(wx);
            changed = st.timeT !== prevT;
          } else if (lastCtrl.onDrag(wx, wy)) {
            changed = st.timeT !== prevT;
          }
          if (changed) {
            playbackCtrl.seek(st.timeT, { pause: true });
          }
          return;
        }
        if (!lastCtrl || !lastCtrl.hitTest) return;
        const hit = lastCtrl.hitTest(wx, wy);
        const nextId = hit ? hit.id : null;
        const nextIdx = hit && hit.idx != null ? hit.idx : null;
        const nextBucket = hit && hit.bucketIdx != null ? hit.bucketIdx : null;
        const nextSeries = hit && hit.seriesIdx != null ? hit.seriesIdx : null;
        canvas.style.cursor = hit ? "pointer" : viewZoom > 1.01 ? "grab" : "default";

        const ptr = { x: ev.clientX, y: ev.clientY };

        const applyHitHover = (nextHit, nextPtr) => {
          const nid = nextHit ? nextHit.id : null;
          const nidx = nextHit && nextHit.idx != null ? nextHit.idx : null;
          st.hoverId = nid;
          st.hoverIdx = nidx;
          st.hoverBucket = nextHit && nextHit.bucketIdx != null ? nextHit.bucketIdx : null;
          st.hoverSeries = nextHit && nextHit.seriesIdx != null ? nextHit.seriesIdx : null;
          draw({ transition: "hover" });
          showHover(projectHitToViewport(nextHit), canvas, plateId, false, nextPtr);
        };

        // Staying over the active item: refresh safe-corridor origin and hold 100% still!
        if (
          nextId === st.hoverId &&
          nextIdx === st.hoverIdx &&
          nextBucket === st.hoverBucket &&
          nextSeries === st.hoverSeries
        ) {
          if (hit) showHover(projectHitToViewport(hit), canvas, plateId, false, ptr);
          return;
        }

        // Moving inside the Safe-Triangle Corridor toward #hover-panel: freeze active item & tooltip
        // across intervening items/gaps so the user can always reach and click the VizDoc preview!
        if (shouldFreezeHoverCorridor(ptr, () => applyHitHover(hit, ptr))) {
          return;
        }

        applyHitHover(hit, ptr);
      });

      canvas.addEventListener("mouseleave", () => {
        if (dockCtrl.isPinned() || dockCtrl.isPanelHovered()) return;
        scheduleHideHover(260);
        // Keep active mark highlighted during the brief crossing onto #hover-panel; clear if it actually hides
        if (leaveTimer != null) clearTimeout(leaveTimer);
        leaveTimer = setTimeout(() => {
          leaveTimer = null;
          if (!destroyed && !dockCtrl.isPanelHovered() && !dockCtrl.isPinned() && !dockCtrl.isVisible()) {
            if (
              st.hoverId != null ||
              st.hoverIdx != null ||
              st.hoverBucket != null ||
              st.hoverSeries != null
            ) {
              st.hoverId = null;
              st.hoverIdx = null;
              st.hoverBucket = null;
              st.hoverSeries = null;
              draw({ transition: "hover" });
            }
          }
        }, 280);
      });

      canvas.addEventListener("click", (ev) => {
        if (dragDist > 4 || scrubDragged) {
          dragDist = 0;
          scrubDragged = false;
          return;
        }
        if (!lastCtrl) return;
        const rect = canvas.getBoundingClientRect();
        const wx = (ev.clientX - rect.left - panX) / viewZoom;
        const wy = (ev.clientY - rect.top - panY) / viewZoom;
        const hit = lastCtrl.hitTest ? lastCtrl.hitTest(wx, wy) : null;
        const prevT = st.timeT;
        const consumed = lastCtrl.onClick ? lastCtrl.onClick(hit, wx, wy) : false;
        if (consumed) {
          if (st.timeT !== prevT) {
            playbackCtrl.seek(st.timeT, { pause: true });
          } else {
            hideHoverNow();
            draw({ animate: true, duration: 180 });
          }
        } else if (hit && hit.idx != null && hit.tip) {
          // Level 2 Pin: first click on a file mark pins its anchored thumbnail preview so
          // you can glide freely to the thumbnail and click it to expand the full document!
          const samePinned = dockCtrl.isPinned() && currentHoverFileIdx === hit.idx;
          if (samePinned) {
            expandFromThumbnail();
          } else {
            showHover(projectHitToViewport(hit), canvas, plateId, true, { x: ev.clientX, y: ev.clientY });
            if (dockCtrl.isVisible()) {
              setHoverPinned(true);
            }
          }
        } else if (dockCtrl.isPinned()) {
          hideHoverNow();
        }
      });

      canvas.addEventListener("dblclick", (ev) => {
        if (!lastCtrl || !lastCtrl.hitTest) return;
        const rect = canvas.getBoundingClientRect();
        const wx = (ev.clientX - rect.left - panX) / viewZoom;
        const wy = (ev.clientY - rect.top - panY) / viewZoom;
        const hit = lastCtrl.hitTest(wx, wy);
        if (hit && hit.idx != null) {
          const origin = hoverPanel.classList.contains("is-vis") ? hoverThumbCol.getBoundingClientRect() : null;
          openFileReader(hit.idx, origin);
        }
      });

      syncZoomUI();
      return {
        draw,
        zoomIn: () => zoomTo(viewZoom * 1.5),
        zoomOut: () => zoomTo(viewZoom / 1.5),
        resetZoom,
        destroy: () => {
          if (destroyed) return;
          destroyed = true;
          if (leaveTimer != null) {
            clearTimeout(leaveTimer);
            leaveTimer = null;
          }
          if (compositor) compositor.destroy();
          if (repaintRaf != null) {
            cancelAnimationFrame(repaintRaf);
            repaintRaf = null;
          }
          window.removeEventListener("mouseup", onWindowMouseUp);
          if (st._repaintFns) st._repaintFns.delete(repaintFn);
          canvas.width = 0;
          canvas.height = 0;
        },
      };
    }

    // Build Jump Strip & Full-Width Plates
    const jumpEl = document.getElementById("jump-strip");
    const stackEl = document.getElementById("plates-stack");

    jumpEl.innerHTML = PLATES.map(
      (p) => `<a class="jump-link" href="#plate-${p.id}">${p.num}. ${p.title.split("(")[0].split("—")[0].trim()}</a>`
    ).join("");

    function syncPlateSegments(secEl, st) {
      if (!secEl) return;
      secEl.querySelectorAll("button[data-seg-key]").forEach((btn) => {
        const key = btn.dataset.segKey;
        const val = btn.dataset.segVal;
        btn.classList.toggle("is-active", st[key] === val);
      });
    }

    for (const p of PLATES) {
      const st = plateStates.get(p.id);
      const sec = document.createElement("section");
      sec.className = "plate";
      sec.id = `plate-${p.id}`;
      sec.dataset.id = p.id;

      const toggleBtn = p.toggle
        ? `<button type="button" class="btn${st.optA ? " is-on" : ""}" data-act="toggle">${st.optA ? p.toggle.on : p.toggle.off}</button>`
        : "";
      const segsHtml = Array.isArray(p.segments)
        ? p.segments
            .map(
              (seg) =>
                `<div class="seg" role="group" aria-label="${escHtml(seg.label)}">` +
                seg.options
                  .map(
                    (opt) =>
                      `<button type="button" class="seg-btn${st[seg.key] === opt.value ? " is-active" : ""}" data-seg-key="${escHtml(seg.key)}" data-seg-val="${escHtml(opt.value)}"${seg.resetKey ? ` data-seg-reset="${escHtml(seg.resetKey)}"` : ""}>${escHtml(opt.label)}</button>`
                  )
                  .join("") +
                `</div>`
            )
            .join("")
        : "";
      const stageStyle = p.stageHeight ? ` style="height:${p.stageHeight}px"` : "";

      sec.innerHTML = `
        <div class="plate-head">
          <div>
            <div class="plate-kicker">PLATE ${p.num} · ${p.kicker}</div>
            <h2 class="plate-title">${p.title}</h2>
            <p class="plate-sub">${p.sub}</p>
          </div>
          <div class="plate-badges">
            ${p.badges.map((b, i) => `<span class="badge${i === 0 ? " is-accent" : i === 1 ? " is-lean" : ""}">${b}</span>`).join("")}
          </div>
        </div>
        <div class="plate-toolbar">
          <div class="plate-toolbar-left">
            ${segsHtml}
            ${toggleBtn}
            <span class="plate-hint">${p.hint}</span>
          </div>
          <div class="plate-toolbar-right">
            <div class="zoom-ctl" role="group" aria-label="Canvas vector zoom">
              <button type="button" class="zoom-btn" data-act="zoom-out" title="Zoom out">−</button>
              <span class="zoom-pct" data-zoom-pct>100%</span>
              <button type="button" class="zoom-btn" data-act="zoom-in" title="Zoom in (or Cmd/Ctrl + Wheel)">+</button>
              <button type="button" class="zoom-btn" data-act="zoom-reset" title="Reset zoom">1:1</button>
            </div>
            <button type="button" class="btn" data-act="expand">⤢ Full-Screen Focus</button>
          </div>
        </div>
        <div class="plate-stage"${stageStyle}><canvas></canvas></div>
        <div class="plate-notes">
          <div class="note-box"><h4>Natural Detail Revealed</h4><p>${p.detail}</p></div>
          <div class="note-box"><h4>Insight on fdu vs. Lean 4</h4><p>${p.insight}</p></div>
          <div class="note-box"><h4>Active Revelation Axes</h4><p>${p.axes}</p></div>
        </div>
      `;

      const canvas = sec.querySelector("canvas");
      const zoomPctEl = sec.querySelector("[data-zoom-pct]");
      const ctrl = bindCanvas(canvas, p.id, st, zoomPctEl);
      plateCtrls.set(p.id, { ctrl, sec, p });

      sec.querySelectorAll("button[data-seg-key]").forEach((sb) => {
        sb.addEventListener("click", () => {
          const key = sb.dataset.segKey;
          const val = sb.dataset.segVal;
          if (st[key] === val) return;
          st[key] = val;
          if (sb.dataset.segReset) st[sb.dataset.segReset] = null;
          syncPlateSegments(sec, st);
          hideHoverNow();
          ctrl.draw({ animate: true, duration: 180 });
        });
      });

      const tb = sec.querySelector('button[data-act="toggle"]');
      if (tb && p.toggle) {
        tb.addEventListener("click", () => {
          st.optA = !st.optA;
          tb.classList.toggle("is-on", st.optA);
          tb.textContent = st.optA ? p.toggle.on : p.toggle.off;
          hideHoverNow();
          ctrl.draw({ animate: true, duration: 180 });
        });
      }

      sec.querySelector('button[data-act="zoom-in"]').addEventListener("click", () => ctrl.zoomIn());
      sec.querySelector('button[data-act="zoom-out"]').addEventListener("click", () => ctrl.zoomOut());
      sec.querySelector('button[data-act="zoom-reset"]').addEventListener("click", () => ctrl.resetZoom());
      sec.querySelector('button[data-act="expand"]').addEventListener("click", () => openModal(p));
      stackEl.appendChild(sec);
    }

    // Modal Full-Screen Lightbox
    const modalBg = document.getElementById("modal-bg");
    const modalTitle = document.getElementById("modal-title");
    const modalSub = document.getElementById("modal-sub");
    const modalTools = document.getElementById("modal-tools");
    const modalStage = document.getElementById("modal-stage");
    let modalCtrl = null;
    let modalPlate = null;

    function openModal(p) {
      hideHoverNow();
      modalPlate = p;
      const st = plateStates.get(p.id);
      modalTitle.textContent = `Plate ${p.num} · ${p.title}`;
      modalSub.textContent = `${DATASETS[activeDsKey].title} · ${p.hint}`;
      modalTools.innerHTML = "";
      if (Array.isArray(p.segments)) {
        for (const seg of p.segments) {
          const grp = document.createElement("div");
          grp.className = "seg";
          grp.setAttribute("role", "group");
          grp.setAttribute("aria-label", seg.label);
          for (const opt of seg.options) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "seg-btn" + (st[seg.key] === opt.value ? " is-active" : "");
            b.dataset.segKey = seg.key;
            b.dataset.segVal = opt.value;
            b.textContent = opt.label;
            b.addEventListener("click", () => {
              if (st[seg.key] === opt.value) return;
              st[seg.key] = opt.value;
              if (seg.resetKey) st[seg.resetKey] = null;
              syncPlateSegments(modalTools, st);
              syncPlateSegments(plateCtrls.get(p.id)?.sec, st);
              modalCtrl?.draw({ animate: true, duration: 180 });
              plateCtrls.get(p.id)?.ctrl.draw({ animate: false });
            });
            grp.appendChild(b);
          }
          modalTools.appendChild(grp);
        }
      }
      if (p.toggle) {
        const b = document.createElement("button");
        b.className = "btn" + (st.optA ? " is-on" : "");
        b.textContent = st.optA ? p.toggle.on : p.toggle.off;
        b.addEventListener("click", () => {
          st.optA = !st.optA;
          b.classList.toggle("is-on", st.optA);
          b.textContent = st.optA ? p.toggle.on : p.toggle.off;
          modalCtrl?.draw({ animate: true, duration: 180 });
          plateCtrls.get(p.id)?.ctrl.draw({ animate: false });
        });
        modalTools.appendChild(b);
      }

      const zWrap = document.createElement("div");
      zWrap.className = "zoom-ctl";
      zWrap.innerHTML = `
        <button type="button" class="zoom-btn" data-m="out">−</button>
        <span class="zoom-pct" data-m="pct">100%</span>
        <button type="button" class="zoom-btn" data-m="in">+</button>
        <button type="button" class="zoom-btn" data-m="reset">1:1</button>
      `;
      modalTools.appendChild(zWrap);

      const cv = document.createElement("canvas");
      modalStage.innerHTML = "";
      modalStage.appendChild(cv);
      modalCtrl = bindCanvas(cv, p.id, st, zWrap.querySelector('[data-m="pct"]'));
      zWrap.querySelector('[data-m="in"]').addEventListener("click", () => modalCtrl?.zoomIn());
      zWrap.querySelector('[data-m="out"]').addEventListener("click", () => modalCtrl?.zoomOut());
      zWrap.querySelector('[data-m="reset"]').addEventListener("click", () => modalCtrl?.resetZoom());

      modalBg.classList.add("is-open");
      requestAnimationFrame(() => modalCtrl.draw({ animate: false }));
    }

    function closeModal() {
      modalBg.classList.remove("is-open");
      if (modalCtrl && typeof modalCtrl.destroy === "function") {
        modalCtrl.destroy();
      }
      modalStage.innerHTML = "";
      modalTools.innerHTML = "";
      modalCtrl = null;
      modalPlate = null;
      hideHoverNow();
    }

    document.getElementById("modal-close").addEventListener("click", closeModal);
    modalBg.addEventListener("click", (ev) => { if (ev.target === modalBg) closeModal(); });
    window.addEventListener("keydown", (ev) => {
      if (ev.key !== "Escape") return;
      if (vdDrawer && vdDrawer.classList.contains("is-open")) { toggleVizDocDrawer(false); return; }
      if (readerOpen) { closeFileReader(); return; }
      if (dockCtrl.isPinned()) { hideHoverNow(); return; }
      if (modalPlate) closeModal();
    });

    // Global Controls Wiring
    const timeSlider = document.getElementById("time-slider");
    const timeReadout = document.getElementById("time-readout");
    const playBtn = document.getElementById("btn-play");

    function syncTimeUI() {
      timeSlider.value = String(Math.round(timeT * 100));
      timeReadout.textContent = timeT >= 0.995 ? "All Time" : formatTs(DATASETS[activeDsKey], timeT);
    }

    function redrawAll(animate) {
      renderDistBar();
      const opts = { animate: !!animate, duration: 180 };
      for (const { ctrl } of plateCtrls.values()) ctrl.draw(opts);
      if (modalCtrl && modalPlate) {
        modalSub.textContent = `${DATASETS[activeDsKey].title} · ${modalPlate.hint}`;
        modalCtrl.draw(opts);
      }
    }

    const playbackCtrl = Shell.createPlaybackController({
      durationMs: 7143,
      initialT: 1.0,
      minT: 0.04,
      maxT: 1.0,
      restartT: 0.04,
      onFrame: (nextT) => {
        timeT = nextT;
        syncTimeUI();
        redrawAll(false);
      },
      onStateChange: (pbState) => {
        playing = pbState.playing;
        playBtn.classList.toggle("is-on", playing);
        playBtn.textContent = playing ? "❚❚ Pause" : "▶ Play History";
      },
    });

    function stopPlay() {
      playbackCtrl.pause();
    }

    playBtn.addEventListener("click", () => {
      if (!playing) hideHoverNow();
      playbackCtrl.toggle();
    });

    timeSlider.addEventListener("input", () => {
      playbackCtrl.seek(Number(timeSlider.value) / 100, { pause: true });
    });

    document.querySelectorAll("button[data-ds]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.ds;
        if (next === activeDsKey) return;
        stopPlay();
        hideHoverNow();
        closeFileReader();
        activeDsKey = next;
        document.querySelectorAll("button[data-ds]").forEach((b) => b.classList.toggle("is-active", b.dataset.ds === activeDsKey));
        for (const st of plateStates.values()) {
          st.hoverIdx = null;
          st.hoverId = null;
          st.hoverBucket = null;
          st.hoverSeries = null;
          st.riverSoloId = null;
          st.selFile = null;
          st.selGroup = null;
          st.zoomZone = null;
        }
        for (const { ctrl } of plateCtrls.values()) ctrl.resetZoom();
        syncTimeUI();
        renderDistBar();
        redrawAll(true);
      });
    });

    document.getElementById("sel-color").addEventListener("change", (ev) => {
      colorMode = ev.target.value;
      redrawAll(true);
    });

    // ── Collapsible VizDoc Physical-Pixel LOD & Telemetry Inspector Drawer ───
    const vdDrawer = document.getElementById("vizdoc-drawer");
    const vdDprReadout = document.getElementById("vd-dpr-readout");
    const vdSlidersEl = document.getElementById("vd-sliders");
    const vdTelemetryEl = document.getElementById("vd-telemetry");
    const vdCloseBtn = document.getElementById("vd-close-btn");
    const btnVizdocLod = document.getElementById("btn-vizdoc-lod");

    const VD_ELEMENT_LABELS = [
      ["title", "Title (H1)"],
      ["heading", "Headings (H2/H3)"],
      ["frontmatter", "Frontmatter"],
      ["codeLandmark", "Code Landmarks"],
      ["table", "Table Cells"],
      ["diagram", "Diagrams / Imgs"],
      ["prose", "Body Prose"],
      ["code", "Code Lines"],
    ];

    function fmtMb(bytes) {
      return `${((bytes || 0) / (1024 * 1024)).toFixed(2)} MiB`;
    }

    function refreshVizDocTelemetry() {
      if (!vdTelemetryEl || !vdDrawer || !vdDrawer.classList.contains("is-open")) return;
      const reg = global.AtlasViews && global.AtlasViews._vizRegistry;
      const tel = reg ? reg.getTelemetry() : null;
      const rib = tileRibbon ? tileRibbon.getTelemetry() : null;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      if (vdDprReadout) {
        vdDprReadout.textContent = `DPR ${dpr}× · physPx = cssPx × zoom × ${dpr}`;
      }
      if (!tel) return;
      const aTot = tel.atlasHits + tel.atlasMisses;
      const aPct = aTot > 0 ? Math.round((tel.atlasHits / aTot) * 100) : 0;
      const tTot = tel.tileHits + tel.tileMisses;
      const tPct = tTot > 0 ? Math.round((tel.tileHits / tTot) * 100) : 0;
      vdTelemetryEl.innerHTML = [
        `<div class="vd-metric"><strong>${tel.displayListCount} IR · ${tel.lastParseMs.toFixed(1)}ms</strong><span>DisplayLists</span></div>`,
        `<div class="vd-metric"><strong>${aPct}% hit · ${fmtMb(tel.budget.atlasBytes)}</strong><span>L1 CardAtlas (${tel.atlas.pages}p)</span></div>`,
        `<div class="vd-metric"><strong>${tel.fitHits}h/${tel.fitMisses}m · ${tel.fitRasterMs.toFixed(1)}ms</strong><span>L2 FitStrip (${fmtMb(tel.budget.fitBytes)})</span></div>`,
        `<div class="vd-metric"><strong>${rib ? `${rib.cachedTiles}/16 · ${Math.round(rib.zoom * 100)}%` : `${tel.budget.tileCount}/16`} (${tPct}%)</strong><span>L3 TileRibbon (${fmtMb(tel.budget.tileBytes)})</span></div>`,
        `<div class="vd-metric"><strong>${fmtMb(tel.budget.totalBytes)}</strong><span>SurfaceBudget VRAM</span></div>`,
        `<div class="vd-metric"><strong>${tel.budget.evictions} evict · ${rib ? `${rib.lastCompositeMs.toFixed(1)}ms` : "idle"}</strong><span>LRU &amp; Composite</span></div>`,
      ].join("");
    }

    function renderVizDocSliders() {
      if (!vdSlidersEl || !activeLodPolicy) return;
      const dpr = activeLodPolicy.dpr || 1;
      vdSlidersEl.innerHTML = VD_ELEMENT_LABELS.map(([key, label]) => {
        const val = activeLodPolicy.rules[key]?.textPhysPx ?? 4.0;
        const cssEq = (val / dpr).toFixed(1);
        return (
          `<div class="vd-row">` +
          `<label for="vd-sl-${key}">${label}</label>` +
          `<input type="range" id="vd-sl-${key}" data-vd-el="${key}" min="1.6" max="14.0" step="0.2" value="${val.toFixed(1)}" />` +
          `<span class="vd-row-val" id="vd-val-${key}">${val.toFixed(1)}p (${cssEq}px)</span>` +
          `</div>`
        );
      }).join("");

      vdSlidersEl.querySelectorAll("input[data-vd-el]").forEach((inp) => {
        inp.addEventListener("input", () => {
          const key = inp.dataset.vdEl;
          const v = parseFloat(inp.value);
          if (!activeLodPolicy || Number.isNaN(v)) return;
          activeLodPolicy.setRule(key, { textPhysPx: v });
          const valEl = document.getElementById(`vd-val-${key}`);
          if (valEl) valEl.textContent = `${v.toFixed(1)}p (${(v / activeLodPolicy.dpr).toFixed(1)}px)`;
          lastThumbKey = null;
          redrawAll(false);
          if (readerOpen && readerActiveFile) {
            if (tileRibbon && (railMode === "ribbon" || hasUnifiedTileRibbon())) {
              tileRibbon.setLodPolicy(activeLodPolicy);
            } else {
              renderReaderMinimap(readerActiveFile, DATASETS[activeDsKey], readerActiveRawText);
            }
          }
          refreshVizDocTelemetry();
        });
      });

      document.querySelectorAll("button[data-vd-preset]").forEach((b) => {
        b.classList.toggle("is-active", b.dataset.vdPreset === lodMode);
      });
    }

    function toggleVizDocDrawer(force) {
      if (!vdDrawer) return;
      const next = typeof force === "boolean" ? force : !vdDrawer.classList.contains("is-open");
      vdDrawer.classList.toggle("is-open", next);
      if (next) {
        renderVizDocSliders();
        refreshVizDocTelemetry();
      }
    }

    if (btnVizdocLod) btnVizdocLod.addEventListener("click", () => toggleVizDocDrawer());
    if (readerLodDrawerBtn) readerLodDrawerBtn.addEventListener("click", () => toggleVizDocDrawer());
    if (vdCloseBtn) vdCloseBtn.addEventListener("click", () => toggleVizDocDrawer(false));
    document.querySelectorAll("button[data-vd-preset]").forEach((b) => {
      b.addEventListener("click", () => setLodMode(b.dataset.vdPreset));
    });

    const selLod = document.getElementById("sel-lod");
    const readerLodSel = document.getElementById("reader-lod-sel");
    function setLodMode(nextMode) {
      lodMode = nextMode || "retina";
      if (VZ) activeLodPolicy = VZ.createLodPolicy(lodMode, window.devicePixelRatio || 1);
      if (selLod && selLod.value !== lodMode) selLod.value = lodMode;
      if (readerLodSel && readerLodSel.value !== lodMode) readerLodSel.value = lodMode;
      lastThumbKey = null;
      redrawAll(false);
      if (readerOpen && readerActiveFile) {
        if (tileRibbon && (railMode === "ribbon" || hasUnifiedTileRibbon())) {
          tileRibbon.setLodPolicy(activeLodPolicy);
        } else {
          renderReaderMinimap(readerActiveFile, DATASETS[activeDsKey], readerActiveRawText);
        }
      }
      if (vdDrawer && vdDrawer.classList.contains("is-open")) {
        renderVizDocSliders();
        refreshVizDocTelemetry();
      }
    }
    if (selLod) selLod.addEventListener("change", (ev) => setLodMode(ev.target.value));
    if (readerLodSel) readerLodSel.addEventListener("change", (ev) => setLodMode(ev.target.value));

    document.querySelectorAll("button[data-cat]").forEach((pill) => {
      pill.addEventListener("click", () => {
        const c = pill.dataset.cat;
        activeCats[c] = !activeCats[c];
        pill.classList.toggle("is-on", activeCats[c]);
        hideHoverNow();
        redrawAll(true);
      });
    });

    const themeBtn = document.getElementById("btn-theme");
    themeCtrl.bindToggleButton(themeBtn);

    window.addEventListener("resize", () => {
      hideHoverNow();
      redrawAll(false);
      if (readerOpen && readerActiveFile) {
        renderReaderMinimap(readerActiveFile, DATASETS[activeDsKey], readerActiveRawText);
      }
    });

    syncTimeUI();
    renderDistBar();
    // Wait for bundled Source Sans 3 & PT Serif webfonts before first Canvas2D render,
    // then warm the gzipped full-content archive gently in idle time so first FLIP expand is 60fps!
    const paintInitial = () =>
      requestAnimationFrame(() => {
        if (VZ && VZ.metrics) {
          const p = getPalette();
          VZ.metrics.calibrate({ sans: p.fontSans, serif: p.fontSerif, mono: p.fontMono });
        }
        redrawAll(false);
        const warm = () => { loadContentArchive(); };
        if (typeof global.requestIdleCallback === "function") {
          global.requestIdleCallback(warm, { timeout: 2500 });
        } else {
          setTimeout(warm, 600);
        }
      });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(paintInitial);
    } else {
      paintInitial();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
