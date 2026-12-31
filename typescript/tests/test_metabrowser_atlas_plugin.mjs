import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const VizDoc = require("../src/vizdoc.js");
const VizCanvas = require("../src/viz_canvas.js");
const TooltipDock = require("../src/tooltip_dock.js");
const CanvasMotion = require("../src/canvas_motion.js");
const AtlasShell = require("../src/atlas_shell.js");
const CodeRiver = require("../src/code_river.js");

const pluginMod = await import(
  new URL("../../plugins/metabrowser-atlas/index.js", import.meta.url).href
);
const {
  default: registerVizzAtlasPlugin,
  readHostTheme,
  createAtlasViewModel,
  renderOverviewBar,
  renderDirectoryMap,
} = pluginMod;

// ── Minimal Browserless DOM & Canvas2D Harness ───────────────────────────────

function createMockCtx2d() {
  const ops = [];
  return {
    ops,
    fillStyle: "#000000",
    strokeStyle: "#000000",
    globalAlpha: 1,
    lineWidth: 1,
    font: "12px sans-serif",
    textAlign: "left",
    textBaseline: "top",
    save() {
      ops.push("save");
    },
    restore() {
      ops.push("restore");
    },
    setTransform() {},
    scale() {},
    translate() {},
    clearRect() {
      ops.push("clearRect");
    },
    fillRect() {
      ops.push("fillRect");
    },
    strokeRect() {
      ops.push("strokeRect");
    },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    bezierCurveTo() {},
    quadraticCurveTo() {},
    arc() {},
    rect() {},
    clip() {},
    fill() {
      ops.push("fill");
    },
    stroke() {
      ops.push("stroke");
    },
    fillText() {
      ops.push("fillText");
    },
    strokeText() {
      ops.push("strokeText");
    },
    drawImage() {
      ops.push("drawImage");
    },
    createLinearGradient() {
      return { addColorStop() {} };
    },
    setLineDash() {},
    measureText(s) {
      return { width: String(s || "").length * 6 };
    },
  };
}

function makeEl(tag) {
  const classes = new Set();
  const listeners = new Map();
  let innerHtmlValue = "";
  const el = {
    tagName: String(tag).toUpperCase(),
    type: "",
    className: "",
    style: {},
    dataset: {},
    attrs: {},
    children: [],
    parentNode: null,
    scrollTop: 0,
    clientWidth: 320,
    clientHeight: 480,
    offsetWidth: 320,
    offsetHeight: 200,
    width: 320,
    height: 160,
    value: "",
    textContent: "",
    listeners,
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
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    removeAttribute(k) {
      delete this.attrs[k];
    },
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      child.parentNode = null;
      return child;
    },
    replaceChildren(...nodes) {
      for (const c of this.children.slice()) this.removeChild(c);
      for (const n of nodes) this.appendChild(n);
    },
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
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 640, bottom: 480, width: 640, height: 480 };
    },
    getContext(kind) {
      if (this.tagName === "CANVAS" && kind === "2d") {
        if (!this._ctx2d) this._ctx2d = createMockCtx2d();
        return this._ctx2d;
      }
      return null;
    },
    get innerHTML() {
      return innerHtmlValue;
    },
    set innerHTML(v) {
      innerHtmlValue = String(v == null ? "" : v);
      for (const c of this.children.slice()) this.removeChild(c);
    },
  };
  return el;
}

function collectNodes(root, predicate, out = []) {
  if (!root) return out;
  if (predicate(root)) out.push(root);
  if (Array.isArray(root.children)) {
    for (const c of root.children) collectNodes(c, predicate, out);
  }
  return out;
}

function countAllListeners(root) {
  let total = 0;
  for (const node of collectNodes(root, () => true)) {
    if (node.listeners instanceof Map) {
      for (const set of node.listeners.values()) total += set.size;
    }
  }
  return total;
}

function createFakeDoc(theme = "light", cssTokens = {}) {
  const attrs = new Map();
  if (theme) attrs.set("data-theme", theme);
  const dataset = {};
  if (theme) dataset.theme = theme;
  const winListeners = new Map();

  const defaultView = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      const set = winListeners.get(type);
      if (set) set.delete(fn);
    },
    dispatch(type, ev = {}) {
      const set = winListeners.get(type);
      if (!set) return;
      for (const fn of Array.from(set)) fn(ev);
    },
    listenerCount(type) {
      return winListeners.has(type) ? winListeners.get(type).size : 0;
    },
    getComputedStyle() {
      return {
        getPropertyValue(prop) {
          const mode = dataset.theme || "light";
          const tbl = cssTokens[mode] || cssTokens;
          return tbl && typeof tbl[prop] === "string" ? tbl[prop] : "";
        },
      };
    },
  };

  return {
    documentElement: {
      dataset,
      getAttribute(k) {
        return attrs.has(k) ? attrs.get(k) : null;
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === "data-theme") dataset.theme = String(v);
      },
    },
    defaultView,
    createElement: (tag) => makeEl(tag),
  };
}

function samplePayload() {
  return {
    schema: "vizz.metabrowser-atlas/1",
    root: "demo-repo",
    meta: { name: "demo-repo", datasets: ["fdu_full", "lean_full"], fileCount: 3 },
    datasets: {
      fdu_full: {
        id: "fdu_full",
        title: "demo-repo Full Repository",
        isDag: false,
        stats: { files: 3, symbols: 14, edges: 4, loc: 360, cycleEdges: 1, cats: { code: 2, doc: 1 } },
        ftPalette: {
          rust: { label: "Rust", light: "#c86d3b", dark: "#ea9c6c" },
          python: { label: "Python", light: "#2e7bb8", dark: "#6fb3eb" },
          markdown: { label: "Markdown", light: "#0070b6", dark: "#2c98eb" },
        },
        topTypes: [
          { fam: "rust", count: 1, loc: 200 },
          { fam: "python", count: 1, loc: 100 },
          { fam: "markdown", count: 1, loc: 60 },
        ],
        groups: {
          "src/core": { label: "src/core", zone: "core", color: "#c86d3b" },
          docs: { label: "docs/", zone: "docs", color: "#0070b6" },
        },
        files: [
          {
            i: 0,
            n: "engine.rs",
            p: "src/core/engine.rs",
            g: "src/core",
            z: "core",
            cat: "code",
            ft: "rust",
            fam: "rust",
            loc: 200,
            b: 6400,
            sc: 9,
            in: 3,
            out: 1,
            l: 0,
            cyc: 1,
            st: "hotspot",
          },
          {
            i: 1,
            n: "cli.py",
            p: "src/core/cli.py",
            g: "src/core",
            z: "core",
            cat: "code",
            ft: "python",
            fam: "python",
            loc: 100,
            b: 3100,
            sc: 5,
            in: 1,
            out: 2,
            l: 1,
            cyc: 0,
            st: "normal",
          },
          {
            i: 2,
            n: "README.md",
            p: "docs/README.md",
            g: "docs",
            z: "docs",
            cat: "doc",
            ft: "markdown",
            fam: "markdown",
            loc: 60,
            b: 1800,
            sc: 0,
            in: 0,
            out: 1,
            l: 2,
            cyc: 0,
            st: "normal",
            lead: "Architecture summary for demo-repo.",
          },
        ],
        edges: [{ f: 1, t: 0, w: 3 }],
      },
      lean_full: {
        id: "lean_full",
        title: "Lean 4 Formalization",
        isDag: true,
        stats: {
          files: 2,
          symbols: 25,
          edges: 1,
          loc: 420,
          cycleEdges: 0,
          sorryFiles: 1,
          sorryDecls: 2,
        },
        ftPalette: {
          lean: { label: "Lean 4", light: "#467ced", dark: "#7da8ff" },
        },
        topTypes: [{ fam: "lean", count: 2, loc: 420 }],
        groups: {
          "Project.Main": { label: "Project.Main", zone: "frontier", color: "#467ced" },
        },
        files: [
          {
            i: 0,
            n: "Main.lean",
            p: "Project/Main.lean",
            ck: "lean:Project/Main.lean",
            g: "Project.Main",
            z: "frontier",
            cat: "code",
            ft: "lean",
            fam: "lean",
            loc: 280,
            b: 9800,
            sc: 18,
            in: 0,
            out: 1,
            l: 1,
            cyc: 0,
            st: "sorry",
          },
          {
            i: 1,
            n: "Core.lean",
            p: "Project/Core.lean",
            ck: "lean:Project/Core.lean",
            g: "Project.Main",
            z: "trusted",
            cat: "code",
            ft: "lean",
            fam: "lean",
            loc: 140,
            b: 4900,
            sc: 7,
            in: 1,
            out: 0,
            l: 0,
            cyc: 0,
            st: "proved",
          },
        ],
        edges: [{ f: 0, t: 1, w: 4 }],
      },
    },
  };
}

