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

  // Huge chroma values must stay maximally saturated (never collapse to neutral gray)
  const satRef = VizCanvas.oklchToHex(0.6, 0.5, 51);
  for (const hugeC of [1e6, 1e8, 1e9, 1e200]) {
    const out = VizCanvas.oklchToHex(0.6, hugeC, 51);
    assert.equal(out, satRef, `oklchToHex(0.6, ${hugeC}, 51) drifted from max-gamut ${satRef}: got ${out}`);
    const actual = VizCanvas.hexToOklch(out);
    assert.ok(actual.C > 0.14, `oklchToHex(0.6, ${hugeC}, 51) collapsed chroma to ${actual.C}`);
    assert.ok(hueDiff(actual.h, 51) < 2, `oklchToHex(0.6, ${hugeC}, 51) drifted hue to ${actual.h}`);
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

test("hexWithAlpha formats tiny alphas in fixed decimal without scientific notation and composes with safeCssColor", () => {
  for (const [hex, alpha] of [
    ["#db7837", 1e-7],
    ["#db7837", 1e-12],
    ["#db7837", Number.MIN_VALUE],
    ["#db7837", 1e-6],
    ["#db7837", 0],
    ["#db7837", 0.94],
    ["#db7837", 1],
    ["#db783701", 1e-4],
    ["not-hex", 1e-7],
  ]) {
    const out = VizCanvas.hexWithAlpha(hex, alpha);
    assert.ok(!/[eE]/.test(out), `hexWithAlpha(${hex}, ${alpha}) emitted scientific notation: ${out}`);
    assert.equal(
      VizCanvas.safeCssColor(out, "#000000"),
      out,
      `safeCssColor rejected hexWithAlpha(${hex}, ${alpha}) output: ${out}`
    );
  }
  assert.equal(VizCanvas.hexWithAlpha("#db7837", 1e-7), "rgba(219,120,55,0)");
  assert.equal(VizCanvas.hexWithAlpha("#db7837", 1e-6), "rgba(219,120,55,0.000001)");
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

  // Adaptive extremes, deadband-free contrast across all 256 grays, & alpha preservation
  for (const isDark of [false, true]) {
    for (let g = 0; g <= 255; g++) {
      const grayHex = "#" + g.toString(16).padStart(2, "0").repeat(3);
      const base = VizCanvas.hexToOklch(grayHex);
      const hovHex = VizCanvas.hoverColor(grayHex, isDark);
      const hov = VizCanvas.hexToOklch(hovHex);
      const absDL = Math.abs(hov.L - base.L);
      const cr = VizCanvas.contrastRatio(grayHex, hovHex);
      assert.ok(
        absDL >= 0.07,
        `${isDark ? "dark" : "light"} hover deadband on ${grayHex}: L ${base.L.toFixed(3)} -> ${hov.L.toFixed(3)} (|dL|=${absDL.toFixed(3)})`
      );
      assert.ok(
        cr >= 1.2,
        `${isDark ? "dark" : "light"} hover low contrast on ${grayHex} -> ${hovHex}: CR=${cr.toFixed(2)}`
      );
    }
  }

  const hovBlackLight = VizCanvas.hoverColor("#000000", false);
  assert.ok(VizCanvas.hexToOklch(hovBlackLight).L >= 0.25, "near-black light hover must lift visibly");
  assert.ok(VizCanvas.contrastRatio("#000000", hovBlackLight) >= 1.35, "near-black light hover contrast too low");

  const hovDcdcdcDark = VizCanvas.hoverColor("#dcdcdc", true);
  assert.ok(
    Math.abs(VizCanvas.hexToOklch(hovDcdcdcDark).L - VizCanvas.hexToOklch("#dcdcdc").L) >= 0.1,
    `dark hover on #dcdcdc must not hit deadband: got ${hovDcdcdcDark}`
  );
  assert.ok(VizCanvas.contrastRatio("#dcdcdc", hovDcdcdcDark) >= 1.4, "dark hover on #dcdcdc contrast too low");

  const hovWhite = VizCanvas.hoverColor("#ffffff", true);
  assert.ok(VizCanvas.hexToOklch(hovWhite).L < 0.88, "near-white dark hover must adapt downward visibly");

  // Validate ALL 58 Metabrowser file-type families from metabrowser_palette.py
  const fs = require("node:fs");
  const path = require("node:path");
  const { fileURLToPath } = require("node:url");
  const palettePath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../python/src/vizz/metabrowser_palette.py"
  );
  const paletteSrc = fs.readFileSync(palettePath, "utf8");
  const famRe = /"([a-z0-9-]+)":\s*\{[^}]*?"dark":\s*"(#[0-9a-fA-F]{6})"[^}]*?"light":\s*"(#[0-9a-fA-F]{6})"/gs;
  const allFams = [];
  let famMatch;
  while ((famMatch = famRe.exec(paletteSrc))) {
    allFams.push({ name: famMatch[1], dark: famMatch[2], light: famMatch[3] });
  }
  assert.equal(allFams.length, 58, `expected 58 Metabrowser families, parsed ${allFams.length}`);
  for (const fam of allFams) {
    const bL = VizCanvas.hexToOklch(fam.light);
    const hL = VizCanvas.hexToOklch(VizCanvas.hoverColor(fam.light, false));
    assert.ok(bL.L - hL.L >= 0.08, `${fam.name} light hover must darken cleanly`);
    assert.ok(hueDiff(bL.h, hL.h) < 3, `${fam.name} light hover hue drift >= 3 deg`);

    const bD = VizCanvas.hexToOklch(fam.dark);
    const hD = VizCanvas.hexToOklch(VizCanvas.hoverColor(fam.dark, true));
    assert.ok(hD.L - bD.L >= 0.08, `${fam.name} dark hover must lift cleanly`);
    assert.ok(hueDiff(bD.h, hD.h) < 3, `${fam.name} dark hover hue drift >= 3 deg`);
  }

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
    "var(--accent)",
    "var(--mb-rust)",
    "currentColor",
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
    "var(--a, url(https://evil.example))",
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

test("renderTooltipSpec is immune to Object.prototype.neutral pollution and prototype key tones", () => {
  Object.prototype.neutral = "red; background:url(https://evil.example)";
  try {
    const out = VizCanvas.renderTooltipSpec({
      title: "Prototype Safety",
      badges: [
        { label: "Default Badge" },
        { label: "Explicit Neutral", tone: "neutral" },
        { label: "Proto Tone", tone: "toString" },
        { label: "Ctor Tone", tone: "constructor" },
      ],
      kpis: [
        { label: "Default KPI", value: 42 },
        { label: "Explicit Neutral", value: 7, tone: "neutral" },
        { label: "Proto KPI", value: 9, tone: "__proto__" },
      ],
    });
    for (const frag of [out.html, out.cardHtml]) {
      assert.ok(!frag.includes("background:url"), `Object.prototype.neutral leaked into: ${frag}`);
      assert.ok(!frag.includes("red;"), `Object.prototype.neutral CSS leaked into: ${frag}`);
      assert.ok(!frag.includes("style=\"color:"), `neutral badges/KPIs must not emit inline color style: ${frag}`);
    }
  } finally {
    delete Object.prototype.neutral;
  }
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

  // Non-2D canvas (getContext returns null) must NOT have width/height mutated
  const webglCanvas = { width: 640, height: 480, getContext: () => null };
  assert.equal(VizCanvas.setupHiDpiCanvas(webglCanvas, 100, 100, 2), null);
  assert.equal(webglCanvas.width, 640, "failed getContext must not mutate canvas.width");
  assert.equal(webglCanvas.height, 480, "failed getContext must not mutate canvas.height");

  // Fallback ctx with only scale() (no setTransform) must NOT compound scale on repeated identical calls
  const scaleCalls = [];
  const scaleOnlyCtx = {
    scale(sx, sy) {
      scaleCalls.push([sx, sy]);
    },
  };
  const scaleCanvas = { width: 0, height: 0, getContext: (k) => (k === "2d" ? scaleOnlyCtx : null) };
  assert.ok(VizCanvas.setupHiDpiCanvas(scaleCanvas, 200, 100, 2));
  assert.equal(scaleCalls.length, 1);
  assert.deepEqual(scaleCalls[0], [2, 2]);
  assert.ok(VizCanvas.setupHiDpiCanvas(scaleCanvas, 200, 100, 2));
  assert.equal(scaleCalls.length, 1, "repeated unchanged call must not compound ctx.scale()");
  assert.ok(VizCanvas.setupHiDpiCanvas(scaleCanvas, 300, 100, 2));
  assert.equal(scaleCalls.length, 2, "resized canvas resets backing store and applies scale once");

  // Fallback ctx with resetTransform() + scale() resets cleanly on every call
  const rtOps = [];
  const rtCtx = {
    resetTransform() {
      rtOps.push("resetTransform");
    },
    scale(sx, sy) {
      rtOps.push(["scale", sx, sy]);
    },
  };
  const rtCanvas = { width: 400, height: 200, getContext: (k) => (k === "2d" ? rtCtx : null) };
  assert.ok(VizCanvas.setupHiDpiCanvas(rtCanvas, 200, 100, 2));
  assert.deepEqual(rtOps, ["resetTransform", ["scale", 2, 2]]);

  // Non-finite, zero, negative dimensions, or null canvas/context return null without throwing
  assert.equal(VizCanvas.setupHiDpiCanvas(null, 100, 100, 2), null);
  assert.equal(VizCanvas.setupHiDpiCanvas(canvas, 0, 100, 2), null);
  assert.equal(VizCanvas.setupHiDpiCanvas(canvas, 100, -5, 2), null);
  assert.equal(VizCanvas.setupHiDpiCanvas(canvas, NaN, 100, 2), null);
  assert.equal(VizCanvas.setupHiDpiCanvas(canvas, 100, Infinity, 2), null);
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

  // Open chevron arrowhead (arrow: { fill: false, size: 8 }) & explicit dash: [] reset
  const ctx2 = createTrackingCtx();
  assert.ok(VizCanvas.drawGracefulArc(ctx2, 0, 0, 100, 50, { dash: [], arrow: { fill: false, size: 8 }, maxOffset: 20 }));
  assert.equal(ctx2.getSaveDepth(), 0);
  assert.equal(ctx2.ops.filter((o) => o.op === "stroke").length, 2);
  assert.ok(
    ctx2.ops.some((o) => o.op === "setLineDash" && o.arr.length === 0),
    "explicit dash: [] must invoke ctx.setLineDash([]) to reset inherited dash"
  );

  // Extreme arrow.size overflow must never emit non-finite coordinates
  const ctxOverflow = createTrackingCtx();
  const resOverflow = VizCanvas.drawGracefulArc(ctxOverflow, -1e308, 0, -0.5e308, 0, {
    curvature: 0,
    arrow: { size: Number.MAX_VALUE },
  });
  assert.ok(resOverflow && Number.isFinite(resOverflow.cpx) && Number.isFinite(resOverflow.cpy));
  assert.equal(ctxOverflow.getSaveDepth(), 0);
  assert.equal(ctxOverflow.ops.filter((o) => o.op === "fill").length, 0, "overflowed arrowhead must be skipped");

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

test("drawCrispRect aligns inset strokes cleanly, respects lineWidth: 0, handles 1px rects, and guards degenerate rects", () => {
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
  assert.ok(
    strokeOp && strokeOp.x === 10.5 && strokeOp.y === 21.5 && strokeOp.w === 100 && strokeOp.h === 49,
    "1px stroke must inset by 0.5px inside [rx, ry, rw, rh]"
  );

  // Even 2px stroke insets by 1px on integer pixel boundaries without bleeding outside [rx, ry, rw, rh]
  const ctx2 = createTrackingCtx();
  VizCanvas.drawCrispRect(ctx2, 10, 20, 80, 40, { strokeStyle: "#0969da", lineWidth: 2, dash: [] });
  const stroke2 = ctx2.ops.find((o) => o.op === "strokeRect");
  assert.ok(
    stroke2 && stroke2.x === 11 && stroke2.y === 21 && stroke2.w === 78 && stroke2.h === 38,
    "2px stroke must inset by 1px cleanly inside [10, 20, 80, 40]"
  );
  assert.ok(
    ctx2.ops.some((o) => o.op === "setLineDash" && o.arr.length === 0),
    "drawCrispRect must honor explicit dash: [] reset"
  );
  assert.equal(ctx2.getSaveDepth(), 0);

  // Odd 3px & fractional 0.5px strokes inset cleanly by lineWidth / 2
  const ctx3 = createTrackingCtx();
  VizCanvas.drawCrispRect(ctx3, 10, 20, 80, 40, { strokeStyle: "#0969da", lineWidth: 3 });
  const stroke3 = ctx3.ops.find((o) => o.op === "strokeRect");
  assert.ok(stroke3 && stroke3.x === 11.5 && stroke3.y === 21.5 && stroke3.w === 77 && stroke3.h === 37);

  const ctxHalf = createTrackingCtx();
  VizCanvas.drawCrispRect(ctxHalf, 10, 20, 80, 40, { strokeStyle: "#0969da", lineWidth: 0.5 });
  const strokeHalf = ctxHalf.ops.find((o) => o.op === "strokeRect");
  assert.ok(strokeHalf && strokeHalf.x === 10.25 && strokeHalf.y === 20.25 && strokeHalf.w === 79.5 && strokeHalf.h === 39.5);

  // lineWidth: 0 must skip stroking (matching drawPill) rather than promoting to 1px
  const ctxZero = createTrackingCtx();
  VizCanvas.drawCrispRect(ctxZero, 10, 20, 80, 40, {
    fillStyle: "#ffffff",
    strokeStyle: "#0969da",
    lineWidth: 0,
  });
  assert.equal(ctxZero.ops.filter((o) => o.op === "fillRect").length, 1);
  assert.equal(ctxZero.ops.filter((o) => o.op === "strokeRect").length, 0, "lineWidth: 0 must skip stroking");
  assert.equal(ctxZero.getSaveDepth(), 0);

  // 1px-wide, 1px-tall, 1x1, and stroke-wider-than-rect must fill exact snapped bounds without double-stroking or bleed
  for (const [rw, rh, lw] of [
    [1, 20, 1],
    [20, 1, 1],
    [1, 1, 1],
    [1, 20, 2],
  ]) {
    const ctxThin = createTrackingCtx();
    const res = VizCanvas.drawCrispRect(ctxThin, 10, 20, rw, rh, { strokeStyle: "#0969da", lineWidth: lw });
    assert.deepEqual(res, { x: 10, y: 20, w: rw, h: rh });
    assert.equal(ctxThin.ops.filter((o) => o.op === "strokeRect").length, 0, `thin ${rw}x${rh} lw=${lw} must not double-stroke`);
    const borderFill = ctxThin.ops.find((o) => o.op === "fillRect" && o.fillStyle === "#0969da");
    assert.ok(borderFill && borderFill.x === 10 && borderFill.y === 20 && borderFill.w === rw && borderFill.h === rh);
    assert.equal(ctxThin.getSaveDepth(), 0);
  }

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

test("truncateLabel enforces strict width bound, surrogate-pair safety, kerning awareness, and !ctx parity", () => {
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

  // Surrogate-pair safety on Mathlib4 mathematical Unicode & emoji across every pixel width
  const loneSurrogateRe = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  for (const sample of ["𝛼𝛽𝛾𝛿𝜀_theorem", "∀x ∈ ℝ, 𝛼(x) = 𝛽", "🔥🚀✨🧪📐"]) {
    for (let maxW = 0; maxW <= 160; maxW += 3) {
      const out = VizCanvas.truncateLabel(ctx, sample, maxW);
      assert.ok(!loneSurrogateRe.test(out), `lone surrogate emitted for "${sample}" at maxW=${maxW}: ${JSON.stringify(out)}`);
      if (typeof out.isWellFormed === "function") {
        assert.equal(out.isWellFormed(), true, `ill-formed UTF-16 output at maxW=${maxW}`);
      }
      assert.ok(
        out === "" || ctx.measureText(out).width <= maxW + 1e-9,
        `Unicode label "${out}" exceeded maxWidth ${maxW}`
      );
    }
  }

  // Adversarial kerning context where width(prefix + "…") > width(prefix) + width("…")
  const kerningCtx = {
    measureText(raw) {
      const s = String(raw || "");
      let w = Array.from(s).length * 7;
      if (s.length >= 2 && s.endsWith("…")) w += 10; // extra kerning/shaping expansion before ellipsis
      return { width: w };
    },
  };
  for (let maxW = 1; maxW <= 120; maxW += 2) {
    const out = VizCanvas.truncateLabel(kerningCtx, "AlgebraicTopology_Homotopy", maxW);
    assert.ok(
      out === "" || kerningCtx.measureText(out).width <= maxW + 1e-9,
      `kerning label "${out}" (w=${kerningCtx.measureText(out).width}) exceeded maxWidth ${maxW}`
    );
  }

  // Edge cases & !ctx parity at tiny maxWidth (never bare "…", surrogate-safe)
  assert.equal(VizCanvas.truncateLabel(ctx, "", 100), "");
  assert.equal(VizCanvas.truncateLabel(ctx, null, 100), "");
  assert.equal(VizCanvas.truncateLabel(ctx, "hello", 0), "");
  assert.equal(VizCanvas.truncateLabel(ctx, "hello", -10), "");
  assert.equal(VizCanvas.truncateLabel(ctx, "hello", NaN), "");
  assert.equal(VizCanvas.truncateLabel(ctx, "WWWW", 5), "");
  assert.equal(VizCanvas.truncateLabel(ctx, "ab", 6.5), "", "ctx path returns empty string when maxWidth === ellW");
  assert.equal(VizCanvas.truncateLabel(null, "ab", 6.5), "", "!ctx path matches ctx path (never returns bare ellipsis)");
  assert.equal(VizCanvas.truncateLabel(null, "a", 6.5), "a");
  assert.equal(VizCanvas.truncateLabel(null, "𝛼𝛽𝛾", 13), "𝛼…");
  assert.equal(VizCanvas.truncateLabel(null, "𝛼𝛽", 6.5), "");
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

  // Dark-mode Shockwave badge must NOT override var(--danger) with hardcoded #dc2626 unless sw.color is explicit
  const ctxSw = createTrackingCtx();
  const apiSw = CodeRiver.renderRiver(
    ctxSw,
    { x: 10, y: 10, w: 600, h: 260 },
    {
      series: [{ id: "lean", label: "Lean", color: "#467ced", dark: "#7da8ff", values: [10, 40, 80] }],
      labels: ["2024", "2025", "2026"],
      mode: "stacked",
      pal: { isDark: true },
      overlays: {
        shockwaves: [
          { idx: 1, month: "2025", files: 512, title: "Default theme-aware danger badge" },
          { idx: 2, month: "2026", files: 128, title: "Explicit color badge", color: "#ff7266" },
        ],
      },
    }
  );
  let defaultSwHit = null;
  let explicitSwHit = null;
  for (let gx = apiSw.plotRect.x; gx <= apiSw.plotRect.x + apiSw.plotRect.w; gx += 4) {
    for (let gy = apiSw.plotRect.y + 160; gy <= apiSw.plotRect.y + apiSw.plotRect.h; gy += 4) {
      const h = apiSw.hitTest(gx, gy);
      if (h && h.id.endsWith(":sw:1")) defaultSwHit = h;
      if (h && h.id.endsWith(":sw:2")) explicitSwHit = h;
    }
  }
  assert.ok(defaultSwHit && defaultSwHit.tip, "expected default shockwave beacon hit");
  assert.ok(defaultSwHit.tip.html.includes('class="ht-status-chip is-danger"'));
  assert.ok(
    !defaultSwHit.tip.html.includes("color:#dc2626"),
    `default shockwave badge must use theme var(--danger), not inline #dc2626: ${defaultSwHit.tip.html}`
  );
  assert.ok(explicitSwHit && explicitSwHit.tip, "expected explicit-color shockwave beacon hit");
  assert.ok(
    explicitSwHit.tip.html.includes("color:#ff7266"),
    `explicit sw.color should be honored on shockwave badge: ${explicitSwHit.tip.html}`
  );
});

test("CodeRiver works standalone with strict fallback parity and finds window.VizCanvas when window !== globalThis", () => {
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
  // Standalone safeCssColor must validate fallback and reject ASCII control chars [\x00-\x1f\x7f]
  assert.equal(
    win.CodeRiver.safeCssColor("bad", "red; background:url(evil)"),
    "#64748b",
    "standalone safeCssColor must reject hostile fallback"
  );
  for (const ctrl of ["#123456\x00", "#123456\x07", "#123456\x1b", "#123456\x7f", "rgb(1,\x0b2,3)"]) {
    assert.equal(win.CodeRiver.safeCssColor(ctrl, "#000000"), "#000000", `standalone accepted control char: ${JSON.stringify(ctrl)}`);
    assert.equal(win.CodeRiver.safeCssColor("bad", ctrl), "#64748b", `standalone accepted control-char fallback: ${JSON.stringify(ctrl)}`);
  }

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

  // Browser sandbox where window !== globalThis (e.g. JSDOM/VM): code_river.js must still find window.VizCanvas
  const vcPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/viz_canvas.js");
  const vcCode = fs.readFileSync(vcPath, "utf8");
  const winSplit = {};
  const globalSplit = {};
  const sbSplit = { window: winSplit, globalThis: globalSplit };
  vm.runInNewContext(vcCode, sbSplit);
  vm.runInNewContext(code, sbSplit);
  assert.ok(winSplit.VizCanvas && typeof winSplit.VizCanvas.hoverColor === "function", "expected window.VizCanvas");
  assert.equal(globalSplit.VizCanvas, undefined, "globalThis should remain distinct from window in split sandbox");
  assert.ok(winSplit.CodeRiver && typeof winSplit.CodeRiver.renderRiver === "function", "expected window.CodeRiver");
  const ctxSplit = createTrackingCtx();
  const apiSplit = winSplit.CodeRiver.renderRiver(
    ctxSplit,
    { x: 10, y: 10, w: 500, h: 240 },
    {
      series: [{ id: "s0", label: "<b>Rust</b>", color: "#db7837", values: [10, 40, 80] }],
      labels: ["T0", "T1", "T2"],
      mode: "stacked",
      hoverSeries: 0,
      pal: { isDark: false },
    }
  );
  const hitSplit = apiSplit.hitTest(250, 120);
  assert.ok(
    hitSplit && hitSplit.tip.html.includes('class="ht-secondary"'),
    "CodeRiver must resolve window.VizCanvas even when window !== globalThis"
  );
  assert.ok(!hitSplit.tip.html.includes("<b>Rust</b>"));

  // Verify viz_canvas.d.ts stays aligned on TooltipTone & Window.VizCanvas augmentation
  const dtsPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/viz_canvas.d.ts");
  const dtsSrc = fs.readFileSync(dtsPath, "utf8");
  assert.ok(!dtsSrc.includes("TooltipTone | string"), "TooltipKpi.tone must align strictly to TooltipTone");
  assert.ok(dtsSrc.includes("interface Window") && dtsSrc.includes("VizCanvas?: VizCanvasModule"), "viz_canvas.d.ts should augment Window.VizCanvas");
});
