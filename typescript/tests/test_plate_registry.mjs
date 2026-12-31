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

test("DEFAULT_PLATE_DESCRIPTORS matches all 14 atlas_app.js and 6 mathlib4_app.js plate IDs and render resolves 5-arg vs 6-arg hoverState", () => {
  const atlasSrc = fs.readFileSync(path.join(SRC_DIR, "atlas_app.js"), "utf8");
  const mathlibSrc = fs.readFileSync(path.join(SRC_DIR, "mathlib4_app.js"), "utf8");

  const extractIds = (src) => {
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

  const atlasIds = extractIds(atlasSrc);
  const mathlibIds = extractIds(mathlibSrc);
  assert.equal(atlasIds.length, 14);
  assert.equal(atlasIds[0], "code_river", "code_river must be Plate 01 at the top of atlas_app.js");
  assert.equal(mathlibIds.length, 6);

  const reg = PlateRegistry.registerDefaultDescriptors();
  assert.deepEqual(
    reg.list({ surface: "atlas" }).map((d) => d.id).sort(),
    [...atlasIds].sort()
  );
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

// ── 6. Atlas Plate 01 Living CodeRiver Contract Tests ──────────────────────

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
    globalAlpha: 1,
    textAlign: "left",
    textBaseline: "alphabetic",
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    clip() {},
    setLineDash() {},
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

test("AtlasViews.code_river renders all 4 storytelling axes, layout modes, solo/scrub interactions, and degenerate 0-span repos", () => {
  const codeRiverSrc = fs.readFileSync(path.join(SRC_DIR, "code_river.js"), "utf8");
  const viewsDSrc = fs.readFileSync(path.join(SRC_DIR, "atlas_views_d.js"), "utf8");

  const fakeWindow = {};
  const sandbox = {
    window: fakeWindow,
    globalThis: fakeWindow,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    Date,
    RegExp,
    Float64Array,
    Int32Array,
    Uint8Array,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
  };
  vm.runInNewContext(codeRiverSrc, sandbox, { filename: "code_river.js" });
  vm.runInNewContext(viewsDSrc, sandbox, { filename: "atlas_views_d.js" });

  assert.equal(typeof fakeWindow.CodeRiver?.renderRiver, "function");
  assert.equal(typeof fakeWindow.AtlasViews?.code_river, "function");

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

  const sampleDs = {
    id: "sample_atlas",
    isDag: false,
    timeSpan: { minTs: 1735689600, maxTs: 1767139200 },
    kindLabels: ["Type / Struct / Trait", "Impl / Mod", "Fn / Method", "Constant", "Test Fn"],
    kindColors: ["#6b35b6", "#b92733", "#245d8f", "#a1550b", "#267842"],
    kindColorsDark: ["#b99ff5", "#f1807d", "#81bbf2", "#f7ac77", "#85da9a"],
    catColors: { code: "#3a8870", test: "#695eba", doc: "#0070b6", data: "#d58239", other: "#6d767e" },
    catColorsDark: { code: "#5bb99c", test: "#9e96f8", doc: "#2c98eb", data: "#ee9b57", other: "#a4acb7" },
    ftPalette: {
      rust: { light: "#db7837", dark: "#fda774", label: "Rust" },
      python: { light: "#0285d5", dark: "#5caef3", label: "Python" },
      markdown: { light: "#0070b6", dark: "#2c98eb", label: "Markdown" },
      json: { light: "#00999c", dark: "#00c6ca", label: "JSON" },
      toml: { light: "#cc5121", dark: "#ed845f", label: "TOML" },
    },
    groups: {
      "core/engine": { label: "fdu-core/engine", color: "#db7837", tier: 1, zone: "engine" },
      "fdu-cli": { label: "fdu-cli", color: "#467ced", tier: 2, zone: "surfaces" },
      "fdu-py": { label: "fdu-py", color: "#0285d5", tier: 2, zone: "surfaces" },
      docs: { label: "docs/", color: "#0070b6", tier: 3, zone: "docs" },
      tests: { label: "tests/", color: "#9055ce", tier: 3, zone: "verify" },
    },
    files: [
      {
        i: 0, n: "scan.rs", p: "crates/fdu-core/src/scan.rs", g: "core/engine", cat: "code",
        ft: "rust", fam: "rust", loc: 920, sc: 24, kc: [4, 3, 14, 3, 0],
        syms: [[0, 10, 40, "ScanPlan"], [2, 50, 120, "run_scan"]],
        bt: 0.05, mt: 0.85, cm: 18, l: 0,
      },
      {
        i: 1, n: "main.rs", p: "crates/fdu/src/main.rs", g: "fdu-cli", cat: "code",
        ft: "rust", fam: "rust", loc: 410, sc: 12, kc: [2, 1, 8, 1, 0],
        bt: 0.22, mt: 0.92, cm: 11, l: 2,
      },
      {
        i: 2, n: "api.py", p: "crates/fdu-py/api.py", g: "fdu-py", cat: "code",
        ft: "python", fam: "python", loc: 340, sc: 9, kc: [1, 0, 7, 1, 0],
        bt: 0.35, mt: 0.78, cm: 7, l: 2,
      },
      {
        i: 3, n: "test_scan.py", p: "tests/test_scan.py", g: "tests", cat: "test",
        ft: "python", fam: "python", loc: 280, sc: 11, kc: [0, 0, 2, 0, 9],
        bt: 0.48, mt: 0.96, cm: 9, l: 3,
      },
      {
        i: 4, n: "architecture.md", p: "docs/architecture.md", g: "docs", cat: "doc",
        ft: "markdown", fam: "markdown", loc: 510, sc: 0, kc: [0, 0, 0, 0, 0],
        doc: [[0, 1, 1, "Architecture"], [1, 20, 20, "Engine"], [2, 60, 60, "Journal"], [3, 70, 150, "prose"]],
        bt: 0.15, mt: 0.88, cm: 6, l: 4,
      },
      {
        i: 5, n: "policy.json", p: "docs/policy.json", g: "docs", cat: "data",
        ft: "json", fam: "json", loc: 190, sc: 0, kc: [0, 0, 0, 0, 0],
        bt: 0.62, mt: 0.94, cm: 4, l: 4,
      },
      {
        i: 6, n: "Cargo.toml", p: "Cargo.toml", g: "core/engine", cat: "data",
        ft: "toml", fam: "toml", loc: 110, sc: 0, kc: [0, 0, 0, 0, 0],
        bt: 0.0, mt: 0.99, cm: 22, l: 0,
      },
    ],
    edges: [],
  };

  // Verify all 4 axes & 4 layout modes produce rich geometry and valid hitTest hits
  for (const axis of ["categories", "subsystems", "languages", "entities"]) {
    for (const mode of ["silhouette", "wiggle", "stacked", "normalized"]) {
      const ctx = createRichMockCanvasCtx();
      const state = {
        riverAxis: axis,
        riverMode: mode,
        riverSoloId: null,
        hoverBucket: null,
        hoverSeries: null,
        timeT: 0.85,
        activeCats: { code: true, test: true, doc: true, data: true, other: true },
      };
      const ctrl = fakeWindow.AtlasViews.code_river(ctx, 960, 440, sampleDs, state, pal);
      assert.equal(typeof ctrl.hitTest, "function", `${axis}/${mode}: missing hitTest`);
      assert.equal(typeof ctrl.scrubToX, "function", `${axis}/${mode}: missing scrubToX`);
      assert.ok(ctx.ops.length > 30, `${axis}/${mode}: expected draw operations`);
      assert.ok(ctrl.layout.S >= 2, `${axis}/${mode}: expected >=2 series, got ${ctrl.layout.S}`);
      assert.ok(ctrl.layout.N >= 14 && ctrl.layout.N <= 22, `${axis}/${mode}: expected 14..22 buckets`);

      // Probe river body for valid stream hits with anchor, tip, structuredTip, and seriesId
      let streamHit = null;
      for (let gx = 160; gx <= 860 && !streamHit; gx += 70) {
        for (let gy = 110; gy <= 330 && !streamHit; gy += 18) {
          const h = ctrl.hitTest(gx, gy);
          if (h && h.seriesId && h.structuredTip && h.tip) streamHit = h;
        }
      }
      assert.ok(streamHit, `${axis}/${mode}: expected valid hitTest hit on a river ribbon`);
      assert.ok(streamHit.anchor.w > 0 && streamHit.anchor.h > 0);
      assert.ok(streamHit.structuredTip.rows.length > 0);

      // Click stream -> solo; click same stream -> unsolo; click empty -> unsolo
      assert.equal(ctrl.onClick(streamHit), true);
      assert.equal(state.riverSoloId, streamHit.seriesId);
      assert.equal(ctrl.onClick(streamHit), true);
      assert.equal(state.riverSoloId, null);
      ctrl.onClick(streamHit);
      assert.equal(state.riverSoloId, streamHit.seriesId);
      assert.equal(ctrl.onClick(null), true);
      assert.equal(state.riverSoloId, null);

      // scrubToX updates state.timeT across [0, 1]
      const tLeft = ctrl.scrubToX(ctrl.scrubRect.x);
      const tMid = ctrl.scrubToX(ctrl.scrubRect.x + ctrl.scrubRect.w * 0.5);
      const tRight = ctrl.scrubToX(ctrl.scrubRect.x + ctrl.scrubRect.w);
      assert.equal(tLeft, 0);
      assert.ok(Math.abs(tMid - 0.5) < 1e-6);
      assert.equal(tRight, 1);
      assert.equal(state.timeT, 1);
    }
  }

  // Degenerate 0-span repo (minTs === maxTs, all bt === 0) must still render non-empty river!
  const zeroSpanDs = {
    ...sampleDs,
    timeSpan: { minTs: 1735689600, maxTs: 1735689600 },
    files: sampleDs.files.map((f) => ({ ...f, bt: 0, mt: 0 })),
  };
  const zeroCtx = createRichMockCanvasCtx();
  const zeroCtrl = fakeWindow.AtlasViews.code_river(
    zeroCtx,
    900,
    420,
    zeroSpanDs,
    { riverAxis: "categories", riverMode: "silhouette", timeT: 1 },
    pal
  );
  assert.ok(zeroCtrl.layout.S >= 3 && zeroCtrl.layout.N >= 14);
  const zeroHit = zeroCtrl.hitTest(450, 220);
  assert.ok(zeroHit && zeroHit.structuredTip && zeroHit.structuredTip.total > 0);

  // Fallback path when global.CodeRiver is absent still renders and hit-tests cleanly
  const fbWindow = {};
  const fbSandbox = { ...sandbox, window: fbWindow, globalThis: fbWindow };
  vm.runInNewContext(viewsDSrc, fbSandbox, { filename: "atlas_views_d.js" });
  const fbCtx = createRichMockCanvasCtx();
  const fbState = { riverAxis: "languages", riverMode: "stacked", timeT: 0.5 };
  const fbCtrl = fbWindow.AtlasViews.code_river(fbCtx, 800, 400, sampleDs, fbState, pal);
  assert.ok(fbCtx.ops.length > 10);
  const fbHit = fbCtrl.hitTest(400, 240);
  assert.ok(fbHit && fbHit.tip && fbHit.structuredTip);
  assert.ok(Math.abs(fbCtrl.scrubToX(fbCtrl.scrubRect.x + fbCtrl.scrubRect.w * 0.25) - 0.25) < 1e-6);
});
