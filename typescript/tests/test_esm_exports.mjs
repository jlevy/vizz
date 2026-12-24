// Deterministic Node ESM <-> CJS export parity contract tests for @vizz/web-kit.
// Verifies 1:1 named export parity between every standalone .js UMD module and its
// .mjs ESM facade, dual CJS/ESM index barrel parity, conditional package.json subpath
// exports (JS + .d.ts + .d.mts + CSS), and zero globalThis pollution.

import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TS_ROOT = path.resolve(__dirname, "..");

const MODULES = [
  { name: "VizDoc", file: "vizdoc", subpath: "@vizz/web-kit/vizdoc", exportKey: "./vizdoc" },
  { name: "VizCanvas", file: "viz_canvas", subpath: "@vizz/web-kit/viz-canvas", exportKey: "./viz-canvas" },
  { name: "AtlasShell", file: "atlas_shell", subpath: "@vizz/web-kit/atlas-shell", exportKey: "./atlas-shell" },
  {
    name: "PlateRegistry",
    file: "plate_registry",
    subpath: "@vizz/web-kit/plate-registry",
    exportKey: "./plate-registry",
  },
  { name: "CodeRiver", file: "code_river", subpath: "@vizz/web-kit/code-river", exportKey: "./code-river" },
  {
    name: "TooltipDock",
    file: "tooltip_dock",
    subpath: "@vizz/web-kit/tooltip-dock",
    exportKey: "./tooltip-dock",
  },
  {
    name: "CanvasMotion",
    file: "canvas_motion",
    subpath: "@vizz/web-kit/canvas-motion",
    exportKey: "./canvas-motion",
  },
];

const CSS_EXPORTS = [
  "./styles/tokens.css",
  "./styles/layout.css",
  "./styles/components.css",
  "./atlas.css",
];

test("every .mjs facade has exact 1:1 named export key and reference parity with its .js UMD module", async () => {
  for (const spec of MODULES) {
    const cjs = require(`../src/${spec.file}.js`);
    const esm = await import(`../src/${spec.file}.mjs`);

    const cjsKeys = Object.keys(cjs).sort();
    const esmKeys = Object.keys(esm)
      .filter((k) => k !== "default")
      .sort();

    assert.ok(cjsKeys.length > 0, `${spec.file}.js must expose non-empty exports`);
    assert.deepEqual(
      esmKeys,
      cjsKeys,
      `Named export keys diverged between ${spec.file}.js and ${spec.file}.mjs`
    );
    assert.strictEqual(
      esm.default,
      cjs,
      `${spec.file}.mjs default export must reference the exact CJS module object`
    );

    for (const key of cjsKeys) {
      assert.strictEqual(
        esm[key],
        cjs[key],
        `${spec.file}.mjs named export "${key}" must strictly equal ${spec.file}.js["${key}"]`
      );
    }
  }
});

test("index.mjs and index.js barrels expose all seven modules with exact ESM <-> CJS parity", async () => {
  const esmBarrel = await import("../src/index.mjs");
  const cjsBarrel = require("../src/index.js");
  const expectedNames = MODULES.map((m) => m.name).sort();
  const actualNamed = Object.keys(esmBarrel)
    .filter((k) => k !== "default")
    .sort();
  const actualDefault = Object.keys(esmBarrel.default).sort();
  const actualCjs = Object.keys(cjsBarrel).sort();

  assert.deepEqual(actualNamed, expectedNames, "index.mjs named exports must match the 7 core modules");
  assert.deepEqual(actualDefault, expectedNames, "index.mjs default keys must match the 7 core modules");
  assert.deepEqual(actualCjs, expectedNames, "index.js CJS exports must match the 7 core modules");
  assert.strictEqual(
    esmBarrel.default,
    cjsBarrel,
    "index.mjs default export must strictly equal index.js CJS barrel object"
  );
  assert.equal(
    Object.prototype.hasOwnProperty.call(cjsBarrel, "default"),
    false,
    "index.js CJS barrel must be a plain module object without phantom .default"
  );
  assert.equal(
    Object.prototype.hasOwnProperty.call(cjsBarrel, "__esModule"),
    false,
    "index.js CJS barrel must not carry ESM namespace __esModule marker"
  );

  for (const spec of MODULES) {
    const esm = await import(`../src/${spec.file}.mjs`);
    assert.strictEqual(esmBarrel[spec.name], esm.default, `barrel.${spec.name} must equal ${spec.file}.mjs default`);
    assert.strictEqual(
      esmBarrel.default[spec.name],
      esm.default,
      `barrel.default.${spec.name} must equal ${spec.file}.mjs default`
    );
    assert.strictEqual(
      cjsBarrel[spec.name],
      esm.default,
      `cjsBarrel.${spec.name} must equal ${spec.file}.mjs default`
    );
  }
});

