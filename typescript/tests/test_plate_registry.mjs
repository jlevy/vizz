// Deterministic browserless Node contract tests for PlateRegistry (plate_registry.js).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
const PlateRegistry = require("../src/plate_registry.js");
const VizCanvas = require("../src/viz_canvas.js");
const VizDoc = require("../src/vizdoc.js");
const CodeRiver = require("../src/code_river.js");
const DossierPlates = require("../src/dossier_plates.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(__dirname, "..", "src");

function createTrackingCtx(opts = {}) {
  const ops = [];
  let saveDepth = 0;
  let lastTransform = null;

  const ctx = {
    ops,
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    getSaveDepth: () => saveDepth,
    getLastTransform: () => lastTransform,
    save() {
      saveDepth += 1;
      ops.push({ op: "save" });
    },
    restore() {
      saveDepth -= 1;
      if (saveDepth < 0) throw new Error("Unbalanced ctx.restore() without matching ctx.save()");
      ops.push({ op: "restore" });
    },
    setTransform(...args) {
      lastTransform = args;
      ops.push({ op: "setTransform", args });
    },
    clearRect(x, y, w, h) {
      ops.push({ op: "clearRect", x, y, w, h });
    },
    fillRect(x, y, w, h) {
      ops.push({ op: "fillRect", x, y, w, h, fillStyle: ctx.fillStyle });
    },
    strokeRect(x, y, w, h) {
      ops.push({ op: "strokeRect", x, y, w, h, strokeStyle: ctx.strokeStyle });
    },
  };

  if (!opts.noDrawImage) {
    ctx.drawImage = function drawImage(src, x, y, w, h) {
      ops.push({ op: "drawImage", src, x, y, w, h, alpha: ctx.globalAlpha });
    };
  }

  return ctx;
}

function createFakeSurface(physW, physH, opts = {}) {
  const ctx = createTrackingCtx(opts);
  return {
    width: physW,
    height: physH,
    ctx,
    getContext(kind) {
      if (kind !== "2d" || opts.nullCtx) return null;
      return ctx;
    },
  };
}

function makeSamplePlate(overrides = {}) {
  return {
    id: "sample_plate",
    title: "Sample Plate",
    category: "architecture",
    maturity: "core",
    computeLayout: (data, _state, dims) => ({
      id: data?.id ?? "none",
      w: dims.w,
      h: dims.h,
      boxes: [{ id: "b1", x: 10, y: 10, w: 80, h: 40 }],
    }),
    paintBase: (baseCtx, layout, pal) => {
      baseCtx.fillStyle = pal?.isDark ? "#111827" : "#ffffff";
      baseCtx.fillRect(0, 0, layout.w, layout.h);
    },
    paintOverlay: (ctx, _layout, hoverState, pal) => {
      if (hoverState && hoverState.hoverId != null) {
        ctx.strokeStyle = pal?.isDark ? "#7da8ff" : "#0969da";
        ctx.strokeRect(10, 10, 80, 40);
      }
    },
    ...overrides,
  };
}

// ── 1. Module Isolation & Type Declarations ────────────────────────────────

test("PlateRegistry exports clean standalone API without polluting globalThis and stays aligned with .d.ts", () => {
  assert.equal(globalThis.PlateRegistry, undefined, "Node require must not pollute globalThis");

  const expectedExports = [
    "VALID_MATURITIES",
    "INVALIDATE_SCOPES",
    "DEFAULT_PLATE_DESCRIPTORS",
    "defaultLayoutKey",
    "defaultPalKey",
    "createPlateRegistry",
    "registerDefaultDescriptors",
    "createPlateRenderer",
  ];
  for (const key of expectedExports) {
    assert.ok(key in PlateRegistry, `missing export: ${key}`);
  }
  assert.deepEqual([...PlateRegistry.VALID_MATURITIES], ["core", "experimental"]);
  assert.deepEqual([...PlateRegistry.INVALIDATE_SCOPES], ["all", "base", "layout"]);

  const dtsSrc = fs.readFileSync(path.join(SRC_DIR, "plate_registry.d.ts"), "utf8");
  assert.ok(
    dtsSrc.includes("interface Window") && dtsSrc.includes("PlateRegistry?: PlateRegistryModule"),
    "plate_registry.d.ts must augment Window.PlateRegistry"
  );
  for (const fn of ["createPlateRegistry", "registerDefaultDescriptors", "createPlateRenderer"]) {
    assert.ok(dtsSrc.includes(`export function ${fn}`), `plate_registry.d.ts missing ${fn}`);
  }
});

test("PlateRegistry attaches window.PlateRegistry cleanly in browser UMD context", () => {
  const src = fs.readFileSync(path.join(SRC_DIR, "plate_registry.js"), "utf8");
  const fakeWindow = {};
  const sandbox = { window: fakeWindow };
  vm.runInNewContext(src, sandbox, { filename: "plate_registry.js" });
  assert.equal(typeof fakeWindow.PlateRegistry, "object");
  assert.equal(typeof fakeWindow.PlateRegistry.createPlateRegistry, "function");
  assert.equal(typeof fakeWindow.PlateRegistry.createPlateRenderer, "function");
  assert.equal(sandbox.PlateRegistry, undefined, "must attach to window, not implicit global");
});

// ── 2. Registration, Validation & Duplicate Handling ───────────────────────

test("createPlateRegistry validates required and optional fields strictly", () => {
  const reg = PlateRegistry.createPlateRegistry();

  assert.throws(() => reg.register(null), TypeError);
  assert.throws(() => reg.register([]), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ id: "" })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ id: "bad id with spaces" })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ id: "-starts-with-dash" })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ title: "   " })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ category: "" })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ maturity: "beta" })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ maturity: "stable" })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ computeLayout: null })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ paintBase: "nope" })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ paintOverlay: 123 })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ hitTest: {} })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ onClick: true })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ supportedProfiles: "rust_workspace" })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ supportedProfiles: ["rust_workspace", ""] })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ description: 42 })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ badge: 42 })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ order: NaN })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ order: Infinity })), TypeError);

  assert.equal(reg.count(), 0, "failed registrations must not leave partial entries");
});

test("createPlateRegistry rejects duplicate IDs unless { replace: true }, supports unregister/get/has, and resists mutation", () => {
  const reg = PlateRegistry.createPlateRegistry();
  const input = makeSamplePlate({
    id: "custom_view",
    title: "Original Title",
    supportedProfiles: ["rust_workspace", "rust_workspace"],
    description: "Initial desc",
    badge: "v1",
  });

  const stored = reg.register(input);
  assert.equal(reg.has("custom_view"), true);
  assert.equal(reg.has("toString"), false, "must be immune to Object.prototype properties");
  assert.equal(reg.has("constructor"), false);
  assert.equal(reg.get("toString"), null);
  assert.equal(reg.get("custom_view"), stored);
  assert.deepEqual([...stored.supportedProfiles], ["rust_workspace"], "duplicate profiles deduplicated");

  // Mutating caller input after register must not mutate stored descriptor
  input.title = "Mutated";
  input.supportedProfiles.push("hacked");
  assert.equal(reg.get("custom_view").title, "Original Title");
  assert.deepEqual([...reg.get("custom_view").supportedProfiles], ["rust_workspace"]);
  assert.ok(Object.isFrozen(stored));
  assert.ok(Object.isFrozen(stored.supportedProfiles));

  // Duplicate ID throws without replace
  assert.throws(
    () => reg.register(makeSamplePlate({ id: "custom_view", title: "Second" })),
    /already registered/
  );
  assert.equal(reg.get("custom_view").title, "Original Title");

  // Duplicate ID succeeds with { replace: true }
  const replaced = reg.register(
    makeSamplePlate({ id: "custom_view", title: "Updated Title", maturity: "experimental" }),
    { replace: true }
  );
  assert.equal(replaced.title, "Updated Title");
  assert.equal(reg.get("custom_view").maturity, "experimental");
  assert.equal(reg.count(), 1);

  assert.equal(reg.unregister("custom_view"), true);
  assert.equal(reg.unregister("custom_view"), false);
  assert.equal(reg.has("custom_view"), false);
  assert.equal(reg.get("custom_view"), null);
  assert.equal(reg.count(), 0);
});

