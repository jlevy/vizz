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
const WEB_KIT_DIR = path.resolve(__dirname, "..", "src");
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const BUILD_DOSSIER_PY = path.join(REPO_ROOT, "python", "src", "vizz", "build_dossier.py");

const VizCanvas = require(path.join(WEB_KIT_DIR, "viz_canvas.js"));
const VizDoc = require(path.join(WEB_KIT_DIR, "vizdoc.js"));
const TooltipDock = require(path.join(WEB_KIT_DIR, "tooltip_dock.js"));
const AtlasShell = require(path.join(WEB_KIT_DIR, "atlas_shell.js"));
const CodeRiver = require(path.join(WEB_KIT_DIR, "code_river.js"));
const PlateRegistry = require(path.join(WEB_KIT_DIR, "plate_registry.js"));
const DossierPlates = require(path.join(WEB_KIT_DIR, "dossier_plates.js"));
const DossierApp = require(path.join(WEB_KIT_DIR, "dossier_app.js"));
const DepsPlates = require(path.join(WEB_KIT_DIR, "deps_plates.js"));
const DepsApp = require(path.join(WEB_KIT_DIR, "deps_app.js"));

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
      if (inner.includes("pop-ignored-check")) {
        const chk = doc._byId.get("pop-ignored-check");
        if (chk) chk.checked = /id="pop-ignored-check"[^>]*\bchecked\b/.test(inner);
      }
      if (inner.includes("data-family=")) {
        const famEls = [];
        const fRe = /<(span|button|tr)\b([^>]*\bdata-family="([^"]*)"[^>]*)>/g;
        let fm;
        while ((fm = fRe.exec(inner)) !== null) {
          const [, fTag, fAttrs, fVal] = fm;
          const fel = createMockElement(fTag, "", doc);
          const clsM = /\bclass="([^"]*)"/.exec(fAttrs);
          if (clsM) fel.className = clsM[1];
          fel.setAttribute("data-family", fVal);
          const scM = /\bdata-pop-scope="([^"]*)"/.exec(fAttrs);
          if (scM) fel.setAttribute("data-pop-scope", scM[1]);
          famEls.push(fel);
        }
        doc._familyElsByHost.set(el.id || "__anon__", famEls);
      } else if (doc._familyElsByHost && el.id) {
        doc._familyElsByHost.delete(el.id);
      }
      if (inner.includes("doc-thumb-canvas")) {
        const canvases = [];
        const cvRe = /<canvas\b[^>]*class="[^"]*\bdoc-thumb-canvas\b[^"]*"[^>]*>/g;
        let cm;
        while ((cm = cvRe.exec(inner)) !== null) {
          const tagStr = cm[0];
          const cv = createMockElement("canvas", "", doc);
          cv.className = "doc-thumb-canvas";
          const attrRe = /\b(data-[a-z-]+|width|height)="([^"]*)"/g;
          let am;
          while ((am = attrRe.exec(tagStr)) !== null) {
            const [, ak, av] = am;
            cv.setAttribute(ak, av);
            if (ak === "width") cv.width = Number(av) || cv.width;
            if (ak === "height") cv.height = Number(av) || cv.height;
          }
          canvases.push(cv);
        }
        doc._docThumbCanvases = canvases;
      }
      if (el.id === "marginalia-list") {
        const notes = [];
        const noteRe = /<article\b([^>]*\bclass="[^"]*\bmargin-note\b[^"]*"[^>]*)>/g;
        let nm;
        while ((nm = noteRe.exec(inner)) !== null) {
          const nAttrs = nm[1];
          const nel = createMockElement("article", "", doc);
          const clsM = /\bclass="([^"]*)"/.exec(nAttrs);
          if (clsM) nel.className = clsM[1];
          const annM = /\bdata-ann-id="([^"]*)"/.exec(nAttrs);
          if (annM) nel.setAttribute("data-ann-id", annM[1]);
          const numM = /\bdata-ann-num="([^"]*)"/.exec(nAttrs);
          if (numM) nel.setAttribute("data-ann-num", numM[1]);
          nel._scrollIntoViewCalls = [];
          nel._focusCalls = [];
          nel.scrollIntoView = (arg) => { nel._scrollIntoViewCalls.push(arg); };
          nel.focus = (arg) => { nel._focusCalls.push(arg); };
          notes.push(nel);
        }
        doc._marginNotes = notes;
      }
    },
    get textContent() { return text; },
    set textContent(v) { text = String(v == null ? "" : v); },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    appendChild(child) {
      child.parentNode = el;
      children.push(child);
      if (child && child.id && doc && doc._byId && !doc._byId.has(child.id)) {
        doc._byId.set(child.id, child);
      }
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx >= 0) children.splice(idx, 1);
      if (child) {
        child.parentNode = null;
        if (child.id && doc && doc._byId && doc._byId.get(child.id) === child) {
          doc._byId.delete(child.id);
        }
      }
      return child;
    },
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
    querySelectorAll(sel) {
      if (sel === "canvas.doc-thumb-canvas" && el.id === "docs-contact-strip") {
        return Array.isArray(doc._docThumbCanvases) ? doc._docThumbCanvases : [];
      }
      if (sel === ".margin-note" && (el.id === "marginalia-list" || el.id === "marginalia-col")) {
        return Array.isArray(doc._marginNotes) ? doc._marginNotes : [];
      }
      if (el.id === "pop-section" && sel.includes("data-family") && doc._familyElsByHost) {
        const out = [];
        for (const list of doc._familyElsByHost.values()) out.push(...list);
        return out;
      }
      return [];
    },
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
    _familyElsByHost: new Map(),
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
    ["header", "dossier-deck"], ["div", "workbench-shell"], ["aside", "atlas-sidebar"],
    ["div", "atlas-sidebar-backdrop"], ["div", "workbench-main"], ["main", "dossier-page"],
    ["section", "band-overview"], ["section", "band-architecture"], ["section", "band-complexity"],
    ["section", "band-anatomy"], ["section", "band-dependencies"], ["section", "band-evolution"],
    ["section", "band-docs"],
    ["footer", "dossier-footer"],
    ["div", "hover-panel"], ["div", "ht-thumb-col"], ["canvas", "ht-thumb-canvas"],
    ["div", "ht-thumb-cap"], ["div", "ht-title"], ["div", "ht-path"], ["div", "ht-meta"],
    ["div", "ht-actions"], ["button", "ht-zoom-btn"], ["button", "ht-pin-btn"], ["button", "ht-unpin-btn"],
    ["div", "plate-modal"],
    ["div", "cmdk-bg"], ["input", "cmdk-input"], ["div", "cmdk-stats"], ["div", "cmdk-results"],
    ["div", "reader-bg"], ["div", "reader-card"], ["div", "reader-head"], ["div", "lod-drawer"], ["div", "reader-body"],
    ["div", "reader-minimap-bar"], ["span", "reader-ribbon-meta"], ["div", "reader-ribbon-host"],
    ["div", "reader-fitstrip-host"], ["canvas", "reader-fitstrip-canvas"], ["div", "reader-fitstrip-vp"],
    ["div", "reader-main"], ["aside", "reader-side"],
  ];
  for (const [tag, id] of ids) doc._byId.set(id, createMockElement(tag, id, doc));
  const minimapBar = doc.getElementById("reader-minimap-bar");
  minimapBar.classList.add("reader-minimap-bar");
  minimapBar.appendChild(doc.getElementById("reader-ribbon-meta"));

  const store = new Map();
  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 1,
    localStorage: {
      getItem(k) { return store.has(k) ? store.get(k) : null; },
      setItem(k, v) { store.set(k, String(v)); },
      removeItem(k) { store.delete(k); },
      clear() { store.clear(); },
    },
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

