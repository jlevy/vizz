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
  let saveDepth = 0;
  return {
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
    fillRect(x, y, w, h) { ops.push(["fillRect", x, y, w, h]); },
    strokeRect(x, y, w, h) { ops.push(["strokeRect", x, y, w, h]); },
    beginPath() { ops.push("beginPath"); },
    closePath() { ops.push("closePath"); },
    moveTo(x, y) { ops.push(["moveTo", x, y]); },
    lineTo(x, y) { ops.push(["lineTo", x, y]); },
    quadraticCurveTo(a, b, x, y) { ops.push(["quadraticCurveTo", a, b, x, y]); },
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
      inner = String(v == null ? "" : v);
      const idRe = /<([a-z0-9-]+)\b[^>]*\bid="([^"]+)"/gi;
      let m;
      while ((m = idRe.exec(inner)) !== null) {
        const nestedTag = m[1].toLowerCase();
        const nestedId = m[2];
        const nested = createMockElement(nestedTag, nestedId, doc);
        doc._byId.set(nestedId, nested);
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

// ── 2. Color Resolvers & Six PlateRegistry Plates Lifecycle ──────────────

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

test("registerDepsPlates registers all 6 plates and executes full PlateRegistry lifecycle on polyglot fixture", () => {
  const fx = buildPolyglotFixture();
  const registry = PlateRegistry.createPlateRegistry();
  const registered = DepsPlates.registerDepsPlates(registry, { VizCanvas });

  const expectedIds = [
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
    if (v.id === "deps_treemap" && resLight.layout.cells.length > 0) {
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

test("all 6 plates handle empty dependency graphs gracefully without throwing", () => {
  const empty = { schema: "vizz.deps/1", nodes: {}, edges: [], roots: [], advisories: {}, metrics: {} };
  const registry = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(registry, { VizCanvas });
  const dims = { w: 600, h: 360, dpr: 1 };
  const pal = AtlasShell.DEFAULT_PALETTES.light;

  const modes = [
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
  assert.ok(container.innerHTML.includes("Interactive Transitive Dependency Tree"));

  // Check KPIs, Tree, and Reverse Path Drawer on selectPackage
  handle.selectPackage("pkg:cargo/vuln-leaf@0.4.1");
  assert.equal(handle.getState().selectedPurl, "pkg:cargo/vuln-leaf@0.4.1");
  const drawer = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-drawer"));
  assert.ok(drawer && drawer.hidden === false, "reverse drawer opened");
  assert.ok(drawer.innerHTML.includes("RUSTSEC-2026-0042"), "drawer displays advisory");
  assert.ok(drawer.innerHTML.includes("app-core@0.1.0"), "drawer displays shortest root path");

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

  const treeScroll = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-tree-scroll"));
  assert.ok(treeScroll, "tree scroll element mounted");
  assert.ok(
    treeScroll.innerHTML.includes("No supported lockfiles found"),
    "no-lockfile warning shown instead of filter-empty copy"
  );
  assert.ok(
    !treeScroll.innerHTML.includes("No dependencies match the active filters"),
    "must not blame active filters when repo has no lockfiles"
  );
  assert.ok(
    !treeScroll.innerHTML.includes("<img onerror"),
    "warning text must be HTML-escaped"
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

  // Compute exact bowtie node coordinates at card size (720×400)
  const reg = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(reg, { VizCanvas });
  const btLayout = reg.get("deps_bowtie").computeLayout(fx, {}, { w: 720, h: 400, dpr: 2 });
  const itemA = btLayout.items.find((i) => i.purl === "pkg:cargo/serde@1.0.210");
  const itemB = btLayout.items.find((i) => i.purl === "pkg:pypi/requests@2.32.3");
  assert.ok(itemA && itemB, "bowtie layout contains both serde and requests");

  const canvas = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_bowtie"));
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

  const btCanvas = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_bowtie"));
  const zoomInBtn = createMockElement("button", "", doc);
  zoomInBtn.setAttribute("data-zoom-plate", "deps_bowtie");
  zoomInBtn.setAttribute("data-zoom-dir", "1");

  // Zoom to 1.5x (two +25% clicks)
  btCanvas._ctx.ops.length = 0;
  container.dispatchEvent({ type: "click", target: zoomInBtn });
  container.dispatchEvent({ type: "click", target: zoomInBtn });

  const expectedCssW = Math.round(720 * 1.5);
  const expectedCssH = Math.round(400 * 1.5);
  assert.equal(btCanvas.style.width, `${expectedCssW}px`);
  assert.equal(btCanvas.style.height, `${expectedCssH}px`);
  assert.equal(btCanvas.width, expectedCssW * win.devicePixelRatio);
  assert.equal(btCanvas.height, expectedCssH * win.devicePixelRatio);
  assert.equal(
    btCanvas._ctx.ops.some((op) => Array.isArray(op) && op[0] === "scale" && op[1] === 1.5),
    false,
    "must not blur bitmap with ctx.scale(z, z)"
  );

  // Verify zero column overlap at 1.5x AND at narrow 360px widths, and verify 1:1 pointer click
  const reg = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(reg, { VizCanvas });
  const zoomedLayout = reg.get("deps_bowtie").computeLayout(fx, {}, { w: expectedCssW, h: expectedCssH, dpr: 2 });
  assert.ok(zoomedLayout.colXs[0] + zoomedLayout.colW < zoomedLayout.colXs[1], "col 0 & col 1 do not overlap at 1.5x");
  assert.ok(zoomedLayout.colXs[1] + zoomedLayout.colW < zoomedLayout.colXs[2], "col 1 & col 2 do not overlap at 1.5x");

  const narrowLayout = reg.get("deps_bowtie").computeLayout(fx, {}, { w: 360, h: 220, dpr: 2 });
  assert.ok(narrowLayout.colXs[0] + narrowLayout.colW < narrowLayout.colXs[1], "col 0 & col 1 do not overlap at narrow width");
  assert.ok(narrowLayout.colXs[1] + narrowLayout.colW < narrowLayout.colXs[2], "col 1 & col 2 do not overlap at narrow width");

  const targetItem = zoomedLayout.items.find((i) => i.purl === "pkg:cargo/serde@1.0.210");
  assert.ok(targetItem);
  btCanvas.dispatchEvent({ type: "click", clientX: targetItem.cx, clientY: targetItem.cy });
  assert.equal(handle.getState().selectedPurl, targetItem.purl, "zoomed 1:1 click hits exact package");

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

  // 2. onFontsReady triggers canvas repaint
  const tmCanvas = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_treemap"));
  tmCanvas._ctx.ops.length = 0;
  resolveFontsReady();
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(tmCanvas._ctx.ops.length > 0, "onFontsReady repainted plates");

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

  // A11: Dynamic coolOffWindowDays (30d) interpolated into search badges, plate legends, Radial & Terrain
  const idx = DepsApp.buildDepsSearchIndex(fx);
  const ccItem = idx.find((it) => it.purl === "pkg:cargo/cc@1.1.30");
  assert.equal(ccItem.badge, "<30d");
  const platesGrid = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-plates-grid"));
  const radialLeg = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-legend-deps_radial"));
  const terrainLeg = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-legend-deps_terrain"));
  assert.ok(platesGrid && platesGrid.innerHTML.includes("Age/&lt;30d"));
  assert.ok(platesGrid && platesGrid.innerHTML.includes("&lt;30d cool-off"));
  assert.ok(radialLeg && terrainLeg);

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

  // A11: Explicit row collapse works even when risk filter is active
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
  const matCanvasBefore = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_matrix"));
  const terCanvasBefore = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_terrain"));
  matCanvasBefore._ctx.ops.length = 0;
  terCanvasBefore._ctx.ops.length = 0;
  const matCtl = createMockElement("button", "", doc);
  matCtl.setAttribute("data-plate-ctl", "matrixMetric");
  matCtl.setAttribute("data-val", "hops");
  container.dispatchEvent({ type: "click", target: matCtl });
  const matCanvasAfter = Array.from(doc._byId.values()).find((e) => e.id.endsWith("-canvas-deps_matrix"));
  assert.equal(matCanvasAfter, matCanvasBefore, "single-plate toggle preserves existing canvas DOM node");
  assert.ok(matCanvasAfter._ctx.ops.length > 0, "targeted plate repainted");
  assert.equal(terCanvasBefore._ctx.ops.length, 0, "unrelated plates were not repainted");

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

test("all 6 Canvas2D plates render a Lean 4 / Lake graph cleanly with compact 12-char commit SHAs", () => {
  const fx = buildLean4Fixture();
  const { mathlibPurl, batteriesPurl, lintPurl, mathlibRev } = fx._refs;
  const shortMathlibRev = mathlibRev.slice(0, 12);

  const registry = PlateRegistry.createPlateRegistry();
  DepsPlates.registerDepsPlates(registry, { VizCanvas });

  const dims = { w: 720, h: 420, dpr: 2 };
  const palLight = AtlasShell.DEFAULT_PALETTES.light;
  const palDark = AtlasShell.DEFAULT_PALETTES.dark;

  const variants = [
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
    if (v.id === "deps_treemap") {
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
    if (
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