// ── 3. Deterministic Sorting & Filtering ───────────────────────────────────

test("list() returns deterministic sorted descriptors and filters by maturity, category, and profile", () => {
  const reg = PlateRegistry.createPlateRegistry();

  // Register in scrambled order across maturities, categories, and profiles
  reg.register(
    makeSamplePlate({
      id: "zeta_exp",
      category: "topology",
      maturity: "experimental",
      supportedProfiles: ["rust_workspace"],
    })
  );
  reg.register(
    makeSamplePlate({
      id: "beta_core",
      category: "topology",
      maturity: "core",
      supportedProfiles: ["*"],
    })
  );
  reg.register(
    makeSamplePlate({
      id: "alpha_core",
      category: "architecture",
      maturity: "core",
      supportedProfiles: ["rust_workspace", "multi_lang_monorepo"],
    })
  );
  reg.register(
    makeSamplePlate({
      id: "math_only",
      category: "temporal",
      maturity: "core",
      supportedProfiles: ["lean4_mathlib"],
    })
  );
  reg.register(
    makeSamplePlate({
      id: "alpha_exp",
      category: "architecture",
      maturity: "experimental",
    })
  );

  // Unfiltered: core sorted alphabetically before experimental sorted alphabetically
  assert.deepEqual(
    reg.list().map((p) => p.id),
    ["alpha_core", "beta_core", "math_only", "alpha_exp", "zeta_exp"]
  );

  // Maturity separation: core vs experimental
  assert.deepEqual(
    reg.list({ maturity: "core" }).map((p) => p.id),
    ["alpha_core", "beta_core", "math_only"]
  );
  assert.deepEqual(
    reg.list({ maturity: "experimental" }).map((p) => p.id),
    ["alpha_exp", "zeta_exp"]
  );

  // Category filtering (single & array)
  assert.deepEqual(
    reg.list({ category: "topology" }).map((p) => p.id),
    ["beta_core", "zeta_exp"]
  );
  assert.deepEqual(
    reg.list({ category: ["architecture", "temporal"] }).map((p) => p.id),
    ["alpha_core", "math_only", "alpha_exp"]
  );

  // Profile filtering: "*" matches all profiles; scoped plates match only declared profiles
  assert.deepEqual(
    reg.list({ profile: "lean4_mathlib" }).map((p) => p.id),
    ["beta_core", "math_only", "alpha_exp"]
  );
  assert.deepEqual(
    reg.list({ profile: "rust_workspace" }).map((p) => p.id),
    ["alpha_core", "beta_core", "alpha_exp", "zeta_exp"]
  );
  assert.deepEqual(
    reg.list({ profile: "generic_repo", maturity: "core" }).map((p) => p.id),
    ["beta_core"]
  );

  // Invalid filter argument throws cleanly
  assert.throws(() => reg.list("core"), TypeError);
  assert.throws(() => reg.list([]), TypeError);
});

test("registerDefaultDescriptors() catalogs all 14 atlas + 6 Mathlib4 plates with clean maturity & profile separation", () => {
  const reg = PlateRegistry.registerDefaultDescriptors();
  const all = reg.list();
  assert.equal(all.length, 20, "expected 14 atlas + 6 mathlib4 = 20 default plates");
  assert.equal(PlateRegistry.DEFAULT_PLATE_DESCRIPTORS.length, 20);
  assert.equal(PlateRegistry.DEFAULT_PLATE_DESCRIPTORS[0].id, "code_river");
  assert.equal(PlateRegistry.DEFAULT_PLATE_DESCRIPTORS[0].num, "01");

  const atlasPlates = reg.list({ surface: "atlas" });
  const mathlibPlates = reg.list({ surface: "mathlib4" });
  assert.equal(atlasPlates.length, 14, "expected 14 atlas plates");
  assert.equal(mathlibPlates.length, 6, "expected 6 mathlib4 plates");

  // Every plate has valid maturity, category, non-empty title/description/badge
  const corePlates = reg.list({ maturity: "core" });
  const expPlates = reg.list({ maturity: "experimental" });
  assert.ok(corePlates.length >= 9, "expected graduated core plates");
  assert.ok(expPlates.length >= 4, "expected experimental plates");
  assert.equal(corePlates.length + expPlates.length, 20);

  // Profile filtering: non-mathlib repo sees 14 universal atlas plates; mathlib repo sees all 20
  assert.equal(reg.list({ profile: "rust_workspace" }).length, 14);
  assert.equal(reg.list({ profile: "multi_lang_monorepo" }).length, 14);
  assert.equal(reg.list({ profile: "generic_repo" }).length, 14);
  assert.equal(reg.list({ profile: "lean4_mathlib" }).length, 20);

  // Custom implementation override works cleanly with replace: true
  let customLayoutCalled = 0;
  reg.registerDefaultDescriptors({
    replace: true,
    implementations: {
      genome: {
        computeLayout: () => {
          customLayoutCalled += 1;
          return { custom: true };
        },
      },
    },
  });
  assert.deepEqual(reg.get("genome").computeLayout({}, {}, { w: 100, h: 100, dpr: 1 }), {
    custom: true,
  });
  assert.equal(customLayoutCalled, 1);
});

// ── 4. Memoized 2-Stage Canvas2D Renderer ──────────────────────────────────

test("createPlateRenderer memoizes layout and base bitmap across 50 hover repaints", () => {
  let layoutCalls = 0;
  let baseCalls = 0;
  let overlayCalls = 0;
  const surfaces = [];

  const plate = makeSamplePlate({
    computeLayout: (data, state, dims) => {
      layoutCalls += 1;
      return { dataId: data.id, mode: state.layoutKey, w: dims.w, h: dims.h };
    },
    paintBase: (baseCtx, layout, pal) => {
      baseCalls += 1;
      baseCtx.fillStyle = pal.isDark ? "#0d1117" : "#f8fafc";
      baseCtx.fillRect(0, 0, layout.w, layout.h);
    },
    paintOverlay: (ctx, layout, hoverState) => {
      overlayCalls += 1;
      ctx.strokeStyle = "#0969da";
      ctx.strokeRect(hoverState.hoverId * 2, 10, 20, Math.min(20, layout.h));
    },
  });

  const renderer = PlateRegistry.createPlateRenderer(plate, {
    surfaceFactory: (physW, physH) => {
      const s = createFakeSurface(physW, physH);
      surfaces.push(s);
      return s;
    },
  });

  const onscreenCtx = createTrackingCtx();
  const data = { id: "fdu_full" };
  const dims = { w: 960, h: 520, dpr: 2 };
  const pal = { isDark: false, surface: "#ffffff" };

  for (let i = 0; i < 50; i++) {
    const res = renderer.render(
      onscreenCtx,
      data,
      { layoutKey: "group", hoverId: i },
      dims,
      pal,
      { hoverId: i }
    );
    assert.ok(res);
    assert.equal(res.usedFallback, false);
    assert.equal(res.layoutHit, i > 0);
    assert.equal(res.baseHit, i > 0);
  }

  const st = renderer.getStats();
  assert.equal(layoutCalls, 1, "computeLayout must run exactly once across 50 hover repaints");
  assert.equal(baseCalls, 1, "paintBase must run exactly once across 50 hover repaints");
  assert.equal(overlayCalls, 50, "paintOverlay must run on all 50 hover repaints");
  assert.equal(st.layoutMisses, 1);
  assert.equal(st.layoutHits, 49);
  assert.equal(st.baseMisses, 1);
  assert.equal(st.baseHits, 49);
  assert.equal(st.overlayPaints, 50);
  assert.equal(st.directFallbacks, 0);
  assert.equal(surfaces.length, 1, "must reuse single offscreen surface across hover repaints");
  assert.equal(surfaces[0].width, 1920);
  assert.equal(surfaces[0].height, 1040);
  assert.deepEqual(surfaces[0].ctx.getLastTransform(), [2, 0, 0, 2, 0, 0]);
  assert.equal(onscreenCtx.getSaveDepth(), 0);
  assert.equal(surfaces[0].ctx.getSaveDepth(), 0);
  assert.equal(
    onscreenCtx.ops.filter((o) => o.op === "drawImage").length,
    50,
    "base bitmap must be blitted on every frame"
  );
});

