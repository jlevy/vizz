// Browserless Node --test contract suite for BOTH dossier_plates.js AND dossier_app.js.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_KIT_DIR = path.resolve(__dirname, "..", "..", "typescript", "src");

const VizCanvas = require(path.join(WEB_KIT_DIR, "viz_canvas.js"));
const VizDoc = require(path.join(WEB_KIT_DIR, "vizdoc.js"));
const TooltipDock = require(path.join(WEB_KIT_DIR, "tooltip_dock.js"));
const AtlasShell = require(path.join(WEB_KIT_DIR, "atlas_shell.js"));
const CodeRiver = require(path.join(WEB_KIT_DIR, "code_river.js"));
const PlateRegistry = require(path.join(WEB_KIT_DIR, "plate_registry.js"));
const DossierPlates = require(path.join(__dirname, "dossier_plates.js"));
const DossierApp = require(path.join(__dirname, "dossier_app.js"));

// ── Mock Canvas2D Context & Lightweight Fake DOM ──────────────────────────

function createMockCtx() {
  const ops = [];
  let saveDepth = 0;
  const ctx = {
    ops,
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    font: "12px sans-serif",
    textAlign: "left",
    textBaseline: "alphabetic",
    getSaveDepth: () => saveDepth,
    save() { saveDepth += 1; ops.push("save"); },
    restore() {
      saveDepth -= 1;
      if (saveDepth < 0) throw new Error("Unbalanced ctx.restore()");
      ops.push("restore");
    },
    setTransform(...args) { ops.push(["setTransform", ...args]); },
    resetTransform() { ops.push("resetTransform"); },
    scale(x, y) { ops.push(["scale", x, y]); },
    translate(x, y) { ops.push(["translate", x, y]); },
    clearRect(x, y, w, h) { ops.push(["clearRect", x, y, w, h]); },
    fillRect(x, y, w, h) { ops.push(["fillRect", x, y, w, h]); },
    strokeRect(x, y, w, h) { ops.push(["strokeRect", x, y, w, h]); },
    beginPath() { ops.push("beginPath"); },
    closePath() { ops.push("closePath"); },
    moveTo(x, y) { ops.push(["moveTo", x, y]); },
    lineTo(x, y) { ops.push(["lineTo", x, y]); },
    quadraticCurveTo(cpx, cpy, x, y) { ops.push(["quadraticCurveTo", cpx, cpy, x, y]); },
    bezierCurveTo(a, b, c, d, x, y) { ops.push(["bezierCurveTo", a, b, c, d, x, y]); },
    arc(x, y, r, s, e) { ops.push(["arc", x, y, r, s, e]); },
    rect(x, y, w, h) { ops.push(["rect", x, y, w, h]); },
    clip() { ops.push("clip"); },
    fill() { ops.push("fill"); },
    stroke() { ops.push("stroke"); },
    setLineDash(d) { ops.push(["setLineDash", d]); },
    fillText(t, x, y) { ops.push(["fillText", t, x, y]); },
    strokeText(t, x, y) { ops.push(["strokeText", t, x, y]); },
    measureText(t) { return { width: String(t || "").length * 6.2 }; },
    drawImage(src, x, y, w, h) { ops.push(["drawImage", !!src, x, y, w, h]); },
  };
  return ctx;
}

function createMockSurface(w, h) {
  const ctx = createMockCtx();
  return { width: w, height: h, ctx, getContext: (k) => (k === "2d" ? ctx : null) };
}

function createMockElement(tag, id, doc) {
  const listeners = new Map();
  const attrs = new Map();
  const classes = new Set();
  const children = [];
  let inner = "";
  let text = "";
  const el = {
    tagName: tag.toUpperCase(),
    id: id || "",
    value: "",
    width: 800,
    height: 460,
    clientWidth: 800,
    clientHeight: 460,
    scrollHeight: 1200,
    scrollTop: 0,
    style: {},
    children,
    parentNode: null,
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      toggle(c, force) {
        const on = force !== undefined ? !!force : !classes.has(c);
        on ? classes.add(c) : classes.delete(c);
        return on;
      },
      contains(c) { return classes.has(c); },
    },
    get className() { return Array.from(classes).join(" "); },
    set className(v) { classes.clear(); String(v || "").split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
    get innerHTML() { return inner; },
    set innerHTML(v) {
      inner = String(v == null ? "" : v);
      // Register nested IDs created dynamically inside innerHTML so getElementById finds them
      const idRe = /\bid="([^"]+)"/g;
      let m;
      while ((m = idRe.exec(inner)) !== null) {
        const nestedId = m[1];
        if (!doc._byId.has(nestedId)) {
          const nestedTag = nestedId.startsWith("canvas-") ? "canvas" : "div";
          doc._byId.set(nestedId, createMockElement(nestedTag, nestedId, doc));
        }
      }
    },
    get textContent() { return text; },
    set textContent(v) { text = String(v == null ? "" : v); },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    appendChild(child) { child.parentNode = el; children.push(child); return child; },
    contains(node) {
      if (node === el) return true;
      for (const c of children) if (c && typeof c.contains === "function" && c.contains(node)) return true;
      return false;
    },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const list = listeners.get(ev);
      if (list) listeners.set(ev, list.filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      const list = listeners.get(ev.type) || [];
      list.forEach((fn) => fn(ev));
    },
    getBoundingClientRect() { return { left: 0, top: 0, right: el.clientWidth, bottom: el.clientHeight, width: el.clientWidth, height: el.clientHeight }; },
    getContext(kind) { return kind === "2d" ? (el._ctx || (el._ctx = createMockCtx())) : null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    scrollIntoView() {},
    focus() {},
    select() {},
  };
  return el;
}

function createFakeDom() {
  const docListeners = new Map();
  const winListeners = new Map();
  const countMap = (m) => Array.from(m.values()).reduce((a, arr) => a + arr.length, 0);
  const doc = {
    _byId: new Map(),
    _docListeners: docListeners,
    _winListeners: winListeners,
    _countGlobalListeners: () => countMap(docListeners) + countMap(winListeners),
    documentElement: null,
    getElementById(id) { return doc._byId.get(id) || null; },
    createElement(tag) { return createMockElement(tag, "", doc); },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, []);
      docListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const l = docListeners.get(ev);
      if (l) docListeners.set(ev, l.filter((f) => f !== fn));
    },
  };
  doc.documentElement = createMockElement("html", "", doc);
  const ids = [
    ["header", "dossier-deck"], ["main", "dossier-page"],
    ["section", "band-overview"], ["section", "band-architecture"], ["section", "band-complexity"],
    ["section", "band-anatomy"], ["section", "band-dependencies"], ["section", "band-evolution"],
    ["footer", "dossier-footer"],
    ["div", "hover-panel"], ["div", "ht-thumb-col"], ["canvas", "ht-thumb-canvas"],
    ["div", "ht-thumb-cap"], ["div", "ht-title"], ["div", "ht-path"], ["div", "ht-meta"],
    ["div", "ht-actions"], ["button", "ht-zoom-btn"], ["button", "ht-unpin-btn"],
    ["div", "cmdk-bg"], ["input", "cmdk-input"], ["div", "cmdk-stats"], ["div", "cmdk-results"],
    ["div", "reader-bg"], ["div", "reader-card"], ["div", "reader-head"], ["div", "reader-body"],
    ["div", "reader-minimap-bar"], ["span", "reader-ribbon-meta"], ["div", "reader-ribbon-host"],
    ["div", "reader-main"], ["aside", "reader-side"],
  ];
  for (const [tag, id] of ids) doc._byId.set(id, createMockElement(tag, id, doc));
  const minimapBar = doc.getElementById("reader-minimap-bar");
  minimapBar.classList.add("reader-minimap-bar");
  minimapBar.appendChild(doc.getElementById("reader-ribbon-meta"));

  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 1,
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const l = winListeners.get(ev);
      if (l) winListeners.set(ev, l.filter((f) => f !== fn));
    },
    getComputedStyle() { return { getPropertyValue: () => "" }; },
  };
  return { doc, win };
}

// ── Compact Synthetic vizz.dossier/1 Fixture ──────────────────────────────