async function withMockBrowserEnv(opts, fn) {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    getComputedStyle: globalThis.getComputedStyle,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    VizDoc: globalThis.VizDoc,
    VizCanvas: globalThis.VizCanvas,
    TooltipDock: globalThis.TooltipDock,
    CanvasMotion: globalThis.CanvasMotion,
    AtlasShell: globalThis.AtlasShell,
    CodeRiver: globalThis.CodeRiver,
  };

  const rafQueue = new Map();
  let nextRafId = 1;
  let rafScheduled = 0;
  let rafCancelled = 0;

  const doc = opts.doc || createFakeDoc(opts.theme || "light", opts.cssTokens || {});

  try {
    globalThis.document = doc;
    globalThis.window = doc.defaultView;
    globalThis.getComputedStyle = (el) => doc.defaultView.getComputedStyle(el);
    globalThis.requestAnimationFrame = (cb) => {
      const id = nextRafId++;
      rafScheduled++;
      rafQueue.set(id, cb);
      return id;
    };
    globalThis.cancelAnimationFrame = (id) => {
      if (rafQueue.delete(id)) rafCancelled++;
    };
    if (opts.withGlobals) {
      globalThis.VizDoc = opts.withGlobals.VizDoc ?? undefined;
      globalThis.VizCanvas = opts.withGlobals.VizCanvas ?? undefined;
      globalThis.TooltipDock = opts.withGlobals.TooltipDock ?? undefined;
      globalThis.CanvasMotion = opts.withGlobals.CanvasMotion ?? undefined;
      globalThis.AtlasShell = opts.withGlobals.AtlasShell ?? undefined;
      globalThis.CodeRiver = opts.withGlobals.CodeRiver ?? undefined;
    } else {
      delete globalThis.VizDoc;
      delete globalThis.VizCanvas;
      delete globalThis.TooltipDock;
      delete globalThis.CanvasMotion;
      delete globalThis.AtlasShell;
      delete globalThis.CodeRiver;
    }

    return await fn({
      doc,
      rafQueue,
      getRafStats: () => ({ scheduled: rafScheduled, cancelled: rafCancelled, pending: rafQueue.size }),
      flushRafs(ts = 16) {
        const items = Array.from(rafQueue.entries());
        rafQueue.clear();
        for (const [, cb] of items) cb(ts);
      },
    });
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  }
}

// ── 1. Plugin Registration ───────────────────────────────────────────────────

test("registerVizzAtlasPlugin registers directory, repository, and folder views and guards invalid host", () => {
  assert.equal(registerVizzAtlasPlugin(null), null);
  assert.equal(registerVizzAtlasPlugin({}), null);

  const views = new Map();
  const mb = {
    registerView(kind, id, def) {
      views.set(`${kind}:${id}`, def);
    },
  };
  const api = registerVizzAtlasPlugin(mb);
  assert.ok(api);
  assert.equal(api.id, "vizz-atlas");
  assert.equal(typeof api.readHostTheme, "function");
  assert.equal(typeof api.createAtlasViewModel, "function");
  assert.equal(typeof api.renderOverviewBar, "function");
  assert.equal(typeof api.renderDirectoryMap, "function");

  for (const kind of ["directory", "repository", "folder"]) {
    const def = views.get(`${kind}:vizz-atlas`);
    assert.ok(def && typeof def.render === "function", `expected ${kind}:vizz-atlas view`);
  }
});

// ── 2. Host Theme Reading ────────────────────────────────────────────────────

test("readHostTheme reads light and dark metabrowser CSS tokens without mutating documentElement", () => {
  const tokens = {
    light: {
      "--font-sans": '"Source Sans 3 Variable", sans-serif',
      "--font-serif": '"PT Serif", serif',
      "--font-mono": '"SF Mono", monospace',
      "--surface": "#fdfdfd",
      "--bg": "#f4f6f8",
      "--border": "#d0d7de",
      "--text": "#111827",
      "--accent": "#0969da",
    },
    dark: {
      "--surface": "#1c2128",
      "--bg": "#0d1117",
      "--border": "#30363d",
      "--text": "#e6edf3",
      "--accent": "#58a6ff",
    },
  };

  const lightDoc = createFakeDoc("light", tokens);
  const lightTheme = readHostTheme(lightDoc);
  assert.equal(lightTheme.isDark, false);
  assert.equal(lightTheme.fontSans, '"Source Sans 3 Variable", sans-serif');
  assert.equal(lightTheme.fontSerif, '"PT Serif", serif');
  assert.equal(lightTheme.fontMono, '"SF Mono", monospace');
  assert.equal(lightTheme.surface, "#fdfdfd");
  assert.equal(lightTheme.accent, "#0969da");

  const darkDoc = createFakeDoc("dark", tokens);
  const darkTheme = readHostTheme(darkDoc);
  assert.equal(darkTheme.isDark, true);
  assert.equal(darkTheme.surface, "#1c2128");
  assert.equal(darkTheme.bg, "#0d1117");
  assert.equal(darkTheme.accent, "#58a6ff");

  // Unset data-theme must NOT be mutated by pure readHostTheme()
  const blankDoc = createFakeDoc("", {});
  const fallback = readHostTheme(blankDoc);
  assert.equal(fallback.isDark, false);
  assert.equal(blankDoc.documentElement.dataset.theme, undefined);
});

// ── 3. View Model Normalization ──────────────────────────────────────────────

test("createAtlasViewModel normalizes sidekick, build_all, single dataset, plugin_error, and null payloads", () => {
  const payload = samplePayload();
  const vmSidekick = createAtlasViewModel(payload);
  assert.equal(vmSidekick.ok, true);
  assert.equal(vmSidekick.rootName, "demo-repo");
  assert.equal(vmSidekick.activeDatasetId, "fdu_full");
  assert.equal(vmSidekick.files.length, 3);
  assert.equal(vmSidekick.groups.length, 2);
  assert.equal(vmSidekick.topTypes.length, 3);
  assert.equal(vmSidekick.availableDatasets.length, 2);

  // Switch to lean_full
  const vmLean = createAtlasViewModel(payload, "lean_full");
  assert.equal(vmLean.ok, true);
  assert.equal(vmLean.activeDatasetId, "lean_full");
  assert.equal(vmLean.isLean, true);
  assert.equal(vmLean.stats.sorryFiles, 1);

  // Raw build_all() dict without envelope
  const vmRaw = createAtlasViewModel(payload.datasets);
  assert.equal(vmRaw.ok, true);
  assert.equal(vmRaw.files.length, 3);

  // Single dataset object
  const vmSingle = createAtlasViewModel(payload.datasets.lean_full);
  assert.equal(vmSingle.ok, true);
  assert.equal(vmSingle.activeDatasetId, "lean_full");

  // Metabrowser plugin_error response
  const vmErr = createAtlasViewModel({ type: "plugin_error", detail: "Sidekick timeout" });
  assert.equal(vmErr.ok, false);
  assert.equal(vmErr.error, "Sidekick timeout");

  // Null / undefined / empty object
  for (const empty of [null, undefined, {}, { datasets: {} }]) {
    const vmEmpty = createAtlasViewModel(empty);
    assert.equal(vmEmpty.ok, false);
    assert.equal(vmEmpty.error, null);
    assert.equal(vmEmpty.files.length, 0);
  }
});

// ── 4. Missing loadDataset, Network Error & plugin_error Resilience ──────────

test("null/missing loadDataset, rejected fetch, and plugin_error resolve ready cleanly without throwing", async () => {
  await withMockBrowserEnv({}, async () => {
    const views = new Map();
    registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
    const view = views.get("directory:vizz-atlas");

    // 1. Missing loadDataset & fetchJson -> empty state
    const c1 = makeEl("div");
    const h1 = view.render(c1, { path: "empty-dir" });
    await h1.ready;
    const states1 = collectNodes(h1.root, (n) =>
      n.className.split(" ").includes("mb-vizz-atlas-state")
    );
    assert.equal(states1.length, 1);
    assert.ok(states1[0].children[0].textContent.includes("No indexed files"));
    h1.dispose();

    // 2. loadDataset returns null -> empty state
    const c2 = makeEl("div");
    const h2 = view.render(c2, { path: "null-dir", loadDataset: async () => null });
    await h2.ready;
    const states2 = collectNodes(h2.root, (n) =>
      n.className.split(" ").includes("mb-vizz-atlas-state")
    );
    assert.equal(states2.length, 1);
    h2.dispose();

    // 3. loadDataset rejects with network error -> error state, resolved ready
    const c3 = makeEl("div");
    const h3 = view.render(c3, {
      path: "err-dir",
      loadDataset: async () => {
        throw new Error("ECONNREFUSED 127.0.0.1");
      },
    });
    await h3.ready;
    const errStates = collectNodes(h3.root, (n) => n.className.includes("is-error"));
    assert.equal(errStates.length, 1);
    assert.ok(errStates[0].children[1].textContent.includes("ECONNREFUSED"));
    h3.dispose();

    // 4. fetchJson returns plugin_error -> error state
    const c4 = makeEl("div");
    const h4 = view.render(c4, {
      path: "sidekick-err",
      fetchJson: async () => ({ type: "plugin_error", detail: "Index unavailable" }),
    });
    await h4.ready;
    const errStates4 = collectNodes(h4.root, (n) => n.className.includes("is-error"));
    assert.equal(errStates4.length, 1);
    assert.equal(errStates4[0].children[1].textContent, "Index unavailable");
    h4.dispose();
  });
});

