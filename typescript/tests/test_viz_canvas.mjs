// Deterministic browserless Node contract tests for VizCanvas (viz_canvas.js).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const VizCanvas = require("../src/viz_canvas.js");
const CodeRiver = require("../src/code_river.js");

function hueDiff(h1, h2) {
  const d = Math.abs(h1 - h2) % 360;
  return d > 180 ? 360 - d : d;
}

function createTrackingCtx(opts = {}) {
  const ops = [];
  let saveDepth = 0;
  let maxSaveDepth = 0;
  let lastTransform = null;
  const charWidth = opts.charWidth || 6.5;

  const checkFinite = (name, vals) => {
    for (const v of vals) {
      if (typeof v === "number" && !Number.isFinite(v)) {
        throw new Error(`Non-finite canvas coordinate in ${name}: ${v}`);
      }
    }
  };

  const ctx = {
    ops,
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    globalAlpha: 1,
    textAlign: "left",
    textBaseline: "alphabetic",
    getSaveDepth: () => saveDepth,
    getMaxSaveDepth: () => maxSaveDepth,
    getLastTransform: () => lastTransform,
    save() {
      saveDepth++;
      if (saveDepth > maxSaveDepth) maxSaveDepth = saveDepth;
      ops.push({ op: "save" });
    },
    restore() {
      saveDepth--;
      if (saveDepth < 0) throw new Error("Unbalanced ctx.restore() without matching ctx.save()");
      ops.push({ op: "restore" });
    },
    setTransform(...args) {
      checkFinite("setTransform", args);
      lastTransform = args;
      ops.push({ op: "setTransform", args });
    },
    scale(...args) {
      checkFinite("scale", args);
      ops.push({ op: "scale", args });
    },
    setLineDash(arr) {
      checkFinite("setLineDash", arr);
      ops.push({ op: "setLineDash", arr: [...arr] });
    },
    beginPath() {
      ops.push({ op: "beginPath" });
    },
    closePath() {
      ops.push({ op: "closePath" });
    },
    rect(x, y, w, h) {
      checkFinite("rect", [x, y, w, h]);
      ops.push({ op: "rect", x, y, w, h });
    },
    moveTo(x, y) {
      checkFinite("moveTo", [x, y]);
      ops.push({ op: "moveTo", x, y });
    },
    lineTo(x, y) {
      checkFinite("lineTo", [x, y]);
      ops.push({ op: "lineTo", x, y });
    },
    quadraticCurveTo(cpx, cpy, x, y) {
      checkFinite("quadraticCurveTo", [cpx, cpy, x, y]);
      ops.push({ op: "quadraticCurveTo", cpx, cpy, x, y });
    },
    bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y) {
      checkFinite("bezierCurveTo", [cp1x, cp1y, cp2x, cp2y, x, y]);
      ops.push({ op: "bezierCurveTo", cp1x, cp1y, cp2x, cp2y, x, y });
    },
    fill() {
      ops.push({ op: "fill", fillStyle: ctx.fillStyle, alpha: ctx.globalAlpha });
    },
    stroke() {
      ops.push({ op: "stroke", strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth, alpha: ctx.globalAlpha });
    },
    fillRect(x, y, w, h) {
      checkFinite("fillRect", [x, y, w, h]);
      ops.push({ op: "fillRect", x, y, w, h, fillStyle: ctx.fillStyle, alpha: ctx.globalAlpha });
    },
    strokeRect(x, y, w, h) {
      checkFinite("strokeRect", [x, y, w, h]);
      ops.push({ op: "strokeRect", x, y, w, h, strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth });
    },
    fillText(text, x, y) {
      checkFinite("fillText", [x, y]);
      ops.push({ op: "fillText", text, x, y, fillStyle: ctx.fillStyle });
    },
    strokeText(text, x, y) {
      checkFinite("strokeText", [x, y]);
      ops.push({ op: "strokeText", text, x, y, strokeStyle: ctx.strokeStyle });
    },
    measureText(s) {
      const str = String(s || "");
      let w = 0;
      for (let i = 0; i < str.length; i++) {
        w += str[i] === "W" || str[i] === "M" ? charWidth * 1.4 : str[i] === "i" ? charWidth * 0.5 : charWidth;
      }
      return { width: w };
    },
  };
  return ctx;
}

test("VizCanvas exports clean standalone API without polluting globalThis", () => {
  assert.equal(globalThis.VizCanvas, undefined, "Node require must not pollute globalThis");
  const expectedFns = [
    "parseHex",
    "srgbToLinear",
    "linearToSrgb",
    "srgbToOklch",
    "hexToOklch",
    "oklchToHex",
    "hexWithAlpha",
    "hoverColor",
    "relativeLuminance",
    "contrastRatio",
    "pickReadableInk",
    "escHtml",
    "safeCssColor",
    "renderTooltipSpec",
    "setupHiDpiCanvas",
    "drawGracefulArc",
    "drawPill",
    "drawCrispRect",
    "truncateLabel",
  ];
  for (const fn of expectedFns) {
    assert.equal(typeof VizCanvas[fn], "function", `missing export: ${fn}`);
  }
});

