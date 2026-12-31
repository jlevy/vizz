// Deterministic Node contract tests for standalone CodeRiver (code_river.js).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const CodeRiver = require("../src/code_river.js");

function createMockCtx() {
  const ops = [];
  const checkNum = (name, vals) => {
    for (const v of vals) {
      if (typeof v === "number" && !Number.isFinite(v)) {
        throw new Error(`Non-finite canvas coordinate in ${name}: ${v}`);
      }
    }
  };
  return {
    ops,
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    textAlign: "left",
    textBaseline: "alphabetic",
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    clip() {},
    setLineDash() {},
    translate(...a) { checkNum("translate", a); },
    rotate(a) { checkNum("rotate", [a]); },
    scale(...a) { checkNum("scale", a); },
    createLinearGradient(...a) { checkNum("grad", a); return { addColorStop() {} }; },
    rect(...a) { checkNum("rect", a); ops.push("rect"); },
    moveTo(...a) { checkNum("moveTo", a); ops.push("moveTo"); },
    lineTo(...a) { checkNum("lineTo", a); ops.push("lineTo"); },
    bezierCurveTo(...a) { checkNum("bezier", a); ops.push("bezier"); },
    quadraticCurveTo(...a) { checkNum("quad", a); ops.push("quad"); },
    arc(...a) { checkNum("arc", a); ops.push("arc"); },
    fillRect(...a) { checkNum("fillRect", a); ops.push("fillRect"); },
    strokeRect(...a) { checkNum("strokeRect", a); ops.push("strokeRect"); },
    fill() { ops.push("fill"); },
    stroke() { ops.push("stroke"); },
    fillText(txt, x, y) { checkNum("fillText", [x, y]); ops.push(`text:${txt}`); },
    strokeText(txt, x, y) { checkNum("strokeText", [x, y]); ops.push(`stext:${txt}`); },
    measureText(s) { return { width: String(s || "").length * 6.2 }; },
  };
}

const SAMPLE_SERIES = [
  { id: "thm", label: "Theorems", color: "#2563eb", dark: "#60a5fa", values: [10, 40, 120, 260, 410, 520] },
  { id: "lem", label: "Lemmas",   color: "#059669", dark: "#34d399", values: [5,  25, 80,  160, 240, 310] },
  { id: "def", label: "Defs",     color: "#7c3aed", dark: "#a78bfa", values: [8,  18, 45,  88,  130, 175] },
  { id: "doc", label: "Docs",     color: "#d97706", dark: "#fbbf24", values: [3,  12, 35,  90,  150, 210] },
];

const SAMPLE_LABELS = ["2021-06", "2022-06", "2023-06", "2024-06", "2025-06", "2026-06"];

test("CodeRiver exports clean standalone API without polluting globalThis", () => {
  assert.equal(globalThis.CodeRiver, undefined, "Node require must not pollute globalThis");
  assert.equal(typeof CodeRiver.safeCssColor, "function");
  assert.equal(typeof CodeRiver.computeRiverLayout, "function");
  assert.equal(typeof CodeRiver.renderRiver, "function");
  assert.equal(typeof CodeRiver.drawMiniRiver, "function");
});

test("computeRiverLayout handles all 4 modes with monotonic non-overlapping bands", () => {
  for (const mode of ["silhouette", "wiggle", "stacked", "normalized"]) {
    const lay = CodeRiver.computeRiverLayout(SAMPLE_SERIES, mode);
    assert.equal(lay.S, 4);
    assert.equal(lay.N, 6);
    for (let t = 0; t < lay.N; t++) {
      for (let s = 0; s < lay.S; s++) {
        assert.ok(Number.isFinite(lay.y0[s][t]) && Number.isFinite(lay.y1[s][t]));
        assert.ok(lay.y1[s][t] >= lay.y0[s][t], `${mode} band inverted at s=${s} t=${t}`);
        if (s > 0) {
          assert.ok(Math.abs(lay.y0[s][t] - lay.y1[s - 1][t]) < 1e-6, `${mode} bands not contiguous`);
        }
      }
      if (mode === "silhouette") {
        assert.ok(Math.abs(lay.y0[0][t] + lay.y1[lay.S - 1][t]) < 1e-6, "silhouette must be centered around 0");
      }
      if (mode === "stacked") {
        assert.equal(lay.y0[0][t], 0, "stacked mode must start at 0 baseline");
      }
      if (mode === "normalized") {
        assert.equal(lay.y0[0][t], 0);
        assert.ok(Math.abs(lay.y1[lay.S - 1][t] - 1) < 1e-6, "normalized mode must sum to 1.0");
      }
    }
  }
});

