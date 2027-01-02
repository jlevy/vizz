// One-Page Repository Orientation Dossier — Application Shell Runtime (Layer 3, Module D)
// Zero-dependency ES2020 UMD (`window.VizzDossierApp` / `module.exports`) mounting all 7 editorial
// bands atop @vizz/web-kit (VizDoc, VizCanvas, TooltipDock, CanvasMotion, AtlasShell, CodeRiver,
// PlateRegistry) and VizzDossierPlates.
((global) => {
  "use strict";

  const RE_HEX_FALLBACK = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
  let _localVizCanvas = null;
  if (typeof require === "function") {
    try {
      const vc = require("./viz_canvas.js");
      if (vc && typeof vc === "object") _localVizCanvas = vc;
    } catch (_err) {
      // Standalone or bundled browser runtime without sibling Node require
    }
  }
  const getVizCanvas = () =>
    (global && global.VizCanvas && typeof global.VizCanvas === "object" && global.VizCanvas) ||
    (typeof window !== "undefined" && window.VizCanvas && typeof window.VizCanvas === "object" && window.VizCanvas) ||
    _localVizCanvas;
  let _localDepsApp = null;
  if (typeof require === "function") {
    try {
      const da = require("./deps_app.js");
      if (da && typeof da === "object") _localDepsApp = da;
    } catch (_err) {
      // Standalone or bundled browser runtime without sibling Node require
    }
  }
  const getDepsApp = (override) =>
    (override && typeof override === "object" && override) ||
    (global && global.VizzDepsApp && typeof global.VizzDepsApp === "object" && global.VizzDepsApp) ||
    (typeof window !== "undefined" && window.VizzDepsApp && typeof window.VizzDepsApp === "object" && window.VizzDepsApp) ||
    _localDepsApp;

  const KW_SETS = {
    python: new Set([
      "def", "class", "return", "import", "from", "as", "if", "elif", "else", "for", "while",
      "in", "not", "and", "or", "is", "try", "except", "finally", "with", "yield", "async",
      "await", "pass", "break", "continue", "raise", "lambda", "None", "True", "False",
      "self", "cls", "assert", "del", "global", "nonlocal", "match", "case", "type",
    ]),
    javascript: new Set(["function", "const", "let", "var", "return", "if", "else", "for", "while", "switch", "case", "break", "continue", "class", "extends", "new", "try", "catch", "finally", "throw", "async", "await", "import", "export", "from", "default", "typeof", "in", "of", "null", "true", "false", "this"]),
    typescript: new Set(["function", "const", "let", "var", "return", "if", "else", "for", "while", "class", "interface", "type", "enum", "export", "import", "from", "readonly", "extends", "implements", "as", "async", "await", "null", "true", "false", "unknown", "never", "void"]),
    rust: new Set(["fn", "pub", "struct", "enum", "impl", "trait", "let", "mut", "const", "use", "mod", "match", "if", "else", "for", "while", "loop", "return", "where", "async", "await", "crate", "self", "Self", "true", "false"]),
    shell: new Set(["if", "then", "else", "elif", "fi", "for", "do", "done", "while", "case", "esac", "function", "local", "export", "return", "exit", "set"]),
  };
  const DECL_KWS = new Set(["def", "class", "function", "fn", "struct", "trait", "enum", "interface"]);
  const FAMILY_SHORT_TAG = Object.freeze({
    javascript: "JS", typescript: "TS", python: "PY", markdown: "MD", rust: "RS",
    json: "JSON", toml: "TOML", yaml: "YAML", shell: "SH", css: "CSS",
    html: "HTML", lean: "LEAN", sql: "SQL", text: "TXT",
  });
  const POSTURE_META = {
    "essential-core": { label: "Essential Core", tone: "ok" }, "clean-piercing": { label: "Clean Piercing", tone: "accent" },
    "possible-accidental": { label: "Possible Accidental", tone: "warn" }, "boundary-friction": { label: "Boundary Friction", tone: "danger" },
    "transitional-overlap": { label: "Transitional Overlap", tone: "accent" }, "verification-gap": { label: "Verification Gap", tone: "warn" },
    "structural-note": { label: "Structural Note", tone: "muted" },
  };
  const MATURITY_TONE = { "alpha-verified": "ok", production: "ok", beta: "ok", stable: "ok", "contract-only": "warn", prototype: "warn", drifting: "danger", unwired: "danger", sandbox: "muted" };
  const SEAM_TONE = { "declared-seam": "accent", "clean-piercing": "ok", "fuzzy-piercing": "warn", "private-piercing": "danger", external: "neutral" };
  const EDGE_LAYERS = [
    { id: "static-import", label: "Static Imports", defaultOn: true }, { id: "cjs-facade", label: "CJS Facades", defaultOn: true },
    { id: "browser-global", label: "Browser Globals", defaultOn: true }, { id: "build-seam", label: "Build Seams", defaultOn: true },
    { id: "doc-link", label: "Doc Links", defaultOn: false },
  ];
  const GLOBAL_COLOR_AXES = [
    { id: "filetype", label: "File Type" },
    { id: "role", label: "Role" },
    { id: "subsystem", label: "Subsystem" },
    { id: "coupling", label: "Coupling Heat" },
    { id: "age", label: "File Age" },
    { id: "status", label: "Status / Posture" },
  ];
  const WALL_AXES = [
    { id: "filetype", label: "File Type" },
    { id: "role", label: "Role" },
    { id: "subsystem", label: "Subsystem" },
    { id: "coupling", label: "Coupling" },
    { id: "age", label: "File Age" },
    { id: "status", label: "Status" },
  ];
  const TERRAIN_Y_AXES = [
    { id: "coupling", label: "Mass (LOC)" },
    { id: "churn", label: "Churn" },
    { id: "depth", label: "Depth" },
  ];
  const VIEW_PREFS_STORAGE_KEY = "vizz.dossier.viewPrefs.v1";
  const SIDEBAR_STORAGE_KEY = "vizz.dossier.sidebarCollapsed.v1";
  const ATLAS_BANDS = Object.freeze([
    { id: "band-overview", label: "01 · Population", navLabel: "Overview" },
    { id: "band-architecture", label: "02 · Boundaries", navLabel: "Boundaries" },
    { id: "band-complexity", label: "03 · Complexity", navLabel: "Complexity" },
    { id: "band-anatomy", label: "04 · Anatomy", navLabel: "Anatomy" },
    { id: "band-dependencies", label: "05 · Gravity", navLabel: "Gravity" },
    { id: "band-evolution", label: "06 · Evolution", navLabel: "Evolution" },
    { id: "band-docs", label: "07 · Documentation", navLabel: "Docs & README" },
  ]);
  const ATLAS_VIEWS = Object.freeze([
    { id: "overview_population", bandId: "band-overview", title: "File Overview & Compact Treemap", shortSub: "Tracked vs. ignored · 6-group breakdown", defaultOpen: true, kind: "dom+plate", plateId: "treemap_compact" },
    { id: "loc_summary", bandId: "band-overview", title: "Lines of Code & Documentation", shortSub: "Code · Comments · Blank · Role & ext breakdown", defaultOpen: true, kind: "dom", plateId: null },
    { id: "overview_river", bandId: "band-overview", title: "CodeRiver · Evolution Storyline", shortSub: "Categories · Languages · Modules · Churn Δ · PR Kinds · Import Depth", defaultOpen: true, kind: "river", plateId: "overview_river" },
    { id: "treemap_full", bandId: "band-overview", title: "Full Drillable Folder Treemap", shortSub: "Multi-level folder drill · Bytes/Files/LOC", defaultOpen: false, kind: "plate", plateId: "treemap_full" },
    { id: "recency_age", bandId: "band-overview", title: "File-Age Freshness & Recent Burst", shortSub: "Recency · top 30 recently modified files", defaultOpen: false, kind: "dom", plateId: null },
    { id: "arch_blueprint", bandId: "band-architecture", title: "System-Boundary Blueprint", shortSub: "Package enclosures · strata · seam arcs", defaultOpen: true, kind: "plate", plateId: "arch_blueprint" },
    { id: "coupling_matrix", bandId: "band-architecture", title: "Directed Coupling Matrix", shortSub: "Import matrix · fan-in/out", defaultOpen: false, kind: "plate", plateId: "coupling_matrix" },
    { id: "pcb_backplane", bandId: "band-architecture", title: "Component Signal Backplane", shortSub: "Package blocks · routed dependency bus", defaultOpen: false, kind: "plate", plateId: "pcb_backplane" },
    { id: "complexity_terrain", bandId: "band-complexity", title: "Complexity Contour Terrain & Review Lens", shortSub: "Density contours · spatial review annotations", defaultOpen: true, kind: "plate", plateId: "complexity_terrain" },
    { id: "geological_tectonics", bandId: "band-complexity", title: "Geological Tectonics Cross-Section", shortSub: "6 depth strata · magma conduits · fault lines", defaultOpen: false, kind: "plate", plateId: "geological_tectonics" },
    { id: "subsystem_xray_multiples", bandId: "band-complexity", title: "Subsystem Small-Multiples X-Ray", shortSub: "Global-scale skylines · corner N×N matrices", defaultOpen: false, kind: "plate", plateId: "subsystem_xray_multiples" },
    { id: "mnemonic_wall", bandId: "band-anatomy", title: "Codebase Contact Sheet", shortSub: "Code previews · click-a-bay zoom", defaultOpen: true, kind: "plate", plateId: "mnemonic_wall" },
    { id: "karyotype_genome", bandId: "band-anatomy", title: "Codebase Karyotype / Genome", shortSub: "Symbol profile tracks · micro-locus strip", defaultOpen: false, kind: "plate", plateId: "karyotype_genome" },
    { id: "itol_radial_tree", bandId: "band-anatomy", title: "5-Ring Radial Tree-of-Code", shortSub: "Directory tree · 5 trait rings · import chords", defaultOpen: false, kind: "plate", plateId: "itol_radial_tree" },
    { id: "bowtie_loom", bandId: "band-dependencies", title: "Bow-Tie Gravity Well & Blast Radius", shortSub: "Core spine · 5 edge layers · transitive impact", defaultOpen: true, kind: "plate", plateId: "bowtie_loom" },
    { id: "watershed_basin", bandId: "band-dependencies", title: "Hydrological Watershed River Basin", shortSub: "Dependency streams · chokepoint bridges", defaultOpen: false, kind: "plate", plateId: "watershed_basin" },
    { id: "radial_hive_plot", bandId: "band-dependencies", title: "Radial 4-Axis Hive Plot & Loom", shortSub: "4-axis dependency layout · inter-axis ribbons", defaultOpen: false, kind: "plate", plateId: "radial_hive_plot" },
    { id: "vertebral_spine", bandId: "band-dependencies", title: "Architectural Vertebral Spine & Ribs", shortSub: "Load-bearing hub spine · category ribs", defaultOpen: false, kind: "plate", plateId: "vertebral_spine" },
    { id: "commits_pulls", bandId: "band-evolution", title: "Recent Commits, Open PRs & Stacks", shortSub: "Ref chips · inline diffs · PR readiness", defaultOpen: true, kind: "dom", plateId: null },
    { id: "subsystem_mini_rivers", bandId: "band-evolution", title: "Subsystem Mini-River Multiples", shortSub: "Synchronized sparklines · linked crosshair", defaultOpen: false, kind: "plate", plateId: "subsystem_mini_rivers" },
    { id: "chronicle_strata", bandId: "band-evolution", title: "Temporal Evolution Chronicle Enclaves", shortSub: "Growth rings · birth ripples · synapses", defaultOpen: false, kind: "plate", plateId: "chronicle_strata" },
    { id: "docs_readme", bandId: "band-docs", title: "Authoritative README, Docs Strip & Collections", shortSub: "README · folded-paper miniatures", defaultOpen: true, kind: "dom", plateId: null },
  ]);
  const LOC_SCOPES = [
    { id: "code", label: "Source Code" },
    { id: "all", label: "All Files" },
    { id: "authored-source", label: "Authored" },
    { id: "test", label: "Tests" },
  ];
  const LOC_INITIAL_CAP = 12;
  const BAND_BY_ID = new Map(ATLAS_BANDS.map((b) => [b.id, b]));
  const VIEW_BY_ID = new Map(ATLAS_VIEWS.map((v) => [v.id, v]));
  const VIEWS_BY_BAND = new Map(ATLAS_BANDS.map((b) => [b.id, ATLAS_VIEWS.filter((v) => v.bandId === b.id)]));
  const SUPPLY_CHAIN_BAND = Object.freeze({
    id: "band-supply-chain",
    label: "08 · Supply Chain",
    navLabel: "Supply Chain",
  });
  const SUPPLY_CHAIN_VIEW = Object.freeze({
    id: "supply_chain_deps",
    bandId: "band-supply-chain",
    title: "Third-Party Dependencies & Supply Chain",
    shortSub: "Cargo · PyPI · npm · Lean · CVEs · Cool-off",
    defaultOpen: true,
    kind: "dom",
    plateId: null,
  });
  const hasExternalDeps = (dossier) => !!(
    dossier &&
    dossier.externalDeps &&
    typeof dossier.externalDeps === "object" &&
    dossier.externalDeps.schema === "vizz.deps/1"
  );
  const getActiveBands = (dossier) => (
    hasExternalDeps(dossier) ? ATLAS_BANDS.concat([SUPPLY_CHAIN_BAND]) : ATLAS_BANDS
  );
  const getActiveViews = (dossier) => (
    hasExternalDeps(dossier) ? ATLAS_VIEWS.concat([SUPPLY_CHAIN_VIEW]) : ATLAS_VIEWS
  );
  const MINI_RIVER_METRICS = [
    { id: "cumulative", label: "Cumulative LOC" },
    { id: "delta", label: "Commit Churn Δ" },
  ];
  const RIVER_CUMULATIVE_MODES = [
    { id: "silhouette", label: "Stream" },
    { id: "stacked", label: "Stacked" },
    { id: "normalized", label: "100% Share" },
  ];
  const RIVER_DELTA_MODES = [
    { id: "silhouette", label: "Stream" },
    { id: "wiggle", label: "Wiggle" },
    { id: "stacked", label: "Stacked" },
  ];
  const RIVER_MODES = [
    { id: "silhouette", label: "Stream" },
    { id: "wiggle", label: "Wiggle" },
    { id: "stacked", label: "Stacked" },
    { id: "normalized", label: "100% Share" },
  ];
  const RIVER_METRICS = [
    { id: "categories", label: "Categories" },
    { id: "languages", label: "Languages" },
    { id: "cumulative", label: "Modules" },
    { id: "delta", label: "Churn Δ" },
    { id: "prkinds", label: "PR Kinds" },
    { id: "depth", label: "Import Depth" },
  ];
  const normalizeRiverMetricId = (raw) => {
    const k = String(raw || "").trim().toLowerCase();
    if (k === "modules" || k === "subsystems") return "cumulative";
    if (k === "churn") return "delta";
    return k;
  };
  const getAllowedRiverModes = (metricId) => (
    normalizeRiverMetricId(metricId) === "delta" ? RIVER_DELTA_MODES : RIVER_CUMULATIVE_MODES
  );
  const RIVER_PR_CAPS = [25, 50, 100, 250, 500, 0];
  const LOD_ELEMENT_SPECS = [
    { key: "title", label: "Title" },
    { key: "frontmatter", label: "Frontmatter" },
    { key: "heading", label: "Heading" },
    { key: "codeLandmark", label: "Landmark" },
    { key: "table", label: "Table" },
    { key: "diagram", label: "Diagram" },
    { key: "prose", label: "Prose" },
    { key: "code", label: "Code" },
  ];
  const LOD_PRESET_IDS = [
    { id: "retina", label: "Retina" },
    { id: "ultra", label: "Ultra" },
    { id: "sketch", label: "Sketch" },
  ];
  const COMMITS_INITIAL_CAP = 12;
  const CODE_EAGER_LINES = 2000;
  const CODE_PAGE_LINES = 1200;
  const CODE_SCROLL_CHUNK = 800;
  const LARGE_SOURCE_BYTES = 2 * 1024 * 1024;
  const LARGE_SOURCE_LINE_CHARS = 8192;
  const HIGHLIGHT_MAX_LINE_CHARS = 2048;
  const DEFAULT_READER_ZOOM = 0.20;
  const VALID_READINESS_TONES = new Set(["success", "attention", "severe", "danger", "muted"]);
  const normalizeColorAxis = (raw) => {
    const k = String(raw || "filetype").toLowerCase();
    if (k === "family" || k === "filetype") return "filetype";
    if (k === "recency" || k === "age") return "age";
    if (k === "role" || k === "subsystem" || k === "coupling" || k === "status") return k;
    return "filetype";
  };
  const DOC_THUMB_INITIAL_CAP = 32;
  const LANG_LEGEND_MAX = 7;
  const DELIVERY_MODE_LABELS = Object.freeze({
    cli: "CLI", "cli-binary": "CLI Binary", library: "Library", "local-server": "Local Server",
    "wheel/sdist": "Wheel/sdist", cjs: "CJS", esm: "ESM", "browser-umd": "Browser UMD",
    "css-tokens": "CSS Tokens", "js-package": "JS Package", "rust-lib": "Rust Lib",
    "rust-crate": "Rust Crate", "pyo3-extension": "PyO3 Extension", "host-plugin": "Host Plugin",
    "python-sidekick": "Python Sidekick", docs: "Docs", tooling: "Tooling", sandbox: "Sandbox",
    python: "Python", typescript: "TypeScript", rust: "Rust", plugin: "Plugin", package: "Package",
  });
  const DELIVERY_MODE_ORDER = Object.freeze([
    "cli", "cli-binary", "library", "local-server", "wheel/sdist", "pyo3-extension",
    "rust-lib", "rust-crate", "esm", "cjs", "browser-umd", "css-tokens", "js-package",
    "host-plugin", "python-sidekick", "tooling", "docs", "sandbox",
  ]);
  const FALLBACK_MATURITY = {
    light: { "alpha-verified": "#0277bd", production: "#157a4c", beta: "#00898f", "contract-only": "#c46d12", prototype: "#7c54c7", sandbox: "#5e7180", drifting: "#c93b2b", unwired: "#a83a6d", unknown: "#77808a" },
    dark: { "alpha-verified": "#5caef3", production: "#4cd48d", beta: "#2ecad0", "contract-only": "#f3a74d", prototype: "#b493f5", sandbox: "#95a8b8", drifting: "#f27468", unwired: "#ec7db0", unknown: "#9ea8b3" },
  };

  // ── Pure, Browserless-Testable Helpers ────────────────────────────────────

  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const fmtInline = (s) => esc(s).replace(/`([^`\n]+)`/g, "<code>$1</code>").replace(/`/g, "");
  const safeColor = (col, fb) => {
    const vc = getVizCanvas();
    if (vc && typeof vc.safeCssColor === "function") return vc.safeCssColor(col, fb);
    const d = typeof fb === "string" && RE_HEX_FALLBACK.test(fb.trim()) ? fb.trim() : "#64748b";
    return typeof col === "string" && RE_HEX_FALLBACK.test(col.trim()) ? col.trim() : d;
  };
  const safeHref = (url) => (typeof url === "string" && /^https?:\/\/[^\s"'<>]+$/i.test(url.trim()) ? url.trim() : null);
  const fmtNum = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n)).toLocaleString("en-US") : "0");
  const fmtCompactLoc = (n) => {
    const v = Math.max(0, Number(n) || 0);
    return v >= 10000 ? `${(v / 1000).toFixed(0)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v));
  };
  const fmtBytes = (n) => {
    const v = Math.max(0, Number(n) || 0);
    if (v < 1024) return `${Math.round(v)} B`;
    if (v < 1024 * 1024) { const kb = v / 1024; return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`; }
    if (v < 1024 * 1024 * 1024) { const mb = v / (1024 * 1024); return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`; }
    return `${(v / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  };
  const fmtCompactCount = (n) => {
    const v = Math.max(0, Number(n) || 0);
    if (v >= 1000000) return `${(v / 1000000).toFixed(1)}M`;
    if (v >= 10000) return `${(v / 1000).toFixed(1)}k`;
    if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
    return String(Math.round(v));
  };
  const fmtRelativeAge = (ageSec) => {
    if (ageSec == null || !Number.isFinite(Number(ageSec))) return "Undated";
    const s = Math.max(0, Math.round(Number(ageSec)));
    if (s <= 5) return "just now";
    if (s <= 90) return `${s}s ago`;
    if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
    if (s < 86400) return `${Math.max(1, Math.round(s / 3600))}h ago`;
    if (s < 86400 * 30) return `${Math.max(1, Math.round(s / 86400))}d ago`;
    if (s < 86400 * 365) return `${Math.max(1, Math.round(s / (86400 * 30)))}mo ago`;
    return `${(s / (86400 * 365)).toFixed(1)}y ago`;
  };
  const fmtPopMetric = (val, measure, compact) => {
    const v = Math.max(0, Number(val) || 0);
    if (measure === "bytes") return fmtBytes(v);
    if (measure === "files") {
      if (compact) return v >= 100000 ? fmtCompactCount(v) : fmtNum(v);
      return `${v >= 100000 ? fmtCompactCount(v) : fmtNum(v)} file${pl(v)}`;
    }
    if (compact) return v >= 1000000 ? fmtCompactCount(v) : fmtNum(v);
    return `${v >= 1000000 ? fmtCompactCount(v) : fmtNum(v)} LOC`;
  };
  const POP_MEASURES = [
    { id: "bytes", label: "Bytes" },
    { id: "files", label: "Files" },
    { id: "loc", label: "LOC" },
  ];
  const pl = (n) => (Number(n) === 1 ? "" : "s");
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const displayLines = (f) => Number((f && (f.physicalLoc || f.loc)) || 0);
  const shortFamilyTag = (fam) => {
    const key = String(fam || "").trim().toLowerCase();
    return FAMILY_SHORT_TAG[key] || (key ? key.slice(0, 4).toUpperCase() : "CODE");
  };
  const shortPkgChipName = (pkg) => {
    const raw = String((pkg && (pkg.name || pkg.id)) || "");
    const amp = raw.indexOf(" & ");
    if (amp >= 4) return raw.slice(0, amp).trim();
    return raw;
  };
  const tipTone = (t) => (t === "ok" || t === "accent" || t === "warn" || t === "danger" ? t : "neutral");
  const postureMeta = (p) => POSTURE_META[p] || { label: p ? String(p).replace(/-/g, " ") : "Note", tone: "muted" };
  const shortMilestone = (title) => {
    const s = String(title || "");
    const m = /^Merge pull request #(\d+) from [^/]+\/(?:feat\/)?(.+)$/i.exec(s);
    return m ? `PR #${m[1]} · ${m[2]}` : (s.length > 42 ? `${s.slice(0, 39)}…` : s);
  };
  const formatDeliveryModeLabel = (raw) => {
    const s = String(raw || "").trim();
    if (!s) return "Package";
    const key = s.toLowerCase();
    if (DELIVERY_MODE_LABELS[key]) return DELIVERY_MODE_LABELS[key];
    if (/[A-Z]/.test(s) || /\s/.test(s)) return s;
    return s.split(/[-_]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  };
  function buildDeliveryEntries(pkgs) {
    const list = Array.isArray(pkgs) ? pkgs : [];
    const groupedPkgs = [], modeMap = new Map();
    const orderIdx = (m) => { const idx = DELIVERY_MODE_ORDER.indexOf(String(m || "").toLowerCase()); return idx >= 0 ? idx : 99; };
    for (const p of list) {
      if (!p) continue;
      const pkgName = String(p.name || p.id || "package");
      const rawModes = Array.isArray(p.deliveryModes) && p.deliveryModes.length ? p.deliveryModes : [p.ecosystem || "package"];
      const seenMode = new Set(), uniqModes = [];
      for (const rm of rawModes) {
        const s = String(rm || "").trim(), k = s.toLowerCase();
        if (!s || seenMode.has(k)) continue;
        seenMode.add(k); uniqModes.push(s);
      }
      if (uniqModes.length >= 3) {
        uniqModes.sort((a, b) => orderIdx(a) - orderIdx(b) || a.localeCompare(b));
        groupedPkgs.push({ label: pkgName, value: uniqModes.map(formatDeliveryModeLabel).join(" · ") });
      } else {
        for (const m of uniqModes) {
          const ml = formatDeliveryModeLabel(m);
          if (!modeMap.has(ml)) modeMap.set(ml, []);
          const arr = modeMap.get(ml);
          if (!arr.includes(pkgName)) arr.push(pkgName);
        }
      }
    }
    const modeRows = Array.from(modeMap.entries()).map(([ml, ns]) => ({
      label: ml,
      value: ns.length > 4 ? `${ns.slice(0, 3).join(", ")} +${ns.length - 3} more` : ns.join(", "),
    }));
    return groupedPkgs.concat(modeRows).slice(0, 6);
  }
  function formatAuthorsSummary(authors) {
    const list = Array.isArray(authors) ? authors.filter((a) => a && (a.name || a.sharePct != null)) : [];
    if (!list.length) return "No author data";
    const head = list.slice(0, 4).map((a) => `<strong>${esc(String(a.name || "Unknown").trim() || "Unknown")}</strong> ${esc(a.sharePct)}%`).join(" · ");
    const rem = list.length - 4;
    return rem > 0 ? `${head} · <span class="readout-hint">+${rem} other${pl(rem)}</span>` : head;
  }

  function buildSearchIndex(dossier, opts) {
    const items = [];
    if (!dossier || typeof dossier !== "object") return items;
    const activeBands = getActiveBands(dossier);
    const activeBandById = new Map(activeBands.map((b) => [b.id, b]));
    const activeViews = getActiveViews(dossier);
    const files = Array.isArray(dossier.files) ? dossier.files : [], pathToIdx = new Map();
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (!f || !f.path) continue;
      const idx = f.i != null ? f.i : i, path = String(f.path), name = String(f.name || path.split("/").pop() || path), kind = String(f.family || f.role || "file");
      pathToIdx.set(path, idx);
      items.push({ type: "file", name, kind, path, line: 1, fileIdx: idx, loc: Number(f.loc || 0), role: f.role || "", packageId: f.packageId || "", inCode: Number(f.inCode || 0), nameLo: name.toLowerCase(), pathLo: path.toLowerCase(), kindLo: kind.toLowerCase() });
      for (const sym of Array.isArray(f.symbols) ? f.symbols : []) {
        if (!sym || !sym.n) continue;
        const sName = String(sym.n), sKind = String(sym.k || "symbol"), lineStart = Math.max(1, Number(sym.l) || 1);
        const lineEnd = typeof sym.e === "number" && Number.isFinite(sym.e) ? Math.max(lineStart, Math.round(sym.e)) : lineStart;
        items.push({ type: "symbol", name: sName, kind: sKind, path, line: lineStart, lineEnd, fileIdx: idx, packageId: f.packageId || "", nameLo: sName.toLowerCase(), pathLo: path.toLowerCase(), kindLo: sKind.toLowerCase() });
      }
    }
    for (const d of Array.isArray(dossier.docsCatalog) ? dossier.docsCatalog : []) {
      if (!d || !d.path) continue;
      const path = String(d.path), fileIdx = pathToIdx.has(path) ? pathToIdx.get(path) : null;
      for (const h of Array.isArray(d.headings) ? d.headings : []) {
        if (!h || !h.text) continue;
        const hName = String(h.text), hLv = Math.max(1, Number(h.level) || 1), hKind = `h${hLv}`;
        items.push({ type: "heading", name: hName, kind: hKind, level: hLv, path, line: Math.max(1, Number(h.line) || 1), fileIdx, nameLo: hName.toLowerCase(), pathLo: path.toLowerCase(), kindLo: hKind });
      }
    }
    for (const c of Array.isArray(dossier.recentCommits) ? dossier.recentCommits : []) {
      if (!c) continue;
      const shortId = String(c.shortId || String(c.id || "").slice(0, 7)).trim();
      const subj = String(c.subject || "").trim();
      if (!shortId && !subj) continue;
      const author = String(c.author || "").trim();
      const refs = (Array.isArray(c.refs) ? c.refs : []).map((r) => String((r && r.name) || "").trim()).filter(Boolean);
      const subPath = [shortId, author, ...refs].filter(Boolean).join(" · ");
      items.push({
        type: "commit",
        name: subj || shortId,
        kind: "commit",
        shortId,
        commitId: String(c.id || shortId),
        author,
        refs,
        filesChanged: Number(c.filesChanged || 0),
        path: subPath,
        line: 1,
        nameLo: (subj || shortId).toLowerCase(),
        pathLo: `${shortId} ${author} ${refs.join(" ")}`.toLowerCase(),
        kindLo: "commit",
      });
    }
    const ghPulls = dossier.githubPulls && Array.isArray(dossier.githubPulls.pulls) ? dossier.githubPulls.pulls : [];
    for (const pr of ghPulls) {
      if (!pr || pr.number == null) continue;
      const num = Number(pr.number);
      const numTag = `#${num}`;
      const title = String(pr.title || "").trim();
      const author = String(pr.author || "").trim();
      const head = String(pr.headRefName || "").trim();
      const base = String(pr.baseRefName || "").trim();
      const branch = head && base ? `${head} → ${base}` : (head || base);
      items.push({
        type: "pull",
        name: `${numTag} ${title}`.trim(),
        kind: "pull",
        number: num,
        author,
        branch,
        label: String(pr.label || pr.state || "OPEN"),
        path: [numTag, author, branch].filter(Boolean).join(" · "),
        line: 1,
        nameLo: `${numTag} ${title}`.toLowerCase(),
        pathLo: `${numTag} ${num} ${author} ${head} ${base}`.toLowerCase(),
        kindLo: "pull pr",
      });
    }
    for (const v of activeViews) {
      const bandInfo = activeBandById.get(v.bandId);
      const bandLbl = bandInfo ? bandInfo.label : v.bandId;
      const sub = `${bandLbl} · ${v.shortSub}`;
      items.push({
        type: "view",
        viewId: v.id,
        bandId: v.bandId,
        name: v.title,
        kind: "view",
        path: sub,
        line: 1,
        nameLo: v.title.toLowerCase(),
        pathLo: `${v.id.replace(/_/g, " ")} ${v.shortSub} ${bandLbl}`.toLowerCase(),
        kindLo: `view atlas panel ${v.id.toLowerCase()}`,
      });
    }
    if (hasExternalDeps(dossier)) {
      const depsApp = getDepsApp(opts && opts.depsApp);
      if (depsApp && typeof depsApp.buildDepsSearchIndex === "function") {
        const depsEntries = depsApp.buildDepsSearchIndex(dossier.externalDeps);
        if (Array.isArray(depsEntries)) {
          for (let i = 0; i < depsEntries.length; i++) {
            const d = depsEntries[i];
            if (!d || typeof d !== "object") continue;
            if (d.type === "package") {
              const purl = String(d.purl || d.id || "");
              const pkgName = String(d.name || "");
              const version = String(d.version || "");
              const name = String(d.title || (version ? `${pkgName}@${version}` : pkgName || purl));
              const eco = String(d.ecosystem || "unknown");
              const sub = String(d.subtitle || purl);
              items.push({
                type: "package",
                id: purl,
                purl,
                pkgName,
                version,
                ecosystem: eco,
                name,
                kind: eco,
                badge: String(d.badge || eco || "pkg"),
                tone: String(d.tone || "neutral"),
                path: sub,
                line: 1,
                nameLo: name.toLowerCase(),
                pathLo: `${String(d.keywords || "")} ${sub} ${purl}`.toLowerCase(),
                kindLo: `package dep dependency ${eco}`.toLowerCase(),
              });
            } else if (d.type === "advisory") {
              const advisoryId = String(d.advisoryId || d.id || "");
              const severity = String(d.severity || "UNKNOWN");
              const affectedPurls = Array.isArray(d.affectedPurls) ? d.affectedPurls.map(String).filter(Boolean) : [];
              const primaryPurl = affectedPurls[0] || "";
              const name = String(d.title || advisoryId);
              const sub = String(d.subtitle || (affectedPurls.length ? `${affectedPurls.length} affected package${pl(affectedPurls.length)}` : advisoryId));
              items.push({
                type: "advisory",
                id: advisoryId,
                advisoryId,
                severity,
                affectedPurls,
                purl: primaryPurl,
                name,
                kind: severity,
                badge: String(d.badge || severity || "CVE"),
                tone: String(d.tone || "danger"),
                path: sub,
                line: 1,
                nameLo: name.toLowerCase(),
                pathLo: `${String(d.keywords || "")} ${sub}`.toLowerCase(),
                kindLo: `advisory cve vuln vulnerability ${severity}`.toLowerCase(),
              });
            }
          }
        }
      }
    }
    return items;
  }

  function searchDossier(index, query, limit) {
    const cap = Math.max(1, Number(limit || 40));
    if (!Array.isArray(index) || !index.length) return [];
    const q = String(query == null ? "" : query).trim().toLowerCase();
    if (!q) return index.filter((it) => it.type === "file").sort((a, b) => (b.inCode || 0) - (a.inCode || 0) || (b.loc || 0) - (a.loc || 0) || a.path.localeCompare(b.path)).slice(0, cap);
    const tokens = q.split(/\s+/).filter(Boolean), typeBonus = { file: 22, view: 20, advisory: 18, package: 17, symbol: 16, pull: 15, commit: 14, heading: 8 }, scored = [];
    for (let i = 0; i < index.length; i++) {
      const it = index[i], hay = `${it.nameLo} ${it.pathLo} ${it.kindLo}`;
      if (!tokens.every((tk) => hay.includes(tk))) continue;
      let score = typeBonus[it.type] || 0;
      if (it.nameLo === q) score += 1000;
      else if (it.type === "advisory" && it.advisoryId && it.advisoryId.toLowerCase() === q) score += 995;
      else if (it.type === "package" && it.pkgName && it.pkgName.toLowerCase() === q) score += 990;
      else if (it.type === "commit" && it.shortId && it.shortId.toLowerCase() === q) score += 980;
      else if (it.type === "pull" && (`#${it.number}` === q || String(it.number) === q)) score += 980;
      else if (it.pathLo === q) score += 950;
      else if (it.nameLo.startsWith(q)) score += 620;
      else if (it.type === "advisory" && it.advisoryId && it.advisoryId.toLowerCase().startsWith(q)) score += 615;
      else if (it.type === "commit" && it.shortId && it.shortId.toLowerCase().startsWith(q)) score += 610;
      else if (it.pathLo.endsWith("/" + q)) score += 560;
      else if (it.nameLo.includes(q)) { const pos = it.nameLo.indexOf(q); score += pos > 0 && /[_.\-/\s]/.test(it.nameLo[pos - 1]) ? 340 : 210; }
      else score += it.pathLo.includes(q) ? 140 : 90;
      if (it.type === "symbol" && !it.name.startsWith("_")) score += 6;
      scored.push({ it, score: score - Math.min(40, it.name.length * 0.4) });
    }
    scored.sort((a, b) => b.score - a.score || a.it.name.length - b.it.name.length || a.it.path.localeCompare(b.it.path));
    return scored.slice(0, cap).map((s) => s.it);
  }

  function formatInlineMd(raw) {
    const tokens = [];
    const stash = (html) => { tokens.push(html); return `\u0000TOK${tokens.length - 1}\u0000`; };
    let s = String(raw == null ? "" : raw).replace(/\u0000/g, "");
    s = s.replace(/`([^`\n]+)`/g, (_, inner) => stash(`<code>${esc(inner)}</code>`));
    s = s.replace(/<kbd>([^<>]{1,40})<\/kbd>/gi, (_, inner) => stash(`<kbd>${esc(inner)}</kbd>`));
    s = esc(s);
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, dest) => {
      const rawUrl = dest.replace(/&amp;/g, "&").trim();
      if (/^(?:javascript|data|vbscript):/i.test(rawUrl)) return label;
      return /^https?:\/\//i.test(rawUrl) ? `<a href="${dest}" target="_blank" rel="noopener noreferrer">${label}</a>` : `<a href="#" data-md-link="${dest}">${label}</a>`;
    });
    s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_\n]+)__/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>").replace(/(^|[^\w])_([^_\n]+)_(?=[^\w]|$)/g, "$1<em>$2</em>");
    return s.replace(/\u0000TOK(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || "");
  }

  function stripHtmlCommentsOutsideFences(rawLines, startIdx) {
    const out = rawLines.slice();
    let inFence = false, fenceChar = "", fenceLen = 0, inComment = false;
    for (let idx = startIdx; idx < out.length; idx++) {
      const line = out[idx], trim = line.trim();
      if (inFence) {
        const cm = /^(`{3,}|~{3,})\s*$/.exec(trim);
        if (cm && cm[1][0] === fenceChar && cm[1].length >= fenceLen) { inFence = false; fenceChar = ""; fenceLen = 0; }
        continue;
      }
      if (!inComment) {
        const om = /^(`{3,}|~{3,})/.exec(trim);
        if (om) { inFence = true; fenceChar = om[1][0]; fenceLen = om[1].length; continue; }
      }
      if (!inComment && !line.includes("<!--")) continue;
      let res = "", pos = 0;
      const len = line.length;
      while (pos < len) {
        if (inComment) {
          const endIdx = line.indexOf("-->", pos);
          if (endIdx < 0) { pos = len; break; }
          inComment = false;
          pos = endIdx + 3;
          continue;
        }
        if (line[pos] === "`") {
          const closeBt = line.indexOf("`", pos + 1);
          if (closeBt > pos) { res += line.slice(pos, closeBt + 1); pos = closeBt + 1; continue; }
        }
        if (line.startsWith("<!--", pos)) {
          const endIdx = line.indexOf("-->", pos + 4);
          if (endIdx < 0) { inComment = true; pos = len; break; }
          pos = endIdx + 3;
          continue;
        }
        res += line[pos++];
      }
      out[idx] = res;
    }
    return out;
  }

  function isSafeStandaloneMediaHtmlLine(trim) {
    if (!trim || trim[0] !== "<" || trim[trim.length - 1] !== ">") return false;
    if (/\bon[a-z]+\s*=/i.test(trim) || /(?:javascript|vbscript|data)\s*:/i.test(trim)) return false;
    if (/<(?:script|iframe|object|embed|style|svg|math|form|input)\b/i.test(trim)) return false;
    const remainder = trim.replace(/<(?:\/?(?:p|div|picture|a)|source|img|br)(?:\s+[^<>]*)?\/?>/gi, "").trim();
    return remainder === "";
  }

  function renderMarkdownHtml(text, opts) {
    const ro = opts && typeof opts === "object" ? opts : {};
    const idPrefix = typeof ro.headingIdPrefix === "string" && ro.headingIdPrefix ? ro.headingIdPrefix : "";
    const hideLineTags = !!ro.hideLineTags;
    const rawLines = String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n"), out = [];
    let i = 0;
    if (rawLines[0] && rawLines[0].trim() === "---") {
      const endFm = rawLines.findIndex((l, k) => k > 0 && k < 45 && l.trim() === "---");
      if (endFm > 0) { out.push(`<details class="md-fm" data-line="1"><summary>Frontmatter</summary><pre>${esc(rawLines.slice(1, endFm).join("\n"))}</pre></details>`); i = endFm + 1; }
    }
    const lines = stripHtmlCommentsOutsideFences(rawLines, i);
    const splitCells = (ln) => ln.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
    const isTableSep = (ln) => /^\|?[\s:|-]+\|[\s:|-]*$/.test(ln.trim());
    const RE_LIST_ITEM = /^([ \t]*)(?:([-*+])|(\d+)\.)\s+(.*)$/;
    const RE_BLOCK_START = /^(?:```|~~~|#{1,6}\s|>\s?|(?:-{3,}|\*{3,}|_{3,})$)/;
    const RE_HTML_HEADING_INLINE = /^<h([1-4])(?:\s+[^<>]*)?>([\s\S]*?)<\/h\1>\s*$/i;
    const RE_HTML_HEADING_OPEN = /^<h([1-4])(?:\s+[^<>]*)?>$/i;
    const indentWidth = (ws) => String(ws || "").replace(/\t/g, "  ").length;

    function parseList(startIdx, baseIndent) {
      const firstM = RE_LIST_ITEM.exec(lines[startIdx]);
      const ord = !!(firstM && firstM[3]), startLn = startIdx + 1, lis = [];
      let idx = startIdx;
      while (idx < lines.length) {
        const lm = RE_LIST_ITEM.exec(lines[idx]);
        if (!lm) break;
        const ind = indentWidth(lm[1]), isOrd = !!lm[3];
        if (ind !== baseIndent || isOrd !== ord) break;
        const itemLn = idx + 1;
        let textBuf = [lm[4].trim()];
        const chunks = [];
        const flushText = () => {
          if (textBuf.length) { chunks.push(formatInlineMd(textBuf.join(" "))); textBuf = []; }
        };
        idx++;
        while (idx < lines.length) {
          const cur = lines[idx], curTrim = cur.trim();
          if (!curTrim) break;
          const nextLm = RE_LIST_ITEM.exec(cur);
          if (nextLm) {
            const subInd = indentWidth(nextLm[1]);
            if (subInd > baseIndent) {
              flushText();
              const sub = parseList(idx, subInd);
              chunks.push(sub.html);
              idx = sub.nextIdx;
              continue;
            }
            break;
          }
          const leadWs = /^([ \t]*)/.exec(cur)[1];
          const contInd = indentWidth(leadWs);
          if (contInd >= baseIndent + 2 && !RE_BLOCK_START.test(curTrim)) {
            textBuf.push(curTrim);
            idx++;
            continue;
          }
          break;
        }
        flushText();
        lis.push(`<li data-line="${itemLn}">${chunks.join("")}</li>`);
      }
      const tag = ord ? "ol" : "ul";
      return { html: `<${tag} data-line="${startLn}">${lis.join("")}</${tag}>`, nextIdx: idx };
    }

    while (i < lines.length) {
      const line = lines[i], trim = line.trim(), ln = i + 1;
      if (!trim) { i++; continue; }
      if (/^(?:```|~~~)/.test(trim)) {
        const fence = trim.slice(0, 3), buf = [];
        for (i++; i < lines.length && !lines[i].trim().startsWith(fence); i++) buf.push(lines[i]);
        if (i < lines.length) i++;
        out.push(`<pre data-line="${ln}"><code>${esc(buf.join("\n"))}</code></pre>`); continue;
      }
      const htmlHm = RE_HTML_HEADING_INLINE.exec(trim);
      if (htmlHm) {
        const lv = Math.min(4, Math.max(1, Number(htmlHm[1]) || 1));
        const idAttr = idPrefix ? ` id="${esc(idPrefix)}${ln}"` : "";
        const lnTag = hideLineTags ? "" : `<span class="md-ln-tag">L${ln}</span>`;
        out.push(`<h${lv}${idAttr} data-line="${ln}">${formatInlineMd(htmlHm[2].trim())}${lnTag}</h${lv}>`);
        i++;
        continue;
      }
      const htmlHOpen = RE_HTML_HEADING_OPEN.exec(trim);
      if (htmlHOpen) {
        const lv = Math.min(4, Math.max(1, Number(htmlHOpen[1]) || 1));
        const closeRe = new RegExp(`^<\\/h${lv}>$`, "i");
        let endH = -1;
        for (let k = i + 1; k < Math.min(lines.length, i + 7); k++) {
          if (closeRe.test(lines[k].trim())) { endH = k; break; }
        }
        if (endH > i) {
          const innerTxt = lines.slice(i + 1, endH).map((s) => s.trim()).filter(Boolean).join(" ");
          const idAttr = idPrefix ? ` id="${esc(idPrefix)}${ln}"` : "";
          const lnTag = hideLineTags ? "" : `<span class="md-ln-tag">L${ln}</span>`;
          out.push(`<h${lv}${idAttr} data-line="${ln}">${formatInlineMd(innerTxt)}${lnTag}</h${lv}>`);
          i = endH + 1;
          continue;
        }
      }
      if (isSafeStandaloneMediaHtmlLine(trim)) { i++; continue; }
      const hm = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trim);
      if (hm) {
        const lv = Math.min(4, hm[1].length);
        const idAttr = idPrefix ? ` id="${esc(idPrefix)}${ln}"` : "";
        const lnTag = hideLineTags ? "" : `<span class="md-ln-tag">L${ln}</span>`;
        out.push(`<h${lv}${idAttr} data-line="${ln}">${formatInlineMd(hm[2])}${lnTag}</h${lv}>`);
        i++;
        continue;
      }
      if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trim)) { out.push(`<hr data-line="${ln}">`); i++; continue; }
      if (trim.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        const head = splitCells(line), rows = [];
        for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes("|"); i++) rows.push({ ln: i + 1, cells: splitCells(lines[i]) });
        out.push(`<table data-line="${ln}"><thead><tr>${head.map((c) => `<th>${formatInlineMd(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr data-line="${r.ln}">${r.cells.map((c) => `<td>${formatInlineMd(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`); continue;
      }
      if (/^>\s?/.test(trim)) { const ql = []; while (i < lines.length && /^>\s?/.test(lines[i].trim())) ql.push(lines[i++].trim().replace(/^>\s?/, "")); out.push(`<blockquote data-line="${ln}"><p>${formatInlineMd(ql.join(" "))}</p></blockquote>`); continue; }
      const lm = RE_LIST_ITEM.exec(line);
      if (lm) {
        const parsed = parseList(i, indentWidth(lm[1]));
        out.push(parsed.html);
        i = parsed.nextIdx;
        continue;
      }
      const plLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(?:```|~~~|#{1,6}\s|>\s?|(?:[-*+]|\d+\.)\s|(?:-{3,}|\*{3,}|_{3,})$)/.test(lines[i].trim()) &&
        !RE_HTML_HEADING_INLINE.test(lines[i].trim()) &&
        !RE_HTML_HEADING_OPEN.test(lines[i].trim()) &&
        !isSafeStandaloneMediaHtmlLine(lines[i].trim())
      ) {
        if (lines[i].includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) break;
        plLines.push(lines[i++].trim());
      }
      out.push(`<p data-line="${ln}">${formatInlineMd(plLines.join(" "))}</p>`);
    }
    let bodyHtml;
    if (lines.length > 200 && !ro.disableSectionCv) {
      const secs = [];
      let cur = [];
      for (const blk of out) {
        if (/^<h[12]\b/.test(blk) && cur.length) {
          secs.push(`<div class="md-section-cv">${cur.join("\n")}</div>`);
          cur = [blk];
        } else {
          cur.push(blk);
        }
      }
      if (cur.length) secs.push(`<div class="md-section-cv">${cur.join("\n")}</div>`);
      bodyHtml = secs.join("\n");
    } else {
      bodyHtml = out.join("\n");
    }
    return ro.unwrap ? bodyHtml : `<div class="md-reader">${bodyHtml}</div>`;
  }

  function hasOversizedSourceLine(raw, maxLen) {
    const limit = Number(maxLen) > 0 ? Math.round(Number(maxLen)) : LARGE_SOURCE_LINE_CHARS;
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

  function isLargeSourceText(raw) {
    const s = String(raw == null ? "" : raw);
    return s.length > LARGE_SOURCE_BYTES || hasOversizedSourceLine(s, LARGE_SOURCE_LINE_CHARS);
  }

  function normalizeCodeFamily(family) {
    const raw = String(family || "").trim().toLowerCase();
    if (raw === "py" || raw === "pyi" || raw === "python3") return "python";
    if (raw === "js" || raw === "jsx" || raw === "mjs" || raw === "cjs") return "javascript";
    if (raw === "ts" || raw === "tsx" || raw === "mts" || raw === "cts") return "typescript";
    if (raw === "rs") return "rust";
    if (raw === "sh" || raw === "bash" || raw === "zsh") return "shell";
    if (raw === "yml") return "yaml";
    return raw;
  }

  function tokenizeCodeSegment(seg, fam, kws) {
    const re = fam === "python"
      ? /(#.*$)|((?:[rRbBuUfF]{1,2})?(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"""[\s\S]*$|'''[\s\S]*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))|\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)\b/g
      : /^(?:shell|yaml|toml)$/.test(fam)
        ? /(#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)\b/g
        : fam === "rust"
          ? /(\/\/.*$|\/\*.*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])')|\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)\b/g
          : /(\/\/.*$|\/\*.*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)\b/g;
    let res = "", last = 0, m, expectDeclName = false;
    while ((m = re.exec(seg)) !== null) {
      const gap = seg.slice(last, m.index);
      if (gap) {
        res += esc(gap);
        if (gap.trim() !== "") expectDeclName = false;
      }
      if (m[1]) {
        res += `<span class="tok-comment">${esc(m[1])}</span>`;
        expectDeclName = false;
      } else if (m[2]) {
        res += `<span class="tok-string">${esc(m[2])}</span>`;
        expectDeclName = false;
      } else if (m[3]) {
        res += `<span class="tok-number">${esc(m[3])}</span>`;
        expectDeclName = false;
      } else if (m[4]) {
        if (expectDeclName) {
          res += `<span class="tok-title">${esc(m[4])}</span>`;
          expectDeclName = false;
        } else if (kws.has(m[4])) {
          res += `<span class="tok-keyword">${esc(m[4])}</span>`;
          expectDeclName = DECL_KWS.has(m[4]);
        } else {
          res += esc(m[4]);
          expectDeclName = false;
        }
      }
      last = m.index + m[0].length;
    }
    return last < seg.length ? res + esc(seg.slice(last)) : res;
  }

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

  function highlightCodeLine(line, family, lexState) {
    const s = String(line == null ? "" : line);
    const fam = normalizeCodeFamily(family);
    if (!s) return " ";
    if (s.length > HIGHLIGHT_MAX_LINE_CHARS) {
      if (fam === "python" && lexState) advancePyTripleState(s, lexState);
      return esc(s) || " ";
    }
    const kws = KW_SETS[fam] || KW_SETS.javascript;
    if (fam === "python") {
      if (lexState && lexState.tripleQuote) {
        const delim = lexState.tripleQuote;
        const closeIdx = s.indexOf(delim);
        if (closeIdx < 0) {
          return `<span class="tok-string">${esc(s)}</span>`;
        }
        const head = s.slice(0, closeIdx + 3);
        const tail = s.slice(closeIdx + 3);
        lexState.tripleQuote = null;
        if (tail) advancePyTripleState(tail, lexState);
        return `<span class="tok-string">${esc(head)}</span>${tail ? tokenizeCodeSegment(tail, fam, kws) : ""}` || " ";
      }
      const decM = /^(\s*)(@[A-Za-z_][\w.]*)(.*)$/.exec(s);
      if (decM) {
        if (lexState) advancePyTripleState(decM[3], lexState);
        return `${esc(decM[1])}<span class="tok-title">${esc(decM[2])}</span>${tokenizeCodeSegment(decM[3], fam, kws)}` || " ";
      }
      if (lexState) {
        const out = tokenizeCodeSegment(s, fam, kws) || " ";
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
            return `${esc(leadWs)}<span class="tok-string">${esc(beforeTrim + tq)}</span>${tokenizeCodeSegment(after, fam, kws)}` || " ";
          }
        }
      }
    }
    return tokenizeCodeSegment(s, fam, kws) || " ";
  }

  function renderSourceRowsHtml(lines, startLine, endLine, target, family, doHi) {
    const fam = normalizeCodeFamily(family);
    const lexState = doHi && fam === "python" ? { tripleQuote: null } : null;
    if (lexState && startLine > 1) {
      for (let pre = 0; pre < startLine - 1; pre++) {
        advancePyTripleState(lines[pre], lexState);
      }
    }
    const rows = [];
    for (let idx = startLine - 1; idx < endLine; idx++) {
      const ln = idx + 1;
      rows.push(`<tr data-line="${ln}"${ln === target ? ' class="src-row-target"' : ""}><td class="src-ln">${ln}</td><td class="src-code">${doHi ? highlightCodeLine(lines[idx], family, lexState) : (esc(lines[idx]) || " ")}</td></tr>`);
    }
    return rows.join("");
  }

  function renderSourceSentinelHtml(kind, winStart, winEnd, total) {
    if (kind === "prev" && winStart > 1) {
      return `<div class="code-scroll-sentinel is-top" data-code-sentinel="prev"><span>Lines 1&ndash;${fmtNum(winStart - 1)} above &middot; Scroll up to load automatically</span><button type="button" class="code-scroll-link" data-code-pager="prev">Load to line 1</button></div>`;
    }
    if (kind === "next" && winEnd < total) {
      return `<div class="code-scroll-sentinel is-bottom" data-code-sentinel="next"><span>Showing through line ${fmtNum(winEnd)} of ${fmtNum(total)} &middot; Scroll to load more</span><button type="button" class="code-scroll-link" data-code-pager="all">Load all ${fmtNum(total)} lines</button></div>`;
    }
    return "";
  }

  function renderSourceHtml(text, targetLine, family, opts) {
    const o = opts && typeof opts === "object" ? opts : {};
    const raw = String(text == null ? "" : text).replace(/\r\n?/g, "\n");
    const target = Number(targetLine) > 0 ? Math.round(Number(targetLine)) : 0;
    if (isLargeSourceText(raw)) {
      const VZ = o.vizDoc || (global && global.VizDoc) || (typeof window !== "undefined" && window.VizDoc) || null;
      const chunks = VZ && typeof VZ.splitTextChunks === "function"
        ? VZ.splitTextChunks(raw, 65536)
        : (() => {
            const arr = [];
            for (let pos = 0; pos < raw.length; pos += 65536) arr.push(raw.slice(pos, pos + 65536));
            return arr;
          })();
      return `<div class="src-table-wrap"><pre class="src-large-pre" data-line="1">${chunks.map((ch) => `<span class="src-chunk">${esc(ch)}</span>`).join("")}</pre></div>`;
    }
    const lines = raw.split("\n"), total = lines.length;
    const eagerLimit = Number(o.eagerLines) > 0 ? Math.round(Number(o.eagerLines)) : CODE_EAGER_LINES;
    const pageSize = Number(o.pageSize) > 0 ? Math.round(Number(o.pageSize)) : CODE_PAGE_LINES;
    let winStart = Number(o.startLine) > 0 ? clamp(Math.round(Number(o.startLine)), 1, total) : 1;
    let winEnd = Number(o.endLine) > 0 ? clamp(Math.round(Number(o.endLine)), winStart, total) : total;
    if (o.endLine == null && total > eagerLimit) {
      if (target > pageSize - 100) {
        winStart = Math.max(1, target - Math.floor(pageSize * 0.3));
        winEnd = Math.min(total, winStart + pageSize - 1);
      } else {
        winStart = 1;
        winEnd = Math.min(total, pageSize);
      }
    }
    const rowsHtml = renderSourceRowsHtml(lines, winStart, winEnd, target, family, true);
    const prevBar = renderSourceSentinelHtml("prev", winStart, winEnd, total);
    const nextBar = renderSourceSentinelHtml("next", winStart, winEnd, total);
    return `<div class="src-table-wrap">${prevBar}<table class="src-table"><tbody>${rowsHtml}</tbody></table>${nextBar}</div>`;
  }

  function computeLiveSccSummary(dossier, includeDocLinks) {
    const k = (dossier && dossier.kpis) || {}, ce = (dossier && dossier.edges && dossier.edges.code) || [], de = (dossier && dossier.edges && dossier.edges.doc) || [];
    const codeCycles = k.codeCycles != null ? Number(k.codeCycles) : (ce.some((e) => e && e.cyc) ? 1 : 0);
    const docCycles = k.docLinkCycles != null ? Number(k.docLinkCycles) : (de.some((e) => e && e.cyc) ? 1 : 0);
    const activeCycles = includeDocLinks ? codeCycles + docCycles : codeCycles, isClean = activeCycles === 0;
    const label = !includeDocLinks
      ? (codeCycles === 0 ? `Code Graph: Pure DAG (0 cycles)${docCycles > 0 ? ` · ${docCycles} doc loop${pl(docCycles)} isolated` : ""}` : `Code Graph: ${codeCycles} code cycle SCC${pl(codeCycles)}`)
      : activeCycles === 0 ? "Combined Graph: 0 cycles"
      : codeCycles === 0 ? `Doc Links On: ${docCycles} doc-link cycle${pl(docCycles)} (0 code cycles)`
      : `Combined Graph: ${activeCycles} cycle${pl(activeCycles)} (${codeCycles} code + ${docCycles} doc)`;
    return { codeCycles, docCycles, activeCycles, label, isClean };
  }

  function isCycleAnnotation(ann) {
    if (!ann || typeof ann !== "object") return false;
    const id = String(ann.id || "");
    if (id === "code-cycles" || id === "h-code-cycles") return true;
    if (/doc[-_\s]?loop|doc[-_\s]?link/i.test(id)) return false;
    const text = `${id} ${String(ann.title || "")}`;
    if (/\b0\s+(?:code\s+)?cycles?\b/i.test(text)) return false;
    return /cycle|scc/i.test(text);
  }

  function extractCodeCycleSccs(dossier) {
    if (!dossier || typeof dossier !== "object") return [];
    const rawFiles = Array.isArray(dossier.files) ? dossier.files : [];
    const rawEdges = (dossier.edges && Array.isArray(dossier.edges.code)) ? dossier.edges.code : [];
    if (!rawEdges.length) return [];

    const fileByIdx = new Map();
    rawFiles.forEach((f, idx) => {
      if (!f) return;
      const key = f.i != null ? f.i : idx;
      fileByIdx.set(key, f);
    });

    const nodeSet = new Set();
    const adjSets = new Map();
    const selfLoops = new Set();
    const validEdges = [];

    for (let i = 0; i < rawEdges.length; i++) {
      const e = rawEdges[i];
      if (!e || e.f == null || e.t == null) continue;
      const u = Number(e.f), v = Number(e.t);
      if (!Number.isFinite(u) || !Number.isFinite(v)) continue;
      nodeSet.add(u);
      nodeSet.add(v);
      if (u === v) selfLoops.add(u);
      if (!adjSets.has(u)) adjSets.set(u, new Set());
      adjSets.get(u).add(v);
      validEdges.push({
        f: u,
        t: v,
        k: e.k ? String(e.k) : "imports",
        w: e.w != null ? Number(e.w) || 1 : 1,
        cyc: e.cyc != null ? Number(e.cyc) : 0,
        privatePiercing: !!e.privatePiercing,
      });
    }
    if (!validEdges.length) return [];

    const sortedNodes = Array.from(nodeSet).sort((a, b) => a - b);
    const adj = new Map();
    for (const u of sortedNodes) {
      const ns = adjSets.get(u);
      adj.set(u, ns ? Array.from(ns).sort((a, b) => a - b) : []);
    }

    // Iterative Tarjan SCC (zero recursion — safe on 4,000+ file repositories)
    const indexMap = new Map();
    const lowlinkMap = new Map();
    const onStack = new Set();
    const tarjanStack = [];
    let nextIndex = 0;
    const rawSccs = [];

    for (let ni = 0; ni < sortedNodes.length; ni++) {
      const startNode = sortedNodes[ni];
      if (indexMap.has(startNode)) continue;

      const callStack = [{ v: startNode, iter: 0 }];
      indexMap.set(startNode, nextIndex);
      lowlinkMap.set(startNode, nextIndex);
      nextIndex += 1;
      tarjanStack.push(startNode);
      onStack.add(startNode);

      while (callStack.length > 0) {
        const frame = callStack[callStack.length - 1];
        const v = frame.v;
        const neighbors = adj.get(v) || [];
        if (frame.iter < neighbors.length) {
          const w = neighbors[frame.iter++];
          if (!indexMap.has(w)) {
            indexMap.set(w, nextIndex);
            lowlinkMap.set(w, nextIndex);
            nextIndex += 1;
            tarjanStack.push(w);
            onStack.add(w);
            callStack.push({ v: w, iter: 0 });
          } else if (onStack.has(w)) {
            const wIdx = indexMap.get(w);
            if (wIdx < lowlinkMap.get(v)) lowlinkMap.set(v, wIdx);
          }
        } else {
          if (lowlinkMap.get(v) === indexMap.get(v)) {
            const comp = [];
            while (tarjanStack.length > 0) {
              const w = tarjanStack.pop();
              onStack.delete(w);
              comp.push(w);
              if (w === v) break;
            }
            if (comp.length >= 2 || (comp.length === 1 && selfLoops.has(comp[0]))) {
              rawSccs.push(comp);
            }
          }
          callStack.pop();
          if (callStack.length > 0) {
            const parent = callStack[callStack.length - 1].v;
            const vLow = lowlinkMap.get(v);
            if (vLow < lowlinkMap.get(parent)) lowlinkMap.set(parent, vLow);
          }
        }
      }
    }

    const resolveFile = (idx) =>
      fileByIdx.get(idx) || { i: idx, path: `#${idx}`, name: `#${idx}`, packageId: "", group: "", loc: 0 };

    const built = rawSccs.map((comp) => {
      const fileIdxSet = new Set(comp);
      const inDegByIdx = new Map();
      const outDegByIdx = new Map();
      for (const fi of comp) {
        inDegByIdx.set(fi, 0);
        outDegByIdx.set(fi, 0);
      }
      const edges = [];
      for (let ei = 0; ei < validEdges.length; ei++) {
        const e = validEdges[ei];
        if (!fileIdxSet.has(e.f) || !fileIdxSet.has(e.t)) continue;
        outDegByIdx.set(e.f, (outDegByIdx.get(e.f) || 0) + 1);
        inDegByIdx.set(e.t, (inDegByIdx.get(e.t) || 0) + 1);
        edges.push({
          f: e.f,
          t: e.t,
          k: e.k,
          w: e.w,
          cyc: 1,
          privatePiercing: e.privatePiercing,
          fromFile: resolveFile(e.f),
          toFile: resolveFile(e.t),
        });
      }
      edges.sort((a, b) =>
        String(a.fromFile.path || "").localeCompare(String(b.fromFile.path || "")) ||
        String(a.toFile.path || "").localeCompare(String(b.toFile.path || "")) ||
        String(a.k || "").localeCompare(String(b.k || ""))
      );

      const filesList = comp.map((fi) => resolveFile(fi)).sort((a, b) => {
        const degA = (inDegByIdx.get(a.i) || 0) + (outDegByIdx.get(a.i) || 0);
        const degB = (inDegByIdx.get(b.i) || 0) + (outDegByIdx.get(b.i) || 0);
        return (
          degB - degA ||
          (Number(b.loc) || 0) - (Number(a.loc) || 0) ||
          String(a.path || "").localeCompare(String(b.path || ""))
        );
      });
      const fileIdxs = filesList.map((f) => f.i);
      const pkgSet = new Set();
      let firstPath = "";
      for (const f of filesList) {
        const pkg = f.packageId || f.group || "";
        if (pkg) pkgSet.add(String(pkg));
        const p = String(f.path || "");
        if (!firstPath || p < firstPath) firstPath = p;
      }
      const packages = Array.from(pkgSet).sort((a, b) => a.localeCompare(b));
      return {
        id: "",
        rank: 0,
        fileIdxs,
        fileIdxSet,
        files: filesList,
        inDegByIdx,
        outDegByIdx,
        edges,
        packages,
        size: filesList.length,
        edgeCount: edges.length,
        _firstPath: firstPath,
      };
    });

    built.sort((a, b) =>
      b.size - a.size ||
      b.edgeCount - a.edgeCount ||
      a._firstPath.localeCompare(b._firstPath)
    );

    return built.map((scc, idx) => ({
      id: `code-scc-${idx + 1}`,
      rank: idx + 1,
      fileIdxs: scc.fileIdxs,
      fileIdxSet: scc.fileIdxSet,
      files: scc.files,
      inDegByIdx: scc.inDegByIdx,
      outDegByIdx: scc.outDegByIdx,
      edges: scc.edges,
      packages: scc.packages,
      size: scc.size,
      edgeCount: scc.edgeCount,
    }));
  }

  const CYCLE_LOOP_MAX_STEPS = 12;

  function findRepresentativeCycleLoop(scc, focusFileIdx) {
    if (!scc || !Array.isArray(scc.files) || !scc.files.length || !Array.isArray(scc.edges) || !scc.edges.length) {
      return [];
    }
    const fileByIdx = new Map();
    for (const f of scc.files) if (f) fileByIdx.set(f.i, f);
    const hasFocus = focusFileIdx != null && fileByIdx.has(focusFileIdx);
    const startIdx = hasFocus ? focusFileIdx : scc.files[0].i;

    const adjMap = new Map();
    for (const e of scc.edges) {
      if (!e || e.f == null || e.t == null) continue;
      if (!adjMap.has(e.f)) adjMap.set(e.f, new Set());
      adjMap.get(e.f).add(e.t);
    }
    const degreeOf = (fi) =>
      ((scc.inDegByIdx && scc.inDegByIdx.get(fi)) || 0) + ((scc.outDegByIdx && scc.outDegByIdx.get(fi)) || 0);
    const sortedAdj = new Map();
    for (const [u, ns] of adjMap.entries()) {
      sortedAdj.set(
        u,
        Array.from(ns).sort((a, b) => {
          const fa = fileByIdx.get(a), fb = fileByIdx.get(b);
          return degreeOf(b) - degreeOf(a) || String((fa && fa.path) || "").localeCompare(String((fb && fb.path) || ""));
        })
      );
    }

    const startNeighbors = sortedAdj.get(startIdx) || [];
    if (startNeighbors.includes(startIdx)) {
      const sf = fileByIdx.get(startIdx);
      return sf ? [sf, sf] : [];
    }

    // BFS shortest directed closed cycle startIdx -> ... -> startIdx
    const parent = new Map();
    const visited = new Set();
    const queue = [];
    for (const nb of startNeighbors) {
      if (!visited.has(nb)) {
        visited.add(nb);
        parent.set(nb, startIdx);
        queue.push(nb);
      }
    }

    let foundPrev = null;
    for (let qi = 0; qi < queue.length && foundPrev == null; qi++) {
      const u = queue[qi];
      const nexts = sortedAdj.get(u) || [];
      for (let ni = 0; ni < nexts.length; ni++) {
        const w = nexts[ni];
        if (w === startIdx) {
          foundPrev = u;
          break;
        }
        if (!visited.has(w)) {
          visited.add(w);
          parent.set(w, u);
          queue.push(w);
        }
      }
    }

    if (foundPrev == null) {
      const sf = fileByIdx.get(startIdx);
      return sf ? [sf] : [];
    }

    const chainIdxs = [startIdx];
    let cur = foundPrev;
    const guard = scc.files.length + 2;
    for (let step = 0; cur != null && cur !== startIdx && step < guard; step++) {
      chainIdxs.push(cur);
      cur = parent.get(cur);
    }
    chainIdxs.push(startIdx);
    chainIdxs.reverse();

    const fullRecords = chainIdxs.map((fi) => fileByIdx.get(fi)).filter(Boolean);
    if (fullRecords.length <= CYCLE_LOOP_MAX_STEPS + 1) return fullRecords;
    const capped = fullRecords.slice(0, CYCLE_LOOP_MAX_STEPS).concat(fullRecords[fullRecords.length - 1]);
    capped.omittedSteps = fullRecords.length - (CYCLE_LOOP_MAX_STEPS + 1);
    return capped;
  }

  // ── Interactive Dossier Shell (`mount`) ───────────────────────────────────

  function mount(dossier, opts) {
    if (!dossier || typeof document === "undefined") return null;
    const o = opts || {}, $ = (id) => document.getElementById(id);
    const Shell = o.atlasShell || global.AtlasShell, VC = o.vizCanvas || getVizCanvas(), TD = o.tooltipDock || global.TooltipDock;
    const PR = o.plateRegistry || global.PlateRegistry, VZ = o.vizDoc || global.VizDoc, CR = o.codeRiver || global.CodeRiver;
    const DP = o.dossierPlates || global.VizzDossierPlates, CM = o.canvasMotion || global.CanvasMotion;
    const DepsAppMod = getDepsApp(o.depsApp);
    const DepsPlatesMod =
      o.depsPlates ||
      (global && global.VizzDepsPlates && typeof global.VizzDepsPlates === "object" && global.VizzDepsPlates) ||
      (typeof window !== "undefined" && window.VizzDepsPlates && typeof window.VizzDepsPlates === "object" && window.VizzDepsPlates) ||
      null;
    const hasDeps = hasExternalDeps(dossier);
    const activeBands = getActiveBands(dossier);
    const activeViews = getActiveViews(dossier);
    const activeViewById = new Map(activeViews.map((v) => [v.id, v]));
    const activeViewsByBand = new Map(activeBands.map((b) => [b.id, activeViews.filter((v) => v.bandId === b.id)]));
    const canMotion = !!(CM && typeof CM.createStageCompositor === "function" && typeof requestAnimationFrame === "function" && typeof cancelAnimationFrame === "function");

    const cleanups = [];
    let disposed = false;
    const addListener = (target, ev, fn, opt) => {
      if (!target || typeof target.addEventListener !== "function") return;
      target.addEventListener(ev, fn, opt);
      cleanups.push(() => { if (typeof target.removeEventListener === "function") target.removeEventListener(ev, fn, opt); });
    };

    const files = Array.isArray(dossier.files) ? dossier.files : [], packages = Array.isArray(dossier.packages) ? dossier.packages : [];
    const seams = Array.isArray(dossier.seams) ? dossier.seams : [], docsCatalog = Array.isArray(dossier.docsCatalog) ? dossier.docsCatalog : [];
    const annotations = Array.isArray(dossier.annotations) ? dossier.annotations : [];
    const overlay = dossier.overlay || null, repo = dossier.repo || {}, kpis = dossier.kpis || {};
    const filesByIdx = new Map(), filesByPath = new Map(), docsByPath = new Map(), pkgById = new Map(), annById = new Map(), pathToAnns = new Map(), summaryPreviews = new Map();

    files.forEach((f, idx) => { filesByIdx.set(f.i != null ? f.i : idx, f); if (f.path) filesByPath.set(f.path, f); });
    docsCatalog.forEach((d) => { if (d && d.path) docsByPath.set(d.path, d); });
    packages.forEach((p) => { if (p && p.id) pkgById.set(p.id, p); });
    annotations.forEach((ann, idx) => {
      if (!ann || !ann.id) return;
      const entry = { ann, num: idx + 1 };
      annById.set(ann.id, entry);
      for (const tp of Array.isArray(ann.targets) ? ann.targets : []) { if (!pathToAnns.has(tp)) pathToAnns.set(tp, []); pathToAnns.get(tp).push(entry); }
    });

    let searchIndex = buildSearchIndex(dossier, { depsApp: DepsAppMod });
    const codeCycleSccs = extractCodeCycleSccs(dossier);
    const codeCycleSccByFileIdx = new Map();
    codeCycleSccs.forEach((scc, si) => {
      for (const fi of scc.fileIdxs) codeCycleSccByFileIdx.set(fi, si);
    });
    let contentWarmEpoch = 0;
    const hasPopulation = !!(dossier.population && dossier.population.metrics && dossier.population.breakdown);

    const ghInit = dossier.gitHistory || {};
    let timeMinTs = Number.isFinite(Number(ghInit.firstCommitTs)) && Number(ghInit.firstCommitTs) > 0 ? Number(ghInit.firstCommitTs) : Infinity;
    let timeMaxTs = Number.isFinite(Number(ghInit.lastCommitTs)) && Number(ghInit.lastCommitTs) > 0 ? Number(ghInit.lastCommitTs) : -Infinity;
    for (const f of files) {
      if (!f) continue;
      for (const ts of [f.bornTs, f.modTs]) {
        if (Number.isFinite(ts) && ts > 0) {
          if (ts < timeMinTs) timeMinTs = ts;
          if (ts > timeMaxTs) timeMaxTs = ts;
        }
      }
    }
    if (!Number.isFinite(timeMinTs) || !Number.isFinite(timeMaxTs) || timeMaxTs <= timeMinTs) {
      timeMinTs = 0;
      timeMaxTs = 0;
    }

    const cloneLodRules = (presetKey) => {
      const presets = VZ && VZ.LOD_PRESETS ? VZ.LOD_PRESETS : null;
      const src = (presets && (presets[presetKey] || presets.retina) && (presets[presetKey] || presets.retina).rules) || {
        title: { sketchPhysPx: 1.5, textPhysPx: 3.6 },
        frontmatter: { sketchPhysPx: 1.8, textPhysPx: 4.0 },
        heading: { sketchPhysPx: 1.6, textPhysPx: 4.0 },
        codeLandmark: { sketchPhysPx: 1.6, textPhysPx: 3.8 },
        table: { sketchPhysPx: 2.0, textPhysPx: 4.2 },
        diagram: { sketchPhysPx: 4.0, textPhysPx: 4.6 },
        prose: { sketchPhysPx: 1.6, textPhysPx: 4.4 },
        code: { sketchPhysPx: 1.6, textPhysPx: 7.6 },
      };
      const out = {};
      for (const spec of LOD_ELEMENT_SPECS) {
        const r = src[spec.key] || { sketchPhysPx: 1.6, textPhysPx: 4.0 };
        out[spec.key] = { sketchPhysPx: Number(r.sketchPhysPx) || 1.6, textPhysPx: Number(r.textPhysPx) || 4.0 };
      }
      return out;
    };

    const getStorage = () => {
      try {
        if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
        if (typeof globalThis !== "undefined" && globalThis.localStorage) return globalThis.localStorage;
      } catch (_err) { /* ignore opaque origin / private mode */ }
      return null;
    };
    const buildDefaultViewPrefs = () => {
      const m = {};
      for (const v of activeViews) m[v.id] = !!v.defaultOpen;
      return m;
    };
    const loadViewPrefs = () => {
      const prefs = buildDefaultViewPrefs();
      const st = getStorage();
      if (!st || typeof st.getItem !== "function") return prefs;
      try {
        const raw = st.getItem(VIEW_PREFS_STORAGE_KEY);
        if (!raw) return prefs;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          for (const v of activeViews) {
            if (typeof parsed[v.id] === "boolean") prefs[v.id] = parsed[v.id];
          }
        }
      } catch (_err) { /* ignore corrupt JSON */ }
      return prefs;
    };
    const saveViewPrefs = () => {
      const st = getStorage();
      if (!st || typeof st.setItem !== "function") return;
      try { st.setItem(VIEW_PREFS_STORAGE_KEY, JSON.stringify(state.openViews)); } catch (_err) { /* ignore quota */ }
    };
    const loadSidebarCollapsed = () => {
      const st = getStorage();
      if (!st || typeof st.getItem !== "function") return false;
      try {
        const raw = st.getItem(SIDEBAR_STORAGE_KEY);
        return raw === "1" || raw === "true";
      } catch (_err) { return false; }
    };
    const saveSidebarCollapsed = () => {
      const st = getStorage();
      if (!st || typeof st.setItem !== "function") return;
      try { st.setItem(SIDEBAR_STORAGE_KEY, state.sidebarCollapsed ? "1" : "0"); } catch (_err) { /* ignore */ }
    };

    const hasInitCategories = !!(ghInit.river && Array.isArray(ghInit.river.categorySeries) && ghInit.river.categorySeries.length > 0);
    const hasInitLanguages = !!(ghInit.river && Array.isArray(ghInit.river.languageSeries) && ghInit.river.languageSeries.length > 0);
    const initPrCount = (ghInit.prLineage && Array.isArray(ghInit.prLineage.prs)) ? ghInit.prLineage.prs.length : 0;
    const initShockwaveCount = Array.isArray(dossier.shockwaves)
      ? dossier.shockwaves.filter((sw) => sw && sw.idx != null && sw.idx >= 0).length
      : 0;
    const state = {
      showReviewLens: true, selectedPackageId: null, hoveredPackageId: null, hoveredAnnotationId: null, selectedAnnotationId: null, hoveredNoteY: null,
      measure: hasPopulation ? "bytes" : "loc", showIgnored: true, band1Lens: "summary", treemapPath: "",
      detailsOpen: false, expandedFamilies: new Set(), expandedMore: new Set(), hoveredFamilyId: null,
      locScope: "code", locSortCol: "code", locSortDir: "desc", locExpandedKeys: new Set(), locShowAll: false,
      readmeExpanded: true,
      openViews: loadViewPrefs(),
      activeViewId: "overview_population",
      sidebarCollapsed: loadSidebarCollapsed(),
      sidebarMobileOpen: false,
      band2Lens: "arch_blueprint", band3Lens: "complexity_terrain", band4Lens: "mnemonic_wall", band5Lens: "bowtie_loom", band6Lens: "subsystem_mini_rivers",
      terrainYAxis: "coupling",
      includeAllRoles: false, postureFilter: "all", colorAxis: "filetype", lodMode: "retina",
      timePlayheadT: 1, timeCutoffTs: null, timePlaying: false,
      viewZoom: 1, panX: 0, panY: 0, focusedBayId: null, focusedBayLabel: "", focusedBayCount: 0,
      includeHarness: false, includeFixtures: false,
      edgeLayers: Object.fromEntries(EDGE_LAYERS.map((l) => [l.id, l.defaultOn])),
      focusedFileIdx: null, riverMode: "silhouette", riverMetric: hasInitCategories ? "categories" : (hasInitLanguages ? "languages" : "cumulative"), miniRiverMetric: "cumulative", riverSoloId: null,
      riverHoverBucket: null, riverHoverSeries: null,
      showRiverPrs: initPrCount > 0, riverPrCap: 250, showRiverShockwaves: initShockwaveCount > 0,
      hoveredRiverPrId: null, pinnedRiverPrId: null, hoveredRiverPrFilePath: null,
      commitsShowAll: false, expandedCommitIds: new Set(),
      readerRailMode: "ribbon", lodDrawerOpen: false, lodPreset: "retina", lodRules: cloneLodRules("retina"),
      modalBand: null, modalView: null,
    };
    const isViewOpen = (viewId) => !!(state.openViews && state.openViews[viewId]);

    // Optional live local file fallback when served over HTTP alongside a `/api/file` endpoint
    const hostWin = typeof window !== "undefined" && window ? window : global;
    const customProviderFn =
      typeof o.contentProvider === "function"
        ? o.contentProvider
        : hostWin && typeof hostWin.AtlasContentProvider === "function"
          ? (relPath) => hostWin.AtlasContentProvider(relPath)
          : global && typeof global.AtlasContentProvider === "function"
            ? (relPath) => global.AtlasContentProvider(relPath)
            : null;
    const liveApiBase =
      customProviderFn
        ? null
        : typeof o.liveApiBase === "string" && o.liveApiBase.trim()
          ? o.liveApiBase.trim()
          : hostWin && typeof hostWin.__VIZZ_LIVE_API__ === "string" && hostWin.__VIZZ_LIVE_API__.trim()
            ? hostWin.__VIZZ_LIVE_API__.trim()
            : global && typeof global.__VIZZ_LIVE_API__ === "string" && global.__VIZZ_LIVE_API__.trim()
              ? global.__VIZZ_LIVE_API__.trim()
              : null;
    const depsLiveApiBase =
      typeof o.liveApiBase === "string" && o.liveApiBase.trim()
        ? o.liveApiBase.trim()
        : hostWin && typeof hostWin.__VIZZ_DEPS_LIVE_API__ === "string" && hostWin.__VIZZ_DEPS_LIVE_API__.trim()
          ? hostWin.__VIZZ_DEPS_LIVE_API__.trim()
          : global && typeof global.__VIZZ_DEPS_LIVE_API__ === "string" && global.__VIZZ_DEPS_LIVE_API__.trim()
            ? global.__VIZZ_DEPS_LIVE_API__.trim()
            : hostWin && typeof hostWin.__VIZZ_LIVE_API__ === "string" && hostWin.__VIZZ_LIVE_API__.trim()
              ? hostWin.__VIZZ_LIVE_API__.trim()
              : global && typeof global.__VIZZ_LIVE_API__ === "string" && global.__VIZZ_LIVE_API__.trim()
                ? global.__VIZZ_LIVE_API__.trim()
                : null;
    const hasLiveContentBackend = !!(customProviderFn || liveApiBase);
    let liveFileApiEnabled =
      !hasLiveContentBackend &&
      typeof window !== "undefined" &&
      typeof fetch === "function" &&
      window.location &&
      (window.location.protocol === "http:" || window.location.protocol === "https:");
    const liveFileCache = new Map();
    async function fetchLiveFileText(relPath) {
      if (!liveFileApiEnabled || !relPath) return null;
      if (liveFileCache.has(relPath)) return liveFileCache.get(relPath);
      try {
        const repoKey = encodeURIComponent(String(repo.name || ""));
        const url = `/api/file?repo=${repoKey}&path=${encodeURIComponent(relPath)}`;
        const res = await fetch(url);
        if (res && res.ok) {
          const ct = (res.headers && typeof res.headers.get === "function" ? res.headers.get("content-type") : "") || "";
          if (!ct.toLowerCase().includes("text/html")) {
            const txt = await res.text();
            if (typeof txt === "string") {
              liveFileCache.set(relPath, txt);
              return txt;
            }
          }
        }
        // Static servers without /api/file return 404/405/501 — disable further probes cleanly
        if (res && (res.status === 404 || res.status === 405 || res.status === 501)) {
          const apiHeader = res.headers && typeof res.headers.get === "function" ? res.headers.get("x-vizz-file-api") : null;
          if (!apiHeader) liveFileApiEnabled = false;
        }
      } catch (_err) {
        liveFileApiEnabled = false;
      }
      liveFileCache.set(relPath, null);
      return null;
    }

    function buildStructuralFallbackText(f, doc) {
      const cmt = (f && (f.family === "python" || f.family === "shell" || f.family === "yaml" || f.family === "toml" || f.family === "ruby")) ? "#" : "//";
      const lines = [
        `${cmt} Structural AST outline for ${f.path}`,
        `${cmt} Full text exceeded the offline HTML archive budget (${fmtBytes(f.bytes || 0)}, ${fmtNum(displayLines(doc || f))} lines).`,
        `${cmt} Tip: serve with a live local /api/file endpoint to inspect every tail file on demand.`,
        "",
      ];
      if (f.lead) {
        lines.push(`${cmt} Summary: ${String(f.lead).replace(/\s+/g, " ").trim()}`);
        lines.push("");
      }
      const syms = Array.isArray(f.symbols) ? f.symbols : [];
      if (syms.length) {
        lines.push(`${cmt} Parsed Symbols (${fmtNum(f.symbolCount || syms.length)} total, ${fmtNum(syms.length)} indexed):`);
        for (const s of syms) {
          if (!s || !s.n) continue;
          const span = s.e && s.e > s.l ? `L${s.l}-L${s.e}` : `L${s.l || 1}`;
          lines.push(`  [${span}] ${s.k || "symbol"} ${s.n}`);
        }
      } else if (doc && Array.isArray(doc.headings) && doc.headings.length) {
        lines.push(`${cmt} Document Outline (${doc.headings.length} headings):`);
        for (const h of doc.headings) {
          if (!h || !h.text) continue;
          lines.push(`${"#".repeat(clamp(Number(h.level) || 1, 1, 6))} ${h.text}  (L${h.line || 1})`);
        }
      } else if (Array.isArray(f.schemaKeys) && f.schemaKeys.length) {
        lines.push(`${cmt} Top-level keys: ${f.schemaKeys.join(", ")}`);
      }
      return lines.join("\n") + "\n";
    }

    const contentLoader = Shell && Shell.createContentLoader
      ? Shell.createContentLoader({
          embeddedGzBase64: () => dossier.fileContentsGzB64 || "",
          liveApiBase,
          customProvider: customProviderFn,
          fetchFn: typeof o.fetchFn === "function" ? o.fetchFn : undefined,
        })
      : null;
    const contentCacheView = {
      get: (p) => (contentLoader ? contentLoader.getCached(p) : null),
      get size() { return contentWarmEpoch; },
    };
    const vizRegistry = VZ && VZ.createRegistry ? VZ.createRegistry() : null;
    let activeLodPolicy = VZ && VZ.createLodPolicy ? VZ.createLodPolicy("retina") : null;
    const themeCtrl = Shell && Shell.createThemeController ? Shell.createThemeController({ doc: document, storageKey: "vizz-dossier-theme", defaultTheme: "light", onChange: () => repaintAllCanvases("layout") }) : null;
    if (themeCtrl && typeof themeCtrl.onFontsReady === "function") {
      themeCtrl.onFontsReady(() => repaintAllCanvases("layout"));
    }
    if (themeCtrl && typeof themeCtrl.dispose === "function") cleanups.push(() => themeCtrl.dispose());
    if (vizRegistry && typeof vizRegistry.dispose === "function") cleanups.push(() => vizRegistry.dispose());

    const getPal = () => (themeCtrl ? themeCtrl.readPalette() : (Shell && Shell.DEFAULT_PALETTES && Shell.DEFAULT_PALETTES.light) || { isDark: false, text: "#1c1917", surface: "#ffffff", accent: "#2563eb", border: "#d6d3d1" });
    const isDark = () => (themeCtrl ? themeCtrl.isDark() : false);
    const fileAccent = (f) => safeColor(f && (isDark() ? (f.colorDark || f.colorLight) : (f.colorLight || f.colorDark)), getPal().accent);
    const matHex = (m, dark) => { const t = (DP && DP.MATURITY_COLORS) || FALLBACK_MATURITY, s = dark ? t.dark : t.light; return safeColor((s && s[m]) || (s && s.unknown), "#77808a"); };
    const makeDocDesc = (f) => {
      const kind = f.family === "markdown" || f.role === "doc" ? "doc" : (/^(?:json|yaml|toml)$/.test(f.family || "") ? "data" : "code");
      const doc = f && f.path ? docsByPath.get(f.path) : null;
      return {
        id: `dossier:${f.i}:${f.path}`,
        name: f.name,
        path: f.path,
        kind,
        cat: f.category || kind,
        ft: f.family,
        loc: displayLines(f),
        bytes: f.bytes,
        lead: f.lead || "",
        symbols: Array.isArray(f.symbols) ? f.symbols : [],
        headings: doc && Array.isArray(doc.headings) ? doc.headings : [],
      };
    };

    const stageCompositors = [];
    function createStagePainter(canvasEl) {
      let comp = null;
      let lastTw = 0, lastTh = 0, destroyed = false;
      const paint = (w, h, transition, drawFn) => {
        if (destroyed) return null;
        if (!comp && canMotion && canvasEl) {
          comp = CM.createStageCompositor(canvasEl);
          if (comp) stageCompositors.push(comp);
        }
        const dpr = clamp(typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1, 1, 3);
        const tw = Math.max(1, Math.round(w * dpr)), th = Math.max(1, Math.round(h * dpr)), resized = lastTw !== tw || lastTh !== th;
        lastTw = tw; lastTh = th;
        if (comp) return comp.render({ tw, th, resized, transition: transition || "none", paint: (ctx) => { if (typeof ctx.setTransform === "function") ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return drawFn(ctx, w, h, dpr); } });
        const setup = VC && VC.setupHiDpiCanvas ? VC.setupHiDpiCanvas(canvasEl, w, h, dpr) : { ctx: canvasEl.getContext("2d"), w, h, dpr };
        if (!setup || !setup.ctx) return null;
        if (typeof setup.ctx.clearRect === "function") setup.ctx.clearRect(0, 0, setup.w, setup.h);
        return drawFn(setup.ctx, setup.w, setup.h, setup.dpr);
      };
      paint.destroy = () => {
        if (destroyed) return;
        destroyed = true;
        if (comp) {
          if (typeof comp.destroy === "function") comp.destroy();
          const idx = stageCompositors.indexOf(comp);
          if (idx >= 0) stageCompositors.splice(idx, 1);
          comp = null;
        }
      };
      return paint;
    }

    // ── Level 2: Calm 2-Slot Anchored Hover Preview Card ────────────────────
    const deckEl = $("dossier-deck");
    const workbenchShellEl = $("workbench-shell"), sidebarEl = $("atlas-sidebar"), sidebarBackdropEl = $("atlas-sidebar-backdrop");
    const hoverPanel = $("hover-panel"), htThumbCol = $("ht-thumb-col"), htThumbCanvas = $("ht-thumb-canvas"), htThumbCap = $("ht-thumb-cap");
    const htTitle = $("ht-title"), htPath = $("ht-path"), htMeta = $("ht-meta"), htActions = $("ht-actions"), htZoomBtn = $("ht-zoom-btn"), htPinBtn = $("ht-pin-btn"), htUnpinBtn = $("ht-unpin-btn");
    let hoverFilePath = null, hoverFileLine = 1, lastThumbKey = null, readerOpen = false, modalOpen = false, cycleInspectorOpen = false, snapTimer = null;
    let popSectionEl = null;

    function syncFamilyHoverDom() {
      if (!popSectionEl || typeof popSectionEl.querySelectorAll !== "function") return;
      const active = state.hoveredFamilyId;
      popSectionEl.querySelectorAll(".pop-seg[data-family], .ft-legend-item[data-family], .ft-family-row[data-family]").forEach((el) => {
        const fid = el.getAttribute("data-family");
        const match = !!active && !!fid && fid !== "other" && fid !== "__other__" && fid === active;
        el.classList.toggle("is-family-active", match);
      });
    }

    function setHoveredFamily(familyId, optsHover) {
      const ho = optsHover || {};
      const next = familyId && familyId !== "other" && familyId !== "__other__" ? String(familyId) : null;
      if (state.hoveredFamilyId === next) return;
      state.hoveredFamilyId = next;
      syncFamilyHoverDom();
      if (hasPopulation && isViewOpen("overview_population") && ho.skipPlate !== "treemap_compact") paintView("overview_population", "hover");
      if (isViewOpen("treemap_full") && ho.skipPlate !== "treemap_full") paintView("treemap_full", "hover");
    }

    function clearExternalHoverHighlights() {
      const hadPkg = !!state.hoveredPackageId;
      const hadAnn = !!state.hoveredAnnotationId || state.hoveredNoteY != null;
      const hadFam = !!state.hoveredFamilyId;
      if (!hadPkg && !hadAnn && !hadFam) return;
      state.hoveredPackageId = null;
      state.hoveredAnnotationId = null;
      state.hoveredNoteY = null;
      state.hoveredFamilyId = null;
      if (hadPkg) { syncPkgChipStates(); paintBandViews("band-architecture", "hover"); }
      if (hadAnn) { highlightMarginNote(null, false); paintBandViews("band-complexity", "hover"); if (!hadPkg) paintBandViews("band-architecture", "hover"); }
      if (hadFam) {
        syncFamilyHoverDom();
        if (hasPopulation && isViewOpen("overview_population")) paintView("overview_population", "hover");
        if (isViewOpen("treemap_full")) paintView("treemap_full", "hover");
      }
    }

    const dockCtrl = Shell && Shell.createDockController && hoverPanel
      ? Shell.createDockController({
          tooltipDock: TD, panelEl: hoverPanel, handleEscape: false, dwellMs: 55, hideDelayMs: 240, leaveHideDelayMs: 160,
          onPinChange: (pinned) => { if (htPinBtn) htPinBtn.hidden = !!pinned; },
          onVisibilityChange: (v) => {
            if (!v) {
              hoverFilePath = null; hoverFileLine = 1; lastThumbKey = null;
              if (htPinBtn) htPinBtn.hidden = false;
              clearExternalHoverHighlights();
            }
          },
        })
      : null;
    if (dockCtrl && typeof dockCtrl.dispose === "function") cleanups.push(() => dockCtrl.dispose());

    function snapHideHover() {
      if (hoverPanel) hoverPanel.classList.add("is-snap");
      if (dockCtrl) dockCtrl.hide();
      if (hoverPanel) hoverPanel.classList.remove("is-vis");
      clearExternalHoverHighlights();
      if (snapTimer != null) { clearTimeout(snapTimer); snapTimer = null; }
      const releaseSnap = () => {
        if (snapTimer != null) { clearTimeout(snapTimer); snapTimer = null; }
        if (hoverPanel) hoverPanel.classList.remove("is-snap");
      };
      if (typeof requestAnimationFrame === "function") {
        const rafId = requestAnimationFrame(releaseSnap);
        snapTimer = setTimeout(() => { if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId); releaseSnap(); }, 20);
      } else {
        snapTimer = setTimeout(releaseSnap, 0);
      }
    }
    cleanups.push(() => { if (snapTimer != null) { clearTimeout(snapTimer); snapTimer = null; } });

    function clampPanelBelowDeck(slot) {
      if (!hoverPanel || !hoverPanel.style) return;
      const dRect = deckEl && typeof deckEl.getBoundingClientRect === "function" ? deckEl.getBoundingClientRect() : null;
      const deckBottom = Math.ceil(((dRect && Number.isFinite(dRect.bottom) && dRect.bottom > 0) ? dRect.bottom : 48) + 10);
      const pRect = typeof hoverPanel.getBoundingClientRect === "function" ? hoverPanel.getBoundingClientRect() : null;
      const curY = slot && Number.isFinite(slot.y) ? slot.y : (pRect && Number.isFinite(pRect.top) ? pRect.top : deckBottom);
      const curX = slot && Number.isFinite(slot.x) ? slot.x : (pRect && Number.isFinite(pRect.left) ? pRect.left : 14);
      const effectiveTop = pRect && Number.isFinite(pRect.top) && (pRect.width > 0 || pRect.height > 0) ? Math.min(curY, pRect.top) : curY;
      if (effectiveTop < deckBottom) {
        const nextY = Math.round(curY + (deckBottom - effectiveTop));
        if (slot) slot.y = nextY;
        hoverPanel.style.transform = `translate3d(${Math.round(curX)}px, ${nextY}px, 0)`;
      }
    }

    const hitKey = (h) => (
      !h ? null
        : h.id != null ? String(h.id)
        : h.type === "treemap-cell" ? `tm:${h.cellIndex != null ? h.cellIndex : h.path}:${h.isRest ? "r" : (h.isDir ? "d" : "f")}`
        : h.type === "matrix-cell" ? `mcell:${h.fromPkg ? h.fromPkg.id : ""}:${h.toPkg ? h.toPkg.id : ""}`
        : h.type === "symbol" ? `sym:${h.file ? h.file.i : ""}:${h.symbol ? h.symbol.n : ""}:${h.line || 1}`
        : h.type === "river-subsystem" ? `rsub:${h.id || ""}:${h.sliceIdx != null ? h.sliceIdx : ""}`
        : h.type === "bay" ? `bay:${h.bayId}`
        : h.type === "annotation" && h.annotation ? `ann:${h.annotation.id}`
        : h.type === "package" && h.pkg ? `pkg:${h.pkg.id}`
        : h.type === "seam" && h.seam ? `seam:${h.seam.id}`
        : h.type === "file" && h.file ? `file:${h.file.i}`
        : null
    );
    const resolveHitPkgId = (h) => { const id = (h && h.pkg && h.pkg.id) || (h && (h.pkgId || h.packageId)); return id && pkgById.has(id) ? id : null; };
    const resolveHitFile = (h) => {
      if (!h || h.type === "bay" || h.type === "river-subsystem") return null;
      if (h.type === "treemap-cell") {
        if (h.isDir || h.isRest) return null;
        return h.file && h.file.path ? h.file : null;
      }
      if (h.type === "matrix-cell" && Array.isArray(h.topFiles)) {
        for (const tf of h.topFiles) {
          const p = tf && (tf.path || tf.from);
          if (p && filesByPath.has(p)) return filesByPath.get(p);
        }
        return null;
      }
      if (h.file && h.file.path) return h.file;
      if (h.type === "annotation" && h.annotation && Array.isArray(h.annotation.targets)) { for (const p of h.annotation.targets) if (filesByPath.has(p)) return filesByPath.get(p); }
      if (h.type === "seam" && h.seam && Array.isArray(h.seam.files)) { for (const p of h.seam.files) if (filesByPath.has(p)) return filesByPath.get(p); }
      const idx = h.fileIdx != null ? h.fileIdx : h.idx;
      return idx != null && filesByIdx.has(idx) ? filesByIdx.get(idx) : (h.path && filesByPath.has(h.path) ? filesByPath.get(h.path) : null);
    };

    const trimTrailingNl = (t) => (typeof t === "string" && t.endsWith("\n") ? t.slice(0, -1) : t);

    function renderSpecWithFormattedNote(spec) {
      if (!spec || typeof spec !== "object") return { title: "", path: "", html: "" };
      const noteText = spec.note != null && String(spec.note) !== "" ? String(spec.note) : "";
      const baseSpec = noteText ? Object.assign({}, spec, { note: undefined }) : spec;
      const rendered = VC && VC.renderTooltipSpec ? VC.renderTooltipSpec(baseSpec) : { title: spec.title || "", path: spec.path || "", html: "" };
      const bodyHtml = String(rendered.html || "").replace(/`([^`<\n]+)`/g, "<code>$1</code>");
      if (!noteText) return { title: rendered.title, path: rendered.path, html: bodyHtml };
      const sep = bodyHtml ? ' style="margin-top:5px;padding-top:4px;border-top:1px solid var(--border-subtle)"' : "";
      return {
        title: rendered.title,
        path: rendered.path,
        html: `${bodyHtml}<div class="ht-secondary ht-note"${sep}>${fmtInline(noteText)}</div>`,
      };
    }

    function buildTooltipPayload(hit) {
      if (hit.tooltipSpec || hit.spec) return renderSpecWithFormattedNote(hit.tooltipSpec || hit.spec);
      if (hit.tip && typeof hit.tip === "object") return hit.tip;
      if (hit.type === "treemap-cell" && (hit.isDir || hit.isRest || !hit.file)) {
        const cellCol = safeColor(isDark() ? (hit.colorDark || hit.colorLight) : (hit.colorLight || hit.colorDark), getPal().accent);
        if (hit.isRest) {
          return renderSpecWithFormattedNote({
            title: `Remaining items (${hit.name || "other"})`,
            path: hit.parentPath || repo.name || "root",
            badges: [{ label: "Conserved Tail", tone: "neutral" }],
            kpis: [
              { label: "Size", value: fmtBytes(hit.bytes) },
              { label: "Files", value: fmtNum(hit.files) },
              { label: "LOC", value: fmtNum(hit.loc) },
            ],
            note: "Smaller files and folders folded to keep cells legible without losing totals.",
          });
        }
        if (hit.isDir) {
          const badges = [{ label: "Folder", tone: "accent" }];
          if (hit.family) badges.push({ label: hit.family, tone: "neutral", color: cellCol });
          if (hit.gitignored) badges.push({ label: "Gitignored", tone: "warn" });
          return renderSpecWithFormattedNote({
            title: `${hit.name || "folder"}/`,
            path: hit.path || repo.name || "root",
            badges,
            kpis: [
              { label: "Size", value: fmtBytes(hit.bytes) },
              { label: "Files", value: fmtNum(hit.files) },
              { label: "LOC", value: fmtNum(hit.loc) },
            ],
            note: hit.path ? `Click to drill into ${hit.path}/ in Full Treemap.` : "Repository root directory.",
          });
        }
        const ignBadges = [{ label: hit.family || "file", tone: "neutral", color: cellCol }];
        if (hit.gitignored) ignBadges.push({ label: "Gitignored", tone: "warn" });
        return renderSpecWithFormattedNote({
          title: hit.name || hit.path || "File",
          path: hit.path || "",
          badges: ignBadges,
          kpis: [
            { label: "Size", value: fmtBytes(hit.bytes) },
            { label: "Files", value: "1" },
            { label: "LOC", value: fmtNum(hit.loc) },
          ],
          note: hit.gitignored ? "Excluded by .gitignore; counted in disk footprint without embedding file contents." : "",
        });
      }
      if (hit.type === "matrix-cell") {
        const fromNm = (hit.fromPkg && (hit.fromPkg.name || hit.fromPkg.id)) || "Source";
        const toNm = (hit.toPkg && (hit.toPkg.name || hit.toPkg.id)) || "Target";
        const cnt = Number(hit.count) || 0, priv = Number(hit.privateCount) || 0;
        const badges = [{ label: hit.isSelf ? "Internal Cohesion" : "Directed Coupling", tone: hit.isSelf ? "ok" : "accent" }];
        if (priv > 0) badges.push({ label: `${fmtNum(priv)} Private Piercing`, tone: "danger" });
        return renderSpecWithFormattedNote({
          title: hit.isSelf ? `${fromNm} (Internal)` : `${fromNm} → ${toNm}`,
          path: `${fmtNum(cnt)} directed code edge${pl(cnt)}${priv > 0 ? ` · ${fmtNum(priv)} private-piercing` : ""}`,
          badges,
          kpis: [
            { label: "Edges", value: fmtNum(cnt) },
            { label: "Private", value: fmtNum(priv) },
          ],
          rows: (Array.isArray(hit.topFiles) ? hit.topFiles : []).slice(0, 5).map((tf) => ({
            label: tf.privatePiercing ? "Private" : (tf.kind || "Import"),
            value: tf.name || `${tf.from || ""} → ${tf.to || ""}`,
          })),
          note: priv > 0
            ? "Warning: private internal symbols imported across package boundary."
            : (cnt > 0 ? "Click to open the top coupled file in the Source Reader." : "No direct code edges recorded in this direction."),
        });
      }
      if (hit.type === "symbol" && hit.symbol && hit.file) {
        const sym = hit.symbol, sf = hit.file, line = Math.max(1, Number(hit.line || sym.l) || 1);
        const span = typeof sym.e === "number" && sym.e >= line ? `${sym.e - line + 1}L` : null;
        const kpisSym = [{ label: "Line", value: `L${line}` }];
        if (span) kpisSym.push({ label: "Span", value: span });
        kpisSym.push({ label: "File LOC", value: fmtNum(displayLines(sf)) });
        return renderSpecWithFormattedNote({
          title: sym.n || "Symbol",
          path: `${sf.path}:${line}`,
          badges: [
            { label: sym.k || "symbol", tone: "accent" },
            { label: sf.family || sf.role || "code", tone: "neutral", color: fileAccent(sf) },
          ],
          kpis: kpisSym,
          note: `Click to jump directly to ${sym.n || "symbol"} at line ${line} in the Source Reader.`,
        });
      }
      if (hit.type === "river-subsystem") {
        const isDelta = state.riverMetric === "delta" || state.riverMetric === "churn";
        const unitLbl = isDelta ? "Δ LOC" : "LOC";
        return renderSpecWithFormattedNote({
          title: hit.label || hit.id || "Subsystem",
          path: `${hit.sliceLabel ? `Slice ${hit.sliceLabel} · ` : ""}${isDelta ? "Commit Churn (Δ LOC)" : "Cumulative Net LOC"}`,
          badges: [
            { label: "Mini-River", tone: "accent" },
            ...(state.riverSoloId === hit.id ? [{ label: "Soloed", tone: "ok" }] : []),
          ],
          kpis: [
            { label: unitLbl, value: fmtNum(hit.value) },
            ...(hit.sliceLabel ? [{ label: "Slice", value: String(hit.sliceLabel) }] : []),
          ],
          note: "Click card to solo or unsolo this subsystem across mini-rivers.",
        });
      }
      if (hit.type === "bay") {
        const isFocused = state.focusedBayId === hit.bayId;
        const cnt = Number(hit.fileCount) || 0;
        return renderSpecWithFormattedNote({
          title: hit.bayLabel || hit.bayId || "Subsystem Bay",
          path: `${fmtNum(cnt)} file${pl(cnt)}`,
          badges: [{ label: isFocused ? "Focused Bay" : "Subsystem Bay", tone: "accent" }],
          note: isFocused ? "Click bay header to return to all subsystem bays." : "Click bay header to semantically zoom this bay across the full contact sheet.",
        });
      }
      if (hit.type === "annotation" && hit.annotation) {
        const a = hit.annotation, pm = postureMeta(a.posture);
        return renderSpecWithFormattedNote({
          title: `${hit.annIndex ? `#${hit.annIndex} · ` : ""}${a.title || a.id}`, path: (a.targets || []).slice(0, 2).join(", ") || (a.packages || []).join(", "),
          badges: [{ label: pm.label, tone: tipTone(pm.tone) }, { label: a.provenance || "heuristic", tone: a.provenance === "curated" ? "accent" : "neutral" }, { label: a.scope || "file", tone: "neutral" }],
          rows: a.evidence ? [{ label: "Evidence", value: a.evidence }] : [], note: [a.observation, a.whyItMatters].filter(Boolean).join(" — "),
        });
      }
      if (hit.type === "seam" && hit.seam) {
        const s = hit.seam;
        return renderSpecWithFormattedNote({
          title: s.label || s.kind || "Cross-Boundary Seam", path: `${s.from} → ${s.to}`,
          badges: [{ label: s.classification || "seam", tone: tipTone(SEAM_TONE[s.classification]) }, { label: s.kind || "seam", tone: "neutral" }],
          rows: (s.files || []).slice(0, 4).map((p) => ({ label: "File", value: p })), note: s.detail || "",
        });
      }
      if (hit.type === "package" && hit.pkg) {
        const p = hit.pkg, exp = (p.exportedFiles || []).length, unexp = (p.unexportedFiles || []).length, rows = [];
        if (exp || unexp) rows.push({ label: "Exports", value: `${exp} exported · ${unexp} unexported` });
        if (p.supplyChain && p.supplyChain.coolOff) rows.push({ label: "Supply Chain", value: `${p.supplyChain.lockfile || "lock"} · ${p.supplyChain.coolOff}` });
        (p.gaps || []).slice(0, 2).forEach((g) => rows.push({ label: "Gap", value: g }));
        const pDocLoc = (Number(p.docLoc) || 0) > 0 ? Number(p.docLoc) : files.filter((f) => f && f.packageId === p.id && (f.role === "doc" || f.category === "doc")).reduce((a, f) => a + (Number(f.loc) || 0), 0);
        const pDocFiles = (Number(p.docFiles) || 0) > 0 ? Number(p.docFiles) : files.filter((f) => f && f.packageId === p.id && (f.role === "doc" || f.category === "doc")).length;
        const isDocPkg = p.ecosystem === "docs" || pDocLoc > (Number(p.sourceLoc) || 0) || ((Number(p.sourceLoc) || 0) === 0 && pDocLoc > 0);
        const pkgKpis = isDocPkg
          ? [{ label: "Doc LOC", value: fmtNum(pDocLoc) }, { label: "Docs", value: pDocFiles || 0 }, { label: "Test LOC", value: fmtNum(p.testLoc) }, { label: "Ceremony", value: `${Number(p.ceremonyRatio || 0).toFixed(1)}×` }]
          : [{ label: "Src LOC", value: fmtNum(p.sourceLoc) }, { label: "Test LOC", value: fmtNum(p.testLoc) }, { label: "Files", value: p.sourceFiles || 0 }, { label: "Ceremony", value: `${Number(p.ceremonyRatio || 0).toFixed(1)}×` }];
        return renderSpecWithFormattedNote({
          title: p.name || p.id, path: `${p.dir || p.id}${p.version ? ` · v${p.version}` : ""}`,
          badges: [{ label: p.maturity || "unrated", tone: tipTone(MATURITY_TONE[p.maturity]) }, { label: p.ecosystem || "package", tone: "neutral" }, { label: p.provenance || "measured", tone: p.provenance === "curated" ? "accent" : "neutral" }],
          kpis: pkgKpis,
          rows, note: p.summary || "",
        });
      }
      const f = resolveHitFile(hit);
      if (!f) return { title: String(hit.label || hit.title || hit.id || ""), path: String(hit.path || ""), html: "" };
      const doc = docsByPath.get(f.path), anns = state.showReviewLens ? (pathToAnns.get(f.path) || []) : [];
      const activeAnn = hit.annotation || (anns.length ? anns[0].ann : null), activeNum = hit.annIndex || (anns.length ? anns[0].num : null);
      const badges = [{ label: f.family || f.role || "file", tone: "neutral", color: fileAccent(f) }, { label: f.role || "file", tone: "neutral" }];
      if (f.role === "authored-source") badges.push({ label: f.exported ? "Exported" : "Unexported", tone: f.exported ? "ok" : "neutral" });
      if (f.isWrapper) badges.push({ label: "Wrapper", tone: "warn" });
      if (f.isMonolith) badges.push({ label: "Monolith", tone: "warn" });
      if (activeAnn && state.showReviewLens) { const pm = postureMeta(activeAnn.posture); badges.push({ label: `${activeNum ? `#${activeNum} ` : ""}${pm.label}`, tone: tipTone(pm.tone) }); }
      const linesVal = displayLines(doc || f);
      const kpisList = hit.type === "treemap-cell"
        ? [{ label: "Size", value: fmtBytes(hit.bytes != null ? hit.bytes : f.bytes) }, { label: "Lines", value: fmtNum(linesVal) }, { label: "Syms", value: fmtNum(f.symbolCount) }, { label: "In/Out", value: `${f.inCode || 0}/${f.outCode || 0}` }]
        : doc
          ? [{ label: "Lines", value: fmtNum(linesVal) }, { label: "Headings", value: (doc.headings || []).length }, { label: "In Links", value: doc.inLinks || 0 }, { label: "Out Links", value: doc.outLinks || 0 }]
          : [{ label: "Lines", value: fmtNum(linesVal) }, { label: "Syms", value: fmtNum(f.symbolCount) }, { label: "In", value: f.inCode || 0 }, { label: "Out", value: f.outCode || 0 }];
      const rows = [];
      if (hit.upstreamCount != null || hit.downstreamCount != null) {
        const upCnt = Number(hit.upstreamCount) || 0, dnCnt = Number(hit.downstreamCount) || 0;
        rows.push(
          { label: "Blast Radius (Transitive Callers)", value: `${fmtNum(upCnt)} file${pl(upCnt)}`, detail: `${fmtNum(hit.upstreamLoc || 0)} LOC` },
          { label: "Transitive Dependencies", value: `${fmtNum(dnCnt)} file${pl(dnCnt)}`, detail: `${fmtNum(hit.downstreamLoc || 0)} LOC` }
        );
      }
      if (doc && Array.isArray(doc.headings)) doc.headings.slice(0, 4).forEach((hd) => rows.push({ label: `H${Math.max(1, Number(hd.level) || 1)}`, value: hd.text, detail: `L${Math.max(1, Number(hd.line) || 1)}` }));
      if (doc && Array.isArray(doc.staleFindings)) doc.staleFindings.slice(0, 2).forEach((sf) => rows.push({ label: `Drift L${Math.max(1, Number(sf.line) || 1)}`, value: sf.phrase || "stale claim" }));
      return renderSpecWithFormattedNote({ title: (doc && doc.title) || f.name, path: f.path, badges, kpis: kpisList, rows, note: hit.note || (activeAnn && state.showReviewLens ? `${activeAnn.title}: ${activeAnn.observation}` : f.lead || "") });
    }

    function renderHoverThumbnail(f) {
      if (!htThumbCol || !htThumbCanvas || !VZ || !VZ.renderFitStrip || !f) {
        if (htThumbCol) htThumbCol.classList.add("is-empty");
        return false;
      }
      htThumbCol.classList.remove("is-empty");
      const cached = contentLoader ? contentLoader.getCached(f.path) : null;
      const lodHash = activeLodPolicy && typeof activeLodPolicy.hash === "function" ? activeLodPolicy.hash() : "";
      const key = `${f.i}:${isDark()}:${lodHash}:${cached !== null ? 1 : 0}`;
      const tag = shortFamilyTag(f.family || f.role || "code");
      if (key !== lastThumbKey) {
        lastThumbKey = key;
        const normCached = trimTrailingNl(cached);
        const dl = vizRegistry ? vizRegistry.getDisplayList(makeDocDesc(f), normCached) : VZ.buildDisplayList(makeDocDesc(f), normCached);
        VZ.renderFitStrip(htThumbCanvas, dl, getPal(), activeLodPolicy, {
          width: 156,
          height: 232,
          mode: "symbolMap",
          accentColor: fileAccent(f),
          registry: vizRegistry,
          ftTag: tag,
          symCount: f.symbolCount || 0,
          couplingDeg: (f.inCode || 0) + (f.outCode || 0),
          bar: Array.isArray(f.bar) ? f.bar : null,
        });
        const isDoc = f.role === "doc" || f.category === "doc";
        const symCount = Number(f.symbolCount || 0) || (Array.isArray(f.symbols) ? f.symbols.length : 0);
        if (htThumbCap) {
          htThumbCap.textContent = !isDoc && symCount > 0
            ? `${tag} SYMBOL MAP · ${fmtNum(symCount)} SYM`
            : `${tag} · ${fmtNum(displayLines(f))}L`;
        }
      }
      if (cached === null && contentLoader) {
        contentLoader.getText(f.path).then((txt) => {
          if (disposed) return;
          if (txt != null) {
            contentWarmEpoch += 1;
            if (hoverFilePath === f.path) { lastThumbKey = null; renderHoverThumbnail(f); }
          }
        });
      }
      return true;
    }

    function showHover(hit, stageEl, plateId, pointer, force, preferredSide) {
      if (!dockCtrl || readerOpen || cycleInspectorOpen || ((dockCtrl.isPinned() || dockCtrl.isPanelHovered()) && !force)) return;
      if (!hit || !stageEl) return dockCtrl.scheduleHide(220);
      const rendered = buildTooltipPayload(hit), f = resolveHitFile(hit), line = Math.max(1, Number(hit.line || (hit.annotation && hit.annotation.lineRange ? hit.annotation.lineRange[0] : 1)) || 1);
      const slot = dockCtrl.show({
        hitId: hitKey(hit) || rendered.title, plateId, stageEl, pointer, force: !!force, preferredSide: preferredSide || null,
        onRender: () => {
          if (htTitle) htTitle.textContent = rendered.title || "";
          if (htPath) htPath.textContent = rendered.path || "";
          if (htMeta) htMeta.innerHTML = rendered.html || "";
          hoverFilePath = f ? f.path : null; hoverFileLine = line;
          const thumbShown = f ? renderHoverThumbnail(f) : false;
          if (!f && htThumbCol) htThumbCol.classList.add("is-empty");
          // Single clean Reader CTA: hide #ht-actions whenever #ht-thumb-col is visible
          if (htActions) htActions.classList.toggle("is-empty", !f || thumbShown);
        },
      });
      clampPanelBelowDeck(slot);
    }

    if (htThumbCol) {
      addListener(htThumbCol, "click", () => hoverFilePath && openReader(hoverFilePath, hoverFileLine));
      addListener(htThumbCol, "keydown", (ev) => { if ((ev.key === "Enter" || ev.key === " ") && hoverFilePath) { ev.preventDefault(); openReader(hoverFilePath, hoverFileLine); } });
    }
    if (htZoomBtn) addListener(htZoomBtn, "click", () => hoverFilePath && openReader(hoverFilePath, hoverFileLine));
    if (htPinBtn) addListener(htPinBtn, "click", () => { if (dockCtrl) dockCtrl.setPinned(true); });
    if (htUnpinBtn) addListener(htUnpinBtn, "click", () => { if (dockCtrl) { dockCtrl.setPinned(false); dockCtrl.hide(); } });

    // ── Level 3: Continuous Full-Height VizDoc Reader (Unified Continuous-Zoom Minimap + LOD/VRAM Drawer) ─
    const readerBg = $("reader-bg"), readerCard = $("reader-card"), readerHead = $("reader-head"), readerBody = $("reader-body");
    const readerRibbonMeta = $("reader-ribbon-meta"), readerRibbonHost = $("reader-ribbon-host"), readerMain = $("reader-main"), readerSide = $("reader-side");
    let tileRibbon = null, readerFile = null, readerTotalLines = 1, readerZoom = DEFAULT_READER_ZOOM, readerZoomPctEl = null, readerZoomGrpEl = null;
    let readerDisplayList = null, readerBannerHtml = "", readerSourceState = null;
    let lodDrawerEl = $("lod-drawer"), readerFitBtnEl = $("reader-fit-btn");
    let readerFitHostEl = $("reader-fitstrip-host"), readerFitCanvasEl = $("reader-fitstrip-canvas"), readerFitVpEl = $("reader-fitstrip-vp");

    const hasUnifiedTileRibbon = () => !!(tileRibbon && typeof tileRibbon.setFitMode === "function");

    function readerFileFitsAtZoom(z) {
      if (!readerDisplayList || !(Number(readerDisplayList.totalBaseH) > 0)) return false;
      const hostH = Math.max(240, (readerRibbonHost && readerRibbonHost.clientHeight) || 540);
      return readerDisplayList.totalBaseH * z <= hostH;
    }

    function syncReaderZoomUi() {
      const isFit = state.readerRailMode === "fit";
      if (readerZoomPctEl) readerZoomPctEl.textContent = isFit ? "Fit" : `${Math.round(readerZoom * 100)}%`;
      if (readerFitBtnEl) {
        readerFitBtnEl.classList.toggle("is-active", isFit);
        readerFitBtnEl.setAttribute("aria-pressed", String(isFit));
      }
    }

    function applyReaderZoom(nextZ) {
      readerZoom = clamp(Math.round(nextZ * 100) / 100, 0.15, 0.85);
      if (state.readerRailMode === "fit") {
        state.readerRailMode = "ribbon";
        if (readerBody) readerBody.classList.toggle("is-ribbon", true);
        if (hasUnifiedTileRibbon()) {
          tileRibbon.setFitMode(false);
        } else {
          if (readerRibbonHost) readerRibbonHost.hidden = false;
          if (readerFitHostEl) readerFitHostEl.hidden = true;
        }
      }
      if (tileRibbon && typeof tileRibbon.setZoom === "function") {
        tileRibbon.setZoom(readerZoom);
        if (typeof tileRibbon.getZoom === "function") {
          const actual = tileRibbon.getZoom();
          if (Number.isFinite(actual) && actual > 0) readerZoom = actual;
        }
      }
      syncReaderZoomUi();
      syncRibbonWindow();
      refreshLodTelemetry();
    }

    function rebuildActiveLodPolicy() {
      if (!VZ || typeof VZ.createLodPolicy !== "function") return;
      activeLodPolicy = VZ.createLodPolicy({ preset: state.lodPreset, rules: state.lodRules });
      if (tileRibbon && typeof tileRibbon.setLodPolicy === "function") tileRibbon.setLodPolicy(activeLodPolicy);
      if (readerOpen && state.readerRailMode === "fit" && !hasUnifiedTileRibbon()) paintReaderFitStrip();
      refreshLodTelemetry();
    }

    function refreshLodTelemetry() {
      if (!lodDrawerEl) return;
      const grid = $("lod-telemetry-grid") || (typeof lodDrawerEl.querySelector === "function" && lodDrawerEl.querySelector(".lod-telemetry-grid"));
      if (!grid) return;
      const localTelem = vizRegistry && typeof vizRegistry.getTelemetry === "function" ? vizRegistry.getTelemetry() : null;
      const codePlates = (DP && typeof DP.getVizDocTelemetry === "function" ? DP : null) ||
        (global.VizzDossierPlatesCode && typeof global.VizzDossierPlatesCode.getVizDocTelemetry === "function" ? global.VizzDossierPlatesCode : null);
      const atlasTelem = codePlates ? codePlates.getVizDocTelemetry(vizRegistry) : null;
      const ribTelem = tileRibbon && typeof tileRibbon.getTelemetry === "function" ? tileRibbon.getTelemetry() : null;

      const localBud = (localTelem && localTelem.budget) || {};
      const atlasBud = (atlasTelem && atlasTelem.budget) || {};
      // Band 4 shares vizRegistry, so localBud.totalBytes already includes L1 CardAtlas bytes.
      const usedBytes = vizRegistry
        ? Math.max(0, Number(localBud.totalBytes) || 0)
        : Math.max(0, Number(localBud.totalBytes) || 0) + Math.max(0, Number(atlasBud.atlasBytes) || 0);
      const caps = localBud.caps || atlasBud.caps || { atlas: 64 * 1024 * 1024, tile: 24 * 1024 * 1024, fit: 8 * 1024 * 1024 };
      const capBytes = (Number(caps.atlas) || 0) + (Number(caps.tile) || 0) + (Number(caps.fit) || 0) || (96 * 1024 * 1024);
      const atlasPages = Number(((localTelem && localTelem.atlas && localTelem.atlas.pages) || (atlasTelem && atlasTelem.atlas && atlasTelem.atlas.pages)) || 0);
      const atlasHits = Number(((localTelem && localTelem.atlasHits) || (atlasTelem && atlasTelem.atlasHits)) || 0);
      const cachedTiles = Number((ribTelem && ribTelem.cachedTiles) || 0);
      const tileHits = Number((localTelem && localTelem.tileHits) || 0);
      const dlCount = Number((localTelem && localTelem.displayListCount) || 0);
      const dlHits = Number((localTelem && localTelem.displayListHits) || 0);

      grid.innerHTML = `<div class="lod-telemetry-cell"><strong>${esc(fmtBytes(usedBytes))} / ${esc(fmtBytes(capBytes))}</strong><span>VRAM Used / Budget</span></div><div class="lod-telemetry-cell"><strong>${fmtNum(atlasPages)} pg · ${fmtNum(atlasHits)} hits</strong><span>L1 CardAtlas</span></div><div class="lod-telemetry-cell"><strong>${fmtNum(cachedTiles)} tiles · ${fmtNum(tileHits)} hits</strong><span>L3 TileRibbon</span></div><div class="lod-telemetry-cell"><strong>${fmtNum(dlCount)} cached · ${fmtNum(dlHits)} hits</strong><span>DisplayLists</span></div>`;
    }

    function renderLodDrawer() {
      if (!lodDrawerEl) return;
      const presetBtns = LOD_PRESET_IDS.map((p) => `<button type="button" class="seg-btn${state.lodPreset === p.id ? " is-active" : ""}" data-lod-preset="${p.id}" aria-pressed="${state.lodPreset === p.id}">${esc(p.label)}</button>`).join("");
      const slidersHtml = LOD_ELEMENT_SPECS.map((sp) => {
        const rule = state.lodRules[sp.key] || { textPhysPx: 4.0 };
        const val = clamp(Number(rule.textPhysPx) || 4.0, 1.5, 14);
        return `<div class="lod-slider-row"><label for="lod-sl-${sp.key}">${esc(sp.label)}</label><input type="range" id="lod-sl-${sp.key}" data-lod-key="${sp.key}" min="1.5" max="14" step="0.2" value="${val.toFixed(1)}"><output class="lod-slider-val" id="lod-val-${sp.key}">${val.toFixed(1)}px</output></div>`;
      }).join("");
      lodDrawerEl.innerHTML = `<div class="lod-drawer-head"><span class="lod-drawer-title">Physical-Pixel LOD Thresholds &amp; Surface Budget Telemetry</span><div class="seg-group" role="group" aria-label="LOD preset">${presetBtns}</div></div><div class="lod-sliders-grid">${slidersHtml}</div><div class="lod-telemetry-grid" id="lod-telemetry-grid"></div>`;
      refreshLodTelemetry();
    }

    function setLodDrawerOpen(nextOpen) {
      state.lodDrawerOpen = !!nextOpen;
      if (lodDrawerEl) {
        lodDrawerEl.hidden = !state.lodDrawerOpen;
        if (state.lodDrawerOpen) renderLodDrawer();
      }
      const btn = $("lod-drawer-toggle");
      if (btn) {
        btn.classList.toggle("is-open", state.lodDrawerOpen);
        btn.setAttribute("aria-expanded", String(state.lodDrawerOpen));
      }
    }

    function setLodPreset(nextPreset) {
      const p = nextPreset === "ultra" || nextPreset === "sketch" ? nextPreset : "retina";
      state.lodPreset = p;
      state.lodRules = cloneLodRules(p);
      rebuildActiveLodPolicy();
      if (state.lodDrawerOpen) renderLodDrawer();
    }

    function paintReaderFitStrip() {
      if (!readerFitCanvasEl || !readerDisplayList || !readerFile || !VZ || !VZ.renderFitStrip) return;
      const cw = Math.max(120, Math.round((readerFitHostEl && readerFitHostEl.clientWidth) || 164));
      const ch = Math.max(240, Math.round((readerFitHostEl && readerFitHostEl.clientHeight) || 480));
      VZ.renderFitStrip(readerFitCanvasEl, readerDisplayList, getPal(), activeLodPolicy, {
        width: cw, height: ch, accentColor: fileAccent(readerFile), registry: vizRegistry,
        ftTag: shortFamilyTag(readerFile.family || readerFile.role || "code"),
        symCount: readerFile.symbolCount || 0,
      });
      syncFitStripViewport();
    }

    function computeVisibleLineWindow() {
      const total = Math.max(1, readerTotalLines || 1);
      if (!readerMain) return { topLine: 1, bottomLine: 1 + total, totalLines: total };
      const ss = readerSourceState;
      const winStart = (ss && !ss.isLarge && ss.startLine) ? ss.startLine : 1;
      const winEnd = (ss && !ss.isLarge && ss.endLine) ? ss.endLine : total;
      const winLines = Math.max(1, winEnd - winStart + 1);
      const scrollH = Math.max(1, readerMain.scrollHeight || 1);
      const clientH = Math.max(1, readerMain.clientHeight || 1);
      const scrollTop = Math.max(0, readerMain.scrollTop || 0);

      const relOffsetTop = (el) => {
        if (!el || typeof el.getBoundingClientRect !== "function" || typeof readerMain.getBoundingClientRect !== "function") return 0;
        const er = el.getBoundingClientRect();
        const mr = readerMain.getBoundingClientRect();
        if (!er || !mr || !Number.isFinite(er.top) || !Number.isFinite(mr.top)) return 0;
        return er.top - mr.top + scrollTop;
      };

      let rowH = 0;
      let codeTop = 0;
      const canQuery = typeof readerMain.querySelector === "function";
      const tbody = canQuery ? readerMain.querySelector(".src-table tbody") : null;
      if (tbody && Number(tbody.offsetHeight) > 0) {
        const renderedRowCount = (tbody.children && tbody.children.length > 0) ? tbody.children.length : winLines;
        if (renderedRowCount > 0) {
          rowH = clamp(Number(tbody.offsetHeight) / renderedRowCount, 12, 48);
          codeTop = relOffsetTop(tbody);
        }
      }
      if (!(rowH > 0)) {
        const pre = canQuery ? readerMain.querySelector(".src-large-pre") : null;
        if (pre && Number(pre.scrollHeight) > 0) {
          rowH = Number(pre.scrollHeight) / total;
          codeTop = relOffsetTop(pre);
        }
      }
      if (!(rowH > 0)) {
        rowH = scrollH / Math.max(1, winLines);
        codeTop = 0;
      }

      const visibleLines = Math.min(total, Math.max(1, clientH / Math.max(1, rowH)));
      const maxTopLine = Math.max(1, total - visibleLines + 1);
      const rawTopLine = winStart + Math.max(0, scrollTop - codeTop) / Math.max(1, rowH);
      const topLine = clamp(rawTopLine, 1, maxTopLine);
      const bottomLine = topLine + visibleLines;
      return { topLine, bottomLine, totalLines: total };
    }

    function syncFitStripViewport() {
      if (!readerFitVpEl || !readerMain || !readerFitHostEl || state.readerRailMode !== "fit") return;
      const hostH = Math.max(160, readerFitHostEl.clientHeight || 480);
      const w = computeVisibleLineWindow();
      const total = Math.max(1, w.totalLines);
      const spanLines = Math.max(1, w.bottomLine - w.topLine);
      const vpH = clamp(Math.round((spanLines / total) * hostH), 12, hostH);
      const maxTop = Math.max(0, hostH - vpH);
      const topFrac = clamp((w.topLine - 1) / total, 0, 1);
      const vpTop = clamp(Math.round(topFrac * hostH), 0, maxTop);
      readerFitVpEl.style.top = `${vpTop}px`;
      readerFitVpEl.style.height = `${vpH}px`;
    }

    function setReaderRailMode(nextMode) {
      const m = (nextMode === "fit" || nextMode === "fitstrip") ? "fit" : "ribbon";
      state.readerRailMode = m;
      const isFit = m === "fit";
      if (readerBody) readerBody.classList.toggle("is-ribbon", !isFit);
      if (readerZoomGrpEl) {
        readerZoomGrpEl.hidden = false;
        if (readerZoomGrpEl.style) readerZoomGrpEl.style.display = "";
      }
      if (hasUnifiedTileRibbon()) {
        if (readerRibbonHost) readerRibbonHost.hidden = false;
        if (readerFitHostEl) readerFitHostEl.hidden = true;
        tileRibbon.setFitMode(isFit);
        if (!isFit && typeof tileRibbon.setZoom === "function") {
          tileRibbon.setZoom(readerZoom);
          if (typeof tileRibbon.getZoom === "function") {
            const actualZ = tileRibbon.getZoom();
            if (Number.isFinite(actualZ) && actualZ > 0) readerZoom = actualZ;
          }
        }
        if (typeof tileRibbon.resize === "function") tileRibbon.resize();
        syncReaderZoomUi();
        syncRibbonWindow();
      } else {
        if (readerRibbonHost) readerRibbonHost.hidden = isFit;
        if (readerFitHostEl) readerFitHostEl.hidden = !isFit;
        syncReaderZoomUi();
        if (isFit) {
          paintReaderFitStrip();
        } else if (tileRibbon) {
          tileRibbon.resize();
          syncRibbonWindow();
        }
      }
      refreshLodTelemetry();
    }

    function ensureReaderUpgradedControls() {
      if (!lodDrawerEl && readerCard && typeof document.createElement === "function") {
        lodDrawerEl = document.createElement("div");
        lodDrawerEl.id = "lod-drawer";
        lodDrawerEl.className = "lod-drawer";
        lodDrawerEl.hidden = !state.lodDrawerOpen;
        if (typeof readerCard.appendChild === "function") readerCard.appendChild(lodDrawerEl);
      }
      if (lodDrawerEl && !lodDrawerEl._boundLod) {
        lodDrawerEl._boundLod = true;
        addListener(lodDrawerEl, "click", (ev) => {
          const pBtn = ev.target && ev.target.closest && ev.target.closest("[data-lod-preset]");
          if (pBtn) setLodPreset(pBtn.getAttribute("data-lod-preset"));
        });
        addListener(lodDrawerEl, "input", (ev) => {
          const sl = ev.target && ev.target.getAttribute && ev.target.getAttribute("data-lod-key");
          if (!sl) return;
          const v = clamp(Number(ev.target.value) || 4.0, 1.5, 14);
          if (!state.lodRules[sl]) state.lodRules[sl] = { sketchPhysPx: 1.6, textPhysPx: v };
          else state.lodRules[sl].textPhysPx = v;
          const outEl = $(`lod-val-${sl}`);
          if (outEl) outEl.textContent = `${v.toFixed(1)}px`;
          rebuildActiveLodPolicy();
        });
      }
      const bar = $("reader-minimap-bar") || (readerBg && typeof readerBg.querySelector === "function" && readerBg.querySelector(".reader-minimap-bar")) || (readerRibbonMeta && readerRibbonMeta.parentNode) || null;
      const legacyToggle = $("reader-rail-toggle");
      if (legacyToggle) legacyToggle.hidden = true;
      if (!readerFitBtnEl) {
        readerFitBtnEl = $("reader-fit-btn") || (bar && typeof bar.querySelector === "function" && bar.querySelector("#reader-fit-btn")) || null;
      }
      if (!readerFitBtnEl && bar && typeof document.createElement === "function" && typeof bar.appendChild === "function") {
        readerFitBtnEl = document.createElement("button");
        readerFitBtnEl.type = "button";
        readerFitBtnEl.id = "reader-fit-btn";
        readerFitBtnEl.className = "reader-fit-btn";
        readerFitBtnEl.setAttribute("data-reader-rail", "fit");
        readerFitBtnEl.setAttribute("aria-pressed", String(state.readerRailMode === "fit"));
        readerFitBtnEl.textContent = "Fit";
        bar.appendChild(readerFitBtnEl);
      }
      if (readerFitBtnEl && !readerFitBtnEl._boundFitBtn) {
        readerFitBtnEl._boundFitBtn = true;
        addListener(readerFitBtnEl, "click", () => {
          setReaderRailMode(state.readerRailMode === "fit" ? "ribbon" : "fit");
        });
      }
      if (!readerZoomGrpEl) {
        readerZoomGrpEl = $("reader-zoom-group") || (bar && typeof bar.querySelector === "function" && bar.querySelector(".rail-zoom-group")) || null;
      }
      if (!readerZoomGrpEl && bar && typeof document.createElement === "function" && typeof bar.appendChild === "function") {
        const grp = document.createElement("div");
        grp.id = "reader-zoom-group";
        grp.className = "rail-zoom-group";
        grp.innerHTML = `<button type="button" id="reader-zoom-out" aria-label="Zoom out minimap">&minus;</button><span id="reader-zoom-pct">${Math.round(readerZoom * 100)}%</span><button type="button" id="reader-zoom-in" aria-label="Zoom in minimap">+</button>`;
        bar.appendChild(grp);
        readerZoomGrpEl = grp;
      }
      if (readerZoomGrpEl) {
        readerZoomGrpEl.hidden = false;
        if (readerZoomGrpEl.style) readerZoomGrpEl.style.display = "";
        readerZoomPctEl = $("reader-zoom-pct") || (typeof readerZoomGrpEl.querySelector === "function" && readerZoomGrpEl.querySelector("#reader-zoom-pct")) || null;
        if (!readerZoomGrpEl._boundZoom) {
          readerZoomGrpEl._boundZoom = true;
          const btnOut = $("reader-zoom-out") || (typeof readerZoomGrpEl.querySelector === "function" && readerZoomGrpEl.querySelector("#reader-zoom-out"));
          const btnIn = $("reader-zoom-in") || (typeof readerZoomGrpEl.querySelector === "function" && readerZoomGrpEl.querySelector("#reader-zoom-in"));
          if (btnOut) {
            addListener(btnOut, "click", () => {
              if (state.readerRailMode === "fit") return;
              applyReaderZoom(readerZoom - 0.06);
            });
          }
          if (btnIn) {
            addListener(btnIn, "click", () => {
              if (state.readerRailMode === "fit") {
                const targetZ = readerFileFitsAtZoom(DEFAULT_READER_ZOOM)
                  ? Math.min(0.85, Math.max(DEFAULT_READER_ZOOM, readerZoom) + 0.08)
                  : Math.max(DEFAULT_READER_ZOOM, readerZoom);
                applyReaderZoom(targetZ);
              } else {
                applyReaderZoom(readerZoom + 0.06);
              }
            });
          }
        }
      }
      syncReaderZoomUi();
      if (readerFitCanvasEl && !readerFitCanvasEl._boundFit) {
        readerFitCanvasEl._boundFit = true;
        addListener(readerFitCanvasEl, "click", (ev) => {
          if (!readerTotalLines || !readerFitCanvasEl) return;
          const r = readerFitCanvasEl.getBoundingClientRect();
          const frac = clamp((ev.clientY - r.top) / Math.max(1, r.height), 0, 1);
          scrollReaderToLine(Math.max(1, Math.round(1 + frac * (readerTotalLines - 1))));
        });
      }
    }

    let extendingSource = false;
    function paintCurrentSourceWindow() {
      if (!readerMain || !readerSourceState) return;
      const ss = readerSourceState;
      readerMain.innerHTML = `${readerBannerHtml}${renderSourceHtml(ss.text, ss.targetLine, ss.family, {
        startLine: ss.startLine, endLine: ss.endLine, eagerLines: CODE_EAGER_LINES, pageSize: CODE_PAGE_LINES, vizDoc: VZ,
      })}`;
    }

    function extendSourceWindow(dir) {
      const ss = readerSourceState;
      if (!readerMain || !ss || ss.isLarge || extendingSource) return false;
      const tbody = typeof readerMain.querySelector === "function" ? readerMain.querySelector(".src-table tbody") : null;
      const canInsert = !!(tbody && typeof tbody.insertAdjacentHTML === "function");
      if (dir === "next" && ss.endLine < ss.totalLines) {
        extendingSource = true;
        try {
          const oldEnd = ss.endLine;
          const nextEnd = Math.min(ss.totalLines, oldEnd + CODE_SCROLL_CHUNK);
          ss.endLine = nextEnd;
          if (canInsert) {
            tbody.insertAdjacentHTML("beforeend", renderSourceRowsHtml(ss.lines, oldEnd + 1, nextEnd, ss.targetLine, ss.family, true));
            const botSent = readerMain.querySelector('[data-code-sentinel="next"]');
            if (botSent) {
              if (nextEnd >= ss.totalLines) botSent.remove();
              else botSent.outerHTML = renderSourceSentinelHtml("next", ss.startLine, ss.endLine, ss.totalLines);
            }
          } else {
            paintCurrentSourceWindow();
          }
          return true;
        } finally {
          extendingSource = false;
        }
      }
      if (dir === "prev" && ss.startLine > 1) {
        extendingSource = true;
        try {
          const oldStart = ss.startLine;
          const nextStart = Math.max(1, oldStart - CODE_SCROLL_CHUNK);
          ss.startLine = nextStart;
          if (canInsert) {
            const prevScrollH = readerMain.scrollHeight || 0;
            tbody.insertAdjacentHTML("afterbegin", renderSourceRowsHtml(ss.lines, nextStart, oldStart - 1, ss.targetLine, ss.family, true));
            const topSent = readerMain.querySelector('[data-code-sentinel="prev"]');
            if (topSent) {
              if (nextStart <= 1) topSent.remove();
              else topSent.outerHTML = renderSourceSentinelHtml("prev", ss.startLine, ss.endLine, ss.totalLines);
            }
            const deltaH = (readerMain.scrollHeight || 0) - prevScrollH;
            if (deltaH > 0) readerMain.scrollTop = (readerMain.scrollTop || 0) + deltaH;
          } else {
            paintCurrentSourceWindow();
          }
          return true;
        } finally {
          extendingSource = false;
        }
      }
      return false;
    }

    function maybeAutoLoadSourceOnScroll() {
      const ss = readerSourceState;
      if (!readerMain || !ss || ss.isLarge || extendingSource) return;
      const scrollTop = readerMain.scrollTop || 0;
      const clientH = readerMain.clientHeight || 0;
      const scrollH = readerMain.scrollHeight || 0;
      if (ss.endLine < ss.totalLines && scrollH > 0 && (scrollTop + clientH >= scrollH - 640)) {
        extendSourceWindow("next");
      } else if (ss.startLine > 1 && scrollTop <= 420) {
        extendSourceWindow("prev");
      }
    }

    function syncRibbonWindow() {
      if (!readerMain || !readerTotalLines) return;
      if (state.readerRailMode === "fit" && !hasUnifiedTileRibbon()) { syncFitStripViewport(); return; }
      if (!tileRibbon) return;
      tileRibbon.setLineWindow(computeVisibleLineWindow());
    }

    function onReaderMainScroll() {
      maybeAutoLoadSourceOnScroll();
      syncRibbonWindow();
    }

    function scrollReaderToLine(line) {
      if (!readerMain || !line) return;
      const target = Math.max(1, Math.round(Number(line) || 1));
      const largePre = typeof readerMain.querySelector === "function" ? readerMain.querySelector(".src-large-pre") : null;
      if (largePre || (readerSourceState && readerSourceState.isLarge)) {
        const frac = clamp((target - 1) / Math.max(1, readerTotalLines - 1), 0, 1);
        readerMain.scrollTop = Math.round(frac * Math.max(0, (readerMain.scrollHeight || 0) - (readerMain.clientHeight || 0)));
        syncRibbonWindow();
        return;
      }
      if (readerSourceState && readerSourceState.totalLines > CODE_EAGER_LINES && (target < readerSourceState.startLine || target > readerSourceState.endLine)) {
        readerSourceState.targetLine = target;
        readerSourceState.startLine = Math.max(1, target - Math.floor(CODE_PAGE_LINES * 0.3));
        readerSourceState.endLine = Math.min(readerSourceState.totalLines, readerSourceState.startLine + CODE_PAGE_LINES - 1);
        paintCurrentSourceWindow();
      }
      let el = readerMain.querySelector(`[data-line="${target}"]`);
      if (!el) for (const n of readerMain.querySelectorAll("[data-line]")) { if (Number(n.getAttribute("data-line")) <= target) el = n; else break; }
      if (!el) return;
      readerMain.querySelectorAll(".src-row-target, .md-sec-target").forEach((n) => n.classList.remove("src-row-target", "md-sec-target"));
      el.classList.add(el.tagName === "TR" ? "src-row-target" : "md-sec-target");
      el.scrollIntoView({ block: "center", behavior: "auto" });
      syncRibbonWindow();
    }

    const closeReader = () => { readerOpen = false; readerFile = null; if (readerBg) readerBg.classList.remove("is-open"); };

    function getFileEdges(f) {
      const allEdges = [...((dossier.edges && dossier.edges.code) || []), ...((dossier.edges && dossier.edges.doc) || [])];
      return { callers: allEdges.filter((e) => e && e.t === f.i), deps: allEdges.filter((e) => e && e.f === f.i) };
    }

    function renderReaderReviewBanner(f) {
      const anns = pathToAnns.get(f.path) || [];
      if (!anns.length) return "";
      const primaryTone = postureMeta(anns[0].ann.posture).tone;
      const itemsHtml = anns.map(({ ann, num }) => {
        const pm = postureMeta(ann.posture);
        return `<div class="reader-review-banner-item"><div class="reader-review-banner-head"><span class="note-num">${num}</span><span class="reader-review-banner-title">${fmtInline(ann.title || ann.id)}</span><span class="sem-chip tone-${pm.tone}">${esc(pm.label)}</span><span class="prov-tag is-${esc(ann.provenance || "heuristic")}"><span class="prov-dot"></span>${esc(ann.provenance || "heuristic")}</span></div>${ann.observation ? `<p class="reader-review-banner-body">${fmtInline(ann.observation)}</p>` : ""}${ann.whyItMatters ? `<p class="reader-review-banner-why">${fmtInline(ann.whyItMatters)}</p>` : ""}</div>`;
      }).join("");
      return `<div class="reader-review-banner tone-${primaryTone}">${itemsHtml}</div>`;
    }

    function renderReaderSidebar(f, edgesPair) {
      if (!readerSide || !f) return;
      const doc = docsByPath.get(f.path), isMd = f.family === "markdown" || /\.md$/i.test(f.path), anns = pathToAnns.get(f.path) || [];
      const annHtml = anns.length ? `<div class="reader-sec-block"><h4 class="reader-sec-hdr">Review Notes (${anns.length})</h4><div class="reader-dep-list">${anns.map(({ ann, num }) => { const jl = Math.max(1, Number(ann.lineRange && ann.lineRange[0]) || 1); return `<button type="button" class="reader-dep-btn" data-jump-line="${jl}" title="${esc(ann.observation)}"><span class="ro-lbl">#${num} ${esc(ann.title)}</span><span class="sem-chip tone-${postureMeta(ann.posture).tone} ro-meta">${esc(postureMeta(ann.posture).label)}</span></button>`; }).join("")}</div></div>` : "";
      const outline = isMd && doc && doc.headings && doc.headings.length
        ? doc.headings.map((h) => {
            const hl = Math.max(1, Number(h.line) || 1), lv = Math.max(1, Number(h.level) || 1);
            return `<button type="button" class="reader-outline-btn" data-jump-line="${hl}" style="padding-left:${5 + Math.max(0, (lv - 1) * 9)}px" title="${esc(h.text)}"><span class="ro-lbl">${esc(h.text)}</span><span class="kbd-hint ro-meta">L${hl}</span></button>`;
          }).join("")
        : (f.symbols && f.symbols.length
            ? f.symbols.map((s) => { const sl = Math.max(1, Number(s.l) || 1); return `<button type="button" class="reader-outline-btn is-mono" data-jump-line="${sl}" title="${esc(s.n)} (${esc(s.k)} · L${sl})"><span class="ro-lbl">${esc(s.n)}</span><span class="kbd-hint ro-meta">${esc(s.k)} · L${sl}</span></button>`; }).join("")
            : `<div style="font-size:12px;color:var(--text-muted)">No parsed outline entries.</div>`);
      const { callers, deps } = edgesPair || getFileEdges(f);
      // Disambiguate duplicate basenames (e.g. README.md vs python/README.md vs plugins/README.md)
      const nameCounts = new Map();
      const countPeer = (peer) => { if (!peer) return; const nm = peer.name || peer.path; nameCounts.set(nm, (nameCounts.get(nm) || 0) + 1); };
      callers.slice(0, 40).forEach((e) => countPeer(filesByIdx.get(e.f)));
      deps.slice(0, 40).forEach((e) => countPeer(filesByIdx.get(e.t)));
      const peerDisplayName = (peer) => {
        const nm = peer.name || peer.path;
        if ((nameCounts.get(nm) || 0) <= 1 || !peer.path || peer.path === nm) return nm;
        const segs = peer.path.split("/");
        return segs.length > 2 ? segs.slice(-2).join("/") : peer.path;
      };
      const edgeBtns = (list, pick) => list.length
        ? list.slice(0, 40).map((e) => {
            const peer = filesByIdx.get(pick(e));
            if (!peer) return "";
            const tag = e.privatePiercing ? "private-piercing" : (e.k || "edge");
            const tone = e.privatePiercing ? "tone-danger" : (e.k === "doc-link" ? "tone-muted" : "tone-accent");
            return `<button type="button" class="reader-dep-btn" data-open-path="${esc(peer.path)}" title="${esc(peer.path)} (${esc(tag)})"><span class="ro-lbl">${esc(peerDisplayName(peer))}</span><span class="sem-chip ${tone} ro-meta">${esc(tag)}</span></button>`;
          }).join("")
        : `<div style="font-size:12px;color:var(--text-muted)">None in extracted graph.</div>`;
      readerSide.innerHTML = `${annHtml}<div class="reader-sec-block"><h4 class="reader-sec-hdr">${isMd ? "Document Outline" : "Symbol Outline"} (${isMd && doc ? (doc.headings || []).length : (f.symbols || []).length})</h4><div class="reader-outline-list">${outline}</div></div><div class="reader-sec-block"><h4 class="reader-sec-hdr">Incoming Callers (${callers.length})</h4><div class="reader-dep-list">${edgeBtns(callers, (e) => e.f)}</div></div><div class="reader-sec-block"><h4 class="reader-sec-hdr">Outgoing Dependencies (${deps.length})</h4><div class="reader-dep-list">${edgeBtns(deps, (e) => e.t)}</div></div>`;
    }

    async function openReader(path, targetLine) {
      if (!readerBg || !readerMain || !path) return;
      const f = filesByPath.get(path) || { i: -1, path, name: path.split("/").pop() || path, family: /\.md$/i.test(path) ? "markdown" : "text", role: "file", loc: 0, physicalLoc: 0, symbolCount: 0, symbols: [], inCode: 0, outCode: 0 };
      const doc = docsByPath.get(f.path), isMd = f.family === "markdown" || /\.md$/i.test(f.path);
      const edgesPair = getFileEdges(f);
      readerFile = f; readerOpen = true; readerSourceState = null;
      if (dockCtrl) dockCtrl.hide();
      readerBg.classList.add("is-open");
      ensureReaderUpgradedControls();
      const accent = fileAccent(f);
      const linesCount = displayLines(doc || f);
      const midKpiVal = isMd ? fmtNum(doc && doc.headings ? doc.headings.length : 0) : fmtNum(f.symbolCount || 0);
      const midKpiLbl = isMd ? "Headings" : "Syms";
      const inOutVal = isMd ? `${edgesPair.callers.length}/${edgesPair.deps.length}` : `${f.inCode || 0}/${f.outCode || 0}`;
      if (readerHead) {
        readerHead.innerHTML = `<div><div class="reader-title-row"><span class="reader-fam-pill"><span class="dot" style="background:${accent}"></span>${esc(f.family || f.role || "file")}</span><span class="reader-title">${esc(f.name)}</span><span class="sem-chip tone-muted">${esc(f.role || "file")}</span></div><div class="reader-path">${esc(f.path)}</div></div><div class="reader-stats"><span class="reader-kpi"><strong>${fmtNum(linesCount)}</strong><span>Lines</span></span><span class="reader-kpi"><strong>${midKpiVal}</strong><span>${midKpiLbl}</span></span><span class="reader-kpi"><strong>${inOutVal}</strong><span>In/Out</span></span><button type="button" class="lod-drawer-toggle${state.lodDrawerOpen ? " is-open" : ""}" id="lod-drawer-toggle" aria-expanded="${state.lodDrawerOpen}">LOD &amp; VRAM</button><button type="button" class="btn reader-close" id="reader-close-btn">Close (ESC)</button></div>`;
      }
      renderReaderSidebar(f, edgesPair);
      readerMain.innerHTML = `<div style="padding:18px;font-size:12.5px;color:var(--text-muted)">Loading ${esc(f.path)}…</div>`;
      let rawText = contentLoader ? await contentLoader.getText(f.path) : null;
      const isArchiveTruncated = typeof rawText === "string" && rawText.includes("truncated for offline dossier archive");
      if (rawText == null || isArchiveTruncated) {
        const liveTxt = await fetchLiveFileText(f.path);
        if (liveTxt != null) rawText = liveTxt;
      }
      if (disposed || !readerOpen || readerFile !== f) return;
      const text = rawText != null ? rawText : buildStructuralFallbackText(f, doc);
      const normText = trimTrailingNl(text);
      const lfText = normText.replace(/\r\n?/g, "\n");
      const textLines = lfText.split("\n");
      readerTotalLines = Math.max(1, textLines.length);
      readerBannerHtml = renderReaderReviewBanner(f);
      const lineNum = Number(targetLine) || 1;
      if (isMd) {
        readerMain.innerHTML = `${readerBannerHtml}${renderMarkdownHtml(text)}`;
      } else {
        const total = textLines.length;
        const isLarge = isLargeSourceText(lfText);
        let startLine = 1, endLine = total;
        if (!isLarge && total > CODE_EAGER_LINES) {
          if (lineNum > CODE_PAGE_LINES - 100) {
            startLine = Math.max(1, lineNum - Math.floor(CODE_PAGE_LINES * 0.3));
            endLine = Math.min(total, startLine + CODE_PAGE_LINES - 1);
          } else {
            startLine = 1;
            endLine = Math.min(total, CODE_PAGE_LINES);
          }
        }
        readerSourceState = { text: lfText, lines: textLines, family: f.family, targetLine: lineNum, startLine, endLine, totalLines: total, isLarge };
        paintCurrentSourceWindow();
      }
      if (VZ && (VZ.mountTileRibbon || VZ.renderFitStrip)) {
        const dl = vizRegistry ? vizRegistry.getDisplayList(makeDocDesc(f), normText) : VZ.buildDisplayList(makeDocDesc(f), normText);
        readerDisplayList = dl;
        readerTotalLines = Math.max(1, dl.totalLines || readerTotalLines);
        if (readerRibbonMeta) readerRibbonMeta.textContent = `${fmtNum(readerTotalLines)}L`;
        const ftTag = shortFamilyTag(f.family || f.role || "code");
        const symCount = Number(f.symbolCount || (Array.isArray(f.symbols) ? f.symbols.length : 0)) || 0;
        const autoFit = readerFileFitsAtZoom(DEFAULT_READER_ZOOM);
        const nextRailMode = autoFit ? "fit" : "ribbon";
        readerZoom = DEFAULT_READER_ZOOM;
        if (VZ.mountTileRibbon && readerRibbonHost) {
          if (!tileRibbon) {
            tileRibbon = VZ.mountTileRibbon(readerRibbonHost, {
              registry: vizRegistry,
              theme: getPal(),
              lodPolicy: activeLodPolicy,
              accentColor: accent,
              initialZoom: readerZoom,
              initialFitMode: autoFit,
              onJumpLine: (ln) => scrollReaderToLine(ln),
              onZoomChange: (nextZ) => {
                if (Number.isFinite(nextZ) && nextZ > 0) readerZoom = nextZ;
                syncReaderZoomUi();
                refreshLodTelemetry();
              },
              onFitModeChange: (isFit) => {
                const m = isFit ? "fit" : "ribbon";
                if (state.readerRailMode !== m) {
                  state.readerRailMode = m;
                  if (readerBody) readerBody.classList.toggle("is-ribbon", !isFit);
                  syncReaderZoomUi();
                  refreshLodTelemetry();
                }
              },
            });
            if (tileRibbon && typeof tileRibbon.dispose === "function") cleanups.push(() => { if (tileRibbon) { tileRibbon.dispose(); tileRibbon = null; } });
          }
          if (tileRibbon) {
            tileRibbon.setDoc(dl, { theme: getPal(), lodPolicy: activeLodPolicy, accentColor: accent, ftTag, symCount });
          }
        }
        setReaderRailMode(nextRailMode);
      }
      if (state.lodDrawerOpen) renderLodDrawer();
      if (lineNum > 1) scrollReaderToLine(lineNum);
      else { readerMain.scrollTop = 0; syncRibbonWindow(); }
    }

    function resolveRelativeMdPath(baseFilePath, rawHref) {
      const rel = String(rawHref || "").split("#")[0].trim();
      if (!rel) return null;
      const base = baseFilePath && baseFilePath.includes("/") ? baseFilePath.slice(0, baseFilePath.lastIndexOf("/")) : "";
      const joined = (base ? `${base}/${rel}` : rel).split("/").reduce((acc, s) => {
        if (s && s !== ".") s === ".." ? acc.pop() : acc.push(s);
        return acc;
      }, []).join("/");
      if (filesByPath.has(joined)) return joined;
      if (filesByPath.has(rel)) return rel;
      return null;
    }

    if (readerHead) {
      addListener(readerHead, "click", (ev) => {
        if (!ev.target || typeof ev.target.closest !== "function") return;
        if (ev.target.closest("#reader-close-btn")) return closeReader();
        if (ev.target.closest("#lod-drawer-toggle")) return setLodDrawerOpen(!state.lodDrawerOpen);
      });
    }
    if (readerMain) {
      addListener(readerMain, "scroll", onReaderMainScroll, { passive: true });
      addListener(readerMain, "click", (ev) => {
        const pager = ev.target && ev.target.closest && ev.target.closest("[data-code-pager]");
        if (pager && readerSourceState) {
          const act = pager.getAttribute("data-code-pager");
          if (act === "next") extendSourceWindow("next");
          else if (act === "prev") { readerSourceState.startLine = 1; paintCurrentSourceWindow(); }
          else if (act === "all") { readerSourceState.startLine = 1; readerSourceState.endLine = readerSourceState.totalLines; paintCurrentSourceWindow(); }
          syncRibbonWindow();
          return;
        }
        const link = ev.target && ev.target.closest && ev.target.closest("a[data-md-link]");
        if (!link) return;
        ev.preventDefault();
        const resolved = resolveRelativeMdPath(readerFile && readerFile.path, link.getAttribute("data-md-link"));
        if (resolved) openReader(resolved, 1);
      });
    }
    if (readerBg) addListener(readerBg, "click", (ev) => { if (ev.target === readerBg) closeReader(); });
    if (readerSide) addListener(readerSide, "click", (ev) => {
      const j = ev.target && ev.target.closest && ev.target.closest("[data-jump-line]"); if (j) return scrollReaderToLine(Number(j.getAttribute("data-jump-line")) || 1);
      const op = ev.target && ev.target.closest && ev.target.closest("[data-open-path]"); if (op) openReader(op.getAttribute("data-open-path"), 1);
    });

    // ── Instant ⌘K / / Command Palette (Views, Files, Symbols, Headings, Commits, PRs) ─
    const cmdkBg = $("cmdk-bg"), cmdkInput = $("cmdk-input"), cmdkStats = $("cmdk-stats"), cmdkResults = $("cmdk-results");
    let cmdkOpen = false, cmdkItems = [], cmdkSel = 0;
    let jumpToCommit = () => {}, jumpToPull = () => {}, jumpToExternalDep = () => {};
    let ensureDepsWorkbenchMounted = () => null, getMountedDepsHandle = () => null;
    function executeCmdkItem(c) {
      if (!c) return;
      closeCmdk();
      if (c.type === "view") return jumpToView(c.viewId);
      if (c.type === "commit") return jumpToCommit(c.shortId || c.commitId);
      if (c.type === "pull") return jumpToPull(c.number);
      if (c.type === "package" || c.type === "advisory") return jumpToExternalDep(c);
      openReader(c.path, c.line || 1);
    }
    function renderCmdk() {
      if (!cmdkResults || !cmdkInput) return;
      cmdkItems = searchDossier(searchIndex, cmdkInput.value, 45);
      cmdkSel = Math.min(cmdkSel, Math.max(0, cmdkItems.length - 1));
      const cCnt = Array.isArray(dossier.recentCommits) ? dossier.recentCommits.length : 0;
      const pCnt = dossier.githubPulls && Array.isArray(dossier.githubPulls.pulls) ? dossier.githubPulls.pulls.length : 0;
      const depPkgCnt = hasDeps ? searchIndex.filter((x) => x.type === "package").length : 0;
      const depAdvCnt = hasDeps ? searchIndex.filter((x) => x.type === "advisory").length : 0;
      const extraMeta = `${cCnt ? ` · ${fmtNum(cCnt)} commit${pl(cCnt)}` : ""}${pCnt ? ` · ${fmtNum(pCnt)} PR${pl(pCnt)}` : ""}${depPkgCnt ? ` · ${fmtNum(depPkgCnt)} dep${pl(depPkgCnt)}` : ""}${depAdvCnt ? ` · ${fmtNum(depAdvCnt)} CVE${pl(depAdvCnt)}` : ""}`;
      if (cmdkStats) cmdkStats.innerHTML = `<span>${cmdkItems.length} match${cmdkItems.length === 1 ? "" : "es"} · ${activeViews.length} views · ${fmtNum(files.length)} file${pl(files.length)} · ${fmtNum(kpis.totalSymbols || 0)} symbol${pl(kpis.totalSymbols || 0)}${extraMeta}</span><span>↑↓ navigate · ↵ open</span>`;
      cmdkResults.innerHTML = cmdkItems.length
        ? cmdkItems.map((it, idx) => {
            const kindCls = `search-kind is-${esc(it.type || "file")}`;
            const kindLbl = it.type === "view" ? "view" : it.type === "file" ? it.kind : it.type === "commit" ? `commit · ${it.shortId}` : it.type === "pull" ? `PR #${it.number}` : it.type === "package" ? `pkg · ${it.ecosystem || it.kind || "dep"}` : it.type === "advisory" ? `CVE · ${it.severity || it.kind || "advisory"}` : `${it.type}:${it.kind}`;
            const rightLbl = it.type === "view" ? (isViewOpen(it.viewId) ? "Open" : "Show") : it.type === "file" ? `${fmtNum(it.loc)} LOC` : it.type === "commit" ? `${fmtNum(it.filesChanged || 0)}f` : it.type === "pull" ? esc(it.label || "OPEN") : it.type === "package" ? esc(it.badge || it.ecosystem || "pkg") : it.type === "advisory" ? esc(it.severity || it.badge || "CVE") : `L${it.line}`;
            return `<button type="button" class="cmdk-item${idx === cmdkSel ? " is-selected" : ""}" data-cmdk-idx="${idx}" role="option" aria-selected="${idx === cmdkSel}"><span class="cmdk-item-left"><span class="cmdk-kind-pill ${kindCls}">${esc(kindLbl)}</span><span class="cmdk-item-main"><span class="cmdk-item-title">${esc(it.name)}</span><span class="cmdk-item-sub">${esc(it.path)}</span></span></span><span class="cmdk-item-right">${rightLbl}</span></button>`;
          }).join("")
        : `<div class="cmdk-empty">${hasDeps ? "No matching views, files, symbols, doc headings, commits, PRs, packages, or advisories." : "No matching views, files, symbols, doc headings, commits, or PRs."}</div>`;
      const activeEl = typeof cmdkResults.querySelector === "function" ? cmdkResults.querySelector(".cmdk-item.is-selected") : null;
      if (activeEl && typeof activeEl.scrollIntoView === "function") activeEl.scrollIntoView({ block: "nearest" });
    }
    const openCmdk = () => { if (!cmdkBg || !cmdkInput) return; cmdkOpen = true; cmdkSel = 0; cmdkBg.classList.add("is-open"); renderCmdk(); cmdkInput.focus(); cmdkInput.select(); };
    const closeCmdk = () => { cmdkOpen = false; if (cmdkBg) cmdkBg.classList.remove("is-open"); };
    if (cmdkInput) {
      addListener(cmdkInput, "input", () => { cmdkSel = 0; renderCmdk(); });
      addListener(cmdkInput, "keydown", (ev) => {
        if (ev.key === "ArrowDown") { ev.preventDefault(); cmdkSel = Math.min(cmdkItems.length - 1, cmdkSel + 1); renderCmdk(); }
        else if (ev.key === "ArrowUp") { ev.preventDefault(); cmdkSel = Math.max(0, cmdkSel - 1); renderCmdk(); }
        else if (ev.key === "Enter" && cmdkItems[cmdkSel]) { ev.preventDefault(); executeCmdkItem(cmdkItems[cmdkSel]); }
      });
    }
    if (cmdkResults) addListener(cmdkResults, "click", (ev) => { const b = ev.target && ev.target.closest && ev.target.closest("[data-cmdk-idx]"), c = b && cmdkItems[Number(b.getAttribute("data-cmdk-idx"))]; if (c) executeCmdkItem(c); });
    if (cmdkBg) addListener(cmdkBg, "click", (ev) => { if (ev.target === cmdkBg) closeCmdk(); });
    addListener(document, "keydown", (ev) => {
      const tag = ev.target && ev.target.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (ev.target && ev.target.isContentEditable);
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") {
        ev.preventDefault();
        if (getMountedDepsHandle() && typeof ev.stopImmediatePropagation === "function") ev.stopImmediatePropagation();
        cmdkOpen ? closeCmdk() : openCmdk();
      }
      else if (!typing && ev.key === "/" && !cmdkOpen && !readerOpen && !cycleInspectorOpen && !modalOpen) { ev.preventDefault(); openCmdk(); }
      else if (!typing && ev.key === "\\" && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !cmdkOpen && !readerOpen && !cycleInspectorOpen && !modalOpen) { ev.preventDefault(); toggleSidebar(); }
      else if (ev.key === "Escape") {
        if (cmdkOpen) closeCmdk();
        else if (readerOpen) closeReader();
        else if (cycleInspectorOpen) closeCycleInspector();
        else if (modalOpen) closePlateModal();
        else if (state.sidebarMobileOpen) { state.sidebarMobileOpen = false; syncSidebarUi(); }
        else if (dockCtrl && dockCtrl.isVisible()) dockCtrl.hide();
      }
    });

    // ── Sticky Top Rail (#dossier-deck) + Atlas Sidebar + Global Control Deck ─
    let lensToggleBtn = null, sidebarToggleBtn = null, terrainLensPill = null, marginaliaCol = null, marginaliaHead = null, marginaliaList = null, marginaliaCount = null, postureRow = null;
    let globalColorAxisEl = null, playheadToggleBtn = null, playheadSliderEl = null, playheadReadoutEl = null, playheadResetBtn = null;
    let playbackCtrl = null, fallbackRafId = null, fallbackLastTs = 0;
    let scheduleResizeRepaint = () => {};
    let renderPopOnOpen = () => {}, renderLocOnOpen = () => {}, renderTreemapCrumbsOnOpen = () => {}, renderAgeOnOpen = () => {};

    const isMobileViewport = () =>
      typeof window !== "undefined" && Number.isFinite(window.innerWidth) && window.innerWidth > 0 && window.innerWidth <= 1024;

    function syncSidebarUi() {
      if (workbenchShellEl) {
        workbenchShellEl.classList.toggle("is-sidebar-collapsed", !!state.sidebarCollapsed);
        workbenchShellEl.classList.toggle("is-sidebar-mobile-open", !!state.sidebarMobileOpen);
      }
      if (sidebarToggleBtn) {
        const expanded = isMobileViewport() ? !!state.sidebarMobileOpen : !state.sidebarCollapsed;
        sidebarToggleBtn.setAttribute("aria-expanded", String(expanded));
        sidebarToggleBtn.classList.toggle("is-active", expanded);
      }
    }

    function toggleSidebar(forceOpen) {
      if (isMobileViewport()) {
        state.sidebarMobileOpen = typeof forceOpen === "boolean" ? forceOpen : !state.sidebarMobileOpen;
        syncSidebarUi();
        return;
      }
      state.sidebarCollapsed = typeof forceOpen === "boolean" ? !forceOpen : !state.sidebarCollapsed;
      saveSidebarCollapsed();
      syncSidebarUi();
      scheduleResizeRepaint();
    }

    function detectActivePreset() {
      let allTrue = true, matchDefault = true, matchMin = true;
      for (const v of activeViews) {
        const on = isViewOpen(v.id);
        if (!on) allTrue = false;
        if (on !== !!v.defaultOpen) matchDefault = false;
        if (on !== (v.id === "overview_population" || v.id === "loc_summary")) matchMin = false;
      }
      if (matchDefault) return "default";
      if (allTrue) return "all";
      if (matchMin) return "min";
      return null;
    }

    function syncSidebarCountsAndPresets() {
      let totalOpen = 0;
      for (const b of activeBands) {
        const vs = activeViewsByBand.get(b.id) || [];
        let bandOpen = 0;
        for (const v of vs) { if (isViewOpen(v.id)) bandOpen += 1; }
        totalOpen += bandOpen;
        const bcEl = $(`atlas-band-count-${b.id}`);
        if (bcEl) bcEl.textContent = `${bandOpen}/${vs.length}`;
      }
      const openCntEl = $("atlas-open-count");
      if (openCntEl) openCntEl.textContent = `${totalOpen} / ${activeViews.length} open`;
      const activePreset = detectActivePreset();
      for (const pid of ["default", "all", "min"]) {
        const pEl = $(`atlas-preset-${pid}`);
        if (pEl) {
          const on = activePreset === pid;
          pEl.classList.toggle("is-active", on);
          pEl.setAttribute("aria-pressed", String(on));
        }
      }
    }

    function syncViewDom(viewId) {
      const on = isViewOpen(viewId);
      const panelEl = $(`view-panel-${viewId}`);
      if (panelEl) panelEl.classList.toggle("is-collapsed", !on);
      const toggleEl = $(`view-toggle-${viewId}`);
      if (toggleEl) toggleEl.setAttribute("aria-expanded", String(on));
      const bodyEl = $(`view-body-${viewId}`);
      if (bodyEl) bodyEl.hidden = !on;
      const navItemEl = $(`atlas-nav-item-${viewId}`);
      if (navItemEl) navItemEl.classList.toggle("is-view-closed", !on);
      const visBtnEl = $(`atlas-vis-${viewId}`);
      if (visBtnEl) {
        visBtnEl.classList.toggle("is-open", on);
        visBtnEl.setAttribute("aria-pressed", String(on));
        visBtnEl.setAttribute("title", on ? "Hide view" : "Show view");
      }
    }

    function setActiveSidebarView(viewId) {
      if (!viewId || !activeViewById.has(viewId)) return;
      state.activeViewId = viewId;
      for (const v of activeViews) {
        const navItemEl = $(`atlas-nav-item-${v.id}`);
        if (navItemEl) navItemEl.classList.toggle("is-active", v.id === viewId);
      }
    }

    function syncAllViewPanelsDom() {
      for (const v of activeViews) syncViewDom(v.id);
      setActiveSidebarView(state.activeViewId);
      syncSidebarCountsAndPresets();
      syncSidebarUi();
    }

    function paintOpenedView(viewId, transition) {
      const tr = transition || "none";
      if (!isViewOpen(viewId)) return;
      if (viewId === "overview_population") {
        renderPopOnOpen(tr);
        return;
      }
      if (viewId === "loc_summary") {
        renderLocOnOpen();
        return;
      }
      if (viewId === "treemap_full") {
        renderTreemapCrumbsOnOpen();
        paintView("treemap_full", tr);
        return;
      }
      if (viewId === "recency_age") {
        renderAgeOnOpen();
        return;
      }
      if (viewId === "overview_river") {
        paintOverviewRiver(tr);
        return;
      }
      if (viewId === "docs_readme") {
        observeOrPaintDocThumbs(false);
        renderReadmeBodyIfReady();
        return;
      }
      if (viewId === SUPPLY_CHAIN_VIEW.id) {
        ensureDepsWorkbenchMounted(true);
        return;
      }
      if (viewHosts.has(viewId)) paintView(viewId, tr);
    }

    function setViewOpen(viewId, nextOpen, viewOpts) {
      if (!activeViewById.has(viewId)) return;
      const vo = viewOpts || {};
      const next = !!nextOpen;
      const prev = isViewOpen(viewId);
      state.openViews[viewId] = next;
      syncViewDom(viewId);
      syncSidebarCountsAndPresets();
      if (!vo.skipPersist) saveViewPrefs();
      if (next && (!prev || vo.forcePaint) && !vo.skipPaint) {
        paintOpenedView(viewId, vo.transition || "none");
      }
    }

    function applyViewPreset(presetId) {
      const p = presetId === "all" || presetId === "min" ? presetId : "default";
      const newlyOpened = [];
      for (const v of activeViews) {
        const prev = isViewOpen(v.id);
        const next = p === "all" ? true : p === "min" ? (v.id === "overview_population" || v.id === "loc_summary") : !!v.defaultOpen;
        state.openViews[v.id] = next;
        syncViewDom(v.id);
        if (next && !prev) newlyOpened.push(v.id);
      }
      saveViewPrefs();
      syncSidebarCountsAndPresets();
      for (const vid of newlyOpened) paintOpenedView(vid, "none");
    }

    function jumpToView(viewId) {
      const v = activeViewById.get(viewId);
      if (!v) return;
      if (!isViewOpen(viewId)) setViewOpen(viewId, true);
      setActiveSidebarView(viewId);
      setActiveNavBand(v.bandId);
      if (state.sidebarMobileOpen) {
        state.sidebarMobileOpen = false;
        syncSidebarUi();
      }
      const panelEl = $(`view-panel-${viewId}`);
      if (panelEl && typeof panelEl.scrollIntoView === "function") {
        panelEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }

    function renderAtlasSidebar() {
      if (!sidebarEl) return;
      const viewBadge = (vid) => {
        if (vid === "loc_summary") {
          const cl = (dossier.locSummary && dossier.locSummary.totals && Number(dossier.locSummary.totals.codeLines)) || Number(kpis.authoredSourceLoc) || 0;
          return cl ? fmtCompactLoc(cl) : "";
        }
        if (vid === "arch_blueprint" && packages.length) return `${packages.length} pkg`;
        if (vid === "complexity_terrain" && annotations.length) return `${annotations.length}`;
        if (vid === "mnemonic_wall" && files.length) return fmtCompactCount(files.length);
        if (vid === "commits_pulls") {
          const rc = Array.isArray(dossier.recentCommits) ? dossier.recentCommits.length : 0;
          return rc ? `${rc}` : "";
        }
        if (vid === "docs_readme" && docsCatalog.length) return `${docsCatalog.length}`;
        if (vid === SUPPLY_CHAIN_VIEW.id && hasDeps) {
          const m = (dossier.externalDeps && dossier.externalDeps.metrics) || {};
          const cves = Number(m.cveSummary && m.cveSummary.uniqueAdvisories) || 0;
          if (cves > 0) return `${cves} CVE`;
          const ext = Number(m.externalNodes) || 0;
          return ext ? `${fmtCompactCount(ext)} pkg` : "";
        }
        return "";
      };
      const groupsHtml = activeBands.map((b) => {
        const vs = activeViewsByBand.get(b.id) || [];
        const bandOpen = vs.filter((v) => isViewOpen(v.id)).length;
        const itemsHtml = vs.map((v) => {
          const on = isViewOpen(v.id);
          const act = state.activeViewId === v.id;
          const badge = viewBadge(v.id);
          return `<li class="atlas-nav-item${on ? "" : " is-view-closed"}${act ? " is-active" : ""}" id="atlas-nav-item-${v.id}" data-nav-view="${v.id}"><button type="button" class="atlas-vis-btn${on ? " is-open" : ""}" id="atlas-vis-${v.id}" data-vis-toggle="${v.id}" aria-pressed="${on}" aria-label="Toggle ${esc(v.title)}" title="${on ? "Hide view" : "Show view"}"></button><button type="button" class="atlas-nav-jump" data-view-jump="${v.id}" title="${esc(v.title)} — ${esc(v.shortSub)}">${esc(v.title)}</button>${badge ? `<span class="atlas-nav-badge">${esc(badge)}</span>` : ""}</li>`;
        }).join("");
        return `<div class="atlas-nav-group" data-nav-band="${b.id}"><button type="button" class="atlas-nav-cat" data-nav-band-jump="${b.id}"><span>${esc(b.label)}</span><span class="atlas-nav-cat-count" id="atlas-band-count-${b.id}">${bandOpen}/${vs.length}</span></button><ul class="atlas-nav-list">${itemsHtml}</ul></div>`;
      }).join("");
      const activePreset = detectActivePreset();
      const openCnt = activeViews.filter((v) => isViewOpen(v.id)).length;
      sidebarEl.innerHTML = `<div class="atlas-sidebar-head"><div class="atlas-sidebar-top"><span class="atlas-sidebar-kicker">Atlas Directory</span><span class="atlas-open-count" id="atlas-open-count">${openCnt} / ${activeViews.length} open</span></div><div class="atlas-preset-bar"><div class="seg-group" role="group" aria-label="View layout presets"><button type="button" class="seg-btn${activePreset === "default" ? " is-active" : ""}" id="atlas-preset-default" data-atlas-preset="default" aria-pressed="${activePreset === "default"}">Default</button><button type="button" class="seg-btn${activePreset === "all" ? " is-active" : ""}" id="atlas-preset-all" data-atlas-preset="all" aria-pressed="${activePreset === "all"}">All</button><button type="button" class="seg-btn${activePreset === "min" ? " is-active" : ""}" id="atlas-preset-min" data-atlas-preset="min" aria-pressed="${activePreset === "min"}">Min</button></div></div></div>${groupsHtml}`;
    }
    if (sidebarEl) {
      addListener(sidebarEl, "click", (ev) => {
        if (!ev.target || typeof ev.target.closest !== "function") return;
        const pBtn = ev.target.closest("[data-atlas-preset]");
        if (pBtn) return applyViewPreset(pBtn.getAttribute("data-atlas-preset"));
        const visBtn = ev.target.closest("[data-vis-toggle]");
        if (visBtn) {
          const vid = visBtn.getAttribute("data-vis-toggle");
          if (vid) setViewOpen(vid, !isViewOpen(vid));
          return;
        }
        const jBtn = ev.target.closest("[data-view-jump]");
        if (jBtn) {
          const vid = jBtn.getAttribute("data-view-jump");
          if (vid) jumpToView(vid);
          return;
        }
        const bBtn = ev.target.closest("[data-nav-band-jump]");
        if (bBtn) {
          const bid = bBtn.getAttribute("data-nav-band-jump");
          const bandEl = bid ? $(bid) : null;
          if (bid) setActiveNavBand(bid);
          if (state.sidebarMobileOpen) { state.sidebarMobileOpen = false; syncSidebarUi(); }
          if (bandEl && typeof bandEl.scrollIntoView === "function") bandEl.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    }
    if (sidebarBackdropEl) {
      addListener(sidebarBackdropEl, "click", () => {
        state.sidebarMobileOpen = false;
        syncSidebarUi();
      });
    }
    renderAtlasSidebar();

    function formatPlayheadLabel(t) {
      if (t >= 0.995) return "HEAD";
      const rivLabels = (dossier.gitHistory && dossier.gitHistory.river && Array.isArray(dossier.gitHistory.river.labels)) ? dossier.gitHistory.river.labels : [];
      if (rivLabels.length >= 2) {
        const idx = clamp(Math.round(t * (rivLabels.length - 1)), 0, rivLabels.length - 1);
        if (rivLabels[idx]) return String(rivLabels[idx]);
      }
      if (state.timeCutoffTs) {
        try { return new Date(state.timeCutoffTs * 1000).toISOString().slice(0, 10); } catch (_err) { /* ignore */ }
      }
      return `${Math.round(t * 100)}%`;
    }

    const TIMELINE_VIEW_IDS = [
      "overview_river",
      "arch_blueprint", "coupling_matrix", "pcb_backplane",
      "complexity_terrain", "geological_tectonics", "subsystem_xray_multiples",
      "mnemonic_wall", "karyotype_genome", "itol_radial_tree",
      "bowtie_loom", "watershed_basin", "radial_hive_plot", "vertebral_spine",
      "subsystem_mini_rivers", "chronicle_strata",
    ];
    const deferredPlaybackViews = new Set();

    function isViewNearViewport(viewId) {
      const v = activeViewById.get(viewId);
      const el = $(`view-panel-${viewId}`) || (v ? $(v.bandId) : null);
      if (!el || typeof el.getBoundingClientRect !== "function") return true;
      const rect = el.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) return true;
      const vh = (typeof window !== "undefined" && Number.isFinite(window.innerHeight) && window.innerHeight > 0) ? window.innerHeight : 900;
      const pad = 180;
      return rect.bottom >= -pad && rect.top <= vh + pad;
    }

    function flushDeferredPlaybackViews(onlyVisible) {
      if (!deferredPlaybackViews.size) return;
      for (const vid of Array.from(deferredPlaybackViews)) {
        if (!isViewOpen(vid)) { deferredPlaybackViews.delete(vid); continue; }
        if (onlyVisible && !isViewNearViewport(vid)) continue;
        deferredPlaybackViews.delete(vid);
        paintView(vid, "none");
      }
    }

    function syncPlaybackUi(isPlaying) {
      state.timePlaying = !!isPlaying;
      if (playheadToggleBtn) {
        playheadToggleBtn.classList.toggle("is-active", state.timePlaying);
        playheadToggleBtn.setAttribute("aria-pressed", String(state.timePlaying));
        playheadToggleBtn.textContent = state.timePlaying ? "⏸ Pause" : "▶ Play";
      }
      if (!state.timePlaying) flushDeferredPlaybackViews(false);
    }

    function setTimePlayhead(nextT, playOpts) {
      const po = playOpts || {};
      const raw = Number(nextT);
      let t = Number.isFinite(raw) ? clamp(raw, 0.06, 1) : 1;
      if (t >= 0.995) t = 1;
      state.timePlayheadT = t;
      const rivLabels = (dossier.gitHistory && dossier.gitHistory.river && Array.isArray(dossier.gitHistory.river.labels)) ? dossier.gitHistory.river.labels : [];
      let effT = t;
      if (po.fromPlayback && t < 0.999 && rivLabels.length >= 2) {
        const steps = rivLabels.length - 1;
        effT = clamp(Math.round(t * steps) / steps, 0, 1);
      }
      const nextCutoffTs = t >= 0.999 ? null : (timeMaxTs > timeMinTs ? Math.round(timeMinTs + effT * (timeMaxTs - timeMinTs)) : null);
      const cutoffChanged = state.timeCutoffTs !== nextCutoffTs;
      state.timeCutoffTs = nextCutoffTs;
      if (playheadSliderEl) playheadSliderEl.value = String(Math.round(t * 100));
      if (playheadReadoutEl) {
        playheadReadoutEl.textContent = formatPlayheadLabel(t);
        playheadReadoutEl.classList.toggle("is-active", t < 0.999);
      }
      if (playheadResetBtn) playheadResetBtn.hidden = t >= 0.999;
      if (po.fromPlayback) {
        for (const vid of TIMELINE_VIEW_IDS) {
          if (!isViewOpen(vid)) continue;
          const needsContinuous = vid === "overview_river" || vid === "subsystem_mini_rivers" || vid === "chronicle_strata";
          if (!needsContinuous && !cutoffChanged) continue;
          if (!isViewNearViewport(vid)) { deferredPlaybackViews.add(vid); continue; }
          deferredPlaybackViews.delete(vid);
          paintView(vid, "none");
        }
      } else {
        deferredPlaybackViews.clear();
        paintOpenTimelineViews("layout");
      }
      if (modalOpen) paintModal("none");
    }

    function stopPlayheadPlayback() {
      if (playbackCtrl && typeof playbackCtrl.pause === "function") playbackCtrl.pause();
      if (fallbackRafId != null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(fallbackRafId);
        fallbackRafId = null;
      }
      syncPlaybackUi(false);
    }

    function togglePlayheadPlayback() {
      if (playbackCtrl && typeof playbackCtrl.toggle === "function") {
        playbackCtrl.toggle();
        return;
      }
      if (state.timePlaying) {
        stopPlayheadPlayback();
        return;
      }
      if (state.timePlayheadT >= 0.995) setTimePlayhead(0.06, { fromPlayback: true });
      syncPlaybackUi(true);
      fallbackLastTs = typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
      const step = (now) => {
        fallbackRafId = null;
        if (!state.timePlaying || disposed) return;
        const ts = typeof now === "number" && Number.isFinite(now) ? now : Date.now();
        const dt = Math.min(80, Math.max(0, ts - fallbackLastTs));
        fallbackLastTs = ts;
        let nextT = state.timePlayheadT + (dt / 7000) * (1.0 - 0.06);
        if (nextT > 1.0) nextT = 0.06 + ((nextT - 0.06) % (1.0 - 0.06));
        setTimePlayhead(nextT, { fromPlayback: true });
        if (state.timePlaying && !disposed && typeof requestAnimationFrame === "function") {
          fallbackRafId = requestAnimationFrame(step);
        }
      };
      if (typeof requestAnimationFrame === "function") fallbackRafId = requestAnimationFrame(step);
    }

    if (Shell && typeof Shell.createPlaybackController === "function") {
      playbackCtrl = Shell.createPlaybackController({
        minT: 0.06, maxT: 1.0, initialT: 1.0, restartT: 0.06, durationMs: 7000, loop: true,
        onFrame: (t) => setTimePlayhead(t, { fromPlayback: true }),
        onStateChange: (st) => syncPlaybackUi(!!(st && st.playing)),
      });
      cleanups.push(() => { if (playbackCtrl && typeof playbackCtrl.dispose === "function") playbackCtrl.dispose(); });
    } else {
      cleanups.push(() => stopPlayheadPlayback());
    }

    function setColorAxis(nextAxis) {
      const norm = normalizeColorAxis(nextAxis);
      state.colorAxis = norm;
      if (globalColorAxisEl) globalColorAxisEl.value = norm;
      const anatomySection = $("band-anatomy");
      if (anatomySection && typeof anatomySection.querySelectorAll === "function") {
        anatomySection.querySelectorAll("[data-wall-axis]").forEach((b) => {
          const on = normalizeColorAxis(b.getAttribute("data-wall-axis")) === norm;
          b.classList.toggle("is-active", on);
          b.setAttribute("aria-checked", String(on));
        });
      }
      paintOpenTimelineViews("layout");
      if (modalOpen) paintModal("layout");
    }

    function setReviewLens(nextOn) {
      state.showReviewLens = !!nextOn;
      if (lensToggleBtn) { lensToggleBtn.classList.toggle("is-on", state.showReviewLens); lensToggleBtn.textContent = `Review Lens: ${state.showReviewLens ? "On" : "Off"}`; lensToggleBtn.setAttribute("aria-pressed", String(state.showReviewLens)); }
      if (terrainLensPill) { terrainLensPill.classList.toggle("is-active", state.showReviewLens); terrainLensPill.textContent = `Review Lens: ${state.showReviewLens ? "On" : "Off"}`; }
      if (marginaliaCol) marginaliaCol.style.opacity = state.showReviewLens ? "" : "0.52";
      if (!state.showReviewLens) { state.hoveredAnnotationId = null; state.hoveredNoteY = null; highlightMarginNote(null, false); }
      renderMarginaliaCount();
      repaintAllCanvases("layout");
    }
    function setActiveNavBand(bandId) {
      if (!deckEl || typeof deckEl.querySelectorAll !== "function") return;
      deckEl.querySelectorAll(".dossier-nav-link").forEach((a) => {
        a.classList.toggle("is-active", a.getAttribute("href") === `#${bandId}`);
      });
    }
    if (deckEl) {
      const mark = String(repo.name || "D").trim().charAt(0).toUpperCase() || "D";
      const axisOptsHtml = GLOBAL_COLOR_AXES.map((a) => `<option value="${a.id}"${state.colorAxis === a.id ? " selected" : ""}>${esc(a.label)}</option>`).join("");
      const sidebarIconSvg = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/><line x1="5.75" y1="2.5" x2="5.75" y2="13.5"/></svg>`;
      const navLinksHtml = activeBands.map((b, idx) => `<a class="dossier-nav-link${idx === 0 ? " is-active" : ""}" href="#${b.id}">${esc(b.navLabel)}</a>`).join("");
      deckEl.innerHTML = `<div class="dossier-deck-inner"><div class="dossier-identity"><button type="button" class="sidebar-toggle-btn${state.sidebarCollapsed ? "" : " is-active"}" id="sidebar-toggle-btn" aria-label="Toggle Atlas View Directory" title="Toggle view directory (\\)" aria-expanded="${!state.sidebarCollapsed}">${sidebarIconSvg}</button><span class="dossier-mark" aria-hidden="true">${esc(mark)}</span><span class="dossier-repo-name">${esc(repo.fullName || repo.name || "Repository")}</span>${repo.headSha ? `<span class="dossier-sha-tag">${esc(repo.headSha)}</span>` : ""}</div><nav class="dossier-nav" aria-label="Dossier sections">${navLinksHtml}</nav><div class="dossier-deck-actions" id="dossier-deck-actions"><button type="button" class="lens-toggle is-on" id="lens-toggle-btn" aria-pressed="true">Review Lens: On</button><button type="button" class="cmdk-trigger" id="cmdk-open-btn">Search <span class="kbd-hint">⌘K</span></button><span id="dossier-fontset-slot" hidden></span><button type="button" class="btn" id="theme-toggle-btn" aria-label="Switch to Dark theme">☾ Dark</button></div></div><div class="global-deck-bar" id="global-deck-bar"><div class="global-deck-inner"><label class="deck-control" for="global-color-axis"><span class="deck-control-label">Color Axis</span><select class="deck-select" id="global-color-axis" aria-label="Global color axis">${axisOptsHtml}</select></label><span class="deck-divider" aria-hidden="true"></span><div class="deck-control playhead-wrap" id="playhead-wrap"><span class="deck-control-label">Timeline</span><button type="button" class="playhead-btn" id="playhead-toggle-btn" aria-pressed="false" aria-label="Play repository timeline">▶ Play</button><input type="range" class="playhead-slider" id="playhead-slider" min="6" max="100" value="100" aria-label="Repository timeline playhead"><span class="playhead-readout" id="playhead-readout">HEAD</span><button type="button" class="playhead-btn" id="playhead-reset-btn" hidden>Reset</button></div><span class="deck-kbd-hint"><span class="kbd-hint">\\</span> Sidebar · <span class="kbd-hint">⌘K</span> Search · <span class="kbd-hint">Shift+Click</span> Pin preview</span></div></div>`;
      sidebarToggleBtn = $("sidebar-toggle-btn");
      lensToggleBtn = $("lens-toggle-btn");
      globalColorAxisEl = $("global-color-axis");
      playheadToggleBtn = $("playhead-toggle-btn");
      playheadSliderEl = $("playhead-slider");
      playheadReadoutEl = $("playhead-readout");
      playheadResetBtn = $("playhead-reset-btn");
      if (sidebarToggleBtn) addListener(sidebarToggleBtn, "click", () => toggleSidebar());
      if (lensToggleBtn) addListener(lensToggleBtn, "click", () => setReviewLens(!state.showReviewLens));
      if ($("cmdk-open-btn")) addListener($("cmdk-open-btn"), "click", openCmdk);
      const fontsetSlotEl = $("dossier-fontset-slot");
      if (fontsetSlotEl) fontsetSlotEl.hidden = true;
      const liveFonts =
        o.liveFonts ||
        (hostWin && hostWin.VizzLiveFonts && typeof hostWin.VizzLiveFonts === "object" ? hostWin.VizzLiveFonts : null) ||
        (global && global.VizzLiveFonts && typeof global.VizzLiveFonts === "object" ? global.VizzLiveFonts : null);
      if (fontsetSlotEl && liveFonts && typeof liveFonts.load === "function") {
        Promise.resolve(liveFonts.load()).then((payload) => {
          if (disposed || !payload || !Array.isArray(payload.fontsets)) return;
          const usable = payload.fontsets.filter(
            (f) => f && (f.status === "cached" || f.status === "stale" || f.status === "system")
          );
          if (usable.length < 2 || $("sel-fontset")) return;
          const byId = Object.create(null);
          for (const f of payload.fontsets) {
            if (f && typeof f.id === "string") byId[f.id] = f;
          }
          const current =
            (typeof liveFonts.getCurrent === "function" && liveFonts.getCurrent()) ||
            (document.documentElement && typeof document.documentElement.getAttribute === "function"
              ? document.documentElement.getAttribute("data-app-font")
              : null) ||
            payload.active ||
            payload.default ||
            "public";
          const wrap = document.createElement("label");
          wrap.className = "deck-control dossier-fontset-ctl";
          wrap.setAttribute("for", "sel-fontset");
          const lbl = document.createElement("span");
          lbl.className = "deck-control-label";
          lbl.textContent = "Font";
          const sel = document.createElement("select");
          sel.className = "deck-select";
          sel.id = "sel-fontset";
          sel.setAttribute("aria-label", "Select interface fontset");
          const optionNodes = [];
          for (const f of payload.fontsets) {
            if (!f || typeof f.id !== "string") continue;
            const opt = document.createElement("option");
            opt.value = f.id;
            const ready = f.status === "cached" || f.status === "stale" || f.status === "system";
            opt.textContent = ready ? (f.label || f.id) : `${f.label || f.id} (not cached)`;
            opt.disabled = !ready;
            if (!ready) opt.title = `Run: vizz fonts pull ${f.id}`;
            if (f.id === current) {
              opt.selected = true;
              sel.value = f.id;
            }
            sel.appendChild(opt);
            optionNodes.push(opt);
          }
          const applySelectedFontset = (id, persist) => {
            const meta = byId[id];
            if (!meta || (meta.status !== "cached" && meta.status !== "stale" && meta.status !== "system")) {
              return;
            }
            if (typeof liveFonts.apply === "function") {
              liveFonts.apply(id, persist);
              return;
            }
            if (document.documentElement && typeof document.documentElement.setAttribute === "function") {
              document.documentElement.setAttribute("data-app-font", id);
            }
            const cssLink = $("vizz-fontset-css");
            if (cssLink && typeof cssLink.setAttribute === "function" && meta.cssUrl) {
              cssLink.setAttribute("href", meta.cssUrl);
            }
            const triggerRepaint = () => {
              if (disposed) return;
              if (themeCtrl && typeof themeCtrl.bumpFontEpoch === "function") {
                themeCtrl.bumpFontEpoch();
              } else {
                repaintAllCanvases("layout");
              }
            };
            const fontsReady = document.fonts && document.fonts.ready;
            if (fontsReady && typeof fontsReady.then === "function") {
              fontsReady.then(triggerRepaint, triggerRepaint);
            } else {
              triggerRepaint();
            }
          };
          addListener(sel, "change", () => applySelectedFontset(sel.value, true));
          wrap.appendChild(lbl);
          wrap.appendChild(sel);
          fontsetSlotEl.appendChild(wrap);
          fontsetSlotEl.hidden = false;
          try {
            const storageKey =
              typeof liveFonts.storageKey === "string" && liveFonts.storageKey
                ? liveFonts.storageKey
                : "vizz-fontset";
            const st = hostWin && hostWin.localStorage;
            const saved = st && typeof st.getItem === "function" ? st.getItem(storageKey) : null;
            if (saved && byId[saved] && saved !== current) {
              const opts = sel.options && sel.options.length ? sel.options : optionNodes;
              let validOpt = null;
              for (let i = 0; i < opts.length; i += 1) {
                if (opts[i] && opts[i].value === saved && !opts[i].disabled) {
                  validOpt = opts[i];
                  break;
                }
              }
              if (validOpt) {
                sel.value = saved;
                applySelectedFontset(saved, false);
              }
            }
          } catch (_e) {
            // Ignore storage errors
          }
        }).catch(() => {});
      }
      const themeBtnEl = $("theme-toggle-btn");
      if (themeBtnEl && themeCtrl) {
        const syncThemeAria = () => {
          themeBtnEl.setAttribute("aria-label", themeCtrl.isDark() ? "Switch to Light theme" : "Switch to Dark theme");
        };
        const unbindTheme = themeCtrl.bindToggleButton(themeBtnEl, { lightLabel: "☀ Light", darkLabel: "☾ Dark" });
        if (typeof unbindTheme === "function") cleanups.push(unbindTheme);
        syncThemeAria();
        if (typeof themeCtrl.subscribe === "function") {
          const unsubThemeAria = themeCtrl.subscribe(syncThemeAria);
          if (typeof unsubThemeAria === "function") cleanups.push(unsubThemeAria);
        }
      }
      if (globalColorAxisEl) {
        globalColorAxisEl.value = state.colorAxis;
        addListener(globalColorAxisEl, "change", () => setColorAxis(globalColorAxisEl.value));
      }
      if (playheadToggleBtn) addListener(playheadToggleBtn, "click", togglePlayheadPlayback);
      if (playheadSliderEl) {
        addListener(playheadSliderEl, "input", () => {
          stopPlayheadPlayback();
          const t = clamp(Number(playheadSliderEl.value) / 100, 0.06, 1);
          if (playbackCtrl && typeof playbackCtrl.seek === "function") playbackCtrl.seek(t, { pause: true });
          else setTimePlayhead(t);
        });
      }
      if (playheadResetBtn) {
        addListener(playheadResetBtn, "click", () => {
          stopPlayheadPlayback();
          if (playbackCtrl && typeof playbackCtrl.seek === "function") playbackCtrl.seek(1, { pause: true });
          else setTimePlayhead(1);
        });
      }
      addListener(deckEl, "click", (ev) => {
        const navLink = ev.target && ev.target.closest && ev.target.closest(".dossier-nav-link");
        if (!navLink) return;
        snapHideHover();
        const href = navLink.getAttribute("href") || "";
        if (href.startsWith("#")) setActiveNavBand(href.slice(1));
      });
    }

    // ── Shared PlateRegistry + Lazy Per-View Stage Host (1×–4× Vector Zoom/Pan) ─
    const plateReg = PR && PR.createPlateRegistry ? PR.createPlateRegistry() : null;
    if (plateReg && DP && typeof DP.registerDossierPlates === "function") DP.registerDossierPlates(plateReg, { VizCanvas: VC, VizDoc: VZ });
    const mountedPlates = new Map();
    const viewHosts = new Map();
    const modalRenderers = new Map();

    // Single shared window drag-pan tracker across all zoomable stages + modal (zero extra global listeners!)
    let activePanHost = null;
    addListener(window, "mousemove", (ev) => {
      if (activePanHost && typeof activePanHost._onDragMove === "function") activePanHost._onDragMove(ev);
    });
    addListener(window, "mouseup", () => {
      if (activePanHost && typeof activePanHost._onDragEnd === "function") activePanHost._onDragEnd();
      activePanHost = null;
    });

    function createLensStageHost(cfg) {
      const { viewId, stageEl, canvasEl, zoomPctEl, initialPlateId, getData, getState, handlers, rendererPool } = cfg;
      if (!canvasEl || !plateReg || !PR || !PR.createPlateRenderer) return null;
      const h = handlers || {};
      const renderStage = createStagePainter(canvasEl);
      const localRenderers = rendererPool || new Map();
      const cam = { zoom: 1, panX: 0, panY: 0 };
      let activePlateId = initialPlateId, hoverHit = null, lastPtr = { x: 0, y: 0 };
      let dragging = false, dragMoved = false, dragX = 0, dragY = 0, startPanX = 0, startPanY = 0, dragResetTimer = null;
      let lastCw = 800, lastCh = Number(h.fallbackHeight) || 420;
      const localCleanups = [];
      const bindLocal = (target, ev, fn, opt) => {
        if (!target || typeof target.addEventListener !== "function") return;
        target.addEventListener(ev, fn, opt);
        localCleanups.push(() => { if (typeof target.removeEventListener === "function") target.removeEventListener(ev, fn, opt); });
      };

      const ensureRenderer = (pid) => {
        if (!pid) return null;
        if (localRenderers.has(pid)) return localRenderers.get(pid);
        const def = plateReg.get(pid);
        if (!def) return null;
        const r = PR.createPlateRenderer(def);
        localRenderers.set(pid, r);
        if (!rendererPool && typeof r.dispose === "function") cleanups.push(() => r.dispose());
        return r;
      };

      const usesNativeZoom = (pid) => pid === "mnemonic_wall";
      const resolveDefaultCursor = () => (cam.zoom > 1.01 ? "grab" : (typeof h.defaultCursor === "function" ? h.defaultCursor() : (h.defaultCursor || "default")));

      const syncZoomUi = () => {
        if (zoomPctEl) zoomPctEl.textContent = `${Math.round(cam.zoom * 100)}%`;
        if (stageEl) stageEl.classList.toggle("is-zoomed", cam.zoom > 1.01);
        if (!rendererPool && activePlateId === "mnemonic_wall") {
          state.viewZoom = Math.min(3.5, cam.zoom);
          state.panX = cam.panX;
          state.panY = cam.panY;
        }
      };

      const clampPan = () => {
        if (cam.zoom <= 1.01) { cam.panX = 0; cam.panY = 0; return; }
        const w = (stageEl && stageEl.clientWidth) || lastCw || 800;
        const hPx = (stageEl && stageEl.clientHeight) || lastCh || 480;
        cam.panX = clamp(cam.panX, -w * (cam.zoom - 1) * 0.55, w * (cam.zoom - 1) * 0.55);
        cam.panY = clamp(cam.panY, -hPx * (cam.zoom - 1) * 0.55, hPx * (cam.zoom - 1) * 0.55);
      };

      const setZoom = (nextZoom, transition) => {
        cam.zoom = clamp(Math.round(nextZoom * 100) / 100, 1, 4);
        clampPan();
        syncZoomUi();
        paint(transition || "layout");
      };

      const buildPlateState = (pid) => {
        const base = typeof getState === "function" ? getState(pid, cam) : {};
        if (usesNativeZoom(pid)) {
          return Object.assign({}, base, { viewZoom: Math.min(3.5, cam.zoom), panX: cam.panX, panY: cam.panY });
        }
        return base;
      };

      const paint = (transition) => {
        if (typeof h.isVisible === "function" && !h.isVisible()) return;
        const r = ensureRenderer(activePlateId);
        if (!r) return;
        const rect = canvasEl.getBoundingClientRect();
        const fallbackH = Number(h.fallbackHeight) || 420;
        lastCw = Math.max(240, Math.round(rect.width || canvasEl.clientWidth || 800));
        lastCh = Math.max(180, Math.round(rect.height || canvasEl.clientHeight || fallbackH));
        const isMiniRivers = activePlateId === "subsystem_mini_rivers";
        const hasExtHover = state.hoveredPackageId != null || state.hoveredAnnotationId != null || state.hoveredNoteY != null || state.hoveredFamilyId != null || isMiniRivers;
        const stageHover = (hoverHit || hasExtHover)
          ? Object.assign({}, hoverHit || {}, {
              hoveredPackageId: state.hoveredPackageId,
              hoveredAnnotationId: state.hoveredAnnotationId,
              noteY: state.hoveredNoteY,
              hoveredFamilyId: state.hoveredFamilyId,
              ...(isMiniRivers ? { timePlayheadT: state.timePlayheadT } : {}),
            })
          : null;
        const plateData = typeof getData === "function" ? getData(activePlateId) : dossier;
        const plateState = buildPlateState(activePlateId);
        const nativeZ = usesNativeZoom(activePlateId);
        const extraScale = nativeZ ? (cam.zoom > 3.5 ? cam.zoom / 3.5 : 1) : cam.zoom;
        renderStage(lastCw, lastCh, transition || "none", (ctx, cw, ch, dpr) => {
          if (extraScale > 1.001) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, cw, ch);
            ctx.clip();
            const px = nativeZ ? 0 : cam.panX;
            const py = nativeZ ? 0 : cam.panY;
            ctx.translate(cw * 0.5 + px, ch * 0.5 + py);
            ctx.scale(extraScale, extraScale);
            ctx.translate(-cw * 0.5, -ch * 0.5);
            const res = r.render(ctx, plateData, plateState, { w: cw, h: ch, dpr }, getPal(), stageHover);
            ctx.restore();
            return res;
          }
          return r.render(ctx, plateData, plateState, { w: cw, h: ch, dpr }, getPal(), stageHover);
        });
      };

      const hitTestAt = (clientX, clientY) => {
        const r = ensureRenderer(activePlateId);
        if (!r) return null;
        const rect = canvasEl.getBoundingClientRect();
        const cw = Math.max(1, rect.width || canvasEl.clientWidth || lastCw || 800);
        const ch = Math.max(1, rect.height || canvasEl.clientHeight || lastCh || 420);
        const lx = clientX - rect.left, ly = clientY - rect.top;
        const plateState = buildPlateState(activePlateId);
        const nativeZ = usesNativeZoom(activePlateId);
        const extraScale = nativeZ ? (cam.zoom > 3.5 ? cam.zoom / 3.5 : 1) : cam.zoom;
        if (extraScale > 1.001) {
          const px = nativeZ ? 0 : cam.panX;
          const py = nativeZ ? 0 : cam.panY;
          const wx = (lx - cw * 0.5 - px) / extraScale + cw * 0.5;
          const wy = (ly - ch * 0.5 - py) / extraScale + ch * 0.5;
          return r.hitTest(wx, wy, plateState);
        }
        return r.hitTest(lx, ly, plateState);
      };

      const applyPointer = (clientX, clientY) => {
        const ptr = { x: clientX, y: clientY };
        const hit = hitTestAt(clientX, clientY);
        const changed = hitKey(hoverHit) !== hitKey(hit);
        hoverHit = hit;
        canvasEl.style.cursor = hit ? "pointer" : resolveDefaultCursor();
        if (changed) { if (h.onHoverChange) h.onHoverChange(hit, activePlateId); paint("hover"); }
        if (hit) showHover(hit, canvasEl, activePlateId, ptr, false); else if (dockCtrl) dockCtrl.scheduleHide(220);
      };

      bindLocal(canvasEl, "mousemove", (ev) => {
        if (dragging) return;
        lastPtr = { x: ev.clientX, y: ev.clientY };
        if (dockCtrl && dockCtrl.shouldFreeze(lastPtr, () => applyPointer(lastPtr.x, lastPtr.y))) return;
        applyPointer(ev.clientX, ev.clientY);
      });
      bindLocal(canvasEl, "mouseleave", () => {
        canvasEl.style.cursor = resolveDefaultCursor();
        if (hoverHit) { hoverHit = null; if (h.onHoverChange) h.onHoverChange(null, activePlateId); paint("hover"); }
        if (dockCtrl) dockCtrl.scheduleHide(160);
      });
      bindLocal(canvasEl, "click", (ev) => {
        if (dragMoved) return;
        const hit = hitTestAt(ev.clientX, ev.clientY);
        if (!hit) return;
        if (ev.shiftKey && dockCtrl) {
          showHover(hit, canvasEl, activePlateId, { x: ev.clientX, y: ev.clientY }, true);
          dockCtrl.setPinned(true);
          return;
        }
        const r = ensureRenderer(activePlateId);
        if (r) r.onClick(hit, buildPlateState(activePlateId));
        if (h.onClick) h.onClick(hit, { x: ev.clientX, y: ev.clientY }, activePlateId);
      });
      if (h.enableZoom !== false) {
        bindLocal(canvasEl, "wheel", (ev) => {
          if (!ev.ctrlKey && !ev.metaKey) return;
          ev.preventDefault();
          setZoom(cam.zoom * (ev.deltaY < 0 ? 1.16 : 0.86), "none");
        }, { passive: false });
        bindLocal(canvasEl, "mousedown", (ev) => {
          if (ev.button !== 0 || cam.zoom <= 1.01) return;
          dragging = true; dragMoved = false; dragX = ev.clientX; dragY = ev.clientY;
          startPanX = cam.panX; startPanY = cam.panY;
          if (stageEl) stageEl.classList.add("is-panning");
          activePanHost = host;
        });
      }

      const host = {
        viewId: viewId || initialPlateId,
        getActivePlateId: () => activePlateId,
        getZoom: () => cam.zoom,
        setZoom,
        resetZoom: (tr) => { cam.zoom = 1; cam.panX = 0; cam.panY = 0; syncZoomUi(); paint(tr || "layout"); },
        paint,
        _onDragMove: (ev) => {
          if (!dragging) return;
          const dx = ev.clientX - dragX, dy = ev.clientY - dragY;
          if (Math.hypot(dx, dy) > 4) dragMoved = true;
          cam.panX = startPanX + dx; cam.panY = startPanY + dy;
          clampPan();
          syncZoomUi();
          paint("none");
        },
        _onDragEnd: () => {
          if (!dragging) return;
          dragging = false;
          if (stageEl) stageEl.classList.remove("is-panning");
          if (dragMoved) { dragResetTimer = setTimeout(() => { dragMoved = false; dragResetTimer = null; }, 0); }
        },
        teardownListeners: () => {
          if (activePanHost === host) activePanHost = null;
          if (dragResetTimer != null) { clearTimeout(dragResetTimer); dragResetTimer = null; }
          for (let i = localCleanups.length - 1; i >= 0; i--) localCleanups[i]();
          localCleanups.length = 0;
        },
        destroy: () => {
          host.teardownListeners();
          if (renderStage && typeof renderStage.destroy === "function") renderStage.destroy();
        },
      };
      if (!rendererPool) {
        cleanups.push(() => host.destroy());
        const hostKey = viewId || initialPlateId;
        viewHosts.set(hostKey, host);
        mountedPlates.set(initialPlateId, { plateId: initialPlateId, viewId: hostKey, paint, get renderer() { return localRenderers.get(initialPlateId) || null; } });
      }
      return host;
    }

    const paintView = (viewId, tr) => {
      if (viewId === "overview_river") { paintOverviewRiver(tr || "none"); return; }
      const host = viewHosts.get(viewId);
      if (host) host.paint(tr || "none");
      else {
        const p = mountedPlates.get(viewId);
        if (p) p.paint(tr || "none");
      }
    };
    const paintBandViews = (bandId, tr, optsBand) => {
      const skip = optsBand && optsBand.skipViewId;
      for (const v of activeViewsByBand.get(bandId) || []) {
        if (v.id === skip || !isViewOpen(v.id)) continue;
        if (v.kind === "plate" || v.kind === "river" || v.kind === "dom+plate") paintView(v.id, tr);
      }
    };
    function paintOpenTimelineViews(tr) {
      for (const vid of TIMELINE_VIEW_IDS) {
        if (isViewOpen(vid)) paintView(vid, tr);
      }
    }

    const onBand4AtlasDirty = () => {
      if (disposed) return;
      const mp = mountedPlates.get("mnemonic_wall");
      if (mp && mp.renderer && typeof mp.renderer.invalidate === "function") mp.renderer.invalidate("base");
      if (isViewOpen("mnemonic_wall")) paintView("mnemonic_wall", "none");
      if (modalOpen && state.modalView === "mnemonic_wall") {
        const mr = modalRenderers.get("mnemonic_wall");
        if (mr && typeof mr.invalidate === "function") mr.invalidate("base");
        paintModal("none");
      }
    };
    const getBand4Data = () => ({
      dossier,
      contentCache: contentCacheView,
      vizDocBudget: vizRegistry ? vizRegistry.budget : null,
      vizDocRegistry: vizRegistry,
      onAtlasDirty: onBand4AtlasDirty,
    });
    const getBand2State = () => ({ selectedPackageId: state.selectedPackageId, showReviewLens: state.showReviewLens, colorAxis: state.colorAxis, timeCutoffTs: state.timeCutoffTs });
    const getBand3State = () => ({ showReviewLens: state.showReviewLens, includeAllRoles: state.includeAllRoles, selectedPackageId: state.selectedPackageId, terrainYAxis: state.terrainYAxis, colorAxis: state.colorAxis, timeCutoffTs: state.timeCutoffTs });
    const getBand4State = () => ({ colorAxis: state.colorAxis, lodMode: state.lodMode, focusedBayId: state.focusedBayId || "", includeHarness: state.includeHarness, includeFixtures: state.includeFixtures, packageFilter: state.selectedPackageId || "", selectedPackageId: state.selectedPackageId || "", showReviewLens: state.showReviewLens, timeCutoffTs: state.timeCutoffTs });
    const getBand5State = () => ({ layers: { ...state.edgeLayers }, packageFilter: state.selectedPackageId || "", selectedPackageId: state.selectedPackageId || "", focusedFileIdx: state.focusedFileIdx, showReviewLens: state.showReviewLens, colorAxis: state.colorAxis, timeCutoffTs: state.timeCutoffTs });
    const getMiniRiversState = () => ({ riverMetric: state.miniRiverMetric, timePlayheadT: state.timePlayheadT, timeCutoffTs: state.timeCutoffTs, colorAxis: state.colorAxis, riverSoloId: state.riverSoloId });
    const getChronicleState = () => ({ timePlayheadT: state.timePlayheadT, timeCutoffTs: state.timeCutoffTs, selectedPackageId: state.selectedPackageId || "", colorAxis: state.colorAxis, riverSoloId: state.riverSoloId });

    // ── Interactive Code Cycle Inspector Popover (#cycle-inspector-popover) ─
    const CYCLE_EDGE_INITIAL_CAP = 40;
    let cyclePopoverEl = $("cycle-inspector-popover");
    let cyclePopoverOwned = false;
    let cyclePopoverBound = false;
    let lastCycleTriggerEl = null;
    const cycleState = { sccIdx: 0, focusFileIdx: null, filterToFocus: false, showAllEdges: false };

    function ensureCyclePopoverEl() {
      if (!cyclePopoverEl) cyclePopoverEl = $("cycle-inspector-popover");
      if (!cyclePopoverEl && typeof document !== "undefined" && typeof document.createElement === "function") {
        const el = document.createElement("div");
        el.id = "cycle-inspector-popover";
        el.className = "cycle-inspector-bg";
        el.setAttribute("role", "dialog");
        el.setAttribute("aria-modal", "true");
        el.setAttribute("aria-labelledby", "cycle-inspector-title");
        el.setAttribute("aria-hidden", "true");
        const parent =
          document.body ||
          (plateModalEl && plateModalEl.parentNode) ||
          (readerBg && readerBg.parentNode) ||
          document.documentElement;
        if (parent && typeof parent.appendChild === "function") parent.appendChild(el);
        cyclePopoverEl = el;
        cyclePopoverOwned = true;
      }
      if (cyclePopoverEl && !cyclePopoverBound) {
        cyclePopoverBound = true;
        addListener(cyclePopoverEl, "click", (ev) => {
          if (ev.target === cyclePopoverEl) { closeCycleInspector(); return; }
          if (!ev.target || typeof ev.target.closest !== "function") return;
          if (ev.target.closest("[data-cycle-close]")) { closeCycleInspector(); return; }
          const openBtn = ev.target.closest("[data-cycle-open-file]");
          if (openBtn) {
            const p = openBtn.getAttribute("data-cycle-open-file");
            if (p) openReader(p, 1);
            return;
          }
          const tabBtn = ev.target.closest("[data-cycle-scc-idx]");
          if (tabBtn) {
            const idx = Number(tabBtn.getAttribute("data-cycle-scc-idx"));
            if (Number.isInteger(idx) && idx >= 0 && idx < codeCycleSccs.length) {
              cycleState.sccIdx = idx;
              cycleState.focusFileIdx = null;
              cycleState.filterToFocus = false;
              cycleState.showAllEdges = false;
              renderCycleInspector();
            }
            return;
          }
          const filtBtn = ev.target.closest("[data-cycle-edge-filter]");
          if (filtBtn) {
            const mode = filtBtn.getAttribute("data-cycle-edge-filter");
            cycleState.filterToFocus = mode === "focused" && cycleState.focusFileIdx != null;
            cycleState.showAllEdges = false;
            renderCycleInspector();
            return;
          }
          if (ev.target.closest("[data-cycle-show-all-edges]")) {
            cycleState.showAllEdges = true;
            renderCycleInspector();
            return;
          }
          const focusBtn = ev.target.closest("[data-cycle-focus-file]");
          if (focusBtn) {
            const fi = Number(focusBtn.getAttribute("data-cycle-focus-file"));
            if (Number.isFinite(fi)) {
              cycleState.focusFileIdx = cycleState.focusFileIdx === fi ? null : fi;
              if (cycleState.focusFileIdx == null) cycleState.filterToFocus = false;
              cycleState.showAllEdges = false;
              renderCycleInspector();
            }
          }
        });
      }
      return cyclePopoverEl;
    }

    function renderCycleInspector() {
      const el = ensureCyclePopoverEl();
      if (!el || !codeCycleSccs.length) return;
      const activeIdx = clamp(cycleState.sccIdx, 0, codeCycleSccs.length - 1);
      cycleState.sccIdx = activeIdx;
      const scc = codeCycleSccs[activeIdx];
      const focusIdx = cycleState.focusFileIdx != null && scc.fileIdxSet.has(cycleState.focusFileIdx) ? cycleState.focusFileIdx : null;
      const focusedFile = focusIdx != null ? scc.files.find((f) => f && f.i === focusIdx) || null : null;
      if (!focusedFile) cycleState.filterToFocus = false;

      // Disambiguate duplicate basenames within this SCC for crisp edge labels
      const nameCounts = new Map();
      for (const mf of scc.files) {
        const nm = (mf && (mf.name || mf.path)) || "";
        nameCounts.set(nm, (nameCounts.get(nm) || 0) + 1);
      }
      const dispName = (mf) => {
        if (!mf) return "";
        const nm = mf.name || mf.path || "";
        if ((nameCounts.get(nm) || 0) <= 1 || !mf.path || mf.path === nm) return nm;
        const segs = String(mf.path).split("/");
        return segs.length > 2 ? segs.slice(-2).join("/") : String(mf.path);
      };

      const loop = findRepresentativeCycleLoop(scc, focusIdx);
      const omittedSteps = Number(loop && loop.omittedSteps) || 0;
      const hopCount = Math.max(0, loop.length - 1) + omittedSteps;
      const loopHtml = loop.length >= 2
        ? loop.map((lf, li) => {
            const isFoc = focusIdx != null && lf.i === focusIdx;
            const chip = `<button type="button" class="cycle-loop-chip${isFoc ? " is-focused" : ""}" data-cycle-open-file="${esc(lf.path)}" title="Open ${esc(lf.path)} in Reader">${esc(dispName(lf))}</button>`;
            if (li === loop.length - 1) return chip;
            const isEllipsisBeforeClose = omittedSteps > 0 && li === loop.length - 2;
            const arrow = `<span class="cycle-loop-arrow" aria-hidden="true">&rarr;</span>`;
            return isEllipsisBeforeClose
              ? `${chip}${arrow}<span class="cycle-loop-ellipsis">&hellip; +${fmtNum(omittedSteps)} more</span>${arrow}`
              : `${chip}${arrow}`;
          }).join("")
        : `<span class="cycle-empty-note">No closed cycle loop extracted.</span>`;

      const touchingEdges = focusedFile ? scc.edges.filter((e) => e.f === focusedFile.i || e.t === focusedFile.i) : [];
      const orderedAllEdges = focusedFile
        ? scc.edges.slice().sort((a, b) => {
            const aOut = a.f === focusedFile.i ? 0 : a.t === focusedFile.i ? 1 : 2;
            const bOut = b.f === focusedFile.i ? 0 : b.t === focusedFile.i ? 1 : 2;
            return aOut - bOut;
          })
        : scc.edges;
      const activeEdges = cycleState.filterToFocus && focusedFile ? touchingEdges : orderedAllEdges;
      const visibleEdges = cycleState.showAllEdges ? activeEdges : activeEdges.slice(0, CYCLE_EDGE_INITIAL_CAP);
      const hiddenEdgeCount = Math.max(0, activeEdges.length - visibleEdges.length);

      const edgesHtml = visibleEdges.map((e) => {
        const fromF = e.fromFile || { path: `#${e.f}`, name: `#${e.f}` };
        const toF = e.toFile || { path: `#${e.t}`, name: `#${e.t}` };
        const touchesFocus = !!(focusedFile && (e.f === focusedFile.i || e.t === focusedFile.i));
        const kindLbl = e.privatePiercing ? "private-piercing" : (e.k || "imports");
        const kindTone = e.privatePiercing ? "tone-danger" : (e.k === "build-seam" ? "tone-warn" : "tone-accent");
        return `<div class="cycle-edge-row${touchesFocus ? " is-focused" : ""}"><button type="button" class="cycle-file-btn" data-cycle-open-file="${esc(fromF.path)}" title="${esc(fromF.path)}">${esc(dispName(fromF))}</button><span class="cycle-edge-arrow" aria-hidden="true">&rarr;</span><button type="button" class="cycle-file-btn" data-cycle-open-file="${esc(toF.path)}" title="${esc(toF.path)}">${esc(dispName(toF))}</button><span class="sem-chip ${kindTone} cycle-edge-kind">${esc(kindLbl)}</span></div>`;
      }).join("");

      const edgeFilterHtml = focusedFile
        ? `<div class="seg-group" role="group" aria-label="Filter cycle links"><button type="button" class="seg-btn${!cycleState.filterToFocus ? " is-active" : ""}" data-cycle-edge-filter="all" aria-pressed="${!cycleState.filterToFocus}">All links (${fmtNum(scc.edgeCount)})</button><button type="button" class="seg-btn${cycleState.filterToFocus ? " is-active" : ""}" data-cycle-edge-filter="focused" aria-pressed="${cycleState.filterToFocus}">Touching ${esc(focusedFile.name)} (${fmtNum(touchingEdges.length)})</button></div>`
        : "";

      const tabsHtml = codeCycleSccs.length > 1
        ? `<div class="cycle-inspector-tabs"><span class="cycle-section-kicker">Cycles (${fmtNum(codeCycleSccs.length)})</span><div class="seg-group" role="tablist" aria-label="Circular code dependency components">${codeCycleSccs.map((s, si) => `<button type="button" class="seg-btn${si === activeIdx ? " is-active" : ""}" role="tab" aria-selected="${si === activeIdx}" data-cycle-scc-idx="${si}">#${s.rank} (${fmtNum(s.size)}f)</button>`).join("")}</div></div>`
        : "";

      const filesHtml = scc.files.map((mf) => {
        const inD = (scc.inDegByIdx && scc.inDegByIdx.get(mf.i)) || 0;
        const outD = (scc.outDegByIdx && scc.outDegByIdx.get(mf.i)) || 0;
        const isFoc = focusIdx != null && mf.i === focusIdx;
        const pkgLabel = mf.packageId || mf.group || "";
        return `<div class="cycle-file-row${isFoc ? " is-focused" : ""}"><div class="cycle-file-main"><div class="cycle-file-top"><span class="cycle-file-name">${esc(mf.name || mf.path)}</span>${pkgLabel ? `<span class="sem-chip tone-muted">${esc(pkgLabel)}</span>` : ""}</div><div class="cycle-file-path">${esc(mf.path)}</div></div><div class="cycle-file-metrics"><span class="cycle-metric-pill" title="Lines of code">${fmtNum(mf.loc || 0)} LOC</span><span class="cycle-metric-pill" title="Intra-cycle incoming / outgoing links">&darr;${fmtNum(inD)} / &uarr;${fmtNum(outD)}</span></div><div class="cycle-file-actions"><button type="button" class="cycle-focus-btn${isFoc ? " is-active" : ""}" data-cycle-focus-file="${mf.i}" aria-pressed="${isFoc}" title="Focus loop and links on ${esc(mf.name || mf.path)}">${isFoc ? "Focused" : "Focus"}</button><button type="button" class="cycle-open-btn" data-cycle-open-file="${esc(mf.path)}" title="Open ${esc(mf.path)} in Reader">Open</button></div></div>`;
      }).join("");

      const openFocusBtnHtml = focusedFile
        ? `<button type="button" class="cycle-open-primary-btn" data-cycle-open-file="${esc(focusedFile.path)}" title="Open ${esc(focusedFile.path)} in Reader">Open ${esc(focusedFile.name)}</button>`
        : "";

      el.innerHTML = `<div class="cycle-inspector-backdrop" data-cycle-close="1"></div><div class="cycle-inspector-card"><div class="cycle-inspector-head"><div class="cycle-inspector-head-left"><h3 class="cycle-inspector-title" id="cycle-inspector-title">Circular Code Dependency &middot; Cycle #${scc.rank}</h3><div class="cycle-inspector-meta"><span class="sem-chip tone-danger">${fmtNum(scc.size)} file${pl(scc.size)}</span><span class="sem-chip tone-warn">${fmtNum(scc.edgeCount)} cycle link${pl(scc.edgeCount)}</span><span class="sem-chip tone-muted">${fmtNum(scc.packages.length)} package${pl(scc.packages.length)}</span></div></div><div class="cycle-inspector-head-actions">${openFocusBtnHtml}<button type="button" class="cycle-close-btn" id="cycle-inspector-close" data-cycle-close="1" aria-label="Close cycle inspector">&times; Close <span class="kbd-hint">ESC</span></button></div></div>${tabsHtml}<div class="cycle-inspector-body"><section class="cycle-section"><div class="cycle-section-head"><h4 class="cycle-section-kicker">Shortest Closed Cycle Loop (${fmtNum(hopCount)} step${pl(hopCount)})</h4><span class="cycle-section-hint">Click any file chip to open in Reader</span></div><div class="cycle-loop-chain">${loopHtml}</div></section><section class="cycle-section"><div class="cycle-section-head"><h4 class="cycle-section-kicker">Directed Cycle Links (${fmtNum(activeEdges.length)}${cycleState.filterToFocus ? ` of ${fmtNum(scc.edgeCount)}` : ""})</h4>${edgeFilterHtml}</div><div class="cycle-edge-list">${edgesHtml || `<div class="cycle-empty-note">No directed cycle links match this filter.</div>`}</div>${hiddenEdgeCount > 0 ? `<button type="button" class="cycle-show-all-btn" data-cycle-show-all-edges="1">Show all ${fmtNum(activeEdges.length)} links (+${fmtNum(hiddenEdgeCount)} more)</button>` : ""}</section><section class="cycle-section"><div class="cycle-section-head"><h4 class="cycle-section-kicker">Cycle Files (${fmtNum(scc.size)})</h4><span class="cycle-section-hint">Sorted by intra-cycle degree</span></div><div class="cycle-files-list">${filesHtml}</div></section></div></div>`;
    }

    function openCycleInspector(optsOpen) {
      if (!codeCycleSccs.length) return false;
      const co = optsOpen || {};
      const focusFile = co.focusFile || null;
      let nextSccIdx = 0;
      if (focusFile && codeCycleSccByFileIdx.has(focusFile.i)) {
        nextSccIdx = codeCycleSccByFileIdx.get(focusFile.i);
      } else if (Number.isInteger(co.sccIdx) && co.sccIdx >= 0 && co.sccIdx < codeCycleSccs.length) {
        nextSccIdx = co.sccIdx;
      }
      const scc = codeCycleSccs[nextSccIdx];
      const nextFocusIdx = focusFile && scc.fileIdxSet.has(focusFile.i) ? focusFile.i : null;

      if (!cycleInspectorOpen) {
        const activeEl = typeof document !== "undefined" ? document.activeElement : null;
        lastCycleTriggerEl = co.triggerEl || (activeEl && activeEl !== document.body && activeEl !== document.documentElement ? activeEl : null);
      }
      if (dockCtrl) dockCtrl.hide();
      cycleState.sccIdx = nextSccIdx;
      cycleState.focusFileIdx = nextFocusIdx;
      cycleState.filterToFocus = false;
      cycleState.showAllEdges = false;
      cycleInspectorOpen = true;
      const el = ensureCyclePopoverEl();
      if (!el) { cycleInspectorOpen = false; return false; }
      renderCycleInspector();
      el.classList.add("is-open");
      el.setAttribute("aria-hidden", "false");
      const closeBtn = $("cycle-inspector-close");
      if (closeBtn && typeof closeBtn.focus === "function") {
        try { closeBtn.focus(); } catch (_err) { /* ignore */ }
      }
      return true;
    }

    function closeCycleInspector() {
      cycleInspectorOpen = false;
      if (cyclePopoverEl) {
        cyclePopoverEl.classList.remove("is-open");
        cyclePopoverEl.setAttribute("aria-hidden", "true");
      }
      const prevTrig = lastCycleTriggerEl;
      lastCycleTriggerEl = null;
      if (prevTrig && typeof prevTrig.focus === "function") {
        try { prevTrig.focus(); } catch (_err) { /* ignore detached focus */ }
      }
    }
    cleanups.push(() => {
      closeCycleInspector();
      if (cyclePopoverOwned && cyclePopoverEl && cyclePopoverEl.parentNode && typeof cyclePopoverEl.parentNode.removeChild === "function") {
        try { cyclePopoverEl.parentNode.removeChild(cyclePopoverEl); } catch (_err) { /* ignore */ }
      }
    });

    let focusMarginNote = () => {};
    function handleComplexityTerrainClick(hit, optsClick) {
      if (!hit) return;
      const co = optsClick || {};
      const inModal = !!co.inModal;
      const triggerEl = co.triggerEl || null;
      if (hit.type === "package") {
        const pid = resolveHitPkgId(hit);
        if (pid) {
          setSelectedPackage(pid);
          if (inModal) paintModal("layout");
        }
        return;
      }
      if (hit.type === "annotation") {
        const ann = hit.annotation;
        const isCycAnn = Boolean(hit.isCycleAnnotation || isCycleAnnotation(ann));
        if (inModal && isCycAnn && codeCycleSccs.length > 0) {
          const f = resolveHitFile(hit);
          const sccIdx = f && codeCycleSccByFileIdx.has(f.i) ? codeCycleSccByFileIdx.get(f.i) : 0;
          openCycleInspector({ sccIdx, triggerEl });
          return;
        }
        // Clicking any numbered Review Lens badge or focal callout pill NEVER opens hit.file;
        // scroll smoothly to and highlight the corresponding Review Lens sidenote instead.
        if (ann && ann.id) focusMarginNote(ann.id);
        return;
      }
      if (hit.type === "file") {
        const f = resolveHitFile(hit);
        if (!f) return;
        const isCycFile = Boolean(hit.isCycleFile || Number(f.cycCode) === 1 || codeCycleSccByFileIdx.has(f.i));
        if (isCycFile && codeCycleSccByFileIdx.has(f.i) && codeCycleSccs.length > 0) {
          openCycleInspector({ focusFile: f, triggerEl });
          return;
        }
        openReader(f.path, hit.line || (hit.annotation && hit.annotation.lineRange ? hit.annotation.lineRange[0] : 1));
        return;
      }
      const f = resolveHitFile(hit);
      if (f) openReader(f.path, hit.line || (hit.annotation && hit.annotation.lineRange ? hit.annotation.lineRange[0] : 1));
    }

    const LEGACY_BAND_TO_VIEW = Object.freeze({
      band1: "treemap_full",
      band2: "arch_blueprint",
      band3: "complexity_terrain",
      band4: "mnemonic_wall",
      band5: "bowtie_loom",
      band6: "subsystem_mini_rivers",
    });
    const plateModalEl = $("plate-modal");
    let modalHost = null, modalRiverPainter = null, modalRiverCanvas = null, lastModalRiverRes = null, modalCleanups = [], lastModalTriggerEl = null;

    function teardownModal() {
      if (modalHost) {
        if (typeof modalHost.destroy === "function") modalHost.destroy();
        else modalHost.teardownListeners();
        modalHost = null;
      }
      if (modalRiverPainter && typeof modalRiverPainter.destroy === "function") modalRiverPainter.destroy();
      modalRiverPainter = null;
      modalRiverCanvas = null;
      lastModalRiverRes = null;
      for (let i = modalCleanups.length - 1; i >= 0; i--) modalCleanups[i]();
      modalCleanups = [];
      modalRenderers.forEach((r) => { if (r && typeof r.dispose === "function") r.dispose(); });
      modalRenderers.clear();
    }

    function closePlateModal() {
      teardownModal();
      modalOpen = false;
      state.modalBand = null;
      state.modalView = null;
      if (dockCtrl) dockCtrl.hide();
      if (plateModalEl) {
        plateModalEl.classList.remove("is-open");
        plateModalEl.setAttribute("aria-hidden", "true");
      }
      const prevTrig = lastModalTriggerEl;
      lastModalTriggerEl = null;
      if (prevTrig && typeof prevTrig.focus === "function") {
        try { prevTrig.focus(); } catch (_err) { /* ignore detached focus */ }
      }
    }

    function paintModal(transition) {
      if (!modalOpen) return;
      if (modalHost) { modalHost.paint(transition || "none"); return; }
      if (state.modalView === "overview_river" && modalRiverCanvas && modalRiverPainter) {
        lastModalRiverRes = paintRiverInto(modalRiverCanvas, modalRiverPainter, transition || "none");
      }
    }

    function resolveModalConfig(viewIdOrBandId) {
      const target = LEGACY_BAND_TO_VIEW[viewIdOrBandId] || viewIdOrBandId;
      if (target === "overview_river" || target === "code_river") {
        return {
          viewId: "overview_river",
          plateId: "overview_river",
          bandKey: "band-overview",
          isRiver: true,
          title: "CodeRiver · Evolution Storyline",
        };
      }
      if (target === "treemap_compact" || target === "overview_population") {
        return { viewId: "treemap_compact", plateId: "treemap_compact", bandKey: "band-overview", isRiver: false, getData: () => dossier, getState: () => ({ measure: state.measure, showIgnored: state.showIgnored, treemapPath: "", selectedPackageId: state.selectedPackageId }) };
      }
      if (target === "treemap_full") {
        return { viewId: "treemap_full", plateId: "treemap_full", bandKey: "band-overview", isRiver: false, getData: () => dossier, getState: () => ({ measure: state.measure, showIgnored: state.showIgnored, treemapPath: state.treemapPath, selectedPackageId: state.selectedPackageId }) };
      }
      if (target === "arch_blueprint" || target === "coupling_matrix" || target === "pcb_backplane") {
        return { viewId: target, plateId: target, bandKey: "band-architecture", isRiver: false, getData: () => dossier, getState: getBand2State };
      }
      if (target === "complexity_terrain" || target === "geological_tectonics" || target === "subsystem_xray_multiples") {
        return { viewId: target, plateId: target, bandKey: "band-complexity", isRiver: false, getData: () => dossier, getState: getBand3State };
      }
      if (target === "mnemonic_wall" || target === "karyotype_genome" || target === "itol_radial_tree") {
        return { viewId: target, plateId: target, bandKey: "band-anatomy", isRiver: false, getData: getBand4Data, getState: getBand4State };
      }
      if (target === "bowtie_loom" || target === "watershed_basin" || target === "radial_hive_plot" || target === "vertebral_spine") {
        return { viewId: target, plateId: target, bandKey: "band-dependencies", isRiver: false, getData: () => dossier, getState: getBand5State };
      }
      if (target === "subsystem_mini_rivers") {
        return { viewId: target, plateId: target, bandKey: "band-evolution", isRiver: false, getData: () => dossier, getState: getMiniRiversState };
      }
      if (target === "chronicle_strata") {
        return { viewId: target, plateId: target, bandKey: "band-evolution", isRiver: false, getData: () => dossier, getState: getChronicleState };
      }
      return null;
    }

    function openPlateModal(viewIdOrBandId, triggerEl) {
      if (!plateModalEl) return;
      const cfg = resolveModalConfig(viewIdOrBandId);
      if (!cfg) return;
      if (!modalOpen) {
        const activeEl = typeof document !== "undefined" ? document.activeElement : null;
        lastModalTriggerEl = triggerEl || (activeEl && activeEl !== document.body && activeEl !== document.documentElement ? activeEl : null);
      }
      teardownModal();
      if (dockCtrl) dockCtrl.hide();
      modalOpen = true;
      state.modalView = cfg.viewId;
      state.modalBand = cfg.bandKey;
      const plateDef = !cfg.isRiver && plateReg ? plateReg.get(cfg.plateId) : null;
      const viewMeta = activeViewById.get(cfg.viewId);
      const titleTxt = cfg.title || (viewMeta && viewMeta.title) || (plateDef && plateDef.title) || "Plate Focus";
      plateModalEl.innerHTML = `<div class="plate-modal-backdrop" id="plate-modal-backdrop"></div><div class="plate-modal-card"><div class="plate-modal-head"><h3 class="plate-modal-title" id="plate-modal-title">${esc(titleTxt)}</h3><div class="plate-modal-actions">${cfg.isRiver ? renderRiverOverlayControlsHtml("modal-river") : `<div class="band-zoom-group" id="modal-zoom-group"><button type="button" id="modal-zoom-out" aria-label="Zoom out">&minus;</button><span id="modal-zoom-pct">100%</span><button type="button" id="modal-zoom-in" aria-label="Zoom in">+</button><button type="button" id="modal-zoom-reset">Reset</button></div>`}<button type="button" class="icon-btn" id="plate-modal-close" aria-label="Close full-screen focus">&times;</button></div></div><div class="plate-modal-stage" id="plate-modal-stage"><canvas id="canvas-plate-modal"></canvas></div>${cfg.isRiver ? `<div class="river-pinned-pr-bar" id="modal-river-pinned-pr" hidden></div>` : ""}<div class="plate-modal-foot"><span>${cfg.isRiver ? "Hover PR rail for merge lineage · Click PR marker to pin · Click file dot to open Reader · Click stream to solo" : "Hover marks for live code preview · Shift+Click to pin · ⌘/Ctrl+Scroll zoom · Drag to pan"}</span><span>Press <span class="kbd-hint">ESC</span> to close</span></div></div>`;
      plateModalEl.classList.add("is-open");
      plateModalEl.setAttribute("aria-hidden", "false");

      const bindModal = (el, ev, fn, opt) => {
        if (!el || typeof el.addEventListener !== "function") return;
        el.addEventListener(ev, fn, opt);
        modalCleanups.push(() => { if (typeof el.removeEventListener === "function") el.removeEventListener(ev, fn, opt); });
      };
      const modalCloseBtn = $("plate-modal-close");
      bindModal($("plate-modal-backdrop"), "click", closePlateModal);
      bindModal(modalCloseBtn, "click", closePlateModal);
      if (modalCloseBtn && typeof modalCloseBtn.focus === "function") {
        try { modalCloseBtn.focus(); } catch (_err) { /* ignore */ }
      }

      const modalCanvas = $("canvas-plate-modal"), modalStage = $("plate-modal-stage"), modalZoomPct = $("modal-zoom-pct");
      if (cfg.isRiver) {
        modalRiverCanvas = modalCanvas;
        modalRiverPainter = modalCanvas ? createStagePainter(modalCanvas) : null;
        lastModalRiverRes = paintRiverInto(modalRiverCanvas, modalRiverPainter, "none");
        syncPinnedPrBars();
        bindModal(plateModalEl, "click", (ev) => { handleRiverToolbarClick(ev); });
        bindModal(plateModalEl, "change", (ev) => { handleRiverToolbarChange(ev); });
        bindModal(plateModalEl, "mouseover", (ev) => { handleRiverPinnedBarHover(ev, true); });
        bindModal(plateModalEl, "mouseout", (ev) => { handleRiverPinnedBarHover(ev, false); });
        if (modalCanvas) {
          bindModal(modalCanvas, "mousemove", (ev) => {
            if (!lastModalRiverRes) return;
            const rect = modalCanvas.getBoundingClientRect();
            const hit = lastModalRiverRes.hitTest(ev.clientX - rect.left, ev.clientY - rect.top);
            const nb = hit ? hit.bucketIdx : null, ns = hit ? hit.seriesIdx : null;
            const nextPrId = hit && hit.isPullRequest ? hit.prId : null;
            const nextPrFile = hit && hit.isPrFileDot ? hit.filePath : null;
            modalCanvas.style.cursor = hit && (hit.isPullRequest || hit.seriesIdx != null) ? "pointer" : "ew-resize";
            if (
              nb !== state.riverHoverBucket ||
              ns !== state.riverHoverSeries ||
              nextPrId !== state.hoveredRiverPrId ||
              nextPrFile !== state.hoveredRiverPrFilePath
            ) {
              state.riverHoverBucket = nb; state.riverHoverSeries = ns;
              state.hoveredRiverPrId = nextPrId; state.hoveredRiverPrFilePath = nextPrFile;
              lastModalRiverRes = paintRiverInto(modalRiverCanvas, modalRiverPainter, "hover");
              paintAllRivers("hover");
            }
            if (hit) showHover(hit, modalCanvas, "code_river_modal", { x: ev.clientX, y: ev.clientY }, false);
            else if (dockCtrl) dockCtrl.scheduleHide(180);
          });
          bindModal(modalCanvas, "click", (ev) => {
            if (!lastModalRiverRes) return;
            const rect = modalCanvas.getBoundingClientRect();
            const hit = lastModalRiverRes.hitTest(ev.clientX - rect.left, ev.clientY - rect.top);
            if (hit && hit.isPrFileDot && hit.filePath) {
              openReader(hit.filePath, 1);
              return;
            }
            if (hit && hit.isPullRequest && hit.prId) {
              togglePinnedRiverPr(hit.prId);
              return;
            }
            if (hit && hit.seriesIdx != null && lastRiverSeries[hit.seriesIdx]) {
              const sid = lastRiverSeries[hit.seriesIdx].id;
              state.riverSoloId = state.riverSoloId === sid ? null : sid;
              lastModalRiverRes = paintRiverInto(modalRiverCanvas, modalRiverPainter, "layout");
              updateRiverReadout(hit);
              paintAllRivers("layout");
              paintBandViews("band-evolution", "layout");
            }
          });
          bindModal(modalCanvas, "mouseleave", () => {
            state.riverHoverBucket = null; state.riverHoverSeries = null;
            state.hoveredRiverPrId = null; state.hoveredRiverPrFilePath = null;
            lastModalRiverRes = paintRiverInto(modalRiverCanvas, modalRiverPainter, "hover");
            paintAllRivers("hover");
            if (dockCtrl) dockCtrl.scheduleHide(160);
          });
        }
      } else {
        modalHost = createLensStageHost({
          viewId: "modal",
          stageEl: modalStage,
          canvasEl: modalCanvas,
          zoomPctEl: modalZoomPct,
          initialPlateId: cfg.plateId,
          rendererPool: modalRenderers,
          getData: cfg.getData,
          getState: cfg.getState,
          handlers: {
            fallbackHeight: 680,
            onClick: (hit) => {
              if (!hit) return;
              if (cfg.plateId === "complexity_terrain") {
                handleComplexityTerrainClick(hit, { inModal: true, triggerEl: modalCanvas });
                return;
              }
              if (hit.type === "river-subsystem") {
                state.riverSoloId = state.riverSoloId === hit.id ? null : hit.id;
                paintModal("layout");
                paintOverviewRiver("layout");
                paintBandViews("band-evolution", "layout");
                return;
              }
              if (hit.type === "treemap-cell") {
                handleTreemapFullClick(hit, true);
                return;
              }
              if (hit.type === "bay") { setFocusedBay(hit.bayId, hit.bayLabel, hit.fileCount); paintModal("layout"); return; }
              if (hit.type === "symbol" && hit.file) return openReader(hit.file.path, hit.line || 1);
              if (hit.type === "package") { const pid = resolveHitPkgId(hit); if (pid) { setSelectedPackage(pid); paintModal("layout"); return; } }
              const f = resolveHitFile(hit);
              if (f) openReader(f.path, hit.line || (hit.annotation && hit.annotation.lineRange ? hit.annotation.lineRange[0] : 1));
            },
          },
        });
        bindModal($("modal-zoom-in"), "click", () => modalHost && modalHost.setZoom(modalHost.getZoom() + 0.35, "layout"));
        bindModal($("modal-zoom-out"), "click", () => modalHost && modalHost.setZoom(modalHost.getZoom() - 0.35, "layout"));
        bindModal($("modal-zoom-reset"), "click", () => modalHost && modalHost.resetZoom("layout"));
        paintModal("none");
      }
    }
    cleanups.push(() => { teardownModal(); });

    function setTerrainYAxis(nextAxis) {
      const y = nextAxis === "churn" || nextAxis === "depth" ? nextAxis : "coupling";
      state.terrainYAxis = y;
      const sec = $("band-complexity");
      if (sec && typeof sec.querySelectorAll === "function") {
        sec.querySelectorAll("[data-terrain-yaxis]").forEach((b) => {
          const on = b.getAttribute("data-terrain-yaxis") === y;
          b.classList.toggle("is-active", on);
          b.setAttribute("aria-checked", String(on));
          if (typeof b.removeAttribute === "function") b.removeAttribute("aria-pressed");
        });
      }
      if (isViewOpen("complexity_terrain")) paintView("complexity_terrain", "layout");
      if (modalOpen && state.modalView === "complexity_terrain") paintModal("layout");
    }

    const renderViewZoomHtml = (viewId) =>
      `<div class="band-zoom-group" data-zoom-group="${viewId}"><button type="button" data-zoom-act="out" data-zoom-view="${viewId}" aria-label="Zoom out">&minus;</button><span id="zoom-pct-${viewId}">100%</span><button type="button" data-zoom-act="in" data-zoom-view="${viewId}" aria-label="Zoom in">+</button><button type="button" data-zoom-act="reset" data-zoom-view="${viewId}">Reset</button></div>`;
    const renderViewExpandHtml = (viewId) =>
      `<button type="button" class="band-expand-btn" data-expand-view="${viewId}" title="Full-screen plate focus" aria-label="Full-screen plate focus">⤢</button>`;
    const renderViewPanelHtml = (viewId, bodyHtml, optsPanel) => {
      const v = activeViewById.get(viewId);
      const po = optsPanel || {};
      const on = isViewOpen(viewId);
      const actionsHtml = po.actionsHtml || "";
      const paddedCls = po.padded ? " is-padded" : "";
      const extraCls = po.extraClass ? ` ${po.extraClass}` : "";
      return `<article class="view-panel${extraCls}${on ? "" : " is-collapsed"}" id="view-panel-${v.id}" data-view-id="${v.id}" data-band-id="${v.bandId}"><div class="view-panel-head" data-panel-head="${v.id}"><div class="view-panel-head-left"><button type="button" class="view-panel-toggle" id="view-toggle-${v.id}" data-view-toggle="${v.id}" aria-expanded="${on}" aria-controls="view-body-${v.id}"><span class="view-panel-chevron" aria-hidden="true">▸</span><span class="view-panel-title">${esc(v.title)}</span></button><span class="view-panel-sub">${esc(v.shortSub)}</span></div><span class="view-panel-state-pill" data-collapsed-only>Closed</span><div class="view-panel-actions">${actionsHtml}</div></div><div class="view-panel-body${paddedCls}" id="view-body-${v.id}"${on ? "" : " hidden"}>${bodyHtml}</div></article>`;
    };
    const handlePanelChromeClick = (ev) => {
      if (!ev.target || typeof ev.target.closest !== "function") return false;
      const tog = ev.target.closest("[data-view-toggle]");
      if (tog) {
        const vid = tog.getAttribute("data-view-toggle");
        if (vid) setViewOpen(vid, !isViewOpen(vid));
        return true;
      }
      const zBtn = ev.target.closest("[data-zoom-act][data-zoom-view]");
      if (zBtn) {
        const vid = zBtn.getAttribute("data-zoom-view"), act = zBtn.getAttribute("data-zoom-act");
        const host = vid ? viewHosts.get(vid) : null;
        if (host) {
          if (act === "in") host.setZoom(host.getZoom() + 0.35, "layout");
          else if (act === "out") host.setZoom(host.getZoom() - 0.35, "layout");
          else if (act === "reset") host.resetZoom("layout");
        }
        return true;
      }
      const expBtn = ev.target.closest("[data-expand-view]");
      if (expBtn) {
        const vid = expBtn.getAttribute("data-expand-view");
        if (vid) openPlateModal(vid, expBtn);
        return true;
      }
      const head = ev.target.closest("[data-panel-head]");
      if (head && !ev.target.closest(".view-panel-actions") && !ev.target.closest("button, a, input, select, label")) {
        const vid = head.getAttribute("data-panel-head");
        if (vid && !isViewOpen(vid)) {
          setViewOpen(vid, true);
          return true;
        }
      }
      return false;
    };

    // ── Unified Flagship CodeRiver State, Painting & Interaction (Band 1) ─
    let overviewRiverCanvas = null, overviewRiverPainter = null, overviewRiverReadout = null, overviewRiverPinnedEl = null, lastOverviewRiverRes = null;
    let lastRiverSeries = [];
    let activeRiverScrub = null;
    addListener(window, "mouseup", () => {
      if (activeRiverScrub) {
        activeRiverScrub.scrubbing = false;
        activeRiverScrub = null;
      }
    });

    function getPrLineage() {
      const gh = dossier.gitHistory || {};
      const plObj = gh.prLineage && typeof gh.prLineage === "object" ? gh.prLineage : {};
      return {
        prs: Array.isArray(plObj.prs) ? plObj.prs : [],
        paths: Array.isArray(plObj.paths) ? plObj.paths : [],
        categories: Array.isArray(plObj.categories) ? plObj.categories : [],
        languages: Array.isArray(plObj.languages) ? plObj.languages : [],
        subsystems: Array.isArray(plObj.subsystems) ? plObj.subsystems : [],
        fileModT: Array.isArray(plObj.fileModT) ? plObj.fileModT : [],
      };
    }

    function getShockwavesCount() {
      if (!Array.isArray(dossier.shockwaves)) return 0;
      return dossier.shockwaves.filter((sw) => sw && sw.idx != null && sw.idx >= 0).length;
    }

    function findPrById(prId) {
      if (!prId) return null;
      const prs = getPrLineage().prs;
      for (let i = 0; i < prs.length; i++) {
        if (prs[i] && String(prs[i].id) === String(prId)) return prs[i];
      }
      return null;
    }

    function fmtPrUtcDate(tsSec) {
      const n = Number(tsSec);
      if (!Number.isFinite(n) || n <= 0) return "";
      try {
        const d = new Date(n * 1000);
        if (Number.isNaN(d.getTime())) return "";
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
      } catch (_err) {
        return "";
      }
    }

    function formatRiverPrToggleLabel() {
      const tot = getPrLineage().prs.length;
      if (tot === 0) return "PRs · 0";
      const vis = state.riverPrCap > 0 && tot > state.riverPrCap ? state.riverPrCap : tot;
      return vis < tot ? `PRs · ${fmtNum(vis)}/${fmtNum(tot)}` : `PRs · ${fmtNum(tot)}`;
    }

    function renderRiverPrControlsHtml(prefix) {
      const tot = getPrLineage().prs.length;
      const isOn = !!(state.showRiverPrs && tot > 0);
      const capDisabled = !isOn || tot === 0;
      const capOpts = RIVER_PR_CAPS.map((cap) => {
        const val = cap > 0 ? String(cap) : "all";
        const lbl = cap > 0 ? String(cap) : "All";
        const sel = (cap > 0 ? state.riverPrCap === cap : state.riverPrCap <= 0) ? " selected" : "";
        return `<option value="${val}"${sel}>${lbl}</option>`;
      }).join("");
      return `<div class="river-pr-ctl-group" id="${prefix}-pr-ctl-group"><button type="button" class="dossier-pill river-pr-toggle${isOn ? " is-active" : ""}${tot === 0 ? " is-off" : ""}" id="${prefix}-prs-toggle" data-river-prs-toggle="1" aria-pressed="${isOn}"${tot === 0 ? " disabled" : ""}>${esc(formatRiverPrToggleLabel())}</button><select class="lod-select river-pr-cap-select" id="${prefix}-pr-cap" data-river-pr-cap="1" aria-label="Visible pull requests cap"${capDisabled ? " disabled hidden" : ""}>${capOpts}</select></div>`;
    }

    function renderRiverShockwavesToggleHtml(prefix) {
      const swTot = getShockwavesCount();
      const swOn = !!(state.showRiverShockwaves && swTot > 0);
      return `<button type="button" class="dossier-pill river-sw-toggle${swOn ? " is-active" : ""}${swTot === 0 ? " is-off" : ""}" id="${prefix}-shockwaves-toggle" data-river-shockwaves-toggle="1" aria-pressed="${swOn}"${swTot === 0 ? " disabled" : ""}>Shockwaves · ${fmtNum(swTot)}</button>`;
    }

    function renderRiverOverlayControlsHtml(prefix) {
      return `${renderRiverPrControlsHtml(prefix)}${renderRiverShockwavesToggleHtml(prefix)}`;
    }

    function renderRiverModeButtonsHtml(metricId, activeMode) {
      const modes = getAllowedRiverModes(metricId);
      const cur = modes.some((m) => m.id === activeMode) ? activeMode : modes[0].id;
      return modes.map((m) => `<button type="button" class="seg-btn${cur === m.id ? " is-active" : ""}" data-river-mode="${m.id}" aria-pressed="${cur === m.id}">${esc(m.label)}</button>`).join("");
    }

    function resolveRiverPrSeriesIds(cfg, prLin) {
      if (cfg.isCategories) return prLin.categories;
      if (cfg.isLanguages) return prLin.languages.length ? prLin.languages : null;
      if (cfg.effectiveMetric === "cumulative" || cfg.isChurn) return prLin.subsystems;
      return null;
    }

    function shortPrChipPath(relPath) {
      const parts = String(relPath || "").split("/").filter(Boolean);
      if (parts.length <= 2) return parts.join("/") || String(relPath || "");
      return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
    }

    function renderPinnedPrBarHtml() {
      if (!state.showRiverPrs || !state.pinnedRiverPrId) return "";
      const prLin = getPrLineage();
      const pr = findPrById(state.pinnedRiverPrId);
      if (!pr) return "";
      const cfg = activeRiverConfig();
      const serIds = resolveRiverPrSeriesIds(cfg, prLin);
      const serColorMap = new Map();
      const dark = isDark();
      for (const s of cfg.series) {
        serColorMap.set(String(s.id), safeColor(dark && s.dark ? s.dark : s.color, getPal().accent));
      }
      const prTag = pr.num != null ? `PR #${pr.num}` : (pr.shortId ? `Merge ${pr.shortId}` : "Pull Request");
      const mergeDate = fmtPrUtcDate(pr.mergeTs);
      const cCnt = Math.max(1, Number(pr.commitCount) || (Array.isArray(pr.commitT) ? pr.commitT.length : 1));
      const fCnt = Math.max(0, Number(pr.filesCount != null ? pr.filesCount : Array.isArray(pr.fileIds) ? pr.fileIds.length : 0));
      const mergeT = Number.isFinite(Number(pr.mergeT)) ? Number(pr.mergeT) : 1;
      const ins = Math.max(0, Number(pr.ins) || 0);
      const dels = Math.max(0, Number(pr.del) || 0);
      const fids = Array.isArray(pr.fileIds) ? pr.fileIds.slice(0, 32) : [];
      const chipsHtml = fids.map((fid) => {
        const idx = Number(fid);
        if (!Number.isInteger(idx) || idx < 0 || idx >= prLin.paths.length) return "";
        const fp = String(prLin.paths[idx] || "");
        if (!fp) return "";
        const sid = serIds && idx < serIds.length ? String(serIds[idx] || "") : "";
        const dotCol = serColorMap.get(sid) || safeColor(getPal().accent);
        const modArr = idx < prLin.fileModT.length && Array.isArray(prLin.fileModT[idx]) ? prLin.fileModT[idx] : [];
        let prevCnt = 0;
        for (let i = 0; i < modArr.length; i++) {
          const pt = Number(modArr[i]);
          if (Number.isFinite(pt) && pt >= 0 && pt < mergeT - 1e-4) prevCnt += 1;
        }
        const isHov = state.hoveredRiverPrFilePath === fp;
        return `<button type="button" class="river-pr-file-chip${isHov ? " is-active" : ""}" data-river-pr-file="${esc(fp)}" title="${esc(fp)} (${prevCnt} prior edit${pl(prevCnt)})"><span class="river-pr-file-dot" style="background:${dotCol}"></span><span class="river-pr-file-name">${esc(shortPrChipPath(fp))}</span>${prevCnt > 0 ? `<span class="river-pr-file-prev">${prevCnt}&times;</span>` : ""}</button>`;
      }).filter(Boolean).join("");
      return `<div class="river-pinned-pr-head"><div class="river-pinned-pr-meta"><span class="river-pinned-pr-badge">${esc(prTag)}</span><strong class="river-pinned-pr-title">${esc(pr.title || pr.shortId || prTag)}</strong><span class="river-pinned-pr-stats">${mergeDate ? `<span>${esc(mergeDate)}</span><span aria-hidden="true">·</span>` : ""}<span>${fmtNum(cCnt)} commit${pl(cCnt)}</span><span aria-hidden="true">·</span><span>${fmtNum(fCnt)} file${pl(fCnt)}</span><span aria-hidden="true">·</span><span class="river-pr-ins">+${fmtNum(ins)}</span>/<span class="river-pr-del">-${fmtNum(dels)}</span></span></div><button type="button" class="river-pr-unpin-btn" data-river-pr-unpin="1" aria-label="Unpin pull request">&#x2715; Unpin</button></div><div class="river-pinned-pr-files">${chipsHtml || '<span class="readout-hint">No modified file paths recorded for this PR.</span>'}</div>`;
    }

    function syncPinnedPrBars() {
      const html = renderPinnedPrBarHtml();
      const modalPinned = $("modal-river-pinned-pr");
      for (const el of [overviewRiverPinnedEl, modalPinned]) {
        if (!el) continue;
        if (html) {
          el.hidden = false;
          el.innerHTML = html;
        } else {
          el.hidden = true;
          el.innerHTML = "";
        }
      }
    }

    function syncPinnedPrChipHighlight() {
      const modalPinned = $("modal-river-pinned-pr");
      for (const el of [overviewRiverPinnedEl, modalPinned]) {
        if (!el || typeof el.querySelectorAll !== "function") continue;
        el.querySelectorAll("[data-river-pr-file]").forEach((btn) => {
          const on = state.hoveredRiverPrFilePath != null && btn.getAttribute("data-river-pr-file") === state.hoveredRiverPrFilePath;
          btn.classList.toggle("is-active", on);
        });
      }
    }

    function isRiverMetricDisabled(id) {
      const norm = normalizeRiverMetricId(id);
      const gh = dossier.gitHistory || {}, riv = gh.river || {}, dp = dossier.depthProfile || {};
      if (norm === "categories") return !(Array.isArray(riv.categorySeries) && riv.categorySeries.length > 0);
      if (norm === "languages") return !(Array.isArray(riv.languageSeries) && riv.languageSeries.length > 0);
      if (norm === "cumulative") {
        const mods = Array.isArray(riv.moduleSeries) && riv.moduleSeries.length > 0 ? riv.moduleSeries : riv.series;
        return !(Array.isArray(mods) && mods.length > 0);
      }
      if (norm === "delta") return !(Array.isArray(riv.deltaSeries) && riv.deltaSeries.length > 0);
      if (norm === "prkinds") return !(Array.isArray(riv.prKindSeries) && riv.prKindSeries.length > 0);
      if (norm === "depth") return !(Array.isArray(dp.series) && dp.series.length > 0 && Array.isArray(dp.labels) && dp.labels.length > 0);
      return false;
    }

    function activeRiverConfig() {
      const gh = dossier.gitHistory || {}, riv = gh.river || {};
      const dp = dossier.depthProfile || {};
      const hasCategories = Array.isArray(riv.categorySeries) && riv.categorySeries.length > 0;
      const hasLanguages = Array.isArray(riv.languageSeries) && riv.languageSeries.length > 0;
      const modSeries = Array.isArray(riv.moduleSeries) && riv.moduleSeries.length > 0
        ? riv.moduleSeries
        : (Array.isArray(riv.series) ? riv.series : []);
      const hasDelta = Array.isArray(riv.deltaSeries) && riv.deltaSeries.length > 0;
      const hasPrKinds = Array.isArray(riv.prKindSeries) && riv.prKindSeries.length > 0;
      const hasDepth = Array.isArray(dp.series) && dp.series.length > 0 && Array.isArray(dp.labels) && dp.labels.length > 0;
      const m = normalizeRiverMetricId(state.riverMetric);
      const effectiveMetric = (m === "categories" && hasCategories) ? "categories"
        : (m === "languages" && hasLanguages) ? "languages"
        : (m === "depth" && hasDepth) ? "depth"
        : (m === "prkinds" && hasPrKinds) ? "prkinds"
        : (m === "delta" && hasDelta) ? "delta"
        : "cumulative";
      const isCategories = effectiveMetric === "categories";
      const isLanguages = effectiveMetric === "languages";
      const isDepth = effectiveMetric === "depth";
      const isPrKinds = effectiveMetric === "prkinds";
      const isChurn = effectiveMetric === "delta";
      const allowedModes = getAllowedRiverModes(effectiveMetric);
      const effectiveMode = allowedModes.some((md) => md.id === state.riverMode) ? state.riverMode : allowedModes[0].id;
      const rawSeries = isCategories ? riv.categorySeries
        : isLanguages ? riv.languageSeries
        : isDepth ? dp.series
        : isPrKinds ? riv.prKindSeries
        : isChurn ? riv.deltaSeries
        : modSeries;
      const labels = isDepth ? dp.labels : (Array.isArray(riv.labels) ? riv.labels : []);
      return {
        gh, riv, dp, effectiveMetric, effectiveMode, isCategories, isLanguages, isDepth, isPrKinds, isChurn,
        labels,
        bucketCommits: isDepth ? [] : (Array.isArray(riv.bucketCommits) ? riv.bucketCommits : []),
        unit: isPrKinds ? "commits" : isChurn ? "Δ LOC" : "LOC",
        labelValueMode: (isChurn || isPrKinds || isDepth) ? "sum" : "last",
        series: rawSeries.map((s) => ({
          id: s.id,
          label: s.name || s.label || s.id,
          color: safeColor(s.colorLight || s.color),
          dark: safeColor(s.colorDark || s.dark || s.colorLight),
          values: Array.isArray(s.values) ? s.values : [],
        })),
      };
    }

    function updateRiverReadout(hit) {
      if (!overviewRiverReadout) return;
      const cfg = activeRiverConfig(), gh = cfg.gh, authors = Array.isArray(gh.authors) ? gh.authors : [], ms = Array.isArray(gh.milestones) ? gh.milestones : [];
      const soloNote = state.riverSoloId ? ` · Solo: <strong>${esc(state.riverSoloId)}</strong> (click to unsolo)` : "";
      let html;
      if (hit && hit.isPrFileDot && hit.pr) {
        const prTag = hit.pr.num != null ? `PR #${hit.pr.num}` : (hit.pr.shortId ? `Merge ${hit.pr.shortId}` : "PR");
        const prevN = hit.structuredTip && hit.structuredTip.pullRequest ? Number(hit.structuredTip.pullRequest.prevCount) || 0 : 0;
        html = `<span><strong>${esc(hit.filePath || "")}</strong> · ${esc(prTag)} · ${fmtNum(prevN)} prior edit${pl(prevN)}${soloNote}</span><span class="readout-hint">Click dot to open in Source Reader</span>`;
      } else if (hit && hit.isPullRequest && hit.pr) {
        const prTag = hit.pr.num != null ? `PR #${hit.pr.num}` : (hit.pr.shortId ? `Merge ${hit.pr.shortId}` : "PR");
        const cCnt = Math.max(1, Number(hit.pr.commitCount) || 1);
        const fCnt = Math.max(0, Number(hit.pr.filesCount) || 0);
        html = `<span><strong>${esc(prTag)}</strong> · ${esc(hit.pr.title || hit.pr.shortId || "")} · ${fmtNum(cCnt)} commit${pl(cCnt)} · ${fmtNum(fCnt)} file${pl(fCnt)}${soloNote}</span><span class="readout-hint">Click PR marker to pin lineage · Hover file dots for history</span>`;
      } else if (hit && hit.type === "river-subsystem") {
        html = `<span><strong>${esc(hit.label || hit.id)}</strong>${hit.sliceLabel ? ` · ${esc(hit.sliceLabel)}` : ""} · ${fmtNum(hit.value)} ${esc(cfg.isChurn ? "Δ LOC" : "LOC")}${soloNote}</span><span class="readout-hint">Click subsystem card to solo</span>`;
      } else if (hit && hit.structuredTip) {
        const bIdx = hit.bucketIdx != null ? hit.bucketIdx : hit.structuredTip.bucketIdx;
        const bCommits = bIdx != null && cfg.bucketCommits[bIdx] != null ? Number(cfg.bucketCommits[bIdx]) : null;
        const metricTxt = cfg.isPrKinds ? `${fmtNum(hit.structuredTip.total)} commits`
          : cfg.isDepth ? `${fmtNum(hit.structuredTip.total)} LOC at ${esc(hit.structuredTip.label)}`
          : cfg.isChurn ? `${fmtNum(hit.structuredTip.total)} Δ LOC churn`
          : cfg.isLanguages ? `${fmtNum(hit.structuredTip.total)} LOC by language`
          : cfg.isCategories ? `${fmtNum(hit.structuredTip.total)} categorized LOC`
          : `${fmtNum(hit.structuredTip.total)} net LOC`;
        const commitsTxt = bCommits != null ? ` · ${fmtNum(bCommits)} commit${pl(bCommits)}` : "";
        html = `<span><strong>${esc(hit.structuredTip.label)}</strong> · ${metricTxt}${commitsTxt}${soloNote}</span><span class="readout-metrics">${(hit.structuredTip.rows || []).slice(0, 4).map((r) => `<span><strong>${esc(r.label)}</strong> ${fmtNum(r.value)} (${r.pct}%)</span>`).join("") || '<span class="readout-hint">No activity in slice</span>'}</span>`;
      } else if (!cfg.labels.length) {
        html = `<span>No git commit history recorded in snapshot.</span><span class="readout-hint">Extract inside a git repository for live CodeRiver replay</span>`;
      } else {
        html = `<span>Authors: ${formatAuthorsSummary(authors)}${soloNote}</span><span class="readout-hint">${ms.length} milestone${pl(ms.length)} · Drag plot to scrub timeline · Click stream to solo</span>`;
      }
      overviewRiverReadout.innerHTML = html;
    }

    function paintRiverInto(targetCanvas, targetPainter, transition) {
      const renderFn = CR && (CR.renderCodeRiver || CR.renderRiver);
      if (!targetCanvas || !targetPainter || typeof renderFn !== "function") return null;
      const cfg = activeRiverConfig(), { gh, labels, series, isDepth, effectiveMode } = cfg;
      lastRiverSeries = series;
      const rect = targetCanvas.getBoundingClientRect(), w = Math.max(260, Math.round(rect.width || targetCanvas.clientWidth || 720)), h = Math.max(200, Math.round(rect.height || targetCanvas.clientHeight || 280));
      const firstTs = Number(gh.firstCommitTs || 0), span = Math.max(1, Number(gh.lastCommitTs || firstTs + 1) - firstTs), maxIdx = Math.max(0, labels.length - 1);
      const rawMs = !isDepth && Array.isArray(gh.milestones) ? gh.milestones : [];
      const keptMs = rawMs.length > 12 ? [rawMs[0], ...rawMs.slice(1).slice(-11)] : rawMs;
      const milestones = keptMs.map((m) => {
        const idx = m && m.bucketIdx != null && Number.isFinite(Number(m.bucketIdx))
          ? clamp(Math.round(Number(m.bucketIdx)), 0, maxIdx)
          : clamp(Math.round(((Number((m && m.ts) || firstTs) - firstTs) / span) * maxIdx), 0, maxIdx);
        return { idx, label: shortMilestone((m && (m.title || m.sha)) || ""), kind: m && m.kind === "pr-merge" ? "milestone" : "peak" };
      });
      const shockwaves = (!isDepth && state.showRiverShockwaves && Array.isArray(dossier.shockwaves))
        ? dossier.shockwaves.filter((sw) => sw && sw.idx != null && sw.idx >= 0 && sw.idx <= maxIdx).map((sw) => {
            const idx = clamp(Math.round(Number(sw.idx)), 0, maxIdx);
            return { idx, files: Number(sw.files) || 0, title: String(sw.subject || sw.title || sw.shortId || "Shockwave commit"), month: labels[idx] || "" };
          })
        : [];
      const prLin = getPrLineage();
      const pullRequests = (!isDepth && state.showRiverPrs && prLin.prs.length > 0)
        ? {
            prs: prLin.prs,
            paths: prLin.paths,
            fileSeriesIds: resolveRiverPrSeriesIds(cfg, prLin),
            fileModT: prLin.fileModT,
            maxVisible: state.riverPrCap > 0 ? state.riverPrCap : null,
            activePrId: state.hoveredRiverPrId,
            pinnedPrId: state.pinnedRiverPrId,
            activeFilePath: state.hoveredRiverPrFilePath,
          }
        : null;
      const overlays = (!isDepth && (milestones.length || shockwaves.length || pullRequests))
        ? { milestones, shockwaves, pullRequests }
        : null;
      return targetPainter(w, h, transition || "none", (ctx, cw, ch) => renderFn(ctx, { x: 0, y: 0, w: cw, h: ch }, {
        labels, series, mode: effectiveMode, unit: cfg.unit, pal: getPal(),
        soloId: state.riverSoloId,
        playheadT: isDepth ? null : state.timePlayheadT,
        padL: 56, padR: 24, padT: milestones.length ? 38 : 28, padB: 32, padding: { left: 56, right: 24, top: 34, bottom: 32 },
        hoverBucket: state.riverHoverBucket, hoverSeries: state.riverHoverSeries, labelValueMode: cfg.labelValueMode,
        overlays,
      }));
    }

    function paintOverviewRiver(transition) {
      if (!isViewOpen("overview_river")) return;
      lastOverviewRiverRes = paintRiverInto(overviewRiverCanvas, overviewRiverPainter, transition);
    }

    function paintAllRivers(transition) {
      paintOverviewRiver(transition);
    }

    function syncRiverControlsUi() {
      const cfg = activeRiverConfig();
      const tot = getPrLineage().prs.length;
      const isOn = !!(state.showRiverPrs && tot > 0);
      const prLbl = formatRiverPrToggleLabel();
      const capVal = state.riverPrCap > 0 ? String(state.riverPrCap) : "all";
      const capDis = !isOn || tot === 0;
      const swTot = getShockwavesCount();
      const swOn = !!(state.showRiverShockwaves && swTot > 0);
      const modeRowEl = $("overview-river-mode-row");
      if (modeRowEl) {
        modeRowEl.innerHTML = renderRiverModeButtonsHtml(cfg.effectiveMetric, cfg.effectiveMode);
      }
      const applyToggleEl = (btn) => {
        if (!btn) return;
        btn.classList.toggle("is-active", isOn);
        btn.classList.toggle("is-off", tot === 0);
        btn.setAttribute("aria-pressed", String(isOn));
        btn.disabled = tot === 0;
        btn.textContent = prLbl;
      };
      const applyCapEl = (sel) => {
        if (!sel) return;
        sel.value = capVal;
        sel.disabled = capDis;
        sel.hidden = capDis;
      };
      const applySwEl = (btn) => {
        if (!btn) return;
        btn.classList.toggle("is-active", swOn);
        btn.classList.toggle("is-off", swTot === 0);
        btn.setAttribute("aria-pressed", String(swOn));
        btn.disabled = swTot === 0;
        btn.textContent = `Shockwaves · ${fmtNum(swTot)}`;
      };
      for (const sec of [$("band-overview"), plateModalEl]) {
        if (!sec || typeof sec.querySelectorAll !== "function") continue;
        sec.querySelectorAll("[data-river-mode]").forEach((x) => {
          const on = x.getAttribute("data-river-mode") === cfg.effectiveMode;
          x.classList.toggle("is-active", on);
          x.setAttribute("aria-pressed", String(on));
        });
        sec.querySelectorAll("[data-river-metric]").forEach((x) => {
          const on = x.getAttribute("data-river-metric") === cfg.effectiveMetric;
          x.classList.toggle("is-active", on);
          x.setAttribute("aria-pressed", String(on));
        });
        sec.querySelectorAll("[data-river-prs-toggle]").forEach(applyToggleEl);
        sec.querySelectorAll("[data-river-pr-cap]").forEach(applyCapEl);
        sec.querySelectorAll("[data-river-shockwaves-toggle]").forEach(applySwEl);
      }
      for (const pfx of ["overview-river", "modal-river"]) {
        applyToggleEl($(`${pfx}-prs-toggle`));
        applyCapEl($(`${pfx}-pr-cap`));
        applySwEl($(`${pfx}-shockwaves-toggle`));
      }
    }

    function setRiverMode(nextMode) {
      const allowed = getAllowedRiverModes(activeRiverConfig().effectiveMetric);
      if (!nextMode || !allowed.some((m) => m.id === nextMode)) return;
      state.riverMode = nextMode;
      syncRiverControlsUi();
      paintAllRivers("layout");
      if (modalOpen && state.modalView === "overview_river") paintModal("layout");
    }

    function setRiverMetric(nextMetric) {
      const norm = normalizeRiverMetricId(nextMetric);
      if (!norm || !RIVER_METRICS.some((m) => m.id === norm) || isRiverMetricDisabled(norm)) return;
      state.riverMetric = norm;
      const allowed = getAllowedRiverModes(norm);
      if (!allowed.some((m) => m.id === state.riverMode)) {
        state.riverMode = allowed[0].id;
      }
      const cfg = activeRiverConfig();
      if (state.riverSoloId != null && !cfg.series.some((s) => s.id === state.riverSoloId)) {
        state.riverSoloId = null;
      }
      syncRiverControlsUi();
      syncPinnedPrBars();
      updateRiverReadout(null);
      paintAllRivers("layout");
      if (modalOpen && state.modalView === "overview_river") paintModal("layout");
    }

    function setShowRiverPrs(nextOn) {
      const tot = getPrLineage().prs.length;
      state.showRiverPrs = tot > 0 ? !!nextOn : false;
      if (!state.showRiverPrs) {
        state.hoveredRiverPrId = null;
        state.hoveredRiverPrFilePath = null;
      }
      syncRiverControlsUi();
      syncPinnedPrBars();
      paintAllRivers("layout");
      if (modalOpen && state.modalView === "overview_river") paintModal("layout");
    }

    function setShowRiverShockwaves(nextOn) {
      const tot = getShockwavesCount();
      state.showRiverShockwaves = tot > 0 ? !!nextOn : false;
      syncRiverControlsUi();
      paintAllRivers("layout");
      if (modalOpen && state.modalView === "overview_river") paintModal("layout");
    }

    function setRiverPrCap(rawCap) {
      const s = String(rawCap == null ? "" : rawCap).trim().toLowerCase();
      if (s === "all" || s === "0" || s === "") {
        state.riverPrCap = 0;
      } else {
        const n = Number(s);
        state.riverPrCap = Number.isFinite(n) && n > 0 ? Math.floor(n) : 250;
      }
      syncRiverControlsUi();
      paintAllRivers("layout");
      if (modalOpen && state.modalView === "overview_river") paintModal("layout");
    }

    function togglePinnedRiverPr(prId) {
      if (!prId) return;
      state.pinnedRiverPrId = state.pinnedRiverPrId === prId ? null : prId;
      state.hoveredRiverPrFilePath = null;
      if (dockCtrl) dockCtrl.hide();
      syncPinnedPrBars();
      paintAllRivers("layout");
      if (modalOpen && state.modalView === "overview_river") paintModal("layout");
    }

    function unpinRiverPr() {
      if (state.pinnedRiverPrId == null && state.hoveredRiverPrFilePath == null) return;
      state.pinnedRiverPrId = null;
      state.hoveredRiverPrFilePath = null;
      syncPinnedPrBars();
      paintAllRivers("layout");
      if (modalOpen && state.modalView === "overview_river") paintModal("layout");
    }

    function handleRiverPinnedBarHover(ev, entering) {
      if (!ev || !ev.target || typeof ev.target.closest !== "function") return;
      const chip = ev.target.closest("[data-river-pr-file]");
      if (!chip) return;
      if (!entering) {
        const rel = ev.relatedTarget;
        if (rel && typeof chip.contains === "function" && chip.contains(rel)) return;
        if (state.hoveredRiverPrFilePath !== null) {
          state.hoveredRiverPrFilePath = null;
          syncPinnedPrChipHighlight();
          paintAllRivers("hover");
          if (modalOpen && state.modalView === "overview_river") paintModal("hover");
        }
        return;
      }
      const fp = chip.getAttribute("data-river-pr-file") || null;
      if (fp !== state.hoveredRiverPrFilePath) {
        state.hoveredRiverPrFilePath = fp;
        syncPinnedPrChipHighlight();
        paintAllRivers("hover");
        if (modalOpen && state.modalView === "overview_river") paintModal("hover");
      }
    }

    function handleRiverToolbarClick(ev) {
      if (!ev.target || typeof ev.target.closest !== "function") return false;
      const jumpLink = ev.target.closest("#overview-river-jump-btn");
      if (jumpLink) {
        if (typeof ev.preventDefault === "function") ev.preventDefault();
        jumpToView("commits_pulls");
        return true;
      }
      const prsTog = ev.target.closest("[data-river-prs-toggle]");
      if (prsTog && !prsTog.disabled) {
        setShowRiverPrs(!state.showRiverPrs);
        return true;
      }
      const swTog = ev.target.closest("[data-river-shockwaves-toggle]");
      if (swTog && !swTog.disabled) {
        setShowRiverShockwaves(!state.showRiverShockwaves);
        return true;
      }
      const unpinBtn = ev.target.closest("[data-river-pr-unpin]");
      if (unpinBtn) {
        unpinRiverPr();
        return true;
      }
      const fileChip = ev.target.closest("[data-river-pr-file]");
      if (fileChip) {
        const fp = fileChip.getAttribute("data-river-pr-file");
        if (fp) openReader(fp, 1);
        return true;
      }
      const modeBtn = ev.target.closest("[data-river-mode]");
      if (modeBtn) {
        setRiverMode(modeBtn.getAttribute("data-river-mode"));
        return true;
      }
      const metricBtn = ev.target.closest("[data-river-metric]");
      if (metricBtn && !metricBtn.disabled) {
        setRiverMetric(metricBtn.getAttribute("data-river-metric"));
        return true;
      }
      return false;
    }

    function handleRiverToolbarChange(ev) {
      if (!ev || !ev.target) return false;
      const capSel = (typeof ev.target.closest === "function" && ev.target.closest("[data-river-pr-cap]"))
        || (typeof ev.target.getAttribute === "function" && ev.target.getAttribute("data-river-pr-cap") != null ? ev.target : null);
      if (capSel) {
        setRiverPrCap(capSel.value);
        return true;
      }
      return false;
    }

    function bindRiverCanvasInteractions(targetCanvas, viewId, getLastRes) {
      if (!targetCanvas) return;
      const scrubState = { scrubbing: false, moved: false, startX: 0 };
      let lastPtr = { x: 0, y: 0 };
      const scrubFromClientX = (clientX) => {
        const res = getLastRes();
        if (!res || !res.plotRect) return;
        const cfg = activeRiverConfig();
        if (cfg.isDepth) return;
        const rect = targetCanvas.getBoundingClientRect();
        const pr = res.plotRect;
        const t = clamp(((clientX - rect.left) - pr.x) / Math.max(1, pr.w), 0.06, 1);
        stopPlayheadPlayback();
        if (playbackCtrl && typeof playbackCtrl.seek === "function") playbackCtrl.seek(t, { pause: true });
        else setTimePlayhead(t, { fromPlayback: true });
      };
      const applyPointer = (clientX, clientY) => {
        const res = getLastRes();
        if (!res) return;
        const rect = targetCanvas.getBoundingClientRect();
        const hit = res.hitTest(clientX - rect.left, clientY - rect.top);
        const nb = hit ? hit.bucketIdx : null, ns = hit ? hit.seriesIdx : null;
        const nextPrId = hit && hit.isPullRequest ? hit.prId : null;
        const nextPrFile = hit && hit.isPrFileDot ? hit.filePath : null;
        targetCanvas.style.cursor = hit && (hit.isPullRequest || hit.seriesIdx != null) ? "pointer" : "ew-resize";
        if (
          nb !== state.riverHoverBucket ||
          ns !== state.riverHoverSeries ||
          nextPrId !== state.hoveredRiverPrId ||
          nextPrFile !== state.hoveredRiverPrFilePath
        ) {
          state.riverHoverBucket = nb; state.riverHoverSeries = ns;
          state.hoveredRiverPrId = nextPrId; state.hoveredRiverPrFilePath = nextPrFile;
          updateRiverReadout(hit);
          paintAllRivers("hover");
          if (modalOpen && state.modalView === "overview_river") paintModal("hover");
        }
        if (hit) showHover(hit, targetCanvas, viewId, { x: clientX, y: clientY }, false);
        else if (dockCtrl) dockCtrl.scheduleHide(180);
      };
      addListener(targetCanvas, "mousedown", (ev) => {
        if (ev.button !== 0 || !getLastRes()) return;
        scrubState.scrubbing = true; scrubState.moved = false; scrubState.startX = ev.clientX;
        activeRiverScrub = scrubState;
      });
      addListener(targetCanvas, "mousemove", (ev) => {
        if (!getLastRes()) return;
        if (scrubState.scrubbing) {
          if (Math.abs(ev.clientX - scrubState.startX) > 4) scrubState.moved = true;
          if (scrubState.moved) { scrubFromClientX(ev.clientX); return; }
        }
        lastPtr = { x: ev.clientX, y: ev.clientY };
        if (dockCtrl && dockCtrl.shouldFreeze(lastPtr, () => applyPointer(lastPtr.x, lastPtr.y))) return;
        applyPointer(ev.clientX, ev.clientY);
      });
      addListener(targetCanvas, "click", (ev) => {
        const res = getLastRes();
        if (!res) return;
        if (scrubState.moved) { scrubState.moved = false; return; }
        const rect = targetCanvas.getBoundingClientRect();
        const hit = res.hitTest(ev.clientX - rect.left, ev.clientY - rect.top);
        if (ev.shiftKey && hit && dockCtrl) {
          showHover(hit, targetCanvas, viewId, { x: ev.clientX, y: ev.clientY }, true);
          dockCtrl.setPinned(true);
          return;
        }
        if (hit && hit.isPrFileDot && hit.filePath) {
          openReader(hit.filePath, 1);
          return;
        }
        if (hit && hit.isPullRequest && hit.prId) {
          togglePinnedRiverPr(hit.prId);
          return;
        }
        if (hit && hit.seriesIdx != null && lastRiverSeries[hit.seriesIdx]) {
          const sid = lastRiverSeries[hit.seriesIdx].id;
          state.riverSoloId = state.riverSoloId === sid ? null : sid;
          updateRiverReadout(hit);
          paintAllRivers("layout");
          if (isViewOpen("subsystem_mini_rivers")) paintView("subsystem_mini_rivers", "layout");
          if (isViewOpen("chronicle_strata")) paintView("chronicle_strata", "layout");
        } else if (hit && hit.scrubT != null && !activeRiverConfig().isDepth) {
          scrubFromClientX(ev.clientX);
        } else if (state.riverSoloId != null) {
          state.riverSoloId = null;
          updateRiverReadout(hit);
          paintAllRivers("layout");
          if (isViewOpen("subsystem_mini_rivers")) paintView("subsystem_mini_rivers", "layout");
          if (isViewOpen("chronicle_strata")) paintView("chronicle_strata", "layout");
        }
      });
      addListener(targetCanvas, "mouseleave", () => {
        scrubState.scrubbing = false;
        if (activeRiverScrub === scrubState) activeRiverScrub = null;
        targetCanvas.style.cursor = "default";
        state.riverHoverBucket = null; state.riverHoverSeries = null;
        state.hoveredRiverPrId = null; state.hoveredRiverPrFilePath = null;
        updateRiverReadout(null);
        paintAllRivers("hover");
        if (modalOpen && state.modalView === "overview_river") paintModal("hover");
        if (dockCtrl) dockCtrl.scheduleHide(160);
      });
    }

    // ── Band 1: Editorial Masthead, MetaBrowser File Overview & Reading Rail ─
    const overviewEl = $("band-overview");
    let setMeasure = () => {}, setShowIgnored = () => {}, setBand1Lens = () => {}, setTreemapPath = () => {}, setDetailsOpen = () => {}, setLocScope = () => {};
    function handleTreemapFullClick(hit, inModal) {
      if (!hit) return;
      const curPath = String(state.treemapPath || "").replace(/^\/+|\/+$/g, "");
      const cleanHitPath = String(hit.path || "").replace(/^\/+|\/+$/g, "");
      const cleanParentPath = String(hit.parentPath || "").replace(/^\/+|\/+$/g, "");
      if (hit.isDir && cleanHitPath && cleanHitPath !== curPath) {
        setTreemapPath(cleanHitPath);
        if (inModal) paintModal("layout");
        return;
      }
      const f = resolveHitFile(hit);
      if (f) {
        openReader(f.path, 1);
        return;
      }
      if (cleanParentPath && cleanParentPath !== curPath) {
        setTreemapPath(cleanParentPath);
        if (inModal) paintModal("layout");
        return;
      }
      if (cleanHitPath && cleanHitPath.includes("/")) {
        const dirOfHit = cleanHitPath.slice(0, cleanHitPath.lastIndexOf("/"));
        if (dirOfHit && dirOfHit !== curPath) {
          setTreemapPath(dirOfHit);
          if (inModal) paintModal("layout");
        }
      }
    }
    if (overviewEl) {
      const deliveryEntries = buildDeliveryEntries(packages);
      const deliveryHtml = deliveryEntries.map((row) => `<div><strong>${esc(row.label)}:</strong> ${esc(row.value)}</div>`).join("") || `<div><strong>Source:</strong> Standalone repository</div>`;
      const social = repo.social || {}, repoUrl = safeHref(repo.url), testRatio = kpis.authoredSourceLoc > 0 ? (kpis.testLoc / kpis.authoredSourceLoc).toFixed(2) : "0.00";
      const roles = Array.isArray(dossier.roles) ? dossier.roles : [];
      const authoredLangs = (Array.isArray(dossier.languages) ? dossier.languages : [])
        .filter((l) => Number(l.authoredLoc) > 0)
        .slice()
        .sort((a, b) => (Number(b.authoredLoc) || 0) - (Number(a.authoredLoc) || 0));
      const topFilesBy = (pred) => files.filter(pred).sort((a, b) => (Number(b.loc) || 0) - (Number(a.loc) || 0)).slice(0, 5);
      const docLoopCnt = Number(kpis.docLinkCycles) || 0;
      const telemItems = [
        { key: "telem:src", lbl: "Authored Source", val: fmtNum(kpis.authoredSourceLoc), sub: `${fmtNum(kpis.authoredSourceFiles)} file${pl(kpis.authoredSourceFiles)} · LOC`, cls: "", top: topFilesBy((f) => f.role === "authored-source"), note: "Hand-authored runtime source (tests, docs, fixtures, and harnesses excluded)." },
        { key: "telem:test", lbl: "Automated Tests", val: fmtNum(kpis.testLoc), sub: `${fmtNum(kpis.testFiles)} file${pl(kpis.testFiles)} · ${testRatio}× source`, cls: "", top: topFilesBy((f) => f.role === "test"), note: `Test-to-authored-source LOC ratio is ${testRatio}× across ${fmtNum(kpis.testFiles)} file${pl(kpis.testFiles)}.` },
        { key: "telem:doc", lbl: "Documentation", val: fmtNum(kpis.docLoc), sub: `${fmtNum(kpis.docFiles)} file${pl(kpis.docFiles)} · ${docsCatalog.length} cataloged`, cls: "", top: topFilesBy((f) => f.role === "doc"), note: `${docsCatalog.filter((d) => d.hasGuidelinesFooter).length}/${docsCatalog.length} durable Markdown docs include the editorial footer.` },
        { key: "telem:syms", lbl: "Parsed Symbols", val: fmtNum(kpis.totalSymbols), sub: `${fmtNum(kpis.totalFiles)} file${pl(kpis.totalFiles)} · ${fmtNum(kpis.totalLoc)} LOC`, cls: "", top: files.slice().sort((a, b) => (b.symbolCount || 0) - (a.symbolCount || 0)).slice(0, 5), note: "AST-extracted functions, classes, types, methods, and structs." },
        { key: "telem:cyc", lbl: "Code Cycles", val: fmtNum(kpis.codeCycles), sub: Number(kpis.codeCycles) === 0 ? `Pure DAG · ${fmtNum(docLoopCnt)} doc loop${pl(docLoopCnt)}` : `${fmtNum(kpis.codeEdges)} code edge${pl(kpis.codeEdges)}`, cls: Number(kpis.codeCycles) === 0 ? "is-ok" : "is-danger", top: topFilesBy((f) => Number(f.tangleIndex) > 0), note: computeLiveSccSummary(dossier, false).label },
        { key: "telem:harness", lbl: "Harness Isolated", val: fmtNum(kpis.harnessLoc), sub: `${fmtNum(kpis.harnessFiles)} harness · ${fmtNum(kpis.fixtureFiles)} fixture`, cls: "", top: topFilesBy((f) => f.role === "generated-harness" || f.role === "fixture"), note: "Isolated from authored source metrics so dot-dir harnesses and fixtures never skew totals." },
      ];
      telemItems.forEach((t) => summaryPreviews.set(t.key, { spec: { title: t.lbl, path: `${t.val} · ${t.sub}`, rows: t.rows || t.top.map((f) => ({ label: f.path, value: `${fmtNum(f.loc)} LOC`, detail: `${f.symbolCount || 0} syms` })), note: t.note }, file: t.top[0] || null }));
      const renderTrack = (prefix, items, getV, getL, getCL, getCD, matchFn, maxLegend) => {
        const nonZero = items.filter((x) => Math.max(0, Number(getV(x) || 0)) > 0);
        const tot = nonZero.reduce((a, x) => a + Math.max(0, Number(getV(x) || 0)), 0) || 1;
        const bar = [], leg = [], tail = [];
        const compactTail = Number(maxLegend) > 0 && nonZero.length > Number(maxLegend);
        nonZero.forEach((x, rank) => {
          const v = Math.max(0, Number(getV(x) || 0));
          const pctNum = (v / tot) * 100, pct = pctNum.toFixed(1), key = `${prefix}:${x.id || x.family}`;
          const top = topFilesBy((f) => matchFn(f, x)), cl = safeColor(getCL(x)), cd = safeColor(getCD(x) || getCL(x));
          summaryPreviews.set(key, { spec: { title: getL(x), path: `${fmtNum(v)} LOC (${pct}%)`, rows: top.map((f) => ({ label: f.path, value: `${fmtNum(f.loc)} LOC` })), note: `Top files in ${getL(x)} (largest file previewed).` }, file: top[0] || null });
          bar.push(`<span class="strat-seg" data-preview-summary="${esc(key)}" data-col-l="${cl}" data-col-d="${cd}" style="width:${pctNum.toFixed(2)}%;background:${cl}"></span>`);
          if (compactTail && (rank >= Number(maxLegend) || (rank >= 1 && pctNum < 1.0))) {
            tail.push({ x, v, pct, top });
          } else {
            leg.push(`<span class="strat-leg-item" data-preview-summary="${esc(key)}"><span class="dot" data-col-l="${cl}" data-col-d="${cd}" style="background:${cl}"></span>${esc(getL(x))} <span class="muted">${fmtNum(v)} (${pct}%)</span></span>`);
          }
        });
        if (tail.length) {
          const tailLoc = tail.reduce((a, t) => a + t.v, 0), tailPct = ((tailLoc / tot) * 100).toFixed(1);
          const oKey = `${prefix}:__other__`, tailFile = (tail[0] && tail[0].top && tail[0].top[0]) || null;
          const tailTitle = tail.map((t) => `${getL(t.x)}: ${fmtNum(t.v)} LOC (${t.pct}%)`).join(" · ");
          summaryPreviews.set(oKey, {
            spec: {
              title: `+${tail.length} Other Language${pl(tail.length)}`,
              path: `${fmtNum(tailLoc)} LOC (${tailPct}%)`,
              rows: tail.map((t) => ({ label: getL(t.x), value: `${fmtNum(t.v)} LOC`, detail: `${t.pct}%` })),
              note: `Collapsed long-tail authored languages (${tail.map((t) => getL(t.x)).join(", ")}).`,
            },
            file: tailFile,
          });
          leg.push(`<span class="strat-leg-item strat-leg-other" data-preview-summary="${esc(oKey)}" title="${esc(tailTitle)}"><span class="dot" data-col-l="#7b848e" data-col-d="#95a1ae" style="background:#7b848e"></span>+${tail.length} other <span class="muted">(${tailPct}%)</span></span>`);
        }
        return { bar: bar.join(""), leg: leg.join("") };
      };
      const roleTrack = renderTrack("role", roles, (r) => r.loc, (r) => r.label || r.id, (r) => r.colorLight, (r) => r.colorDark, (f, r) => f.role === r.id, 0);
      const langTrack = renderTrack("lang", authoredLangs, (l) => l.authoredLoc, (l) => l.label || l.family, (l) => l.colorLight, (l) => l.colorDark, (f, l) => f.role === "authored-source" && f.family === l.family, LANG_LEGEND_MAX);
      const commitsCnt = Number(kpis.commits) || 0, authorsCnt = Number(kpis.authors) || 0, ciCnt = Number(kpis.ciJobs) || 0;
      const metaParts = [
        `<span class="meta-pair">License <strong>${esc(repo.license || "Unknown")}</strong></span>`,
        `<span class="meta-pair">Branch <strong>${esc(repo.defaultBranch || "main")}</strong></span>`,
        `<span class="meta-pair">HEAD <strong>${esc(repo.headSha || "n/a")}</strong></span>`,
        `<span class="meta-pair"><strong>${fmtNum(commitsCnt)}</strong> commit${pl(commitsCnt)} · <strong>${fmtNum(authorsCnt)}</strong> author${pl(authorsCnt)}</span>`,
        `<span class="meta-pair"><strong>${fmtNum(ciCnt)}</strong> CI job${pl(ciCnt)}</span>`,
        `<span class="meta-pair">Beads <strong>${fmtNum(kpis.activeBeads)}</strong> active / ${fmtNum(kpis.closedBeads)} closed</span>`,
        social.available ? `<span class="meta-pair">GitHub <strong>★ ${fmtNum(social.stars)}</strong> · ${fmtNum(social.forks)} fork${pl(social.forks)}</span>` : `<span class="meta-pair">Social <strong>offline</strong> (${fmtNum(social.releases || 0)} tag${pl(social.releases || 0)})</span>`,
        ...(repoUrl ? [`<span class="meta-pair"><a href="${esc(repoUrl)}" target="_blank" rel="noopener noreferrer">Repository ↗</a></span>`] : []),
      ];
      const quickStartHtml = overlay && overlay.purpose && overlay.purpose.quickStart ? `<div style="font-size:12.5px;color:var(--text-sec)"><strong>Quick start:</strong> ${fmtInline(overlay.purpose.quickStart)}</div>` : "";
      const readingSteps = overlay && Array.isArray(overlay.readingPath) ? overlay.readingPath : [];
      const readingHtml = readingSteps.length
        ? `<div><div class="strat-head" style="margin-bottom:6px"><span>Architectural Reading Spine · Hover any step for code preview, click to read</span><span class="prov-tag is-curated"><span class="prov-dot"></span>Curated</span></div><div class="reading-rail" style="--reading-steps:${readingSteps.length}">${readingSteps.map((rp, i) => `<button type="button" class="reading-step" data-preview-path="${esc(rp.path)}" data-open-path="${esc(rp.path)}" data-preview-note="${esc(rp.why || "")}" title="${esc(rp.path)}"><span class="reading-step-num">${String(i + 1).padStart(2, "0")}</span><span class="reading-step-name">${esc(rp.path.split("/").pop())}</span><span class="reading-step-why">${fmtInline(rp.why)}</span></button>`).join("")}</div></div>`
        : "";
      const buildLocFallback = () => {
        const byLang = new Map();
        const byRole = {};
        const zeroAcc = () => ({ files: 0, analyzedFiles: 0, bytes: 0, codeLines: 0, commentLines: 0, codeBlankLines: 0, blankLines: 0, nonblankLines: 0, physicalLines: 0 });
        const tot = zeroAcc();
        for (const f of files) {
          if (!f) continue;
          const fam = String(f.family || "other");
          const grp = f.category === "code" ? "code" : f.category === "docs" ? "docs" : f.category === "data" ? "data" : "other";
          const ploc = Math.max(0, Number(f.physicalLoc || f.loc) || 0);
          const loc = Math.max(0, Number(f.loc) || 0);
          const blk = Math.max(0, ploc - loc);
          const isCode = grp === "code";
          const add = (a) => {
            a.files += 1;
            a.bytes += Math.max(0, Number(f.bytes) || 0);
            if (isCode) { a.analyzedFiles += 1; a.codeLines += loc; a.codeBlankLines += blk; }
            a.blankLines += blk;
            a.nonblankLines += loc;
            a.physicalLines += ploc;
          };
          add(tot);
          const rid = String(f.role || "authored-source");
          if (!byRole[rid]) byRole[rid] = zeroAcc();
          add(byRole[rid]);
          const key = `${grp}:${fam}`;
          if (!byLang.has(key)) {
            byLang.set(key, {
              id: fam, label: fam.replace(/(^|-)([a-z])/g, (_, s, c) => (s ? " " : "") + c.toUpperCase()),
              family: fam, group: grp, isCodeFamily: isCode, slocSupported: isCode,
              colorLight: f.colorLight || "#6d767e", colorDark: f.colorDark || f.colorLight || "#a4acb7",
              ...zeroAcc(), rolesMap: new Map(), extsMap: new Map(),
            });
          }
          const row = byLang.get(key);
          add(row);
          if (!row.rolesMap.has(rid)) row.rolesMap.set(rid, { id: rid, label: rid, ...zeroAcc() });
          add(row.rolesMap.get(rid));
          const extM = /(\.[^./]+)$/.exec(String(f.name || f.path || ""));
          const ext = extM ? extM[1].toLowerCase() : "(no ext)";
          if (!row.extsMap.has(ext)) row.extsMap.set(ext, { ext, ...zeroAcc() });
          add(row.extsMap.get(ext));
        }
        const groups = [];
        const codeRows = [];
        for (const [gid, glabel] of [["code", "Code"], ["docs", "Documentation"], ["data", "Data"], ["other", "Other"]]) {
          const rows = Array.from(byLang.values())
            .filter((r) => r.group === gid)
            .map((r) => ({
              ...r,
              shareCodePct: tot.codeLines > 0 ? Math.round((1000 * r.codeLines) / tot.codeLines) / 10 : 0,
              shareAllPct: tot.physicalLines > 0 ? Math.round((1000 * r.physicalLines) / tot.physicalLines) / 10 : 0,
              commentRatioPct: 0,
              roles: Array.from(r.rolesMap.values()).sort((a, b) => b.physicalLines - a.physicalLines),
              extensions: Array.from(r.extsMap.values()).sort((a, b) => b.physicalLines - a.physicalLines),
            }))
            .sort((a, b) => b.codeLines - a.codeLines || b.physicalLines - a.physicalLines);
          if (!rows.length) continue;
          const gTot = zeroAcc();
          for (const r of rows) {
            for (const k of Object.keys(gTot)) gTot[k] += r[k];
          }
          groups.push({ id: gid, label: glabel, totals: { ...gTot, commentRatioPct: 0 }, rows });
          if (gid === "code") codeRows.push(...rows);
        }
        return {
          analyzer: "fdu/code-sloc-v1",
          totals: { ...tot, commentRatioPct: 0, sourceFiles: codeRows.reduce((a, r) => a + r.files, 0), textFiles: tot.files, codePhysicalLines: codeRows.reduce((a, r) => a + r.physicalLines, 0) },
          byRole,
          groups,
          codeRows,
        };
      };
      const locSummaryData = (dossier.locSummary && Array.isArray(dossier.locSummary.groups)) ? dossier.locSummary : buildLocFallback();

      const renderLocSummaryHtml = () => {
        const sc = state.locScope || "code";
        const isAllGroups = sc === "all";
        const isRoleSlice = sc === "authored-source" || sc === "test";
        const roleLabelMap = {
          "authored-source": "Authored Source",
          test: "Automated Tests",
          doc: "Documentation",
          "config-ci": "Config & CI",
          fixture: "Test Fixtures",
          "generated-harness": "Generated Harness",
        };
        const projectRow = (r) => {
          if (!isRoleSlice) return r;
          const matched = (Array.isArray(r.roles) ? r.roles : []).find((rl) => rl && rl.id === sc);
          if (!matched || Number(matched.files) <= 0) return null;
          return {
            ...r,
            files: Number(matched.files) || 0,
            analyzedFiles: Number(matched.analyzedFiles) || 0,
            bytes: Number(matched.bytes) || 0,
            codeLines: Number(matched.codeLines) || 0,
            commentLines: Number(matched.commentLines) || 0,
            codeBlankLines: Number(matched.codeBlankLines) || 0,
            blankLines: Number(matched.blankLines) || 0,
            nonblankLines: Number(matched.nonblankLines) || 0,
            physicalLines: Number(matched.physicalLines) || 0,
            slocSupported: Number(matched.analyzedFiles) > 0,
            roles: [matched],
          };
        };
        const rawGroups = Array.isArray(locSummaryData.groups) ? locSummaryData.groups : [];
        const activeGroups = [];
        const flatRows = [];
        for (const grp of rawGroups) {
          if (sc === "code" && grp.id !== "code") continue;
          const rows = (Array.isArray(grp.rows) ? grp.rows : []).map(projectRow).filter(Boolean);
          if (!rows.length) continue;
          activeGroups.push({ id: grp.id, label: grp.label, rows });
          flatRows.push(...rows);
        }
        const sumRows = (list) => list.reduce((a, r) => {
          a.files += Number(r.files) || 0;
          a.analyzedFiles += Number(r.analyzedFiles) || 0;
          a.bytes += Number(r.bytes) || 0;
          a.codeLines += Number(r.codeLines) || 0;
          a.commentLines += Number(r.commentLines) || 0;
          a.codeBlankLines += Number(r.codeBlankLines) || 0;
          a.blankLines += Number(r.blankLines) || 0;
          a.nonblankLines += Number(r.nonblankLines) || 0;
          a.physicalLines += Number(r.physicalLines) || 0;
          return a;
        }, { files: 0, analyzedFiles: 0, bytes: 0, codeLines: 0, commentLines: 0, codeBlankLines: 0, blankLines: 0, nonblankLines: 0, physicalLines: 0 });
        const scopeTotals = sumRows(flatRows);
        const nonSlocNonblank = flatRows.reduce((a, r) => a + (r.slocSupported ? 0 : (Number(r.nonblankLines) || 0)), 0);
        const useCodeShare = sc === "code" && scopeTotals.codeLines > 0;
        const shareDenom = Math.max(1, useCodeShare ? scopeTotals.codeLines : scopeTotals.physicalLines);
        const rowMetricVal = (r, col) => {
          if (col === "label") return String(r.label || r.id || "").toLowerCase();
          if (col === "files") return Number(r.files) || 0;
          if (col === "code") return r.slocSupported ? (Number(r.codeLines) || 0) : (sc === "code" ? -1 : (Number(r.nonblankLines) || 0));
          if (col === "comments") return r.slocSupported ? (Number(r.commentLines) || 0) : -1;
          if (col === "blank") return Number(r.blankLines) || 0;
          if (col === "total") return Number(r.physicalLines) || 0;
          return useCodeShare ? (r.slocSupported ? (Number(r.codeLines) || 0) : -1) : (Number(r.physicalLines) || 0);
        };
        const sortRows = (list) => {
          const col = state.locSortCol || "code";
          const dir = state.locSortDir === "asc" ? 1 : -1;
          return list.slice().sort((a, b) => {
            const va = rowMetricVal(a, col), vb = rowMetricVal(b, col);
            if (col === "label") return dir * String(va).localeCompare(String(vb));
            if (va !== vb) return dir * (va - vb);
            const pa = Number(a.physicalLines) || 0, pb = Number(b.physicalLines) || 0;
            if (pa !== pb) return pb - pa;
            return String(a.label || a.id).localeCompare(String(b.label || b.id));
          });
        };
        const cmtDenom = scopeTotals.codeLines + scopeTotals.commentLines;
        const cmtPct = cmtDenom > 0 ? ((100 * scopeTotals.commentLines) / cmtDenom).toFixed(1) : "0.0";
        const physDenom = Math.max(1, scopeTotals.physicalLines);
        const wCode = (100 * scopeTotals.codeLines) / physDenom;
        const wCmt = (100 * scopeTotals.commentLines) / physDenom;
        const wNb = (100 * nonSlocNonblank) / physDenom;
        const wBlk = Math.max(0, 100 - wCode - wCmt - wNb);

        const sortArrow = (col) => (state.locSortCol === col ? (state.locSortDir === "asc" ? " ↑" : " ↓") : "");
        const thBtn = (col, lbl, extraCls) => `<th${extraCls ? ` class="${extraCls}"` : ""}><button type="button" class="loc-sort-btn${state.locSortCol === col ? " is-active" : ""}" data-loc-sort="${col}">${esc(lbl)}${sortArrow(col)}</button></th>`;

        const fmtFilesCell = (analyzed, total) => {
          const a = Number(analyzed) || 0, t = Number(total) || 0;
          if (a === t && t > 0) return `${fmtNum(t)}`;
          if (a > 0) return `${fmtNum(a)}<span class="loc-files-denom">/${fmtNum(t)}</span>`;
          return `${fmtNum(t)}`;
        };

        const renderRowAndChildren = (r) => {
          const rKey = `${r.group}:${r.id}`;
          const isExp = state.locExpandedKeys.has(rKey);
          const cl = safeColor(r.colorLight), cd = safeColor(r.colorDark || r.colorLight), cur = isDark() ? cd : cl;
          const sloc = !!r.slocSupported;
          const shareNum = useCodeShare ? (sloc ? (Number(r.codeLines) || 0) : 0) : (Number(r.physicalLines) || 0);
          const sharePct = shareNum > 0 ? (100 * shareNum) / shareDenom : 0;
          const shareTxt = shareNum > 0 ? (sharePct < 0.1 ? "<0.1%" : `${sharePct.toFixed(1)}%`) : "—";
          const barW = clamp(sharePct, 0, 100);
          let barInner = "";
          if (barW > 0) {
            if (sloc && r.physicalLines > 0) {
              const pCode = (barW * r.codeLines) / r.physicalLines;
              const pCmt = (barW * r.commentLines) / r.physicalLines;
              const pBlk = Math.max(0, barW - pCode - pCmt);
              barInner = `<span class="loc-share-seg-code" style="width:${pCode.toFixed(2)}%"></span><span class="loc-share-seg-comment" style="width:${pCmt.toFixed(2)}%"></span><span class="loc-share-seg-blank" style="width:${pBlk.toFixed(2)}%"></span>`;
            } else {
              const nb = Math.max(0, Number(r.nonblankLines) || 0);
              const pNb = r.physicalLines > 0 ? (barW * nb) / r.physicalLines : barW;
              const pBlk = Math.max(0, barW - pNb);
              barInner = `<span class="loc-share-seg-code" style="width:${pNb.toFixed(2)}%"></span><span class="loc-share-seg-blank" style="width:${pBlk.toFixed(2)}%"></span>`;
            }
          }
          const codeCellHtml = sloc
            ? `<td class="loc-num-code">${fmtNum(r.codeLines)}</td>`
            : (sc === "code"
              ? `<td class="loc-num-dash" title="${fmtNum(r.nonblankLines)} nonblank lines">—</td>`
              : `<td class="loc-num-nonblank" title="Nonblank lines">${fmtNum(r.nonblankLines)}</td>`);
          const cmtCellHtml = sloc
            ? `<td class="loc-num-comment">${fmtNum(r.commentLines)}</td>`
            : `<td class="loc-num-dash">—</td>`;
          const tagHtml = !sloc && r.group === "code" ? `<span class="loc-lang-tag" title="Line-counted only">lines</span>` : "";
          const out = [
            `<tr class="loc-lang-row${isExp ? " is-expanded" : ""}" data-loc-row="${esc(rKey)}" data-var-col-l="${cl}" data-var-col-d="${cd}" style="--item-color:${cur}" aria-expanded="${isExp}"><th scope="row"><button type="button" class="loc-lang-btn" data-loc-toggle="${esc(rKey)}" aria-expanded="${isExp}"><span class="ft-chevron" aria-hidden="true">▸</span><span class="ft-dot"></span><span class="loc-lang-name">${esc(r.label || r.id)}</span></button>${tagHtml}</th><td>${fmtFilesCell(r.analyzedFiles, r.files)}</td>${codeCellHtml}${cmtCellHtml}<td class="loc-num-blank">${fmtNum(r.blankLines)}</td><td class="loc-num-total">${fmtNum(r.physicalLines)}</td><td><div class="loc-share-wrap"><div class="loc-share-bar">${barInner}</div><span class="loc-share-pct">${shareTxt}</span></div></td></tr>`,
          ];
          if (isExp) {
            const subRoles = (Array.isArray(r.roles) ? r.roles : []).filter((rl) => rl && Number(rl.files) > 0);
            const subExts = !isRoleSlice ? (Array.isArray(r.extensions) ? r.extensions : []).filter((ex) => ex && Number(ex.files) > 0) : [];
            const rDenom = Math.max(1, Number(r.physicalLines) || 1);
            if (subRoles.length > 1 || (subRoles.length === 1 && !isRoleSlice)) {
              out.push(`<tr class="loc-sub-head"><td colspan="7">By Role</td></tr>`);
              for (const rl of subRoles) {
                const rlSloc = Number(rl.analyzedFiles) > 0;
                const pct = ((100 * (Number(rl.physicalLines) || 0)) / rDenom).toFixed(1);
                out.push(`<tr class="loc-sub-row"><td>${esc(rl.label || roleLabelMap[rl.id] || rl.id)}</td><td>${fmtFilesCell(rl.analyzedFiles, rl.files)}</td><td class="${rlSloc ? "loc-num-code" : "loc-num-nonblank"}">${fmtNum(rlSloc ? rl.codeLines : rl.nonblankLines)}</td><td class="loc-num-comment">${rlSloc ? fmtNum(rl.commentLines) : "—"}</td><td class="loc-num-blank">${fmtNum(rl.blankLines)}</td><td class="loc-num-total">${fmtNum(rl.physicalLines)}</td><td class="loc-share-pct">${pct}%</td></tr>`);
              }
            }
            if (subExts.length) {
              out.push(`<tr class="loc-sub-head"><td colspan="7">By Extension</td></tr>`);
              for (const ex of subExts.slice(0, 10)) {
                const exSloc = Number(ex.analyzedFiles) > 0;
                const pct = ((100 * (Number(ex.physicalLines) || 0)) / rDenom).toFixed(1);
                out.push(`<tr class="loc-sub-row"><td><code>${esc(ex.ext)}</code></td><td>${fmtFilesCell(ex.analyzedFiles, ex.files)}</td><td class="${exSloc ? "loc-num-code" : "loc-num-nonblank"}">${fmtNum(exSloc ? ex.codeLines : ex.nonblankLines)}</td><td class="loc-num-comment">${exSloc ? fmtNum(ex.commentLines) : "—"}</td><td class="loc-num-blank">${fmtNum(ex.blankLines)}</td><td class="loc-num-total">${fmtNum(ex.physicalLines)}</td><td class="loc-share-pct">${pct}%</td></tr>`);
              }
            }
          }
          return out.join("");
        };

        const bodyRows = [];
        let hiddenCount = 0;
        if (isAllGroups) {
          for (const grp of activeGroups) {
            const gTot = sumRows(grp.rows);
            const gPct = ((100 * gTot.physicalLines) / shareDenom).toFixed(1);
            const gCodeVal = gTot.analyzedFiles > 0 ? fmtNum(gTot.codeLines) : fmtNum(gTot.nonblankLines);
            bodyRows.push(`<tr class="loc-group-row"><th scope="row">${esc(grp.label)}</th><td>${fmtNum(gTot.files)}</td><td>${gCodeVal}</td><td>${gTot.analyzedFiles > 0 ? fmtNum(gTot.commentLines) : "—"}</td><td>${fmtNum(gTot.blankLines)}</td><td>${fmtNum(gTot.physicalLines)}</td><td class="loc-share-pct">${gPct}%</td></tr>`);
            const sorted = sortRows(grp.rows);
            const vis = state.locShowAll ? sorted : sorted.slice(0, LOC_INITIAL_CAP);
            hiddenCount += Math.max(0, sorted.length - vis.length);
            for (const r of vis) bodyRows.push(renderRowAndChildren(r));
          }
        } else {
          const sorted = sortRows(flatRows);
          const vis = state.locShowAll ? sorted : sorted.slice(0, LOC_INITIAL_CAP);
          hiddenCount = Math.max(0, sorted.length - vis.length);
          for (const r of vis) bodyRows.push(renderRowAndChildren(r));
        }
        if (hiddenCount > 0) {
          bodyRows.push(`<tr class="loc-more-row"><td colspan="7"><button type="button" class="ft-more-btn" id="loc-show-more-btn">Show +${fmtNum(hiddenCount)} more language${pl(hiddenCount)} ▸</button></td></tr>`);
        } else if (state.locShowAll && flatRows.length > LOC_INITIAL_CAP) {
          bodyRows.push(`<tr class="loc-more-row"><td colspan="7"><button type="button" class="ft-more-btn" id="loc-show-less-btn">Show top ${LOC_INITIAL_CAP} ▴</button></td></tr>`);
        }

        const scopePillsHtml = `<div class="seg-group" role="group" aria-label="Lines of code scope">${LOC_SCOPES.map((s) => `<button type="button" class="seg-btn${sc === s.id ? " is-active" : ""}" data-loc-scope="${s.id}" aria-pressed="${sc === s.id}">${esc(s.label)}</button>`).join("")}</div>`;
        const covTxt = `${fmtNum(scopeTotals.analyzedFiles)}/${fmtNum(scopeTotals.files)} files comment-parsed`;
        const kpiParts = [
          `<span class="loc-kpi-item"><span class="loc-swatch is-code"></span><strong>${fmtNum(scopeTotals.codeLines)}</strong> code</span>`,
          `<span class="loc-kpi-item"><span class="loc-swatch is-comment"></span><strong>${fmtNum(scopeTotals.commentLines)}</strong> comments (${cmtPct}%)</span>`,
          ...(nonSlocNonblank > 0 ? [`<span class="loc-kpi-item"><span class="loc-swatch is-nonblank"></span><strong>${fmtNum(nonSlocNonblank)}</strong> nonblank</span>`] : []),
          `<span class="loc-kpi-item"><span class="loc-swatch is-blank"></span><strong>${fmtNum(scopeTotals.blankLines)}</strong> blank</span>`,
          `<span class="loc-kpi-item"><strong>${fmtNum(scopeTotals.physicalLines)}</strong> total</span>`,
        ].join("");
        const codeColLabel = sc === "code" ? "Code" : "Code / Nonblank";
        const footCodeVal = sc === "code" ? fmtNum(scopeTotals.codeLines) : fmtNum(scopeTotals.codeLines + nonSlocNonblank);
        const tableHtml = flatRows.length
          ? `<div class="loc-table-scroll"><table class="loc-table"><thead><tr>${thBtn("label", "Language")}${thBtn("files", "Files")}${thBtn("code", codeColLabel)}${thBtn("comments", "Comments")}${thBtn("blank", "Blank")}${thBtn("total", "Total")}${thBtn("share", "Share", "loc-col-share")}</tr></thead><tbody>${bodyRows.join("")}</tbody><tfoot><tr class="loc-total-row"><th scope="row">Total</th><td>${fmtFilesCell(scopeTotals.analyzedFiles, scopeTotals.files)}</td><td class="loc-num-code">${footCodeVal}</td><td class="loc-num-comment">${fmtNum(scopeTotals.commentLines)}</td><td class="loc-num-blank">${fmtNum(scopeTotals.blankLines)}</td><td class="loc-num-total">${fmtNum(scopeTotals.physicalLines)}</td><td class="loc-share-pct">100.0%</td></tr></tfoot></table></div>`
          : `<div class="loc-empty">No files matched this scope.</div>`;

        return `<div class="loc-summary-wrap" id="loc-summary-wrap"><div class="loc-summary-toolbar"><div class="loc-summary-toolbar-left">${scopePillsHtml}<span class="loc-summary-coverage">${covTxt}</span></div><div class="loc-summary-kpis">${kpiParts}</div></div><div class="loc-mix-bar" role="img" aria-label="Semantic line composition"><span class="loc-mix-seg is-code" style="width:${wCode.toFixed(2)}%" title="Code: ${fmtNum(scopeTotals.codeLines)}"></span><span class="loc-mix-seg is-comment" style="width:${wCmt.toFixed(2)}%" title="Comments: ${fmtNum(scopeTotals.commentLines)}"></span><span class="loc-mix-seg is-nonblank" style="width:${wNb.toFixed(2)}%" title="Nonblank (non-SLOC): ${fmtNum(nonSlocNonblank)}"></span><span class="loc-mix-seg is-blank" style="width:${wBlk.toFixed(2)}%" title="Blank: ${fmtNum(scopeTotals.blankLines)}"></span></div>${tableHtml}</div>`;
      };

      const measureSegHtml = `<div class="seg-group" role="group" aria-label="Population measure">${POP_MEASURES.map((m) => `<button type="button" class="seg-btn${state.measure === m.id ? " is-active" : ""}" data-pop-measure="${m.id}" aria-pressed="${state.measure === m.id}">${esc(m.label)}</button>`).join("")}</div>`;
      const ignMetrics = (hasPopulation && dossier.population.metrics && dossier.population.metrics.ignored) || { files: 0, bytes: 0 };
      const ignFilesCnt = Math.max(0, Number(ignMetrics.files) || 0);
      const ignBytesCnt = Math.max(0, Number(ignMetrics.bytes) || 0);
      const truncMark = hasPopulation && dossier.population.metrics && dossier.population.metrics.truncated ? "+" : "";
      const ignToggleHtml = ignFilesCnt > 0
        ? `<label class="pop-ignored-toggle" id="pop-ignored-label"><input type="checkbox" id="pop-ignored-check"${state.showIgnored ? " checked" : ""}><span>Show ignored</span><span class="pop-ignored-badge">+${fmtCompactCount(ignFilesCnt)}${truncMark} ignored &middot; ${fmtBytes(ignBytesCnt)}</span></label>`
        : "";

      const overviewPanelHtml = hasPopulation
        ? renderViewPanelHtml(
            "overview_population",
            `<section class="pop-section" id="pop-section" aria-label="Repository File Overview and Disk Footprint"><div class="pop-toolbar"><div class="pop-toolbar-left">${measureSegHtml}${ignToggleHtml}</div><div class="pop-toolbar-right"><button type="button" class="btn" id="open-full-treemap-btn" style="font-size:11.5px;padding:3px 9px">Open Full Treemap ↓</button></div></div><div class="pop-grid"><div class="pop-main"><div id="pop-totals-host"></div><div class="ft-details" id="pop-details-host"></div><div class="treemap-wrap"><div class="treemap-stage-compact" id="treemap-stage-compact"><canvas id="canvas-treemap-compact"></canvas></div></div></div><aside class="pop-legend-rail" id="pop-legend-rail" aria-label="File type legend"></aside></div></section>`,
            { padded: true, actionsHtml: renderViewExpandHtml("overview_population") }
          )
        : renderViewPanelHtml("overview_population", `<div class="loc-empty">Population telemetry unavailable in this snapshot.</div>`, { padded: true });

      const locPanelHtml = renderViewPanelHtml(
        "loc_summary",
        `<div id="loc-summary-host"></div>`,
        { padded: true }
      );

      const ghOv = dossier.gitHistory || {}, commitsTotalOv = Number(ghOv.totalCommits) || 0;
      const initRiverCfg = activeRiverConfig();
      const ovMetricRowHtml = `<div class="seg-group river-metric-row" id="overview-river-metric-row" role="group" aria-label="CodeRiver axis">${RIVER_METRICS.map((mt) => { const dis = isRiverMetricDisabled(mt.id); return `<button type="button" class="seg-btn${initRiverCfg.effectiveMetric === mt.id ? " is-active" : ""}${dis ? " is-off" : ""}" data-river-metric="${mt.id}" aria-pressed="${initRiverCfg.effectiveMetric === mt.id}"${dis ? " disabled" : ""}>${esc(mt.label)}</button>`; }).join("")}</div>`;
      const ovModeRowHtml = `<div class="seg-group river-mode-row" id="overview-river-mode-row" role="group" aria-label="CodeRiver layout">${renderRiverModeButtonsHtml(initRiverCfg.effectiveMetric, initRiverCfg.effectiveMode)}</div>`;
      const ovOverlayCtlHtml = renderRiverOverlayControlsHtml("overview-river");
      const ovMetaHtml = `<span class="river-bucket-meta">${fmtNum(commitsTotalOv)} commit${pl(commitsTotalOv)} · ${esc(ghOv.bucketUnit || "bucket")} buckets</span>`;
      const ovJumpLinkHtml = `<a class="btn river-jump-link" id="overview-river-jump-btn" href="#band-evolution">Commits &amp; Evolution ↓</a>`;
      const overviewRiverPanelHtml = renderViewPanelHtml(
        "overview_river",
        `<div class="dossier-plate"><div class="plate-toolbar"><div class="plate-toolbar-group">${ovMetricRowHtml}${ovModeRowHtml}</div><div class="plate-toolbar-group">${ovOverlayCtlHtml}${ovMetaHtml}${ovJumpLinkHtml}</div></div><div class="dossier-stage stage-river stage-river-overview" id="stage-overview_river"><canvas id="canvas-overview_river"></canvas></div><div class="river-pinned-pr-bar" id="overview-river-pinned-pr" hidden></div><div class="river-hover-readout" id="overview-river-readout"></div></div>`,
        { actionsHtml: renderViewExpandHtml("overview_river") }
      );

      const treemapFullPanelHtml = renderViewPanelHtml(
        "treemap_full",
        `<div class="treemap-wrap" id="treemap-full-wrap"><div class="treemap-crumb-bar" id="treemap-crumb-bar"></div><div class="treemap-stage-full" id="treemap-stage-full"><canvas id="canvas-treemap-full"></canvas></div><div id="treemap-full-legend" style="padding:10px 14px"></div></div>`,
        { padded: false, actionsHtml: `${measureSegHtml}${renderViewZoomHtml("treemap_full")}${renderViewExpandHtml("treemap_full")}` }
      );

      const agePanelHtml = renderViewPanelHtml(
        "recency_age",
        `<div class="age-panel" id="pop-age-panel"></div>`,
        { padded: true }
      );

      overviewEl.innerHTML = `<div class="masthead-top"><div class="masthead-main"><div class="band-head" style="align-items:center"><span class="band-kicker" id="h-overview">01 · Executive Orientation</span>${overlay ? `<span class="prov-tag is-curated"><span class="prov-dot"></span>Curated Overlay @ ${esc(overlay.commit || "HEAD")}${overlay.commitsBehind > 0 ? ` (${overlay.commitsBehind} behind)` : ""}</span>` : `<span class="prov-tag is-measured"><span class="prov-dot"></span>Measured + Heuristic Telemetry</span>`}</div><h1 class="masthead-title">${esc(repo.fullName || repo.name || "Repository Dossier")}</h1><p class="masthead-mission">${esc((overlay && overlay.purpose && overlay.purpose.summary) || repo.description || "Repository orientation telemetry.")}</p>${quickStartHtml}<div class="masthead-meta-rule">${metaParts.join('<span class="meta-sep" aria-hidden="true">·</span>')}</div></div><aside class="masthead-aside-strip"><div class="aside-kicker">Delivery Modes</div>${deliveryHtml}<div class="aside-kicker" style="margin-top:4px">Signal Provenance</div><div><span class="prov-tag is-measured"><span class="prov-dot"></span>Measured</span> Static analysis, Git &amp; CI</div><div><span class="prov-tag is-heuristic"><span class="prov-dot"></span>Heuristic</span> Automated seam &amp; debt audits</div><div><span class="prov-tag is-curated"><span class="prov-dot"></span>Curated</span> Commit-stamped review lens</div></aside></div><div class="telemetry-ribbon">${telemItems.map((t) => `<div class="telem-datum${t.cls ? ` ${t.cls}` : ""}" data-preview-summary="${esc(t.key)}"><span class="telem-lbl">${esc(t.lbl)}</span><span class="telem-val">${t.val}</span><span class="telem-sub">${esc(t.sub)}</span></div>`).join("")}</div><div class="band-views">${overviewPanelHtml}${locPanelHtml}${overviewRiverPanelHtml}${treemapFullPanelHtml}${agePanelHtml}</div><div class="stratigraphy-strip"><div class="strat-track"><div class="strat-head"><span>File Roles (100% of Repo)</span><span>${fmtNum(kpis.totalLoc)} LOC</span></div><div class="strat-bar">${roleTrack.bar}</div><div class="strat-legend">${roleTrack.leg}</div></div><div class="strat-track"><div class="strat-head"><span>Authored Languages (Harness &amp; Fixtures Excluded)</span><span>${fmtNum(kpis.authoredSourceLoc)} LOC</span></div><div class="strat-bar">${langTrack.bar}</div><div class="strat-legend">${langTrack.leg}</div></div></div>${readingHtml}`;

      overviewRiverCanvas = $("canvas-overview_river");
      overviewRiverReadout = $("overview-river-readout");
      overviewRiverPinnedEl = $("overview-river-pinned-pr");
      overviewRiverPainter = overviewRiverCanvas ? createStagePainter(overviewRiverCanvas) : null;
      bindRiverCanvasInteractions(overviewRiverCanvas, "overview_river", () => lastOverviewRiverRes);
      addListener(overviewEl, "change", (ev) => { handleRiverToolbarChange(ev); });
      addListener(overviewEl, "mouseover", (ev) => { handleRiverPinnedBarHover(ev, true); });
      addListener(overviewEl, "mouseout", (ev) => { handleRiverPinnedBarHover(ev, false); });
      syncRiverControlsUi();
      updateRiverReadout(null);
      syncPinnedPrBars();

      const locHostEl = $("loc-summary-host");
      const refreshLocSummary = () => {
        if (locHostEl && isViewOpen("loc_summary")) locHostEl.innerHTML = renderLocSummaryHtml();
      };
      renderLocOnOpen = refreshLocSummary;
      setLocScope = (nextScope) => {
        const valid = LOC_SCOPES.some((s) => s.id === nextScope) ? nextScope : "code";
        state.locScope = valid;
        state.locShowAll = false;
        refreshLocSummary();
      };
      refreshLocSummary();

      if (hasPopulation) {
        popSectionEl = $("pop-section");
        const pop = dossier.population;
        const popGroups = Array.isArray(pop.breakdown && pop.breakdown.groups) ? pop.breakdown.groups : [];
        const popFamilyMap = new Map();
        const topTrackedByFamily = new Map();
        for (const f of files) {
          if (!f || !f.family) continue;
          const prev = topTrackedByFamily.get(f.family);
          if (!prev || (Number(f.bytes) || 0) > (Number(prev.bytes) || 0)) topTrackedByFamily.set(f.family, f);
        }
        let totalPopFamilies = 0;
        let totalPopExts = 0;
        for (const grp of popGroups) {
          for (const fam of Array.isArray(grp.families) ? grp.families : []) {
            totalPopFamilies += 1;
            totalPopExts += Array.isArray(fam.extensions) ? fam.extensions.length : 0;
            popFamilyMap.set(fam.id, { group: grp, fam, topFile: topTrackedByFamily.get(fam.id) || null });
          }
        }
        const remBucketInit = pop.breakdown && pop.breakdown.remainingTypes;
        if (remBucketInit && Array.isArray(remBucketInit.extensions)) {
          totalPopExts += remBucketInit.extensions.length + Number((remBucketInit.others && remBucketInit.others.omittedCount) || 0);
        }

        const totalsHost = $("pop-totals-host"), detailsHost = $("pop-details-host"), legendRailEl = $("pop-legend-rail");
        const fullLegendEl = $("treemap-full-legend"), crumbBarEl = $("treemap-crumb-bar"), agePanelEl = $("pop-age-panel");
        const ignCheckEl = $("pop-ignored-check");

        const activeScope = () => (state.showIgnored ? "total" : "tracked");
        const getActiveLegendView = () => {
          const leg = pop.legend && pop.legend[state.measure];
          const view = leg && (leg[activeScope()] || leg.total || leg.tracked);
          if (view) return view;
          const sc = activeScope(), tot = Math.max(0, Number(pop.metrics[sc] && pop.metrics[sc][state.measure]) || 0);
          return { total: tot, named: [], other: { value: tot, pct: tot > 0 ? 100 : 0 } };
        };

        const buildFamilyTooltip = (famId, scope) => {
          const entry = popFamilyMap.get(famId);
          if (!entry) return null;
          const sc = scope || activeScope();
          const mObj = (entry.fam.metrics && (entry.fam.metrics[sc] || entry.fam.metrics.total)) || { files: 0, bytes: 0, loc: 0 };
          const scLbl = sc === "tracked" ? "Tracked" : sc === "ignored" ? "Ignored" : "Total";
          const col = safeColor(isDark() ? (entry.fam.colorDark || entry.fam.colorLight) : (entry.fam.colorLight || entry.fam.colorDark));
          const exts = (Array.isArray(entry.fam.extensions) ? entry.fam.extensions : [])
            .filter((e) => e && e.metrics && e.metrics[sc] && (Number(e.metrics[sc].files) > 0 || Number(e.metrics[sc].bytes) > 0))
            .slice()
            .sort((a, b) => (Number(b.metrics[sc][state.measure]) || 0) - (Number(a.metrics[sc][state.measure]) || 0))
            .slice(0, 4);
          const hasSem = sc !== "ignored" && Number(mObj.analyzedFiles) > 0;
          const semNote = hasSem
            ? `fdu SLOC: ${fmtNum(mObj.codeLines)} code · ${fmtNum(mObj.commentLines)} comments · ${fmtNum(mObj.blankLines)} blank (${fmtNum(mObj.physicalLines)} physical).`
            : (sc !== "ignored" && Number(mObj.physicalLines) > 0
              ? `Lines: ${fmtNum(mObj.loc)} nonblank · ${fmtNum(mObj.blankLines)} blank (${fmtNum(mObj.physicalLines)} physical).`
              : "Linked across population bars, file-type legend, breakdown details, and treemap.");
          return {
            spec: {
              title: entry.fam.label || entry.fam.id,
              path: `${entry.group.label || entry.group.id} · ${scLbl}`,
              badges: [
                { label: entry.group.label || entry.group.id, tone: "neutral", color: col },
                { label: scLbl, tone: sc === "ignored" ? "warn" : "accent" },
              ],
              kpis: [
                { label: "Files", value: fmtNum(mObj.files) },
                { label: "Size", value: fmtBytes(mObj.bytes) },
                { label: hasSem ? "Code LOC" : "LOC", value: fmtNum(hasSem ? mObj.codeLines : mObj.loc) },
              ],
              rows: exts.map((ex) => ({
                label: ex.ext,
                value: fmtPopMetric(ex.metrics[sc][state.measure], state.measure, true),
                detail: `${fmtNum(ex.metrics[sc].files)} file${pl(ex.metrics[sc].files)}`,
              })),
              note: semNote,
            },
            file: sc === "ignored" ? null : entry.topFile,
          };
        };

        const renderPopTotalsHtml = () => {
          const pm = pop.metrics || {};
          const m = state.measure, isSize = m === "bytes";
          const ignFiles = Math.max(0, Number(pm.ignored && pm.ignored.files) || 0);
          const showIgnRows = state.showIgnored && ignFiles > 0;
          const legIds = new Set((getActiveLegendView().named || []).map((x) => x.id));
          const buildTrack = (scope) => {
            const rowTot = Math.max(0, Number(pm[scope] && pm[scope][m]) || 0);
            if (rowTot <= 0) return '<div class="pop-bar-track"></div>';
            const segs = [];
            let namedSum = 0;
            for (const grp of popGroups) {
              for (const fam of Array.isArray(grp.families) ? grp.families : []) {
                const v = Math.max(0, Number(fam.metrics && fam.metrics[scope] && fam.metrics[scope][m]) || 0);
                if (v <= 0) continue;
                const pct = (v / rowTot) * 100;
                if (pct >= 0.4 || legIds.has(fam.id)) {
                  namedSum += v;
                  const cl = safeColor(fam.colorLight), cd = safeColor(fam.colorDark || fam.colorLight), cur = isDark() ? cd : cl;
                  const act = state.hoveredFamilyId === fam.id ? " is-family-active" : "";
                  segs.push(`<span class="pop-seg${act}" data-family="${esc(fam.id)}" data-pop-scope="${scope}" data-var-col-l="${cl}" data-var-col-d="${cd}" style="width:${pct.toFixed(2)}%;--item-color:${cur}"></span>`);
                }
              }
            }
            const rem = Math.max(0, rowTot - namedSum);
            if (rem > 0) {
              segs.push(`<span class="pop-seg is-other" data-family="other" style="width:${((rem / rowTot) * 100).toFixed(2)}%"></span>`);
            }
            return `<div class="pop-bar-track">${segs.join("")}</div>`;
          };
          const rowHtml = (scope, label, rowCls, forceLarge) => {
            const v = Math.max(0, Number(pm[scope] && pm[scope][m]) || 0);
            const largeCls = forceLarge || (isSize && v >= 100 * 1024 * 1024) ? " is-large" : "";
            return `<tr${rowCls ? ` class="${rowCls}"` : ""}><th scope="row" class="pop-row-label">${esc(label)}</th><td class="pop-row-val${isSize ? " is-size" : ""}${largeCls}">${esc(fmtPopMetric(v, m, false))}</td><td>${buildTrack(scope)}</td></tr>`;
          };
          const rows = [rowHtml("tracked", "Tracked", "", !showIgnRows)];
          if (showIgnRows) {
            rows.push(rowHtml("ignored", "Ignored", "is-ignored", false));
            rows.push(rowHtml("total", "Total", "is-total", true));
          }
          return `<table class="pop-totals-table"><colgroup><col class="pop-col-label"><col class="pop-col-val"><col class="pop-col-bar"></colgroup><tbody>${rows.join("")}</tbody></table>`;
        };

        const renderPopLegendHtml = (withTitle) => {
          const view = getActiveLegendView();
          const named = Array.isArray(view.named) ? view.named : [];
          const items = named.map((it) => {
            const cl = safeColor(it.colorLight), cd = safeColor(it.colorDark || it.colorLight), cur = isDark() ? cd : cl;
            const act = state.hoveredFamilyId === it.id ? " is-family-active" : "";
            return `<li><button type="button" class="ft-legend-item${act}" data-family="${esc(it.id)}" data-var-col-l="${cl}" data-var-col-d="${cd}" style="--item-color:${cur}"><span class="ft-dot"></span><span class="ft-legend-name">${esc(it.label || it.id)}</span><span class="ft-legend-pct">${Number(it.pct || 0).toFixed(1)}%</span></button></li>`;
          });
          if (view.other && Number(view.other.value) > 0) {
            items.push(`<li><span class="ft-legend-item is-other" data-family="other"><span class="ft-dot"></span><span class="ft-legend-name">Other</span><span class="ft-legend-pct">${Number(view.other.pct || 0).toFixed(1)}%</span></span></li>`);
          }
          const titleHtml = withTitle ? `<div class="ft-legend-title">File Types (${esc(state.measure.toUpperCase())})</div>` : "";
          return `${titleHtml}<ul class="ft-legend">${items.join("")}</ul>`;
        };

        const renderPopDetailsHtml = () => {
          const sc = activeScope(), m = state.measure, isSize = m === "bytes";
          const denom = Math.max(1, Number(pop.metrics && pop.metrics[sc] && pop.metrics[sc][m]) || 0);
          const toggleHtml = `<button type="button" class="ft-details-toggle" id="ft-details-toggle" aria-expanded="${state.detailsOpen}"><span class="ft-chevron" aria-hidden="true">▸</span><span>Details</span><span class="ft-details-summary">${fmtNum(totalPopFamilies)} famil${totalPopFamilies === 1 ? "y" : "ies"} &middot; ${fmtNum(totalPopExts)} extension${pl(totalPopExts)}</span></button>`;
          if (!state.detailsOpen) return `${toggleHtml}<div class="ft-details-body" hidden></div>`;

          const rowParts = [];
          const valCls = `ft-val-cell${isSize ? " is-size" : ""}`;
          for (const grp of popGroups) {
            const gv = Math.max(0, Number(grp.metrics && grp.metrics[sc] && grp.metrics[sc][m]) || 0);
            if (gv <= 0) continue;
            const gPct = (gv / denom) * 100;
            rowParts.push(`<tr class="ft-group-row"><th scope="row" class="ft-label-cell">${esc(grp.label || grp.id)}</th><td class="${valCls}">${esc(fmtPopMetric(gv, m, true))}</td><td class="ft-bar-cell"></td><td class="ft-pct-cell">${gPct.toFixed(1)}%</td></tr>`);
            const fams = (Array.isArray(grp.families) ? grp.families : [])
              .map((fam) => ({ fam, val: Math.max(0, Number(fam.metrics && fam.metrics[sc] && fam.metrics[sc][m]) || 0) }))
              .filter((x) => x.val > 0)
              .sort((a, b) => b.val - a.val || String(a.fam.id).localeCompare(String(b.fam.id)));
            const moreKey = `grp:${grp.id}`;
            const showAll = state.expandedMore.has(moreKey);
            const visible = showAll
              ? fams
              : fams.filter((x, idx) => idx === 0 || (idx < 10 && (x.val / denom) * 100 >= 1.0));
            const hiddenFams = showAll ? [] : fams.slice(visible.length);
            for (const { fam, val } of visible) {
              const fPct = (val / denom) * 100;
              const isExp = state.expandedFamilies.has(fam.id);
              const act = state.hoveredFamilyId === fam.id ? " is-family-active" : "";
              const cl = safeColor(fam.colorLight), cd = safeColor(fam.colorDark || fam.colorLight), cur = isDark() ? cd : cl;
              rowParts.push(`<tr class="ft-family-row${isExp ? " is-expanded" : ""}${act}" data-family="${esc(fam.id)}" data-var-col-l="${cl}" data-var-col-d="${cd}" style="--item-color:${cur}" aria-expanded="${isExp}"><th scope="row" class="ft-label-cell"><button type="button" class="ft-family-btn" data-ft-family-toggle="${esc(fam.id)}" aria-expanded="${isExp}"><span class="ft-chevron" aria-hidden="true">▸</span><span class="ft-dot"></span><span class="ft-family-name">${esc(fam.label || fam.id)}</span></button></th><td class="${valCls}">${esc(fmtPopMetric(val, m, true))}</td><td class="ft-bar-cell"><div class="ft-share-bar"><span class="ft-share-fill" style="width:${clamp(fPct, 0, 100).toFixed(2)}%"></span></div></td><td class="ft-pct-cell">${fPct.toFixed(1)}%</td></tr>`);
              if (isExp) {
                const exts = (Array.isArray(fam.extensions) ? fam.extensions : [])
                  .map((ex) => ({ ext: ex.ext, val: Math.max(0, Number(ex.metrics && ex.metrics[sc] && ex.metrics[sc][m]) || 0) }))
                  .filter((x) => x.val > 0)
                  .sort((a, b) => b.val - a.val || String(a.ext).localeCompare(String(b.ext)));
                const famMoreKey = `fam:${fam.id}`;
                const showAllExt = state.expandedMore.has(famMoreKey) || exts.length <= 10;
                const visExt = showAllExt ? exts : exts.slice(0, 10);
                for (const ex of visExt) {
                  const ePct = (ex.val / denom) * 100;
                  rowParts.push(`<tr class="ft-ext-row"><td class="ft-label-cell">${esc(ex.ext)}</td><td class="${valCls}">${esc(fmtPopMetric(ex.val, m, true))}</td><td class="ft-bar-cell"><div class="ft-share-bar"><span class="ft-share-fill" data-var-col-l="${cl}" data-var-col-d="${cd}" style="width:${clamp(ePct, 0, 100).toFixed(2)}%;--item-color:${cur}"></span></div></td><td class="ft-pct-cell">${ePct.toFixed(1)}%</td></tr>`);
                }
                if (!showAllExt) {
                  const remCnt = exts.length - visExt.length;
                  const remSum = exts.slice(visExt.length).reduce((a, x) => a + x.val, 0);
                  rowParts.push(`<tr class="ft-more-row"><td colspan="4"><button type="button" class="ft-more-btn" data-ft-more="${esc(famMoreKey)}">+${remCnt} more (${esc(fmtPopMetric(remSum, m, true))})</button></td></tr>`);
                }
              }
            }
            if (hiddenFams.length) {
              const hiddenSum = hiddenFams.reduce((a, x) => a + x.val, 0);
              rowParts.push(`<tr class="ft-more-row"><td colspan="4"><button type="button" class="ft-more-btn" data-ft-more="${esc(moreKey)}">+${hiddenFams.length} more (${esc(fmtPopMetric(hiddenSum, m, true))})</button></td></tr>`);
            }
          }

          const renderTailBucket = (bucketId, label, bucket, itemsKey, nameKey) => {
            if (!bucket || !bucket.metrics || !bucket.metrics[sc]) return;
            const bv = Math.max(0, Number(bucket.metrics[sc][m]) || 0);
            if (bv <= 0) return;
            const bPct = (bv / denom) * 100;
            const isExp = state.expandedFamilies.has(bucketId);
            rowParts.push(`<tr class="ft-family-row${isExp ? " is-expanded" : ""}" data-ft-bucket="${esc(bucketId)}" aria-expanded="${isExp}"><th scope="row" class="ft-label-cell"><button type="button" class="ft-family-btn" data-ft-family-toggle="${esc(bucketId)}" aria-expanded="${isExp}"><span class="ft-chevron" aria-hidden="true">▸</span><span class="ft-dot"></span><span class="ft-family-name">${esc(label)}</span></button></th><td class="${valCls}">${esc(fmtPopMetric(bv, m, true))}</td><td class="ft-bar-cell"><div class="ft-share-bar"><span class="ft-share-fill" style="width:${clamp(bPct, 0, 100).toFixed(2)}%"></span></div></td><td class="ft-pct-cell">${bPct.toFixed(1)}%</td></tr>`);
            if (isExp) {
              const rawItems = (Array.isArray(bucket[itemsKey]) ? bucket[itemsKey] : [])
                .map((it) => ({ lbl: it[nameKey], val: Math.max(0, Number(it.metrics && it.metrics[sc] && it.metrics[sc][m]) || 0) }))
                .filter((x) => x.val > 0)
                .sort((a, b) => b.val - a.val || String(a.lbl).localeCompare(String(b.lbl)));
              const moreKey = `tail:${bucketId}`;
              const showAllTail = state.expandedMore.has(moreKey) || rawItems.length <= 10;
              const visTail = showAllTail ? rawItems : rawItems.slice(0, 10);
              for (const it of visTail) {
                const iPct = (it.val / denom) * 100;
                rowParts.push(`<tr class="ft-ext-row"><td class="ft-label-cell">${esc(it.lbl)}</td><td class="${valCls}">${esc(fmtPopMetric(it.val, m, true))}</td><td class="ft-bar-cell"><div class="ft-share-bar"><span class="ft-share-fill" style="width:${clamp(iPct, 0, 100).toFixed(2)}%"></span></div></td><td class="ft-pct-cell">${iPct.toFixed(1)}%</td></tr>`);
              }
              if (!showAllTail) {
                const remCnt = rawItems.length - visTail.length;
                const remSum = rawItems.slice(visTail.length).reduce((a, x) => a + x.val, 0);
                rowParts.push(`<tr class="ft-more-row"><td colspan="4"><button type="button" class="ft-more-btn" data-ft-more="${esc(moreKey)}">+${remCnt} more (${esc(fmtPopMetric(remSum, m, true))})</button></td></tr>`);
              }
              if (bucket.others && bucket.others.metrics && bucket.others.metrics[sc]) {
                const ov = Math.max(0, Number(bucket.others.metrics[sc][m]) || 0);
                if (ov > 0) {
                  const oPct = (ov / denom) * 100;
                  rowParts.push(`<tr class="ft-ext-row"><td class="ft-label-cell">+${fmtNum(bucket.others.omittedCount || 0)} other</td><td class="${valCls}">${esc(fmtPopMetric(ov, m, true))}</td><td class="ft-bar-cell"><div class="ft-share-bar"><span class="ft-share-fill" style="width:${clamp(oPct, 0, 100).toFixed(2)}%"></span></div></td><td class="ft-pct-cell">${oPct.toFixed(1)}%</td></tr>`);
                }
              }
            }
          };
          const noExtVal = Number(pop.breakdown.noExtension && pop.breakdown.noExtension.metrics && pop.breakdown.noExtension.metrics[sc] && pop.breakdown.noExtension.metrics[sc][m]) || 0;
          const remTypVal = Number(pop.breakdown.remainingTypes && pop.breakdown.remainingTypes.metrics && pop.breakdown.remainingTypes.metrics[sc] && pop.breakdown.remainingTypes.metrics[sc][m]) || 0;
          if (noExtVal > 0 || remTypVal > 0) {
            const uncVal = noExtVal + remTypVal;
            rowParts.push(`<tr class="ft-group-row"><th scope="row" class="ft-label-cell">Unclassified</th><td class="${valCls}">${esc(fmtPopMetric(uncVal, m, true))}</td><td class="ft-bar-cell"></td><td class="ft-pct-cell">${((uncVal / denom) * 100).toFixed(1)}%</td></tr>`);
            renderTailBucket("__no_ext__", "No extension", pop.breakdown.noExtension, "filenames", "name");
            renderTailBucket("__rem_types__", "Other types", pop.breakdown.remainingTypes, "extensions", "ext");
          }

          return `${toggleHtml}<div class="ft-details-body"><table class="ft-table"><tbody>${rowParts.join("") || '<tr><td colspan="4" style="color:var(--text-muted);padding:6px 0">No items under this measure.</td></tr>'}</tbody></table></div>`;
        };

        const resolveDirNode = (targetPath) => {
          const tree = dossier.dirTree || null;
          if (!tree) return null;
          if (DP && typeof DP.findDirNode === "function") return DP.findDirNode(tree, targetPath);
          return tree;
        };

        const renderTreemapCrumbBar = () => {
          if (!crumbBarEl) return;
          const node = resolveDirNode(state.treemapPath);
          const resolvedPath = node && typeof node.path === "string" ? node.path.replace(/^\/+|\/+$/g, "") : "";
          const rootName = (dossier.dirTree && dossier.dirTree.name) || repo.name || "repo";
          const segs = resolvedPath ? resolvedPath.split("/") : [];
          const atRoot = segs.length === 0;
          const crumbs = [`<button type="button" class="treemap-crumb-btn${atRoot ? " is-current" : ""}" data-treemap-crumb=""${atRoot ? " disabled" : ""}>${esc(rootName)}</button>`];
          let accum = "";
          segs.forEach((seg, idx) => {
            accum = accum ? `${accum}/${seg}` : seg;
            const isLast = idx === segs.length - 1;
            crumbs.push(`<span class="treemap-crumb-sep" aria-hidden="true">/</span><button type="button" class="treemap-crumb-btn${isLast ? " is-current" : ""}" data-treemap-crumb="${esc(accum)}"${isLast ? " disabled" : ""}>${esc(seg)}</button>`);
          });
          const nFiles = node ? (state.showIgnored ? Number(node.files || 0) : Number(node.trackedFiles != null ? node.trackedFiles : node.files || 0)) : 0;
          const nBytes = node ? (state.showIgnored ? Number(node.bytes || 0) : Number(node.trackedBytes != null ? node.trackedBytes : node.bytes || 0)) : 0;
          const nLoc = node ? (state.showIgnored ? Number(node.loc || 0) : Number(node.trackedLoc != null ? node.trackedLoc : node.loc || 0)) : 0;
          crumbBarEl.innerHTML = `<div class="treemap-crumb-path"><button type="button" class="treemap-parent-btn" id="treemap-parent-btn"${atRoot ? " disabled" : ""}>&uarr; Parent</button>${crumbs.join("")}</div><div class="treemap-crumb-totals"><span>${fmtNum(nFiles)} file${pl(nFiles)}</span><span class="is-size">${fmtBytes(nBytes)}</span><span>${fmtNum(nLoc)} LOC</span></div>`;
        };

        const resolveRecencyData = () => {
          if (dossier.recency && Array.isArray(dossier.recency.tiers)) return dossier.recency;
          const nowTs = Math.floor(Date.now() / 1000);
          const tiersDef = [
            { id: "live", label: "Live (≤90s)", lim: 90 }, { id: "hour", label: "Last hour", lim: 3600 },
            { id: "day", label: "Last 24h", lim: 86400 }, { id: "week", label: "Last 7d", lim: 604800 },
            { id: "month", label: "Last 30d", lim: 2592000 }, { id: "older", label: "Older (>30d)", lim: null },
            { id: "undated", label: "Undated", lim: null },
          ];
          const acc = Object.fromEntries(tiersDef.map((t) => [t.id, { tf: 0, tb: 0 }]));
          const recList = [];
          for (const f of files) {
            const mt = Number.isFinite(f.modTs) && f.modTs > 0 ? f.modTs : null;
            const age = mt != null ? Math.max(0, nowTs - mt) : null;
            let tid = "undated";
            if (age != null) {
              tid = "older";
              for (const td of tiersDef) { if (td.lim != null && age <= td.lim) { tid = td.id; break; } }
              recList.push({ path: f.path, name: f.name, dir: f.dir || "", mtime: mt, ageSec: age, tier: tid, bytes: Number(f.bytes) || 0, loc: Number(f.loc) || 0 });
            }
            acc[tid].tf += 1; acc[tid].tb += Number(f.bytes) || 0;
          }
          recList.sort((a, b) => b.mtime - a.mtime || String(a.path).localeCompare(String(b.path)));
          return {
            nowTs,
            tiers: tiersDef.map((t) => ({ id: t.id, label: t.label, trackedFiles: acc[t.id].tf, trackedBytes: acc[t.id].tb, totalFiles: acc[t.id].tf, totalBytes: acc[t.id].tb })),
            recentFiles: recList.slice(0, 30),
          };
        };

        const renderAgePanelHtml = () => {
          const rec = resolveRecencyData();
          const incIgn = state.showIgnored;
          const tiers = (rec.tiers || []).filter((t) => t && (t.id !== "undated" || Number(incIgn ? t.totalFiles : t.trackedFiles) > 0));
          const totFiles = tiers.reduce((a, t) => a + Math.max(0, Number(incIgn ? t.totalFiles : t.trackedFiles) || 0), 0);
          const totBytes = tiers.reduce((a, t) => a + Math.max(0, Number(incIgn ? t.totalBytes : t.trackedBytes) || 0), 0);
          const denom = Math.max(1, totFiles);
          const barsHtml = tiers.map((t) => {
            const cnt = Math.max(0, Number(incIgn ? t.totalFiles : t.trackedFiles) || 0);
            const sz = Math.max(0, Number(incIgn ? t.totalBytes : t.trackedBytes) || 0);
            const pct = (cnt / denom) * 100;
            return `<div class="age-bar-row age-tier-${esc(t.id)}" data-age-tier="${esc(t.id)}"><span class="age-bar-label">${esc(t.label || t.id)}</span><span class="age-bar-count">${fmtNum(cnt)}</span><div class="age-bar-track"><span class="age-bar-fill" style="width:${clamp(pct, 0, 100).toFixed(2)}%"></span></div><span class="age-bar-pct">${pct.toFixed(1)}%</span><span class="age-bar-size">${fmtBytes(sz)}</span></div>`;
          }).join("");
          const recent = Array.isArray(rec.recentFiles) ? rec.recentFiles : [];
          const recentHtml = recent.length
            ? recent.map((rf) => `<button type="button" class="recent-file-row age-tier-${esc(rf.tier || "older")}" data-age-tier="${esc(rf.tier || "older")}" data-preview-path="${esc(rf.path)}" data-open-path="${esc(rf.path)}"><span class="recent-file-path"><span class="recent-file-name">${esc(rf.name || rf.path)}</span>${rf.dir ? `<span class="recent-file-dir">${esc(rf.dir)}/</span>` : ""}</span><span class="recent-file-age">${esc(fmtRelativeAge(rf.ageSec))}</span><span class="recent-file-size">${fmtBytes(rf.bytes)}</span></button>`).join("")
            : '<div style="font-size:12px;color:var(--text-muted);padding:6px 0">No dated files recorded in snapshot.</div>';
          return `<div class="age-panel-head"><h3 class="age-panel-title">File Age Freshness</h3><span class="age-panel-meta">${incIgn ? "Tracked + Ignored" : "Tracked Only"} &middot; ${fmtNum(totFiles)} file${pl(totFiles)} &middot; ${fmtBytes(totBytes)}</span></div><div class="age-bars">${barsHtml}</div><div class="recent-files-head"><span>Recently Modified Files</span><span>${fmtNum(recent.length)} shown</span></div><div class="recent-files-list">${recentHtml}</div>`;
        };

        const syncPopToolbar = () => {
          if (overviewEl && typeof overviewEl.querySelectorAll === "function") {
            overviewEl.querySelectorAll("[data-pop-measure]").forEach((b) => {
              const on = b.getAttribute("data-pop-measure") === state.measure;
              b.classList.toggle("is-active", on);
              b.setAttribute("aria-pressed", String(on));
            });
          }
          if (ignCheckEl) ignCheckEl.checked = state.showIgnored;
        };

        const refreshPopViews = (transition) => {
          syncPopToolbar();
          if (isViewOpen("overview_population")) {
            if (totalsHost) totalsHost.innerHTML = renderPopTotalsHtml();
            if (detailsHost) detailsHost.innerHTML = renderPopDetailsHtml();
            if (legendRailEl) legendRailEl.innerHTML = renderPopLegendHtml(true);
            syncFamilyHoverDom();
            paintView("overview_population", transition || "layout");
          }
          if (isViewOpen("treemap_full")) {
            if (fullLegendEl) fullLegendEl.innerHTML = renderPopLegendHtml(false);
            renderTreemapCrumbBar();
            syncFamilyHoverDom();
            paintView("treemap_full", transition || "layout");
          }
          if (isViewOpen("recency_age") && agePanelEl) {
            agePanelEl.innerHTML = renderAgePanelHtml();
          }
        };

        renderPopOnOpen = (tr) => {
          syncPopToolbar();
          if (totalsHost) totalsHost.innerHTML = renderPopTotalsHtml();
          if (detailsHost) detailsHost.innerHTML = renderPopDetailsHtml();
          if (legendRailEl) legendRailEl.innerHTML = renderPopLegendHtml(true);
          syncFamilyHoverDom();
          paintView("overview_population", tr || "none");
        };
        renderTreemapCrumbsOnOpen = () => {
          syncPopToolbar();
          if (fullLegendEl) fullLegendEl.innerHTML = renderPopLegendHtml(false);
          renderTreemapCrumbBar();
          syncFamilyHoverDom();
        };
        renderAgeOnOpen = () => {
          if (agePanelEl) agePanelEl.innerHTML = renderAgePanelHtml();
        };

        setMeasure = (nextMeasure) => {
          const m = nextMeasure === "files" || nextMeasure === "loc" ? nextMeasure : "bytes";
          if (state.measure === m) return;
          state.measure = m;
          refreshPopViews("layout");
        };
        setShowIgnored = (nextShow) => {
          const v = !!nextShow;
          if (state.showIgnored === v) return;
          state.showIgnored = v;
          refreshPopViews("layout");
        };
        setBand1Lens = (nextLens) => {
          const l = nextLens === "treemap" || nextLens === "age" ? nextLens : "summary";
          state.band1Lens = l;
          setHoveredFamily(null);
          if (l === "treemap") setViewOpen("treemap_full", true);
          else if (l === "age") setViewOpen("recency_age", true);
          else setViewOpen("overview_population", true);
        };
        setTreemapPath = (nextPath) => {
          const clean = String(nextPath || "").trim().replace(/^\/+|\/+$/g, "");
          const node = resolveDirNode(clean);
          const resolved = node && typeof node.path === "string" ? node.path.replace(/^\/+|\/+$/g, "") : "";
          state.treemapPath = resolved;
          renderTreemapCrumbBar();
          if (isViewOpen("treemap_full")) paintView("treemap_full", "layout");
        };
        setDetailsOpen = (nextOpen) => {
          state.detailsOpen = !!nextOpen;
          if (detailsHost) { detailsHost.innerHTML = renderPopDetailsHtml(); syncFamilyHoverDom(); }
        };

        if (ignCheckEl) addListener(ignCheckEl, "change", () => setShowIgnored(!!ignCheckEl.checked));

        if (popSectionEl) {
          let activeFamTrig = null;
          addListener(popSectionEl, "mouseover", (ev) => {
            if (!ev.target || typeof ev.target.closest !== "function") return;
            const trig = ev.target.closest(".pop-seg[data-family], .ft-legend-item[data-family], .ft-family-row[data-family]");
            if (!trig || trig === activeFamTrig) return;
            const fid = trig.getAttribute("data-family");
            if (!fid || fid === "other" || fid === "__other__") return;
            activeFamTrig = trig;
            setHoveredFamily(fid);
            const tip = buildFamilyTooltip(fid, trig.getAttribute("data-pop-scope") || activeScope());
            if (tip) {
              const prefSide = trig.closest && trig.closest(".pop-legend-rail") ? "left" : null;
              showHover({ id: `popfam:${fid}:${trig.getAttribute("data-pop-scope") || activeScope()}`, tooltipSpec: tip.spec, file: tip.file }, popSectionEl, "band-overview", { x: ev.clientX || 0, y: ev.clientY || 0 }, false, prefSide);
            }
          });
          addListener(popSectionEl, "mouseout", (ev) => {
            if (!activeFamTrig) return;
            const rel = ev.relatedTarget;
            if (rel && typeof activeFamTrig.contains === "function" && activeFamTrig.contains(rel)) return;
            activeFamTrig = null;
            if (rel && hoverPanel && typeof hoverPanel.contains === "function" && hoverPanel.contains(rel)) return;
            if (rel && typeof rel.closest === "function" && rel.closest(".pop-seg[data-family], .ft-legend-item[data-family], .ft-family-row[data-family]")) return;
            setHoveredFamily(null);
            if (dockCtrl) dockCtrl.scheduleHide(180);
          });
        }

        createLensStageHost({
          viewId: "overview_population",
          stageEl: $("treemap-stage-compact"),
          canvasEl: $("canvas-treemap-compact"),
          zoomPctEl: null,
          initialPlateId: "treemap_compact",
          getData: () => dossier,
          getState: () => ({ measure: state.measure, showIgnored: state.showIgnored, treemapPath: "", selectedPackageId: state.selectedPackageId }),
          handlers: {
            fallbackHeight: 220,
            enableZoom: false,
            isVisible: () => isViewOpen("overview_population"),
            onHoverChange: (hit) => setHoveredFamily(hit && !hit.isRest && hit.family ? hit.family : null, { skipPlate: "treemap_compact" }),
            onClick: (hit) => {
              if (!hit) return;
              if (hit.isDir) { setTreemapPath(hit.path || ""); jumpToView("treemap_full"); return; }
              const f = resolveHitFile(hit);
              if (f) return openReader(f.path, 1);
              if (hit.parentPath) { setTreemapPath(hit.parentPath); jumpToView("treemap_full"); return; }
              if (hit.isRest && hit.parentPath != null) { setTreemapPath(hit.parentPath); jumpToView("treemap_full"); }
            },
          },
        });

        createLensStageHost({
          viewId: "treemap_full",
          stageEl: $("treemap-stage-full"),
          canvasEl: $("canvas-treemap-full"),
          zoomPctEl: $("zoom-pct-treemap_full"),
          initialPlateId: "treemap_full",
          getData: () => dossier,
          getState: () => ({ measure: state.measure, showIgnored: state.showIgnored, treemapPath: state.treemapPath, selectedPackageId: state.selectedPackageId }),
          handlers: {
            fallbackHeight: 460,
            isVisible: () => isViewOpen("treemap_full"),
            onHoverChange: (hit) => setHoveredFamily(hit && !hit.isRest && hit.family ? hit.family : null, { skipPlate: "treemap_full" }),
            onClick: (hit) => handleTreemapFullClick(hit, false),
          },
        });

        addListener(overviewEl, "click", (ev) => {
          if (!ev.target || typeof ev.target.closest !== "function") return;
          if (handlePanelChromeClick(ev)) return;
          if (handleRiverToolbarClick(ev)) return;
          if (ev.target.closest("#open-full-treemap-btn")) return jumpToView("treemap_full");
          const mBtn = ev.target.closest("[data-pop-measure]");
          if (mBtn) return setMeasure(mBtn.getAttribute("data-pop-measure"));
          if (ev.target.closest("#ft-details-toggle")) return setDetailsOpen(!state.detailsOpen);
          const fBtn = ev.target.closest("[data-ft-family-toggle]") || ev.target.closest(".ft-family-row");
          if (fBtn) {
            const fid = fBtn.getAttribute("data-ft-family-toggle") || fBtn.getAttribute("data-ft-bucket") || fBtn.getAttribute("data-family");
            if (fid) {
              if (state.expandedFamilies.has(fid)) state.expandedFamilies.delete(fid);
              else state.expandedFamilies.add(fid);
              if (detailsHost) { detailsHost.innerHTML = renderPopDetailsHtml(); syncFamilyHoverDom(); }
            }
            return;
          }
          const moreBtn = ev.target.closest("[data-ft-more]");
          if (moreBtn) {
            const mk = moreBtn.getAttribute("data-ft-more");
            if (mk) {
              state.expandedMore.add(mk);
              if (detailsHost) { detailsHost.innerHTML = renderPopDetailsHtml(); syncFamilyHoverDom(); }
            }
            return;
          }
          if (ev.target.closest("#treemap-parent-btn")) {
            const cur = state.treemapPath || "";
            const parent = cur.includes("/") ? cur.slice(0, cur.lastIndexOf("/")) : "";
            return setTreemapPath(parent);
          }
          const cBtn = ev.target.closest("[data-treemap-crumb]");
          if (cBtn && !cBtn.disabled) return setTreemapPath(cBtn.getAttribute("data-treemap-crumb") || "");
          const locScBtn = ev.target.closest("[data-loc-scope]");
          if (locScBtn) return setLocScope(locScBtn.getAttribute("data-loc-scope"));
          const locSortBtn = ev.target.closest("[data-loc-sort]");
          if (locSortBtn) {
            const col = locSortBtn.getAttribute("data-loc-sort");
            if (col) {
              if (state.locSortCol === col) state.locSortDir = state.locSortDir === "asc" ? "desc" : "asc";
              else { state.locSortCol = col; state.locSortDir = col === "label" ? "asc" : "desc"; }
              refreshLocSummary();
            }
            return;
          }
          const locTog = ev.target.closest("[data-loc-toggle]") || ev.target.closest(".loc-lang-row");
          if (locTog) {
            const key = locTog.getAttribute("data-loc-toggle") || locTog.getAttribute("data-loc-row");
            if (key) {
              if (state.locExpandedKeys.has(key)) state.locExpandedKeys.delete(key);
              else state.locExpandedKeys.add(key);
              refreshLocSummary();
            }
            return;
          }
          if (ev.target.closest("#loc-show-more-btn")) { state.locShowAll = true; refreshLocSummary(); return; }
          if (ev.target.closest("#loc-show-less-btn")) { state.locShowAll = false; refreshLocSummary(); return; }
        });

        refreshPopViews("none");
      } else {
        addListener(overviewEl, "click", (ev) => {
          if (!ev.target || typeof ev.target.closest !== "function") return;
          if (handlePanelChromeClick(ev)) return;
          if (handleRiverToolbarClick(ev)) return;
          const locScBtn = ev.target.closest("[data-loc-scope]");
          if (locScBtn) return setLocScope(locScBtn.getAttribute("data-loc-scope"));
          const locSortBtn = ev.target.closest("[data-loc-sort]");
          if (locSortBtn) {
            const col = locSortBtn.getAttribute("data-loc-sort");
            if (col) {
              if (state.locSortCol === col) state.locSortDir = state.locSortDir === "asc" ? "desc" : "asc";
              else { state.locSortCol = col; state.locSortDir = col === "label" ? "asc" : "desc"; }
              refreshLocSummary();
            }
            return;
          }
          const locTog = ev.target.closest("[data-loc-toggle]") || ev.target.closest(".loc-lang-row");
          if (locTog) {
            const key = locTog.getAttribute("data-loc-toggle") || locTog.getAttribute("data-loc-row");
            if (key) {
              if (state.locExpandedKeys.has(key)) state.locExpandedKeys.delete(key);
              else state.locExpandedKeys.add(key);
              refreshLocSummary();
            }
            return;
          }
          if (ev.target.closest("#loc-show-more-btn")) { state.locShowAll = true; refreshLocSummary(); return; }
          if (ev.target.closest("#loc-show-less-btn")) { state.locShowAll = false; refreshLocSummary(); return; }
        });
      }
    }

    // ── Band 2: Boundaries — Blueprint, Coupling Matrix & PCB Backplane ─────
    const archEl = $("band-architecture");
    let archFilterSlot = null, pkgStripEl = null, wallFilterSlot = null, bayBreadcrumbEl = null;
    const syncPkgChipStates = () => { if (!pkgStripEl) return; pkgStripEl.querySelectorAll(".pkg-chip").forEach((c) => { const pid = c.getAttribute("data-pkg-id"); c.classList.toggle("is-selected", pid === state.selectedPackageId); c.classList.toggle("is-hovered", pid === state.hoveredPackageId); }); };
    function syncBayBreadcrumb() {
      if (!bayBreadcrumbEl) return;
      if (!state.focusedBayId) { bayBreadcrumbEl.innerHTML = ""; return; }
      const cnt = Number(state.focusedBayCount) || 0;
      bayBreadcrumbEl.innerHTML = `<button type="button" class="bay-back-btn" id="bay-back-btn">&larr; All Bays</button><span class="bay-crumb-sep" aria-hidden="true">/</span><span>${esc(state.focusedBayLabel || state.focusedBayId)}</span><span class="bay-crumb-meta">(${fmtNum(cnt)} file${pl(cnt)})</span>`;
    }
    function setFocusedBay(bayId, bayLabel, fileCount) {
      const nextId = bayId && state.focusedBayId !== bayId ? String(bayId) : null;
      state.focusedBayId = nextId;
      state.focusedBayLabel = nextId ? String(bayLabel || nextId) : "";
      state.focusedBayCount = nextId ? (Number(fileCount) || 0) : 0;
      const wallHost = viewHosts.get("mnemonic_wall");
      if (wallHost) wallHost.resetZoom("layout");
      else { state.viewZoom = 1; state.panX = 0; state.panY = 0; if (isViewOpen("mnemonic_wall")) paintView("mnemonic_wall", "layout"); }
      syncBayBreadcrumb();
    }
    function setSelectedPackage(pkgId) {
      state.selectedPackageId = state.selectedPackageId === pkgId ? null : pkgId;
      state.focusedBayId = null; state.focusedBayLabel = ""; state.focusedBayCount = 0;
      syncBayBreadcrumb();
      const chip = state.selectedPackageId ? `<span class="active-filter-chip">Filtered: ${esc(state.selectedPackageId)} <button type="button" data-clear-pkg aria-label="Clear package filter">&times;</button></span>` : "";
      if (archFilterSlot) archFilterSlot.innerHTML = chip;
      if (wallFilterSlot) wallFilterSlot.innerHTML = chip;
      syncPkgChipStates();
      repaintAllCanvases("layout");
    }
    if (archEl) {
      const pkgDocLocFallback = (p) => {
        if ((Number(p.docLoc) || 0) > 0) return Number(p.docLoc);
        return files.filter((f) => f && f.packageId === p.id && (f.role === "doc" || f.category === "doc")).reduce((a, f) => a + (Number(f.loc) || 0), 0);
      };
      const pkgDomColor = (pid, dark) => {
        const byCol = new Map();
        for (const f of files) {
          if (!f || f.packageId !== pid || f.role === "generated-harness" || f.role === "fixture") continue;
          const col = dark ? (f.colorDark || f.colorLight) : (f.colorLight || f.colorDark);
          if (col) byCol.set(col, (byCol.get(col) || 0) + Math.max(1, Number(f.loc) || 1));
        }
        let best = null, bestW = -1;
        for (const [col, w] of byCol.entries()) if (w > bestW) { bestW = w; best = col; }
        return best;
      };
      const pkgChipsHtml = packages.map((p) => {
        const hasMat = !!(p.maturity && p.maturity !== "unknown");
        const ml = safeColor(hasMat ? matHex(p.maturity, false) : (pkgDomColor(p.id, false) || matHex(p.maturity, false)));
        const md = safeColor(hasMat ? matHex(p.maturity, true) : (pkgDomColor(p.id, true) || matHex(p.maturity, true)));
        const srcLoc = Number(p.sourceLoc) || 0;
        const srcFiles = Number(p.sourceFiles) || 0;
        const docLoc = pkgDocLocFallback(p);
        const docFiles = (Number(p.docFiles) || 0) > 0 ? Number(p.docFiles) : files.filter((f) => f && f.packageId === p.id && (f.role === "doc" || f.category === "doc")).length;
        const isDocChip = p.ecosystem === "docs" || (srcFiles === 0 && (docFiles > 0 || docLoc > 0)) || (docFiles > srcFiles && docLoc > srcLoc * 2);
        const chipLoc = isDocChip && docLoc > 0 ? docLoc : srcLoc;
        return `<button type="button" class="pkg-chip" data-pkg-id="${esc(p.id)}" title="${esc(p.name || p.id)}"><span class="dot" data-col-l="${ml}" data-col-d="${md}" style="background:${isDark() ? md : ml}"></span><span>${esc(shortPkgChipName(p))}</span><span class="pkg-chip-loc">${fmtCompactLoc(chipLoc)} LOC</span></button>`;
      }).join("");
      const bpPanelHtml = renderViewPanelHtml(
        "arch_blueprint",
        `<div class="dossier-plate"><div class="dossier-stage stage-arch" id="stage-arch_blueprint"><canvas id="canvas-arch_blueprint"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span class="legend-item"><span class="legend-line" style="color:var(--accent)"></span>Declared Seam</span><span class="legend-item"><span class="legend-line is-dashed" style="color:var(--ok)"></span>Clean Piercing</span><span class="legend-item"><span class="legend-line is-dashed" style="color:var(--danger)"></span>Private Piercing</span><span class="legend-item"><span class="legend-line" style="color:var(--text-muted)"></span>External Engine</span><span class="legend-item"><span class="note-num" style="width:15px;height:15px;font-size:9px">1</span>Review Pins</span></div><span>Hover packages, seams, or chips · Click package to filter</span></div><div class="pkg-hover-strip" id="pkg-hover-strip">${pkgChipsHtml}</div></div>`,
        { actionsHtml: `${renderViewZoomHtml("arch_blueprint")}${renderViewExpandHtml("arch_blueprint")}` }
      );
      const matPanelHtml = renderViewPanelHtml(
        "coupling_matrix",
        `<div class="dossier-plate"><div class="dossier-stage stage-arch" id="stage-coupling_matrix"><canvas id="canvas-coupling_matrix"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>Rows = Callers</span><span>Cols = Targets</span><span>Intensity = directed import count</span></div><span>Click cell to inspect · Click package to cross-filter</span></div></div>`,
        { actionsHtml: `${renderViewZoomHtml("coupling_matrix")}${renderViewExpandHtml("coupling_matrix")}` }
      );
      const pcbPanelHtml = renderViewPanelHtml(
        "pcb_backplane",
        `<div class="dossier-plate"><div class="dossier-stage stage-arch" id="stage-pcb_backplane"><canvas id="canvas-pcb_backplane"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>Block = Package</span><span>Ports = Exported API</span><span>Signal Bus = Cross-package edges</span></div><span>Hover block or signal trace · Click to filter</span></div></div>`,
        { actionsHtml: `${renderViewZoomHtml("pcb_backplane")}${renderViewExpandHtml("pcb_backplane")}` }
      );
      archEl.innerHTML = `<div class="band-header-compact"><span class="band-kicker" id="h-architecture">02 · Boundaries</span><span class="band-title-inline">Runtime &amp; Packaging Topology</span><div class="band-header-meta"><span id="arch-filter-slot"></span><span class="prov-tag is-measured"><span class="prov-dot"></span>${packages.length} package${pl(packages.length)} · ${seams.length} seam${pl(seams.length)}</span></div></div><div class="band-views">${bpPanelHtml}${matPanelHtml}${pcbPanelHtml}</div>`;
      archFilterSlot = $("arch-filter-slot"); pkgStripEl = $("pkg-hover-strip");
      const band2Handlers = (vid) => ({
        fallbackHeight: 460,
        isVisible: () => isViewOpen(vid),
        onHoverChange: (hit) => {
          const pid = hit && hit.type === "package" && hit.pkg ? hit.pkg.id : null;
          if (state.hoveredPackageId !== pid) { state.hoveredPackageId = pid; syncPkgChipStates(); }
          if (hit && hit.type === "annotation" && hit.annotation) highlightMarginNote(hit.annotation.id, false);
          else if (!state.hoveredAnnotationId) highlightMarginNote(null, false);
        },
        onClick: (hit) => {
          if (hit.type === "matrix-cell") {
            const mf = resolveHitFile(hit);
            if (mf) return openReader(mf.path, 1);
            if (hit.fromPkg && hit.fromPkg.id) return setSelectedPackage(hit.fromPkg.id);
            return;
          }
          const pid = resolveHitPkgId(hit); if (pid) return setSelectedPackage(pid);
          const f = resolveHitFile(hit); if (f) openReader(f.path, hit.annotation && hit.annotation.lineRange ? hit.annotation.lineRange[0] : 1);
        },
      });
      for (const vid of ["arch_blueprint", "coupling_matrix", "pcb_backplane"]) {
        createLensStageHost({
          viewId: vid,
          stageEl: $(`stage-${vid}`),
          canvasEl: $(`canvas-${vid}`),
          zoomPctEl: $(`zoom-pct-${vid}`),
          initialPlateId: vid,
          getData: () => dossier,
          getState: getBand2State,
          handlers: band2Handlers(vid),
        });
      }
      addListener(archEl, "click", (ev) => {
        if (!ev.target || typeof ev.target.closest !== "function") return;
        if (handlePanelChromeClick(ev)) return;
        if (ev.target.closest("[data-clear-pkg]")) return setSelectedPackage(null);
        const chip = ev.target.closest(".pkg-chip");
        if (chip) setSelectedPackage(chip.getAttribute("data-pkg-id"));
      });
    }

    // ── Band 3: Complexity — Contour Terrain, Tectonics & Subsystem X-Ray ───
    const complexityEl = $("band-complexity");
    let visibleNoteCount = annotations.length;
    const renderMarginaliaCount = () => { if (marginaliaCount) marginaliaCount.textContent = `Review Sidenotes (${visibleNoteCount}/${annotations.length})${state.showReviewLens ? "" : " · Lens Off"}`; };
    function queryMarginNotes() {
      const root = marginaliaList || marginaliaCol;
      if (!root || typeof root.querySelectorAll !== "function") return [];
      const res = root.querySelectorAll(".margin-note");
      if (res && res.length) return res;
      if (marginaliaCol && marginaliaCol !== root && typeof marginaliaCol.querySelectorAll === "function") {
        return marginaliaCol.querySelectorAll(".margin-note");
      }
      return [];
    }
    function scrollMarginaliaToNote(el, opts) {
      if (!el || !marginaliaCol) return;
      const smooth = Boolean(opts && opts.smooth);
      const alignTop = Boolean(opts && opts.alignTop);
      const headH = (marginaliaHead && marginaliaHead.offsetHeight) || 56;
      const cur = Number(marginaliaCol.scrollTop) || 0;
      const vh = Number(marginaliaCol.clientHeight) || 500;
      let relTop = null;
      let elH = Number(el.offsetHeight) || 96;
      if (typeof el.getBoundingClientRect === "function" && typeof marginaliaCol.getBoundingClientRect === "function") {
        const er = el.getBoundingClientRect();
        const cr = marginaliaCol.getBoundingClientRect();
        if ((cr && cr.height > 0) || (er && er.height > 0)) {
          relTop = cur + (er.top - cr.top);
          if (er && er.height > 0) elH = er.height;
        }
      }
      if (relTop == null && typeof el.offsetTop === "number") {
        const colOff = typeof marginaliaCol.offsetTop === "number" ? marginaliaCol.offsetTop : 0;
        relTop = el.offsetParent === marginaliaCol ? el.offsetTop : Math.max(0, el.offsetTop - colOff);
      }
      if (relTop == null || !Number.isFinite(relTop)) return;
      let nextScroll = null;
      if (alignTop) {
        nextScroll = Math.max(0, Math.round(relTop - headH - 8));
      } else {
        const topEdge = relTop - headH - 6;
        const botEdge = relTop + elH;
        if (topEdge < cur) nextScroll = Math.max(0, Math.round(topEdge));
        else if (botEdge > cur + vh) nextScroll = Math.max(0, Math.round(botEdge - vh + 8));
      }
      if (nextScroll == null) return;
      const scrollH = Number(marginaliaCol.scrollHeight) || 0;
      if (scrollH > vh) nextScroll = Math.min(nextScroll, Math.max(0, scrollH - vh));
      if (typeof marginaliaCol.scrollTo === "function") {
        try {
          marginaliaCol.scrollTo({ top: nextScroll, behavior: smooth ? "smooth" : "auto" });
          return;
        } catch (_err) { /* fallback to scrollTop */ }
      }
      marginaliaCol.scrollTop = nextScroll;
    }
    function highlightMarginNote(annId, shouldScroll) {
      if (!marginaliaCol && !marginaliaList) return;
      let linked = null;
      queryMarginNotes().forEach((el) => { const m = !!annId && el.getAttribute("data-ann-id") === annId; el.classList.toggle("is-linked", m); if (m) linked = el; });
      if (shouldScroll && linked) scrollMarginaliaToNote(linked, { smooth: false, alignTop: false });
    }
    focusMarginNote = (annId) => {
      if (!annId) return;
      state.selectedAnnotationId = annId;
      const entry = annById.get(annId);
      if (entry && entry.ann && state.postureFilter !== "all" && entry.ann.posture !== state.postureFilter) {
        state.postureFilter = "all";
        renderMarginalia();
      }
      if (dockCtrl) dockCtrl.hide();
      let matched = null;
      queryMarginNotes().forEach((el) => {
        const m = el.getAttribute("data-ann-id") === annId;
        el.classList.toggle("is-selected", m);
        el.classList.toggle("is-active", m);
        if (m) matched = el;
      });
      if (matched) {
        scrollMarginaliaToNote(matched, { smooth: true, alignTop: true });
        if (typeof matched.focus === "function") {
          try { matched.focus({ preventScroll: true }); } catch (_err) { /* ignore */ }
        }
      }
    };
    function renderMarginalia() {
      if (!marginaliaList || !postureRow) return;
      const present = [], counts = new Map();
      annotations.forEach((a) => { if (a && a.posture) { if (!present.includes(a.posture)) present.push(a.posture); counts.set(a.posture, (counts.get(a.posture) || 0) + 1); } });
      postureRow.innerHTML = `<button type="button" class="dossier-pill${state.postureFilter === "all" ? " is-active" : ""}" data-posture="all">All (${annotations.length})</button>` +
        present.map((p) => `<button type="button" class="dossier-pill${state.postureFilter === p ? " is-active" : ""}" data-posture="${esc(p)}">${esc(postureMeta(p).label)} (${counts.get(p) || 0})</button>`).join("");
      const entries = annotations.map((ann, idx) => ({ ann, num: idx + 1 })).filter(({ ann }) => ann && (state.postureFilter === "all" || ann.posture === state.postureFilter));
      visibleNoteCount = entries.length;
      renderMarginaliaCount();
      if (!entries.length) { marginaliaList.innerHTML = `<div class="marginalia-empty">${annotations.length ? "No notes match this posture filter." : "No spatial review annotations recorded for this snapshot."}</div>`; return; }
      marginaliaList.innerHTML = entries.map(({ ann, num }) => {
        const pm = postureMeta(ann.posture), tgts = Array.isArray(ann.targets) ? ann.targets : [], lineStart = ann.lineRange && Number(ann.lineRange[0]) > 0 ? Math.round(Number(ann.lineRange[0])) : 1;
        const primary = tgts.find((p) => filesByPath.has(p)) || tgts[0] || "";
        const filesHtml = tgts.slice(0, 4).map((tp, idx) => {
          const targetLine = idx === 0 ? lineStart : 1;
          return `<button type="button" class="file-link" data-preview-path="${esc(tp)}" data-open-path="${esc(tp)}" data-preview-line="${targetLine}" data-open-line="${targetLine}" data-ann-id="${esc(ann.id)}">${esc(tp)}${targetLine > 1 ? `:${targetLine}` : ""}</button>`;
        }).join("") + (tgts.length > 4 ? `<span style="font-size:11px;color:var(--text-muted);align-self:center">+${tgts.length - 4} more</span>` : "");
        const isCycAnn = isCycleAnnotation(ann) && codeCycleSccs.length > 0;
        const cycleActionHtml = isCycAnn
          ? `<div class="margin-note-actions"><button type="button" class="cycle-inspect-trigger" data-open-cycle-inspector="1" data-ann-id="${esc(ann.id)}">Inspect Cycle Links &rarr;</button></div>`
          : "";
        const isSel = state.selectedAnnotationId === ann.id;
        return `<article class="margin-note${state.hoveredAnnotationId === ann.id ? " is-linked" : ""}${isSel ? " is-selected is-active" : ""}" tabindex="-1" data-ann-id="${esc(ann.id)}" data-ann-num="${num}" data-primary-path="${esc(primary)}" data-primary-line="${lineStart}"><div class="margin-note-top"><span class="note-num">${num}</span><span class="note-title">${fmtInline(ann.title)}</span><span class="note-posture tone-${pm.tone}">${esc(pm.label)}</span><span class="prov-tag is-${esc(ann.provenance || "heuristic")}"><span class="prov-dot"></span>${esc(ann.provenance || "heuristic")}</span></div>${ann.observation ? `<p class="margin-note-body">${fmtInline(ann.observation)}</p>` : ""}${ann.whyItMatters ? `<p class="margin-note-why">${fmtInline(ann.whyItMatters)}</p>` : ""}${cycleActionHtml}${filesHtml ? `<div class="margin-note-files">${filesHtml}</div>` : ""}</article>`;
      }).join("");
    }
    if (complexityEl) {
      const yAxisHtml = `<span class="toolbar-kicker">Y-Axis</span><div class="seg-group" id="terrain-yaxis-group" role="radiogroup" aria-label="Terrain Y axis">${TERRAIN_Y_AXES.map((ya) => `<button type="button" class="seg-btn${state.terrainYAxis === ya.id ? " is-active" : ""}" role="radio" data-terrain-yaxis="${ya.id}" aria-checked="${state.terrainYAxis === ya.id}">${esc(ya.label)}</button>`).join("")}</div>`;
      const terrainLegendHtml = `<div class="dossier-legend-bar terrain-legend-bar" id="terrain-legend-bar" aria-label="Complexity Contour Terrain legend"><div class="terrain-legend-row"><span class="terrain-leg-group"><span class="terrain-leg-kicker">Glyphs</span><span class="terrain-leg-item"><span class="terrain-swatch is-circle" aria-hidden="true"></span>Exported</span><span class="terrain-leg-item"><span class="terrain-swatch is-square" aria-hidden="true"></span>Unexported</span><span class="terrain-leg-item"><span class="terrain-swatch is-diamond" aria-hidden="true"></span>Wrapper</span><span class="terrain-leg-item"><span class="terrain-swatch is-triangle" aria-hidden="true"></span>Plugin</span><span class="terrain-leg-item"><span class="terrain-swatch is-page" aria-hidden="true"></span>Doc</span></span><span class="terrain-leg-group"><span class="terrain-leg-kicker">Shading</span><span class="terrain-leg-item" title="Elevation contours: light to dark shows increasing concentration of files"><span class="terrain-density-ramp" aria-hidden="true"><i></i><i></i><i></i><i></i></span>Light &rarr; Dark = File density</span></span></div><div class="terrain-legend-row"><span class="terrain-leg-group"><span class="terrain-leg-kicker">Boxes &amp; Outlines</span><span class="terrain-leg-item" title="Solid bordered focal label pill or solid ring around a single annotated file"><span class="terrain-swatch is-box-solid" aria-hidden="true"></span>Solid box/halo = Single-file Review Lens callout</span><span class="terrain-leg-item" title="Dashed perimeter hull or capsule enclosing a tight multi-file Review Lens cluster"><span class="terrain-swatch is-box-dashed" aria-hidden="true"></span>Dashed box = Multi-file cluster</span><span class="terrain-leg-item" title="Dashed vertical and horizontal quadrant median dividers"><span class="terrain-swatch is-crosshair" aria-hidden="true"></span>Dashed lines = Quadrant dividers</span><span class="terrain-leg-item" title="Dotted hollow outline for files born after the current Time Playhead position"><span class="terrain-swatch is-ghost" aria-hidden="true"></span>Dotted hollow = Post-cutoff</span></span><span class="terrain-leg-group terrain-leg-actions"><span class="terrain-leg-item"><span class="note-num terrain-leg-pin" aria-hidden="true">1</span>Click ①&ndash;${Math.max(1, annotations.length)} to scroll to Review Lens note</span><span class="terrain-leg-item"><span class="terrain-swatch is-cycle-node" aria-hidden="true"></span>Click cyclic file to inspect cycle links</span></span></div></div>`;
      const terrainPanelHtml = renderViewPanelHtml(
        "complexity_terrain",
        `<div class="terrain-split"><div><div class="plate-toolbar"><div class="plate-toolbar-group">${yAxisHtml}</div><div class="plate-toolbar-group"><div class="seg-group" role="radiogroup" aria-label="Terrain file roles"><button type="button" class="seg-btn${state.includeAllRoles ? "" : " is-active"}" role="radio" aria-checked="${!state.includeAllRoles}" data-terrain-roles="authored">Authored Only</button><button type="button" class="seg-btn${state.includeAllRoles ? " is-active" : ""}" role="radio" aria-checked="${state.includeAllRoles}" data-terrain-roles="all">All Roles</button></div><button type="button" class="dossier-pill${state.showReviewLens ? " is-active" : ""}" id="terrain-lens-pill" aria-pressed="${state.showReviewLens}">Review Lens: ${state.showReviewLens ? "On" : "Off"}</button></div></div><div class="dossier-stage stage-terrain" id="stage-complexity_terrain"><canvas id="canvas-complexity_terrain"></canvas></div>${terrainLegendHtml}</div><aside class="marginalia-col" id="marginalia-col"><div class="marginalia-head" id="marginalia-head"><div class="marginalia-head-row"><span class="marginalia-count" id="marginalia-count"></span><span class="prov-tag ${overlay ? "is-curated" : "is-heuristic"}"><span class="prov-dot"></span>${overlay ? "Curated + Heuristic" : "Heuristic"}</span></div><div class="posture-filter-row" id="posture-filter-row"></div></div><div id="marginalia-list"></div></aside></div>`,
        { actionsHtml: `${renderViewZoomHtml("complexity_terrain")}${renderViewExpandHtml("complexity_terrain")}` }
      );
      const tectonicsPanelHtml = renderViewPanelHtml(
        "geological_tectonics",
        `<div class="dossier-plate"><div class="dossier-stage stage-terrain" id="stage-geological_tectonics"><canvas id="canvas-geological_tectonics"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>Depth Strata = Dependency Rank</span><span>Magma Conduits = Deep Cross-Layer Callers</span><span>Faults = Cycle Risks</span></div><span>Hover any stratum or node · Click to read</span></div></div>`,
        { actionsHtml: `${renderViewZoomHtml("geological_tectonics")}${renderViewExpandHtml("geological_tectonics")}` }
      );
      const xrayPanelHtml = renderViewPanelHtml(
        "subsystem_xray_multiples",
        `<div class="dossier-plate"><div class="dossier-stage stage-terrain" id="stage-subsystem_xray_multiples"><canvas id="canvas-subsystem_xray_multiples"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>Global-scale file skylines</span><span>Corner N×N internal coupling matrices</span><span>Shared Color Axis</span></div><span>Hover any subsystem card or file · Click to filter or read</span></div></div>`,
        { actionsHtml: `${renderViewZoomHtml("subsystem_xray_multiples")}${renderViewExpandHtml("subsystem_xray_multiples")}` }
      );
      complexityEl.innerHTML = `<div class="band-header-compact"><span class="band-kicker" id="h-complexity">03 · Complexity</span><span class="band-title-inline">Structural Complexity, Tectonics &amp; Review Lens</span><div class="band-header-meta"><span class="prov-tag ${overlay ? "is-curated" : "is-heuristic"}"><span class="prov-dot"></span>${annotations.length} note${pl(annotations.length)}</span></div></div><div class="band-views">${terrainPanelHtml}${tectonicsPanelHtml}${xrayPanelHtml}</div>`;
      marginaliaCol = $("marginalia-col"); marginaliaHead = $("marginalia-head"); marginaliaList = $("marginalia-list"); marginaliaCount = $("marginalia-count"); postureRow = $("posture-filter-row"); terrainLensPill = $("terrain-lens-pill");
      renderMarginalia();
      const band3Handlers = (vid) => ({
        fallbackHeight: 540,
        isVisible: () => isViewOpen(vid),
        onHoverChange: (hit) => { const aid = hit && hit.annotation && state.showReviewLens ? hit.annotation.id : null; highlightMarginNote(aid, !!aid); },
        onClick: (hit) => {
          if (vid === "complexity_terrain") {
            handleComplexityTerrainClick(hit, { inModal: false, triggerEl: $(`canvas-${vid}`) });
            return;
          }
          if (hit.type === "package") { const pid = resolveHitPkgId(hit); if (pid) return setSelectedPackage(pid); }
          const f = resolveHitFile(hit); if (f) openReader(f.path, hit.annotation && hit.annotation.lineRange ? hit.annotation.lineRange[0] : 1);
        },
      });
      for (const vid of ["complexity_terrain", "geological_tectonics", "subsystem_xray_multiples"]) {
        createLensStageHost({
          viewId: vid,
          stageEl: $(`stage-${vid}`),
          canvasEl: $(`canvas-${vid}`),
          zoomPctEl: $(`zoom-pct-${vid}`),
          initialPlateId: vid,
          getData: () => dossier,
          getState: getBand3State,
          handlers: band3Handlers(vid),
        });
      }
      addListener(complexityEl, "click", (ev) => {
        if (!ev.target || typeof ev.target.closest !== "function") return;
        if (handlePanelChromeClick(ev)) return;
        const cycTrig = ev.target.closest("[data-open-cycle-inspector]");
        if (cycTrig) {
          if (typeof ev.stopPropagation === "function") ev.stopPropagation();
          const aid = cycTrig.getAttribute("data-ann-id");
          const ae = aid ? annById.get(aid) : null;
          const matchedFile = ae && ae.ann && Array.isArray(ae.ann.targets)
            ? ae.ann.targets.map((p) => filesByPath.get(p)).find((f) => f && codeCycleSccByFileIdx.has(f.i)) || null
            : null;
          const sccIdx = matchedFile && codeCycleSccByFileIdx.has(matchedFile.i) ? codeCycleSccByFileIdx.get(matchedFile.i) : 0;
          openCycleInspector({ sccIdx, triggerEl: cycTrig });
          return;
        }
        if (ev.target.closest("#terrain-lens-pill")) return setReviewLens(!state.showReviewLens);
        const yBtn = ev.target.closest("[data-terrain-yaxis]"); if (yBtn) return setTerrainYAxis(yBtn.getAttribute("data-terrain-yaxis"));
        const rBtn = ev.target.closest("[data-terrain-roles]"); if (rBtn) { state.includeAllRoles = rBtn.getAttribute("data-terrain-roles") === "all"; complexityEl.querySelectorAll("[data-terrain-roles]").forEach((b) => { const on = b === rBtn; b.classList.toggle("is-active", on); b.setAttribute("aria-checked", String(on)); }); return paintBandViews("band-complexity", "layout"); }
        const pBtn = ev.target.closest("[data-posture]"); if (pBtn) { state.postureFilter = pBtn.getAttribute("data-posture"); renderMarginalia(); }
      });
    }

    // ── Band 4: Anatomy — Contact Sheet, Karyotype Genome & Radial Tree ────
    const anatomyEl = $("band-anatomy");
    if (anatomyEl) {
      const wallPanelHtml = renderViewPanelHtml(
        "mnemonic_wall",
        `<div class="dossier-plate"><div class="plate-toolbar"><div class="plate-toolbar-group"><div class="seg-group axis-pills" role="radiogroup" aria-label="Color axis">${WALL_AXES.map((a) => `<button type="button" class="seg-btn${state.colorAxis === a.id ? " is-active" : ""}" role="radio" aria-checked="${state.colorAxis === a.id}" data-wall-axis="${a.id}">${esc(a.label)}</button>`).join("")}</div><select class="lod-select" id="wall-lod-sel" aria-label="Preview detail level"><option value="retina" selected>Retina</option><option value="ultra">Ultra</option><option value="sketch">Sketch</option></select><div class="bay-breadcrumb" id="bay-breadcrumb"></div></div><div class="plate-toolbar-group"><button type="button" class="dossier-pill${state.includeHarness ? " is-warn-active" : " is-off"}" data-wall-toggle="includeHarness">Harness (${fmtNum(kpis.harnessFiles)})</button><button type="button" class="dossier-pill${state.includeFixtures ? " is-warn-active" : " is-off"}" data-wall-toggle="includeFixtures">Fixtures (${fmtNum(kpis.fixtureFiles)})</button></div></div><div class="dossier-stage stage-wall" id="stage-mnemonic_wall"><canvas id="canvas-mnemonic_wall"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>Folded page = Doc</span><span>Dashed header = Config/Schema</span><span>Symbol bar = Code symbols</span><span>Click bay header or symbol · ⌘/Ctrl+Scroll zoom</span></div><span>${fmtNum(files.length)} indexed file${pl(files.length)}</span></div></div>`,
        { actionsHtml: `${renderViewZoomHtml("mnemonic_wall")}${renderViewExpandHtml("mnemonic_wall")}` }
      );
      const karyoPanelHtml = renderViewPanelHtml(
        "karyotype_genome",
        `<div class="dossier-plate"><div class="dossier-stage stage-wall" id="stage-karyotype_genome"><canvas id="canvas-karyotype_genome"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>Chromosomes = Subsystems</span><span>Bands = Symbol profile</span><span>Bottom Strip = Micro-Locus Sequence</span></div><span>Hover band or locus · Click to inspect file</span></div></div>`,
        { actionsHtml: `${renderViewZoomHtml("karyotype_genome")}${renderViewExpandHtml("karyotype_genome")}` }
      );
      const itolPanelHtml = renderViewPanelHtml(
        "itol_radial_tree",
        `<div class="dossier-plate"><div class="dossier-stage stage-wall" id="stage-itol_radial_tree"><canvas id="canvas-itol_radial_tree"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>Tree = Directory Hierarchy</span><span>5 Outer Rings = Mass · Symbols · Fan-In · Churn · Role</span><span>Inner Chords = Cross-Package Imports</span></div><span>Hover leaf or ring · Click to inspect</span></div></div>`,
        { actionsHtml: `${renderViewZoomHtml("itol_radial_tree")}${renderViewExpandHtml("itol_radial_tree")}` }
      );
      anatomyEl.innerHTML = `<div class="band-header-compact"><span class="band-kicker" id="h-anatomy">04 · Anatomy</span><span class="band-title-inline">Code Previews, Genome &amp; Radial Tree</span><div class="band-header-meta"><span id="wall-filter-slot"></span><span class="prov-tag is-measured"><span class="prov-dot"></span>${fmtNum(files.length)} file${pl(files.length)}</span></div></div><div class="band-views">${wallPanelHtml}${karyoPanelHtml}${itolPanelHtml}</div>`;
      wallFilterSlot = $("wall-filter-slot"); bayBreadcrumbEl = $("bay-breadcrumb");
      const lodSel = $("wall-lod-sel");
      if (lodSel) addListener(lodSel, "change", () => { state.lodMode = lodSel.value; paintBandViews("band-anatomy", "layout"); });
      const band4Handlers = (vid) => ({
        fallbackHeight: 560,
        isVisible: () => isViewOpen(vid),
        onClick: (hit) => {
          if (hit.type === "bay") return setFocusedBay(hit.bayId, hit.bayLabel, hit.fileCount);
          if (hit.type === "symbol" && hit.file) return openReader(hit.file.path, hit.line || 1);
          const f = resolveHitFile(hit); if (f) openReader(f.path, 1);
        },
      });
      for (const vid of ["mnemonic_wall", "karyotype_genome", "itol_radial_tree"]) {
        createLensStageHost({
          viewId: vid,
          stageEl: $(`stage-${vid}`),
          canvasEl: $(`canvas-${vid}`),
          zoomPctEl: $(`zoom-pct-${vid}`),
          initialPlateId: vid,
          getData: getBand4Data,
          getState: getBand4State,
          handlers: band4Handlers(vid),
        });
      }
      addListener(anatomyEl, "click", (ev) => {
        if (!ev.target || typeof ev.target.closest !== "function") return;
        if (handlePanelChromeClick(ev)) return;
        if (ev.target.closest("[data-clear-pkg]")) return setSelectedPackage(null);
        if (ev.target.closest("#bay-back-btn")) return setFocusedBay(null);
        const aBtn = ev.target.closest("[data-wall-axis]"); if (aBtn) return setColorAxis(aBtn.getAttribute("data-wall-axis"));
        const tBtn = ev.target.closest("[data-wall-toggle]"); if (tBtn) { const k = tBtn.getAttribute("data-wall-toggle"); state[k] = !state[k]; tBtn.classList.toggle("is-warn-active", state[k]); tBtn.classList.toggle("is-off", !state[k]); return paintBandViews("band-anatomy", "layout"); }
      });
    }

    // ── Band 5: Gravity — Bow-Tie, Watershed, Hive Plot & Vertebral Spine ───
    const depsEl = $("band-dependencies");
    let sccPillEl = null, watershedEl = null;
    const updateSccPill = () => {
      if (!sccPillEl) return;
      const s = computeLiveSccSummary(dossier, !!state.edgeLayers["doc-link"]);
      sccPillEl.textContent = s.label;
      const cls = s.codeCycles > 0 ? "is-warn" : (s.activeCycles > 0 ? "is-doc-loop" : "is-clean");
      sccPillEl.className = `scc-pill ${cls}`;
    };
    const updateWatershedReadout = (hit) => {
      if (!watershedEl) return;
      if (hit && hit.file) {
        const upCnt = Number(hit.upstreamCount != null ? hit.upstreamCount : hit.file.inCode) || 0;
        const dnCnt = Number(hit.downstreamCount != null ? hit.downstreamCount : hit.file.outCode) || 0;
        const hasTrans = hit.upstreamCount != null || hit.downstreamCount != null;
        watershedEl.innerHTML = hasTrans
          ? `<span><strong>${esc(hit.file.name)}</strong> <span style="color:var(--text-muted)">${esc(hit.file.path)}</span></span><span class="readout-metrics"><span>Blast Radius (Transitive Callers): <strong>${fmtNum(upCnt)}</strong> file${pl(upCnt)} (<strong>${fmtNum(hit.upstreamLoc || 0)}</strong> LOC)</span><span>Transitive Dependencies: <strong>${fmtNum(dnCnt)}</strong> file${pl(dnCnt)} (<strong>${fmtNum(hit.downstreamLoc || 0)}</strong> LOC)</span></span>`
          : `<span><strong>${esc(hit.file.name)}</strong> <span style="color:var(--text-muted)">${esc(hit.file.path)}</span></span><span class="readout-metrics"><span>Direct Callers: <strong>${fmtNum(upCnt)}</strong></span><span>Direct Deps: <strong>${fmtNum(dnCnt)}</strong></span><span><strong>${fmtNum(displayLines(hit.file))}</strong> LOC</span></span>`;
      } else {
        const docEdgeCnt = (dossier.edges && dossier.edges.doc ? dossier.edges.doc.length : 0);
        watershedEl.innerHTML = `<span class="readout-hint">Hover any node to trace blast radius &amp; transitive dependencies · Click to open in Source Reader</span><span class="readout-metrics"><span><strong>${fmtNum(kpis.codeEdges)}</strong> code edge${pl(kpis.codeEdges)}</span><span><strong>${fmtNum(docEdgeCnt)}</strong> doc link${pl(docEdgeCnt)}</span></span>`;
      }
    };
    if (depsEl) {
      const layerPillsHtml = `<div class="layer-pill-row">${EDGE_LAYERS.map((l) => `<button type="button" class="dossier-pill${state.edgeLayers[l.id] ? (l.id === "doc-link" ? " is-warn-active" : " is-active") : " is-off"}" data-edge-layer="${l.id}">${esc(l.label)}</button>`).join("")}</div>`;
      const bowtiePanelHtml = renderViewPanelHtml(
        "bowtie_loom",
        `<div class="dossier-plate"><div class="plate-toolbar"><div class="plate-toolbar-group">${layerPillsHtml}</div><div class="plate-toolbar-group"><span style="font-size:11.5px;color:var(--text-muted)">Shared across Gravity views</span></div></div><div class="dossier-stage stage-bowtie" id="stage-bowtie_loom"><canvas id="canvas-bowtie_loom"></canvas></div><div class="watershed-readout" id="watershed-readout"></div></div>`,
        { actionsHtml: `${renderViewZoomHtml("bowtie_loom")}${renderViewExpandHtml("bowtie_loom")}` }
      );
      const watershedPanelHtml = renderViewPanelHtml(
        "watershed_basin",
        `<div class="dossier-plate"><div class="dossier-stage stage-bowtie" id="stage-watershed_basin"><canvas id="canvas-watershed_basin"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>Headwaters = Leaf Utilities</span><span>Tributaries = Dependency Order</span><span>Chokepoint Bridges = High-Fan-In Hubs</span></div><span>Hover stream or bridge to trace blast radius · Click to read</span></div></div>`,
        { actionsHtml: `${renderViewZoomHtml("watershed_basin")}${renderViewExpandHtml("watershed_basin")}` }
      );
      const hivePanelHtml = renderViewPanelHtml(
        "radial_hive_plot",
        `<div class="dossier-plate"><div class="dossier-stage stage-bowtie" id="stage-radial_hive_plot"><canvas id="canvas-radial_hive_plot"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>4 Axes = Core · Services · UI/CLI · Tests/Docs</span><span>Ribbons = Directed Inter-Axis Dependencies</span></div><span>Hover node or ribbon · Click to read</span></div></div>`,
        { actionsHtml: `${renderViewZoomHtml("radial_hive_plot")}${renderViewExpandHtml("radial_hive_plot")}` }
      );
      const spinePanelHtml = renderViewPanelHtml(
        "vertebral_spine",
        `<div class="dossier-plate"><div class="dossier-stage stage-bowtie" id="stage-vertebral_spine"><canvas id="canvas-vertebral_spine"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>Central Vertebrae = Load-Bearing Hubs</span><span>Bilateral Ribs = Dependent Subsystems</span><span>Spinal Cords = Backbone Coupling</span></div><span>Hover vertebra or rib · Click to open in Source Reader</span></div></div>`,
        { actionsHtml: `${renderViewZoomHtml("vertebral_spine")}${renderViewExpandHtml("vertebral_spine")}` }
      );
      depsEl.innerHTML = `<div class="band-header-compact"><span class="band-kicker" id="h-dependencies">05 · Gravity</span><span class="band-title-inline">Dependency Topology, Watershed &amp; Backbone</span><div class="band-header-meta"><span class="scc-pill" id="scc-status-pill"></span></div></div><div class="band-views">${bowtiePanelHtml}${watershedPanelHtml}${hivePanelHtml}${spinePanelHtml}</div>`;
      sccPillEl = $("scc-status-pill"); watershedEl = $("watershed-readout");
      updateSccPill(); updateWatershedReadout(null);
      const band5Handlers = (vid) => ({
        fallbackHeight: 510,
        isVisible: () => isViewOpen(vid),
        onHoverChange: (hit) => updateWatershedReadout(hit),
        onClick: (hit) => { const f = resolveHitFile(hit); if (f) openReader(f.path, 1); },
      });
      for (const vid of ["bowtie_loom", "watershed_basin", "radial_hive_plot", "vertebral_spine"]) {
        createLensStageHost({
          viewId: vid,
          stageEl: $(`stage-${vid}`),
          canvasEl: $(`canvas-${vid}`),
          zoomPctEl: $(`zoom-pct-${vid}`),
          initialPlateId: vid,
          getData: () => dossier,
          getState: getBand5State,
          handlers: band5Handlers(vid),
        });
      }
      addListener(depsEl, "click", (ev) => {
        if (!ev.target || typeof ev.target.closest !== "function") return;
        if (handlePanelChromeClick(ev)) return;
        const lBtn = ev.target.closest("[data-edge-layer]"); if (!lBtn) return;
        const id = lBtn.getAttribute("data-edge-layer"); state.edgeLayers[id] = !state.edgeLayers[id];
        lBtn.classList.toggle(id === "doc-link" ? "is-warn-active" : "is-active", state.edgeLayers[id]); lBtn.classList.toggle("is-off", !state.edgeLayers[id]);
        updateSccPill(); paintBandViews("band-dependencies", "layout");
        if (modalOpen && state.modalBand === "band-dependencies") paintModal("layout");
      });
    }

    // ── Band 6: Evolution CodeRiver / Mini-Rivers + Recent Commits & Open PRs ─
    const evolutionEl = $("band-evolution");
    let commitsListEl = null, commitsHeadMetaEl = null, miniRiversHost = null;
    let syncBand6LensUi = () => {};

    function formatCommitSubjectHtml(subject, prefix) {
      const s = String(subject || "");
      const m = /^([a-zA-Z0-9_-]+(?:\([^)]*\))?!?:\s*)(.*)$/.exec(s);
      if (m) return `<span style="color:var(--text-muted);font-weight:500">${esc(m[1])}</span>${esc(m[2])}`;
      if (prefix && s.toLowerCase().startsWith(String(prefix).toLowerCase() + ":")) {
        const cut = String(prefix).length + 1;
        return `<span style="color:var(--text-muted);font-weight:500">${esc(s.slice(0, cut))}</span>${esc(s.slice(cut))}`;
      }
      return esc(s);
    }

    function renderCommitsPanelHtml() {
      const commits = Array.isArray(dossier.recentCommits) ? dossier.recentCommits : [];
      if (!commits.length) return `<div class="activity-empty">No recent commits recorded in snapshot.</div>`;
      const nowRef = (dossier.recency && Number(dossier.recency.nowTs)) || (dossier.gitHistory && Number(dossier.gitHistory.lastCommitTs)) || Math.floor(Date.now() / 1000);
      const visible = state.commitsShowAll ? commits : commits.slice(0, COMMITS_INITIAL_CAP);
      const rowsHtml = visible.map((c) => {
        const cid = String(c.shortId || String(c.id || "").slice(0, 7) || "");
        const isOpen = state.expandedCommitIds.has(cid);
        const refs = Array.isArray(c.refs) ? c.refs : [];
        const refsHtml = refs.length
          ? `<span class="commit-refs">${refs.map((r) => {
              const rk = String((r && r.kind) || "branch").toLowerCase();
              const cls = rk === "head" ? "is-head" : rk === "remote" ? "is-remote" : rk === "tag" ? "is-tag" : "is-branch";
              return `<span class="ref-chip ${cls}">${esc(r.name)}</span>`;
            }).join("")}</span>`
          : "";
        const ageSec = Number.isFinite(Number(c.ts)) && Number(c.ts) > 0 ? Math.max(0, nowRef - Number(c.ts)) : null;
        const fc = Number(c.filesChanged) || 0;
        const topFiles = Array.isArray(c.topFiles) ? c.topFiles : [];
        const filesHtml = topFiles.length
          ? topFiles.map((tf) => {
              const st = String((tf && tf.status) || "M").toUpperCase().slice(0, 1);
              const stCls = st === "A" ? "is-added" : st === "D" ? "is-deleted" : st === "R" ? "is-renamed" : "is-modified";
              const fp = String((tf && tf.path) || "");
              return `<div class="commit-diff-file"><span class="commit-diff-status ${stCls}">${esc(st)}</span><button type="button" class="commit-diff-path" data-preview-path="${esc(fp)}" data-open-path="${esc(fp)}" title="${esc(fp)}">${esc(fp)}</button><span class="commit-diff-stat"><span class="diff-add">+${fmtNum(tf.add || 0)}</span><span class="diff-del">&minus;${fmtNum(tf.del || 0)}</span></span></div>`;
            }).join("")
          : `<div class="activity-empty" style="padding:4px 0">No file-level diff stats captured.</div>`;
        return `<div class="commit-row" data-commit-id="${esc(cid)}"><div class="commit-row-main"><span class="commit-sha">${esc(cid)}</span><div class="commit-body"><div class="commit-subject-line">${refsHtml}<span class="commit-subject" title="${esc(c.subject || "")}">${formatCommitSubjectHtml(c.subject, c.prefix)}</span></div><div class="commit-meta"><span class="commit-author">${esc(c.author || "Unknown")}</span><span>&middot;</span><span class="commit-age">${esc(fmtRelativeAge(ageSec))}</span></div></div><button type="button" class="commit-diff-toggle" data-commit-toggle="${esc(cid)}" aria-expanded="${isOpen}"><span class="commit-stats"><span class="diff-add">+${fmtNum(c.insertions || 0)}</span><span class="diff-del">&minus;${fmtNum(c.deletions || 0)}</span></span><span>${fmtNum(fc)} file${pl(fc)} ${isOpen ? "▾" : "▸"}</span></button></div><div class="commit-diff-files"${isOpen ? "" : " hidden"}>${filesHtml}</div></div>`;
      }).join("");
      const moreHtml = commits.length > COMMITS_INITIAL_CAP
        ? `<div style="padding:8px 14px;border-top:1px solid var(--border-subtle)"><button type="button" class="docs-show-all-btn" id="commits-show-all-btn">${state.commitsShowAll ? `Show latest ${COMMITS_INITIAL_CAP}` : `Show all ${fmtNum(commits.length)} commits`}</button></div>`
        : "";
      return rowsHtml + moreHtml;
    }

    function renderPrRowHtml(pr) {
      const tone = VALID_READINESS_TONES.has(String(pr.tone || "").toLowerCase()) ? String(pr.tone).toLowerCase() : "muted";
      const href = safeHref(pr.url);
      const titleHtml = href
        ? `<a class="pr-title" href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="${esc(pr.title || "")}">${esc(pr.title || "")}</a>`
        : `<span class="pr-title" title="${esc(pr.title || "")}">${esc(pr.title || "")}</span>`;
      const branchTxt = pr.headRefName && pr.baseRefName ? `${pr.headRefName} → ${pr.baseRefName}` : (pr.headRefName || pr.baseRefName || "");
      const stateTxt = pr.isDraft ? "Draft" : (pr.state || "OPEN");
      return `<div class="pr-row" data-pr-num="${esc(pr.number)}"><span class="pr-num">#${esc(pr.number)}</span><div class="pr-main">${titleHtml}<div class="pr-meta"><span>${esc(stateTxt)}</span><span>&middot;</span><span>${esc(pr.author || "unknown")}</span>${branchTxt ? `<span>&middot;</span><span>${esc(branchTxt)}</span>` : ""}<span>&middot;</span><span class="pr-stats"><span class="diff-add">+${fmtNum(pr.additions || 0)}</span><span class="diff-del">&minus;${fmtNum(pr.deletions || 0)}</span></span></div></div><div class="pr-right"><span class="readiness-chip tone-${tone}">${esc(pr.label || pr.verdict || stateTxt)}</span></div></div>`;
    }

    function renderPullsPanelHtml() {
      const gp = dossier.githubPulls;
      if (!gp || !gp.available) {
        return `<div class="pulls-offline-note">Run with <code>--github</code> to include open PRs &amp; stack readiness.</div>`;
      }
      const pulls = Array.isArray(gp.pulls) ? gp.pulls : [];
      if (!pulls.length) return `<div class="activity-empty">No open pull requests on GitHub.</div>`;
      const byNum = new Map(pulls.map((p) => [Number(p.number), p]));
      const stacks = Array.isArray(gp.stacks) ? gp.stacks : [];
      const inStack = new Set();
      const blocks = [];
      for (const st of stacks) {
        const nums = Array.isArray(st.pulls) ? st.pulls : [];
        const members = nums.map((n) => byNum.get(Number(n))).filter(Boolean);
        if (!members.length) continue;
        members.forEach((m) => inStack.add(Number(m.number)));
        const cnt = members.length;
        blocks.push(`<div class="stack-group"><div class="stack-group-head"><span class="stack-group-title">Stack &middot; ${fmtNum(cnt)} pull${pl(cnt)}</span><span class="stack-group-meta">${st.baseRef ? `base <code>${esc(st.baseRef)}</code>` : ""}</span></div>${members.map(renderPrRowHtml).join("")}</div>`);
      }
      for (const pr of pulls) {
        if (!inStack.has(Number(pr.number))) blocks.push(renderPrRowHtml(pr));
      }
      return blocks.join("");
    }

    if (evolutionEl) {
      const gh = dossier.gitHistory || {}, riv = gh.river || {};
      const hasDelta = !!(Array.isArray(riv.deltaSeries) && riv.deltaSeries.length > 0);
      const commitsTotal = Number(gh.totalCommits) || 0;
      const authorsTotal = Array.isArray(gh.authors) ? gh.authors.length : (Number(kpis.authors) || 0);
      const recentList = Array.isArray(dossier.recentCommits) ? dossier.recentCommits : [];
      const gp = dossier.githubPulls;
      const pullsCount = gp && gp.available && Array.isArray(gp.pulls) ? gp.pulls.length : 0;
      const stacksCount = gp && gp.available && Array.isArray(gp.stacks) ? gp.stacks.length : 0;

      const miniMetricHtml = `<div class="seg-group" id="mini-river-metric-row" role="group" aria-label="Mini-river axis">${MINI_RIVER_METRICS.map((mt) => { const dis = mt.id === "delta" && !hasDelta; return `<button type="button" class="seg-btn${state.miniRiverMetric === mt.id ? " is-active" : ""}${dis ? " is-off" : ""}" data-mini-river-metric="${mt.id}" aria-pressed="${state.miniRiverMetric === mt.id}"${dis ? " disabled" : ""}>${esc(mt.label)}</button>`; }).join("")}</div>`;
      const commitsPullsPanelHtml = renderViewPanelHtml(
        "commits_pulls",
        `<div class="activity-grid" id="band6-activity-grid"><div class="commits-panel" id="commits-panel"><div class="commits-panel-head"><h3 class="activity-panel-title">Recent Commits</h3><span id="commits-head-meta">${fmtNum(recentList.length)} latest commit${pl(recentList.length)}</span></div><div id="commits-list"></div></div><div class="pulls-panel" id="pulls-panel"><div class="pulls-panel-head"><h3 class="activity-panel-title">Open PRs &amp; Stacks</h3><span>${gp && gp.available ? `${fmtNum(pullsCount)} open${stacksCount ? ` · ${fmtNum(stacksCount)} stack${pl(stacksCount)}` : ""}` : "Offline"}</span></div><div id="pulls-list"></div></div></div>`,
        { padded: true }
      );
      const miniRiversPanelHtml = renderViewPanelHtml(
        "subsystem_mini_rivers",
        `<div class="dossier-plate"><div class="plate-toolbar"><div class="plate-toolbar-group">${miniMetricHtml}</div><div class="plate-toolbar-group"><span class="river-bucket-meta">Click any subsystem sparkline to solo across Evolution views</span></div></div><div class="dossier-stage stage-river" id="stage-subsystem_mini_rivers"><canvas id="canvas-subsystem_mini_rivers"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>Shared global Y-axis</span><span>Synchronized hover crosshair</span><span>Playhead cursor synced with top deck</span></div><span>Click card to solo</span></div></div>`,
        { actionsHtml: `${renderViewZoomHtml("subsystem_mini_rivers")}${renderViewExpandHtml("subsystem_mini_rivers")}` }
      );
      const chroniclePanelHtml = renderViewPanelHtml(
        "chronicle_strata",
        `<div class="dossier-plate"><div class="dossier-stage stage-arch" id="stage-chronicle_strata"><canvas id="canvas-chronicle_strata"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>Concentric Rings = Growth Eras</span><span>Birth Ripples = New Files</span><span>Synapse Arcs = Co-Evolving Imports</span></div><span>Scrub top Timeline to replay · Hover enclave or file</span></div></div>`,
        { actionsHtml: `${renderViewZoomHtml("chronicle_strata")}${renderViewExpandHtml("chronicle_strata")}` }
      );

      evolutionEl.innerHTML = `<div class="band-header-compact"><span class="band-kicker" id="h-evolution">06 · Evolution</span><span class="band-title-inline">Recent Commits, PRs, Mini-Rivers &amp; Chronicle Enclaves</span><div class="band-header-meta"><span class="prov-tag is-measured"><span class="prov-dot"></span>${fmtNum(commitsTotal)} commit${pl(commitsTotal)} · ${fmtNum(authorsTotal)} author${pl(authorsTotal)}</span></div></div><div class="band-views">${commitsPullsPanelHtml}${miniRiversPanelHtml}${chroniclePanelHtml}</div>`;

      commitsListEl = $("commits-list"); commitsHeadMetaEl = $("commits-head-meta");
      const pullsListEl = $("pulls-list");
      if (commitsListEl) commitsListEl.innerHTML = renderCommitsPanelHtml();
      if (pullsListEl) pullsListEl.innerHTML = renderPullsPanelHtml();

      miniRiversHost = createLensStageHost({
        viewId: "subsystem_mini_rivers",
        stageEl: $("stage-subsystem_mini_rivers"),
        canvasEl: $("canvas-subsystem_mini_rivers"),
        zoomPctEl: $("zoom-pct-subsystem_mini_rivers"),
        initialPlateId: "subsystem_mini_rivers",
        getData: () => dossier,
        getState: getMiniRiversState,
        handlers: {
          fallbackHeight: 300,
          isVisible: () => isViewOpen("subsystem_mini_rivers"),
          onHoverChange: (hit) => updateRiverReadout(hit),
          onClick: (hit) => {
            if (hit && hit.type === "river-subsystem" && hit.id) {
              state.riverSoloId = state.riverSoloId === hit.id ? null : hit.id;
              updateRiverReadout(hit);
              paintOverviewRiver("layout");
              paintBandViews("band-evolution", "layout");
            }
          },
        },
      });

      createLensStageHost({
        viewId: "chronicle_strata",
        stageEl: $("stage-chronicle_strata"),
        canvasEl: $("canvas-chronicle_strata"),
        zoomPctEl: $("zoom-pct-chronicle_strata"),
        initialPlateId: "chronicle_strata",
        getData: () => dossier,
        getState: getChronicleState,
        handlers: {
          fallbackHeight: 480,
          isVisible: () => isViewOpen("chronicle_strata"),
          onClick: (hit) => {
            const pid = resolveHitPkgId(hit); if (pid) return setSelectedPackage(pid);
            const f = resolveHitFile(hit); if (f) openReader(f.path, 1);
          },
        },
      });

      const refreshCommitsList = () => {
        if (commitsListEl) commitsListEl.innerHTML = renderCommitsPanelHtml();
        if (commitsHeadMetaEl) commitsHeadMetaEl.textContent = `${fmtNum(recentList.length)} latest commit${pl(recentList.length)}`;
      };

      jumpToCommit = (sha) => {
        if (!sha) return;
        if (!isViewOpen("commits_pulls")) setViewOpen("commits_pulls", true);
        const shaStr = String(sha);
        const targetIdx = recentList.findIndex((c) => c && (c.shortId === shaStr || c.id === shaStr));
        if (targetIdx >= COMMITS_INITIAL_CAP) state.commitsShowAll = true;
        state.expandedCommitIds.add(shaStr);
        refreshCommitsList();
        const matchedRow = commitsListEl && typeof commitsListEl.querySelectorAll === "function"
          ? Array.from(commitsListEl.querySelectorAll("[data-commit-id]")).find((el) => el.getAttribute("data-commit-id") === shaStr)
          : null;
        const row = matchedRow || evolutionEl;
        if (row && typeof row.scrollIntoView === "function") row.scrollIntoView({ behavior: "smooth", block: "center" });
      };
      jumpToPull = (prNum) => {
        if (!isViewOpen("commits_pulls")) setViewOpen("commits_pulls", true);
        const panel = $("pulls-panel") || evolutionEl;
        const prStr = String(prNum);
        const matchedRow = panel && typeof panel.querySelectorAll === "function"
          ? Array.from(panel.querySelectorAll("[data-pr-num]")).find((el) => el.getAttribute("data-pr-num") === prStr)
          : null;
        const row = matchedRow || panel;
        if (row && typeof row.scrollIntoView === "function") row.scrollIntoView({ behavior: "smooth", block: "center" });
      };

      addListener(evolutionEl, "click", (ev) => {
        if (!ev.target || typeof ev.target.closest !== "function") return;
        if (handlePanelChromeClick(ev)) return;
        const miniBtn = ev.target.closest("[data-mini-river-metric]");
        if (miniBtn && !miniBtn.disabled) {
          state.miniRiverMetric = miniBtn.getAttribute("data-mini-river-metric");
          evolutionEl.querySelectorAll("[data-mini-river-metric]").forEach((x) => { const on = x === miniBtn; x.classList.toggle("is-active", on); x.setAttribute("aria-pressed", String(on)); });
          if (isViewOpen("subsystem_mini_rivers")) paintView("subsystem_mini_rivers", "layout");
          if (modalOpen && state.modalView === "subsystem_mini_rivers") paintModal("layout");
          return;
        }
        const cToggle = ev.target.closest("[data-commit-toggle]");
        if (cToggle) {
          const cid = cToggle.getAttribute("data-commit-toggle");
          if (cid) {
            if (state.expandedCommitIds.has(cid)) state.expandedCommitIds.delete(cid);
            else state.expandedCommitIds.add(cid);
            refreshCommitsList();
          }
          return;
        }
        if (ev.target.closest("#commits-show-all-btn")) {
          state.commitsShowAll = !state.commitsShowAll;
          refreshCommitsList();
        }
      });
    }

    // ── Band 7: Authoritative README, Folded-Paper Docs Strip & Collections ─
    const docsBandEl = $("band-docs");
    let docsStripEl = null, docsExpanded = false, docThumbObserver = null, readmeTocObserver = null, readmeRendered = false;
    let renderReadmeBodyIfReady = () => {};

    function buildFallbackDocDisplayList(f, d) {
      const realLines = Math.max(1, displayLines(f) || displayLines(d));
      const desc = Object.assign(makeDocDesc(f), { loc: realLines });
      const hds = (d && Array.isArray(d.headings) ? d.headings : []).slice(0, 24);
      const coarseBlocks = [];
      const hasTopHeading = hds.some((hd) => hd && Number(hd.line) > 0 && Number(hd.line) <= 2);
      if (!hasTopHeading && ((d && d.title) || f.name)) coarseBlocks.push([0, 1, 1, String((d && d.title) || f.name)]);
      for (let hi = 0; hi < hds.length; hi++) {
        const hd = hds[hi];
        if (!hd || !hd.text) continue;
        const rawLn = Number(hd.line);
        const ln = rawLn > 0
          ? clamp(Math.round(rawLn), 1, realLines)
          : clamp(Math.round(1 + ((hi + 1) / (hds.length + 1)) * Math.max(1, realLines - 1)), 1, realLines);
        coarseBlocks.push([clamp((Number(hd.level) || 2) - 1, 0, 2), ln, ln, String(hd.text)]);
      }
      if (coarseBlocks.length) desc.doc = coarseBlocks;
      const dl = VZ.buildDisplayList(desc, null);
      dl.totalLines = realLines;
      if (dl.meta) dl.meta.totalLines = realLines;
      return dl;
    }

    function paintOneDocThumb(cv, force) {
      if (!cv || !VZ || !VZ.renderFitStrip) return;
      const p = cv.getAttribute("data-doc-path");
      if (!p) return;
      const raw = contentLoader ? contentLoader.getCached(p) : null;
      const stamp = `${isDark() ? 1 : 0}:${raw !== null ? 1 : 0}`;
      if (!force && cv._paintedStamp === stamp) return;
      cv._paintedStamp = stamp;
      const cw = Number(cv.getAttribute("data-cw")) || 110, ch = Number(cv.getAttribute("data-ch")) || 150;
      const f = filesByPath.get(p) || { i: -1, path: p, name: p.split("/").pop(), family: "markdown", role: "doc", loc: 0, physicalLoc: 0 }, d = docsByPath.get(p);
      const symCnt = d && d.headings ? d.headings.length : 0;
      if (raw != null) {
        const text = trimTrailingNl(raw);
        const desc = Object.assign(makeDocDesc(f), { loc: Math.max(1, displayLines(f) || displayLines(d)) });
        const dl = vizRegistry ? vizRegistry.getDisplayList(desc, text) : VZ.buildDisplayList(desc, text);
        VZ.renderFitStrip(cv, dl, getPal(), activeLodPolicy, { width: cw, height: ch, accentColor: fileAccent(f), registry: vizRegistry, ftTag: "MD", symCount: symCnt });
      } else {
        const dl = buildFallbackDocDisplayList(f, d);
        VZ.renderFitStrip(cv, dl, getPal(), activeLodPolicy, { width: cw, height: ch, accentColor: fileAccent(f), registry: null, ftTag: "MD", symCount: symCnt });
      }
    }

    function observeOrPaintDocThumbs(forceRepaint) {
      if (!docsStripEl || !VZ || !VZ.renderFitStrip) return;
      const canvases = Array.from(docsStripEl.querySelectorAll("canvas.doc-thumb-canvas"));
      if (typeof IntersectionObserver !== "function") {
        canvases.forEach((cv) => paintOneDocThumb(cv, !!forceRepaint));
        return;
      }
      if (docThumbObserver) { docThumbObserver.disconnect(); docThumbObserver = null; }
      const toObserve = [];
      for (const cv of canvases) {
        const wasPainted = Boolean(cv._paintedStamp);
        if (forceRepaint) cv._paintedStamp = null;
        if (forceRepaint && wasPainted) paintOneDocThumb(cv, true);
        else toObserve.push(cv);
      }
      if (!toObserve.length) return;
      docThumbObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            paintOneDocThumb(entry.target, !!forceRepaint);
            if (docThumbObserver) docThumbObserver.unobserve(entry.target);
          }
        }
      }, { rootMargin: "160px 0px" });
      toObserve.forEach((cv) => docThumbObserver.observe(cv));
    }
    cleanups.push(() => { if (docThumbObserver) { docThumbObserver.disconnect(); docThumbObserver = null; } });
    cleanups.push(() => { if (readmeTocObserver) { readmeTocObserver.disconnect(); readmeTocObserver = null; } });

    function renderCollectionsHtml(cols) {
      if (!cols || typeof cols !== "object") return "";
      const cards = [];
      const ss = cols.softschema;
      if (ss && Number(ss.count) > 0) {
        const contracts = Array.isArray(ss.contracts) ? ss.contracts : [];
        const listHtml = contracts.slice(0, 8).map((c) => {
          const cFiles = Array.isArray(c.files) ? c.files : [];
          const pills = cFiles.slice(0, 6).map((fp) => `<button type="button" class="file-link" data-preview-path="${esc(fp)}" data-open-path="${esc(fp)}" title="${esc(fp)}">${esc(String(fp).split("/").pop() || fp)}</button>`).join("")
            + (cFiles.length > 6 ? `<span style="font-size:11px;color:var(--text-muted);align-self:center">+${cFiles.length - 6} more</span>` : "");
          return `<li class="domain-list-item" style="flex-direction:column;gap:5px"><div style="display:flex;justify-content:space-between;gap:8px;width:100%"><strong style="color:var(--text)">${esc(c.id || "contract")}</strong><span>${fmtNum(c.count)} doc${pl(c.count)}</span></div>${pills ? `<div class="domain-chip-row">${pills}</div>` : ""}</li>`;
        }).join("");
        cards.push(`<article class="domain-card is-softschema"><div class="domain-card-head"><div><div class="domain-card-kicker">SoftSchema Collections</div><h3 class="domain-card-title">${fmtNum(ss.count)} Structured Document${pl(ss.count)}</h3></div><span class="prov-tag is-measured"><span class="prov-dot"></span>${fmtNum(contracts.length)} contract${pl(contracts.length)}</span></div><ul class="domain-list">${listHtml}</ul></article>`);
      }
      const lean = cols.lean;
      if (lean && Number(lean.files) > 0) {
        const sorries = Number(lean.sorries) || 0;
        cards.push(`<article class="domain-card is-lean"><div class="domain-card-head"><div><div class="domain-card-kicker">Lean 4 Proof Telemetry</div><h3 class="domain-card-title">Formal Verification</h3></div><span class="sem-chip ${sorries > 0 ? "tone-warn" : "tone-ok"}">${sorries > 0 ? `${fmtNum(sorries)} sorr${sorries === 1 ? "y" : "ies"}` : "0 sorries"}</span></div><div class="domain-card-stats"><div class="domain-stat"><span class="domain-stat-val is-lean">${fmtNum(lean.files)}</span><span class="domain-stat-lbl">.lean Files</span></div><div class="domain-stat"><span class="domain-stat-val">${fmtNum(lean.loc)}</span><span class="domain-stat-lbl">LOC</span></div><div class="domain-stat"><span class="domain-stat-val">${fmtNum(lean.declarations)}</span><span class="domain-stat-lbl">Declarations</span></div><div class="domain-stat"><span class="domain-stat-val ${sorries > 0 ? "is-warn" : "is-ok"}">${fmtNum(sorries)}</span><span class="domain-stat-lbl">Sorries</span></div><div class="domain-stat"><span class="domain-stat-val">${fmtNum(lean.axioms)}</span><span class="domain-stat-lbl">Axioms</span></div></div></article>`);
      }
      const ag = cols.agents;
      if (ag && Number(ag.files) > 0) {
        const dirs = Array.isArray(ag.dirs) ? ag.dirs : [];
        const rowsHtml = dirs.map((d) => `<li class="domain-list-item"><code>${esc(d.name)}/</code><span>${fmtNum(d.files)} file${pl(d.files)} &middot; <span style="color:var(--mb-size-ink)">${fmtBytes(d.bytes)}</span></span></li>`).join("");
        cards.push(`<article class="domain-card"><div class="domain-card-head"><div><div class="domain-card-kicker">Agent &amp; Workflow Tooling</div><h3 class="domain-card-title">${fmtNum(ag.files)} Tooling File${pl(ag.files)}</h3></div><span style="font-size:12px;color:var(--mb-size-ink);font-weight:600">${fmtBytes(ag.bytes)}</span></div><p class="domain-card-sub">Detected assistant, skill, and issue-tracking directories.</p><ul class="domain-list">${rowsHtml}</ul></article>`);
      }
      if (!cards.length) return "";
      return `<div class="domain-collections" id="domain-collections">${cards.join("")}</div>`;
    }

    if (docsBandEl) {
      const footerOk = docsCatalog.filter((d) => d.hasGuidelinesFooter).length;
      const staleCount = docsCatalog.reduce((a, d) => a + ((d.staleFindings && d.staleFindings.length) || 0), 0);
      const rankedDocs = docsCatalog.map((d) => ({ d, prom: (Number(d.inLinks) || 0) * 40 + displayLines(d) })).sort((a, b) => b.prom - a.prom || String(a.d.path).localeCompare(String(b.d.path)));
      const minP = rankedDocs.length ? rankedDocs[rankedDocs.length - 1].prom : 0, maxP = rankedDocs.length ? rankedDocs[0].prom : 1;
      const renderDocCardsHtml = () => {
        if (!rankedDocs.length) return '<span style="font-size:12px;color:var(--text-muted)">No Markdown documentation cataloged.</span>';
        const slice = docsExpanded ? rankedDocs : rankedDocs.slice(0, DOC_THUMB_INITIAL_CAP);
        const cardsHtml = slice.map(({ d, prom }) => {
          const s = Math.sqrt(clamp(maxP > minP ? (prom - minP) / (maxP - minP) : 0.5, 0, 1)), cw = Math.round(96 + s * 52), ch = Math.round(132 + s * 72);
          const dStale = (d.staleFindings && d.staleFindings.length) || 0, isStale = dStale > 0;
          const driftHtml = isStale ? ` <span class="doc-drift-badge" title="${esc(`${dStale} stale claim${pl(dStale)}`)}">&middot; ${dStale} drift</span>` : "";
          return `<button type="button" class="doc-thumb-card${isStale ? " is-stale" : ""}" data-preview-path="${esc(d.path)}" data-open-path="${esc(d.path)}"><canvas class="doc-thumb-canvas" data-doc-path="${esc(d.path)}" data-cw="${cw}" data-ch="${ch}" width="${cw}" height="${ch}" style="width:${cw}px;height:${ch}px"></canvas><span class="doc-thumb-meta" style="max-width:${Math.max(cw, 118)}px"><strong>${esc(d.title || d.path.split("/").pop())}</strong><span>${fmtNum(displayLines(d))}L &middot; ${fmtNum(d.inLinks || 0)} in${driftHtml}</span></span></button>`;
        }).join("");
        const moreBtn = !docsExpanded && rankedDocs.length > DOC_THUMB_INITIAL_CAP
          ? `<button type="button" class="docs-show-all-btn" id="docs-show-all-btn">Show all ${fmtNum(rankedDocs.length)} documents</button>`
          : "";
        return cardsHtml + moreBtn;
      };

      const readme = dossier.readme && typeof dossier.readme === "object" && dossier.readme.path ? dossier.readme : null;
      const readmeHeadings = readme && Array.isArray(readme.headings)
        ? readme.headings.filter((h) => h && h.text && (Number(h.level) || 1) <= 3)
        : [];
      const readmeTocHtml = readmeHeadings.length
        ? `<aside class="readme-toc-rail" id="readme-toc-rail" aria-label="README table of contents"><div class="readme-toc-title">On This Page</div><ol class="readme-toc-list">${readmeHeadings.map((h, idx) => {
            const lv = clamp(Math.round(Number(h.level) || 1), 1, 3);
            const ln = Math.max(1, Math.round(Number(h.line) || (idx + 1)));
            const hid = `readme-h-${ln}`;
            return `<li class="readme-toc-item level-${lv}"><a class="readme-toc-link${idx === 0 ? " is-active" : ""}" href="#${hid}" data-readme-target="${hid}" data-level="${lv}" title="${esc(h.text)}">${esc(h.text)}</a></li>`;
          }).join("")}</ol></aside>`
        : "";
      const readmePanelHtml = readme
        ? `<div class="readme-panel${state.readmeExpanded ? "" : " is-collapsed"}" id="readme-panel"><div class="readme-panel-head"><button type="button" class="readme-toggle" id="readme-toggle-btn" aria-expanded="${state.readmeExpanded}" aria-controls="readme-layout"><span class="readme-chevron" aria-hidden="true">▸</span><span>${esc(readme.name || readme.path)}</span></button><span class="readme-meta"><span>${fmtNum(readme.wordCount || 0)} word${pl(readme.wordCount || 0)}</span><span>&middot;</span><span>${fmtNum(readme.physicalLoc || 0)} line${pl(readme.physicalLoc || 0)}</span></span><div class="readme-actions"><button type="button" class="readme-action-btn" id="readme-open-reader-btn" data-open-path="${esc(readme.path)}">Open in Reader</button><button type="button" class="readme-action-btn" id="readme-print-btn">Print</button></div></div><div class="readme-layout" id="readme-layout"${state.readmeExpanded ? "" : " hidden"}><article class="readme-body" id="readme-body"><div style="font-family:var(--font-sans);font-size:12.5px;color:var(--text-muted)">Loading ${esc(readme.name || readme.path)}…</div></article>${readmeTocHtml}</div></div>`
        : "";
      const collectionsHtml = renderCollectionsHtml(dossier.collections);

      const docsPanelHtml = renderViewPanelHtml(
        "docs_readme",
        `${readmePanelHtml}<div class="docs-contact-head"><h3>Folded-Paper Documentation Contact Strip (${docsCatalog.length})</h3><div class="band-controls"><span class="prov-tag is-measured"><span class="prov-dot"></span>${footerOk}/${docsCatalog.length} guidelines footer</span><span class="sem-chip ${staleCount > 0 ? "tone-warn" : "tone-ok"}">${staleCount > 0 ? `${staleCount} stale finding${pl(staleCount)}` : "0 stale findings"}</span></div></div><div class="docs-contact-strip" id="docs-contact-strip">${renderDocCardsHtml()}</div>${collectionsHtml}`,
        { padded: true }
      );
      docsBandEl.innerHTML = `<div class="band-header-compact"><span class="band-kicker" id="h-docs">07 · Documentation</span><span class="band-title-inline">Authoritative README, Living Docs &amp; Domain Collections</span><div class="band-header-meta"><span class="prov-tag is-measured"><span class="prov-dot"></span>${docsCatalog.length} doc${pl(docsCatalog.length)}</span><span class="sem-chip ${staleCount > 0 ? "tone-warn" : "tone-ok"}">${staleCount > 0 ? `${staleCount} stale` : "0 stale"}</span></div></div><div class="band-views">${docsPanelHtml}</div>`;

      docsStripEl = $("docs-contact-strip");
      const readmePanelEl = $("readme-panel"), readmeToggleBtn = $("readme-toggle-btn");
      const readmeLayoutEl = $("readme-layout"), readmeBodyEl = $("readme-body"), readmeTocEl = $("readme-toc-rail");

      const setActiveReadmeToc = (hid) => {
        if (!readmeTocEl || typeof readmeTocEl.querySelectorAll !== "function") return;
        readmeTocEl.querySelectorAll(".readme-toc-link").forEach((a) => {
          a.classList.toggle("is-active", a.getAttribute("data-readme-target") === hid);
        });
      };

      const paintReadmeText = (txt) => {
        if (!readmeBodyEl || disposed) return;
        readmeRendered = true;
        if (txt == null) {
          readmeBodyEl.innerHTML = `<p style="font-family:var(--font-sans);font-size:13px;color:var(--text-muted)">Content not embedded for ${esc(readme.path)}. Use <strong>Open in Reader</strong> to inspect.</p>`;
          return;
        }
        readmeBodyEl.innerHTML = renderMarkdownHtml(txt, { headingIdPrefix: "readme-h-", hideLineTags: true, unwrap: true });
        if (typeof IntersectionObserver === "function" && readmeTocEl && typeof readmeBodyEl.querySelectorAll === "function") {
          if (readmeTocObserver) { readmeTocObserver.disconnect(); readmeTocObserver = null; }
          const hNodes = Array.from(readmeBodyEl.querySelectorAll("h1[id], h2[id], h3[id]"));
          if (hNodes.length) {
            readmeTocObserver = new IntersectionObserver((entries) => {
              for (const en of entries) {
                if (en.isIntersecting && en.target && en.target.id) {
                  setActiveReadmeToc(en.target.id);
                  break;
                }
              }
            }, { rootMargin: "-14% 0px -74% 0px", threshold: [0, 0.5] });
            hNodes.forEach((n) => readmeTocObserver.observe(n));
          }
        }
      };

      if (readme && readmeBodyEl) {
        renderReadmeBodyIfReady = () => {
          if (readmeRendered || !contentLoader) return;
          const cached = contentLoader.getCached(readme.path);
          if (cached != null) paintReadmeText(cached);
        };
        const cachedNow = contentLoader ? contentLoader.getCached(readme.path) : null;
        if (cachedNow != null) {
          paintReadmeText(cachedNow);
        } else if (contentLoader && typeof contentLoader.getText === "function") {
          contentLoader.getText(readme.path).then((txt) => {
            if (!disposed && !readmeRendered) paintReadmeText(txt);
          });
        }
      }

      addListener(docsBandEl, "click", (ev) => {
        if (!ev.target || typeof ev.target.closest !== "function") return;
        if (handlePanelChromeClick(ev)) return;
        if (ev.target.closest("#docs-show-all-btn")) {
          docsExpanded = true;
          if (docsStripEl) {
            docsStripEl.innerHTML = renderDocCardsHtml();
            observeOrPaintDocThumbs(false);
          }
          return;
        }
        if (ev.target.closest("#readme-toggle-btn")) {
          state.readmeExpanded = !state.readmeExpanded;
          if (readmePanelEl) readmePanelEl.classList.toggle("is-collapsed", !state.readmeExpanded);
          if (readmeToggleBtn) readmeToggleBtn.setAttribute("aria-expanded", String(state.readmeExpanded));
          if (readmeLayoutEl) readmeLayoutEl.hidden = !state.readmeExpanded;
          return;
        }
        if (ev.target.closest("#readme-print-btn")) {
          if (typeof window !== "undefined" && typeof window.print === "function") window.print();
          return;
        }
        const tocLink = ev.target.closest("a[data-readme-target]");
        if (tocLink) {
          ev.preventDefault();
          const hid = tocLink.getAttribute("data-readme-target");
          if (hid) {
            setActiveReadmeToc(hid);
            const tgt = $(hid) || (readmeBodyEl && typeof readmeBodyEl.querySelector === "function" && readmeBodyEl.querySelector(`#${hid}`));
            if (tgt && typeof tgt.scrollIntoView === "function") tgt.scrollIntoView({ behavior: "smooth", block: "start" });
          }
          return;
        }
        const mdLink = ev.target.closest("#readme-body a[data-md-link]");
        if (mdLink && readme) {
          ev.preventDefault();
          const resolved = resolveRelativeMdPath(readme.path, mdLink.getAttribute("data-md-link"));
          if (resolved) openReader(resolved, 1);
        }
      });
    }

    // ── Band 8: Supply Chain & Third-Party Dependencies (opt-in via externalDeps) ─
    const pageEl = $("dossier-page"), footerEl = $("dossier-footer");
    let supplyChainEl = $(SUPPLY_CHAIN_BAND.id);
    let createdSupplyChainBand = false;
    let depsHandle = null;
    let refreshingSupplyChainAdvisories = false;

    const renderSupplyChainMetaHtml = (extPayload) => {
      const m = (extPayload && extPayload.metrics) || {};
      const extCount = Number(m.externalNodes) || 0;
      const cveCount = Number(m.cveSummary && m.cveSummary.uniqueAdvisories) || 0;
      const coolCount = Number(m.coolOffViolationsCount) || 0;
      const coolDays = Number(m.coolOffWindowDays) > 0 ? Number(m.coolOffWindowDays) : 14;
      const chips = [
        `<span class="prov-tag is-measured"><span class="prov-dot"></span>${fmtNum(extCount)} external pkg${pl(extCount)}</span>`,
        `<span class="sem-chip ${cveCount > 0 ? "tone-danger" : "tone-ok"}">${cveCount > 0 ? `${fmtNum(cveCount)} CVE${pl(cveCount)}` : "0 CVEs"}</span>`,
      ];
      if (coolCount > 0) {
        chips.push(`<span class="sem-chip tone-warn">${fmtNum(coolCount)} &lt;${fmtNum(coolDays)}d cool-off</span>`);
      }
      return chips.join("");
    };

    const disposeDepsHandle = () => {
      if (depsHandle) {
        const h = depsHandle;
        depsHandle = null;
        if (typeof h.dispose === "function") {
          try { h.dispose(); } catch (_err) { /* ignore teardown error */ }
        }
      }
    };
    getMountedDepsHandle = () => depsHandle;

    ensureDepsWorkbenchMounted = (repaintIfMounted) => {
      if (!hasDeps || disposed) return depsHandle;
      if (depsHandle) {
        if (repaintIfMounted && typeof depsHandle.repaint === "function") depsHandle.repaint();
        return depsHandle;
      }
      const mountEl = $("supply-chain-deps-mount");
      if (!mountEl) return null;
      if (!DepsAppMod || typeof DepsAppMod.mountDepsWorkbench !== "function") {
        mountEl.innerHTML = `<div class="activity-empty">Dependency workbench runtime not loaded.</div>`;
        return null;
      }
      depsHandle = DepsAppMod.mountDepsWorkbench(mountEl, dossier.externalDeps, {
        embedded: true,
        standalone: false,
        liveApi: depsLiveApiBase,
        themeCtrl,
        doc: document,
        win: hostWin,
        VizCanvas: VC,
        PlateRegistry: PR,
        TooltipDock: TD,
        AtlasShell: Shell,
        DepsPlates: DepsPlatesMod || undefined,
        fetchFn: typeof o.fetchFn === "function" ? o.fetchFn : undefined,
      });
      return depsHandle;
    };

    if (hasDeps) {
      if (!supplyChainEl && typeof document.createElement === "function") {
        const sec = document.createElement("section");
        sec.id = SUPPLY_CHAIN_BAND.id;
        sec.className = "dossier-band band-supply-chain";
        sec.setAttribute("aria-labelledby", "h-supply-chain");
        if (docsBandEl && docsBandEl.parentNode && typeof docsBandEl.parentNode.insertBefore === "function") {
          docsBandEl.parentNode.insertBefore(sec, docsBandEl.nextSibling || null);
        } else if (docsBandEl && typeof docsBandEl.after === "function") {
          docsBandEl.after(sec);
        } else if (pageEl && typeof pageEl.appendChild === "function") {
          pageEl.appendChild(sec);
        }
        supplyChainEl = sec;
        createdSupplyChainBand = true;
      }
      if (supplyChainEl) {
        supplyChainEl.hidden = false;
        const extCycles =
          dossier.externalDeps &&
          dossier.externalDeps.metrics &&
          Array.isArray(dossier.externalDeps.metrics.cycles)
            ? dossier.externalDeps.metrics.cycles
            : [];
        const panelActionParts = [];
        if (extCycles.length > 0) {
          panelActionParts.push(
            `<button type="button" class="btn" id="supply-chain-cycles-btn">Cycles (${fmtNum(extCycles.length)})</button>`
          );
        }
        if (depsLiveApiBase) {
          panelActionParts.push(
            `<button type="button" class="btn" id="supply-chain-refresh-btn">Refresh Advisories</button>`
          );
        }
        const supplyPanelHtml = renderViewPanelHtml(
          SUPPLY_CHAIN_VIEW.id,
          `<div class="deps-embedded-host" id="supply-chain-deps-mount"></div>`,
          { padded: true, extraClass: "atlas-view-card", actionsHtml: panelActionParts.join("") }
        );
        supplyChainEl.innerHTML = `<div class="band-header-compact band-head"><div class="band-header-title-group"><span class="band-kicker band-num">08</span><h2 id="h-supply-chain">Supply Chain &amp; Third-Party Dependencies</h2><span class="band-compact-meta">Transitive Flow Graph &amp; Release-Age Lens</span></div><div class="band-header-meta" id="supply-chain-meta">${renderSupplyChainMetaHtml(dossier.externalDeps)}</div></div><div class="band-views">${supplyPanelHtml}</div>`;

        addListener(supplyChainEl, "click", (ev) => {
          if (!ev.target || typeof ev.target.closest !== "function") return;
          if (handlePanelChromeClick(ev)) return;
          if (ev.target.closest("#supply-chain-cycles-btn")) {
            const h = ensureDepsWorkbenchMounted(false);
            if (h && typeof h.openCycles === "function") h.openCycles();
            return;
          }
          const refreshBtn = ev.target.closest("#supply-chain-refresh-btn");
          if (refreshBtn && depsLiveApiBase && !refreshingSupplyChainAdvisories) {
            const fetchImpl =
              typeof o.fetchFn === "function"
                ? o.fetchFn
                : hostWin && typeof hostWin.fetch === "function"
                  ? hostWin.fetch.bind(hostWin)
                  : typeof fetch === "function"
                    ? fetch
                    : null;
            if (!fetchImpl) return;
            refreshingSupplyChainAdvisories = true;
            refreshBtn.disabled = true;
            refreshBtn.textContent = "Refreshing CVEs…";
            Promise.resolve(
              fetchImpl(`${depsLiveApiBase.replace(/\/+$/, "")}/deps/refresh-advisories`, {
                method: "POST",
                credentials: "same-origin",
                headers: { Accept: "application/json" },
              })
            )
              .then((resp) => {
                if (!resp) throw new Error("No response from server");
                if (!resp.ok) {
                  return Promise.resolve(resp.json ? resp.json() : null)
                    .catch(() => null)
                    .then((body) => {
                      const msg =
                        (body && typeof body.error === "string" && body.error) ||
                        `HTTP ${resp.status}`;
                      throw new Error(msg);
                    });
                }
                return resp.json();
              })
              .then((nextPayload) => {
                if (disposed || !nextPayload || typeof nextPayload !== "object") return;
                dossier.externalDeps = nextPayload;
                searchIndex = buildSearchIndex(dossier, { depsApp: DepsAppMod });
                const metaEl = $("supply-chain-meta");
                if (metaEl) metaEl.innerHTML = renderSupplyChainMetaHtml(nextPayload);
                renderAtlasSidebar();
                const h = ensureDepsWorkbenchMounted(false);
                if (h && typeof h.updatePayload === "function") h.updatePayload(nextPayload);
              })
              .catch((err) => {
                if (disposed) return;
                const metaEl = $("supply-chain-meta");
                if (metaEl) {
                  const errMsg = err && err.message ? String(err.message) : "Advisory refresh failed";
                  metaEl.innerHTML = `${renderSupplyChainMetaHtml(dossier.externalDeps)}<span class="sem-chip tone-warn">${esc(errMsg)}</span>`;
                }
              })
              .finally(() => {
                refreshingSupplyChainAdvisories = false;
                if (!disposed) {
                  refreshBtn.disabled = false;
                  refreshBtn.textContent = "Refresh Advisories";
                }
              });
          }
        });

        if (isViewOpen(SUPPLY_CHAIN_VIEW.id)) {
          ensureDepsWorkbenchMounted(false);
        }
      }

      jumpToExternalDep = (item) => {
        if (!item) return;
        if (!isViewOpen(SUPPLY_CHAIN_VIEW.id)) setViewOpen(SUPPLY_CHAIN_VIEW.id, true);
        setActiveSidebarView(SUPPLY_CHAIN_VIEW.id);
        setActiveNavBand(SUPPLY_CHAIN_BAND.id);
        const bandEl = $(SUPPLY_CHAIN_BAND.id);
        if (bandEl && typeof bandEl.scrollIntoView === "function") {
          bandEl.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        const h = ensureDepsWorkbenchMounted(false);
        const targetPurl =
          (typeof item.purl === "string" && item.purl) ||
          (Array.isArray(item.affectedPurls) && item.affectedPurls[0]) ||
          null;
        if (targetPurl && h && typeof h.selectPackage === "function") {
          h.selectPackage(targetPurl);
        }
      };

      cleanups.push(() => {
        disposeDepsHandle();
        if (
          createdSupplyChainBand &&
          supplyChainEl &&
          supplyChainEl.parentNode &&
          typeof supplyChainEl.parentNode.removeChild === "function"
        ) {
          try { supplyChainEl.parentNode.removeChild(supplyChainEl); } catch (_err) { /* ignore */ }
        }
      });
    } else if (supplyChainEl) {
      supplyChainEl.hidden = true;
      supplyChainEl.innerHTML = "";
    }

    // ── Unified Hover-First DOM Preview Delegator & Click-to-Read ───────────
    let activeDomTrigger = null, lastDomTarget = null, lastDomPtr = { x: 0, y: 0 };

    function computeNoteYFor(el) {
      const terrainCanvas = $("canvas-complexity_terrain");
      const noteEl = el && (el.classList && el.classList.contains("margin-note") ? el : (el.closest && el.closest(".margin-note")));
      if (!noteEl || !terrainCanvas || typeof terrainCanvas.getBoundingClientRect !== "function" || typeof noteEl.getBoundingClientRect !== "function") return null;
      const tRect = terrainCanvas.getBoundingClientRect(), nRect = noteEl.getBoundingClientRect();
      const th = tRect.height || terrainCanvas.clientHeight || 540;
      return Math.max(20, Math.min(Math.max(20, th - 20), (nRect.top + nRect.height * 0.5) - tRect.top));
    }

    function bindDomHoverPreview() {
      if (!pageEl) return;
      function activateDomTrigger(trig, ptr) {
        activeDomTrigger = trig;
        const stage = (trig.closest && trig.closest("#docs-contact-strip")) || (trig.closest && trig.closest(".dossier-band")) || pageEl;
        const plateId = stage.id || "dossier-dom", prefSide = trig.closest && trig.closest(".marginalia-col") ? "left" : null;
        const pPath = trig.getAttribute("data-preview-path");
        if (pPath) {
          const f = filesByPath.get(pPath), aid = trig.getAttribute("data-ann-id") || (trig.closest && trig.closest(".margin-note") && trig.closest(".margin-note").getAttribute("data-ann-id"));
          if (aid) {
            const nextNoteY = computeNoteYFor(trig);
            if (state.hoveredAnnotationId !== aid || state.hoveredNoteY !== nextNoteY) {
              state.hoveredAnnotationId = aid; state.hoveredNoteY = nextNoteY;
              highlightMarginNote(aid, false); paintBandViews("band-complexity", "hover"); paintBandViews("band-architecture", "hover");
            }
          }
          if (f) { const ae = aid ? annById.get(aid) : null; showHover({ id: `dom:${pPath}`, type: "file", file: f, line: Math.max(1, Number(trig.getAttribute("data-preview-line")) || 1), note: trig.getAttribute("data-preview-note") || "", annotation: ae ? ae.ann : null, annIndex: ae ? ae.num : null }, stage, plateId, ptr, false, prefSide); }
          return;
        }
        if (trig.classList.contains("pkg-chip")) {
          const pid = trig.getAttribute("data-pkg-id"), pkg = pkgById.get(pid);
          if (pkg) { state.hoveredPackageId = pid; syncPkgChipStates(); paintBandViews("band-architecture", "hover"); const ep = (pkg.entrypoints || []).find((p) => filesByPath.has(p)); showHover({ id: `chip:${pid}`, type: "package", pkg, file: ep ? filesByPath.get(ep) : null }, stage, "band-architecture", ptr, false); }
          return;
        }
        if (trig.classList.contains("margin-note")) {
          const aid = trig.getAttribute("data-ann-id"), ae = annById.get(aid);
          if (ae) {
            state.hoveredAnnotationId = aid; state.hoveredNoteY = computeNoteYFor(trig);
            highlightMarginNote(aid, false); paintBandViews("band-complexity", "hover"); paintBandViews("band-architecture", "hover");
            showHover({ id: `note:${aid}`, type: "annotation", annotation: ae.ann, annIndex: ae.num, file: filesByPath.get(trig.getAttribute("data-primary-path") || "") || null, line: Math.max(1, Number(trig.getAttribute("data-primary-line")) || 1) }, stage, "band-complexity", ptr, false, "left");
          }
          return;
        }
        const sKey = trig.getAttribute("data-preview-summary"), sum = sKey && summaryPreviews.get(sKey);
        if (sum) showHover({ id: `sum:${sKey}`, tooltipSpec: sum.spec, file: sum.file || null }, stage, plateId, ptr, false);
      }
      addListener(pageEl, "mouseover", (ev) => {
        if (!ev.target || typeof ev.target.closest !== "function") return;
        lastDomTarget = ev.target;
        lastDomPtr = { x: ev.clientX, y: ev.clientY };
        const trig = ev.target.closest("[data-preview-path], [data-preview-summary], .pkg-chip, .margin-note");
        if (!trig || trig === activeDomTrigger) return;
        const ptr = { x: ev.clientX, y: ev.clientY };
        if (dockCtrl && dockCtrl.shouldFreeze(ptr, () => {
          if (lastDomTarget && typeof trig.contains === "function" && trig.contains(lastDomTarget)) {
            activateDomTrigger(trig, lastDomPtr);
          }
        })) return;
        activateDomTrigger(trig, ptr);
      });
      addListener(pageEl, "mouseout", (ev) => {
        const rel = ev.relatedTarget;
        if (!rel || (typeof pageEl.contains === "function" && !pageEl.contains(rel))) lastDomTarget = null;
        if (!activeDomTrigger) return;
        if (rel && typeof activeDomTrigger.contains === "function" && activeDomTrigger.contains(rel)) return;
        const prev = activeDomTrigger; activeDomTrigger = null;
        // Retain linked highlights while pointer crosses into the docked hover card
        if (rel && hoverPanel && typeof hoverPanel.contains === "function" && hoverPanel.contains(rel)) return;
        if (prev.classList.contains("pkg-chip") && !(rel && rel.closest && rel.closest(".pkg-chip"))) { state.hoveredPackageId = null; syncPkgChipStates(); paintBandViews("band-architecture", "hover"); }
        const prevNote = prev.closest && prev.closest(".margin-note");
        if (prevNote && !(rel && rel.closest && rel.closest(".margin-note") === prevNote)) { state.hoveredAnnotationId = null; state.hoveredNoteY = null; highlightMarginNote(null, false); paintBandViews("band-complexity", "hover"); paintBandViews("band-architecture", "hover"); }
        if (dockCtrl) dockCtrl.scheduleHide(180);
      });
      addListener(pageEl, "click", (ev) => {
        if (!ev.target || typeof ev.target.closest !== "function") return;
        const b = ev.target.closest("[data-open-path], [data-preview-path]");
        if (!b || b.classList.contains("pkg-chip")) return;
        const p = b.getAttribute("data-open-path") || b.getAttribute("data-preview-path");
        if (p) openReader(p, Math.max(1, Number(b.getAttribute("data-open-line") || b.getAttribute("data-preview-line")) || 1));
      });
    }
    bindDomHoverPreview();

    // ── Lightweight Band & View Scrollspy for Top Rail + Atlas Sidebar ──────
    if (typeof IntersectionObserver === "function") {
      const bandIds = activeBands.map((b) => b.id);
      const bandEls = bandIds.map((id) => $(id)).filter(Boolean);
      if (deckEl && bandEls.length) {
        const navObserver = new IntersectionObserver((entries) => {
          let best = null;
          for (const en of entries) {
            if (en.isIntersecting && (!best || en.intersectionRatio > best.intersectionRatio)) best = en;
          }
          if (best && best.target && best.target.id) setActiveNavBand(best.target.id);
        }, { rootMargin: "-18% 0px -65% 0px", threshold: [0, 0.25, 0.6] });
        bandEls.forEach((el) => navObserver.observe(el));
        cleanups.push(() => navObserver.disconnect());
      }
      const viewPanelEls = activeViews.map((v) => $(`view-panel-${v.id}`)).filter(Boolean);
      if (sidebarEl && viewPanelEls.length) {
        const viewObserver = new IntersectionObserver((entries) => {
          let best = null;
          for (const en of entries) {
            if (en.isIntersecting && (!best || en.intersectionRatio > best.intersectionRatio)) best = en;
          }
          const vid = best && best.target && best.target.getAttribute ? best.target.getAttribute("data-view-id") : null;
          if (vid) setActiveSidebarView(vid);
        }, { rootMargin: "-14% 0px -68% 0px", threshold: [0, 0.2, 0.6] });
        viewPanelEls.forEach((el) => viewObserver.observe(el));
        cleanups.push(() => viewObserver.disconnect());
      }
    }

    if (footerEl) {
      const prof = dossier.profile || {};
      footerEl.innerHTML = `<span>Profile: <strong>${esc(prof.name || prof.id || "generic")}</strong>${dossier.generatedAt ? ` · Generated ${esc(dossier.generatedAt)}` : ""}</span><span>Press <span class="kbd-hint">\\</span> for view directory · <span class="kbd-hint">⌘K</span> to search</span>`;
    }

    // Backwards-compatible helper: opens the target lens's explicit view panel
    function setBandLens(bandKey, lensId) {
      const vid = String(lensId || "");
      if (bandKey === "band2") state.band2Lens = vid;
      else if (bandKey === "band3") state.band3Lens = vid;
      else if (bandKey === "band4") state.band4Lens = vid;
      else if (bandKey === "band5") state.band5Lens = vid;
      else if (bandKey === "band6") state.band6Lens = vid;
      if (activeViewById.has(vid)) setViewOpen(vid, true);
    }

    // ── Background Content Warming + Global Repaint & Resize Lifecycle ──────
    if (contentLoader && typeof contentLoader.warmEmbedded === "function") {
      contentLoader.warmEmbedded().then((arch) => {
        if (disposed) return;
        if (arch && typeof arch === "object") {
          contentWarmEpoch += 1;
          if (isViewOpen("mnemonic_wall")) paintView("mnemonic_wall", "none");
          if (isViewOpen("docs_readme")) {
            observeOrPaintDocThumbs(true);
            renderReadmeBodyIfReady();
          }
        }
      });
    }

    function repaintAllCanvases(transition, optsRepaint) {
      const ro = optsRepaint || {};
      const attr = isDark() ? "data-col-d" : "data-col-l";
      const varAttr = isDark() ? "data-var-col-d" : "data-var-col-l";
      if (pageEl) {
        pageEl.querySelectorAll("[data-col-l]").forEach((el) => { el.style.background = el.getAttribute(attr); });
        pageEl.querySelectorAll("[data-var-col-l]").forEach((el) => {
          const val = el.getAttribute(varAttr);
          if (val && el.style && typeof el.style.setProperty === "function") el.style.setProperty("--item-color", val);
        });
      }
      for (const v of activeViews) {
        if (!isViewOpen(v.id)) continue;
        if (v.kind === "plate" || v.kind === "river" || v.kind === "dom+plate") {
          paintView(v.id, transition || "none");
        }
      }
      const dh = getMountedDepsHandle();
      if (!ro.initialMount && dh && typeof dh.repaint === "function" && isViewOpen(SUPPLY_CHAIN_VIEW.id)) {
        dh.repaint();
      }
      if (modalOpen) paintModal(transition || "none");
      if (!ro.skipDocThumbs && isViewOpen("docs_readme")) observeOrPaintDocThumbs(false);
      if (readerOpen && readerFile) {
        if (tileRibbon) tileRibbon.setTheme(getPal(), fileAccent(readerFile));
        if (state.readerRailMode === "fit" && !hasUnifiedTileRibbon()) paintReaderFitStrip();
      }
    }

    let resizeTimer = null;
    let lastPageW = pageEl ? (pageEl.clientWidth || 0) : 0;
    scheduleResizeRepaint = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resizeTimer = null;
        repaintAllCanvases("none", { skipDocThumbs: true });
        if (tileRibbon) tileRibbon.resize();
      }, 80);
    };
    cleanups.push(() => { if (resizeTimer != null) { clearTimeout(resizeTimer); resizeTimer = null; } });

    addListener(window, "resize", scheduleResizeRepaint);
    addListener(window, "scroll", () => {
      flushDeferredPlaybackViews(true);
      const pinned = !!(dockCtrl && dockCtrl.isPinned());
      if (!pinned && ((dockCtrl && dockCtrl.isVisible()) || state.hoveredPackageId || state.hoveredAnnotationId || state.hoveredFamilyId)) {
        snapHideHover();
      }
    }, { passive: true });

    if (typeof ResizeObserver === "function" && pageEl) {
      const ro = new ResizeObserver(() => {
        const curW = pageEl.clientWidth || 0;
        if (curW === lastPageW) return;
        lastPageW = curW;
        scheduleResizeRepaint();
      });
      ro.observe(pageEl);
      cleanups.push(() => ro.disconnect());
    }

    syncAllViewPanelsDom();
    repaintAllCanvases("none", { initialMount: true });

    function dispose() {
      if (disposed) return;
      disposed = true;
      for (let i = cleanups.length - 1; i >= 0; i--) {
        try { cleanups[i](); } catch (_err) { /* ignore cleanup error */ }
      }
      cleanups.length = 0;
      for (const comp of stageCompositors) {
        if (comp && typeof comp.destroy === "function") comp.destroy();
      }
      stageCompositors.length = 0;
      let localCodeMod = null;
      if (typeof require === "function") {
        try { localCodeMod = require("./dossier_plates_code.js"); } catch (_err) { localCodeMod = null; }
      }
      const codeMods = [o.dossierPlatesCode, DP, localCodeMod, global && global.VizzDossierPlatesCode, typeof window !== "undefined" ? window.VizzDossierPlatesCode : null];
      const releasedMods = new Set();
      for (const mod of codeMods) {
        if (mod && !releasedMods.has(mod) && typeof mod.releaseThumbSurface === "function") {
          releasedMods.add(mod);
          try { mod.releaseThumbSurface(); } catch (_err) { /* ignore */ }
        }
      }
      viewHosts.clear();
      mountedPlates.clear();
    }

    const getPlateStats = () => {
      const res = {};
      mountedPlates.forEach((entry, id) => {
        if (entry.renderer && typeof entry.renderer.getStats === "function") res[id] = entry.renderer.getStats();
      });
      return res;
    };

    return {
      state, openReader, closeReader, openCmdk, closeCmdk, repaintAllCanvases,
      setSelectedPackage, setFocusedBay, setReviewLens,
      setMeasure, setShowIgnored, setBand1Lens, setTreemapPath, setDetailsOpen, setHoveredFamily, setLocScope,
      setColorAxis, setTimePlayhead, setBandLens, setTerrainYAxis,
      setRiverMetric, setRiverMode, setShowRiverPrs, setRiverPrCap, setShowRiverShockwaves,
      setViewOpen, applyViewPreset, toggleSidebar, jumpToView,
      openPlateModal, closePlateModal, openCycleInspector, closeCycleInspector, setReaderRailMode, setLodDrawerOpen, setLodPreset,
      getPlateStats, getDepsHandle: () => depsHandle, dispose,
    };
  }

  const VizzDossierApp = {
    ATLAS_BANDS, ATLAS_VIEWS, SUPPLY_CHAIN_BAND, SUPPLY_CHAIN_VIEW,
    hasExternalDeps, getActiveBands, getActiveViews,
    esc, safeColor, safeHref, fmtBytes, fmtRelativeAge,
    buildSearchIndex, searchDossier, renderMarkdownHtml, renderSourceHtml, computeLiveSccSummary,
    extractCodeCycleSccs, findRepresentativeCycleLoop, mount,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierApp;
  if (typeof window !== "undefined") window.VizzDossierApp = VizzDossierApp;

  // CSP-safe browser auto-boot for live `vizz serve` HTML (JSON dossier-data element)
  if (
    typeof window !== "undefined" &&
    typeof document !== "undefined" &&
    typeof document.getElementById === "function" &&
    !(typeof module !== "undefined" && module.exports)
  ) {
    const autoMountLiveDossier = () => {
      if (window.__VIZZ_DOSSIER_MOUNTED__) return;
      const dataEl = document.getElementById("dossier-data");
      if (!dataEl || typeof dataEl.textContent !== "string") return;
      const raw = dataEl.textContent.trim();
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          window.__VIZZ_DOSSIER__ = parsed;
          window.__VIZZ_DOSSIER_MOUNTED__ = true;
          VizzDossierApp.mount(parsed);
        }
      } catch (_err) {
        // Ignore malformed data block
      }
    };
    if (document.readyState === "loading" && typeof document.addEventListener === "function") {
      document.addEventListener("DOMContentLoaded", autoMountLiveDossier, { once: true });
    } else {
      autoMountLiveDossier();
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