test("createPlateRenderer invalidates base bitmap on theme change without recomputing layout", () => {
  const plate = makeSamplePlate();
  const renderer = PlateRegistry.createPlateRenderer(plate, {
    surfaceFactory: (pw, ph) => createFakeSurface(pw, ph),
  });

  const ctx = createTrackingCtx();
  const data = { id: "repo" };
  const state = { layoutKey: "default" };
  const dims = { w: 600, h: 400, dpr: 1 };

  // Frame 1: light theme
  renderer.render(ctx, data, state, dims, { isDark: false, surface: "#ffffff" }, { hoverId: 1 });
  // Frame 2: dark theme -> layout HIT, base MISS
  const r2 = renderer.render(
    ctx,
    data,
    state,
    dims,
    { isDark: true, surface: "#0d1117" },
    { hoverId: 1 }
  );
  assert.equal(r2.layoutHit, true);
  assert.equal(r2.baseHit, false);

  // Frame 3: explicit palKey override -> layout HIT, base MISS
  const r3 = renderer.render(
    ctx,
    data,
    state,
    dims,
    { isDark: true, palKey: "high-contrast" },
    { hoverId: 2 }
  );
  assert.equal(r3.layoutHit, true);
  assert.equal(r3.baseHit, false);

  // Frame 4: same palKey -> layout HIT, base HIT
  const r4 = renderer.render(
    ctx,
    data,
    state,
    dims,
    { isDark: true, palKey: "high-contrast" },
    { hoverId: 3 }
  );
  assert.equal(r4.layoutHit, true);
  assert.equal(r4.baseHit, true);

  const st = renderer.getStats();
  assert.equal(st.layoutMisses, 1);
  assert.equal(st.layoutHits, 3);
  assert.equal(st.baseMisses, 3);
  assert.equal(st.baseHits, 1);
  assert.equal(st.overlayPaints, 4);
});

test("createPlateRenderer invalidates layout+base on CSS resize and only base on DPR change", () => {
  const surfaces = [];
  const plate = makeSamplePlate();
  const renderer = PlateRegistry.createPlateRenderer(plate, {
    surfaceFactory: (pw, ph) => {
      const s = createFakeSurface(pw, ph);
      surfaces.push(s);
      return s;
    },
  });

  const ctx = createTrackingCtx();
  const data = { id: "repo" };
  const state = { layoutKey: "v1" };
  const pal = { isDark: false };

  // Frame 1: 600x400 @ 1x
  renderer.render(ctx, data, state, { w: 600, h: 400, dpr: 1 }, pal);
  assert.equal(surfaces[0].width, 600);
  assert.equal(surfaces[0].height, 400);

  // Frame 2: DPR change 1x -> 2x (same CSS w/h) => layout HIT, base MISS, backing store resized
  const rDpr = renderer.render(ctx, data, state, { w: 600, h: 400, dpr: 2 }, pal);
  assert.equal(rDpr.layoutHit, true);
  assert.equal(rDpr.baseHit, false);
  assert.equal(surfaces.length, 1, "reuses surface instance while resizing backing store");
  assert.equal(surfaces[0].width, 1200);
  assert.equal(surfaces[0].height, 800);
  assert.deepEqual(surfaces[0].ctx.getLastTransform(), [2, 0, 0, 2, 0, 0]);

  // Frame 3: CSS resize 600x400 -> 800x500 => BOTH layout MISS and base MISS
  const rResize = renderer.render(ctx, data, state, { w: 800, h: 500, dpr: 2 }, pal);
  assert.equal(rResize.layoutHit, false);
  assert.equal(rResize.baseHit, false);
  assert.equal(surfaces[0].width, 1600);
  assert.equal(surfaces[0].height, 1000);

  // Frame 4: DPR clamped to [1, 3] (dpr=5 behaves identically to dpr=3)
  renderer.render(ctx, data, state, { w: 800, h: 500, dpr: 5 }, pal);
  assert.equal(surfaces[0].width, 2400);
  assert.equal(surfaces[0].height, 1500);
  const rClampHit = renderer.render(ctx, data, state, { w: 800, h: 500, dpr: 3 }, pal);
  assert.equal(rClampHit.layoutHit, true);
  assert.equal(rClampHit.baseHit, true);
});

test("createPlateRenderer invalidates on data change, state.layoutKey change, and explicit invalidate(scope)", () => {
  const plate = makeSamplePlate();
  const renderer = PlateRegistry.createPlateRenderer(plate, {
    surfaceFactory: (pw, ph) => createFakeSurface(pw, ph),
  });

  const ctx = createTrackingCtx();
  const dims = { w: 500, h: 300, dpr: 1 };
  const pal = { isDark: false };

  // Data ID change invalidates layout + base
  renderer.render(ctx, { id: "ds_a" }, { layoutKey: "k1" }, dims, pal);
  const rData = renderer.render(ctx, { id: "ds_b" }, { layoutKey: "k1" }, dims, pal);
  assert.equal(rData.layoutHit, false);
  assert.equal(rData.baseHit, false);

  // state.layoutKey change invalidates layout + base
  const rState = renderer.render(ctx, { id: "ds_b" }, { layoutKey: "k2" }, dims, pal);
  assert.equal(rState.layoutHit, false);
  assert.equal(rState.baseHit, false);

  // Object identity fallback for id-less data objects
  const anonA = { items: [1, 2, 3] };
  const anonB = { items: [1, 2, 3] };
  renderer.render(ctx, anonA, { layoutKey: "k2" }, dims, pal);
  const rAnonHit = renderer.render(ctx, anonA, { layoutKey: "k2" }, dims, pal);
  assert.equal(rAnonHit.layoutHit, true);
  assert.equal(rAnonHit.baseHit, true);
  const rAnonMiss = renderer.render(ctx, anonB, { layoutKey: "k2" }, dims, pal);
  assert.equal(rAnonMiss.layoutHit, false);
  assert.equal(rAnonMiss.baseHit, false);

  // Explicit invalidate("base"): layout stays HIT, base re-paints
  renderer.invalidate("base");
  assert.ok(renderer.getLayout() !== null, "invalidate('base') must retain cached layout");
  const rInvBase = renderer.render(ctx, anonB, { layoutKey: "k2" }, dims, pal);
  assert.equal(rInvBase.layoutHit, true);
  assert.equal(rInvBase.baseHit, false);

  // Explicit invalidate("layout"): drops both layout and base
  renderer.invalidate("layout");
  assert.equal(renderer.getLayout(), null);
  const rInvLayout = renderer.render(ctx, anonB, { layoutKey: "k2" }, dims, pal);
  assert.equal(rInvLayout.layoutHit, false);
  assert.equal(rInvLayout.baseHit, false);

  // Explicit invalidate() / invalidate("all"): drops both
  renderer.invalidate();
  assert.equal(renderer.getLayout(), null);
  const rInvAll = renderer.render(ctx, anonB, { layoutKey: "k2" }, dims, pal);
  assert.equal(rInvAll.layoutHit, false);
  assert.equal(rInvAll.baseHit, false);

  // Invalid scope rejects clearly
  assert.throws(() => renderer.invalidate("bogus"), RangeError);
});