test("computeRiverLayout wiggle uses Byron-Wattenberg weighted slope minimization on fluctuating series", () => {
  const fluctuating = [
    { id: "a", label: "A", color: "#2563eb", values: [120, 90, 20, 10, 5, 10] },
    { id: "b", label: "B", color: "#059669", values: [5, 30, 140, 60, 15, 10] },
    { id: "c", label: "C", color: "#7c3aed", values: [0, 5, 10, 40, 160, 30] },
    { id: "d", label: "D", color: "#d97706", values: [2, 10, 5, 15, 20, 150] },
  ];
  const sil = CodeRiver.computeRiverLayout(fluctuating, "silhouette");
  const wig = CodeRiver.computeRiverLayout(fluctuating, "wiggle");

  const wiggleEnergy = (lay) => {
    let energy = 0;
    for (let t = 1; t < lay.N; t++) {
      for (let s = 0; s < lay.S; s++) {
        const v = lay.y1[s][t] - lay.y0[s][t];
        const mid0 = 0.5 * (lay.y0[s][t - 1] + lay.y1[s][t - 1]);
        const mid1 = 0.5 * (lay.y0[s][t] + lay.y1[s][t]);
        energy += v * (mid1 - mid0) * (mid1 - mid0);
      }
    }
    return energy;
  };

  assert.ok(
    wiggleEnergy(wig) < wiggleEnergy(sil) * 0.4,
    `expected Byron-Wattenberg wiggle energy (${wiggleEnergy(wig)}) << silhouette (${wiggleEnergy(sil)})`
  );
  // Normalized bottom edge must diverge clearly from symmetric silhouette
  let maxNormDiff = 0;
  for (let t = 0; t < sil.N; t++) {
    const sNorm = (sil.y0[0][t] - sil.minY) / (sil.maxY - sil.minY);
    const wNorm = (wig.y0[0][t] - wig.minY) / (wig.maxY - wig.minY);
    maxNormDiff = Math.max(maxNormDiff, Math.abs(sNorm - wNorm));
  }
  assert.ok(maxNormDiff > 0.15, `expected distinct normalized baseline, got maxDiff=${maxNormDiff}`);
});

test("computeRiverLayout handles empty or all-zero series gracefully", () => {
  const empty = CodeRiver.computeRiverLayout([], "silhouette");
  assert.equal(empty.S, 0);
  assert.equal(empty.N, 0);
  const zeros = CodeRiver.computeRiverLayout([{ id: "z", label: "Zero", color: "#000", values: [0, 0, 0] }], "normalized");
  assert.equal(zeros.S, 1);
  assert.equal(zeros.N, 3);
  for (let t = 0; t < 3; t++) {
    assert.ok(Number.isFinite(zeros.y0[0][t]) && Number.isFinite(zeros.y1[0][t]));
  }
});