test("dossier_plates: registerDossierPlates validates arguments and registers all 17 dossier plates", () => {
  assert.throws(() => DossierPlates.registerDossierPlates(null), TypeError);
  const reg = PlateRegistry.createPlateRegistry();
  const registered = DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
  const expectedIds = [
    "arch_blueprint", "complexity_terrain", "mnemonic_wall", "bowtie_loom",
    "treemap_compact", "treemap_full",
    "coupling_matrix", "pcb_backplane",
    "geological_tectonics", "subsystem_xray_multiples",
    "karyotype_genome", "itol_radial_tree",
    "watershed_basin", "radial_hive_plot", "subsystem_mini_rivers",
    "vertebral_spine", "chronicle_strata",
  ];
  assert.equal(registered.length, 17);
  assert.deepEqual(registered.map((p) => p.id), expectedIds);
  for (const id of expectedIds) {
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
  vm.runInNewContext(fs.readFileSync(path.join(WEB_KIT_DIR, "dossier_app.js"), "utf-8"), browserSandbox);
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
        "band-anatomy", "band-dependencies", "band-evolution", "band-docs", "dossier-footer",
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

      // Band 6 river metric toggle & Band 7 inline drift badge (no dog-ear tick)
      const band6Html = doc.getElementById("band-evolution").innerHTML;
      const band7Html = doc.getElementById("band-docs").innerHTML;
      assert.ok(band6Html.includes("river-metric-row"));
      assert.equal(band6Html.includes("docs-contact-strip"), false);
      assert.ok(band7Html.includes("doc-drift-badge"));
      assert.equal(band7Html.includes("doc-drift-tick"), false);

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
  vm.runInNewContext(fs.readFileSync(path.join(WEB_KIT_DIR, "dossier_app.js"), "utf-8"), sandbox);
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

test("H4: Band 7 docs contact strip caps initial thumbnails at 32 and renders .docs-show-all-btn", () => {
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
    const stripHtml = doc.getElementById("band-docs").innerHTML;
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

// ── 5. Layer 5B Multi-Repo Scale Polish Tests ─────────────────────────────

test("Layer 5B (Band 1): compacts >7 authored languages into +N other chip and groups multi-mode Delivery Modes", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossier({ withOverlay: false });
    dossier.languages = [
      { family: "python", label: "Python", colorLight: "#0285d5", colorDark: "#5caef3", authoredFiles: 50, authoredLoc: 35000, sharePct: 35.0 },
      { family: "javascript", label: "JavaScript", colorLight: "#b87408", colorDark: "#f0b443", authoredFiles: 30, authoredLoc: 25000, sharePct: 25.0 },
      { family: "rust", label: "Rust", colorLight: "#cc5121", colorDark: "#ed845f", authoredFiles: 20, authoredLoc: 15000, sharePct: 15.0 },
      { family: "typescript", label: "TypeScript", colorLight: "#007e8c", colorDark: "#2ec9d6", authoredFiles: 12, authoredLoc: 10000, sharePct: 10.0 },
      { family: "css", label: "CSS", colorLight: "#7c54c7", colorDark: "#b493f5", authoredFiles: 8, authoredLoc: 5000, sharePct: 5.0 },
      { family: "html", label: "HTML", colorLight: "#157a4c", colorDark: "#4fd18e", authoredFiles: 6, authoredLoc: 4000, sharePct: 4.0 },
      { family: "shell", label: "Shell", colorLight: "#5e7180", colorDark: "#95a8b8", authoredFiles: 5, authoredLoc: 3000, sharePct: 3.0 },
      { family: "yaml", label: "YAML", colorLight: "#a66d08", colorDark: "#e6b84c", authoredFiles: 4, authoredLoc: 1200, sharePct: 1.2 },
      { family: "toml", label: "TOML", colorLight: "#6b57c7", colorDark: "#a89bff", authoredFiles: 3, authoredLoc: 900, sharePct: 0.9 },
      { family: "sql", label: "SQL", colorLight: "#008491", colorDark: "#2ecad0", authoredFiles: 2, authoredLoc: 500, sharePct: 0.5 },
      { family: "json", label: "JSON", colorLight: "#6d767e", colorDark: "#9ea8b3", authoredFiles: 2, authoredLoc: 400, sharePct: 0.4 },
    ];
    dossier.kpis.authoredSourceLoc = 100000;
    dossier.packages.unshift({
      id: "metabrowser-devtools",
      name: "metabrowser-devtools",
      dir: "devtools",
      ecosystem: "python+typescript",
      version: "0.9.0",
      private: false,
      license: "MIT",
      deliveryModes: ["cjs", "library", "cli", "wheel/sdist", "local-server"],
      entrypoints: [],
      dependencies: [],
      devDependencies: [],
      supplyChain: { lockfile: "uv.lock", coolOff: "14 days", ignoreScripts: true },
      sourceFiles: 20,
      sourceLoc: 6400,
      testFiles: 10,
      testLoc: 3200,
      docFiles: 1,
      docLoc: 120,
      exportedFiles: [],
      unexportedFiles: [],
      wrapperFiles: 0,
      runtimeFiles: 20,
      ceremonyRatio: 0,
      maturity: "production",
      complexityBalance: null,
      summary: "Multi-mode devtools package.",
      gaps: [],
      provenance: "measured",
    });

    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    const ovHtml = doc.getElementById("band-overview").innerHTML;

    // Long-tail language compaction: top 7 shown individually + 1 collapsed "+4 other (3.0%)" chip
    assert.ok(ovHtml.includes("+4 other"), "expected collapsed '+4 other' chip in Band 1 language legend");
    assert.ok(ovHtml.includes("(3.0%)"), "expected collapsed tail share '(3.0%)' in Band 1 language legend");
    assert.ok(ovHtml.includes('data-preview-summary="lang:__other__"'), "expected hover preview key on collapsed chip");
    assert.ok(ovHtml.includes("YAML: 1,200 LOC"), "expected collapsed languages listed in hover title");

    // Grouped Delivery Modes: metabrowser-devtools appears ONCE with crisp human labels, never 5x repeated
    const asideStart = ovHtml.indexOf("Delivery Modes");
    const asideEnd = ovHtml.indexOf("Signal Provenance");
    assert.ok(asideStart > 0 && asideEnd > asideStart);
    const deliverySlice = ovHtml.slice(asideStart, asideEnd);
    const occurrences = deliverySlice.match(/metabrowser-devtools/g) || [];
    assert.equal(occurrences.length, 1, `expected metabrowser-devtools once in Delivery Modes, got ${occurrences.length}`);
    assert.ok(
      deliverySlice.includes("CLI · Library · Local Server · Wheel/sdist · CJS"),
      `expected grouped human delivery mode labels, got: ${deliverySlice}`
    );

    app.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Layer 5B (Band 2): Documentation chip uses docLoc when docLoc > sourceLoc, ext:__more__ renders '+N deps' cleanly, and resting pills avoid collisions", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossier({ withOverlay: false });
    // Give Documentation package a small helper script so sourceLoc > 0 while docLoc >> sourceLoc
    const docsPkg = dossier.packages.find((p) => p.id === "docs");
    docsPkg.sourceFiles = 2;
    docsPkg.sourceLoc = 240;
    docsPkg.docFiles = 64;
    docsPkg.docLoc = 158000;

    // Add 3 extra plugins + 14 external deps across multiple packages to trigger ext:__more__ ("+11 external deps")
    // and >2 crowded private-piercing seams in the same vertical band
    for (let k = 1; k <= 3; k++) {
      const pid = `plugin-${k}`;
      dossier.packages.push({
        id: pid, name: `Plugin ${k}`, dir: `plugins/${pid}`, ecosystem: "plugin",
        version: "0.1.0", private: true, license: "MIT", deliveryModes: ["host-plugin"],
        entrypoints: [], dependencies: [], devDependencies: [],
        supplyChain: { lockfile: null, coolOff: null, ignoreScripts: false },
        sourceFiles: 3, sourceLoc: 320 + k * 40, testFiles: 1, testLoc: 80, docFiles: 0, docLoc: 0,
        exportedFiles: [], unexportedFiles: [], wrapperFiles: 0, runtimeFiles: 3, ceremonyRatio: 0,
        maturity: "beta", complexityBalance: null, summary: `Plugin ${k}`, gaps: [], provenance: "measured",
      });
      dossier.files.push({
        i: 200 + k, path: `plugins/${pid}/handler_${k}.py`, name: `handler_${k}.py`, dir: `plugins/${pid}`,
        packageId: pid, group: "plugins", zone: "plugin", role: "authored-source", category: "code",
        family: "python", colorLight: "#0285d5", colorDark: "#5caef3", loc: 260, physicalLoc: 300, bytes: 7200,
        symbolCount: 4, symbols: [], inCode: 0, outCode: 1, inAll: 0, outAll: 1, wsiCode: 0, wsoCode: 1,
        layerCode: 1, shellCode: "app", cycCode: 0, tangleIndex: 0, bornTs: 1766600000, modTs: 1766600000,
        commits: 2, exported: false, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "beta",
        complexityBalance: null, lead: `Handler ${k}`,
      });
      // Crowded private-piercing seams sharing the same vertical corridor
      dossier.seams.push({
        id: `priv-${k}`, from: pid, to: "python", kind: "private-import",
        classification: "private-piercing", label: `Private internal imports (${k + 2})`,
        detail: "Pierces private helper", files: [`plugins/${pid}/handler_${k}.py`],
      });
    }
    // Add code-first vs CSS/MD files to python package so code landmarks beat styles.css & CHANGELOG.md
    dossier.files.push(
      { i: 250, path: "python/styles.css", name: "styles.css", dir: "python", packageId: "python", group: "python", zone: "core", role: "authored-source", category: "code", family: "css", colorLight: "#7c54c7", colorDark: "#b493f5", loc: 2400, physicalLoc: 2600, bytes: 60000, symbolCount: 0, symbols: [], inCode: 0, outCode: 0, inAll: 0, outAll: 0, wsiCode: 0, wsoCode: 0, layerCode: 0, shellCode: "satellite", cycCode: 0, tangleIndex: 0, bornTs: 1766600000, modTs: 1766600000, commits: 2, exported: false, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Stylesheet" },
      { i: 251, path: "python/CHANGELOG.md", name: "CHANGELOG.md", dir: "python", packageId: "python", group: "python", zone: "core", role: "doc", category: "doc", family: "markdown", colorLight: "#0070b6", colorDark: "#2c98eb", loc: 3100, physicalLoc: 3400, bytes: 80000, symbolCount: 0, symbols: [], inCode: 0, outCode: 0, inAll: 0, outAll: 0, wsiCode: 0, wsoCode: 0, layerCode: 0, shellCode: "doc", cycCode: 0, tangleIndex: 0, bornTs: 1766600000, modTs: 1766600000, commits: 2, exported: false, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Changelog" }
    );
    // 14 external deps, with 4 packages referencing deps that fold into ext:__more__
    const callers = ["python", "typescript", "host-plugin", "plugin-1"];
    for (let d = 0; d < 14; d++) {
      const caller = callers[d % callers.length];
      dossier.seams.push({
        id: `ext-seam-${d}`, from: caller, to: `ext:dep${d}`, kind: "external-engine",
        classification: "external", label: `dep${d}>=1.0`, detail: `External dep${d}`, files: [],
      });
    }

    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    const archHtml = doc.getElementById("band-architecture").innerHTML;
    assert.ok(archHtml.includes("158k LOC"), "Documentation .pkg-chip must display docLoc (158k LOC) when docLoc > sourceLoc");
    assert.equal(archHtml.includes("240 LOC"), false, "Documentation .pkg-chip must not fall back to tiny sourceLoc");

    // Inspect rendered arch_blueprint directly
    const reg = PlateRegistry.createPlateRegistry();
    DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
    const archRenderer = PlateRegistry.createPlateRenderer(reg.get("arch_blueprint"), { surfaceFactory: createMockSurface });
    const ctx = createMockCtx();
    const res = archRenderer.render(ctx, dossier, { showReviewLens: true }, { w: 960, h: 480, dpr: 1 }, AtlasShell.DEFAULT_PALETTES.light, null);
    assert.equal(ctx.getSaveDepth(), 0);

    const moreCard = res.layout.cards.find((c) => c.pkg.id === "ext:__more__");
    assert.ok(moreCard, "expected consolidated ext:__more__ card");
    // Render paintBase directly on an inspecting mock ctx to verify exact drawn strings
    const baseCtx = createMockCtx();
    reg.get("arch_blueprint").paintBase(baseCtx, res.layout, AtlasShell.DEFAULT_PALETTES.light);
    const drawnTexts = baseCtx.ops.filter((op) => Array.isArray(op) && op[0] === "fillText").map((op) => String(op[1]));
    assert.equal(drawnTexts.some((t) => t.includes("ext:__more__") || /^ext:/i.test(t)), false, `never render raw ext: ID, saw: ${drawnTexts.join(" | ")}`);
    assert.ok(drawnTexts.some((t) => /^\+\d+ deps$/.test(t)), `expected compact '+N deps' title on narrow ext:__more__ card, saw: ${drawnTexts.join(" | ")}`);
    assert.ok(drawnTexts.some((t) => t.includes("64 docs · 158k LOC")), "expected Documentation enclosure to show docFiles/docLoc");

    // Deduplicated ext:__more__ resting seam pills: AT MOST ONE across the entire diagram
    const moreRestPills = res.layout.seams.filter((s) => s.showPill && (s.seam.to === "ext:__more__" || s.seam.from === "ext:__more__"));
    assert.ok(moreRestPills.length <= 1, `expected <= 1 resting ext:__more__ pill, got ${moreRestPills.length}`);

    // Crowded >2 identical private-piercing resting pills in the same vertical band deduplicate cleanly
    const privBreachPills = res.layout.seams.filter((s) => s.showPill && s.seam.classification === "private-piercing" && /^private\._\* breach/.test(s.restPillLabel || ""));
    assert.equal(privBreachPills.length, 1, `expected 3 crowded private._* breach pills to consolidate into 1, got ${privBreachPills.length}`);
    assert.equal(privBreachPills[0].restPillLabel, "private._* breach ×3");

    // Code-first landmark priority: python package shows .py files before styles.css / CHANGELOG.md
    const pyCard = res.layout.cards.find((c) => c.pkg.id === "python");
    assert.ok(pyCard && pyCard.landmarks.length >= 2);
    assert.equal(pyCard.landmarks[0].file.name, "serve.py");
    assert.equal(pyCard.landmarks[1].file.name, "engine.py");

    // Narrow plugin enclosure (68 <= w < 96) still gets landmarks instead of looking empty
    const narrowPlugins = res.layout.cards.filter((c) => c.pkg.ecosystem === "plugin" && c.w >= 68 && c.h >= 92);
    assert.ok(narrowPlugins.length > 0 && narrowPlugins.every((c) => c.landmarks.length >= 1), "narrow plugin enclosures must populate landmarks");

    // Resting seam pills must not collide with each other (< 4px) or with Review Lens pins
    const activeBoxes = res.layout.seams.filter((s) => s.showPill && s.pillBox).map((s) => s.pillBox);
    const overlaps = (a, b, pad) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
    for (let i = 0; i < activeBoxes.length; i++) {
      for (let j = i + 1; j < activeBoxes.length; j++) {
        assert.equal(overlaps(activeBoxes[i], activeBoxes[j], 3.9), false, `resting seam pills ${i} and ${j} collided`);
      }
      for (const pin of res.layout.pins) {
        const pinBox = { x: pin.x - 8, y: pin.y - 8, w: 16, h: 16 };
        assert.equal(overlaps(activeBoxes[i], pinBox, 3.5), false, `resting seam pill ${i} collided with pin #${pin.annIndex}`);
      }
    }

    archRenderer.dispose();
    app.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Layer 5B (Band 3): complexity_terrain spreads uncoupled x=0 wall and scales dense non-annotated glyphs (>400 files)", () => {
  const reg = PlateRegistry.createPlateRegistry();
  DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
  const dossier = makeSyntheticDossier({ withOverlay: false });
  for (let k = 0; k < 420; k++) {
    dossier.files.push({
      i: 500 + k, path: `python/src/mod_${k}.py`, name: `mod_${k}.py`, dir: "python/src",
      packageId: "python", group: "python", zone: "core", role: "authored-source", category: "code",
      family: "python", colorLight: "#0285d5", colorDark: "#5caef3", loc: 20 + (k % 300), physicalLoc: 25 + (k % 300),
      bytes: 800, symbolCount: 4, symbols: [], inCode: 0, outCode: 0, inAll: 0, outAll: 0,
      wsiCode: 0, wsoCode: 0, layerCode: 0, shellCode: "satellite", cycCode: 0, tangleIndex: 0,
      bornTs: 1766600000, modTs: 1766600000, commits: 1, exported: true, isWrapper: false, isMonolith: false,
      schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "",
    });
  }
  const terDef = reg.get("complexity_terrain");
  const layout = terDef.computeLayout(dossier, { showReviewLens: true, includeAllRoles: false }, { w: 920, h: 520, dpr: 1 });
  assert.equal(layout.denseTerrain, true);
  assert.equal(layout.veryDenseTerrain, true);
  const uncoupledXs = layout.pts.filter((pt) => (pt.f.inCode || 0) + (pt.f.outCode || 0) === 0).map((pt) => pt.x);
  const spanX = Math.max(...uncoupledXs) - Math.min(...uncoupledXs);
  assert.ok(spanX > 10.5 && spanX <= 14.5, `expected ~14px (±7px) uncoupled x jitter span, got ${spanX.toFixed(2)}px`);
  assert.ok(uncoupledXs.every((x) => x >= layout.padL + 5 && x <= layout.padL + layout.plotW - 5));
  const synthPt = layout.pts.find((pt) => pt.f.i === 500);
  const expectedBaseR = 3.0 + Math.sqrt(4) * 0.42;
  assert.ok(Math.abs(synthPt.r - expectedBaseR * 0.85) < 0.01, "expected 0.85x radius scaling for dense non-annotated glyphs");
  const baseCtx = createMockCtx();
  terDef.paintBase(baseCtx, layout, AtlasShell.DEFAULT_PALETTES.light);
  assert.equal(baseCtx.getSaveDepth(), 0);
});

test("Layer 5B (Band 4): mnemonic_wall demotes minified 1-line chunk-V3YWWTDH.mjs out of top specimens and preserves schema header spacing", () => {
  const reg = PlateRegistry.createPlateRegistry();
  DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
  const dossier = makeSyntheticDossier({ withOverlay: false });

  // Populate typescript bay with 26 normal authored files (> specimen grid cap) + minified bundles + long-named schema with 2-digit badge
  for (let k = 0; k < 26; k++) {
    dossier.files.push({
      i: 300 + k, path: `typescript/src/module_${k}.js`, name: `module_${k}.js`, dir: "typescript/src",
      packageId: "typescript", group: "typescript", zone: "web", role: "authored-source", category: "code",
      family: "javascript", colorLight: "#b87408", colorDark: "#f0b443", loc: 240 + k * 25, physicalLoc: 260 + k * 25,
      bytes: 7000 + k * 400, symbolCount: 8, symbols: [{ n: `fn_${k}`, k: "function", l: 1, e: 10 }],
      inCode: 1, outCode: 1, inAll: 1, outAll: 1, wsiCode: 1, wsoCode: 1, layerCode: 0, shellCode: "core",
      cycCode: 0, tangleIndex: 0, bornTs: 1766600000, modTs: 1766600000, commits: 3, exported: true,
      isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "",
    });
  }
  dossier.files.push(
    {
      i: 390, path: "typescript/dist/chunk-V3YWWTDH.mjs", name: "chunk-V3YWWTDH.mjs", dir: "typescript/dist",
      packageId: "typescript", group: "typescript", zone: "web", role: "authored-source", category: "code",
      family: "javascript", colorLight: "#b87408", colorDark: "#f0b443", loc: 1, physicalLoc: 1,
      bytes: 185000, symbolCount: 320, symbols: [], inCode: 2, outCode: 1, inAll: 2, outAll: 1,
      wsiCode: 2, wsoCode: 1, layerCode: 0, shellCode: "core", cycCode: 0, tangleIndex: 0,
      bornTs: 1766600000, modTs: 1766600000, commits: 1, exported: false, isWrapper: false, isMonolith: false,
      schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Minified chunk",
    },
    {
      i: 391, path: "typescript/dist/vendor.min.js", name: "vendor.min.js", dir: "typescript/dist",
      packageId: "typescript", group: "typescript", zone: "web", role: "authored-source", category: "code",
      family: "javascript", colorLight: "#b87408", colorDark: "#f0b443", loc: 2, physicalLoc: 2,
      bytes: 92000, symbolCount: 140, symbols: [], inCode: 1, outCode: 0, inAll: 1, outAll: 0,
      wsiCode: 1, wsoCode: 0, layerCode: 0, shellCode: "bedrock", cycCode: 0, tangleIndex: 0,
      bornTs: 1766600000, modTs: 1766600000, commits: 1, exported: false, isWrapper: false, isMonolith: false,
      schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Minified vendor",
    },
    {
      i: 392, path: "typescript/file-rollup-conformance.schema.json", name: "file-rollup-conformance.schema.json", dir: "typescript",
      packageId: "typescript", group: "typescript", zone: "web", role: "config-ci", category: "data",
      family: "json", colorLight: "#cc5121", colorDark: "#ed845f", loc: 3300, physicalLoc: 3300,
      bytes: 95000, symbolCount: 0, symbols: [], inCode: 0, outCode: 0, inAll: 0, outAll: 0,
      wsiCode: 0, wsoCode: 0, layerCode: 0, shellCode: "satellite", cycCode: 0, tangleIndex: 0,
      bornTs: 1766600000, modTs: 1766600000, commits: 2, exported: false, isWrapper: false, isMonolith: false,
      schemaKeys: ["$schema", "title", "properties", "required"], maturity: "alpha-verified", complexityBalance: null, lead: "Schema",
    }
  );
  // Pad annotations so the schema file gets a 2-digit review badge (#29)
  while (dossier.annotations.length < 28) {
    dossier.annotations.push({ id: `pad-${dossier.annotations.length}`, scope: "file", targets: [], packages: [], posture: "structural-note", provenance: "heuristic", title: "Pad", observation: "" });
  }
  dossier.annotations.push({
    id: "ann-schema-29", scope: "file", targets: ["typescript/file-rollup-conformance.schema.json"],
    packages: ["typescript"], lineRange: [1, 10], posture: "structural-note", provenance: "heuristic",
    title: "Large conformance schema", observation: "3.3k LOC schema",
  });

  const wallDef = reg.get("mnemonic_wall");
  const data = { dossier, contentCache: new Map(), vizDocBudget: VizDoc.createSurfaceBudget() };
  const st = { colorAxis: "family", lodMode: "retina", viewZoom: 1, panX: 0, panY: 0, includeHarness: false, includeFixtures: false, showReviewLens: true };
  const layout = wallDef.computeLayout(data, st, { w: 960, h: 520, dpr: 1 });

  const tsCards = layout.cards.filter((c) => c.bayId === "typescript").map((c) => c.file.name);
  assert.equal(tsCards.includes("chunk-V3YWWTDH.mjs"), false, `minified chunk must be demoted out of specimen cards, got: ${tsCards.join(", ")}`);
  assert.equal(tsCards.includes("vendor.min.js"), false, `minified .min.js must be demoted out of specimen cards, got: ${tsCards.join(", ")}`);
  assert.ok(layout.microTiles.some((t) => t.file.name === "chunk-V3YWWTDH.mjs"), "minified chunk remains 100% accounted in micro-tile strip");

  // Verify schema card header leaves >= 8px gap between truncated filename and "3.3k" even with 2-digit badge (29)
  const schemaCard = layout.cards.find((c) => c.file.name === "file-rollup-conformance.schema.json");
  assert.ok(schemaCard && schemaCard.kind === "schema", "expected conformance schema specimen card");
  const ctx = createMockCtx();
  wallDef.paintBase(ctx, layout, AtlasShell.DEFAULT_PALETTES.light);
  assert.equal(ctx.getSaveDepth(), 0);
  const cardTexts = ctx.ops.filter(
    (op) => Array.isArray(op) && op[0] === "fillText" &&
      op[2] >= schemaCard.x && op[2] <= schemaCard.x + schemaCard.w &&
      op[3] >= schemaCard.y && op[3] <= schemaCard.y + 20
  );
  const nameOp = cardTexts.find((op) => String(op[1]).startsWith("file-"));
  const locOp = cardTexts.find((op) => String(op[1]) === "3.3k");
  assert.ok(nameOp, "expected schema filename fillText");
  assert.ok(locOp, `expected schema LOC '3.3k' fillText on ${schemaCard.w.toFixed(0)}px card`);
  const nameRight = nameOp[2] + ctx.measureText(nameOp[1]).width;
  const locLeft = locOp[2] - ctx.measureText(locOp[1]).width;
  assert.ok(locLeft - nameRight >= 8, `expected >= 8px gap between '${nameOp[1]}' and '${locOp[1]}', got ${(locLeft - nameRight).toFixed(1)}px`);
});

test("Layer 5B (Band 6): fallback doc thumbnail preserves real physicalLoc (not 12L), warmEmbedded repaints thumbs, and Authors shows top 4 + +N others", async () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossier({ withOverlay: false });
    // Add a huge unembedded doc (exceeded 10 MiB archive budget, so NOT in fileContentsGzB64)
    const hugePath = "docs/HUGE_LEDGER.md";
    dossier.files.push({
      i: 410, path: hugePath, name: "HUGE_LEDGER.md", dir: "docs", packageId: "docs", group: "docs", zone: "docs",
      role: "doc", category: "doc", family: "markdown", colorLight: "#0070b6", colorDark: "#2c98eb",
      loc: 9400, physicalLoc: 10186, bytes: 418000, symbolCount: 0, symbols: [],
      inCode: 0, outCode: 0, inAll: 5, outAll: 2, wsiCode: 0, wsoCode: 0, layerCode: 0, shellCode: "doc",
      cycCode: 0, tangleIndex: 0, bornTs: 1766600000, modTs: 1766600000, commits: 12,
      exported: false, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: null,
      complexityBalance: null, lead: "Large unembedded ledger.",
    });
    dossier.docsCatalog.push({
      path: hugePath, title: "Huge Ledger", loc: 9400, physicalLoc: 10186, words: 45000, frontmatter: {},
      headings: Array.from({ length: 10 }, (_, idx) => ({ level: idx === 0 ? 1 : 2, text: `Section ${idx + 1}`, line: 1 + idx * 950 })),
      hasGuidelinesFooter: true, inLinks: 5, outLinks: 2, inLinkPaths: [], outLinkPaths: [], staleFindings: [],
    });
    // Add 6 authors to verify top 4 + "+2 others" formatting
    dossier.gitHistory.authors = [
      { name: "Alice Dev", commits: 60, sharePct: 60.0 },
      { name: "Bob Reviewer", commits: 15, sharePct: 15.0 },
      { name: "Carol Maintainer", commits: 10, sharePct: 10.0 },
      { name: "dependabot[bot]", commits: 8, sharePct: 8.0 },
      { name: "Eve Tester", commits: 4, sharePct: 4.0 },
      { name: "CI Bot", commits: 3, sharePct: 3.0 },
    ];

    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    // Wait for background warmEmbedded() to resolve and auto-repaint doc thumbs
    const thumbs = doc.getElementById("docs-contact-strip").querySelectorAll("canvas.doc-thumb-canvas");
    const hugeCv = thumbs.find((cv) => cv.getAttribute("data-doc-path") === hugePath);
    const readmeCv = thumbs.find((cv) => cv.getAttribute("data-doc-path") === "README.md");
    assert.ok(hugeCv && hugeCv._ctx, "expected rendered canvas for unembedded HUGE_LEDGER.md");
    assert.ok(readmeCv && readmeCv._ctx, "expected rendered canvas for embedded README.md");
    for (let waitStep = 0; waitStep < 25 && readmeCv._paintedStamp !== "0:1"; waitStep++) {
      await new Promise((r) => setTimeout(r, 15));
    }

    const hugeTexts = hugeCv._ctx.ops.filter((op) => Array.isArray(op) && op[0] === "fillText").map((op) => String(op[1]));
    assert.ok(
      hugeTexts.some((t) => /10\.2kL/.test(t)),
      `expected fallback doc thumbnail footer to preserve real 10,186L (10.2kL), saw: ${hugeTexts.join(" | ")}`
    );
    assert.equal(
      hugeTexts.some((t) => /\b1[012]L\b/.test(t)),
      false,
      `fallback doc thumbnail must NEVER report 12L stub line count, saw: ${hugeTexts.join(" | ")}`
    );

    // Embedded README.md auto-repainted with real cached text after warmEmbedded()
    assert.equal(readmeCv._paintedStamp, "0:1", "expected warmEmbedded() to repaint visible embedded doc thumb with full text");

    // Authors summary shows top 4 authors + "+2 others" in Band 1 flagship CodeRiver readout
    const readoutHtml = doc.getElementById("overview-river-readout").innerHTML;
    assert.ok(readoutHtml.includes("Alice Dev") && readoutHtml.includes("dependabot[bot]"));
    assert.ok(readoutHtml.includes("+2 others"), `expected '+2 others' in CodeRiver Authors summary, got: ${readoutHtml}`);
    assert.equal(readoutHtml.includes("Eve Tester"), false);

    app.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});


// ── 6. Layer 2 (vz-kyvx): Treemap Plates, Band 1 MetaBrowser Overview & Band 7 Docs/README ──

function makeSyntheticDossierV2({
  withOverlay = true,
  injectXss = false,
  withCollections = true,
  withIgnored = true,
  withReadme = true,
} = {}) {
  const base = makeSyntheticDossier({ withOverlay, injectXss });
  base.schema = "vizz.dossier/2";
  const xss = injectXss ? `<img src=x onerror="alert(1)"><script>boom()</script>` : "";

  const m = (tf, tb, tl, igf = 0, igb = 0, igl = 0) => ({
    tracked: { files: tf, bytes: tb, loc: tl },
    ignored: { files: igf, bytes: igb, loc: igl },
    total: { files: tf + igf, bytes: tb + igb, loc: tl + igl },
  });

  const ignJsF = withIgnored ? 40 : 0;
  const ignJsB = withIgnored ? 240000 : 0;
  const ignArcF = withIgnored ? 5 : 0;
  const ignArcB = withIgnored ? 180000 : 0;
  const ignTotF = ignJsF + ignArcF;
  const ignTotB = ignJsB + ignArcB;

  const trFiles = 10;
  const trBytes = 132300;
  const trLoc = 3958;

  const mkLegend = (measure, scope) => {
    const tot =
      scope === "tracked"
        ? (measure === "bytes" ? trBytes : measure === "files" ? trFiles : trLoc)
        : (measure === "bytes" ? trBytes + ignTotB : measure === "files" ? trFiles + ignTotF : trLoc);
    const items = [
      {
        id: "javascript",
        label: injectXss ? `JavaScript${xss}` : "JavaScript",
        colorLight: "#b87408",
        colorDark: "#f0b443",
        value: measure === "bytes" ? 99000 + (scope === "total" ? ignJsB : 0) : measure === "files" ? 3 + (scope === "total" ? ignJsF : 0) : 2806,
      },
      {
        id: "python",
        label: "Python",
        colorLight: "#0285d5",
        colorDark: "#5caef3",
        value: measure === "bytes" ? 22400 : measure === "files" ? 3 : 750,
      },
      {
        id: "archives",
        label: "Archives",
        colorLight: "#7c54c7",
        colorDark: "#b493f5",
        value: measure === "bytes" ? (scope === "total" ? ignArcB : 0) : measure === "files" ? (scope === "total" ? ignArcF : 0) : 0,
      },
      {
        id: "markdown",
        label: "Markdown",
        colorLight: "#0070b6",
        colorDark: "#2c98eb",
        value: measure === "bytes" ? 3000 : measure === "files" ? 2 : 84,
      },
    ].filter((x) => x.value > 0 && tot > 0 && (x.value / tot) * 100 >= 1.0);
    items.sort((a, b) => b.value - a.value);
    const named = items.map((x) => ({ ...x, pct: Number(((x.value / tot) * 100).toFixed(1)) }));
    const namedSum = named.reduce((a, x) => a + x.value, 0);
    const otherVal = Math.max(0, tot - namedSum);
    return {
      total: tot,
      named,
      other: { value: otherVal, pct: tot > 0 ? Number(((otherVal / tot) * 100).toFixed(1)) : 0 },
    };
  };

  base.population = {
    metrics: {
      tracked: { files: trFiles, bytes: trBytes, loc: trLoc },
      ignored: { files: ignTotF, bytes: ignTotB, loc: 0 },
      total: { files: trFiles + ignTotF, bytes: trBytes + ignTotB, loc: trLoc },
      truncated: false,
      scannedEntries: trFiles + ignTotF,
    },
    breakdown: {
      groups: [
        {
          id: "docs",
          label: "Documentation",
          metrics: m(2, 3000, 84),
          families: [
            {
              id: "markdown",
              label: "Markdown",
              colorLight: "#0070b6",
              colorDark: "#2c98eb",
              metrics: m(2, 3000, 84),
              extensions: [{ ext: ".md", metrics: m(2, 3000, 84) }],
            },
          ],
        },
        {
          id: "code",
          label: "Code",
          metrics: m(7, 125300, 3874, ignJsF, ignJsB, 0),
          families: [
            {
              id: "javascript",
              label: injectXss ? `JavaScript${xss}` : "JavaScript",
              colorLight: "#b87408",
              colorDark: "#f0b443",
              metrics: m(3, 99000, 2806, ignJsF, ignJsB, 0),
              extensions: [
                { ext: ".js", metrics: m(3, 99000, 2806, ignJsF, ignJsB, 0) },
              ],
            },
            {
              id: "python",
              label: "Python",
              colorLight: "#0285d5",
              colorDark: "#5caef3",
              metrics: m(3, 22400, 750),
              extensions: [{ ext: ".py", metrics: m(3, 22400, 750) }],
            },
            {
              id: "rust",
              label: "Rust",
              colorLight: "#00999c",
              colorDark: "#00c6ca",
              metrics: m(1, 3900, 138),
              extensions: [{ ext: ".rs", metrics: m(1, 3900, 138) }],
            },
            {
              id: "shell",
              label: "Shell",
              colorLight: "#6d767e",
              colorDark: "#a4acb7",
              metrics: m(0, 0, 180),
              extensions: [{ ext: ".sh", metrics: m(0, 0, 180) }],
            },
          ],
        },
        ...(withIgnored
          ? [
              {
                id: "archives",
                label: "Archives",
                metrics: m(0, 0, 0, ignArcF, ignArcB, 0),
                families: [
                  {
                    id: "archives",
                    label: "Archives",
                    colorLight: "#7c54c7",
                    colorDark: "#b493f5",
                    metrics: m(0, 0, 0, ignArcF, ignArcB, 0),
                    extensions: [{ ext: ".whl", metrics: m(0, 0, 0, ignArcF, ignArcB, 0) }],
                  },
                ],
              },
            ]
          : []),
      ],
      noExtension: {
        metrics: m(1, 4000, 0),
        filenames: [{ name: "Makefile", metrics: m(1, 4000, 0) }],
        others: null,
      },
      remainingTypes: {
        metrics: m(0, 0, 0),
        extensions: [],
        others: null,
      },
    },
    legend: {
      limit: 9,
      minSharePct: 1.0,
      bytes: { total: mkLegend("bytes", "total"), tracked: mkLegend("bytes", "tracked") },
      files: { total: mkLegend("files", "total"), tracked: mkLegend("files", "tracked") },
      loc: { total: mkLegend("loc", "total"), tracked: mkLegend("loc", "tracked") },
    },
  };

  const ignoredDirNode = {
    name: "node_modules",
    path: "node_modules",
    files: ignTotF,
    bytes: ignTotB,
    loc: 0,
    trackedFiles: 0,
    trackedBytes: 0,
    trackedLoc: 0,
    ignoredFiles: ignTotF,
    ignoredBytes: ignTotB,
    mtime: 1766616000,
    gitignored: true,
    dominantFamily: "javascript",
    colorLight: "#b87408",
    colorDark: "#f0b443",
    children: [],
    topFiles: [
      {
        name: "bundle.js",
        path: "node_modules/bundle.js",
        bytes: ignJsB,
        loc: 0,
        family: "javascript",
        colorLight: "#b87408",
        colorDark: "#f0b443",
        mtime: 1766616000,
        gitignored: true,
        fileIndex: null,
      },
      {
        name: "pkg.whl",
        path: "node_modules/pkg.whl",
        bytes: ignArcB,
        loc: 0,
        family: "archives",
        colorLight: "#7c54c7",
        colorDark: "#b493f5",
        mtime: 1766616000,
        gitignored: true,
        fileIndex: null,
      },
    ],
    rest: null,
  };

  base.dirTree = {
    name: "demo-repo",
    path: "",
    files: trFiles + ignTotF,
    bytes: trBytes + ignTotB,
    loc: trLoc,
    trackedFiles: trFiles,
    trackedBytes: trBytes,
    trackedLoc: trLoc,
    ignoredFiles: ignTotF,
    ignoredBytes: ignTotB,
    mtime: 1766616200,
    gitignored: false,
    dominantFamily: "javascript",
    colorLight: "#b87408",
    colorDark: "#f0b443",
    children: [
      {
        name: "typescript",
        path: "typescript",
        files: 3,
        bytes: 99000,
        loc: 2806,
        trackedFiles: 3,
        trackedBytes: 99000,
        trackedLoc: 2806,
        ignoredFiles: 0,
        ignoredBytes: 0,
        mtime: 1766614400,
        gitignored: false,
        dominantFamily: "javascript",
        colorLight: "#b87408",
        colorDark: "#f0b443",
        children: [],
        topFiles: [
          { name: "viz.js", path: "typescript/src/viz.js", bytes: 42000, loc: 1250, family: "javascript", colorLight: "#b87408", colorDark: "#f0b443", mtime: 1766610800, gitignored: false, fileIndex: 2 },
          { name: "plate_registry.js", path: "typescript/src/plate_registry.js", bytes: 36000, loc: 916, family: "javascript", colorLight: "#b87408", colorDark: "#f0b443", mtime: 1766612000, gitignored: false, fileIndex: 3 },
          { name: "app.js", path: "typescript/src/app.js", bytes: 21000, loc: 640, family: "javascript", colorLight: "#b87408", colorDark: "#f0b443", mtime: 1766614400, gitignored: false, fileIndex: 4 },
        ],
        rest: null,
      },
      {
        name: "python",
        path: "python",
        files: 3,
        bytes: 19900,
        loc: 678,
        trackedFiles: 3,
        trackedBytes: 19900,
        trackedLoc: 678,
        ignoredFiles: 0,
        ignoredBytes: 0,
        mtime: 1766607200,
        gitignored: false,
        dominantFamily: "python",
        colorLight: "#0285d5",
        colorDark: "#5caef3",
        children: [
          {
            name: "core",
            path: "python/core",
            files: 2,
            bytes: 16000,
            loc: 540,
            trackedFiles: 2,
            trackedBytes: 16000,
            trackedLoc: 540,
            ignoredFiles: 0,
            ignoredBytes: 0,
            mtime: 1766607200,
            gitignored: false,
            dominantFamily: "python",
            colorLight: "#0285d5",
            colorDark: "#5caef3",
            children: [],
            topFiles: [
              { name: "serve.py", path: "python/src/core/serve.py", bytes: 12800, loc: 420, family: "python", colorLight: "#0285d5", colorDark: "#5caef3", mtime: 1766607200, gitignored: false, fileIndex: 1 },
              { name: "engine.py", path: "python/src/core/engine.py", bytes: 3200, loc: 120, family: "python", colorLight: "#0285d5", colorDark: "#5caef3", mtime: 1766603600, gitignored: false, fileIndex: 0 },
            ],
            rest: null,
          },
        ],
        topFiles: [
          { name: "sample.rs", path: "python/tests/fixtures/sample.rs", bytes: 3900, loc: 138, family: "rust", colorLight: "#00999c", colorDark: "#00c6ca", mtime: 1766601200, gitignored: false, fileIndex: 9 },
        ],
        rest: null,
      },
      ...(withIgnored ? [ignoredDirNode] : []),
    ],
    topFiles: [
      { name: "README.md", path: "README.md", bytes: 1800, loc: 48, family: "markdown", colorLight: "#0070b6", colorDark: "#2c98eb", mtime: 1766616000, gitignored: false, fileIndex: 6 },
    ],
    rest: { dirs: 2, files: 3, bytes: 11600, loc: 426, trackedFiles: 3, trackedBytes: 11600, trackedLoc: 426 },
  };

  base.recency = {
    nowTs: 1766616240,
    tiers: [
      { id: "live", label: "Live (≤90s)", trackedFiles: 1, trackedBytes: 1200, totalFiles: 1, totalBytes: 1200 },
      { id: "hour", label: "Last hour", trackedFiles: 2, trackedBytes: 22800, totalFiles: 2, totalBytes: 22800 },
      { id: "day", label: "Last 24h", trackedFiles: 3, trackedBytes: 78000, totalFiles: 3 + ignTotF, totalBytes: 78000 + ignTotB },
      { id: "week", label: "Last 7d", trackedFiles: 2, trackedBytes: 16000, totalFiles: 2, totalBytes: 16000 },
      { id: "month", label: "Last 30d", trackedFiles: 1, trackedBytes: 10200, totalFiles: 1, totalBytes: 10200 },
      { id: "older", label: "Older (>30d)", trackedFiles: 1, trackedBytes: 4100, totalFiles: 1, totalBytes: 4100 },
      { id: "undated", label: "Undated", trackedFiles: 0, trackedBytes: 0, totalFiles: 0, totalBytes: 0 },
    ],
    recentFiles: [
      {
        path: "docs/guide.md",
        name: injectXss ? `guide${xss}.md` : "guide.md",
        dir: injectXss ? `docs/${xss}` : "docs",
        mtime: 1766616200,
        ageSec: 40,
        tier: "live",
        bytes: 1200,
        loc: 36,
        family: "markdown",
        colorLight: "#0070b6",
        colorDark: "#2c98eb",
        fileIndex: 7,
      },
      {
        path: "README.md",
        name: "README.md",
        dir: "",
        mtime: 1766616000,
        ageSec: 240,
        tier: "hour",
        bytes: 1800,
        loc: 48,
        family: "markdown",
        colorLight: "#0070b6",
        colorDark: "#2c98eb",
        fileIndex: 6,
      },
    ],
  };

  base.readme = withReadme
    ? {
        path: "README.md",
        name: injectXss ? `README${xss}.md` : "README.md",
        fileIndex: 6,
        wordCount: 120,
        physicalLoc: 58,
        headings: [
          { level: 1, text: injectXss ? `Demo Repo ${xss}` : "Demo Repo", line: 4 },
        ],
      }
    : null;

  base.collections = withCollections
    ? {
        softschema: {
          count: 2,
          contracts: [
            {
              id: injectXss ? `softschema.spec/1${xss}` : "softschema.spec/1",
              count: 2,
              files: ["README.md", "docs/guide.md"],
            },
          ],
        },
        lean: { files: 3, loc: 420, declarations: 19, sorries: 1, axioms: 2 },
        agents: {
          files: 6,
          bytes: 18400,
          dirs: [
            { name: injectXss ? `.claude${xss}` : ".claude", files: 4, bytes: 12000 },
            { name: ".tbd", files: 2, bytes: 6400 },
          ],
        },
      }
    : {};

  return base;
}

test("Layer 2 (Treemap Plates): treemap_compact & treemap_full layout, paintBase, paintOverlay, hitTest, showIgnored, drilling & baseHits >= 2", () => {
  const reg = PlateRegistry.createPlateRegistry();
  DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
  const dossier = makeSyntheticDossierV2({ withIgnored: true });
  const dims = { w: 920, h: 420, dpr: 2 };
  const palettes = [AtlasShell.DEFAULT_PALETTES.light, AtlasShell.DEFAULT_PALETTES.dark];

  for (const plateId of ["treemap_compact", "treemap_full"]) {
    const def = reg.get(plateId);
    const renderer = PlateRegistry.createPlateRenderer(def, { surfaceFactory: createMockSurface });

    // With showIgnored: true, gitignored node_modules appears
    const stWithIgn = { measure: "bytes", showIgnored: true, treemapPath: "" };
    const ctx1 = createMockCtx();
    const res1 = renderer.render(ctx1, dossier, stWithIgn, dims, palettes[0], null);
    assert.equal(ctx1.getSaveDepth(), 0);
    assert.ok(res1.layout.cells.some((c) => c.path === "node_modules" && c.gitignored));

    // Hit test a real cell and test Stage-2 paintOverlay (both hoveredFamilyId and direct treemap-cell hover)
    const leaf = res1.layout.cells.find((c) => !c.isRoot && !c.isDir && !c.isRest && c.w >= 10 && c.h >= 10);
    assert.ok(leaf, `${plateId}: expected a hittable leaf cell`);
    const hit = renderer.hitTest(leaf.x + leaf.w * 0.5, leaf.y + leaf.h * 0.5, stWithIgn);
    assert.ok(hit && hit.type === "treemap-cell");
    assert.equal(hit.path, leaf.path);

    // Stage-2 hover memoization check: baseHits >= 2, baseMisses === 1
    const ctxH1 = createMockCtx();
    renderer.render(ctxH1, dossier, stWithIgn, dims, palettes[0], { hoveredFamilyId: "python" });
    assert.equal(ctxH1.getSaveDepth(), 0);
    const ctxH2 = createMockCtx();
    renderer.render(ctxH2, dossier, stWithIgn, dims, palettes[0], Object.assign({}, hit, { hoveredFamilyId: hit.family }));
    assert.equal(ctxH2.getSaveDepth(), 0);
    const stats = renderer.getStats();
    assert.ok(stats.baseHits >= 2, `${plateId}: expected baseHits >= 2, got ${stats.baseHits}`);
    assert.equal(stats.baseMisses, 1, `${plateId}: expected baseMisses === 1 across hover transitions`);

    // With showIgnored: false, gitignored node_modules is excluded completely
    const stNoIgn = { measure: "bytes", showIgnored: false, treemapPath: "" };
    const resNoIgn = renderer.render(createMockCtx(), dossier, stNoIgn, dims, palettes[1], null);
    assert.equal(resNoIgn.layout.cells.some((c) => c.gitignored), false);
    assert.equal(resNoIgn.layout.totalValue, dossier.population.metrics.tracked.bytes);

    // Folder drilling via treemapPath resolves into python/core cleanly
    const stDrill = { measure: "loc", showIgnored: false, treemapPath: "python/core" };
    const ctxDrill = createMockCtx();
    const resDrill = renderer.render(ctxDrill, dossier, stDrill, dims, palettes[0], null);
    assert.equal(ctxDrill.getSaveDepth(), 0);
    assert.equal(resDrill.layout.resolvedPath, "python/core");
    assert.ok(resDrill.layout.cells.some((c) => c.path === "python/src/core/serve.py"));

    renderer.dispose();
  }
});

test("Layer 2 (Band 1): MetaBrowser population table, measure & ignored toggles, Details drilldown, and lens switcher", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossierV2({ withIgnored: true });
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    // Default state: Bytes measure, showIgnored=true, Summary lens, Details collapsed
    assert.equal(app.state.measure, "bytes");
    assert.equal(app.state.showIgnored, true);
    assert.equal(app.state.band1Lens, "summary");
    assert.equal(app.state.detailsOpen, false);

    // 7-band top-rail navigation includes Docs & README
    const deckHtml = doc.getElementById("dossier-deck").innerHTML;
    assert.ok(deckHtml.includes('href="#band-docs"'));
    assert.ok(deckHtml.includes("Docs &amp; README"));

    // 3-row Population Totals Table (Tracked, Ignored, Total) + Ignored badge + Docked Legend
    const totalsHtml = doc.getElementById("pop-totals-host").innerHTML;
    assert.ok(totalsHtml.includes("pop-totals-table"));
    assert.ok(totalsHtml.includes(">Tracked<"));
    assert.ok(totalsHtml.includes(">Ignored<"));
    assert.ok(totalsHtml.includes(">Total<"));
    assert.ok(doc.getElementById("band-overview").innerHTML.includes("pop-ignored-badge"));
    const legHtml = doc.getElementById("pop-legend-rail").innerHTML;
    assert.ok(legHtml.includes("ft-legend-item"));
    assert.ok(legHtml.includes("JavaScript"));
    assert.ok(legHtml.includes("File Types (BYTES)"));

    // Switch measures: Bytes -> Files -> LOC
    app.setMeasure("files");
    assert.equal(app.state.measure, "files");
    assert.ok(doc.getElementById("pop-totals-host").innerHTML.includes("55 files"));
    assert.ok(doc.getElementById("pop-legend-rail").innerHTML.includes("File Types (FILES)"));

    app.setMeasure("loc");
    assert.equal(app.state.measure, "loc");
    assert.ok(doc.getElementById("pop-totals-host").innerHTML.includes("3,958 LOC"));
    assert.ok(doc.getElementById("pop-legend-rail").innerHTML.includes("File Types (LOC)"));

    app.setMeasure("bytes");

    // Toggle Show ignored off -> Ignored and Total rows vanish, leaving single truthful Tracked row
    app.setShowIgnored(false);
    const trackedOnlyHtml = doc.getElementById("pop-totals-host").innerHTML;
    assert.ok(trackedOnlyHtml.includes(">Tracked<"));
    assert.equal(trackedOnlyHtml.includes(">Ignored<"), false);
    assert.equal(trackedOnlyHtml.includes(">Total<"), false);
    app.setShowIgnored(true);
    assert.ok(doc.getElementById("pop-totals-host").innerHTML.includes(">Total<"));

    // Details starts collapsed; clicking #ft-details-toggle expands 6-group table + family extension drilldown
    assert.equal(doc.getElementById("pop-details-host").innerHTML.includes("ft-table"), false);
    const bandOverview = doc.getElementById("band-overview");
    const fakeToggle = doc.createElement("button");
    fakeToggle.closest = (sel) => (sel === "#ft-details-toggle" ? fakeToggle : null);
    bandOverview.dispatchEvent({ type: "click", target: fakeToggle });
    assert.equal(app.state.detailsOpen, true);
    const detHtml = doc.getElementById("pop-details-host").innerHTML;
    assert.ok(detHtml.includes("ft-table"));
    assert.ok(detHtml.includes("Documentation"));
    assert.ok(detHtml.includes("Code"));
    assert.ok(detHtml.includes("No extension"));

    // Expand Python family row -> exact .py extension child row renders
    const fakeFamBtn = doc.createElement("button");
    fakeFamBtn.setAttribute("data-ft-family-toggle", "python");
    fakeFamBtn.closest = (sel) => (sel === "[data-ft-family-toggle]" ? fakeFamBtn : null);
    bandOverview.dispatchEvent({ type: "click", target: fakeFamBtn });
    assert.ok(app.state.expandedFamilies.has("python"));
    assert.ok(doc.getElementById("pop-details-host").innerHTML.includes("ft-ext-row"));
    assert.ok(doc.getElementById("pop-details-host").innerHTML.includes(".py"));

    // Explicit Band 1 panels: Full Treemap (with folder drilling + ↑ Parent) & File Age & Recent
    assert.equal(doc.getElementById("view-body-treemap_full").hidden, true);
    app.setBand1Lens("treemap");
    assert.equal(app.state.band1Lens, "treemap");
    assert.equal(doc.getElementById("view-body-treemap_full").hidden, false);
    app.setTreemapPath("python/core");
    assert.equal(app.state.treemapPath, "python/core");
    const crumbHtml = doc.getElementById("treemap-crumb-bar").innerHTML;
    assert.ok(crumbHtml.includes("python"));
    assert.ok(crumbHtml.includes("core"));
    const fakeParentBtn = doc.createElement("button");
    fakeParentBtn.closest = (sel) => (sel === "#treemap-parent-btn" ? fakeParentBtn : null);
    bandOverview.dispatchEvent({ type: "click", target: fakeParentBtn });
    assert.equal(app.state.treemapPath, "python");

    assert.equal(doc.getElementById("view-body-recency_age").hidden, true);
    app.setBand1Lens("age");
    assert.equal(app.state.band1Lens, "age");
    assert.equal(doc.getElementById("view-body-recency_age").hidden, false);
    const ageHtml = doc.getElementById("pop-age-panel").innerHTML;
    assert.ok(ageHtml.includes("age-bar-row"));
    assert.ok(ageHtml.includes('data-age-tier="live"'));
    assert.ok(ageHtml.includes("recent-files-list"));
    assert.ok(ageHtml.includes("guide.md"));

    app.dispose();

    // When ignored.files === 0, .pop-ignored-toggle is omitted cleanly
    const { doc: docNoIgn, win: winNoIgn } = createFakeDom();
    globalThis.document = docNoIgn;
    globalThis.window = winNoIgn;
    const dNoIgn = makeSyntheticDossierV2({ withIgnored: false });
    const appNoIgn = DossierApp.mount(dNoIgn, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    assert.equal(docNoIgn.getElementById("band-overview").innerHTML.includes("pop-ignored-toggle"), false);
    assert.equal(docNoIgn.getElementById("pop-totals-host").innerHTML.includes(">Ignored<"), false);
    appNoIgn.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Layer 2 (Linked DistributionHover): hovering family applies .is-family-active synchronously across .pop-seg and .ft-legend-item", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossierV2({ withIgnored: true });
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    const popSec = doc.getElementById("pop-section");
    const totalsEls = doc._familyElsByHost.get("pop-totals-host") || [];
    const legendEls = doc._familyElsByHost.get("pop-legend-rail") || [];
    assert.ok(totalsEls.some((el) => el.getAttribute("data-family") === "python"));
    assert.ok(legendEls.some((el) => el.getAttribute("data-family") === "python"));

    // Dispatch mouseover on legend item for "python"
    const pyLegendTrig = legendEls.find((el) => el.getAttribute("data-family") === "python");
    pyLegendTrig.closest = (sel) => (sel.includes("ft-legend-item") ? pyLegendTrig : null);
    popSec.dispatchEvent({ type: "mouseover", target: pyLegendTrig, clientX: 600, clientY: 220 });

    assert.equal(app.state.hoveredFamilyId, "python");
    for (const el of [...totalsEls, ...legendEls]) {
      const isPy = el.getAttribute("data-family") === "python";
      assert.equal(
        el.classList.contains("is-family-active"),
        isPy,
        `expected is-family-active=${isPy} for ${el.className} data-family=${el.getAttribute("data-family")}`
      );
    }

    // Hovering a second family ("javascript") shifts highlights cleanly & keeps treemap_compact base memoized
    app.setHoveredFamily("javascript");
    assert.equal(app.state.hoveredFamilyId, "javascript");
    assert.ok(totalsEls.filter((el) => el.getAttribute("data-family") === "javascript").every((el) => el.classList.contains("is-family-active")));
    assert.ok(totalsEls.filter((el) => el.getAttribute("data-family") === "python").every((el) => !el.classList.contains("is-family-active")));

    const stats = app.getPlateStats();
    assert.ok(stats.treemap_compact && stats.treemap_compact.baseHits >= 2, `expected treemap_compact baseHits >= 2, got ${stats.treemap_compact && stats.treemap_compact.baseHits}`);

    // Neutral "other" answers no linked hover
    app.setHoveredFamily("other");
    assert.equal(app.state.hoveredFamilyId, null);
    assert.ok([...totalsEls, ...legendEls].every((el) => !el.classList.contains("is-family-active")));

    app.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Layer 2 (Band 7): #band-docs renders collapsible KPress README + TOC + Docs Contact Strip + Conditional Collections", async () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    // 1. Populated readme + collections
    const dossier = makeSyntheticDossierV2({ withCollections: true, withReadme: true });
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    await new Promise((r) => setTimeout(r, 30));

    const docsBand = doc.getElementById("band-docs");
    const docsHtml = docsBand.innerHTML;
    assert.ok(docsHtml.includes("readme-panel"));
    assert.ok(docsHtml.includes("readme-toc-rail"));
    assert.ok(docsHtml.includes('data-readme-target="readme-h-4"'));
    assert.ok(docsHtml.includes("docs-contact-strip"));
    assert.ok(docsHtml.includes("domain-collections"));
    assert.ok(docsHtml.includes("domain-card is-softschema"));
    assert.ok(docsHtml.includes("softschema.spec/1"));
    assert.ok(docsHtml.includes("domain-card is-lean"));
    assert.ok(docsHtml.includes("420"));
    assert.ok(docsHtml.includes("Agent &amp; Workflow Tooling"));
    assert.ok(docsHtml.includes(".claude/"));

    // README body rendered asynchronously with deterministic heading ID matching TOC
    const readmeBodyHtml = doc.getElementById("readme-body").innerHTML;
    assert.ok(readmeBodyHtml.includes('id="readme-h-4"'), `expected id="readme-h-4" in readme body, got: ${readmeBodyHtml}`);
    assert.ok(readmeBodyHtml.includes("Demo Repo"));
    assert.equal(readmeBodyHtml.includes("md-ln-tag"), false, "Band 7 KPress README should omit IDE line tags");

    // Toggle README collapse/expand cleanly
    assert.equal(app.state.readmeExpanded, true);
    const fakeReadmeToggle = doc.createElement("button");
    fakeReadmeToggle.closest = (sel) => (sel === "#readme-toggle-btn" ? fakeReadmeToggle : null);
    docsBand.dispatchEvent({ type: "click", target: fakeReadmeToggle });
    assert.equal(app.state.readmeExpanded, false);
    assert.equal(doc.getElementById("readme-panel").classList.contains("is-collapsed"), true);
    assert.equal(doc.getElementById("readme-layout").hidden, true);
    app.dispose();

    // 2. Empty collections & no readme: both panels omitted cleanly
    const { doc: docEmpty, win: winEmpty } = createFakeDom();
    globalThis.document = docEmpty;
    globalThis.window = winEmpty;
    const dEmpty = makeSyntheticDossierV2({ withCollections: false, withReadme: false });
    const appEmpty = DossierApp.mount(dEmpty, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    const emptyHtml = docEmpty.getElementById("band-docs").innerHTML;
    assert.equal(emptyHtml.includes("readme-panel"), false);
    assert.equal(emptyHtml.includes("domain-collections"), false);
    assert.ok(emptyHtml.includes("docs-contact-strip"));
    appEmpty.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Layer 2 (XSS Safety): strictly escapes hostile payloads in readme headings, recentFiles, population, and collections", async () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossierV2({ injectXss: true, withCollections: true, withReadme: true });
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    app.setDetailsOpen(true);
    app.setBand1Lens("age");
    await new Promise((r) => setTimeout(r, 30));

    for (const id of [
      "band-overview", "pop-totals-host", "pop-details-host", "pop-legend-rail",
      "pop-age-panel", "band-docs", "readme-body",
    ]) {
      const html = doc.getElementById(id).innerHTML;
      assert.equal(html.includes("<script>"), false, `XSS <script> leaked in #${id}`);
      assert.equal(html.includes("<img src=x"), false, `XSS <img> leaked in #${id}`);
    }
    assert.ok(doc.getElementById("band-docs").innerHTML.includes("&lt;script&gt;boom()&lt;/script&gt;"));
    assert.ok(doc.getElementById("pop-age-panel").innerHTML.includes("&lt;script&gt;boom()&lt;/script&gt;"));
    app.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

// ── 7. Layer 3 (vz-x94w): 9 Alternate Lenses, Global Deck, Band 6 Activity & Upgraded Reader ──

function makeSyntheticDossierV3({
  withOverlay = true,
  injectXss = false,
  withGithubPulls = true,
  withLargeFiles = false,
} = {}) {
  const base = makeSyntheticDossierV2({ withOverlay, injectXss });
  const xss = injectXss ? `<img src=x onerror="alert(1)"><script>boom()</script>` : "";
  const nowTs = 1766616240;

  base.gitHistory.river.prKindSeries = [
    { id: "feat", label: "Feature", name: "Feature", colorLight: "#0285d5", colorDark: "#5caef3", values: [4, 7, 5, 3] },
    { id: "fix", label: "Bug Fix", name: "Bug Fix", colorLight: "#cc5121", colorDark: "#ed845f", values: [2, 3, 4, 2] },
    { id: "docs", label: "Docs", name: "Docs", colorLight: "#0070b6", colorDark: "#2c98eb", values: [1, 2, 1, 2] },
  ];
  base.depthProfile = {
    labels: ["L0", "L1", "L2"],
    totalFiles: [6, 3, 1],
    totalLoc: [2638, 1110, 210],
    series: [
      { id: "javascript", label: "JavaScript", name: "JavaScript", colorLight: "#b87408", colorDark: "#f0b443", values: [2166, 640, 0] },
      { id: "python", label: "Python", name: "Python", colorLight: "#0285d5", colorDark: "#5caef3", values: [120, 420, 210] },
      { id: "markdown", label: "Markdown", name: "Markdown", colorLight: "#0070b6", colorDark: "#2c98eb", values: [84, 0, 0] },
    ],
  };
  base.shockwaves = [
    { idx: 1, shortId: "7a8b9c0", ts: nowTs - 7200, files: 24, insertions: 620, deletions: 180, subject: "refactor: unify canvas renderer pipeline" },
  ];

  // 15 recent commits (to test initial 12 cap + Show all 15 + collapsible inline diffs)
  base.recentCommits = Array.from({ length: 15 }, (_, idx) => ({
    id: `${String(idx + 1).padStart(7, "0")}abcdef1234567890`,
    shortId: `c${String(idx + 1).padStart(6, "0")}`,
    subject: idx === 0
      ? `feat(dossier): wire Layer 3 lenses ${xss}`.trim()
      : idx === 1
        ? "fix(reader): page large source files safely"
        : `chore(ci): routine bump #${idx + 1}`,
    prefix: idx === 0 ? "feat" : idx === 1 ? "fix" : "chore",
    kind: idx === 0 ? "feat" : idx === 1 ? "fix" : "chore",
    author: idx % 2 === 0 ? "Alice Dev" : "Bob Reviewer",
    ts: nowTs - (idx + 1) * 900,
    refs: idx === 0
      ? [
          { name: injectXss ? `main${xss}` : "main", kind: "head" },
          { name: "origin/main", kind: "remote" },
          { name: "v0.2.0", kind: "tag" },
        ]
      : idx === 1
        ? [{ name: "feat/layer-3", kind: "branch" }]
        : [],
    filesChanged: 3,
    added: 1,
    modified: 1,
    deleted: 1,
    insertions: 84 + idx,
    deletions: 19 + idx,
    topFiles: [
      { path: "python/src/core/engine.py", status: "A", add: 50, del: 0 },
      { path: "python/src/core/serve.py", status: "M", add: 34 + idx, del: 10 },
      { path: "docs/guide.md", status: "D", add: 0, del: 9 + idx },
    ],
  }));

  base.githubPulls = withGithubPulls
    ? {
        available: true,
        pulls: [
          {
            number: 41,
            title: injectXss ? `Layer 1 extraction ${xss}` : "Layer 1: extract recentCommits & depthProfile",
            author: "alice",
            state: "OPEN",
            isDraft: false,
            additions: 420,
            deletions: 38,
            changedFiles: 4,
            headRefName: "stack/layer-1",
            baseRefName: "main",
            url: "https://github.com/org/demo-repo/pull/41",
            verdict: "ready",
            tone: "success",
            label: "Ready to merge",
            stackGroup: "stack-41",
            stackIndex: 1,
          },
          {
            number: 42,
            title: "Layer 2: add Band 1 & Band 7 overview panels",
            author: "alice",
            state: "OPEN",
            isDraft: false,
            additions: 610,
            deletions: 52,
            changedFiles: 5,
            headRefName: "stack/layer-2",
            baseRefName: "stack/layer-1",
            url: "https://github.com/org/demo-repo/pull/42",
            verdict: "checks_pending",
            tone: "attention",
            label: "Checks pending",
            stackGroup: "stack-41",
            stackIndex: 2,
          },
          {
            number: 49,
            title: "WIP: experimental WebGPU tile experiment",
            author: "bob",
            state: "OPEN",
            isDraft: true,
            additions: 95,
            deletions: 12,
            changedFiles: 2,
            headRefName: "wip/webgpu",
            baseRefName: "main",
            url: "javascript:alert(1)",
            verdict: "draft",
            tone: "muted",
            label: "Draft",
            stackGroup: null,
            stackIndex: null,
          },
          {
            number: 51,
            title: "Hotfix: failing CI lint check",
            author: "carol",
            state: "OPEN",
            isDraft: false,
            additions: 14,
            deletions: 6,
            changedFiles: 1,
            headRefName: "fix/lint",
            baseRefName: "main",
            url: "https://github.com/org/demo-repo/pull/51",
            verdict: "checks_failing",
            tone: "danger",
            label: "Checks failing",
            stackGroup: null,
            stackIndex: null,
          },
        ],
        stacks: [
          { id: "stack-41", baseRef: injectXss ? `main${xss}` : "main", pulls: [41, 42], count: 2 },
        ],
      }
    : { available: false, pulls: [], stacks: [] };

  if (withLargeFiles) {
    const rawMap = JSON.parse(zlib.gunzipSync(Buffer.from(base.fileContentsGzB64, "base64")).toString("utf-8"));
    rawMap["python/src/core/big_module.py"] = Array.from({ length: 1200 }, (_, i) => `VAL_${i + 1} = ${i + 1}`).join("\n");
    rawMap["docs/BIG_SPEC.md"] = Array.from({ length: 24 }, (_, s) => `## Section ${s + 1}\n\n` + Array.from({ length: 10 }, (__, p) => `Paragraph ${s + 1}.${p + 1} with architectural notes.`).join("\n")).join("\n\n");
    base.files.push(
      {
        i: 50, path: "python/src/core/big_module.py", name: "big_module.py", dir: "python/src/core",
        packageId: "python", group: "python", zone: "core", role: "authored-source", category: "code",
        family: "python", colorLight: "#0285d5", colorDark: "#5caef3", loc: 1200, physicalLoc: 1200,
        bytes: 34000, symbolCount: 2, symbols: [{ n: "fn_1", k: "function", l: 1, e: 2 }, { n: "fn_500", k: "function", l: 999, e: 1000 }],
        inCode: 0, outCode: 0, inAll: 0, outAll: 0, wsiCode: 0, wsoCode: 0, layerCode: 0, shellCode: "satellite",
        cycCode: 0, tangleIndex: 0, bornTs: nowTs - 10000, modTs: nowTs - 500, commits: 4, exported: true,
        isWrapper: false, isMonolith: true, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Large 1200-line Python module.",
      },
      {
        i: 51, path: "docs/BIG_SPEC.md", name: "BIG_SPEC.md", dir: "docs",
        packageId: "docs", group: "docs", zone: "docs", role: "doc", category: "doc",
        family: "markdown", colorLight: "#0070b6", colorDark: "#2c98eb", loc: 260, physicalLoc: 290,
        bytes: 12000, symbolCount: 0, symbols: [], inCode: 0, outCode: 0, inAll: 0, outAll: 0,
        wsiCode: 0, wsoCode: 0, layerCode: 0, shellCode: "doc", cycCode: 0, tangleIndex: 0,
        bornTs: nowTs - 10000, modTs: nowTs - 500, commits: 2, exported: false, isWrapper: false,
        isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Long specification.",
      }
    );
    base.docsCatalog.push({
      path: "docs/BIG_SPEC.md", title: "Big Spec", loc: 260, physicalLoc: 290, words: 1200,
      frontmatter: {}, headings: [{ level: 2, text: "Section 1", line: 1 }],
      hasGuidelinesFooter: false, inLinks: 0, outLinks: 0, inLinkPaths: [], outLinkPaths: [], staleFindings: [],
    });
    base.fileContentsGzB64 = zlib.gzipSync(Buffer.from(JSON.stringify(rawMap), "utf-8")).toString("base64");
  }

  return base;
}

test("Layer 3 (9 New Plates): all 9 alternate PlateRegistry lenses render cleanly with baseHits >= 2 and getSaveDepth() === 0", () => {
  const reg = PlateRegistry.createPlateRegistry();
  DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
  const dossier = makeSyntheticDossierV3({ withOverlay: true });
  const dims = { w: 960, h: 520, dpr: 2 };
  const palettes = [AtlasShell.DEFAULT_PALETTES.light, AtlasShell.DEFAULT_PALETTES.dark];

  const cases = [
    { id: "coupling_matrix", state: { selectedPackageId: "python", colorAxis: "filetype" }, hover1: { type: "package", pkg: dossier.packages[0] }, hover2: { type: "matrix-cell", fromPkg: dossier.packages[0], toPkg: dossier.packages[1], count: 1, privateCount: 0, topFiles: [] } },
    { id: "pcb_backplane", state: { selectedPackageId: "python", colorAxis: "subsystem" }, hover1: { type: "package", pkg: dossier.packages[0] }, hover2: { type: "seam", seam: dossier.seams[1] } },
    { id: "geological_tectonics", state: { showReviewLens: true, includeAllRoles: false, colorAxis: "filetype" }, hover1: { type: "file", file: dossier.files[1] }, hover2: { type: "annotation", annotation: dossier.annotations[0], id: dossier.annotations[0].id } },
    { id: "subsystem_xray_multiples", state: { selectedPackageId: "", colorAxis: "role" }, hover1: { type: "package", pkg: dossier.packages[0] }, hover2: { type: "file", file: dossier.files[2] } },
    { id: "karyotype_genome", state: { colorAxis: "filetype", includeHarness: false, includeFixtures: false }, hover1: { type: "file", file: dossier.files[0] }, hover2: { type: "symbol", file: dossier.files[0], symbol: dossier.files[0].symbols[0], line: 3 } },
    { id: "itol_radial_tree", state: { colorAxis: "coupling", includeHarness: false, includeFixtures: false }, hover1: { type: "file", file: dossier.files[1] }, hover2: { type: "file", file: dossier.files[2] } },
    { id: "watershed_basin", state: { layers: { "static-import": true, "cjs-facade": true, "browser-global": true, "build-seam": true, "doc-link": false }, colorAxis: "age", showReviewLens: true }, hover1: { type: "file", file: dossier.files[0] }, hover2: { type: "file", file: dossier.files[1] } },
    { id: "radial_hive_plot", state: { layers: { "static-import": true, "cjs-facade": true, "browser-global": true, "build-seam": true, "doc-link": true }, colorAxis: "status", showReviewLens: true }, hover1: { type: "file", file: dossier.files[1] }, hover2: { type: "file", file: dossier.files[4] } },
    { id: "subsystem_mini_rivers", state: { riverMetric: "cumulative", timePlayheadT: 0.5, colorAxis: "subsystem" }, hover1: { type: "river-subsystem", id: "python", label: "python", value: 480, sliceIdx: 1, sliceLabel: "H2", sliceRatio: 0.33 }, hover2: { type: "river-subsystem", id: "typescript", label: "typescript", value: 2100, sliceIdx: 2, sliceLabel: "H3", sliceRatio: 0.66 } },
  ];

  for (const tc of cases) {
    const def = reg.get(tc.id);
    assert.ok(def, `missing plate ${tc.id}`);
    const renderer = PlateRegistry.createPlateRenderer(def, { surfaceFactory: createMockSurface });

    // First render (base miss) + 2 hover renders (Stage-2 memoized base hits >= 2)
    const ctx0 = createMockCtx();
    const res0 = renderer.render(ctx0, dossier, tc.state, dims, palettes[0], null);
    assert.ok(res0 && res0.layout, `${tc.id}: expected layout`);
    assert.equal(ctx0.getSaveDepth(), 0, `${tc.id}: unbalanced save/restore on base`);

    const ctx1 = createMockCtx();
    renderer.render(ctx1, dossier, tc.state, dims, palettes[0], tc.hover1);
    assert.equal(ctx1.getSaveDepth(), 0, `${tc.id}: unbalanced save/restore on hover1`);

    const ctx2 = createMockCtx();
    renderer.render(ctx2, dossier, tc.state, dims, palettes[0], tc.hover2);
    assert.equal(ctx2.getSaveDepth(), 0, `${tc.id}: unbalanced save/restore on hover2`);

    const stats = renderer.getStats();
    assert.ok(stats.baseHits >= 2, `${tc.id}: expected baseHits >= 2, got ${stats.baseHits}`);
    assert.equal(stats.baseMisses, 1, `${tc.id}: expected baseMisses === 1 across hover transitions`);

    // Also verify Dark theme + timeCutoffTs renders cleanly with balanced save/restore
    const ctxDark = createMockCtx();
    renderer.render(ctxDark, dossier, Object.assign({}, tc.state, { timeCutoffTs: 1766605000 }), dims, palettes[1], tc.hover1);
    assert.equal(ctxDark.getSaveDepth(), 0, `${tc.id}: unbalanced save/restore in dark mode`);

    renderer.dispose();
  }
});

test("Layer 3 (Global Deck, Lens Switching, Terrain Y-Axis, Time Playhead & Full-Screen Focus Modal)", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossierV3({ withOverlay: true });
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    // Global Control Deck mounted cleanly
    const deckHtml = doc.getElementById("dossier-deck").innerHTML;
    assert.ok(deckHtml.includes("global-deck-bar"));
    assert.ok(deckHtml.includes('id="global-color-axis"'));
    assert.ok(deckHtml.includes("playhead-wrap"));
    assert.ok(deckHtml.includes('id="playhead-readout"'));

    // Lazy instantiation check: unused alternate lenses are NOT created upfront
    const initialStats = app.getPlateStats();
    assert.ok(initialStats.arch_blueprint && initialStats.complexity_terrain && initialStats.mnemonic_wall && initialStats.bowtie_loom);
    assert.equal(initialStats.coupling_matrix, undefined, "unused lens coupling_matrix must not instantiate upfront");
    assert.equal(initialStats.karyotype_genome, undefined, "unused lens karyotype_genome must not instantiate upfront");
    assert.equal(initialStats.subsystem_mini_rivers, undefined, "unused lens subsystem_mini_rivers must not instantiate upfront");

    // Per-band lens switching across Bands 2–6 lazily instantiates each switched lens
    app.setBandLens("band2", "coupling_matrix");
    assert.equal(app.state.band2Lens, "coupling_matrix");
    assert.ok(app.getPlateStats().coupling_matrix);
    app.setBandLens("band2", "pcb_backplane");
    assert.equal(app.state.band2Lens, "pcb_backplane");
    assert.ok(app.getPlateStats().pcb_backplane);

    // Band 3 terrainYAxis switch + independent panel opening for tectonics & multiples
    assert.equal(app.state.terrainYAxis, "coupling");
    app.setTerrainYAxis("churn");
    assert.equal(app.state.terrainYAxis, "churn");
    app.setTerrainYAxis("depth");
    assert.equal(app.state.terrainYAxis, "depth");
    app.setBandLens("band3", "geological_tectonics");
    assert.equal(app.state.band3Lens, "geological_tectonics");
    assert.ok(app.getPlateStats().geological_tectonics);
    app.setBandLens("band3", "subsystem_xray_multiples");
    assert.ok(app.getPlateStats().subsystem_xray_multiples);

    app.setBandLens("band4", "karyotype_genome");
    assert.equal(app.state.band4Lens, "karyotype_genome");
    assert.ok(app.getPlateStats().karyotype_genome);
    app.setBandLens("band4", "itol_radial_tree");
    assert.ok(app.getPlateStats().itol_radial_tree);

    app.setBandLens("band5", "watershed_basin");
    assert.equal(app.state.band5Lens, "watershed_basin");
    assert.ok(app.getPlateStats().watershed_basin);
    app.setBandLens("band5", "radial_hive_plot");
    assert.ok(app.getPlateStats().radial_hive_plot);

    app.setBandLens("band6", "subsystem_mini_rivers");
    assert.equal(app.state.band6Lens, "subsystem_mini_rivers");
    assert.ok(app.getPlateStats().subsystem_mini_rivers);

    // Global Color Axis sync across all 6 axes
    for (const axis of ["role", "subsystem", "coupling", "age", "status", "filetype"]) {
      app.setColorAxis(axis);
      assert.equal(app.state.colorAxis, axis);
      assert.equal(doc.getElementById("global-color-axis").value, axis);
    }

    // Global Time Playhead updates timeCutoffTs and readout label cleanly
    assert.equal(app.state.timeCutoffTs, null);
    app.setTimePlayhead(0.35);
    assert.ok(Number.isFinite(app.state.timeCutoffTs) && app.state.timeCutoffTs > 0);
    assert.equal(doc.getElementById("playhead-readout").textContent, "H2");
    assert.equal(doc.getElementById("playhead-reset-btn").hidden, false);
    app.setTimePlayhead(1.0);
    assert.equal(app.state.timeCutoffTs, null);
    assert.equal(doc.getElementById("playhead-readout").textContent, "HEAD");
    assert.equal(doc.getElementById("playhead-reset-btn").hidden, true);

    // Full-Screen Plate Focus Modal open, close, and Escape-key close
    const modalEl = doc.getElementById("plate-modal");
    app.openPlateModal("band2");
    assert.equal(modalEl.classList.contains("is-open"), true);
    assert.equal(modalEl.getAttribute("aria-hidden"), "false");
    assert.ok(modalEl.innerHTML.includes("canvas-plate-modal"));
    assert.ok(modalEl.innerHTML.includes("modal-zoom-group"));
    app.closePlateModal();
    assert.equal(modalEl.classList.contains("is-open"), false);
    assert.equal(modalEl.getAttribute("aria-hidden"), "true");

    // Modal Escape key closes modal cleanly
    app.openPlateModal("band4");
    assert.equal(modalEl.classList.contains("is-open"), true);
    const keyHandlers = doc._docListeners.get("keydown") || [];
    keyHandlers.forEach((fn) => fn({ key: "Escape", target: doc.documentElement, preventDefault() {} }));
    assert.equal(modalEl.classList.contains("is-open"), false);

    app.dispose();
    assert.equal(doc._countGlobalListeners(), 0, "expected zero leaked global listeners after Layer 3 interactions");
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Layer 3 (Band 1 CodeRiver & Band 6 Evolution): CodeRiver axes, Band 6 Recent Commits collapsible diffs, Open PRs & Native Stacks, offline hint & XSS escaping", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossierV3({ withGithubPulls: true, injectXss: true });
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    const band1 = doc.getElementById("band-overview");
    const b1Html = band1.innerHTML;
    const band6 = doc.getElementById("band-evolution");
    const b6Html = band6.innerHTML;
    // Band 6 has no duplicate CodeRiver canvas; flagship CodeRiver lives in Band 1
    assert.equal(b6Html.includes('id="canvas-code_river"'), false);
    assert.equal(b6Html.includes('id="view-panel-code_river"'), false);
    assert.ok(b6Html.includes('id="view-panel-commits_pulls"'));
    assert.ok(b6Html.includes('id="view-panel-subsystem_mini_rivers"'));
    assert.ok(b6Html.includes('id="view-panel-chronicle_strata"'));
    // CodeRiver metric axes rendered and switchable in Band 1
    for (const axis of ["cumulative", "delta", "prkinds", "depth"]) {
      assert.ok(b1Html.includes(`data-river-metric="${axis}"`), `missing CodeRiver axis ${axis} in Band 1`);
      const fakeMetricBtn = doc.createElement("button");
      fakeMetricBtn.setAttribute("data-river-metric", axis);
      fakeMetricBtn.disabled = false;
      fakeMetricBtn.closest = (sel) => (sel === "[data-river-metric]" ? fakeMetricBtn : null);
      band1.dispatchEvent({ type: "click", target: fakeMetricBtn });
      assert.equal(app.state.riverMetric, axis);
    }

    // Recent Commits Swimlane: capped initially at 12 rows with Show all 15 button, ref chips, collapsed diff files
    const commitsList = doc.getElementById("commits-list");
    const initRows = commitsList.innerHTML.match(/class="commit-row"/g) || [];
    assert.equal(initRows.length, 12, `expected 12 initial commit rows, got ${initRows.length}`);
    assert.ok(commitsList.innerHTML.includes("Show all 15 commits"));
    assert.ok(commitsList.innerHTML.includes("ref-chip is-head"));
    assert.ok(commitsList.innerHTML.includes("ref-chip is-remote"));
    assert.ok(commitsList.innerHTML.includes("ref-chip is-tag"));
    assert.ok(commitsList.innerHTML.includes('class="commit-diff-files" hidden'));

    // Clicking diff toggle expands inline .commit-diff-files with A/M/D status letters
    const fakeDiffToggle = doc.createElement("button");
    fakeDiffToggle.setAttribute("data-commit-toggle", "c000001");
    fakeDiffToggle.closest = (sel) => (sel === "[data-commit-toggle]" ? fakeDiffToggle : null);
    band6.dispatchEvent({ type: "click", target: fakeDiffToggle });
    assert.ok(app.state.expandedCommitIds.has("c000001"));
    assert.ok(commitsList.innerHTML.includes('aria-expanded="true"'));
    assert.ok(commitsList.innerHTML.includes("commit-diff-status is-added"));
    assert.ok(commitsList.innerHTML.includes("commit-diff-status is-modified"));
    assert.ok(commitsList.innerHTML.includes("commit-diff-status is-deleted"));

    // Clicking Show all 15 expands all 15 commits
    const fakeShowAll = doc.createElement("button");
    fakeShowAll.closest = (sel) => (sel === "#commits-show-all-btn" ? fakeShowAll : null);
    band6.dispatchEvent({ type: "click", target: fakeShowAll });
    assert.equal((commitsList.innerHTML.match(/class="commit-row"/g) || []).length, 15);

    // Open PRs & Native Stacks: stack-group + readiness-chip tones + javascript: URL neutralized
    const pullsHtml = doc.getElementById("pulls-list").innerHTML;
    assert.ok(pullsHtml.includes("stack-group"));
    assert.ok(pullsHtml.includes("Stack &middot; 2 pulls"));
    assert.ok(pullsHtml.includes("readiness-chip tone-success"));
    assert.ok(pullsHtml.includes("readiness-chip tone-attention"));
    assert.ok(pullsHtml.includes("readiness-chip tone-danger"));
    assert.ok(pullsHtml.includes("readiness-chip tone-muted"));
    assert.equal(pullsHtml.includes("javascript:"), false, "unsafe javascript: PR URL must never render");

    // Strict XSS escaping across commits & PRs
    for (const html of [commitsList.innerHTML, pullsHtml]) {
      assert.equal(html.includes("<script>"), false);
      assert.equal(html.includes("<img src=x"), false);
    }
    assert.ok(commitsList.innerHTML.includes("&lt;script&gt;boom()&lt;/script&gt;"));
    assert.ok(pullsHtml.includes("&lt;script&gt;boom()&lt;/script&gt;"));

    app.dispose();

    // Offline GitHub pulls shows quiet 1-line --github hint
    const { doc: docOff, win: winOff } = createFakeDom();
    globalThis.document = docOff;
    globalThis.window = winOff;
    const dOff = makeSyntheticDossierV3({ withGithubPulls: false });
    const appOff = DossierApp.mount(dOff, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    assert.ok(docOff.getElementById("pulls-list").innerHTML.includes("--github"));
    appOff.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Layer 3 (Upgraded Reader & ⌘K): unified Fit toggle, 8-slider LOD/VRAM drawer, incremental code pager, >200L md-section-cv, and ⌘K commits/PRs", async () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossierV3({ withGithubPulls: true, withLargeFiles: true });

    // ⌘K search index includes commits (shortId/subject/ref) & PRs (#number/title/branch)
    const idx = DossierApp.buildSearchIndex(dossier);
    const commitHit = DossierApp.searchDossier(idx, "c000001", 10);
    assert.equal(commitHit[0].type, "commit");
    assert.equal(commitHit[0].shortId, "c000001");
    const prHit = DossierApp.searchDossier(idx, "#41", 10);
    assert.equal(prHit[0].type, "pull");
    assert.equal(prHit[0].number, 41);

    // >2 MiB source and >8 KiB single-line minified bundles fall back cleanly to chunked WebKit-safe <pre>
    const hugeStr = `${"const line = 12345678901234567890123456789012345678901234567890;\n".repeat(36000)}`;
    assert.ok(hugeStr.length > 2 * 1024 * 1024);
    const hugeHtml = DossierApp.renderSourceHtml(hugeStr, 1, "javascript", { vizDoc: VizDoc });
    assert.ok(hugeHtml.includes("src-large-pre"));
    assert.ok((hugeHtml.match(/class="src-chunk"/g) || []).length >= 32);

    const minifiedStr = `const bundle="${"a".repeat(9000)}";\n`;
    const minifiedHtml = DossierApp.renderSourceHtml(minifiedStr, 1, "javascript", { vizDoc: VizDoc });
    assert.ok(minifiedHtml.includes("src-large-pre"));

    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    // Open 1,200-line file (<= 2,000 eager threshold) -> renders all 1,200 lines immediately with zero pager friction
    await app.openReader("python/src/core/big_module.py", 1);
    const mainEl = doc.getElementById("reader-main");
    assert.equal((mainEl.innerHTML.match(/<tr data-line="/g) || []).length, 1200);
    assert.equal(mainEl.innerHTML.includes("code-scroll-sentinel"), false);

    // Very long file (> 2,000 lines) renders generous 1,200-line initial window and auto-loads on scroll
    const longText = Array.from({ length: 3200 }, (_, i) => `def fn_${i + 1}(): return ${i + 1}`).join("\n") + "\n";
    const longHtml = DossierApp.renderSourceHtml(longText, 1, "python", { vizDoc: VizDoc });
    assert.equal((longHtml.match(/<tr data-line="/g) || []).length, 1200);
    assert.ok(longHtml.includes('data-code-sentinel="next"'));
    assert.ok(longHtml.includes("Scroll to load more"));

    // Verify bidirectional load-on-scroll directly in mounted reader
    const longFile = {
      i: 999, path: "python/src/core/long_module.py", name: "long_module.py", dir: "python/src/core",
      packageId: "vizz", group: "python", zone: "core", role: "authored-source", category: "code",
      family: "python", colorLight: "#0285d5", colorDark: "#5caef3", loc: 3200, physicalLoc: 3200,
      bytes: longText.length, symbolCount: 10, symbols: [], inCode: 1, outCode: 1, inAll: 1, outAll: 1,
    };
    const origArchive = JSON.parse(zlib.gunzipSync(Buffer.from(dossier.fileContentsGzB64, "base64")).toString("utf-8"));
    origArchive[longFile.path] = longText;
    const dLong = { ...dossier, files: [...dossier.files, longFile], fileContentsGzB64: zlib.gzipSync(Buffer.from(JSON.stringify(origArchive))).toString("base64") };
    const { doc: docL, win: winL } = createFakeDom();
    globalThis.document = docL;
    globalThis.window = winL;
    const appLong = DossierApp.mount(dLong, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    await appLong.openReader(longFile.path, 1);
    const mainLong = docL.getElementById("reader-main");
    assert.equal((mainLong.innerHTML.match(/<tr data-line="/g) || []).length, 1200);
    mainLong.scrollHeight = 18000;
    mainLong.clientHeight = 700;
    mainLong.scrollTop = 17100;
    mainLong.dispatchEvent({ type: "scroll" });
    assert.equal((mainLong.innerHTML.match(/<tr data-line="/g) || []).length, 2000);
    mainLong.scrollTop = 17200;
    mainLong.dispatchEvent({ type: "scroll" });
    assert.equal((mainLong.innerHTML.match(/<tr data-line="/g) || []).length, 2800);
    mainLong.scrollTop = 17300;
    mainLong.dispatchEvent({ type: "scroll" });
    assert.equal((mainLong.innerHTML.match(/<tr data-line="/g) || []).length, 3200);
    assert.equal(mainLong.innerHTML.includes('data-code-sentinel="next"'), false);

    // Opening deep mid-file (> 2,000 lines) and scrolling up auto-loads earlier lines
    await appLong.openReader(longFile.path, 2200);
    assert.ok(mainLong.innerHTML.includes('data-code-sentinel="prev"'));
    mainLong.scrollTop = 120;
    mainLong.dispatchEvent({ type: "scroll" });
    const afterUp = (mainLong.innerHTML.match(/<tr data-line="/g) || []).length;
    assert.ok(afterUp > 1200, `expected upward auto-load > 1200 lines, got ${afterUp}`);
    appLong.closeReader();
    appLong.dispose();
    globalThis.document = doc;
    globalThis.window = win;

    // Unified Minimap Fit toggle routes both modes through #reader-ribbon-host
    assert.equal(app.state.readerRailMode, "ribbon");
    assert.equal(doc.getElementById("reader-body").classList.contains("is-ribbon"), true);
    const fitBtn = doc.getElementById("reader-fit-btn");
    assert.ok(fitBtn, "expected #reader-fit-btn in #reader-minimap-bar");
    assert.equal(fitBtn.getAttribute("aria-pressed"), "false");
    assert.equal(doc.getElementById("reader-zoom-pct").textContent, "20%");
    app.setReaderRailMode("fit");
    assert.equal(app.state.readerRailMode, "fit");
    assert.equal(fitBtn.getAttribute("aria-pressed"), "true");
    assert.equal(doc.getElementById("reader-zoom-pct").textContent, "Fit");
    assert.equal(doc.getElementById("reader-ribbon-host").hidden, false);
    assert.equal(doc.getElementById("reader-fitstrip-host").hidden, true);
    app.setReaderRailMode("ribbon");
    assert.equal(app.state.readerRailMode, "ribbon");
    assert.equal(fitBtn.getAttribute("aria-pressed"), "false");
    assert.equal(doc.getElementById("reader-zoom-pct").textContent, "20%");
    assert.equal(doc.getElementById("reader-body").classList.contains("is-ribbon"), true);

    // Collapsible 8-slider LOD & VRAM Telemetry Drawer
    assert.equal(app.state.lodDrawerOpen, false);
    assert.ok(doc.getElementById("reader-head").innerHTML.includes("lod-drawer-toggle"));
    app.setLodDrawerOpen(true);
    assert.equal(app.state.lodDrawerOpen, true);
    const drawerHtml = doc.getElementById("lod-drawer").innerHTML;
    assert.equal((drawerHtml.match(/class="lod-slider-row"/g) || []).length, 8, "expected 8 physical-pixel LOD sliders");
    assert.ok(drawerHtml.includes("lod-telemetry-grid"));
    const telemHtml = doc.getElementById("lod-telemetry-grid").innerHTML;
    assert.ok(telemHtml.includes("L1 CardAtlas"));
    assert.ok(telemHtml.includes("L3 TileRibbon"));
    assert.ok(telemHtml.includes("VRAM Used / Budget"));
    app.setLodPreset("ultra");
    assert.equal(app.state.lodPreset, "ultra");
    app.setLodPreset("sketch");
    assert.equal(app.state.lodPreset, "sketch");

    // >200-line Markdown wraps top-level sections in .md-section-cv
    await app.openReader("docs/BIG_SPEC.md", 1);
    assert.ok(mainEl.innerHTML.includes('class="md-section-cv"'));

    // ⌘K live results render .search-kind.is-commit and .search-kind.is-pull badges
    app.openCmdk();
    const cmdkInput = doc.getElementById("cmdk-input");
    cmdkInput.value = "c000001";
    cmdkInput.dispatchEvent({ type: "input" });
    assert.ok(doc.getElementById("cmdk-results").innerHTML.includes("search-kind is-commit"));
    cmdkInput.value = "#41";
    cmdkInput.dispatchEvent({ type: "input" });
    assert.ok(doc.getElementById("cmdk-results").innerHTML.includes("search-kind is-pull"));
    app.closeCmdk();

    app.closeReader();
    app.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

// ── 8. Layer 4 (vz-4uoe): Visual QA & Senior Code Review Regression Suite ──

test("Layer 4 (README Markdown & XSS): strips HTML comments outside fences, renders <h1..h4> & <kbd>, skips safe banners, and blocks XSS", () => {
  const md = [
    "<!-- Single line comment -->",
    "<p align=\"center\">",
    "  <a href=\"https://example.com\"><img src=\"docs/logo.png\" width=\"120\" alt=\"Logo\"></a>",
    "</p>",
    "<p align=\"center\"><img src=\"docs/banner.svg\" alt=\"Banner\"></p>",
    "<h1 align=\"center\">Project Title</h1>",
    "",
    "Press <kbd>⌘K</kbd> or <kbd>A & B</kbd> to search, or keep `<kbd>literal</kbd>` and `<!-- inline -->`.",
    "",
    "```html",
    "<!-- Comment inside fence MUST stay visible -->",
    "<p align=\"center\"><img src=\"inside-fence.png\"></p>",
    "```",
    "",
    "<script>alert(1)</script>",
    "<img onerror=alert(1)>",
    "<p align=\"center\"><img src=x onerror=alert(1)></p>",
    "Link [evil](javascript:alert(1)) and <kbd><script>bad()</script></kbd>.",
    "",
    "<!-- This document follows common-doc-guidelines.md.",
    "See github.com/jlevy/practical-prose and review guidelines before editing.",
    "-->",
  ].join("\n");

  const html = DossierApp.renderMarkdownHtml(md, { headingIdPrefix: "readme-h-", hideLineTags: true });

  // Comments stripped outside fences, preserved inside fenced code blocks
  assert.equal(html.includes("Single line comment"), false);
  assert.equal(html.includes("common-doc-guidelines.md"), false);
  assert.ok(html.includes("&lt;!-- Comment inside fence MUST stay visible --&gt;"));
  assert.ok(html.includes("<code>&lt;!-- inline --&gt;</code>"));

  // Safe GitHub README <h1> becomes clean heading with exact preserved line-number TOC anchor (line 6!)
  assert.ok(html.includes('<h1 id="readme-h-6" data-line="6">Project Title</h1>'), `unexpected heading HTML: ${html}`);

  // Standalone safe logo/badge HTML lines skipped cleanly
  assert.equal(html.includes("docs/logo.png"), false);
  assert.equal(html.includes("docs/banner.svg"), false);
  assert.ok(html.includes("inside-fence.png"), "fenced HTML example must remain intact");

  // Inline <kbd> renders cleanly with escaped inner text; backticked <kbd> stays code
  assert.ok(html.includes("<kbd>⌘K</kbd>"));
  assert.ok(html.includes("<kbd>A &amp; B</kbd>"));
  assert.ok(html.includes("<code>&lt;kbd&gt;literal&lt;/kbd&gt;</code>"));

  // Strict XSS immunity: <script>, <img onerror>, and javascript: are NEVER rendered raw
  assert.equal(html.includes("<script>"), false);
  assert.equal(html.includes("<img "), false);
  assert.equal(html.includes("javascript:"), false);
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(html.includes("&lt;img onerror=alert(1)&gt;"));
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
});

test("Layer 4 (Band 1 Full Treemap): clicking a subfolder or an ignored child cell inside a subfolder drills into state.treemapPath and enables ↑ Parent", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossierV2({ withIgnored: true });
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    app.setBand1Lens("treemap");
    assert.equal(app.state.treemapPath, "");
    assert.ok(doc.getElementById("treemap-crumb-bar").innerHTML.includes('id="treemap-parent-btn" disabled'));

    // Compute real treemap_full layout at canvas dimensions (800x460) so we click real pixel coordinates
    const reg = PlateRegistry.createPlateRegistry();
    DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
    const fullDef = reg.get("treemap_full");
    const layout = fullDef.computeLayout(dossier, { measure: "bytes", showIgnored: true, treemapPath: "" }, { w: 800, h: 460, dpr: 1 });

    // 1. Click an ignored child cell inside `node_modules` (e.g. node_modules/bundle.js has file: null, parentPath: "node_modules")
    const ignChild = layout.cells.find((c) => !c.isDir && !c.isRest && c.gitignored && c.parentPath === "node_modules");
    assert.ok(ignChild, "expected ignored child file cell inside node_modules");
    const canvas = doc.getElementById("canvas-treemap-full");
    canvas.dispatchEvent({
      type: "click",
      clientX: ignChild.x + ignChild.w * 0.5,
      clientY: ignChild.y + ignChild.h * 0.5,
      shiftKey: false,
    });
    assert.equal(app.state.treemapPath, "node_modules", "clicking ignored child inside node_modules must drill into node_modules");
    const crumbAfterIgn = doc.getElementById("treemap-crumb-bar").innerHTML;
    assert.equal(crumbAfterIgn.includes('id="treemap-parent-btn" disabled'), false, "↑ Parent button must be enabled after drilling");
    assert.ok(crumbAfterIgn.includes("node_modules"));

    // Reset to root and test clicking a nested subfolder header/cell directly (python)
    app.setTreemapPath("");
    assert.equal(app.state.treemapPath, "");
    const pyDirCell = layout.cells.find((c) => c.isDir && c.path === "python");
    assert.ok(pyDirCell, "expected python directory cell");
    const clickY = pyDirCell.headerH > 0 ? pyDirCell.y + Math.min(8, pyDirCell.headerH * 0.5) : pyDirCell.y + pyDirCell.h * 0.5;
    canvas.dispatchEvent({
      type: "click",
      clientX: pyDirCell.x + Math.min(20, pyDirCell.w * 0.5),
      clientY: clickY,
      shiftKey: false,
    });
    assert.equal(app.state.treemapPath, "python", "clicking python directory cell must drill into python");
    assert.equal(doc.getElementById("treemap-crumb-bar").innerHTML.includes('id="treemap-parent-btn" disabled'), false);

    app.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Layer 4 (Plate Focus Modal): repeated open/close destroys stage compositors cleanly, hides TooltipDock, and restores trigger focus", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;
  globalThis.document = doc;
  globalThis.window = win;
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

  let createdComps = 0;
  let destroyedComps = 0;
  const liveComps = new Set();
  const spyCanvasMotion = {
    createStageCompositor(canvasEl) {
      createdComps += 1;
      const comp = {
        canvasEl,
        destroyed: false,
        render(opts) {
          const ctx = canvasEl.getContext("2d");
          return opts && typeof opts.paint === "function" ? opts.paint(ctx) : null;
        },
        destroy() {
          if (this.destroyed) return;
          this.destroyed = true;
          destroyedComps += 1;
          liveComps.delete(this);
        },
      };
      liveComps.add(comp);
      return comp;
    },
  };

  let dockHideCount = 0;
  const spyAtlasShell = Object.assign({}, AtlasShell, {
    createDockController(opts) {
      const real = AtlasShell.createDockController(opts);
      return Object.assign({}, real, {
        hide() {
          dockHideCount += 1;
          return real.hide();
        },
      });
    },
  });

  try {
    const dossier = makeSyntheticDossierV3({ withOverlay: true });
    let releaseThumbCalls = 0;
    const wrappedPlates = Object.assign({}, DossierPlates, {
      releaseThumbSurface() { releaseThumbCalls += 1; },
    });

    const app = DossierApp.mount(dossier, {
      atlasShell: spyAtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver,
      dossierPlates: wrappedPlates, canvasMotion: spyCanvasMotion,
    });

    const baseLiveCount = liveComps.size;
    assert.ok(baseLiveCount > 0, "expected main-page stage compositors to be registered");

    let triggerFocused = 0;
    const fakeTrigger = doc.createElement("button");
    fakeTrigger.focus = () => { triggerFocused += 1; };

    // Open & close modal across 5 cycles (including Band 6 CodeRiver and Band 4 Contact Sheet)
    for (const bandId of ["band2", "band4", "band6", "band3", "band5"]) {
      const hidesBefore = dockHideCount;
      app.openPlateModal(bandId, fakeTrigger);
      assert.equal(liveComps.size, baseLiveCount + 1, `expected +1 modal compositor for ${bandId}`);
      app.closePlateModal();
      assert.equal(liveComps.size, baseLiveCount, `expected zero compositor growth after closing ${bandId} modal`);
      assert.ok(dockHideCount > hidesBefore, `expected TooltipDock hide() on ${bandId} modal close`);
    }
    assert.equal(triggerFocused, 5, "expected keyboard focus restored to modal trigger on every close");
    assert.equal(destroyedComps, 5, "expected each modal compositor's destroy() to be called on close");
    assert.equal(createdComps, baseLiveCount + 5);

    app.dispose();
    assert.equal(liveComps.size, 0, "expected zero live compositors after dispose()");
    assert.equal(releaseThumbCalls, 1, "expected releaseThumbSurface() called on dispose()");
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = prevRaf;
    if (prevCaf === undefined) delete globalThis.cancelAnimationFrame; else globalThis.cancelAnimationFrame = prevCaf;
  }
});

test("Layer 4/5 (Band 1 & Band 6): Flagship CodeRiver metric stays independent from Subsystem Mini-Rivers 2-axis metric", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossierV3({ withGithubPulls: true });
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    const band1 = doc.getElementById("band-overview");
    const band6 = doc.getElementById("band-evolution");
    const fakePrKindsBtn = doc.createElement("button");
    fakePrKindsBtn.setAttribute("data-river-metric", "prkinds");
    fakePrKindsBtn.closest = (sel) => (sel === "[data-river-metric]" ? fakePrKindsBtn : null);
    band1.dispatchEvent({ type: "click", target: fakePrKindsBtn });
    assert.equal(app.state.riverMetric, "prkinds");

    // Opening Subsystem Mini-Rivers keeps its own 2-axis miniRiverMetric strictly valid ("cumulative"|"delta")
    app.setViewOpen("subsystem_mini_rivers", true);
    assert.equal(app.state.miniRiverMetric, "cumulative");
    assert.ok(app.getPlateStats().subsystem_mini_rivers);
    const fakeMiniDelta = doc.createElement("button");
    fakeMiniDelta.setAttribute("data-mini-river-metric", "delta");
    fakeMiniDelta.closest = (sel) => (sel === "[data-mini-river-metric]" ? fakeMiniDelta : null);
    band6.dispatchEvent({ type: "click", target: fakeMiniDelta });
    assert.equal(app.state.miniRiverMetric, "delta");
    assert.equal(app.state.riverMetric, "prkinds");

    app.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Layer 4 (Band 6 jumpToCommit): handles commit SHA containing quotes/brackets without throwing DOMException", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossierV3({ withGithubPulls: true });
    const hostileSha = 'foo"bar]';
    dossier.recentCommits[0].shortId = hostileSha;
    dossier.recentCommits[0].id = hostileSha;

    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    const commitsList = doc.getElementById("commits-list");
    // Rig querySelector to throw DOMException if unescaped CSS attribute selector is ever used
    commitsList.querySelector = () => {
      throw new Error("DOMException: Failed to execute 'querySelector' on 'Element': not a valid selector");
    };
    let scrolledTarget = false;
    const mockCommitRow = doc.createElement("div");
    mockCommitRow.setAttribute("data-commit-id", hostileSha);
    mockCommitRow.scrollIntoView = () => { scrolledTarget = true; };
    commitsList.querySelectorAll = (sel) => (sel === "[data-commit-id]" ? [mockCommitRow] : []);

    // Trigger jumpToCommit via ⌘K search + Enter
    app.openCmdk();
    const cmdkInput = doc.getElementById("cmdk-input");
    cmdkInput.value = hostileSha;
    cmdkInput.dispatchEvent({ type: "input" });
    assert.doesNotThrow(() => {
      cmdkInput.dispatchEvent({ type: "keydown", key: "Enter", preventDefault() {} });
    });
    assert.equal(scrolledTarget, true, "expected safe attribute lookup to find and scroll to matching commit row");
    assert.ok(app.state.expandedCommitIds.has(hostileSha));

    app.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Layer 4 (Reader, Theme aria-label, VRAM & Large-File Jump): SURFACE BUDGET header, theme aria-label sync, unified minimap zoom stays visible in Fit, large-file proportional scroll, and PR stats wrapper", async () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossierV3({ withGithubPulls: true, withLargeFiles: true });
    // Add a >2 MiB file to verify proportional scroll without .md-sec-target
    const rawMap = JSON.parse(zlib.gunzipSync(Buffer.from(dossier.fileContentsGzB64, "base64")).toString("utf-8"));
    rawMap["typescript/src/huge_bundle.js"] = "const x = 123456789012345678901234567890123456789012345678901234567890;\n".repeat(32000);
    dossier.files.push({
      i: 99, path: "typescript/src/huge_bundle.js", name: "huge_bundle.js", dir: "typescript/src",
      packageId: "typescript", group: "typescript", zone: "web", role: "authored-source", category: "code",
      family: "javascript", colorLight: "#b87408", colorDark: "#f0b443", loc: 32000, physicalLoc: 32000,
      bytes: rawMap["typescript/src/huge_bundle.js"].length, symbolCount: 0, symbols: [],
      inCode: 0, outCode: 0, inAll: 0, outAll: 0, wsiCode: 0, wsoCode: 0, layerCode: 0, shellCode: "satellite",
      cycCode: 0, tangleIndex: 0, bornTs: 1766600000, modTs: 1766600000, commits: 1, exported: false,
      isWrapper: false, isMonolith: true, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Large file",
    });
    dossier.fileContentsGzB64 = zlib.gzipSync(Buffer.from(JSON.stringify(rawMap), "utf-8")).toString("base64");

    // Set a large inLinks count on README doc to verify fmtNum formatting in Band 7 doc cards
    dossier.docsCatalog[0].inLinks = 1250;

    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    // 1. Theme button aria-label stays synchronously aligned with button text on mount and every toggle
    const themeBtn = doc.getElementById("theme-toggle-btn");
    assert.equal(themeBtn.textContent, "☾ Dark");
    assert.equal(themeBtn.getAttribute("aria-label"), "Switch to Dark theme");
    themeBtn.dispatchEvent({ type: "click" });
    assert.equal(themeBtn.textContent, "☀ Light");
    assert.equal(themeBtn.getAttribute("aria-label"), "Switch to Light theme");
    themeBtn.dispatchEvent({ type: "click" });
    assert.equal(themeBtn.textContent, "☾ Dark");
    assert.equal(themeBtn.getAttribute("aria-label"), "Switch to Dark theme");

    // 2. Band 6 PR diff-stats wrapped in .pr-stats (unbreakable unit) & Band 7 doc card formats inLinks
    assert.ok(doc.getElementById("pulls-list").innerHTML.includes('class="pr-stats"'));
    assert.ok(doc.getElementById("band-docs").innerHTML.includes("1,250 in"));

    // 2b. Unified VRAM budget (no double-count when sharing vizRegistry) & playback quantization
    app.setTimePlayhead(0.28, { fromPlayback: true });
    const quantizedFirst = app.state.timeCutoffTs;
    app.setTimePlayhead(0.32, { fromPlayback: true });
    assert.equal(app.state.timeCutoffTs, quantizedFirst, "nearby playback frames inside the same river bucket share quantized timeCutoffTs");
    app.setTimePlayhead(1.0);

    // 3. Reader LOD drawer says "Surface Budget" (not "SurfaceBudget"), and FitStrip hides ribbon zoom controls
    await app.openReader("typescript/src/huge_bundle.js", 5000);
    app.setLodDrawerOpen(true);
    const drawerHtml = doc.getElementById("lod-drawer").innerHTML;
    assert.ok(drawerHtml.includes("Surface Budget"), `expected 'Surface Budget' with space in LOD drawer, got: ${drawerHtml}`);
    assert.equal(drawerHtml.includes("SurfaceBudget"), false);

    // 4. Large >2 MiB file jumped proportionally without slapping .md-sec-target on <pre>
    const mainEl = doc.getElementById("reader-main");
    assert.ok(mainEl.innerHTML.includes("src-large-pre"));
    assert.equal(mainEl.innerHTML.includes("md-sec-target"), false);
    assert.ok(mainEl.scrollTop > 0, `expected proportional scrollTop > 0 for line 5000, got ${mainEl.scrollTop}`);

    // 5. Unified minimap keeps .rail-zoom-group visible in Fit mode and syncs Fit readout & button state
    const minimapBar = doc.getElementById("reader-minimap-bar");
    const zoomGrp = minimapBar.children.find((ch) => ch.classList && ch.classList.contains("rail-zoom-group"));
    const fitBtn = doc.getElementById("reader-fit-btn");
    const zoomPct = doc.getElementById("reader-zoom-pct");
    assert.ok(zoomGrp, "expected .rail-zoom-group inside #reader-minimap-bar");
    assert.ok(fitBtn, "expected #reader-fit-btn inside #reader-minimap-bar");
    assert.equal(zoomGrp.hidden, false);
    assert.equal(zoomPct.textContent, "20%");
    app.setReaderRailMode("fitstrip");
    assert.equal(app.state.readerRailMode, "fit");
    assert.equal(zoomGrp.hidden, false);
    assert.equal(fitBtn.getAttribute("aria-pressed"), "true");
    assert.equal(zoomPct.textContent, "Fit");
    app.setReaderRailMode("ribbon");
    assert.equal(zoomGrp.hidden, false);
    assert.equal(fitBtn.getAttribute("aria-pressed"), "false");
    assert.equal(zoomPct.textContent, "20%");

    app.closeReader();
    app.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Layer 5 (Vertebral Spine & Chronicle Strata): new Core Atlas plates render cleanly with baseHits >= 2 and getSaveDepth() === 0", () => {
  const reg = PlateRegistry.createPlateRegistry();
  DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
  const dossier = makeSyntheticDossierV3({ withGithubPulls: true });
  const pal = AtlasShell.DEFAULT_PALETTES.light;
  for (const id of ["vertebral_spine", "chronicle_strata"]) {
    const def = reg.get(id);
    assert.ok(def, `missing plate ${id}`);
    const renderer = PlateRegistry.createPlateRenderer(def, { surfaceFactory: createMockSurface });
    const ctx = createMockCtx();
    const state = { layers: { "static-import": true, "dynamic-import": true }, colorAxis: "filetype", timePlayheadT: 1, timeCutoffTs: null };
    renderer.render(ctx, dossier, state, { w: 960, h: 520, dpr: 2 }, pal, null);
    assert.equal(ctx.getSaveDepth(), 0, `${id} leaked canvas save state`);
    renderer.render(ctx, dossier, state, { w: 960, h: 520, dpr: 2 }, pal, { type: "file", file: dossier.files[0], fileIdx: 0 });
    renderer.render(ctx, dossier, state, { w: 960, h: 520, dpr: 2 }, pal, null);
    assert.equal(ctx.getSaveDepth(), 0, `${id} leaked canvas save state after hover`);
    assert.ok(renderer.getStats().baseHits >= 2, `${id} baseHits=${renderer.getStats().baseHits} < 2`);
    renderer.dispose();
  }
});

test("Layer 5 (22-View Systematic Workbench): sidebar directory, 9/22 defaults, lazy closed panels, presets & localStorage persistence", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossierV3({ withGithubPulls: true });
    assert.equal(DossierApp.ATLAS_VIEWS.length, 22);
    assert.equal(DossierApp.ATLAS_VIEWS.filter((v) => v.kind === "river").length, 1);
    assert.equal(DossierApp.ATLAS_VIEWS.some((v) => v.id === "code_river"), false);
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    // Sidebar lists all 22 explicit views and starts with 9 open / 13 collapsed
    const sidebarHtml = doc.getElementById("atlas-sidebar").innerHTML;
    assert.ok(sidebarHtml.includes("9 / 22 open"));
    for (const v of DossierApp.ATLAS_VIEWS) {
      assert.ok(sidebarHtml.includes(`data-nav-view="${v.id}"`), `sidebar missing view ${v.id}`);
    }

    // Closed panels do NOT instantiate Canvas2D renderers upfront
    const s0 = app.getPlateStats();
    assert.equal(s0.vertebral_spine, undefined);
    assert.equal(s0.chronicle_strata, undefined);
    assert.equal(s0.itol_radial_tree, undefined);
    assert.equal(doc.getElementById("view-body-vertebral_spine").hidden, true);

    // Expanding a closed panel instantiates & paints it on demand and persists preference
    app.setViewOpen("vertebral_spine", true);
    assert.equal(doc.getElementById("view-body-vertebral_spine").hidden, false);
    assert.ok(app.getPlateStats().vertebral_spine);

    // Presets: Min (2 open), All (22 open), Default (9 open)
    app.applyViewPreset("min");
    assert.equal(doc.getElementById("atlas-open-count").textContent, "2 / 22 open");
    assert.equal(app.state.openViews.overview_population, true);
    assert.equal(app.state.openViews.loc_summary, true);
    assert.equal(app.state.openViews.arch_blueprint, false);

    app.applyViewPreset("all");
    assert.equal(doc.getElementById("atlas-open-count").textContent, "22 / 22 open");
    assert.ok(app.getPlateStats().chronicle_strata);
    assert.ok(app.getPlateStats().itol_radial_tree);

    // Sidebar collapse persists across remount
    app.toggleSidebar(false);
    assert.equal(app.state.sidebarCollapsed, true);
    app.setViewOpen("itol_radial_tree", false);
    app.dispose();

    // Remount with same localStorage preserves exact view open/closed & sidebar collapsed prefs
    const app2 = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    assert.equal(app2.state.sidebarCollapsed, true);
    assert.equal(app2.state.openViews.itol_radial_tree, false);
    assert.equal(app2.state.openViews.chronicle_strata, true);
    app2.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Unified Flagship CodeRiver (Band 1 overview_river): 6 axes, dynamic layouts (100% Share vs Wiggle), shockwave toggle, zero Band 6 duplicate, and graceful fallback when axes absent", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    // Case A: dossier WITH all 6 axes (categorySeries, languageSeries, moduleSeries, deltaSeries, prKindSeries, depthProfile) + shockwaves
    const dossierFull = makeSyntheticDossierV3({ withGithubPulls: false });
    dossierFull.gitHistory.river.categorySeries = [
      { id: "code", name: "Authored Code", colorLight: "#0285d5", colorDark: "#5caef3", values: [720, 1650, 2400, 3556] },
      { id: "test", name: "Tests", colorLight: "#9055ce", colorDark: "#b386ec", values: [120, 340, 560, 780] },
      { id: "doc", name: "Docs", colorLight: "#0070b6", colorDark: "#2c98eb", values: [40, 60, 74, 84] },
      { id: "config", name: "Config & CI", colorLight: "#cc5121", colorDark: "#ed845f", values: [30, 42, 48, 55] },
    ];
    dossierFull.gitHistory.river.languageSeries = [
      { id: "python", name: "Python", colorLight: "#0285d5", colorDark: "#5caef3", values: [500, 1100, 1600, 2400] },
      { id: "javascript", name: "JavaScript", colorLight: "#aa9a00", colorDark: "#d4c43e", values: [220, 550, 800, 1156] },
      { id: "markdown", name: "Markdown", colorLight: "#0070b6", colorDark: "#2c98eb", values: [40, 60, 74, 84] },
    ];
    dossierFull.gitHistory.river.moduleSeries = dossierFull.gitHistory.river.series;

    const app = DossierApp.mount(dossierFull, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    // Exactly ONE flagship CodeRiver exists, mounted open by default inside #band-overview right beneath loc_summary
    const riverViews = DossierApp.ATLAS_VIEWS.filter((v) => v.kind === "river");
    assert.equal(riverViews.length, 1);
    assert.equal(riverViews[0].id, "overview_river");
    assert.equal(riverViews[0].bandId, "band-overview");

    const band1 = doc.getElementById("band-overview");
    const b1Html = band1.innerHTML;
    assert.equal(app.state.openViews.overview_river, true);
    assert.equal(doc.getElementById("view-body-overview_river").hidden, false);
    assert.ok(b1Html.includes('id="canvas-overview_river"'));
    assert.ok(b1Html.indexOf('id="view-panel-loc_summary"') < b1Html.indexOf('id="view-panel-overview_river"'));
    assert.ok(b1Html.includes('id="overview-river-jump-btn"'));
    assert.ok(b1Html.includes('href="#band-evolution"'));

    // Band 6 must NOT have a duplicate big CodeRiver canvas, while its remaining 3 views stay intact
    const band6 = doc.getElementById("band-evolution");
    const b6Html = band6.innerHTML;
    assert.equal(b6Html.includes('id="canvas-code_river"'), false);
    assert.equal(b6Html.includes('id="view-panel-code_river"'), false);
    assert.equal(b6Html.includes("data-river-metric="), false);
    assert.ok(b6Html.includes('id="view-panel-commits_pulls"'));
    assert.ok(b6Html.includes('id="view-panel-subsystem_mini_rivers"'));
    assert.ok(b6Html.includes('id="view-panel-chronicle_strata"'));

    // All 6 axes present with crisp labels: Categories | Languages | Modules | Churn Δ | PR Kinds | Import Depth
    for (const [ax, lbl] of [
      ["categories", "Categories"],
      ["languages", "Languages"],
      ["cumulative", "Modules"],
      ["delta", "Churn Δ"],
      ["prkinds", "PR Kinds"],
      ["depth", "Import Depth"],
    ]) {
      assert.ok(b1Html.includes(`data-river-metric="${ax}"`), `Band 1 flagship CodeRiver missing axis ${ax}`);
      assert.ok(b1Html.includes(`>${lbl}</button>`), `Band 1 flagship CodeRiver missing label ${lbl}`);
      assert.equal(new RegExp(`data-river-metric="${ax}"[^>]*\\bdisabled\\b`).test(b1Html), false, `axis ${ax} should be enabled`);
    }

    // Cumulative axes expose Stream | Stacked | 100% Share (NOT Wiggle)
    const modeRow = doc.getElementById("overview-river-mode-row");
    for (const md of ["silhouette", "stacked", "normalized"]) {
      assert.ok(modeRow.innerHTML.includes(`data-river-mode="${md}"`), `cumulative axis missing mode ${md}`);
    }
    assert.equal(modeRow.innerHTML.includes('data-river-mode="wiggle"'), false, "cumulative axis must not expose Wiggle");

    // Defaults to "categories" and paints real CodeRiver ops onto #canvas-overview_river
    assert.equal(app.state.riverMetric, "categories");
    const ovCanvas = doc.getElementById("canvas-overview_river");
    assert.ok(ovCanvas && ovCanvas._ctx && ovCanvas._ctx.ops.length > 20, "expected CodeRiver to render streamgraph ops on #canvas-overview_river");
    assert.equal(ovCanvas._ctx.getSaveDepth(), 0);
    assert.ok(ovCanvas._ctx.ops.some((op) => Array.isArray(op) && op[0] === "bezierCurveTo"));

    // Switching to Languages axis + 100% Share layout works cleanly
    const opsBefore = ovCanvas._ctx.ops.length;
    app.setRiverMetric("languages");
    assert.equal(app.state.riverMetric, "languages");
    app.setRiverMode("normalized");
    assert.equal(app.state.riverMode, "normalized");
    assert.ok(ovCanvas._ctx.ops.length > opsBefore);
    // Wiggle is rejected while on a cumulative axis
    app.setRiverMode("wiggle");
    assert.equal(app.state.riverMode, "normalized");

    // Switching to Churn Δ (delta) coerces normalized -> silhouette and swaps mode row to Stream | Wiggle | Stacked
    const fakeDeltaBtn = doc.createElement("button");
    fakeDeltaBtn.setAttribute("data-river-metric", "delta");
    fakeDeltaBtn.disabled = false;
    fakeDeltaBtn.closest = (sel) => (sel === "[data-river-metric]" ? fakeDeltaBtn : null);
    band1.dispatchEvent({ type: "click", target: fakeDeltaBtn });
    assert.equal(app.state.riverMetric, "delta");
    assert.equal(app.state.riverMode, "silhouette");
    for (const md of ["silhouette", "wiggle", "stacked"]) {
      assert.ok(modeRow.innerHTML.includes(`data-river-mode="${md}"`), `Churn Δ axis missing mode ${md}`);
    }
    assert.equal(modeRow.innerHTML.includes('data-river-mode="normalized"'), false, "Churn Δ axis must not expose 100% Share");
    app.setRiverMode("wiggle");
    assert.equal(app.state.riverMode, "wiggle");
    app.setRiverMode("normalized");
    assert.equal(app.state.riverMode, "wiggle");

    // Switching from Churn Δ (wiggle) to Modules (cumulative) coerces wiggle -> silhouette and restores 100% Share
    app.setRiverMetric("modules");
    assert.equal(app.state.riverMetric, "cumulative");
    assert.equal(app.state.riverMode, "silhouette");
    assert.ok(modeRow.innerHTML.includes('data-river-mode="normalized"'));
    assert.equal(modeRow.innerHTML.includes('data-river-mode="wiggle"'), false);

    // Shockwaves toggle defaults ON when shockwaves exist and toggles cleanly
    assert.equal(app.state.showRiverShockwaves, true);
    const swBtn = doc.getElementById("overview-river-shockwaves-toggle");
    assert.ok(swBtn && swBtn.textContent.includes("Shockwaves · 1"));
    const fakeSwBtn = doc.createElement("button");
    fakeSwBtn.setAttribute("data-river-shockwaves-toggle", "1");
    fakeSwBtn.disabled = false;
    fakeSwBtn.closest = (sel) => (sel === "[data-river-shockwaves-toggle]" ? fakeSwBtn : null);
    band1.dispatchEvent({ type: "click", target: fakeSwBtn });
    assert.equal(app.state.showRiverShockwaves, false);
    band1.dispatchEvent({ type: "click", target: fakeSwBtn });
    assert.equal(app.state.showRiverShockwaves, true);

    // repaintAllCanvases repaints #canvas-overview_river cleanly
    const opsPreRepaint = ovCanvas._ctx.ops.length;
    app.repaintAllCanvases("layout", { skipDocThumbs: true });
    assert.ok(ovCanvas._ctx.ops.length > opsPreRepaint);
    assert.equal(ovCanvas._ctx.getSaveDepth(), 0);

    // Jump link from Band 1 opens & activates Band 6 commits_pulls cleanly
    app.setViewOpen("commits_pulls", false);
    assert.equal(app.state.openViews.commits_pulls, false);
    const fakeJump = doc.createElement("a");
    fakeJump.id = "overview-river-jump-btn";
    fakeJump.closest = (sel) => (sel === "#overview-river-jump-btn" ? fakeJump : null);
    band1.dispatchEvent({ type: "click", target: fakeJump, preventDefault() {} });
    assert.equal(app.state.openViews.commits_pulls, true);
    assert.equal(app.state.activeViewId, "commits_pulls");

    app.dispose();
    assert.equal(doc._countGlobalListeners(), 0);

    // Case B: dossier WITHOUT categorySeries or languageSeries -> both disable gracefully & fall back to cumulative
    const { doc: docNoCat, win: winNoCat } = createFakeDom();
    globalThis.document = docNoCat;
    globalThis.window = winNoCat;
    const dossierNoCats = makeSyntheticDossierV3({ withGithubPulls: false });
    delete dossierNoCats.gitHistory.river.categorySeries;
    delete dossierNoCats.gitHistory.river.languageSeries;
    dossierNoCats.shockwaves = [];
    const appNoCat = DossierApp.mount(dossierNoCats, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    assert.equal(appNoCat.state.riverMetric, "cumulative");
    assert.equal(appNoCat.state.showRiverShockwaves, false);
    const b1NoCat = docNoCat.getElementById("band-overview").innerHTML;
    assert.match(b1NoCat, /data-river-metric="categories"[^>]*\bdisabled\b/);
    assert.match(b1NoCat, /data-river-metric="languages"[^>]*\bdisabled\b/);
    assert.match(b1NoCat, /id="overview-river-shockwaves-toggle"[^>]*\bdisabled\b/);
    // Guarded click on disabled categories/languages stays on cumulative
    for (const disAx of ["categories", "languages"]) {
      const fakeDis = docNoCat.createElement("button");
      fakeDis.setAttribute("data-river-metric", disAx);
      fakeDis.disabled = false;
      fakeDis.closest = (sel) => (sel === "[data-river-metric]" ? fakeDis : null);
      docNoCat.getElementById("band-overview").dispatchEvent({ type: "click", target: fakeDis });
      assert.equal(appNoCat.state.riverMetric, "cumulative");
    }

    appNoCat.dispose();
    assert.equal(docNoCat._countGlobalListeners(), 0);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Layer 5 (Semantic fdu Lines of Code Table): loc_summary scopes, sorting, inline drill-down & totals", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossierV3({ withGithubPulls: false });
    dossier.locSummary = {
      analyzer: "fdu/code-sloc-v1",
      totals: { files: 5, sourceFiles: 4, analyzedFiles: 3, textFiles: 5, bytes: 12000, codeLines: 500, commentLines: 60, codeBlankLines: 40, blankLines: 55, nonblankLines: 640, physicalLines: 695, commentRatioPct: 10.7 },
      byRole: {},
      groups: [
        {
          id: "code", label: "Code",
          totals: { files: 4, analyzedFiles: 3, bytes: 10000, codeLines: 500, commentLines: 60, codeBlankLines: 40, blankLines: 48, nonblankLines: 600, physicalLines: 648, commentRatioPct: 10.7 },
          rows: [
            {
              id: "python", label: "Python", family: "python", group: "code", isCodeFamily: true, slocSupported: true,
              colorLight: "#0285d5", colorDark: "#5caef3", files: 3, analyzedFiles: 3, bytes: 9000,
              codeLines: 500, commentLines: 60, codeBlankLines: 40, blankLines: 40, nonblankLines: 560, physicalLines: 600,
              shareCodePct: 100.0, shareAllPct: 86.3, commentRatioPct: 10.7,
              roles: [
                { id: "authored-source", label: "Authored Source", files: 2, analyzedFiles: 2, bytes: 7000, codeLines: 400, commentLines: 50, codeBlankLines: 30, blankLines: 30, nonblankLines: 450, physicalLines: 480, commentRatioPct: 11.1 },
                { id: "test", label: "Automated Tests", files: 1, analyzedFiles: 1, bytes: 2000, codeLines: 100, commentLines: 10, codeBlankLines: 10, blankLines: 10, nonblankLines: 110, physicalLines: 120, commentRatioPct: 9.1 },
              ],
              extensions: [{ ext: ".py", files: 3, analyzedFiles: 3, bytes: 9000, codeLines: 500, commentLines: 60, codeBlankLines: 40, blankLines: 40, nonblankLines: 560, physicalLines: 600, commentRatioPct: 10.7 }],
            },
            {
              id: "css", label: "CSS", family: "css", group: "code", isCodeFamily: true, slocSupported: false,
              colorLight: "#9055ce", colorDark: "#b386ec", files: 1, analyzedFiles: 0, bytes: 1000,
              codeLines: 0, commentLines: 0, codeBlankLines: 0, blankLines: 8, nonblankLines: 40, physicalLines: 48,
              shareCodePct: 0.0, shareAllPct: 6.9, commentRatioPct: 0.0,
              roles: [{ id: "authored-source", label: "Authored Source", files: 1, analyzedFiles: 0, bytes: 1000, codeLines: 0, commentLines: 0, codeBlankLines: 0, blankLines: 8, nonblankLines: 40, physicalLines: 48, commentRatioPct: 0.0 }],
              extensions: [{ ext: ".css", files: 1, analyzedFiles: 0, bytes: 1000, codeLines: 0, commentLines: 0, codeBlankLines: 0, blankLines: 8, nonblankLines: 40, physicalLines: 48, commentRatioPct: 0.0 }],
            },
          ],
        },
        {
          id: "docs", label: "Documentation",
          totals: { files: 1, analyzedFiles: 0, bytes: 2000, codeLines: 0, commentLines: 0, codeBlankLines: 0, blankLines: 7, nonblankLines: 40, physicalLines: 47, commentRatioPct: 0.0 },
          rows: [
            {
              id: "markdown", label: "Markdown", family: "markdown", group: "docs", isCodeFamily: false, slocSupported: false,
              colorLight: "#0070b6", colorDark: "#2c98eb", files: 1, analyzedFiles: 0, bytes: 2000,
              codeLines: 0, commentLines: 0, codeBlankLines: 0, blankLines: 7, nonblankLines: 40, physicalLines: 47,
              shareCodePct: 0.0, shareAllPct: 6.8, commentRatioPct: 0.0,
              roles: [{ id: "doc", label: "Documentation", files: 1, analyzedFiles: 0, bytes: 2000, codeLines: 0, commentLines: 0, codeBlankLines: 0, blankLines: 7, nonblankLines: 40, physicalLines: 47, commentRatioPct: 0.0 }],
              extensions: [{ ext: ".md", files: 1, analyzedFiles: 0, bytes: 2000, codeLines: 0, commentLines: 0, codeBlankLines: 0, blankLines: 7, nonblankLines: 40, physicalLines: 47, commentRatioPct: 0.0 }],
            },
          ],
        },
      ],
      codeRows: [],
    };
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    const host = doc.getElementById("loc-summary-host");
    assert.ok(host.innerHTML.includes("loc-table"));
    assert.ok(host.innerHTML.includes("Python"));
    assert.ok(host.innerHTML.includes("500"));
    assert.ok(host.innerHTML.includes("60"));
    assert.ok(host.innerHTML.includes("CSS"));
    assert.equal(host.innerHTML.includes("Markdown"), false, "Source Code scope excludes docs");

    // Switch to All Files scope -> shows Documentation group + Markdown row
    app.setLocScope("all");
    assert.ok(host.innerHTML.includes("Documentation"));
    assert.ok(host.innerHTML.includes("Markdown"));

    // Switch to Tests scope -> shows only Python test slice (100 code lines)
    app.setLocScope("test");
    assert.ok(host.innerHTML.includes("100"));
    assert.equal(host.innerHTML.includes("Markdown"), false);

    // Inline row expansion shows By Role & By Extension child rows
    app.setLocScope("code");
    const bandOverview = doc.getElementById("band-overview");
    const fakeExpand = doc.createElement("button");
    fakeExpand.setAttribute("data-loc-toggle", "code:python");
    fakeExpand.closest = (sel) => (sel === "[data-loc-toggle]" ? fakeExpand : null);
    bandOverview.dispatchEvent({ type: "click", target: fakeExpand });
    assert.ok(host.innerHTML.includes("By Role"));
    assert.ok(host.innerHTML.includes("Authored Source"));
    assert.ok(host.innerHTML.includes("By Extension"));
    assert.ok(host.innerHTML.includes(".py"));

    app.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("dossier.css typography contract: zero hardcoded numeric font-weights and zero -webkit-font-smoothing", () => {
  const css = fs.readFileSync(path.join(WEB_KIT_DIR, "dossier.css"), "utf8");
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal(
    noComments.includes("-webkit-font-smoothing"),
    false,
    "dossier.css must not declare -webkit-font-smoothing"
  );
  const rawWeights = noComments.match(/font-weight\s*:\s*\d+/g) || [];
  assert.deepEqual(
    rawWeights,
    [],
    `dossier.css must use semantic --weight-* tokens instead of numeric literals: ${rawWeights.join(", ")}`
  );
  assert.ok(noComments.includes("var(--weight-normal)"));
  assert.ok(noComments.includes("var(--weight-medium)"));
  assert.ok(noComments.includes("var(--weight-bold)"));
});

test("dossier_plate*.js Canvas2D typography contract: zero hardcoded numeric font weights", () => {
  const plateFiles = fs
    .readdirSync(WEB_KIT_DIR)
    .filter((f) => /^dossier_plate.*\.js$/.test(f))
    .sort();
  assert.ok(plateFiles.length >= 8, `expected at least 8 dossier_plate*.js files, found ${plateFiles.length}`);

  const directWeightRe =
    /`(?:italic\s+)?[3-8]00\s+(?:\d+(?:\.\d+)?|\$\{[^}`]+\})px\s+\$\{[^}`]*(?:\.(?:fontSans|fontSerif|fontMono)|(?:serif|sans|mono)Font|font(?:Sans|Serif|Mono))\}`/g;
  const ternaryWeightRe =
    /`(?:italic\s+)?\$\{[^}`]*(?:\?\s*["']?[3-8]00["']?\s*:|:\s*["']?[3-8]00["']?\s*\})[^}`]*\}\s+(?:\d+(?:\.\d+)?|\$\{[^}`]+\})px\s+\$\{[^}`]*(?:\.(?:fontSans|fontSerif|fontMono)|(?:serif|sans|mono)Font|font(?:Sans|Serif|Mono))\}`/g;
  const quotedWeightRe = /\b(?:ctx|c)\.font\s*=\s*["'](?:italic\s+)?[3-8]00\s+\d+(?:\.\d+)?px\b/g;

  const offenders = [];
  for (const name of plateFiles) {
    const src = fs.readFileSync(path.join(WEB_KIT_DIR, name), "utf8");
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
    `Hardcoded numeric Canvas2D font weights found in dossier_plate*.js:\n${offenders.join("\n")}`
  );
});

test("vz-whj2 regression: 8,282-line Python syntax highlighting, >2MiB/minified fallback, constant-height viewport window across scroll appends, symbol forwarding & unified Fit toggle", async () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    // 1. Build an 8,282-line (~343 KiB) Python source file with decorators, docstrings, comments, strings, numbers, and keywords
    const pyLines = [
      '"""Module docstring for large Python worker."""',
      "@dataclass",
      "class ProcessRunner:",
      '    """Execute worker tasks cleanly.',
      "    Walks steps in order for every batch.",
      '    Handles retries and telemetry."""',
      "    @classmethod",
      "    def create(cls, retries=123):  # inline comment",
      "        assert retries > 0",
      "        return cls('default', \"ready\")",
    ];
    while (pyLines.length < 8282) {
      const idx = pyLines.length + 1;
      if (idx % 40 === 0) {
        pyLines.push(`def step_${idx}(self, count=${idx}):  # step ${idx}`);
      } else {
        pyLines.push(`    value_${idx} = "item_${idx}" if count is not None else ${idx}`);
      }
    }
    const bigPyText = pyLines.join("\n") + "\n";
    assert.ok(bigPyText.length > 300000 && bigPyText.length < 2 * 1024 * 1024, `expected ~343 KiB file, got ${bigPyText.length} bytes`);

    // Direct renderSourceHtml check: opens in .src-table with line numbers and full token highlighting
    const bigPyHtml = DossierApp.renderSourceHtml(bigPyText, 1, "py", { vizDoc: VizDoc });
    assert.ok(bigPyHtml.includes('class="src-table"'), "8,282-line Python file must render in .src-table, not src-large-pre");
    assert.equal(bigPyHtml.includes("src-large-pre"), false);
    assert.ok(bigPyHtml.includes('<td class="src-ln">1</td>'));
    assert.ok(bigPyHtml.includes('<span class="tok-title">@dataclass</span>'));
    assert.ok(bigPyHtml.includes('<span class="tok-keyword">class</span> <span class="tok-title">ProcessRunner</span>'));
    assert.ok(bigPyHtml.includes('<span class="tok-keyword">def</span> <span class="tok-title">create</span>'));
    assert.ok(bigPyHtml.includes('<span class="tok-keyword">cls</span>'));
    assert.ok(bigPyHtml.includes('<span class="tok-keyword">assert</span>'));
    assert.ok(bigPyHtml.includes('<span class="tok-comment"># inline comment</span>'));
    assert.ok(bigPyHtml.includes('<span class="tok-string">&quot;&quot;&quot;Module docstring for large Python worker.&quot;&quot;&quot;</span>'));
    assert.ok(bigPyHtml.includes('<span class="tok-string">    Walks steps in order for every batch.</span>'), "middle line of multi-line Python docstring must stay tok-string (no tok-keyword on in/for)");
    assert.ok(bigPyHtml.includes('<span class="tok-string">    Handles retries and telemetry.&quot;&quot;&quot;</span>'));
    const dossierCssSrc = fs.readFileSync(path.join(WEB_KIT_DIR, "dossier.css"), "utf-8");
    assert.match(dossierCssSrc, /\.reader-outline-btn[^{]*\{[^}]*flex-shrink:\s*0/, ".reader-outline-btn must set flex-shrink: 0 so Symbol Outline rows never squish");
    assert.match(dossierCssSrc, /\.masthead-title\s*\{[^}]*font-weight:\s*var\(--mb-prose-heading-weight\)/, ".masthead-title must use regular MetaBrowser --mb-prose-heading-weight");
    assert.match(dossierCssSrc, /\.band-title\s*\{[^}]*font-weight:\s*var\(--mb-prose-heading-weight\)/, ".band-title must use regular MetaBrowser --mb-prose-heading-weight");
    assert.match(dossierCssSrc, /\.readme-body h1\s*\{[^}]*font-weight:\s*var\(--mb-prose-heading-weight\)/, ".readme-body h1 must use --mb-prose-heading-weight");
    assert.match(dossierCssSrc, /\.readme-body h2\s*\{[^}]*font-weight:\s*var\(--mb-prose-heading-weight\)[^}]*font-style:\s*italic/, ".readme-body h2 must use italic --mb-prose-heading-weight");
    assert.ok(bigPyHtml.includes('<span class="tok-number">123</span>'));

    // 2. >2 MiB file AND minified single line >8,192 chars both fall back to chunked <pre class="src-large-pre">
    const over2Mib = `${"const payload = '0123456789abcdef0123456789abcdef0123456789abcdef';\n".repeat(33000)}`;
    assert.ok(over2Mib.length > 2 * 1024 * 1024);
    const over2MibHtml = DossierApp.renderSourceHtml(over2Mib, 1, "js", { vizDoc: VizDoc });
    assert.ok(over2MibHtml.includes('class="src-large-pre"'));
    assert.ok((over2MibHtml.match(/class="src-chunk"/g) || []).length >= 32);

    const minifiedSingleLine = `var x="${"z".repeat(8200)}";`;
    const minifiedHtml = DossierApp.renderSourceHtml(minifiedSingleLine, 1, "js", { vizDoc: VizDoc });
    assert.ok(minifiedHtml.includes('class="src-large-pre"'));

    // 3. Mounted Reader: verify symbol/heading forwarding, constant-height viewport window across 1,200->2,000->2,800 scroll appends, and unified Fit toggle
    const dossier = makeSyntheticDossierV3({ withGithubPulls: false, withLargeFiles: true });
    const rawMap = JSON.parse(zlib.gunzipSync(Buffer.from(dossier.fileContentsGzB64, "base64")).toString("utf-8"));
    rawMap["python/src/core/worker_8k.py"] = bigPyText;
    const workerSymbols = [
      { n: "ProcessRunner", k: "class", l: 3, e: 80 },
      { n: "create", k: "function", l: 7, e: 12 },
      { n: "step_40", k: "function", l: 40, e: 79 },
      { n: "step_2000", k: "function", l: 2000, e: 2039 },
    ];
    dossier.files.push({
      i: 108, path: "python/src/core/worker_8k.py", name: "worker_8k.py", dir: "python/src/core",
      packageId: "vizz", group: "python", zone: "core", role: "authored-source", category: "code",
      family: "python", colorLight: "#0285d5", colorDark: "#5caef3", loc: 8282, physicalLoc: 8282,
      bytes: bigPyText.length, symbolCount: workerSymbols.length, symbols: workerSymbols,
      inCode: 2, outCode: 1, inAll: 2, outAll: 1, wsiCode: 2, wsoCode: 1, layerCode: 1, shellCode: "core",
      cycCode: 0, tangleIndex: 0, bornTs: 1766600000, modTs: 1766603600, commits: 4, exported: true,
      isWrapper: false, isMonolith: true, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Large Python worker.",
    });
    dossier.fileContentsGzB64 = zlib.gzipSync(Buffer.from(JSON.stringify(rawMap), "utf-8")).toString("base64");

    // Spy wrapper around real VizDoc to inspect docDesc forwarding, setLineWindow spans, and isFitMode() transitions
    const seenDocDescs = [];
    const recordedWindows = [];
    let mountedRibbon = null;
    const spyVizDoc = Object.assign({}, VizDoc, {
      createRegistry() {
        const reg = VizDoc.createRegistry();
        return Object.assign({}, reg, {
          getDisplayList(desc, raw) {
            seenDocDescs.push(desc);
            return reg.getDisplayList(desc, raw);
          },
        });
      },
      buildDisplayList(desc, raw) {
        seenDocDescs.push(desc);
        return VizDoc.buildDisplayList(desc, raw);
      },
      mountTileRibbon(container, opts) {
        const real = VizDoc.mountTileRibbon(container, opts);
        mountedRibbon = Object.assign({}, real, {
          setLineWindow(winArg) {
            recordedWindows.push(winArg);
            return real.setLineWindow(winArg);
          },
        });
        return mountedRibbon;
      },
    });

    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: spyVizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    // Configure realistic laid-out .src-table tbody (fixed rowH = 18px, clientHeight = 684px -> exact 38.0 visible lines!)
    const mainEl = doc.getElementById("reader-main");
    const ROW_H = 18;
    const BANNER_H = 120;
    const VIEW_H = 684; // 684 / 18 === 38.0 visible lines
    mainEl.clientHeight = VIEW_H;
    const mockTbody = {
      get offsetHeight() {
        const n = (mainEl.innerHTML.match(/<tr data-line="/g) || []).length;
        return n * ROW_H;
      },
      get children() {
        const n = (mainEl.innerHTML.match(/<tr data-line="/g) || []).length;
        return { length: n };
      },
      getBoundingClientRect() {
        return { top: BANNER_H - (mainEl.scrollTop || 0), left: 0, width: 800, height: this.offsetHeight };
      },
    };
    const origQuerySelector = mainEl.querySelector.bind(mainEl);
    mainEl.querySelector = (sel) => (sel === ".src-table tbody" ? mockTbody : origQuerySelector(sel));

    seenDocDescs.length = 0;
    await app.openReader("python/src/core/worker_8k.py", 1);
    assert.ok(mainEl.innerHTML.includes('class="src-table"'));
    assert.ok(mainEl.innerHTML.includes('<span class="tok-keyword">def</span>'));
    assert.ok(mainEl.innerHTML.includes('<span class="tok-title">ProcessRunner</span>'));
    assert.equal((mainEl.innerHTML.match(/<tr data-line="/g) || []).length, 1200);

    // Check docDesc forwarded extracted symbols to VizDoc (filter by reader id prefix to distinguish from mnemonic_wall thumbnails)
    const workerDesc = seenDocDescs.find((d) => d && String(d.id || "").startsWith("dossier:") && d.path === "python/src/core/worker_8k.py");
    assert.ok(workerDesc && Array.isArray(workerDesc.symbols) && workerDesc.symbols.length === 4, "makeDocDesc must forward symbols[] to VizDoc");

    // Check unified toolbar has Fit + zoom controls and ZERO TileRibbon/FitStrip jargon
    const minimapBar = doc.getElementById("reader-minimap-bar");
    const barSnapshot = minimapBar.children.map((c) => `${c.id}:${c.textContent}:${c.innerHTML}`).join(" ");
    assert.equal(barSnapshot.includes("TileRibbon"), false, "minimap toolbar must not display TileRibbon jargon");
    assert.equal(barSnapshot.includes("FitStrip"), false, "minimap toolbar must not display FitStrip jargon");
    const buildPySrc = fs.readFileSync(BUILD_DOSSIER_PY, "utf-8");
    assert.equal(buildPySrc.includes(">TileRibbon<"), false, "build_dossier.py must not render TileRibbon button");
    assert.equal(buildPySrc.includes(">FitStrip<"), false, "build_dossier.py must not render FitStrip button");
    assert.ok(buildPySrc.includes('id="reader-fit-btn"'), "build_dossier.py must render unified #reader-fit-btn");

    // Long 8,282-line file opens at compact 20% zoomed detail (not Fit)
    assert.equal(app.state.readerRailMode, "ribbon");
    assert.ok(mountedRibbon && typeof mountedRibbon.isFitMode === "function");
    assert.equal(mountedRibbon.isFitMode(), false);

    // Scroll through 1,200 -> 2,000 -> 2,800 infinite-scroll appends and verify span === 38.0 within < 0.05 lines ALWAYS!
    recordedWindows.length = 0;
    const scrollPositions = [0, BANNER_H, BANNER_H + 400 * ROW_H, BANNER_H + 1180 * ROW_H];
    for (const pos of scrollPositions) {
      mainEl.scrollHeight = BANNER_H + mockTbody.offsetHeight;
      mainEl.scrollTop = pos;
      mainEl.dispatchEvent({ type: "scroll" });
    }
    assert.equal((mainEl.innerHTML.match(/<tr data-line="/g) || []).length, 2000, "expected infinite-scroll append to 2,000 lines");

    mainEl.scrollHeight = BANNER_H + mockTbody.offsetHeight;
    mainEl.scrollTop = BANNER_H + 1980 * ROW_H;
    mainEl.dispatchEvent({ type: "scroll" });
    assert.equal((mainEl.innerHTML.match(/<tr data-line="/g) || []).length, 2800, "expected infinite-scroll append to 2,800 lines");

    mainEl.scrollHeight = BANNER_H + mockTbody.offsetHeight;
    mainEl.scrollTop = BANNER_H + 2400 * ROW_H;
    mainEl.dispatchEvent({ type: "scroll" });

    // Also verify EOF clamping keeps exact constant span [total - 38 + 1, total + 1)
    mainEl.scrollHeight = BANNER_H + mockTbody.offsetHeight;
    mainEl.scrollTop = BANNER_H + 9000 * ROW_H;
    mainEl.dispatchEvent({ type: "scroll" });
    const eofWin = recordedWindows[recordedWindows.length - 1];
    assert.ok(Math.abs(eofWin.bottomLine - 8283) < 0.05, `expected EOF bottomLine === 8283, got ${eofWin.bottomLine}`);

    assert.ok(recordedWindows.length >= 7, `expected >= 7 line-window updates, got ${recordedWindows.length}`);
    for (const w of recordedWindows) {
      assert.equal(w.totalLines, 8282);
      const span = w.bottomLine - w.topLine;
      assert.ok(
        Math.abs(span - 38.0) < 0.05,
        `viewport span drifted! expected 38.0 ± 0.05, got ${span.toFixed(4)} (top=${w.topLine}, bot=${w.bottomLine})`
      );
    }

    // Unified Fit toggle switches tileRibbon.isFitMode() cleanly, and clicking + exits Fit into detail
    const fitBtn = doc.getElementById("reader-fit-btn");
    const zoomInBtn = doc.getElementById("reader-zoom-in");
    fitBtn.dispatchEvent({ type: "click" });
    assert.equal(app.state.readerRailMode, "fit");
    assert.equal(mountedRibbon.isFitMode(), true);
    assert.equal(fitBtn.getAttribute("aria-pressed"), "true");
    assert.equal(doc.getElementById("reader-zoom-pct").textContent, "Fit");

    zoomInBtn.dispatchEvent({ type: "click" });
    assert.equal(app.state.readerRailMode, "ribbon");
    assert.equal(mountedRibbon.isFitMode(), false);
    assert.equal(fitBtn.getAttribute("aria-pressed"), "false");
    assert.equal(doc.getElementById("reader-zoom-pct").textContent, "20%");

    // Markdown file forwards headings[] to VizDoc and short file auto-activates Fit cleanly
    await app.openReader("docs/guide.md", 1);
    const mdDesc = seenDocDescs.find((d) => d && String(d.id || "").startsWith("dossier:") && d.path === "docs/guide.md");
    assert.ok(mdDesc && Array.isArray(mdDesc.headings) && mdDesc.headings.length >= 2, "makeDocDesc must forward headings[] to VizDoc");
    assert.equal(app.state.readerRailMode, "fit", "short file should auto-activate Fit cleanly");
    assert.equal(mountedRibbon.isFitMode(), true);

    app.closeReader();
    app.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("vz-et13: extractCodeCycleSccs & findRepresentativeCycleLoop compute deterministic SCCs, closed loops, and cap long rings", () => {
  const dossier = makeSyntheticDossier({ withOverlay: false });
  // Add a 3-file cycle (SCC #1: files 20 -> 21 -> 22 -> 20, plus shortcut 20 -> 22 & private-piercing)
  // and a 2-file cycle (SCC #2: files 30 <-> 31), keeping files 0..5 acyclic.
  dossier.files.push(
    { i: 20, path: "python/src/cycle/alpha.py", name: "alpha.py", dir: "python/src/cycle", packageId: "python", group: "python", zone: "core", role: "authored-source", category: "code", family: "python", colorLight: "#0285d5", colorDark: "#5caef3", loc: 340, physicalLoc: 380, bytes: 9200, symbolCount: 6, symbols: [], inCode: 2, outCode: 2, inAll: 2, outAll: 2, wsiCode: 3, wsoCode: 3, layerCode: 1, shellCode: "core", cycCode: 1, tangleIndex: 14, bornTs: 1766600000, modTs: 1766603600, commits: 8, exported: true, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Alpha cycle hub." },
    { i: 21, path: "python/src/cycle/beta.py", name: "beta.py", dir: "python/src/cycle", packageId: "python", group: "python", zone: "core", role: "authored-source", category: "code", family: "python", colorLight: "#0285d5", colorDark: "#5caef3", loc: 260, physicalLoc: 290, bytes: 7100, symbolCount: 4, symbols: [], inCode: 1, outCode: 1, inAll: 1, outAll: 1, wsiCode: 3, wsoCode: 3, layerCode: 1, shellCode: "core", cycCode: 1, tangleIndex: 10, bornTs: 1766600000, modTs: 1766603600, commits: 5, exported: true, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Beta cycle member." },
    { i: 22, path: "plugins/host/gamma.py", name: "gamma.py", dir: "plugins/host", packageId: "host-plugin", group: "plugins", zone: "plugin", role: "authored-source", category: "code", family: "python", colorLight: "#0285d5", colorDark: "#5caef3", loc: 190, physicalLoc: 220, bytes: 5400, symbolCount: 3, symbols: [], inCode: 2, outCode: 1, inAll: 2, outAll: 1, wsiCode: 3, wsoCode: 3, layerCode: 1, shellCode: "core", cycCode: 1, tangleIndex: 9, bornTs: 1766600000, modTs: 1766603600, commits: 4, exported: false, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "contract-only", complexityBalance: null, lead: "Gamma plugin member." },
    { i: 30, path: "typescript/src/loop/left.js", name: "left.js", dir: "typescript/src/loop", packageId: "typescript", group: "typescript", zone: "web", role: "authored-source", category: "code", family: "javascript", colorLight: "#b87408", colorDark: "#f0b443", loc: 180, physicalLoc: 205, bytes: 4800, symbolCount: 3, symbols: [], inCode: 1, outCode: 1, inAll: 1, outAll: 1, wsiCode: 2, wsoCode: 2, layerCode: 1, shellCode: "core", cycCode: 1, tangleIndex: 6, bornTs: 1766600000, modTs: 1766603600, commits: 3, exported: true, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Left JS loop." },
    { i: 31, path: "typescript/src/loop/right.js", name: "right.js", dir: "typescript/src/loop", packageId: "typescript", group: "typescript", zone: "web", role: "authored-source", category: "code", family: "javascript", colorLight: "#b87408", colorDark: "#f0b443", loc: 145, physicalLoc: 165, bytes: 3900, symbolCount: 2, symbols: [], inCode: 1, outCode: 1, inAll: 1, outAll: 1, wsiCode: 2, wsoCode: 2, layerCode: 1, shellCode: "core", cycCode: 1, tangleIndex: 6, bornTs: 1766600000, modTs: 1766603600, commits: 2, exported: true, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Right JS loop." }
  );
  dossier.edges.code.push(
    { f: 20, t: 21, k: "static-import", w: 1, cyc: 1, privatePiercing: false },
    { f: 21, t: 22, k: "static-import", w: 1, cyc: 1, privatePiercing: false },
    { f: 22, t: 20, k: "static-import", w: 1, cyc: 1, privatePiercing: true },
    { f: 20, t: 22, k: "uses_type", w: 1, cyc: 1, privatePiercing: false },
    { f: 30, t: 31, k: "static-import", w: 1, cyc: 1, privatePiercing: false },
    { f: 31, t: 30, k: "static-import", w: 1, cyc: 1, privatePiercing: false }
  );

  const sccs = DossierApp.extractCodeCycleSccs(dossier);
  assert.equal(sccs.length, 2);
  assert.equal(sccs[0].id, "code-scc-1");
  assert.equal(sccs[0].rank, 1);
  assert.equal(sccs[0].size, 3);
  assert.equal(sccs[0].edgeCount, 4);
  assert.deepEqual(sccs[0].packages, ["host-plugin", "python"]);
  // Highest intra-cycle degree file (alpha.py: deg 3, LOC 340 > gamma.py: deg 3, LOC 190 > beta.py: deg 2)
  assert.equal(sccs[0].files[0].path, "python/src/cycle/alpha.py");
  assert.equal(sccs[0].files[1].path, "plugins/host/gamma.py");
  assert.equal(sccs[0].files[2].path, "python/src/cycle/beta.py");

  assert.equal(sccs[1].id, "code-scc-2");
  assert.equal(sccs[1].rank, 2);
  assert.equal(sccs[1].size, 2);
  assert.equal(sccs[1].edgeCount, 2);
  assert.deepEqual(sccs[1].packages, ["typescript"]);

  // Shortest closed cycle loop from beta.py (21): 21 -> 22 -> 20 -> 21
  const betaLoop = DossierApp.findRepresentativeCycleLoop(sccs[0], 21);
  assert.deepEqual(betaLoop.map((f) => f.name), ["beta.py", "gamma.py", "alpha.py", "beta.py"]);
  // Shortest closed cycle loop from alpha.py (20): direct 2-hop cycle 20 -> 22 -> 20
  const alphaLoop = DossierApp.findRepresentativeCycleLoop(sccs[0], 20);
  assert.deepEqual(alphaLoop.map((f) => f.name), ["alpha.py", "gamma.py", "alpha.py"]);
  // Default focus picks highest-degree node in SCC #2
  const scc2Loop = DossierApp.findRepresentativeCycleLoop(sccs[1], null);
  assert.deepEqual(scc2Loop.map((f) => f.name), ["left.js", "right.js", "left.js"]);

  // Degenerate / acyclic graph returns []
  assert.deepEqual(DossierApp.extractCodeCycleSccs(makeSyntheticDossier({ withOverlay: false })), []);

  // Long 16-node directed ring caps cleanly at <= 13 records (12 display steps) while preserving closure [f0, ..., f0]
  const ringFiles = [];
  const ringEdges = [];
  for (let k = 0; k < 16; k++) {
    ringFiles.push({ i: k, path: `pkg/n${String(k).padStart(2, "0")}.py`, name: `n${k}.py`, packageId: "pkg", loc: 50 });
    ringEdges.push({ f: k, t: (k + 1) % 16, k: "imports", cyc: 1 });
  }
  const ringSccs = DossierApp.extractCodeCycleSccs({ files: ringFiles, edges: { code: ringEdges } });
  assert.equal(ringSccs.length, 1);
  assert.equal(ringSccs[0].size, 16);
  const ringLoop = DossierApp.findRepresentativeCycleLoop(ringSccs[0], 0);
  assert.ok(ringLoop.length <= 13, `expected capped loop length <= 13, got ${ringLoop.length}`);
  assert.equal(ringLoop[0].i, 0);
  assert.equal(ringLoop[ringLoop.length - 1].i, 0);
  assert.ok(ringLoop.omittedSteps > 0);
});

test("vz-et13: complexity_terrain badge/pill hit-test, Review Lens scroll/highlight, Terrain Legend, Cycle Inspector Popover, Modal & XSS safety", async () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossier({ withOverlay: true });
    const rawMap = JSON.parse(zlib.gunzipSync(Buffer.from(dossier.fileContentsGzB64, "base64")).toString("utf-8"));
    rawMap["python/src/cycle/alpha.py"] = "from cycle import beta\ndef run_alpha():\n    return beta.run_beta()\n";
    rawMap["python/src/cycle/beta.py"] = "from host import gamma\ndef run_beta():\n    return gamma.run_gamma()\n";
    rawMap["plugins/host/gamma.py"] = "from cycle import alpha\ndef run_gamma():\n    return alpha.run_alpha()\n";
    rawMap["typescript/src/loop/left.js"] = "import { r } from './right.js';\nexport const l = () => r();\n";
    rawMap["typescript/src/loop/right.js"] = "import { l } from './left.js';\nexport const r = () => l();\n";
    dossier.fileContentsGzB64 = zlib.gzipSync(Buffer.from(JSON.stringify(rawMap), "utf-8")).toString("base64");

    dossier.files.push(
      { i: 20, path: "python/src/cycle/alpha.py", name: "alpha.py", dir: "python/src/cycle", packageId: "python", group: "python", zone: "core", role: "authored-source", category: "code", family: "python", colorLight: "#0285d5", colorDark: "#5caef3", loc: 520, physicalLoc: 560, bytes: 14200, symbolCount: 8, symbols: [{ n: "run_alpha", k: "function", l: 2, e: 3 }], inCode: 2, outCode: 2, inAll: 2, outAll: 2, wsiCode: 3, wsoCode: 3, layerCode: 1, shellCode: "core", cycCode: 1, tangleIndex: 18, bornTs: 1766600000, modTs: 1766603600, commits: 11, exported: true, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Alpha cycle hub." },
      { i: 21, path: "python/src/cycle/beta.py", name: "beta.py", dir: "python/src/cycle", packageId: "python", group: "python", zone: "core", role: "authored-source", category: "code", family: "python", colorLight: "#0285d5", colorDark: "#5caef3", loc: 310, physicalLoc: 350, bytes: 8900, symbolCount: 5, symbols: [{ n: "run_beta", k: "function", l: 2, e: 3 }], inCode: 1, outCode: 1, inAll: 1, outAll: 1, wsiCode: 3, wsoCode: 3, layerCode: 1, shellCode: "core", cycCode: 1, tangleIndex: 10, bornTs: 1766600000, modTs: 1766603600, commits: 6, exported: true, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Beta cycle file." },
      { i: 22, path: "plugins/host/gamma.py", name: "gamma.py", dir: "plugins/host", packageId: "host-plugin", group: "plugins", zone: "plugin", role: "authored-source", category: "code", family: "python", colorLight: "#0285d5", colorDark: "#5caef3", loc: 240, physicalLoc: 270, bytes: 6500, symbolCount: 4, symbols: [{ n: "run_gamma", k: "function", l: 2, e: 3 }], inCode: 2, outCode: 1, inAll: 2, outAll: 1, wsiCode: 3, wsoCode: 3, layerCode: 1, shellCode: "core", cycCode: 1, tangleIndex: 11, bornTs: 1766600000, modTs: 1766603600, commits: 5, exported: false, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "contract-only", complexityBalance: null, lead: "Gamma plugin cycle file." },
      { i: 30, path: "typescript/src/loop/left.js", name: "left.js", dir: "typescript/src/loop", packageId: "typescript", group: "typescript", zone: "web", role: "authored-source", category: "code", family: "javascript", colorLight: "#b87408", colorDark: "#f0b443", loc: 185, physicalLoc: 210, bytes: 5100, symbolCount: 3, symbols: [{ n: "l", k: "function", l: 2, e: 2 }], inCode: 1, outCode: 1, inAll: 1, outAll: 1, wsiCode: 2, wsoCode: 2, layerCode: 1, shellCode: "core", cycCode: 1, tangleIndex: 6, bornTs: 1766600000, modTs: 1766603600, commits: 3, exported: true, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Left JS loop." },
      { i: 31, path: "typescript/src/loop/right.js", name: "right.js", dir: "typescript/src/loop", packageId: "typescript", group: "typescript", zone: "web", role: "authored-source", category: "code", family: "javascript", colorLight: "#b87408", colorDark: "#f0b443", loc: 160, physicalLoc: 180, bytes: 4200, symbolCount: 2, symbols: [{ n: "r", k: "function", l: 2, e: 2 }], inCode: 1, outCode: 1, inAll: 1, outAll: 1, wsiCode: 2, wsoCode: 2, layerCode: 1, shellCode: "core", cycCode: 1, tangleIndex: 6, bornTs: 1766600000, modTs: 1766603600, commits: 2, exported: true, isWrapper: false, isMonolith: false, schemaKeys: [], maturity: "alpha-verified", complexityBalance: null, lead: "Right JS loop." }
    );
    dossier.edges.code.push(
      { f: 20, t: 21, k: "static-import", w: 1, cyc: 1, privatePiercing: false },
      { f: 21, t: 22, k: "static-import", w: 1, cyc: 1, privatePiercing: false },
      { f: 22, t: 20, k: "static-import", w: 1, cyc: 1, privatePiercing: true },
      { f: 20, t: 22, k: "uses_type", w: 1, cyc: 1, privatePiercing: false },
      { f: 30, t: 31, k: "static-import", w: 1, cyc: 1, privatePiercing: false },
      { f: 31, t: 30, k: "static-import", w: 1, cyc: 1, privatePiercing: false }
    );
    dossier.kpis.codeCycles = 2;
    dossier.annotations.unshift({
      id: "code-cycles",
      scope: "cluster",
      targets: ["python/src/cycle/alpha.py", "python/src/cycle/beta.py", "plugins/host/gamma.py", "typescript/src/loop/left.js", "typescript/src/loop/right.js"],
      packages: ["python", "host-plugin", "typescript"],
      lineRange: null,
      posture: "boundary-friction",
      provenance: "measured",
      title: "2 circular code dependency SCC(s) across 5 file(s)",
      observation: "5 source files participate in 2 strongly connected cycles in the code import graph.",
      whyItMatters: "Circular dependencies blur package boundaries and widen change blast radius.",
      evidence: "2 code SCCs",
    });
    dossier.annotations.push({
      id: "h-doc-loop",
      scope: "cluster",
      targets: ["README.md", "docs/guide.md"],
      packages: ["docs"],
      lineRange: null,
      posture: "structural-note",
      provenance: "measured",
      title: "Pure code DAG (0 cycles); 1 Markdown link loop(s) isolated",
      observation: "Doc navigation ring.",
      whyItMatters: "Separated from code cycles.",
      evidence: "0 code cycles",
    });

    // 1. Direct complexity_terrain plate hitTest verification:
    const reg = PlateRegistry.createPlateRegistry();
    DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
    const terDef = reg.get("complexity_terrain");
    const layout = terDef.computeLayout(dossier, { showReviewLens: true, includeAllRoles: false }, { w: 800, h: 460, dpr: 1 });
    terDef.paintBase(createMockCtx(), layout, AtlasShell.DEFAULT_PALETTES.light);

    const cycAnnItem = layout.annItems.find((it) => it.annotation.id === "code-cycles");
    const nonCycAnnItem = layout.annItems.find((it) => it.annotation.id === "ann-essential");
    const docLoopAnnItem = layout.annItems.find((it) => it.annotation.id === "h-doc-loop");
    assert.ok(cycAnnItem && cycAnnItem.isCycleAnnotation === true);
    assert.ok(nonCycAnnItem && nonCycAnnItem.isCycleAnnotation === false);
    assert.ok(docLoopAnnItem && docLoopAnnItem.isCycleAnnotation === false, "doc-link loop with 0 code cycles must NOT be misclassified as a code cycle");
    assert.ok(cycAnnItem.badgeBox && cycAnnItem.showLabel && cycAnnItem.labelBox, "focal cycle annotation must record badgeBox & labelBox");

    // Clicking cycle annotation badge AND focal label pill both return annotation with isCycleAnnotation=true
    const badgeHit = terDef.hitTest(layout, cycAnnItem.badgeX, cycAnnItem.badgeY);
    assert.equal(badgeHit.type, "annotation");
    assert.equal(badgeHit.annotation.id, "code-cycles");
    assert.equal(badgeHit.isCycleAnnotation, true);

    const labelCx = cycAnnItem.labelBox.x + cycAnnItem.labelBox.w * 0.5;
    const labelCy = cycAnnItem.labelBox.y + cycAnnItem.labelBox.h * 0.5;
    // Even if a file glyph sits directly underneath the focal callout pill, cycle label pill wins!
    layout.pts.push({ f: dossier.files[0], x: labelCx, y: labelCy, r: 6, shape: "circle", primaryAnn: null, primaryAnnIndex: null });
    const labelHit = terDef.hitTest(layout, labelCx, labelCy);
    assert.equal(labelHit.type, "annotation");
    assert.equal(labelHit.annotation.id, "code-cycles");
    assert.equal(labelHit.isCycleAnnotation, true);
    layout.pts.pop();

    // Non-cycle annotation badge returns isCycleAnnotation=false
    const nonCycBadgeHit = terDef.hitTest(layout, nonCycAnnItem.badgeX, nonCycAnnItem.badgeY);
    assert.equal(nonCycBadgeHit.type, "annotation");
    assert.equal(nonCycBadgeHit.annotation.id, "ann-essential");
    assert.equal(nonCycBadgeHit.isCycleAnnotation, false);

    // Cycle file glyph returns isCycleFile=true; non-cycle file glyph returns isCycleFile=false
    const betaPt = layout.pts.find((p) => p.f.i === 21);
    const enginePt = layout.pts.find((p) => p.f.i === 0);
    assert.ok(betaPt && enginePt);
    const betaHit = terDef.hitTest(layout, betaPt.x, betaPt.y);
    assert.equal(betaHit.type, "file");
    assert.equal(betaHit.file.i, 21);
    assert.equal(betaHit.isCycleFile, true);
    const engineHit = terDef.hitTest(layout, enginePt.x, enginePt.y);
    assert.equal(engineHit.type, "file");
    assert.equal(engineHit.file.i, 0);
    assert.equal(engineHit.isCycleFile, false);

    // 2. Mount full dossier app & verify Band 3 Terrain Legend, Review Lens scroll/highlight & Cycle Inspector
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });

    // 2a. Verify Terrain Legend strip renders cleanly with shading & solid vs dashed box explanations
    const legendBar = doc.getElementById("terrain-legend-bar");
    const band3Html = doc.getElementById("band-complexity").innerHTML;
    assert.ok(legendBar, "Band 3 must render #terrain-legend-bar");
    assert.ok(band3Html.includes("terrain-density-ramp"), "Terrain legend must include density shading ramp swatch");
    assert.ok(band3Html.includes("Light &rarr; Dark = File density"));
    assert.ok(band3Html.includes("Solid box/halo = Single-file Review Lens callout"));
    assert.ok(band3Html.includes("Dashed box = Multi-file cluster"));
    assert.ok(band3Html.includes("Dashed lines = Quadrant dividers"));
    assert.ok(band3Html.includes("Dotted hollow = Post-cutoff"));

    // 2b. Verify cycle sidenote card includes `Inspect Cycle Links` trigger button while non-cycle notes (including h-doc-loop) do not
    const margList = doc.getElementById("marginalia-list");
    assert.ok(margList.innerHTML.includes('data-open-cycle-inspector="1"'));
    assert.ok(margList.innerHTML.includes("Inspect Cycle Links"));
    assert.equal((margList.innerHTML.match(/data-open-cycle-inspector="1"/g) || []).length, 1);

    // 2c. Clicking ANY numbered Review Lens badge or focal callout pill on inline Band 3 complexity_terrain
    //     scrolls smoothly to and highlights the matching Review Lens note — NEVER opens File Reader!
    const terrainCanvas = doc.getElementById("canvas-complexity_terrain");
    const readerBg = doc.getElementById("reader-bg");
    // Even if postureFilter currently hides essential-core, clicking its badge resets postureFilter and highlights it
    const band3 = doc.getElementById("band-complexity");
    const fakePostureBtn = doc.createElement("button");
    fakePostureBtn.setAttribute("data-posture", "boundary-friction");
    fakePostureBtn.closest = (sel) => (sel === "[data-posture]" ? fakePostureBtn : null);
    band3.dispatchEvent({ type: "click", target: fakePostureBtn });
    assert.equal(app.state.postureFilter, "boundary-friction");

    const margCol = doc.getElementById("marginalia-col");
    const margHead = doc.getElementById("marginalia-head");
    margHead.offsetHeight = 58;
    margCol.offsetTop = 3340;
    margCol.clientHeight = 584;
    margCol.scrollHeight = 1800;
    margCol.scrollTop = 900;
    const margScrollCalls = [];
    margCol.scrollTo = (arg) => {
      margScrollCalls.push(arg);
      if (arg && typeof arg.top === "number") margCol.scrollTop = arg.top;
    };
    margCol.getBoundingClientRect = () => ({ top: 200, bottom: 784, left: 800, right: 1160, width: 360, height: 584 });
    const attachNoteRects = () => {
      doc._marginNotes.forEach((n, idx) => {
        const rel = 62 + idx * 140;
        n.offsetTop = 3340 + rel; // simulate document.body offsetParent (pre-fix bug!)
        n.offsetHeight = 124;
        n.getBoundingClientRect = () => ({
          top: 200 + rel - (margCol.scrollTop || 0),
          bottom: 200 + rel - (margCol.scrollTop || 0) + 124,
          left: 800, right: 1160, width: 360, height: 124,
        });
      });
    };
    attachNoteRects();

    terrainCanvas.dispatchEvent({ type: "click", clientX: nonCycAnnItem.badgeX, clientY: nonCycAnnItem.badgeY });
    assert.equal(app.state.postureFilter, "all", "clicking a filtered-out annotation badge resets posture filter to reveal the note");
    assert.equal(readerBg.classList.contains("is-open"), false, "clicking a non-cycle annotation badge must NOT open File Reader");
    assert.equal(app.state.selectedAnnotationId, "ann-essential");
    attachNoteRects();
    const matchedEssential = doc._marginNotes.find((n) => n.getAttribute("data-ann-id") === "ann-essential");
    assert.ok(matchedEssential && matchedEssential.classList.contains("is-selected") && matchedEssential.classList.contains("is-active"));
    assert.equal(matchedEssential._scrollIntoViewCalls.length, 0, "must scroll marginaliaCol directly without jolting outer window via scrollIntoView");
    assert.ok(margScrollCalls.length >= 1, "must invoke marginaliaCol.scrollTo");

    // Simulate scrolled down to bottom (scrollTop=900) and click circled ① (code-cycles) -> must scroll marginaliaCol cleanly back to top (0), NEVER slamming to bottom!
    margCol.scrollTop = 900;
    margScrollCalls.length = 0;
    terrainCanvas.dispatchEvent({ type: "click", clientX: labelCx, clientY: labelCy });
    assert.equal(readerBg.classList.contains("is-open"), false, "clicking a cycle annotation callout pill must NOT open single-file Reader");
    assert.equal(app.state.selectedAnnotationId, "code-cycles");
    const matchedCycleNote = doc._marginNotes.find((n) => n.getAttribute("data-ann-id") === "code-cycles");
    assert.ok(matchedCycleNote && matchedCycleNote.classList.contains("is-selected") && matchedCycleNote.classList.contains("is-active"));
    assert.equal(matchedEssential.classList.contains("is-selected"), false, "previous note selection must clear");
    assert.equal(matchedCycleNote._scrollIntoViewCalls.length, 0, "must NOT use scrollIntoView on marginalia note");
    assert.equal(margScrollCalls.length, 1);
    assert.equal(margScrollCalls[0].behavior, "smooth");
    assert.equal(margScrollCalls[0].top, 0, "clicking circled ① must scroll marginaliaCol back to note ① at top=0 (not slam to bottom via body-relative offsetTop)");

    // 2c-ii. Verify Terrain Y-Axis radiogroup uses Mass (LOC) | Churn | Depth with strictly ONE active radio at a time (zero stale aria-pressed="true")
    assert.ok(band3Html.includes("Mass (LOC)"), "default Terrain Y-Axis label must read Mass (LOC), not Coupling");
    assert.ok(!band3Html.includes('data-terrain-yaxis="coupling" aria-pressed='), "Terrain Y-Axis must use aria-checked radio semantics, never stale aria-pressed");
    const yBtns = ["coupling", "churn", "depth"].map((id) => {
      const b = doc.createElement("button");
      b.setAttribute("data-terrain-yaxis", id);
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(id === "coupling"));
      if (id === "coupling") b.classList.add("is-active");
      return b;
    });
    const origBand3Qsa = band3.querySelectorAll.bind(band3);
    band3.querySelectorAll = (sel) => (sel === "[data-terrain-yaxis]" ? yBtns : origBand3Qsa(sel));
    const clickChurn = doc.createElement("button");
    clickChurn.setAttribute("data-terrain-yaxis", "churn");
    clickChurn.closest = (sel) => (sel === "[data-terrain-yaxis]" ? clickChurn : null);
    band3.dispatchEvent({ type: "click", target: clickChurn });
    assert.equal(app.state.terrainYAxis, "churn");
    assert.deepEqual(
      yBtns.map((b) => [b.getAttribute("data-terrain-yaxis"), b.classList.contains("is-active"), b.getAttribute("aria-checked"), b.getAttribute("aria-pressed")]),
      [
        ["coupling", false, "false", null],
        ["churn", true, "true", null],
        ["depth", false, "false", null],
      ],
      "switching Terrain Y-Axis to Churn must leave strictly 1 active radio button with zero stale aria-pressed"
    );
    // Return to Mass (LOC) so subsequent coordinate assertions use the initial layout
    const clickMass = doc.createElement("button");
    clickMass.setAttribute("data-terrain-yaxis", "coupling");
    clickMass.closest = (sel) => (sel === "[data-terrain-yaxis]" ? clickMass : null);
    band3.dispatchEvent({ type: "click", target: clickMass });
    assert.equal(app.state.terrainYAxis, "coupling");
    assert.deepEqual(
      yBtns.map((b) => [b.getAttribute("data-terrain-yaxis"), b.classList.contains("is-active"), b.getAttribute("aria-checked")]),
      [
        ["coupling", true, "true"],
        ["churn", false, "false"],
        ["depth", false, "false"],
      ]
    );

    // 2d. Clicking `Inspect Cycle Links ->` inside the cycle Review Lens sidenote opens #cycle-inspector-popover with SCC switcher tabs
    const fakeInspectBtn = doc.createElement("button");
    fakeInspectBtn.setAttribute("data-open-cycle-inspector", "1");
    fakeInspectBtn.setAttribute("data-ann-id", "code-cycles");
    fakeInspectBtn.closest = (sel) => (sel === "[data-open-cycle-inspector]" ? fakeInspectBtn : null);
    band3.dispatchEvent({ type: "click", target: fakeInspectBtn, stopPropagation() {} });

    const cycPop = doc.getElementById("cycle-inspector-popover");
    assert.ok(cycPop && cycPop.classList.contains("is-open"), "Inspect Cycle Links button must open #cycle-inspector-popover");
    assert.equal(cycPop.getAttribute("role"), "dialog");
    assert.equal(cycPop.getAttribute("aria-modal"), "true");
    assert.equal(cycPop.getAttribute("aria-labelledby"), "cycle-inspector-title");
    assert.ok(cycPop.innerHTML.includes("Cycle #1"));
    assert.ok(cycPop.innerHTML.includes("#1 (3f)") && cycPop.innerHTML.includes("#2 (2f)"), "multi-SCC switcher tabs must render");
    assert.ok(cycPop.innerHTML.includes("alpha.py") && cycPop.innerHTML.includes("beta.py") && cycPop.innerHTML.includes("gamma.py"));
    assert.ok(cycPop.innerHTML.includes("private-piercing"));

    // Switch SCC tab to #2 -> updates displayed files & links live!
    const fakeTab2 = doc.createElement("button");
    fakeTab2.setAttribute("data-cycle-scc-idx", "1");
    fakeTab2.closest = (sel) => (sel === "[data-cycle-scc-idx]" ? fakeTab2 : null);
    cycPop.dispatchEvent({ type: "click", target: fakeTab2 });
    assert.ok(cycPop.innerHTML.includes("Cycle #2"));
    assert.ok(cycPop.innerHTML.includes("left.js") && cycPop.innerHTML.includes("right.js"));
    assert.equal(cycPop.innerHTML.includes("alpha.py"), false, "switching to SCC #2 must replace SCC #1 files");

    app.closeCycleInspector();
    assert.equal(cycPop.classList.contains("is-open"), false);

    // 2e. Clicking a cycle file glyph (beta.py) on complexity_terrain opens #cycle-inspector-popover focused on beta.py (NOT single-file Reader!)
    terrainCanvas.dispatchEvent({ type: "click", clientX: betaPt.x, clientY: betaPt.y });
    assert.equal(readerBg.classList.contains("is-open"), false, "clicking a cycle file glyph must NOT jump directly to single-file Reader");
    assert.equal(cycPop.classList.contains("is-open"), true, "clicking a cycle file glyph must open #cycle-inspector-popover");
    assert.ok(cycPop.innerHTML.includes("Open beta.py"), "header must offer prominent Open <filename> button");
    assert.ok(cycPop.innerHTML.includes("Touching beta.py"), "edge filter toggle must appear for focused cycle file");
    assert.ok(cycPop.innerHTML.includes('data-cycle-open-file="python/src/cycle/beta.py"'));
    assert.ok(cycPop.innerHTML.includes('data-cycle-open-file="plugins/host/gamma.py"'));

    // Toggle edge filter to Touching beta.py -> shows only 2 edges touching beta.py (out of 4)
    const fakeFiltFocused = doc.createElement("button");
    fakeFiltFocused.setAttribute("data-cycle-edge-filter", "focused");
    fakeFiltFocused.closest = (sel) => (sel === "[data-cycle-edge-filter]" ? fakeFiltFocused : null);
    cycPop.dispatchEvent({ type: "click", target: fakeFiltFocused });
    assert.ok(cycPop.innerHTML.includes("Directed Cycle Links (2 of 4)"));

    // 2f. Clicking an individual file button in #cycle-inspector-popover opens the File Reader for that file,
    //     and closing the Reader via Escape leaves #cycle-inspector-popover open underneath!
    const fakeOpenGamma = doc.createElement("button");
    fakeOpenGamma.setAttribute("data-cycle-open-file", "plugins/host/gamma.py");
    fakeOpenGamma.closest = (sel) => (sel === "[data-cycle-open-file]" ? fakeOpenGamma : null);
    cycPop.dispatchEvent({ type: "click", target: fakeOpenGamma });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(readerBg.classList.contains("is-open"), true, "clicking a file button in Cycle Inspector must open File Reader");
    assert.ok(doc.getElementById("reader-head").innerHTML.includes("gamma.py"));
    assert.equal(cycPop.classList.contains("is-open"), true, "Cycle Inspector must stay open beneath File Reader");

    // Press Escape once -> closes Reader ONLY, leaving Cycle Inspector open!
    const dispatchDocKey = (key) => {
      const fns = doc._docListeners.get("keydown") || [];
      fns.forEach((fn) => fn({ key, target: doc.documentElement, preventDefault() {} }));
    };
    dispatchDocKey("Escape");
    assert.equal(readerBg.classList.contains("is-open"), false, "first Escape must close File Reader");
    assert.equal(cycPop.classList.contains("is-open"), true, "closing Reader must return to open Cycle Inspector");

    // Press Escape a second time -> closes Cycle Inspector!
    dispatchDocKey("Escape");
    assert.equal(cycPop.classList.contains("is-open"), false, "second Escape must close Cycle Inspector");
    assert.equal(cycPop.getAttribute("aria-hidden"), "true");

    // 2g. Full-Screen Focus Modal: clicking a cycle annotation badge opens #cycle-inspector-popover directly!
    app.openPlateModal("complexity_terrain");
    const modalCanvas = doc.getElementById("canvas-plate-modal");
    const modalLayout = terDef.computeLayout(dossier, { showReviewLens: true, includeAllRoles: false }, { w: 800, h: 460, dpr: 1 });
    const modalCycAnn = modalLayout.annItems.find((it) => it.annotation.id === "code-cycles");
    modalCanvas.dispatchEvent({ type: "click", clientX: modalCycAnn.badgeX, clientY: modalCycAnn.badgeY });
    assert.equal(cycPop.classList.contains("is-open"), true, "clicking cycle annotation badge inside Full-Screen Modal must open Cycle Inspector");
    assert.equal(readerBg.classList.contains("is-open"), false);
    // Escape closes Cycle Inspector first while Plate Modal stays open, then second Escape closes Plate Modal
    dispatchDocKey("Escape");
    assert.equal(cycPop.classList.contains("is-open"), false);
    assert.equal(doc.getElementById("plate-modal").classList.contains("is-open"), true);
    dispatchDocKey("Escape");
    assert.equal(doc.getElementById("plate-modal").classList.contains("is-open"), false);

    // 2h. Clicking a non-cycle file glyph (engine.py) on complexity_terrain STILL opens File Reader directly!
    terrainCanvas.dispatchEvent({ type: "click", clientX: enginePt.x, clientY: enginePt.y });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(cycPop.classList.contains("is-open"), false, "non-cycle file must not open Cycle Inspector");
    assert.equal(readerBg.classList.contains("is-open"), true, "non-cycle file must open File Reader directly");
    assert.ok(doc.getElementById("reader-head").innerHTML.includes("engine.py"));
    app.closeReader();
    app.dispose();
    assert.equal(doc._countGlobalListeners(), 0);

    // 3. XSS escaping & >40 edge cap + Show all button inside #cycle-inspector-popover
    const { doc: docXss, win: winXss } = createFakeDom();
    globalThis.document = docXss;
    globalThis.window = winXss;
    const xssDossier = makeSyntheticDossier({ withOverlay: false });
    const payload = '<img src=x onerror="alert(1)"><script>boom()</script>';
    // Build a 10-file clique (90 directed edges > 40 cap) with hostile names/paths/packages/edge kinds
    for (let k = 0; k < 10; k++) {
      xssDossier.files.push({
        i: 80 + k,
        path: `evil/${k}/${payload}.py`,
        name: `mod_${k}_${payload}.py`,
        dir: `evil/${k}`,
        packageId: `pkg_${payload}`,
        group: "evil",
        zone: "core",
        role: "authored-source",
        category: "code",
        family: "python",
        colorLight: "#0285d5",
        colorDark: "#5caef3",
        loc: 100 + k,
        physicalLoc: 110 + k,
        bytes: 2000,
        symbolCount: 2,
        symbols: [],
        inCode: 9,
        outCode: 9,
        inAll: 9,
        outAll: 9,
        wsiCode: 9,
        wsoCode: 9,
        layerCode: 1,
        shellCode: "core",
        cycCode: 1,
        tangleIndex: 20,
        bornTs: 1766600000,
        modTs: 1766603600,
        commits: 2,
        exported: true,
        isWrapper: false,
        isMonolith: false,
        schemaKeys: [],
        maturity: "alpha-verified",
        complexityBalance: null,
        lead: "",
      });
    }
    for (let a = 0; a < 10; a++) {
      for (let b = 0; b < 10; b++) {
        if (a === b) continue;
        xssDossier.edges.code.push({ f: 80 + a, t: 80 + b, k: `imp_${payload}`, cyc: 1, privatePiercing: false });
      }
    }
    const appXss = DossierApp.mount(xssDossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    assert.equal(appXss.openCycleInspector({ sccIdx: 0 }), true);
    const xssPop = docXss.getElementById("cycle-inspector-popover");
    assert.equal(xssPop.innerHTML.includes("<img src=x"), false, "hostile <img> must be escaped");
    assert.equal(xssPop.innerHTML.includes("<script>"), false, "hostile <script> must be escaped");
    assert.ok(xssPop.innerHTML.includes("&lt;img src=x"), "escaped filename payload must appear safely");
    assert.equal((xssPop.innerHTML.match(/class="cycle-edge-row/g) || []).length, 40, "edge list must cap initial render at 40 rows");
    assert.ok(xssPop.innerHTML.includes("Show all 90 links (+50 more)"));

    const fakeShowAll = docXss.createElement("button");
    fakeShowAll.setAttribute("data-cycle-show-all-edges", "1");
    fakeShowAll.closest = (sel) => (sel === "[data-cycle-show-all-edges]" ? fakeShowAll : null);
    xssPop.dispatchEvent({ type: "click", target: fakeShowAll });
    assert.equal((xssPop.innerHTML.match(/class="cycle-edge-row/g) || []).length, 90, "Show all must expand to all 90 cycle links");

    appXss.dispose();
    assert.equal(docXss._countGlobalListeners(), 0);

    // 4. Degenerate data fallback: file marked cycCode=1 with 0 actual code SCCs falls back cleanly to openReader
    const { doc: docDeg, win: winDeg } = createFakeDom();
    globalThis.document = docDeg;
    globalThis.window = winDeg;
    const degDossier = makeSyntheticDossier({ withOverlay: false });
    degDossier.files[0].cycCode = 1; // marked cyclic, yet edges.code has 0 SCCs
    const appDeg = DossierApp.mount(degDossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    const degLayout = terDef.computeLayout(degDossier, { showReviewLens: true, includeAllRoles: false }, { w: 800, h: 460, dpr: 1 });
    const degPt0 = degLayout.pts.find((p) => p.f.i === 0);
    docDeg.getElementById("canvas-complexity_terrain").dispatchEvent({ type: "click", clientX: degPt0.x, clientY: degPt0.y });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(docDeg.getElementById("reader-bg").classList.contains("is-open"), true, "degenerate cycCode=1 with 0 SCCs must fall back to File Reader");
    appDeg.dispose();
    assert.equal(docDeg._countGlobalListeners(), 0);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("CodeRiver PR Merge-Line & File-Lineage Overlay: toggle, cap select (25/100/250/500/All), rail hover, click-to-pin bar, file chips & merge-line dots open Reader, modal sync, and strict XSS escaping", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossierV3({ withGithubPulls: false });
    dossier.gitHistory.river.categorySeries = [
      { id: "code", name: "Authored Code", colorLight: "#0285d5", colorDark: "#5caef3", values: [720, 1650, 2400, 3556] },
      { id: "test", name: "Tests", colorLight: "#9055ce", colorDark: "#b386ec", values: [120, 340, 560, 780] },
      { id: "doc", name: "Docs", colorLight: "#0070b6", colorDark: "#2c98eb", values: [40, 60, 74, 84] },
    ];
    // Build 320 PRs so default cap (250) shows 250/320 and cap changes work across 25/100/250/500/All
    const realFilePath = dossier.files[0].path;
    const hostilePath = 'src/<img src=x onerror=alert(9)>.js';
    const prPaths = [realFilePath, hostilePath];
    const prCategories = ["code", "doc"];
    const prSubsystems = [dossier.files[0].subsystem || "core", "docs"];
    const prFileModT = [
      [0.1, 0.35, 0.6, 0.85],
      [0.15, 0.5, 0.85],
    ];
    const prs = Array.from({ length: 320 }, (_, i) => ({
      id: `pr-${i + 1}`,
      num: i + 1,
      shortId: `a${String(i).padStart(6, "0")}`,
      title: i === 271 ? '<script>alert("xss")</script> Critical PR' : `Feature PR #${i + 1}`,
      mergeTs: 1700000000 + i * 7200,
      mergeT: i === 271 ? 0.85 : (i / 319) * 0.8,
      commitT: i === 271 ? [0.72, 0.79, 0.85] : [Math.max(0, ((i - 1) / 319) * 0.8), (i / 319) * 0.8],
      commitCount: i === 271 ? 3 : 2,
      filesCount: i === 271 ? 42 : ((i % 10) + 1),
      ins: i === 271 ? 320 : 20,
      del: i === 271 ? 45 : 5,
      fileIds: i === 271 ? [0, 1] : [0],
    }));
    dossier.gitHistory.prLineage = {
      paths: prPaths,
      categories: prCategories,
      subsystems: prSubsystems,
      fileModT: prFileModT,
      prs,
    };

    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    // Give mock #hover-panel a realistic anchored box so TooltipDock's corridor guard doesn't cover the full 800x460 canvas
    const hoverPanelEl = doc.getElementById("hover-panel");
    hoverPanelEl.getBoundingClientRect = () => ({ left: 12, top: 12, right: 232, bottom: 132, width: 220, height: 120 });

    // 1. Defaults ON when prs.length > 0 with cap 250 and controls present ONLY in Band 1 flagship CodeRiver (no Band 6 duplicate)
    assert.equal(app.state.showRiverPrs, true);
    assert.equal(app.state.riverPrCap, 250);
    const band1 = doc.getElementById("band-overview");
    const band6 = doc.getElementById("band-evolution");
    assert.ok(band1.innerHTML.includes('data-river-prs-toggle="1"'));
    assert.ok(band1.innerHTML.includes('data-river-pr-cap="1"'));
    assert.ok(band1.innerHTML.includes("PRs · 250/320"));
    assert.equal(band6.innerHTML.includes('data-river-prs-toggle="1"'), false);
    assert.equal(band6.innerHTML.includes('data-river-pr-cap="1"'), false);
    for (const optVal of ["25", "50", "100", "250", "500", "all"]) {
      assert.ok(band1.innerHTML.includes(`value="${optVal}"`), `missing PR cap option ${optVal}`);
    }

    // 2. PR Cap selector updates state and toggle label cleanly
    const capSel = doc.getElementById("overview-river-pr-cap");
    capSel.setAttribute("data-river-pr-cap", "1");
    capSel.closest = (s) => (s === "[data-river-pr-cap]" ? capSel : null);
    for (const [val, expectedCap, expectedLbl] of [
      ["25", 25, "PRs · 25/320"],
      ["100", 100, "PRs · 100/320"],
      ["500", 500, "PRs · 320"],
      ["all", 0, "PRs · 320"],
      ["250", 250, "PRs · 250/320"],
    ]) {
      capSel.value = val;
      band1.dispatchEvent({ type: "change", target: capSel });
      assert.equal(app.state.riverPrCap, expectedCap);
      assert.equal(doc.getElementById("overview-river-prs-toggle").textContent, expectedLbl);
    }

    // 3. PR rail hover sets state.hoveredRiverPrId and paints active PR merge line + lineage arcs
    const ovCanvas = doc.getElementById("canvas-overview_river");
    const pr272X = 56 + 0.85 * (ovCanvas.clientWidth - 56 - 24);
    const prRailY = 38 + 9;
    const arcsBeforeHover = ovCanvas._ctx.ops.filter((op) => Array.isArray(op) && op[0] === "arc").length;
    const bezBeforeHover = ovCanvas._ctx.ops.filter((op) => Array.isArray(op) && op[0] === "bezierCurveTo").length;

    ovCanvas.dispatchEvent({ type: "mousemove", clientX: pr272X, clientY: prRailY });
    assert.equal(app.state.hoveredRiverPrId, "pr-272", "hovering PR #272 on rail must set hoveredRiverPrId");
    const arcsAfterHover = ovCanvas._ctx.ops.filter((op) => Array.isArray(op) && op[0] === "arc").length;
    const bezAfterHover = ovCanvas._ctx.ops.filter((op) => Array.isArray(op) && op[0] === "bezierCurveTo").length;
    assert.ok(arcsAfterHover > arcsBeforeHover + 5, "hovering PR must paint commit, file & past-mod dots");
    assert.ok(bezAfterHover > bezBeforeHover + 4, "hovering PR must paint backward curved lineage arcs");

    // Hover tooltip HTML must strictly escape hostile PR title & file path
    const htMeta = doc.getElementById("ht-meta");
    assert.ok(!htMeta.innerHTML.includes("<script>alert"), `unescaped PR title in TooltipDock: ${htMeta.innerHTML}`);
    assert.ok(!htMeta.innerHTML.includes("<img src=x"), `unescaped PR file path in TooltipDock: ${htMeta.innerHTML}`);

    // 4. Click-to-pin renders Pinned PR Lineage Bar in Band 1 and Focus Modal with escaped HTML
    ovCanvas.dispatchEvent({ type: "click", clientX: pr272X, clientY: prRailY, shiftKey: false });
    assert.equal(app.state.pinnedRiverPrId, "pr-272");
    const ovPinned = doc.getElementById("overview-river-pinned-pr");
    assert.equal(ovPinned.hidden, false);
    assert.ok(ovPinned.innerHTML.includes("PR #272"));
    assert.ok(ovPinned.innerHTML.includes("3 commits"));
    assert.ok(ovPinned.innerHTML.includes("+320"));
    assert.ok(ovPinned.innerHTML.includes("-45"));
    assert.ok(ovPinned.innerHTML.includes(`data-river-pr-file="${realFilePath}"`));
    assert.ok(!ovPinned.innerHTML.includes("<script>alert"), `unescaped PR title in Pinned PR Bar: ${ovPinned.innerHTML}`);
    assert.ok(!ovPinned.innerHTML.includes("<img src=x"), `unescaped PR file path in Pinned PR Bar: ${ovPinned.innerHTML}`);

    // 5. Clicking a rendered file dot directly along the merge line opens the Reader
    let hitFileDotY = null;
    for (let py = 60; py < ovCanvas.clientHeight - 36; py += 2) {
      ovCanvas.dispatchEvent({ type: "mousemove", clientX: pr272X, clientY: py });
      if (app.state.hoveredRiverPrFilePath === realFilePath) {
        hitFileDotY = py;
        break;
      }
    }
    assert.ok(hitFileDotY !== null, "expected to locate rendered modified-file dot along PR #272 merge line");
    ovCanvas.dispatchEvent({ type: "click", clientX: pr272X, clientY: hitFileDotY, shiftKey: false });
    assert.equal(doc.getElementById("reader-bg").classList.contains("is-open"), true, "clicking merge-line file dot must open Reader");
    assert.ok(doc.getElementById("reader-head").innerHTML.includes(realFilePath));
    app.closeReader();

    // 6. Hovering a pinned-bar file chip highlights only that file's lineage; clicking it opens Reader
    const fakeChip = doc.createElement("button");
    fakeChip.setAttribute("data-river-pr-file", realFilePath);
    fakeChip.closest = (s) => (s === "[data-river-pr-file]" ? fakeChip : null);
    band1.dispatchEvent({ type: "mouseover", target: fakeChip });
    assert.equal(app.state.hoveredRiverPrFilePath, realFilePath);
    band1.dispatchEvent({ type: "mouseout", target: fakeChip, relatedTarget: null });
    assert.equal(app.state.hoveredRiverPrFilePath, null);

    band1.dispatchEvent({ type: "click", target: fakeChip });
    assert.equal(doc.getElementById("reader-bg").classList.contains("is-open"), true, "clicking pinned PR file chip must open Reader");
    app.closeReader();

    // 7. Focus Modal synchronizes PR controls and Pinned PR Lineage Bar
    const fakeExpand = doc.createElement("button");
    fakeExpand.setAttribute("data-expand-view", "overview_river");
    fakeExpand.closest = (s) => (s === "[data-expand-view]" ? fakeExpand : null);
    band1.dispatchEvent({ type: "click", target: fakeExpand });
    const modalPinned = doc.getElementById("modal-river-pinned-pr");
    assert.ok(modalPinned && modalPinned.hidden === false && modalPinned.innerHTML.includes("PR #272"));
    const modalClose = doc.getElementById("plate-modal-close");
    if (modalClose) modalClose.dispatchEvent({ type: "click" });

    // 8. Toggling PRs off hides cap selector and pinned bar; toggling back on restores them cleanly
    const fakeToggle = doc.createElement("button");
    fakeToggle.setAttribute("data-river-prs-toggle", "1");
    fakeToggle.disabled = false;
    fakeToggle.closest = (s) => (s === "[data-river-prs-toggle]" ? fakeToggle : null);
    const ovOpsBeforeToggle = ovCanvas._ctx.ops.length;
    band1.dispatchEvent({ type: "click", target: fakeToggle });
    assert.equal(app.state.showRiverPrs, false);
    assert.equal(doc.getElementById("overview-river-pr-cap").disabled, true);
    assert.equal(doc.getElementById("overview-river-pr-cap").hidden, true);
    assert.equal(ovPinned.hidden, true);
    assert.ok(ovCanvas._ctx.ops.length > ovOpsBeforeToggle);

    band1.dispatchEvent({ type: "click", target: fakeToggle });
    assert.equal(app.state.showRiverPrs, true);
    assert.equal(doc.getElementById("overview-river-pr-cap").disabled, false);
    assert.equal(ovPinned.hidden, false);

    // 9. Unpin button clears pinnedRiverPrId and hides pinned bar
    const fakeUnpin = doc.createElement("button");
    fakeUnpin.setAttribute("data-river-pr-unpin", "1");
    fakeUnpin.closest = (s) => (s === "[data-river-pr-unpin]" ? fakeUnpin : null);
    band1.dispatchEvent({ type: "click", target: fakeUnpin });
    assert.equal(app.state.pinnedRiverPrId, null);
    assert.equal(ovPinned.hidden, true);

    app.dispose();
    assert.equal(doc._countGlobalListeners(), 0);

    // 10. Zero-PR repo disables toggle and hides cap select cleanly
    const { doc: docZero, win: winZero } = createFakeDom();
    globalThis.document = docZero;
    globalThis.window = winZero;
    const dossierZero = makeSyntheticDossierV3({ withGithubPulls: false });
    dossierZero.gitHistory.prLineage = { paths: [], categories: [], languages: [], subsystems: [], fileModT: [], prs: [] };
    const appZero = DossierApp.mount(dossierZero, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    assert.equal(appZero.state.showRiverPrs, false);
    assert.match(docZero.getElementById("band-overview").innerHTML, /id="overview-river-prs-toggle"[^>]*\bdisabled\b/);
    assert.match(docZero.getElementById("band-overview").innerHTML, /id="overview-river-pr-cap"[^>]*\bhidden\b/);
    appZero.dispose();
    assert.equal(docZero._countGlobalListeners(), 0);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("vz-yh13 UI chrome contract: zero forbidden meta-commentary, algorithm jargon, or hardcoded repo names in rendered Dossier UI", () => {
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossierV3({ withOverlay: true, withGithubPulls: true });
    // Ensure a package with a generic custom name renders verbatim without hardcoded rewrites
    dossier.packages.push({
      id: "demo-plugin",
      name: "Demo Host Plugin",
      dir: "plugins/demo",
      ecosystem: "plugin",
      maturity: "beta",
      sourceFiles: 3,
      sourceLoc: 240,
      testLoc: 60,
      entrypoints: [],
      exportedFiles: [],
      unexportedFiles: [],
    });

    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    app.applyViewPreset("all");
    app.openPlateModal("overview_river");

    const uiHtml = [
      doc.getElementById("dossier-deck").innerHTML,
      doc.getElementById("atlas-sidebar").innerHTML,
      doc.getElementById("band-overview").innerHTML,
      doc.getElementById("band-architecture").innerHTML,
      doc.getElementById("band-complexity").innerHTML,
      doc.getElementById("band-anatomy").innerHTML,
      doc.getElementById("band-dependencies").innerHTML,
      doc.getElementById("band-evolution").innerHTML,
      doc.getElementById("band-docs").innerHTML,
      doc.getElementById("dossier-footer").innerHTML,
      doc.getElementById("plate-modal").innerHTML,
    ].join("\n");

    const reg = PlateRegistry.createPlateRegistry();
    DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
    const plateTitles = reg.list().map((p) => p.title || "").join("\n");
    const buildPySrc = fs.readFileSync(BUILD_DOSSIER_PY, "utf8");
    const htmlShellMatch = buildPySrc.match(/return f"""<!DOCTYPE html>[\s\S]*?<\/html>\n"""/);
    const buildHtmlChrome = (htmlShellMatch ? htmlShellMatch[0] : "").replace(/<!--[\s\S]*?-->/g, "");
    const combinedChrome = `${uiHtml}\n${plateTitles}\n${buildHtmlChrome}`;

    const forbidden = [
      "OKLCH",
      "KPress",
      "VizDoc L1",
      "VizDoc Reader",
      "VizDoc File Reader",
      "VizDoc Preview",
      "Level-3",
      "fdu Semantic Summary",
      "metabrowser-atlas",
      "Vizz Atlas Plugin",
      "Tufte",
      "Strahler",
      "iTOL",
      "Squarified",
      "PCB / VLSI",
      "Manhattan",
      "Symbol-DNA",
      "live BFS",
      "Zero-jitter",
      "KDE contours",
      "(KDE)",
      "Schema vizz",
      "vizz.dossier/",
      "@vizz/web-kit",
    ];
    for (const bad of forbidden) {
      assert.equal(
        combinedChrome.includes(bad),
        false,
        `Forbidden UI meta-commentary string found in rendered Dossier chrome: ${JSON.stringify(bad)}`
      );
    }

    // Verify no hardcoded repo-specific rewrites exist in dossier_app.js source
    const appSrc = fs.readFileSync(path.join(WEB_KIT_DIR, "dossier_app.js"), "utf8");
    assert.equal(appSrc.includes("metabrowser-atlas"), false);
    assert.equal(appSrc.includes("Vizz Atlas Plugin"), false);

    app.closePlateModal();
    app.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("vz-d92v Card-Wall Non-Degradation: mnemonic_wall 120x92 code card with cached rawText renders >= 3 native >= 7.5px symbols at >= 4.5:1 contrast", () => {
  function parseFontPx(fontStr) {
    const m = String(fontStr || "").match(/(\d+(?:\.\d+)?)px/);
    return m ? Number(m[1]) : 0;
  }
  function parseRgba(str) {
    const s = String(str || "").trim();
    if (s.startsWith("#")) {
      const h = s.slice(1);
      if (h.length === 3) {
        return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16), 1];
      }
      if (h.length === 6) {
        return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
      }
    }
    const m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
    throw new Error(`Unparseable color: ${str}`);
  }
  function relLum(r, g, b) {
    const lin = (v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }
  function wcagContrast(fgStr, globalAlpha, bgHex) {
    const fg = parseRgba(fgStr);
    const bg = parseRgba(bgHex);
    const a = Math.max(0, Math.min(1, fg[3] * (globalAlpha == null ? 1 : globalAlpha)));
    const cr = fg[0] * a + bg[0] * (1 - a);
    const cg = fg[1] * a + bg[1] * (1 - a);
    const cb = fg[2] * a + bg[2] * (1 - a);
    const l1 = relLum(cr, cg, cb);
    const l2 = relLum(bg[0], bg[1], bg[2]);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function createDetailedCtx() {
    const texts = [];
    let drawImageCalls = 0;
    let saveDepth = 0;
    return {
      texts,
      get drawImageCalls() { return drawImageCalls; },
      getSaveDepth: () => saveDepth,
      globalAlpha: 1,
      fillStyle: "#000000",
      strokeStyle: "",
      lineWidth: 1,
      font: "12px sans-serif",
      textAlign: "left",
      textBaseline: "alphabetic",
      save() { saveDepth += 1; },
      restore() {
        saveDepth -= 1;
        if (saveDepth < 0) throw new Error("Unbalanced ctx.restore()");
      },
      setTransform() {},
      resetTransform() {},
      scale() {},
      translate() {},
      clearRect() {},
      fillRect() {},
      strokeRect() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      bezierCurveTo() {},
      arc() {},
      rect() {},
      clip() {},
      fill() {},
      stroke() {},
      setLineDash() {},
      measureText(t) {
        const px = parseFontPx(this.font) || 8;
        return { width: String(t || "").length * px * (/mono/i.test(this.font) ? 0.60 : 0.50) };
      },
      fillText(t, x, y) {
        texts.push({
          text: String(t),
          x,
          y,
          font: this.font,
          px: parseFontPx(this.font),
          fillStyle: this.fillStyle,
          globalAlpha: this.globalAlpha,
        });
      },
      drawImage() { drawImageCalls += 1; },
    };
  }

  const reg = PlateRegistry.createPlateRegistry();
  DossierPlates.registerDossierPlates(reg, { VizCanvas, VizDoc });
  const wallDef = reg.get("mnemonic_wall");

  const rawText = [
    "pub struct ScoreEngine {",
    "    pub limit: usize,",
    "}",
    "pub fn build_index(limit: usize) -> ScoreEngine {",
    "    ScoreEngine { limit }",
    "}",
    "pub fn compute_score(engine: &ScoreEngine) -> usize {",
    "    engine.limit * 2",
    "}",
    "pub fn format_summary(score: usize) -> String {",
    "    format!(\"{score}\")",
    "}",
  ].join("\n");

  const codeFile = {
    i: 1,
    path: "crates/core/src/score_engine.rs",
    name: "score_engine.rs",
    dir: "crates/core/src",
    packageId: "core",
    group: "core",
    zone: "core",
    role: "authored-source",
    category: "code",
    family: "rust",
    colorLight: "#0285d5",
    colorDark: "#5caef3",
    loc: 160,
    physicalLoc: 160,
    bytes: 4800,
    symbolCount: 4,
    symbols: [
      { n: "ScoreEngine", k: "struct", l: 1, e: 3 },
      { n: "build_index", k: "function", l: 4, e: 6 },
      { n: "compute_score", k: "function", l: 7, e: 9 },
      { n: "format_summary", k: "function", l: 10, e: 12 },
    ],
    inCode: 3,
    outCode: 1,
    inAll: 3,
    outAll: 1,
    wsiCode: 3,
    wsoCode: 1,
    layerCode: 0,
    shellCode: "core",
    cycCode: 0,
    tangleIndex: 2,
    bornTs: 1766600000,
    modTs: 1766600000,
    commits: 5,
    exported: true,
    isWrapper: false,
    isMonolith: false,
    schemaKeys: [],
    maturity: "production",
    complexityBalance: null,
    lead: "Scoring engine",
  };

  const dossier = {
    packages: [{ id: "core", name: "Core", dir: "crates/core", maturity: "production" }],
    roles: [{ id: "authored-source", colorLight: "#0285d5", colorDark: "#5caef3" }],
    docsCatalog: [],
    annotations: [],
    edges: { code: [], doc: [] },
    files: [codeFile],
  };
  const contentCache = new Map([[codeFile.path, rawText]]);
  const data = { dossier, contentCache, vizDocBudget: VizDoc.createSurfaceBudget() };
  const st = { colorAxis: "family", lodMode: "retina", viewZoom: 1, panX: 0, panY: 0, includeHarness: false, includeFixtures: false, showReviewLens: false };
  const layout = wallDef.computeLayout(data, st, { w: 420, h: 240, dpr: 1 });
  const card = layout.cards.find((c) => c.file.path === codeFile.path);
  assert.ok(card && card.kind === "code", "expected code specimen card");
  // Pin card geometry to exact 120x92 to verify non-degradation on standard specimen size with cached rawText
  card.w = 120;
  card.h = 92;

  for (const [modeName, pal, surfaceBg] of [
    ["light", AtlasShell.DEFAULT_PALETTES.light, "#ffffff"],
    ["dark", AtlasShell.DEFAULT_PALETTES.dark, "#1d2530"],
  ]) {
    const ctx = createDetailedCtx();
    wallDef.paintBase(ctx, layout, pal);
    assert.equal(ctx.getSaveDepth(), 0);
    assert.equal(ctx.drawImageCalls, 0, `${modeName}: code specimen card must render natively (zero downscaled drawImage FitStrip dust)`);

    const bodyTexts = ctx.texts.filter(
      (t) =>
        t.x >= card.x &&
        t.x <= card.x + card.w &&
        t.y >= card.y + 16 &&
        t.y <= card.y + card.h
    );
    const expectedSyms = ["ScoreEngine", "build_index", "compute_score", "format_summary"];
    const matchedSyms = bodyTexts.filter((t) => expectedSyms.some((nm) => t.text.startsWith(nm.slice(0, 6))));
    assert.ok(
      matchedSyms.length >= 3,
      `${modeName}: expected >= 3 native symbol labels on 120x92 card, got ${matchedSyms.length}: ${bodyTexts.map((t) => t.text).join(", ")}`
    );
    for (const sym of matchedSyms) {
      assert.ok(sym.px >= 7.5, `${modeName}: symbol "${sym.text}" font size ${sym.px}px < 7.5px`);
      const cr = wcagContrast(sym.fillStyle, sym.globalAlpha, surfaceBg);
      assert.ok(cr >= 4.5, `${modeName}: symbol "${sym.text}" contrast ${cr.toFixed(2)}:1 < 4.5:1`);
    }
  }
});

// ── Live Mode: On-Demand /api/file, Live Fontset Switcher, & CSP Auto-Boot ──

test("dossier_app live mode: fetches on-demand via window.AtlasContentProvider when fileContentsGzB64 is empty and caches results", async () => {
  const { doc, win } = createFakeDom();
  doc.defaultView = win;
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  const requestedPaths = [];
  const liveFiles = {
    "python/src/core/engine.py": "def run_engine(limit=10):\n    return limit * 2\n",
    "README.md": "# Live README\n\nLoaded on demand via AtlasContentProvider.\n",
  };
  win.AtlasContentProvider = async (relPath) => {
    requestedPaths.push(relPath);
    return Object.prototype.hasOwnProperty.call(liveFiles, relPath) ? liveFiles[relPath] : null;
  };
  win.__VIZZ_LIVE_API__ = "/api";

  try {
    const dossier = makeSyntheticDossier({ withOverlay: false });
    dossier.fileContentsGzB64 = "";

    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell,
      vizCanvas: VizCanvas,
      tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry,
      vizDoc: VizDoc,
      codeRiver: CodeRiver,
      dossierPlates: DossierPlates,
    });

    await app.openReader("python/src/core/engine.py", 1);
    const readerHtml = doc.getElementById("reader-main").innerHTML;
    const readerPlain = readerHtml.replace(/<[^>]+>/g, "");
    assert.ok(readerHtml.includes("run_engine"), "expected fetched source inside Source Reader");
    assert.ok(readerPlain.includes("limit * 2"), "expected exact live file body in Source Reader");
    assert.ok(
      readerHtml.includes('<span class="tok-number">2</span>'),
      "expected syntax-highlighted tokens in live Source Reader"
    );
    assert.equal(
      requestedPaths.filter((p) => p === "python/src/core/engine.py").length,
      1,
      "expected single on-demand fetch for engine.py"
    );

    // Re-opening the same file serves straight from contentLoader LRU cache (no duplicate fetch)
    app.closeReader();
    await app.openReader("python/src/core/engine.py", 2);
    assert.equal(
      requestedPaths.filter((p) => p === "python/src/core/engine.py").length,
      1,
      "cached file must not trigger a second AtlasContentProvider fetch"
    );

    // Offline standalone mode (no AtlasContentProvider, no __VIZZ_LIVE_API__) hides live fontset selector
    assert.equal(doc.getElementById("sel-fontset"), null, "fontset selector stays hidden without VizzLiveFonts");
    assert.equal(doc.getElementById("dossier-fontset-slot").hidden, true);

    app.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("dossier_app offline mode: reads embedded fileContentsGzB64 without calling fetch and omits fontset selector", async () => {
  const { doc, win } = createFakeDom();
  doc.defaultView = win;
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("Offline dossier must never invoke fetch");
  };
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossier({ withOverlay: false });
    assert.ok(dossier.fileContentsGzB64.length > 0);
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell,
      vizCanvas: VizCanvas,
      tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry,
      vizDoc: VizDoc,
      codeRiver: CodeRiver,
      dossierPlates: DossierPlates,
    });

    await app.openReader("python/src/core/engine.py", 3);
    const readerHtml = doc.getElementById("reader-main").innerHTML;
    assert.ok(readerHtml.includes("run_engine"), "expected offline embedded source in Source Reader");
    assert.equal(fetchCalls, 0, "offline mode must never call fetch");
    assert.equal(doc.getElementById("sel-fontset"), null, "offline mode must not mount #sel-fontset");
    assert.equal(doc.getElementById("dossier-fontset-slot").hidden, true);

    app.dispose();
  } finally {
    if (prevFetch === undefined) delete globalThis.fetch; else globalThis.fetch = prevFetch;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("dossier_app live fontset switcher: mounts #sel-fontset when window.VizzLiveFonts is present, swaps fontset, and repaints plates", async () => {
  const { doc, win } = createFakeDom();
  doc.defaultView = win;
  doc.documentElement.setAttribute("data-app-font", "public");

  // Provide a <link id="vizz-fontset-css"> node so stylesheet updates are observable
  const linkEl = doc.createElement("link");
  linkEl.id = "vizz-fontset-css";
  linkEl.setAttribute("href", "/api/fonts/fontsets/public.css?v=v1");
  doc._byId.set("vizz-fontset-css", linkEl);

  const fontsetsPayload = {
    default: "public",
    active: "public",
    fontsets: [
      { id: "public", label: "Public", status: "cached", cssUrl: "/api/fonts/fontsets/public.css?v=v1" },
      { id: "kpress", label: "KPress", status: "cached", cssUrl: "/api/fonts/fontsets/kpress.css?v=v2" },
      { id: "plex", label: "Plex", status: "not_cached", cssUrl: "/api/fonts/fontsets/plex.css?v=v3" },
      { id: "system", label: "System", status: "system", cssUrl: "/api/fonts/fontsets/system.css?v=v4" },
    ],
  };
  const appliedSwitches = [];
  win.VizzLiveFonts = {
    storageKey: "vizz-fontset",
    async load() {
      return fontsetsPayload;
    },
    getCurrent() {
      return doc.documentElement.getAttribute("data-app-font") || "public";
    },
    apply(id, persist) {
      appliedSwitches.push({ id, persist });
      doc.documentElement.setAttribute("data-app-font", id);
      const meta = fontsetsPayload.fontsets.find((f) => f.id === id);
      if (meta) linkEl.setAttribute("href", meta.cssUrl);
      const nextEpoch = (win.__metabrowserFontEpoch || 0) + 1;
      win.__metabrowserFontEpoch = nextEpoch;
      const listeners = doc._winListeners.get("vizz:fontset-change") || [];
      listeners.forEach((fn) => fn({ type: "vizz:fontset-change", detail: { id, epoch: nextEpoch } }));
      return true;
    },
  };

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const dossier = makeSyntheticDossier({ withOverlay: false });
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell,
      vizCanvas: VizCanvas,
      tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry,
      vizDoc: VizDoc,
      codeRiver: CodeRiver,
      dossierPlates: DossierPlates,
    });
    // Allow liveFonts.load() microtask to resolve
    await Promise.resolve();
    await Promise.resolve();

    const slot = doc.getElementById("dossier-fontset-slot");
    const sel = doc.getElementById("sel-fontset");
    assert.ok(sel, "expected #sel-fontset to mount when window.VizzLiveFonts is present");
    assert.equal(slot.hidden, false, "expected #dossier-fontset-slot to unhide");
    assert.equal(sel.value, "public");
    assert.equal(sel.children.length, 4);
    assert.equal(sel.children[2].value, "plex");
    assert.equal(sel.children[2].disabled, true, "uncached fontset option must be disabled");

    const statsBefore = app.getPlateStats();
    const archDrawsBefore = statsBefore.arch_blueprint ? statsBefore.arch_blueprint.baseMisses : 0;

    // Switch live to KPress -> calls VizzLiveFonts.apply, updates data-app-font + link href, bumps epoch, repaints plates
    sel.value = "kpress";
    sel.dispatchEvent({ type: "change", target: sel });

    assert.deepEqual(appliedSwitches, [{ id: "kpress", persist: true }]);
    assert.equal(doc.documentElement.getAttribute("data-app-font"), "kpress");
    assert.equal(linkEl.getAttribute("href"), "/api/fonts/fontsets/kpress.css?v=v2");
    assert.equal(win.__metabrowserFontEpoch, 1);

    const statsAfter = app.getPlateStats();
    const archDrawsAfter = statsAfter.arch_blueprint ? statsAfter.arch_blueprint.baseMisses : 0;
    assert.ok(
      archDrawsAfter > archDrawsBefore,
      `expected Canvas2D arch_blueprint to repaint on fontset change (${archDrawsBefore} -> ${archDrawsAfter})`
    );

    app.dispose();
    assert.equal(doc._countGlobalListeners(), 0, "dispose() must remove all listeners cleanly");
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("dossier_app live CSP auto-boot: mounts automatically from <script id='dossier-data' type='application/json'>", () => {
  const { doc, win } = createFakeDom();
  doc.defaultView = win;
  const dossier = makeSyntheticDossier({ withOverlay: false });
  dossier.fileContentsGzB64 = "";
  const dataEl = doc.createElement("script");
  dataEl.id = "dossier-data";
  dataEl.textContent = JSON.stringify(dossier);
  doc._byId.set("dossier-data", dataEl);

  const sandbox = {
    window: win,
    document: doc,
    console,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    RegExp,
    Promise,
    JSON,
    Date,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    encodeURIComponent,
    decodeURIComponent,
    setTimeout,
    clearTimeout,
    AtlasShell,
    VizCanvas,
    TooltipDock,
    PlateRegistry,
    VizDoc,
    CodeRiver,
    VizzDossierPlates: DossierPlates,
  };
  win.AtlasShell = AtlasShell;
  win.VizCanvas = VizCanvas;
  win.TooltipDock = TooltipDock;
  win.PlateRegistry = PlateRegistry;
  win.VizDoc = VizDoc;
  win.CodeRiver = CodeRiver;
  win.VizzDossierPlates = DossierPlates;

  vm.runInNewContext(fs.readFileSync(path.join(WEB_KIT_DIR, "dossier_app.js"), "utf-8"), sandbox);

  assert.equal(win.__VIZZ_DOSSIER_MOUNTED__, true, "expected dossier_app.js to auto-mount from #dossier-data");
  assert.ok(doc.getElementById("dossier-deck").innerHTML.includes("demo-repo"));
  assert.ok(doc.getElementById("band-overview").innerHTML.length > 0);
});

// ── Band 08 · Supply Chain (Phase 5: vz-gauy) Contract Tests ──────────────

function makeSyntheticExternalDeps({ injectXss = false } = {}) {
  const xss = injectXss ? `<img src=x onerror="alert(1)"><script>xss()</script>` : "";
  const serdePurl = "pkg:cargo/serde@1.0.210";
  const vulnPurl = "pkg:pypi/requests@2.31.0";
  const leanPurl = "pkg:github/leanprover-community/batteries@0123456789abcdef0123456789abcdef01234567";
  const advId = injectXss ? `GHSA-xss-${xss}` : "GHSA-test-9999-xxxx";
  return {
    schema: "vizz.deps/1",
    generatedAt: "2026-12-31T18:00:00Z",
    repoName: "demo-repo",
    ecosystems: ["cargo", "pypi", "npm", "lean"],
    lockfiles: ["Cargo.lock", "uv.lock", "pnpm-lock.yaml", "lake-manifest.json"],
    roots: ["pkg:cargo/demo-root@0.1.0"],
    nodes: {
      "pkg:cargo/demo-root@0.1.0": {
        purl: "pkg:cargo/demo-root@0.1.0",
        ecosystem: "cargo",
        name: "demo-root",
        version: "0.1.0",
        isRoot: true,
        isWorkspace: true,
        depth: 0,
        runtimeReachable: true,
        scopes: [],
        inDegree: 0,
        outDegree: 3,
        exclusiveSubtreeNodes: 0,
        exclusiveSubtreeBytes: 0,
        activePlatform: true,
        licenses: ["MIT"],
        advisoryIds: [],
      },
      [serdePurl]: {
        purl: serdePurl,
        ecosystem: "cargo",
        name: injectXss ? `serde${xss}` : "serde",
        version: "1.0.210",
        latestVersion: "1.0.217",
        isRoot: false,
        isWorkspace: false,
        depth: 1,
        runtimeReachable: true,
        scopes: ["runtime"],
        inDegree: 1,
        outDegree: 0,
        exclusiveSubtreeNodes: 1,
        exclusiveSubtreeBytes: 120000,
        artifactBytes: 120000,
        activePlatformBytes: 120000,
        activePlatform: true,
        releaseAgeDays: 42,
        licenses: ["MIT OR Apache-2.0"],
        scorecardScore: 8.1,
        advisoryIds: [],
      },
      [vulnPurl]: {
        purl: vulnPurl,
        ecosystem: "pypi",
        name: "requests",
        version: "2.31.0",
        isRoot: false,
        isWorkspace: false,
        depth: 1,
        runtimeReachable: true,
        scopes: ["runtime"],
        inDegree: 1,
        outDegree: 0,
        exclusiveSubtreeNodes: 2,
        exclusiveSubtreeBytes: 98000,
        artifactBytes: 98000,
        activePlatformBytes: 98000,
        activePlatform: true,
        releaseAgeDays: 5,
        licenses: ["Apache-2.0"],
        scorecardScore: 6.4,
        advisoryIds: [advId],
      },
      [leanPurl]: {
        purl: leanPurl,
        ecosystem: "lean",
        name: "batteries",
        version: "0123456789abcdef0123456789abcdef01234567",
        leanToolchain: "leanprover/lean4:v4.14.0",
        isRoot: false,
        isWorkspace: false,
        depth: 1,
        runtimeReachable: true,
        scopes: ["runtime"],
        inDegree: 1,
        outDegree: 0,
        exclusiveSubtreeNodes: 1,
        exclusiveSubtreeBytes: 45000,
        activePlatform: true,
        releaseAgeDays: 30,
        licenses: ["Apache-2.0"],
        advisoryIds: [],
      },
    },
    edges: [
      { source: "pkg:cargo/demo-root@0.1.0", target: serdePurl, scope: "runtime" },
      { source: "pkg:cargo/demo-root@0.1.0", target: vulnPurl, scope: "runtime" },
      { source: "pkg:cargo/demo-root@0.1.0", target: leanPurl, scope: "runtime" },
    ],
    advisories: {
      [advId]: {
        id: advId,
        severity: injectXss ? `HIGH${xss}` : "HIGH",
        summary: injectXss ? `Hostile summary ${xss}` : "Credential leak on cross-origin redirect",
        aliases: ["CVE-2026-99999"],
        fixedVersions: ["2.32.3"],
      },
    },
    metrics: {
      externalNodes: 3,
      workspaceNodes: 1,
      runtimeNodes: 3,
      devOnlyNodes: 0,
      buildOnlyNodes: 0,
      duplicateVersionsCount: 0,
      peerSplitsCount: 0,
      coolOffWindowDays: 14,
      coolOffViolationsCount: 1,
      totalActivePlatformBytes: 263000,
      totalLockfileBytes: 263000,
      cycles: [],
      leanToolchains: ["leanprover/lean4:v4.14.0"],
      cveSummary: {
        uniqueAdvisories: 1,
        affectedPackagesRuntime: 1,
      },
    },
  };
}

test("Band 08 Supply Chain backwards compatibility: without externalDeps, ATLAS_BANDS (7), ATLAS_VIEWS (22), sidebar, nav, and buildSearchIndex stay unchanged", () => {
  const dossier = makeSyntheticDossier({ withOverlay: true });

  assert.equal(DossierApp.ATLAS_BANDS.length, 7);
  assert.equal(DossierApp.ATLAS_VIEWS.length, 22);
  assert.equal(DossierApp.hasExternalDeps(dossier), false);
  assert.equal(DossierApp.hasExternalDeps({ ...dossier, externalDeps: null }), false);
  assert.equal(DossierApp.hasExternalDeps({ ...dossier, externalDeps: {} }), false);
  assert.equal(DossierApp.hasExternalDeps({ ...dossier, externalDeps: { schema: "vizz.deps/999" } }), false);
  assert.equal(DossierApp.getActiveBands(dossier).length, 7);
  assert.equal(DossierApp.getActiveViews(dossier).length, 22);

  const idx = DossierApp.buildSearchIndex(dossier);
  assert.equal(idx.filter((x) => x.type === "package").length, 0);
  assert.equal(idx.filter((x) => x.type === "advisory").length, 0);
  assert.equal(idx.some((x) => x.type === "view" && x.viewId === "supply_chain_deps"), false);

  const { doc, win } = createFakeDom();
  // Even if a pre-existing #band-supply-chain shell section is present in DOM, it stays hidden without externalDeps
  const preExisting = doc.createElement("section");
  preExisting.id = "band-supply-chain";
  preExisting.innerHTML = "<p>stale</p>";
  doc._byId.set("band-supply-chain", preExisting);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;
  try {
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver, dossierPlates: DossierPlates,
    });
    assert.equal(doc.getElementById("dossier-deck").innerHTML.includes("#band-supply-chain"), false);
    assert.equal(doc.getElementById("atlas-sidebar").innerHTML.includes("supply_chain_deps"), false);
    assert.ok(doc.getElementById("atlas-sidebar").innerHTML.includes("9 / 22 open"));
    assert.equal(preExisting.hidden, true);
    assert.equal(preExisting.innerHTML, "");
    assert.equal(app.getDepsHandle(), null);

    app.dispose();
    assert.equal(doc._countGlobalListeners(), 0);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Band 08 Supply Chain: active bands/views and unified ⌘K buildSearchIndex include external packages & advisories with strict XSS escaping", () => {
  const dossier = makeSyntheticDossier({ withOverlay: true });
  dossier.externalDeps = makeSyntheticExternalDeps({ injectXss: false });

  // Static exports remain 7 bands / 22 views for backwards compatibility
  assert.equal(DossierApp.ATLAS_BANDS.length, 7);
  assert.equal(DossierApp.ATLAS_VIEWS.length, 22);
  assert.equal(DossierApp.hasExternalDeps(dossier), true);

  const activeBands = DossierApp.getActiveBands(dossier);
  const activeViews = DossierApp.getActiveViews(dossier);
  assert.equal(activeBands.length, 8);
  assert.deepEqual(activeBands[7], {
    id: "band-supply-chain",
    label: "08 · Supply Chain",
    navLabel: "Supply Chain",
  });
  assert.equal(activeViews.length, 23);
  assert.deepEqual(activeViews[22], {
    id: "supply_chain_deps",
    bandId: "band-supply-chain",
    title: "Third-Party Dependencies & Supply Chain",
    shortSub: "Cargo · PyPI · npm · Lean · CVEs · Cool-off",
    defaultOpen: true,
    kind: "dom",
    plateId: null,
  });

  const idx = DossierApp.buildSearchIndex(dossier, { depsApp: DepsApp });
  const pkgs = idx.filter((x) => x.type === "package");
  const advs = idx.filter((x) => x.type === "advisory");
  assert.equal(pkgs.length, 4);
  assert.equal(advs.length, 1);
  assert.equal(idx.some((x) => x.type === "view" && x.viewId === "supply_chain_deps"), true);
  assert.equal(idx.some((x) => x.type === "license"), false);

  const serdeHits = DossierApp.searchDossier(idx, "serde", 10);
  assert.equal(serdeHits[0].type, "package");
  assert.equal(serdeHits[0].purl, "pkg:cargo/serde@1.0.210");

  const advHits = DossierApp.searchDossier(idx, "GHSA-test-9999-xxxx", 10);
  assert.equal(advHits[0].type, "advisory");
  assert.equal(advHits[0].advisoryId, "GHSA-test-9999-xxxx");
  assert.equal(advHits[0].purl, "pkg:pypi/requests@2.31.0");

  // XSS escaping in ⌘K result rendering
  const xssDossier = makeSyntheticDossier({ withOverlay: true });
  xssDossier.externalDeps = makeSyntheticExternalDeps({ injectXss: true });
  const { doc, win } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;
  try {
    const spyDepsApp = {
      buildDepsSearchIndex: DepsApp.buildDepsSearchIndex,
      mountDepsWorkbench: () => ({ repaint() {}, selectPackage() {}, updatePayload() {}, openCycles() {}, dispose() {} }),
    };
    const app = DossierApp.mount(xssDossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver,
      dossierPlates: DossierPlates, depsApp: spyDepsApp,
    });
    const cmdkInput = doc.getElementById("cmdk-input");
    cmdkInput.value = "xss";
    cmdkInput.dispatchEvent({ type: "input" });
    const resultsHtml = doc.getElementById("cmdk-results").innerHTML;
    assert.ok(resultsHtml.includes("search-kind is-package") || resultsHtml.includes("search-kind is-advisory"));
    assert.equal(resultsHtml.includes("<script>"), false, "⌘K must escape <script> in externalDeps");
    assert.equal(resultsHtml.includes("<img "), false, "⌘K must escape <img> in externalDeps");
    assert.ok(resultsHtml.includes("&lt;script&gt;xss()&lt;/script&gt;"));

    app.dispose();
    assert.equal(doc._countGlobalListeners(), 0);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Band 08 Supply Chain mount lifecycle: dynamic DOM insertion, spy mountDepsWorkbench opts, theme repaint, ⌘K jump, live refresh & leak-free dispose/remount", async () => {
  const dossier = makeSyntheticDossier({ withOverlay: true });
  dossier.externalDeps = makeSyntheticExternalDeps();

  const { doc, win } = createFakeDom();
  // Wire real parent-child order inside #dossier-page so insertBefore after #band-docs is verified
  const pageEl = doc.getElementById("dossier-page");
  const docsBand = doc.getElementById("band-docs");
  const footerEl = doc.getElementById("dossier-footer");
  pageEl.appendChild(docsBand);
  pageEl.appendChild(footerEl);
  Object.defineProperty(docsBand, "nextSibling", {
    configurable: true,
    get() {
      const i = pageEl.children.indexOf(docsBand);
      return i >= 0 ? pageEl.children[i + 1] || null : null;
    },
  });
  pageEl.insertBefore = (node, ref) => {
    node.parentNode = pageEl;
    const idx = ref ? pageEl.children.indexOf(ref) : -1;
    if (idx >= 0) pageEl.children.splice(idx, 0, node);
    else pageEl.children.push(node);
    if (node.id) doc._byId.set(node.id, node);
    return node;
  };

  // Simulate live `vizz serve --deps` where BOTH __VIZZ_LIVE_API__ and AtlasContentProvider are set
  win.__VIZZ_LIVE_API__ = "/api";
  win.AtlasContentProvider = async () => null;

  const mountCalls = [];
  const repaintCalls = [];
  const selectedPurls = [];
  const updatedPayloads = [];
  let disposeCount = 0;

  const spyDepsApp = {
    buildDepsSearchIndex: DepsApp.buildDepsSearchIndex,
    mountDepsWorkbench(mountEl, payload, opts) {
      mountCalls.push({ mountEl, payload, opts });
      return {
        repaint() { repaintCalls.push("repaint"); },
        selectPackage(purl) { selectedPurls.push(purl); },
        updatePayload(nextPayload) { updatedPayloads.push(nextPayload); },
        openCycles() {},
        dispose() { disposeCount += 1; },
      };
    },
  };

  const refreshedExternalDeps = makeSyntheticExternalDeps();
  refreshedExternalDeps.advisories = {};
  refreshedExternalDeps.nodes["pkg:pypi/requests@2.31.0"].advisoryIds = [];
  refreshedExternalDeps.metrics.cveSummary = { uniqueAdvisories: 0, affectedPackagesRuntime: 0 };

  const fetchRequests = [];
  const mockFetch = async (url, init) => {
    fetchRequests.push({ url, method: init && init.method });
    return { ok: true, status: 200, json: async () => refreshedExternalDeps };
  };

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;
  try {
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver,
      dossierPlates: DossierPlates, depsApp: spyDepsApp, fetchFn: mockFetch,
    });

    // 1. #band-supply-chain inserted strictly between #band-docs and #dossier-footer
    const supplyBand = doc.getElementById("band-supply-chain");
    assert.ok(supplyBand, "expected #band-supply-chain to be created and inserted");
    assert.deepEqual(
      pageEl.children.map((c) => c.id),
      ["band-docs", "band-supply-chain", "dossier-footer"]
    );
    const bandHtml = supplyBand.innerHTML;
    assert.ok(bandHtml.includes("band-head"), "Band 08 must include .band-head");
    assert.ok(bandHtml.includes('class="band-kicker band-num">08</span>'), "Band 08 must include .band-num 08");
    assert.ok(bandHtml.includes('<h2 id="h-supply-chain">Supply Chain &amp; Third-Party Dependencies</h2>'));
    assert.ok(bandHtml.includes("atlas-view-card"), "Band 08 must render collapsible .atlas-view-card");
    assert.equal(/\stitle="/.test(bandHtml), false, "Band 08 must omit native HTML title attributes");

    // 2. Header nav and Atlas Directory sidebar reflect Band 08 & 23 views (10/23 default open)
    const deckHtml = doc.getElementById("dossier-deck").innerHTML;
    assert.ok(deckHtml.includes('href="#band-supply-chain"'));
    assert.ok(deckHtml.includes(">Supply Chain</a>"));
    const sidebarHtml = doc.getElementById("atlas-sidebar").innerHTML;
    assert.ok(sidebarHtml.includes("08 · Supply Chain"));
    assert.ok(sidebarHtml.includes('data-nav-view="supply_chain_deps"'));
    assert.ok(sidebarHtml.includes("10 / 23 open"));

    // 3. mountDepsWorkbench called once with embedded:true, standalone:false, liveApi:"/api", themeCtrl
    assert.equal(mountCalls.length, 1);
    assert.equal(mountCalls[0].mountEl.id, "supply-chain-deps-mount");
    assert.equal(mountCalls[0].payload, dossier.externalDeps);
    assert.equal(mountCalls[0].opts.embedded, true);
    assert.equal(mountCalls[0].opts.standalone, false);
    assert.equal(mountCalls[0].opts.liveApi, "/api");
    assert.ok(mountCalls[0].opts.themeCtrl, "must forward Dossier themeCtrl to embedded deps workbench");
    assert.equal(repaintCalls.length, 0, "initial mount should not trigger redundant extra repaint");

    // 4. Theme toggle triggers depsHandle.repaint() cleanly
    doc.getElementById("theme-toggle-btn").dispatchEvent({ type: "click" });
    assert.ok(repaintCalls.length >= 1, "theme toggle must repaint embedded deps workbench");

    // 5. Collapse Band 08, then jump via ⌘K package & advisory selection -> reopens, scrolls, calls selectPackage
    let scrollCalls = 0;
    supplyBand.scrollIntoView = () => { scrollCalls += 1; };
    app.setViewOpen("supply_chain_deps", false);
    assert.equal(doc.getElementById("view-body-supply_chain_deps").hidden, true);

    const cmdkInput = doc.getElementById("cmdk-input");
    cmdkInput.value = "serde";
    cmdkInput.dispatchEvent({ type: "input" });
    cmdkInput.dispatchEvent({ type: "keydown", key: "Enter", preventDefault() {} });
    assert.equal(doc.getElementById("view-body-supply_chain_deps").hidden, false, "⌘K jump must open collapsed Band 08");
    assert.equal(scrollCalls, 1);
    assert.deepEqual(selectedPurls, ["pkg:cargo/serde@1.0.210"]);
    assert.equal(mountCalls.length, 1, "re-opening Band 08 must reuse existing handle without double-mounting");

    cmdkInput.value = "GHSA-test-9999-xxxx";
    cmdkInput.dispatchEvent({ type: "input" });
    cmdkInput.dispatchEvent({ type: "keydown", key: "Enter", preventDefault() {} });
    assert.equal(scrollCalls, 2);
    assert.deepEqual(selectedPurls, ["pkg:cargo/serde@1.0.210", "pkg:pypi/requests@2.31.0"]);

    // 6. Live Refresh Advisories button POSTs /api/deps/refresh-advisories and updates payload & meta chips
    const refreshBtn = doc.getElementById("supply-chain-refresh-btn");
    assert.ok(refreshBtn, "live mode must render #supply-chain-refresh-btn");
    supplyBand.dispatchEvent({
      type: "click",
      target: {
        closest(sel) { return sel === "#supply-chain-refresh-btn" ? refreshBtn : null; },
      },
    });
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(fetchRequests, [{ url: "/api/deps/refresh-advisories", method: "POST" }]);
    assert.equal(updatedPayloads.length, 1);
    assert.ok(doc.getElementById("supply-chain-meta").innerHTML.includes("0 CVEs"));

    // 7. Dispose tears down depsHandle cleanly, removes dynamic #band-supply-chain, leaves 0 listeners
    app.dispose();
    assert.equal(disposeCount, 1);
    assert.equal(doc.getElementById("band-supply-chain"), null);
    assert.deepEqual(pageEl.children.map((c) => c.id), ["band-docs", "dossier-footer"]);
    assert.equal(doc._countGlobalListeners(), 0);

    // 8. Re-mount works cleanly with a fresh handle and disposes again cleanly
    const app2 = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver,
      dossierPlates: DossierPlates, depsApp: spyDepsApp, fetchFn: mockFetch,
    });
    assert.equal(mountCalls.length, 2);
    app2.dispose();
    assert.equal(disposeCount, 2);
    assert.equal(doc._countGlobalListeners(), 0);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Band 08 Supply Chain end-to-end integration with real VizzDepsApp + VizzDepsPlates mounts, selects via ⌘K, repaints on theme change, and disposes with zero leaks", () => {
  const dossier = makeSyntheticDossier({ withOverlay: true });
  dossier.externalDeps = makeSyntheticExternalDeps();

  const { doc, win } = createFakeDom();
  doc.defaultView = win;
  // Pre-existing #band-supply-chain section (as emitted by build_dossier.py when --deps is enabled)
  const preBand = doc.createElement("section");
  preBand.id = "band-supply-chain";
  preBand.className = "dossier-band band-supply-chain";
  doc._byId.set("band-supply-chain", preBand);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;
  try {
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver,
      dossierPlates: DossierPlates, depsApp: DepsApp, depsPlates: DepsPlates,
    });

    const mountEl = doc.getElementById("supply-chain-deps-mount");
    assert.ok(mountEl, "expected #supply-chain-deps-mount inside Band 08");
    assert.ok(mountEl.innerHTML.includes("deps-workbench is-embedded"), "real deps_app must mount in embedded mode");
    assert.ok(mountEl.innerHTML.includes("deps-hero-section"), "embedded Band 08 mounts Hero Flow Graph section");
    assert.ok(mountEl.innerHTML.includes("deps-lenses-section"), "embedded Band 08 mounts Analytical Lenses switcher");
    assert.equal(mountEl.innerHTML.includes("deps-deck-inner"), false, "embedded mode must not render standalone deps header deck");
    const bandEl = doc.getElementById("band-supply-chain");
    assert.ok(bandEl && bandEl.innerHTML.includes("Transitive Flow Graph &amp; Release-Age Lens"), "Band 08 header includes Hero subtitle");

    const depsHandle = app.getDepsHandle();
    assert.ok(depsHandle && typeof depsHandle.selectPackage === "function");
    assert.equal(depsHandle.getState().disposed, false);

    // ⌘K selects a Lean 4 external dependency inside the live embedded workbench
    const cmdkInput = doc.getElementById("cmdk-input");
    cmdkInput.value = "batteries";
    cmdkInput.dispatchEvent({ type: "input" });
    cmdkInput.dispatchEvent({ type: "keydown", key: "Enter", preventDefault() {} });
    assert.equal(
      depsHandle.getState().selectedPurl,
      "pkg:github/leanprover-community/batteries@0123456789abcdef0123456789abcdef01234567"
    );

    // Theme toggle repaints embedded Hero Flow Graph and active secondary lens without error
    doc.getElementById("theme-toggle-btn").dispatchEvent({ type: "click" });
    assert.equal(doc.documentElement.getAttribute("data-theme"), "dark");

    // Clean disposal leaves zero leaked listeners and marks real depsHandle disposed
    app.dispose();
    assert.equal(depsHandle.getState().disposed, true);
    assert.equal(doc._countGlobalListeners(), 0, "real embedded deps workbench + dossier dispose must leave 0 global listeners");
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Band 08 Supply Chain (A1): Refresh Advisories preserves single sidebar click listener so [data-vis-toggle] flips once", async () => {
  const dossier = makeSyntheticDossier({ withOverlay: true });
  dossier.externalDeps = makeSyntheticExternalDeps();

  const { doc, win } = createFakeDom();
  win.__VIZZ_LIVE_API__ = "/api";
  win.AtlasContentProvider = async () => null;

  const spyDepsApp = {
    buildDepsSearchIndex: DepsApp.buildDepsSearchIndex,
    mountDepsWorkbench: () => ({
      repaint() {},
      selectPackage() {},
      updatePayload() {},
      openCycles() {},
      dispose() {},
    }),
  };

  let refreshSeq = 0;
  const mockFetch = async () => {
    refreshSeq += 1;
    const next = makeSyntheticExternalDeps();
    if (refreshSeq % 2 === 1) {
      next.advisories = {};
      next.nodes["pkg:pypi/requests@2.31.0"].advisoryIds = [];
      next.metrics.cveSummary = { uniqueAdvisories: 0, affectedPackagesRuntime: 0 };
    }
    return { ok: true, status: 200, json: async () => next };
  };

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;
  try {
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver,
      dossierPlates: DossierPlates, depsApp: spyDepsApp, fetchFn: mockFetch,
    });

    const sidebarEl = doc.getElementById("atlas-sidebar");
    const supplyBand = doc.getElementById("band-supply-chain");
    const refreshBtn = doc.getElementById("supply-chain-refresh-btn");
    assert.ok(sidebarEl && supplyBand && refreshBtn);

    const clickSidebarVisToggle = (viewId) => {
      const btn = doc.createElement("button");
      btn.setAttribute("data-vis-toggle", viewId);
      btn.closest = (sel) => (sel === "[data-vis-toggle]" ? btn : null);
      sidebarEl.dispatchEvent({ type: "click", target: btn });
    };

    const triggerRefresh = async () => {
      supplyBand.dispatchEvent({
        type: "click",
        target: { closest: (sel) => (sel === "#supply-chain-refresh-btn" ? refreshBtn : null) },
      });
      await new Promise((r) => setImmediate(r));
    };

    // 1st advisory refresh re-renders sidebar HTML without duplicating the click listener
    await triggerRefresh();
    assert.equal(refreshSeq, 1);
    assert.equal(app.state.openViews.supply_chain_deps, true);
    clickSidebarVisToggle("supply_chain_deps");
    assert.equal(
      app.state.openViews.supply_chain_deps,
      false,
      "clicking [data-vis-toggle] after 1 advisory refresh must flip open -> closed once (not twice)"
    );
    assert.equal(doc.getElementById("view-body-supply_chain_deps").hidden, true);
    clickSidebarVisToggle("supply_chain_deps");
    assert.equal(app.state.openViews.supply_chain_deps, true);

    // 2nd and 3rd refreshes still keep exactly one click listener on sidebarEl
    await triggerRefresh();
    await triggerRefresh();
    assert.equal(refreshSeq, 3);
    const prevLocOpen = !!app.state.openViews.loc_summary;
    clickSidebarVisToggle("loc_summary");
    assert.equal(app.state.openViews.loc_summary, !prevLocOpen);

    app.dispose();
    assert.equal(doc._countGlobalListeners(), 0);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test("Band 08 Supply Chain (A6): Refresh Advisories HTTP 409 and network errors render escaped .sem-chip.tone-warn and re-enable button", async () => {
  const dossier = makeSyntheticDossier({ withOverlay: true });
  dossier.externalDeps = makeSyntheticExternalDeps();

  const { doc, win } = createFakeDom();
  win.__VIZZ_LIVE_API__ = "/api";
  win.AtlasContentProvider = async () => null;

  const spyDepsApp = {
    buildDepsSearchIndex: DepsApp.buildDepsSearchIndex,
    mountDepsWorkbench: () => ({
      repaint() {},
      selectPackage() {},
      updatePayload() {},
      openCycles() {},
      dispose() {},
    }),
  };

  let mode = "http409";
  const mockFetch = async () => {
    if (mode === "http409") {
      return {
        ok: false,
        status: 409,
        json: async () => ({
          error: 'Advisory refresh disabled <script>alert(1)</script><img src=x onerror="x">',
        }),
      };
    }
    throw new Error("Network unreachable <script>boom()</script>");
  };

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;
  try {
    const app = DossierApp.mount(dossier, {
      atlasShell: AtlasShell, vizCanvas: VizCanvas, tooltipDock: TooltipDock,
      plateRegistry: PlateRegistry, vizDoc: VizDoc, codeRiver: CodeRiver,
      dossierPlates: DossierPlates, depsApp: spyDepsApp, fetchFn: mockFetch,
    });

    const supplyBand = doc.getElementById("band-supply-chain");
    const refreshBtn = doc.getElementById("supply-chain-refresh-btn");
    const metaEl = doc.getElementById("supply-chain-meta");
    assert.ok(supplyBand && refreshBtn && metaEl);

    const triggerRefresh = async () => {
      supplyBand.dispatchEvent({
        type: "click",
        target: { closest: (sel) => (sel === "#supply-chain-refresh-btn" ? refreshBtn : null) },
      });
      await new Promise((r) => setImmediate(r));
    };

    // 1. HTTP 409 Conflict with hostile payload renders escaped .sem-chip.tone-warn
    await triggerRefresh();
    const html409 = metaEl.innerHTML;
    assert.ok(html409.includes('<span class="sem-chip tone-warn">'), `expected .sem-chip.tone-warn in ${html409}`);
    assert.equal(html409.includes("badge-warn"), false, "must not emit undefined .badge-warn");
    assert.equal(html409.includes(" · "), false, "must not emit bare ' · ' flex text node");
    assert.equal(html409.includes("<script>"), false, "error chip must escape <script>");
    assert.equal(html409.includes("<img "), false, "error chip must escape <img>");
    assert.ok(html409.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(html409.includes("3 external pkgs"), "existing Band 08 chips must remain intact");
    assert.equal(refreshBtn.disabled, false, "Refresh Advisories button must re-enable after 409");
    assert.equal(refreshBtn.textContent, "Refresh Advisories");

    // 2. Network rejection also renders escaped .sem-chip.tone-warn and re-enables button
    mode = "network";
    await triggerRefresh();
    const htmlNet = metaEl.innerHTML;
    assert.ok(htmlNet.includes('<span class="sem-chip tone-warn">'));
    assert.equal(htmlNet.includes("badge-warn"), false);
    assert.equal(htmlNet.includes("<script>"), false);
    assert.ok(htmlNet.includes("Network unreachable &lt;script&gt;boom()&lt;/script&gt;"));
    assert.equal(refreshBtn.disabled, false, "Refresh Advisories button must re-enable after network error");
    assert.equal(refreshBtn.textContent, "Refresh Advisories");

    app.dispose();
    assert.equal(doc._countGlobalListeners(), 0);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});