// ── 5. XSS Escaping & Hostile CSS Color Rejection ────────────────────────────

test("XSS payloads in hostile repo names, filenames, leads, and colors are strictly escaped", async () => {
  await withMockBrowserEnv({ withGlobals: { VizCanvas } }, async () => {
    const views = new Map();
    registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
    const view = views.get("directory:vizz-atlas");

    const xssPayload = {
      root: '<img src=x onerror="alert(1)">',
      datasets: {
        fdu_full: {
          id: "fdu_full",
          stats: { files: 1, symbols: 2, edges: 0, loc: 42 },
          ftPalette: {
            rust: {
              label: '<script>alert("fam")</script>',
              light: 'javascript:alert(1); background:url("https://evil")',
              dark: "expression(alert(1))",
            },
          },
          topTypes: [{ fam: "rust", count: 1, loc: 42 }],
          groups: {
            evil: { label: '<b>evil</b>"dir', zone: "core", color: "url(javascript:alert(1))" },
          },
          files: [
            {
              i: 0,
              n: "<img src=x onerror=alert(1)>.rs",
              p: 'src/<img src=x onerror="alert(2)">.rs',
              g: "evil",
              z: "core",
              cat: "code",
              ft: "rust",
              fam: "rust",
              loc: 42,
              sc: 2,
              in: 0,
              out: 0,
              l: 0,
              cyc: 0,
              lead: "<script>steal()</script>",
            },
          ],
          edges: [],
        },
      },
    };

    const container = makeEl("div");
    const handle = view.render(container, {
      path: '<svg onload="alert(3)">',
      loadDataset: async () => xssPayload,
    });
    await handle.ready;

    // 1. Every DOM node outside tooltip meta must have ZERO innerHTML injection; hostile strings live only in textContent
    const fileRows = collectNodes(handle.root, (n) => n.className === "mb-vizz-atlas-file-row");
    assert.equal(fileRows.length, 1);
    const nameNode = collectNodes(fileRows[0], (n) => n.className === "mb-vizz-atlas-file-name")[0];
    assert.equal(nameNode.textContent, 'src/<img src=x onerror="alert(2)">.rs');
    assert.equal(nameNode.innerHTML, "");

    // 2. Hostile CSS colors are sanitized to fallback hex (#64748b), never injected into style
    const swatch = collectNodes(fileRows[0], (n) => n.className === "mb-vizz-atlas-file-swatch")[0];
    assert.equal(swatch.style.backgroundColor, "#64748b");

    // 3. Hovering triggers VizCanvas.renderTooltipSpec whose HTML escapes all <script>/<img/> tags
    fileRows[0].dispatch("pointerenter", { clientX: 50, clientY: 60 });
    const ttMeta = collectNodes(handle.root, (n) => n.className === "ht-meta")[0];
    assert.ok(ttMeta.innerHTML.includes("&lt;script&gt;"), "tooltip must HTML-escape script tags");
    assert.ok(!ttMeta.innerHTML.includes("<script>"), "raw <script> must never appear in tooltip HTML");
    assert.ok(!ttMeta.innerHTML.includes("javascript:"), "hostile CSS color must never appear in tooltip HTML");

    handle.dispose();
  });
});

// ── 6. Staged Handoff: cancelPending() Preserves DOM ─────────────────────────

test("staged handoff: cancelPending() halts in-flight fetch, rAF, and timers without clearing DOM", async () => {
  await withMockBrowserEnv({}, async ({ getRafStats }) => {
    const views = new Map();
    registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
    const view = views.get("directory:vizz-atlas");

    // Case A: cancelPending() BEFORE loadDataset settles aborts signal and leaves root DOM intact
    let resolveDeferred;
    let capturedSignal = null;
    const containerA = makeEl("div");
    const handleA = view.render(containerA, {
      path: "slow-repo",
      loadDataset: (_path, opts) => {
        capturedSignal = opts?.signal || null;
        return new Promise((resolve) => {
          resolveDeferred = resolve;
        });
      },
    });
    assert.equal(containerA.children.length, 1);
    assert.equal(containerA.children[0], handleA.root);

    let timerFired = false;
    handleA.scheduleIdleCheck(() => {
      timerFired = true;
    }, 5);

    handleA.cancelPending();
    assert.equal(handleA.getState().cancelled, true);
    assert.equal(capturedSignal.aborted, true, "AbortController signal must be aborted on cancelPending()");
    // DOM MUST remain intact during staged handoff
    assert.equal(containerA.children.length, 1, "cancelPending() must NOT remove root from container");
    assert.equal(containerA.children[0], handleA.root);

    // Late resolution after cancelPending() must NOT render new dataset rows
    resolveDeferred(samplePayload());
    await handleA.ready;
    assert.equal(
      collectNodes(handleA.root, (n) => n.className === "mb-vizz-atlas-file-row").length,
      0,
      "late fetch completion after cancelPending() must be ignored"
    );
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(timerFired, false, "pending timers must be cancelled by cancelPending()");
    handleA.dispose();

    // Case B: cancelPending() AFTER render cancels scheduled rAF without removing rendered DOM
    const containerB = makeEl("div");
    const handleB = view.render(containerB, {
      path: "rendered-repo",
      loadDataset: async () => samplePayload(),
    });
    await handleB.ready;
    const rowsBefore = collectNodes(handleB.root, (n) => n.className === "mb-vizz-atlas-file-row").length;
    assert.equal(rowsBefore, 3);
    assert.ok(getRafStats().pending >= 1, "expected post-paint rAF scheduled");

    handleB.cancelPending();
    assert.equal(getRafStats().pending, 0, "cancelPending() must cancel all pending rAFs");
    assert.equal(
      collectNodes(handleB.root, (n) => n.className === "mb-vizz-atlas-file-row").length,
      3,
      "cancelPending() must leave rendered DOM intact"
    );
    handleB.dispose();
  });
});

// ── 7. Staged Handoff: dispose() Preserves Sibling Nodes & Idempotency ───────

test("staged handoff: dispose() removes only owned root, preserves incoming sibling nodes, and is idempotent", async () => {
  await withMockBrowserEnv({ withGlobals: { VizCanvas, TooltipDock, AtlasShell } }, async () => {
    const views = new Map();
    registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
    const view = views.get("repository:vizz-atlas");

    const container = makeEl("div");
    const handle = view.render(container, {
      path: "repo-a",
      loadDataset: async () => samplePayload(),
    });
    await handle.ready;
    assert.ok(countAllListeners(handle.root) > 0, "mounted view should attach interactive listeners");

    // Simulate metabrowser staged handoff: incoming replacement view appends sibling before old dispose()
    const incomingSibling = makeEl("div");
    incomingSibling.className = "incoming-next-view";
    container.appendChild(incomingSibling);
    assert.equal(container.children.length, 2);

    handle.dispose();
    assert.equal(handle.root.parentNode, null, "owned root must be removed on dispose()");
    assert.equal(container.children.length, 1, "only owned root may be removed from container");
    assert.equal(container.children[0], incomingSibling, "incoming sibling node must stay mounted");
    assert.equal(incomingSibling.parentNode, container);
    assert.equal(countAllListeners(handle.root), 0, "all DOM event listeners must be removed on dispose()");

    // Repeated dispose() calls must be completely idempotent and leave sibling intact
    handle.dispose();
    handle.dispose();
    assert.equal(container.children.length, 1);
    assert.equal(container.children[0], incomingSibling);
  });
});

// ── 8. Post-Dispose No-Op Safety ─────────────────────────────────────────────

test("post-dispose calls to handle methods and stale DOM events are strict no-ops", async () => {
  await withMockBrowserEnv({ withGlobals: { VizDoc, AtlasShell, VizCanvas } }, async ({ getRafStats }) => {
    const views = new Map();
    registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
    const view = views.get("directory:vizz-atlas");

    let textLoads = 0;
    const container = makeEl("div");
    const handle = view.render(container, {
      path: "repo-noop",
      loadDataset: async () => samplePayload(),
      loadText: async () => {
        textLoads++;
        return "fn main() {}\n";
      },
    });
    await handle.ready;

    const firstRow = collectNodes(handle.root, (n) => n.className === "mb-vizz-atlas-file-row")[0];
    handle.dispose();

    const rafBefore = getRafStats().scheduled;
    handle.setDataset("lean_full");
    handle.setFilter({ family: "rust", query: "engine" });
    await handle.openFile("src/core/engine.rs");
    handle.refreshTheme();
    handle.cancelPending();
    firstRow.dispatch("click");
    firstRow.dispatch("pointerenter", { clientX: 10, clientY: 10 });

    assert.equal(textLoads, 0, "post-dispose openFile/click must not fetch file text");
    assert.equal(getRafStats().scheduled, rafBefore, "post-dispose calls must not schedule rAF");
    assert.equal(handle.getState().vizDocBudgetBytes, 0, "post-dispose calls must not allocate GPU bytes");
  });
});