test("renderRiver renders all overlays with finite coordinates and returns pointer-exclusion-ready hitTest", () => {
  const ctx = createMockCtx();
  const pal = {
    isDark: false,
    surface: "#ffffff",
    bg: "#f8fafc",
    border: "#cbd5e1",
    borderSubtle: "#e2e8f0",
    text: "#16161a",
    textMeta: "#3b3b42",
    textMuted: "#64748b",
    accent: "#1474b8",
    fontSans: "sans-serif",
    fontSerif: "serif",
    fontMono: "monospace",
  };

  const api = CodeRiver.renderRiver(
    ctx,
    { x: 20, y: 20, w: 920, h: 360 },
    {
      series: SAMPLE_SERIES,
      labels: SAMPLE_LABELS,
      mode: "silhouette",
      labelValueMode: "sum",
      pal,
      playheadT: 0.72,
      overlays: {
        prBars: { values: [50, 200, 696, 850, 1100, 1310], label: "PRs/mo" },
        milestones: [
          { idx: 2, label: "Lean 4 Port Peak", kind: "port" },
          { idx: 4, label: "Module System", kind: "milestone" },
        ],
        shockwaves: [
          { idx: 2, label: "#minimal" },
          { idx: 4, month: "2025-11", files: 7206, title: "Move Mathlib to module system" },
        ],
        currents: [{ fromIdx: 0, toIdx: 3, weight: 80 }],
      },
    }
  );

  assert.ok(ctx.ops.length > 40, "expected rich draw operations");
  assert.equal(typeof api.hitTest, "function");

  // Directly hit-test shockwave beacons (both full and minimal schema must never throw TypeError)
  let swHits = 0;
  for (let gx = api.plotRect.x; gx <= api.plotRect.x + api.plotRect.w; gx += 4) {
    for (let gy = api.plotRect.y + 180; gy <= api.plotRect.y + api.plotRect.h; gy += 4) {
      const h = api.hitTest(gx, gy);
      if (h && String(h.id || "").includes(":sw:")) {
        swHits++;
        assert.ok(h.tip && h.tip.title && h.tip.html);
        assert.ok(h.structuredTip && h.structuredTip.shockwave);
      }
    }
  }
  assert.ok(swHits >= 2, `expected shockwave beacon hits, got ${swHits}`);

  // Probe grid inside river plot to ensure valid hits with anchor & enclosing bounds
  let hits = 0;
  for (let gx = 80; gx <= 860; gx += 60) {
    for (let gy = 80; gy <= 320; gy += 30) {
      const h = api.hitTest(gx, gy);
      if (h) {
        hits++;
        assert.ok(h.anchor && Number.isFinite(h.anchor.x) && Number.isFinite(h.anchor.y));
        assert.ok(h.anchor.w > 0 && h.anchor.h > 0);
      }
    }
  }
  assert.ok(hits >= 10, `expected >= 10 river hits, got ${hits}`);
});

test("drawMiniRiver renders compact sparklines with zero non-finite geometry", () => {
  const ctx = createMockCtx();
  CodeRiver.drawMiniRiver(ctx, { x: 4, y: 4, w: 180, h: 52 }, [2, 10, 45, 90, 140], "#2563eb", false);
  assert.ok(ctx.ops.includes("fill"));
});

