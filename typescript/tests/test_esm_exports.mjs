// Deterministic Node ESM <-> CJS export parity contract tests for @vizz/web-kit.
// Verifies 1:1 named export parity between every standalone .js UMD module and its
// .mjs ESM facade, index.mjs barrel completeness, package.json subpath exports
// (JS + CSS), and zero globalThis pollution.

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
  { name: "VizDoc", file: "vizdoc", subpath: "@vizz/web-kit/vizdoc" },
  { name: "VizCanvas", file: "viz_canvas", subpath: "@vizz/web-kit/viz-canvas" },
  { name: "AtlasShell", file: "atlas_shell", subpath: "@vizz/web-kit/atlas-shell" },
  { name: "PlateRegistry", file: "plate_registry", subpath: "@vizz/web-kit/plate-registry" },
  { name: "CodeRiver", file: "code_river", subpath: "@vizz/web-kit/code-river" },
  { name: "TooltipDock", file: "tooltip_dock", subpath: "@vizz/web-kit/tooltip-dock" },
  { name: "CanvasMotion", file: "canvas_motion", subpath: "@vizz/web-kit/canvas-motion" },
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

test("index.mjs barrel exposes all seven modules as named and default exports with exact identity", async () => {
  const barrel = await import("../src/index.mjs");
  const expectedNames = MODULES.map((m) => m.name).sort();
  const actualNamed = Object.keys(barrel)
    .filter((k) => k !== "default")
    .sort();
  const actualDefault = Object.keys(barrel.default).sort();

  assert.deepEqual(actualNamed, expectedNames, "index.mjs named exports must match the 6 core modules");
  assert.deepEqual(actualDefault, expectedNames, "index.mjs default keys must match the 6 core modules");

  for (const spec of MODULES) {
    const esm = await import(`../src/${spec.file}.mjs`);
    assert.strictEqual(barrel[spec.name], esm.default, `barrel.${spec.name} must equal ${spec.file}.mjs default`);
    assert.strictEqual(
      barrel.default[spec.name],
      esm.default,
      `barrel.default.${spec.name} must equal ${spec.file}.mjs default`
    );
  }
});

test("package.json self-referenced exports resolve cleanly in both Node ESM and CJS", async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(TS_ROOT, "package.json"), "utf8"));
  assert.equal(pkg.name, "@vizz/web-kit");
  assert.deepEqual(pkg.dependencies, {}, "@vizz/web-kit must have zero runtime dependencies");

  const pkgBarrel = await import("@vizz/web-kit");
  const fileBarrel = await import("../src/index.mjs");
  assert.strictEqual(pkgBarrel.default, fileBarrel.default);

  for (const spec of MODULES) {
    const pkgEsm = await import(spec.subpath);
    const fileEsm = await import(`../src/${spec.file}.mjs`);
    const pkgCjs = require(spec.subpath);
    assert.strictEqual(pkgEsm.default, fileEsm.default, `ESM subpath ${spec.subpath} mismatch`);
    assert.strictEqual(pkgCjs, fileEsm.default, `CJS subpath ${spec.subpath} mismatch`);
  }

  for (const cssSubpath of CSS_EXPORTS) {
    const targetRel = pkg.exports[cssSubpath];
    assert.equal(typeof targetRel, "string", `missing CSS export ${cssSubpath} in package.json`);
    const absPath = path.resolve(TS_ROOT, targetRel);
    assert.ok(fs.existsSync(absPath), `CSS export target missing on disk: ${targetRel}`);
    assert.ok(fs.statSync(absPath).size > 0, `CSS export target is empty: ${targetRel}`);
  }
});

test("importing all ESM facades and barrel causes zero globalThis pollution", async () => {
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
