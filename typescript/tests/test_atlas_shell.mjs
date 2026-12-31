import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Shell = require("../src/atlas_shell.js");
const TD = require("../src/tooltip_dock.js");
const VC = require("../src/viz_canvas.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(__dirname, "..", "src");

function createFakeEventTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      const set = listeners.get(type);
      if (set) set.delete(fn);
    },
    dispatch(type, ev = {}) {
      const set = listeners.get(type);
      if (!set) return;
      for (const fn of Array.from(set)) fn(ev);
    },
    listenerCount(type) {
      return listeners.has(type) ? listeners.get(type).size : 0;
    },
  };
}

function createFakeDoc(initialTheme = "light", cssTokens = {}) {
  const attrs = new Map();
  if (initialTheme) attrs.set("data-theme", initialTheme);
  const dataset = {};
  if (initialTheme) dataset.theme = initialTheme;

  const defaultView = createFakeEventTarget();
  const documentElement = {
    dataset,
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    setAttribute(name, val) {
      attrs.set(name, String(val));
      if (name === "data-theme") dataset.theme = String(val);
    },
  };
  defaultView.getComputedStyle = () => ({
    getPropertyValue(prop) {
      const mode = documentElement.dataset.theme || "light";
      const table = cssTokens[mode] || cssTokens;
      return table && typeof table[prop] === "string" ? table[prop] : "";
    },
  });
  return {
    documentElement,
    defaultView,
  };
}

function createFakePanel(width = 480, height = 240) {
  const target = createFakeEventTarget();
  const classes = new Set();
  const style = { transform: "" };
  const dataset = {};
  const panel = {
    ...target,
    style,
    dataset,
    offsetWidth: width,
    offsetHeight: height,
    classList: {
      add(c) {
        classes.add(c);
      },
      remove(c) {
        classes.delete(c);
      },
      contains(c) {
        return classes.has(c);
      },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) {
          classes.add(c);
        } else {
          classes.delete(c);
        }
        return classes.has(c);
      },
    },
    getBoundingClientRect() {
      const m = /translate3d\((-?\d+(?:\.\d+)?)px,\s*(-?\d+(?:\.\d+)?)px/.exec(style.transform);
      const x = m ? parseFloat(m[1]) : 0;
      const y = m ? parseFloat(m[2]) : 0;
      return { left: x, top: y, right: x + width, bottom: y + height, width, height };
    },
  };
  return panel;
}

// ── 1. Module Isolation & Exports ──────────────────────────────────────────

test("AtlasShell exports clean standalone API without polluting globalThis", () => {
  assert.equal(globalThis.AtlasShell, undefined, "Node require must not pollute globalThis");
  for (const fn of [
    "createThemeController",
    "createContentLoader",
    "createDockController",
    "createPlaybackController",
  ]) {
    assert.equal(typeof Shell[fn], "function", `missing export ${fn}`);
  }
  assert.equal(Shell.DEFAULT_MAX_CACHE_ENTRIES, 128);
  assert.equal(typeof Shell.DEFAULT_THEME_STORAGE_KEY, "string");
});

// ── 2. CSS Layer Integrity, Motion Tokens & Typography Design System ───────

test("CSS layers concatenate byte-for-byte into atlas.css and satisfy motion + typography invariants", () => {
  const tokens = fs.readFileSync(path.join(SRC_DIR, "styles", "tokens.css"), "utf8");
  const layout = fs.readFileSync(path.join(SRC_DIR, "styles", "layout.css"), "utf8");
  const components = fs.readFileSync(path.join(SRC_DIR, "styles", "components.css"), "utf8");
  const atlas = fs.readFileSync(path.join(SRC_DIR, "atlas.css"), "utf8");

  // Exact byte-for-byte concatenation parity
  assert.equal(
    tokens + layout + components,
    atlas,
    "atlas.css must be byte-for-byte equal to styles/tokens.css + styles/layout.css + styles/components.css"
  );

  // Layer ownership checks
  for (const tok of [
    ":root",
    '[data-theme="dark"]',
    "--font-sans:",
    "--font-serif:",
    "--font-mono:",
    "--font-sans-ex-height:",
    "--label-caps-scale:",
    "--label-font-size:",
    "--mono-block-font-size-adjust:",
    "--weight-normal:",
    "--weight-medium:",
    "--weight-bold:",
    "--mb-sans-light-weight:",
    "--mb-prose-body-weight:",
    "--mb-prose-heading-weight:",
    "--mb-prose-bold-weight:",
    "--mb-mono-body-weight:",
    "--mb-mono-bold-weight:",
    "--space-1:",
    "--radius-chrome:",
    "--shadow-md:",
    "--transition-fast:",
    "--motion-reveal:",
    "--transition-theme:",
    "--viz-hover-duration:",
    "--viz-hover-ease:",
    "--viz-layout-duration:",
    "--viz-layout-ease:",
    "--viz-data-mark-hover-filter:",
  ]) {
    assert.ok(tokens.includes(tok), `tokens.css missing ${tok}`);
  }
  for (const sel of [".deck", ".deck-row", ".hero", ".dist-box", ".jump-strip", ".plates-stack", ".plate-stage"]) {
    assert.ok(layout.includes(sel), `layout.css missing ${sel}`);
  }
  for (const sel of [
    ".btn",
    ".cat-pill",
    ".badge",
    ".seg-btn",
    ".hover-panel",
    ".hover-thumb-col",
    ".hover-text-col",
    ".modal-bg",
    ".modal-head",
    ".reader-card",
    ".reader-head",
    ".reader-body",
    ".reader-minimap-col",
    ".reader-ribbon-host",
    ".md-reader",
    ".tok-keyword",
    "prefers-reduced-motion: reduce",
  ]) {
    assert.ok(components.includes(sel), `components.css missing ${sel}`);
  }

  // Zero hardcoded non-zero transition ms/s outside :root and prefers-reduced-motion
  const noComments = atlas.replace(/\/\*[\s\S]*?\*\//g, "");
  const noRoot = noComments.replace(/:root\s*\{[^}]*\}/g, "");
  const noReduce = noRoot.replace(
    /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\}\s*\}/g,
    ""
  );
  for (const m of noReduce.matchAll(/transition\s*:([^;]+);/g)) {
    const val = m[1];
    const bad = val.match(/(?<![A-Za-z0-9_-])(?:[1-9]\d*(?:\.\d+)?|0\.\d+)(?:ms|s)\b/g) || [];
    assert.deepEqual(bad, [], `hardcoded transition duration found: transition:${val}`);
  }

  // Every :hover rule must have a transition declared on its base/target selector
  const blocks = new Map();
  for (const m of noComments.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
    const selList = m[1];
    const body = m[2];
    for (const part of selList.split(",")) {
      const k = part.trim();
      blocks.set(k, (blocks.get(k) || "") + "\n" + body);
    }
  }
  for (const sel of blocks.keys()) {
    if (!sel.includes(":hover")) continue;
    const base = sel.replace(/:hover\b/g, "").trim();
    const target = base.includes(" ") ? base.split(/\s+/).at(-1) : base;
    assert.ok(
      (blocks.get(target) || "").includes("transition"),
      `Hover selector "${sel}" target "${target}" lacks a base transition declaration`
    );
  }

  // Every --space-1..--space-6 token defined in tokens.css is actively wired in layout.css
  for (let i = 1; i <= 6; i++) {
    assert.ok(tokens.includes(`--space-${i}:`), `tokens.css missing --space-${i}`);
    assert.ok(layout.includes(`var(--space-${i})`), `layout.css must use var(--space-${i})`);
  }

  // Narrow-screen compact framing & stacked reader border cleanup
  assert.ok(
    /@media\s*\(max-width:\s*640px\)\s*\{[\s\S]*\.deck-row[\s\S]*\.page[\s\S]*\.plate-head/.test(layout),
    "layout.css must include @media (max-width: 640px) compact horizontal padding"
  );
  const readerMainBaseIdx = components.indexOf(".reader-main {");
  const readerMainNarrowMatch = /@media\s*\(max-width:\s*720px\)\s*\{\s*\.reader-main\s*\{[^}]*border-right:\s*0/.exec(
    components
  );
  assert.ok(
    readerMainNarrowMatch && readerMainNarrowMatch.index > readerMainBaseIdx,
    "components.css must clear .reader-main border-right in @media (max-width: 720px) after the base rule"
  );

  // Interactive controls covered by :focus-visible outline
  const focusVisibleBlock = /:is\(([\s\S]*?)\):focus-visible/.exec(components);
  assert.ok(focusVisibleBlock, "components.css must declare :is(...):focus-visible");
  for (const sel of [
    ".rail-mode-btn",
    ".rail-icon-btn",
    ".rail-zbtn",
    ".ht-unpin-btn",
    ".minimap-lod-sel",
  ]) {
    assert.ok(
      focusVisibleBlock[1].includes(sel),
      `:focus-visible selector list missing ${sel}`
    );
  }

  // Typography invariant: MetaBrowser Public default, zero -webkit-font-smoothing: antialiased,
  // zero hardcoded numeric font-weight literals outside :root, sans for data, serif for .md-reader docs.
  assert.ok(
    !noComments.includes("-webkit-font-smoothing"),
    "atlas.css must not set -webkit-font-smoothing (thins regular strokes on macOS)"
  );
  const rawWeights = noRoot.match(/font-weight\s*:\s*\d+/g) || [];
  assert.deepEqual(
    rawWeights,
    [],
    `hardcoded numeric font-weight literals outside :root: ${rawWeights.join(", ")}`
  );
  const heroP = /\.hero p\s*\{([^}]*)\}/.exec(atlas);
  const readerTitle = /\.reader-title\s*\{([^}]*)\}/.exec(atlas);
  const mdReader = /\.md-reader\s*\{([^}]*)\}/.exec(atlas);
  assert.ok(heroP && heroP[1].includes("var(--font-sans)") && !heroP[1].includes("var(--font-serif)"));
  assert.ok(readerTitle && readerTitle[1].includes("var(--font-sans)") && !readerTitle[1].includes("var(--font-serif)"));
  assert.ok(mdReader && mdReader[1].includes("var(--font-serif)"));
  assert.ok(
    tokens.includes("Public Sans") && tokens.includes("Gelasio") && tokens.includes("Google Sans Code"),
    "tokens.css must default to MetaBrowser's Public fontset (Public Sans, Gelasio, Google Sans Code)"
  );
});

// ── 3–5. createThemeController ─────────────────────────────────────────────

test("createThemeController toggles light/dark, reads live CSS palette, and notifies subscribers", () => {
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  const doc = createFakeDoc("light", {
    light: {
      "--surface": "#ffffff",
      "--surface-raised": "#f9fafb",
      "--bg": "#fafafa",
      "--border": "#e3e3e3",
      "--border-strong": "#d1d5db",
      "--border-subtle": "#ececec",
      "--text": "#121212",
      "--text-sec": "#384252",
      "--text-muted": "#6b7280",
      "--accent": "#1474b8",
      "--code-bg": "#f1f4f8",
      "--font-sans": '"Source Sans 3 Variable", sans-serif',
      "--font-serif": '"PT Serif", serif',
      "--font-mono": 'ui-monospace, monospace',
    },
    dark: {
      "--surface": "#1f232d",
      "--surface-raised": "#1b1e27",
      "--bg": "#15171e",
      "--border": "#373d48",
      "--border-strong": "#49515f",
      "--border-subtle": "#2a303c",
      "--text": "#e7ebef",
      "--text-sec": "#b9c0cb",
      "--text-muted": "#a4acb7",
      "--accent": "#68b5f8",
      "--code-bg": "#262b36",
      "--font-sans": '"Source Sans 3 Variable", sans-serif',
      "--font-serif": '"PT Serif", serif',
      "--font-mono": 'ui-monospace, monospace',
    },
  });

  const events = [];
  const ctrl = Shell.createThemeController({
    doc,
    storageKey: "test-theme",
    storage,
    onChange: (theme, pal) => events.push({ theme, isDark: pal.isDark, surface: pal.surface }),
  });

  assert.equal(ctrl.getTheme(), "light");
  assert.equal(ctrl.isDark(), false);
  assert.equal(doc.documentElement.dataset.theme, "light");

  const lightPal = ctrl.readPalette();
  for (const key of [
    "isDark",
    "surface",
    "surfaceRaised",
    "bg",
    "border",
    "borderStrong",
    "borderSubtle",
    "text",
    "textMeta",
    "textMuted",
    "accent",
    "codeBg",
    "fontSans",
    "fontSerif",
    "fontMono",
  ]) {
    assert.notEqual(lightPal[key], undefined, `readPalette missing key ${key}`);
  }
  assert.equal(lightPal.isDark, false);
  assert.equal(lightPal.surface, "#ffffff");
  assert.ok(lightPal.fontSans.includes("Source Sans"));
  assert.ok(lightPal.fontSerif.includes("PT Serif"));

  // Additional subscriber + toggle button
  const subEvents = [];
  const unsub = ctrl.subscribe((theme) => subEvents.push(theme));
  const btn = { ...createFakeEventTarget(), textContent: "" };
  ctrl.bindToggleButton(btn);
  assert.equal(btn.textContent, "☾ Dark");

  assert.equal(ctrl.toggle(), "dark");
  assert.equal(doc.documentElement.dataset.theme, "dark");
  assert.equal(doc.documentElement.getAttribute("data-theme"), "dark");
  assert.equal(store.get("test-theme"), "dark");
  assert.equal(btn.textContent, "☀ Light");
  assert.deepEqual(events, [{ theme: "dark", isDark: true, surface: "#1f232d" }]);
  assert.deepEqual(subEvents, ["dark"]);

  // Clicking bound button toggles back to light
  unsub();
  btn.dispatch("click");
  assert.equal(ctrl.getTheme(), "light");
  assert.equal(btn.textContent, "☾ Dark");
  assert.deepEqual(subEvents, ["dark"], "unsubscribed listener must not fire");
  assert.equal(events.length, 2);

  ctrl.dispose();
});