test("CodeRiver tooltip HTML escapes hostile labels, blocks CSS color injection, and exposes structuredTip", () => {
  // 1. Direct safeCssColor allowlist checks
  for (const good of [
    "#abc",
    "#abcd",
    "#2563eb",
    "#2563eb80",
    "rgb(10, 20, 30)",
    "rgba(10, 20, 30, 0.5)",
    "rgb(10 20 30 / 50%)",
    "hsl(210, 80%, 50%)",
    "hsla(210deg, 80%, 50%, 0.5)",
    "hsl(210 80% 50% / 0.8)",
    "oklch(0.65 0.18 240)",
    "oklch(65% 0.18 240deg / 0.9)",
  ]) {
    assert.equal(CodeRiver.safeCssColor(good, "#000000"), good, `valid CSS color rejected: ${good}`);
  }
  for (const bad of [
    "#2563eb; background: url(https://evil.example)",
    "red; position:fixed",
    "url(javascript:alert(1))",
    "expression(alert(1))",
    "rgb(1,2,3); onclick=alert(1)",
    "#123456\nbackground:red",
    'rgb(1,2,3)" onmouseover="alert(1)',
    "rgb(1,2,3){body{display:none}}",
    "#12345",
    "",
    null,
  ]) {
    assert.equal(CodeRiver.safeCssColor(bad, "#64748b"), "#64748b", `hostile CSS color accepted: ${bad}`);
  }

  const ctx = createMockCtx();
  const pal = {
    isDark: false,
    surface: "#ffffff",
    bg: "#f8fafc",
    border: "#cbd5e1",
    borderSubtle: "#e2e8f0",
    text: "#16161a",
    textMeta: "#3b3b42",
    textMuted: "#64748b",
    accent: "#1474b8",
    fontSans: "sans-serif",
    fontSerif: "serif",
    fontMono: "monospace",
  };
  const api = CodeRiver.renderRiver(
    ctx,
    { x: 10, y: 10, w: 600, h: 280 },
    {
      series: [
        {
          id: "s0",
          label: '<img src=x onerror=alert(1)>',
          color: "#2563eb; background:url(https://evil.example)",
          values: [100, 200, 300],
        },
        {
          id: "s1",
          label: "Safe Stream",
          color: "oklch(0.65 0.18 240)",
          values: [50, 100, 150],
        },
      ],
      labels: ['<b>2024</b>', '<i>2025</i>', '<script>x</script>'],
      mode: "stacked",
      pal,
      overlays: {
        prBars: { values: [10, "not-a-number", 30], label: '<svg onload=alert(1)>' },
        shockwaves: [{ idx: 1, month: "2025", files: 99, title: '<img src=y onerror=alert(2)>' }],
      },
    }
  );
  const h = api.hitTest(300, 150);
  assert.ok(h && h.tip, "expected hit with tip inside stacked stream");
  assert.ok(!String(h.tip.html || "").includes("<img src=x"), `unescaped series label in html: ${h.tip.html}`);
  assert.ok(!String(h.tip.html || "").includes("<svg onload"), `unescaped prBars label in html: ${h.tip.html}`);
  assert.ok(!String(h.tip.html || "").includes("<script>"), `unescaped bucket label in html: ${h.tip.html}`);
  assert.ok(!String(h.tip.html || "").includes("background:url"), `CSS injection leaked into html: ${h.tip.html}`);
  assert.ok(!String(h.tip.html || "").includes("NaN"), `non-numeric prBars value leaked NaN into html: ${h.tip.html}`);
  assert.ok(String(h.tip.html || "").includes("color:#64748b"), "invalid color must fall back to #64748b");
  assert.ok(String(h.tip.html || "").includes("color:oklch(0.65 0.18 240)"), "valid oklch color must be preserved");

  // Verify structuredTip payload shape and values
  assert.ok(h.structuredTip, "hitTest must include structuredTip");
  assert.equal(h.structuredTip.bucketIdx, 1);
  assert.equal(h.structuredTip.label, "<i>2025</i>");
  assert.equal(h.structuredTip.total, 300);
  assert.equal(h.structuredTip.prValue, 0);
  assert.equal(h.structuredTip.shockwave, null);
  assert.equal(h.structuredTip.rows.length, 2);
  assert.equal(h.structuredTip.rows[0].id, "s0");
  assert.equal(h.structuredTip.rows[0].color, "#64748b");
  assert.equal(h.structuredTip.rows[0].value, 200);
  assert.equal(h.structuredTip.rows[1].id, "s1");
  assert.equal(h.structuredTip.rows[1].color, "oklch(0.65 0.18 240)");
  assert.equal(typeof h.structuredTip.rows[0].isHovered, "boolean");

  // Also check shockwave beacon tooltip HTML escaping and structuredTip
  let swHit = null;
  for (let gy = api.plotRect.y + 120; gy <= api.plotRect.y + api.plotRect.h && !swHit; gy += 3) {
    const probe = api.hitTest(api.plotRect.x + api.plotRect.w * 0.5, gy);
    if (probe && String(probe.id || "").includes(":sw:")) swHit = probe;
  }
  assert.ok(swHit && swHit.tip, "expected shockwave hit in XSS test");
  assert.ok(!String(swHit.tip.html || "").includes("<img src=y"), `unescaped shockwave title: ${swHit.tip.html}`);
  assert.ok(!String(swHit.tip.path || "").includes(".lean"), `generic shockwave tooltip must not hardcode .lean: ${swHit.tip.path}`);
  assert.equal(swHit.tip.path, "99 files touched in a single commit");
  assert.ok(swHit.structuredTip && swHit.structuredTip.shockwave);
  assert.equal(swHit.structuredTip.shockwave.files, 99);

  // Verify explicit unit/event override (e.g. Mathlib4 .lean files / PR)
  const leanCtx = createMockCtx();
  const leanApi = CodeRiver.renderRiver(
    leanCtx,
    { x: 10, y: 10, w: 600, h: 280 },
    {
      series: [{ id: "s0", label: "Theorems", color: "#2563eb", values: [100, 200, 300] }],
      labels: ["2024", "2025", "2026"],
      mode: "stacked",
      pal,
      overlays: {
        shockwaves: [{ idx: 1, month: "2025", files: 420, title: "Module migration", unit: ".lean files", event: "PR" }],
      },
    }
  );
  let leanSwHit = null;
  for (let gy = leanApi.plotRect.y + 120; gy <= leanApi.plotRect.y + leanApi.plotRect.h && !leanSwHit; gy += 3) {
    const probe = leanApi.hitTest(leanApi.plotRect.x + leanApi.plotRect.w * 0.5, gy);
    if (probe && String(probe.id || "").includes(":sw:")) leanSwHit = probe;
  }
  assert.ok(leanSwHit && leanSwHit.tip);
  assert.equal(leanSwHit.tip.path, "420 .lean files touched in a single PR");
});