test("package.json self-referenced exports resolve cleanly in both Node ESM and CJS with split declarations", async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(TS_ROOT, "package.json"), "utf8"));
  assert.equal(pkg.name, "@vizz/web-kit");
  assert.equal(pkg.private, true);
  assert.deepEqual(pkg.sideEffects, ["**/*.css"]);
  assert.equal(pkg.main, "./src/index.js");
  assert.deepEqual(pkg.dependencies, {}, "@vizz/web-kit must have zero runtime dependencies");

  const pkgBarrelEsm = await import("@vizz/web-kit");
  const pkgBarrelCjs = require("@vizz/web-kit");
  const fileBarrelEsm = await import("../src/index.mjs");
  const fileBarrelCjs = require("../src/index.js");

  assert.strictEqual(pkgBarrelEsm.default, fileBarrelEsm.default);
  assert.strictEqual(pkgBarrelCjs, fileBarrelCjs);
  assert.strictEqual(
    pkgBarrelCjs,
    pkgBarrelEsm.default,
    'require("@vizz/web-kit") must strictly equal (await import("@vizz/web-kit")).default'
  );
  assert.deepEqual(
    Object.keys(pkgBarrelCjs).sort(),
    Object.keys(pkgBarrelEsm)
      .filter((k) => k !== "default")
      .sort(),
    'require("@vizz/web-kit") keys must match import("@vizz/web-kit") named exports'
  );

  // Verify every JS export entry splits conditional ESM (.d.mts/.mjs) and CJS (.d.ts/.js) targets on disk.
  const jsExportKeys = [".", ...MODULES.map((m) => m.exportKey)];
  for (const key of jsExportKeys) {
    const entry = pkg.exports[key];
    assert.equal(typeof entry, "object", `missing conditional export object for ${key}`);
    assert.ok(entry.import && typeof entry.import === "object", `${key}.import must be a conditional object`);
    assert.ok(entry.require && typeof entry.require === "object", `${key}.require must be a conditional object`);
    assert.match(entry.import.types, /\.d\.mts$/, `${key}.import.types must point to a .d.mts ESM declaration`);
    assert.match(entry.import.default, /\.mjs$/, `${key}.import.default must point to a .mjs ESM module`);
    assert.match(entry.require.types, /\.d\.ts$/, `${key}.require.types must point to a .d.ts CJS declaration`);
    assert.match(entry.require.default, /\.js$/, `${key}.require.default must point to a .js CJS module`);
    for (const relTarget of [
      entry.import.types,
      entry.import.default,
      entry.require.types,
      entry.require.default,
    ]) {
      const absTarget = path.resolve(TS_ROOT, relTarget);
      assert.ok(fs.existsSync(absTarget), `Export target missing on disk for ${key}: ${relTarget}`);
    }
  }

  for (const spec of MODULES) {
    const pkgEsm = await import(spec.subpath);
    const fileEsm = await import(`../src/${spec.file}.mjs`);
    const pkgCjs = require(spec.subpath);
    assert.strictEqual(pkgEsm.default, fileEsm.default, `ESM subpath ${spec.subpath} mismatch`);
    assert.strictEqual(pkgCjs, fileEsm.default, `CJS subpath ${spec.subpath} mismatch`);
    assert.strictEqual(pkgBarrelCjs[spec.name], pkgCjs, `CJS barrel.${spec.name} mismatch`);
    assert.strictEqual(pkgBarrelEsm[spec.name], pkgEsm.default, `ESM barrel.${spec.name} mismatch`);
  }

  for (const cssSubpath of CSS_EXPORTS) {
    const targetRel = pkg.exports[cssSubpath];
    assert.equal(typeof targetRel, "string", `missing CSS export ${cssSubpath} in package.json`);
    const absPath = path.resolve(TS_ROOT, targetRel);
    assert.ok(fs.existsSync(absPath), `CSS export target missing on disk: ${targetRel}`);
    assert.ok(fs.statSync(absPath).size > 0, `CSS export target is empty: ${targetRel}`);
  }
});

test("importing all ESM facades and requiring CJS barrels causes zero globalThis pollution", async () => {
  require("../src/index.js");
  require("@vizz/web-kit");
  await import("../src/index.mjs");
  for (const spec of MODULES) {
    await import(`../src/${spec.file}.mjs`);
    assert.strictEqual(
      globalThis[spec.name],
      undefined,
      `Importing ${spec.file}.mjs must not pollute globalThis.${spec.name}`
    );
  }
});