test("createThemeController survives throwing localStorage SecurityError and restores valid persisted theme", () => {
  const doc = createFakeDoc("light");
  const throwingStorage = {
    getItem() {
      const err = new Error("SecurityError: storage denied");
      err.name = "SecurityError";
      throw err;
    },
    setItem() {
      const err = new Error("SecurityError: storage denied");
      err.name = "SecurityError";
      throw err;
    },
  };

  const ctrl = Shell.createThemeController({
    doc,
    storageKey: "blocked-key",
    storage: throwingStorage,
  });
  assert.equal(ctrl.getTheme(), "light");
  assert.equal(ctrl.toggle(), "dark");
  assert.equal(doc.documentElement.dataset.theme, "dark");
  assert.equal(ctrl.readPalette().isDark, true);
  ctrl.dispose();

  // Persisted theme takes precedence on fresh initialization
  const doc2 = createFakeDoc("light");
  const persistedStorage = {
    getItem: (k) => (k === "saved-key" ? "dark" : null),
    setItem() {},
  };
  const ctrl2 = Shell.createThemeController({
    doc: doc2,
    storageKey: "saved-key",
    storage: persistedStorage,
  });
  assert.equal(ctrl2.getTheme(), "dark");
  assert.equal(doc2.documentElement.dataset.theme, "dark");
  ctrl2.dispose();
});

test("createThemeController dispose() removes DOM listeners and stops notifications", () => {
  const doc = createFakeDoc("light");
  const btn = { ...createFakeEventTarget(), textContent: "" };
  let calls = 0;

  const ctrl = Shell.createThemeController({
    doc,
    storageKey: "sync-key",
    storage: null,
    onChange: () => {
      calls++;
    },
  });
  ctrl.bindToggleButton(btn);
  assert.equal(doc.defaultView.listenerCount("storage"), 1);
  assert.equal(btn.listenerCount("click"), 1);

  // Cross-tab storage event updates theme before dispose
  doc.defaultView.dispatch("storage", { key: "sync-key", newValue: "dark" });
  assert.equal(ctrl.getTheme(), "dark");
  assert.equal(calls, 1);

  ctrl.dispose();
  ctrl.dispose(); // idempotent

  assert.equal(doc.defaultView.listenerCount("storage"), 0, "storage listener must be removed");
  assert.equal(btn.listenerCount("click"), 0, "toggle button listener must be removed");

  // Further toggles or storage events are no-ops after dispose
  ctrl.toggle();
  btn.dispatch("click");
  doc.defaultView.dispatch("storage", { key: "sync-key", newValue: "light" });
  assert.equal(calls, 1);
});

test("createThemeController normalizes real styles/tokens.css oklch(...) values to strict #rrggbb hex", () => {
  const tokensCss = fs.readFileSync(path.join(SRC_DIR, "styles", "tokens.css"), "utf8");
  const parseBlock = (regex) => {
    const m = regex.exec(tokensCss);
    assert.ok(m, `missing CSS block for ${regex}`);
    const out = {};
    for (const decl of m[1].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
      out[decl[1]] = decl[2].trim();
    }
    return out;
  };
  const lightTokens = parseBlock(/:root\s*\{([\s\S]*?)\n\}/);
  const darkTokens = parseBlock(/\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/);

  assert.ok(lightTokens["--warn"].startsWith("oklch("), "tokens.css --warn must be real oklch(...)");
  assert.ok(darkTokens["--danger"].startsWith("oklch("), "tokens.css dark --danger must be real oklch(...)");

  const hexKeys = [
    "surface",
    "surfaceRaised",
    "bg",
    "border",
    "borderStrong",
    "borderSubtle",
    "text",
    "textMeta",
    "textMuted",
    "accent",
    "accentSoft",
    "codeBg",
    "statusError",
    "statusWarn",
    "statusSuccess",
    "statusOk",
    "ftMd",
    "ftYaml",
    "ftCode",
  ];
  const hexRe = /^#[0-9a-f]{6}$/;

  // Run once standalone (built-in OKLab fallback) and once with globalThis.VizCanvas present
  for (const withVizCanvas of [false, true]) {
    const prevVc = globalThis.VizCanvas;
    if (withVizCanvas) globalThis.VizCanvas = VC;
    else delete globalThis.VizCanvas;
    try {
      const doc = createFakeDoc("light", { light: lightTokens, dark: darkTokens });
      const ctrl = Shell.createThemeController({ doc, storageKey: null });

      for (const mode of ["light", "dark"]) {
        ctrl.setTheme(mode, { persist: false });
        const pal = ctrl.readPalette();
        for (const k of hexKeys) {
          assert.match(
            pal[k],
            hexRe,
            `${mode} palette.${k} must be strict #rrggbb (withVizCanvas=${withVizCanvas}), got ${pal[k]}`
          );
          assert.ok(!pal[k].includes("oklch"), `${mode} palette.${k} must never leak raw oklch(...)`);
        }
        if (mode === "light") {
          assert.equal(pal.surface, "#ffffff");
          assert.equal(pal.accent, "#1474b8");
          assert.equal(pal.statusError, VC.oklchToHex(0.55, 0.2, 27.2));
          assert.equal(pal.statusWarn, VC.oklchToHex(0.54, 0.17, 50));
          assert.equal(pal.statusOk, VC.oklchToHex(0.51, 0.15, 149.18));
          assert.equal(pal.statusSuccess, pal.statusOk);
        } else {
          assert.equal(pal.surface, "#1f232d");
          assert.equal(pal.accent, "#68b5f8");
          assert.equal(pal.statusError, VC.oklchToHex(0.72, 0.18, 27.2));
          assert.equal(pal.statusWarn, VC.oklchToHex(0.78, 0.15, 50));
          assert.equal(pal.statusOk, "#4dbf6b");
        }
      }

      ctrl.dispose();
    } finally {
      if (prevVc === undefined) delete globalThis.VizCanvas;
      else globalThis.VizCanvas = prevVc;
    }
  }

  // Verify alternative CSS color formats (#rgb, rgb(), oklch units) and invalid-string fallback
  const edgeDoc = createFakeDoc("light", {
    light: {
      "--surface": "#abc",
      "--accent": "rgb(20, 116, 184)",
      "--warn": "oklch(0.6688 0.1588 57.96deg)",
      "--danger": "oklch(57.9% 53.5% 0.07556turn / 0.9)",
      "--ok": "rgb(22 162 73 / 80%)",
      "--border": "color-mix(in srgb, red 50%, blue)",
    },
  });
  const edgeCtrl = Shell.createThemeController({ doc: edgeDoc, storageKey: null });
  const edgePal = edgeCtrl.readPalette();
  assert.equal(edgePal.surface, "#aabbcc");
  assert.equal(edgePal.accent, "#1474b8");
  assert.equal(edgePal.statusWarn, "#db7706");
  assert.match(edgePal.statusError, hexRe);
  assert.equal(edgePal.statusOk, "#16a249");
  assert.equal(edgePal.border, Shell.DEFAULT_PALETTES.light.border);
  edgeCtrl.dispose();
});

test("createThemeController honors explicit defaultTheme over doc data-theme and releases bindToggleButton on unbind", () => {
  const doc = createFakeDoc("light");
  const ctrl = Shell.createThemeController({
    doc,
    storageKey: "pref-key",
    storage: { getItem: () => null, setItem() {} },
    defaultTheme: "dark",
  });
  assert.equal(ctrl.getTheme(), "dark");
  assert.equal(doc.documentElement.dataset.theme, "dark");

  // Persisted storage still beats explicit defaultTheme
  const doc2 = createFakeDoc("light");
  const ctrl2 = Shell.createThemeController({
    doc: doc2,
    storageKey: "pref-key",
    storage: { getItem: () => "light", setItem() {} },
    defaultTheme: "dark",
  });
  assert.equal(ctrl2.getTheme(), "light");
  ctrl2.dispose();

  // Unbinding a button detaches its listener immediately and is idempotent
  const btn = { ...createFakeEventTarget(), textContent: "" };
  const unbind = ctrl.bindToggleButton(btn);
  assert.equal(btn.listenerCount("click"), 1);
  assert.equal(btn.textContent, "☀ Light");

  unbind();
  unbind(); // idempotent
  assert.equal(btn.listenerCount("click"), 0);

  ctrl.toggle(); // dark -> light
  assert.equal(btn.textContent, "☀ Light", "unbound button label must not update");
  btn.dispatch("click");
  assert.equal(ctrl.getTheme(), "light", "unbound button click must not toggle theme");
  ctrl.dispose();
});

// ── 6–10. createContentLoader ──────────────────────────────────────────────

test("createContentLoader fetches live API paths with proper URI encoding and caches hits", async () => {
  const requestedUrls = [];
  const files = new Map([
    ["Mathlib/Algebra/αβγ.lean", "theorem greek : True := trivial\n"],
    ["docs/my spec.md", "# Spec Title\n"],
    ["reports/100% done.txt", "complete\n"],
  ]);

  const loader = Shell.createContentLoader({
    liveApiBase: "http://127.0.0.1:8765/api/",
    fetchFn: async (url) => {
      requestedUrls.push(url);
      const parsed = new URL(url);
      const rel = parsed.searchParams.get("path");
      if (files.has(rel)) {
        return { ok: true, status: 200, text: async () => files.get(rel) };
      }
      return { ok: false, status: 404, text: async () => "Not Found" };
    },
  });

  assert.equal(loader.stats().mode, "live");
  assert.equal(loader.stats().maxCacheEntries, 128);

  const greek = await loader.getText("Mathlib/Algebra/αβγ.lean");
  const spaced = await loader.getText("docs/my spec.md");
  const pct = await loader.getText("reports/100% done.txt");

  assert.equal(greek, "theorem greek : True := trivial\n");
  assert.equal(spaced, "# Spec Title\n");
  assert.equal(pct, "complete\n");

  assert.deepEqual(requestedUrls, [
    "http://127.0.0.1:8765/api/file?path=Mathlib%2FAlgebra%2F%CE%B1%CE%B2%CE%B3.lean",
    "http://127.0.0.1:8765/api/file?path=docs%2Fmy%20spec.md",
    "http://127.0.0.1:8765/api/file?path=reports%2F100%25%20done.txt",
  ]);

  assert.equal(loader.has("Mathlib/Algebra/αβγ.lean"), true);
  assert.equal(loader.getCached("Mathlib/Algebra/αβγ.lean"), greek);

  // Second fetch is served purely from LRU cache (zero extra fetchFn calls)
  const greek2 = await loader.getText("Mathlib/Algebra/αβγ.lean");
  assert.equal(greek2, greek);
  assert.equal(requestedUrls.length, 3);
  assert.equal(loader.stats().hits, 1);
  assert.equal(loader.stats().fetches, 3);
});