// ── 9. Verbatim Path Identity (%25, %5C, Unicode) ────────────────────────────

test("ctx.path and file paths preserve escaped %25 and %5C identities verbatim", async () => {
  await withMockBrowserEnv({ withGlobals: { VizDoc, AtlasShell } }, async () => {
    const views = new Map();
    registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
    const view = views.get("directory:vizz-atlas");

    const trickyDir = "reports/100%25_metrics%5Cαβγ";
    const trickyFile = "reports/100%25_metrics%5Cnotes.md";
    const receivedDatasetPaths = [];
    const receivedTextPaths = [];

    const payload = {
      root: "escaped-repo",
      datasets: {
        fdu_full: {
          id: "fdu_full",
          stats: { files: 1, symbols: 0, edges: 0, loc: 10 },
          ftPalette: { markdown: { label: "Markdown", light: "#0070b6", dark: "#2c98eb" } },
          topTypes: [{ fam: "markdown", count: 1, loc: 10 }],
          groups: { reports: { label: "reports/", zone: "docs", color: "#0070b6" } },
          files: [
            {
              i: 0,
              n: "100%25_metrics%5Cnotes.md",
              p: trickyFile,
              g: "reports",
              z: "docs",
              cat: "doc",
              ft: "markdown",
              fam: "markdown",
              loc: 10,
              sc: 0,
              in: 0,
              out: 0,
              l: 0,
              cyc: 0,
            },
          ],
          edges: [],
        },
      },
    };

    const container = makeEl("div");
    const handle = view.render(container, {
      path: trickyDir,
      loadDataset: async (p) => {
        receivedDatasetPaths.push(p);
        return payload;
      },
      loadText: async (p) => {
        receivedTextPaths.push(p);
        return "# Escaped Path Note\n\nBody.\n";
      },
    });
    await handle.ready;

    assert.equal(handle.path, trickyDir);
    assert.equal(handle.root.getAttribute("data-vizz-path"), trickyDir);
    assert.deepEqual(receivedDatasetPaths, [trickyDir]);

    await handle.openFile(trickyFile);
    assert.deepEqual(receivedTextPaths, [trickyFile]);
    handle.dispose();

    // Also verify fetchJson query string preserves %25 / %5C round-trip via encodeURIComponent
    const fetchedUrls = [];
    const container2 = makeEl("div");
    const handle2 = view.render(container2, {
      path: trickyDir,
      fetchJson: async (url) => {
        fetchedUrls.push(url);
        return payload;
      },
    });
    await handle2.ready;
    assert.equal(fetchedUrls.length, 1);
    const parsedUrl = new URL(fetchedUrls[0], "http://127.0.0.1");
    assert.equal(
      parsedUrl.searchParams.get("path"),
      trickyDir,
      "query parameter must decode back to exact escaped ctx.path identity"
    );
    handle2.dispose();
  });
});

// ── 10. VizCanvas OKLCH Hover & TooltipDock + AtlasShell Docking ─────────────

