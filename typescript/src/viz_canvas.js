// VizCanvas — Shared Canvas2D Primitives, Perceptual OKLCH Color Math,
// WCAG 2.1 Contrast Helpers, and Structured TooltipSpec Renderer.
//
// Zero-runtime-dependency ES2020 library shared across Deep Code & Lean Viz Atlas,
// Mathlib4 Atlas, CodeRiver, and future metabrowser / npm consumers.
//
// Enforces docs/design-principles.md invariants by construction:
//   - §5 Identity-Preserving Hover: OKLCH hoverColor() darkens in Light theme and
//     lifts in Dark theme with modest chroma boost while keeping hue strictly invariant.
//   - §6 Architectural Geometry: pixel-aligned 0.5px square frames (drawCrispRect)
//     and semantic rounded filter pills (drawPill).
//   - §7 OKLCH Color System: exact Björn Ottosson sRGB <-> OKLab <-> OKLCH conversions
//     with sRGB chroma-bisection gamut clamping that preserves lightness and hue.
//   - Safe-by-construction TooltipSpec: every string escaped via escHtml() and every
//     color validated against a strict CSS color allowlist via safeCssColor().
//
// Exports cleanly as window.VizCanvas in browsers and module.exports in Node
// without polluting globalThis.

(function () {
  "use strict";

  const DEFAULT_FALLBACK_COLOR = "#64748b";
  const DEFAULT_DARK_INK = "#0f172a";
  const DEFAULT_LIGHT_INK = "#ffffff";

  // ── Numeric & Byte Helpers ────────────────────────────────────────────────

  function clamp(v, lo, hi) {
    if (!Number.isFinite(v)) return lo;
    return v < lo ? lo : v > hi ? hi : v;
  }

  function clamp01(v) {
    return clamp(v, 0, 1);
  }

  function byteToHex(b) {
    const n = Math.round(clamp(b, 0, 255));
    return n < 16 ? "0" + n.toString(16) : n.toString(16);
  }

  function normalizeHue(h) {
    if (!Number.isFinite(h)) return 0;
    const mod = ((h % 360) + 360) % 360;
    return mod >= 360 ? 0 : mod;
  }

  // ── Perceptual OKLCH Color Math (Björn Ottosson OKLab Matrices) ───────────

  const RE_HEX_STRICT = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

  /**
   * Parse a CSS hex color (#rgb, #rgba, #rrggbb, #rrggbbaa) into integer sRGB
   * channels `r, g, b` in [0, 255] and alpha `a` in [0, 1]. Returns null on invalid input.
   */
  function parseHex(hex) {
    if (typeof hex !== "string") return null;
    const s = hex.trim();
    if (!RE_HEX_STRICT.test(s)) return null;
    const body = s.slice(1);
    if (body.length === 3 || body.length === 4) {
      const r = parseInt(body[0] + body[0], 16);
      const g = parseInt(body[1] + body[1], 16);
      const b = parseInt(body[2] + body[2], 16);
      const a = body.length === 4 ? parseInt(body[3] + body[3], 16) / 255 : 1;
      return { r, g, b, a };
    }
    const r = parseInt(body.slice(0, 2), 16);
    const g = parseInt(body.slice(2, 4), 16);
    const b = parseInt(body.slice(4, 6), 16);
    const a = body.length === 8 ? parseInt(body.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }

  /** Convert normalized sRGB channel [0, 1] to linear-light sRGB [0, 1]. */
  function srgbToLinear(c01) {
    const c = clamp01(c01);
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  /** Convert linear-light sRGB channel [0, 1] to gamma-encoded sRGB [0, 1]. */
  function linearToSrgb(x) {
    const c = clamp01(x);
    return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }

  /**
   * Convert sRGB channels (`r, g, b` in [0, 255]) to perceptual OKLCH
   * (`L` in [0, 1], `C` >= 0, `h` in [0, 360)).
   */
  function srgbToOklch(r, g, b) {
    const rl = srgbToLinear(clamp(r, 0, 255) / 255);
    const gl = srgbToLinear(clamp(g, 0, 255) / 255);
    const bl = srgbToLinear(clamp(b, 0, 255) / 255);

    const l = Math.cbrt(0.4122214708 * rl + 0.5363325363 * gl + 0.0514459929 * bl);
    const m = Math.cbrt(0.2119034982 * rl + 0.6806995451 * gl + 0.1073969566 * bl);
    const s = Math.cbrt(0.0883024619 * rl + 0.2817188376 * gl + 0.6299787005 * bl);

    const L = clamp01(0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s);
    const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    const bv = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;

    const rawC = Math.hypot(a, bv);
    if (rawC < 1e-7) {
      return { L, C: 0, h: 0 };
    }
    const h = normalizeHue((Math.atan2(bv, a) * 180) / Math.PI);
    return { L, C: rawC, h };
  }

  /** Convenience helper: parse hex and convert to OKLCH, or null on invalid hex. */
  function hexToOklch(hex) {
    const parsed = parseHex(hex);
    if (!parsed) return null;
    return srgbToOklch(parsed.r, parsed.g, parsed.b);
  }

  function oklchToLinearSrgb(L, C, hDeg) {
    const hRad = (hDeg * Math.PI) / 180;
    const a = C * Math.cos(hRad);
    const bv = C * Math.sin(hRad);

    const l_ = L + 0.3963377774 * a + 0.2158037573 * bv;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * bv;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * bv;

    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;

    return {
      r: +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      b: -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    };
  }

  function inLinearSrgbGamut(rgb) {
    const eps = 1e-6;
    return (
      rgb.r >= -eps &&
      rgb.r <= 1 + eps &&
      rgb.g >= -eps &&
      rgb.g <= 1 + eps &&
      rgb.b >= -eps &&
      rgb.b <= 1 + eps
    );
  }

  function formatHexAlpha(baseHex, a) {
    if (a == null || !Number.isFinite(a)) return baseHex;
    const alphaByte = Math.round(clamp01(a) * 255);
    return alphaByte >= 255 ? baseHex : baseHex + byteToHex(alphaByte);
  }

  function formatAlpha(a) {
    const c = clamp01(a);
    if (c < 1e-6) return "0";
    if (c >= 1) return "1";
    return c.toFixed(6).replace(/\.?0+$/, "");
  }

  /**
   * Convert perceptual OKLCH (`L` in [0, 1], `C` >= 0, `h` in degrees, optional `a` in [0, 1])
   * to a gamut-clamped `#rrggbb` (or `#rrggbbaa` when `a < 1`) hex string.
   * Out-of-gamut colors are chroma-bisected into the sRGB gamut so lightness `L`
   * and hue `h` stay strictly preserved.
   */
  function oklchToHex(L, C, h, a) {
    const safeL = Number.isFinite(L) ? clamp01(L) : 0.5;
    const safeC = Number.isFinite(C) && C > 0 ? C : 0;
    const safeH = normalizeHue(h);

    if (safeL <= 0) return formatHexAlpha("#000000", a);
    if (safeL >= 1) return formatHexAlpha("#ffffff", a);

    // Max sRGB OKLCH chroma across [0,1]^3 is ~0.322; capping at 0.5 avoids float
    // overflow and guarantees < 3e-8 precision over 24 bisection iterations even for huge C.
    const clampedC = Math.min(safeC, 0.5);
    let rgb = oklchToLinearSrgb(safeL, clampedC, safeH);
    if (clampedC > 0 && !inLinearSrgbGamut(rgb)) {
      let lo = 0;
      let hi = clampedC;
      let best = oklchToLinearSrgb(safeL, 0, safeH);
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) * 0.5;
        const cand = oklchToLinearSrgb(safeL, mid, safeH);
        if (inLinearSrgbGamut(cand)) {
          lo = mid;
          best = cand;
        } else {
          hi = mid;
        }
      }
      rgb = best;
    }

    const r8 = Math.round(linearToSrgb(rgb.r) * 255);
    const g8 = Math.round(linearToSrgb(rgb.g) * 255);
    const b8 = Math.round(linearToSrgb(rgb.b) * 255);
    return formatHexAlpha("#" + byteToHex(r8) + byteToHex(g8) + byteToHex(b8), a);
  }

  /**
   * Convert a hex color and alpha in [0, 1] to a CSS `rgba(r,g,b,a)` string.
   * Always formats alpha in fixed decimal (never scientific notation) so output
   * composes cleanly with `safeCssColor`.
   */
  function hexWithAlpha(hex, alpha) {
    const parsed = parseHex(hex);
    const safeA = Number.isFinite(alpha) ? clamp01(alpha) : 1;
    if (!parsed) return `rgba(100,116,139,${formatAlpha(safeA)})`;
    const outA = parsed.a < 1 ? clamp01(parsed.a * safeA) : safeA;
    return `rgba(${parsed.r},${parsed.g},${parsed.b},${formatAlpha(outA)})`;
  }

  /**
   * Design Principle §5 — Identity-Preserving Hover in perceptual OKLCH space.
   *
   * - Light theme (`!isDark`): darkens lightness (`L' = clamp(L - 0.14, 0.14, 0.88)`,
   *   adapting upward for near-black colors `L < 0.28` to `clamp(L + 0.16, 0.28, 0.44)`)
   *   and modestly boosts chroma (`C' = min(C * 1.18, 0.34)`), keeping hue invariant.
   * - Dark theme (`isDark`): lifts lightness (`L' = clamp(L + 0.12, 0.28, 0.96)`,
   *   adapting downward for near-white colors `L > 0.88` to `max(0.74, L - 0.14)`)
   *   and modestly boosts chroma (`C' = min(C * 1.15, 0.34)`), keeping hue invariant.
   */
  function hoverColor(hex, isDark) {
    const parsed = parseHex(hex);
    if (!parsed) return isDark ? "#94a3b8" : "#475569";
    const { L, C, h } = srgbToOklch(parsed.r, parsed.g, parsed.b);
    let nextL;
    let nextC;
    if (isDark) {
      nextL = L > 0.88 ? Math.max(0.74, L - 0.14) : clamp(L + 0.12, 0.28, 0.96);
      nextC = Math.min(C * 1.15, 0.34);
    } else {
      nextL = L < 0.28 ? clamp(L + 0.16, 0.28, 0.44) : clamp(L - 0.14, 0.14, 0.88);
      nextC = Math.min(C * 1.18, 0.34);
    }
    return oklchToHex(nextL, nextC, h, parsed.a < 1 ? parsed.a : undefined);
  }

  // ── WCAG 2.1 Relative Luminance, Contrast Ratio & Readable Ink ────────────

  /**
   * Compute WCAG 2.1 relative luminance in [0, 1] for a hex color.
   * Returns 0 for invalid hex strings.
   */
  function relativeLuminance(hex) {
    const parsed = parseHex(hex);
    if (!parsed) return 0;
    const r = srgbToLinear(parsed.r / 255);
    const g = srgbToLinear(parsed.g / 255);
    const b = srgbToLinear(parsed.b / 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  /**
   * Compute WCAG 2.1 contrast ratio in [1, 21] between two hex colors.
   * Returns 1 if either input is not a valid hex string.
   */
  function contrastRatio(hexA, hexB) {
    if (!parseHex(hexA) || !parseHex(hexB)) return 1;
    const lumA = relativeLuminance(hexA);
    const lumB = relativeLuminance(hexB);
    const lighter = Math.max(lumA, lumB);
    const darker = Math.min(lumA, lumB);
    return (lighter + 0.05) / (darker + 0.05);
  }

  /**
   * Pick whichever ink (`darkInk` or `lightInk`) achieves higher WCAG 2.1 contrast
   * against `bgHex`.
   */
  function pickReadableInk(bgHex, darkInk, lightInk) {
    const dark = typeof darkInk === "string" && parseHex(darkInk) ? darkInk.trim() : DEFAULT_DARK_INK;
    const light = typeof lightInk === "string" && parseHex(lightInk) ? lightInk.trim() : DEFAULT_LIGHT_INK;
    if (!parseHex(bgHex)) return dark;
    return contrastRatio(bgHex, dark) >= contrastRatio(bgHex, light) ? dark : light;
  }

  // ── CSS & HTML Safety Helpers ─────────────────────────────────────────────

  function escHtml(raw) {
    return String(raw == null ? "" : raw)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  const NUM_PCT = "[-+]?(?:\\d+\\.?\\d*|\\.\\d+)%?";
  const HUE_TOK = "[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:deg|rad|grad|turn)?";
  const RE_RGB_COMMA = new RegExp(
    `^rgba?\\(\\s*${NUM_PCT}\\s*,\\s*${NUM_PCT}\\s*,\\s*${NUM_PCT}(?:\\s*,\\s*${NUM_PCT})?\\s*\\)$`,
    "i"
  );
  const RE_RGB_SPACE = new RegExp(
    `^rgba?\\(\\s*${NUM_PCT}\\s+${NUM_PCT}\\s+${NUM_PCT}(?:\\s*\\/\\s*${NUM_PCT})?\\s*\\)$`,
    "i"
  );
  const RE_HSL_COMMA = new RegExp(
    `^hsla?\\(\\s*${HUE_TOK}\\s*,\\s*${NUM_PCT}\\s*,\\s*${NUM_PCT}(?:\\s*,\\s*${NUM_PCT})?\\s*\\)$`,
    "i"
  );
  const RE_HSL_SPACE = new RegExp(
    `^hsla?\\(\\s*${HUE_TOK}\\s+${NUM_PCT}\\s+${NUM_PCT}(?:\\s*\\/\\s*${NUM_PCT})?\\s*\\)$`,
    "i"
  );
  const RE_OKLCH = new RegExp(
    `^oklch\\(\\s*${NUM_PCT}\\s+${NUM_PCT}\\s+${HUE_TOK}(?:\\s*\\/\\s*${NUM_PCT})?\\s*\\)$`,
    "i"
  );
  const RE_CSS_VAR = /^var\(\s*--[a-zA-Z0-9_-]{1,48}\s*\)$/;
  const SAFE_NAMED_COLORS = new Set([
    "currentcolor",
    "transparent",
    "inherit",
    "black",
    "white",
    "gray",
    "grey",
    "silver",
    "red",
    "maroon",
    "orange",
    "yellow",
    "olive",
    "lime",
    "green",
    "aqua",
    "teal",
    "blue",
    "navy",
    "fuchsia",
    "purple",
  ]);

  function isAllowedCssColor(s) {
    if (typeof s !== "string") return false;
    if (!s || s.length > 64 || /[\x00-\x1f\x7f;{}'"`\\<>]/.test(s)) return false;
    if (SAFE_NAMED_COLORS.has(s.toLowerCase())) return true;
    return (
      RE_HEX_STRICT.test(s) ||
      RE_RGB_COMMA.test(s) ||
      RE_RGB_SPACE.test(s) ||
      RE_HSL_COMMA.test(s) ||
      RE_HSL_SPACE.test(s) ||
      RE_OKLCH.test(s) ||
      RE_CSS_VAR.test(s)
    );
  }

  /**
   * Strict allowlist validator for CSS colors (`#hex`, `rgb/rgba(...)`,
   * `hsl/hsla(...)`, `oklch(...)`, `var(--token)`, and safe CSS color keywords).
   * Rejects CSS injection, quotes, semicolons, `url()`, `expression()`, control
   * characters, and braces.
   */
  function safeCssColor(raw, fallback) {
    const fbCand = typeof fallback === "string" ? fallback.trim() : "";
    const fb = isAllowedCssColor(fbCand) ? fbCand : DEFAULT_FALLBACK_COLOR;
    if (typeof raw !== "string") return fb;
    const s = raw.trim();
    return isAllowedCssColor(s) ? s : fb;
  }

  // ── Structured TooltipSpec Renderer ───────────────────────────────────────

  const TONE_CLASS = Object.assign(Object.create(null), {
    neutral: "",
    accent: " is-accent",
    ok: " is-ok",
    warn: " is-warn",
    danger: " is-danger",
  });

  const TONE_VAR = Object.assign(Object.create(null), {
    neutral: "",
    accent: "var(--accent)",
    ok: "var(--ok)",
    warn: "var(--warn)",
    danger: "var(--danger)",
  });

  function normalizeTone(tone) {
    return typeof tone === "string" && Object.prototype.hasOwnProperty.call(TONE_CLASS, tone)
      ? tone
      : "neutral";
  }

  function formatScalarValue(v) {
    if (v == null) return "";
    if (typeof v === "number") return Number.isFinite(v) ? String(v) : "—";
    return String(v);
  }

  /**
   * Render a data-only TooltipSpec into escaped semantic HTML aligned with
   * `atlas.css` `.ht-*` classes.
   *
   * Returns `{ title, path, html, titleHtml, pathHtml, cardHtml }`:
   *   - `title`, `path`: plain strings for `#ht-title.textContent` / `#ht-path.textContent`
   *   - `html`: escaped HTML body for `#ht-meta.innerHTML`
   *   - `titleHtml`, `pathHtml`, `cardHtml`: escaped HTML fragments when embedding via innerHTML
   */
  function renderTooltipSpec(spec) {
    if (!spec || typeof spec !== "object") {
      return { title: "", path: "", html: "", titleHtml: "", pathHtml: "", cardHtml: "" };
    }

    const title = spec.title != null ? String(spec.title) : "";
    const path = spec.path != null ? String(spec.path) : "";
    const titleHtml = escHtml(title);
    const pathHtml = escHtml(path);

    const parts = [];

    // 1. Optional subtitle
    if (spec.subtitle != null && String(spec.subtitle) !== "") {
      parts.push(`<div class="ht-secondary" style="margin-bottom:5px">${escHtml(spec.subtitle)}</div>`);
    }

    // 2. Optional badges row (.ht-fam-row + .ht-status-chip)
    if (Array.isArray(spec.badges) && spec.badges.length > 0) {
      const chips = [];
      for (let i = 0; i < spec.badges.length; i++) {
        const b = spec.badges[i];
        if (!b || typeof b !== "object" || b.label == null || String(b.label) === "") continue;
        const tone = normalizeTone(b.tone);
        const toneCls = TONE_CLASS[tone];
        const hasColor = b.color != null && String(b.color).trim() !== "";
        const col = hasColor ? safeCssColor(String(b.color), DEFAULT_FALLBACK_COLOR) : "";
        const colorStyle = col
          ? ` style="color:${col}"`
          : TONE_VAR[tone] && tone !== "danger"
            ? ` style="color:${TONE_VAR[tone]}"`
            : "";
        const dot = col
          ? `<span style="width:7px;height:7px;border-radius:50%;background:${col};display:inline-block;margin-right:4px;vertical-align:middle"></span>`
          : "";
        chips.push(`<span class="ht-status-chip${toneCls}"${colorStyle}>${dot}${escHtml(b.label)}</span>`);
      }
      if (chips.length > 0) {
        parts.push(`<div class="ht-fam-row" style="flex-wrap:wrap">${chips.join("")}</div>`);
      }
    }

    // 3. Optional KPI grid (.ht-kpis + .ht-kpi)
    if (Array.isArray(spec.kpis) && spec.kpis.length > 0) {
      const cards = [];
      for (let i = 0; i < spec.kpis.length; i++) {
        const k = spec.kpis[i];
        if (!k || typeof k !== "object") continue;
        const lbl = k.label != null ? String(k.label) : "";
        const val = formatScalarValue(k.value);
        if (!lbl && !val) continue;
        const tone = normalizeTone(k.tone);
        const toneCls = TONE_CLASS[tone];
        const strongStyle = TONE_VAR[tone] ? ` style="color:${TONE_VAR[tone]}"` : "";
        cards.push(
          `<div class="ht-kpi${toneCls}"><strong${strongStyle}>${escHtml(val)}</strong><span>${escHtml(lbl)}</span></div>`
        );
      }
      if (cards.length > 0) {
        const gridStyle =
          cards.length < 4 ? ` style="grid-template-columns:repeat(${cards.length},minmax(0,1fr))"` : "";
        parts.push(`<div class="ht-kpis"${gridStyle}>${cards.join("")}</div>`);
      }
    }

    // 4. Optional ranked/key-value rows (.ht-secondary)
    if (Array.isArray(spec.rows) && spec.rows.length > 0) {
      const rowHtml = [];
      for (let i = 0; i < spec.rows.length; i++) {
        const r = spec.rows[i];
        if (!r || typeof r !== "object") continue;
        const lbl = r.label != null ? String(r.label) : "";
        const val = formatScalarValue(r.value);
        const detail = r.detail != null && String(r.detail) !== "" ? ` (${escHtml(r.detail)})` : "";
        const hasColor = r.color != null && String(r.color).trim() !== "";
        const swatch = hasColor
          ? `<span style="color:${safeCssColor(String(r.color), DEFAULT_FALLBACK_COLOR)}">■</span> `
          : "";
        const activeStyle = r.active ? ";font-weight:800;text-decoration:underline" : "";
        rowHtml.push(
          `<div style="display:flex;justify-content:space-between;gap:10px${activeStyle}">` +
            `<span>${swatch}${escHtml(lbl)}</span>` +
            `<span style="font-variant-numeric:tabular-nums"><b>${escHtml(val)}</b>${detail}</span>` +
            `</div>`
        );
      }
      if (rowHtml.length > 0) {
        parts.push(`<div class="ht-secondary">${rowHtml.join("")}</div>`);
      }
    }

    // 5. Optional footer note
    if (spec.note != null && String(spec.note) !== "") {
      const sep = parts.length > 0 ? "margin-top:5px;padding-top:4px;border-top:1px solid var(--border-subtle)" : "";
      const styleAttr = sep ? ` style="${sep}"` : "";
      parts.push(`<div class="ht-secondary"${styleAttr}>${escHtml(spec.note)}</div>`);
    }

    const html = parts.join("");
    const cardHtml =
      `<div class="ht-title">${titleHtml}</div>` +
      (path ? `<div class="ht-path">${pathHtml}</div>` : "") +
      `<div class="ht-meta">${html}</div>`;

    return { title, path, html, titleHtml, pathHtml, cardHtml };
  }

  // ── Shared Canvas2D Drawing Primitives ────────────────────────────────────

  /**
   * Size a Canvas2D backing store for HiDPI rendering with `dpr` clamped to [1, 3],
   * reset the transform cleanly to CSS pixels, and return `{ ctx, dpr, w, h, physW, physH }`
   * or `null` if the canvas, 2D context, or dimensions are invalid.
   * Note: CSS layout sizing (`canvas.style.width` / `canvas.style.height`) remains the
   * caller's responsibility.
   */
  function setupHiDpiCanvas(canvas, cssW, cssH, dpr) {
    if (!canvas || typeof canvas.getContext !== "function") return null;
    if (!Number.isFinite(cssW) || !Number.isFinite(cssH) || cssW <= 0 || cssH <= 0) return null;

    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const rawDpr =
      dpr != null && Number.isFinite(dpr)
        ? dpr
        : typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio)
          ? window.devicePixelRatio
          : 1;
    const clampedDpr = clamp(rawDpr, 1, 3);
    const physW = Math.max(1, Math.round(cssW * clampedDpr));
    const physH = Math.max(1, Math.round(cssH * clampedDpr));

    const resized = canvas.width !== physW || canvas.height !== physH;
    if (canvas.width !== physW) canvas.width = physW;
    if (canvas.height !== physH) canvas.height = physH;

    if (typeof ctx.setTransform === "function") {
      ctx.setTransform(clampedDpr, 0, 0, clampedDpr, 0, 0);
    } else if (typeof ctx.scale === "function") {
      if (typeof ctx.resetTransform === "function") {
        ctx.resetTransform();
        ctx.scale(clampedDpr, clampedDpr);
      } else if (resized) {
        ctx.scale(clampedDpr, clampedDpr);
      }
    }

    return { ctx, dpr: clampedDpr, w: cssW, h: cssH, physW, physH };
  }

  /**
   * Collect UTF-16 slice end indices aligned strictly to Unicode code-point boundaries
   * so truncation never splits surrogate pairs (e.g. Mathlib4 mathematical Unicode or emoji).
   */
  function codePointEnds(s) {
    const ends = [];
    for (let i = 0; i < s.length; ) {
      const cu = s.charCodeAt(i);
      if (cu >= 0xd800 && cu <= 0xdbff && i + 1 < s.length) {
        const next = s.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          i += 2;
          ends.push(i);
          continue;
        }
      }
      i += 1;
      ends.push(i);
    }
    return ends;
  }

  /**
   * Fast O(1)-fast-path label truncation with ellipsis, surrogate-pair safety, and
   * kerning-aware measurement of `prefix + "…"` directly against `maxWidth`.
   * Guarantees `result === "" || ctx.measureText(result).width <= maxWidth`.
   */
  function truncateLabel(ctx, text, maxWidth) {
    if (text == null || !Number.isFinite(maxWidth) || maxWidth <= 0) return "";
    const s = String(text);
    if (!s) return "";

    if (!ctx || typeof ctx.measureText !== "function") {
      const estChars = Math.floor(maxWidth / 6.5);
      if (estChars <= 0) return "";
      const cpEnds = codePointEnds(s);
      if (cpEnds.length <= estChars) return s;
      return estChars <= 1 ? "" : s.slice(0, cpEnds[estChars - 2]) + "…";
    }

    const fullW = ctx.measureText(s).width;
    if (!Number.isFinite(fullW)) return "";
    if (fullW <= maxWidth) return s;

    const ell = "…";
    const ellW = ctx.measureText(ell).width;
    if (!Number.isFinite(ellW) || ellW >= maxWidth) return "";

    const cpEnds = codePointEnds(s);
    const cpCount = cpEnds.length;
    if (cpCount <= 1) return "";

    const fits = (k) => {
      if (k <= 0) return true;
      const w = ctx.measureText(s.slice(0, cpEnds[k - 1]) + ell).width;
      return Number.isFinite(w) && w <= maxWidth;
    };

    // O(1) proportional estimate check before binary search
    const avail = maxWidth - ellW;
    if (avail > 0 && fullW > 0) {
      const est = Math.max(1, Math.min(cpCount - 1, Math.floor((avail / fullW) * cpCount)));
      if (fits(est) && (est + 1 >= cpCount || !fits(est + 1))) {
        return s.slice(0, cpEnds[est - 1]) + ell;
      }
    }

    let lo = 0;
    let hi = cpCount - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (fits(mid)) lo = mid;
      else hi = mid - 1;
    }
    return lo > 0 ? s.slice(0, cpEnds[lo - 1]) + ell : "";
  }

  function traceRoundedRect(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
    ctx.beginPath();
    if (rr <= 0) {
      ctx.rect(x, y, w, h);
      return;
    }
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function withSavedState(ctx, drawFn) {
    const hasSave = typeof ctx.save === "function" && typeof ctx.restore === "function";
    if (hasSave) ctx.save();
    try {
      return drawFn();
    } finally {
      if (hasSave) ctx.restore();
    }
  }

  /**
   * Draw a graceful translucent quadratic Bezier arc between `(x0, y0)` and `(x1, y1)`
   * with configurable curvature, alpha, strokeStyle, lineWidth, dash, and optional arrowhead.
   * Returns `{ cpx, cpy }` or `false` if inputs are non-finite or degenerate.
   */
  function drawGracefulArc(ctx, x0, y0, x1, y1, opts) {
    if (
      !ctx ||
      !Number.isFinite(x0) ||
      !Number.isFinite(y0) ||
      !Number.isFinite(x1) ||
      !Number.isFinite(y1)
    ) {
      return false;
    }
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (!Number.isFinite(dist) || dist < 1e-4) return false;

    const o = opts && typeof opts === "object" ? opts : {};
    const curvature = Number.isFinite(o.curvature) ? o.curvature : 0.22;
    const maxOffset = Number.isFinite(o.maxOffset) && o.maxOffset >= 0 ? o.maxOffset : Infinity;
    const alpha = Number.isFinite(o.alpha) ? clamp01(o.alpha) : 0.38;
    const strokeStyle =
      typeof o.strokeStyle === "string" && o.strokeStyle
        ? o.strokeStyle
        : typeof o.color === "string" && o.color
          ? o.color
          : DEFAULT_FALLBACK_COLOR;
    const lineWidth = Number.isFinite(o.lineWidth) && o.lineWidth > 0 ? o.lineWidth : 1.2;

    const rawOff = dist * curvature;
    const off = Math.sign(rawOff) * Math.min(Math.abs(rawOff), maxOffset);
    const nx = -dy / dist;
    const ny = dx / dist;
    const cpx = (x0 + x1) * 0.5 + nx * off;
    const cpy = (y0 + y1) * 0.5 + ny * off;
    if (!Number.isFinite(cpx) || !Number.isFinite(cpy)) return false;

    return withSavedState(ctx, () => {
      const baseAlpha = Number.isFinite(ctx.globalAlpha) ? ctx.globalAlpha : 1;
      ctx.globalAlpha = baseAlpha * alpha;
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      if ("lineCap" in ctx) ctx.lineCap = typeof o.lineCap === "string" ? o.lineCap : "round";
      if (Array.isArray(o.dash) && typeof ctx.setLineDash === "function") {
        const cleanDash = o.dash.filter((n) => Number.isFinite(n) && n >= 0);
        ctx.setLineDash(cleanDash);
      }

      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cpx, cpy, x1, y1);
      ctx.stroke();

      if (o.arrow) {
        const arrowCfg = typeof o.arrow === "object" ? o.arrow : {};
        const headLen =
          Number.isFinite(arrowCfg.size) && arrowCfg.size > 0
            ? arrowCfg.size
            : Math.max(5, Math.min(11, lineWidth * 3.5 + 3));
        const tx = x1 - cpx;
        const ty = y1 - cpy;
        const tLen = Math.hypot(tx, ty);
        if (tLen > 1e-4) {
          const ux = tx / tLen;
          const uy = ty / tLen;
          const cosA = 0.898794; // cos(26 deg)
          const sinA = 0.438371; // sin(26 deg)
          const ax = x1 - headLen * (ux * cosA - uy * sinA);
          const ay = y1 - headLen * (uy * cosA + ux * sinA);
          const bx = x1 - headLen * (ux * cosA + uy * sinA);
          const by = y1 - headLen * (uy * cosA - ux * sinA);

          if (
            Number.isFinite(ax) &&
            Number.isFinite(ay) &&
            Number.isFinite(bx) &&
            Number.isFinite(by)
          ) {
            if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
            ctx.beginPath();
            if (arrowCfg.fill === false) {
              ctx.moveTo(ax, ay);
              ctx.lineTo(x1, y1);
              ctx.lineTo(bx, by);
              ctx.stroke();
            } else {
              ctx.moveTo(x1, y1);
              ctx.lineTo(ax, ay);
              ctx.lineTo(bx, by);
              ctx.closePath();
              ctx.fillStyle = strokeStyle;
              ctx.fill();
            }
          }
        }
      }

      return { cpx, cpy };
    });
  }

  /**
   * Draw a clean rounded pill badge with optional label and active border
   * (honoring Design Principle §6 semantic filter pills).
   */
  function drawPill(ctx, x, y, w, h, opts) {
    if (
      !ctx ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(w) ||
      !Number.isFinite(h) ||
      w <= 0 ||
      h <= 0
    ) {
      return false;
    }

    const o = opts && typeof opts === "object" ? opts : {};
    const active = !!o.active;
    const radius = Number.isFinite(o.radius) && o.radius >= 0 ? o.radius : h * 0.5;
    const alpha = Number.isFinite(o.alpha) ? clamp01(o.alpha) : 1;
    const fillStyle =
      active && typeof o.activeFillStyle === "string" && o.activeFillStyle
        ? o.activeFillStyle
        : typeof o.fillStyle === "string"
          ? o.fillStyle
          : typeof o.fill === "string"
            ? o.fill
            : active
              ? "#e0f2fe"
              : "#f8fafc";
    const strokeStyle =
      active && typeof o.activeStrokeStyle === "string" && o.activeStrokeStyle
        ? o.activeStrokeStyle
        : typeof o.strokeStyle === "string"
          ? o.strokeStyle
          : typeof o.stroke === "string"
            ? o.stroke
            : active
              ? "#0969da"
              : "#cbd5e1";
    const lineWidth =
      Number.isFinite(o.lineWidth) && o.lineWidth >= 0 ? o.lineWidth : active ? 1.5 : 1;

    return withSavedState(ctx, () => {
      const baseAlpha = Number.isFinite(ctx.globalAlpha) ? ctx.globalAlpha : 1;
      ctx.globalAlpha = baseAlpha * alpha;

      traceRoundedRect(ctx, x, y, w, h, radius);
      if (fillStyle) {
        ctx.fillStyle = fillStyle;
        ctx.fill();
      }
      if (strokeStyle && lineWidth > 0) {
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      }

      const labelRaw = o.label != null ? o.label : o.text;
      if (labelRaw != null && String(labelRaw) !== "") {
        if (typeof o.font === "string" && o.font) ctx.font = o.font;
        const padX = Number.isFinite(o.padX) && o.padX >= 0 ? o.padX : Math.min(8, w * 0.2);
        const fitted = truncateLabel(ctx, String(labelRaw), Math.max(0, w - padX * 2));
        if (fitted) {
          ctx.fillStyle =
            typeof o.textColor === "string" && o.textColor
              ? o.textColor
              : typeof o.color === "string" && o.color
                ? o.color
                : parseHex(fillStyle)
                  ? pickReadableInk(fillStyle)
                  : DEFAULT_DARK_INK;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(fitted, x + w * 0.5, y + h * 0.5);
        }
      }

      return true;
    });
  }

  /**
   * Draw a pixel-aligned architectural rectangle (0px corners matching Design Principle §6
   * square frames). Strokes are strictly inset inside `[rx, ry, rw, rh]` by `lineWidth / 2`
   * so odd widths (1px, 3px) land on `.5` centers and even widths (2px, 4px) land on integer
   * centers without bleeding outside the snapped box. When `rw <= lineWidth` or `rh <= lineWidth`,
   * the border fills the snapped rect without double-stroking or bleeding. Passing `lineWidth: 0`
   * skips stroking cleanly (matching `drawPill`).
   * Returns `{ x, y, w, h }` of the snapped rect, or `false` on invalid geometry.
   */
  function drawCrispRect(ctx, x, y, w, h, opts) {
    if (
      !ctx ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(w) ||
      !Number.isFinite(h) ||
      w <= 0 ||
      h <= 0
    ) {
      return false;
    }

    const o = opts && typeof opts === "object" ? opts : {};
    const alpha = Number.isFinite(o.alpha) ? clamp01(o.alpha) : 1;
    const fillStyle =
      typeof o.fillStyle === "string"
        ? o.fillStyle
        : typeof o.fill === "string"
          ? o.fill
          : "";
    const strokeStyle =
      typeof o.strokeStyle === "string"
        ? o.strokeStyle
        : typeof o.stroke === "string"
          ? o.stroke
          : "";
    const lineWidth = Number.isFinite(o.lineWidth) && o.lineWidth >= 0 ? o.lineWidth : 1;

    const rx = Math.round(x);
    const ry = Math.round(y);
    const rw = Math.max(w < 1 ? w : 1, Math.round(x + w) - rx);
    const rh = Math.max(h < 1 ? h : 1, Math.round(y + h) - ry);

    return withSavedState(ctx, () => {
      const baseAlpha = Number.isFinite(ctx.globalAlpha) ? ctx.globalAlpha : 1;
      ctx.globalAlpha = baseAlpha * alpha;

      if (fillStyle) {
        ctx.fillStyle = fillStyle;
        ctx.fillRect(rx, ry, rw, rh);
      }

      if (strokeStyle && lineWidth > 0) {
        const inset = lineWidth * 0.5;
        const sw = Math.max(0, rw - lineWidth);
        const sh = Math.max(0, rh - lineWidth);
        if (sw > 0 && sh > 0) {
          ctx.strokeStyle = strokeStyle;
          ctx.lineWidth = lineWidth;
          if (Array.isArray(o.dash) && typeof ctx.setLineDash === "function") {
            const cleanDash = o.dash.filter((n) => Number.isFinite(n) && n >= 0);
            ctx.setLineDash(cleanDash);
          }
          ctx.strokeRect(rx + inset, ry + inset, sw, sh);
        } else {
          ctx.fillStyle = strokeStyle;
          ctx.fillRect(rx, ry, rw, rh);
        }
      }

      return { x: rx, y: ry, w: rw, h: rh };
    });
  }

  // ── Public API ────────────────────────────────────────────────────────────

  const VizCanvas = {
    parseHex,
    srgbToLinear,
    linearToSrgb,
    srgbToOklch,
    hexToOklch,
    oklchToHex,
    hexWithAlpha,
    hoverColor,
    relativeLuminance,
    contrastRatio,
    pickReadableInk,
    escHtml,
    safeCssColor,
    renderTooltipSpec,
    setupHiDpiCanvas,
    drawGracefulArc,
    drawPill,
    drawCrispRect,
    truncateLabel,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = VizCanvas;
  }
  if (typeof window !== "undefined") {
    window.VizCanvas = VizCanvas;
  }
})();