test("createContentLoader deduplicates concurrent in-flight fetches for the same path", async () => {
  let fetchCount = 0;
  let releaseFetch = null;

  const loader = Shell.createContentLoader({
    liveApiBase: "/api",
    fetchFn: async () => {
      fetchCount++;
      await new Promise((resolve) => {
        releaseFetch = resolve;
      });
      return { ok: true, status: 200, text: async () => "pub fn deduped() {}\n" };
    },
  });

  const p1 = loader.getText("src/lib.rs");
  const p2 = loader.getText("src/lib.rs");
  const p3 = loader.getText("src/lib.rs");

  assert.equal(fetchCount, 1, "concurrent calls must coalesce to a single fetchFn invocation");
  assert.equal(loader.stats().inFlightCount, 1);
  assert.equal(loader.stats().deduped, 2);

  releaseFetch();
  const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
  assert.equal(r1, "pub fn deduped() {}\n");
  assert.equal(r2, r1);
  assert.equal(r3, r1);
  assert.equal(fetchCount, 1);
  assert.equal(loader.stats().inFlightCount, 0);
});

test("createContentLoader enforces bounded LRU eviction and refreshes recency on access", async () => {
  let fetchCount = 0;
  const loader = Shell.createContentLoader({
    liveApiBase: "/api",
    maxCacheEntries: 3,
    fetchFn: async (url) => {
      fetchCount++;
      const p = new URL(url, "http://localhost").searchParams.get("path");
      return { ok: true, status: 200, text: async () => `body:${p}` };
    },
  });

  await loader.getText("a.rs");
  await loader.getText("b.rs");
  await loader.getText("c.rs");
  assert.equal(loader.stats().cacheSize, 3);
  assert.equal(loader.stats().evictions, 0);

  // Touch a.rs so b.rs becomes the least-recently-used entry
  assert.equal(loader.getCached("a.rs"), "body:a.rs");

  // Loading d.rs must evict b.rs (LRU) while keeping a.rs, c.rs, d.rs
  await loader.getText("d.rs");
  assert.equal(loader.stats().cacheSize, 3);
  assert.equal(loader.stats().evictions, 1);
  assert.equal(loader.has("a.rs"), true);
  assert.equal(loader.has("b.rs"), false, "LRU key b.rs must be evicted");
  assert.equal(loader.has("c.rs"), true);
  assert.equal(loader.has("d.rs"), true);
  assert.equal(fetchCount, 4);
});

test("createContentLoader lazily decompresses embedded gzip base64 archive with single-flight caching", async () => {
  const payload = {
    "README.md": "# Offline Atlas\n\nZero dependencies.\n",
    "Mathlib/Init.lean": "theorem init_ok : True := trivial\n",
  };
  const gzBase64 = zlib.gzipSync(Buffer.from(JSON.stringify(payload), "utf8")).toString("base64");

  let readCount = 0;
  const loader = Shell.createContentLoader({
    embeddedGzBase64: () => {
      readCount++;
      return gzBase64;
    },
  });

  assert.equal(loader.stats().mode, "embedded");
  assert.equal(loader.stats().embeddedLoaded, false);
  assert.equal(loader.getCached("README.md"), null);

  // Two concurrent reads share one decompression pass
  const [readme, lean] = await Promise.all([
    loader.getText("README.md"),
    loader.getText("Mathlib/Init.lean"),
  ]);
  assert.equal(readme, payload["README.md"]);
  assert.equal(lean, payload["Mathlib/Init.lean"]);
  assert.equal(readCount, 1, "embedded archive must decompress once via single-flight promise");
  assert.equal(loader.stats().embeddedLoaded, true);
  assert.equal(loader.stats().embeddedCount, 2);
  assert.equal(loader.has("README.md"), true);
  assert.equal(loader.getCached("Mathlib/Init.lean"), payload["Mathlib/Init.lean"]);
  assert.equal(await loader.getText("missing.rs"), null);

  loader.clear();
  assert.equal(loader.stats().embeddedLoaded, false);
  assert.equal(loader.has("README.md"), false);
});

test("createContentLoader returns null gracefully on 404, network failures, and corrupt gzip archives", async () => {
  const liveLoader = Shell.createContentLoader({
    liveApiBase: "/api",
    fetchFn: async (url) => {
      if (url.includes("missing")) return { ok: false, status: 404, text: async () => "nope" };
      throw new Error("ECONNREFUSED");
    },
  });

  assert.equal(await liveLoader.getText("missing.lean"), null);
  assert.equal(await liveLoader.getText("broken.lean"), null);
  assert.equal(await liveLoader.getText(""), null);
  assert.equal(liveLoader.stats().errors, 1);
  assert.equal(liveLoader.stats().cacheSize, 0);

  const corruptLoader = Shell.createContentLoader({
    embeddedGzBase64: "not-valid-gzip-base64!!!",
  });
  assert.equal(await corruptLoader.getText("README.md"), null);
  assert.ok(corruptLoader.getLastError());
  assert.equal(corruptLoader.stats().errors, 1);

  // Valid base64 carrying corrupt non-gzip bytes fails gracefully without throwing
  const corruptBytesLoader = Shell.createContentLoader({
    embeddedGzBase64: Buffer.from("valid base64 but definitely not gzip bytes").toString("base64"),
  });
  assert.equal(await corruptBytesLoader.getText("README.md"), null);
  assert.ok(corruptBytesLoader.getLastError());
  assert.equal(corruptBytesLoader.stats().errors, 1);
  assert.equal(corruptBytesLoader.stats().embeddedLoaded, false);
});