test("createPlateRenderer gracefully falls back to direct painting when offscreen context is unavailable", () => {
  for (const mode of ["nullSurface", "nullCtx", "throwingFactory", "noDrawImage"]) {
    let baseCount = 0;
    let overlayCount = 0;
    const plate = makeSamplePlate({
      paintBase: (c, layout) => {
        baseCount += 1;
        c.fillRect(0, 0, layout.w, layout.h);
      },
      paintOverlay: (c) => {
        overlayCount += 1;
        c.strokeRect(5, 5, 10, 10);
      },
    });

    const surfaceFactory =
      mode === "nullSurface"
        ? () => null
        : mode === "nullCtx"
          ? (pw, ph) => createFakeSurface(pw, ph, { nullCtx: true })
          : mode === "throwingFactory"
            ? () => {
                throw new Error("OffscreenCanvas unsupported");
              }
            : (pw, ph) => createFakeSurface(pw, ph);

    const renderer = PlateRegistry.createPlateRenderer(plate, { surfaceFactory });
    const ctx = createTrackingCtx({ noDrawImage: mode === "noDrawImage" });
    const data = { id: "fallback_ds" };
    const dims = { w: 400, h: 240, dpr: 1 };
    const pal = { isDark: false };

    for (let i = 0; i < 4; i++) {
      const res = renderer.render(ctx, data, { layoutKey: "std" }, dims, pal, { hoverId: i });
      assert.ok(res, `mode=${mode}: render must succeed`);
      assert.equal(res.usedFallback, true, `mode=${mode}: must signal direct fallback`);
      assert.equal(res.layoutHit, i > 0, `mode=${mode}: layout must still memoize across hovers`);
      assert.equal(res.baseHit, false, `mode=${mode}: direct fallback repaints base each frame`);
    }

    const st = renderer.getStats();
    assert.equal(st.layoutMisses, 1, `mode=${mode}`);
    assert.equal(st.layoutHits, 3, `mode=${mode}`);
    assert.equal(st.baseMisses, 4, `mode=${mode}`);
    assert.equal(st.directFallbacks, 4, `mode=${mode}`);
    assert.equal(st.overlayPaints, 4, `mode=${mode}`);
    assert.equal(baseCount, 4, `mode=${mode}`);
    assert.equal(overlayCount, 4, `mode=${mode}`);
    assert.equal(ctx.getSaveDepth(), 0, `mode=${mode}: save/restore must stay balanced`);
  }
});

test("createPlateRenderer delegates hitTest and onClick against cached layout cleanly", () => {
  const clicked = [];
  const plate = makeSamplePlate({
    hitTest: (layout, x, y) => {
      for (const box of layout.boxes) {
        if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) {
          return box;
        }
      }
      return null;
    },
    onClick: (_layout, hit, state) => {
      clicked.push({ hitId: hit.id, mode: state?.mode });
      return true;
    },
  });

  const renderer = PlateRegistry.createPlateRenderer(plate, {
    surfaceFactory: (pw, ph) => createFakeSurface(pw, ph),
  });

  // Before first render, hitTest/onClick return null/undefined safely
  assert.equal(renderer.hitTest(20, 20), null);
  assert.equal(renderer.onClick({ id: "b1" }), undefined);

  const ctx = createTrackingCtx();
  renderer.render(ctx, { id: "ds" }, {}, { w: 300, h: 200, dpr: 1 }, { isDark: false });

  const hit = renderer.hitTest(25, 25);
  assert.deepEqual(hit, { id: "b1", x: 10, y: 10, w: 80, h: 40 });
  assert.equal(renderer.hitTest(250, 180), null);
  assert.equal(renderer.onClick(hit, { mode: "drill" }), true);
  assert.deepEqual(clicked, [{ hitId: "b1", mode: "drill" }]);

  // After dispose(), hitTest and onClick return null/undefined safely
  renderer.dispose();
  assert.equal(renderer.hitTest(25, 25), null);
  assert.equal(renderer.onClick(hit, { mode: "drill" }), undefined);
});

test("createPlateRenderer preserves save/restore balance and cache integrity when callbacks throw", () => {
  let failStage = null;
  const surfaces = [];
  const plate = makeSamplePlate({
    computeLayout: (data, _state, dims) => {
      if (failStage === "layout") throw new Error("layout boom");
      return { id: data.id, w: dims.w, h: dims.h };
    },
    paintBase: (bCtx, layout) => {
      bCtx.fillRect(0, 0, layout.w, layout.h);
      if (failStage === "base") throw new Error("base boom");
    },
    paintOverlay: (ctx) => {
      ctx.strokeRect(0, 0, 10, 10);
      if (failStage === "overlay") throw new Error("overlay boom");
    },
  });

  const renderer = PlateRegistry.createPlateRenderer(plate, {
    surfaceFactory: (pw, ph) => {
      const s = createFakeSurface(pw, ph);
      surfaces.push(s);
      return s;
    },
  });

  const ctx = createTrackingCtx();
  const dims = { w: 400, h: 200, dpr: 1 };
  const pal = { isDark: false };

  // 1. Throwing in computeLayout leaves cache clean and recovers on next valid call
  failStage = "layout";
  assert.throws(() => renderer.render(ctx, { id: "d1" }, {}, dims, pal), /layout boom/);
  assert.equal(renderer.getLayout(), null);
  assert.equal(ctx.getSaveDepth(), 0);

  failStage = null;
  const ok1 = renderer.render(ctx, { id: "d1" }, {}, dims, pal);
  assert.equal(ok1.layoutHit, false);
  assert.equal(ok1.baseHit, false);

  // 2. Throwing in paintBase restores offscreen ctx, does NOT mark base cached, and recovers cleanly
  failStage = "base";
  assert.throws(
    () => renderer.render(ctx, { id: "d1" }, {}, dims, { isDark: true }),
    /base boom/
  );
  assert.equal(surfaces[0].ctx.getSaveDepth(), 0, "offscreen ctx save/restore must stay balanced");
  assert.equal(ctx.getSaveDepth(), 0, "onscreen ctx save/restore must stay balanced");

  failStage = null;
  const ok2 = renderer.render(ctx, { id: "d1" }, {}, dims, { isDark: true });
  assert.equal(ok2.layoutHit, true, "valid layout must survive paintBase failure");
  assert.equal(ok2.baseHit, false, "failed paintBase must NOT poison base cache");

  // 3. Throwing in paintOverlay restores onscreen ctx and keeps BOTH layout & base caches warm
  failStage = "overlay";
  assert.throws(
    () => renderer.render(ctx, { id: "d1" }, {}, dims, { isDark: true }, { hoverId: 9 }),
    /overlay boom/
  );
  assert.equal(ctx.getSaveDepth(), 0, "onscreen ctx save/restore must balance after overlay error");

  failStage = null;
  const ok3 = renderer.render(ctx, { id: "d1" }, {}, dims, { isDark: true }, { hoverId: 10 });
  assert.equal(ok3.layoutHit, true, "layout cache must survive overlay error");
  assert.equal(ok3.baseHit, true, "base cache must survive overlay error");
});

test("createPlateRenderer.dispose() zeroes offscreen backing store, is idempotent, and blocks post-dispose work", () => {
  const surfaces = [];
  let layoutCalls = 0;
  const plate = makeSamplePlate({
    computeLayout: (data, _state, dims) => {
      layoutCalls += 1;
      return { id: data.id, w: dims.w, h: dims.h };
    },
  });

  const renderer = PlateRegistry.createPlateRenderer(plate, {
    surfaceFactory: (pw, ph) => {
      const s = createFakeSurface(pw, ph);
      surfaces.push(s);
      return s;
    },
  });

  const ctx = createTrackingCtx();
  renderer.render(ctx, { id: "ds" }, {}, { w: 640, h: 360, dpr: 2 }, { isDark: false });
  assert.equal(surfaces.length, 1);
  assert.equal(surfaces[0].width, 1280);
  assert.equal(surfaces[0].height, 720);
  assert.equal(renderer.isDisposed(), false);

  renderer.dispose();
  assert.equal(renderer.isDisposed(), true);
  assert.equal(surfaces[0].width, 0, "dispose() must zero offscreen backing store width");
  assert.equal(surfaces[0].height, 0, "dispose() must zero offscreen backing store height");
  assert.equal(renderer.getLayout(), null);
  assert.equal(renderer.getStats().disposed, true);

  // Idempotent repeat dispose()
  renderer.dispose();
  renderer.dispose();
  assert.equal(renderer.isDisposed(), true);

  // Render after dispose is a safe no-op that never allocates new surfaces or calls callbacks
  const after = renderer.render(ctx, { id: "ds2" }, {}, { w: 640, h: 360, dpr: 1 }, { isDark: false });
  assert.equal(after, null);
  assert.equal(surfaces.length, 1);
  assert.equal(layoutCalls, 1);
});