test("parseHex supports #rgb, #rgba, #rrggbb, #rrggbbaa and rejects invalid inputs", () => {
  assert.deepEqual(VizCanvas.parseHex("#abc"), { r: 170, g: 187, b: 204, a: 1 });
  assert.deepEqual(VizCanvas.parseHex(" #f08f "), { r: 255, g: 0, b: 136, a: 1 });
  const rgba4 = VizCanvas.parseHex("#0f80");
  assert.ok(rgba4 && rgba4.r === 0 && rgba4.g === 255 && rgba4.b === 136 && rgba4.a === 0);

  assert.deepEqual(VizCanvas.parseHex("#2563eb"), { r: 37, g: 99, b: 235, a: 1 });
  const rgba8 = VizCanvas.parseHex("#2563EB80");
  assert.ok(rgba8);
  assert.equal(rgba8.r, 37);
  assert.equal(rgba8.g, 99);
  assert.equal(rgba8.b, 235);
  assert.ok(Math.abs(rgba8.a - 128 / 255) < 1e-6);

  for (const bad of ["", "2563eb", "#12", "#12345", "#1234567", "#123456789", "#gggggg", "#2563eb;red", null, undefined, 42]) {
    assert.equal(VizCanvas.parseHex(bad), null, `expected null for invalid hex: ${String(bad)}`);
  }
});

test("OKLCH srgbToOklch <-> oklchToHex round-trips within <= 2/255 per RGB channel", () => {
  const samples = [
    "#2563eb",
    "#c25d27",
    "#059669",
    "#7c3aed",
    "#ffffff",
    "#000000",
    "#404040",
    "#808080",
    "#c0c0c0",
    "#ff0000",
    "#00ff00",
    "#0000ff",
    "#fecf00",
  ];

  for (const hex of samples) {
    const src = VizCanvas.parseHex(hex);
    assert.ok(src);
    const lch = VizCanvas.srgbToOklch(src.r, src.g, src.b);
    assert.ok(Number.isFinite(lch.L) && lch.L >= 0 && lch.L <= 1, `${hex}: L out of range: ${lch.L}`);
    assert.ok(Number.isFinite(lch.C) && lch.C >= 0, `${hex}: C negative: ${lch.C}`);
    assert.ok(Number.isFinite(lch.h) && lch.h >= 0 && lch.h < 360, `${hex}: h out of [0,360): ${lch.h}`);

    const backHex = VizCanvas.oklchToHex(lch.L, lch.C, lch.h);
    const dst = VizCanvas.parseHex(backHex);
    assert.ok(dst, `oklchToHex returned invalid hex ${backHex} for ${hex}`);
    for (const ch of ["r", "g", "b"]) {
      const diff = Math.abs(src[ch] - dst[ch]);
      assert.ok(
        diff <= 2,
        `${hex} -> ${backHex} drifted on ${ch}: ${src[ch]} vs ${dst[ch]} (${diff}/255 > 2/255)`
      );
    }
  }

  // Pure grays must remain strictly achromatic (C === 0)
  for (const gray of ["#000000", "#404040", "#808080", "#c0c0c0", "#ffffff"]) {
    const lch = VizCanvas.hexToOklch(gray);
    assert.equal(lch.C, 0, `${gray} must have C === 0, got ${lch.C}`);
  }
});