test("CodeRiver handles ragged series, null entries, NaN/Infinity values, unknown mode, and tiny rects safely", () => {
  // Ragged series with leading null entry, NaN/Infinity, and unknown mode string
  const ragged = [
    null,
    { id: "short", label: "Short", color: "#2563eb", values: [10, NaN] },
    { id: "long", label: "Long", color: "#059669", values: [5, Infinity, -20, 40] },
  ];
  const lay = CodeRiver.computeRiverLayout(ragged, "bogus-mode");
  assert.equal(lay.mode, "silhouette", "unknown mode must normalize to silhouette");
  assert.equal(lay.S, 2);
  assert.equal(lay.N, 4, "N must be max length across valid series");
  assert.equal(lay.totals[0], 15);
  assert.equal(lay.totals[1], 0);
  assert.equal(lay.totals[2], 0);
  assert.equal(lay.totals[3], 40);
  for (let s = 0; s < lay.S; s++) {
    for (let t = 0; t < lay.N; t++) {
      assert.ok(Number.isFinite(lay.y0[s][t]) && Number.isFinite(lay.y1[s][t]));
    }
  }

  // Empty layout also normalizes unknown mode
  assert.equal(CodeRiver.computeRiverLayout([], "invalid").mode, "silhouette");

  // renderRiver on ragged + non-finite overlays + tiny rect produces finite geometry without overflowing rect
  const ctx = createMockCtx();
  const tinyRect = { x: 10, y: 10, w: 30, h: 28 };
  const api = CodeRiver.renderRiver(ctx, tinyRect, {
    series: ragged,
    labels: ["T0", "T1", "T2", "T3"],
    mode: "invalid",
    overlays: {
      prBars: { values: [NaN, Infinity, -5, 12] },
      currents: [{ fromIdx: 0, toIdx: 1, weight: NaN }],
    },
  });
  assert.equal(api.layout.mode, "silhouette");
  assert.ok(api.plotRect.w <= tinyRect.w && api.plotRect.w >= 1, `plotRect.w overflowed tiny rect: ${api.plotRect.w}`);
  assert.ok(api.plotRect.h <= tinyRect.h && api.plotRect.h >= 1, `plotRect.h overflowed tiny rect: ${api.plotRect.h}`);

  // drawMiniRiver rejects non-finite rect and sanitizes NaN/Infinity values cleanly
  const miniCtx = createMockCtx();
  CodeRiver.drawMiniRiver(miniCtx, { x: 0, y: 0, w: 120, h: 40 }, [NaN, 10, Infinity, -3, 25], "#2563eb", false);
  assert.ok(miniCtx.ops.includes("fill"));
  const badMiniCtx = createMockCtx();
  CodeRiver.drawMiniRiver(badMiniCtx, { x: NaN, y: 0, w: 120, h: 40 }, [1, 2, 3], "#2563eb", false);
  assert.equal(badMiniCtx.ops.length, 0);
});