test("every .mjs facade executes core functionality cleanly via named ESM imports", async () => {
  const { buildDisplayList, SCHEMA_VERSION } = await import("@vizz/web-kit/vizdoc");
  const { oklchToHex, contrastRatio } = await import("@vizz/web-kit/viz-canvas");
  const { createThemeController, DEFAULT_THEME_STORAGE_KEY } = await import("@vizz/web-kit/atlas-shell");
  const {
    createPlateRegistry,
    registerDefaultDescriptors,
    createPlateRenderer,
    DEFAULT_PLATE_DESCRIPTORS,
    defaultLayoutKey,
    defaultPalKey,
  } = await import("@vizz/web-kit/plate-registry");
  const { computeRiverLayout } = await import("@vizz/web-kit/code-river");
  const { computeDockSlot } = await import("@vizz/web-kit/tooltip-dock");
  const { createCubicBezier, parseCssMs } = await import("@vizz/web-kit/canvas-motion");

  const dl = buildDisplayList({ id: "esm-1", name: "doc.md", path: "doc.md", kind: "doc" }, "# Title\n\nBody");
  assert.equal(dl.schema, SCHEMA_VERSION);

  const hex = oklchToHex(0.62, 0.14, 240);
  assert.match(hex, /^#[0-9a-f]{6}$/);
  assert.ok(contrastRatio("#ffffff", "#0f172a") > 12);

  const theme = createThemeController({ doc: null, storage: null });
  assert.equal(DEFAULT_THEME_STORAGE_KEY, "vizz-atlas-theme");
  assert.equal(theme.getTheme(), "light");
  theme.dispose();

  const plateReg = createPlateRegistry();
  registerDefaultDescriptors(plateReg);
  assert.equal(plateReg.count(), DEFAULT_PLATE_DESCRIPTORS.length);
  assert.ok(plateReg.count() >= 19, "default descriptors should register all built-in plates");
  assert.equal(typeof defaultLayoutKey({ id: "p1" }, {}, { w: 400, h: 240 }), "string");
  assert.equal(typeof defaultPalKey({ isDark: false, surface: "#ffffff" }), "string");

  const makeMockCtx = () => ({
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    save() {},
    restore() {},
    setTransform() {},
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    drawImage() {},
  });
  let layoutCalls = 0;
  let baseCalls = 0;
  let overlayCalls = 0;
  const renderer = createPlateRenderer(
    {
      computeLayout(data, _state, dims) {
        layoutCalls += 1;
        return { id: data.id, w: dims.w, h: dims.h };
      },
      paintBase(baseCtx, layout) {
        baseCalls += 1;
        baseCtx.fillRect(0, 0, layout.w, layout.h);
      },
      paintOverlay(overlayCtx, layout, hover) {
        overlayCalls += 1;
        if (hover && hover.active) overlayCtx.strokeRect(0, 0, layout.w, layout.h);
      },
    },
    {
      surfaceFactory: (physW, physH) => {
        const offCtx = makeMockCtx();
        return {
          width: physW,
          height: physH,
          getContext(kind) {
            return kind === "2d" ? offCtx : null;
          },
        };
      },
    }
  );
  const stageCtx = makeMockCtx();
  const data = { id: "esm-smoke-plate" };
  const pal = { isDark: false, surface: "#ffffff" };
  const frame1 = renderer.render(stageCtx, data, {}, { w: 400, h: 240, dpr: 2 }, pal, { active: false });
  const frame2 = renderer.render(stageCtx, data, {}, { w: 400, h: 240, dpr: 2 }, pal, { active: true });
  assert.equal(frame1.layoutHit, false);
  assert.equal(frame1.baseHit, false);
  assert.equal(frame2.layoutHit, true);
  assert.equal(frame2.baseHit, true);
  assert.equal(layoutCalls, 1);
  assert.equal(baseCalls, 1);
  assert.equal(overlayCalls, 2);
  renderer.dispose();
  assert.equal(renderer.isDisposed(), true);

  const layout = computeRiverLayout([{ id: "s1", label: "S1", color: "#2563eb", values: [1, 2, 3] }], "stacked");
  assert.equal(layout.S, 1);
  assert.equal(layout.N, 3);

  const slot = computeDockSlot({
    stageRect: { left: 0, top: 0, right: 1200, bottom: 700 },
    panelW: 320,
    panelH: 180,
    pointer: { x: 100, y: 200 },
    viewport: { w: 1280, h: 800 },
    plateId: "esm-smoke",
  });
  assert.equal(slot.side, "right");

  const ease = createCubicBezier(0.25, 0.1, 0.25, 1.0);
  assert.equal(ease(0), 0);
  assert.equal(ease(1), 1);
  assert.equal(parseCssMs("0.18s", 0), 180);
});