test("createPlateRenderer validates inputs, handles plates without paintOverlay, and supports custom layoutKey & resetStats", () => {
  assert.throws(() => PlateRegistry.createPlateRenderer(null), TypeError);
  assert.throws(() => PlateRegistry.createPlateRenderer({ paintBase: () => {} }), TypeError);
  assert.throws(() => PlateRegistry.createPlateRenderer({ computeLayout: () => ({}) }), TypeError);

  const plateNoOverlay = makeSamplePlate({ paintOverlay: undefined });
  const renderer = PlateRegistry.createPlateRenderer(plateNoOverlay, {
    surfaceFactory: (pw, ph) => createFakeSurface(pw, ph),
    layoutKey: (data, state, dims) => `${data.id}:${state.filter || "all"}:${dims.w}x${dims.h}`,
  });

  const ctx = createTrackingCtx();

  // Invalid ctx / dims return null safely without mutating stats
  assert.equal(renderer.render(null, { id: "a" }, {}, { w: 100, h: 100 }, {}), null);
  assert.equal(renderer.render(ctx, { id: "a" }, {}, { w: 0, h: 100 }, {}), null);
  assert.equal(renderer.render(ctx, { id: "a" }, {}, { w: 100, h: -5 }, {}), null);
  assert.equal(renderer.render(ctx, { id: "a" }, {}, { w: NaN, h: 100 }, {}), null);
  assert.equal(renderer.render(ctx, { id: "a" }, {}, { w: Infinity, h: 100 }, {}), null);
  assert.equal(renderer.getStats().layoutMisses, 0);

  // Valid render without paintOverlay: overlayPaints stays 0
  renderer.render(ctx, { id: "a" }, { filter: "code" }, { w: 300, h: 200, dpr: 1 }, { isDark: false });
  const hitRes = renderer.render(
    ctx,
    { id: "a" },
    { filter: "code" },
    { w: 300, h: 200, dpr: 1 },
    { isDark: false }
  );
  assert.equal(hitRes.layoutHit, true);
  assert.equal(hitRes.baseHit, true);
  assert.equal(renderer.getStats().overlayPaints, 0);

  // Custom layoutKey detects filter change
  const missRes = renderer.render(
    ctx,
    { id: "a" },
    { filter: "doc" },
    { w: 300, h: 200, dpr: 1 },
    { isDark: false }
  );
  assert.equal(missRes.layoutHit, false);

  renderer.resetStats();
  assert.deepEqual(renderer.getStats(), {
    layoutHits: 0,
    layoutMisses: 0,
    baseHits: 0,
    baseMisses: 0,
    overlayPaints: 0,
    directFallbacks: 0,
    disposed: false,
  });
});

test("PlateRegistry registers all 17 promoted Dossier plates and matches all 6 mathlib4_app.js plate IDs with 5-arg vs 6-arg hoverState", () => {
  const dossierAppSrc = fs.readFileSync(path.join(SRC_DIR, "dossier_app.js"), "utf8");
  const mathlibSrc = fs.readFileSync(path.join(SRC_DIR, "mathlib4_app.js"), "utf8");

  const extractAtlasViewPlateIds = (src) => {
    const start = src.indexOf("const ATLAS_VIEWS = Object.freeze([");
    assert.ok(start >= 0, "expected ATLAS_VIEWS declaration in dossier_app.js");
    const end = src.indexOf("]);", start);
    assert.ok(end > start, "expected ATLAS_VIEWS closing bracket");
    const slice = src.slice(start, end);
    const ids = [];
    const re = /kind:\s*"(?:plate|dom\+plate)"[^}]*\bplateId:\s*"([a-z0-9_]+)"/g;
    let m;
    while ((m = re.exec(slice))) ids.push(m[1]);
    return ids;
  };

  const extractMathlibIds = (src) => {
    const start = src.indexOf("const PLATES = [");
    assert.ok(start >= 0, "expected PLATES declaration");
    const end = src.indexOf("];", start);
    assert.ok(end > start, "expected PLATES closing bracket");
    const slice = src.slice(start, end);
    const ids = [];
    const re = /\bid:\s*"([a-z0-9_]+)"/g;
    let m;
    while ((m = re.exec(slice))) ids.push(m[1]);
    return ids;
  };

  // All 17 promoted Dossier plates register cleanly onto PlateRegistry and match dossier_app.js
  const dossierReg = PlateRegistry.createPlateRegistry();
  const registeredDossier = DossierPlates.registerDossierPlates(dossierReg, { VizCanvas, VizDoc });
  assert.equal(registeredDossier.length, 17, "expected all 17 promoted Dossier plates");
  assert.equal(dossierReg.count(), 17);

  const appPlateIds = extractAtlasViewPlateIds(dossierAppSrc);
  assert.equal(appPlateIds.length, 17, "expected 17 plate views declared in dossier_app.js");
  assert.deepEqual(
    dossierReg.list().map((d) => d.id).sort(),
    [...appPlateIds].sort(),
    "registered Dossier plate IDs must match dossier_app.js ATLAS_VIEWS plateIds"
  );
  for (const desc of registeredDossier) {
    assert.equal(typeof desc.computeLayout, "function", `${desc.id}: missing computeLayout`);
    assert.equal(typeof desc.paintBase, "function", `${desc.id}: missing paintBase`);
  }

  // Verify a promoted Dossier plate caches layout & base bitmap across hover repaints via PlateRegistry
  const archDesc = dossierReg.get("arch_blueprint");
  assert.ok(archDesc, "arch_blueprint must be registered");
  const makeRichSurface = (pw, ph) => {
    const c = createRichMockCanvasCtx();
    return { width: pw, height: ph, ctx: c, getContext: (k) => (k === "2d" ? c : null) };
  };
  const archRenderer = PlateRegistry.createPlateRenderer(archDesc, {
    surfaceFactory: makeRichSurface,
  });
  const archCtx = createRichMockCanvasCtx();
  const miniDossier = {
    schema: "vizz.dossier/2",
    packages: [
      { id: "core", name: "core", dir: "src", ecosystem: "python", sourceFiles: 1, sourceLoc: 50, testFiles: 0, testLoc: 0, maturity: "alpha-verified" },
    ],
    seams: [],
    files: [
      { i: 0, path: "src/app.py", name: "app.py", packageId: "core", role: "authored-source", family: "python", loc: 50, inCode: 0, outCode: 0, tangleIndex: 0, colorLight: "#0285d5", colorDark: "#5caef3" },
    ],
    edges: { code: [], doc: [] },
    annotations: [],
  };
  const archPal = {
    isDark: false,
    surface: "#ffffff",
    surfaceRaised: "#f9fafb",
    bg: "#fafafa",
    border: "#e3e3e3",
    borderStrong: "#d1d5db",
    borderSubtle: "#e5e7eb",
    text: "#121212",
    textMeta: "#384252",
    textMuted: "#6b7280",
    accent: "#1474b8",
    accentSoft: "#dcebfe",
    fontSans: '"Public Sans", sans-serif',
    fontMono: '"Google Sans Code", monospace',
  };
  const rArch1 = archRenderer.render(
    archCtx,
    miniDossier,
    { layoutKey: "std" },
    { w: 640, h: 360, dpr: 1 },
    archPal,
    null
  );
  const rArch2 = archRenderer.render(
    archCtx,
    miniDossier,
    { layoutKey: "std" },
    { w: 640, h: 360, dpr: 1 },
    archPal,
    { hoverPkgId: "core" }
  );
  assert.ok(rArch1 && rArch2);
  assert.equal(rArch1.layoutHit, false);
  assert.equal(rArch1.baseHit, false);
  assert.equal(rArch2.layoutHit, true);
  assert.equal(rArch2.baseHit, true);
  assert.equal(archRenderer.getStats().baseHits, 1);
  archRenderer.dispose();

  // Verify all 6 Mathlib4 plate IDs remain aligned with DEFAULT_PLATE_DESCRIPTORS
  const mathlibIds = extractMathlibIds(mathlibSrc);
  assert.equal(mathlibIds.length, 6);

  const reg = PlateRegistry.registerDefaultDescriptors();
  assert.deepEqual(
    reg.list({ surface: "mathlib4" }).map((d) => d.id).sort(),
    [...mathlibIds].sort()
  );

  // Verify 5-arg render passes state.hoverState (or state) and 6-arg render passes explicit null
  const seenHovers = [];
  const renderer = PlateRegistry.createPlateRenderer(
    makeSamplePlate({
      paintOverlay: (_ctx, _layout, hover) => {
        seenHovers.push(hover);
      },
    }),
    { surfaceFactory: (pw, ph) => createFakeSurface(pw, ph) }
  );
  const ctx = createTrackingCtx();
  const dims = { w: 300, h: 200, dpr: 1 };
  const pal = { isDark: false };

  const st1 = { layoutKey: "k", hoverId: 7 };
  renderer.render(ctx, { id: "d" }, st1, dims, pal);
  renderer.render(ctx, { id: "d" }, { layoutKey: "k", hoverState: { id: "nested" } }, dims, pal);
  renderer.render(ctx, { id: "d" }, st1, dims, pal, null);

  assert.equal(seenHovers[0], st1);
  assert.deepEqual(seenHovers[1], { id: "nested" });
  assert.equal(seenHovers[2], null);
});

