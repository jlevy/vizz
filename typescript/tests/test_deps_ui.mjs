// Browserless Node --test contract suite for deps.css, deps_plates.js, and deps_app.js.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(__dirname, "..", "src");

const VizCanvas = require(path.join(SRC_DIR, "viz_canvas.js"));
const TooltipDock = require(path.join(SRC_DIR, "tooltip_dock.js"));
const AtlasShell = require(path.join(SRC_DIR, "atlas_shell.js"));
const PlateRegistry = require(path.join(SRC_DIR, "plate_registry.js"));
const DepsPlates = require(path.join(SRC_DIR, "deps_plates.js"));
const DepsApp = require(path.join(SRC_DIR, "deps_app.js"));

// ── Mock Canvas2D Context & Lightweight Mock DOM ─────────────────────────

function createMockCtx() {
  const ops = [];
  const styledOps = [];
  let saveDepth = 0;
  const ctx = {
    ops,
    styledOps,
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
    save() {
      saveDepth += 1;
      ops.push("save");
    },
    restore() {
      saveDepth -= 1;
      if (saveDepth < 0) throw new Error("Unbalanced ctx.restore()");
      ops.push("restore");
    },
    setTransform(...args) { ops.push(["setTransform", ...args]); },
    resetTransform() { ops.push("resetTransform"); },
    scale(x, y) { ops.push(["scale", x, y]); },
    translate(x, y) { ops.push(["translate", x, y]); },
    rotate(a) { ops.push(["rotate", a]); },
    clearRect(x, y, w, h) { ops.push(["clearRect", x, y, w, h]); },
    fillRect(x, y, w, h) {
      ops.push(["fillRect", x, y, w, h]);
      styledOps.push({ kind: "fillRect", x, y, w, h, fillStyle: ctx.fillStyle, alpha: ctx.globalAlpha });
    },
    strokeRect(x, y, w, h) {
      ops.push(["strokeRect", x, y, w, h]);
      styledOps.push({ kind: "strokeRect", x, y, w, h, strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth, alpha: ctx.globalAlpha });
    },
    beginPath() { ops.push("beginPath"); },
    closePath() { ops.push("closePath"); },
    moveTo(x, y) { ops.push(["moveTo", x, y]); },
    lineTo(x, y) { ops.push(["lineTo", x, y]); },
    quadraticCurveTo(a, b, x, y) { ops.push(["quadraticCurveTo", a, b, x, y]); },
    bezierCurveTo(a, b, c, d, x, y) { ops.push(["bezierCurveTo", a, b, c, d, x, y]); },
    arc(x, y, r, s, e) { ops.push(["arc", x, y, r, s, e]); },
    rect(x, y, w, h) { ops.push(["rect", x, y, w, h]); },
    clip() { ops.push("clip"); },
    fill() {
      ops.push("fill");
      styledOps.push({ kind: "fill", fillStyle: ctx.fillStyle, alpha: ctx.globalAlpha });
    },
    stroke() {
      ops.push("stroke");
      styledOps.push({ kind: "stroke", strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth, alpha: ctx.globalAlpha });
    },
    setLineDash(d) { ops.push(["setLineDash", d]); },
    fillText(t, x, y) {
      ops.push(["fillText", t, x, y]);
      styledOps.push({ kind: "fillText", text: String(t), x, y, fillStyle: ctx.fillStyle, alpha: ctx.globalAlpha });
    },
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
  const parsedIds = [];
  let inner = "";
  let text = "";
  function unregisterParsed(target) {
    if (!target || !Array.isArray(target._parsedIds)) return;
    for (const oldId of target._parsedIds) {
      const existing = doc._byId.get(oldId);
      if (existing) {
        unregisterParsed(existing);
        doc._byId.delete(oldId);
      }
    }
    target._parsedIds.length = 0;
  }
  const el = {
    tagName: tag.toUpperCase(),
    id: id || "",
    _parsedIds: parsedIds,
    value: "",
    disabled: false,
    selected: false,
    hidden: false,
    width: 720,
    height: 400,
    clientWidth: 720,
    clientHeight: 400,
    style: {},
    children,
    parentNode: null,
    ownerDocument: doc,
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
    set className(v) {
      classes.clear();
      String(v || "").split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    get innerHTML() { return inner; },
    set innerHTML(v) {
      unregisterParsed(el);
      inner = String(v == null ? "" : v);
      const tagRe = /<([a-z0-9-]+)\b([^>]*)>/gi;
      let m;
      while ((m = tagRe.exec(inner)) !== null) {
        const attrStr = m[2] || "";
        const idMatch = /\bid="([^"]+)"/i.exec(attrStr);
        if (!idMatch) continue;
        const nestedTag = m[1].toLowerCase();
        const nestedId = idMatch[1];
        const nested = createMockElement(nestedTag, nestedId, doc);
        if (/\bhidden(?:\s*=|\s|$)/i.test(attrStr)) {
          nested.hidden = true;
        }
        doc._byId.set(nestedId, nested);
        parsedIds.push(nestedId);
      }
    },
    get textContent() { return text; },
    set textContent(v) { text = String(v == null ? "" : v); },
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === "id") {
        el.id = String(v);
        doc._byId.set(el.id, el);
      }
    },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(child) {
      child.parentNode = el;
      children.push(child);
      if (child.id) doc._byId.set(child.id, child);
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx >= 0) children.splice(idx, 1);
      if (child) child.parentNode = null;
      return child;
    },
    contains(node) {
      if (node === el) return true;
      return children.some((c) => c && typeof c.contains === "function" && c.contains(node));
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
      for (const fn of list.slice()) fn(ev);
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, right: el.clientWidth, bottom: el.clientHeight, width: el.clientWidth, height: el.clientHeight };
    },
    getContext(kind) {
      return kind === "2d" ? (el._ctx || (el._ctx = createMockCtx())) : null;
    },
    querySelector(sel) {
      if (sel && sel.startsWith("#")) return doc._byId.get(sel.slice(1)) || null;
      return null;
    },
    closest(sel) {
      if (!sel) return null;
      const parts = sel.split(",").map((s) => s.trim());
      for (const p of parts) {
        const m = /^\[([a-z0-9-]+)\]$/.exec(p);
        if (m && attrs.has(m[1])) return el;
      }
      return null;
    },
    focus() {},
  };
  return el;
}

function createMockDoc() {
  const docListeners = new Map();
  const winListeners = new Map();
  const byId = new Map();
  const doc = {
    _byId: byId,
    documentElement: null,
    body: null,
    defaultView: null,
    getElementById(id) { return byId.get(id) || null; },
    createElement(tag) { return createMockElement(tag, "", doc); },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, []);
      docListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const list = docListeners.get(ev);
      if (list) docListeners.set(ev, list.filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      const list = docListeners.get(ev.type) || [];
      for (const fn of list.slice()) fn(ev);
    },
  };
  doc.documentElement = createMockElement("html", "", doc);
  doc.documentElement.setAttribute("data-theme", "light");
  doc.body = createMockElement("body", "", doc);
  const win = {
    devicePixelRatio: 2,
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const list = winListeners.get(ev);
      if (list) winListeners.set(ev, list.filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      const list = winListeners.get(ev.type) || [];
      for (const fn of list.slice()) fn(ev);
    },
    getComputedStyle() {
      return { getPropertyValue: () => "" };
    },
  };
  doc.defaultView = win;
  return { doc, win };
}

// ── Rich Polyglot vizz.deps/1 Fixture ────────────────────────────────────

function buildPolyglotFixture() {
  const nodes = {
    "pkg:cargo/app-core@0.1.0": {
      purl: "pkg:cargo/app-core@0.1.0",
      ecosystem: "cargo",
      name: "app-core",
      version: "0.1.0",
      isRoot: true,
      isWorkspace: true,
      depth: 0,
      runtimeReachable: true,
      scopes: [],
      inDegree: 0,
      outDegree: 4,
      exclusiveSubtreeNodes: 0,
      exclusiveSubtreeBytes: 0,
      activePlatform: true,
      licenses: ["MIT"],
      advisoryIds: [],
    },
    "pkg:cargo/serde@1.0.210": {
      purl: "pkg:cargo/serde@1.0.210",
      ecosystem: "cargo",
      name: "serde",
      version: "1.0.210",
      latestVersion: "1.0.217",
      isRoot: false,
      isWorkspace: false,
      depth: 1,
      runtimeReachable: true,
      scopes: ["runtime"],
      inDegree: 2,
      outDegree: 2,
      exclusiveSubtreeNodes: 3,
      exclusiveSubtreeBytes: 420000,
      artifactBytes: 120000,
      activePlatformBytes: 120000,
      activePlatform: true,
      releaseAgeDays: 42,
      licenses: ["MIT OR Apache-2.0"],
      scorecardScore: 8.1,
      attestationsVerified: 2,
      sourceRepo: "https://github.com/serde-rs/serde",
      advisoryIds: [],
    },
    "pkg:cargo/serde_derive@1.0.210": {
      purl: "pkg:cargo/serde_derive@1.0.210",
      ecosystem: "cargo",
      name: "serde_derive",
      version: "1.0.210",
      depth: 2,
      runtimeReachable: true,
      scopes: ["runtime", "build"],
      inDegree: 1,
      outDegree: 1,
      exclusiveSubtreeNodes: 2,
      exclusiveSubtreeBytes: 300000,
      artifactBytes: 90000,
      activePlatformBytes: 90000,
      activePlatform: true,
      procMacro: true,
      releaseAgeDays: 42,
      licenses: ["MIT OR Apache-2.0"],
      scorecardScore: 8.1,
      advisoryIds: [],
    },
    "pkg:cargo/syn@2.0.79": {
      purl: "pkg:cargo/syn@2.0.79",
      ecosystem: "cargo",
      name: "syn",
      version: "2.0.79",
      depth: 3,
      runtimeReachable: true,
      scopes: ["runtime", "build"],
      inDegree: 2,
      outDegree: 1,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 210000,
      artifactBytes: 210000,
      activePlatformBytes: 210000,
      activePlatform: true,
      releaseAgeDays: 120,
      licenses: ["MIT OR Apache-2.0"],
      scorecardScore: 7.4,
      advisoryIds: [],
    },
    "pkg:cargo/syn@1.0.109": {
      purl: "pkg:cargo/syn@1.0.109",
      ecosystem: "cargo",
      name: "syn",
      version: "1.0.109",
      depth: 2,
      runtimeReachable: false,
      scopes: ["build"],
      inDegree: 1,
      outDegree: 0,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 185000,
      artifactBytes: 185000,
      activePlatformBytes: 185000,
      activePlatform: true,
      customBuild: true,
      releaseAgeDays: 450,
      licenses: ["MIT OR Apache-2.0"],
      scorecardScore: 6.2,
      advisoryIds: [],
    },
    "pkg:cargo/cc@1.1.30": {
      purl: "pkg:cargo/cc@1.1.30",
      ecosystem: "cargo",
      name: "cc",
      version: "1.1.30",
      depth: 1,
      runtimeReachable: false,
      scopes: ["build"],
      inDegree: 1,
      outDegree: 1,
      exclusiveSubtreeNodes: 2,
      exclusiveSubtreeBytes: 250000,
      artifactBytes: 65000,
      activePlatformBytes: 65000,
      activePlatform: true,
      customBuild: true,
      releaseAgeDays: 5.5,
      licenses: ["MIT OR Apache-2.0"],
      scorecardScore: 7.9,
      advisoryIds: [],
    },
    "pkg:cargo/vuln-leaf@0.4.1": {
      purl: "pkg:cargo/vuln-leaf@0.4.1",
      ecosystem: "cargo",
      name: "vuln-leaf",
      version: "0.4.1",
      latestVersion: "0.5.0",
      depth: 3,
      runtimeReachable: true,
      scopes: ["runtime"],
      inDegree: 2,
      outDegree: 0,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 48000,
      artifactBytes: 48000,
      activePlatformBytes: 48000,
      activePlatform: true,
      releaseAgeDays: 210,
      licenses: ["GPL-3.0-only"],
      yanked: true,
      scorecardScore: 2.8,
      advisoryIds: ["RUSTSEC-2026-0042"],
    },
    "pkg:cargo/insta@1.40.0": {
      purl: "pkg:cargo/insta@1.40.0",
      ecosystem: "cargo",
      name: "insta",
      version: "1.40.0",
      depth: 1,
      runtimeReachable: false,
      scopes: ["dev"],
      inDegree: 1,
      outDegree: 1,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 98000,
      artifactBytes: 98000,
      activePlatformBytes: 98000,
      activePlatform: true,
      releaseAgeDays: 30,
      licenses: ["Apache-2.0"],
      scorecardScore: 6.5,
      advisoryIds: [],
    },
    "pkg:pypi/web-app@1.0.0": {
      purl: "pkg:pypi/web-app@1.0.0",
      ecosystem: "pypi",
      name: "web-app",
      version: "1.0.0",
      isRoot: true,
      isWorkspace: true,
      depth: 0,
      runtimeReachable: true,
      scopes: [],
      inDegree: 0,
      outDegree: 2,
      activePlatform: true,
      licenses: ["MIT"],
      advisoryIds: [],
    },
    "pkg:pypi/requests@2.32.3": {
      purl: "pkg:pypi/requests@2.32.3",
      ecosystem: "pypi",
      name: "requests",
      version: "2.32.3",
      depth: 1,
      runtimeReachable: true,
      scopes: ["runtime", "optional"],
      inDegree: 1,
      outDegree: 1,
      exclusiveSubtreeNodes: 2,
      exclusiveSubtreeBytes: 310000,
      artifactBytes: 150000,
      activePlatformBytes: 150000,
      activePlatform: true,
      releaseAgeDays: 95,
      licenses: ["Apache-2.0"],
      scorecardScore: 8.6,
      attestationsVerified: 1,
      advisoryIds: [],
    },
    "pkg:pypi/urllib3@2.2.2": {
      purl: "pkg:pypi/urllib3@2.2.2",
      ecosystem: "pypi",
      name: "urllib3",
      version: "2.2.2",
      latestVersion: "2.3.0",
      depth: 2,
      runtimeReachable: true,
      scopes: ["runtime"],
      inDegree: 1,
      outDegree: 0,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 160000,
      artifactBytes: 160000,
      activePlatformBytes: 160000,
      activePlatform: true,
      releaseAgeDays: 3.2,
      licenses: ["MIT"],
      scorecardScore: 7.7,
      advisoryIds: ["GHSA-crit-0001"],
    },
    "pkg:pypi/pytest@8.3.2": {
      purl: "pkg:pypi/pytest@8.3.2",
      ecosystem: "pypi",
      name: "pytest",
      version: "8.3.2",
      depth: 1,
      runtimeReachable: false,
      scopes: ["dev"],
      inDegree: 1,
      outDegree: 0,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 360000,
      artifactBytes: 360000,
      activePlatformBytes: 360000,
      activePlatform: true,
      releaseAgeDays: 60,
      licenses: ["MIT"],
      scorecardScore: 8.0,
      advisoryIds: [],
    },
    "pkg:npm/ui-kit@1.0.0": {
      purl: "pkg:npm/ui-kit@1.0.0",
      ecosystem: "npm",
      name: "ui-kit",
      version: "1.0.0",
      isRoot: true,
      isWorkspace: true,
      depth: 0,
      runtimeReachable: true,
      scopes: [],
      inDegree: 0,
      outDegree: 4,
      activePlatform: true,
      licenses: ["MIT"],
      advisoryIds: [],
    },
    "pkg:npm/commander@12.1.0": {
      purl: "pkg:npm/commander@12.1.0",
      ecosystem: "npm",
      name: "commander",
      version: "12.1.0",
      depth: 1,
      runtimeReachable: true,
      scopes: ["runtime"],
      inDegree: 1,
      outDegree: 0,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 72000,
      artifactBytes: 72000,
      activePlatformBytes: 72000,
      activePlatform: true,
      releaseAgeDays: 80,
      licenses: ["MIT"],
      scorecardScore: 7.2,
      advisoryIds: [],
    },
    "pkg:npm/commander@10.0.1": {
      purl: "pkg:npm/commander@10.0.1",
      ecosystem: "npm",
      name: "commander",
      version: "10.0.1",
      depth: 1,
      runtimeReachable: true,
      scopes: ["peer"],
      inDegree: 1,
      outDegree: 0,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 68000,
      artifactBytes: 68000,
      activePlatformBytes: 68000,
      activePlatform: true,
      deprecated: true,
      deprecatedReason: "Upgrade to commander 12",
      releaseAgeDays: 500,
      licenses: ["MPL-2.0"],
      scorecardScore: 4.1,
      advisoryIds: [],
    },
    "pkg:npm/cyc-a@1.0.0": {
      purl: "pkg:npm/cyc-a@1.0.0",
      ecosystem: "npm",
      name: "cyc-a",
      version: "1.0.0",
      depth: 1,
      runtimeReachable: true,
      scopes: ["runtime"],
      inDegree: 2,
      outDegree: 1,
      exclusiveSubtreeNodes: 2,
      exclusiveSubtreeBytes: 24000,
      artifactBytes: 12000,
      activePlatformBytes: 12000,
      activePlatform: true,
      hasInstallScript: true,
      releaseAgeDays: 140,
      licenses: ["ISC"],
      scorecardScore: 5.0,
      advisoryIds: [],
    },
    "pkg:npm/cyc-b@1.0.0": {
      purl: "pkg:npm/cyc-b@1.0.0",
      ecosystem: "npm",
      name: "cyc-b",
      version: "1.0.0",
      depth: 2,
      runtimeReachable: true,
      scopes: ["runtime"],
      inDegree: 1,
      outDegree: 1,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 12000,
      artifactBytes: 12000,
      activePlatformBytes: 12000,
      activePlatform: true,
      releaseAgeDays: 140,
      licenses: ["ISC"],
      scorecardScore: 5.0,
      advisoryIds: [],
    },
    "pkg:npm/esbuild-linux-arm64@0.24.0": {
      purl: "pkg:npm/esbuild-linux-arm64@0.24.0",
      ecosystem: "npm",
      name: "esbuild-linux-arm64",
      version: "0.24.0",
      depth: 1,
      runtimeReachable: false,
      scopes: ["optional"],
      inDegree: 1,
      outDegree: 0,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 0,
      artifactBytes: 4200000,
      activePlatformBytes: 0,
      activePlatform: false,
      releaseAgeDays: 50,
      licenses: ["MIT"],
      scorecardScore: 7.8,
      advisoryIds: [],
    },
  };

  const edges = [
    { source: "pkg:cargo/app-core@0.1.0", target: "pkg:cargo/serde@1.0.210", scope: "runtime", requirement: "^1.0" },
    { source: "pkg:cargo/app-core@0.1.0", target: "pkg:cargo/cc@1.1.30", scope: "build", requirement: "^1.1" },
    { source: "pkg:cargo/app-core@0.1.0", target: "pkg:cargo/insta@1.40.0", scope: "dev", requirement: "^1.40" },
    { source: "pkg:cargo/serde@1.0.210", target: "pkg:cargo/serde_derive@1.0.210", scope: "runtime", requirement: "=1.0.210" },
    { source: "pkg:cargo/serde@1.0.210", target: "pkg:cargo/vuln-leaf@0.4.1", scope: "runtime", requirement: "^0.4" },
    { source: "pkg:cargo/serde_derive@1.0.210", target: "pkg:cargo/syn@2.0.79", scope: "runtime", requirement: "^2.0" },
    { source: "pkg:cargo/syn@2.0.79", target: "pkg:cargo/vuln-leaf@0.4.1", scope: "runtime", requirement: "^0.4" },
    { source: "pkg:cargo/insta@1.40.0", target: "pkg:cargo/serde@1.0.210", scope: "runtime", requirement: "^1.0" },
    { source: "pkg:cargo/cc@1.1.30", target: "pkg:cargo/syn@1.0.109", scope: "build", requirement: "^1.0" },
    { source: "pkg:cargo/cc@1.1.30", target: "pkg:cargo/syn@2.0.79", scope: "build", requirement: "^2.0" },
    { source: "pkg:pypi/web-app@1.0.0", target: "pkg:pypi/requests@2.32.3", scope: "runtime", requirement: ">=2.32" },
    { source: "pkg:pypi/web-app@1.0.0", target: "pkg:pypi/pytest@8.3.2", scope: "dev", requirement: ">=8.0" },
    { source: "pkg:pypi/requests@2.32.3", target: "pkg:pypi/urllib3@2.2.2", scope: "runtime", requirement: ">=2.0" },
    { source: "pkg:npm/ui-kit@1.0.0", target: "pkg:npm/commander@12.1.0", scope: "runtime", requirement: "^12.0" },
    { source: "pkg:npm/ui-kit@1.0.0", target: "pkg:npm/commander@10.0.1", scope: "peer", requirement: "^10.0" },
    { source: "pkg:npm/ui-kit@1.0.0", target: "pkg:npm/cyc-a@1.0.0", scope: "runtime", requirement: "^1.0" },
    { source: "pkg:npm/ui-kit@1.0.0", target: "pkg:npm/esbuild-linux-arm64@0.24.0", scope: "optional", requirement: "0.24.0" },
    { source: "pkg:npm/cyc-a@1.0.0", target: "pkg:npm/cyc-b@1.0.0", scope: "runtime", requirement: "^1.0" },
    { source: "pkg:npm/cyc-b@1.0.0", target: "pkg:npm/cyc-a@1.0.0", scope: "runtime", requirement: "^1.0" },
  ];

  const advisories = {
    "GHSA-crit-0001": {
      id: "GHSA-crit-0001",
      aliases: ["CVE-2026-0001"],
      summary: "Critical redirect header leak in urllib3",
      severity: "CRITICAL",
      cvssScore: 9.4,
      fixedVersions: ["2.3.0"],
    },
    "RUSTSEC-2026-0042": {
      id: "RUSTSEC-2026-0042",
      aliases: ["CVE-2026-0042"],
      summary: "Out-of-bounds slice read in vuln-leaf",
      severity: "HIGH",
      cvssScore: 8.1,
      fixedVersions: ["0.5.0"],
    },
  };

  return {
    schema: "vizz.deps/1",
    generatedAt: "2026-12-31T17:00:00.000000Z",
    repoName: "example-polyglot-repo",
    ecosystems: ["cargo", "npm", "pypi"],
    lockfiles: ["Cargo.lock", "uv.lock", "pnpm-lock.yaml"],
    roots: [
      "pkg:cargo/app-core@0.1.0",
      "pkg:pypi/web-app@1.0.0",
      "pkg:npm/ui-kit@1.0.0",
    ],
    nodes,
    edges,
    advisories,
    metrics: {
      totalNodes: Object.keys(nodes).length,
      externalNodes: 15,
      workspaceNodes: 3,
      totalEdges: edges.length,
      runtimeNodes: 9,
      devOnlyNodes: 2,
      buildOnlyNodes: 2,
      duplicateVersionsCount: 2,
      peerSplitsCount: 0,
      coolOffWindowDays: 14,
      coolOffViolationsCount: 2,
      cyclesCount: 1,
      cycles: [["pkg:npm/cyc-a@1.0.0", "pkg:npm/cyc-b@1.0.0"]],
      licenseDistribution: {
        "MIT OR Apache-2.0": 5,
        MIT: 4,
        "Apache-2.0": 2,
        ISC: 2,
        "GPL-3.0-only": 1,
        "MPL-2.0": 1,
      },
      cveSummary: {
        uniqueAdvisories: 2,
        affectedPackagesTotal: 2,
        affectedPackagesRuntime: 2,
        affectedPackagesDevOnly: 0,
        bySeverity: { CRITICAL: 1, HIGH: 1, MODERATE: 0, LOW: 0, UNKNOWN: 0 },
      },
      totalActivePlatformBytes: 2050000,
      totalLockfileBytes: 6250000,
    },
  };
}