test("createContentLoader handles throwing embeddedGzBase64 getter with zero UnhandledPromiseRejection", async () => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  try {
    const loader = Shell.createContentLoader({
      embeddedGzBase64: () => {
        throw new Error("DOM element detached");
      },
    });
    const res = await loader.getText("src/main.rs");
    // Flush timer/microtask turn to surface any detached rejected promise
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(res, null);
    assert.match(loader.getLastError() || "", /DOM element detached/);
    assert.equal(loader.stats().errors, 1);
    assert.equal(loader.stats().inFlightCount, 0);
    assert.deepEqual(unhandled, [], "must never emit UnhandledPromiseRejection");
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("createContentLoader tracks non-404 HTTP errors, clears stale lastError on success, and supports customProvider", async () => {
  const statusMap = new Map([
    ["err500.rs", 500],
    ["err403.rs", 403],
    ["err413.rs", 413],
    ["err415.rs", 415],
    ["miss404.rs", 404],
  ]);
  const liveLoader = Shell.createContentLoader({
    liveApiBase: "/api",
    fetchFn: async (url) => {
      const p = new URL(url, "http://localhost").searchParams.get("path");
      if (p === "ok.rs") return { ok: true, status: 200, text: async () => "fn ok() {}\n" };
      const status = statusMap.get(p) || 404;
      return { ok: false, status, text: async () => `HTTP ${status}` };
    },
  });

  // 404 is a quiet miss (no error)
  assert.equal(await liveLoader.getText("miss404.rs"), null);
  assert.equal(liveLoader.getLastError(), null);
  assert.equal(liveLoader.stats().errors, 0);

  // Non-404 HTTP failures record lastError and increment errors
  for (const [name, code] of [
    ["err500.rs", 500],
    ["err403.rs", 403],
    ["err413.rs", 413],
    ["err415.rs", 415],
  ]) {
    assert.equal(await liveLoader.getText(name), null);
    assert.match(liveLoader.getLastError() || "", new RegExp(String(code)));
  }
  assert.equal(liveLoader.stats().errors, 4);

  // Subsequent successful live read clears stale lastError
  assert.equal(await liveLoader.getText("ok.rs"), "fn ok() {}\n");
  assert.equal(liveLoader.getLastError(), null);

  // Hybrid vizz-serve shape (liveApiBase + empty embeddedGzBase64): empty archive must NOT wipe HTTP 500 lastError
  const serveLikeLoader = Shell.createContentLoader({
    liveApiBase: "/api",
    embeddedGzBase64: () => "",
    fetchFn: async () => ({ ok: false, status: 500, text: async () => "Internal Error" }),
  });
  assert.equal(await serveLikeLoader.getText("broken.lean"), null);
  assert.match(serveLikeLoader.getLastError() || "", /500/);
  assert.equal(serveLikeLoader.stats().errors, 1);

  // Custom provider (string, null, undefined, throw, and error clearing on recovery)
  let failCustom = true;
  const customLoader = Shell.createContentLoader({
    customProvider: async (p) => {
      if (p === "boom.lean" && failCustom) throw new Error("provider transient failure");
      if (p === "undef.lean") return undefined;
      if (p === "null.lean") return null;
      return `custom:${p}`;
    },
  });
  assert.equal(customLoader.stats().mode, "live");
  assert.equal(await customLoader.getText("boom.lean"), null);
  assert.match(customLoader.getLastError() || "", /provider transient failure/);
  assert.equal(customLoader.stats().errors, 1);

  assert.equal(await customLoader.getText("undef.lean"), null);
  assert.equal(await customLoader.getText("null.lean"), null);

  failCustom = false;
  assert.equal(await customLoader.getText("boom.lean"), "custom:boom.lean");
  assert.equal(customLoader.getLastError(), null);
  assert.equal(customLoader.getCached("boom.lean"), "custom:boom.lean");
});

test("createContentLoader hybrid mode keeps getCached/has aligned with live priority and guards archive lookups", async () => {
  const payload = {
    "shared.rs": "embedded-old",
    "embedded-only.rs": "embedded-fallback",
  };
  const gzBase64 = zlib.gzipSync(Buffer.from(JSON.stringify(payload), "utf8")).toString("base64");

  const loader = Shell.createContentLoader({
    liveApiBase: "/api",
    embeddedGzBase64: gzBase64,
    maxCacheEntries: 2,
    fetchFn: async (url) => {
      const p = new URL(url, "http://localhost").searchParams.get("path");
      if (p === "shared.rs") return { ok: true, status: 200, text: async () => "live-fresh" };
      if (p === "extra1.rs") return { ok: true, status: 200, text: async () => "live-1" };
      if (p === "extra2.rs") return { ok: true, status: 200, text: async () => "live-2" };
      return { ok: false, status: 404, text: async () => "missing" };
    },
  });

  assert.equal(loader.stats().mode, "hybrid");
  await loader.warmEmbedded();
  assert.equal(loader.stats().embeddedLoaded, true);

  // Before live fetch, hybrid getCached/has must NOT return stale embedded data
  assert.equal(loader.has("shared.rs"), false);
  assert.equal(loader.getCached("shared.rs"), null);

  // Live fetch wins over embedded archive
  assert.equal(await loader.getText("shared.rs"), "live-fresh");
  assert.equal(loader.has("shared.rs"), true);
  assert.equal(loader.getCached("shared.rs"), "live-fresh");

  // Evict shared.rs from LRU -> getCached/has must NOT regress to stale embedded text
  await loader.getText("extra1.rs");
  await loader.getText("extra2.rs");
  assert.equal(loader.has("shared.rs"), false);
  assert.equal(loader.getCached("shared.rs"), null);

  // Live 404 falls back to embedded archive and caches fallback in LRU
  assert.equal(await loader.getText("embedded-only.rs"), "embedded-fallback");
  assert.equal(loader.has("embedded-only.rs"), true);
  assert.equal(loader.getCached("embedded-only.rs"), "embedded-fallback");

  // Own-property safety & JSON-array rejection on embedded archives
  const arrayGz = zlib.gzipSync(Buffer.from(JSON.stringify(["not", "a", "map"]), "utf8")).toString("base64");
  const arrLoader = Shell.createContentLoader({ embeddedGzBase64: arrayGz });
  assert.equal(await arrLoader.getText("0"), null);
  assert.equal(await arrLoader.getText("toString"), null);
  assert.equal(await arrLoader.getText("constructor"), null);
  assert.equal(arrLoader.has("toString"), false);
  assert.equal(arrLoader.getCached("toString"), null);
});

test("createContentLoader clear() generation guard drops stale in-flight live and embedded completions", async () => {
  const resolvers = [];
  const liveLoader = Shell.createContentLoader({
    liveApiBase: "/api",
    fetchFn: async (url) => {
      const p = new URL(url, "http://localhost").searchParams.get("path");
      return new Promise((resolve) => {
        resolvers.push({ p, resolve });
      });
    },
  });

  const stalePromise = liveLoader.getText("race.rs");
  assert.equal(resolvers.length, 1);

  // Clear while first fetch is still in flight, then start a fresh fetch for the same key
  liveLoader.clear();
  const freshPromise = liveLoader.getText("race.rs");
  assert.equal(resolvers.length, 2);
  assert.equal(liveLoader.stats().inFlightCount, 1);

  // Resolve stale request first -> must NOT poison cache or delete fresh in-flight entry
  resolvers[0].resolve({ ok: true, status: 200, text: async () => "stale-body" });
  assert.equal(await stalePromise, "stale-body");
  assert.equal(liveLoader.getCached("race.rs"), null, "stale completion must not populate cleared cache");
  assert.equal(liveLoader.stats().inFlightCount, 1, "stale cleanup must not evict newer in-flight entry");

  // Resolve fresh request -> populates cache cleanly
  resolvers[1].resolve({ ok: true, status: 200, text: async () => "fresh-body" });
  assert.equal(await freshPromise, "fresh-body");
  assert.equal(liveLoader.getCached("race.rs"), "fresh-body");
  assert.equal(liveLoader.stats().inFlightCount, 0);

  // Embedded decompression race with clear()
  const gzBase64 = zlib.gzipSync(Buffer.from(JSON.stringify({ "a.md": "hello" }), "utf8")).toString("base64");
  const embLoader = Shell.createContentLoader({ embeddedGzBase64: gzBase64 });
  const warmP = embLoader.warmEmbedded();
  embLoader.clear();
  await warmP;
  assert.equal(embLoader.stats().embeddedLoaded, false, "stale decompression must not set embeddedData after clear()");
  assert.equal(embLoader.getCached("a.md"), null);
});

// ── 11–14. createDockController ────────────────────────────────────────────

test("createDockController keeps calm slot stability across sibling items and flips once on collision", () => {
  const panel = createFakePanel(480, 240);
  const stageRect = { left: 40, top: 120, right: 1400, bottom: 680, width: 1360, height: 560 };
  const stageEl = { getBoundingClientRect: () => stageRect };
  const keyTarget = createFakeEventTarget();

  const dock = Shell.createDockController({
    tooltipDock: TD,
    panelEl: panel,
    stageEl,
    plateId: "genome",
    keyTarget,
    getViewportFn: () => ({ w: 1440, h: 900 }),
  });

  const s0 = dock.show({ hitId: "row-0", pointer: { x: 220, y: 240 } });
  assert.equal(dock.isVisible(), true);
  assert.equal(s0.side, "right");
  assert.equal(s0.vert, "top");
  assert.equal(panel.classList.contains("is-vis"), true);

  // Sweep 15 sibling items on the left side -> 0px movement
  for (let i = 1; i <= 15; i++) {
    const s = dock.show({ hitId: `row-${i}`, pointer: { x: 240, y: 240 + i * 20 } });
    assert.equal(s.x, s0.x, `sibling row-${i} must hold x`);
    assert.equal(s.y, s0.y, `sibling row-${i} must hold y`);
    assert.equal(s.moved, false);
  }

  // Hover an item that collides with the Top-Right card -> flips cleanly to Top-Left
  const sFlip = dock.show({ hitId: "right-cell", pointer: { x: s0.x + 120, y: s0.y + 80 } });
  assert.equal(sFlip.side, "left");
  assert.equal(sFlip.vert, "top");
  assert.equal(sFlip.moved, true);
  assert.equal(panel.style.transform, `translate3d(${sFlip.x}px, ${sFlip.y}px, 0)`);

  dock.dispose();
});

test("createDockController freezes focus along safe corridor during brisk approach and preserves panel hover", () => {
  let now = 1000;
  const timers = new Map();
  let nextTimerId = 1;
  const panel = createFakePanel(480, 240);
  const stageEl = {
    getBoundingClientRect: () => ({ left: 40, top: 120, right: 1400, bottom: 680, width: 1360, height: 560 }),
  };

  const dock = Shell.createDockController({
    tooltipDock: TD,
    panelEl: panel,
    stageEl,
    plateId: "bowtie",
    keyTarget: createFakeEventTarget(),
    nowFn: () => now,
    getViewportFn: () => ({ w: 1440, h: 900 }),
    setTimeoutFn: (fn, ms) => {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeoutFn: (id) => timers.delete(id),
  });

  const start = { x: 200, y: 300 };
  const slot = dock.show({ hitId: "node-1", pointer: start });
  const targetX = slot.x + 20;
  const targetY = slot.y + 100;

  // Brisk approach toward docked panel stays frozen across intervening items
  for (let step = 1; step <= 8; step++) {
    now += 16;
    const f = step / 8;
    const ptr = { x: start.x + (targetX - start.x) * f, y: start.y + (targetY - start.y) * f };
    assert.equal(dock.shouldFreeze(ptr), true, `step ${step} during brisk approach must freeze`);
  }

  // Schedule grace hide, then enter panel -> hide timer is canceled & panel stays visible
  dock.scheduleHide(200);
  assert.equal(timers.size, 1);
  panel.dispatch("mouseenter");
  assert.equal(dock.isPanelHovered(), true);
  assert.equal(timers.size, 0, "mouseenter must cancel pending hide timer");
  assert.equal(dock.isVisible(), true);

  // Leave panel -> schedules leave grace hide, firing it dismisses panel
  panel.dispatch("mouseleave");
  assert.equal(dock.isPanelHovered(), false);
  assert.equal(timers.size, 1);
  for (const t of Array.from(timers.values())) t.fn();
  assert.equal(dock.isVisible(), false);

  dock.dispose();
});

test("createDockController supports pin/unpin locking and Escape key dismissal", () => {
  const panel = createFakePanel(420, 220);
  const stageEl = {
    getBoundingClientRect: () => ({ left: 20, top: 100, right: 1200, bottom: 640, width: 1180, height: 540 }),
  };
  const keyTarget = createFakeEventTarget();
  const pinEvents = [];

  const dock = Shell.createDockController({
    tooltipDock: TD,
    panelEl: panel,
    stageEl,
    plateId: "watershed",
    keyTarget,
    onPinChange: (p) => pinEvents.push(p),
    getViewportFn: () => ({ w: 1280, h: 800 }),
  });

  dock.show({ hitId: "file-a", pointer: { x: 180, y: 260 } });
  assert.equal(dock.pin(), true);
  assert.equal(dock.isPinned(), true);
  assert.equal(panel.classList.contains("is-pinned"), true);
  assert.deepEqual(pinEvents, [true]);

  // While pinned, normal hover over another item does NOT clobber pinned preview
  let renderedOther = false;
  dock.show({
    hitId: "file-b",
    pointer: { x: 220, y: 300 },
    onRender: () => {
      renderedOther = true;
    },
  });
  assert.equal(renderedOther, false, "pinned dock must ignore non-forced hover updates");

  // Pressing Escape dismisses and unpins cleanly
  keyTarget.dispatch("keydown", { key: "Escape" });
  assert.equal(dock.isVisible(), false);
  assert.equal(dock.isPinned(), false);
  assert.equal(panel.classList.contains("is-vis"), false);
  assert.equal(panel.classList.contains("is-pinned"), false);
  assert.deepEqual(pinEvents, [true, false]);

  // togglePin() flips state cleanly
  dock.show({ hitId: "file-c", pointer: { x: 180, y: 260 } });
  assert.equal(dock.togglePin(), true);
  assert.equal(dock.togglePin(), false);
  assert.deepEqual(pinEvents, [true, false, true, false]);

  dock.dispose();
});

test("createDockController dispose() cleans up all listeners, timers, and state idempotently", () => {
  const panel = createFakePanel(400, 200);
  const keyTarget = createFakeEventTarget();
  const stageEl = {
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600 }),
  };
  const activeTimers = new Set();
  let tid = 1;

  const dock = Shell.createDockController({
    tooltipDock: TD,
    panelEl: panel,
    stageEl,
    plateId: "pcb",
    keyTarget,
    setTimeoutFn: () => {
      const id = tid++;
      activeTimers.add(id);
      return id;
    },
    clearTimeoutFn: (id) => activeTimers.delete(id),
  });

  assert.equal(panel.listenerCount("mouseenter"), 1);
  assert.equal(panel.listenerCount("mouseleave"), 1);
  assert.equal(keyTarget.listenerCount("keydown"), 1);

  dock.show({ hitId: "x", pointer: { x: 100, y: 100 } });
  dock.scheduleHide(300);
  assert.equal(activeTimers.size, 1);

  dock.dispose();
  dock.dispose(); // idempotent

  assert.equal(activeTimers.size, 0, "dispose() must cancel pending hide timer");
  assert.equal(panel.listenerCount("mouseenter"), 0);
  assert.equal(panel.listenerCount("mouseleave"), 0);
  assert.equal(keyTarget.listenerCount("keydown"), 0);
  assert.equal(dock.getState().disposed, true);
  assert.equal(dock.show({ hitId: "y", pointer: { x: 100, y: 100 } }), null);
});

test("createDockController handles onVisibilityChange, shouldHandleEscape, forced pinned updates, dwell-break, and non-extending scheduleHide", async () => {
  let now = 1000;
  const timers = new Map();
  let tid = 1;
  const panel = createFakePanel(420, 220);
  const stageEl = {
    getBoundingClientRect: () => ({ left: 20, top: 100, right: 1200, bottom: 640, width: 1180, height: 540 }),
  };
  const keyTarget = createFakeEventTarget();
  const visEvents = [];
  let allowEscape = false;

  const dock = Shell.createDockController({
    tooltipDock: TD,
    panelEl: panel,
    stageEl,
    plateId: "mandala",
    keyTarget,
    dwellMs: 15,
    nowFn: () => now,
    onVisibilityChange: (v) => visEvents.push(v),
    shouldHandleEscape: () => allowEscape,
    getViewportFn: () => ({ w: 1280, h: 800 }),
    setTimeoutFn: (fn, ms) => {
      const id = tid++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeoutFn: (id) => timers.delete(id),
  });

  const slot = dock.show({ hitId: "item-1", pointer: { x: 180, y: 260 } });
  dock.show({ hitId: "item-2", pointer: { x: 190, y: 280 } });
  assert.deepEqual(visEvents, [true], "onVisibilityChange fires once on false -> true");

  // shouldHandleEscape=false suppresses Escape; true dismisses
  keyTarget.dispatch("keydown", { key: "Escape" });
  assert.equal(dock.isVisible(), true);
  allowEscape = true;
  keyTarget.dispatch("keydown", { key: "Escape" });
  assert.equal(dock.isVisible(), false);
  assert.deepEqual(visEvents, [true, false]);
  dock.hide(); // redundant hide does not re-emit
  assert.deepEqual(visEvents, [true, false]);

  // Repeated empty-canvas scheduleHide(260) must NOT extend an already-armed timer,
  // while an earlier deadline (100ms) replaces it
  dock.show({ hitId: "item-3", pointer: { x: 180, y: 260 } });
  dock.scheduleHide(260);
  const firstTimerId = timers.keys().next().value;
  now += 50;
  dock.scheduleHide(260);
  assert.equal(timers.size, 1);
  assert.equal(timers.keys().next().value, firstTimerId, "equal/later scheduleHide must not reset pending timer");
  dock.scheduleHide(100); // dueAt = 1150 < 1260 -> shortens cleanly
  assert.equal(timers.size, 1);
  assert.notEqual(timers.keys().next().value, firstTimerId, "earlier scheduleHide must shorten pending timer");
  dock.cancelHide();

  // force: true updates panel even while pinned
  dock.pin();
  let forcedRender = false;
  dock.show({
    hitId: "item-forced",
    pointer: { x: 200, y: 280 },
    force: true,
    onRender: () => {
      forcedRender = true;
    },
  });
  assert.equal(forcedRender, true);
  assert.equal(dock.getState().activeHitKey, "mandala:item-forced");
  dock.unpin();

  // Dwell-break callback fires after dwell timeout when stalled in corridor
  let dwellBreaks = 0;
  const start = { x: 180, y: 260 };
  const s = dock.show({ hitId: "dwell-src", pointer: start });
  now += 16;
  const midPtr = { x: start.x + (s.x - start.x) * 0.25, y: start.y + (s.y - start.y) * 0.25 };
  assert.equal(dock.shouldFreeze(midPtr, () => dwellBreaks++), true);
  await new Promise((resolve) => setTimeout(resolve, 45));
  assert.equal(dwellBreaks, 1, "dwell-break callback must fire after dwell timeout");

  // Forced show({ pointer: null, force: true }) cancels any pending dwell-break timer cleanly
  let staleDwellFired = false;
  const s2 = dock.show({ hitId: "dwell-src-2", pointer: start });
  now += 16;
  const midPtr2 = { x: start.x + (s2.x - start.x) * 0.25, y: start.y + (s2.y - start.y) * 0.25 };
  assert.equal(dock.shouldFreeze(midPtr2, () => { staleDwellFired = true; }), true);
  dock.show({ hitId: "forced-null-ptr", pointer: null, force: true });
  await new Promise((resolve) => setTimeout(resolve, 45));
  assert.equal(staleDwellFired, false, "show({ pointer: null, force: true }) must cancel stale dwell timer");
  assert.equal(slot.side, "right");

  dock.dispose();
});

// ── 15–16. createPlaybackController ────────────────────────────────────────

test("createPlaybackController handles play/pause/seek/speed, delta clamping, [0,1] bounds, and auto-stop", () => {
  let now = 0;
  const rafQueue = new Map();
  let nextRaf = 1;
  const frames = [];
  const states = [];

  const pb = Shell.createPlaybackController({
    durationMs: 1000,
    initialT: 0,
    maxStepMs: 100,
    nowFn: () => now,
    raf: (cb) => {
      const id = nextRaf++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelRaf: (id) => rafQueue.delete(id),
    onFrame: (t, dt) => frames.push({ t, dt }),
    onStateChange: (st) => states.push({ ...st }),
  });

  const stepRaf = (dt) => {
    now += dt;
    const entry = rafQueue.entries().next().value;
    assert.ok(entry, "expected a scheduled rAF");
    const [id, cb] = entry;
    rafQueue.delete(id);
    cb(now);
  };

  // Seek clamps strictly to [0, 1]
  assert.equal(pb.seek(-0.5), 0);
  assert.equal(pb.seek(1.8), 1);
  assert.equal(pb.seek(0.25), 0.25);

  // Play at 1x speed
  pb.play();
  assert.equal(pb.getState().playing, true);
  assert.equal(rafQueue.size, 1);

  stepRaf(50); // +0.05 -> 0.30
  assert.ok(Math.abs(pb.getState().t - 0.3) < 1e-9);

  // Huge backgrounded-tab delta (5000ms) is clamped to maxStepMs (100ms -> +0.10 -> 0.40)
  stepRaf(5000);
  assert.ok(Math.abs(pb.getState().t - 0.4) < 1e-9, "delta must clamp to maxStepMs");

  // Speed 2x doubles step rate (100ms * 2 / 1000 = +0.20 -> 0.60)
  assert.equal(pb.setSpeed(2), 2);
  stepRaf(100);
  assert.ok(Math.abs(pb.getState().t - 0.6) < 1e-9);

  // Pause cancels scheduled rAF cleanly
  pb.pause();
  assert.equal(pb.getState().playing, false);
  assert.equal(rafQueue.size, 0);

  // Toggle resumes and auto-stops cleanly at 1.0 with zero lingering rAFs
  pb.toggle();
  assert.equal(pb.getState().playing, true);
  stepRaf(100); // 0.80
  stepRaf(100); // 1.00 -> auto-stop!
  assert.equal(pb.getState().t, 1);
  assert.equal(pb.getState().playing, false);
  assert.equal(rafQueue.size, 0, "auto-stop at 1.0 must not schedule another rAF");
  assert.equal(states.at(-1).playing, false);

  // Calling play() when already at 1.0 auto-rewinds to 0 and resumes
  pb.play();
  assert.equal(pb.getState().t, 0);
  assert.equal(pb.getState().playing, true);
  pb.dispose();
});

test("createPlaybackController supports loop mode and dispose() cancels active rAF cleanly", () => {
  let now = 100;
  const rafQueue = new Map();
  let nextRaf = 1;
  let canceledIds = [];

  const pb = Shell.createPlaybackController({
    durationMs: 200,
    initialT: 0.75,
    loop: true,
    maxStepMs: 100,
    nowFn: () => now,
    raf: (cb) => {
      const id = nextRaf++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelRaf: (id) => {
      canceledIds.push(id);
      rafQueue.delete(id);
    },
  });

  pb.play();
  assert.equal(rafQueue.size, 1);
  now += 100; // +0.50 -> 1.25 wraps to 0.25
  const [id1, cb1] = rafQueue.entries().next().value;
  rafQueue.delete(id1);
  cb1(now);
  assert.ok(Math.abs(pb.getState().t - 0.25) < 1e-9, `expected loop wrap to 0.25, got ${pb.getState().t}`);
  assert.equal(pb.getState().playing, true);
  assert.equal(rafQueue.size, 1);

  const activeId = rafQueue.keys().next().value;
  pb.dispose();
  pb.dispose(); // idempotent

  assert.equal(rafQueue.size, 0, "dispose() must cancel active rAF");
  assert.deepEqual(canceledIds, [activeId]);
  assert.equal(pb.getState().playing, false);
  assert.equal(pb.getState().disposed, true);

  // Post-dispose calls never schedule new rAFs
  pb.play();
  pb.toggle();
  assert.equal(rafQueue.size, 0);
});

test("createPlaybackController honors custom minT/maxT/restartT, seek({ pause: true }), custom raf without cancelRaf, and onFrame error recovery", () => {
  let now = 0;
  const rafQueue = new Map();
  let nextRaf = 1;
  const states = [];

  const pb = Shell.createPlaybackController({
    durationMs: 1000,
    initialT: 1.0,
    minT: 0.04,
    maxT: 1.0,
    restartT: 0.1,
    maxStepMs: 100,
    nowFn: () => now,
    // Intentionally omit cancelRaf to verify custom-raf safe fallback
    raf: (cb) => {
      const id = nextRaf++;
      rafQueue.set(id, cb);
      return id;
    },
    onStateChange: (st) => states.push({ ...st }),
  });

  // Clamping respects custom [minT, maxT]
  assert.equal(pb.seek(0), 0.04);
  assert.equal(pb.seek(2.5), 1.0);

  // play() when at maxT rewinds to custom restartT (0.1)
  pb.play();
  assert.equal(pb.getState().t, 0.1);
  assert.equal(pb.getState().playing, true);

  // Step 100ms across span (1.0 - 0.04 = 0.96) -> +0.096 -> 0.196
  now += 100;
  const [[id1, cb1]] = Array.from(rafQueue.entries());
  rafQueue.delete(id1);
  cb1(now);
  assert.ok(Math.abs(pb.getState().t - 0.196) < 1e-9);

  // seek(t, { pause: true }) pauses cleanly even without custom cancelRaf
  assert.equal(pb.seek(0.5, { pause: true }), 0.5);
  assert.equal(pb.getState().playing, false);
  // Stale callback from custom raf is safely ignored after pause
  const [[id2, cb2]] = Array.from(rafQueue.entries());
  rafQueue.delete(id2);
  now += 100;
  cb2(now);
  assert.equal(pb.getState().t, 0.5);
  pb.dispose();

  // Throwing onFrame transitions playing -> false instead of wedging with rafId === null
  let shouldThrow = true;
  const errQueue = [];
  const errStates = [];
  const errPb = Shell.createPlaybackController({
    durationMs: 1000,
    initialT: 0,
    nowFn: () => now,
    raf: (cb) => {
      errQueue.push(cb);
      return errQueue.length;
    },
    cancelRaf: () => {},
    onFrame: () => {
      if (shouldThrow) throw new Error("render boom");
    },
    onStateChange: (st) => errStates.push(st.playing),
  });
  errPb.play();
  assert.equal(errPb.getState().playing, true);
  now += 50;
  assert.throws(() => errQueue.shift()(now), /render boom/);
  assert.equal(errPb.getState().playing, false, "transport must exit playing state after onFrame throws");
  assert.equal(errQueue.length, 0, "must not schedule another rAF after throw");
  assert.deepEqual(errStates, [true, false]);

  // Transport recovers cleanly on subsequent play()
  shouldThrow = false;
  errPb.play();
  assert.equal(errPb.getState().playing, true);
  assert.equal(errQueue.length, 1);
  errPb.dispose();
});

// ── App Shell Unification Contract Check ───────────────────────────────────

test("atlas_app.js and mathlib4_app.js both consume unified AtlasShell controllers and live vizz serve bridge", () => {
  for (const name of ["atlas_app.js", "mathlib4_app.js"]) {
    const src = fs.readFileSync(path.join(SRC_DIR, name), "utf8");
    for (const sym of [
      "AtlasShell",
      "createThemeController",
      "createContentLoader",
      "createDockController",
      "createPlaybackController",
      "__VIZZ_LIVE_API__",
      "AtlasContentProvider",
      "customProvider",
    ]) {
      assert.ok(src.includes(sym), `${name} must use shared ${sym}`);
    }
    assert.ok(!src.includes("hexSafe"), `${name} must not carry ad-hoc hexSafe palette workarounds`);
  }
});

test("createThemeController reads MetaBrowser weight/metric tokens, increments fontEpoch, and fires onFontsReady", async () => {
  const fontListeners = new Map();
  let resolveReady;
  const readyPromise = new Promise((r) => {
    resolveReady = r;
  });
  const doc = createFakeDoc("light", {
    light: {
      "--font-sans": '"Public Sans (vizz embedded)", sans-serif',
      "--kpress-host-font-serif": '"Gelasio (vizz embedded)", serif',
      "--font-mono": '"Google Sans Code (vizz embedded)", monospace',
      "--weight-normal": "400",
      "--weight-medium": "550",
      "--weight-bold": "700",
      "--mb-prose-body-weight": "400",
      "--mb-prose-bold-weight": "610",
      "--mb-mono-body-weight": "400",
      "--mb-mono-bold-weight": "580",
      "--font-sans-ex-height": "0.517",
      "--label-caps-scale": "0.91",
    },
  });
  doc.fonts = {
    ready: readyPromise,
    addEventListener(ev, fn) {
      if (!fontListeners.has(ev)) fontListeners.set(ev, new Set());
      fontListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      fontListeners.get(ev)?.delete(fn);
    },
  };

  const ctrl = Shell.createThemeController({ doc, storageKey: null });
  const p0 = ctrl.readPalette();
  assert.equal(p0.fontSerif, '"Gelasio (vizz embedded)", serif');
  assert.equal(p0.weightNormal, 400);
  assert.equal(p0.weightMedium, 550);
  assert.equal(p0.weightBold, 700);
  assert.equal(p0.weightProseBold, 610);
  assert.equal(p0.weightMonoBold, 580);
  assert.equal(p0.fontSansExHeight, 0.517);
  assert.equal(p0.labelCapsScale, 0.91);
  assert.equal(p0.fontEpoch, 0);

  let readyCount = 0;
  ctrl.onFontsReady((pal) => {
    readyCount += 1;
    assert.ok(pal.fontEpoch >= 1);
  });
  resolveReady();
  await readyPromise;
  await Promise.resolve();
  assert.equal(readyCount, 1);

  for (const fn of fontListeners.get("loadingdone") || []) fn();
  assert.equal(readyCount, 2);

  let subCalls = 0;
  ctrl.subscribe(() => {
    subCalls += 1;
  });
  const nextEpoch = ctrl.bumpFontEpoch();
  assert.equal(nextEpoch, 3);
  assert.equal(subCalls, 1);

  ctrl.dispose();
  assert.equal(fontListeners.get("loadingdone")?.size || 0, 0);
});

test("Canvas2D typography contract: zero hardcoded numeric font weights in typescript/src/*.js", () => {
  const jsFiles = fs
    .readdirSync(SRC_DIR)
    .filter((f) => f.endsWith(".js"))
    .sort();
  assert.ok(jsFiles.length > 0, "expected JS sources in typescript/src/");

  const directWeightRe =
    /`(?:italic\s+)?[3-8]00\s+(?:\d+(?:\.\d+)?|\$\{[^}`]+\})px\s+\$\{[^}`]*(?:\.(?:fontSans|fontSerif|fontMono)|(?:serif|sans|mono)Font|font(?:Sans|Serif|Mono))\}`/g;
  const ternaryWeightRe =
    /`(?:italic\s+)?\$\{[^}`]*(?:\?\s*["']?[3-8]00["']?\s*:|:\s*["']?[3-8]00["']?\s*\})[^}`]*\}\s+(?:\d+(?:\.\d+)?|\$\{[^}`]+\})px\s+\$\{[^}`]*(?:\.(?:fontSans|fontSerif|fontMono)|(?:serif|sans|mono)Font|font(?:Sans|Serif|Mono))\}`/g;
  const quotedWeightRe = /\b(?:ctx|c)\.font\s*=\s*["'](?:italic\s+)?[3-8]00\s+\d+(?:\.\d+)?px\b/g;

  const offenders = [];
  for (const name of jsFiles) {
    const src = fs.readFileSync(path.join(SRC_DIR, name), "utf8");
    const lines = src.split("\n");
    lines.forEach((line, idx) => {
      for (const re of [directWeightRe, ternaryWeightRe, quotedWeightRe]) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(line)) !== null) {
          offenders.push(`${name}:${idx + 1}: ${m[0]}`);
        }
      }
    });
  }

  assert.deepEqual(
    offenders,
    [],
    `Hardcoded numeric Canvas2D font weights found in typescript/src/:\n${offenders.join("\n")}`
  );
});

test("MetaBrowser serif heading contract: editorial titles and .md-reader h1/h2 use --mb-prose-heading-weight (never --weight-bold)", () => {
  const layoutCss = fs.readFileSync(path.join(SRC_DIR, "styles", "layout.css"), "utf8");
  const compCss = fs.readFileSync(path.join(SRC_DIR, "styles", "components.css"), "utf8");
  assert.match(layoutCss, /\.hero h1\s*\{[^}]*font-weight:\s*var\(--mb-prose-heading-weight\)/);
  assert.match(layoutCss, /\.plate-title\s*\{[^}]*font-weight:\s*var\(--mb-prose-heading-weight\)/);
  assert.match(compCss, /\.md-reader h1\s*\{[^}]*font-weight:\s*var\(--mb-prose-heading-weight\)/);
  assert.match(
    compCss,
    /\.md-reader h2\s*\{[^}]*font-weight:\s*var\(--mb-prose-heading-weight\)[^}]*font-style:\s*italic/
  );
  assert.match(compCss, /\.md-reader h3\s*\{[^}]*font-weight:\s*var\(--weight-medium\)/);
  assert.match(compCss, /\.md-reader h4\s*\{[^}]*font-weight:\s*var\(--weight-medium\)[^}]*font-style:\s*italic/);
  assert.match(compCss, /\.md-reader :is\(strong, b\)\s*\{[^}]*font-weight:\s*var\(--mb-prose-bold-weight\)/);
});