// ── 5. Review Regression & Hardening Tests (P1 / P2 / P3) ─────────────────

test("defaultPalKey() invalidates cached base bitmap on EVERY AtlasShell.readPalette() token", () => {
  // Full 35-token palette matching AtlasShell.readPalette() (atlas_shell.js)
  const fullPal = {
    isDark: false,
    surface: "#ffffff",
    surfaceRaised: "#f6f8fa",
    bg: "#f3f4f6",
    bandA: "#ffffff",
    bandB: "#f8fafc",
    border: "#d0d7de",
    borderStrong: "#8c959f",
    borderSubtle: "#eaeef2",
    text: "#1f2328",
    textMeta: "#59636e",
    textMuted: "#6e7781",
    accent: "#0969da",
    accentSoft: "#ddf4ff",
    codeBg: "#f6f8fa",
    edgeDefault: "#94a3b8",
    statusError: "#cf222e",
    statusWarn: "#9a6700",
    statusSuccess: "#1a7f37",
    statusOk: "#1a7f37",
    statusInfo: "#0969da",
    ftMd: "#0070b6",
    ftMdRunbook: "#0285d5",
    ftMdBg: "#e8f4fc",
    ftMdBorder: "#b3d7f2",
    ftYaml: "#d58239",
    ftYamlBg: "#fdf3ea",
    ftYamlBorder: "#f0cfa8",
    ftCode: "#3a8870",
    ftCodeBg: "#ebf7f3",
    ftCodeBorder: "#b6dfd2",
    age: ["#e2e8f0", "#cbd5e1", "#94a3b8", "#64748b", "#334155"],
    fontSans: "Inter, sans-serif",
    fontSerif: "Georgia, serif",
    fontMono: "JetBrains Mono, monospace",
  };

  // Verify key-order independence and safe skipping of functions/circular objects
  const reversed = {};
  for (const k of Object.keys(fullPal).reverse()) {
    reversed[k] = Array.isArray(fullPal[k]) ? fullPal[k].slice() : fullPal[k];
  }
  reversed.helperFn = () => "#000000";
  const circ = {};
  circ.self = circ;
  reversed.metaObj = circ;
  assert.equal(PlateRegistry.defaultPalKey(fullPal), PlateRegistry.defaultPalKey(reversed));

  const renderer = PlateRegistry.createPlateRenderer(makeSamplePlate(), {
    surfaceFactory: (pw, ph) => createFakeSurface(pw, ph),
  });
  const ctx = createTrackingCtx();
  const data = { id: "pal_ds" };
  const state = { layoutKey: "std" };
  const dims = { w: 400, h: 250, dpr: 1 };

  const baselineKey = PlateRegistry.defaultPalKey(fullPal);
  let baseMissesExpected = 1;
  renderer.render(ctx, data, state, dims, fullPal);

  for (const token of Object.keys(fullPal)) {
    const mutated = {
      ...fullPal,
      age: fullPal.age.slice(),
    };
    if (token === "isDark") {
      mutated.isDark = !fullPal.isDark;
    } else if (token === "age") {
      mutated.age[2] = "#ff00ff";
    } else {
      mutated[token] = fullPal[token] + "-changed";
    }

    assert.notEqual(
      PlateRegistry.defaultPalKey(mutated),
      baselineKey,
      `defaultPalKey must change when palette token "${token}" changes`
    );

    const res = renderer.render(ctx, data, state, dims, mutated);
    baseMissesExpected += 1;
    assert.equal(res.layoutHit, true, `token "${token}": layout must stay warm`);
    assert.equal(res.baseHit, false, `token "${token}": base bitmap must invalidate`);

    // Restore baseline so next iteration tests a single-token delta from baseline
    const back = renderer.render(ctx, data, state, dims, fullPal);
    baseMissesExpected += 1;
    assert.equal(back.layoutHit, true);
    assert.equal(back.baseHit, false);
  }
  assert.equal(renderer.getStats().baseMisses, baseMissesExpected);
});

test("acquireOffscreen() zeroes dead surface on mid-lifecycle context loss, handles throwing getContext/read-only width, and recovers", () => {
  // 1. Mid-lifecycle context loss -> outage fallback -> recovery
  const surfaces = [];
  let outage = false;
  const renderer = PlateRegistry.createPlateRenderer(makeSamplePlate(), {
    surfaceFactory: (pw, ph) => {
      if (outage) return null;
      let lost = false;
      const ctx = createTrackingCtx();
      const s = {
        width: pw,
        height: ph,
        ctx,
        loseContext() {
          lost = true;
        },
        getContext(kind) {
          if (kind !== "2d" || lost) return null;
          return ctx;
        },
      };
      surfaces.push(s);
      return s;
    },
  });

  const ctx = createTrackingCtx();
  const data = { id: "loss_ds" };
  const dims = { w: 300, h: 200, dpr: 2 };
  const pal = { isDark: false };

  // Frame 1: healthy offscreen surface s0
  const r1 = renderer.render(ctx, data, {}, dims, pal);
  assert.equal(r1.usedFallback, false);
  assert.equal(surfaces.length, 1);
  assert.equal(surfaces[0].width, 600);
  assert.equal(surfaces[0].height, 400);

  // Frame 2: s0 loses context during an outage -> s0 MUST be zeroed, direct fallback used
  surfaces[0].loseContext();
  outage = true;
  const r2 = renderer.render(ctx, data, {}, dims, pal);
  assert.equal(r2.usedFallback, true);
  assert.equal(r2.baseHit, false);
  assert.equal(surfaces[0].width, 0, "dead surface width must be zeroed to release VRAM");
  assert.equal(surfaces[0].height, 0, "dead surface height must be zeroed to release VRAM");

  // Frame 3: outage ends -> renderer recovers by allocating fresh surface s1
  outage = false;
  const r3 = renderer.render(ctx, data, {}, dims, pal);
  assert.equal(r3.usedFallback, false);
  assert.equal(r3.baseHit, false);
  assert.equal(surfaces.length, 2);

  // Frame 4: hover hits cached s1
  const r4 = renderer.render(ctx, data, {}, dims, pal, { hoverId: 2 });
  assert.equal(r4.usedFallback, false);
  assert.equal(r4.baseHit, true);

  // 2. Immediate same-frame recovery when s1 loses context while factory is healthy
  surfaces[1].loseContext();
  const r5 = renderer.render(ctx, data, {}, dims, pal, { hoverId: 3 });
  assert.equal(surfaces[1].width, 0);
  assert.equal(surfaces[1].height, 0);
  assert.equal(r5.usedFallback, false);
  assert.equal(r5.baseHit, false);
  assert.equal(surfaces.length, 3);

  // 3. Throwing getContext("2d") and read-only width setter fall back safely without throwing
  for (const kind of ["throwGetContext", "readOnlyWidth"]) {
    const flakyRenderer = PlateRegistry.createPlateRenderer(makeSamplePlate(), {
      surfaceFactory: () => {
        if (kind === "throwGetContext") {
          return {
            width: 100,
            height: 100,
            getContext() {
              throw new Error("GPU context lost");
            },
          };
        }
        return Object.defineProperties(
          {
            getContext: () => createTrackingCtx(),
          },
          {
            width: {
              get: () => 1,
              set: () => {
                throw new TypeError("read-only width");
              },
            },
            height: {
              get: () => 1,
              set: () => {
                throw new TypeError("read-only height");
              },
            },
          }
        );
      },
    });
    const res = flakyRenderer.render(ctx, { id: kind }, {}, { w: 200, h: 100, dpr: 1 }, pal);
    assert.ok(res);
    assert.equal(res.usedFallback, true);
    assert.equal(ctx.getSaveDepth(), 0);
  }
});