test("oklchToHex chroma-bisects out-of-gamut colors while preserving hue and lightness, and supports alpha", () => {
  // Request impossible chroma C=0.50 at L=0.62 across diverse hues
  for (const targetH of [25, 51, 95, 148, 197, 246, 263, 305]) {
    const hex = VizCanvas.oklchToHex(0.62, 0.5, targetH);
    const parsed = VizCanvas.parseHex(hex);
    assert.ok(parsed, `expected valid hex for hue ${targetH}, got ${hex}`);
    const actual = VizCanvas.srgbToOklch(parsed.r, parsed.g, parsed.b);
    assert.ok(Math.abs(actual.L - 0.62) < 0.02, `hue ${targetH}: L drifted from 0.62 to ${actual.L}`);
    assert.ok(hueDiff(actual.h, targetH) < 2.5, `hue ${targetH}: hue drifted to ${actual.h}`);
    assert.ok(actual.C > 0.05, `hue ${targetH}: chroma collapsed to ${actual.C}`);
  }

  // Alpha support & boundary clamping
  assert.equal(VizCanvas.oklchToHex(0, 0.2, 120), "#000000");
  assert.equal(VizCanvas.oklchToHex(1, 0.2, 120), "#ffffff");
  const semi = VizCanvas.oklchToHex(0.6, 0.14, 240, 0.5);
  assert.match(semi, /^#[0-9a-f]{8}$/);
  assert.equal(semi.slice(7), "80");
  const opaque = VizCanvas.oklchToHex(0.6, 0.14, 240, 1);
  assert.match(opaque, /^#[0-9a-f]{6}$/);
});

test("hoverColor preserves hue (< 3 deg drift) and shifts lightness in right direction across all major file-type colors", () => {
  // Authoritative Metabrowser OKLCH file-type colors from metabrowser_palette.py & atlas_views_a.js
  const fileTypeColors = [
    { name: "rust", light: "#db7837", dark: "#fda774" },
    { name: "python", light: "#0285d5", dark: "#5caef3" },
    { name: "lean", light: "#467ced", dark: "#7da8ff" },
    { name: "markdown", light: "#0070b6", dark: "#2c98eb" },
    { name: "runbook", light: "#46b970", dark: "#6bc670" },
    { name: "toml", light: "#cc5121", dark: "#ed845f" },
    { name: "yaml", light: "#e13935", dark: "#ff796e" },
    { name: "json", light: "#00999c", dark: "#00c6ca" },
    { name: "typescript", light: "#cda600", dark: "#fecf00" },
    { name: "css", light: "#9055ce", dark: "#b386ec" },
  ];

  for (const ft of fileTypeColors) {
    // Light theme: must darken L and keep hue invariant (< 3 deg)
    const baseL = VizCanvas.hexToOklch(ft.light);
    const hovLightHex = VizCanvas.hoverColor(ft.light, false);
    const hovL = VizCanvas.hexToOklch(hovLightHex);
    assert.ok(hovL, `${ft.name} light hover invalid: ${hovLightHex}`);
    const dLight = baseL.L - hovL.L;
    const driftL = hueDiff(baseL.h, hovL.h);
    assert.ok(
      dLight >= 0.08,
      `${ft.name} light hover must darken L (base=${baseL.L.toFixed(3)}, hov=${hovL.L.toFixed(3)}, delta=${dLight.toFixed(3)})`
    );
    assert.ok(
      driftL < 3,
      `${ft.name} light hover drifted hue by ${driftL.toFixed(2)} deg (${baseL.h.toFixed(1)} -> ${hovL.h.toFixed(1)})`
    );

    // Dark theme: must lift L and keep hue invariant (< 3 deg)
    const baseD = VizCanvas.hexToOklch(ft.dark);
    const hovDarkHex = VizCanvas.hoverColor(ft.dark, true);
    const hovD = VizCanvas.hexToOklch(hovDarkHex);
    assert.ok(hovD, `${ft.name} dark hover invalid: ${hovDarkHex}`);
    const dDark = hovD.L - baseD.L;
    const driftD = hueDiff(baseD.h, hovD.h);
    assert.ok(
      dDark >= 0.04,
      `${ft.name} dark hover must lift L (base=${baseD.L.toFixed(3)}, hov=${hovD.L.toFixed(3)}, delta=${dDark.toFixed(3)})`
    );
    assert.ok(
      driftD < 3,
      `${ft.name} dark hover drifted hue by ${driftD.toFixed(2)} deg (${baseD.h.toFixed(1)} -> ${hovD.h.toFixed(1)})`
    );
  }

  // Adaptive extremes (near-black in light mode, near-white in dark mode) & alpha preservation
  const hovBlack = VizCanvas.hoverColor("#000000", false);
  assert.ok(VizCanvas.hexToOklch(hovBlack).L > 0.1, "near-black light hover must adapt upward visibly");
  const hovWhite = VizCanvas.hoverColor("#ffffff", true);
  assert.ok(VizCanvas.hexToOklch(hovWhite).L < 0.9, "near-white dark hover must adapt downward visibly");
  const hovAlpha = VizCanvas.hoverColor("#db783780", false);
  assert.equal(hovAlpha.length, 9, "hoverColor must preserve alpha channel");
  assert.equal(hovAlpha.slice(7), "80");
  assert.ok(VizCanvas.parseHex(VizCanvas.hoverColor("not-a-color", false)), "invalid hex must fall back to valid hex");
});

test("WCAG 2.1 relativeLuminance, contrastRatio, and pickReadableInk match exact specification", () => {
  assert.equal(VizCanvas.relativeLuminance("#000000"), 0);
  assert.equal(VizCanvas.relativeLuminance("#ffffff"), 1);
  assert.ok(Math.abs(VizCanvas.relativeLuminance("#ff0000") - 0.2126) < 1e-6);
  assert.ok(Math.abs(VizCanvas.relativeLuminance("#00ff00") - 0.7152) < 1e-6);
  assert.ok(Math.abs(VizCanvas.relativeLuminance("#0000ff") - 0.0722) < 1e-6);
  assert.equal(VizCanvas.relativeLuminance("bad"), 0);

  assert.equal(VizCanvas.contrastRatio("#000000", "#ffffff"), 21);
  assert.equal(VizCanvas.contrastRatio("#ffffff", "#000000"), 21);
  assert.equal(VizCanvas.contrastRatio("#2563eb", "#2563eb"), 1);
  assert.equal(VizCanvas.contrastRatio("invalid", "#ffffff"), 1);

  const crBlueWhite = VizCanvas.contrastRatio("#2563eb", "#ffffff");
  const crBlueBlack = VizCanvas.contrastRatio("#2563eb", "#000000");
  assert.ok(crBlueWhite > 5 && crBlueWhite < 5.5, `unexpected #2563eb/#fff ratio: ${crBlueWhite}`);
  assert.ok(crBlueWhite > crBlueBlack, "#2563eb should have higher contrast with white than black");

  // pickReadableInk chooses higher-contrast ink automatically
  assert.equal(VizCanvas.pickReadableInk("#0f172a"), "#ffffff");
  assert.equal(VizCanvas.pickReadableInk("#2563eb"), "#ffffff");
  assert.equal(VizCanvas.pickReadableInk("#fecf00"), "#0f172a");
  assert.equal(VizCanvas.pickReadableInk("#ffffff"), "#0f172a");
  assert.equal(VizCanvas.pickReadableInk("#111827", "#111111", "#f8fafc"), "#f8fafc");
  assert.equal(VizCanvas.pickReadableInk("#f1f5f9", "#111111", "#f8fafc"), "#111111");
  assert.equal(VizCanvas.pickReadableInk("not-hex", "#111111", "#ffffff"), "#111111");
});

test("escHtml and safeCssColor accept valid CSS colors and reject every XSS/CSS injection vector", () => {
  assert.equal(
    VizCanvas.escHtml(`<a href="x" title='y'>a & b</a>`),
    "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;a &amp; b&lt;/a&gt;"
  );
  assert.equal(VizCanvas.escHtml(null), "");
  assert.equal(VizCanvas.escHtml(undefined), "");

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
    assert.equal(VizCanvas.safeCssColor(good, "#000000"), good, `valid color rejected: ${good}`);
  }

  for (const bad of [
    "#2563eb; background: url(https://evil.example)",
    "red; position:fixed",
    "url(javascript:alert(1))",
    "expression(alert(1))",
    "rgb(1,2,3); onclick=alert(1)",
    "#123456\nbackground:red",
    "#123456\r\ncolor:red",
    'rgb(1,2,3)" onmouseover="alert(1)',
    "rgb(1,2,3){body{display:none}}",
    "var(--evil);color:red",
    "#12345",
    "",
    null,
    undefined,
  ]) {
    assert.equal(VizCanvas.safeCssColor(bad, "#64748b"), "#64748b", `hostile color accepted: ${String(bad)}`);
  }

  // Hostile fallback itself is rejected in favor of built-in safe fallback
  assert.equal(
    VizCanvas.safeCssColor("bad", "red; background:url(evil)"),
    "#64748b",
    "hostile fallback must not pass through safeCssColor"
  );
});

test("renderTooltipSpec emits semantic .ht-* HTML and handles empty/missing optional fields gracefully", () => {
  const full = VizCanvas.renderTooltipSpec({
    title: "scan.rs",
    path: "crates/fdu-core/src/scan.rs · Core Engine",
    subtitle: "Parallel filesystem walker with gitignore control",
    badges: [
      { label: "Rust", color: "#db7837" },
      { label: "SCC Cycle", tone: "danger" },
      { label: "Verified", tone: "ok" },
    ],
    kpis: [
      { label: "Lines", value: "1.4k" },
      { label: "Syms", value: 42 },
      { label: "Direct", value: "↓8 ↑3", tone: "accent" },
      { label: "Blast", value: "19f", tone: "warn" },
    ],
    rows: [
      { label: "Functions", value: 28, detail: "66.7%", color: "#db7837", active: true },
      { label: "Structs", value: 14, detail: "33.3%", color: "oklch(0.65 0.18 240)" },
    ],
    note: "Last modified 2 days ago",
  });

  assert.equal(full.title, "scan.rs");
  assert.equal(full.path, "crates/fdu-core/src/scan.rs · Core Engine");
  assert.ok(full.html.includes('class="ht-fam-row"'));
  assert.ok(full.html.includes('class="ht-status-chip"'));
  assert.ok(full.html.includes('class="ht-status-chip is-danger"'));
  assert.ok(full.html.includes('class="ht-kpis"'));
  assert.ok(full.html.includes('class="ht-kpi"'));
  assert.ok(full.html.includes("<strong>1.4k</strong><span>Lines</span>"));
  assert.ok(full.html.includes("<strong>42</strong><span>Syms</span>"));
  assert.ok(full.html.includes('class="ht-secondary"'));
  assert.ok(full.html.includes("color:#db7837"));
  assert.ok(full.html.includes("color:oklch(0.65 0.18 240)"));
  assert.ok(full.html.includes("font-weight:800;text-decoration:underline"));
  assert.ok(full.html.includes("Last modified 2 days ago"));
  assert.ok(full.cardHtml.includes('<div class="ht-title">scan.rs</div>'));
  assert.ok(full.cardHtml.includes('<div class="ht-path">crates/fdu-core/src/scan.rs · Core Engine</div>'));

  // Minimal / missing / null specs never throw
  const minimal = VizCanvas.renderTooltipSpec({ title: "Leaf" });
  assert.equal(minimal.title, "Leaf");
  assert.equal(minimal.path, "");
  assert.equal(minimal.html, "");
  assert.ok(!minimal.cardHtml.includes("ht-path"), "empty path should omit empty .ht-path div in cardHtml");

  const empty = VizCanvas.renderTooltipSpec(null);
  assert.deepEqual(empty, { title: "", path: "", html: "", titleHtml: "", pathHtml: "", cardHtml: "" });

  // Fewer than 4 KPIs adjusts grid columns cleanly; NaN numeric value becomes em-dash
  const twoKpi = VizCanvas.renderTooltipSpec({
    title: "Pair",
    kpis: [
      { label: "A", value: 10 },
      { label: "B", value: NaN },
    ],
  });
  assert.ok(twoKpi.html.includes("repeat(2,minmax(0,1fr))"));
  assert.ok(twoKpi.html.includes("<strong>—</strong>"));
  assert.ok(!twoKpi.html.includes("NaN"));
});

test("renderTooltipSpec escapes hostile HTML in every field and blocks CSS/class injection", () => {
  const out = VizCanvas.renderTooltipSpec({
    title: '<script>alert("t")</script>',
    path: '<img src=x onerror=alert("p")>',
    subtitle: '<svg onload=alert("sub")>',
    badges: [
      {
        label: '<b onclick="evil()">Badge</b>',
        tone: 'danger" onmouseover="alert(1)',
        color: "#db7837; background:url(https://evil.example)",
      },
    ],
    kpis: [
      {
        label: '<iframe src="evil">',
        value: '<img src=1 onerror=2>',
        tone: 'ok" onclick="evil()',
      },
    ],
    rows: [
      {
        label: '<script>row()</script>',
        value: '<b>100</b>',
        detail: '<svg/onload=alert(3)>',
        color: 'url(javascript:alert(1))',
        active: true,
      },
    ],
    note: '<a href="javascript:alert(4)">click</a>',
  });

  // Plain-text fields keep raw strings for safe .textContent assignment
  assert.equal(out.title, '<script>alert("t")</script>');
  assert.equal(out.path, '<img src=x onerror=alert("p")>');

  // Every rendered HTML output strictly escapes all hostile tags and blocks CSS injection
  for (const fragment of [out.titleHtml, out.pathHtml, out.html, out.cardHtml]) {
    assert.ok(!fragment.includes("<script>"), `unescaped <script> in: ${fragment}`);
    assert.ok(!fragment.includes("<img "), `unescaped <img> in: ${fragment}`);
    assert.ok(!fragment.includes("<svg"), `unescaped <svg> in: ${fragment}`);
    assert.ok(!fragment.includes("<iframe"), `unescaped <iframe> in: ${fragment}`);
    assert.ok(!fragment.includes("<a href="), `unescaped <a> in: ${fragment}`);
    assert.ok(!fragment.includes("background:url"), `CSS injection leaked into: ${fragment}`);
    assert.ok(!fragment.includes("url(javascript:"), `javascript URL leaked into: ${fragment}`);
    assert.ok(!fragment.includes('onmouseover="alert'), `tone class injection leaked into: ${fragment}`);
    assert.ok(!fragment.includes('onclick="evil'), `onclick attribute leaked into: ${fragment}`);
  }

  assert.ok(out.titleHtml.includes("&lt;script&gt;"));
  assert.ok(out.pathHtml.includes("&lt;img src=x onerror=alert(&quot;p&quot;)&gt;"));
  assert.ok(out.html.includes("color:#64748b"), "hostile badge/row color must fall back to #64748b");
});

test("setupHiDpiCanvas clamps DPR to [1, 3], resets transform, and handles invalid inputs safely", () => {
  const ctx = createTrackingCtx();
  const canvas = {
    width: 0,
    height: 0,
    getContext(kind) {
      return kind === "2d" ? ctx : null;
    },
  };

  // DPR > 3 clamps to 3
  const r1 = VizCanvas.setupHiDpiCanvas(canvas, 400, 250, 5);
  assert.ok(r1);
  assert.equal(r1.dpr, 3);
  assert.equal(r1.w, 400);
  assert.equal(r1.h, 250);
  assert.equal(canvas.width, 1200);
  assert.equal(canvas.height, 750);
  assert.deepEqual(ctx.getLastTransform(), [3, 0, 0, 3, 0, 0]);

  // DPR < 1 clamps to 1
  const r2 = VizCanvas.setupHiDpiCanvas(canvas, 300, 150, 0.5);
  assert.ok(r2);
  assert.equal(r2.dpr, 1);
  assert.equal(canvas.width, 300);
  assert.equal(canvas.height, 150);
  assert.deepEqual(ctx.getLastTransform(), [1, 0, 0, 1, 0, 0]);

  // Non-finite, zero, negative dimensions, or null canvas/context return null without throwing
  assert.equal(VizCanvas.setupHiDpiCanvas(null, 100, 100, 2), null);
  assert.equal(VizCanvas.setupHiDpiCanvas(canvas, 0, 100, 2), null);
  assert.equal(VizCanvas.setupHiDpiCanvas(canvas, 100, -5, 2), null);
  assert.equal(VizCanvas.setupHiDpiCanvas(canvas, NaN, 100, 2), null);
  assert.equal(VizCanvas.setupHiDpiCanvas(canvas, 100, Infinity, 2), null);
  assert.equal(VizCanvas.setupHiDpiCanvas({ width: 0, height: 0, getContext: () => null }, 100, 100, 2), null);
});

test("drawGracefulArc emits finite Bezier arcs with optional arrowheads, balanced save/restore, and NaN guards", () => {
  const ctx = createTrackingCtx();
  const res = VizCanvas.drawGracefulArc(ctx, 20, 100, 220, 100, {
    curvature: 0.25,
    alpha: 0.4,
    strokeStyle: "#2563eb",
    lineWidth: 1.5,
    dash: [4, 2],
    arrow: true,
  });
  assert.ok(res && Number.isFinite(res.cpx) && Number.isFinite(res.cpy));
  assert.equal(ctx.getSaveDepth(), 0, "save/restore must be balanced");
  assert.ok(ctx.ops.some((o) => o.op === "quadraticCurveTo"));
  assert.ok(ctx.ops.some((o) => o.op === "stroke" && o.strokeStyle === "#2563eb"));
  assert.ok(ctx.ops.some((o) => o.op === "fill"), "filled arrowhead should emit fill op");

  // Open chevron arrowhead (arrow: { fill: false, size: 8 })
  const ctx2 = createTrackingCtx();
  assert.ok(VizCanvas.drawGracefulArc(ctx2, 0, 0, 100, 50, { arrow: { fill: false, size: 8 }, maxOffset: 20 }));
  assert.equal(ctx2.getSaveDepth(), 0);
  assert.equal(ctx2.ops.filter((o) => o.op === "stroke").length, 2);

  // Guard NaN, Infinity, null ctx, and coincident endpoints
  const badCtx = createTrackingCtx();
  assert.equal(VizCanvas.drawGracefulArc(null, 0, 0, 10, 10), false);
  assert.equal(VizCanvas.drawGracefulArc(badCtx, NaN, 0, 10, 10), false);
  assert.equal(VizCanvas.drawGracefulArc(badCtx, 0, 0, Infinity, 10), false);
  assert.equal(VizCanvas.drawGracefulArc(badCtx, 10, 10, 10, 10), false);
  assert.equal(badCtx.ops.length, 0);
  assert.equal(badCtx.getSaveDepth(), 0);
});

test("drawPill renders rounded badge with label, active state, readable ink, balanced save/restore, and guards", () => {
  const ctx = createTrackingCtx();
  const ok = VizCanvas.drawPill(ctx, 10, 20, 120, 24, {
    label: "Rust Core Engine",
    fillStyle: "#0f172a",
    active: true,
  });
  assert.equal(ok, true);
  assert.equal(ctx.getSaveDepth(), 0);
  assert.ok(ctx.ops.some((o) => o.op === "quadraticCurveTo"));
  assert.ok(ctx.ops.some((o) => o.op === "fill"));
  assert.ok(ctx.ops.some((o) => o.op === "stroke" && o.lineWidth === 1.5));
  const txtOp = ctx.ops.find((o) => o.op === "fillText");
  assert.ok(txtOp, "expected label fillText");
  assert.equal(txtOp.fillStyle, "#ffffff", "dark pill fill must auto-select light readable ink");

  // Guard invalid rects without throwing or leaving save stack dirty
  const badCtx = createTrackingCtx();
  assert.equal(VizCanvas.drawPill(null, 0, 0, 50, 20), false);
  assert.equal(VizCanvas.drawPill(badCtx, 0, 0, 0, 20), false);
  assert.equal(VizCanvas.drawPill(badCtx, 0, 0, 50, -4), false);
  assert.equal(VizCanvas.drawPill(badCtx, NaN, 0, 50, 20), false);
  assert.equal(VizCanvas.drawPill(badCtx, 0, Infinity, 50, 20), false);
  assert.equal(badCtx.ops.length, 0);
  assert.equal(badCtx.getSaveDepth(), 0);
});

test("drawCrispRect aligns architectural 0.5px strokes, balances save/restore, and guards degenerate rects", () => {
  const ctx = createTrackingCtx();
  const box = VizCanvas.drawCrispRect(ctx, 10.3, 20.7, 100.4, 50.2, {
    fillStyle: "#ffffff",
    strokeStyle: "#cbd5e1",
    lineWidth: 1,
  });
  assert.deepEqual(box, { x: 10, y: 21, w: 101, h: 50 });
  assert.equal(ctx.getSaveDepth(), 0);
  const fillOp = ctx.ops.find((o) => o.op === "fillRect");
  const strokeOp = ctx.ops.find((o) => o.op === "strokeRect");
  assert.ok(fillOp && fillOp.x === 10 && fillOp.y === 21);
  assert.ok(strokeOp && strokeOp.x === 10.5 && strokeOp.y === 21.5, "1px stroke must snap to +0.5px");

  // Even 2px stroke aligns on integer pixel boundaries (no +0.5 offset)
  const ctx2 = createTrackingCtx();
  VizCanvas.drawCrispRect(ctx2, 10, 20, 80, 40, { strokeStyle: "#0969da", lineWidth: 2 });
  const stroke2 = ctx2.ops.find((o) => o.op === "strokeRect");
  assert.ok(stroke2 && stroke2.x === 10 && stroke2.y === 20);
  assert.equal(ctx2.getSaveDepth(), 0);

  // Degenerate / non-finite rects return false cleanly
  const badCtx = createTrackingCtx();
  assert.equal(VizCanvas.drawCrispRect(null, 0, 0, 10, 10), false);
  assert.equal(VizCanvas.drawCrispRect(badCtx, 0, 0, 0, 10), false);
  assert.equal(VizCanvas.drawCrispRect(badCtx, 0, 0, 10, -1), false);
  assert.equal(VizCanvas.drawCrispRect(badCtx, NaN, 0, 10, 10), false);
  assert.equal(VizCanvas.drawCrispRect(badCtx, 0, 0, Infinity, 10), false);
  assert.equal(badCtx.ops.length, 0);
  assert.equal(badCtx.getSaveDepth(), 0);
});

test("truncateLabel enforces strict width bound with O(1) fast path and handles edge cases", () => {
  const ctx = createTrackingCtx({ charWidth: 6.5 });

  // Fast path: fits without ellipsis
  assert.equal(VizCanvas.truncateLabel(ctx, "scan.rs", 200), "scan.rs");

  // Long strings with mixed wide/narrow characters must always fit strictly <= maxWidth
  const longStr = "WWW_crates/fdu-core/src/engine/progressive_scanner_iii.rs";
  for (const maxW of [20, 35, 60, 110, 180]) {
    const out = VizCanvas.truncateLabel(ctx, longStr, maxW);
    assert.ok(
      out === "" || ctx.measureText(out).width <= maxW + 1e-9,
      `truncated label "${out}" exceeded maxWidth ${maxW} (width=${ctx.measureText(out).width})`
    );
    if (maxW >= 35) assert.ok(out.endsWith("…"), `expected ellipsis for maxW=${maxW}, got "${out}"`);
  }

  // Edge cases: empty, null, non-finite, tiny maxWidth, null ctx
  assert.equal(VizCanvas.truncateLabel(ctx, "", 100), "");
  assert.equal(VizCanvas.truncateLabel(ctx, null, 100), "");
  assert.equal(VizCanvas.truncateLabel(ctx, "hello", 0), "");
  assert.equal(VizCanvas.truncateLabel(ctx, "hello", -10), "");
  assert.equal(VizCanvas.truncateLabel(ctx, "hello", NaN), "");
  assert.equal(VizCanvas.truncateLabel(ctx, "WWWW", 5), "");
  assert.equal(VizCanvas.truncateLabel(null, "short", 100), "short");
  assert.ok(VizCanvas.truncateLabel(null, "very-long-label-without-ctx", 40).endsWith("…"));
});

test("CodeRiver integrates VizCanvas OKLCH hover & TooltipSpec cleanly without polluting globalThis", () => {
  assert.equal(globalThis.VizCanvas, undefined);
  assert.equal(globalThis.CodeRiver, undefined);

  const ctx = createTrackingCtx();
  const api = CodeRiver.renderRiver(
    ctx,
    { x: 10, y: 10, w: 600, h: 260 },
    {
      series: [
        { id: "rust", label: "Rust <Core>", color: "#db7837", dark: "#fda774", values: [20, 50, 90] },
        { id: "lean", label: "Lean", color: "#467ced", dark: "#7da8ff", values: [15, 35, 70] },
      ],
      labels: ["2024", "2025", "2026"],
      mode: "silhouette",
      hoverSeries: 0,
      pal: { isDark: false },
    }
  );

  // Hovered Rust stream fill must use OKLCH hoverColor(#db7837, false), preserving copper hue
  const expectedHoverRgba = VizCanvas.hexWithAlpha(VizCanvas.hoverColor("#db7837", false), 0.94);
  assert.ok(
    ctx.ops.some((o) => o.op === "fill" && o.fillStyle === expectedHoverRgba),
    `expected hovered Rust stream to fill with OKLCH hover color ${expectedHoverRgba}`
  );

  // Hit-test tooltip uses structured TooltipSpec escaping
  const hit = api.hitTest(300, 140);
  assert.ok(hit && hit.tip);
  assert.equal(hit.tip.title.includes("2025"), true);
  assert.ok(hit.tip.html.includes("Rust &lt;Core&gt;"));
  assert.ok(!hit.tip.html.includes("Rust <Core>"));
});

test("CodeRiver works standalone in a browser sandbox when VizCanvas is not loaded", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const vm = require("node:vm");
  const { fileURLToPath } = require("node:url");

  const srcPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/code_river.js");
  const code = fs.readFileSync(srcPath, "utf8");
  const win = {};
  const sandbox = { window: win, globalThis: win };
  vm.runInNewContext(code, sandbox);

  assert.ok(win.CodeRiver, "expected window.CodeRiver in browser sandbox");
  assert.equal(win.VizCanvas, undefined);
  assert.equal(win.CodeRiver.safeCssColor("#2563eb", "#000000"), "#2563eb");
  assert.equal(win.CodeRiver.safeCssColor("url(javascript:alert(1))", "#64748b"), "#64748b");

  const ctx = createTrackingCtx();
  const api = win.CodeRiver.renderRiver(
    ctx,
    { x: 10, y: 10, w: 500, h: 240 },
    {
      series: [{ id: "s0", label: "<script>x</script>", color: "#db7837", values: [10, 40, 80] }],
      labels: ["T0", "T1", "T2"],
      mode: "stacked",
      pal: { isDark: false },
    }
  );
  const hit = api.hitTest(250, 120);
  assert.ok(hit && hit.tip);
  assert.ok(!hit.tip.html.includes("<script>"));
  assert.ok(hit.tip.html.includes("&lt;script&gt;x&lt;/script&gt;"));

  // Browser sandbox with BOTH viz_canvas.js and code_river.js loaded via window.*
  const vcPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/viz_canvas.js");
  const vcCode = fs.readFileSync(vcPath, "utf8");
  const winBoth = {};
  const sbBoth = { window: winBoth, globalThis: winBoth };
  vm.runInNewContext(vcCode, sbBoth);
  vm.runInNewContext(code, sbBoth);
  assert.ok(winBoth.VizCanvas && typeof winBoth.VizCanvas.hoverColor === "function", "expected window.VizCanvas");
  assert.ok(winBoth.CodeRiver && typeof winBoth.CodeRiver.renderRiver === "function", "expected window.CodeRiver");
  const ctxBoth = createTrackingCtx();
  const apiBoth = winBoth.CodeRiver.renderRiver(
    ctxBoth,
    { x: 10, y: 10, w: 500, h: 240 },
    {
      series: [{ id: "s0", label: "<b>Rust</b>", color: "#db7837", values: [10, 40, 80] }],
      labels: ["T0", "T1", "T2"],
      mode: "stacked",
      hoverSeries: 0,
      pal: { isDark: false },
    }
  );
  const hitBoth = apiBoth.hitTest(250, 120);
  assert.ok(hitBoth && hitBoth.tip.html.includes('class="ht-secondary"'), "browser CodeRiver should use window.VizCanvas.renderTooltipSpec");
  assert.ok(!hitBoth.tip.html.includes("<b>Rust</b>"));
});
