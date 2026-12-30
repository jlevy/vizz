// PlateRegistry — Pluggable Visualization Plate Registry & Memoized 2-Stage Canvas2D Renderer.
//
// Zero-runtime-dependency ES2020 library separating graduated "core" plates from
// exploratory "experimental" plates and eliminating full-plate recomputation on hover:
//
//   Stage 0: computeLayout(data, state, dims)          -> memoized by layoutKey
//   Stage 1: paintBase(baseCtx, layout, pal)           -> memoized offscreen bitmap
//   Stage 2: paintOverlay(ctx, layout, hoverState, pal)-> fast per-hover overlay pass
//
// Exports cleanly as window.PlateRegistry in browsers and module.exports in Node
// without polluting globalThis.

(function () {
  "use strict";

  const VALID_MATURITIES = Object.freeze(["core", "experimental"]);
  const INVALIDATE_SCOPES = Object.freeze(["all", "base", "layout"]);
  const MATURITY_RANK = Object.assign(Object.create(null), {
    core: 0,
    experimental: 1,
  });
  const ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,63}$/;

  const _objectIds = new WeakMap();
  let _nextObjectId = 1;

  function getObjectId(obj) {
    let id = _objectIds.get(obj);
    if (id === undefined) {
      id = _nextObjectId++;
      _objectIds.set(obj, id);
    }
    return id;
  }

  function clampDpr(rawDpr) {
    const candidate =
      rawDpr != null && Number.isFinite(rawDpr)
        ? rawDpr
        : typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio)
          ? window.devicePixelRatio
          : 1;
    if (candidate < 1) return 1;
    if (candidate > 3) return 3;
    return candidate;
  }

  function asciiCompare(a, b) {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }

  function withSavedState(ctx, fn) {
    const hasSave =
      ctx != null && typeof ctx.save === "function" && typeof ctx.restore === "function";
    if (hasSave) ctx.save();
    try {
      return fn();
    } finally {
      if (hasSave) ctx.restore();
    }
  }

  function prepareOffscreenForBasePaint(ctx, physW, physH, dpr, resized) {
    const canClear = typeof ctx.clearRect === "function";
    if (typeof ctx.setTransform === "function") {
      if (canClear) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, physW, physH);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    } else if (typeof ctx.resetTransform === "function") {
      ctx.resetTransform();
      if (canClear) {
        ctx.clearRect(0, 0, physW, physH);
      }
      if (typeof ctx.scale === "function") {
        ctx.scale(dpr, dpr);
      }
    } else {
      if (resized && typeof ctx.scale === "function") {
        ctx.scale(dpr, dpr);
      }
      if (canClear) {
        ctx.clearRect(0, 0, physW / dpr, physH / dpr);
      }
    }
  }

  function releaseSurface(surface) {
    if (!surface) return;
    try {
      surface.width = 0;
      surface.height = 0;
    } catch (_err) {
      // Ignore read-only surface properties in mocks.
    }
  }

  // ── Deterministic Cache Key Builders ──────────────────────────────────────

  /**
   * Default deterministic layout cache key derived from `(data.id, data.revision, dims.w, dims.h,
   * state.layoutKey)` encoded as tagged JSON tuples to prevent delimiter collisions.
   * When `data` is an object without `.id`, falls back to a WeakMap object-identity token so
   * repeated hover frames on the same data object hit the cache while replacing `data` invalidates.
   */
  function defaultLayoutKey(data, state, dims) {
    let dataTag;
    if (data === null) {
      dataTag = ["null"];
    } else if (data === undefined) {
      dataTag = ["undef"];
    } else if (typeof data === "object") {
      if (data.id != null) {
        dataTag = [
          "id",
          String(data.id),
          data.revision != null ? String(data.revision) : null,
        ];
      } else {
        dataTag = ["ref", getObjectId(data)];
      }
    } else {
      dataTag = ["prim", typeof data, String(data)];
    }
    const w = dims && Number.isFinite(dims.w) ? dims.w : 0;
    const h = dims && Number.isFinite(dims.h) ? dims.h : 0;
    const stateKey =
      state && typeof state === "object" && state.layoutKey != null
        ? ["set", String(state.layoutKey)]
        : ["unset"];
    return JSON.stringify([dataTag, w, h, stateKey]);
  }

  function serializePalValue(val) {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const t = typeof val;
    if (t === "string" || t === "boolean") return val;
    if (t === "number") return Number.isFinite(val) ? val : String(val);
    if (Array.isArray(val)) {
      const arr = [];
      for (let i = 0; i < val.length; i++) {
        const item = val[i];
        const it = typeof item;
        if (item === null || item === undefined) {
          arr.push(null);
        } else if (it === "string" || it === "boolean") {
          arr.push(item);
        } else if (it === "number") {
          arr.push(Number.isFinite(item) ? item : String(item));
        }
      }
      return arr;
    }
    return undefined;
  }

  /**
   * Default deterministic palette cache key honoring explicit `palKey`/`key` overrides and
   * otherwise serializing all own enumerable primitive and flat primitive-array tokens in
   * sorted key order (covering all AtlasShell.readPalette() tokens while skipping functions
   * and nested objects).
   */
  function defaultPalKey(pal) {
    if (pal == null) return "";
    if (typeof pal === "string") return pal;
    if (typeof pal !== "object") return String(pal);
    if (pal.palKey != null) return String(pal.palKey);
    if (pal.key != null) return String(pal.key);
    const keys = Object.keys(pal).sort(asciiCompare);
    const pairs = [];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const serialized = serializePalValue(pal[k]);
      if (serialized !== undefined) {
        pairs.push([k, serialized]);
      }
    }
    return JSON.stringify(pairs);
  }

  // ── Built-In Default Plate Metadata Catalog (14 Atlas + 6 Mathlib4) ───────

  const DEFAULT_PLATE_DESCRIPTORS = Object.freeze(
    [
      // 14 Deep Code & Lean Atlas plates (universal across repo profiles)
      {
        id: "code_river",
        num: "01",
        order: 1,
        surface: "atlas",
        title: "Living CodeRiver — Repository Evolution & Composition Streamgraph",
        category: "temporal",
        maturity: "core",
        badge: "CodeRiver",
        description:
          "Multi-axis repository evolution ThemeRiver across categories, subsystems, languages, and parsed entities with velocity bars, click-to-solo, and live timeline scrubbing.",
        supportedProfiles: ["*"],
      },
      {
        id: "genome",
        num: "02",
        order: 2,
        surface: "atlas",
        title: "Genome & Chromosome Synteny Browser",
        category: "anatomy",
        maturity: "core",
        badge: "100% active files",
        description:
          "Subsystem chromosome tracks packing all active files with symbol-DNA barcodes, coupling ridges, and synteny arcs.",
        supportedProfiles: ["*"],
      },
      {
        id: "blueprint_wall",
        num: "03",
        order: 3,
        surface: "atlas",
        title: "Whole-Repo Object-Mnemonic Contact Sheet & Pinboard Wall",
        category: "mnemonics",
        maturity: "core",
        badge: "Retina mnemonics",
        description:
          "Distinct visual mnemonics for code outlines, Retina Markdown page thumbnails, and structured data schema ledgers.",
        supportedProfiles: ["*"],
      },
      {
        id: "boundary_blueprint",
        num: "04",
        order: 4,
        surface: "atlas",
        title: "Logical System-Boundary & Abstraction-Layer Blueprint",
        category: "architecture",
        maturity: "core",
        badge: "System zones",
        description:
          "Explicit architectural zones with interface port walls, internal cohesion metrics, and multi-granularity drill-down.",
        supportedProfiles: ["*"],
      },
      {
        id: "bowtie",
        num: "05",
        order: 5,
        surface: "atlas",
        title: "Bow-Tie / Onion Core-Periphery Gravity Well",
        category: "topology",
        maturity: "core",
        badge: "Tarjan SCC",
        description:
          "Topological decomposition into entry consumers, cyclic nucleus SCC, pure bedrock, and detached satellite halo.",
        supportedProfiles: ["*"],
      },
      {
        id: "tectonics",
        num: "06",
        order: 6,
        surface: "atlas",
        title: "Geological Tectonics & Stratigraphic Cross-Section",
        category: "topology",
        maturity: "experimental",
        badge: "Stratigraphy",
        description:
          "Sedimentary abstraction strata with micro-stratified symbol bricks, hub magma conduits, and seismic fault lines.",
        supportedProfiles: ["*"],
      },
      {
        id: "pcb",
        num: "07",
        order: 7,
        surface: "atlas",
        title: "PCB / VLSI Architectural Backplane & Bus Routing",
        category: "architecture",
        maturity: "experimental",
        badge: "Manhattan bus",
        description:
          "Subsystem IC packages packed with copper heat cells wired across an orthogonal multi-lane signal bus.",
        supportedProfiles: ["*"],
      },
      {
        id: "watershed",
        num: "08",
        order: 8,
        surface: "atlas",
        title: "Hydrological Watershed & Transitive Impact River Basin",
        category: "topology",
        maturity: "core",
        badge: "Transitive impact",
        description:
          "Strahler-ordered transitive reachability rivers proportional to downstream LOC mass and chokepoint dams.",
        supportedProfiles: ["*"],
      },
      {
        id: "small_multiples",
        num: "09",
        order: 9,
        surface: "atlas",
        title: "Tufte Small-Multiples Architectural X-Ray Atlas",
        category: "comparison",
        maturity: "core",
        badge: "Zero occlusion",
        description:
          "Uniform comparative subsystem X-Ray cards pairing symbol skylines, N×N coupling spark-matrices, and cross-filtering.",
        supportedProfiles: ["*"],
      },
      {
        id: "chronicle_strata",
        num: "10",
        order: 10,
        surface: "atlas",
        title: "Temporal Evolution Chronicle & Growth Streamgraph",
        category: "temporal",
        maturity: "core",
        badge: "Git timestamps",
        description:
          "Spatial evolution playback driven by real git birth/modification timestamps paired with an interactive growth ThemeRiver.",
        supportedProfiles: ["*"],
      },
      {
        id: "scatter_terrain",
        num: "11",
        order: 11,
        surface: "atlas",
        title: "Size × Coupling × Churn Terrain with Category Glyphs",
        category: "metrics",
        maturity: "core",
        badge: "4-axis terrain",
        description:
          "Logarithmic scatter landscape with 2D iso-density contours, insight quadrants, and distinct file-category glyphs.",
        supportedProfiles: ["*"],
      },
      {
        id: "spine_ribs",
        num: "12",
        order: 12,
        surface: "atlas",
        title: "Architectural Vertebral Spine & Category Ribs",
        category: "anatomy",
        maturity: "experimental",
        badge: "Power-law spine",
        description:
          "Central vertebral backbone of load-bearing hubs flanked by outward category ribs and dependency tendons.",
        supportedProfiles: ["*"],
      },
      {
        id: "hive_loom",
        num: "13",
        order: 13,
        surface: "atlas",
        title: "Radial 4-Axis Hive Plot & Cross-Boundary Loom",
        category: "topology",
        maturity: "experimental",
        badge: "Zero jitter",
        description:
          "Deterministic 4-axis radial hive plot weaving inter-zone loom ribbons by file size or topological depth.",
        supportedProfiles: ["*"],
      },
      {
        id: "itol_mandala",
        num: "14",
        order: 14,
        surface: "atlas",
        title: "iTOL Radial Tree-of-Code with 5 Concentric Trait Rings",
        category: "hierarchy",
        maturity: "experimental",
        badge: "5 trait rings",
        description:
          "Radial hierarchy tree wrapped in 5 synchronized quantitative rings with on-demand hollow-core dependency chords.",
        supportedProfiles: ["*"],
      },

      // 6 Mathlib4 specialized plates (scoped to lean4_mathlib profile)
      {
        id: "living_river",
        num: "M1",
        order: 15,
        surface: "mathlib4",
        title: "Living Code River & Layered PR/Entity Storyline",
        category: "temporal",
        maturity: "core",
        badge: "ThemeRiver",
        description:
          "Multi-year Mathlib4 ThemeRiver across Lean 4 declarations and merged PRs with velocity bars, milestones, and shockwaves.",
        supportedProfiles: ["lean4_mathlib"],
      },
      {
        id: "multi_granularity",
        num: "M2",
        order: 16,
        surface: "mathlib4",
        title: "Multi-Granularity Mathematical Universe",
        category: "architecture",
        maturity: "core",
        badge: "L0→L2 drill",
        description:
          "Interactive drill-down from mathematical areas to packages to individual .lean modules with bundled import arcs.",
        supportedProfiles: ["lean4_mathlib"],
      },
      {
        id: "axiomatic_backbone",
        num: "M3",
        order: 17,
        surface: "mathlib4",
        title: "Axiomatic & Typeclass Backbone",
        category: "topology",
        maturity: "core",
        badge: "DAG strata",
        description:
          "Depth river, chokepoint tower, and 18×18 lower-triangle coupling matrix tracing bedrock logic to frontier mathematics.",
        supportedProfiles: ["lean4_mathlib"],
      },
      {
        id: "domain_multiples",
        num: "M4",
        order: 18,
        surface: "mathlib4",
        title: "Mathematical Domain X-Ray Small Multiples",
        category: "comparison",
        maturity: "core",
        badge: "Mini rivers",
        description:
          "Side-by-side mathematical domain cards combining synchronized mini growth rivers, entity bars, and PR activity.",
        supportedProfiles: ["lean4_mathlib"],
      },
      {
        id: "pr_terrain",
        num: "M5",
        order: 19,
        surface: "mathlib4",
        title: "PR Pulse × Import Depth × Complexity Terrain",
        category: "metrics",
        maturity: "experimental",
        badge: "PR churn",
        description:
          "Mathlib packages mapped by topological import depth and PR merge churn, sized by LOC and scrubbed by timeline.",
        supportedProfiles: ["lean4_mathlib"],
      },
      {
        id: "phylo_mandala",
        num: "M6",
        order: 20,
        surface: "mathlib4",
        title: "Concentric Phylogenetic Wheel",
        category: "hierarchy",
        maturity: "experimental",
        badge: "Trait wheel",
        description:
          "Concentric radial hierarchy of continents, areas, and packages with 5 outer trait rings and dependency chords.",
        supportedProfiles: ["lean4_mathlib"],
      },
    ].map((d) =>
      Object.freeze({
        ...d,
        supportedProfiles: Object.freeze([...d.supportedProfiles]),
      })
    )
  );

  // ── Plate Definition Validation & Normalization ───────────────────────────

  function assertOptionalFunction(val, fieldName) {
    if (val !== undefined && val !== null && typeof val !== "function") {
      throw new TypeError(`Plate "${fieldName}" must be a function when provided.`);
    }
  }

  function assertOptionalString(val, fieldName) {
    if (val !== undefined && val !== null && typeof val !== "string") {
      throw new TypeError(`Plate "${fieldName}" must be a string when provided.`);
    }
  }

  function normalizePlateDef(def) {
    if (!def || typeof def !== "object" || Array.isArray(def)) {
      throw new TypeError("Plate definition must be a non-null object.");
    }

    if (typeof def.id !== "string") {
      throw new TypeError('Plate "id" must be a non-empty string.');
    }
    const id = def.id;
    if (!id || !ID_RE.test(id)) {
      throw new TypeError(
        `Invalid plate id "${def.id}": must match ${ID_RE.toString()} (1-64 chars, no whitespace).`
      );
    }

    if (typeof def.title !== "string" || !def.title.trim()) {
      throw new TypeError(`Plate "${id}": "title" must be a non-empty string.`);
    }
    const title = def.title.trim();

    if (typeof def.category !== "string" || !def.category.trim()) {
      throw new TypeError(`Plate "${id}": "category" must be a non-empty string.`);
    }
    const category = def.category.trim();

    if (
      typeof def.maturity !== "string" ||
      !Object.prototype.hasOwnProperty.call(MATURITY_RANK, def.maturity)
    ) {
      throw new TypeError(
        `Plate "${id}": "maturity" must be one of ${VALID_MATURITIES.join(" | ")}.`
      );
    }

    if (typeof def.computeLayout !== "function") {
      throw new TypeError(`Plate "${id}": "computeLayout" must be a function.`);
    }
    if (typeof def.paintBase !== "function") {
      throw new TypeError(`Plate "${id}": "paintBase" must be a function.`);
    }

    assertOptionalFunction(def.paintOverlay, "paintOverlay");
    assertOptionalFunction(def.hitTest, "hitTest");
    assertOptionalFunction(def.onClick, "onClick");
    assertOptionalFunction(def.layoutKey, "layoutKey");

    assertOptionalString(def.description, "description");
    assertOptionalString(def.badge, "badge");
    assertOptionalString(def.kicker, "kicker");
    assertOptionalString(def.num, "num");
    assertOptionalString(def.surface, "surface");

    let order = null;
    if (def.order !== undefined && def.order !== null) {
      if (typeof def.order !== "number" || !Number.isFinite(def.order)) {
        throw new TypeError(`Plate "${id}": "order" must be a finite number when provided.`);
      }
      order = def.order;
    }

    let supportedProfiles;
    if (def.supportedProfiles === undefined || def.supportedProfiles === null) {
      supportedProfiles = Object.freeze(["*"]);
    } else {
      if (!Array.isArray(def.supportedProfiles)) {
        throw new TypeError(
          `Plate "${id}": "supportedProfiles" must be an array of non-empty strings.`
        );
      }
      const seen = new Set();
      const cleaned = [];
      for (let i = 0; i < def.supportedProfiles.length; i++) {
        const entry = def.supportedProfiles[i];
        if (typeof entry !== "string" || !entry.trim()) {
          throw new TypeError(
            `Plate "${id}": every entry in "supportedProfiles" must be a non-empty string.`
          );
        }
        const trimmed = entry.trim();
        if (!seen.has(trimmed)) {
          seen.add(trimmed);
          cleaned.push(trimmed);
        }
      }
      supportedProfiles = Object.freeze(cleaned.length > 0 ? cleaned : ["*"]);
    }

    return Object.freeze({
      id,
      title,
      category,
      maturity: def.maturity,
      computeLayout: def.computeLayout,
      paintBase: def.paintBase,
      paintOverlay: def.paintOverlay || null,
      hitTest: def.hitTest || null,
      onClick: def.onClick || null,
      layoutKey: def.layoutKey || null,
      supportedProfiles,
      description: def.description != null ? def.description : "",
      badge: def.badge != null ? def.badge : "",
      kicker: def.kicker != null ? def.kicker : "",
      num: def.num != null ? def.num : "",
      surface: def.surface != null ? def.surface : "",
      order,
    });
  }

  function comparePlates(a, b) {
    const mr = MATURITY_RANK[a.maturity] - MATURITY_RANK[b.maturity];
    if (mr !== 0) return mr;
    const aHasOrd = a.order !== null;
    const bHasOrd = b.order !== null;
    if (aHasOrd && bHasOrd && a.order !== b.order) {
      return a.order - b.order;
    }
    if (aHasOrd !== bHasOrd) {
      return aHasOrd ? -1 : 1;
    }
    return asciiCompare(a.id, b.id);
  }

  function matchesFilterValue(actual, expected) {
    if (expected === undefined || expected === null || expected === "") return true;
    if (Array.isArray(expected)) {
      return expected.includes(actual);
    }
    return actual === expected;
  }

  /**
   * Match a plate's `supportedProfiles` against a single profile ID or array of profile IDs.
   * Empty string / null / undefined at top level means unfiltered; inside an array filter,
   * empty strings are ignored so `list({ profile: [""] })` matches no plates rather than all.
   */
  function matchesProfile(supportedProfiles, profile) {
    if (profile === undefined || profile === null || profile === "") return true;
    if (Array.isArray(profile)) {
      for (let i = 0; i < profile.length; i++) {
        const entry = profile[i];
        if (typeof entry !== "string" || entry === "") continue;
        if (supportedProfiles.includes("*") || supportedProfiles.includes(entry)) {
          return true;
        }
      }
      return false;
    }
    if (typeof profile !== "string") return false;
    return supportedProfiles.includes("*") || supportedProfiles.includes(profile);
  }

  function stubComputeLayout() {
    return {};
  }

  function stubPaintBase() {}

  function populateDefaultDescriptors(target, opts) {
    const o = opts && typeof opts === "object" ? opts : {};
    const impls =
      o.implementations && typeof o.implementations === "object" ? o.implementations : null;
    const replace = !!o.replace;
    const registered = [];
    for (let i = 0; i < DEFAULT_PLATE_DESCRIPTORS.length; i++) {
      const meta = DEFAULT_PLATE_DESCRIPTORS[i];
      const impl =
        impls && Object.prototype.hasOwnProperty.call(impls, meta.id) ? impls[meta.id] : null;
      const entry = target.register(
        {
          ...meta,
          supportedProfiles: [...meta.supportedProfiles],
          computeLayout:
            impl && impl.computeLayout !== undefined ? impl.computeLayout : stubComputeLayout,
          paintBase: impl && impl.paintBase !== undefined ? impl.paintBase : stubPaintBase,
          paintOverlay: impl && impl.paintOverlay !== undefined ? impl.paintOverlay : undefined,
          hitTest: impl && impl.hitTest !== undefined ? impl.hitTest : undefined,
          onClick: impl && impl.onClick !== undefined ? impl.onClick : undefined,
          layoutKey: impl && impl.layoutKey !== undefined ? impl.layoutKey : undefined,
        },
        { replace }
      );
      registered.push(entry);
    }
    return registered;
  }

  // ── Plate Registry ────────────────────────────────────────────────────────

  /**
   * Create an isolated plate plugin registry with strict descriptor validation,
   * duplicate guards, and deterministic filtering by maturity, category, and profile.
   */
  function createPlateRegistry() {
    const plates = new Map();

    function register(def, opts) {
      const normalized = normalizePlateDef(def);
      const replace = !!(opts && typeof opts === "object" && opts.replace === true);
      if (plates.has(normalized.id) && !replace) {
        throw new Error(
          `Plate "${normalized.id}" is already registered. Pass { replace: true } to overwrite.`
        );
      }
      plates.set(normalized.id, normalized);
      return normalized;
    }

    function get(id) {
      if (typeof id !== "string") return null;
      return plates.get(id) || null;
    }

    function has(id) {
      return typeof id === "string" && plates.has(id);
    }

    function unregister(id) {
      if (typeof id !== "string") return false;
      return plates.delete(id);
    }

    function clear() {
      plates.clear();
    }

    function count() {
      return plates.size;
    }

    function list(filter) {
      if (filter !== undefined && filter !== null && (typeof filter !== "object" || Array.isArray(filter))) {
        throw new TypeError("PlateRegistry.list(filter): filter must be an object when provided.");
      }
      const f = filter || {};
      const out = [];
      for (const desc of plates.values()) {
        if (!matchesFilterValue(desc.maturity, f.maturity)) continue;
        if (!matchesFilterValue(desc.category, f.category)) continue;
        if (!matchesFilterValue(desc.surface, f.surface)) continue;
        if (!matchesProfile(desc.supportedProfiles, f.profile)) continue;
        out.push(desc);
      }
      out.sort(comparePlates);
      return out;
    }

    function registerDefaultDescriptors(opts) {
      return populateDefaultDescriptors({ register }, opts);
    }

    return {
      register,
      get,
      has,
      unregister,
      clear,
      count,
      list,
      registerDefaultDescriptors,
    };
  }

  /**
   * Populate an existing registry (or create a fresh one when omitted) with all 20 built-in
   * plate metadata descriptors (14 Deep Code & Lean Atlas + 6 Mathlib4 plates).
   * Supports both `registerDefaultDescriptors(registry, opts)` and single-argument
   * `registerDefaultDescriptors(opts)`.
   */
  function registerDefaultDescriptors(registryOrOpts, opts) {
    if (registryOrOpts && typeof registryOrOpts.register === "function") {
      populateDefaultDescriptors(registryOrOpts, opts);
      return registryOrOpts;
    }
    const target = createPlateRegistry();
    const resolvedOpts =
      opts !== undefined
        ? opts
        : registryOrOpts != null && typeof registryOrOpts === "object"
          ? registryOrOpts
          : undefined;
    populateDefaultDescriptors(target, resolvedOpts);
    return target;
  }

  // ── Memoized 2-Stage Canvas2D Plate Renderer ──────────────────────────────

  /**
   * Create a memoized 2-stage renderer around a plate definition:
   *   1. `computeLayout(data, state, dims)` cached by `layoutKey`
   *   2. `paintBase(baseCtx, layout, pal)` cached into an offscreen bitmap keyed by
   *      `(layoutKey, palKey, physW, physH, dpr)` and blitted cleanly on hover repaints
   *   3. `paintOverlay(ctx, layout, hoverState, pal)` painted live on every frame
   *
   * Gracefully falls back to direct painting when offscreen context creation is unavailable,
   * guarantees balanced Canvas2D save/restore and uncorrupted cache under exceptions, and
   * zeroes offscreen backing stores on idempotent `dispose()`.
   */
  function createPlateRenderer(plateDef, opts) {
    if (!plateDef || typeof plateDef !== "object") {
      throw new TypeError("createPlateRenderer: plateDef must be a non-null object.");
    }
    if (typeof plateDef.computeLayout !== "function") {
      throw new TypeError("createPlateRenderer: plateDef.computeLayout must be a function.");
    }
    if (typeof plateDef.paintBase !== "function") {
      throw new TypeError("createPlateRenderer: plateDef.paintBase must be a function.");
    }
    assertOptionalFunction(plateDef.paintOverlay, "paintOverlay");
    assertOptionalFunction(plateDef.hitTest, "hitTest");
    assertOptionalFunction(plateDef.onClick, "onClick");
    assertOptionalFunction(plateDef.layoutKey, "layoutKey");

    const o = opts && typeof opts === "object" ? opts : {};
    assertOptionalFunction(o.surfaceFactory, "opts.surfaceFactory");
    assertOptionalFunction(o.layoutKey, "opts.layoutKey");
    assertOptionalFunction(o.palKey, "opts.palKey");

    const surfaceFactory =
      o.surfaceFactory ||
      ((physW, physH) => {
        if (typeof document !== "undefined" && typeof document.createElement === "function") {
          const c = document.createElement("canvas");
          c.width = physW;
          c.height = physH;
          return c;
        }
        if (typeof OffscreenCanvas === "function") {
          return new OffscreenCanvas(physW, physH);
        }
        return null;
      });

    const layoutKeyFn = o.layoutKey || plateDef.layoutKey || defaultLayoutKey;
    const palKeyFn = o.palKey || defaultPalKey;
    const clearOnRender = o.clearOnRender !== false;

    let disposed = false;
    let cachedLayout = null;
    let cachedLayoutKey = null;
    let cachedBaseKey = null;
    let baseSurface = null;

    const stats = {
      layoutHits: 0,
      layoutMisses: 0,
      baseHits: 0,
      baseMisses: 0,
      overlayPaints: 0,
      directFallbacks: 0,
    };

    function acquireOffscreen(physW, physH, cssW, cssH, dpr) {
      if (baseSurface) {
        let resized = false;
        let ctx2d = null;
        try {
          const probe =
            typeof baseSurface.getContext === "function" ? baseSurface.getContext("2d") : null;
          if (probe) {
            resized = baseSurface.width !== physW || baseSurface.height !== physH;
            if (baseSurface.width !== physW) baseSurface.width = physW;
            if (baseSurface.height !== physH) baseSurface.height = physH;
            ctx2d = resized ? baseSurface.getContext("2d") : probe;
          }
        } catch (_err) {
          ctx2d = null;
        }
        if (ctx2d) {
          return { surface: baseSurface, ctx: ctx2d, resized };
        }
        // Mid-lifecycle context loss or surface error: zero backing store immediately
        // to avoid VRAM leaks and clear baseSurface so a fresh surface can be acquired.
        releaseSurface(baseSurface);
        baseSurface = null;
        cachedBaseKey = null;
      }

      let surface = null;
      try {
        surface = surfaceFactory(physW, physH, cssW, cssH, dpr);
      } catch (_err) {
        return null;
      }
      if (!surface || typeof surface.getContext !== "function") {
        return null;
      }

      let ctx2d = null;
      try {
        if (surface.width !== physW) surface.width = physW;
        if (surface.height !== physH) surface.height = physH;
        ctx2d = surface.getContext("2d");
      } catch (_err) {
        releaseSurface(surface);
        return null;
      }
      if (!ctx2d) {
        releaseSurface(surface);
        return null;
      }

      baseSurface = surface;
      return { surface, ctx: ctx2d, resized: true };
    }

    function invalidate(scope) {
      const s = scope === undefined ? "all" : scope;
      if (s !== "all" && s !== "base" && s !== "layout") {
        throw new RangeError(
          `PlateRenderer.invalidate(scope): expected one of ${INVALIDATE_SCOPES.join(" | ")}, got "${String(s)}".`
        );
      }
      if (s === "all" || s === "layout") {
        cachedLayout = null;
        cachedLayoutKey = null;
        cachedBaseKey = null;
      } else if (s === "base") {
        cachedBaseKey = null;
      }
    }

    function render(ctx, data, state, dims, pal, hoverState) {
      if (disposed || !ctx || !dims || typeof dims !== "object") return null;
      const w = dims.w;
      const h = dims.h;
      if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;

      const dpr = clampDpr(dims.dpr);
      const physW = Math.max(1, Math.ceil(w * dpr));
      const physH = Math.max(1, Math.ceil(h * dpr));
      const normDims = { w, h, dpr };

      // ── Stage 0: Memoized Layout ──────────────────────────────────────────
      const nextLayoutKey = String(layoutKeyFn(data, state, normDims));
      let layoutHit = false;
      if (cachedLayoutKey !== null && cachedLayoutKey === nextLayoutKey) {
        stats.layoutHits += 1;
        layoutHit = true;
      } else {
        // Clear stale cache before invoking computeLayout so exceptions never leave corrupt state.
        cachedLayout = null;
        cachedLayoutKey = null;
        cachedBaseKey = null;
        stats.layoutMisses += 1;
        const nextLayout = plateDef.computeLayout(data, state, normDims);
        cachedLayout = nextLayout;
        cachedLayoutKey = nextLayoutKey;
      }

      // ── Stage 1: Memoized Base Bitmap (with Null-Context Fallback) ────────
      const nextPalKey = String(palKeyFn(pal));
      const nextBaseKey = JSON.stringify([nextLayoutKey, nextPalKey, physW, physH, dpr]);
      let baseHit = false;
      let usedFallback = false;

      const canBlit = typeof ctx.drawImage === "function";
      const offscreen = canBlit ? acquireOffscreen(physW, physH, w, h, dpr) : null;

      if (!offscreen) {
        usedFallback = true;
        cachedBaseKey = null;
        stats.baseMisses += 1;
        stats.directFallbacks += 1;
        withSavedState(ctx, () => {
          if (clearOnRender && typeof ctx.clearRect === "function") {
            ctx.clearRect(0, 0, w, h);
          }
          plateDef.paintBase(ctx, cachedLayout, pal);
        });
      } else {
        if (cachedBaseKey !== null && cachedBaseKey === nextBaseKey) {
          stats.baseHits += 1;
          baseHit = true;
        } else {
          cachedBaseKey = null;
          stats.baseMisses += 1;
          prepareOffscreenForBasePaint(offscreen.ctx, physW, physH, dpr, offscreen.resized);
          withSavedState(offscreen.ctx, () => {
            plateDef.paintBase(offscreen.ctx, cachedLayout, pal);
          });
          // Mark base valid only after paintBase completes without throwing.
          cachedBaseKey = nextBaseKey;
        }

        withSavedState(ctx, () => {
          if (clearOnRender && typeof ctx.clearRect === "function") {
            ctx.clearRect(0, 0, w, h);
          }
          ctx.globalAlpha = 1;
          ctx.drawImage(offscreen.surface, 0, 0, w, h);
        });
      }

      // ── Stage 2: Live Hover / Interaction Overlay ─────────────────────────
      const resolvedHover =
        arguments.length >= 6
          ? hoverState
          : state && typeof state === "object" && Object.prototype.hasOwnProperty.call(state, "hoverState")
            ? state.hoverState
            : state;

      if (typeof plateDef.paintOverlay === "function") {
        withSavedState(ctx, () => {
          plateDef.paintOverlay(ctx, cachedLayout, resolvedHover, pal);
        });
        stats.overlayPaints += 1;
      }

      return {
        layout: cachedLayout,
        layoutHit,
        baseHit,
        usedFallback,
      };
    }

    function getLayout() {
      return disposed ? null : cachedLayout;
    }

    function hitTest(x, y, state) {
      if (disposed || cachedLayout === null || typeof plateDef.hitTest !== "function") {
        return null;
      }
      return plateDef.hitTest(cachedLayout, x, y, state);
    }

    function onClick(hit, state) {
      if (disposed || cachedLayout === null || typeof plateDef.onClick !== "function") {
        return undefined;
      }
      return plateDef.onClick(cachedLayout, hit, state);
    }

    function getStats() {
      return {
        layoutHits: stats.layoutHits,
        layoutMisses: stats.layoutMisses,
        baseHits: stats.baseHits,
        baseMisses: stats.baseMisses,
        overlayPaints: stats.overlayPaints,
        directFallbacks: stats.directFallbacks,
        disposed,
      };
    }

    function resetStats() {
      stats.layoutHits = 0;
      stats.layoutMisses = 0;
      stats.baseHits = 0;
      stats.baseMisses = 0;
      stats.overlayPaints = 0;
      stats.directFallbacks = 0;
    }

    function isDisposed() {
      return disposed;
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      cachedLayout = null;
      cachedLayoutKey = null;
      cachedBaseKey = null;
      releaseSurface(baseSurface);
      baseSurface = null;
    }

    return {
      render,
      invalidate,
      getLayout,
      hitTest,
      onClick,
      getStats,
      resetStats,
      isDisposed,
      dispose,
    };
  }

  // ── Public API ────────────────────────────────────────────────────────────

  const PlateRegistry = {
    VALID_MATURITIES,
    INVALIDATE_SCOPES,
    DEFAULT_PLATE_DESCRIPTORS,
    defaultLayoutKey,
    defaultPalKey,
    createPlateRegistry,
    registerDefaultDescriptors,
    createPlateRenderer,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = PlateRegistry;
  }
  if (typeof window !== "undefined") {
    window.PlateRegistry = PlateRegistry;
  }
})();
