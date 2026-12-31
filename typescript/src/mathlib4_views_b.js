// Mathlib4 Visual Suite — Plates M3 & M6
//   M3: The Axiomatic & Typeclass Backbone
//       (Depth-Stratified Code River x 18x18 Directed Coupling Matrix + 24-Hub Chokepoint Watershed Tower)
//   M6: mathlib4 Concentric Phylogenetic Wheel
//       (Zoomable 36-Area -> 180-Package Ring Mandala with 5 Synchronized Outer Trait Rings & Hollow-Core Chords)
//
// Zero external dependencies; strict HTML escaping on all tooltip fragments;
// 0px architectural square frames; identity-preserving hover; exact OKLCH shading;
// pointer-exclusion-ready anchor & opposite-margin dock invariants.

((global) => {
  "use strict";

  const M = (global.MathlibViews = global.MathlibViews || {});

  // ── Escaping, Formatting & Color Science Utilities ────────────────────────

  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function parseHexRgb(hex) {
    const h = String(hex || "#64748b").replace("#", "").trim();
    const full = h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h;
    const n = parseInt(full, 16);
    if (Number.isNaN(n)) return [100, 116, 139];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function hexA(hex, alpha) {
    const [r, g, b] = parseHexRgb(hex);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  // Identity-preserving hover modulation (brightens in dark mode, deepens in light mode; NEVER swaps hue!)
  function hoverShade(hex, isDark) {
    const [r0, g0, b0] = parseHexRgb(hex);
    let r = r0;
    let g = g0;
    let b = b0;
    if (isDark) {
      r = Math.min(255, Math.round(r + (255 - r) * 0.26));
      g = Math.min(255, Math.round(g + (255 - g) * 0.26));
      b = Math.min(255, Math.round(b + (255 - b) * 0.26));
    } else {
      r = Math.round(r * 0.72);
      g = Math.round(g * 0.72);
      b = Math.round(b * 0.72);
    }
    return `rgb(${r},${g},${b})`;
  }

  // Exact Björn Ottosson sRGB <-> OKLCH color conversions (zero CSS parser dependency)
  function srgbToLin(c) {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function linToSrgb(x) {
    const c = Math.max(0, Math.min(1, x));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }

  const _oklchCache = new Map();
  function hexToOklch(hex) {
    const key = String(hex || "#64748b");
    const cached = _oklchCache.get(key);
    if (cached) return cached;
    const [r8, g8, b8] = parseHexRgb(key);
    const r = srgbToLin(r8 / 255);
    const g = srgbToLin(g8 / 255);
    const b = srgbToLin(b8 / 255);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    const bv = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    const out = { L, C: Math.hypot(a, bv), H: Math.atan2(bv, a) };
    _oklchCache.set(key, out);
    return out;
  }

  function oklchToRgba(L, C, H, alpha) {
    const a = C * Math.cos(H);
    const bv = C * Math.sin(H);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * bv;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * bv;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * bv;
    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;
    const rl = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const gl = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const bl = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
    const r = Math.round(linToSrgb(rl) * 255);
    const g = Math.round(linToSrgb(gl) * 255);
    const b = Math.round(linToSrgb(bl) * 255);
    return alpha == null || alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
  }

  // Perceptually uniform OKLCH intensity ramp anchored on a continent's true hue
  function oklchIntensity(baseHex, t01, isDark, alpha) {
    const t = Math.max(0, Math.min(1, t01));
    const { C, H } = hexToOklch(baseHex);
    const maxC = Math.max(0.055, Math.min(0.175, C * 1.18));
    if (isDark) {
      const L = 0.25 + t * 0.52; // 0.25 -> 0.77
      const c = 0.032 + Math.pow(t, 0.78) * (maxC - 0.032);
      return oklchToRgba(L, c, H, alpha);
    }
    const L = 0.94 - t * 0.51; // 0.94 -> 0.43
    const c = 0.024 + Math.pow(t, 0.78) * (maxC - 0.024);
    return oklchToRgba(L, c, H, alpha);
  }

  // Subtle OKLCH shade variation for sibling areas within a single continent
  function oklchAreaTone(baseHex, idxInCont, countInCont, isDark) {
    const { L, C, H } = hexToOklch(baseHex);
    const frac = countInCont <= 1 ? 0 : idxInCont / (countInCont - 1) - 0.5;
    const dL = frac * (isDark ? 0.12 : 0.11);
    const dH = frac * 0.11; // subtle ±6° perceptual separation within same continent family
    return oklchToRgba(
      Math.max(0.32, Math.min(0.82, L + dL)),
      Math.max(0.04, Math.min(0.18, C * (1 - Math.abs(frac) * 0.14))),
      H + dH,
      1
    );
  }

  // Thermal OKLCH ramp for topological import depth (Bedrock cool slate-teal -> Apex warm terracotta-gold)
  function oklchDepthHeat(frac01, isDark) {
    const t = Math.max(0, Math.min(1, frac01));
    // Hue sweeps smoothly from 220° (cool bedrock blue-teal) -> 38° (warm apex amber-coral)
    const hDeg = 220 - t * 182;
    const H = (hDeg * Math.PI) / 180;
    const L = isDark ? 0.42 + t * 0.30 : 0.76 - t * 0.24;
    const C = 0.06 + Math.sin(t * Math.PI) * 0.055 + t * 0.055;
    return oklchToRgba(L, C, H, 1);
  }

  // PR Churn OKLCH ramp (cool soft violet -> incandescent crimson hotspot)
  function oklchChurnHeat(frac01, isDark) {
    const t = Math.max(0, Math.min(1, frac01));
    // Hue sweeps from 295° (violet) -> 355°/22° (magenta -> crimson)
    const hDeg = 295 + t * 82;
    const H = (hDeg * Math.PI) / 180;
    const L = isDark ? 0.38 + t * 0.30 : 0.80 - t * 0.32;
    const C = 0.07 + Math.pow(t, 0.85) * 0.135;
    return oklchToRgba(L, C, H, 1);
  }

  function fmtK(n) {
    const v = Number(n) || 0;
    if (v >= 1e6) return (v / 1e6).toFixed(2) + "M";
    if (v >= 1e4) return (v / 1e3).toFixed(1) + "k";
    if (v >= 1e3) return (v / 1e3).toFixed(2) + "k";
    return String(Math.round(v));
  }

  function fitText(ctx, text, maxW) {
    if (!text || maxW <= 6) return "";
    if (ctx.measureText(text).width <= maxW) return text;
    const ell = "…";
    const ew = ctx.measureText(ell).width;
    let lo = 1;
    let hi = text.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(text.slice(0, mid)).width + ew <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return text.slice(0, lo) + ell;
  }

  function contColor(data, contIdx, pal) {
    const list = data.continents || [];
    const c = list[contIdx] || list[list.length - 1] || { color: "#64748b", dark: "#94a3b8" };
    return pal.isDark ? c.dark : c.color;
  }

  function safeCssColor(col, fallback = "currentColor") {
    const vc = global.VizCanvas;
    if (vc && typeof vc.safeCssColor === "function") return vc.safeCssColor(col, fallback);
    const s = typeof col === "string" ? col.trim() : "";
    return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s) ||
      /^var\(\s*--[a-zA-Z0-9_-]{1,48}\s*\)$/.test(s)
      ? s
      : fallback;
  }

  function maxNum(arr, fn, minVal = -Infinity) {
    let best = minVal;
    if (!Array.isArray(arr)) return best;
    for (let i = 0; i < arr.length; i++) {
      const v = fn ? fn(arr[i], i) : arr[i];
      if (typeof v === "number" && Number.isFinite(v) && v > best) best = v;
    }
    return best;
  }

  function entBarHtml(ents, data, pal) {
    const arr = ents || [];
    const meta = data.entityMeta || [];
    const tot = Math.max(1, arr.reduce((s, v) => s + (v || 0), 0));
    const chips = meta
      .map((em, idx) => {
        const v = arr[idx] || 0;
        if (!v) return "";
        const col = safeCssColor(pal.isDark ? em.dark : em.color, "currentColor");
        return `<span style="color:${col};font-weight:700">${escHtml(fmtK(v))}</span> ${escHtml(em.short)}`;
      })
      .filter(Boolean)
      .join(" · ");
    const segs = meta
      .map((em, idx) => {
        const v = arr[idx] || 0;
        if (!v) return "";
        const col = safeCssColor(pal.isDark ? em.dark : em.color, "#64748b");
        return `<span style="width:${((v / tot) * 100).toFixed(1)}%;background:${col};display:inline-block;height:100%"></span>`;
      })
      .join("");
    return `<div style="display:flex;height:5px;width:100%;margin:5px 0 4px;background:var(--border-subtle)">${segs}</div><div style="font-size:11px;line-height:1.45">${chips}</div>`;
  }

  function drawSquareFrame(ctx, x, y, w, h, pal, accentBorder) {
    ctx.fillStyle = pal.surface;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = accentBorder || pal.border;
    ctx.lineWidth = accentBorder ? 1.4 : 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }

  function drawPanelHeader(ctx, x, y, w, hh, title, subtitle, pal) {
    ctx.fillStyle = pal.surfaceRaised || (pal.isDark ? "#252a36" : "#f6f8fa");
    ctx.fillRect(x + 1, y + 1, w - 2, hh - 1);
    ctx.strokeStyle = pal.borderSubtle || pal.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 1, y + hh + 0.5);
    ctx.lineTo(x + w - 1, y + hh + 0.5);
    ctx.stroke();

    ctx.fillStyle = pal.text;
    ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const subW = subtitle ? ctx.measureText(subtitle).width + 16 : 0;
    ctx.fillText(fitText(ctx, title, Math.max(40, w - 16 - subW)), x + 9, y + hh * 0.5 + 0.5);

    if (subtitle && w - 16 > subW + 40) {
      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
      ctx.textAlign = "right";
      ctx.fillText(subtitle, x + w - 9, y + hh * 0.5 + 0.5);
    }
  }

  function resolvePal(pal) {
    const isDark = !!(pal && pal.isDark);
    return {
      isDark,
      fontSans: (pal && pal.fontSans) || "system-ui, -apple-system, sans-serif",
      fontSerif: (pal && pal.fontSerif) || "Georgia, serif",
      fontMono: (pal && pal.fontMono) || "ui-monospace, Menlo, monospace",
      weightNormal: (pal && Number.isFinite(pal.weightNormal) && pal.weightNormal) || 400,
      weightMedium: (pal && Number.isFinite(pal.weightMedium) && pal.weightMedium) || 550,
      weightBold: (pal && Number.isFinite(pal.weightBold) && pal.weightBold) || 700,
      weightProseNormal:
        (pal && Number.isFinite(pal.weightProseNormal) && pal.weightProseNormal) || 400,
      weightProseBold: (pal && Number.isFinite(pal.weightProseBold) && pal.weightProseBold) || 610,
      weightMonoNormal:
        (pal && Number.isFinite(pal.weightMonoNormal) && pal.weightMonoNormal) || 400,
      weightMonoBold: (pal && Number.isFinite(pal.weightMonoBold) && pal.weightMonoBold) || 580,
      surface: (pal && pal.surface) || (isDark ? "#181c24" : "#ffffff"),
      surfaceRaised: (pal && pal.surfaceRaised) || (isDark ? "#202530" : "#f6f8fa"),
      bandA: (pal && pal.bandA) || (isDark ? "#1d222c" : "#f8fafc"),
      text: (pal && pal.text) || (isDark ? "#e7ebef" : "#121212"),
      textMeta: (pal && pal.textMeta) || (isDark ? "#aeb7c3" : "#4a535e"),
      textMuted: (pal && pal.textMuted) || (isDark ? "#7c8591" : "#6d767e"),
      border: (pal && pal.border) || (isDark ? "#373d48" : "#d0d7de"),
      borderStrong: (pal && pal.borderStrong) || (isDark ? "#4d5565" : "#aeb7c2"),
      borderSubtle: (pal && pal.borderSubtle) || (isDark ? "#282d38" : "#e5e9ef"),
      accent: (pal && pal.accent) || (isDark ? "#75b3ef" : "#0969da"),
      accentSoft: (pal && pal.accentSoft) || (isDark ? "rgba(117,179,239,0.16)" : "rgba(9,105,218,0.10)"),
      statusWarn: (pal && pal.statusWarn) || (isDark ? "#f59e0b" : "#b45309"),
      statusError: (pal && pal.statusError) || (isDark ? "#f87171" : "#dc2626"),
    };
  }

  // =========================================================================
  // PLATE M3: THE AXIOMATIC & TYPECLASS BACKBONE
  //   Left 54% Top (56%):  Depth-Stratified Code River (L0 Bedrock -> L181 Apex)
  //                        Entities (8 Lean 4 kinds) <-> Continents (6) via state.optA
  //   Left 54% Bot (44%):  Top 24 Axiomatic Chokepoint Hubs — Watershed Blast-Radius Tower
  //                        (fileIdx: hub.i for instant VizDoc .lean Retina preview & Reader)
  //   Right 46%:           Interactive 18x18 Top-Area Directed Coupling Matrix
  //                        ordered by avgDepth (Bedrock -> Apex), log-scale OKLCH cells
  // =========================================================================
  M.axiomatic_backbone = function renderAxiomaticBackbone(ctx, w, h, data, state, rawPal) {
    const pal = resolvePal(rawPal);
    const CR = global.CodeRiver;
    state = state || {};

    ctx.fillStyle = pal.surface;
    ctx.fillRect(0, 0, w, h);

    const pad = 10;
    const colGap = 10;
    const rowGap = 10;
    const usableW = Math.max(320, w - pad * 2 - colGap);
    const leftW = Math.floor(usableW * 0.54);
    const rightX = pad + leftW + colGap;
    const rightW = Math.max(200, w - pad - rightX);

    const usableH = Math.max(280, h - pad * 2 - rowGap);
    const topH = Math.floor(usableH * 0.56);
    const botY = pad + topH + rowGap;
    const botH = Math.max(120, h - pad - botY);

    const riverBox = { x: pad, y: pad, w: leftW, h: topH };
    const towerBox = { x: pad, y: botY, w: leftW, h: botH };
    const matrixBox = { x: rightX, y: pad, w: rightW, h: h - pad * 2 };

    const hits = [];
    const hovId = state.hoverId || null;

    // Cross-panel area awareness: hovering a hub highlights its area in the matrix!
    const topHubs = (data.topHubs || []).slice(0, 24);
    let crossAreaIdx = null;
    if (hovId && hovId.startsWith("m3:hub:")) {
      const hi = Number(hovId.slice(7));
      const hObj = topHubs.find((x) => x.i === hi);
      if (hObj) crossAreaIdx = hObj.a;
    }

    // ── PANEL A: LEFT-TOP — DEPTH-STRATIFIED CODE RIVER (L0 -> L181) ────────
    drawSquareFrame(ctx, riverBox.x, riverBox.y, riverBox.w, riverBox.h, pal);
    const rHdrH = 22;
    const showContinents = state.m3OptA !== undefined ? !!state.m3OptA : !!state.optA;
    const riverMode = state.m3RiverMode || "silhouette";
    const dp = data.depthProfile || { bins: 28, maxDepth: 181, files: [], entities: [], continents: [] };
    const nBins = dp.bins || 28;
    const maxDepth = dp.maxDepth || 181;

    drawPanelHeader(
      ctx,
      riverBox.x,
      riverBox.y,
      riverBox.w,
      rHdrH,
      showContinents
        ? `DEPTH-STRATIFIED CODE RIVER · 6 CONTINENTS (L0 → L${maxDepth})`
        : `DEPTH-STRATIFIED CODE RIVER · 8 LEAN 4 ENTITY KINDS (L0 → L${maxDepth})`,
      "",
      pal
    );

    // Compact square toggle pills in river header: [ENTITIES | CONTINENTS] & [SILHOUETTE | 100%]
    const drawMiniToggle = (rxRight, label, active, id, tipTitle, tipHtml, action) => {
      ctx.font = `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`;
      const tw = ctx.measureText(label).width + 10;
      const tx = rxRight - tw;
      const ty = riverBox.y + 4;
      const th = 14;
      ctx.fillStyle = active ? pal.accentSoft : pal.surface;
      ctx.fillRect(tx, ty, tw, th);
      ctx.strokeStyle = active ? pal.accent : pal.borderStrong;
      ctx.lineWidth = 1;
      ctx.strokeRect(tx + 0.5, ty + 0.5, tw - 1, th - 1);
      ctx.fillStyle = active ? pal.accent : pal.textMeta;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, tx + tw * 0.5, ty + th * 0.5 + 0.5);
      hits.push({
        id,
        kind: "toggle",
        action,
        x: tx,
        y: ty,
        w: tw,
        h: th,
        enclosing: { id: "m3:river-hdr", x: riverBox.x, y: riverBox.y, w: riverBox.w, h: rHdrH },
        tip: { title: tipTitle, path: "Click to switch depth-river encoding", html: tipHtml },
      });
      return tx - 5;
    };

    let pillRight = riverBox.x + riverBox.w - 6;
    pillRight = drawMiniToggle(
      pillRight,
      riverMode === "normalized" ? "100% SHARE" : "VOLUME",
      riverMode === "normalized",
      "m3:tog:mode",
      "River Layout Mode",
      "Toggle between <b>Silhouette Volume</b> (shows module density wave across L0–L181) and <b>100% Proportional Share</b> (exposes composition shifts even at thin Bedrock & Apex tails).",
      "mode"
    );
    drawMiniToggle(
      pillRight,
      showContinents ? "CONTINENTS" : "ENTITIES",
      showContinents,
      "m3:tog:axis",
      "Depth-River Axis (optA)",
      "Toggle between <b>8 Lean 4 Entity Kinds</b> (Theorems, Lemmas, Defs, Structures, Typeclasses, Instances, Tactics, Docstrings) and <b>6 Mathematical Continents</b>.",
      "axis"
    );

    // Depth bin labels & stratum metadata
    const binRanges = [];
    const binLabels = [];
    for (let b = 0; b < nBins; b++) {
      const d0 = Math.round((b / nBins) * maxDepth);
      const d1 = b === nBins - 1 ? maxDepth : Math.max(d0, Math.round(((b + 1) / nBins) * maxDepth) - 1);
      binRanges.push([d0, d1]);
      binLabels.push(b === nBins - 1 ? `L${maxDepth}` : `L${d0}`);
    }

    const riverSeries = showContinents
      ? (data.continents || []).map((c, ci) => ({
          id: `c:${c.id}`,
          label: c.label,
          short: c.short,
          color: c.color,
          dark: c.dark,
          values: (dp.continents && dp.continents[ci]) || new Array(nBins).fill(0),
        }))
      : (data.entityMeta || []).map((em, ei) => ({
          id: `e:${em.id}`,
          label: em.label,
          short: em.short,
          color: em.color,
          dark: em.dark,
          values: (dp.entities && dp.entities[ei]) || new Array(nBins).fill(0),
        }));

    // Compact interactive swatch strip (click to solo a stream!)
    const legY = riverBox.y + rHdrH + 3;
    const legH = 16;
    let legX = riverBox.x + 10;
    ctx.font = `${pal.weightMedium || 550} 9px ${pal.fontSans}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (let s = 0; s < riverSeries.length; s++) {
      const sr = riverSeries[s];
      const lbl = sr.short || sr.label;
      const sw = ctx.measureText(lbl).width + 16;
      if (legX + sw > riverBox.x + riverBox.w - 8) break;
      const isSolo = state.m3SoloId === sr.id;
      const col = pal.isDark && sr.dark ? sr.dark : sr.color;
      if (isSolo) {
        ctx.fillStyle = pal.accentSoft;
        ctx.fillRect(legX - 3, legY, sw + 2, legH);
        ctx.strokeStyle = pal.accent;
        ctx.lineWidth = 1;
        ctx.strokeRect(legX - 2.5, legY + 0.5, sw + 1, legH - 1);
      }
      ctx.fillStyle = col;
      ctx.fillRect(legX, legY + 4, 7, 7);
      ctx.fillStyle = isSolo ? pal.text : pal.textMeta;
      ctx.fillText(lbl, legX + 10, legY + legH * 0.5 + 0.5);
      const sumV = (sr.values || []).reduce((acc, v) => acc + (v || 0), 0);
      hits.push({
        id: `m3:leg:${sr.id}`,
        kind: "river-leg",
        seriesId: sr.id,
        x: legX - 3,
        y: legY,
        w: sw + 2,
        h: legH,
        enclosing: { id: "m3:river-leg", x: riverBox.x, y: legY, w: riverBox.w, h: legH },
        tip: {
          title: sr.label,
          path: "Click swatch to solo or un-solo stream across L0–L181",
          html: `Total across all ${nBins} depth strata: <b>${sumV.toLocaleString()}</b> ${escHtml(showContinents ? "modules" : "entities")}`,
        },
      });
      legX += sw + 6;
    }

    // Parse active hover bucket / series from state.hoverId
    let hovRiverBucket = null;
    let hovRiverSeries = null;
    if (hovId && hovId.startsWith("m3-river:t:")) {
      const m = hovId.match(/^m3-river:t:(\d+):s:(-?\d+)$/);
      if (m) {
        hovRiverBucket = Number(m[1]);
        const si = Number(m[2]);
        hovRiverSeries = si >= 0 ? si : null;
      }
    }

    // Compute real structural milestones along the L0..L181 depth axis
    let peakFileBin = 0;
    for (let b = 1; b < nBins; b++) {
      if ((dp.files[b] || 0) > (dp.files[peakFileBin] || 0)) peakFileBin = b;
    }
    const milestones = [
      { idx: 0, label: "L0 Bedrock · Tactics/Init", kind: "port" },
      { idx: peakFileBin, label: `Peak L${binRanges[peakFileBin][0]}–${binRanges[peakFileBin][1]} (${dp.files[peakFileBin]}f)`, kind: "peak" },
      { idx: nBins - 1, label: `L${maxDepth} Apex`, kind: "genesis" },
    ];

    const riverInner = {
      x: riverBox.x + 2,
      y: legY + legH + 1,
      w: riverBox.w - 4,
      h: Math.max(60, riverBox.y + riverBox.h - (legY + legH + 3)),
    };

    const riverCtrl = CR
      ? CR.renderRiver(ctx, riverInner, {
          labels: binLabels,
          series: riverSeries,
          mode: riverMode,
          labelValueMode: "sum",
          unit: showContinents ? "modules" : "entities",
          pal,
          soloId: state.m3SoloId || null,
          hoverBucket: hovRiverBucket,
          hoverSeries: hovRiverSeries,
          padL: 12,
          padR: 14,
          padT: 38,
          padB: 20,
          enclosingId: "m3-river",
          overlays: { milestones },
        })
      : { hitTest: () => null };

    // ── PANEL B: LEFT-BOTTOM — TOP 24 AXIOMATIC CHOKEPOINT HUBS TOWER ───────
    drawSquareFrame(ctx, towerBox.x, towerBox.y, towerBox.w, towerBox.h, pal);
    const tHdrH = 22;
    const totalFiles = Math.max(1, (data.stats && data.stats.files) || 9355);
    drawPanelHeader(
      ctx,
      towerBox.x,
      towerBox.y,
      towerBox.w,
      tHdrH,
      `TOP 24 AXIOMATIC CHOKEPOINT HUBS · WATERSHED BLAST-RADIUS TOWER`,
      `HOVER FOR VIZDOC .LEAN PREVIEW · CLICK TO OPEN`,
      pal
    );

    const tBodyY = towerBox.y + tHdrH + 3;
    const tFootH = 18;
    const tBodyH = Math.max(40, towerBox.h - tHdrH - tFootH - 8);
    const singleRowH = tBodyH / Math.max(1, topHubs.length);
    const twoCols = singleRowH < 10.6 && towerBox.w >= 490;
    const nCols = twoCols ? 2 : 1;
    const nRowsPerCol = Math.ceil(topHubs.length / nCols);
    const colGapT = twoCols ? 10 : 0;
    const colW = (towerBox.w - 16 - colGapT * (nCols - 1)) / nCols;
    const rowH = tBodyH / Math.max(1, nRowsPerCol);

    const maxHubPrs = maxNum(topHubs, (hub) => hub.prs || 0, 1);
    const maxLogHubPrs = Math.max(1, Math.log2(maxHubPrs + 1));

    topHubs.forEach((hub, idx) => {
      const ci = twoCols ? (idx < nRowsPerCol ? 0 : 1) : 0;
      const ri = twoCols ? idx % nRowsPerCol : idx;
      const rx = towerBox.x + 8 + ci * (colW + colGapT);
      const ry = tBodyY + ri * rowH;
      const isHov = hovId === `m3:hub:${hub.i}`;
      const areaObj = (data.areas && data.areas[hub.a]) || null;
      const cIdx = areaObj ? areaObj.cont : 5;
      const cCol = contColor(data, cIdx, pal);

      // Alternating crisp hairline band + hover focus outline
      if (isHov) {
        ctx.fillStyle = hexA(cCol, pal.isDark ? 0.24 : 0.14);
        ctx.fillRect(rx - 2, ry, colW + 4, rowH);
        ctx.strokeStyle = pal.text;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(rx - 1.5, ry + 0.5, colW + 3, rowH - 1);
      } else if (ri % 2 === 1) {
        ctx.fillStyle = pal.isDark ? "rgba(255,255,255,0.022)" : "rgba(15,23,42,0.022)";
        ctx.fillRect(rx - 2, ry, colW + 4, rowH);
      }

      const midY = ry + rowH * 0.5;
      const fontSz = Math.max(7.8, Math.min(9.5, rowH - 2.4));

      // 1. Topological Stratum Badge (L0..L6 square tag)
      const badgeW = 24;
      const badgeH = Math.max(8, Math.min(11, rowH - 2));
      const depthFrac = Math.min(1, (hub.depth || 0) / Math.max(1, maxDepth));
      const depthCol = oklchDepthHeat(depthFrac, pal.isDark);
      ctx.fillStyle = hub.depth === 0 ? (pal.isDark ? "#ef4444" : "#b91c1c") : depthCol;
      ctx.fillRect(rx, midY - badgeH * 0.5, badgeW, badgeH);
      // Match badge foreground ink to OKLCH lightness (L >= 0.62 -> dark ink, else white) for WCAG AA+ contrast
      const badgeL = hub.depth === 0 ? 0.50 : pal.isDark ? 0.42 + depthFrac * 0.30 : 0.76 - depthFrac * 0.24;
      ctx.fillStyle = badgeL >= 0.62 ? "#0f172a" : "#ffffff";
      ctx.font = `${pal.weightMonoBold || 580} ${Math.max(7, fontSz - 1.2).toFixed(1)}px ${pal.fontMono}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`L${hub.depth}`, rx + badgeW * 0.5, midY + 0.4);

      // Column widths inside row
      const prBadgeW = twoCols ? 34 : 42;
      const entBarW = twoCols ? 36 : Math.min(72, Math.max(46, colW * 0.11));
      const pctTextW = twoCols ? 38 : 74;
      const barW = twoCols
        ? Math.max(38, colW * 0.21)
        : Math.max(84, Math.min(168, colW * 0.24));
      const nameX = rx + badgeW + 5;
      const prX = rx + colW - prBadgeW;
      const entX = prX - entBarW - 5;
      const barX = entX - pctTextW - barW - 6;
      const nameW = Math.max(50, barX - nameX - 5);

      // 2. Module Name (strip redundant "Mathlib." prefix cleanly for crisp density)
      const shortMod = String(hub.mod || hub.p || "").replace(/^Mathlib\./, "");
      ctx.fillStyle = pal.text;
      ctx.font = `${isHov ? (pal.weightMonoBold || 580) : (pal.weightMonoNormal || 400)} ${fontSz.toFixed(1)}px ${pal.fontMono}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(fitText(ctx, shortMod, nameW), nameX, midY + 0.3);

      // 3. Horizontal Blast-Radius Bar (ws / totalFiles)
      const wsFrac = Math.max(0, Math.min(1, (hub.ws || 0) / totalFiles));
      const barH = Math.max(4.5, Math.min(7.5, rowH - 4.5));
      const barY = midY - barH * 0.5;
      ctx.fillStyle = pal.borderSubtle;
      ctx.fillRect(barX, barY, barW, barH);
      // 50% subtle reference tick
      ctx.fillStyle = pal.borderStrong;
      ctx.fillRect(barX + barW * 0.5, barY - 1, 0.7, barH + 2);
      // Actual blast-radius fill (identity-preserving continent hue!)
      ctx.fillStyle = isHov ? hoverShade(cCol, pal.isDark) : cCol;
      ctx.fillRect(barX, barY, Math.max(1, barW * wsFrac), barH);
      // Crisp outer cap notch
      ctx.fillStyle = pal.text;
      ctx.fillRect(barX + Math.max(1, barW * wsFrac) - 1, barY, 1.2, barH);

      // Blast-radius readout
      const pct = (wsFrac * 100).toFixed(1);
      ctx.fillStyle = isHov ? pal.text : pal.textMeta;
      ctx.font = `${pal.weightMonoBold || 580} ${Math.max(7.2, fontSz - 0.8).toFixed(1)}px ${pal.fontMono}`;
      ctx.textAlign = "left";
      ctx.fillText(
        twoCols ? `${pct}%` : `${(hub.ws || 0).toLocaleString()} (${pct}%)`,
        barX + barW + 4,
        midY + 0.3
      );

      // 4. Internal Entity-Type Mini Composition Bar
      const eArr = hub.ents || [];
      const eTot = Math.max(1, eArr.reduce((s, v) => s + (v || 0), 0));
      let ex = entX;
      ctx.fillStyle = pal.borderSubtle;
      ctx.fillRect(entX, barY, entBarW, barH);
      for (let k = 0; k < 8; k++) {
        const v = eArr[k] || 0;
        if (!v) continue;
        const sw = (v / eTot) * entBarW;
        const em = data.entityMeta && data.entityMeta[k];
        ctx.fillStyle = em ? (pal.isDark ? em.dark : em.color) : pal.textMuted;
        ctx.fillRect(ex, barY, Math.max(0.8, sw), barH);
        ex += sw;
      }

      // 5. PR Churn Badge
      const prFrac = Math.log2((hub.prs || 0) + 1) / maxLogHubPrs;
      const prBg = oklchChurnHeat(prFrac, pal.isDark);
      ctx.fillStyle = prBg;
      ctx.globalAlpha = isHov ? 0.95 : 0.28 + prFrac * 0.56;
      ctx.fillRect(prX, midY - badgeH * 0.5, prBadgeW, badgeH);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = prBg;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(prX + 0.4, midY - badgeH * 0.5 + 0.4, prBadgeW - 0.8, badgeH - 0.8);
      ctx.fillStyle = prFrac > 0.62 ? (pal.isDark ? "#0f172a" : "#ffffff") : pal.text;
      ctx.font = `${pal.weightMonoBold || 580} ${Math.max(7, fontSz - 1.2).toFixed(1)}px ${pal.fontMono}`;
      ctx.textAlign = "center";
      ctx.fillText(`${hub.prs || 0}PR`, prX + prBadgeW * 0.5, midY + 0.4);

      hits.push({
        id: `m3:hub:${hub.i}`,
        kind: "hub",
        fileIdx: hub.i,
        areaIdx: hub.a,
        x: rx - 2,
        y: ry,
        w: colW + 4,
        h: rowH,
        enclosing: { id: "m3:tower", x: towerBox.x, y: towerBox.y, w: towerBox.w, h: towerBox.h },
        tip: {
          title: hub.mod || hub.p,
          path: `${hub.p} · Depth L${hub.depth} · Click to open full .lean source`,
          html:
            `<div>Blast radius: <b>${(hub.ws || 0).toLocaleString()}</b> / ${totalFiles.toLocaleString()} modules (<b>${(wsFrac * 100).toFixed(2)}%</b> of mathlib4)</div>` +
            `<div style="margin-top:2px">Direct: <b>↓${(hub.inD || 0).toLocaleString()}</b> importers · <b>↑${(hub.outD || 0).toLocaleString()}</b> imports · ` +
            `<b>${(hub.loc || 0).toLocaleString()}</b> LOC · <b>${(hub.decls || 0).toLocaleString()}</b> decls · <b>${(hub.prs || 0).toLocaleString()}</b> PRs</div>` +
            entBarHtml(hub.ents, data, pal),
        },
      });
    });

    // Subtle footer key inside tower panel
    ctx.fillStyle = pal.textMuted;
    ctx.font = `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(
      `STRATUM · MODULE · TRANSITIVE BLAST RADIUS (0%–100% OF ${totalFiles.toLocaleString()} FILES) · ENTITY MIX · PR CHURN`,
      towerBox.x + 9,
      towerBox.y + towerBox.h - 3
    );

    // ── PANEL C: RIGHT 46% — 18×18 TOP-AREA DIRECTED COUPLING MATRIX ────────
    drawSquareFrame(ctx, matrixBox.x, matrixBox.y, matrixBox.w, matrixBox.h, pal);
    const mHdrH = 22;
    drawPanelHeader(
      ctx,
      matrixBox.x,
      matrixBox.y,
      matrixBox.w,
      mHdrH,
      `18×18 DIRECTED COUPLING MATRIX · BEDROCK → APEX`,
      `ROW IMPORTS COL`,
      pal
    );

    const top18 = (data.areas || [])
      .slice(0, 18)
      .slice()
      .sort((a, b) => a.avgDepth - b.avgDepth || a.i - b.i);
    const N = top18.length;
    const areaToPos = new Map();
    top18.forEach((a, idx) => areaToPos.set(a.i, idx));

    // Build exact directed 18x18 count matrix: mat[row u][col v] = imports where u imports v
    const mat = Array.from({ length: N }, () => new Int32Array(N));
    const rowSums = new Int32Array(N);
    const colSums = new Int32Array(N);
    let maxCell = 1;
    let lowerCount = 0;
    let upperCount = 0;
    let lowerEdges = 0;
    let upperEdges = 0;

    for (const edge of data.areaEdges || []) {
      const u = edge[0];
      const v = edge[1];
      const cnt = edge[2] || 0;
      const ru = areaToPos.get(u);
      const cv = areaToPos.get(v);
      if (ru == null || cv == null || ru === cv || cnt <= 0) continue;
      mat[ru][cv] += cnt;
      rowSums[ru] += cnt;
      colSums[cv] += cnt;
      if (mat[ru][cv] > maxCell) maxCell = mat[ru][cv];
      if (ru > cv) {
        lowerCount += cnt;
        lowerEdges++;
      } else {
        upperCount += cnt;
        upperEdges++;
      }
    }

    // Determine focused row/col from hover or click lock
    let focusCellR = null;
    let focusCellC = null;
    let focusAreaPos = null;
    if (hovId && hovId.startsWith("m3:mc:")) {
      const parts = hovId.slice(6).split(":");
      focusCellR = Number(parts[0]);
      focusCellC = Number(parts[1]);
    } else if (hovId && hovId.startsWith("m3:ml:")) {
      focusAreaPos = Number(hovId.slice(6));
    } else if (state.m3LockArea != null && areaToPos.has(state.m3LockArea)) {
      focusAreaPos = areaToPos.get(state.m3LockArea);
    } else if (crossAreaIdx != null && areaToPos.has(crossAreaIdx)) {
      focusAreaPos = areaToPos.get(crossAreaIdx);
    }

    // Compute square matrix grid geometry cleanly inside matrixBox (leave right room for -48° rotated col labels!)
    const footLegendH = 38;
    const labelL = Math.min(116, Math.max(82, Math.floor(matrixBox.w * 0.22)));
    const labelT = Math.min(96, Math.max(70, Math.floor(matrixBox.h * 0.145)));
    const padRightM = Math.min(54, Math.max(36, Math.round(labelT * 0.52)));
    const maxGridW = matrixBox.w - labelL - padRightM;
    const maxGridH = matrixBox.h - mHdrH - labelT - footLegendH - 8;
    const gridSize = Math.max(90, Math.min(maxGridW, maxGridH));
    const cell = gridSize / Math.max(1, N);
    const gx0 = matrixBox.x + labelL + Math.floor((maxGridW - gridSize) * 0.35);
    const gy0 = matrixBox.y + mHdrH + labelT + Math.floor((maxGridH - gridSize) * 0.35);

    // Subtle upper/lower triangle architectural framing
    ctx.fillStyle = pal.bandA;
    ctx.fillRect(gx0, gy0, gridSize, gridSize);

    // Highlight active row & column guide bands before cells
    if (focusCellR != null && focusCellC != null) {
      ctx.fillStyle = pal.isDark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.055)";
      ctx.fillRect(gx0, gy0 + focusCellR * cell, gridSize, cell);
      ctx.fillRect(gx0 + focusCellC * cell, gy0, cell, gridSize);
    } else if (focusAreaPos != null) {
      const fCol = contColor(data, top18[focusAreaPos].cont, pal);
      ctx.fillStyle = hexA(fCol, pal.isDark ? 0.13 : 0.08);
      ctx.fillRect(gx0, gy0 + focusAreaPos * cell, gridSize, cell);
      ctx.fillRect(gx0 + focusAreaPos * cell, gy0, cell, gridSize);
    }

    const logMaxCell = Math.log1p(maxCell);

    // Draw 18x18 matrix cells
    for (let r = 0; r < N; r++) {
      const aR = top18[r];
      const rCol = contColor(data, aR.cont, pal);
      const cy = gy0 + r * cell;

      for (let c = 0; c < N; c++) {
        const cx = gx0 + c * cell;

        // Diagonal: area identity & avgDepth self-tile
        if (r === c) {
          ctx.fillStyle = hexA(rCol, pal.isDark ? 0.28 : 0.18);
          ctx.fillRect(cx + 0.5, cy + 0.5, cell - 1, cell - 1);
          ctx.strokeStyle = hexA(rCol, 0.72);
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(cx + 1.5, cy + 1.5);
          ctx.lineTo(cx + cell - 1.5, cy + cell - 1.5);
          ctx.stroke();
          continue;
        }

        const cnt = mat[r][c];
        if (cnt > 0) {
          const t = Math.log1p(cnt) / logMaxCell;
          const isExactHov = focusCellR === r && focusCellC === c;
          const isRelated =
            (focusCellR != null && (r === focusCellR || c === focusCellC)) ||
            (focusAreaPos != null && (r === focusAreaPos || c === focusAreaPos));
          const isDim = (focusCellR != null || focusAreaPos != null) && !isRelated;

          // Log-scale OKLCH intensity using source (importer) continent hue!
          const fillCol = oklchIntensity(rCol, isExactHov ? Math.min(1, t + 0.16) : t, pal.isDark, isDim ? 0.24 : 1);
          ctx.fillStyle = fillCol;
          ctx.fillRect(cx + 0.6, cy + 0.6, cell - 1.2, cell - 1.2);

          // Subtle crisp count inside sufficiently wide cells when focused or very dense
          if ((isExactHov || (isRelated && focusAreaPos != null && cell >= 18)) && cell >= 15) {
            ctx.fillStyle = t > 0.52 ? (pal.isDark ? "#0f172a" : "#ffffff") : pal.text;
            ctx.font = `${pal.weightMonoBold || 580} ${Math.min(9, Math.max(7, cell * 0.42)).toFixed(1)}px ${pal.fontMono}`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(cnt), cx + cell * 0.5, cy + cell * 0.5 + 0.4);
          }

          if (isExactHov) {
            ctx.strokeStyle = pal.text;
            ctx.lineWidth = 1.8;
            ctx.strokeRect(cx + 0.9, cy + 0.9, cell - 1.8, cell - 1.8);
          } else if (focusAreaPos != null && isRelated) {
            ctx.strokeStyle = r === focusAreaPos ? (pal.isDark ? "#fb923c" : "#ea580c") : (pal.isDark ? "#60a5fa" : "#2563eb");
            ctx.lineWidth = 1.1;
            ctx.strokeRect(cx + 0.7, cy + 0.7, cell - 1.4, cell - 1.4);
          }

          const aC = top18[c];
          const revCnt = mat[c][r];
          const sharePct = rowSums[r] > 0 ? ((cnt / rowSums[r]) * 100).toFixed(1) : "0.0";
          const triTag =
            r > c
              ? `<span style="color:${safeCssColor(pal.isDark ? "#4fd1b5" : "#0d7c66", "currentColor")};font-weight:700">▼ Lower Triangle</span> (downward DAG: L${aR.avgDepth} → L${aC.avgDepth})`
              : `<span style="color:${safeCssColor(pal.isDark ? "#f59e0b" : "#b45309", "currentColor")};font-weight:700">▲ Upper Triangle</span> (upward cross-layer bridge: L${aR.avgDepth} → L${aC.avgDepth})`;

          hits.push({
            id: `m3:mc:${r}:${c}`,
            kind: "mcell",
            r,
            c,
            x: cx,
            y: cy,
            w: cell,
            h: cell,
            enclosing: { id: "m3:matrix", x: gx0, y: gy0, w: gridSize, h: gridSize },
            tip: {
              title: `${aR.label} → ${aC.label}`,
              path: `Cross-domain directed import coupling (${cnt.toLocaleString()} edges)`,
              html:
                `<div><b>Mathlib.${escHtml(aR.label)}</b> imports <b>Mathlib.${escHtml(aC.label)}</b>: <b>${cnt.toLocaleString()}</b> file imports (<b>${sharePct}%</b> of ${escHtml(aR.label)}'s outgoing cross-area imports)</div>` +
                `<div style="margin-top:3px">${triTag}</div>` +
                `<div style="margin-top:3px;color:var(--text-sec)">Reverse direction (${escHtml(aC.label)} → ${escHtml(aR.label)}): <b>${revCnt.toLocaleString()}</b> imports</div>`,
            },
          });
        }
      }
    }

    // Crisp architectural matrix gridlines + diagonal axis rule
    ctx.strokeStyle = pal.borderSubtle;
    ctx.lineWidth = 0.6;
    for (let i = 0; i <= N; i++) {
      const p = Math.round(gx0 + i * cell) + 0.5;
      ctx.beginPath();
      ctx.moveTo(p, gy0);
      ctx.lineTo(p, gy0 + gridSize);
      ctx.stroke();

      const q = Math.round(gy0 + i * cell) + 0.5;
      ctx.beginPath();
      ctx.moveTo(gx0, q);
      ctx.lineTo(gx0 + gridSize, q);
      ctx.stroke();
    }
    ctx.strokeStyle = pal.borderStrong;
    ctx.lineWidth = 1;
    ctx.strokeRect(gx0 + 0.5, gy0 + 0.5, gridSize - 1, gridSize - 1);

    // Diagonal dashed separator highlighting Lower vs Upper triangle asymmetry
    ctx.save();
    ctx.strokeStyle = hexA(pal.textMuted, 0.45);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(gx0, gy0);
    ctx.lineTo(gx0 + gridSize, gy0 + gridSize);
    ctx.stroke();
    ctx.restore();

    // Helper for Area label hover tooltip (lists BOTH areas importing it and areas imported by it!)
    const buildAreaMatrixTip = (idx) => {
      const area = top18[idx];
      const importsList = [];
      const importedByList = [];
      for (let j = 0; j < N; j++) {
        if (j === idx) continue;
        if (mat[idx][j] > 0) importsList.push({ label: top18[j].label, cnt: mat[idx][j], cont: top18[j].cont });
        if (mat[j][idx] > 0) importedByList.push({ label: top18[j].label, cnt: mat[j][idx], cont: top18[j].cont });
      }
      importsList.sort((a, b) => b.cnt - a.cnt);
      importedByList.sort((a, b) => b.cnt - a.cnt);

      const fmtList = (arr, colHex) =>
        arr.length === 0
          ? `<span style="color:var(--text-muted)">none in top 18</span>`
          : arr
              .slice(0, 6)
              .map(
                (it) =>
                  `<span style="display:inline-block;margin:1px 4px 1px 0"><span style="color:${safeCssColor(colHex, "currentColor")};font-weight:700">${it.cnt}</span> ${escHtml(it.label)}</span>`
              )
              .join("");

      const orangeCol = safeCssColor(pal.isDark ? "#fb923c" : "#ea580c", "currentColor");
      const blueCol = safeCssColor(pal.isDark ? "#60a5fa" : "#2563eb", "currentColor");
      const contName = (data.continents && data.continents[area.cont] && data.continents[area.cont].label) || "";
      return {
        title: `Mathlib.${area.label} (Avg L${area.avgDepth})`,
        path: `${contName} · ${area.files.toLocaleString()} modules · Click label to pin/unpin`,
        html:
          `<div><span style="color:${orangeCol};font-weight:700">↑ Imports (${rowSums[idx].toLocaleString()}):</span> ${fmtList(importsList, orangeCol)}</div>` +
          `<div style="margin-top:4px"><span style="color:${blueCol};font-weight:700">↓ Imported by (${colSums[idx].toLocaleString()}):</span> ${fmtList(importedByList, blueCol)}</div>` +
          entBarHtml(area.ents, data, pal),
      };
    };

    // Row Labels (Left: Importer, Bedrock -> Apex)
    const lblFontSz = Math.max(7.8, Math.min(9.6, cell * 0.56));
    for (let r = 0; r < N; r++) {
      const a = top18[r];
      const cCol = contColor(data, a.cont, pal);
      const midY = gy0 + (r + 0.5) * cell;
      const isFocus = focusCellR === r || focusAreaPos === r;
      const isPeerOut = focusAreaPos != null && focusAreaPos !== r && mat[focusAreaPos][r] > 0;
      const isPeerIn = focusAreaPos != null && focusAreaPos !== r && mat[r][focusAreaPos] > 0;

      // Continent pip beside grid
      ctx.fillStyle = cCol;
      ctx.fillRect(gx0 - 6, midY - Math.min(4, cell * 0.34), 4, Math.min(8, cell * 0.68));

      ctx.font = `${isFocus || isPeerIn || isPeerOut ? (pal.weightBold || 700) : (pal.weightMedium || 550)} ${lblFontSz.toFixed(1)}px ${pal.fontSans}`;
      ctx.fillStyle = isFocus
        ? pal.text
        : isPeerIn
          ? pal.isDark
            ? "#60a5fa"
            : "#2563eb"
          : isPeerOut
            ? pal.isDark
              ? "#fb923c"
              : "#ea580c"
            : focusAreaPos != null || focusCellR != null
              ? pal.textMuted
              : pal.textMeta;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      const rowLabelW = Math.max(36, gx0 - matrixBox.x - 14);
      ctx.fillText(fitText(ctx, a.label, rowLabelW), gx0 - 9, midY + 0.3);

      const repPkg = (data.packages || []).find((pk) => pk.a === a.i);
      hits.push({
        id: `m3:ml:${r}`,
        kind: "mlabel",
        areaIdx: a.i,
        pos: r,
        fileIdx: repPkg ? repPkg.topFile : null,
        x: matrixBox.x + 4,
        y: gy0 + r * cell,
        w: gx0 - matrixBox.x - 4,
        h: cell,
        enclosing: { id: "m3:mrows", x: matrixBox.x + 4, y: gy0, w: gx0 - matrixBox.x - 4, h: gridSize },
        tip: buildAreaMatrixTip(r),
      });
    }

    // Column Labels (Top: Imported Dependency, rotated -48°)
    for (let c = 0; c < N; c++) {
      const a = top18[c];
      const cCol = contColor(data, a.cont, pal);
      const midX = gx0 + (c + 0.5) * cell;
      const isFocus = focusCellC === c || focusAreaPos === c;
      const isPeerOut = focusAreaPos != null && focusAreaPos !== c && mat[focusAreaPos][c] > 0;
      const isPeerIn = focusAreaPos != null && focusAreaPos !== c && mat[c][focusAreaPos] > 0;

      ctx.fillStyle = cCol;
      ctx.fillRect(midX - Math.min(4, cell * 0.34), gy0 - 6, Math.min(8, cell * 0.68), 4);

      ctx.save();
      ctx.translate(midX + 1, gy0 - 9);
      ctx.rotate(-0.84); // ~ -48°
      ctx.font = `${isFocus || isPeerIn || isPeerOut ? (pal.weightBold || 700) : (pal.weightMedium || 550)} ${lblFontSz.toFixed(1)}px ${pal.fontSans}`;
      ctx.fillStyle = isFocus
        ? pal.text
        : isPeerOut
          ? pal.isDark
            ? "#fb923c"
            : "#ea580c"
          : isPeerIn
            ? pal.isDark
              ? "#60a5fa"
              : "#2563eb"
            : focusAreaPos != null || focusCellC != null
              ? pal.textMuted
              : pal.textMeta;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(fitText(ctx, a.label, Math.max(46, labelT * 1.18)), 0, 0);
      ctx.restore();

      const repPkg = (data.packages || []).find((pk) => pk.a === a.i);
      hits.push({
        id: `m3:ml:${c}`,
        kind: "mlabel",
        areaIdx: a.i,
        pos: c,
        fileIdx: repPkg ? repPkg.topFile : null,
        x: gx0 + c * cell,
        y: matrixBox.y + mHdrH + 2,
        w: cell,
        h: gy0 - (matrixBox.y + mHdrH + 2),
        enclosing: { id: "m3:mcols", x: gx0, y: matrixBox.y + mHdrH + 2, w: gridSize, h: gy0 - (matrixBox.y + mHdrH + 2) },
        tip: buildAreaMatrixTip(c),
      });
    }

    // Matrix Footer: OKLCH Log-Scale Colorbar + Triangle Asymmetry Readout
    const mFootY = gy0 + gridSize + 8;
    if (mFootY + 22 <= matrixBox.y + matrixBox.h) {
      const ratio = upperCount > 0 ? (lowerCount / upperCount).toFixed(1) : "∞";
      ctx.fillStyle = pal.textMeta;
      ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(
        fitText(
          ctx,
          `▼ LOWER (DAG): ${lowerCount.toLocaleString()} (${lowerEdges}e) · ▲ UPPER: ${upperCount.toLocaleString()} (${upperEdges}e) · ${ratio}× ASYMMETRY`,
          matrixBox.w - 18
        ),
        matrixBox.x + 9,
        mFootY
      );

      // OKLCH log-scale ramp swatch bar
      const barY = mFootY + 14;
      const rampX = matrixBox.x + 9;
      const rampW = Math.min(130, matrixBox.w * 0.34);
      const sampleBase = contColor(data, 1, pal);
      const steps = 20;
      for (let i = 0; i < steps; i++) {
        ctx.fillStyle = oklchIntensity(sampleBase, i / (steps - 1), pal.isDark, 1);
        ctx.fillRect(rampX + (i / steps) * rampW, barY, rampW / steps + 0.6, 6);
      }
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(rampX, barY, rampW, 6);

      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(
        fitText(ctx, `LOG OKLCH (1 → ${maxCell}) · HUE = SOURCE CONTINENT`, matrixBox.w - rampW - 26),
        rampX + rampW + 7,
        barY + 3.5
      );
    }

    return {
      hitTest(mx, my) {
        // Explicit hits first (toggles, legend swatches, hub rows, matrix cells, area labels)
        for (let i = hits.length - 1; i >= 0; i--) {
          const it = hits[i];
          if (mx >= it.x && mx <= it.x + it.w && my >= it.y && my <= it.y + it.h) {
            return { ...it, anchor: { x: it.x, y: it.y, w: it.w, h: it.h } };
          }
        }
        // Depth-Stratified CodeRiver hitTest (enriched with exact L-stratum range & file count!)
        const rHit = riverCtrl.hitTest(mx, my);
        if (rHit && rHit.bucketIdx != null) {
          const [d0, d1] = binRanges[rHit.bucketIdx] || [0, 0];
          const fCnt = (dp.files && dp.files[rHit.bucketIdx]) || 0;
          const srName =
            rHit.seriesIdx != null && riverSeries[rHit.seriesIdx] ? ` · ${riverSeries[rHit.seriesIdx].label}` : "";
          return {
            ...rHit,
            enclosing: { id: "m3:river-plot", x: riverBox.x, y: riverBox.y, w: riverBox.w, h: riverBox.h },
            tip: {
              ...rHit.tip,
              title: `Depth Stratum L${d0}–L${d1}${srName}`,
              path: `${fCnt.toLocaleString()} .lean modules in stratum · Click stream to solo`,
            },
          };
        }
        return rHit;
      },
      onClick(hit) {
        if (!hit) return false;
        if (hit.kind === "toggle") {
          if (hit.action === "axis") {
            const nextVal = !showContinents;
            if (state.m3OptA !== undefined) state.m3OptA = nextVal;
            else state.optA = nextVal;
            state.m3SoloId = null;
          } else if (hit.action === "mode") {
            state.m3RiverMode = state.m3RiverMode === "normalized" ? "silhouette" : "normalized";
          }
          return true;
        }
        if (hit.kind === "river-leg" && hit.seriesId) {
          state.m3SoloId = state.m3SoloId === hit.seriesId ? null : hit.seriesId;
          return true;
        }
        if (hit.seriesId) {
          state.m3SoloId = state.m3SoloId === hit.seriesId ? null : hit.seriesId;
          return true;
        }
        if (hit.kind === "mlabel" && hit.areaIdx != null) {
          state.m3LockArea = state.m3LockArea === hit.areaIdx ? null : hit.areaIdx;
          return true;
        }
        // Hub rows (kind === "hub") return false so the host opens fileIdx straight in the VizDoc .lean Reader!
        return false;
      },
    };
  };

  // =========================================================================
  // PLATE M6: mathlib4 CONCENTRIC PHYLOGENETIC WHEEL
  //   Zoomable Area (36) -> Top 180 Packages (state.optA, default true) Ring Mandala
  //   Inner Cladogram: Root -> 6 Continents -> Areas -> Packages
  //   5 Synchronized Concentric Outer Trait Rings:
  //     R1: Continent / Area OKLCH identity band
  //     R2: Module / LOC mass spikes (log10(loc + 1))
  //     R3: Proof-to-Definition ratio (Thm+Lem amber/emerald vs Def+Str+Cls+Inst violet/cyan)
  //     R4: Transitive Watershed & Import Depth heat (maxWs + avgD)
  //     R5: PR Merge Churn beacons (log2(prs + 1) — violet/crimson hotspots)
  //   Hollow-Core Cross-Dependency Chords: top 90 at rest; blue=imported by, orange=imports on hover
  //   Widescreen Left & Right Telemetry Cards (w >= 920, y: 20..206)
  //   CRITICAL TOOLTIP INVARIANT: true radial wedge bbox anchor + opposite-margin dock below y=216!
  // =========================================================================
  M.phylo_mandala = function renderPhyloMandala(ctx, w, h, data, state, rawPal) {
    const pal = resolvePal(rawPal);
    state = state || {};

    ctx.fillStyle = pal.surface;
    ctx.fillRect(0, 0, w, h);

    const pkgMode = state.m6OptA !== undefined ? state.m6OptA !== false : state.optA !== false; // default true = rich 180-package wheel!
    const continents = data.continents || [];
    const allAreas = data.areas || [];
    const allPkgs = data.packages || [];
    const areaById = new Map(allAreas.map((a) => [a.i, a]));

    // Build hierarchical phylogenetic leaves: Continent (tier 0..5) -> Area -> [Packages or Area]
    const activeItems = pkgMode ? allPkgs.slice(0, 180) : allAreas.slice();
    if (activeItems.length === 0) {
      return { hitTest: () => null };
    }

    // Group items by Continent -> Area
    const contGroups = continents
      .map((c, ci) => {
        const cItems = activeItems.filter((it) => (pkgMode ? it.c === ci : it.cont === ci));
        if (cItems.length === 0) return null;
        const byArea = new Map();
        for (const it of cItems) {
          const ai = pkgMode ? it.a : it.i;
          if (!byArea.has(ai)) byArea.set(ai, []);
          byArea.get(ai).push(it);
        }
        const areaNodes = Array.from(byArea.entries())
          .map(([ai, items]) => {
            const aObj = areaById.get(ai) || { i: ai, label: String(ai), avgDepth: 0, loc: 0, cont: ci };
            items.sort((x, y) => (y.loc || 0) - (x.loc || 0));
            return { ai, area: aObj, items };
          })
          .sort((a, b) => (a.area.avgDepth || 0) - (b.area.avgDepth || 0) || (b.area.loc || 0) - (a.area.loc || 0));
        return { ci, cont: c, areaNodes, itemCount: cItems.length };
      })
      .filter(Boolean);

    // Geometry: leave crisp widescreen margins when w >= 920 so telemetry cards & docks NEVER crowd the disc
    const cx = w * 0.5;
    const cy = h * 0.492;
    const R = Math.min(w >= 920 ? w * 0.292 : w * 0.395, h * 0.405);

    const rCore = R * 0.125;
    const rCont = R * 0.205;
    const rArea = R * 0.335;
    const rLeaf = R * 0.450;

    // 5 Synchronized Concentric Quantitative Outer Trait Rings
    const r1In = R * 0.466, r1Out = R * 0.540; // R1: Continent / Area OKLCH identity band
    const r2In = R * 0.556, r2Out = R * 0.674; // R2: Module / LOC mass spikes (log10(loc + 1))
    const r3In = R * 0.690, r3Out = R * 0.778; // R3: Proof-to-Definition ratio split
    const r4In = R * 0.794, r4Out = R * 0.878; // R4: Transitive Watershed & Import Depth heat
    const r5In = R * 0.894, r5Out = R * 0.972; // R5: PR Merge Churn beacons (log2(prs + 1))

    // Compute normalized angular spans starting at -PI/2 (12 o'clock)
    const maxLogFiles = maxNum(activeItems, (it) => Math.log2((it.files || 1) + 1), 1);
    const itemWeight = (it) =>
      pkgMode
        ? 0.68 + 0.32 * (Math.log2((it.files || 1) + 1) / maxLogFiles)
        : 0.48 + 0.52 * (Math.log2((it.files || 1) + 1) / maxLogFiles);

    const totalWeight = activeItems.reduce((s, it) => s + itemWeight(it), 0);
    const contGap = contGroups.length > 1 ? 0.042 : 0;
    const totalAreaGaps = pkgMode
      ? contGroups.reduce((s, cg) => s + Math.max(0, cg.areaNodes.length - 1), 0)
      : 0;
    const areaGap = pkgMode ? Math.min(0.0085, 0.24 / Math.max(1, totalAreaGaps)) : 0;
    const usableRad = Math.max(0.5, Math.PI * 2 - contGap * contGroups.length - areaGap * totalAreaGaps);

    const leafByKey = new Map();
    const leafList = [];
    const areaArcs = [];
    const contArcs = [];

    let ang = -Math.PI / 2;
    for (const cg of contGroups) {
      const cA0 = ang;
      const baseContHex = pal.isDark ? cg.cont.dark : cg.cont.color;

      cg.areaNodes.forEach((an, aIdxInCont) => {
        const aA0 = ang;
        const areaTone = oklchAreaTone(baseContHex, aIdxInCont, cg.areaNodes.length, pal.isDark);

        an.items.forEach((it) => {
          const span = (itemWeight(it) / totalWeight) * usableRad;
          const a0 = ang;
          const a1 = ang + span;
          const aMid = (a0 + a1) * 0.5;
          const key = it.i;
          const repPkg = pkgMode ? null : allPkgs.find((pk) => pk.a === it.i);
          const leaf = {
            key,
            it,
            ci: cg.ci,
            cont: cg.cont,
            area: an.area,
            contCol: baseContHex,
            toneCol: areaTone,
            a0,
            a1,
            aMid,
            lx: cx + Math.cos(aMid) * rLeaf,
            ly: cy + Math.sin(aMid) * rLeaf,
            topFile: pkgMode ? it.topFile : repPkg ? repPkg.topFile : null,
          };
          leafByKey.set(key, leaf);
          leafList.push(leaf);
          ang = a1;
        });

        const aA1 = ang;
        areaArcs.push({
          ai: an.ai,
          area: an.area,
          ci: cg.ci,
          contCol: baseContHex,
          toneCol: areaTone,
          a0: aA0,
          a1: aA1,
          aMid: (aA0 + aA1) * 0.5,
          count: an.items.length,
        });

        if (pkgMode && aIdxInCont < cg.areaNodes.length - 1) {
          ang += areaGap;
        }
      });

      const cA1 = ang;
      contArcs.push({
        ci: cg.ci,
        cont: cg.cont,
        col: baseContHex,
        a0: cA0,
        a1: cA1,
        aMid: (cA0 + cA1) * 0.5,
        count: cg.itemCount,
      });
      ang += contGap;
    }

    // Parse active hovered leaf from state.hoverId
    const hovId = state.hoverId || null;
    let hovKey = null;
    const prefix = pkgMode ? "m6:p:" : "m6:a:";
    if (hovId && hovId.startsWith(prefix)) {
      const k = Number(hovId.slice(prefix.length));
      if (leafByKey.has(k)) hovKey = k;
    }

    // Collect directed dependency edges inside our active leaf set: [u, v, cnt] means u imports v
    const rawEdges = pkgMode ? data.pkgEdges || [] : data.areaEdges || [];
    const activeEdges = [];
    for (const e of rawEdges) {
      const u = e[0];
      const v = e[1];
      const cnt = e[2] || 0;
      if (u === v || cnt <= 0) continue;
      if (leafByKey.has(u) && leafByKey.has(v)) {
        activeEdges.push([u, v, cnt]);
      }
    }

    const hovOutPeers = new Map(); // hovKey imports peer -> cnt (orange)
    const hovInPeers = new Map(); // peer imports hovKey -> cnt (blue)
    if (hovKey != null) {
      for (const [u, v, cnt] of activeEdges) {
        if (u === hovKey) hovOutPeers.set(v, (hovOutPeers.get(v) || 0) + cnt);
        else if (v === hovKey) hovInPeers.set(u, (hovInPeers.get(u) || 0) + cnt);
      }
    }

    // Quantitative scaling maxima across active leaves
    const maxLogLoc = maxNum(leafList, (l) => Math.log10((l.it.loc || 0) + 1), 1);
    const maxLogWs = maxNum(leafList, (l) => Math.log10((l.it.maxWs || 0) + 1), 1);
    const maxDepth = Math.max(1, (data.stats && data.stats.maxDepth) || 181);
    const maxLogPr = maxNum(leafList, (l) => Math.log2((l.it.prs || 0) + 1), 1);

    // ── 1. SUBTLE CONCENTRIC ARCHITECTURAL GUIDE CIRCLES ────────────────────
    ctx.strokeStyle = pal.borderSubtle;
    ctx.lineWidth = 0.7;
    for (const rr of [rCore, rCont, rArea, rLeaf, r1Out, r2Out, r3Out, r4Out, r5Out]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    // 50% equilibrium dashed ring inside R3 (Proof vs Definition balance line)
    ctx.save();
    ctx.strokeStyle = hexA(pal.textMuted, 0.35);
    ctx.lineWidth = 0.65;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, (r3In + r3Out) * 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // ── 2. HOLLOW-CORE CROSS-DEPENDENCY CHORDS (Drawn cleanly inside rLeaf) ─
    const orangeChord = pal.isDark ? "#fb923c" : "#ea580c";
    const blueChord = pal.isDark ? "#60a5fa" : "#2563eb";

    if (hovKey != null) {
      const focusEdges = activeEdges
        .filter(([u, v]) => u === hovKey || v === hovKey)
        .sort((a, b) => a[2] - b[2]); // heaviest on top!
      const maxFocusW = maxNum(focusEdges, (e) => e[2], 1);
      const srcLeaf = leafByKey.get(hovKey);

      for (const [u, v, cnt] of focusEdges) {
        const isOut = u === hovKey; // hovKey imports v -> orange; u imports hovKey -> blue
        const otherLeaf = leafByKey.get(isOut ? v : u);
        if (!srcLeaf || !otherLeaf) continue;

        ctx.beginPath();
        ctx.moveTo(srcLeaf.lx, srcLeaf.ly);
        ctx.quadraticCurveTo(cx, cy, otherLeaf.lx, otherLeaf.ly);
        ctx.strokeStyle = isOut ? orangeChord : blueChord;
        ctx.globalAlpha = Math.min(0.86, 0.28 + (Math.log2(cnt + 1) / Math.log2(maxFocusW + 1)) * 0.58);
        ctx.lineWidth = Math.max(1.0, Math.min(4.2, 0.9 + (Math.log2(cnt + 1) / Math.log2(maxFocusW + 1)) * 3.1));
        ctx.stroke();

        // Crisp endpoint indicator dot on rLeaf
        ctx.globalAlpha = 0.92;
        ctx.fillStyle = isOut ? orangeChord : blueChord;
        ctx.beginPath();
        ctx.arc(otherLeaf.lx, otherLeaf.ly, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else {
      // Faint top 90 highways at rest
      const top90 = activeEdges.slice().sort((a, b) => b[2] - a[2]).slice(0, 90);
      const maxRestW = maxNum(top90, (e) => e[2], 1);
      for (const [u, v, cnt] of top90) {
        const la = leafByKey.get(u);
        const lb = leafByKey.get(v);
        if (!la || !lb) continue;
        ctx.beginPath();
        ctx.moveTo(la.lx, la.ly);
        ctx.quadraticCurveTo(cx, cy, lb.lx, lb.ly);
        ctx.strokeStyle = la.contCol;
        ctx.globalAlpha = pal.isDark ? 0.14 : 0.11;
        ctx.lineWidth = Math.max(0.65, Math.min(2.1, 0.6 + (Math.log2(cnt + 1) / Math.log2(maxRestW + 1)) * 1.4));
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // ── 3. INNER PHYLOGENETIC CLADOGRAM (Root -> 6 Continents -> Areas -> Leaves)
    for (const ca of contArcs) {
      const mx0 = cx + Math.cos(ca.aMid) * rCore;
      const my0 = cy + Math.sin(ca.aMid) * rCore;
      const mx1 = cx + Math.cos(ca.aMid) * rCont;
      const my1 = cy + Math.sin(ca.aMid) * rCont;

      ctx.beginPath();
      ctx.moveTo(mx0, my0);
      ctx.lineTo(mx1, my1);
      ctx.strokeStyle = hexA(ca.col, 0.72);
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Continent inner sector arc at rCont
      ctx.beginPath();
      ctx.arc(cx, cy, rCont, ca.a0, ca.a1);
      ctx.strokeStyle = hexA(ca.col, 0.78);
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    for (const aa of areaArcs) {
      const ca = contArcs.find((x) => x.ci === aa.ci);
      const ax = cx + Math.cos(aa.aMid) * rArea;
      const ay = cy + Math.sin(aa.aMid) * rArea;

      if (ca) {
        const sx = cx + Math.cos(aa.aMid) * rCont;
        const sy = cy + Math.sin(aa.aMid) * rCont;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ax, ay);
        ctx.strokeStyle = hexA(aa.contCol, hovKey != null ? 0.28 : 0.56);
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // Area bracket arc at rArea
      if (aa.a1 - aa.a0 > 0.004) {
        ctx.beginPath();
        ctx.arc(cx, cy, rArea, aa.a0, aa.a1);
        ctx.strokeStyle = hexA(aa.contCol, hovKey != null ? 0.35 : 0.72);
        ctx.lineWidth = pkgMode ? 1.8 : 2.1;
        ctx.stroke();
      }
    }

    // Spokes from rArea -> rLeaf for every active wedge
    for (const lf of leafList) {
      const isHov = hovKey === lf.key;
      const isPeer = hovKey != null && (hovOutPeers.has(lf.key) || hovInPeers.has(lf.key));
      const x0 = cx + Math.cos(lf.aMid) * rArea;
      const y0 = cy + Math.sin(lf.aMid) * rArea;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(lf.lx, lf.ly);
      ctx.strokeStyle = isHov
        ? pal.text
        : isPeer
          ? hovOutPeers.has(lf.key)
            ? orangeChord
            : blueChord
          : hexA(lf.contCol, hovKey != null ? 0.14 : 0.42);
      ctx.lineWidth = isHov ? 2.0 : isPeer ? 1.3 : 0.7;
      ctx.stroke();
    }

    // Central core architectural emblem (subtle translucent ring so chords stay legible)
    ctx.beginPath();
    ctx.arc(cx, cy, rCore * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = hexA(pal.surface, pal.isDark ? 0.82 : 0.86);
    ctx.fill();
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = pal.text;
    ctx.font = `${pal.weightMonoBold || 580} ${Math.max(8, Math.min(10.5, rCore * 0.27)).toFixed(1)}px ${pal.fontMono}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("mathlib4", cx, cy - 5);
    const shownPkgCount = Math.min(180, allPkgs.length);
    const totalAreaCount = allAreas.length;
    ctx.fillStyle = pal.textMuted;
    ctx.font = `${pal.weightMonoBold || 580} ${Math.max(7, Math.min(8.5, rCore * 0.21)).toFixed(1)}px ${pal.fontMono}`;
    ctx.fillText(pkgMode ? `${shownPkgCount} PKGS` : `${totalAreaCount} AREAS`, cx, cy + 7);

    // ── 4. 5 SYNCHRONIZED CONCENTRIC OUTER TRAIT RINGS ──────────────────────
    const drawAnnularSector = (rIn, rOut, a0, a1, fillStyle, strokeStyle, lineW) => {
      if (rOut <= rIn + 0.3 || a1 <= a0 + 0.0005) return;
      ctx.beginPath();
      ctx.arc(cx, cy, rOut, a0, a1);
      ctx.arc(cx, cy, rIn, a1, a0, true);
      ctx.closePath();
      if (fillStyle) {
        ctx.fillStyle = fillStyle;
        ctx.fill();
      }
      if (strokeStyle) {
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = lineW || 0.7;
        ctx.stroke();
      }
    };

    const padAng = pkgMode ? 0.0018 : 0.0045;

    for (const lf of leafList) {
      const it = lf.it;
      const isHov = hovKey === lf.key;
      const isPeerOut = hovKey != null && hovOutPeers.has(lf.key);
      const isPeerIn = hovKey != null && hovInPeers.has(lf.key);
      const isDim = hovKey != null && !isHov && !isPeerOut && !isPeerIn;

      const s0 = lf.a0 + Math.min(padAng, (lf.a1 - lf.a0) * 0.12);
      const s1 = lf.a1 - Math.min(padAng, (lf.a1 - lf.a0) * 0.12);

      ctx.save();
      if (isDim) ctx.globalAlpha = pal.isDark ? 0.24 : 0.22;

      // R1: Continent / Area OKLCH Identity Band (identity-preserving hover!)
      const r1Fill = isHov ? hoverShade(lf.contCol, pal.isDark) : lf.toneCol;
      drawAnnularSector(
        r1In,
        isHov ? r1Out + 1.5 : r1Out,
        s0,
        s1,
        r1Fill,
        isHov ? pal.text : pal.isDark ? "rgba(15,23,42,0.45)" : "rgba(255,255,255,0.55)",
        isHov ? 1.4 : 0.5
      );

      // R2: Module / LOC Mass Spikes (log10(loc + 1))
      const locFrac = Math.max(0.08, Math.log10((it.loc || 0) + 1) / maxLogLoc);
      const r2Top = r2In + locFrac * (r2Out - r2In);
      drawAnnularSector(r2In, r2Out, s0, s1, hexA(lf.contCol, pal.isDark ? 0.09 : 0.06), null);
      drawAnnularSector(
        r2In,
        r2Top,
        s0,
        s1,
        isHov ? hoverShade(lf.contCol, pal.isDark) : oklchIntensity(lf.contCol, 0.35 + locFrac * 0.62, pal.isDark, 0.92),
        isHov ? pal.text : null,
        1.1
      );

      // R3: Proof-to-Definition Ratio (Theorem+Lemma amber/emerald vs Def+Struct+Class+Instance violet/cyan)
      const ents = it.ents || [];
      const proofs = (ents[0] || 0) + (ents[1] || 0);
      const defs = (ents[2] || 0) + (ents[3] || 0) + (ents[4] || 0) + (ents[5] || 0);
      const pdTot = Math.max(1, proofs + defs);
      const proofFrac = proofs / pdTot;
      const r3Split = r3In + proofFrac * (r3Out - r3In);

      // Proof segment (inner half -> amber when theorem-heavy, emerald when lemma-heavy)
      const thmDominant = (ents[0] || 0) >= (ents[1] || 0);
      const proofCol = thmDominant
        ? pal.isDark
          ? "#f59e0b"
          : "#d97706"
        : pal.isDark
          ? "#34d399"
          : "#059669";
      // Definition/Typeclass segment (outer half -> cyan when class/def-heavy, violet when struct/inst-heavy)
      const classHeavy = (ents[4] || 0) + (ents[2] || 0) >= (ents[3] || 0) + (ents[5] || 0);
      const defCol = classHeavy
        ? pal.isDark
          ? "#38bdf8"
          : "#0891b2"
        : pal.isDark
          ? "#a78bfa"
          : "#7c3aed";

      if (proofFrac > 0.02) {
        drawAnnularSector(r3In, r3Split, s0, s1, proofCol, null);
      }
      if (proofFrac < 0.98) {
        drawAnnularSector(r3Split, r3Out, s0, s1, defCol, null);
      }

      // R4: Transitive Watershed & Import Depth Heat (avgD depth hue + maxWs radial blast spike)
      const avgD = pkgMode ? it.avgD || 0 : it.avgDepth || 0;
      const depthFrac = Math.min(1, avgD / maxDepth);
      const wsFrac = Math.log10((it.maxWs || 0) + 1) / maxLogWs;
      const depthCol = oklchDepthHeat(depthFrac, pal.isDark);
      // Full-band depth heat bed
      ctx.save();
      ctx.globalAlpha = isDim ? (pal.isDark ? 0.14 : 0.12) : pal.isDark ? 0.34 : 0.30;
      drawAnnularSector(r4In, r4Out, s0, s1, depthCol, null);
      ctx.restore();
      // Outward watershed blast-radius bar over depth bed
      const r4Spike = r4In + Math.max(0.08, wsFrac) * (r4Out - r4In);
      drawAnnularSector(r4In, r4Spike, s0, s1, depthCol, isHov ? pal.text : null, 1.0);

      // R5: PR Merge Churn Beacons (log2(prs + 1) — violet -> crimson hotspots!)
      const churnFrac = Math.min(1, Math.log2((it.prs || 0) + 1) / maxLogPr);
      const churnCol = oklchChurnHeat(churnFrac, pal.isDark);
      const r5Top = r5In + Math.max(0.14, churnFrac) * (r5Out - r5In);
      drawAnnularSector(r5In, r5Out, s0, s1, pal.isDark ? "rgba(255,255,255,0.035)" : "rgba(15,23,42,0.03)", null);
      drawAnnularSector(r5In, r5Top, s0, s1, churnCol, isHov ? pal.text : null, 1.0);

      // Crimson hotspot cap tick for top PR churn nodes
      if (churnFrac >= 0.78) {
        drawAnnularSector(r5Out - 2.2, r5Out + 1.5, s0, s1, pal.isDark ? "#fb7185" : "#dc2626", null);
      }

      // Full-wedge crisp focus outline across R1..R5 when hovered or connected peer!
      if (isHov) {
        drawAnnularSector(r1In - 1, r5Out + 2, lf.a0, lf.a1, null, pal.text, 1.8);
      } else if (isPeerOut || isPeerIn) {
        drawAnnularSector(r1In, r5Out, lf.a0, lf.a1, null, isPeerOut ? orangeChord : blueChord, 1.1);
      }

      ctx.restore();
    }

    // ── 5. COLLISION-FREE PERIMETER CALLOUT LABELS ──────────────────────────
    const panelW = w >= 920 ? Math.min(236, Math.max(176, Math.floor(cx - R - 66))) : 0;
    const leftGuardX = w >= 920 ? 14 + panelW + 10 : 8;
    const rightGuardX = w >= 920 ? w - 14 - panelW - 10 : w - 8;

    const placedLbls = [];
    const labelArcs = areaArcs.slice().sort((a, b) => (b.a1 - b.a0) - (a.a1 - a.a0));

    for (const aa of labelArcs) {
      if (aa.a1 - aa.a0 < 0.045) continue;
      const lr = r5Out + 11;
      const lx = cx + Math.cos(aa.aMid) * lr;
      const ly = cy + Math.sin(aa.aMid) * lr;
      const rightSide = Math.cos(aa.aMid) >= 0;

      // Avoid top/bottom overflow and avoid intruding into widescreen cards (y < 216)
      if (ly < 16 || ly > h - 26) continue;
      const maxXAvail = rightSide
        ? (ly < 214 ? rightGuardX : w - 10) - (lx + 5)
        : (lx - 5) - (ly < 214 ? leftGuardX : 10);
      if (maxXAvail < 34) continue;
      if (placedLbls.some((p) => p.rightSide === rightSide && Math.abs(p.y - ly) < 12.5)) continue;
      placedLbls.push({ y: ly, rightSide });

      // Crisp radial leader tick
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(aa.aMid) * (r5Out + 2), cy + Math.sin(aa.aMid) * (r5Out + 2));
      ctx.lineTo(lx, ly);
      ctx.strokeStyle = aa.contCol;
      ctx.lineWidth = 1.1;
      ctx.stroke();

      ctx.fillStyle = pal.text;
      ctx.font = `${pal.weightBold || 700} 9px ${pal.fontSans}`;
      ctx.textAlign = rightSide ? "left" : "right";
      ctx.textBaseline = "middle";
      const lblTxt = pkgMode ? `${aa.area.label} (${aa.count})` : aa.area.label;
      ctx.fillText(fitText(ctx, lblTxt, maxXAvail), lx + (rightSide ? 4 : -4), ly);
    }

    // ── 6. WIDESCREEN LEFT & RIGHT TELEMETRY CARDS (w >= 920, y: 20..206) ──
    if (w >= 920) {
      const cardY = 20;
      const cardH = 186; // y: 20..206 exact!

      // Left Card: 5-Ring Key
      const lx = 14;
      drawSquareFrame(ctx, lx, cardY, panelW, cardH, pal);
      drawPanelHeader(ctx, lx, cardY, panelW, 20, "5 CONCENTRIC TRAIT RINGS", "", pal);

      const ringDesc = [
        { num: "R1", col: contColor(data, 1, pal), name: "Domain OKLCH Identity", sub: "Continent hue · Area shade" },
        { num: "R2", col: contColor(data, 0, pal), name: "LOC Mass Spikes", sub: "log₁₀(LOC + 1) radial bar" },
        { num: "R3", col: pal.isDark ? "#f59e0b" : "#d97706", col2: pal.isDark ? "#a78bfa" : "#7c3aed", name: "Proof / Def Split", sub: "Thm+Lem vs Def+Str+Cls+Inst" },
        { num: "R4", col: oklchDepthHeat(0.68, pal.isDark), name: "Depth & Watershed", sub: "avgD thermal + maxWs spike" },
        { num: "R5", col: oklchChurnHeat(0.88, pal.isDark), name: "PR Churn Beacons", sub: "log₂(PRs + 1) violet→crimson" },
      ];

      ringDesc.forEach((rd, idx) => {
        const ry = cardY + 26 + idx * 26.5;
        if (rd.col2) {
          ctx.fillStyle = rd.col;
          ctx.fillRect(lx + 10, ry + 2, 5, 10);
          ctx.fillStyle = rd.col2;
          ctx.fillRect(lx + 15, ry + 2, 5, 10);
        } else {
          ctx.fillStyle = rd.col;
          ctx.fillRect(lx + 10, ry + 2, 10, 10);
        }
        ctx.fillStyle = pal.text;
        ctx.font = `${pal.weightBold || 700} 9.5px ${pal.fontSans}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(fitText(ctx, `${rd.num} · ${rd.name}`, panelW - 34), lx + 25, ry);
        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightMonoNormal || 400} 8.2px ${pal.fontMono}`;
        ctx.fillText(fitText(ctx, rd.sub, panelW - 34), lx + 25, ry + 12);
      });

      // Subtle hairline + Chords mini key along bottom of Left Card
      ctx.strokeStyle = pal.borderSubtle;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(lx + 8, cardY + cardH - 20.5);
      ctx.lineTo(lx + panelW - 8, cardY + cardH - 20.5);
      ctx.stroke();
      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoBold || 580} 7.8px ${pal.fontMono}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.fillText(fitText(ctx, "CHORDS: BLUE IMPORTED BY · ORANGE IMPORTS", panelW - 18), lx + 10, cardY + cardH - 6);

      // Right Card: Whole-Library Fingerprint at rest / Focused Package or Area Breakdown on hover
      const rx = w - panelW - 14;
      const hovLeaf = hovKey != null ? leafByKey.get(hovKey) : null;
      drawSquareFrame(ctx, rx, cardY, panelW, cardH, pal, hovLeaf ? hovLeaf.contCol : null);
      drawPanelHeader(
        ctx,
        rx,
        cardY,
        panelW,
        20,
        hovLeaf ? (pkgMode ? "FOCUSED PACKAGE PROFILE" : "FOCUSED AREA PROFILE") : "WHOLE-LIBRARY FINGERPRINT",
        "",
        pal
      );

      if (hovLeaf) {
        const it = hovLeaf.it;
        const ents = it.ents || [];
        const proofs = (ents[0] || 0) + (ents[1] || 0);
        const defs = (ents[2] || 0) + (ents[3] || 0) + (ents[4] || 0) + (ents[5] || 0);
        const proofPct = Math.round((proofs / Math.max(1, proofs + defs)) * 100);
        const avgD = pkgMode ? it.avgD || 0 : it.avgDepth || 0;
        const inTot = Array.from(hovInPeers.values()).reduce((s, v) => s + v, 0);
        const outTot = Array.from(hovOutPeers.values()).reduce((s, v) => s + v, 0);

        ctx.fillStyle = hovLeaf.contCol;
        ctx.fillRect(rx + 10, cardY + 28, 3, 24);
        ctx.fillStyle = pal.text;
        ctx.font = `${pal.weightBold || 700} 11px ${pal.fontSans}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(fitText(ctx, pkgMode ? it.id : `Mathlib.${it.label}`, panelW - 26), rx + 18, cardY + 27);
        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightMonoBold || 580} 8.2px ${pal.fontMono}`;
        ctx.fillText(
          fitText(ctx, `${hovLeaf.cont.short} · ${it.files.toLocaleString()} modules`, panelW - 26),
          rx + 18,
          cardY + 41
        );

        const bars = [
          {
            lbl: `LOC: ${fmtK(it.loc)} (${fmtK(it.decls)} decls)`,
            frac: Math.log10((it.loc || 0) + 1) / maxLogLoc,
            col: hovLeaf.contCol,
          },
          {
            lbl: `Proofs ${proofPct}% (${fmtK(proofs)} vs ${fmtK(defs)} def)`,
            frac: proofPct / 100,
            col: pal.isDark ? "#f59e0b" : "#d97706",
            bgCol: pal.isDark ? "#a78bfa" : "#7c3aed",
          },
          {
            lbl: `Depth L${avgD} · Ws ${fmtK(it.maxWs)}`,
            frac: Math.log10((it.maxWs || 0) + 1) / maxLogWs,
            col: oklchDepthHeat(Math.min(1, avgD / maxDepth), pal.isDark),
          },
          {
            lbl: `PR Churn: ${(it.prs || 0).toLocaleString()} touches`,
            frac: Math.log2((it.prs || 0) + 1) / maxLogPr,
            col: oklchChurnHeat(Math.min(1, Math.log2((it.prs || 0) + 1) / maxLogPr), pal.isDark),
          },
          {
            lbl: `Chords: ↓${inTot} in · ↑${outTot} out`,
            frac: Math.min(1, (hovInPeers.size + hovOutPeers.size) / 24),
            col: inTot >= outTot ? blueChord : orangeChord,
          },
        ];

        const bw = panelW - 20;
        bars.forEach((b, bi) => {
          const by = cardY + 59 + bi * 24;
          ctx.fillStyle = pal.textMeta;
          ctx.font = `${pal.weightMonoBold || 580} 8.2px ${pal.fontMono}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "top";
          ctx.fillText(fitText(ctx, b.lbl, bw), rx + 10, by);
          ctx.fillStyle = b.bgCol ? hexA(b.bgCol, 0.45) : pal.borderSubtle;
          ctx.fillRect(rx + 10, by + 12, bw, 5);
          ctx.fillStyle = b.col;
          ctx.fillRect(rx + 10, by + 12, Math.max(2, bw * Math.max(0, Math.min(1, b.frac))), 5);
        });
      } else {
        const st = data.stats || {};
        ctx.fillStyle = pal.text;
        ctx.font = `${pal.weightMonoBold || 580} 10px ${pal.fontMono}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(
          fitText(ctx, `${(st.files || 9355).toLocaleString()} FILES · ${fmtK(st.loc || 0)} LOC`, panelW - 20),
          rx + 10,
          cardY + 27
        );
        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightMonoBold || 580} 8.2px ${pal.fontMono}`;
        ctx.fillText(
          fitText(
            ctx,
            `${fmtK(st.decls || 0)} DECLS · ${(st.totalPrs || 0).toLocaleString()} PRS · L0–L${maxDepth}`,
            panelW - 20
          ),
          rx + 10,
          cardY + 41
        );

        // 6 Continent LOC share horizontal micro-bars
        const cLocs = continents.map((c, ci) => ({
          c,
          ci,
          loc: allAreas.filter((a) => a.cont === ci).reduce((s, a) => s + (a.loc || 0), 0),
        }));
        const maxCLoc = maxNum(cLocs, (x) => x.loc, 1);
        const bw = panelW - 20;

        cLocs.forEach((x, idx) => {
          const by = cardY + 59 + idx * 17;
          const col = pal.isDark ? x.c.dark : x.c.color;
          ctx.fillStyle = pal.textMeta;
          ctx.font = `${pal.weightMedium || 550} 8px ${pal.fontSans}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "top";
          ctx.fillText(fitText(ctx, x.c.short, bw - 40), rx + 10, by);
          ctx.fillStyle = pal.textMuted;
          ctx.font = `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`;
          ctx.textAlign = "right";
          ctx.fillText(`${fmtK(x.loc)}L`, rx + panelW - 10, by);

          ctx.fillStyle = pal.borderSubtle;
          ctx.fillRect(rx + 10, by + 10.5, bw, 3.5);
          ctx.fillStyle = col;
          ctx.fillRect(rx + 10, by + 10.5, Math.max(2, (x.loc / maxCLoc) * bw), 3.5);
        });

        // Whole-library Proof vs Def summary strip along bottom of Right Card
        ctx.strokeStyle = pal.borderSubtle;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(rx + 8, cardY + cardH - 20.5);
        ctx.lineTo(rx + panelW - 8, cardY + cardH - 20.5);
        ctx.stroke();
        const stEnts = st.ents || [];
        const totPrf = (stEnts[0] || 0) + (stEnts[1] || 0);
        const totDef = (stEnts[2] || 0) + (stEnts[3] || 0) + (stEnts[4] || 0) + (stEnts[5] || 0);
        const prfPct = Math.round((totPrf / Math.max(1, totPrf + totDef)) * 100);
        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";
        ctx.fillText(
          fitText(ctx, `LIBRARY RATIO: ${prfPct}% PROOF / ${100 - prfPct}% DEF+INST`, panelW - 18),
          rx + 10,
          cardY + cardH - 6
        );
      }
    }

    // Subtle bottom-center mode pill (Top Packages <-> All Areas toggle synced with state.m6OptA / state.optA)
    const pillLabel = pkgMode
      ? `RING GRANULARITY: TOP ${shownPkgCount} PACKAGES ⇄ ${totalAreaCount} AREAS`
      : `RING GRANULARITY: ${totalAreaCount} AREAS ⇄ TOP ${shownPkgCount} PACKAGES`;
    ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
    const pillW = ctx.measureText(pillLabel).width + 16;
    const pillH = 16;
    const pillX = Math.round(cx - pillW * 0.5);
    const pillY = h - pillH - 8;
    ctx.fillStyle = pal.surfaceRaised;
    ctx.fillRect(pillX, pillY, pillW, pillH);
    ctx.strokeStyle = pal.borderStrong;
    ctx.lineWidth = 1;
    ctx.strokeRect(pillX + 0.5, pillY + 0.5, pillW - 1, pillH - 1);
    ctx.fillStyle = pal.textMeta;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(pillLabel, cx, pillY + pillH * 0.5 + 0.5);

    const pillRect = { x: pillX, y: pillY, w: pillW, h: pillH };

    // ── 7. EXACT RADIAL HITTEST WITH POINTER-EXCLUSION + OPPOSITE-MARGIN DOCK
    const rHitIn = rArea;
    const rHitOut = r5Out + 12;

    return {
      hitTest(mx, my) {
        // Check bottom-center granularity toggle pill first
        if (mx >= pillRect.x && mx <= pillRect.x + pillRect.w && my >= pillRect.y && my <= pillRect.y + pillRect.h) {
          return {
            id: "m6:tog:granularity",
            kind: "granularity",
            anchor: { ...pillRect },
            dock: {
              id: "m6-dock-R",
              side: "right",
              y: w >= 920 ? 216 : 20,
            },
            tip: {
              title: "Switch Radial Ring Granularity (optA)",
              path: "Click to toggle between 180 Packages and 36 Mathematical Areas",
              html: `Currently showing <b>${pkgMode ? "Top 180 Packages" : "All 36 Mathematical Areas"}</b> with 5 synchronized concentric trait rings.`,
            },
          };
        }

        const dx = mx - cx;
        const dy = my - cy;
        const dist = Math.hypot(dx, dy);
        if (dist < rHitIn || dist > rHitOut) return null;

        let a = Math.atan2(dy, dx);
        if (a < -Math.PI / 2) a += Math.PI * 2;

        for (const lf of leafList) {
          if (a >= lf.a0 && a <= lf.a1) {
            // Compute TRUE radial wedge bounding box over corners + any cardinal extrema inside [a0, a1]
            const sampleAngles = [lf.a0, lf.a1];
            for (const card of [-Math.PI / 2, 0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
              if (card > lf.a0 && card < lf.a1) sampleAngles.push(card);
            }
            let minX = Infinity;
            let maxX = -Infinity;
            let minY = Infinity;
            let maxY = -Infinity;
            for (const sa of sampleAngles) {
              const ca = Math.cos(sa);
              const saY = Math.sin(sa);
              for (const rr of [rHitIn, rHitOut]) {
                const px = cx + ca * rr;
                const py = cy + saY * rr;
                if (px < minX) minX = px;
                if (px > maxX) maxX = px;
                if (py < minY) minY = py;
                if (py > maxY) maxY = py;
              }
            }
            minX -= 4;
            minY -= 4;
            maxX += 4;
            maxY += 4;

            const onRightHalf = Math.cos(lf.aMid) >= 0;
            const it = lf.it;
            const ents = it.ents || [];
            const proofs = (ents[0] || 0) + (ents[1] || 0);
            const defs = (ents[2] || 0) + (ents[3] || 0) + (ents[4] || 0) + (ents[5] || 0);
            const ratio = (proofs / Math.max(1, defs)).toFixed(1);
            const avgD = pkgMode ? it.avgD || 0 : it.avgDepth || 0;

            // Summarize direct dependency peers for this hovered wedge
            const outPeers = [];
            const inPeers = [];
            for (const [u, v, cnt] of activeEdges) {
              if (u === lf.key) {
                const pl = leafByKey.get(v);
                if (pl) outPeers.push({ name: pkgMode ? pl.it.id : pl.it.label, cnt });
              } else if (v === lf.key) {
                const pl = leafByKey.get(u);
                if (pl) inPeers.push({ name: pkgMode ? pl.it.id : pl.it.label, cnt });
              }
            }
            outPeers.sort((x, y) => y.cnt - x.cnt);
            inPeers.sort((x, y) => y.cnt - x.cnt);

            const peerLine = (arr, col, arrow, lbl) => {
              if (arr.length === 0) return "";
              const top3 = arr
                .slice(0, 3)
                .map((p) => `${escHtml(p.name)} (${p.cnt})`)
                .join(", ");
              return `<div style="margin-top:2px;font-size:11px"><span style="color:${safeCssColor(col, "currentColor")};font-weight:700">${arrow} ${lbl} (${arr.length}):</span> ${top3}</div>`;
            };

            const res = {
              id: `${prefix}${lf.key}`,
              kind: pkgMode ? "pkg" : "area",
              anchor: { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
              preferSide: onRightHalf ? "left" : "right",
              dock: {
                id: onRightHalf ? "m6-dock-L" : "m6-dock-R",
                side: onRightHalf ? "left" : "right",
                y: w >= 920 ? 216 : 20,
              },
              tip: {
                title: pkgMode ? it.id : `Mathlib.${it.label}`,
                path: `${lf.cont.label} · ${it.files.toLocaleString()} modules · Avg depth L${avgD}`,
                html:
                  `<div><b>${(it.loc || 0).toLocaleString()} LOC</b> · <b>${(it.decls || 0).toLocaleString()}</b> decls · ` +
                  `Proof/Def: <b>${ratio}×</b> · Watershed: <b>${(it.maxWs || 0).toLocaleString()}</b> · <b>${(it.prs || 0).toLocaleString()}</b> PRs</div>` +
                  peerLine(inPeers, blueChord, "↓", "Imported by") +
                  peerLine(outPeers, orangeChord, "↑", "Imports") +
                  entBarHtml(it.ents, data, pal),
              },
            };

            // On package hits (and area landmark fallback), include fileIdx for real VizDoc .lean Retina preview!
            if (lf.topFile != null) {
              res.fileIdx = lf.topFile;
            }
            return res;
          }
        }
        return null;
      },
      onClick(hit) {
        if (!hit) return false;
        if (hit.kind === "granularity") {
          const nextVal = !pkgMode;
          if (state.m6OptA !== undefined) state.m6OptA = nextVal;
          else state.optA = nextVal;
          return true;
        }
        // Package/Area hits with fileIdx return false so host opens the landmark .lean file in VizDoc Reader!
        return false;
      },
    };
  };
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