function makeSyntheticDossier({ withOverlay = true, injectXss = false } = {}) {
  const fileTexts = {
    "python/src/core/engine.py": "import os\n# Core engine\ndef run_engine(limit=10):\n    return \"ok\" if limit > 0 else \"none\"\n",
    "python/src/core/serve.py": "from core import engine\ndef _private_open(p):\n    return p\ndef start_server():\n    return engine.run_engine(42)\n",
    "typescript/src/viz.js": "// Renderer\nexport function renderPlate(x) {\n  const n = 42;\n  return `val:${x}:${n}`;\n}\n",
    "typescript/src/plate_registry.js": "export function createPlateRegistry() { return {}; }\n",
    "typescript/src/app.js": "/* Browser global shell */\nfunction bootApp() { return window.Viz; }\n",
    "plugins/host/sidekick.py": "from core import serve\ndef hook():\n    return serve._private_open('a')\n",
    "README.md": "---\ntitle: Demo Repo\n---\n# Demo Repo\n\nSee [Guide](docs/guide.md) and **bold** `code`.\n\n| Key | Val |\n| --- | --- |\n| Cycles | 0 |\n\n> Honest orientation.\n",
    "docs/guide.md": "# Guide\n\n## Architecture\n\nBack to [README](../README.md).\n",
    ".claude/hooks/harness.sh": "#!/bin/sh\necho harness\n",
    "python/tests/fixtures/sample.rs": "pub fn sample() -> i32 { 7 }\n",
  };
  const gzB64 = zlib.gzipSync(Buffer.from(JSON.stringify(fileTexts), "utf-8")).toString("base64");
  const baseTs = 1766600000;

  const files = [
    { i: 0, path: "python/src/core/engine.py", name: "engine.py", dir: "python/src/core", packageId: "python", group: "python", zone: "core", role: "authored-source", category: "code", family: "python", colorLight: "#0285d5", colorDark: "#5caef3", loc: 120, physicalLoc: 140, bytes: 3200, symbolCount: 2, symbols: [{ n: "run_engine", k: "function", l: 3, e: 12 }, { n: "EngineConfig", k: "class", l: 1, e: 2 }], inCode: 1, outCode: 0, inAll: 1, outAll: 0, wsiCode: 2, wsoCode: 0, layerCode: 0, shellCode: "bedrock", cycCode: 0, tangleIndex: 0, bornTs: baseTs, modTs: baseTs + 3600, commits: 6, exported: true, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Core engine leaf." },
    { i: 1, path: "python/src/core/serve.py", name: "serve.py", dir: "python/src/core", packageId: "python", group: "python", zone: "core", role: "authored-source", category: "code", family: "python", colorLight: "#0285d5", colorDark: "#5caef3", loc: 420, physicalLoc: 480, bytes: 12800, symbolCount: 2, symbols: [{ n: "_private_open", k: "function", l: 2, e: 3 }, { n: "start_server", k: "function", l: 4, e: 6 }], inCode: 1, outCode: 1, inAll: 1, outAll: 1, wsiCode: 1, wsoCode: 1, layerCode: 1, shellCode: "core", cycCode: 0, tangleIndex: 12, bornTs: baseTs, modTs: baseTs + 7200, commits: 9, exported: true, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Loopback HTTP server." },
    { i: 2, path: "typescript/src/viz.js", name: "viz.js", dir: "typescript/src", packageId: "typescript", group: "typescript", zone: "web", role: "authored-source", category: "code", family: "javascript", colorLight: "#b87408", colorDark: "#f0b443", loc: 1250, physicalLoc: 1410, bytes: 42000, symbolCount: 1, symbols: [{ n: "renderPlate", k: "function", l: 2, e: 5 }], inCode: 1, outCode: 0, inAll: 1, outAll: 0, wsiCode: 1, wsoCode: 0, layerCode: 0, shellCode: "bedrock", cycCode: 0, tangleIndex: 0, bornTs: baseTs, modTs: baseTs + 10800, commits: 12, exported: true, isWrapper: false, isMonolith: true, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Canvas renderer." },
    { i: 3, path: "typescript/src/plate_registry.js", name: "plate_registry.js", dir: "typescript/src", packageId: "typescript", group: "typescript", zone: "web", role: "authored-source", category: "code", family: "javascript", colorLight: "#b87408", colorDark: "#f0b443", loc: 916, physicalLoc: 1062, bytes: 36000, symbolCount: 1, symbols: [{ n: "createPlateRegistry", k: "function", l: 1, e: 1 }], inCode: 0, outCode: 0, inAll: 0, outAll: 0, wsiCode: 0, wsoCode: 0, layerCode: 0, shellCode: "satellite", cycCode: 0, tangleIndex: 0, bornTs: baseTs, modTs: baseTs + 12000, commits: 3, exported: true, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Unwired registry." },
    { i: 4, path: "typescript/src/app.js", name: "app.js", dir: "typescript/src", packageId: "typescript", group: "typescript", zone: "web", role: "authored-source", category: "code", family: "javascript", colorLight: "#b87408", colorDark: "#f0b443", loc: 640, physicalLoc: 720, bytes: 21000, symbolCount: 1, symbols: [{ n: "bootApp", k: "function", l: 2, e: 2 }], inCode: 0, outCode: 1, inAll: 0, outAll: 1, wsiCode: 0, wsoCode: 1, layerCode: 1, shellCode: "app", cycCode: 0, tangleIndex: 0, bornTs: baseTs, modTs: baseTs + 14400, commits: 5, exported: false, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Browser shell." },
    { i: 5, path: "plugins/host/sidekick.py", name: "sidekick.py", dir: "plugins/host", packageId: "host-plugin", group: "plugins", zone: "plugin", role: "authored-source", category: "code", family: "python", colorLight: "#0285d5", colorDark: "#5caef3", loc: 210, physicalLoc: 240, bytes: 6400, symbolCount: 1, symbols: [{ n: "hook", k: "function", l: 2, e: 3 }], inCode: 0, outCode: 1, inAll: 0, outAll: 1, wsiCode: 0, wsoCode: 2, layerCode: 2, shellCode: "app", cycCode: 0, tangleIndex: 0, bornTs: baseTs, modTs: baseTs + 15000, commits: 4, exported: false, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "contract-only", complexityBalance: null, lead: "Host sidekick." },
    { i: 6, path: "README.md", name: "README.md", dir: "", packageId: "docs", group: "docs", zone: "docs", role: "doc", category: "doc", family: "markdown", colorLight: "#0070b6", colorDark: "#2c98eb", loc: 48, physicalLoc: 58, bytes: 1800, symbolCount: 0, symbols: [], inCode: 0, outCode: 0, inAll: 1, outAll: 1, wsiCode: 0, wsoCode: 0, layerCode: 0, shellCode: "doc", cycCode: 0, tangleIndex: 0, bornTs: baseTs, modTs: baseTs + 16000, commits: 7, exported: false, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "drifting", complexityBalance: null, lead: "Top-level README." },
    { i: 7, path: "docs/guide.md", name: "guide.md", dir: "docs", packageId: "docs", group: "docs", zone: "docs", role: "doc", category: "doc", family: "markdown", colorLight: "#0070b6", colorDark: "#2c98eb", loc: 36, physicalLoc: 44, bytes: 1200, symbolCount: 0, symbols: [], inCode: 0, outCode: 0, inAll: 1, outAll: 1, wsiCode: 0, wsoCode: 0, layerCode: 0, shellCode: "doc", cycCode: 0, tangleIndex: 0, bornTs: baseTs, modTs: baseTs + 16200, commits: 3, exported: false, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Architecture guide." },
    { i: 8, path: ".claude/hooks/harness.sh", name: "harness.sh", dir: ".claude/hooks", packageId: "other", group: "other", zone: "harness", role: "generated-harness", category: "code", family: "shell", colorLight: "#6d767e", colorDark: "#a4acb7", loc: 180, physicalLoc: 200, bytes: 4100, symbolCount: 0, symbols: [], inCode: 0, outCode: 0, inAll: 0, outAll: 0, wsiCode: 0, wsoCode: 0, layerCode: 0, shellCode: "satellite", cycCode: 0, tangleIndex: 0, bornTs: baseTs, modTs: baseTs + 1000, commits: 1, exported: false, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "sandbox", complexityBalance: null, lead: "Generated hook." },
    { i: 9, path: "python/tests/fixtures/sample.rs", name: "sample.rs", dir: "python/tests/fixtures", packageId: "python", group: "python", zone: "test", role: "fixture", category: "code", family: "rust", colorLight: "#00999c", colorDark: "#00c6ca", loc: 138, physicalLoc: 172, bytes: 3900, symbolCount: 1, symbols: [{ n: "sample", k: "fn", l: 1, e: 1 }], inCode: 0, outCode: 0, inAll: 0, outAll: 0, wsiCode: 0, wsoCode: 0, layerCode: 0, shellCode: "satellite", cycCode: 0, tangleIndex: 0, bornTs: baseTs, modTs: baseTs + 1200, commits: 1, exported: false, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "sandbox", complexityBalance: null, lead: "Rust fixture." },
  ];

  const xssStr = injectXss ? `<img src=x onerror="alert(1)"><script>boom()</script>` : "";

  return {
    schema: "vizz.dossier/1",
    generatedAt: "2026-12-25T20:00:00Z",
    profile: { id: "polyglot", name: "Polyglot Repo", description: "Synthetic contract fixture" },
    repo: {
      name: injectXss ? `demo${xssStr}` : "demo-repo",
      fullName: injectXss ? `org/demo${xssStr}` : "org/demo-repo",
      description: `Compact orientation fixture ${xssStr}`.trim(),
      license: "AGPL-3.0-or-later",
      defaultBranch: "main",
      headSha: "abc1234",
      createdAt: "2026-12-24T17:00:00Z",
      updatedAt: "2026-12-25T19:00:00Z",
      visibility: "public",
      url: "https://github.com/org/demo-repo",
      social: { available: false, stars: null, forks: null, openIssues: null, openPrs: null, releases: 0 },
    },
    kpis: {
      totalFiles: files.length, totalLoc: 3958, totalSymbols: 9,
      authoredSourceFiles: 6, authoredSourceLoc: 3556,
      testFiles: 0, testLoc: 0, docFiles: 2, docLoc: 84,
      configFiles: 0, configLoc: 0, fixtureFiles: 1, fixtureLoc: 138,
      harnessFiles: 1, harnessLoc: 180,
      codeEdges: 4, allEdges: 6, codeCycles: 0, docLinkCycles: 1,
      commits: 51, authors: 2, prMerges: 4, ciJobs: 5, activeBeads: 2, closedBeads: 11,
    },
    languages: [
      { family: "javascript", label: "JavaScript", colorLight: "#b87408", colorDark: "#f0b443", authoredFiles: 3, authoredLoc: 2806, testLoc: 0, harnessLoc: 0, fixtureLoc: 0, sharePct: 78.9 },
      { family: "python", label: "Python", colorLight: "#0285d5", colorDark: "#5caef3", authoredFiles: 3, authoredLoc: 750, testLoc: 0, harnessLoc: 0, fixtureLoc: 0, sharePct: 21.1 },
      { family: "shell", label: "Shell", colorLight: "#6d767e", colorDark: "#a4acb7", authoredFiles: 0, authoredLoc: 0, testLoc: 0, harnessLoc: 180, fixtureLoc: 0, sharePct: 0 },
      { family: "rust", label: "Rust", colorLight: "#00999c", colorDark: "#00c6ca", authoredFiles: 0, authoredLoc: 0, testLoc: 0, harnessLoc: 0, fixtureLoc: 138, sharePct: 0 },
    ],
    roles: [
      { id: "authored-source", label: "Authored Source", files: 6, loc: 3556, sharePct: 89.8, colorLight: "#0285d5", colorDark: "#5caef3" },
      { id: "doc", label: "Documentation", files: 2, loc: 84, sharePct: 2.1, colorLight: "#0070b6", colorDark: "#2c98eb" },
      { id: "generated-harness", label: "Generated Harness", files: 1, loc: 180, sharePct: 4.5, colorLight: "#6d767e", colorDark: "#a4acb7" },
      { id: "fixture", label: "Test Fixtures", files: 1, loc: 138, sharePct: 3.5, colorLight: "#00999c", colorDark: "#00c6ca" },
    ],
    gitHistory: {
      totalCommits: 51, firstCommitTs: baseTs, lastCommitTs: baseTs + 18000, bucketUnit: "hour",
      authors: [
        { name: "Alice Dev", commits: 42, sharePct: 82.4 },
        { name: "Bob Reviewer", commits: 9, sharePct: 17.6 },
      ],
      milestones: [
        { sha: "111aaaa", ts: baseTs, date: "2026-12-24", title: "Initial import", kind: "init", bucketIdx: 0 },
        { sha: "222bbbb", ts: baseTs + 12000, date: "2026-12-25", title: "Merge pull request #4 from org/feat/polish", kind: "pr-merge", bucketIdx: 2 },
      ],
      river: {
        labels: ["H1", "H2", "H3", "H4"],
        bucketCommits: [11, 18, 13, 9],
        series: [
          { id: "python", name: "python", colorLight: "#0285d5", colorDark: "#5caef3", values: [240, 480, 620, 750] },
          { id: "typescript", name: "typescript", colorLight: "#b87408", colorDark: "#f0b443", values: [600, 1400, 2100, 2806] },
        ],
        deltaSeries: [
          { id: "python", name: "python", colorLight: "#0285d5", colorDark: "#5caef3", values: [240, 310, 190, 160] },
          { id: "typescript", name: "typescript", colorLight: "#b87408", colorDark: "#f0b443", values: [600, 920, 780, 740] },
        ],
      },
    },
    packages: [
      { id: "python", name: "demo-py", dir: "python", ecosystem: "python", version: "0.1.0", private: false, license: "AGPL-3.0-or-later", deliveryModes: ["CLI", "Python library"], entrypoints: ["python/src/core/engine.py"], dependencies: ["fdu>=0.8.0"], devDependencies: ["pytest"], supplyChain: { lockfile: "uv.lock", coolOff: "14 days", ignoreScripts: true }, sourceFiles: 2, sourceLoc: 540, testFiles: 4, testLoc: 260, docFiles: 0, docLoc: 0, exportedFiles: ["python/src/core/engine.py", "python/src/core/serve.py"], unexportedFiles: [], wrapperFiles: 0, runtimeFiles: 2, ceremonyRatio: 0, maturity: "alpha-verified", complexityBalance: null, summary: `Core Python engine ${xssStr}`.trim(), gaps: [], provenance: withOverlay ? "curated" : "measured" },
      { id: "typescript", name: "@demo/web-kit", dir: "typescript", ecosystem: "node", version: "0.1.0", private: true, license: "AGPL-3.0-or-later", deliveryModes: ["Browser bundle", "JS workspace"], entrypoints: ["typescript/src/viz.js"], dependencies: [], devDependencies: ["typescript"], supplyChain: { lockfile: "pnpm-lock.yaml", coolOff: "14 days", ignoreScripts: true }, sourceFiles: 3, sourceLoc: 2806, testFiles: 3, testLoc: 900, docFiles: 0, docLoc: 0, exportedFiles: ["typescript/src/viz.js", "typescript/src/plate_registry.js"], unexportedFiles: ["typescript/src/app.js"], wrapperFiles: 6, runtimeFiles: 2, ceremonyRatio: 3.0, maturity: "alpha-verified", complexityBalance: null, summary: "Zero-dep Canvas2D kit.", gaps: ["Unwired PlateRegistry"], provenance: withOverlay ? "curated" : "measured" },
      { id: "host-plugin", name: "host-plugin", dir: "plugins/host", ecosystem: "plugin", version: "0.1.0", private: true, license: "AGPL-3.0-or-later", deliveryModes: ["Host plugin"], entrypoints: ["plugins/host/sidekick.py"], dependencies: [], devDependencies: [], supplyChain: { lockfile: null, coolOff: null, ignoreScripts: false }, sourceFiles: 1, sourceLoc: 210, testFiles: 1, testLoc: 120, docFiles: 0, docLoc: 0, exportedFiles: [], unexportedFiles: ["plugins/host/sidekick.py"], wrapperFiles: 0, runtimeFiles: 1, ceremonyRatio: 0, maturity: "contract-only", complexityBalance: null, summary: "Host plugin sidekick.", gaps: ["No live host CI"], provenance: withOverlay ? "curated" : "heuristic" },
      { id: "docs", name: "Documentation", dir: "docs", ecosystem: "docs", version: null, private: false, license: "AGPL-3.0-or-later", deliveryModes: ["Docs"], entrypoints: ["README.md"], dependencies: [], devDependencies: [], supplyChain: { lockfile: null, coolOff: null, ignoreScripts: false }, sourceFiles: 0, sourceLoc: 0, testFiles: 0, testLoc: 0, docFiles: 2, docLoc: 84, exportedFiles: [], unexportedFiles: [], wrapperFiles: 0, runtimeFiles: 0, ceremonyRatio: 0, maturity: "drifting", complexityBalance: null, summary: "Project documentation.", gaps: ["Stale README claim"], provenance: "heuristic" },
    ],
    seams: [
      { id: "s1", from: "python", to: "typescript", kind: "build-seam", classification: "clean-piercing", label: "Hatchling bundle", detail: "Bundles ../typescript/src", files: ["python/src/core/serve.py"] },
      { id: "s2", from: "host-plugin", to: "python", kind: "static-import", classification: "private-piercing", label: "serve._private_open", detail: "Pierces private helper", files: ["plugins/host/sidekick.py"] },
      { id: "s3", from: "python", to: "ext:fdu", kind: "external", classification: "external", label: "fdu>=0.8.0", detail: "Native AST extractor", files: ["python/src/core/engine.py"] },
    ],
    files,
    edges: {
      code: [
        { f: 1, t: 0, k: "static-import", cyc: 0, privatePiercing: false },
        { f: 5, t: 1, k: "static-import", cyc: 0, privatePiercing: true },
        { f: 4, t: 2, k: "browser-global", cyc: 0, privatePiercing: false },
        { f: 1, t: 2, k: "build-seam", cyc: 0, privatePiercing: false },
      ],
      doc: [
        { f: 6, t: 7, k: "doc-link", cyc: 1 },
        { f: 7, t: 6, k: "doc-link", cyc: 1 },
      ],
    },
    docsCatalog: [
      { path: "README.md", title: "Demo Repo", loc: 48, physicalLoc: 58, words: 120, frontmatter: { title: "Demo Repo" }, headings: [{ level: 1, text: "Demo Repo", line: 4 }], hasGuidelinesFooter: true, inLinks: 1, outLinks: 1, inLinkPaths: ["docs/guide.md"], outLinkPaths: ["docs/guide.md"], staleFindings: [{ line: 5, phrase: "planned serve", evidence: "CLI serve exists" }] },
      { path: "docs/guide.md", title: "Guide", loc: 36, physicalLoc: 44, words: 90, frontmatter: {}, headings: [{ level: 1, text: "Guide", line: 1 }, { level: 2, text: "Architecture", line: 3 }], hasGuidelinesFooter: false, inLinks: 1, outLinks: 1, inLinkPaths: ["README.md"], outLinkPaths: ["README.md"], staleFindings: [] },
    ],
    complexityAudit: {
      ceremonyPackages: [{ packageId: "typescript", name: "@demo/web-kit", dir: "typescript", wrapperFiles: 6, runtimeFiles: 2, ratio: 3.0 }],
      unwiredExports: [{ path: "typescript/src/plate_registry.js", physicalLoc: 1062, symbolCount: 1, testCallers: 1, wrapperCallers: 2 }],
      privatePiercings: [{ fromPackage: "host-plugin", toPackage: "python", fromPath: "plugins/host/sidekick.py", toPath: "python/src/core/serve.py", line: 3, module: "core.serve", kind: "function", symbols: ["_private_open"] }],
      tangleHotspots: [{ path: "python/src/core/serve.py", inCode: 1, outCode: 1, tangleIndex: 12 }],
      monoliths: [{ path: "typescript/src/viz.js", physicalLoc: 1410 }],
      summaryCounts: { unwiredExports: 1, privatePiercings: 1, monoliths: 1 },
    },
    annotations: [
      { id: "ann-sidekick", scope: "seam", targets: ["plugins/host/sidekick.py", "python/src/core/serve.py"], packages: ["host-plugin", "python"], lineRange: [2, 3], posture: "boundary-friction", provenance: withOverlay ? "curated" : "measured", title: `Private piercing ${xssStr}`.trim(), observation: "sidekick.py calls private `serve._private_open`.", whyItMatters: "Extract a small public safe_fs seam.", evidence: "AST: _private_open" },
      { id: "ann-unwired", scope: "file", targets: ["typescript/src/plate_registry.js"], packages: ["typescript"], lineRange: [1, 20], posture: "possible-accidental", provenance: withOverlay ? "curated" : "heuristic", title: "Unwired registry", observation: "0 shipping runtime callers.", whyItMatters: "Speculative surface area.", evidence: "0 shipping callers" },
      { id: "ann-essential", scope: "file", targets: ["typescript/src/viz.js"], packages: ["typescript"], lineRange: [1, 30], posture: "essential-core", provenance: "curated", title: "Essential rendering engine", observation: "Hard domain rendering complexity.", whyItMatters: "Size reflects genuine domain constraints.", evidence: "1,410 LOC · bedrock leaf" },
    ],
    diagnostics: [
      { id: "private-piercing-1", severity: "high", category: "boundary-integrity", title: `Private import ${xssStr}`.trim(), detail: "sidekick.py pierces serve._private_open", files: ["plugins/host/sidekick.py"], provenance: "measured" },
      { id: "unwired-plate_registry", severity: "warn", category: "overengineering", title: "Unwired export: plate_registry.js", detail: "0 runtime callers", files: ["typescript/src/plate_registry.js"], provenance: "heuristic" },
      { id: "doc-loops", severity: "info", category: "coupling", title: "Code graph is a pure DAG; 1 doc-link loop isolated", detail: "README <-> guide", files: ["README.md", "docs/guide.md"], provenance: "measured" },
    ],
    overlay: withOverlay
      ? {
          schema: "vizz.dossier.overlay/2",
          commit: "abc1234",
          reviewedAt: "2026-12-25",
          commitsBehind: 0,
          purpose: { summary: `Curated summary ${xssStr}`.trim(), audience: "Engineers", quickStart: "make demo", nonGoals: ["IDE"] },
          highlights: ["Pure DAG with 0 code cycles.", "Private piercing isolated in sidekick.py."],
          componentMaturity: [
            { id: "python", path: "python", rating: "alpha-verified", summary: "Solid engine.", evidence: "Pytest green", gaps: [] },
            { id: "host-plugin", path: "plugins/host", rating: "contract-only", summary: "Mock tested only.", evidence: "Node contract tests", gaps: ["No live host test"] },
          ],
          readingPath: [
            { path: "README.md", why: "Top-level map" },
            { path: "python/src/core/engine.py", why: "Core leaf" },
          ],
        }
      : null,
    fileContentsGzB64: gzB64,
  };
}

// ── 1. dossier_plates.js Contract Tests ───────────────────────────────────

test("dossier_plates: registerDossierPlates validates arguments and registers all 4 Layer-3 plates", () => {
  assert.throws(() => DossierPlates.registerDossierPlates(null), TypeError);
  const reg = PlateRegistry.createPlateRegistry();
  const registered = DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
  assert.equal(registered.length, 4);
  assert.deepEqual(
    registered.map((p) => p.id),
    ["arch_blueprint", "complexity_terrain", "mnemonic_wall", "bowtie_loom"]
  );
  for (const id of ["arch_blueprint", "complexity_terrain", "mnemonic_wall", "bowtie_loom"]) {
    const def = reg.get(id);
    assert.ok(def, `missing plate ${id}`);
    assert.equal(typeof def.computeLayout, "function");
    assert.equal(typeof def.paintBase, "function");
    assert.equal(typeof def.paintOverlay, "function");
    assert.equal(typeof def.hitTest, "function");
  }
});

test("dossier_plates: resolveFileColor returns valid hex colors across all axes in Light & Dark modes", () => {
  const dossier = makeSyntheticDossier({ withOverlay: true });
  const axes = ["family", "role", "coupling", "recency", "maturity"];
  for (const axis of axes) {
    for (const isDark of [false, true]) {
      for (const f of dossier.files) {
        const col = DossierPlates.resolveFileColor(f, axis, isDark, dossier);
        assert.match(col, /^#[0-9a-fA-F]{6}$/, `bad color ${col} for axis=${axis} isDark=${isDark}`);
      }
    }
  }
});

test("dossier_plates: all 4 plates layout, paintBase, paintOverlay, and hitTest cleanly (with overlay & overlay: null)", () => {
  const reg = PlateRegistry.createPlateRegistry();
  DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
  const dims = { w: 960, h: 520, dpr: 2 };
  const palettes = [AtlasShell.DEFAULT_PALETTES.light, AtlasShell.DEFAULT_PALETTES.dark];

  for (const withOverlay of [true, false]) {
    const dossier = makeSyntheticDossier({ withOverlay });

    // Plate 1: arch_blueprint (proportional enclosures + Review Lens pins)
    const archRenderer = PlateRegistry.createPlateRenderer(reg.get("arch_blueprint"), { surfaceFactory: createMockSurface });
    for (const pal of palettes) {
      const ctx = createMockCtx();
      const res = archRenderer.render(ctx, dossier, { selectedPackageId: "python", showReviewLens: true }, dims, pal, null);
      assert.ok(res && res.layout.cards.length >= dossier.packages.length);
      assert.equal(ctx.getSaveDepth(), 0);
      assert.ok(ctx.ops.length > 0);
      const c0 = res.layout.cards[0];
      const pkgHit = archRenderer.hitTest(c0.x + c0.w * 0.5, c0.y + c0.h * 0.5);
      assert.ok(pkgHit && (pkgHit.type === "package" || pkgHit.type === "annotation"));
      const ctxOv = createMockCtx();
      archRenderer.render(ctxOv, dossier, { selectedPackageId: "python", showReviewLens: true }, dims, pal, pkgHit);
      assert.equal(ctxOv.getSaveDepth(), 0);
      // Review Lens Off renders cleanly too
      const ctxNoLens = createMockCtx();
      archRenderer.render(ctxNoLens, dossier, { showReviewLens: false }, dims, pal, null);
      assert.equal(ctxNoLens.getSaveDepth(), 0);
    }

    // Plate 2: complexity_terrain (KDE Marching-Squares + uneven spatial annotation halos)
    const terRenderer = PlateRegistry.createPlateRenderer(reg.get("complexity_terrain"), { surfaceFactory: createMockSurface });
    for (const pal of palettes) {
      const ctx = createMockCtx();
      const res = terRenderer.render(ctx, dossier, { showReviewLens: true, includeAllRoles: false }, dims, pal, null);
      assert.ok(res && res.layout.pts.length >= 4);
      assert.equal(ctx.getSaveDepth(), 0);
      const pt0 = res.layout.pts[0];
      const ptHit = terRenderer.hitTest(pt0.x, pt0.y);
      assert.equal(ptHit.type, "file");
      assert.equal(ptHit.file.i, pt0.f.i);
      const ctxOv = createMockCtx();
      terRenderer.render(ctxOv, dossier, { showReviewLens: true, hoveredAnnotationId: "ann-unwired" }, dims, pal, ptHit);
      assert.equal(ctxOv.getSaveDepth(), 0);
    }

    // Plate 3: mnemonic_wall (Object-Mnemonic Contact Sheet + Vector Zoom + harness/fixture toggles)
    const wallRenderer = PlateRegistry.createPlateRenderer(reg.get("mnemonic_wall"), { surfaceFactory: createMockSurface });
    const cacheMap = new Map([["typescript/src/viz.js", "export function renderPlate() { return 1; }\n"]]);
    const budget = VizDoc.createSurfaceBudget();
    const resNoHarness = wallRenderer.render(createMockCtx(), { dossier, contentCache: cacheMap, vizDocBudget: budget }, { colorAxis: "family", lodMode: "retina", viewZoom: 1, includeHarness: false, includeFixtures: false, showReviewLens: true }, dims, palettes[0], null);
    assert.ok(resNoHarness.layout.cards.every((c) => c.file.role !== "generated-harness" && c.file.role !== "fixture"));
    const ctxWall = createMockCtx();
    const resAll = wallRenderer.render(ctxWall, { dossier, contentCache: cacheMap, vizDocBudget: budget }, { colorAxis: "role", lodMode: "ultra", viewZoom: 1.5, panX: -20, panY: -10, includeHarness: true, includeFixtures: true, showReviewLens: true }, dims, palettes[1], null);
    assert.equal(resAll.layout.cards.length + resAll.layout.microTiles.length, dossier.files.length);
    assert.equal(ctxWall.getSaveDepth(), 0);
    const card0 = resNoHarness.layout.cards[0];
    wallRenderer.render(createMockCtx(), { dossier, contentCache: cacheMap, vizDocBudget: budget }, { colorAxis: "family", viewZoom: 1, panX: 0, panY: 0, includeHarness: false, includeFixtures: false }, dims, palettes[0], null);
    const cardHit = wallRenderer.hitTest(card0.x + card0.w * 0.5, card0.y + card0.h * 0.5);
    assert.equal(cardHit.type, "file");
    const ctxWallOv = createMockCtx();
    wallRenderer.render(ctxWallOv, { dossier, contentCache: cacheMap, vizDocBudget: budget }, { colorAxis: "family", viewZoom: 1, includeHarness: false, includeFixtures: false }, dims, palettes[0], cardHit);
    assert.equal(ctxWallOv.getSaveDepth(), 0);

    // Plate 4: bowtie_loom (Bow-Tie Gravity Well + Doc-Link Cycle Bloom + Multi-Hop Watersheds)
    const bowRenderer = PlateRegistry.createPlateRenderer(reg.get("bowtie_loom"), { surfaceFactory: createMockSurface });
    const resCodeOnly = bowRenderer.render(createMockCtx(), dossier, { layers: { "static-import": true, "cjs-facade": true, "browser-global": true, "build-seam": true, "doc-link": false }, showReviewLens: true }, dims, palettes[0], null);
    assert.equal(resCodeOnly.layout.activeEdges.some((e) => e.k === "doc-link"), false);
    assert.equal(resCodeOnly.layout.hasDocRing, false);
    const ctxBow = createMockCtx();
    const resWithDocs = bowRenderer.render(ctxBow, dossier, { layers: { "static-import": true, "cjs-facade": true, "browser-global": true, "build-seam": true, "doc-link": true }, focusedFileIdx: 1, showReviewLens: true }, dims, palettes[1], null);
    assert.equal(resWithDocs.layout.activeEdges.some((e) => e.k === "doc-link"), true);
    assert.equal(resWithDocs.layout.hasDocRing, true);
    assert.equal(ctxBow.getSaveDepth(), 0);
    const bn0 = resWithDocs.layout.nodes[0];
    const bowHit = bowRenderer.hitTest(bn0.x, bn0.y);
    assert.equal(bowHit.type, "file");
    assert.equal(typeof bowHit.upstreamCount, "number");
    assert.equal(typeof bowHit.downstreamCount, "number");
    const ctxBowOv = createMockCtx();
    bowRenderer.render(ctxBowOv, dossier, { layers: { "static-import": true, "doc-link": true } }, dims, palettes[0], bowHit);
    assert.equal(ctxBowOv.getSaveDepth(), 0);
  }
});

// ── 2. dossier_app.js Pure Helper Contract Tests ──────────────────────────

test("dossier_app: UMD/CJS module exports cleanly without globalThis pollution", () => {
  assert.equal(globalThis.VizzDossierApp, undefined);
  for (const fn of ["esc", "buildSearchIndex", "searchDossier", "renderMarkdownHtml", "renderSourceHtml", "computeLiveSccSummary", "mount"]) {
    assert.equal(typeof DossierApp[fn], "function", `missing export ${fn}`);
  }
  const browserSandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "dossier_app.js"), "utf-8"), browserSandbox);
  assert.equal(typeof browserSandbox.window.VizzDossierApp.mount, "function");
});

test("dossier_app: esc escapes all HTML special characters strictly", () => {
  assert.equal(DossierApp.esc(`<script>alert("a&'b")</script>`), "&lt;script&gt;alert(&quot;a&amp;&#39;b&quot;)&lt;/script&gt;");
  assert.equal(DossierApp.esc(null), "");
  assert.equal(DossierApp.esc(undefined), "");
  assert.equal(DossierApp.esc(42), "42");
});

test("dossier_app: buildSearchIndex and searchDossier index files, symbols, and headings with exact/prefix ranking", () => {
  const dossier = makeSyntheticDossier({ withOverlay: true });
  const idx = DossierApp.buildSearchIndex(dossier);
  assert.equal(idx.filter((x) => x.type === "file").length, dossier.files.length);
  assert.equal(idx.filter((x) => x.type === "symbol").length, 9);
  assert.equal(idx.filter((x) => x.type === "heading").length, 3);

  const exactSym = DossierApp.searchDossier(idx, "run_engine", 10);
  assert.equal(exactSym[0].type, "symbol");
  assert.equal(exactSym[0].name, "run_engine");
  assert.equal(exactSym[0].line, 3);
  assert.equal(exactSym[0].path, "python/src/core/engine.py");

  const exactFile = DossierApp.searchDossier(idx, "serve.py", 10);
  assert.equal(exactFile[0].type, "file");
  assert.equal(exactFile[0].path, "python/src/core/serve.py");

  const headingHit = DossierApp.searchDossier(idx, "Architecture", 10);
  assert.equal(headingHit[0].type, "heading");
  assert.equal(headingHit[0].path, "docs/guide.md");
  assert.equal(headingHit[0].line, 3);

  const emptyQuery = DossierApp.searchDossier(idx, "", 4);
  assert.equal(emptyQuery.length, 4);
  assert.ok(emptyQuery.every((x) => x.type === "file"));
});

test("dossier_app: renderMarkdownHtml escapes XSS and renders frontmatter, headings, tables, fences, lists, and quotes", () => {
  const md = [
    "---",
    "title: <script>bad()</script>",
    "---",
    "# Heading One",
    "",
    "Paragraph with **bold**, *italic*, `code <tag>`, <img src=x onerror=alert(1)>, [bad](javascript:alert(1)), [ok](https://example.com), and [rel](docs/guide.md).",
    "",
    "| Col A | Col B |",
    "| --- | --- |",
    "| 1 | <b>2</b> |",
    "",
    "> Quoted note",
    "",
    "- item a",
    "- item b",
    "",
    "```js",
    "const x = '<script>';",
    "```",
  ].join("\n");

  const html = DossierApp.renderMarkdownHtml(md);
  assert.ok(html.includes('class="md-reader"'));
  assert.ok(html.includes('<details class="md-fm"'));
  assert.ok(html.includes('<h1 data-line="4">Heading One<span class="md-ln-tag">L4</span></h1>'));
  assert.ok(html.includes("<strong>bold</strong>"));
  assert.ok(html.includes("<em>italic</em>"));
  assert.ok(html.includes("<code>code &lt;tag&gt;</code>"));
  assert.ok(html.includes("<table data-line="));
  assert.ok(html.includes("<th>Col A</th>"));
  assert.ok(html.includes("<blockquote data-line="));
  assert.ok(html.includes("<ul data-line="));
  assert.ok(html.includes("<pre data-line="));
  assert.ok(html.includes('href="https://example.com"'));
  assert.ok(html.includes('data-md-link="docs/guide.md"'));
  // Strict XSS safety assertions
  assert.equal(html.includes("<script>"), false);
  assert.equal(html.includes("<img "), false);
  assert.equal(html.includes("javascript:"), false);
  assert.equal(html.includes("<b>2</b>"), false);
});

test("dossier_app: renderSourceHtml numbers lines, highlights targetLine and tokens, and escapes HTML", () => {
  const py = `# comment <script>\ndef greet(n=42):\n    return "hi & <b>"\n`;
  const html = DossierApp.renderSourceHtml(py, 2, "python");
  assert.ok(html.includes('class="src-table"'));
  assert.ok(html.includes('<tr data-line="2" class="src-row-target">'));
  assert.equal(html.includes('<tr data-line="1" class="src-row-target">'), false);
  assert.ok(html.includes('<span class="tok-comment"># comment &lt;script&gt;</span>'));
  assert.ok(html.includes('<span class="tok-keyword">def</span>'));
  assert.ok(html.includes('<span class="tok-number">42</span>'));
  assert.ok(html.includes('<span class="tok-string">&quot;hi &amp; &lt;b&gt;&quot;</span>'));
  assert.equal(html.includes("<script>"), false);
  assert.equal(html.includes("<b>"), false);
});

test("dossier_app: computeLiveSccSummary distinguishes code-only DAG from doc-link cycles", () => {
  const dossier = makeSyntheticDossier();
  const codeOnly = DossierApp.computeLiveSccSummary(dossier, false);
  assert.equal(codeOnly.codeCycles, 0);
  assert.equal(codeOnly.docCycles, 1);
  assert.equal(codeOnly.activeCycles, 0);
  assert.equal(codeOnly.isClean, true);
  assert.match(codeOnly.label, /Pure DAG/i);

  const withDocs = DossierApp.computeLiveSccSummary(dossier, true);
  assert.equal(withDocs.activeCycles, 1);
  assert.equal(withDocs.isClean, false);
  assert.match(withDocs.label, /doc-link cycle/i);

  const cyclicCode = { kpis: { codeCycles: 2, docLinkCycles: 1 } };
  assert.equal(DossierApp.computeLiveSccSummary(cyclicCode, false).activeCycles, 2);
  assert.equal(DossierApp.computeLiveSccSummary(cyclicCode, false).isClean, false);
  assert.equal(DossierApp.computeLiveSccSummary(cyclicCode, true).activeCycles, 3);

  const spotless = { kpis: { codeCycles: 0, docLinkCycles: 0 } };
  assert.equal(DossierApp.computeLiveSccSummary(spotless, true).isClean, true);
});

// ── 3. End-to-End Mount + Lazy Gzipped VizDoc Reader Contract Test ────────

test("dossier_app: end-to-end mount populates all bands safely (overlay & overlay: null) and opens gzipped reader", async () => {
  for (const [withOverlay, injectXss] of [[true, true], [false, false]]) {
    const { doc, win } = createFakeDom();
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    globalThis.document = doc;
    globalThis.window = win;

    try {
      const dossier = makeSyntheticDossier({ withOverlay, injectXss });
      const app = DossierApp.mount(dossier, {
        atlasShell: AtlasShell,
        vizCanvas: VizCanvas,
        tooltipDock: TooltipDock,
        plateRegistry: PlateRegistry,
        vizDoc: VizDoc,
        codeRiver: CodeRiver,
        dossierPlates: DossierPlates,
      });
      assert.ok(app && typeof app.openReader === "function");

      for (const id of [
        "dossier-deck", "band-overview", "band-architecture", "band-complexity",
        "band-anatomy", "band-dependencies", "band-evolution", "dossier-footer",
      ]) {
        const html = doc.getElementById(id).innerHTML;
        assert.ok(html.length > 40, `expected populated band #${id}`);
        if (injectXss) {
          assert.equal(html.includes("<script>"), false, `XSS <script> leaked in #${id}`);
          assert.equal(html.includes("<img src=x"), false, `XSS <img> leaked in #${id}`);
        }
      }

      // Cross-package filter toggles cleanly
      app.setSelectedPackage("python");
      assert.equal(app.state.selectedPackageId, "python");
      app.setSelectedPackage("python");
      assert.equal(app.state.selectedPackageId, null);

      // Level-3 Reader decompresses embedded gzipped JSON and renders source + sidebar
      await app.openReader("python/src/core/serve.py", 2);
      assert.ok(doc.getElementById("reader-bg").classList.contains("is-open"));
      assert.ok(doc.getElementById("reader-main").innerHTML.includes('data-line="2" class="src-row-target"'));
      assert.ok(doc.getElementById("reader-side").innerHTML.includes("sidekick.py"));
      assert.ok(doc.getElementById("reader-side").innerHTML.includes("private-piercing"));
      assert.ok(doc.getElementById("reader-side").innerHTML.includes("engine.py"));

      // Level-3 Reader renders Markdown with PT Serif .md-reader and doc outline
      await app.openReader("docs/guide.md", 3);
      assert.ok(doc.getElementById("reader-main").innerHTML.includes('class="md-reader"'));
      assert.ok(doc.getElementById("reader-head").innerHTML.includes("Headings"));
      assert.ok(doc.getElementById("reader-head").innerHTML.includes("1/1"));
      assert.ok(doc.getElementById("reader-side").innerHTML.includes("Architecture"));

      // Reader review banner renders on annotated files
      await app.openReader("plugins/host/sidekick.py", 2);
      assert.ok(doc.getElementById("reader-main").innerHTML.includes("reader-review-banner"));

      // Reader minimap zoom controls mount cleanly
      assert.ok(doc.getElementById("reader-minimap-bar").children.some((c) => c.className === "rail-zoom-group"));

      // Band 1 reading-rail step CSS variable + Band 3 :lineStart only on targets[0]
      if (withOverlay) {
        assert.ok(doc.getElementById("band-overview").innerHTML.includes("--reading-steps:2"));
      }
      const marginaliaHtml = doc.getElementById("marginalia-list").innerHTML;
      assert.ok(marginaliaHtml.includes("plugins/host/sidekick.py:2"));
      assert.equal(marginaliaHtml.includes("python/src/core/serve.py:2"), false);

      // Verify mounted PlateRegistry base memoization across Stage-2 external hover repaints (H3)
      app.state.hoveredPackageId = "python";
      app.state.hoveredAnnotationId = "ann-sidekick";
      app.state.hoveredNoteY = 140;
      app.repaintAllCanvases("hover", { skipDocThumbs: true });
      app.state.hoveredPackageId = "typescript";
      app.state.hoveredAnnotationId = "ann-unwired";
      app.state.hoveredNoteY = 220;
      app.repaintAllCanvases("hover", { skipDocThumbs: true });
      const mountedStats = app.getPlateStats();
      for (const pid of ["arch_blueprint", "complexity_terrain", "mnemonic_wall", "bowtie_loom"]) {
        assert.ok(mountedStats[pid].baseHits >= 2, `mounted ${pid} expected baseHits >= 2, got ${mountedStats[pid].baseHits}`);
      }

      // Band 2 doc package chip displays docLoc instead of 0 LOC
      assert.ok(doc.getElementById("band-architecture").innerHTML.includes("84 LOC"));

      // Band 6 river metric toggle & inline drift badge (no dog-ear tick)
      const band6Html = doc.getElementById("band-evolution").innerHTML;
      assert.ok(band6Html.includes("river-metric-row"));
      assert.ok(band6Html.includes("doc-drift-badge"));
      assert.equal(band6Html.includes("doc-drift-tick"), false);

      app.closeReader();
      assert.equal(doc.getElementById("reader-bg").classList.contains("is-open"), false);

      // Clean dispose tears down global listeners
      assert.equal(typeof app.dispose, "function");
      app.dispose();
      assert.equal(doc._countGlobalListeners(), 0, "expected dispose() to remove all document/window listeners");
    } finally {
      if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
      if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    }
  }
});

// ── 4. Layer 4 Security, Memoization, Blast Radius, Bay Zoom & Polish Tests ─

test("B1: safeColor strictly rejects CSS url(...) injection in both Node and standalone browser VM", () => {
  assert.equal(DossierApp.safeColor("rgb(0,0,0) url(https://evil.com/x)"), "#64748b");
  assert.equal(DossierApp.safeColor("rgb(0,0,0) url(javascript:alert(1))", "#0277bd"), "#0277bd");
  assert.equal(DossierApp.safeColor("rgba(0,0,0,1) url(https://evil.com/leak)"), "#64748b");
  assert.equal(DossierApp.safeColor("#0277bd"), "#0277bd");
  assert.equal(DossierApp.safeColor("rgb(12, 34, 56)"), "rgb(12, 34, 56)");

  // Standalone VM without VizCanvas uses strict hex-only fallback
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "dossier_app.js"), "utf-8"), sandbox);
  assert.equal(sandbox.window.VizzDossierApp.safeColor("rgb(0,0,0) url(https://evil.com/x)"), "#64748b");
  assert.equal(sandbox.window.VizzDossierApp.safeColor("rgb(0,0,0) url(javascript:alert(1))", "#157a4c"), "#157a4c");
  assert.equal(sandbox.window.VizzDossierApp.safeColor("#157a4c"), "#157a4c");
});

test("H3: all 4 plates achieve PlateRegistry stats.baseHits >= 2 across Stage-2 hover transitions", () => {
  const reg = PlateRegistry.createPlateRegistry();
  DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
  const dossier = makeSyntheticDossier({ withOverlay: true });
  const dims = { w: 960, h: 520, dpr: 2 };
  const pal = AtlasShell.DEFAULT_PALETTES.light;
  const budget = VizDoc.createSurfaceBudget();
  const cacheView = { get: () => null, get size() { return 0; } };

  const cases = [
    {
      id: "arch_blueprint",
      data: dossier,
      state: { selectedPackageId: null, showReviewLens: true },
      hovers: [null, { hoveredPackageId: "python" }, { hoveredAnnotationId: "ann-sidekick" }],
    },
    {
      id: "complexity_terrain",
      data: dossier,
      state: { showReviewLens: true, includeAllRoles: false, selectedPackageId: null },
      hovers: [null, { hoveredAnnotationId: "ann-unwired", noteY: 180 }, { hoveredAnnotationId: "ann-essential", noteY: 260 }],
    },
    {
      id: "mnemonic_wall",
      data: { dossier, contentCache: cacheView, vizDocBudget: budget },
      state: { colorAxis: "family", lodMode: "retina", viewZoom: 1, panX: 0, panY: 0, focusedBayId: "", includeHarness: false, includeFixtures: false, packageFilter: "", showReviewLens: true },
      hovers: [null, { hoveredAnnotationId: "ann-sidekick" }, { type: "bay", bayId: "python" }],
    },
    {
      id: "bowtie_loom",
      data: dossier,
      state: { layers: { "static-import": true, "cjs-facade": true, "browser-global": true, "build-seam": true, "doc-link": false }, packageFilter: "", focusedFileIdx: null, showReviewLens: true },
      hovers: [null, { type: "file", file: dossier.files[0] }, { hoveredAnnotationId: "ann-sidekick" }],
    },
  ];

  for (const tc of cases) {
    const renderer = PlateRegistry.createPlateRenderer(reg.get(tc.id), { surfaceFactory: createMockSurface });
    for (const hov of tc.hovers) {
      renderer.render(createMockCtx(), tc.data, tc.state, dims, pal, hov);
    }
    const stats = renderer.getStats();
    assert.ok(stats.baseHits >= 2, `${tc.id} expected baseHits >= 2, got ${stats.baseHits}`);
    assert.equal(stats.baseMisses, 1, `${tc.id} expected exactly 1 base paint across hover transitions`);
    renderer.dispose();
  }
});

test("H2: bowtie_loom hitTest on bedrock leaf reports upstreamLoc > 0 and downstreamLoc === 0", () => {
  const reg = PlateRegistry.createPlateRegistry();
  DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
  const dossier = makeSyntheticDossier({ withOverlay: true });
  const dims = { w: 960, h: 520, dpr: 2 };
  const pal = AtlasShell.DEFAULT_PALETTES.light;
  const bowRenderer = PlateRegistry.createPlateRenderer(reg.get("bowtie_loom"), { surfaceFactory: createMockSurface });
  const st = { layers: { "static-import": true, "cjs-facade": true, "browser-global": true, "build-seam": true, "doc-link": false }, showReviewLens: true };
  const res = bowRenderer.render(createMockCtx(), dossier, st, dims, pal, null);
  const bedrockNode = res.layout.nodes.find((n) => n.file.path === "python/src/core/engine.py");
  assert.ok(bedrockNode, "expected engine.py bedrock node in bowtie_loom");
  const hit = bowRenderer.hitTest(bedrockNode.x, bedrockNode.y);
  assert.ok(hit && hit.type === "file" && hit.file.i === 0);
  assert.equal(hit.upstreamCount, 2, "serve.py + sidekick.py transitively depend on engine.py");
  assert.ok(hit.upstreamLoc > 0, `expected upstreamLoc > 0, got ${hit.upstreamLoc}`);
  assert.equal(hit.upstreamLoc, 630);
  assert.equal(hit.downstreamCount, 0);
  assert.equal(hit.downstreamLoc, 0);
  bowRenderer.dispose();
});

test("Band 4 Bay Zoom: mnemonic_wall bay header hit returns { type: 'bay' } and focusedBayId expands cleanly", () => {
  const reg = PlateRegistry.createPlateRegistry();
  DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
  const dossier = makeSyntheticDossier({ withOverlay: true });
  const dims = { w: 960, h: 520, dpr: 2 };
  const pal = AtlasShell.DEFAULT_PALETTES.light;
  const budget = VizDoc.createSurfaceBudget();
  const data = { dossier, contentCache: new Map(), vizDocBudget: budget };
  const wallRenderer = PlateRegistry.createPlateRenderer(reg.get("mnemonic_wall"), { surfaceFactory: createMockSurface });
  const baseState = { colorAxis: "family", lodMode: "retina", viewZoom: 1, panX: 0, panY: 0, focusedBayId: "", includeHarness: false, includeFixtures: false, showReviewLens: true };
  const resAll = wallRenderer.render(createMockCtx(), data, baseState, dims, pal, null);
  assert.ok(resAll.layout.bays.length >= 2);
  const bay0 = resAll.layout.bays[0];
  const bayHit = wallRenderer.hitTest(bay0.x + 12, bay0.y + 10, baseState);
  assert.ok(bayHit && bayHit.type === "bay");
  assert.equal(bayHit.bayId, bay0.id);
  assert.equal(bayHit.fileCount, bay0.fileCount);

  const focusedState = Object.assign({}, baseState, { focusedBayId: bayHit.bayId });
  const resFocused = wallRenderer.render(createMockCtx(), data, focusedState, dims, pal, null);
  assert.equal(resFocused.layout.isFocusedZoom, true);
  assert.equal(resFocused.layout.bays.length, 1);
  assert.equal(resFocused.layout.bays[0].id, bayHit.bayId);
  assert.ok(resFocused.layout.bays[0].w > bay0.w, "focused bay should expand across full wall width");
  wallRenderer.dispose();
});

test("P0 #2: renderMarkdownHtml merges 2-space wrapped continuation lines and nests 2-space sub-lists safely", () => {
  const md = [
    "- First item line one",
    "  wrapped continuation with `inline` and <script>evil()</script>",
    "  - Nested bullet alpha",
    "    nested continuation <img src=x onerror=alert(1)>",
    "  - Nested bullet beta",
    "- Second item",
    "  1. Ordered sub one",
    "  2. Ordered sub two",
  ].join("\n");

  const html = DossierApp.renderMarkdownHtml(md);
  assert.ok(html.includes("First item line one wrapped continuation with <code>inline</code>"));
  assert.ok(html.includes('<li data-line="1">First item line one wrapped continuation with <code>inline</code> and &lt;script&gt;evil()&lt;/script&gt;<ul data-line="3">'));
  assert.ok(html.includes('<li data-line="3">Nested bullet alpha nested continuation &lt;img src=x onerror=alert(1)&gt;</li>'));
  assert.ok(html.includes('<li data-line="5">Nested bullet beta</li></ul></li>'));
  assert.ok(html.includes('<li data-line="6">Second item<ol data-line="7"><li data-line="7">Ordered sub one</li><li data-line="8">Ordered sub two</li></ol></li>'));
  assert.equal(html.includes("<script>"), false);
  assert.equal(html.includes("<img "), false);
});

test("H6: initial Light-mode theme button shows '☾ Dark', toggles to '☀ Light', and mount() returns working dispose()", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossier({ withOverlay: true });
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell,
      vizCanvas: VizCanvas,
      tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry,
      vizDoc: VizDoc,
      codeRiver: CodeRiver,
      dossierPlates: DossierPlates,
    });
    const themeBtn = doc.getElementById("theme-toggle-btn");
    assert.ok(themeBtn, "expected #theme-toggle-btn");
    assert.equal(themeBtn.textContent, "☾ Dark");

    themeBtn.dispatchEvent({ type: "click" });
    assert.equal(themeBtn.textContent, "☀ Light");
    themeBtn.dispatchEvent({ type: "click" });
    assert.equal(themeBtn.textContent, "☾ Dark");

    // Verify Band 4 setFocusedBay updates state & breadcrumb, and dispose() cleans up cleanly
    app.setFocusedBay("typescript", "@demo/web-kit", 3);
    assert.equal(app.state.focusedBayId, "typescript");
    assert.ok(doc.getElementById("bay-breadcrumb").innerHTML.includes("All Bays"));
    app.setFocusedBay("typescript", "@demo/web-kit", 3);
    assert.equal(app.state.focusedBayId, null);

    // Verify Band 5 violet doc-loop class when doc-link layer toggled on with 0 code cycles
    const sccPill = doc.getElementById("scc-status-pill");
    assert.ok(sccPill.classList.contains("is-clean"));
    const fakeDocLayerBtn = doc.createElement("button");
    fakeDocLayerBtn.setAttribute("data-edge-layer", "doc-link");
    fakeDocLayerBtn.closest = (sel) => (sel === "[data-edge-layer]" ? fakeDocLayerBtn : null);
    doc.getElementById("band-dependencies").dispatchEvent({ type: "click", target: fakeDocLayerBtn });
    assert.equal(app.state.edgeLayers["doc-link"], true);
    assert.ok(sccPill.classList.contains("is-doc-loop"), `expected is-doc-loop class, got "${sccPill.className}"`);

    assert.ok(doc._countGlobalListeners() > 0);
    app.dispose();
    assert.equal(doc._countGlobalListeners(), 0);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("H4: Band 6 docs contact strip caps initial thumbnails at 32 and renders .docs-show-all-btn", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossier({ withOverlay: false });
    for (let k = 0; k < 40; k++) {
      const p = `docs/note-${String(k).padStart(2, "0")}.md`;
      dossier.files.push({ i: 100 + k, path: p, name: `note-${k}.md`, dir: "docs", packageId: "docs", group: "docs", zone: "docs", role: "doc", category: "doc", family: "markdown", colorLight: "#0070b6", colorDark: "#2c98eb", loc: 30 + k, physicalLoc: 35 + k, bytes: 900, symbolCount: 0, symbols: [], inCode: 0, outCode: 0, inAll: 0, outAll: 0, wsiCode: 0, wsoCode: 0, layerCode: 0, shellCode: "doc", cycCode: 0, tangleIndex: 0, bornTs: 1766600000, modTs: 1766600000, commits: 1, exported: false, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: null, complexityBalance: null, lead: `Note ${k}` });
      dossier.docsCatalog.push({ path: p, title: `Note ${k}`, loc: 30 + k, physicalLoc: 35 + k, words: 60, frontmatter: {}, headings: [], hasGuidelinesFooter: true, inLinks: 0, outLinks: 0, inLinkPaths: [], outLinkPaths: [], staleFindings: [] });
    }
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    const stripHtml = doc.getElementById("band-evolution").innerHTML;
    const cardMatches = stripHtml.match(/class="doc-thumb-card/g) || [];
    assert.equal(cardMatches.length, 32, `expected 32 capped doc cards, got ${cardMatches.length}`);
    assert.ok(stripHtml.includes("docs-show-all-btn"));
    assert.ok(stripHtml.includes("Show all 42 documents"));
    app.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});
