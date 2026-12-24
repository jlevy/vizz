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

test("registerDefaultDescriptors() catalogs all 13 atlas + 6 Mathlib4 plates with clean maturity & profile separation", () => {
  const reg = PlateRegistry.registerDefaultDescriptors();
  const all = reg.list();
  assert.equal(all.length, 19, "expected 13 atlas + 6 mathlib4 = 19 default plates");
  assert.equal(PlateRegistry.DEFAULT_PLATE_DESCRIPTORS.length, 19);

  const atlasPlates = reg.list({ surface: "atlas" });
  const mathlibPlates = reg.list({ surface: "mathlib4" });
  assert.equal(atlasPlates.length, 13, "expected 13 atlas plates");
  assert.equal(mathlibPlates.length, 6, "expected 6 mathlib4 plates");

  // Every plate has valid maturity, category, non-empty title/description/badge
  const corePlates = reg.list({ maturity: "core" });
  const expPlates = reg.list({ maturity: "experimental" });
  assert.ok(corePlates.length >= 8, "expected graduated core plates");
  assert.ok(expPlates.length >= 4, "expected experimental plates");
  assert.equal(corePlates.length + expPlates.length, 19);

  // Profile filtering: non-mathlib repo sees 13 universal atlas plates; mathlib repo sees all 19
  assert.equal(reg.list({ profile: "rust_workspace" }).length, 13);
  assert.equal(reg.list({ profile: "multi_lang_monorepo" }).length, 13);
  assert.equal(reg.list({ profile: "generic_repo" }).length, 13);
  assert.equal(reg.list({ profile: "lean4_mathlib" }).length, 19);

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

test("DEFAULT_PLATE_DESCRIPTORS matches all 13 atlas_app.js and 6 mathlib4_app.js plate IDs and render resolves 5-arg vs 6-arg hoverState", () => {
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
  assert.equal(atlasIds.length, 13);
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