test("VizCanvas OKLCH hoverColor preserves identity hue and TooltipDock + AtlasShell dock tooltips", async () => {
  await withMockBrowserEnv(
    { withGlobals: { VizCanvas, TooltipDock, AtlasShell } },
    async () => {
      const views = new Map();
      registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
      const view = views.get("directory:vizz-atlas");

      const container = makeEl("div");
      const handle = view.render(container, {
        path: "oklch-repo",
        loadDataset: async () => samplePayload(),
      });
      await handle.ready;

      const rustRow = collectNodes(
        handle.root,
        (n) => n.className === "mb-vizz-atlas-file-row" && n.getAttribute("data-family") === "rust"
      )[0];
      assert.ok(rustRow);
      const swatch = collectNodes(rustRow, (n) => n.className === "mb-vizz-atlas-file-swatch")[0];
      const baseColor = swatch.style.backgroundColor;
      assert.equal(baseColor, "#c86d3b");

      rustRow.dispatch("pointerenter", { clientX: 80, clientY: 90 });
      const hoveredColor = swatch.style.backgroundColor;
      assert.notEqual(hoveredColor, baseColor, "hover must deepen OKLCH lightness in light theme");
      assert.equal(hoveredColor, VizCanvas.hoverColor(baseColor, false));

      // Tooltip panel receives docked transform and formatted content
      const tooltip = collectNodes(handle.root, (n) => n.className === "mb-vizz-atlas-tooltip")[0];
      assert.ok(tooltip.classList.contains("is-vis"), "dock controller must reveal tooltip on hover");
      assert.match(tooltip.style.transform, /translate3d\(/, "TooltipDock must position via GPU translate3d");
      const ttTitle = collectNodes(tooltip, (n) => n.className === "ht-title")[0];
      assert.equal(ttTitle.textContent, "engine.rs");

      rustRow.dispatch("pointerleave");
      assert.equal(swatch.style.backgroundColor, baseColor, "pointerleave must restore exact base hue");
      handle.dispose();
    }
  );
});

// ── 11. VizDoc Retina Preview & SurfaceBudget Zeroing ────────────────────────

test("clicking a file loads via AtlasShell.ContentLoader, mounts VizDoc TileRibbon, and zeroes VRAM on dispose()", async () => {
  await withMockBrowserEnv({ withGlobals: { VizDoc, AtlasShell, VizCanvas } }, async () => {
    const views = new Map();
    registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
    const view = views.get("directory:vizz-atlas");

    let fetchCount = 0;
    const container = makeEl("div");
    const handle = view.render(container, {
      path: "vizdoc-repo",
      loadDataset: async () => samplePayload(),
      loadText: async (filePath) => {
        fetchCount++;
        return `# Preview for ${filePath}\n\n## Details\n\n` + "Body prose line.\n".repeat(40);
      },
    });
    await handle.ready;

    assert.equal(handle.getState().hasVizDocRegistry, true);
    assert.equal(handle.getState().vizDocBudgetBytes, 0);

    await handle.openFile("docs/README.md");
    assert.equal(fetchCount, 1);
    assert.ok(
      handle.getState().vizDocBudgetBytes > 0,
      "opening a file with VizDoc loaded must rasterize Retina TileRibbon tiles"
    );

    // Re-opening the same file hits AtlasShell ContentLoader LRU cache (no duplicate fetch)
    await handle.openFile("docs/README.md");
    assert.equal(fetchCount, 1, "AtlasShell.ContentLoader must serve cached text without refetching");

    const previewPane = collectNodes(handle.root, (n) => n.className === "mb-vizz-atlas-preview")[0];
    assert.ok(previewPane.classList.contains("is-open"));

    handle.dispose();
    assert.equal(
      handle.getState().vizDocBudgetBytes,
      0,
      "dispose() must release all VizDoc GPU backing stores"
    );
  });
});

// ── 12. CodeRiver + CanvasMotion Dataset Switching & Lifecycle ───────────────

test("CodeRiver + CanvasMotion renders layer river, switches to Lean 4 dataset, and cleans up buffers", async () => {
  await withMockBrowserEnv(
    { withGlobals: { CodeRiver, CanvasMotion, VizCanvas, AtlasShell } },
    async () => {
      const views = new Map();
      registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
      const view = views.get("directory:vizz-atlas");

      const container = makeEl("div");
      const handle = view.render(container, {
        path: "lean-repo",
        loadDataset: async () => samplePayload(),
      });
      await handle.ready;

      const riverCanvas = collectNodes(
        handle.root,
        (n) => n.className === "mb-vizz-atlas-river-canvas"
      )[0];
      assert.ok(riverCanvas, "CodeRiver canvas must mount when CodeRiver is loaded");
      assert.ok(
        riverCanvas._ctx2d && riverCanvas._ctx2d.ops.includes("fill"),
        "CodeRiver must draw streamgraph geometry onto the canvas"
      );

      // Switch to Lean 4 dataset via switcher tab
      const leanTab = collectNodes(
        handle.root,
        (n) => n.className.includes("mb-vizz-atlas-tab") && n.getAttribute("data-dataset-id") === "lean_full"
      )[0];
      assert.ok(leanTab);
      leanTab.dispatch("click");

      assert.equal(handle.getState().activeDatasetId, "lean_full");
      assert.equal(handle.getState().fileCount, 2);
      const riverHead = collectNodes(handle.root, (n) => n.className === "mb-vizz-atlas-river-head")[0];
      assert.ok(riverHead.textContent.includes("Dependency River"));
      assert.ok(!riverHead.textContent.includes("Proof Dependency River"));

      const leanCanvas = collectNodes(
        handle.root,
        (n) => n.className === "mb-vizz-atlas-river-canvas"
      )[0];
      handle.cancelPending();
      assert.equal(leanCanvas.width, 640, "cancelPending() must not zero canvas while DOM stays visible");

      handle.dispose();
      assert.equal(leanCanvas.width, 0, "dispose() must zero canvas width to release GPU backing store");
      assert.equal(leanCanvas.height, 0, "dispose() must zero canvas height to release GPU backing store");
    }
  );
});

// ── 13. Overview Bar & Directory Map Interactive Filtering ───────────────────

test("renderOverviewBar and renderDirectoryMap filter by file-type family and search query", () => {
  const doc = createFakeDoc("light");
  const theme = readHostTheme(doc);
  const vm = createAtlasViewModel(samplePayload());

  const overviewContainer = makeEl("div");
  const mapContainer = makeEl("div");

  let mapHandle = null;
  const overviewHandle = renderOverviewBar(overviewContainer, vm, theme, {
    doc,
    onSelectFamily: (fam) => {
      if (mapHandle) mapHandle.updateFilter({ family: fam });
    },
  });
  mapHandle = renderDirectoryMap(mapContainer, vm, theme, { doc });

  assert.equal(
    collectNodes(mapHandle.root, (n) => n.className === "mb-vizz-atlas-file-row").length,
    3
  );

  // Click Rust legend pill -> filters to 1 file
  const rustPill = collectNodes(
    overviewHandle.root,
    (n) => n.className === "mb-vizz-atlas-pill" && n.getAttribute("data-family") === "rust"
  )[0];
  assert.ok(rustPill);
  rustPill.dispatch("click");
  assert.equal(overviewHandle.activeFamily, "rust");
  assert.equal(
    collectNodes(mapHandle.root, (n) => n.className === "mb-vizz-atlas-file-row").length,
    1
  );

  // Click Rust pill again -> clears filter back to 3 files
  rustPill.dispatch("click");
  assert.equal(overviewHandle.activeFamily, null);
  assert.equal(
    collectNodes(mapHandle.root, (n) => n.className === "mb-vizz-atlas-file-row").length,
    3
  );

  // Search query narrows to README.md; non-matching query shows empty message
  mapHandle.updateFilter({ query: "readme" });
  assert.equal(
    collectNodes(mapHandle.root, (n) => n.className === "mb-vizz-atlas-file-row").length,
    1
  );
  mapHandle.updateFilter({ query: "nonexistent-xyz" });
  assert.equal(
    collectNodes(mapHandle.root, (n) => n.className === "mb-vizz-atlas-empty").length,
    1
  );

  overviewHandle.dispose();
  mapHandle.dispose();
  assert.equal(overviewContainer.children.length, 0);
  assert.equal(mapContainer.children.length, 0);
});

// ── 14. P1.2: Host Theme Non-Mutation, OKLCH Normalization & refreshTheme() ──

test("with AtlasShell loaded, mount never mutates host data-theme and refreshTheme() switches Light -> Dark including open VizDoc ribbon", async () => {
  const oklchTokens = {
    light: {
      "--surface": "oklch(0.99 0.005 240)",
      "--accent": "oklch(0.55 0.14 245)",
    },
    dark: {
      "--surface": "oklch(0.24 0.02 260)",
      "--accent": "oklch(0.75 0.12 245)",
    },
  };
  const doc = createFakeDoc("", oklchTokens);

  let ribbonThemeUpdates = [];
  const wrappedVizDoc = {
    ...VizDoc,
    mountTileRibbon(container, opts) {
      const inner = VizDoc.mountTileRibbon(container, opts);
      return {
        ...inner,
        setTheme(nextTheme) {
          ribbonThemeUpdates.push(nextTheme);
          return inner.setTheme(nextTheme);
        },
      };
    },
  };

  await withMockBrowserEnv(
    {
      doc,
      withGlobals: {
        AtlasShell,
        VizCanvas,
        TooltipDock,
        VizDoc: wrappedVizDoc,
      },
    },
    async () => {
      const views = new Map();
      registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
      const view = views.get("directory:vizz-atlas");

      const container = makeEl("div");
      const handle = view.render(container, {
        doc,
        path: "theme-repo",
        loadDataset: async () => samplePayload(),
        loadText: async () => "# Theme Test\n\nBody.\n",
      });
      await handle.ready;

      // Host documentElement.dataset.theme MUST remain untouched (still undefined!)
      assert.equal(doc.documentElement.dataset.theme, undefined);
      assert.equal(doc.documentElement.getAttribute("data-theme"), null);

      // readHostTheme normalizes OKLCH CSS tokens to strict #rrggbb hex via VizCanvas.oklchToHex
      const lightHost = readHostTheme(doc);
      assert.equal(lightHost.isDark, false);
      assert.match(lightHost.surface, /^#[0-9a-f]{6}$/);
      assert.equal(lightHost.accent, VizCanvas.oklchToHex(0.55, 0.14, 245));

      const lightRustRow = collectNodes(
        handle.root,
        (n) => n.className === "mb-vizz-atlas-file-row" && n.getAttribute("data-family") === "rust"
      )[0];
      const lightSwatch = collectNodes(
        lightRustRow,
        (n) => n.className === "mb-vizz-atlas-file-swatch"
      )[0];
      assert.equal(lightSwatch.style.backgroundColor, "#c86d3b");

      // Open a VizDoc preview before toggling theme
      await handle.openFile("docs/README.md");
      assert.equal(ribbonThemeUpdates.length, 0);

      // Host toggles to dark theme and calls refreshTheme()
      doc.documentElement.setAttribute("data-theme", "dark");
      handle.refreshTheme();

      const darkRustRow = collectNodes(
        handle.root,
        (n) => n.className === "mb-vizz-atlas-file-row" && n.getAttribute("data-family") === "rust"
      )[0];
      const darkSwatch = collectNodes(
        darkRustRow,
        (n) => n.className === "mb-vizz-atlas-file-swatch"
      )[0];
      assert.equal(darkSwatch.style.backgroundColor, "#ea9c6c", "swatch must repaint to dark palette");

      // Already-open VizDoc TileRibbon received setTheme(darkTheme)
      assert.equal(ribbonThemeUpdates.length, 1);
      assert.equal(ribbonThemeUpdates[0].isDark, true);
      assert.equal(ribbonThemeUpdates[0].accent, VizCanvas.oklchToHex(0.75, 0.12, 245));

      // Hovering in Dark mode uses dark badge color (#ea9c6c), not light (#c86d3b)
      darkRustRow.dispatch("pointerenter", { clientX: 60, clientY: 80 });
      const ttMeta = collectNodes(handle.root, (n) => n.className === "ht-meta")[0];
      assert.ok(ttMeta.innerHTML.includes("#ea9c6c"), "tooltip badge must use dark color in Dark mode");
      assert.ok(!ttMeta.innerHTML.includes("#c86d3b"), "light badge color must not leak in Dark mode");

      handle.dispose();
    }
  );
});

// ── 15. P1.3: Preview Async Ordering Races & Zero GPU Leak on Close / Switch ─

test("closePreview(), dataset switch, and rapid file clicks prevent stale previews and leak zero VizDoc GPU bytes", async () => {
  await withMockBrowserEnv({ withGlobals: { VizDoc, AtlasShell, VizCanvas } }, async () => {
    const views = new Map();
    registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
    const view = views.get("directory:vizz-atlas");

    // Case A: openFile -> closePreview -> late loadText resolution leaks 0 GPU bytes
    let resolveSlowA;
    let signalA = null;
    const containerA = makeEl("div");
    const handleA = view.render(containerA, {
      path: "race-close",
      loadDataset: async () => samplePayload(),
      loadText: (_p, opts) => {
        signalA = opts?.signal || null;
        return new Promise((resolve) => {
          resolveSlowA = resolve;
        });
      },
    });
    await handleA.ready;

    const openPromiseA = handleA.openFile("src/core/engine.rs");
    const closeBtn = collectNodes(handleA.root, (n) => n.className === "mb-vizz-atlas-preview-close")[0];
    closeBtn.dispatch("click");
    assert.equal(signalA.aborted, true, "closePreview() must abort in-flight file fetch");

    resolveSlowA("pub fn late_resolve() {}\n".repeat(40));
    await openPromiseA;

    const previewPaneA = collectNodes(handleA.root, (n) => n.className === "mb-vizz-atlas-preview")[0];
    const previewBodyA = collectNodes(handleA.root, (n) => n.className === "mb-vizz-atlas-preview-ribbon")[0];
    assert.equal(previewPaneA.classList.contains("is-open"), false);
    assert.equal(previewBodyA.children.length, 0, "previewBody must stay empty after closePreview()");
    assert.equal(
      handleA.getState().vizDocBudgetBytes,
      0,
      "late resolution after closePreview() must allocate ZERO GPU bytes"
    );
    handleA.dispose();

    // Case B: openFile -> setDataset -> late loadText resolution leaks 0 GPU bytes
    let resolveSlowB;
    const containerB = makeEl("div");
    const handleB = view.render(containerB, {
      path: "race-dataset",
      loadDataset: async () => samplePayload(),
      loadText: () =>
        new Promise((resolve) => {
          resolveSlowB = resolve;
        }),
    });
    await handleB.ready;

    const openPromiseB = handleB.openFile("src/core/engine.rs");
    handleB.setDataset("lean_full");
    resolveSlowB("pub fn stale_dataset_file() {}\n".repeat(40));
    await openPromiseB;

    assert.equal(handleB.getState().activeDatasetId, "lean_full");
    assert.equal(handleB.getState().previewOpen, false);
    assert.equal(
      handleB.getState().vizDocBudgetBytes,
      0,
      "late resolution after dataset switch must allocate ZERO GPU bytes"
    );
    handleB.dispose();

    // Case C: rapid file clicks (slow A then fast B); B finishes first, late A must not overwrite B
    const resolvers = new Map();
    const signals = new Map();
    const containerC = makeEl("div");
    const handleC = view.render(containerC, {
      path: "race-rapid",
      loadDataset: async () => samplePayload(),
      loadText: (p, opts) => {
        signals.set(p, opts?.signal || null);
        return new Promise((resolve) => {
          resolvers.set(p, resolve);
        });
      },
    });
    await handleC.ready;

    const pSlow = handleC.openFile("src/core/engine.rs");
    const pFast = handleC.openFile("src/core/cli.py");
    assert.equal(signals.get("src/core/engine.rs").aborted, true, "superseded click must abort file A");
    assert.equal(signals.get("src/core/cli.py").aborted, false);

    resolvers.get("src/core/cli.py")("def fast_winner():\n    return 42\n");
    await pFast;
    const titleElC = collectNodes(handleC.root, (n) => n.className === "mb-vizz-atlas-preview-title")[0];
    assert.equal(titleElC.textContent, "src/core/cli.py");

    resolvers.get("src/core/engine.rs")("pub fn slow_loser() {}\n");
    await pSlow;
    assert.equal(titleElC.textContent, "src/core/cli.py", "stale slower load must not overwrite newer file");
    handleC.dispose();
  });
});

// ── 16. P1.4: cancelPending() Aborts fileApiBase fetch() & Blocks Post-Cancel Timers ─

test("cancelPending() aborts live fileApiBase fetch(), prevents fallback fetch, and blocks post-cancel timers", async () => {
  const savedSetTimeout = globalThis.setTimeout;
  const savedClearTimeout = globalThis.clearTimeout;
  let timersArmed = 0;

  await withMockBrowserEnv(
    { withGlobals: { AtlasShell, VizCanvas, TooltipDock } },
    async () => {
      const views = new Map();
      registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
      const view = views.get("directory:vizz-atlas");

      // Case A: live fileApiBase fetch receives AbortSignal + same-origin credentials and is aborted on cancelPending()
      let fetchCalls = 0;
      let capturedFetchInit = null;
      let resolveFetch;
      const containerA = makeEl("div");
      const handleA = view.render(containerA, {
        path: "live-api-repo",
        fileApiBase: "/api/plugin/vizz-atlas",
        loadDataset: async () => samplePayload(),
        fetch: (_url, init) => {
          fetchCalls++;
          capturedFetchInit = init;
          return new Promise((resolve) => {
            resolveFetch = resolve;
          });
        },
      });
      await handleA.ready;

      const openP = handleA.openFile("src/core/engine.rs");
      assert.equal(fetchCalls, 1);
      assert.ok(capturedFetchInit && capturedFetchInit.signal, "live fetch must pass AbortSignal");
      assert.equal(capturedFetchInit.credentials, "same-origin");
      assert.equal(capturedFetchInit.signal.aborted, false);

      handleA.cancelPending();
      assert.equal(capturedFetchInit.signal.aborted, true, "cancelPending() must abort live fetch");
      resolveFetch({ ok: true, text: async () => "late body" });
      await openP;
      handleA.dispose();

      // Case B: when both loadText and fileApiBase are configured, aborting loadText via cancelPending()
      // must NEVER fall through to fire a fresh live fetch()!
      let fallbackFetchCount = 0;
      let rejectCustom;
      const containerB = makeEl("div");
      const handleB = view.render(containerB, {
        path: "dual-loader-repo",
        fileApiBase: "/api/plugin/vizz-atlas",
        loadDataset: async () => samplePayload(),
        loadText: () =>
          new Promise((_res, rej) => {
            rejectCustom = rej;
          }),
        fetch: async () => {
          fallbackFetchCount++;
          return { ok: true, text: async () => "should not fire" };
        },
      });
      await handleB.ready;

      const openP2 = handleB.openFile("src/core/engine.rs");
      handleB.cancelPending();
      rejectCustom(new Error("AbortError"));
      await openP2;
      assert.equal(
        fallbackFetchCount,
        0,
        "cancelPending() must prevent ContentLoader from falling through to fileApiBase fetch()"
      );
      handleB.dispose();

      // Case C: post-cancel pointerleave / click / filter interactions arm ZERO new setTimeout timers
      const containerC = makeEl("div");
      const handleC = view.render(containerC, {
        path: "post-cancel-timers",
        loadDataset: async () => samplePayload(),
      });
      await handleC.ready;

      const rustRow = collectNodes(
        handleC.root,
        (n) => n.className === "mb-vizz-atlas-file-row" && n.getAttribute("data-family") === "rust"
      )[0];
      rustRow.dispatch("pointerenter", { clientX: 50, clientY: 50 });

      handleC.cancelPending();

      try {
        globalThis.setTimeout = (...args) => {
          timersArmed++;
          return savedSetTimeout(...args);
        };
        globalThis.clearTimeout = savedClearTimeout;

        rustRow.dispatch("pointerleave");
        const tooltip = collectNodes(handleC.root, (n) => n.className === "mb-vizz-atlas-tooltip")[0];
        tooltip.dispatch("mouseleave");
        const rustPill = collectNodes(
          handleC.root,
          (n) => n.className === "mb-vizz-atlas-pill" && n.getAttribute("data-family") === "rust"
        )[0];
        rustPill.dispatch("click");
        const closeBtn = collectNodes(handleC.root, (n) => n.className === "mb-vizz-atlas-preview-close")[0];
        closeBtn.dispatch("click");

        assert.equal(timersArmed, 0, "no setTimeout timers may be armed after cancelPending()");
      } finally {
        globalThis.setTimeout = savedSetTimeout;
        globalThis.clearTimeout = savedClearTimeout;
      }

      handleC.dispose();
    }
  );
});

// ── 17. P2.8: Prototype Keys, Frozen Tooltip Preservation & Switch Cleanup ───

test("createAtlasViewModel resists Object.prototype key collisions and docked tooltips respect freeze and dataset switch", async () => {
  // 1. Prototype-key collision safety
  const protoPayload = {
    root: "proto-repo",
    datasets: {
      toString: {
        id: "toString",
        files: [
          {
            i: 0,
            n: "weird.rs",
            p: "src/weird.rs",
            g: "__proto__",
            cat: "toString",
            fam: "__proto__",
            loc: 25,
            sc: 1,
            l: 0,
          },
          {
            i: 1,
            n: "ctor.rs",
            p: "src/ctor.rs",
            g: "constructor",
            cat: "constructor",
            fam: "constructor",
            loc: 15,
            sc: 1,
            l: 0,
          },
        ],
        edges: [],
      },
    },
  };
  const vm = createAtlasViewModel(protoPayload, "toString");
  assert.equal(vm.ok, true);
  assert.equal(vm.activeDatasetId, "toString");
  assert.equal(vm.stats.cats.toString, 1, "cat:'toString' must accumulate numerically, not concatenate Function.toString");
  assert.equal(vm.stats.cats.constructor, 1);
  assert.equal(Object.getPrototypeOf(vm.stats.cats), null);
  assert.equal(vm.files[0].colorLight, "#64748b");
  assert.equal(vm.groups.length, 2);

  // 2. Frozen tooltip preservation while panelHovered / pinned, and hide on dataset switch
  await withMockBrowserEnv(
    { withGlobals: { VizCanvas, TooltipDock, AtlasShell } },
    async () => {
      const views = new Map();
      registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
      const view = views.get("directory:vizz-atlas");

      const container = makeEl("div");
      const handle = view.render(container, {
        path: "tooltip-freeze-repo",
        loadDataset: async () => samplePayload(),
      });
      await handle.ready;

      const rows = collectNodes(handle.root, (n) => n.className === "mb-vizz-atlas-file-row");
      assert.equal(rows.length, 3);
      const tooltip = collectNodes(handle.root, (n) => n.className === "mb-vizz-atlas-tooltip")[0];
      const ttTitle = collectNodes(tooltip, (n) => n.className === "ht-title")[0];

      // Hover first file (engine.rs)
      rows[0].dispatch("pointerenter", { clientX: 60, clientY: 60 });
      assert.equal(ttTitle.textContent, "engine.rs");
      assert.ok(tooltip.classList.contains("is-vis"));

      // Enter tooltip panel -> freezes content against stray hovers on row 1 (cli.py)
      tooltip.dispatch("mouseenter");
      rows[1].dispatch("pointerenter", { clientX: 80, clientY: 90 });
      assert.equal(
        ttTitle.textContent,
        "engine.rs",
        "stray hover while panelHovered must NOT overwrite frozen tooltip text"
      );

      // Switching dataset must hide the active tooltip cleanly
      handle.setDataset("lean_full");
      assert.equal(
        tooltip.classList.contains("is-vis"),
        false,
        "dataset switch must hide previous dataset's tooltip"
      );

      handle.dispose();
    }
  );
});

// ── 18. P2.9: Incoming Staged-Handoff Preserves Outgoing Sibling Before ready ─

test("staged handoff: incoming render() appends root without destroying outgoing sibling before ready", async () => {
  await withMockBrowserEnv({}, async () => {
    const views = new Map();
    registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
    const view = views.get("directory:vizz-atlas");

    const container = makeEl("div");
    const outgoingSibling = makeEl("div");
    outgoingSibling.className = "outgoing-active-view";
    container.appendChild(outgoingSibling);

    let resolveDataset;
    const handle = view.render(container, {
      path: "staged-incoming",
      loadDataset: () =>
        new Promise((resolve) => {
          resolveDataset = resolve;
        }),
    });

    // While ready is pending, outgoing sibling MUST remain mounted and incoming root stays hidden
    assert.equal(container.children.length, 2, "must append rather than replaceChildren()");
    assert.equal(container.children[0], outgoingSibling);
    assert.equal(outgoingSibling.parentNode, container);
    assert.equal(container.children[1], handle.root);
    assert.equal(handle.root.style.display, "none");

    resolveDataset(samplePayload());
    await handle.ready;

    // Once ready settles, incoming root is revealed and outgoing sibling remains intact for host dispose()
    assert.equal(handle.root.style.display, "");
    assert.equal(outgoingSibling.parentNode, container);

    handle.dispose();
    assert.equal(container.children.length, 1);
    assert.equal(container.children[0], outgoingSibling);
  });
});

// ── 19. P2.6 & P3.11: Retina CodeRiver, Filter Updates, Unavailable Notice, Escape & CSS ─

test("CodeRiver Retina DPR, filtered dark series, VizDoc unavailable notice, doc.defaultView Escape, and styles.css parity", async () => {
  const doc = createFakeDoc("dark");
  doc.defaultView.devicePixelRatio = 2;

  const capturedRiverCfgs = [];
  const spyCodeRiver = {
    ...CodeRiver,
    renderRiver(ctx, rect, cfg) {
      capturedRiverCfgs.push({ rect, cfg });
      return CodeRiver.renderRiver(ctx, rect, cfg);
    },
  };

  await withMockBrowserEnv(
    {
      doc,
      withGlobals: {
        VizDoc,
        VizCanvas,
        TooltipDock,
        AtlasShell,
        CanvasMotion,
        CodeRiver: spyCodeRiver,
      },
    },
    async () => {
      const views = new Map();
      registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
      const view = views.get("directory:vizz-atlas");

      const container = makeEl("div");
      const handle = view.render(container, {
        doc,
        path: "retina-repo",
        loadDataset: async () => samplePayload(),
        loadText: async () => null, // Simulate 403/413/415/offline failure
      });
      await handle.ready;

      // 1. Retina 2x DPR sizing on CodeRiver canvas (1280 x 240 physical pixels)
      const riverCanvas = collectNodes(
        handle.root,
        (n) => n.className === "mb-vizz-atlas-river-canvas"
      )[0];
      assert.equal(riverCanvas.width, 1280);
      assert.equal(riverCanvas.height, 240);
      assert.equal(capturedRiverCfgs.length, 1);
      assert.equal(capturedRiverCfgs[0].cfg.series.length, 2);
      // Dark-mode series color differs from light-mode color
      const coreSeries = capturedRiverCfgs[0].cfg.series.find((s) => s.id === "src/core");
      assert.ok(coreSeries);
      assert.notEqual(
        coreSeries.dark.toLowerCase(),
        coreSeries.color.toLowerCase(),
        "CodeRiver series must carry distinct dark-mode color"
      );

      // 2. Filter updates rebuild CodeRiver with filtered series rather than identical unfiltered config
      handle.setFilter({ family: "markdown" });
      assert.equal(capturedRiverCfgs.length, 2);
      assert.equal(capturedRiverCfgs[1].cfg.series.length, 1);
      assert.equal(capturedRiverCfgs[1].cfg.series[0].id, "docs");

      // 3. VizDoc unavailable notice when loadText returns null (0 GPU bytes, visible error notice)
      await handle.openFile("docs/README.md");
      assert.equal(
        handle.getState().vizDocBudgetBytes,
        0,
        "unavailable file must NOT mount a blank TileRibbon"
      );
      const previewBody = collectNodes(
        handle.root,
        (n) => n.className === "mb-vizz-atlas-preview-ribbon"
      )[0];
      const previewErrs = collectNodes(previewBody, (n) => n.className.includes("is-error"));
      assert.equal(previewErrs.length, 1);
      assert.ok(previewErrs[0].children[0].textContent.includes("unavailable"));

      // 4. Escape listener attaches to doc.defaultView and dismisses visible tooltip
      const visibleRow = collectNodes(handle.root, (n) => n.className === "mb-vizz-atlas-file-row")[0];
      const tooltip = collectNodes(handle.root, (n) => n.className === "mb-vizz-atlas-tooltip")[0];
      visibleRow.dispatch("pointerenter", { clientX: 50, clientY: 60 });
      assert.ok(tooltip.classList.contains("is-vis"));
      doc.defaultView.dispatch("keydown", { key: "Escape" });
      assert.equal(tooltip.classList.contains("is-vis"), false, "Escape on doc.defaultView must hide tooltip");

      handle.dispose();
      assert.equal(doc.defaultView.listenerCount("keydown"), 0, "dispose() must remove doc.defaultView Escape listener");
    }
  );

  // 5. Verify styles.css aligns with VizCanvas .ht-*, .is-snap, .vz-ribbon-hover-tag, and removes dead/duplicate rules
  const cssText = fs.readFileSync(
    new URL("../../plugins/metabrowser-atlas/styles.css", import.meta.url),
    "utf8"
  );
  for (const requiredSelector of [
    ".mb-vizz-atlas-tooltip.is-snap",
    ".mb-vizz-atlas-tooltip.is-pinned",
    ".mb-vizz-atlas-tooltip .ht-fam-row",
    ".mb-vizz-atlas-tooltip .ht-status-chip",
    ".mb-vizz-atlas-tooltip .ht-kpis",
    ".mb-vizz-atlas-tooltip .ht-kpi strong",
    ".mb-vizz-atlas-tooltip .ht-kpi span",
    ".mb-vizz-atlas-tooltip .ht-secondary",
    ".mb-vizz-atlas-preview-ribbon .vz-ribbon-hover-tag",
    ".mb-vizz-atlas-preview-ribbon .vz-ribbon-hover-tag.is-vis",
  ]) {
    assert.ok(cssText.includes(requiredSelector), `styles.css must define ${requiredSelector}`);
  }
  assert.ok(!cssText.includes(".mb-vizz-atlas-doc-excerpt"), "dead .mb-vizz-atlas-doc-excerpt rule must be removed");
  assert.ok(!cssText.includes(".mb-vizz-atlas-dist-seg:hover"), "duplicate hover filter on dist-seg must be removed");
  assert.match(
    cssText,
    /\.mb-vizz-atlas-path\s*\{[^}]*"Source Sans 3 Variable"/,
    ".mb-vizz-atlas-path must include Source Sans 3 Variable in fallback stack"
  );
});

test("readHostTheme inherits --kpress-host-font-serif when --font-serif is absent and reads weight tokens", () => {
  const doc = {
    documentElement: {
      dataset: { theme: "light" },
      getAttribute: () => "light",
    },
    defaultView: {
      getComputedStyle: () => ({
        getPropertyValue: (prop) =>
          ({
            "--font-sans": '"Public Sans (mb cache)", sans-serif',
            "--kpress-host-font-serif": '"Gelasio (mb cache)", serif',
            "--font-mono": '"Google Sans Code (mb cache)", monospace',
            "--weight-normal": "400",
            "--weight-medium": "550",
            "--weight-bold": "700",
            "--mb-mono-body-weight": "400",
            "--mb-mono-bold-weight": "580",
          })[prop] || "",
      }),
    },
  };
  const pal = readHostTheme(doc);
  assert.equal(pal.fontSans, '"Public Sans (mb cache)", sans-serif');
  assert.equal(pal.fontSerif, '"Gelasio (mb cache)", serif');
  assert.equal(pal.fontMono, '"Google Sans Code (mb cache)", monospace');
  assert.equal(pal.weightMedium, 550);
  assert.equal(pal.weightMonoBold, 580);
});

test("metabrowser-atlas MutationObserver watches both data-app-font and data-theme and plugins avoid internal product names in aria-labels", async () => {
  const observed = [];
  const savedMO = globalThis.MutationObserver;
  class SpyMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this.disconnected = false;
    }
    observe(target, opts) {
      observed.push({ target, opts, instance: this });
    }
    disconnect() {
      this.disconnected = true;
    }
  }
  globalThis.MutationObserver = SpyMutationObserver;
  try {
    await withMockBrowserEnv(
      { withGlobals: { CodeRiver, CanvasMotion, VizCanvas, AtlasShell } },
      async () => {
        const views = new Map();
        registerVizzAtlasPlugin({ registerView: (k, id, def) => views.set(`${k}:${id}`, def) });
        const view = views.get("directory:vizz-atlas");
        const container = makeEl("div");
        const handle = view.render(container, {
          path: "demo-repo",
          loadDataset: async () => samplePayload(),
        });
        await handle.ready;

        assert.ok(observed.length >= 1, "expected MutationObserver on document.documentElement");
        const filter = observed[0].opts && observed[0].opts.attributeFilter;
        assert.ok(
          Array.isArray(filter) && filter.includes("data-app-font") && filter.includes("data-theme"),
          `MutationObserver must observe both data-app-font and data-theme, got: ${JSON.stringify(filter)}`
        );

        // Verify aria-labels contain no internal product names ("VizDoc" / "CodeRiver")
        const ariaNodes = collectNodes(handle.root, (n) => Boolean(n.getAttribute("aria-label")));
        for (const node of ariaNodes) {
          const lbl = String(node.getAttribute("aria-label") || "");
          assert.ok(!/VizDoc|CodeRiver/i.test(lbl), `internal product name leaked into aria-label: "${lbl}"`);
        }

        handle.dispose();
        assert.equal(observed[0].instance.disconnected, true, "dispose() must disconnect MutationObserver");
      }
    );
  } finally {
    if (savedMO === undefined) delete globalThis.MutationObserver;
    else globalThis.MutationObserver = savedMO;
  }

  // Also verify metabrowser-vizdoc plugin source avoids internal product names in aria-label
  const vizdocPluginSrc = fs.readFileSync(
    new URL("../../plugins/metabrowser-vizdoc/index.js", import.meta.url),
    "utf8"
  );
  assert.ok(!/aria-label.*VizDoc/i.test(vizdocPluginSrc), "metabrowser-vizdoc must not put VizDoc in aria-label");
});