// ── 1. Design-System CSS & Canvas2D Typography Contract Tests ────────────

test("deps.css satisfies strict design-system invariants (zero #hex, zero numeric font-weight, zero webkit-font-smoothing, joined .seg-group)", () => {
  const css = fs.readFileSync(path.join(SRC_DIR, "deps.css"), "utf8");
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");

  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(css), false, "deps.css must contain zero raw #hex literals");
  assert.equal(/\brgba?\s*\(/.test(clean), false, "deps.css must contain zero rgb()/rgba() literals");
  assert.equal(/\bhsla?\s*\(/.test(clean), false, "deps.css must contain zero hsl()/hsla() literals");
  assert.equal(/font-weight\s*:\s*\d+/.test(clean), false, "deps.css must contain zero hardcoded numeric font-weight literals");
  assert.equal(/-webkit-font-smoothing/i.test(css), false, "deps.css must contain zero -webkit-font-smoothing declarations");

  assert.match(clean, /\.seg-group\s*\{[^}]*gap:\s*0;[^}]*padding:\s*0;[^}]*border-radius:\s*var\(--radius-pill\)/);
  assert.match(clean, /\.seg-group \.seg-btn\s*\{[^}]*font-weight:\s*var\(--weight-medium\)/);
  assert.match(clean, /\.seg-group \.seg-btn:is\(\.is-active[^}]*font-weight:\s*var\(--weight-medium\)/);
  assert.match(clean, /\.seg-group > \.seg-btn:not\(\[hidden\]\) ~ \.seg-btn:not\(\[hidden\]\)/);
  assert.match(clean, /tabular-nums/);
  assert.match(clean, /@supports not selector\(::-webkit-scrollbar\)/);
  assert.match(clean, /@media \(forced-colors: active\)/);
  assert.match(clean, /@media \(prefers-reduced-motion: reduce\)/);

  // PR #54 A2: deps.css must never emit unprefixed Dossier chrome selectors
  for (const forbidden of [
    /\.dossier-pill\b/,
    /(?<![a-z0-9_-])\.plate-modal\b/,
    /(?<![a-z0-9_-])\.cmdk-bg\b/,
    /(?<![a-z0-9_-])\.cmdk-card\b/,
    /(?<![a-z0-9_-])\.cmdk-input(?:-row)?\b/,
    /(?<![a-z0-9_-])\.cmdk-stats\b/,
    /(?<![a-z0-9_-])\.cmdk-results\b/,
    /(?<![a-z0-9_-])\.kbd-hint\b/,
  ]) {
    assert.equal(forbidden.test(clean), false, `deps.css must not contain unprefixed Dossier selector ${forbidden}`);
  }

  // A3: scrollable plate stages for native-DPR zoom
  assert.match(clean, /\.deps-stage\s*\{[^}]*overflow:\s*auto;/);
  assert.match(clean, /\.deps-plate-modal-body\s*\{[^}]*overflow:\s*auto;/);

  // A9: embedded 4-col KPI rules scoped so >=1560px keeps cell 4 divider and <=560px collapses to 2 cols
  assert.match(
    clean,
    /@media \(min-width:\s*561px\) and \(max-width:\s*1559px\)\s*\{[\s\S]*?\.deps-workbench\.is-embedded \.deps-kpi-strip/
  );
  assert.equal(
    /@media \(min-width:\s*1560px\)/.test(clean),
    false,
    "embedded KPI >=1560px should inherit base 8-column strip cleanly without specificity battle"
  );

  // Hero Flow Graph, 6-stop age swatches, and two-column pinned inspector rules
  assert.match(clean, /\.deps-stage\.is-hero-expanded\s*\{/);
  assert.match(clean, /\.deps-inspector-grid\s*\{/);
  assert.match(clean, /\.deps-age-swatch\b/);
  assert.match(clean, /\.deps-pin-chip\s*\{/);
});

test("deps_plates.js and deps_app.js satisfy Canvas2D typography, hygiene, and no-native-title contracts", () => {
  const directWeightRe =
    /`(?:italic\s+)?[3-8]00\s+(?:\d+(?:\.\d+)?|\$\{[^}`]+\})px\s+\$\{[^}`]*(?:\.(?:fontSans|fontSerif|fontMono)|(?:serif|sans|mono)Font|font(?:Sans|Serif|Mono))\}`/g;
  const ternaryWeightRe =
    /`(?:italic\s+)?\$\{[^}`]*(?:\?\s*["']?[3-8]00["']?\s*:|:\s*["']?[3-8]00["']?\s*\})[^}`]*\}\s+(?:\d+(?:\.\d+)?|\$\{[^}`]+\})px\s+\$\{[^}`]*(?:\.(?:fontSans|fontSerif|fontMono)|(?:serif|sans|mono)Font|font(?:Sans|Serif|Mono))\}`/g;
  const quotedWeightRe = /\b(?:ctx|c)\.font\s*=\s*["'](?:italic\s+)?[3-8]00\s+\d+(?:\.\d+)?px\b/g;

  for (const fname of ["deps_plates.js", "deps_app.js"]) {
    const src = fs.readFileSync(path.join(SRC_DIR, fname), "utf8");
    for (const re of [directWeightRe, ternaryWeightRe, quotedWeightRe]) {
      re.lastIndex = 0;
      assert.equal(re.test(src), false, `Hardcoded numeric Canvas2D font weight found in ${fname}`);
    }
    assert.equal(/\/Users\//.test(src), false, `Local filesystem path leaked in ${fname}`);
  }
  const appSrc = fs.readFileSync(path.join(SRC_DIR, "deps_app.js"), "utf8");
  assert.equal(/\stitle="/.test(appSrc), false, "deps_app.js must omit native HTML title attributes");
});

// ── 2. Color Resolvers, 6-Stop OKLCH Age Scale & 7-Plate Lifecycle ───────

test("resolveDepNodeColor resolves all 6 axes in light and dark themes cleanly", () => {
  const fx = buildPolyglotFixture();
  const vulnNode = fx.nodes["pkg:cargo/vuln-leaf@0.4.1"];
  const coolNode = fx.nodes["pkg:pypi/urllib3@2.2.2"];
  const healthyNode = fx.nodes["pkg:cargo/serde@1.0.210"];

  for (const isDark of [false, true]) {
    for (const axis of ["ecosystem", "scope", "risk", "license", "age", "scorecard"]) {
      const c1 = DepsPlates.resolveDepNodeColor(vulnNode, axis, isDark, fx);
      const c2 = DepsPlates.resolveDepNodeColor(coolNode, axis, isDark, fx);
      const c3 = DepsPlates.resolveDepNodeColor(healthyNode, axis, isDark, fx);
      assert.match(c1, /^#[0-9a-fA-F]{6}$/);
      assert.match(c2, /^#[0-9a-fA-F]{6}$/);
      assert.match(c3, /^#[0-9a-fA-F]{6}$/);
    }
  }
  assert.equal(DepsPlates.classifyLicenseFamily(["MIT OR Apache-2.0"]), "permissive");
  assert.equal(DepsPlates.classifyLicenseFamily(["MPL-2.0"]), "weak-copyleft");
  assert.equal(DepsPlates.classifyLicenseFamily(["GPL-3.0-only"]), "strong-copyleft");
  assert.equal(DepsPlates.classifyLicenseFamily([]), "unknown");
});

test("AGE_BUCKETS, AGE_RAMPS, and classifyReleaseAge define a 6-stop perceptual OKLCH scale with distinct unknown vs legacy and clock-skew clamping", () => {
  assert.equal(Array.isArray(DepsPlates.AGE_BUCKETS), true);
  assert.equal(DepsPlates.AGE_BUCKETS.length, 6);
  assert.deepEqual(
    DepsPlates.AGE_BUCKETS.map((b) => b.id),
    ["cooloff", "recent", "mature", "aging", "legacy", "unknown"]
  );
  for (let i = 0; i < 6; i++) {
    assert.equal(DepsPlates.AGE_BUCKETS[i].index, i);
    assert.ok(DepsPlates.AGE_BUCKETS[i].label.length > 0);
    assert.ok(DepsPlates.AGE_BUCKETS[i].shortLabel.length > 0);
  }

  for (const mode of ["light", "dark"]) {
    const ramp = DepsPlates.AGE_RAMPS[mode];
    assert.equal(ramp.length, 6, `${mode} AGE_RAMPS has 6 stops`);
    for (const hex of ramp) {
      assert.match(hex, /^#[0-9a-fA-F]{6}$/, `${mode} stop ${hex} is hex`);
    }
    assert.equal(new Set(ramp).size, 6, `all 6 ${mode} AGE_RAMPS stops must be distinct`);
    assert.notEqual(ramp[5], ramp[4], `${mode} unknown stop must be distinct from legacy`);
  }

  // Default 14d cool-off boundaries + negative clock skew clamping
  assert.equal(DepsPlates.classifyReleaseAge(-10).id, "cooloff");
  assert.equal(DepsPlates.classifyReleaseAge(-0.01).id, "cooloff");
  assert.equal(DepsPlates.classifyReleaseAge(0).id, "cooloff");
  assert.equal(DepsPlates.classifyReleaseAge(13.99).id, "cooloff");
  assert.equal(DepsPlates.classifyReleaseAge(14).id, "recent");
  assert.equal(DepsPlates.classifyReleaseAge(45).id, "recent");
  assert.equal(DepsPlates.classifyReleaseAge(89.99).id, "recent");
  assert.equal(DepsPlates.classifyReleaseAge(90).id, "mature");
  assert.equal(DepsPlates.classifyReleaseAge(365).id, "mature");
  assert.equal(DepsPlates.classifyReleaseAge(729.99).id, "mature");
  assert.equal(DepsPlates.classifyReleaseAge(730).id, "aging");
  assert.equal(DepsPlates.classifyReleaseAge(1200).id, "aging");
  assert.equal(DepsPlates.classifyReleaseAge(1824.99).id, "aging");
  assert.equal(DepsPlates.classifyReleaseAge(1825).id, "legacy");
  assert.equal(DepsPlates.classifyReleaseAge(3650).id, "legacy");

  // Unknown ages
  for (const bad of [null, undefined, Number.NaN, Infinity, -Infinity, "30"]) {
    assert.equal(DepsPlates.classifyReleaseAge(bad).id, "unknown");
    assert.equal(DepsPlates.classifyReleaseAge(bad).index, 5);
  }

  // Custom coolOffDays & invalid coolOffDays fallback to 14
  assert.equal(DepsPlates.classifyReleaseAge(20, 30).id, "cooloff");
  assert.equal(DepsPlates.classifyReleaseAge(30, 30).id, "recent");
  assert.equal(DepsPlates.classifyReleaseAge(10, 0).id, "cooloff");
  assert.equal(DepsPlates.classifyReleaseAge(15, -5).id, "recent");
  assert.equal(DepsPlates.classifyReleaseAge(10, Number.NaN).id, "cooloff");

  // resolveDepNodeColor("age") uses exact AGE_RAMPS stops including distinct legacy vs unknown
  const ageCases = [
    [5, 0],
    [45, 1],
    [365, 2],
    [1000, 3],
    [2200, 4],
    [null, 5],
  ];
  for (const isDark of [false, true]) {
    const mode = isDark ? "dark" : "light";
    for (const [days, idx] of ageCases) {
      const col = DepsPlates.resolveDepNodeColor(
        { ecosystem: "cargo", releaseAgeDays: days, scopes: ["runtime"], runtimeReachable: true },
        "age",
        isDark,
        { metrics: { coolOffWindowDays: 14 } }
      );
      assert.equal(col, DepsPlates.AGE_RAMPS[mode][idx]);
    }
  }
});

test("registerDepsPlates registers all 7 plates and executes full PlateRegistry lifecycle on polyglot fixture", () => {
  const fx = buildPolyglotFixture();
  const registry = PlateRegistry.createPlateRegistry();
  const registered = DepsPlates.registerDepsPlates(registry, { VizCanvas });

  const expectedIds = [
    "deps_flow",
    "deps_treemap",
    "deps_bowtie",
    "deps_radial",
    "deps_watershed",
    "deps_matrix",
    "deps_terrain",
  ];
  assert.deepEqual(registered.map((p) => p.id), expectedIds);

  const dims = { w: 720, h: 420, dpr: 2 };
  const palLight = AtlasShell.DEFAULT_PALETTES.light;
  const palDark = AtlasShell.DEFAULT_PALETTES.dark;

  const variants = [
    { id: "deps_flow", state: { density: "fit", colorAxis: "age", edgeMode: "reduced" } },
    { id: "deps_flow", state: { density: "expanded", colorAxis: "risk", edgeMode: "all" } },
    { id: "deps_flow", state: { density: "fit", colorAxis: "scope", edgeMode: "reduced", risk: "cve" } },
    { id: "deps_treemap", state: { measure: "exclusiveNodes", colorAxis: "ecosystem" } },
    { id: "deps_treemap", state: { measure: "activeBytes", colorAxis: "risk", drillEcosystem: "cargo" } },
    { id: "deps_treemap", state: { measure: "lockfileBytes", colorAxis: "license", drillEcosystem: "cargo", drillOwner: "__shared__" } },
    { id: "deps_bowtie", state: { scopes: ["runtime", "build", "dev", "optional", "peer"] } },
    { id: "deps_bowtie", state: { scopes: ["runtime"] } },
    { id: "deps_radial", state: { ecosystem: "all" } },
    { id: "deps_watershed", state: { mode: "watershed", measure: "exclusiveNodes" } },
    { id: "deps_watershed", state: { mode: "watershed", measure: "activeBytes" } },
    { id: "deps_watershed", state: { mode: "hive" } },
    { id: "deps_matrix", state: { metric: "reach" } },
    { id: "deps_matrix", state: { metric: "hops" } },
    { id: "deps_terrain", state: { xAxis: "fanIn", yAxis: "riskScore" } },
    { id: "deps_terrain", state: { xAxis: "depth", yAxis: "exclusiveBytes" } },
    { id: "deps_terrain", state: { xAxis: "fanIn", yAxis: "releaseAge" } },
  ];

  for (const v of variants) {
    const def = registry.get(v.id);
    assert.ok(def, `plate ${v.id} registered`);
    const renderer = PlateRegistry.createPlateRenderer(def, {
      surfaceFactory: (pw, ph) => createMockSurface(pw, ph),
    });

    const ctx = createMockCtx();
    const resLight = renderer.render(ctx, fx, v.state, dims, palLight, null);
    assert.ok(resLight && resLight.layout, `${v.id} produced layout`);
    assert.equal(ctx.getSaveDepth(), 0, `${v.id} balanced save/restore in light mode`);
    assert.ok(ctx.ops.length > 0, `${v.id} issued Canvas2D draw ops`);

    // Pick a real hit point from layout and verify hitTest -> paintOverlay -> onClick
    let probePt = null;
    if (v.id === "deps_flow" && resLight.layout.items.length > 0) {
      const it = resLight.layout.items.find((i) => i.purl === "pkg:cargo/serde@1.0.210") || resLight.layout.items[0];
      probePt = { x: it.cx, y: it.cy };
    } else if (v.id === "deps_treemap" && resLight.layout.cells.length > 0) {
      const c = resLight.layout.cells[0];
      probePt = { x: c.x + c.w * 0.5, y: c.y + c.h * 0.5 };
    } else if (v.id === "deps_bowtie" && resLight.layout.items.length > 0) {
      const it = resLight.layout.items.find((i) => i.purl === "pkg:cargo/serde@1.0.210") || resLight.layout.items[0];
      probePt = { x: it.cx, y: it.cy };
    } else if (v.id === "deps_radial" && resLight.layout.treeNodes.length > 0) {
      const tn = resLight.layout.treeNodes[0];
      probePt = { x: tn.x, y: tn.y };
    } else if (v.id === "deps_watershed") {
      if (v.state.mode === "hive" && resLight.layout.hiveNodes.length > 0) {
        probePt = { x: resLight.layout.hiveNodes[0].x, y: resLight.layout.hiveNodes[0].y };
      } else if (resLight.layout.basins.length > 0) {
        const b = resLight.layout.basins[0];
        probePt = { x: b.x + 30, y: b.cy };
      }
    } else if (v.id === "deps_matrix" && resLight.layout.cells.length > 0) {
      const mc = resLight.layout.cells[0];
      probePt = { x: mc.x + mc.w * 0.5, y: mc.y + mc.h * 0.5 };
    } else if (v.id === "deps_terrain" && resLight.layout.points.length > 0) {
      probePt = { x: resLight.layout.points[0].x, y: resLight.layout.points[0].y };
    }

    assert.ok(probePt && Number.isFinite(probePt.x) && Number.isFinite(probePt.y), `${v.id} valid probe point`);
    const hit = renderer.hitTest(probePt.x, probePt.y, v.state);
    assert.ok(hit && hit.purl, `${v.id} hitTest located painted target`);
    assert.equal(renderer.hitTest(-999, -999, v.state), null, `${v.id} hitTest returns null out of bounds`);

    const clickRes = renderer.onClick(hit, v.state);
    assert.ok(clickRes && clickRes.action, `${v.id} onClick returned action`);
    if (v.id === "deps_bowtie" && hit.purl === "pkg:cargo/serde@1.0.210") {
      assert.ok(clickRes.dropSavings.nodes >= 1, "bowtie drop-savings computed");
      assert.ok(Array.isArray(clickRes.cvePath) && clickRes.cvePath.includes("pkg:cargo/vuln-leaf@0.4.1"), "bowtie shortest CVE path computed");
    }

    // Repaint overlay + dark theme
    const ctxDark = createMockCtx();
    renderer.render(ctxDark, fx, v.state, dims, palDark, { purl: hit.purl, hit });
    assert.equal(ctxDark.getSaveDepth(), 0, `${v.id} balanced save/restore in dark mode overlay`);

    // Specific structural assertions per plate
    if (v.id === "deps_flow" && !v.state.risk) {
      assert.equal(resLight.layout.lanes.length, 3, "flow renders 3 ecosystem swimlanes");
      assert.equal(resLight.layout.columns[0].label, "Workspace");
      assert.equal(resLight.layout.columns[1].label, "Direct");
      if (v.state.edgeMode === "reduced") {
        assert.ok(resLight.layout.hiddenShortcutCount >= 1, "reduced mode hides transitive shortcut serde -> vuln-leaf");
      } else {
        assert.equal(resLight.layout.hiddenShortcutCount, 0, "all mode draws every edge");
      }
    }
    if (v.id === "deps_radial") {
      assert.ok(resLight.layout.sectors.length >= 10, "radial sectors populated");
      assert.ok(resLight.layout.dupChords.length >= 2, "radial duplicate-version chords populated (syn + commander)");
    }
    if (v.id === "deps_matrix") {
      assert.ok(resLight.layout.splitBrackets.length >= 1, "matrix detects multi-version split brackets");
    }
    if (v.id === "deps_treemap" && !v.state.drillEcosystem) {
      assert.ok(resLight.layout.cells.some((c) => c.devOnly), "treemap tags dev-only tiles for diagonal hatch");
      const ecoGroup = resLight.layout.groups.find((g) => g.level === "ecosystem");
      const drillRes = renderer.onClick(ecoGroup, v.state);
      assert.equal(drillRes.action, "drill");
      assert.equal(drillRes.drillEcosystem, ecoGroup.ecosystem);
    }

    renderer.dispose();
  }
});

test("all 7 plates handle empty dependency graphs gracefully without throwing", () => {
  const empty = { schema: "vizz.deps/1", nodes: {}, edges: [], roots: [], advisories: {}, metrics: {} };
  const registry = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(registry, { VizCanvas });
  const dims = { w: 600, h: 360, dpr: 1 };
  const pal = AtlasShell.DEFAULT_PALETTES.light;

  const modes = [
    ["deps_flow", {}],
    ["deps_flow", { density: "expanded", edgeMode: "all" }],
    ["deps_treemap", {}],
    ["deps_bowtie", {}],
    ["deps_radial", {}],
    ["deps_watershed", { mode: "watershed" }],
    ["deps_watershed", { mode: "hive" }],
    ["deps_matrix", {}],
    ["deps_terrain", {}],
  ];

  for (const [id, st] of modes) {
    const def = registry.get(id);
    const renderer = PlateRegistry.createPlateRenderer(def, {
      surfaceFactory: (pw, ph) => createMockSurface(pw, ph),
    });
    const ctx = createMockCtx();
    const res = renderer.render(ctx, empty, st, dims, pal, null);
    assert.ok(res && res.layout);
    assert.equal(ctx.getSaveDepth(), 0);
    assert.equal(renderer.hitTest(100, 100, st), null);
    renderer.dispose();
  }
});

// ── 3. buildTreeModel & findReversePathsToRoots Tests ────────────────────

test("buildTreeModel groups scopes, terminates DAG cycles, annotates diamond sharedCount & duplicate versions, and filters accurately", () => {
  const fx = buildPolyglotFixture();
  const model = DepsApp.buildTreeModel(fx);

  assert.equal(model.totalExternalNodes, 15);
  assert.deepEqual(model.duplicateMap["cargo:syn"], ["1.0.109", "2.0.79"]);
  assert.deepEqual(model.duplicateMap["npm:commander"], ["10.0.1", "12.1.0"]);

  const byBand = Object.fromEntries(model.bands.map((b) => [b.id, b]));
  assert.ok(byBand.runtime.rows.length >= 4, "runtime band populated");
  assert.ok(byBand.optional_peer.rows.length >= 2, "optional/peer band populated");
  assert.ok(byBand.build.rows.length >= 1, "build band populated");
  assert.ok(byBand.dev.rows.length >= 2, "dev band populated");

  // Verify cycle termination (cyc-a -> cyc-b -> cyc-a stops with isCycleRef: true)
  const cycARow = byBand.runtime.rows.find((r) => r.purl === "pkg:npm/cyc-a@1.0.0");
  assert.ok(cycARow, "cyc-a present in runtime band");
  assert.equal(cycARow.children.length, 1);
  const cycBRow = cycARow.children[0];
  assert.equal(cycBRow.purl, "pkg:npm/cyc-b@1.0.0");
  assert.equal(cycBRow.children.length, 1);
  assert.equal(cycBRow.children[0].isCycleRef, true);
  assert.equal(cycBRow.children[0].children.length, 0);

  // Verify diamond sharedCount and duplicate-version metadata
  const serdeRow = byBand.runtime.rows.find((r) => r.purl === "pkg:cargo/serde@1.0.210");
  assert.ok(serdeRow);
  assert.ok(serdeRow.sharedCount >= 2, "serde has >=2 parents (app-core + insta)");
  const synRow = serdeRow.children
    .find((c) => c.purl === "pkg:cargo/serde_derive@1.0.210")
    .children.find((c) => c.purl === "pkg:cargo/syn@2.0.79");
  assert.ok(synRow);
  assert.equal(synRow.hasDuplicate, true);
  assert.deepEqual(synRow.duplicateVersions, ["1.0.109", "2.0.79"]);

  // Filtering: ecosystem
  const pypiOnly = DepsApp.buildTreeModel(fx, { ecosystem: "pypi" });
  assert.equal(pypiOnly.totalMatchedNodes, 3);

  // Filtering: risk = cve
  const cveOnly = DepsApp.buildTreeModel(fx, { risk: "cve" });
  assert.equal(cveOnly.totalMatchedNodes, 2);

  // Filtering: risk = cooloff
  const coolOnly = DepsApp.buildTreeModel(fx, { risk: "cooloff" });
  assert.equal(coolOnly.totalMatchedNodes, 2);

  // Filtering: risk = duplicates
  const dupOnly = DepsApp.buildTreeModel(fx, { risk: "duplicates" });
  assert.equal(dupOnly.totalMatchedNodes, 4);

  // Filtering: query
  const qRes = DepsApp.buildTreeModel(fx, { query: "GHSA-crit-0001" });
  assert.equal(qRes.totalMatchedNodes, 1);
});

test("findReversePathsToRoots computes exact shortest paths from workspace roots to vulnerable transitive leaf", () => {
  const fx = buildPolyglotFixture();

  // vuln-leaf is reachable via:
  //   1. app-core -> serde -> vuln-leaf (2 hops)
  //   2. app-core -> insta -> serde -> vuln-leaf (3 hops)
  //   3. app-core -> cc -> syn@2.0.79 -> vuln-leaf (3 hops)
  //   4. app-core -> serde -> serde_derive -> syn@2.0.79 -> vuln-leaf (4 hops)
  const paths = DepsApp.findReversePathsToRoots(fx, "pkg:cargo/vuln-leaf@0.4.1", 6);
  assert.ok(paths.length >= 3, `expected >=3 paths, got ${paths.length}`);
  assert.equal(paths[0].hops, 2);
  assert.deepEqual(paths[0].purls, [
    "pkg:cargo/app-core@0.1.0",
    "pkg:cargo/serde@1.0.210",
    "pkg:cargo/vuln-leaf@0.4.1",
  ]);
  assert.deepEqual(paths[0].scopes, ["runtime", "runtime"]);

  // Cycle target still finds shortest path without looping
  const cycPaths = DepsApp.findReversePathsToRoots(fx, "pkg:npm/cyc-b@1.0.0", 4);
  assert.equal(cycPaths.length, 1);
  assert.deepEqual(cycPaths[0].purls, [
    "pkg:npm/ui-kit@1.0.0",
    "pkg:npm/cyc-a@1.0.0",
    "pkg:npm/cyc-b@1.0.0",
  ]);

  // Root target returns 0-hop self path; unknown returns []
  const rootPaths = DepsApp.findReversePathsToRoots(fx, "pkg:pypi/web-app@1.0.0");
  assert.equal(rootPaths.length, 1);
  assert.equal(rootPaths[0].hops, 0);
  assert.deepEqual(DepsApp.findReversePathsToRoots(fx, "pkg:cargo/does-not-exist@0.0.0"), []);
});

// ── 4. TooltipSpec & Search Index XSS Hardening ──────────────────────────

test("buildPackageTooltipSpec and buildDepsSearchIndex strictly escape XSS payloads and reject javascript: repo URLs", () => {
  const xssPayload = {
    schema: "vizz.deps/1",
    nodes: {
      "pkg:npm/evil@1.0.0": {
        purl: "pkg:npm/evil@1.0.0",
        ecosystem: "npm",
        name: '<script>alert(1)</script><img src=x onerror="evil()">',
        version: '1.0.0"><svg onload=alert(1)>',
        latestVersion: "2.0.0",
        depth: 1,
        runtimeReachable: true,
        scopes: ["runtime"],
        inDegree: 3,
        exclusiveSubtreeNodes: 5,
        exclusiveSubtreeBytes: 64000,
        activePlatformBytes: 64000,
        activePlatform: true,
        releaseAgeDays: 2,
        licenses: ["MIT<script>x</script>"],
        scorecardScore: 6.4,
        attestationsVerified: 1,
        sourceRepo: "javascript:alert(document.cookie)",
        advisoryIds: ["GHSA-xss-1"],
      },
      "pkg:cargo/good@1.0.0": {
        purl: "pkg:cargo/good@1.0.0",
        ecosystem: "cargo",
        name: "good",
        version: "1.0.0",
        depth: 1,
        runtimeReachable: true,
        scopes: ["runtime"],
        licenses: ["MIT"],
        sourceRepo: "https://github.com/example/good",
        advisoryIds: [],
      },
    },
    edges: [],
    roots: [],
    advisories: {
      "GHSA-xss-1": {
        id: "GHSA-xss-1",
        severity: "CRITICAL",
        summary: '<img src=x onerror=alert("xss")> bad parser',
        fixedVersions: ["2.0.0<script>"],
      },
    },
    metrics: { coolOffWindowDays: 14, licenseDistribution: { "MIT<script>x</script>": 1, MIT: 1 } },
  };

  const evilSpec = DepsApp.buildPackageTooltipSpec(xssPayload.nodes["pkg:npm/evil@1.0.0"], xssPayload);
  assert.equal(evilSpec.safeRepoUrl, null, "javascript: URL must be rejected");
  assert.equal(evilSpec.html.includes("<script"), false, "no raw <script in tooltip HTML");
  assert.equal(evilSpec.html.includes("<img"), false, "no raw <img in tooltip HTML");
  assert.equal(evilSpec.html.includes("javascript:"), false, "no javascript: href in tooltip HTML");
  assert.equal(evilSpec.cardHtml.includes("<script"), false, "no raw <script in cardHtml");
  assert.ok(evilSpec.html.includes("&lt;script&gt;"), "angle brackets are entity-escaped");

  const goodSpec = DepsApp.buildPackageTooltipSpec(xssPayload.nodes["pkg:cargo/good@1.0.0"], xssPayload);
  assert.equal(goodSpec.safeRepoUrl, "https://github.com/example/good");
  assert.ok(goodSpec.html.includes('href="https://github.com/example/good"'));
  assert.ok(goodSpec.html.includes('rel="noopener noreferrer"'));

  const index = DepsApp.buildDepsSearchIndex(xssPayload);
  assert.ok(index.some((i) => i.type === "package"));
  assert.ok(index.some((i) => i.type === "advisory"));
  assert.ok(index.some((i) => i.type === "license"));

  const renderedAll = index.map((it) => DepsApp.renderSearchItemHtml(it, VizCanvas)).join("\n");
  assert.equal(renderedAll.includes("<script"), false, "search item HTML escapes <script>");
  assert.equal(renderedAll.includes("<img"), false, "search item HTML escapes <img>");
  assert.ok(DepsApp.searchDepsIndex(index, "GHSA-xss-1").length >= 1);
  assert.ok(DepsApp.searchDepsIndex(index, "MIT").length >= 1);
});

// ── 5. mountDepsWorkbench & bootStandaloneDepsApp Mock-DOM Lifecycle ─────

test("mountDepsWorkbench supports mount, selectPackage, updatePayload, live advisory refresh, and clean dispose", async () => {
  const fx = buildPolyglotFixture();
  const { doc, win } = createMockDoc();
  const container = createMockElement("div", "band-supply-chain", doc);
  doc.body.appendChild(container);

  let fetchCalls = 0;
  const mockFetch = async (url, init) => {
    fetchCalls += 1;
    assert.equal(url, "/api/deps/refresh-advisories");
    assert.equal(init.method, "POST");
    const updated = structuredClone(fx);
    updated.metrics.cveSummary.uniqueAdvisories = 3;
    return { ok: true, status: 200, json: async () => updated };
  };

  const handle = DepsApp.mountDepsWorkbench(container, fx, {
    doc,
    win,
    liveApi: "/api",
    fetchFn: mockFetch,
    VizCanvas,
    PlateRegistry,
    TooltipDock,
    AtlasShell,
    DepsPlates,
  });

  assert.equal(handle.getState().disposed, false);
  const heroHost = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-hero-host"));
  assert.ok(heroHost && heroHost.innerHTML.includes("Transitive Dependency Graph"));
  assert.ok(heroHost.innerHTML.includes("Left-to-Right Flow (Root → Leaves)"));
  assert.equal(handle.getState().secondaryLens, "deps_treemap");

  // Check KPIs, Hero Flow, and integrated Reverse Path Drawer on selectPackage
  handle.selectPackage("pkg:cargo/vuln-leaf@0.4.1");
  assert.equal(handle.getState().selectedPurl, "pkg:cargo/vuln-leaf@0.4.1");
  const drawer = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-drawer"));
  assert.ok(drawer && drawer.hidden === false, "reverse drawer opened");
  assert.ok(drawer.innerHTML.includes("deps-inspector-grid"), "drawer uses two-column inspector grid");
  assert.ok(drawer.innerHTML.includes("RUSTSEC-2026-0042"), "drawer displays advisory");
  assert.ok(drawer.innerHTML.includes("app-core@0.1.0"), "drawer displays shortest root path");
  const flowLegend = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-flow-legend"));
  assert.ok(flowLegend && flowLegend.innerHTML.includes("Pinned:") && flowLegend.innerHTML.includes("Clear Pin"));

  // Switch secondary lens to Tree & Paths and verify tree mounts cleanly
  handle.setSecondaryLens("deps_tree");
  const treeScroll = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-tree-scroll"));
  assert.ok(treeScroll && treeScroll.innerHTML.includes("serde"), "Tree & Paths secondary lens mounted with direct rows");
  const expandAllBtn = createMockElement("button", "", doc);
  expandAllBtn.setAttribute("data-tree-action", "expand-all");
  container.dispatchEvent({ type: "click", target: expandAllBtn });
  assert.ok(treeScroll.innerHTML.includes("vuln-leaf"), "Expand All reveals transitive leaf in Tree & Paths");

  // Search and Cycle Inspector modals
  handle.openSearch();
  const cmdk = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-cmdk"));
  assert.ok(cmdk && cmdk.classList.contains("is-open"));
  handle.openCycles();
  const cycPop = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-cycles"));
  assert.ok(cycPop && cycPop.classList.contains("is-open"));
  assert.ok(cycPop.innerHTML.includes("cyc-a@1.0.0"));

  // Trigger live Refresh Advisories button
  const refreshBtn = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-refresh-btn"));
  assert.ok(refreshBtn, "live refresh button rendered when liveApi is set");
  refreshBtn.dispatchEvent({ type: "click" });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fetchCalls, 1);

  // updatePayload
  const nextFx = structuredClone(fx);
  nextFx.repoName = "updated-repo-name";
  handle.updatePayload(nextFx);
  const deck = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-deck"));
  assert.ok(deck && deck.innerHTML.includes("updated-repo-name"));

  // Dispose
  handle.dispose();
  assert.equal(handle.getState().disposed, true);
  // Idempotent second dispose
  handle.dispose();
});

test("bootStandaloneDepsApp auto-reads #vizz-deps-data, wires theme controller, and mounts live fontset selector", async () => {
  const fx = buildPolyglotFixture();
  const { doc, win } = createMockDoc();

  const pageEl = createMockElement("div", "deps-page", doc);
  pageEl.setAttribute("data-live", "1");
  const dataEl = createMockElement("script", "vizz-deps-data", doc);
  dataEl.textContent = JSON.stringify(fx);
  doc._byId.set("deps-page", pageEl);
  doc._byId.set("vizz-deps-data", dataEl);

  const fontFetch = async (url) => {
    if (url.endsWith("/fonts/fontsets")) {
      return {
        ok: true,
        json: async () => ({
          active: "public",
          fontsets: [
            { id: "public", label: "Public", status: "cached", cssUrl: "/api/fonts/fontsets/public.css" },
            { id: "plex", label: "Plex", status: "cached", cssUrl: "/api/fonts/fontsets/plex.css" },
          ],
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  const handle = DepsApp.bootStandaloneDepsApp({
    doc,
    win,
    fetchFn: fontFetch,
    VizCanvas,
    PlateRegistry,
    TooltipDock,
    AtlasShell,
    DepsPlates,
  });

  assert.ok(handle, "bootStandaloneDepsApp returned workbench handle");
  await new Promise((r) => setTimeout(r, 15));
  const slot = doc.getElementById("deps-fontset-slot");
  assert.ok(slot && slot.hidden === false, "live fontset selector revealed");
  assert.ok(doc.getElementById("deps-sel-fontset"), "fontset <select> mounted");

  handle.dispose();
  assert.equal(handle.getState().disposed, true);
});

test("bootStandaloneDepsApp integrates seamlessly with build_deps.py shell IDs and reports advisory refresh errors cleanly", async () => {
  const fx = buildPolyglotFixture();
  const { doc, win } = createMockDoc();
  doc.documentElement.setAttribute("data-live", "1");

  const deckEl = createMockElement("header", "deps-deck", doc);
  const pageEl = createMockElement("main", "deps-page", doc);
  const hoverEl = createMockElement("div", "deps-hover-panel", doc);
  hoverEl.innerHTML =
    '<div id="deps-ht-title"></div><div id="deps-ht-path"></div>' +
    '<button id="deps-ht-pin-btn"></button><button id="deps-ht-unpin-btn"></button>' +
    '<div id="deps-ht-meta"></div>';
  const cmdkEl = createMockElement("div", "deps-cmdk-bg", doc);
  cmdkEl.innerHTML =
    '<input id="deps-cmdk-input"><div id="deps-cmdk-stats"></div><div id="deps-cmdk-results"></div>';
  const modalEl = createMockElement("div", "deps-plate-modal", doc);
  const dataEl = createMockElement("script", "vizz-deps-data", doc);
  dataEl.textContent = JSON.stringify(fx);

  for (const el of [deckEl, pageEl, hoverEl, cmdkEl, modalEl, dataEl]) {
    doc._byId.set(el.id, el);
  }

  const failingFetch = async (url) => {
    if (url.endsWith("/deps/refresh-advisories")) {
      return { ok: false, status: 503, json: async () => ({}) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  const handle = DepsApp.bootStandaloneDepsApp({
    doc,
    win,
    fetchFn: failingFetch,
    VizCanvas,
    PlateRegistry,
    TooltipDock,
    AtlasShell,
    DepsPlates,
  });

  assert.ok(handle);
  assert.ok(deckEl.innerHTML.includes("example-polyglot-repo"), "deck mounted into external #deps-deck");
  handle.openSearch();
  assert.equal(cmdkEl.classList.contains("is-open"), true, "reused external #deps-cmdk-bg");
  assert.ok(doc.getElementById("deps-cmdk-results").innerHTML.includes("GHSA-crit-0001"));

  const refreshBtn = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-refresh-btn"));
  assert.ok(refreshBtn, "live refresh button rendered when <html data-live='1'>");
  refreshBtn.dispatchEvent({ type: "click" });
  await new Promise((r) => setTimeout(r, 10));
  const banner = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-banner"));
  assert.ok(banner && banner.hidden === false, "error banner shown on failed refresh");
  assert.match(banner.textContent, /^Could not\b/, "error copy follows design-system 'Could not' convention");

  handle.dispose();
});

test("mountDepsWorkbench renders an honest escaped empty state when no lockfiles exist", () => {
  const { doc, win } = createMockDoc();
  const root = createMockElement("div", "deps-empty-root", doc);
  const emptyPayload = {
    schema: "vizz.deps/1",
    repoName: "unlocked-repo",
    ecosystems: [],
    lockfiles: [],
    roots: [],
    nodes: {},
    edges: [],
    advisories: {},
    metrics: {},
    warnings: [
      'No supported lockfiles found (found unlocked manifest(s): <img onerror=x>pyproject.toml); generate a lockfile.',
    ],
  };

  const handle = DepsApp.mountDepsWorkbench(root, emptyPayload, {
    doc,
    win,
    standalone: false,
    VizCanvas,
    PlateRegistry,
    TooltipDock,
    AtlasShell,
    DepsPlates,
  });

  const heroEmpty = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-hero-empty"));
  const heroCanvas = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_flow"));
  assert.ok(heroEmpty && heroEmpty.hidden === false, "hero empty state revealed when no lockfiles exist");
  assert.ok(heroCanvas && heroCanvas.hidden === true, "hero canvas hidden when no lockfiles exist");
  assert.ok(
    heroEmpty.innerHTML.includes("No supported lockfiles found"),
    "no-lockfile warning shown inside Hero stage instead of filter-empty copy"
  );
  assert.ok(
    !heroEmpty.innerHTML.includes("No dependencies match the active filters"),
    "hero must not blame active filters when repo has no lockfiles"
  );
  assert.ok(
    !heroEmpty.innerHTML.includes("<img onerror"),
    "hero warning text must be HTML-escaped"
  );
  assert.ok(heroEmpty.innerHTML.includes("&lt;img onerror=x&gt;"), "angle brackets escaped in hero empty state");

  // Switching to Tree & Paths secondary lens also renders the honest escaped empty state
  handle.setSecondaryLens("deps_tree");
  const treeScroll = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-tree-scroll"));
  assert.ok(treeScroll, "tree scroll element mounted");
  assert.ok(
    treeScroll.innerHTML.includes("No supported lockfiles found"),
    "no-lockfile warning shown in Tree & Paths instead of filter-empty copy"
  );
  assert.ok(
    !treeScroll.innerHTML.includes("No dependencies match the active filters"),
    "tree must not blame active filters when repo has no lockfiles"
  );
  assert.ok(
    !treeScroll.innerHTML.includes("<img onerror"),
    "tree warning text must be HTML-escaped"
  );

  handle.dispose();
});

// ── 6. PR #51 Review Regression Tests (A1–A13, B1–B2) ────────────────────

test("A1: TooltipDock pin preserves card DOM on subsequent hover, skips redundant repaints, and × unpin hides panel", () => {
  const fx = buildPolyglotFixture();
  const { doc, win } = createMockDoc();
  const deckEl = createMockElement("header", "deps-deck", doc);
  const pageEl = createMockElement("main", "deps-page", doc);
  const hoverEl = createMockElement("div", "deps-hover-panel", doc);
  hoverEl.innerHTML =
    '<div id="deps-ht-title"></div><div id="deps-ht-path"></div>' +
    '<button id="deps-ht-pin-btn"></button><button id="deps-ht-unpin-btn"></button>' +
    '<div id="deps-ht-meta"></div>';
  const dataEl = createMockElement("script", "vizz-deps-data", doc);
  dataEl.textContent = JSON.stringify(fx);
  for (const el of [deckEl, pageEl, hoverEl, dataEl]) doc._byId.set(el.id, el);

  const handle = DepsApp.bootStandaloneDepsApp({
    doc,
    win,
    VizCanvas,
    PlateRegistry,
    TooltipDock,
    AtlasShell,
    DepsPlates,
  });

  // Compute exact Hero deps_flow node coordinates at rendered size (stage clientWidth=720 × desiredH)
  const reg = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(reg, { VizCanvas });
  const flowState = { ecosystem: "all", scopes: ["runtime", "optional", "peer", "build", "dev"], risk: "all", query: "", density: "fit", colorAxis: "age", edgeMode: "reduced" };
  const desiredH = DepsPlates.computeFlowDesiredHeight(fx, flowState, { w: 720, maxFitHeight: 660 });
  const flowLayout = reg.get("deps_flow").computeLayout(fx, flowState, { w: 720, h: desiredH, dpr: 2 });
  const itemA = flowLayout.items.find((i) => i.purl === "pkg:cargo/serde@1.0.210");
  const itemB = flowLayout.items.find((i) => i.purl === "pkg:pypi/requests@2.32.3");
  assert.ok(itemA && itemB, "flow layout contains both serde and requests");

  const canvas = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_flow"));
  assert.ok(canvas, "Hero deps_flow canvas mounted");
  const titleEl = doc.getElementById("deps-ht-title");
  const pathEl = doc.getElementById("deps-ht-path");
  const pinBtn = doc.getElementById("deps-ht-pin-btn");
  const unpinBtn = doc.getElementById("deps-ht-unpin-btn");

  // Hover pkgA -> card renders pkgA
  canvas.dispatchEvent({ type: "mousemove", clientX: itemA.cx, clientY: itemA.cy });
  assert.equal(titleEl.textContent, "serde@1.0.210");
  assert.equal(pathEl.textContent, "pkg:cargo/serde@1.0.210");
  assert.equal(hoverEl.classList.contains("is-vis"), true);

  // Moving 1px inside the same pkgA mark must NOT repaint the canvas redundantly
  const opsAfterFirstHover = canvas._ctx.ops.length;
  canvas.dispatchEvent({ type: "mousemove", clientX: itemA.cx + 1, clientY: itemA.cy });
  assert.equal(canvas._ctx.ops.length, opsAfterFirstHover, "redundant repaint skipped on same hit");

  // Pin pkgA, then hover pkgB -> pinned card MUST preserve pkgA DOM
  pinBtn.dispatchEvent({ type: "click" });
  assert.equal(hoverEl.classList.contains("is-pinned"), true);
  canvas.dispatchEvent({ type: "mousemove", clientX: itemB.cx, clientY: itemB.cy });
  assert.equal(hoverEl.classList.contains("is-pinned"), true);
  assert.equal(titleEl.textContent, "serde@1.0.210", "pinned title must not be clobbered by hover over pkgB");
  assert.equal(pathEl.textContent, "pkg:cargo/serde@1.0.210", "pinned PURL must not be clobbered");

  // Hover panel and click × unpin button -> MUST hide panel completely (not leave it open!)
  hoverEl.dispatchEvent({ type: "mouseenter" });
  unpinBtn.dispatchEvent({ type: "click" });
  assert.equal(hoverEl.classList.contains("is-pinned"), false);
  assert.equal(hoverEl.classList.contains("is-vis"), false, "× button must hide the pinned preview panel");

  handle.dispose();
});

test("A2: Fullscreen modal uses isolated modalRenderers so modal Treemap drill repaints modal and closing preserves card hitTest", () => {
  const fx = buildPolyglotFixture();
  const { doc, win } = createMockDoc();
  const container = createMockElement("div", "deps-modal-test", doc);
  doc.body.appendChild(container);

  const handle = DepsApp.mountDepsWorkbench(container, fx, {
    doc,
    win,
    standalone: false,
    VizCanvas,
    PlateRegistry,
    TooltipDock,
    AtlasShell,
    DepsPlates,
  });

  // Open fullscreen modal for deps_treemap
  const expTrigger = createMockElement("button", "", doc);
  expTrigger.setAttribute("data-expand-plate", "deps_treemap");
  container.dispatchEvent({ type: "click", target: expTrigger });

  const modalBody = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-modal-body"));
  const modalCanvas = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-modal-canvas"));
  const cardCanvas = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_treemap"));
  assert.ok(modalBody && modalCanvas && cardCanvas);
  modalBody.clientWidth = 1280;
  modalBody.clientHeight = 720;

  // Compute an ecosystem group header point at modal layout dims (720×400 default mock body -> let's match modalBody.clientWidth/Height)
  const reg = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(reg, { VizCanvas });
  // Modal initially painted at mock element default clientWidth=720, clientHeight=400; trigger repaint at 1280×720
  handle.repaint();
  const modalLayout = reg.get("deps_treemap").computeLayout(fx, { measure: "exclusiveNodes", colorAxis: "ecosystem" }, { w: 1280, h: 720, dpr: 2 });
  const ecoGrp = modalLayout.groups.find((g) => g.level === "ecosystem");
  assert.ok(ecoGrp, "ecosystem group header present in modal treemap");

  // Drill inside modal -> BOTH modal canvas and card canvas repaint and state updates
  modalCanvas._ctx.ops.length = 0;
  cardCanvas._ctx.ops.length = 0;
  modalCanvas.dispatchEvent({
    type: "click",
    clientX: ecoGrp.x + 10,
    clientY: ecoGrp.y + 8,
  });
  assert.equal(handle.getState().treemapDrillEco, ecoGrp.ecosystem, "modal treemap drill updated drillEcosystem");
  assert.ok(modalCanvas._ctx.ops.length > 0, "modal canvas repainted on modal treemap drill");
  assert.ok(cardCanvas._ctx.ops.length > 0, "inline card canvas also repainted on modal treemap drill");

  // Close modal -> modal listeners detached and inline card hitTest still uses card dims (720×400)
  const closeBtn = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-modal-close"));
  closeBtn.dispatchEvent({ type: "click" });

  // Clicking the closed modal canvas must NOT trigger any new selection or drill
  const drilledEcoBefore = handle.getState().treemapDrillEco;
  const drilledLayoutCard = reg.get("deps_treemap").computeLayout(
    fx,
    { measure: "exclusiveNodes", colorAxis: "ecosystem", drillEcosystem: drilledEcoBefore },
    { w: 720, h: 400, dpr: 2 }
  );
  const cardCell = drilledLayoutCard.cells[0];
  assert.ok(cardCell, "inline card layout has cells");
  modalCanvas.dispatchEvent({ type: "click", clientX: cardCell.x + 2, clientY: cardCell.y + 2 });
  assert.equal(handle.getState().selectedPurl, null, "detached modal canvas ignores clicks after close");

  // Clicking the inline card canvas at card coordinates selects the exact package cleanly
  cardCanvas.dispatchEvent({
    type: "click",
    clientX: cardCell.x + cardCell.w * 0.5,
    clientY: cardCell.y + cardCell.h * 0.5,
  });
  assert.equal(handle.getState().selectedPurl, cardCell.purl, "inline card hitTest preserved after modal close");

  handle.dispose();
});

test("A3: Plate zoom resizes canvas to cssW*z x cssH*z at native DPR without ctx.scale stretch and preserves 1:1 pointer hitTest", () => {
  const fx = buildPolyglotFixture();
  const { doc, win } = createMockDoc();
  const container = createMockElement("div", "deps-zoom-test", doc);
  doc.body.appendChild(container);

  const handle = DepsApp.mountDepsWorkbench(container, fx, {
    doc,
    win,
    standalone: false,
    VizCanvas,
    PlateRegistry,
    TooltipDock,
    AtlasShell,
    DepsPlates,
  });

  const reg = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(reg, { VizCanvas });

  // 1. Zoom Hero deps_flow to 1.5x (two +25% clicks)
  const flowCanvas = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_flow"));
  assert.ok(flowCanvas, "Hero deps_flow canvas mounted");
  const flowZoomInBtn = createMockElement("button", "", doc);
  flowZoomInBtn.setAttribute("data-zoom-plate", "deps_flow");
  flowZoomInBtn.setAttribute("data-zoom-dir", "1");

  const flowState = { ecosystem: "all", scopes: ["runtime", "optional", "peer", "build", "dev"], risk: "all", query: "", density: "fit", colorAxis: "age", edgeMode: "reduced" };
  const baseFlowH = DepsPlates.computeFlowDesiredHeight(fx, flowState, { w: 720, maxFitHeight: 580 });
  flowCanvas._ctx.ops.length = 0;
  container.dispatchEvent({ type: "click", target: flowZoomInBtn });
  container.dispatchEvent({ type: "click", target: flowZoomInBtn });

  const flowZoomW = Math.round(720 * 1.5);
  const flowZoomH = Math.round(baseFlowH * 1.5);
  assert.equal(flowCanvas.style.width, `${flowZoomW}px`);
  assert.equal(flowCanvas.style.height, `${flowZoomH}px`);
  assert.equal(flowCanvas.width, flowZoomW * win.devicePixelRatio);
  assert.equal(flowCanvas.height, flowZoomH * win.devicePixelRatio);
  assert.equal(
    flowCanvas._ctx.ops.some((op) => Array.isArray(op) && op[0] === "scale" && op[1] === 1.5),
    false,
    "deps_flow must not blur bitmap with ctx.scale(z, z)"
  );

  const zoomedFlowLayout = reg.get("deps_flow").computeLayout(fx, flowState, { w: flowZoomW, h: flowZoomH, dpr: 2 });
  const targetFlowItem = zoomedFlowLayout.items.find((i) => i.purl === "pkg:cargo/serde@1.0.210");
  assert.ok(targetFlowItem);
  flowCanvas.dispatchEvent({ type: "click", clientX: targetFlowItem.cx, clientY: targetFlowItem.cy });
  assert.equal(handle.getState().selectedPurl, targetFlowItem.purl, "zoomed deps_flow 1:1 click hits exact package");

  // Zoom reset button restores 100% cleanly
  const flowZoomResetBtn = createMockElement("button", "", doc);
  flowZoomResetBtn.setAttribute("data-zoom-plate", "deps_flow");
  flowZoomResetBtn.setAttribute("data-zoom-dir", "0");
  container.dispatchEvent({ type: "click", target: flowZoomResetBtn });
  const zpctEl = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-zpct-deps_flow"));
  assert.equal(zpctEl.textContent, "100%");
  assert.equal(flowCanvas.width, 720 * win.devicePixelRatio);

  // 2. Zoom active secondary lens (deps_treemap) to 1.5x at native DPR
  const tmCanvas = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_treemap"));
  assert.ok(tmCanvas, "default secondary deps_treemap canvas mounted");
  const tmZoomInBtn = createMockElement("button", "", doc);
  tmZoomInBtn.setAttribute("data-zoom-plate", "deps_treemap");
  tmZoomInBtn.setAttribute("data-zoom-dir", "1");

  tmCanvas._ctx.ops.length = 0;
  container.dispatchEvent({ type: "click", target: tmZoomInBtn });
  container.dispatchEvent({ type: "click", target: tmZoomInBtn });

  const expectedCssW = Math.round(720 * 1.5);
  const expectedCssH = Math.round(400 * 1.5);
  assert.equal(tmCanvas.style.width, `${expectedCssW}px`);
  assert.equal(tmCanvas.style.height, `${expectedCssH}px`);
  assert.equal(tmCanvas.width, expectedCssW * win.devicePixelRatio);
  assert.equal(tmCanvas.height, expectedCssH * win.devicePixelRatio);
  assert.equal(
    tmCanvas._ctx.ops.some((op) => Array.isArray(op) && op[0] === "scale" && op[1] === 1.5),
    false,
    "secondary plate must not blur bitmap with ctx.scale(z, z)"
  );

  const zoomedTmLayout = reg.get("deps_treemap").computeLayout(
    fx,
    { measure: "exclusiveNodes", colorAxis: "ecosystem" },
    { w: expectedCssW, h: expectedCssH, dpr: 2 }
  );
  const tmCell = zoomedTmLayout.cells.find((c) => c.purl === "pkg:pypi/requests@2.32.3") || zoomedTmLayout.cells[0];
  assert.ok(tmCell);
  tmCanvas.dispatchEvent({ type: "click", clientX: tmCell.x + tmCell.w * 0.5, clientY: tmCell.y + tmCell.h * 0.5 });
  assert.equal(handle.getState().selectedPurl, tmCell.purl, "zoomed secondary lens 1:1 click hits exact package");

  // 3. Verify deps_bowtie zero column overlap at 1.5x AND at narrow 360px widths
  const zoomedLayout = reg.get("deps_bowtie").computeLayout(fx, {}, { w: expectedCssW, h: expectedCssH, dpr: 2 });
  assert.ok(zoomedLayout.colXs[0] + zoomedLayout.colW < zoomedLayout.colXs[1], "col 0 & col 1 do not overlap at 1.5x");
  assert.ok(zoomedLayout.colXs[1] + zoomedLayout.colW < zoomedLayout.colXs[2], "col 1 & col 2 do not overlap at 1.5x");

  const narrowLayout = reg.get("deps_bowtie").computeLayout(fx, {}, { w: 360, h: 220, dpr: 2 });
  assert.ok(narrowLayout.colXs[0] + narrowLayout.colW < narrowLayout.colXs[1], "col 0 & col 1 do not overlap at narrow width");
  assert.ok(narrowLayout.colXs[1] + narrowLayout.colW < narrowLayout.colXs[2], "col 1 & col 2 do not overlap at narrow width");

  handle.dispose();
});

test("A4 & A5: Terrain clamps negative releaseAgeDays without NaN; Bow-Tie same-column edges bow into gutter without crossing x < 0", () => {
  const fx = buildPolyglotFixture();
  fx.nodes["pkg:pypi/urllib3@2.2.2"].releaseAgeDays = -5; // simulated local clock skew

  const reg = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(reg, { VizCanvas });

  // A4: Terrain releaseAge axis must produce 100% finite coordinates even with negative releaseAgeDays
  const terrainDef = reg.get("deps_terrain");
  const tLayout = terrainDef.computeLayout(fx, { xAxis: "fanIn", yAxis: "releaseAge" }, { w: 640, h: 390, dpr: 2 });
  assert.ok(tLayout.points.length > 0);
  for (const pt of tLayout.points) {
    assert.equal(Number.isFinite(pt.x), true, `finite x for ${pt.purl}`);
    assert.equal(Number.isFinite(pt.y), true, `finite y for ${pt.purl}`);
    assert.equal(Number.isFinite(pt.nx), true, `finite nx for ${pt.purl}`);
    assert.equal(Number.isFinite(pt.ny), true, `finite ny for ${pt.purl}`);
  }

  // A5: Bow-Tie same-column edges (root app-core -> direct serde, both in Column 0) bow into gutter (x >= col0 right edge, never < 0)
  const btDef = reg.get("deps_bowtie");
  const btLayout = btDef.computeLayout(fx, {}, { w: 720, h: 420, dpr: 2 });
  const sameColEdge = btLayout.edges.find(
    (e) => e.source === "pkg:cargo/app-core@0.1.0" && e.target === "pkg:cargo/serde@1.0.210"
  );
  assert.ok(sameColEdge && sameColEdge.a.col === 0 && sameColEdge.b.col === 0, "fixture has col 0 -> col 0 edge");

  const ctx = createMockCtx();
  btDef.paintBase(ctx, btLayout, AtlasShell.DEFAULT_PALETTES.light);
  btDef.paintOverlay(ctx, btLayout, { purl: "pkg:cargo/app-core@0.1.0" }, AtlasShell.DEFAULT_PALETTES.light);
  for (const op of ctx.ops) {
    if (Array.isArray(op) && op[0] === "bezierCurveTo") {
      const [, cp1x, , cp2x, , x] = op;
      assert.ok(cp1x >= 0 && cp2x >= 0 && x >= 0, `Bow-Tie bezier must never cross x < 0: ${JSON.stringify(op)}`);
    }
  }
  const col0Right = sameColEdge.a.x + sameColEdge.a.w;
  const hasGutterBow = ctx.ops.some(
    (op) =>
      Array.isArray(op) &&
      op[0] === "bezierCurveTo" &&
      op[1] > col0Right &&
      op[3] > col0Right &&
      Math.abs(op[5] - col0Right) < 0.01
  );
  assert.equal(hasGutterBow, true, "same-column edge bows into inter-column gutter anchored on inner edge");
});

test("A6: bootStandaloneDepsApp disposes themeCtrl, repaints onFontsReady, restores localStorage fontset, and ignores post-dispose refresh errors", async () => {
  const fx = buildPolyglotFixture();
  const { doc, win } = createMockDoc();
  doc.documentElement.setAttribute("data-live", "1");

  // Track window listener add/remove to assert zero leaks
  let winListenerCount = 0;
  const origAdd = win.addEventListener;
  const origRem = win.removeEventListener;
  win.addEventListener = (ev, fn) => {
    winListenerCount += 1;
    origAdd(ev, fn);
  };
  win.removeEventListener = (ev, fn) => {
    winListenerCount -= 1;
    origRem(ev, fn);
  };

  // Persisted fontset in localStorage
  const storageMap = new Map([["vizz-fontset", "plex"]]);
  win.localStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
  };

  // Mock doc.fonts with ready + loadingdone event listener tracking
  let fontListeners = [];
  let resolveFontsReady;
  doc.fonts = {
    ready: new Promise((r) => {
      resolveFontsReady = r;
    }),
    addEventListener: (ev, fn) => {
      if (ev === "loadingdone") fontListeners.push(fn);
    },
    removeEventListener: (ev, fn) => {
      if (ev === "loadingdone") fontListeners = fontListeners.filter((f) => f !== fn);
    },
  };

  const fontLink = createMockElement("link", "vizz-fontset-css", doc);
  doc._byId.set("vizz-fontset-css", fontLink);
  const pageEl = createMockElement("main", "deps-page", doc);
  const dataEl = createMockElement("script", "vizz-deps-data", doc);
  dataEl.textContent = JSON.stringify(fx);
  doc._byId.set("deps-page", pageEl);
  doc._byId.set("vizz-deps-data", dataEl);

  let rejectRefresh;
  const mockFetch = (url) => {
    if (url.endsWith("/fonts/fontsets")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          active: "public",
          fontsets: [
            { id: "public", label: "Public", status: "cached", cssUrl: "/api/fonts/fontsets/public.css" },
            { id: "plex", label: "Plex", status: "cached", cssUrl: "/api/fonts/fontsets/plex.css" },
          ],
        }),
      });
    }
    if (url.endsWith("/deps/refresh-advisories")) {
      return new Promise((_res, rej) => {
        rejectRefresh = rej;
      });
    }
    return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
  };

  const handle = DepsApp.bootStandaloneDepsApp({
    doc,
    win,
    fetchFn: mockFetch,
    VizCanvas,
    PlateRegistry,
    TooltipDock,
    AtlasShell,
    DepsPlates,
  });

  // 1. Fontset persistence restored on boot
  await new Promise((r) => setTimeout(r, 10));
  const sel = doc.getElementById("deps-sel-fontset");
  assert.ok(sel, "fontset selector mounted");
  assert.equal(sel.value, "plex", "restored persisted localStorage fontset on boot");
  assert.equal(doc.documentElement.getAttribute("data-app-font"), "plex");
  assert.equal(fontLink.getAttribute("href"), "/api/fonts/fontsets/plex.css");

  // 2. onFontsReady triggers canvas repaint on both Hero Flow and active secondary lens
  const flowCanvas = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_flow"));
  const tmCanvas = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_treemap"));
  flowCanvas._ctx.ops.length = 0;
  tmCanvas._ctx.ops.length = 0;
  resolveFontsReady();
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(flowCanvas._ctx.ops.length > 0, "onFontsReady repainted Hero deps_flow");
  assert.ok(tmCanvas._ctx.ops.length > 0, "onFontsReady repainted active secondary plate");

  // 3. Trigger live advisory refresh, dispose before it rejects, then reject -> zero post-dispose mutation & zero leaks
  const refreshBtn = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-refresh-btn"));
  const banner = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-banner"));
  refreshBtn.dispatchEvent({ type: "click" });
  const bannerBeforeDispose = banner.textContent;
  handle.dispose();

  assert.equal(winListenerCount, 0, "bootStandaloneDepsApp.dispose() must remove all window listeners including themeCtrl");
  assert.equal(fontListeners.length, 0, "dispose() must remove doc.fonts loadingdone listener");

  rejectRefresh(new Error("network down"));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(banner.textContent, bannerBeforeDispose, "rejected refresh after dispose must not mutate banner");
});

test("A7, A11, A12, A13, B2: Treemap drill reset, explicit row collapse under filter, scope-filtered Hive/Matrix, dynamic coolOff, right-edge Terrain flip, single-plate toggle, 409 error copy, prototype safety", async () => {
  const fx = buildPolyglotFixture();
  fx.metrics.coolOffWindowDays = 30;
  // Add a prototype-polluting advisory key to verify B2 guard
  fx.nodes["pkg:cargo/serde@1.0.210"].advisoryIds = ["constructor"];
  const { doc, win } = createMockDoc();
  const container = createMockElement("div", "deps-misc-test", doc);
  doc.body.appendChild(container);

  const mockFetch409 = async (url, init) => {
    assert.equal(url, "/api/deps/refresh-advisories");
    assert.equal(init.headers["Content-Type"], "application/json");
    return {
      ok: false,
      status: 409,
      json: async () => ({ error: "Advisory refresh is disabled in --offline mode" }),
    };
  };

  const handle = DepsApp.mountDepsWorkbench(container, fx, {
    doc,
    win,
    standalone: true,
    liveApi: "/api",
    fetchFn: mockFetch409,
    VizCanvas,
    PlateRegistry,
    TooltipDock,
    AtlasShell,
    DepsPlates,
  });

  // B2: Prototype keys on nodes & advisories must never resolve to Object.prototype functions
  handle.selectPackage("toString");
  assert.equal(handle.getState().selectedPurl, null, "selectPackage ignores Object.prototype keys");
  const serdeSpec = DepsApp.buildPackageTooltipSpec(fx.nodes["pkg:cargo/serde@1.0.210"], fx);
  assert.ok(serdeSpec.badges.some((b) => b.label === "constructor (UNKNOWN)"), "prototype advisory id treated as missing, not Function");

  // A11: Dynamic coolOffWindowDays (30d) interpolated into search badges, Hero legend, Radial & Terrain
  const idx = DepsApp.buildDepsSearchIndex(fx);
  const ccItem = idx.find((it) => it.purl === "pkg:cargo/cc@1.1.30");
  assert.equal(ccItem.badge, "<30d");
  const flowLeg = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-flow-legend"));
  assert.ok(flowLeg && flowLeg.innerHTML.includes("&lt;30d") && flowLeg.innerHTML.includes("30–90d"));

  handle.setSecondaryLens("deps_radial");
  const secondaryHost = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-secondary-host"));
  const radialLeg = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-legend-deps_radial"));
  assert.ok(radialLeg && secondaryHost.innerHTML.includes("Age/&lt;30d"));

  handle.setSecondaryLens("deps_terrain");
  const terrainLeg = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-legend-deps_terrain"));
  assert.ok(terrainLeg && secondaryHost.innerHTML.includes("&lt;30d cool-off"));

  const reg = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(reg, { VizCanvas });
  const rCtx = createMockCtx();
  const rDef = reg.get("deps_radial");
  rDef.paintBase(rCtx, rDef.computeLayout(fx, {}, { w: 560, h: 390, dpr: 1 }), AtlasShell.DEFAULT_PALETTES.light);
  assert.ok(rCtx.ops.some((op) => Array.isArray(op) && op[0] === "fillText" && String(op[1]).includes("<30d")));

  // A11: Terrain right-edge callout flips left of dot & interpolates <30d
  const tDef = reg.get("deps_terrain");
  const tLayout = tDef.computeLayout(fx, { xAxis: "fanIn", yAxis: "releaseAge" }, { w: 640, h: 390, dpr: 1 });
  const maxRightPt = tLayout.points.reduce((best, p) => (p.x > best.x ? p : best), tLayout.points[0]);
  maxRightPt.risk = 100; // guarantee it's labeled
  maxRightPt.x = tLayout.w - 15;
  const tCtx = createMockCtx();
  tDef.paintBase(tCtx, tLayout, AtlasShell.DEFAULT_PALETTES.light);
  assert.ok(tCtx.ops.some((op) => Array.isArray(op) && op[0] === "fillText" && String(op[1]).includes("<30d")));
  const flippedText = tCtx.ops.find(
    (op) => Array.isArray(op) && op[0] === "fillText" && op[1] === maxRightPt.node.name
  );
  assert.ok(flippedText && flippedText[2] < maxRightPt.x, "right-edge Terrain callout flips left of dot");

  // A11: Hive and Matrix respect allowedScopes on traversed edges
  const scopeFx = structuredClone(fx);
  scopeFx.nodes["pkg:cargo/vuln-leaf@0.4.1"].scopes = ["runtime", "dev"];
  scopeFx.nodes["pkg:cargo/serde@1.0.210"].scopes = ["runtime", "dev"];
  // Only runtime edge connects serde -> vuln-leaf; when filtering scopes=["dev"], neither Hive nor Matrix should traverse it!
  const hiveDev = reg.get("deps_watershed").computeLayout(scopeFx, { mode: "hive", scopes: ["dev"] }, { w: 640, h: 390, dpr: 1 });
  assert.equal(hiveDev.hiveEdges.some((e) => e.scope !== "dev"), false, "Hive filters edges by allowedScopes");
  const matDev = reg.get("deps_matrix").computeLayout(scopeFx, { metric: "reach", scopes: ["dev"] }, { w: 640, h: 390, dpr: 1 });
  assert.equal(
    matDev.cells.some((c) => c.directPurl === "pkg:cargo/serde@1.0.210" && c.hubPurl === "pkg:cargo/vuln-leaf@0.4.1"),
    false,
    "Matrix BFS filters outgoing edges by allowedScopes"
  );

  // A7: Drilling into cargo then switching ecosystem filter to pypi clears stale treemapDrillEco
  handle.setSecondaryLens("deps_treemap");
  const tmCardCanvas = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_treemap"));
  const tmLayout = reg.get("deps_treemap").computeLayout(fx, { measure: "exclusiveNodes", colorAxis: "ecosystem" }, { w: 720, h: 400, dpr: 2 });
  const cargoGrp = tmLayout.groups.find((g) => g.level === "ecosystem" && g.ecosystem === "cargo");
  assert.ok(cargoGrp);
  tmCardCanvas.dispatchEvent({ type: "click", clientX: cargoGrp.x + 8, clientY: cargoGrp.y + 8 });
  assert.equal(handle.getState().treemapDrillEco, "cargo");

  const pypiPill = createMockElement("button", "", doc);
  pypiPill.setAttribute("data-filter-eco", "pypi");
  container.dispatchEvent({ type: "click", target: pypiPill });
  assert.equal(handle.getState().treemapDrillEco, null, "conflicting ecosystem filter clears stale treemap drill");

  // A7: updatePayload dropping drilled ecosystem clears treemapDrillEco
  const allPill = createMockElement("button", "", doc);
  allPill.setAttribute("data-filter-eco", "all");
  container.dispatchEvent({ type: "click", target: allPill });
  tmCardCanvas.dispatchEvent({ type: "click", clientX: cargoGrp.x + 8, clientY: cargoGrp.y + 8 });
  assert.equal(handle.getState().treemapDrillEco, "cargo");
  const pypiOnlyFx = structuredClone(fx);
  pypiOnlyFx.ecosystems = ["pypi"];
  for (const k of Object.keys(pypiOnlyFx.nodes)) {
    if (pypiOnlyFx.nodes[k].ecosystem !== "pypi") delete pypiOnlyFx.nodes[k];
  }
  handle.updatePayload(pypiOnlyFx);
  assert.equal(handle.getState().treemapDrillEco, null, "updatePayload clears dropped drilled ecosystem");

  // Restore full fixture for tree collapse + A12 + A13 checks
  handle.updatePayload(fx);

  // A11: Explicit row collapse works even when risk filter is active (Tree & Paths lens)
  handle.setSecondaryLens("deps_tree");
  const riskBtn = createMockElement("button", "", doc);
  riskBtn.setAttribute("data-filter-risk", "cve");
  container.dispatchEvent({ type: "click", target: riskBtn });
  const treeScroll = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-tree-scroll"));
  const serdeRowId = "runtime:pkg:cargo/serde@1.0.210";
  assert.ok(
    treeScroll.innerHTML.includes(`data-row-id="${serdeRowId}&gt;pkg:cargo/vuln-leaf@0.4.1"`),
    "auto-expanded child under cve filter"
  );
  const toggleRowBtn = createMockElement("button", "", doc);
  toggleRowBtn.setAttribute("data-toggle-row", serdeRowId);
  container.dispatchEvent({ type: "click", target: toggleRowBtn });
  assert.equal(
    treeScroll.innerHTML.includes(`data-row-id="${serdeRowId}&gt;`),
    false,
    "explicit user collapse hides children even while filter is active"
  );

  // A12: Single-plate control toggle repaints only targeted plate without rebuilding other canvases
  handle.setSecondaryLens("deps_matrix");
  const flowCanvasBefore = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_flow"));
  const matCanvasBefore = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_matrix"));
  flowCanvasBefore._ctx.ops.length = 0;
  matCanvasBefore._ctx.ops.length = 0;
  const matCtl = createMockElement("button", "", doc);
  matCtl.setAttribute("data-plate-ctl", "matrixMetric");
  matCtl.setAttribute("data-val", "hops");
  container.dispatchEvent({ type: "click", target: matCtl });
  const matCanvasAfter = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_matrix"));
  assert.equal(matCanvasAfter, matCanvasBefore, "single-plate toggle preserves existing matrix canvas DOM node");
  assert.ok(matCanvasAfter._ctx.ops.length > 0, "targeted matrix plate repainted");
  assert.equal(flowCanvasBefore._ctx.ops.length, 0, "unrelated Hero flow canvas was not repainted");

  matCanvasAfter._ctx.ops.length = 0;
  flowCanvasBefore._ctx.ops.length = 0;
  const flowCtl = createMockElement("button", "", doc);
  flowCtl.setAttribute("data-plate-ctl", "flowEdgeMode");
  flowCtl.setAttribute("data-val", "all");
  container.dispatchEvent({ type: "click", target: flowCtl });
  const flowCanvasAfter = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_flow"));
  assert.equal(flowCanvasAfter, flowCanvasBefore, "Hero flow toggle preserves existing flow canvas DOM node");
  assert.ok(flowCanvasAfter._ctx.ops.length > 0, "targeted Hero flow plate repainted");
  assert.equal(matCanvasAfter._ctx.ops.length, 0, "unrelated active secondary lens was not repainted");

  // A13: 409 server error message surfaced in banner + embedded modal backdrop closes modal
  const refreshBtn = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-refresh-btn"));
  refreshBtn.dispatchEvent({ type: "click" });
  await new Promise((r) => setTimeout(r, 10));
  const banner = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-banner"));
  assert.equal(banner.hidden, false);
  assert.match(banner.textContent, /^Could not refresh advisories: Advisory refresh is disabled in --offline mode$/);

  handle.openCycles();
  const cyclesEl = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-cycles"));
  assert.equal(cyclesEl.classList.contains("is-open"), true);
  container.dispatchEvent({ type: "click", target: cyclesEl });
  assert.equal(cyclesEl.classList.contains("is-open"), false, "backdrop click closes embedded cycles modal");

  handle.dispose();
});

// ── 7. Phase 4 (vz-ygmb): Lean 4 / Lake / Reservoir UI & Plate Tests ─────

function buildLean4Fixture() {
  const mathlibRev = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
  const aesopRev = "b2c3d4e5f60718293a4b5c6d7e8f901234567890";
  const batteriesRev = "c3d4e5f60718293a4b5c6d7e8f9012345678901a";
  const qqRev = "d4e5f60718293a4b5c6d7e8f9012345678901ab2";
  const lintRev = "e5f60718293a4b5c6d7e8f9012345678901ab2c3";
  const docGenRev = "f60718293a4b5c6d7e8f9012345678901ab2c3d4";
  const toolchain = "leanprover/lean4:v4.38.0-rc2";

  const rootPurl = "pkg:generic/lean-proof-lab@local";
  const mathlibPurl = `pkg:github/leanprover-community/mathlib4@${mathlibRev}`;
  const aesopPurl = `pkg:github/leanprover-community/aesop@${aesopRev}`;
  const batteriesPurl = `pkg:github/leanprover-community/batteries@${batteriesRev}`;
  const qqPurl = `pkg:github/leanprover-community/quote4@${qqRev}`;
  const lintPurl = `pkg:github/leanprover-community/batteries-lint@${lintRev}`;
  const docGenPurl = `pkg:github/leanprover/doc-gen4@${docGenRev}`;

  const nodes = {
    [rootPurl]: {
      purl: rootPurl,
      ecosystem: "lean",
      name: "lean-proof-lab",
      version: "local",
      leanToolchain: toolchain,
      isRoot: true,
      isWorkspace: true,
      depth: 0,
      runtimeReachable: true,
      scopes: [],
      inDegree: 0,
      outDegree: 4,
      exclusiveSubtreeNodes: 0,
      exclusiveSubtreeBytes: 0,
      activePlatform: true,
      licenses: ["Apache-2.0"],
      advisoryIds: [],
    },
    [mathlibPurl]: {
      purl: mathlibPurl,
      ecosystem: "lean",
      name: "mathlib",
      version: mathlibRev,
      latestVersion: "99887766554433221100ffeeddccbbaa99887766",
      leanToolchain: toolchain,
      isRoot: false,
      isWorkspace: false,
      depth: 1,
      runtimeReachable: true,
      scopes: ["runtime"],
      inDegree: 1,
      outDegree: 2,
      exclusiveSubtreeNodes: 2,
      exclusiveSubtreeBytes: 4200000,
      artifactBytes: 3900000,
      activePlatformBytes: 3900000,
      activePlatform: true,
      releaseAgeDays: 9,
      licenses: ["Apache-2.0"],
      scorecardScore: 8.4,
      sourceRepo: "https://github.com/leanprover-community/mathlib4",
      advisoryIds: [],
    },
    [aesopPurl]: {
      purl: aesopPurl,
      ecosystem: "lean",
      name: "aesop",
      version: aesopRev,
      leanToolchain: toolchain,
      isRoot: false,
      isWorkspace: false,
      depth: 1,
      runtimeReachable: true,
      scopes: ["runtime"],
      inDegree: 1,
      outDegree: 1,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 510000,
      artifactBytes: 510000,
      activePlatformBytes: 510000,
      activePlatform: true,
      releaseAgeDays: 28,
      licenses: ["Apache-2.0"],
      scorecardScore: 7.8,
      sourceRepo: "https://github.com/leanprover-community/aesop",
      advisoryIds: [],
    },
    [batteriesPurl]: {
      purl: batteriesPurl,
      ecosystem: "lean",
      name: "batteries",
      version: batteriesRev,
      leanToolchain: toolchain,
      isRoot: false,
      isWorkspace: false,
      depth: 2,
      runtimeReachable: true,
      scopes: ["runtime"],
      inDegree: 2,
      outDegree: 0,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 840000,
      artifactBytes: 840000,
      activePlatformBytes: 840000,
      activePlatform: true,
      releaseAgeDays: 35,
      licenses: ["Apache-2.0"],
      scorecardScore: 8.2,
      sourceRepo: "https://github.com/leanprover-community/batteries",
      advisoryIds: [],
    },
    [qqPurl]: {
      purl: qqPurl,
      ecosystem: "lean",
      name: "Qq",
      version: qqRev,
      leanToolchain: toolchain,
      isRoot: false,
      isWorkspace: false,
      depth: 2,
      runtimeReachable: true,
      scopes: ["runtime"],
      inDegree: 1,
      outDegree: 0,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 300000,
      artifactBytes: 300000,
      activePlatformBytes: 300000,
      activePlatform: true,
      releaseAgeDays: 120,
      licenses: ["Apache-2.0"],
      scorecardScore: 7.5,
      sourceRepo: "https://github.com/leanprover-community/quote4",
      advisoryIds: [],
    },
    [lintPurl]: {
      purl: lintPurl,
      ecosystem: "lean",
      name: "batteries-lint",
      version: lintRev,
      leanToolchain: toolchain,
      isRoot: false,
      isWorkspace: false,
      depth: 1,
      runtimeReachable: false,
      scopes: ["dev"],
      inDegree: 1,
      outDegree: 0,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 120000,
      artifactBytes: 120000,
      activePlatformBytes: 120000,
      activePlatform: true,
      releaseAgeDays: 45,
      licenses: ["Apache-2.0"],
      scorecardScore: 7.1,
      sourceRepo: "https://github.com/leanprover-community/batteries",
      advisoryIds: [],
    },
    [docGenPurl]: {
      purl: docGenPurl,
      ecosystem: "lean",
      name: "doc-gen4",
      version: docGenRev,
      leanToolchain: toolchain,
      isRoot: false,
      isWorkspace: false,
      depth: 1,
      runtimeReachable: false,
      scopes: ["optional"],
      inDegree: 1,
      outDegree: 0,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 240000,
      artifactBytes: 240000,
      activePlatformBytes: 240000,
      activePlatform: true,
      releaseAgeDays: 60,
      licenses: ["Apache-2.0"],
      scorecardScore: 7.0,
      sourceRepo: "https://github.com/leanprover/doc-gen4",
      advisoryIds: [],
    },
  };

  const edges = [
    { source: rootPurl, target: mathlibPurl, scope: "runtime", requirement: "v4.38.0-rc2" },
    { source: rootPurl, target: aesopPurl, scope: "runtime", requirement: "main" },
    { source: rootPurl, target: lintPurl, scope: "dev", requirement: "lintDriver" },
    { source: rootPurl, target: docGenPurl, scope: "optional", condition: 'meta if get_config? env = some "dev"' },
    { source: mathlibPurl, target: batteriesPurl, scope: "runtime", requirement: batteriesRev },
    { source: mathlibPurl, target: qqPurl, scope: "runtime", requirement: qqRev },
    { source: aesopPurl, target: batteriesPurl, scope: "runtime", requirement: batteriesRev },
  ];

  return {
    schema: "vizz.deps/1",
    generatedAt: "2026-12-31T18:00:00.000000Z",
    repoName: "lean-proof-lab",
    ecosystems: ["lean"],
    lockfiles: ["lake-manifest.json"],
    roots: [rootPurl],
    nodes,
    edges,
    advisories: {},
    metrics: {
      totalNodes: Object.keys(nodes).length,
      externalNodes: 6,
      workspaceNodes: 1,
      totalEdges: edges.length,
      runtimeNodes: 4,
      devOnlyNodes: 1,
      buildOnlyNodes: 0,
      duplicateVersionsCount: 0,
      peerSplitsCount: 0,
      coolOffWindowDays: 14,
      coolOffViolationsCount: 1,
      cyclesCount: 0,
      cycles: [],
      leanToolchains: [toolchain],
      licenseDistribution: { "Apache-2.0": 6 },
      cveSummary: {
        uniqueAdvisories: 0,
        affectedPackagesTotal: 0,
        affectedPackagesRuntime: 0,
        affectedPackagesDevOnly: 0,
        bySeverity: { CRITICAL: 0, HIGH: 0, MODERATE: 0, LOW: 0, UNKNOWN: 0 },
      },
      totalActivePlatformBytes: 5910000,
      totalLockfileBytes: 5910000,
    },
    _refs: {
      rootPurl,
      mathlibPurl,
      aesopPurl,
      batteriesPurl,
      qqPurl,
      lintPurl,
      docGenPurl,
      mathlibRev,
      aesopRev,
      batteriesRev,
      toolchain,
    },
  };
}

test("ECOSYSTEM_COLORS defines light.lean and dark.lean distinct from cargo, pypi, and npm", () => {
  assert.equal(DepsPlates.ECOSYSTEM_COLORS.light.lean, "#6d4aff");
  assert.equal(DepsPlates.ECOSYSTEM_COLORS.dark.lean, "#a992ff");

  for (const mode of ["light", "dark"]) {
    const pal = DepsPlates.ECOSYSTEM_COLORS[mode];
    const distinct = new Set([pal.cargo, pal.pypi, pal.npm, pal.lean, pal.unknown]);
    assert.equal(distinct.size, 5, `${mode} ecosystem colors must all be distinct`);
  }

  const leanNode = { ecosystem: "lean", scopes: ["runtime"], runtimeReachable: true };
  assert.equal(DepsPlates.resolveDepNodeColor(leanNode, "ecosystem", false, {}), "#6d4aff");
  assert.equal(DepsPlates.resolveDepNodeColor(leanNode, "ecosystem", true, {}), "#a992ff");
});

test("formatDepVersion shortens 40-char hex git SHAs to 12 chars and leaves semver strings intact", () => {
  const lowerSha = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
  const upperSha = "A1B2C3D4E5F60718293A4B5C6D7E8F9012345678";
  const mixedSha = "DeAdBeEf0123456789abcdef0123456789abcdef";

  for (const fn of [DepsApp.formatDepVersion, DepsPlates.formatDepVersion]) {
    assert.equal(typeof fn, "function");
    assert.equal(fn(lowerSha), "a1b2c3d4e5f6");
    assert.equal(fn(upperSha), "A1B2C3D4E5F6");
    assert.equal(fn(mixedSha), "DeAdBeEf0123");
    assert.equal(fn("1.0.210"), "1.0.210");
    assert.equal(fn("0.1.0-rc.2+build.4"), "0.1.0-rc.2+build.4");
    assert.equal(fn("v4.38.0-rc2"), "v4.38.0-rc2");
    assert.equal(fn("local"), "local");
    assert.equal(fn(lowerSha.slice(0, 39)), lowerSha.slice(0, 39), "39-char hex must stay intact");
    assert.equal(fn(`${lowerSha}a`), `${lowerSha}a`, "41-char hex must stay intact");
    assert.equal(fn(`${lowerSha.slice(0, 39)}g`), `${lowerSha.slice(0, 39)}g`, "non-hex 40-char must stay intact");
    assert.equal(fn(""), "");
    assert.equal(fn(null), "");
    assert.equal(fn(undefined), "");
  }
});

test("all 7 Canvas2D plates render a Lean 4 / Lake graph cleanly with compact 12-char commit SHAs", () => {
  const fx = buildLean4Fixture();
  const { mathlibPurl, batteriesPurl, lintPurl, mathlibRev } = fx._refs;
  const shortMathlibRev = mathlibRev.slice(0, 12);

  const registry = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(registry, { VizCanvas });

  const dims = { w: 720, h: 420, dpr: 2 };
  const palLight = AtlasShell.DEFAULT_PALETTES.light;
  const palDark = AtlasShell.DEFAULT_PALETTES.dark;

  const variants = [
    { id: "deps_flow", state: { density: "fit", colorAxis: "age", edgeMode: "reduced", ecosystem: "lean" } },
    { id: "deps_flow", state: { density: "expanded", colorAxis: "ecosystem", edgeMode: "all", ecosystem: "lean" } },
    { id: "deps_treemap", state: { measure: "exclusiveNodes", colorAxis: "ecosystem", ecosystem: "lean" } },
    { id: "deps_treemap", state: { measure: "activeBytes", colorAxis: "age", drillEcosystem: "lean" } },
    { id: "deps_bowtie", state: { scopes: ["runtime", "optional", "dev"], ecosystem: "lean" } },
    { id: "deps_radial", state: { ecosystem: "lean" } },
    { id: "deps_watershed", state: { mode: "watershed", measure: "exclusiveNodes", ecosystem: "lean" } },
    { id: "deps_watershed", state: { mode: "hive", ecosystem: "lean" } },
    { id: "deps_matrix", state: { metric: "reach", ecosystem: "lean" } },
    { id: "deps_terrain", state: { xAxis: "fanIn", yAxis: "riskScore", colorAxis: "ecosystem", ecosystem: "lean" } },
  ];

  const extractTexts = (ops) =>
    ops.filter((op) => Array.isArray(op) && op[0] === "fillText").map((op) => String(op[1]));

  for (const v of variants) {
    const def = registry.get(v.id);
    const baseSurfaces = [];
    const renderer = PlateRegistry.createPlateRenderer(def, {
      surfaceFactory: (pw, ph) => {
        const s = createMockSurface(pw, ph);
        baseSurfaces.push(s);
        return s;
      },
    });

    const ctxLight = createMockCtx();
    const res = renderer.render(ctxLight, fx, v.state, dims, palLight, null);
    assert.ok(res && res.layout, `${v.id} rendered Lean 4 layout`);
    assert.equal(ctxLight.getSaveDepth(), 0, `${v.id} balanced save/restore (light)`);

    // Pick a real painted Lean target and exercise hitTest -> overlay -> onClick
    let probe = null;
    if (v.id === "deps_flow") {
      const it = res.layout.items.find((x) => x.purl === mathlibPurl) || res.layout.items[0];
      probe = { x: it.cx, y: it.cy };
      assert.equal(res.layout.lanes.length, 1);
      assert.equal(res.layout.lanes[0].id, "lean");
      const batItem = res.layout.items.find((x) => x.purl === batteriesPurl);
      assert.ok(batItem && batItem.col === 2, "flow places transitive diamond batteries in Depth 2");
    } else if (v.id === "deps_treemap") {
      const c = res.layout.cells.find((x) => x.purl === mathlibPurl) || res.layout.cells[0];
      probe = { x: c.x + c.w * 0.5, y: c.y + c.h * 0.5 };
      assert.ok(res.layout.cells.some((x) => x.purl === lintPurl && x.devOnly), "treemap hatches lintDriver dev node");
      assert.ok(res.layout.cells.some((x) => x.purl === batteriesPurl && x.ownerKey === "__shared__"), "treemap places diamond batteries in Shared Hubs");
    } else if (v.id === "deps_bowtie") {
      const it = res.layout.items.find((x) => x.purl === mathlibPurl) || res.layout.items[0];
      probe = { x: it.cx, y: it.cy };
      const batItem = res.layout.items.find((x) => x.purl === batteriesPurl);
      assert.ok(batItem && batItem.col === 1, "bowtie places diamond batteries on shared-hub center spine");
    } else if (v.id === "deps_radial") {
      const tn = res.layout.treeNodes.find((x) => x.purl === mathlibPurl) || res.layout.treeNodes[0];
      probe = { x: tn.x, y: tn.y };
      assert.equal(res.layout.sectors.length, 6, "radial renders all 6 external Lean packages");
    } else if (v.id === "deps_watershed") {
      if (v.state.mode === "hive") {
        const hn = res.layout.hiveNodes.find((x) => x.purl === mathlibPurl) || res.layout.hiveNodes[0];
        probe = { x: hn.x, y: hn.y };
      } else {
        const b = res.layout.basins.find((x) => x.purl === mathlibPurl) || res.layout.basins[0];
        probe = { x: b.x + 28, y: b.cy };
        assert.ok(res.layout.aquifer.some((a) => a.purl === batteriesPurl), "watershed places diamond batteries in shared aquifer");
      }
    } else if (v.id === "deps_matrix") {
      const mc = res.layout.cells.find((x) => x.hubPurl === batteriesPurl) || res.layout.cells[0];
      probe = { x: mc.x + mc.w * 0.5, y: mc.y + mc.h * 0.5 };
    } else if (v.id === "deps_terrain") {
      const pt = res.layout.points.find((x) => x.purl === mathlibPurl) || res.layout.points[0];
      probe = { x: pt.x, y: pt.y };
    }

    const hit = renderer.hitTest(probe.x, probe.y, v.state);
    assert.ok(hit && hit.purl, `${v.id} hitTest hit Lean node`);
    const clickRes = renderer.onClick(hit, v.state);
    assert.ok(clickRes && clickRes.action, `${v.id} onClick returned action`);
    if (v.id === "deps_bowtie" && hit.purl === mathlibPurl) {
      // Removing mathlib drops mathlib + Qq (2 pkgs), NOT shared diamond batteries (still reached by aesop)
      assert.equal(clickRes.dropSavings.nodes, 2);
    }

    const ctxDark = createMockCtx();
    renderer.render(ctxDark, fx, v.state, dims, palDark, { purl: hit.purl, hit });
    assert.equal(ctxDark.getSaveDepth(), 0, `${v.id} balanced save/restore (dark overlay)`);

    // Assert compact 12-char commit SHAs (never overflowing 40-char rev) across both baseSurface & overlay ops
    const baseTexts = baseSurfaces.flatMap((s) => extractTexts(s.ctx.ops));
    const drawnTexts = [...baseTexts, ...extractTexts(ctxLight.ops), ...extractTexts(ctxDark.ops)];
    for (const t of drawnTexts) {
      assert.equal(t.includes(mathlibRev), false, `${v.id} must format 40-char SHA compactly on canvas, got: ${t}`);
    }
    if (v.id === "deps_flow" && v.state.colorAxis === "ecosystem") {
      // deps_flow pill chip width caps at 34px (truncated from the 12-char compact SHA, never 40-char rev)
      assert.ok(
        drawnTexts.some((t) => t.startsWith(shortMathlibRev.slice(0, 4))),
        `deps_flow should render compact SHA prefix from ${shortMathlibRev}`
      );
    } else if (
      v.id === "deps_treemap" ||
      (v.id === "deps_watershed" && v.state.mode === "watershed") ||
      v.id === "deps_terrain"
    ) {
      assert.ok(
        drawnTexts.some((t) => t.includes(shortMathlibRev)),
        `${v.id} should render compact 12-char SHA ${shortMathlibRev}`
      );
    }
    if (v.id === "deps_matrix") {
      assert.ok(
        drawnTexts.some((t) => t.includes(fx._refs.batteriesRev.slice(0, 12))),
        "deps_matrix hover pill should render compact 12-char batteries SHA"
      );
    }

    renderer.dispose();
  }
});

test("Lean 4 / Lake graph integrates with buildTreeModel, findReversePathsToRoots, buildPackageTooltipSpec, buildDepsSearchIndex, and mountDepsWorkbench with XSS safety", () => {
  const fx = buildLean4Fixture();
  const { rootPurl, mathlibPurl, aesopPurl, batteriesPurl, lintPurl, docGenPurl, mathlibRev, aesopRev, batteriesRev, toolchain } = fx._refs;
  const shortMathlib = mathlibRev.slice(0, 12);
  const shortAesop = aesopRev.slice(0, 12);

  // 1. buildTreeModel: scope bands, diamond batteries, lintDriver dev edge, optional edge, toolchain search
  const model = DepsApp.buildTreeModel(fx);
  assert.equal(model.totalExternalNodes, 6);
  const byBand = Object.fromEntries(model.bands.map((b) => [b.id, b]));
  assert.equal(byBand.runtime.directCount, 2, "mathlib + aesop direct in runtime band");
  assert.equal(byBand.dev.directCount, 1, "lintDriver direct in dev band");
  assert.equal(byBand.dev.rows[0].purl, lintPurl);
  assert.equal(byBand.dev.rows[0].requirement, "lintDriver");
  assert.equal(byBand.optional_peer.directCount, 1, "meta-if doc-gen4 direct in optional/peer band");
  assert.equal(byBand.optional_peer.rows[0].purl, docGenPurl);

  // Diamond batteries: expanded under first parent, isDiamondRepeat under second, sharedCount >= 2
  const batRows = [];
  for (const r of byBand.runtime.rows) {
    for (const c of r.children) {
      if (c.purl === batteriesPurl) batRows.push(c);
    }
  }
  assert.equal(batRows.length, 2, "batteries appears under both mathlib and aesop");
  assert.ok(batRows.every((r) => r.sharedCount >= 2), "batteries annotated with sharedCount >= 2");
  assert.equal(batRows.filter((r) => r.isDiamondRepeat).length, 1, "second batteries occurrence marked isDiamondRepeat");

  // Ecosystem & toolchain query filtering
  assert.equal(DepsApp.buildTreeModel(fx, { ecosystem: "lean" }).totalMatchedNodes, 6);
  assert.equal(DepsApp.buildTreeModel(fx, { query: "v4.38.0-rc2" }).totalMatchedNodes, 6);

  // 2. findReversePathsToRoots: both shortest paths to diamond batteries
  const batPaths = DepsApp.findReversePathsToRoots(fx, batteriesPurl, 6);
  assert.equal(batPaths.length, 2);
  assert.deepEqual(
    batPaths.map((p) => p.purls),
    [
      [rootPurl, aesopPurl, batteriesPurl],
      [rootPurl, mathlibPurl, batteriesPurl],
    ]
  );

  // 3. buildPackageTooltipSpec: full 40-char rev + Lean Toolchain row + lean violet badge
  const spec = DepsApp.buildPackageTooltipSpec(fx.nodes[mathlibPurl], fx);
  assert.equal(spec.title, `mathlib@${mathlibRev}`);
  assert.equal(spec.path, mathlibPurl);
  assert.equal(spec.badges[0].label, "lean");
  assert.equal(spec.badges[0].color, "#6d4aff");
  assert.ok(
    spec.rows.some((r) => r.label === "Git Commit" && r.value === mathlibRev),
    "tooltip includes full 40-char Git Commit row"
  );
  assert.ok(
    spec.rows.some((r) => r.label === "Lean Toolchain" && r.value === toolchain),
    "tooltip includes Lean Toolchain row"
  );
  assert.ok(spec.html.includes(mathlibRev), "tooltip HTML preserves full 40-char commit SHA");
  assert.ok(spec.html.includes("Lean Toolchain"), "tooltip HTML renders Lean Toolchain label");
  assert.ok(spec.html.includes(toolchain), "tooltip HTML renders toolchain value");

  // 3b. A12: Avoid double `v` prefix on v-prefixed tags, branches, and `local`; keep `v` on bare semver
  const tagSpec = DepsApp.buildPackageTooltipSpec(
    { ...fx.nodes[mathlibPurl], version: "v4.38.0-rc2", latestVersion: "v4.39.0" },
    fx
  );
  assert.equal(tagSpec.subtitle.includes("vv4.38.0-rc2"), false, "no double v prefix on tag");
  assert.equal(tagSpec.subtitle.includes("vv4.39.0"), false, "no double v prefix on latest tag");
  assert.ok(tagSpec.subtitle.includes("v4.38.0-rc2 -> latest v4.39.0"));

  const branchSpec = DepsApp.buildPackageTooltipSpec(
    { ...fx.nodes[mathlibPurl], version: "master", latestVersion: null },
    fx
  );
  assert.equal(branchSpec.subtitle.includes("vmaster"), false, "no v prefix on branch ref");
  assert.ok(branchSpec.subtitle.includes("master"));

  const localSpec = DepsApp.buildPackageTooltipSpec(fx.nodes[rootPurl], fx);
  assert.equal(localSpec.subtitle.includes("vlocal"), false, "no v prefix on local version");
  assert.ok(localSpec.subtitle.includes("local"));

  const semverSpec = DepsApp.buildPackageTooltipSpec(
    { ...fx.nodes[mathlibPurl], ecosystem: "cargo", name: "serde", version: "1.0.210", latestVersion: "1.0.215" },
    fx
  );
  assert.ok(semverSpec.subtitle.includes("v1.0.210 -> latest v1.0.215"), "bare semver keeps v prefix");

  // 4. buildDepsSearchIndex: preserves full 40-char rev & indexes short SHA + toolchain
  const index = DepsApp.buildDepsSearchIndex(fx);
  const mathlibItem = index.find((i) => i.type === "package" && i.purl === mathlibPurl);
  assert.ok(mathlibItem);
  assert.equal(mathlibItem.version, mathlibRev);
  assert.equal(mathlibItem.title, `mathlib@${mathlibRev}`);
  assert.ok(DepsApp.searchDepsIndex(index, mathlibRev).some((i) => i.purl === mathlibPurl));
  assert.ok(DepsApp.searchDepsIndex(index, shortMathlib).some((i) => i.purl === mathlibPurl));
  assert.ok(DepsApp.searchDepsIndex(index, "v4.38.0-rc2").some((i) => i.purl === mathlibPurl));

  // 5. mountDepsWorkbench: deck toolchain chip, ecosystem pill, compact 12-char tree rows & drawer
  const { doc, win } = createMockDoc();
  const container = createMockElement("div", "lean-wb", doc);
  doc.body.appendChild(container);

  const handle = DepsApp.mountDepsWorkbench(container, fx, {
    doc,
    win,
    VizCanvas,
    PlateRegistry,
    TooltipDock,
    AtlasShell,
    DepsPlates,
  });

  const deck = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-deck"));
  assert.ok(deck && deck.innerHTML.includes(`Lean ${toolchain}`), "deck header displays Lean toolchain chip");
  assert.ok(deck.innerHTML.includes("deps-toolchain-chip"), "deck toolchain chip uses .deps-toolchain-chip");
  assert.ok(deck.innerHTML.includes("deps-eco-swatch is-lean"), "deck displays lean ecosystem swatch");

  const filterBar = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-filter-bar"));
  assert.ok(filterBar && filterBar.innerHTML.includes('data-filter-eco="lean"'), "filter bar displays lean ecosystem pill");

  const flowCanvas = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_flow"));
  assert.ok(flowCanvas && flowCanvas._ctx.ops.length > 0, "Hero deps_flow painted Lean 4 graph");

  // Switch secondary lens to Tree & Paths to verify compact 12-char tree rows
  handle.setSecondaryLens("deps_tree");
  const treeScroll = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-tree-scroll"));
  assert.ok(treeScroll && treeScroll.innerHTML.includes(`>${shortMathlib}<`), "tree row displays compact 12-char commit SHA");
  assert.ok(treeScroll.innerHTML.includes(`data-full-version="${mathlibRev}"`), "tree row preserves full 40-char rev metadata");
  assert.equal(/\stitle="/.test(treeScroll.innerHTML), false, "tree HTML omits native title attribute");

  handle.selectPackage(batteriesPurl);
  const drawer = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-drawer"));
  assert.ok(drawer && drawer.hidden === false);
  assert.ok(drawer.innerHTML.includes(`mathlib@${shortMathlib}`), "drawer path uses compact 12-char mathlib SHA");
  assert.ok(drawer.innerHTML.includes(`aesop@${shortAesop}`), "drawer path uses compact 12-char aesop SHA");
  assert.ok(drawer.innerHTML.includes(batteriesRev), "drawer displays full 40-char batteries commit SHA");
  assert.ok(drawer.innerHTML.includes(toolchain), "drawer displays Lean Toolchain stat");

  // Auto-population of lean ecosystem pill when payload.ecosystems is omitted
  const noEcoFx = structuredClone(fx);
  delete noEcoFx.ecosystems;
  handle.updatePayload(noEcoFx);
  assert.ok(filterBar.innerHTML.includes('data-filter-eco="lean"'), "filter bar auto-populates lean from nodes");

  // 6. XSS hardening on leanToolchain, metrics.leanToolchains, and javascript: sourceRepo
  const xssFx = structuredClone(fx);
  const evilTc = '<script>alert("tc")</script><img src=x onerror="evil()">';
  xssFx.nodes[mathlibPurl].leanToolchain = evilTc;
  xssFx.nodes[mathlibPurl].sourceRepo = "javascript:alert(1)";
  xssFx.metrics.leanToolchains = [evilTc];

  const xssSpec = DepsApp.buildPackageTooltipSpec(xssFx.nodes[mathlibPurl], xssFx);
  assert.equal(xssSpec.safeRepoUrl, null);
  assert.equal(xssSpec.html.includes("<script"), false);
  assert.equal(xssSpec.html.includes("<img"), false);
  assert.equal(xssSpec.html.includes("javascript:"), false);
  assert.ok(xssSpec.html.includes("&lt;script&gt;"));

  const xssIdx = DepsApp.buildDepsSearchIndex(xssFx);
  const xssSearchHtml = xssIdx.map((it) => DepsApp.renderSearchItemHtml(it, VizCanvas)).join("\n");
  assert.equal(xssSearchHtml.includes("<script"), false);
  assert.equal(xssSearchHtml.includes("<img"), false);

  handle.updatePayload(xssFx);
  handle.selectPackage(mathlibPurl);
  assert.equal(deck.innerHTML.includes("<script"), false, "deck escapes hostile leanToolchains");
  assert.equal(deck.innerHTML.includes("<img"), false);
  assert.ok(deck.innerHTML.includes("&lt;script&gt;"));
  assert.equal(drawer.innerHTML.includes("<script"), false, "drawer escapes hostile leanToolchain");
  assert.equal(drawer.innerHTML.includes("javascript:"), false);

  handle.dispose();
});

// ── 8. Flow Graph (deps_flow), Redesigned Workbench & Secondary Lens Contracts (vz-d3kp) ─

function buildDenseFlowFixture(cargoD2Count = 48, pypiD2Count = 16) {
  const nodes = {};
  const edges = [];
  const roots = [];

  function addNode(eco, name, ver, extra = {}) {
    const purl = `pkg:${eco}/${name}@${ver}`;
    nodes[purl] = {
      purl,
      ecosystem: eco,
      name,
      version: ver,
      isRoot: false,
      isWorkspace: false,
      depth: 1,
      runtimeReachable: true,
      scopes: ["runtime"],
      inDegree: 1,
      outDegree: 0,
      exclusiveSubtreeNodes: 1,
      exclusiveSubtreeBytes: 24000,
      artifactBytes: 24000,
      activePlatformBytes: 24000,
      activePlatform: true,
      releaseAgeDays: 180,
      licenses: ["MIT"],
      scorecardScore: 7.5,
      advisoryIds: [],
      ...extra,
    };
    return purl;
  }

  // Cargo lane: workspace root -> 6 direct deps -> cargoD2Count depth-2 deps -> 18 depth-3 -> 10 depth-4 -> 6 depth-5
  const cRoot = addNode("cargo", "dense-app", "0.1.0", {
    isRoot: true,
    isWorkspace: true,
    depth: 0,
    scopes: [],
    inDegree: 0,
    outDegree: 6,
    releaseAgeDays: null,
  });
  roots.push(cRoot);

  const cDirect = [];
  for (let i = 0; i < 6; i++) {
    const p = addNode("cargo", `c-direct-${i}`, "1.0.0", {
      depth: 1,
      releaseAgeDays: i === 0 ? 5 : 45 + i * 35,
      exclusiveSubtreeNodes: 8 + (6 - i),
    });
    cDirect.push(p);
    edges.push({ source: cRoot, target: p, scope: "runtime" });
  }
  // Explicit Workspace -> Direct edge where target is ALSO reachable via c-direct-0 -> c-direct-1
  // Transitive reduction MUST preserve col 0 -> col 1 (cRoot -> cDirect[1]).
  edges.push({ source: cDirect[0], target: cDirect[1], scope: "runtime" });
  edges.push({ source: cDirect[1], target: cDirect[2], scope: "runtime" });
  // Transitive same-column shortcut: cDirect[0] -> cDirect[2] (reachable via cDirect[0] -> cDirect[1] -> cDirect[2])
  edges.push({ source: cDirect[0], target: cDirect[2], scope: "runtime" });

  const cD2 = [];
  for (let i = 0; i < cargoD2Count; i++) {
    const agePool = [4, 30, 200, 900, 2100, null];
    const p = addNode("cargo", `c-mid-${String(i).padStart(2, "0")}`, "2.0.0", {
      depth: 2,
      releaseAgeDays: agePool[i % agePool.length],
      advisoryIds: i === 3 ? ["RUSTSEC-2026-9999"] : [],
      inDegree: i === 0 ? 5 : 1,
      exclusiveSubtreeNodes: i < 4 ? 12 - i : 2,
    });
    cD2.push(p);
    edges.push({ source: cDirect[i % cDirect.length], target: p, scope: "runtime" });
  }
  // Diamond hub & 2-hop transitive shortcuts preserving exact BFS depth 2:
  // cDirect[0] -> cDirect[1] -> cD2[k] AND shortcut cDirect[0] -> cD2[k]
  edges.push({ source: cDirect[1], target: cD2[0], scope: "runtime" });
  edges.push({ source: cDirect[2], target: cD2[0], scope: "runtime" });
  for (let i = 1; i < Math.min(20, cargoD2Count); i++) {
    if (i % cDirect.length === 1) {
      edges.push({ source: cDirect[0], target: cD2[i], scope: "runtime" });
    }
    if (i % cDirect.length === 2) {
      edges.push({ source: cDirect[0], target: cD2[i], scope: "runtime" });
      edges.push({ source: cDirect[1], target: cD2[i], scope: "runtime" });
    }
  }
  // Same-column chain in depth 2 so depth-2 -> depth-3 shortcuts keep exact BFS depth 3
  for (let i = 0; i < 12; i++) {
    edges.push({ source: cD2[i], target: cD2[i + 1], scope: "runtime" });
  }

  const cD3 = [];
  for (let i = 0; i < 18; i++) {
    const p = addNode("cargo", `c-deep-${String(i).padStart(2, "0")}`, "3.0.0", {
      depth: 3,
      releaseAgeDays: i === 1 ? 8 : 300 + i * 40,
      inDegree: 2,
    });
    cD3.push(p);
    edges.push({ source: cD2[(i % 12) + 1], target: p, scope: "runtime" });
    // Deliberate 2-hop transitive shortcut preserving depth 3: cD2[i%12] -> cD2[(i%12)+1] -> cD3[i]
    edges.push({ source: cD2[i % 12], target: p, scope: "runtime" });
  }

  const cD4 = [];
  for (let i = 0; i < 10; i++) {
    const p = addNode("cargo", `c-leaf4-${i}`, "4.0.0", {
      depth: 4,
      releaseAgeDays: 800 + i * 120,
    });
    cD4.push(p);
    edges.push({ source: cD3[i], target: p, scope: "runtime" });
    if (i > 0) {
      edges.push({ source: cD3[i - 1], target: cD3[i], scope: "runtime" });
      // Deliberate 2-hop shortcut preserving depth 4: cD3[i-1] -> cD3[i] -> cD4[i]
      edges.push({ source: cD3[i - 1], target: p, scope: "runtime" });
    }
  }

  const cD5 = [];
  for (let i = 0; i < 6; i++) {
    const p = addNode("cargo", `c-bedrock-${i}`, "5.0.0", {
      depth: 5,
      releaseAgeDays: 2000 + i * 50,
    });
    cD5.push(p);
    edges.push({ source: cD4[i], target: p, scope: "runtime" });
  }

  // PyPI second lane: root -> 4 direct -> pypiD2Count depth-2 -> 8 depth-3
  const pRoot = addNode("pypi", "dense-py", "1.0.0", {
    isRoot: true,
    isWorkspace: true,
    depth: 0,
    scopes: [],
    inDegree: 0,
    outDegree: 4,
    releaseAgeDays: null,
  });
  roots.push(pRoot);

  const pDirect = [];
  for (let i = 0; i < 4; i++) {
    const p = addNode("pypi", `py-direct-${i}`, "1.0.0", { depth: 1, releaseAgeDays: 60 + i * 25 });
    pDirect.push(p);
    edges.push({ source: pRoot, target: p, scope: "runtime" });
  }
  edges.push({ source: pDirect[0], target: pDirect[1], scope: "runtime" });

  const pD2 = [];
  for (let i = 0; i < pypiD2Count; i++) {
    const p = addNode("pypi", `py-mid-${i}`, "2.0.0", { depth: 2, releaseAgeDays: 140 + i * 30 });
    pD2.push(p);
    edges.push({ source: pDirect[i % pDirect.length], target: p, scope: "runtime" });
    if (i % pDirect.length === 1) {
      // Deliberate 2-hop shortcut in PyPI lane preserving depth 2: pDirect[0] -> pDirect[1] -> pD2[i]
      edges.push({ source: pDirect[0], target: p, scope: "runtime" });
    }
  }
  for (let i = 0; i < 8; i++) {
    const p = addNode("pypi", `py-leaf-${i}`, "3.0.0", { depth: 3, releaseAgeDays: 400 + i * 50 });
    edges.push({ source: pD2[i % pD2.length], target: p, scope: "runtime" });
  }

  const extCount = Object.values(nodes).filter((n) => !n.isRoot && !n.isWorkspace).length;
  return {
    schema: "vizz.deps/1",
    repoName: "dense-polyglot-repo",
    ecosystems: ["cargo", "pypi"],
    lockfiles: ["Cargo.lock", "uv.lock"],
    roots,
    nodes,
    edges,
    advisories: {
      "RUSTSEC-2026-9999": {
        id: "RUSTSEC-2026-9999",
        severity: "CRITICAL",
        summary: "Critical panic in c-mid-03",
        fixedVersions: ["2.0.1"],
      },
    },
    metrics: {
      totalNodes: Object.keys(nodes).length,
      externalNodes: extCount,
      workspaceNodes: 2,
      totalEdges: edges.length,
      runtimeNodes: extCount,
      devOnlyNodes: 0,
      buildOnlyNodes: 0,
      duplicateVersionsCount: 0,
      peerSplitsCount: 0,
      coolOffWindowDays: 14,
      coolOffViolationsCount: 10,
      cyclesCount: 0,
      cycles: [],
      cveSummary: {
        uniqueAdvisories: 1,
        affectedPackagesTotal: 1,
        affectedPackagesRuntime: 1,
        affectedPackagesDevOnly: 0,
        bySeverity: { CRITICAL: 1, HIGH: 0, MODERATE: 0, LOW: 0, UNKNOWN: 0 },
      },
    },
    _refs: { cRoot, cDirect, cD2, cD3, cD4, cD5, pRoot, pDirect, pD2 },
  };
}

test("computeFlowDesiredHeight returns compact fit heights for small repos and monotonic expanded heights for large repos", () => {
  const empty = { schema: "vizz.deps/1", nodes: {}, edges: [], roots: [], advisories: {}, metrics: {} };
  assert.equal(DepsPlates.computeFlowDesiredHeight(empty, {}, { w: 960 }), 320);

  const smallFx = buildPolyglotFixture();
  const medFx = buildDenseFlowFixture(24, 10);
  const largeFx = buildDenseFlowFixture(64, 24);

  const smallFit = DepsPlates.computeFlowDesiredHeight(smallFx, { density: "fit" }, { w: 960 });
  const medFit = DepsPlates.computeFlowDesiredHeight(medFx, { density: "fit" }, { w: 960 });
  const largeFit = DepsPlates.computeFlowDesiredHeight(largeFx, { density: "fit" }, { w: 960 });
  const cappedFit = DepsPlates.computeFlowDesiredHeight(largeFx, { density: "fit" }, { w: 960, maxFitHeight: 580 });

  assert.ok(smallFit >= 340 && smallFit <= 440, `small fit height should be compact (340..440), got ${smallFit}`);
  assert.ok(largeFit >= smallFit && largeFit <= 720, `large fit height bounded <=720, got ${largeFit}`);
  assert.ok(medFit >= smallFit && medFit <= largeFit, `fit height monotonic across repo sizes: ${smallFit} <= ${medFit} <= ${largeFit}`);
  assert.equal(cappedFit, 580, "maxFitHeight caps fit height cleanly");

  const smallExp = DepsPlates.computeFlowDesiredHeight(smallFx, { density: "expanded" }, { w: 960 });
  const medExp = DepsPlates.computeFlowDesiredHeight(medFx, { density: "expanded" }, { w: 960 });
  const largeExp = DepsPlates.computeFlowDesiredHeight(largeFx, { density: "expanded" }, { w: 960 });

  assert.ok(smallExp >= smallFit, "expanded >= fit for small repo");
  assert.ok(medExp > smallExp, `expanded height grows with peak column count: ${smallExp} < ${medExp}`);
  assert.ok(largeExp > medExp, `expanded height grows monotonically for large repos: ${medExp} < ${largeExp}`);
  assert.ok(largeExp <= 7600, "expanded height capped at FLOW_MAX_EXPANDED_H");
});

test("deps_flow computes topological depth columns, ecosystem swimlanes, 5-sweep barycenter untangling, and 100%-reachability-preserving transitive reduction", () => {
  const reg = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(reg, { VizCanvas });
  const flowDef = reg.get("deps_flow");

  // 1. Barycenter 5-sweep crossing untangling & determinism
  // Root ordering puts root-a (outDegree 2) above root-b (outDegree 1).
  // Deliberately name root-a's chain z-mid -> z-leaf and root-b's chain a-mid -> a-leaf
  // so naive alphabetical sorting in depth 1/2 would cross every edge; barycenter must untangle them!
  const crossFx = {
    schema: "vizz.deps/1",
    ecosystems: ["cargo"],
    roots: ["pkg:cargo/root-a@1.0.0", "pkg:cargo/root-b@1.0.0"],
    nodes: {
      "pkg:cargo/root-a@1.0.0": { purl: "pkg:cargo/root-a@1.0.0", ecosystem: "cargo", name: "root-a", version: "1.0.0", isRoot: true, isWorkspace: true, depth: 0, outDegree: 2, scopes: [] },
      "pkg:cargo/root-b@1.0.0": { purl: "pkg:cargo/root-b@1.0.0", ecosystem: "cargo", name: "root-b", version: "1.0.0", isRoot: true, isWorkspace: true, depth: 0, outDegree: 1, scopes: [] },
      "pkg:cargo/z-mid@1.0.0": { purl: "pkg:cargo/z-mid@1.0.0", ecosystem: "cargo", name: "z-mid", version: "1.0.0", depth: 1, scopes: ["runtime"], runtimeReachable: true },
      "pkg:cargo/z-mid-2@1.0.0": { purl: "pkg:cargo/z-mid-2@1.0.0", ecosystem: "cargo", name: "z-mid-2", version: "1.0.0", depth: 1, scopes: ["runtime"], runtimeReachable: true },
      "pkg:cargo/a-mid@1.0.0": { purl: "pkg:cargo/a-mid@1.0.0", ecosystem: "cargo", name: "a-mid", version: "1.0.0", depth: 1, scopes: ["runtime"], runtimeReachable: true },
      "pkg:cargo/z-leaf@1.0.0": { purl: "pkg:cargo/z-leaf@1.0.0", ecosystem: "cargo", name: "z-leaf", version: "1.0.0", depth: 2, scopes: ["runtime"], runtimeReachable: true },
      "pkg:cargo/a-leaf@1.0.0": { purl: "pkg:cargo/a-leaf@1.0.0", ecosystem: "cargo", name: "a-leaf", version: "1.0.0", depth: 2, scopes: ["runtime"], runtimeReachable: true },
    },
    edges: [
      { source: "pkg:cargo/root-a@1.0.0", target: "pkg:cargo/z-mid@1.0.0", scope: "runtime" },
      { source: "pkg:cargo/root-a@1.0.0", target: "pkg:cargo/z-mid-2@1.0.0", scope: "runtime" },
      { source: "pkg:cargo/root-b@1.0.0", target: "pkg:cargo/a-mid@1.0.0", scope: "runtime" },
      { source: "pkg:cargo/z-mid@1.0.0", target: "pkg:cargo/z-leaf@1.0.0", scope: "runtime" },
      { source: "pkg:cargo/z-mid-2@1.0.0", target: "pkg:cargo/z-leaf@1.0.0", scope: "runtime" },
      { source: "pkg:cargo/a-mid@1.0.0", target: "pkg:cargo/a-leaf@1.0.0", scope: "runtime" },
    ],
    advisories: {},
    metrics: {},
  };

  const cLayout1 = flowDef.computeLayout(crossFx, { density: "fit", edgeMode: "reduced" }, { w: 800, h: 360, dpr: 2 });
  const cLayout2 = flowDef.computeLayout(crossFx, { density: "fit", edgeMode: "reduced" }, { w: 800, h: 360, dpr: 2 });
  const yOf = (layout, purl) => layout.itemByPurl.get(purl).cy;
  assert.ok(yOf(cLayout1, "pkg:cargo/root-a@1.0.0") < yOf(cLayout1, "pkg:cargo/root-b@1.0.0"), "root-a placed above root-b");
  assert.ok(yOf(cLayout1, "pkg:cargo/z-mid@1.0.0") < yOf(cLayout1, "pkg:cargo/a-mid@1.0.0"), "barycenter keeps z-mid aligned with root-a above a-mid");
  assert.ok(yOf(cLayout1, "pkg:cargo/z-leaf@1.0.0") < yOf(cLayout1, "pkg:cargo/a-leaf@1.0.0"), "barycenter keeps z-leaf aligned above a-leaf with zero crossings");
  assert.deepEqual(
    cLayout1.items.map((it) => [it.purl, Math.round(it.cy * 10)]),
    cLayout2.items.map((it) => [it.purl, Math.round(it.cy * 10)]),
    "barycenter layout is strictly deterministic"
  );

  // 2. Dense 118-node polyglot graph: columns, swimlanes, and transitive reduction
  const denseFx = buildDenseFlowFixture(48, 16);
  const { cRoot, cDirect, cD2, cD3, cD4 } = denseFx._refs;
  const reducedLayout = flowDef.computeLayout(denseFx, { density: "fit", edgeMode: "reduced" }, { w: 1024, h: 640, dpr: 2 });
  const allLayout = flowDef.computeLayout(denseFx, { density: "fit", edgeMode: "all" }, { w: 1024, h: 640, dpr: 2 });

  // Topological depth columns (0 = Workspace, 1 = Direct, 2..5 = Depth 2..5) with non-overlapping X bounds
  assert.equal(reducedLayout.columns.length, 6);
  assert.equal(reducedLayout.columns[0].label, "Workspace");
  assert.equal(reducedLayout.columns[1].label, "Direct");
  assert.equal(reducedLayout.columns[2].label, "Depth 2");
  assert.equal(reducedLayout.columns[5].label, "Depth 5");
  for (let c = 0; c < reducedLayout.columns.length - 1; c++) {
    assert.ok(
      reducedLayout.columns[c].x + reducedLayout.columns[c].w < reducedLayout.columns[c + 1].x,
      `column ${c} and ${c + 1} must not overlap horizontally`
    );
  }
  for (const it of reducedLayout.items) {
    if (it.isRoot) assert.equal(it.col, 0);
    else assert.ok(it.col >= 1 && it.col <= 5);
  }

  // Ecosystem horizontal swimlanes sorted by externalCount desc with non-overlapping vertical bounds
  assert.equal(reducedLayout.lanes.length, 2);
  assert.equal(reducedLayout.lanes[0].id, "cargo");
  assert.equal(reducedLayout.lanes[1].id, "pypi");
  assert.ok(reducedLayout.lanes[0].externalCount > reducedLayout.lanes[1].externalCount);
  assert.ok(
    reducedLayout.lanes[0].bodyY + reducedLayout.lanes[0].bodyH < reducedLayout.lanes[1].headerY,
    "ecosystem swimlanes must not overlap vertically"
  );
  for (const it of reducedLayout.items) {
    assert.ok(it.y >= it.laneBodyY - 0.5 && it.y + it.h <= it.laneBodyY + it.laneBodyH + 0.5, "node stays inside its swimlane body");
  }

  // Transitive edge reduction hides multi-hop shortcuts while preserving col 0 -> col 1 & 100% reachability!
  assert.ok(reducedLayout.hiddenShortcutCount >= 30, `expected >=30 hidden shortcuts, got ${reducedLayout.hiddenShortcutCount}`);
  assert.equal(allLayout.hiddenShortcutCount, 0, "all mode hides zero edges");
  assert.equal(allLayout.baseEdges.length, allLayout.allEdges.length);

  // Explicit Workspace -> Direct edge (cRoot -> cDirect[1]) MUST remain in baseEdges even though cRoot -> cDirect[0] -> cDirect[1] exists
  assert.equal(
    reducedLayout.baseEdges.some((e) => e.source === cRoot && e.target === cDirect[1]),
    true,
    "Workspace -> Direct (col 0 -> col 1) edge must never be dropped by transitive reduction"
  );
  // Deliberate shortcuts MUST be hidden in reduced mode
  assert.equal(
    reducedLayout.baseEdges.some((e) => e.source === cDirect[0] && e.target === cDirect[2]),
    false,
    "same-column 2-hop shortcut cDirect[0] -> cDirect[2] hidden in reduced mode"
  );
  assert.equal(
    reducedLayout.baseEdges.some((e) => e.source === cD2[0] && e.target === cD3[0]),
    false,
    "2-hop forward shortcut cD2[0] -> cD3[0] hidden in reduced mode"
  );
  assert.equal(
    reducedLayout.baseEdges.some((e) => e.source === cD3[0] && e.target === cD4[1]),
    false,
    "2-hop forward shortcut cD3[0] -> cD4[1] hidden in reduced mode"
  );

  // Exhaustive reachability proof: BFS from every node over baseEdges === BFS over allEdges
  function reachMap(edgeList) {
    const adj = new Map();
    for (const e of edgeList) {
      if (!adj.has(e.source)) adj.set(e.source, []);
      adj.get(e.source).push(e.target);
    }
    const out = new Map();
    for (const it of reducedLayout.items) {
      const seen = new Set();
      const q = [it.purl];
      while (q.length > 0) {
        const cur = q.shift();
        for (const nxt of adj.get(cur) || []) {
          if (!seen.has(nxt)) {
            seen.add(nxt);
            q.push(nxt);
          }
        }
      }
      out.set(it.purl, Array.from(seen).sort());
    }
    return out;
  }
  const reachAll = reachMap(reducedLayout.allEdges);
  const reachReduced = reachMap(reducedLayout.baseEdges);
  for (const it of reducedLayout.items) {
    assert.deepEqual(
      reachReduced.get(it.purl),
      reachAll.get(it.purl),
      `transitive reduction must preserve 100% reachability for ${it.purl}`
    );
  }
});

test("deps_flow supports fit (strata non-overlapping priority labels) vs expanded (full labelled pills), hover hourglass cones, and risk/query ancestor retention", () => {
  const reg = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(reg, { VizCanvas });
  const flowDef = reg.get("deps_flow");
  const denseFx = buildDenseFlowFixture(52, 18);
  const { cRoot, cDirect, cD2 } = denseFx._refs;

  // 1. Fit mode on dense 120+ node graph: depth-2 cargo column renders as strata with non-overlapping priority labels
  const fitH = DepsPlates.computeFlowDesiredHeight(denseFx, { density: "fit" }, { w: 1024, maxFitHeight: 640 });
  const fitLayout = flowDef.computeLayout(denseFx, { density: "fit", colorAxis: "age", edgeMode: "reduced" }, { w: 1024, h: fitH, dpr: 2 });
  const fitD2Cargo = fitLayout.items.filter((it) => it.laneId === "cargo" && it.col === 2);
  assert.equal(fitD2Cargo.length, 52);
  assert.ok(fitD2Cargo.every((it) => it.renderStyle === "strata"), "dense column uses strata mode in Fit");

  const labeledStrata = fitD2Cargo.filter((it) => it.showRestLabel).sort((a, b) => a.cy - b.cy);
  assert.ok(labeledStrata.length >= 4 && labeledStrata.length < fitD2Cargo.length, "strata selects priority subset of rest labels");
  assert.ok(
    labeledStrata.some((it) => it.purl === cD2[3]),
    "CVE node c-mid-03 prioritized for strata callout label"
  );
  for (let i = 1; i < labeledStrata.length; i++) {
    assert.ok(
      labeledStrata[i].cy - labeledStrata[i - 1].cy >= 13.9,
      `strata priority labels must never overlap vertically (${labeledStrata[i - 1].cy} vs ${labeledStrata[i].cy})`
    );
  }

  // Paint base & overlay in both light & dark modes on dense graph with balanced save/restore
  for (const pal of [AtlasShell.DEFAULT_PALETTES.light, AtlasShell.DEFAULT_PALETTES.dark]) {
    const ctx = createMockCtx();
    flowDef.paintBase(ctx, fitLayout, pal);
    assert.equal(ctx.getSaveDepth(), 0, "dense fit paintBase balanced save/restore");
    flowDef.paintOverlay(ctx, fitLayout, { purl: cD2[0], selectedPurl: cD2[3] }, pal);
    assert.equal(ctx.getSaveDepth(), 0, "dense fit paintOverlay balanced save/restore");
  }

  // 2. Expanded mode on same dense graph: EVERY node renders as a full labelled pill
  const expH = DepsPlates.computeFlowDesiredHeight(denseFx, { density: "expanded" }, { w: 1024 });
  const expLayout = flowDef.computeLayout(denseFx, { density: "expanded", colorAxis: "age", edgeMode: "reduced" }, { w: 1024, h: expH, dpr: 2 });
  const expD2Cargo = expLayout.items.filter((it) => it.laneId === "cargo" && it.col === 2);
  assert.equal(expD2Cargo.length, 52);
  assert.ok(expD2Cargo.every((it) => it.renderStyle === "pill" && it.showRestLabel === true), "Expanded renders every node as a full labelled pill");
  const ctxExp = createMockCtx();
  flowDef.paintBase(ctxExp, expLayout, AtlasShell.DEFAULT_PALETTES.light);
  assert.equal(ctxExp.getSaveDepth(), 0);

  // 3. Zero-click hover hourglass cone on polyglot fixture: exact upstream/downstream HUD summary
  const polyFx = buildPolyglotFixture();
  const polyLayout = flowDef.computeLayout(polyFx, { density: "fit", colorAxis: "age", edgeMode: "reduced" }, { w: 860, h: 420, dpr: 2 });
  const ovCtx = createMockCtx();
  // Hover serde: upstream ancestors = {app-core, insta} (1 root, 2 ancestors); downstream = {serde_derive, syn@2.0.79, vuln-leaf} (3 deps)
  flowDef.paintOverlay(ovCtx, polyLayout, { purl: "pkg:cargo/serde@1.0.210" }, AtlasShell.DEFAULT_PALETTES.light);
  assert.equal(ovCtx.getSaveDepth(), 0);
  const ovTexts = ovCtx.ops.filter((op) => Array.isArray(op) && op[0] === "fillText").map((op) => String(op[1]));
  const hud = ovTexts.find((t) => t.includes("↑") && t.includes("↓"));
  assert.ok(hud, `expected top-right hover HUD summary, got texts: ${JSON.stringify(ovTexts)}`);
  assert.ok(hud.includes("↑ 1 root · 2 ancestors"), `exact upstream counts in HUD: ${hud}`);
  assert.ok(hud.includes("↓ 3 transitive deps"), `exact downstream counts in HUD: ${hud}`);
  assert.ok(hud.includes("Age 42d"), `release age displayed in HUD: ${hud}`);

  // Veil covers area strictly below rulerH (leaves top column ruler crisp!)
  assert.ok(
    ovCtx.ops.some((op) => Array.isArray(op) && op[0] === "fillRect" && op[1] === 0 && op[2] === polyLayout.rulerH && op[3] === polyLayout.w),
    "hover cone paints dimming veil strictly below rulerH"
  );

  // Hover workspace root shows "Workspace root" HUD cleanly
  const rootOvCtx = createMockCtx();
  flowDef.paintOverlay(rootOvCtx, polyLayout, { purl: "pkg:pypi/web-app@1.0.0" }, AtlasShell.DEFAULT_PALETTES.dark);
  assert.equal(rootOvCtx.getSaveDepth(), 0);
  const rootTexts = rootOvCtx.ops.filter((op) => Array.isArray(op) && op[0] === "fillText").map((op) => String(op[1]));
  assert.ok(rootTexts.some((t) => t.includes("Workspace root") && t.includes("↓ 3 transitive deps")));

  // 4. Risk & query context ancestor retention
  const cveLayout = flowDef.computeLayout(polyFx, { risk: "cve", density: "fit", edgeMode: "reduced" }, { w: 860, h: 420, dpr: 2 });
  assert.equal(cveLayout.hasNarrowFilter, true);
  assert.equal(cveLayout.matchedCount, 2);
  assert.equal(cveLayout.lanes.some((l) => l.id === "npm"), false, "unmatched npm lane excluded under risk=cve");
  assert.equal(cveLayout.itemByPurl.get("pkg:cargo/vuln-leaf@0.4.1").isFilterMatch, true);
  assert.equal(cveLayout.itemByPurl.get("pkg:pypi/urllib3@2.2.2").isFilterMatch, true);
  // Ancestor context chains retained with isFilterMatch === false
  for (const anc of [
    "pkg:cargo/app-core@0.1.0",
    "pkg:cargo/serde@1.0.210",
    "pkg:cargo/serde_derive@1.0.210",
    "pkg:cargo/syn@2.0.79",
    "pkg:cargo/cc@1.1.30",
    "pkg:cargo/insta@1.40.0",
    "pkg:pypi/web-app@1.0.0",
    "pkg:pypi/requests@2.32.3",
  ]) {
    const it = cveLayout.itemByPurl.get(anc);
    assert.ok(it, `ancestor ${anc} retained for CVE context`);
    assert.equal(it.isFilterMatch, false, `ancestor ${anc} marked as dimmed context node`);
  }
  assert.equal(cveLayout.itemByPurl.has("pkg:pypi/pytest@8.3.2"), false, "unrelated dev leaf omitted under risk=cve");

  const qLayout = flowDef.computeLayout(polyFx, { query: "urllib3", density: "fit", edgeMode: "reduced" }, { w: 860, h: 420, dpr: 2 });
  assert.deepEqual(
    Array.from(qLayout.itemByPurl.keys()).sort(),
    ["pkg:pypi/requests@2.32.3", "pkg:pypi/urllib3@2.2.2", "pkg:pypi/web-app@1.0.0"]
  );
  assert.equal(qLayout.itemByPurl.get("pkg:pypi/urllib3@2.2.2").isFilterMatch, true);
  assert.equal(qLayout.itemByPurl.get("pkg:pypi/requests@2.32.3").isFilterMatch, false);
  assert.equal(qLayout.itemByPurl.get("pkg:pypi/web-app@1.0.0").isFilterMatch, false);

  // Confirm dense graph root->leaf hover HUD works cleanly without crashing
  const dOvCtx = createMockCtx();
  flowDef.paintOverlay(dOvCtx, fitLayout, { purl: cRoot }, AtlasShell.DEFAULT_PALETTES.light);
  assert.equal(dOvCtx.getSaveDepth(), 0);
  const dHit = flowDef.hitTest(fitLayout, fitLayout.itemByPurl.get(cDirect[0]).cx, fitLayout.itemByPurl.get(cDirect[0]).cy);
  assert.equal(dHit.purl, cDirect[0]);
});

test("Redesigned deps_app workbench: Hero deps_flow controls, Release Age KPI, scope presets, click-to-pin inspector, and single active secondary lens switcher", () => {
  const fx = buildPolyglotFixture();
  const { doc, win } = createMockDoc();
  const container = createMockElement("div", "deps-hero-wb-test", doc);
  doc.body.appendChild(container);

  const handle = DepsApp.mountDepsWorkbench(container, fx, {
    doc,
    win,
    standalone: true,
    VizCanvas,
    PlateRegistry,
    TooltipDock,
    AtlasShell,
    DepsPlates,
  });

  const liveCanvases = () =>
    Array.from(doc._byId.values()).filter((e) => e.tagName === "CANVAS" && !e.id.endsWith("-modal-canvas"));

  // 1. Hero deps_flow mounted by default with controls + default secondary lens (2 canvases total)
  const heroHost = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-hero-host"));
  assert.ok(heroHost.innerHTML.includes('data-plate-ctl="flowDensity" data-val="fit"'));
  assert.ok(heroHost.innerHTML.includes('data-plate-ctl="flowDensity" data-val="expanded"'));
  for (const ax of ["age", "scope", "risk", "license", "ecosystem"]) {
    assert.ok(heroHost.innerHTML.includes(`data-plate-ctl="flowColorAxis" data-val="${ax}"`), `flow color axis ${ax} rendered`);
  }
  assert.ok(heroHost.innerHTML.includes('data-plate-ctl="flowEdgeMode" data-val="reduced"'));
  assert.ok(heroHost.innerHTML.includes('data-plate-ctl="flowEdgeMode" data-val="all"'));
  assert.equal(liveCanvases().length, 2, "initial mount renders strictly 2 canvases (Hero + 1 secondary lens)");

  // 2. Release Age median KPI (median of 15 external ages in polyglot fixture is 80d -> fmtAge(80) = "3mo", with 2 <14d cool-off)
  const kpiEl = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-kpis"));
  assert.ok(kpiEl.innerHTML.includes("Release Age"), "Release Age KPI present");
  assert.ok(kpiEl.innerHTML.includes(">3mo<"), "median release age (80d formatted as 3mo) rendered accurately");
  assert.ok(kpiEl.innerHTML.includes("2 &lt;14d cool-off"), "cool-off count subtitle rendered");

  // Interactive KPI trigger toggles risk filter on and off
  const kpiCoolBtn = createMockElement("button", "", doc);
  kpiCoolBtn.className = "deps-kpi-trigger";
  kpiCoolBtn.setAttribute("data-kpi-action", "risk-cooloff");
  container.dispatchEvent({ type: "click", target: kpiCoolBtn });
  assert.equal(handle.getState().risk, "cooloff");
  container.dispatchEvent({ type: "click", target: kpiCoolBtn });
  assert.equal(handle.getState().risk, "all");

  // 3. Scope preset (All Scopes | Runtime Only) & Reset button
  const filterBar = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-filter-bar"));
  assert.ok(filterBar.innerHTML.includes('data-scope-preset="all"') && filterBar.innerHTML.includes("All Scopes"));
  assert.ok(filterBar.innerHTML.includes('data-scope-preset="runtime"') && filterBar.innerHTML.includes("Runtime Only"));
  const runtimePresetBtn = createMockElement("button", "", doc);
  runtimePresetBtn.setAttribute("data-scope-preset", "runtime");
  container.dispatchEvent({ type: "click", target: runtimePresetBtn });
  assert.deepEqual(handle.getState().scopes, ["runtime"]);
  const resetBtn = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-filter-reset"));
  assert.equal(resetBtn.hidden, false, "Reset button revealed when filters active");
  const allPresetBtn = createMockElement("button", "", doc);
  allPresetBtn.setAttribute("data-scope-preset", "all");
  container.dispatchEvent({ type: "click", target: allPresetBtn });
  assert.equal(handle.getState().scopes.length, 5);

  // 4. Hero Flow controls: density, colorAxis (all 5 legend states), edgeMode
  const flowStage = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-stage-deps_flow"));
  const flowLegend = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-flow-legend"));
  assert.ok(flowLegend.innerHTML.includes("deps-age-swatch is-cooloff") && flowLegend.innerHTML.includes("shortcut"));

  const clickPlateCtl = (key, val) => {
    const b = createMockElement("button", "", doc);
    b.setAttribute("data-plate-ctl", key);
    b.setAttribute("data-val", val);
    container.dispatchEvent({ type: "click", target: b });
  };

  clickPlateCtl("flowDensity", "expanded");
  assert.equal(handle.getState().flowDensity, "expanded");
  assert.equal(flowStage.classList.contains("is-hero-expanded"), true);
  clickPlateCtl("flowDensity", "fit");
  assert.equal(flowStage.classList.contains("is-hero-expanded"), false);

  clickPlateCtl("flowColorAxis", "scope");
  assert.ok(flowLegend.innerHTML.includes("deps-scope-swatch is-runtime"));
  clickPlateCtl("flowColorAxis", "risk");
  assert.ok(flowLegend.innerHTML.includes("deps-risk-swatch is-danger"));
  clickPlateCtl("flowColorAxis", "license");
  assert.ok(flowLegend.innerHTML.includes("deps-lic-swatch is-permissive"));
  clickPlateCtl("flowColorAxis", "ecosystem");
  assert.ok(flowLegend.innerHTML.includes("deps-eco-swatch is-cargo"));
  clickPlateCtl("flowColorAxis", "age");
  assert.ok(flowLegend.innerHTML.includes("deps-age-swatch is-legacy"));

  clickPlateCtl("flowEdgeMode", "all");
  assert.equal(handle.getState().flowEdgeMode, "all");
  assert.equal(flowLegend.innerHTML.includes("shortcut"), false, "All Edges legend omits hidden shortcut count");
  clickPlateCtl("flowEdgeMode", "reduced");
  assert.ok(flowLegend.innerHTML.includes("shortcut"), "Reduced legend reports hidden shortcuts");

  // 5. Click-to-pin on deps_flow canvas -> opens two-column inspector + inline Pinned chip; click again or background unpins!
  const reg = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(reg, { VizCanvas });
  const flowState = { ecosystem: "all", scopes: ["runtime", "optional", "peer", "build", "dev"], risk: "all", query: "", density: "fit", colorAxis: "age", edgeMode: "reduced" };
  const desiredH = DepsPlates.computeFlowDesiredHeight(fx, flowState, { w: 720, maxFitHeight: 660 });
  const flowLayout = reg.get("deps_flow").computeLayout(fx, flowState, { w: 720, h: desiredH, dpr: 2 });
  const vulnItem = flowLayout.items.find((i) => i.purl === "pkg:cargo/vuln-leaf@0.4.1");
  const flowCanvas = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_flow"));
  const drawer = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-drawer"));

  flowCanvas.dispatchEvent({ type: "click", clientX: vulnItem.cx, clientY: vulnItem.cy });
  assert.equal(handle.getState().selectedPurl, "pkg:cargo/vuln-leaf@0.4.1");
  assert.equal(drawer.hidden, false, "click-to-pin opens #drawer");
  assert.equal((drawer.innerHTML.match(/class="deps-inspector-col"/g) || []).length, 2, "inspector renders two-column layout");
  assert.ok(drawer.innerHTML.includes("RUSTSEC-2026-0042"));
  assert.ok(flowLegend.innerHTML.includes("deps-pin-chip") && flowLegend.innerHTML.includes("Pinned:") && flowLegend.innerHTML.includes("Clear Pin"));

  // Clicking the same pinned node again unpins cleanly
  flowCanvas.dispatchEvent({ type: "click", clientX: vulnItem.cx, clientY: vulnItem.cy });
  assert.equal(handle.getState().selectedPurl, null, "clicking pinned node again unpins");
  assert.equal(drawer.hidden, true, "drawer closes on unpin");
  assert.equal(flowLegend.innerHTML.includes("deps-pin-chip"), false, "inline pin chip removed on unpin");

  // Re-pin, then click empty canvas background (between columns, below ruler) -> unpins cleanly!
  flowCanvas.dispatchEvent({ type: "click", clientX: vulnItem.cx, clientY: vulnItem.cy });
  assert.equal(handle.getState().selectedPurl, "pkg:cargo/vuln-leaf@0.4.1");
  const emptyBgX = flowLayout.columns[0].x + flowLayout.columns[0].w + 2;
  const emptyBgY = flowLayout.rulerH + 10;
  assert.equal(reg.get("deps_flow").hitTest(flowLayout, emptyBgX, emptyBgY), null, "probe is empty canvas background");
  flowCanvas.dispatchEvent({ type: "click", clientX: emptyBgX, clientY: emptyBgY });
  assert.equal(handle.getState().selectedPurl, null, "clicking empty canvas background unpins cleanly");
  assert.equal(drawer.hidden, true);

  // Re-pin, then click inline Clear Pin button -> unpins cleanly!
  flowCanvas.dispatchEvent({ type: "click", clientX: vulnItem.cx, clientY: vulnItem.cy });
  assert.equal(handle.getState().selectedPurl, "pkg:cargo/vuln-leaf@0.4.1");
  const clearPinBtn = createMockElement("button", "", doc);
  clearPinBtn.setAttribute("data-clear-pin", "1");
  container.dispatchEvent({ type: "click", target: clearPinBtn });
  assert.equal(handle.getState().selectedPurl, null, "Clear Pin button unpins cleanly");
  assert.equal(drawer.hidden, true);

  // 6. Single active secondary lens switcher: strictly 1 secondary lens mounted at a time (2 canvases for plate lenses, 1 canvas for Tree & Paths!)
  const switcher = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-lens-switcher"));
  for (const label of ["Mass Treemap", "Coupling Matrix", "Age &amp; Risk Terrain", "Radial Rings", "Tree &amp; Paths"]) {
    assert.ok(switcher.innerHTML.includes(label), `lens switcher lists ${label}`);
  }

  const clickLens = (lensId) => {
    const b = createMockElement("button", "", doc);
    b.setAttribute("data-secondary-lens", lensId);
    container.dispatchEvent({ type: "click", target: b });
  };

  for (const plateLens of ["deps_matrix", "deps_terrain", "deps_radial", "deps_treemap"]) {
    clickLens(plateLens);
    assert.equal(handle.getState().secondaryLens, plateLens);
    const canvases = liveCanvases();
    assert.equal(canvases.length, 2, `exactly 2 canvases mounted when ${plateLens} is active`);
    assert.ok(canvases.some((c) => c.id.endsWith("-canvas-deps_flow")));
    assert.ok(canvases.some((c) => c.id.endsWith(`-canvas-${plateLens}`)));
  }

  // Tree & Paths lens: strictly 1 canvas (Hero deps_flow only!)
  clickLens("deps_tree");
  assert.equal(handle.getState().secondaryLens, "deps_tree");
  const treeCanvases = liveCanvases();
  assert.equal(treeCanvases.length, 1, "strictly 1 canvas mounted when Tree & Paths is active");
  assert.ok(treeCanvases[0].id.endsWith("-canvas-deps_flow"));
  assert.ok(Array.from(doc._byId.values()).some((e) => e.id.endsWith("-tree-scroll")));

  // Programmatic setSecondaryLens switches back cleanly
  handle.setSecondaryLens("deps_matrix");
  assert.equal(handle.getState().secondaryLens, "deps_matrix");
  assert.equal(liveCanvases().length, 2);
  assert.equal(Array.from(doc._byId.values()).some((e) => e.id.endsWith("-tree-scroll")), false);

  // Fullscreen modal expands Hero deps_flow cleanly and closes cleanly
  const expFlowBtn = createMockElement("button", "", doc);
  expFlowBtn.setAttribute("data-expand-plate", "deps_flow");
  container.dispatchEvent({ type: "click", target: expFlowBtn });
  const modalEl = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-modal"));
  const modalCanvas = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-modal-canvas"));
  assert.ok(modalEl && modalEl.classList.contains("is-open"), "Hero deps_flow fullscreen modal opened");
  assert.ok(modalCanvas && modalCanvas._ctx.ops.length > 0, "Hero deps_flow modal canvas painted");
  handle.closeModals();
  assert.equal(modalEl.classList.contains("is-open"), false);

  handle.dispose();
});

test("Secondary plate upgrades: deps_terrain quadrant guides & formatted ticks, deps_matrix crosshair highlight, and deps_radial 6-stop age ring & legend strip", () => {
  const reg = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(reg, { VizCanvas });
  const fx = buildPolyglotFixture();

  // 1. deps_terrain: quadrant midpoint crosshairs, 4 corner guide labels at 0.45 alpha, and formatted ticks
  const terrainDef = reg.get("deps_terrain");
  for (const [xAxis, yAxis, tickCheck] of [
    ["fanIn", "riskScore", (texts) => texts.includes("0") && texts.includes("50") && texts.includes("100")],
    ["depth", "exclusiveBytes", (texts) => texts.some((t) => /\b\d+(?:\.\d+)?\s*(?:KB|MB|B)\b/.test(t))],
    ["fanIn", "releaseAge", (texts) => texts.some((t) => /^\d+(?:d|mo|y)$/.test(t))],
  ]) {
    const layout = terrainDef.computeLayout(fx, { xAxis, yAxis }, { w: 680, h: 400, dpr: 2 });
    const ctx = createMockCtx();
    terrainDef.paintBase(ctx, layout, AtlasShell.DEFAULT_PALETTES.light);
    assert.equal(ctx.getSaveDepth(), 0, `terrain (${xAxis}, ${yAxis}) balanced save/restore`);

    assert.ok(
      ctx.ops.some((op) => Array.isArray(op) && op[0] === "setLineDash" && Array.isArray(op[1]) && op[1][0] === 4 && op[1][1] === 4),
      "terrain draws dashed quadrant midpoint crosshairs"
    );
    const texts = ctx.ops.filter((op) => Array.isArray(op) && op[0] === "fillText").map((op) => String(op[1]));
    for (const qLabel of ["Watchlist", "Critical Hotspots", "Quiet Bedrock", "Shared Hubs"]) {
      const styled = ctx.styledOps.find((op) => op.kind === "fillText" && op.text === qLabel);
      assert.ok(styled, `terrain draws quadrant guide "${qLabel}"`);
      assert.equal(styled.alpha, 0.45, `quadrant guide "${qLabel}" painted at 0.45 opacity`);
    }
    assert.equal(tickCheck(texts), true, `terrain (${xAxis}, ${yAxis}) formats axis ticks cleanly: ${JSON.stringify(texts)}`);
  }

  // 2. deps_matrix: crosshair row + column band highlight on cell hover, plus single-band row/col hover
  const matDef = reg.get("deps_matrix");
  const matLayout = matDef.computeLayout(fx, { metric: "reach" }, { w: 680, h: 400, dpr: 2 });
  assert.ok(matLayout.cells.length > 0 && matLayout.rows.length > 0 && matLayout.cols.length > 0);
  const cellHit = matLayout.cells[0];
  const cellCtx = createMockCtx();
  matDef.paintOverlay(cellCtx, matLayout, { hit: cellHit }, AtlasShell.DEFAULT_PALETTES.light);
  assert.equal(cellCtx.getSaveDepth(), 0, "matrix cell overlay balanced save/restore");
  const gridW = matLayout.cols.length * matLayout.cellW;
  const gridH = matLayout.rows.length * matLayout.cellH;
  const rowObj = matLayout.rows[cellHit.row];
  const colObj = matLayout.cols[cellHit.col];
  assert.ok(
    cellCtx.styledOps.some((op) => op.kind === "fillRect" && op.x === rowObj.x && op.y === rowObj.y && op.w >= gridW && op.h === rowObj.h),
    "matrix cell overlay highlights full horizontal row band"
  );
  assert.ok(
    cellCtx.styledOps.some((op) => op.kind === "fillRect" && op.x === colObj.x && op.y === colObj.y && op.w === colObj.w && op.h >= gridH),
    "matrix cell overlay highlights full vertical column band"
  );

  const rowCtx = createMockCtx();
  matDef.paintOverlay(rowCtx, matLayout, { hit: rowObj }, AtlasShell.DEFAULT_PALETTES.dark);
  assert.equal(rowCtx.getSaveDepth(), 0);
  assert.ok(rowCtx.styledOps.some((op) => op.kind === "fillRect" && op.x === rowObj.x && op.w >= gridW));

  const colCtx = createMockCtx();
  matDef.paintOverlay(colCtx, matLayout, { hit: colObj }, AtlasShell.DEFAULT_PALETTES.dark);
  assert.equal(colCtx.getSaveDepth(), 0);
  assert.ok(colCtx.styledOps.some((op) => op.kind === "fillRect" && op.x === colObj.x && op.h >= gridH));

  // 3. deps_radial: 6-stop AGE_RAMPS on R4 age ring AND 6-stop inline legend strip
  const sixAgeFx = {
    schema: "vizz.deps/1",
    ecosystems: ["cargo"],
    roots: ["pkg:cargo/age-root@0.1.0"],
    nodes: {
      "pkg:cargo/age-root@0.1.0": { purl: "pkg:cargo/age-root@0.1.0", ecosystem: "cargo", name: "age-root", version: "0.1.0", isRoot: true, isWorkspace: true, depth: 0, scopes: [] },
      "pkg:cargo/age-cool@1.0.0": { purl: "pkg:cargo/age-cool@1.0.0", ecosystem: "cargo", name: "age-cool", version: "1.0.0", depth: 1, scopes: ["runtime"], runtimeReachable: true, releaseAgeDays: 4 },
      "pkg:cargo/age-recent@1.0.0": { purl: "pkg:cargo/age-recent@1.0.0", ecosystem: "cargo", name: "age-recent", version: "1.0.0", depth: 1, scopes: ["runtime"], runtimeReachable: true, releaseAgeDays: 45 },
      "pkg:cargo/age-mature@1.0.0": { purl: "pkg:cargo/age-mature@1.0.0", ecosystem: "cargo", name: "age-mature", version: "1.0.0", depth: 1, scopes: ["runtime"], runtimeReachable: true, releaseAgeDays: 365 },
      "pkg:cargo/age-aging@1.0.0": { purl: "pkg:cargo/age-aging@1.0.0", ecosystem: "cargo", name: "age-aging", version: "1.0.0", depth: 1, scopes: ["runtime"], runtimeReachable: true, releaseAgeDays: 1000 },
      "pkg:cargo/age-legacy@1.0.0": { purl: "pkg:cargo/age-legacy@1.0.0", ecosystem: "cargo", name: "age-legacy", version: "1.0.0", depth: 1, scopes: ["runtime"], runtimeReachable: true, releaseAgeDays: 2200 },
      "pkg:cargo/age-unknown@1.0.0": { purl: "pkg:cargo/age-unknown@1.0.0", ecosystem: "cargo", name: "age-unknown", version: "1.0.0", depth: 1, scopes: ["runtime"], runtimeReachable: true, releaseAgeDays: null },
    },
    edges: [
      { source: "pkg:cargo/age-root@0.1.0", target: "pkg:cargo/age-cool@1.0.0", scope: "runtime" },
      { source: "pkg:cargo/age-root@0.1.0", target: "pkg:cargo/age-recent@1.0.0", scope: "runtime" },
      { source: "pkg:cargo/age-root@0.1.0", target: "pkg:cargo/age-mature@1.0.0", scope: "runtime" },
      { source: "pkg:cargo/age-root@0.1.0", target: "pkg:cargo/age-aging@1.0.0", scope: "runtime" },
      { source: "pkg:cargo/age-root@0.1.0", target: "pkg:cargo/age-legacy@1.0.0", scope: "runtime" },
      { source: "pkg:cargo/age-root@0.1.0", target: "pkg:cargo/age-unknown@1.0.0", scope: "runtime" },
    ],
    advisories: {},
    metrics: { coolOffWindowDays: 14 },
  };
  const radDef = reg.get("deps_radial");
  const radLayout = radDef.computeLayout(sixAgeFx, {}, { w: 560, h: 400, dpr: 2 });

  for (const [mode, pal] of [
    ["light", AtlasShell.DEFAULT_PALETTES.light],
    ["dark", AtlasShell.DEFAULT_PALETTES.dark],
  ]) {
    const rCtx = createMockCtx();
    radDef.paintBase(rCtx, radLayout, pal);
    assert.equal(rCtx.getSaveDepth(), 0, `radial ${mode} balanced save/restore`);

    const ringStrokes = new Set(rCtx.styledOps.filter((op) => op.kind === "stroke").map((op) => op.strokeStyle));
    for (let i = 0; i < 6; i++) {
      const stopHex = DepsPlates.AGE_RAMPS[mode][i];
      assert.equal(ringStrokes.has(stopHex), true, `radial ${mode} R4 ring strokes stop ${i} (${stopHex})`);
    }

    // Inline 6-stop legend strip: 6 contiguous 3×6 fillRect swatches at x = 10 + i*3
    const stripRects = rCtx.styledOps.filter((op) => op.kind === "fillRect" && op.w === 3 && op.h === 6);
    assert.equal(stripRects.length, 6, `radial ${mode} renders 6-stop inline age strip`);
    assert.deepEqual(
      stripRects.map((r) => r.fillStyle),
      Array.from(DepsPlates.AGE_RAMPS[mode]),
      `radial ${mode} inline age legend strip matches AGE_RAMPS`
    );
  }
});

test("Browser visual polish regressions: back_hub vs true SCC cycle edges, 2-advisory tooltip cap, compact lockfile deck chips, and Tree & Paths h3 header", () => {
  // 1. Acyclic edge from deeper node back to a shallower direct hub is back_hub (NOT dashed cycle)
  const acyclicHubFx = {
    schema: "vizz.deps/1",
    repoName: "acyclic-hub-test",
    ecosystems: ["cargo"],
    lockfiles: ["Cargo.lock", "crates/sub/uv.lock", "explorations/benchmarks/package-lock.json", "extra/uv.lock"],
    roots: ["pkg:cargo/app@0.1.0"],
    nodes: {
      "pkg:cargo/app@0.1.0": { purl: "pkg:cargo/app@0.1.0", ecosystem: "cargo", name: "app", version: "0.1.0", isRoot: true, isWorkspace: true, depth: 0, runtimeReachable: true, scopes: [], inDegree: 0, outDegree: 2, activePlatform: true, licenses: ["MIT"], advisoryIds: [] },
      "pkg:cargo/syn@2.0.0": { purl: "pkg:cargo/syn@2.0.0", ecosystem: "cargo", name: "syn", version: "2.0.0", depth: 1, runtimeReachable: true, scopes: ["runtime"], inDegree: 2, outDegree: 0, activePlatform: true, releaseAgeDays: 120, licenses: ["MIT"], advisoryIds: [] },
      "pkg:cargo/mid@1.0.0": { purl: "pkg:cargo/mid@1.0.0", ecosystem: "cargo", name: "mid", version: "1.0.0", depth: 1, runtimeReachable: true, scopes: ["runtime"], inDegree: 1, outDegree: 1, activePlatform: true, releaseAgeDays: 90, licenses: ["MIT"], advisoryIds: [] },
      "pkg:cargo/deep@1.0.0": { purl: "pkg:cargo/deep@1.0.0", ecosystem: "cargo", name: "deep", version: "1.0.0", depth: 2, runtimeReachable: true, scopes: ["runtime"], inDegree: 1, outDegree: 1, activePlatform: true, releaseAgeDays: 60, licenses: ["MIT"], advisoryIds: ["GHSA-1", "GHSA-2", "GHSA-3", "GHSA-4"] },
    },
    edges: [
      { source: "pkg:cargo/app@0.1.0", target: "pkg:cargo/syn@2.0.0", scope: "runtime" },
      { source: "pkg:cargo/app@0.1.0", target: "pkg:cargo/mid@1.0.0", scope: "runtime" },
      { source: "pkg:cargo/mid@1.0.0", target: "pkg:cargo/deep@1.0.0", scope: "runtime" },
      // Acyclic backward-column reuse edge: deep (col 2) -> syn (col 1); metrics.cycles is empty!
      { source: "pkg:cargo/deep@1.0.0", target: "pkg:cargo/syn@2.0.0", scope: "runtime" },
    ],
    advisories: {
      "GHSA-1": { id: "GHSA-1", severity: "HIGH", summary: "A".repeat(140), fixedVersions: ["1.0.1"] },
      "GHSA-2": { id: "GHSA-2", severity: "MODERATE", summary: "Moderate issue", fixedVersions: ["1.0.2"] },
      "GHSA-3": { id: "GHSA-3", severity: "LOW", summary: "Low issue 3", fixedVersions: ["1.0.3"] },
      "GHSA-4": { id: "GHSA-4", severity: "LOW", summary: "Low issue 4", fixedVersions: ["1.0.4"] },
    },
    metrics: { externalNodes: 3, runtimeNodes: 3, cyclesCount: 0, cycles: [], coolOffWindowDays: 14 },
  };

  const reg = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(reg, { VizCanvas });
  const flowDef = reg.get("deps_flow");
  const flowLayout = flowDef.computeLayout(acyclicHubFx, { density: "fit", edgeMode: "all" }, { w: 900, h: 380, dpr: 2 });
  const backEdge = flowLayout.allEdges.find((e) => e.source === "pkg:cargo/deep@1.0.0" && e.target === "pkg:cargo/syn@2.0.0");
  assert.ok(backEdge, "deep -> syn edge exists");
  assert.equal(backEdge.kind, "back_hub", "acyclic edge to shallower direct hub must be back_hub, not cycle");
  assert.equal(flowLayout.allEdges.some((e) => e.kind === "cycle"), false, "acyclic graph must contain zero cycle-styled edges");

  // 2. Multi-advisory tooltip caps preview badges and rows at 2 with +N more summary
  const spec = DepsApp.buildPackageTooltipSpec(acyclicHubFx.nodes["pkg:cargo/deep@1.0.0"], acyclicHubFx);
  assert.ok(spec.badges.some((b) => b.label === "+2 more CVEs"), "caps advisory badges to 2 plus +N more badge");
  assert.ok(spec.rows.some((r) => r.label === "Additional Advisories" && r.value.includes("+2 more")), "caps advisory rows to 2 plus inspect hint");
  const firstAdvRow = spec.rows.find((r) => r.label.startsWith("GHSA-1"));
  assert.ok(firstAdvRow && firstAdvRow.detail.length <= 96, "long advisory summary truncated cleanly");

  // 3. Compact deck lockfile chips (+2 lockfiles) and consistent h3 header on Tree & Paths lens
  const { doc, win } = createMockDoc();
  const root = createMockElement("div", "polish-root", doc);
  doc.body.appendChild(root);
  const handle = DepsApp.mountDepsWorkbench(root, acyclicHubFx, {
    standalone: true,
    doc,
    win,
    VizCanvas,
    PlateRegistry,
    TooltipDock,
    AtlasShell,
    DepsPlates,
  });
  const deck = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-deck"));
  assert.ok(deck.innerHTML.includes("+2 lockfiles"), "deck compacts >2 lockfiles into +N lockfiles chip");
  handle.setSecondaryLens("deps_tree");
  const secondaryHost = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-secondary-host"));
  const treePanel = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-tree-panel"));
  assert.ok(treePanel && secondaryHost && secondaryHost.innerHTML.includes('<h3 class="deps-plate-title">Interactive Dependency Tree &amp; Scope Bands</h3>'), "Tree & Paths secondary lens renders consistent h3 title");
  handle.dispose();
});