test("subpixel DPR uses Math.ceil backing store and clears full device pixels before HiDPI transform", () => {
  const surfaces = [];
  const renderer = PlateRegistry.createPlateRenderer(makeSamplePlate(), {
    surfaceFactory: (pw, ph) => {
      const s = createFakeSurface(pw, ph);
      surfaces.push(s);
      return s;
    },
  });

  const ctx = createTrackingCtx();
  const data = { id: "subpixel" };
  const dims = { w: 333.2, h: 200.1, dpr: 1.5 };

  // Frame 1: initial paint at subpixel dims -> ceil(333.2 * 1.5) = 500, ceil(200.1 * 1.5) = 301
  renderer.render(ctx, data, {}, dims, { isDark: false });
  assert.equal(surfaces[0].width, 500);
  assert.equal(surfaces[0].height, 301);

  // Frame 2: theme change (no resize) must reset transform to identity, clear full (500, 301),
  // then re-apply HiDPI transform (1.5, 0, 0, 1.5, 0, 0) before paintBase
  const opStart = surfaces[0].ctx.ops.length;
  const r2 = renderer.render(ctx, data, {}, dims, { isDark: true });
  assert.equal(r2.layoutHit, true);
  assert.equal(r2.baseHit, false);

  const frame2Ops = surfaces[0].ctx.ops.slice(opStart);
  assert.deepEqual(frame2Ops[0], { op: "setTransform", args: [1, 0, 0, 1, 0, 0] });
  assert.deepEqual(frame2Ops[1], { op: "clearRect", x: 0, y: 0, w: 500, h: 301 });
  assert.deepEqual(frame2Ops[2], { op: "setTransform", args: [1.5, 0, 0, 1.5, 0, 0] });
  assert.equal(frame2Ops[3].op, "save");
  assert.equal(frame2Ops[4].op, "fillRect");
});

test("defaultLayoutKey() supports data.revision invalidation and has zero delimiter collisions", () => {
  const dims = { w: 500, h: 300, dpr: 1 };
  const st = { layoutKey: "default" };

  // Delimiter collision pairs must all produce distinct keys
  const anonObj = { items: [1] };
  const keyPairs = [
    [{ id: "a:1" }, { id: "a", revision: 1 }],
    [{ id: "@ref:1" }, anonObj],
    ["foo", { id: "foo" }],
    [null, ""],
    [null, undefined],
    ["", { id: "" }],
    [{ id: "a", revision: 1 }, { id: "a", revision: 2 }],
  ];
  for (const [left, right] of keyPairs) {
    assert.notEqual(
      PlateRegistry.defaultLayoutKey(left, st, dims),
      PlateRegistry.defaultLayoutKey(right, st, dims)
    );
  }
  assert.notEqual(
    PlateRegistry.defaultLayoutKey({ id: "a" }, { layoutKey: "" }, dims),
    PlateRegistry.defaultLayoutKey({ id: "a" }, {}, dims)
  );

  // Renderer invalidates layout+base when data.revision increments
  const renderer = PlateRegistry.createPlateRenderer(makeSamplePlate(), {
    surfaceFactory: (pw, ph) => createFakeSurface(pw, ph),
  });
  const ctx = createTrackingCtx();
  const pal = { isDark: false };
  renderer.render(ctx, { id: "repo", revision: 1 }, st, dims, pal);
  const hitSame = renderer.render(ctx, { id: "repo", revision: 1 }, st, dims, pal);
  assert.equal(hitSame.layoutHit, true);
  assert.equal(hitSame.baseHit, true);
  const missRev = renderer.render(ctx, { id: "repo", revision: 2 }, st, dims, pal);
  assert.equal(missRev.layoutHit, false);
  assert.equal(missRev.baseHit, false);
});

test("list({ profile }) empty-array/empty-string filtering, single-arg registerDefaultDescriptors, id whitespace & OffscreenCanvas fallback", () => {
  const reg = PlateRegistry.registerDefaultDescriptors();

  // Empty array and array containing empty string must match 0 plates (never wildcard all 20)
  assert.equal(reg.list({ profile: [] }).length, 0);
  assert.equal(reg.list({ profile: [""] }).length, 0);
  assert.equal(reg.list({ profile: ["", "rust_workspace"] }).length, 14);
  assert.equal(reg.list({ profile: "" }).length, 20);

  // Leading/trailing whitespace in plate ID is rejected (not silently trimmed)
  assert.throws(() => reg.register(makeSamplePlate({ id: " padded" })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ id: "padded " })), TypeError);
  assert.throws(() => reg.register(makeSamplePlate({ id: "padded\n" })), TypeError);

  // Single-arg registerDefaultDescriptors(opts) forwards implementations cleanly
  let singleArgCalls = 0;
  const regSingle = PlateRegistry.registerDefaultDescriptors({
    implementations: {
      genome: {
        computeLayout: () => {
          singleArgCalls += 1;
          return { singleArg: true };
        },
      },
    },
  });
  assert.equal(regSingle.count(), 20);
  assert.deepEqual(regSingle.get("genome").computeLayout({}, {}, { w: 10, h: 10, dpr: 1 }), {
    singleArg: true,
  });
  assert.equal(singleArgCalls, 1);

  // Custom registry implementing only register() works with top-level registerDefaultDescriptors()
  const customEntries = [];
  const customReg = {
    register(def) {
      customEntries.push(def.id);
      return def;
    },
  };
  const ret = PlateRegistry.registerDefaultDescriptors(customReg);
  assert.equal(ret, customReg);
  assert.equal(customEntries.length, 20);

  // Falsy invalid hook values throw TypeError instead of silently falling back to stubs
  assert.throws(
    () =>
      PlateRegistry.registerDefaultDescriptors({
        implementations: { genome: { computeLayout: false } },
      }),
    TypeError
  );
  assert.throws(
    () =>
      PlateRegistry.registerDefaultDescriptors({
        implementations: { genome: { paintBase: 0 } },
      }),
    TypeError
  );
  assert.throws(
    () =>
      PlateRegistry.registerDefaultDescriptors({
        implementations: { genome: { paintOverlay: false } },
      }),
    TypeError
  );

  // Default surfaceFactory uses OffscreenCanvas when document is absent (Web Worker environment)
  const src = fs.readFileSync(path.join(SRC_DIR, "plate_registry.js"), "utf8");
  const createdOffscreen = [];
  class FakeOffscreenCanvas {
    constructor(w, h) {
      this.width = w;
      this.height = h;
      this._ctx = createTrackingCtx();
      createdOffscreen.push(this);
    }
    getContext(kind) {
      return kind === "2d" ? this._ctx : null;
    }
  }
  const workerModule = { exports: {} };
  vm.runInNewContext(
    src,
    { module: workerModule, exports: workerModule.exports, OffscreenCanvas: FakeOffscreenCanvas },
    { filename: "plate_registry.js" }
  );
  const WorkerPR = workerModule.exports;
  const workerRenderer = WorkerPR.createPlateRenderer(makeSamplePlate());
  const wRes = workerRenderer.render(
    createTrackingCtx(),
    { id: "worker" },
    {},
    { w: 200, h: 100, dpr: 2 },
    { isDark: false }
  );
  assert.equal(wRes.usedFallback, false);
  assert.equal(createdOffscreen.length, 1);
  assert.equal(createdOffscreen[0].width, 400);
  assert.equal(createdOffscreen[0].height, 200);

  // .d.ts type-parity checks for P2/P3 updates
  const dtsSrc = fs.readFileSync(path.join(SRC_DIR, "plate_registry.d.ts"), "utf8");
  assert.ok(
    dtsSrc.includes("computeLayout?(data: TData"),
    ".d.ts PlateImplementationHooks must use method syntax for strictFunctionTypes bivariance"
  );
  assert.ok(
    dtsSrc.includes("hoverState?: THover | null"),
    ".d.ts PlateRenderer.render must allow explicit null hoverState"
  );
  assert.ok(
    dtsSrc.includes("registry?: PlateRegistryInstance | null"),
    ".d.ts registerDefaultDescriptors must accept nullable registry and single-arg opts overload"
  );
  assert.ok(
    dtsSrc.includes("data.revision"),
    ".d.ts must document data.revision invalidation on defaultLayoutKey"
  );
});