test("plugin stylesheets obey MetaBrowser Dark-Mode Host Token Contract with zero raw #hex fallbacks and joined pill switcher", () => {
  const atlasCss = fs.readFileSync(
    new URL("../../plugins/metabrowser-atlas/styles.css", import.meta.url),
    "utf8"
  );
  const vizdocCss = fs.readFileSync(
    new URL("../../plugins/metabrowser-vizdoc/styles.css", import.meta.url),
    "utf8"
  );

  for (const [name, raw] of [
    ["plugins/metabrowser-atlas/styles.css", atlasCss],
    ["plugins/metabrowser-vizdoc/styles.css", vizdocCss],
  ]) {
    const clean = raw.replace(/\/\*[\s\S]*?\*\//g, "");

    // Zero raw #hex fallbacks (prevents light-mode #fff/#f8fafc/#f1f5f9 bleed in MetaBrowser dark mode)
    const hexHits = clean.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
    assert.deepEqual(hexHits, [], `${name} must not contain raw #hex literals: ${hexHits.join(", ")}`);

    // Must not read Vizz-only tokens that MetaBrowser does not define
    for (const vizzOnly of [
      "var(--surface,",
      "var(--surface)",
      "var(--surface-raised,",
      "var(--surface-raised)",
      "var(--bg-subtle,",
      "var(--bg-subtle)",
      "var(--border-subtle,",
      "var(--border-strong,",
      "var(--text-sec,",
      "var(--text-muted,",
      "var(--accent,",
      "var(--accent-soft,",
      "var(--accent-border,",
      "var(--danger,",
      "var(--warn,",
      "var(--ok,",
    ]) {
      assert.ok(!clean.includes(vizzOnly), `${name} must not read Vizz-only token ${vizzOnly}`);
    }

    // Must read real MetaBrowser host tokens
    for (const hostTok of ["--viz-surface", "--bg", "--viz-surface-raised", "--sidebar-bg", "--viz-border", "--border", "--viz-text", "--text"]) {
      assert.ok(clean.includes(hostTok), `${name} must bind MetaBrowser host token ${hostTok}`);
    }
  }

  // metabrowser-atlas joined pill switcher, square swatch, focus ring, highlight-bg, link, and status tokens
  const atlasClean = atlasCss.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const tok of ["--highlight-bg", "--link", "--status-error-text", "--status-warning-text", "--focus-ring-width", "--focus-ring-offset"]) {
    assert.ok(atlasClean.includes(tok), `metabrowser-atlas/styles.css missing ${tok}`);
  }
  assert.match(atlasClean, /\.mb-vizz-atlas-switcher\s*\{[^}]*gap:\s*0;[^}]*padding:\s*0;[^}]*border-radius:\s*var\(--radius-pill,\s*999px\)/);
  assert.ok(atlasClean.includes(".mb-vizz-atlas-switcher > .mb-vizz-atlas-tab:not([hidden]) ~ .mb-vizz-atlas-tab:not([hidden])"));
  assert.ok(atlasClean.includes(".mb-vizz-atlas-switcher > .mb-vizz-atlas-tab:first-child"));
  assert.match(atlasClean, /\.mb-vizz-atlas-swatch\s*\{[^}]*border-radius:\s*var\(--swatch-radius,\s*0\)/);
  assert.ok(atlasClean.includes("@media (forced-colors: active)"));
});