test("M3 and M6 on-canvas pills mutate live state directly and highlightLeanLine avoids sentinel leaks", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const { fileURLToPath } = require("node:url");
  const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");

  // 1. Verify highlightLeanLine handles inline -- comments with quotes and multi-line /-! docstrings (A3)
  const appSrc = fs.readFileSync(path.join(webDir, "mathlib4_app.js"), "utf8");
  const mEsc = appSrc.match(/function escHtml[\s\S]*?\n  \}/);
  const mSeg = appSrc.match(/function highlightLeanCodeSegment[\s\S]*?\n  \}/);
  const mHl = appSrc.match(/function highlightLeanLine[\s\S]*?\n  \}/);
  assert.ok(mEsc && mSeg && mHl, "expected Lean highlighter functions in mathlib4_app.js");
  const hl = new Function(`${mEsc[0]}\n${mSeg[0]}\n${mHl[0]}\nreturn highlightLeanLine;`)();

  const hlState = { blockDepth: 0 };
  const lineWithQuotesInComment = hl('def x := 1 -- "a" and "b"', hlState);
  assert.ok(!lineWithQuotesInComment.includes("\x00T"), `leaked sentinel: ${lineWithQuotesInComment}`);
  assert.ok(lineWithQuotesInComment.includes('<span class="tok-comment">-- &quot;a&quot; and &quot;b&quot;</span>'));

  // Lean 4 double-quote char literal '"' must not toggle string mode (B1), while f' + g' stays primed
  const charLitLine = hl(`def quoteChar : Char := '"' -- comment after char lit`, hlState);
  assert.ok(charLitLine.includes('<span class="tok-string">&#39;&quot;&#39;</span>'), `expected char lit token: ${charLitLine}`);
  assert.ok(charLitLine.includes('<span class="tok-comment">-- comment after char lit</span>'), `char lit broke comment: ${charLitLine}`);
  const primedLine = hl("def f' := g' + α' + β'", hlState);
  assert.ok(!primedLine.includes("tok-string"), `primed identifiers must not parse as char lit: ${primedLine}`);

  const doc1 = hl("/-! Header", hlState);
  const doc2 = hl("  theorem fake 123", hlState);
  const doc3 = hl("-/", hlState);
  assert.equal(hlState.blockDepth, 0);
  assert.ok(doc1.includes("tok-comment"));
  assert.ok(doc2.includes("tok-comment") && !doc2.includes("tok-keyword") && !doc2.includes("tok-number"));
  assert.ok(doc3.includes("tok-comment"));

  // 2. Verify M3 & M6 onClick directly mutate state.m3OptA, state.m3RiverMode, and state.m6OptA (A1)
  const saved = { CodeRiver: globalThis.CodeRiver, MathlibViews: globalThis.MathlibViews };
  try {
    globalThis.CodeRiver = CodeRiver;
    delete globalThis.MathlibViews;
    delete require.cache[require.resolve(path.join(webDir, "mathlib4_views_b.js"))];
    require(path.join(webDir, "mathlib4_views_b.js"));
    const MV = globalThis.MathlibViews;

    const miniData = {
      stats: { files: 2, loc: 100, decls: 10, maxDepth: 2, totalPrs: 5, ents: [4, 2, 2, 1, 0, 0, 0, 1] },
      continents: [{ id: "alg", label: "Algebra", short: "Alg", color: "#b45309", dark: "#f59e0b", tier: 0 }],
      entityMeta: [
        { id: "thm", label: "Theorems", short: "Thm", color: "#b45309", dark: "#f59e0b" },
        { id: "lem", label: "Lemmas", short: "Lem", color: "#059669", dark: "#34d399" },
        { id: "def", label: "Defs", short: "Def", color: "#2563eb", dark: "#60a5fa" },
        { id: "str", label: "Structs", short: "Str", color: "#7c3aed", dark: "#a78bfa" },
        { id: "cls", label: "Classes", short: "Cls", color: "#0891b2", dark: "#22d3ee" },
        { id: "inst", label: "Instances", short: "Inst", color: "#be185d", dark: "#f472b6" },
        { id: "tac", label: "Tactics", short: "Tac", color: "#475569", dark: "#94a3b8" },
        { id: "doc", label: "Docstrings", short: "Doc", color: "#0284c7", dark: "#38bdf8" },
      ],
      areas: [{ i: 0, id: "Algebra", label: "Algebra", cont: 0, files: 2, loc: 100, decls: 10, avgDepth: 1, maxWs: 1, prs: 5, ents: [4, 2, 2, 1, 0, 0, 0, 1] }],
      areaEdges: [],
      packages: [{ i: 0, id: "Algebra.Basic", a: 0, c: 0, files: 2, loc: 100, decls: 10, avgD: 1, maxWs: 1, prs: 5, ents: [4, 2, 2, 1, 0, 0, 0, 1], topFile: 0 }],
      pkgEdges: [],
      files: [[0, "Mathlib/Algebra/Basic.lean", 0, 0, 0, 100, 10, 1, 0, 0, 1, 5, 0, 1, [4, 2, 2, 1, 0, 0, 0, 1], 0, []]],
      topHubs: [{ i: 0, p: "Mathlib/Algebra/Basic.lean", mod: "Mathlib.Algebra.Basic", a: 0, pkg: 0, loc: 100, decls: 10, depth: 0, inD: 1, outD: 0, ws: 1, prs: 5, ents: [4, 2, 2, 1, 0, 0, 0, 1] }],
      depthProfile: { bins: 3, maxDepth: 2, files: [1, 1, 0], entities: Array.from({ length: 8 }, () => [1, 1, 0]), continents: [[1, 1, 0]] },
    };

    const st = { m3OptA: false, m3RiverMode: "silhouette", m3SoloId: null, m3LockArea: null, m6OptA: true, hoverId: null };
    const pal = { isDark: false, surface: "#fff", surfaceRaised: "#f8fafc", border: "#cbd5e1", borderStrong: "#94a3b8", borderSubtle: "#e2e8f0", text: "#111", textMeta: "#333", textMuted: "#666", accent: "#1474b8", fontSans: "sans-serif", fontSerif: "serif", fontMono: "monospace" };

    const m3Api = MV.axiomatic_backbone(createMockCtx(), 1100, 560, miniData, st, pal);
    assert.equal(m3Api.onClick({ kind: "toggle", action: "axis" }), true);
    assert.equal(st.m3OptA, true, "M3 axis toggle must mutate live state.m3OptA");
    assert.equal(m3Api.onClick({ kind: "toggle", action: "mode" }), true);
    assert.equal(st.m3RiverMode, "normalized", "M3 mode toggle must mutate live state.m3RiverMode");
    assert.equal(m3Api.onClick({ kind: "mlabel", areaIdx: 0 }), true);
    assert.equal(st.m3LockArea, 0, "M3 matrix label click must mutate live state.m3LockArea");

    const m6Api = MV.phylo_mandala(createMockCtx(), 1100, 600, miniData, st, pal);
    assert.equal(m6Api.onClick({ kind: "granularity" }), true);
    assert.equal(st.m6OptA, false, "M6 granularity toggle must mutate live state.m6OptA");
  } finally {
    if (saved.CodeRiver === undefined) delete globalThis.CodeRiver;
    else globalThis.CodeRiver = saved.CodeRiver;
    if (saved.MathlibViews === undefined) delete globalThis.MathlibViews;
    else globalThis.MathlibViews = saved.MathlibViews;
  }
});