// ── Live Fontset-Switch Hardening & Event Deduplication ────────────────────

test("createThemeController advances fontEpoch on metabrowser:fontset-change, deduplicates paired events, and supports legacy callers", () => {
  const doc = createFakeDoc("light");
  const notifications = [];
  const ctrl = Shell.createThemeController({
    doc,
    storageKey: null,
    onChange: (_theme, pal) => notifications.push(pal.fontEpoch),
  });

  assert.equal(doc.defaultView.listenerCount("vizz:fontset-change"), 1);
  assert.equal(doc.defaultView.listenerCount("metabrowser:fontset-change"), 1);
  assert.equal(ctrl.readPalette().fontEpoch, 0);

  // 1. Single metabrowser:fontset-change with numeric epoch advances fontEpoch and notifies once.
  doc.defaultView.dispatch("metabrowser:fontset-change", { detail: { id: "plex", epoch: 1 } });
  assert.deepEqual(notifications, [1]);
  assert.equal(ctrl.readPalette().fontEpoch, 1);

  // 2. Paired vizz:fontset-change + metabrowser:fontset-change with same epoch triggers ONE redraw.
  doc.defaultView.dispatch("vizz:fontset-change", { detail: { id: "kpress", epoch: 2 } });
  doc.defaultView.dispatch("metabrowser:fontset-change", { detail: { id: "kpress", epoch: 2 } });
  assert.deepEqual(notifications, [1, 2], "paired events with same epoch must notify exactly once");
  assert.equal(ctrl.readPalette().fontEpoch, 2);

  // Reverse order (metabrowser first, then vizz) also deduplicates to one redraw.
  doc.defaultView.dispatch("metabrowser:fontset-change", { detail: { id: "public", epoch: 3 } });
  doc.defaultView.dispatch("vizz:fontset-change", { detail: { id: "public", epoch: 3 } });
  assert.deepEqual(notifications, [1, 2, 3]);

  // 3. Stale/out-of-order epoch <= last seen is ignored without redraw or regression.
  doc.defaultView.dispatch("metabrowser:fontset-change", { detail: { id: "plex", epoch: 2 } });
  assert.deepEqual(notifications, [1, 2, 3]);
  assert.equal(ctrl.readPalette().fontEpoch, 3);

  // 4. Higher host epoch jumps cleanly to Math.max(fontEpoch + 1, trunc(epoch)).
  doc.defaultView.dispatch("metabrowser:fontset-change", { detail: { id: "system", epoch: 7.9 } });
  assert.deepEqual(notifications, [1, 2, 3, 7]);
  assert.equal(ctrl.readPalette().fontEpoch, 7);

  // 5. When local fontEpoch is ahead (e.g., via bumpFontEpoch / onFontsReady), a newer event epoch
  //    still advances monotonically rather than regressing or dropping.
  ctrl.bumpFontEpoch(); // 8
  ctrl.bumpFontEpoch(); // 9
  doc.defaultView.dispatch("metabrowser:fontset-change", { detail: { id: "plex", epoch: 8 } });
  doc.defaultView.dispatch("vizz:fontset-change", { detail: { id: "plex", epoch: 8 } });
  assert.deepEqual(notifications, [1, 2, 3, 7, 8, 9, 10]);
  assert.equal(ctrl.readPalette().fontEpoch, 10);

  // 6. Legacy callers omitting detail.epoch (or passing non-positive/non-numeric epoch) still bump.
  doc.defaultView.dispatch("vizz:fontset-change", { detail: { id: "public" } });
  doc.defaultView.dispatch("vizz:fontset-change", {});
  doc.defaultView.dispatch("metabrowser:fontset-change", { detail: { id: "public", epoch: 0 } });
  assert.deepEqual(notifications, [1, 2, 3, 7, 8, 9, 10, 11, 12, 13]);

  // 7. dispose() removes both listeners and blocks further notifications.
  ctrl.dispose();
  assert.equal(doc.defaultView.listenerCount("vizz:fontset-change"), 0);
  assert.equal(doc.defaultView.listenerCount("metabrowser:fontset-change"), 0);
  doc.defaultView.dispatch("metabrowser:fontset-change", { detail: { id: "kpress", epoch: 99 } });
  assert.deepEqual(notifications, [1, 2, 3, 7, 8, 9, 10, 11, 12, 13]);

  // 8. Controller created after host already bumped __metabrowserFontEpoch starts monotonically.
  const preDoc = createFakeDoc("light");
  preDoc.defaultView.__metabrowserFontEpoch = 4;
  const preNotifs = [];
  const preCtrl = Shell.createThemeController({
    doc: preDoc,
    storageKey: null,
    onChange: (_t, pal) => preNotifs.push(pal.fontEpoch),
  });
  assert.equal(preCtrl.readPalette().fontEpoch, 4);
  preDoc.defaultView.dispatch("vizz:fontset-change", { detail: { id: "plex", epoch: 4 } });
  preDoc.defaultView.dispatch("metabrowser:fontset-change", { detail: { id: "plex", epoch: 4 } });
  assert.deepEqual(preNotifs, [5]);
  preCtrl.dispose();
});