test("readHostTheme resolves MetaBrowser-only dark host tokens without any Vizz-only aliases present", () => {
  const mbDarkTokens = {
    dark: {
      "--bg": "oklch(20.6% 0.014 270.6)",
      "--viz-surface": "oklch(20.6% 0.014 270.6)",
      "--sidebar-bg": "oklch(25.8% 0.019 266.8)",
      "--viz-surface-raised": "oklch(25.8% 0.019 266.8)",
      "--header-bg": "oklch(23.7% 0.018 269.4)",
      "--viz-surface-sunken": "oklch(22.7% 0.017 268.1)",
      "--hover-bg": "oklch(32.72% 0.0235 266.85)",
      "--border": "oklch(35.9% 0.021 264.3)",
      "--viz-border": "oklch(35.9% 0.021 264.3)",
      "--viz-border-strong": "oklch(43.4% 0.025 261.4)",
      "--viz-border-subtle": "oklch(35.1% 0.019 261.4)",
      "--text": "oklch(93.7% 0.007 247.9)",
      "--viz-text": "oklch(93.7% 0.007 247.9)",
      "--viz-text-meta": "oklch(80.5% 0.018 259.9)",
      "--muted": "oklch(74.1% 0.019 256.7)",
      "--link": "oklch(75% 0.1241 246.71)",
      "--status-info-bg": "oklch(32% 0.07 255.11)",
      "--status-error-text": "oklch(72% 0.18 27.2)",
      "--status-warning-text": "oklch(78% 0.15 50)",
      "--status-success-text": "oklch(72% 0.16 149.18)",
    },
  };
  const doc = createFakeDoc("dark", mbDarkTokens);
  const pal = readHostTheme(doc);
  assert.equal(pal.isDark, true);
  assert.equal(pal.surface, VizCanvas.oklchToHex(0.206, 0.014, 270.6));
  assert.equal(pal.surfaceRaised, VizCanvas.oklchToHex(0.258, 0.019, 266.8));
  assert.equal(pal.text, VizCanvas.oklchToHex(0.937, 0.007, 247.9));
  assert.equal(pal.textMuted, VizCanvas.oklchToHex(0.741, 0.019, 256.7));
  assert.equal(pal.accent, VizCanvas.oklchToHex(0.75, 0.1241, 246.71));
  assert.equal(pal.statusError, VizCanvas.oklchToHex(0.72, 0.18, 27.2));
  assert.equal(pal.statusWarn, VizCanvas.oklchToHex(0.78, 0.15, 50));
  assert.equal(pal.statusOk, VizCanvas.oklchToHex(0.72, 0.16, 149.18));
});