test("renderRiver suppresses colliding penultimate x-axis tick labels near the right-aligned endpoint", () => {
  const labels = Array.from({ length: 14 }, (_, i) => `#${i * 4 + 1}-${i * 4 + 4} · 20:58`);
  const series = [
    { id: "ts", label: "typescript/", color: "#b45309", values: labels.map((_, i) => 2000 + i * 250) },
    { id: "py", label: "python/", color: "#2563eb", values: labels.map((_, i) => 1200 + i * 180) },
  ];
  const pal = {
    isDark: false, surface: "#ffffff", bg: "#f8fafc", border: "#cbd5e1", borderSubtle: "#e2e8f0",
    text: "#16161a", textMeta: "#3b3b42", textMuted: "#64748b", accent: "#1474b8",
    fontSans: "sans-serif", fontSerif: "serif", fontMono: "monospace",
  };

  for (const w of [420, 640, 920, 1200]) {
    const drawnTicks = [];
    const baseCtx = createMockCtx();
    const ctx = Object.assign({}, baseCtx, {
      measureText(txt) { return { width: String(txt || "").length * 6.5 }; },
      fillText(txt, x, y) {
        const s = String(txt || "");
        if (s.startsWith("#")) {
          const tw = this.measureText(s).width;
          const align = this.textAlign || "left";
          const left = align === "right" ? x - tw : align === "center" ? x - tw * 0.5 : x;
          drawnTicks.push({ label: s, left, right: left + tw, y });
        }
        baseCtx.fillText(txt, x, y);
      },
    });
    CodeRiver.renderRiver(
      ctx,
      { x: 0, y: 0, w, h: 260 },
      { labels, series, mode: "silhouette", unit: "LOC", labelValueMode: "last", pal }
    );
    assert.ok(drawnTicks.length >= 2, `expected at least 2 x-axis ticks at width=${w}`);
    assert.equal(drawnTicks[0].label, labels[0], `first tick must render at width=${w}`);
    assert.equal(drawnTicks[drawnTicks.length - 1].label, labels[labels.length - 1], `final tick must render at width=${w}`);
    for (let i = 1; i < drawnTicks.length; i++) {
      assert.ok(
        drawnTicks[i].left >= drawnTicks[i - 1].right + 8,
        `x-axis tick overlap at width=${w}: "${drawnTicks[i - 1].label}" [${drawnTicks[i - 1].left.toFixed(1)}, ${drawnTicks[i - 1].right.toFixed(1)}] vs "${drawnTicks[i].label}" [${drawnTicks[i].left.toFixed(1)}, ${drawnTicks[i].right.toFixed(1)}]`
      );
    }
  }
});