function extractLiveBridgeSource() {
  const servePyPath = path.resolve(__dirname, "..", "..", "python", "src", "vizz", "serve.py");
  const servePy = fs.readFileSync(servePyPath, "utf8");
  const m = /^_LIVE_API_BRIDGE_JS = """([\s\S]*?)^"""/m.exec(servePy);
  assert.ok(m, "expected _LIVE_API_BRIDGE_JS triple-quoted string in python/src/vizz/serve.py");
  // Compile check via vm.Script so syntax errors fail with a clear stack.
  new vm.Script(m[1], { filename: "_vizz_live_bridge.js" });
  return m[1];
}

function flushMicrotasks() {
  return new Promise((resolve) => setImmediate(resolve));
}

function createBridgeVmHarness({
  initialFont = "public",
  savedFont = null,
  withDomTree = true,
  deferredFontsReady = false,
} = {}) {
  const bridgeSource = extractLiveBridgeSource();
  const rootAttrs = new Map([["data-app-font", initialFont]]);
  const headChildren = [];
  const head = {
    children: headChildren,
    insertBefore(node, refNode) {
      const idx = refNode ? headChildren.indexOf(refNode) : -1;
      if (idx === -1) headChildren.push(node);
      else headChildren.splice(idx, 0, node);
      node.parentNode = head;
      for (let i = 0; i < headChildren.length; i += 1) {
        headChildren[i].nextSibling = headChildren[i + 1] ?? null;
      }
      return node;
    },
    removeChild(node) {
      const idx = headChildren.indexOf(node);
      if (idx !== -1) headChildren.splice(idx, 1);
      node.parentNode = null;
      node.nextSibling = null;
      for (let i = 0; i < headChildren.length; i += 1) {
        headChildren[i].nextSibling = headChildren[i + 1] ?? null;
      }
      return node;
    },
  };

  function makeLinkNode(initialAttrs = {}) {
    const attrs = new Map(Object.entries(initialAttrs));
    const listeners = new Map([
      ["load", new Set()],
      ["error", new Set()],
    ]);
    return {
      parentNode: null,
      nextSibling: null,
      getAttribute(name) {
        return attrs.has(name) ? attrs.get(name) : null;
      },
      setAttribute(name, value) {
        attrs.set(name, String(value));
      },
      removeAttribute(name) {
        attrs.delete(name);
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      listenerCount(type) {
        return listeners.get(type)?.size || 0;
      },
      fire(type) {
        for (const fn of Array.from(listeners.get(type) || [])) {
          listeners.get(type)?.delete(fn);
          fn();
        }
      },
    };
  }

  const createdLinks = [];
  const initialLink = makeLinkNode({
    id: "vizz-fontset-css",
    rel: "stylesheet",
    href: `/api/fonts/fontsets/${initialFont}.css?v=v1`,
  });
  if (withDomTree) {
    head.insertBefore(initialLink, null);
  }

  const deckChildren = [];
  let mountedSelect = null;
  const deckHost = {
    children: deckChildren,
    appendChild(node) {
      deckChildren.push(node);
      node.parentNode = deckHost;
      if (node.id === "sel-fontset") mountedSelect = node;
      return node;
    },
    insertBefore(node, refNode) {
      const idx = refNode ? deckChildren.indexOf(refNode) : -1;
      if (idx === -1) deckChildren.push(node);
      else deckChildren.splice(idx, 0, node);
      node.parentNode = deckHost;
      if (node.id === "sel-fontset") mountedSelect = node;
      return node;
    },
  };

  const fontsetsPayload = {
    active: initialFont,
    default: "public",
    fontsets: [
      { id: "public", label: "Public", status: "cached", cssUrl: "/api/fonts/fontsets/public.css?v=v1" },
      { id: "plex", label: "Plex", status: "cached", cssUrl: "/api/fonts/fontsets/plex.css?v=v2" },
      { id: "kpress", label: "KPress", status: "cached", cssUrl: "/api/fonts/fontsets/kpress.css?v=v3" },
      { id: "noto", label: "Noto", status: "not_cached", cssUrl: "/api/fonts/fontsets/noto.css?v=v4" },
      { id: "system", label: "System", status: "system", cssUrl: "/api/fonts/fontsets/system.css?v=v5" },
    ],
  };

  const storageMap = new Map();
  if (savedFont !== null) storageMap.set("vizz-fontset", savedFont);
  const setItemCalls = [];
  const localStorage = {
    getItem(k) {
      return storageMap.has(k) ? storageMap.get(k) : null;
    },
    setItem(k, v) {
      setItemCalls.push([k, String(v)]);
      storageMap.set(k, String(v));
    },
  };

  let fontsReadyResolvers = [];
  const fontsObj = {
    get ready() {
      if (!deferredFontsReady) return Promise.resolve();
      return new Promise((resolve) => {
        fontsReadyResolvers.push(resolve);
      });
    },
  };

  const winTarget = createFakeEventTarget();
  const events = [];

  class FakeCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  }

  const documentObj = {
    readyState: "complete",
    fonts: fontsObj,
    documentElement: {
      dataset: { theme: "light" },
      getAttribute(name) {
        return rootAttrs.has(name) ? rootAttrs.get(name) : null;
      },
      setAttribute(name, value) {
        rootAttrs.set(name, String(value));
      },
    },
    getElementById(id) {
      if (id === "vizz-fontset-css") {
        if (withDomTree) {
          return headChildren.find((c) => c.getAttribute("id") === "vizz-fontset-css") || null;
        }
        return initialLink;
      }
      if (id === "sel-fontset") return mountedSelect;
      return null;
    },
    querySelector(selector) {
      if (selector === ".deck .ctl-group") return deckHost;
      return null;
    },
    createElement(tag) {
      if (tag === "link") {
        const node = makeLinkNode();
        createdLinks.push(node);
        return node;
      }
      if (tag === "select") {
        const changeListeners = new Set();
        const selectEl = {
          tagName: "SELECT",
          id: "",
          className: "",
          value: "",
          options: [],
          children: [],
          attrs: new Map(),
          setAttribute(k, v) {
            this.attrs.set(k, String(v));
          },
          appendChild(opt) {
            this.children.push(opt);
            this.options.push(opt);
            if (opt.selected) this.value = opt.value;
            return opt;
          },
          addEventListener(type, fn) {
            if (type === "change") changeListeners.add(fn);
          },
          querySelector() {
            throw new Error("sel.querySelector must never be invoked with localStorage values");
          },
          triggerChange(nextVal) {
            this.value = nextVal;
            for (const fn of Array.from(changeListeners)) fn({ target: this });
          },
        };
        return selectEl;
      }
      return {
        tagName: String(tag).toUpperCase(),
        className: "",
        textContent: "",
        value: "",
        disabled: false,
        selected: false,
        title: "",
      };
    },
  };

  const sandbox = {
    Map,
    Number,
    Math,
    Object,
    Array,
    Promise,
    Set,
    encodeURIComponent,
    CustomEvent: FakeCustomEvent,
    document: documentObj,
    localStorage,
    fetch: async (url) => {
      if (String(url).endsWith("/fonts/fontsets")) {
        return { ok: true, json: async () => fontsetsPayload };
      }
      return { ok: false, text: async () => "" };
    },
    addEventListener: winTarget.addEventListener.bind(winTarget),
    removeEventListener: winTarget.removeEventListener.bind(winTarget),
    dispatchEvent(ev) {
      const detail =
        ev.detail && typeof ev.detail === "object"
          ? { id: ev.detail.id, epoch: ev.detail.epoch }
          : ev.detail;
      events.push({ type: ev.type, detail });
      winTarget.dispatch(ev.type, { type: ev.type, detail });
      return true;
    },
  };
  sandbox.window = sandbox;
  documentObj.defaultView = sandbox;

  vm.createContext(sandbox);
  vm.runInContext(bridgeSource, sandbox, { filename: "_vizz_live_bridge.js" });

  return {
    sandbox,
    document: documentObj,
    headChildren,
    initialLink,
    createdLinks,
    events,
    rootAttrs,
    setItemCalls,
    getSelect: () => mountedSelect,
    resolveFontsReadyAt(idx) {
      const fn = fontsReadyResolvers[idx];
      assert.ok(fn, `missing fonts.ready resolver at index ${idx}`);
      fn();
    },
    fontsReadyCount: () => fontsReadyResolvers.length,
  };
}