// ── 6. CodeRiver + PlateRegistry Integration Contract Tests ────────────────

function createRichMockCanvasCtx() {
  const ops = [];
  const checkNums = (name, vals) => {
    for (const v of vals) {
      if (typeof v === "number" && !Number.isFinite(v)) {
        throw new Error(`Non-finite coordinate in ${name}: ${v}`);
      }
    }
  };
  return {
    ops,
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineJoin: "miter",
    lineCap: "butt",
    globalAlpha: 1,
    textAlign: "left",
    textBaseline: "alphabetic",
    save() {},
    restore() {},
    setTransform() {},
    clearRect() {},
    drawImage() { ops.push("drawImage"); },
    beginPath() {},
    closePath() {},
    clip() {},
    setLineDash() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    rect(...a) { checkNums("rect", a); ops.push("rect"); },
    moveTo(...a) { checkNums("moveTo", a); ops.push("moveTo"); },
    lineTo(...a) { checkNums("lineTo", a); ops.push("lineTo"); },
    arcTo(...a) { checkNums("arcTo", a); ops.push("arcTo"); },
    bezierCurveTo(...a) { checkNums("bezier", a); ops.push("bezier"); },
    quadraticCurveTo(...a) { checkNums("quad", a); ops.push("quad"); },
    arc(...a) { checkNums("arc", a); ops.push("arc"); },
    fillRect(...a) { checkNums("fillRect", a); ops.push("fillRect"); },
    strokeRect(...a) { checkNums("strokeRect", a); ops.push("strokeRect"); },
    fill() { ops.push("fill"); },
    stroke() { ops.push("stroke"); },
    fillText(t, x, y) { checkNums("fillText", [x, y]); ops.push(`text:${t}`); },
    strokeText(t, x, y) { checkNums("strokeText", [x, y]); ops.push(`stext:${t}`); },
    measureText(s) { return { width: String(s || "").length * 6.1 }; },
  };
}

test("CodeRiver integrates cleanly with PlateRegistry across all 4 layout modes, hit-testing, caching, and degenerate 0-span repos", () => {
  assert.equal(typeof CodeRiver.computeRiverLayout, "function");
  assert.equal(typeof CodeRiver.renderRiver, "function");

  const pal = {
    isDark: false,
    surface: "#ffffff",
    surfaceRaised: "#f9fafb",
    bg: "#fafafa",
    bandA: "rgba(18,18,18,0.028)",
    bandB: "rgba(18,18,18,0.008)",
    border: "#e3e3e3",
    borderStrong: "#d1d5db",
    borderSubtle: "#e5e7eb",
    text: "#121212",
    textMeta: "#384252",
    textMuted: "#6b7280",
    accent: "#1474b8",
    accentSoft: "#dcebfe",
    fontSans: '"Public Sans", sans-serif',
    fontSerif: '"Gelasio", serif',
    fontMono: '"Google Sans Code", monospace',
    weightNormal: 400,
    weightMedium: 550,
    weightBold: 700,
    weightMonoNormal: 400,
    weightMonoBold: 580,
  };

  const labels = ["2025-01", "2025-03", "2025-05", "2025-07", "2025-09", "2025-11", "2026-01", "2026-03"];
  const series = [
    { id: "code", label: "Code", color: "#3a8870", dark: "#5bb99c", values: [220, 410, 650, 920, 1180, 1420, 1650, 1890] },
    { id: "test", label: "Tests", color: "#695eba", dark: "#9e96f8", values: [60, 140, 260, 390, 520, 680, 810, 940] },
    { id: "doc", label: "Docs", color: "#0070b6", dark: "#2c98eb", values: [80, 160, 240, 350, 430, 540, 620, 740] },
    { id: "data", label: "Data", color: "#d58239", dark: "#ee9b57", values: [40, 80, 110, 150, 190, 240, 280, 330] },
  ];

  // Verify all 4 layout modes render rich geometry and valid hitTest hits with solo/scrub behavior
  for (const mode of ["silhouette", "wiggle", "stacked", "normalized"]) {
    const ctx = createRichMockCanvasCtx();
    const res = CodeRiver.renderRiver(
      ctx,
      { x: 0, y: 0, w: 960, h: 440 },
      {
        series,
        labels,
        mode,
        playheadIdx: 6,
        soloId: null,
        pal,
        title: "CodeRiver",
        unit: "LOC",
      }
    );
    assert.equal(typeof res.hitTest, "function", `${mode}: missing hitTest`);
    assert.ok(ctx.ops.length > 30, `${mode}: expected draw operations`);
    assert.equal(res.layout.S, 4, `${mode}: expected 4 series`);
    assert.equal(res.layout.N, labels.length, `${mode}: expected ${labels.length} buckets`);

    let streamHit = null;
    for (let gx = 160; gx <= 860 && !streamHit; gx += 70) {
      for (let gy = 80; gy <= 360 && !streamHit; gy += 16) {
        const h = res.hitTest(gx, gy);
        if (h && h.seriesId && h.anchor) streamHit = h;
      }
    }
    assert.ok(streamHit, `${mode}: expected valid hitTest hit on a river ribbon`);
    assert.ok(streamHit.anchor.w > 0 && streamHit.anchor.h > 0);
  }

  // Degenerate single-bucket / constant 0-span repo renders cleanly without NaN
  const zeroCtx = createRichMockCanvasCtx();
  const zeroRes = CodeRiver.renderRiver(
    zeroCtx,
    { x: 0, y: 0, w: 900, h: 420 },
    {
      series: series.map((s) => ({ ...s, values: [s.values[0], s.values[0]] })),
      labels: ["2026-01", "2026-01"],
      mode: "silhouette",
      pal,
      unit: "LOC",
    }
  );
  assert.equal(zeroRes.layout.S, 4);
  assert.equal(zeroRes.layout.N, 2);
  assert.ok(zeroCtx.ops.length > 10);

  // PlateRegistry 2-stage renderer wrapping CodeRiver memoizes layout and base bitmap across hovers
  const riverReg = PlateRegistry.createPlateRegistry();
  const riverPlate = riverReg.register({
    id: "code_river_plate",
    title: "CodeRiver Plate",
    category: "temporal",
    maturity: "core",
    computeLayout: (data, state, dims) => ({
      w: dims.w,
      h: dims.h,
      mode: state.mode || "silhouette",
      series: data.series,
      labels: data.labels,
      river: CodeRiver.computeRiverLayout(data.series, state.mode || "silhouette"),
    }),
    paintBase: (baseCtx, layout, p) => {
      CodeRiver.renderRiver(
        baseCtx,
        { x: 0, y: 0, w: layout.w, h: layout.h },
        {
          series: layout.series,
          labels: layout.labels,
          mode: layout.mode,
          pal: p,
          unit: "LOC",
        }
      );
    },
    paintOverlay: (oCtx, layout, hover, p) => {
      if (hover && hover.hoverBucket != null) {
        oCtx.strokeStyle = p.accent;
        oCtx.strokeRect(40 + hover.hoverBucket * 20, 20, 2, layout.h - 40);
      }
    },
  });

  const makeRichSurface = (pw, ph) => {
    const c = createRichMockCanvasCtx();
    return { width: pw, height: ph, ctx: c, getContext: (k) => (k === "2d" ? c : null) };
  };
  const riverRenderer = PlateRegistry.createPlateRenderer(riverPlate, {
    surfaceFactory: makeRichSurface,
  });
  const stageCtx = createRichMockCanvasCtx();
  const dataObj = { id: "river_ds", series, labels };
  const dims = { w: 800, h: 360, dpr: 2 };

  const f1 = riverRenderer.render(stageCtx, dataObj, { layoutKey: "silhouette", mode: "silhouette" }, dims, pal, { hoverBucket: 1 });
  const f2 = riverRenderer.render(stageCtx, dataObj, { layoutKey: "silhouette", mode: "silhouette" }, dims, pal, { hoverBucket: 4 });
  assert.equal(f1.layoutHit, false);
  assert.equal(f1.baseHit, false);
  assert.equal(f2.layoutHit, true);
  assert.equal(f2.baseHit, true);
  assert.equal(riverRenderer.getStats().baseHits, 1);
  riverRenderer.dispose();
});