test("_LIVE_API_BRIDGE_JS performs fresh <link> swap, transfers #vizz-fontset-css, and deduplicates with AtlasShell.createThemeController", async () => {
  const h = createBridgeVmHarness({ initialFont: "public", withDomTree: true });
  await flushMicrotasks();

  assert.equal(h.events.length, 0, "initial mount must not dispatch spurious events");
  assert.equal(h.sandbox.__metabrowserFontEpoch, undefined);
  const sel = h.getSelect();
  assert.ok(sel, "expected #sel-fontset to mount");
  assert.equal(sel.value, "public");

  // Wire a real AtlasShell.createThemeController onto the same window to prove single-redraw dedup.
  const redrawEpochs = [];
  const ctrl = Shell.createThemeController({
    doc: h.document,
    storageKey: null,
    onChange: (_theme, pal) => redrawEpochs.push(pal.fontEpoch),
  });

  // Switch public -> plex
  sel.triggerChange("plex");
  assert.equal(h.rootAttrs.get("data-app-font"), "plex");
  assert.equal(h.sandbox.__metabrowserFontEpoch, 1);
  assert.deepEqual(h.setItemCalls, [["vizz-fontset", "plex"]]);
  assert.equal(h.createdLinks.length, 1);
  const plexLink = h.createdLinks[0];
  assert.equal(plexLink.getAttribute("rel"), "stylesheet");
  assert.equal(plexLink.getAttribute("href"), "/api/fonts/fontsets/plex.css?v=v2");
  assert.equal(plexLink.getAttribute("id"), null, "pending link must not take id before load");
  assert.deepEqual(h.headChildren, [h.initialLink, plexLink], "new link inserted after active link");
  assert.equal(h.events.length, 0, "events must wait until stylesheet settles");

  // Stylesheet finishes loading -> old link removed, new link takes id, both events fire once
  plexLink.fire("load");
  await flushMicrotasks();

  assert.deepEqual(h.headChildren, [plexLink], "old stylesheet link must be removed on settle");
  assert.equal(plexLink.getAttribute("id"), "vizz-fontset-css");
  assert.equal(h.initialLink.getAttribute("id"), null);
  assert.equal(h.initialLink.parentNode, null);
  assert.deepEqual(h.events, [
    { type: "vizz:fontset-change", detail: { id: "plex", epoch: 1 } },
    { type: "metabrowser:fontset-change", detail: { id: "plex", epoch: 1 } },
  ]);
  assert.deepEqual(
    redrawEpochs,
    [1],
    "ThemeController must redraw exactly once for a paired vizz+metabrowser fontset-change"
  );

  // Re-applying already-active fontset is a no-op (no epoch bump, no extra event or link).
  sel.triggerChange("plex");
  await flushMicrotasks();
  assert.equal(h.sandbox.__metabrowserFontEpoch, 1);
  assert.equal(h.createdLinks.length, 1);
  assert.equal(h.events.length, 2);

  ctrl.dispose();
});

test("_LIVE_API_BRIDGE_JS cancels superseded rapid switches (public -> plex -> kpress and public -> plex -> public)", async () => {
  // Part A: public -> plex -> kpress (stale plex load arrives late)
  const h = createBridgeVmHarness({ initialFont: "public", withDomTree: true });
  await flushMicrotasks();
  const sel = h.getSelect();

  sel.triggerChange("plex");
  const plexLink = h.createdLinks[0];
  sel.triggerChange("kpress");
  const kpressLink = h.createdLinks[1];

  assert.equal(h.sandbox.__metabrowserFontEpoch, 2);
  assert.equal(plexLink.parentNode, null, "superseded plex link must be detached immediately");
  assert.equal(plexLink.listenerCount("load"), 0, "superseded plex listeners must be cleaned up");
  assert.deepEqual(h.headChildren, [h.initialLink, kpressLink]);

  // Late load on superseded plex link emits nothing and cannot clobber #vizz-fontset-css
  plexLink.fire("load");
  await flushMicrotasks();
  assert.equal(h.events.length, 0);
  assert.equal(h.document.getElementById("vizz-fontset-css"), h.initialLink);

  // Surviving kpress link finishes loading
  kpressLink.fire("load");
  await flushMicrotasks();
  assert.deepEqual(h.headChildren, [kpressLink]);
  assert.equal(kpressLink.getAttribute("id"), "vizz-fontset-css");
  assert.deepEqual(h.events, [
    { type: "vizz:fontset-change", detail: { id: "kpress", epoch: 2 } },
    { type: "metabrowser:fontset-change", detail: { id: "kpress", epoch: 2 } },
  ]);

  // Part B: kpress -> plex -> kpress (reverting to already-loaded link cancels pending plex link)
  sel.triggerChange("plex");
  const revertedPlexLink = h.createdLinks[2];
  assert.deepEqual(h.headChildren, [kpressLink, revertedPlexLink]);
  sel.triggerChange("kpress");
  await flushMicrotasks();

  assert.deepEqual(h.headChildren, [kpressLink], "reverted switch must detach pending plex link");
  assert.equal(kpressLink.getAttribute("id"), "vizz-fontset-css");
  assert.equal(h.sandbox.__metabrowserFontEpoch, 4);
  assert.deepEqual(h.events.slice(2), [
    { type: "vizz:fontset-change", detail: { id: "kpress", epoch: 4 } },
    { type: "metabrowser:fontset-change", detail: { id: "kpress", epoch: 4 } },
  ]);

  // Late load on reverted plex link is completely ignored
  revertedPlexLink.fire("load");
  await flushMicrotasks();
  assert.equal(h.events.length, 4);
  assert.deepEqual(h.headChildren, [kpressLink]);
});

test("_LIVE_API_BRIDGE_JS gates dispatch on private switchSequence across document.fonts.ready, external epoch bumps, and minimal DOM fallback", async () => {
  // Part A: Superseding switch while waiting on document.fonts.ready cancels earlier dispatch
  const h1 = createBridgeVmHarness({
    initialFont: "public",
    withDomTree: true,
    deferredFontsReady: true,
  });
  await flushMicrotasks();
  const sel1 = h1.getSelect();

  sel1.triggerChange("plex");
  const plexLink = h1.createdLinks[0];
  plexLink.fire("load");
  await flushMicrotasks();
  assert.equal(h1.fontsReadyCount(), 1, "should be awaiting document.fonts.ready for plex");
  assert.equal(h1.events.length, 0);

  // Before fonts.ready settles for plex, switch to kpress
  sel1.triggerChange("kpress");
  const kpressLink = h1.createdLinks[1];
  h1.resolveFontsReadyAt(0); // resolve stale plex fonts.ready
  await flushMicrotasks();
  assert.equal(h1.events.length, 0, "stale fonts.ready resolution for superseded plex must be dropped");

  // External __metabrowserFontEpoch bump mid-load (Review A5) must NOT cancel kpress dispatch
  h1.sandbox.__metabrowserFontEpoch += 1; // 2 -> 3
  kpressLink.fire("load");
  await flushMicrotasks();
  assert.equal(h1.fontsReadyCount(), 2);
  h1.resolveFontsReadyAt(1);
  await flushMicrotasks();
  assert.deepEqual(h1.events, [
    { type: "vizz:fontset-change", detail: { id: "kpress", epoch: 3 } },
    { type: "metabrowser:fontset-change", detail: { id: "kpress", epoch: 3 } },
  ]);

  // Part B: Minimal DOM fallback when link.parentNode is null still swaps href and cancels stale loads
  const h2 = createBridgeVmHarness({ initialFont: "public", withDomTree: false });
  await flushMicrotasks();
  const sel2 = h2.getSelect();
  sel2.triggerChange("plex");
  sel2.triggerChange("kpress");
  assert.equal(h2.initialLink.getAttribute("href"), "/api/fonts/fontsets/kpress.css?v=v3");
  h2.initialLink.fire("load");
  await flushMicrotasks();
  assert.deepEqual(h2.events, [
    { type: "vizz:fontset-change", detail: { id: "kpress", epoch: 2 } },
    { type: "metabrowser:fontset-change", detail: { id: "kpress", epoch: 2 } },
  ]);
});

test("_LIVE_API_BRIDGE_JS hardens localStorage restoration against hostile/corrupt values and restores valid cached fontsets", async () => {
  // Hostile/corrupt/disabled localStorage values must never call sel.querySelector or throw
  for (const hostile of [
    '"][onclick="alert(1)',
    'public"]',
    '\\"',
    "__proto__",
    "constructor",
    "noto", // disabled / not_cached
    "does-not-exist",
  ]) {
    const h = createBridgeVmHarness({ initialFont: "public", savedFont: hostile, withDomTree: true });
    await flushMicrotasks();
    assert.equal(h.rootAttrs.get("data-app-font"), "public", `hostile saved=${hostile} must be ignored`);
    assert.equal(h.getSelect().value, "public");
    assert.equal(h.createdLinks.length, 0);
    assert.equal(h.events.length, 0);
  }

  // Valid cached localStorage value restores cleanly without re-persisting
  const hOk = createBridgeVmHarness({ initialFont: "public", savedFont: "plex", withDomTree: true });
  await flushMicrotasks();
  assert.equal(hOk.getSelect().value, "plex");
  assert.equal(hOk.rootAttrs.get("data-app-font"), "plex");
  assert.deepEqual(hOk.setItemCalls, [], "restoring from localStorage must not re-write localStorage");
  assert.equal(hOk.createdLinks.length, 1);
  hOk.createdLinks[0].fire("load");
  await flushMicrotasks();
  assert.deepEqual(hOk.events, [
    { type: "vizz:fontset-change", detail: { id: "plex", epoch: 1 } },
    { type: "metabrowser:fontset-change", detail: { id: "plex", epoch: 1 } },
  ]);
});

// ── Design-System Alignment & Chooser Contract Guardrails (vz-hhoo) ────────

test("tokens.css satisfies OKLCH purity, WCAG status hue invariance, and MetaBrowser canonical token map", () => {
  const tokens = fs.readFileSync(path.join(SRC_DIR, "styles", "tokens.css"), "utf8");
  const noComments = tokens.replace(/\/\*[\s\S]*?\*\//g, "");

  // Zero raw #hex literals anywhere in tokens.css (including --on-accent)
  const hexLiterals = noComments.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
  assert.deepEqual(hexLiterals, [], `tokens.css must not contain raw #hex literals: ${hexLiterals.join(", ")}`);

  // Light status text inks: WCAG AA + cross-theme hue invariance (--warn at 54% L hue 50°)
  assert.match(noComments, /--danger:\s*oklch\(55%\s+0\.2\s+27\.2\)/);
  assert.match(noComments, /--warn:\s*oklch\(54%\s+0\.17\s+50\)/);
  assert.match(noComments, /--ok:\s*oklch\(51%\s+0\.15\s+149\.18\)/);
  assert.match(noComments, /--on-accent:\s*oklch\(100%\s+0\s+89\.9\)/);

  // Required MetaBrowser canonical tokens, aliases, and z-index stack
  for (const requiredTok of [
    "--link:",
    "--highlight-bg:",
    "--modal-scrim:",
    "--chip-hover-overlay:",
    "--status-error-fill:",
    "--status-warning-fill:",
    "--status-success-fill:",
    "--swatch-size:",
    "--swatch-radius:",
    "--chip-height:",
    "--chip-border:",
    "--chip-padding-y:",
    "--chip-check-size:",
    "--dimmed-opacity:",
    "--focus-ring-width:",
    "--focus-ring-color:",
    "--focus-ring-offset:",
    "--focus-ring-offset-outset:",
    "--tooltip-font-size:",
    "--micro-font-size:",
    "--kbd-font-size:",
    "--page-title-font-size:",
    "--text-box-trim:",
    "--doc-max-chars:",
    "--doc-measure:",
    "--file-age-live:",
    "--git-ref-remote: oklch(50% 0.08 259.52)",
    "--git-ref-local: oklch(50% 0.065 205)",
    "--git-ref-font-size: calc(0.85 * var(--nav-font-size))",
    "--size-color:",
    "--size-color-bold:",
    "--z-pane:",
    "--z-deck:",
    "--z-sidebar:",
    "--z-plate-modal:",
    "--z-hover-panel:",
    "--z-cycle-inspector:",
    "--z-reader:",
    "--z-cmdk:",
    "--z-drawer:",
    "--z-tooltip:",
    "--shadow-pinned:",
  ]) {
    assert.ok(noComments.includes(requiredTok), `tokens.css missing ${requiredTok}`);
  }
});

test("components.css, layout.css, and dossier.css satisfy joined chooser, zoom group, swatch, measure, scrollbar, and forced-colors contracts", () => {
  const layout = fs.readFileSync(path.join(SRC_DIR, "styles", "layout.css"), "utf8");
  const components = fs.readFileSync(path.join(SRC_DIR, "styles", "components.css"), "utf8");
  const dossier = fs.readFileSync(
    path.resolve(SRC_DIR, "..", "..", "explorations", "repo-dossier", "dossier.css"),
    "utf8"
  );

  const layoutClean = layout.replace(/\/\*[\s\S]*?\*\//g, "");
  const compClean = components.replace(/\/\*[\s\S]*?\*\//g, "");
  const dossierClean = dossier.replace(/\/\*[\s\S]*?\*\//g, "");

  // layout.css: inline code scale, pre code reset, zero-specificity focus base, @supports scrollbar gate, forced-colors
  assert.match(layoutClean, /code\s*\{[^}]*font-size:\s*calc\(var\(--inline-code-scale,\s*0\.92\)\s*\*\s*1em\)/);
  assert.ok(!/code\s*\{[^}]*font-size-adjust:\s*var\(--mono-block-font-size-adjust\)/.test(layoutClean));
  assert.match(layoutClean, /pre code\s*\{[^}]*font-size:\s*inherit/);
  assert.ok(layoutClean.includes(":where(button:focus-visible, summary:focus-visible)"));
  assert.ok(layoutClean.includes("@supports not selector(::-webkit-scrollbar)"));
  assert.ok(layoutClean.includes("@media (forced-colors: active)"));

  // components.css: joined pill choosers (.seg, .rail-mode-seg, .vd-presets)
  assert.match(compClean, /\.seg\s*\{[^}]*border-radius:\s*var\(--radius-pill\)[^}]*padding:\s*0;[^}]*gap:\s*0;/);
  assert.match(compClean, /\.seg-btn\s*\{[^}]*font-weight:\s*var\(--weight-medium\)/);
  assert.ok(compClean.includes(".seg > .seg-btn:not([hidden]) ~ .seg-btn:not([hidden])"));
  assert.ok(compClean.includes("calc(var(--radius-pill) - var(--chip-border))"));
  assert.match(compClean, /\.seg > \.seg-btn:focus-visible\s*\{[^}]*outline-offset:\s*var\(--focus-ring-offset\)[^}]*z-index:\s*1/);
  assert.match(compClean, /\.rail-mode-seg\s*\{[^}]*border-radius:\s*var\(--radius-pill\)/);
  assert.match(compClean, /\.rail-mode-btn\s*\{[^}]*font-size:\s*11px[^}]*font-weight:\s*var\(--weight-medium\)/);
  assert.ok(compClean.includes(".rail-mode-seg > .rail-mode-btn:not([hidden]) ~ .rail-mode-btn:not([hidden])"));
  assert.match(compClean, /\.vd-presets\s*\{[^}]*gap:\s*0;[^}]*padding:\s*0;[^}]*border-radius:\s*var\(--radius-pill\)/);
  assert.ok(compClean.includes(".vd-presets > .vd-preset-btn:not([hidden]) ~ .vd-preset-btn:not([hidden])"));

  // components.css: square .zoom-ctl, square .dot swatch, --doc-measure, sans telemetry, forced-colors
  assert.match(compClean, /\.zoom-ctl\s*\{[^}]*align-items:\s*stretch[^}]*border-radius:\s*var\(--radius-chrome\)/);
  assert.ok(compClean.includes(".zoom-ctl > :not([hidden]) ~ :not([hidden])"));
  assert.match(compClean, /\.zoom-pct\s*\{[^}]*font-family:\s*var\(--font-sans\)/);
  assert.match(compClean, /\.vd-metric strong\s*\{[^}]*font-family:\s*var\(--font-sans\)/);
  assert.match(compClean, /\.dot\s*\{[^}]*border-radius:\s*var\(--swatch-radius\)/);
  assert.match(compClean, /\.md-reader\s*\{[^}]*max-width:\s*var\(--doc-measure\)/);
  assert.ok(!compClean.includes("74ch"), "components.css must use var(--doc-measure) instead of 74ch");
  assert.ok(compClean.includes("@media (forced-colors: active)"));

  // dossier.css: zero hardcoded numeric font-weights, zero -webkit-font-smoothing, zero raw #hex, zero stale --pop-seg-hover-filter
  assert.ok(!dossierClean.includes("-webkit-font-smoothing"), "dossier.css must not declare -webkit-font-smoothing");
  assert.deepEqual(dossierClean.match(/font-weight\s*:\s*\d+/g) || [], [], "dossier.css must not hardcode numeric font-weight");
  assert.deepEqual(dossierClean.match(/#[0-9a-fA-F]{3,8}\b/g) || [], [], "dossier.css must not contain raw #hex literals");
  assert.ok(!dossierClean.includes("--pop-seg-hover-filter"), "dossier.css must remove stale --pop-seg-hover-filter");

  // dossier.css: Severe Bug #1 fixed + joined .seg-group & .reader-rail-toggle + constant weight on .reader-fit-btn
  assert.ok(
    !/\.river-mode-row[^{]*\{[^}]*gap:\s*5px/.test(dossierClean),
    ".river-mode-row / .river-metric-row must not carry gap: 5px"
  );
  assert.match(dossierClean, /\.seg-group\s*\{[^}]*gap:\s*0;[^}]*padding:\s*0;/);
  assert.match(dossierClean, /\.seg-group \.seg-btn[\s\S]*?font-weight:\s*var\(--weight-medium\)/);
  assert.ok(dossierClean.includes(".seg-group > .seg-btn:not([hidden]) ~ .seg-btn:not([hidden])"));
  assert.ok(dossierClean.includes(".seg-group > .seg-btn:first-child"));
  assert.ok(dossierClean.includes(".reader-rail-toggle > :is(button, .seg-btn):not([hidden]) ~ :is(button, .seg-btn):not([hidden])"));
  assert.ok(
    !/\.reader-fit-btn:is\(\.is-active, \[aria-pressed="true"\]\)\s*\{[^}]*font-weight:\s*var\(--weight-bold\)/.test(dossierClean),
    ".reader-fit-btn active state must stay --weight-medium (never jump to --weight-bold)"
  );

  // dossier.css: unified square zoom groups, square swatches, sans readouts, --doc-measure, @supports scrollbar gate, forced-colors
  assert.ok(dossierClean.includes(":is(.zoom-ctl-group, .rail-zoom-group, .band-zoom-group) > :not([hidden]) ~ :not([hidden])"));
  assert.match(dossierClean, /\.ft-dot\s*\{[^}]*border-radius:\s*var\(--swatch-radius\)/);
  assert.match(dossierClean, /\.river-pr-file-dot\s*\{[^}]*border-radius:\s*var\(--swatch-radius\)/);
  assert.match(dossierClean, /\.loc-swatch\s*\{[^}]*border-radius:\s*var\(--swatch-radius\)/);
  assert.match(dossierClean, /\.readme-body > \*\s*\{[^}]*max-width:\s*var\(--doc-measure\)/);
  assert.ok(!dossierClean.includes("74ch"), "dossier.css must use var(--doc-measure) instead of 74ch");
  assert.ok(dossierClean.includes("@supports not selector(::-webkit-scrollbar)"));
  const withoutSupports = dossierClean.replace(/@supports not selector\(::-webkit-scrollbar\)\s*\{[\s\S]*?\}\s*\}/g, "");
  assert.ok(!withoutSupports.includes("scrollbar-width:"), "dossier.css must gate every scrollbar-width inside @supports");
  assert.ok(dossierClean.includes("@media (forced-colors: active)"));
});
