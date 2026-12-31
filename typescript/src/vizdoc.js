// VizDoc — Standalone Multi-Scale Retina Document Rendering Engine
//
// Zero-dependency, host-agnostic module implementing the VizDoc object graph:
//   VizDocRegistry -> SurfaceBudget, CardAtlas (L1), VizDoc (per document)
//   VizDoc         -> DisplayList (vizdoc-ir/1), LodPolicy (physPx ElementRules),
//                     LineWindow sync, and L0..L4 scale renderers:
//                     Mark -> Card -> FitStrip -> TileRibbon -> DomReader
//
// Decoupled from fdu internals and visualization plate code so it can stay
// contained here, extract into a standalone package, or serve as a metabrowser
// plugin. Exports cleanly as window.VizDoc in browsers and module.exports in Node.

((global) => {
  "use strict";

  // ---------------------------------------------------------------------------
  // 1. MEASURED LIMITS & CONSTANTS
  // Bounds follow metabrowser's empirical Chromium + macOS WebKit cost model
  // (docs/arch-large-content-rendering.md) and Canvas2D GPU backing-store limits.
  // ---------------------------------------------------------------------------
  const SCHEMA_VERSION = "vizdoc-ir/1";

  // WebKit lays out a single multi-megabyte text node 2.5-4.5x slower than nodes
  // split at its HTML parser's 65,536 UTF-16 code-unit chunk boundary.
  const TEXT_NODE_MAX_LENGTH = 65536;

  // Uniform syntax-highlight ceiling to bound DOM span count and main-thread lexing.
  const SYNTAX_HIGHLIGHT_MAX_BYTES = 256 * 1024;

  // Deferred-layout chunk size for content-visibility: auto Markdown sections
  // (128 lines measured as the scroll-to-middle sweet spot on 8 MiB payloads).
  const MARKDOWN_SECTION_LINES = 128;

  // Fixed Tier/L3 tile height: 512 CSS px = 1,024 device px at 2x, 1,536 at 3x
  // (an order of magnitude below Chrome/WebKit's ~16,384 device px Canvas2D cap).
  const TILE_CSS_HEIGHT = 512;
  const MAX_CACHED_TILES = 16;
  const MAX_DISPLAY_LISTS = 64;
  const CODE_RUN_BLOCK_LINES = 32;

  const DEFAULT_BUDGET_LIMITS = Object.freeze({
    atlasBytes: 64 * 1024 * 1024, // L1 CardAtlas shared GPU texture pages
    tileBytes: 24 * 1024 * 1024,  // L3 TileRibbon active RetinaTile LRU
    fitBytes: 8 * 1024 * 1024,    // L2 FitStrip cached overview bitmaps
  });

  const MIP_STEPS = Object.freeze([1.0, 1.5, 2.25, 3.5]);
  const ZOOM_BUCKET_RATIO = 1.2;

  // Priority metadata keys elevated into MetaField[] strips
  const IMPORTANT_FM_KEYS = Object.freeze([
    "status", "verdict", "outcome", "date", "type", "bead",
    "issue", "regime", "target", "delta", "effect", "author",
  ]);

  // Compact semantic tint codes for pre-classified code lines (zero regexes at paint time)
  const TINT = Object.freeze({
    PLAIN: 0,
    COMMENT: 1,
    TYPE: 2,
    FN: 3,
    KEYWORD: 4,
    KEY: 5,
    ALERT: 6,
  });

  // ---------------------------------------------------------------------------
  // 2. PHYSICAL-PIXEL LOD POLICY & ELEMENT RULES
  // physPx = cssFontPx * zoom * dpr
  // Smooth four-state progression: omit -> sketch -> blend -> text
  // ---------------------------------------------------------------------------
  const ELEMENT_CLASSES = Object.freeze([
    "title",
    "frontmatter",
    "heading",
    "codeLandmark",
    "table",
    "diagram",
    "prose",
    "code",
  ]);

  const LOD_PRESETS = Object.freeze({
    retina: Object.freeze({
      label: "Retina Text",
      rampPhysPx: 1.5,
      minLinePitchPx: 2.8,
      rules: Object.freeze({
        title:        Object.freeze({ sketchPhysPx: 1.5, textPhysPx: 3.6 }),
        frontmatter:  Object.freeze({ sketchPhysPx: 1.8, textPhysPx: 4.0 }),
        heading:      Object.freeze({ sketchPhysPx: 1.6, textPhysPx: 4.0 }),
        codeLandmark: Object.freeze({ sketchPhysPx: 1.6, textPhysPx: 3.8 }),
        table:        Object.freeze({ sketchPhysPx: 2.0, textPhysPx: 4.2 }),
        diagram:      Object.freeze({ sketchPhysPx: 4.0, textPhysPx: 4.6 }),
        prose:        Object.freeze({ sketchPhysPx: 1.6, textPhysPx: 4.4 }),
        code:         Object.freeze({ sketchPhysPx: 1.6, textPhysPx: 7.6 }),
      }),
    }),
    ultra: Object.freeze({
      label: "Ultra Micro",
      rampPhysPx: 1.2,
      minLinePitchPx: 2.2,
      rules: Object.freeze({
        title:        Object.freeze({ sketchPhysPx: 1.2, textPhysPx: 2.8 }),
        frontmatter:  Object.freeze({ sketchPhysPx: 1.5, textPhysPx: 3.2 }),
        heading:      Object.freeze({ sketchPhysPx: 1.4, textPhysPx: 3.2 }),
        codeLandmark: Object.freeze({ sketchPhysPx: 1.4, textPhysPx: 3.0 }),
        table:        Object.freeze({ sketchPhysPx: 1.8, textPhysPx: 3.4 }),
        diagram:      Object.freeze({ sketchPhysPx: 3.2, textPhysPx: 3.8 }),
        prose:        Object.freeze({ sketchPhysPx: 1.4, textPhysPx: 3.4 }),
        code:         Object.freeze({ sketchPhysPx: 1.4, textPhysPx: 3.4 }),
      }),
    }),
    sketch: Object.freeze({
      label: "Editorial Sketch",
      rampPhysPx: 1.8,
      minLinePitchPx: 3.0,
      rules: Object.freeze({
        title:        Object.freeze({ sketchPhysPx: 1.5, textPhysPx: 6.8 }),
        frontmatter:  Object.freeze({ sketchPhysPx: 1.8, textPhysPx: 9.0 }),
        heading:      Object.freeze({ sketchPhysPx: 1.6, textPhysPx: 6.4 }),
        codeLandmark: Object.freeze({ sketchPhysPx: 1.6, textPhysPx: 7.2 }),
        table:        Object.freeze({ sketchPhysPx: 2.0, textPhysPx: 9.6 }),
        diagram:      Object.freeze({ sketchPhysPx: 4.0, textPhysPx: 10.0 }),
        prose:        Object.freeze({ sketchPhysPx: 1.6, textPhysPx: 11.6 }),
        code:         Object.freeze({ sketchPhysPx: 1.6, textPhysPx: 9.6 }),
      }),
    }),
  });

  function fnv1aHash(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(36);
  }

  function resolveDevicePixelRatio(explicitDpr) {
    if (typeof explicitDpr === "number" && Number.isFinite(explicitDpr) && explicitDpr > 0) {
      return Math.min(3, Math.max(1, explicitDpr));
    }
    const raw =
      typeof global.devicePixelRatio === "number" && Number.isFinite(global.devicePixelRatio)
        ? global.devicePixelRatio
        : 1;
    return Math.min(3, Math.max(1, raw > 0 ? raw : 1));
  }

  function createLodPolicy(presetOrOpt, explicitDpr) {
    let presetKey = "retina";
    let customOverrides = null;
    let rampOverride = null;
    let pitchOverride = null;

    if (typeof presetOrOpt === "string") {
      if (LOD_PRESETS[presetOrOpt]) presetKey = presetOrOpt;
    } else if (presetOrOpt && typeof presetOrOpt === "object") {
      if (typeof presetOrOpt.preset === "string" && LOD_PRESETS[presetOrOpt.preset]) {
        presetKey = presetOrOpt.preset;
      }
      if (presetOrOpt.rules && typeof presetOrOpt.rules === "object") {
        customOverrides = presetOrOpt.rules;
      }
      if (
        typeof presetOrOpt.rampPhysPx === "number" &&
        Number.isFinite(presetOrOpt.rampPhysPx) &&
        presetOrOpt.rampPhysPx > 0
      ) {
        rampOverride = presetOrOpt.rampPhysPx;
      }
      if (
        typeof presetOrOpt.minLinePitchPx === "number" &&
        Number.isFinite(presetOrOpt.minLinePitchPx) &&
        presetOrOpt.minLinePitchPx > 0
      ) {
        pitchOverride = presetOrOpt.minLinePitchPx;
      }
    }

    const base = LOD_PRESETS[presetKey];
    const optDpr =
      presetOrOpt && typeof presetOrOpt === "object" && typeof presetOrOpt.dpr === "number"
        ? presetOrOpt.dpr
        : undefined;
    const dpr = resolveDevicePixelRatio(explicitDpr != null ? explicitDpr : optDpr);
    const rampPhysPx = rampOverride != null ? rampOverride : base.rampPhysPx;
    const minLinePitchPx = pitchOverride != null ? pitchOverride : base.minLinePitchPx;

    const rules = {};
    for (let i = 0; i < ELEMENT_CLASSES.length; i++) {
      const k = ELEMENT_CLASSES[i];
      const br = base.rules[k];
      const ov = customOverrides && customOverrides[k];
      const sketchPhysPx =
        ov && typeof ov.sketchPhysPx === "number" && Number.isFinite(ov.sketchPhysPx)
          ? Math.max(0.5, ov.sketchPhysPx)
          : br.sketchPhysPx;
      const rawText =
        ov && typeof ov.textPhysPx === "number" && Number.isFinite(ov.textPhysPx)
          ? ov.textPhysPx
          : br.textPhysPx;
      const textPhysPx = Math.max(sketchPhysPx, rawText);
      rules[k] = { sketchPhysPx, textPhysPx };
    }

    function safeDpr() {
      return resolveDevicePixelRatio(policy.dpr);
    }

    function safeRamp() {
      return typeof policy.rampPhysPx === "number" && Number.isFinite(policy.rampPhysPx) && policy.rampPhysPx > 0
        ? policy.rampPhysPx
        : base.rampPhysPx;
    }

    function safePitch() {
      return typeof policy.minLinePitchPx === "number" &&
        Number.isFinite(policy.minLinePitchPx) &&
        policy.minLinePitchPx > 0
        ? policy.minLinePitchPx
        : base.minLinePitchPx;
    }

    function computeHash() {
      const parts = [presetKey, safeDpr().toFixed(2), safeRamp().toFixed(2), safePitch().toFixed(2)];
      for (let i = 0; i < ELEMENT_CLASSES.length; i++) {
        const k = ELEMENT_CLASSES[i];
        const r = rules[k];
        const br = base.rules[k];
        const sk = Number.isFinite(r.sketchPhysPx) ? Math.max(0.5, r.sketchPhysPx) : br.sketchPhysPx;
        const tx = Number.isFinite(r.textPhysPx) ? Math.max(sk, r.textPhysPx) : Math.max(sk, br.textPhysPx);
        parts.push(`${sk.toFixed(2)}:${tx.toFixed(2)}`);
      }
      return parts.join("|");
    }

    const policy = {
      preset: presetKey,
      label: customOverrides ? `${base.label} (Custom)` : base.label,
      dpr,
      rampPhysPx,
      minLinePitchPx,
      rules,

      resolve(elementClass, cssFontPx, zoom) {
        const z = typeof zoom === "number" && Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
        const rule = rules[elementClass] || rules.prose;
        const fontPx = typeof cssFontPx === "number" && Number.isFinite(cssFontPx) && cssFontPx > 0 ? cssFontPx : 0;
        const physPx = Math.max(0, fontPx * z * safeDpr());
        if (physPx < rule.sketchPhysPx) {
          return { mode: "omit", textAlpha: 0, sketchAlpha: 0, physPx };
        }
        if (physPx < rule.textPhysPx) {
          return { mode: "sketch", textAlpha: 0, sketchAlpha: 1, physPx };
        }
        const ramp = Math.max(0.01, safeRamp());
        if (physPx < rule.textPhysPx + ramp) {
          const t = (physPx - rule.textPhysPx) / ramp;
          return { mode: "blend", textAlpha: t, sketchAlpha: 1 - t, physPx };
        }
        return { mode: "text", textAlpha: 1, sketchAlpha: 0, physPx };
      },

      setRule(elementClass, patch) {
        if (!rules[elementClass] || !patch) return policy;
        const cur = rules[elementClass];
        const nextSketch =
          typeof patch.sketchPhysPx === "number" && Number.isFinite(patch.sketchPhysPx)
            ? Math.max(0.5, patch.sketchPhysPx)
            : cur.sketchPhysPx;
        const rawNextText =
          typeof patch.textPhysPx === "number" && Number.isFinite(patch.textPhysPx)
            ? patch.textPhysPx
            : cur.textPhysPx;
        const nextText = Math.max(nextSketch, rawNextText);
        rules[elementClass] = { sketchPhysPx: nextSketch, textPhysPx: nextText };
        return policy;
      },

      cloneWith(patch) {
        const merged = {};
        for (let i = 0; i < ELEMENT_CLASSES.length; i++) {
          const k = ELEMENT_CLASSES[i];
          merged[k] = { ...rules[k], ...(patch && patch.rules && patch.rules[k]) };
        }
        return createLodPolicy(
          {
            preset: (patch && patch.preset) || presetKey,
            rules: merged,
            rampPhysPx: patch && patch.rampPhysPx != null ? patch.rampPhysPx : safeRamp(),
            minLinePitchPx: patch && patch.minLinePitchPx != null ? patch.minLinePitchPx : safePitch(),
          },
          patch && patch.dpr != null ? patch.dpr : safeDpr()
        );
      },

      toJSON() {
        const rulesCopy = {};
        for (let i = 0; i < ELEMENT_CLASSES.length; i++) {
          const k = ELEMENT_CLASSES[i];
          rulesCopy[k] = { sketchPhysPx: rules[k].sketchPhysPx, textPhysPx: rules[k].textPhysPx };
        }
        return {
          preset: presetKey,
          dpr: safeDpr(),
          rampPhysPx: safeRamp(),
          minLinePitchPx: safePitch(),
          rules: rulesCopy,
        };
      },

      hash() {
        return computeHash();
      },
    };

    return policy;
  }

  // ---------------------------------------------------------------------------
  // 3. CALIBRATED O(1) MICRO-TEXT CLIPPER & FONT-BATCHED CANVAS2D DRAW HELPER
  // Measures average glyph advance once per font family; zero measureText() in
  // inner raster loops.
  // ---------------------------------------------------------------------------
  const DEFAULT_CHAR_RATIO = Object.freeze({
    mono: 0.60,
    sans: 0.49,
    serif: 0.48,
  });

  function createTextMetricsCache() {
    const ratios = { ...DEFAULT_CHAR_RATIO };
    const sample = "etaoin shrdlu 0123456789 ABCDEFGHIJKLMNOPQRSTUVWXYZ";

    function calibrate(fontMap) {
      if (!fontMap || typeof document === "undefined") return;
      try {
        const c = document.createElement("canvas");
        const ctx = c.getContext("2d");
        if (!ctx) return;
        const probePx = 20;
        for (const key of ["mono", "sans", "serif"]) {
          const fam = fontMap[key];
          if (!fam) continue;
          ctx.font = `400 ${probePx}px ${fam}`;
          const m = ctx.measureText(sample);
          if (m && m.width > 0) {
            const r = m.width / (sample.length * probePx);
            if (r >= 0.32 && r <= 0.85) ratios[key] = r;
          }
        }
      } catch (_err) {
        // Keep deterministic defaults when running headless/non-DOM
      }
    }

    function clipMicro(str, maxW, pxSize, familyKind) {
      if (!str || maxW <= 3 || pxSize <= 0) return "";
      const k = familyKind === true ? "mono" : familyKind === false || !familyKind ? "serif" : familyKind;
      const r = ratios[k] || DEFAULT_CHAR_RATIO.sans;
      const chW = Math.max(0.65, pxSize * r);
      const maxCh = Math.max(2, Math.floor(maxW / chW));
      return str.length > maxCh ? str.slice(0, maxCh) : str;
    }

    return { ratios, calibrate, clipMicro };
  }

  const sharedMetrics = createTextMetricsCache();

  // Font-batched Canvas2D text queue: reduces ctx.font assignments from O(lines)
  // to O(unique style groups) within each tile or thumbnail raster pass.
  function createDrawBatch() {
    const buckets = new Map();
    let opCount = 0;

    return {
      push(font, fillStyle, alpha, baseline, align, text, x, y) {
        if (!text || alpha <= 0.01) return;
        const aQuant = Math.round(Math.min(1, Math.max(0, alpha)) * 20) / 20;
        const key = `${font}\0${fillStyle}\0${aQuant}\0${baseline || "middle"}\0${align || "left"}`;
        let list = buckets.get(key);
        if (!list) {
          list = { font, fillStyle, alpha: aQuant, baseline: baseline || "middle", align: align || "left", items: [] };
          buckets.set(key, list);
        }
        list.items.push(text, x, y);
        opCount++;
      },

      flush(ctx) {
        let stateSwitches = 0;
        let lastFont = "";
        let lastFill = "";
        let lastAlpha = -1;
        let lastBase = "";
        let lastAlign = "";

        for (const group of buckets.values()) {
          if (group.font !== lastFont) {
            ctx.font = group.font;
            lastFont = group.font;
            stateSwitches++;
          }
          if (group.fillStyle !== lastFill) {
            ctx.fillStyle = group.fillStyle;
            lastFill = group.fillStyle;
          }
          if (group.alpha !== lastAlpha) {
            ctx.globalAlpha = group.alpha;
            lastAlpha = group.alpha;
          }
          if (group.baseline !== lastBase) {
            ctx.textBaseline = group.baseline;
            lastBase = group.baseline;
          }
          if (group.align !== lastAlign) {
            ctx.textAlign = group.align;
            lastAlign = group.align;
          }
          const items = group.items;
          for (let i = 0; i < items.length; i += 3) {
            ctx.fillText(items[i], items[i + 1], items[i + 2]);
          }
        }
        ctx.globalAlpha = 1;
        buckets.clear();
        const result = { opCount, stateSwitches };
        opCount = 0;
        return result;
      },

      size() {
        return opCount;
      },
    };
  }

  // ---------------------------------------------------------------------------
  // 4. SURFACE BUDGET (EXPLICIT GPU VRAM TRACKING & DETERMINISTIC LRU EVICTION)
  // Every OffscreenCanvas / <canvas> allocated by CardAtlas, FitStrip, or
  // TileCache registers its byte footprint (w * h * 4). Eviction zeroes canvas
  // dimensions so Chromium and WebKit release GPU backing stores promptly.
  // ---------------------------------------------------------------------------
  function releaseCanvasBackingStore(surface) {
    if (!surface || typeof surface !== "object") return;
    try {
      if ("width" in surface && typeof surface.width === "number") surface.width = 0;
      if ("height" in surface && typeof surface.height === "number") surface.height = 0;
    } catch (_err) {
      // Ignore read-only mock surfaces in non-DOM tests
    }
  }

  function createSurfaceBudget(limits) {
    const caps = {
      atlas: (limits && limits.atlasBytes) || DEFAULT_BUDGET_LIMITS.atlasBytes,
      tile:  (limits && limits.tileBytes)  || DEFAULT_BUDGET_LIMITS.tileBytes,
      fit:   (limits && limits.fitBytes)   || DEFAULT_BUDGET_LIMITS.fitBytes,
    };

    const pools = {
      atlas: { bytes: 0, entries: new Map(), evictions: 0 },
      tile:  { bytes: 0, entries: new Map(), evictions: 0 },
      fit:   { bytes: 0, entries: new Map(), evictions: 0 },
    };

    function getPool(name) {
      const p = pools[name];
      if (!p) throw new Error(`VizDoc SurfaceBudget: unknown pool "${name}"`);
      return p;
    }

    function evictKey(poolName, key) {
      const p = getPool(poolName);
      const rec = p.entries.get(key);
      if (!rec) return false;
      p.entries.delete(key);
      p.bytes = Math.max(0, p.bytes - rec.bytes);
      releaseCanvasBackingStore(rec.surface);
      if (typeof rec.onEvict === "function") rec.onEvict(key, rec);
      return true;
    }

    function enforceCap(poolName, incomingBytes) {
      const p = getPool(poolName);
      const cap = caps[poolName];
      while (p.entries.size > 0 && p.bytes + incomingBytes > cap) {
        const oldestKey = p.entries.keys().next().value;
        evictKey(poolName, oldestKey);
        p.evictions++;
      }
    }

    return {
      caps: Object.freeze({ ...caps }),

      put(poolName, key, surface, bytes, onEvict, meta) {
        const p = getPool(poolName);
        const sz = Math.max(0, Math.round(bytes || 0));
        if (p.entries.has(key)) {
          evictKey(poolName, key);
        }
        if (sz > caps[poolName]) {
          // Single surface exceeds entire pool cap: refuse silently without blowing budget
          releaseCanvasBackingStore(surface);
          return false;
        }
        enforceCap(poolName, sz);
        p.entries.set(key, { key, surface, bytes: sz, onEvict: onEvict || null, meta: meta !== undefined ? meta : null });
        p.bytes += sz;
        return true;
      },

      get(poolName, key) {
        const p = getPool(poolName);
        const rec = p.entries.get(key);
        if (!rec) return null;
        // Refresh LRU order in O(1)
        p.entries.delete(key);
        p.entries.set(key, rec);
        return rec.surface;
      },

      getMeta(poolName, key) {
        const p = getPool(poolName);
        const rec = p.entries.get(key);
        return rec ? rec.meta : null;
      },

      has(poolName, key) {
        return getPool(poolName).entries.has(key);
      },

      delete(poolName, key) {
        return evictKey(poolName, key);
      },

      clearPool(poolName) {
        const p = getPool(poolName);
        for (const key of Array.from(p.entries.keys())) {
          evictKey(poolName, key);
        }
      },

      clearAll() {
        this.clearPool("atlas");
        this.clearPool("tile");
        this.clearPool("fit");
      },

      dispose() {
        this.clearAll();
      },

      stats() {
        return {
          atlasBytes: pools.atlas.bytes,
          tileBytes: pools.tile.bytes,
          fitBytes: pools.fit.bytes,
          totalBytes: pools.atlas.bytes + pools.tile.bytes + pools.fit.bytes,
          atlasCount: pools.atlas.entries.size,
          tileCount: pools.tile.entries.size,
          fitCount: pools.fit.entries.size,
          evictions: pools.atlas.evictions + pools.tile.evictions + pools.fit.evictions,
          caps: { ...caps },
        };
      },
    };
  }

  // ---------------------------------------------------------------------------
  // 5. DISPLAY LIST IR BUILDER (vizdoc-ir/1)
  // Single lazy parse per document producing:
  //   - meta: MetaField[] + document counts
  //   - blocks[]: monotonic non-overlapping DocBlock[] covering lines [1 .. N]
  //   - lineIndex: Float32Array prefix sums for O(log B) line <-> Y mapping
  // ---------------------------------------------------------------------------
  function cleanMdText(raw) {
    return String(raw || "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[`*_~]/g, "")
      .trim();
  }

  function inferDocKind(docDesc) {
    if (!docDesc) return "code";
    if (docDesc.kind === "doc" || docDesc.kind === "code" || docDesc.kind === "data") return docDesc.kind;
    const cat = docDesc.cat;
    if (cat === "doc" || (docDesc.doc && docDesc.doc.length > 0)) return "doc";
    if (cat === "data" || docDesc.dat) return "data";
    const ft = String(docDesc.ft || "").toLowerCase();
    if (ft === "markdown" || ft === "md" || ft === "text" || ft === "txt") return "doc";
    if (ft === "json" || ft === "jsonl" || ft === "yaml" || ft === "yml" || ft === "toml" || ft === "csv") return "data";
    return "code";
  }

  function classifyMetaTone(keyLower, val) {
    const vl = String(val || "").toLowerCase();
    if (keyLower === "status" || keyLower === "verdict" || keyLower === "outcome") {
      if (/kept|pass|active|proved|complete|done|accept|approved/.test(vl)) return "ok";
      if (/reject|fail|block|regress|sorry|error/.test(vl)) return "danger";
      if (/draft|pending|inconclusive|partial|warn/.test(vl)) return "warn";
      return "accent";
    }
    if (keyLower === "bead" || keyLower === "issue") return "accent";
    return "neutral";
  }

  function scanLeanLine(raw, leanState) {
    const trimmed = raw.trimStart();
    if (!trimmed) return [0, TINT.PLAIN, false, ""];
    const indent = raw.length - trimmed.length;
    let depth = leanState ? leanState.blockCommentDepth : 0;
    let inStr = !!(leanState && leanState.inString);
    let escaped = false;
    let sawCodeToken = inStr;
    let codeOut = "";

    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed[i];
      const next = i + 1 < trimmed.length ? trimmed[i + 1] : "";
      if (depth > 0) {
        if (ch === "/" && next === "-") {
          depth++;
          i++;
        } else if (ch === "-" && next === "/") {
          depth--;
          i++;
        }
        continue;
      }
      if (inStr) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inStr = false;
        }
        continue;
      }
      if (ch === "-" && next === "-") {
        break;
      }
      if (ch === "/" && next === "-") {
        depth++;
        i++;
        continue;
      }
      // Skip Lean character literals ('a', '\n', '"') so '"' does not enter string mode
      if (ch === "'" && (i === 0 || !/[A-Za-z0-9_']/.test(trimmed[i - 1]))) {
        if (next === "\\" && i + 3 < trimmed.length && trimmed[i + 3] === "'") {
          sawCodeToken = true;
          codeOut += " ";
          i += 3;
          continue;
        }
        if (next !== "'" && i + 2 < trimmed.length && trimmed[i + 2] === "'") {
          sawCodeToken = true;
          codeOut += " ";
          i += 2;
          continue;
        }
      }
      if (ch === '"') {
        inStr = true;
        sawCodeToken = true;
        codeOut += " ";
        continue;
      }
      if (ch !== " " && ch !== "\t") sawCodeToken = true;
      codeOut += ch;
    }

    if (leanState) {
      leanState.blockCommentDepth = depth;
      leanState.inString = inStr;
    }
    const codeTrim = codeOut.trim();
    if (!codeTrim) {
      return [indent, sawCodeToken ? TINT.PLAIN : TINT.COMMENT, false, trimmed];
    }
    if (/(?<![A-Za-z0-9_'])(?:sorry|admit)(?![A-Za-z0-9_'])/.test(codeTrim)) {
      return [indent, TINT.ALERT, true, trimmed];
    }
    let declHead = codeTrim;
    let unclosedAttr = false;
    while (declHead.startsWith("@[")) {
      let bDepth = 0;
      let endIdx = -1;
      for (let j = 1; j < declHead.length; j++) {
        if (declHead[j] === "[") bDepth++;
        else if (declHead[j] === "]") {
          bDepth--;
          if (bDepth === 0) {
            endIdx = j;
            break;
          }
        }
      }
      if (endIdx < 0) {
        unclosedAttr = true;
        break;
      }
      declHead = declHead.slice(endIdx + 1).trimStart();
    }
    if (unclosedAttr || (!declHead && codeTrim.startsWith("@["))) {
      return [indent, TINT.KEYWORD, false, trimmed];
    }
    if (/^(?:(?:private|protected|noncomputable|unsafe|partial|scoped|local|meta|public)\s+)*(?:structure|inductive|class|abbrev|opaque)\b/.test(declHead)) {
      return [indent, TINT.TYPE, true, trimmed];
    }
    if (/^(?:(?:private|protected|noncomputable|unsafe|partial|scoped|local|meta|public)\s+)*(?:theorem|lemma|def|instance|axiom|macro|syntax|elab|simproc)\b/.test(declHead)) {
      return [indent, TINT.FN, true, trimmed];
    }
    if (/^(?:(?:public|meta)\s+)*import(?:\s+all)?\b|^module\b|^(?:namespace|section|end|open|variable|universe|set_option)\b/.test(declHead)) {
      return [indent, TINT.KEYWORD, false, trimmed];
    }
    return [indent, TINT.PLAIN, false, trimmed];
  }

  function isLeanFt(ft) {
    const lang = String(ft || "").trim().toLowerCase();
    return lang === "lean" || lang === "lean4";
  }

  const JS_TS_LANGS = new Set(["javascript", "typescript", "js", "ts", "jsx", "tsx", "mjs", "cjs"]);
  const NON_METHOD_KEYWORDS = new Set([
    "if", "for", "while", "switch", "catch", "with", "return", "throw", "new",
    "typeof", "delete", "void", "await", "else", "do", "try", "finally", "case",
    "default", "super", "function", "class",
  ]);

  function classifyCodeLine(raw, ft, leanState) {
    const trimmed = raw.trimStart();
    if (!trimmed) return [0, TINT.PLAIN, false, ""];
    const indent = raw.length - trimmed.length;
    const lang = String(ft || "").toLowerCase();
    if (isLeanFt(lang)) {
      return scanLeanLine(raw, leanState);
    }
    if (
      trimmed.startsWith("//") ||
      trimmed.startsWith("--") ||
      (trimmed.startsWith("#") && (lang === "python" || lang === "shell" || lang === "toml" || lang === "yaml" || lang === "make"))
    ) {
      return [indent, TINT.COMMENT, false, trimmed];
    }
    if (
      /^(?:(?:pub(?:\([^)]*\))?|export(?:\s+default)?|declare|abstract|public|private|protected|unsafe)\s+)*(struct|enum|trait|class|interface|type|structure|inductive)\b/.test(
        trimmed
      )
    ) {
      return [indent, TINT.TYPE, true, trimmed];
    }
    if (/^(?:unsafe\s+)?impl(?:\s*<[^>]*>)?\s+[A-Za-z_]/.test(trimmed)) {
      return [indent, TINT.TYPE, true, trimmed];
    }
    if (
      /^(?:(?:pub(?:\([^)]*\))?|export(?:\s+default)?|declare|public|private|protected|static|override|unsafe|extern(?:\s+"[^"]*")?|const)\s+)*(?:async\s+)?(fn|def|function|theorem|lemma|axiom)\b/.test(
        trimmed
      )
    ) {
      return [indent, TINT.FN, true, trimmed];
    }
    if (/^export(?:\s+default)?\s+(?:const|let|var)\s+[A-Za-z_$][A-Za-z0-9_$]*/.test(trimmed)) {
      const isArrowFn = /=>/.test(trimmed);
      return [indent, isArrowFn ? TINT.FN : TINT.KEYWORD, true, trimmed];
    }
    if (indent > 0 && JS_TS_LANGS.has(lang)) {
      const methodMatch = trimmed.match(
        /^(?:(?:public|private|protected|static|readonly|override|async|get|set)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::\s*[^={;]+)?\s*\{/
      );
      if (methodMatch && !NON_METHOD_KEYWORDS.has(methodMatch[1])) {
        return [indent, TINT.FN, true, trimmed];
      }
    }
    if (/^(impl|mod|use|import|from|export|namespace)\b/.test(trimmed)) {
      return [indent, TINT.KEYWORD, false, trimmed];
    }
    if (lang === "toml" && /^\[+[^\]]+\]+/.test(trimmed)) {
      return [indent, TINT.TYPE, true, trimmed];
    }
    if ((lang === "json" || lang === "jsonl" || lang === "yaml" || lang === "toml") && /^("[^"]+"|[A-Za-z0-9_.-]+)\s*[:=]/.test(trimmed)) {
      return [indent, TINT.KEY, false, trimmed];
    }
    return [indent, TINT.PLAIN, false, trimmed];
  }

  function parseMarkdownBlocks(rawLines) {
    const n = rawLines.length;
    const blocks = [];
    const metaFields = [];
    const stats = { headings: 0, tables: 0, codeBlocks: 0, images: 0, symbols: 0, alerts: 0 };

    let idx = 0;

    // YAML Frontmatter
    if (n > 0 && rawLines[0].trim() === "---") {
      let fmEnd = -1;
      for (let j = 1; j < Math.min(n, 90); j++) {
        if (rawLines[j].trim() === "---") {
          fmEnd = j;
          break;
        }
      }
      if (fmEnd > 0) {
        const fmLines = [];
        for (let j = 1; j < fmEnd; j++) {
          const s = rawLines[j].trim();
          if (!s) continue;
          fmLines.push(s);
          const m = s.match(/^([A-Za-z0-9_-]+):\s*(.+)$/);
          if (m) {
            const k = m[1].trim();
            const kl = k.toLowerCase();
            const v = m[2].trim().replace(/^['"]|['"]$/g, "");
            if (v && IMPORTANT_FM_KEYS.includes(kl)) {
              metaFields.push({ key: k, value: v, tone: classifyMetaTone(kl, v) });
            }
          }
        }
        blocks.push({
          kind: "fm",
          l0: 1,
          l1: fmEnd + 1,
          weight: 5,
          baseH: Math.max(20, Math.min(72, 16 + Math.min(4, metaFields.length || fmLines.length) * 11)),
          fields: metaFields.slice(0, 8),
          lines: fmLines,
          text: metaFields.slice(0, 3).map((x) => `${x.key}: ${x.value}`).join(" · ") || "frontmatter",
        });
        idx = fmEnd + 1;
      }
    }

    let inCode = false;
    let codeFenceChar = "";
    let codeFenceLen = 0;
    let codeLang = "";
    let codeL0 = 1;
    let codeLines = [];

    let inHtmlComment = false;

    let paraL0 = 0;
    let paraLines = [];

    let listL0 = 0;
    let listItems = [];

    let quoteL0 = 0;
    let quoteLines = [];

    let tableL0 = 0;
    let tableRows = [];

    let spacerL0 = 0;

    function flushSpacer(endLn) {
      if (spacerL0 > 0 && endLn >= spacerL0) {
        const cnt = endLn - spacerL0 + 1;
        blocks.push({
          kind: "spacer",
          l0: spacerL0,
          l1: endLn,
          weight: 0,
          baseH: Math.min(18, 5 + cnt * 2),
        });
        spacerL0 = 0;
      }
    }

    function flushPara(endLn) {
      if (!paraLines.length) return;
      blocks.push({
        kind: "para",
        l0: paraL0,
        l1: Math.max(paraL0, endLn),
        weight: 3,
        baseH: Math.max(14, paraLines.length * 13.5 + 4),
        lines: paraLines,
        text: paraLines[0] || "",
      });
      paraLines = [];
      paraL0 = 0;
    }

    function flushList(endLn) {
      if (!listItems.length) return;
      blocks.push({
        kind: "list",
        l0: listL0,
        l1: Math.max(listL0, endLn),
        weight: 3,
        baseH: Math.max(14, listItems.length * 13.5 + 4),
        lines: listItems,
        text: listItems[0] || "",
      });
      listItems = [];
      listL0 = 0;
    }

    function flushQuote(endLn) {
      if (!quoteLines.length) return;
      blocks.push({
        kind: "quote",
        l0: quoteL0,
        l1: Math.max(quoteL0, endLn),
        weight: 3,
        baseH: Math.max(16, quoteLines.length * 13.5 + 6),
        lines: quoteLines,
        text: quoteLines[0] || "",
      });
      quoteLines = [];
      quoteL0 = 0;
    }

    function flushTable(endLn) {
      if (!tableRows.length) return;
      const parsedRows = [];
      let maxCols = 2;
      for (let r = 0; r < tableRows.length; r++) {
        const raw = tableRows[r];
        if (/^\|?[\s:|-]+\|?$/.test(raw) && raw.includes("-")) continue;
        const cells = raw.replace(/^\||\|$/g, "").split("|").map((c) => cleanMdText(c));
        if (cells.length > maxCols) maxCols = cells.length;
        parsedRows.push(cells);
      }
      const nRows = Math.max(1, parsedRows.length);
      stats.tables++;
      blocks.push({
        kind: "table",
        l0: tableL0,
        l1: Math.max(tableL0, endLn),
        weight: 6,
        cols: Math.min(8, maxCols),
        rows: parsedRows,
        text: (parsedRows[0] || []).filter(Boolean).slice(0, 4).join(" | ") || "table",
        baseH: Math.max(22, nRows * 14.5 + 8),
      });
      tableRows = [];
      tableL0 = 0;
    }

    function flushAll(endLn) {
      flushPara(endLn);
      flushList(endLn);
      flushQuote(endLn);
      flushTable(endLn);
    }

    for (; idx < n; idx++) {
      const raw = rawLines[idx];
      const ln = idx + 1;
      const t = raw.trim();

      if (inCode) {
        const isCloseFence =
          t.length >= codeFenceLen &&
          t[0] === codeFenceChar &&
          (codeFenceChar === "`" ? /^`+$/.test(t) : /^~+$/.test(t));
        if (isCloseFence) {
          inCode = false;
          codeFenceChar = "";
          codeFenceLen = 0;
          if (codeLang === "mermaid") {
            stats.images++;
            blocks.push({
              kind: "diagram",
              l0: codeL0,
              l1: ln,
              weight: 7,
              lang: "mermaid",
              text: "mermaid diagram",
              lines: codeLines,
              baseH: Math.max(36, Math.min(120, 26 + codeLines.length * 6)),
            });
          } else {
            stats.codeBlocks++;
            const fenceLeanState = { blockCommentDepth: 0, inString: false };
            const classified = codeLines.map((cl) => classifyCodeLine(cl, codeLang, fenceLeanState));
            blocks.push({
              kind: "code_fence",
              l0: codeL0,
              l1: ln,
              weight: 4,
              lang: codeLang,
              lines: classified,
              text: codeLines[0] ? codeLines[0].trim() : codeLang,
              baseH: Math.max(20, Math.max(1, codeLines.length) * 12.5 + 10),
            });
          }
          codeLines = [];
          codeLang = "";
        } else {
          codeLines.push(raw);
        }
        continue;
      }

      if (inHtmlComment) {
        flushAll(ln - 1);
        if (spacerL0 === 0) spacerL0 = ln;
        if (t.includes("-->")) inHtmlComment = false;
        continue;
      }

      const openFenceMatch = t.match(/^(`{3,})([^`]*)$/) || t.match(/^(~{3,})(.*)$/);
      if (openFenceMatch) {
        flushAll(ln - 1);
        flushSpacer(ln - 1);
        inCode = true;
        codeFenceChar = openFenceMatch[1][0];
        codeFenceLen = openFenceMatch[1].length;
        codeL0 = ln;
        const infoTrim = openFenceMatch[2].trim();
        const firstTok = infoTrim ? infoTrim.split(/\s+/)[0] : "";
        codeLang = firstTok.toLowerCase() || "code";
        codeLines = [];
        continue;
      }

      if (!t) {
        flushAll(ln - 1);
        if (spacerL0 === 0) spacerL0 = ln;
        continue;
      }

      if (t.startsWith("<!--")) {
        flushAll(ln - 1);
        if (spacerL0 === 0) spacerL0 = ln;
        if (t.indexOf("-->", 4) < 0) inHtmlComment = true;
        continue;
      }

      flushSpacer(ln - 1);

      if (/^([-*_]){3,}$/.test(t)) {
        flushAll(ln - 1);
        blocks.push({ kind: "hr", l0: ln, l1: ln, weight: 1, baseH: 10 });
        continue;
      }

      const hm = t.match(/^(#{1,6})\s+(.+)$/);
      if (hm) {
        flushAll(ln - 1);
        const lvl = hm[1].length;
        const kindLvl = Math.min(4, lvl);
        const txt = cleanMdText(hm[2]);
        stats.headings++;
        blocks.push({
          kind: `h${kindLvl}`,
          level: lvl,
          l0: ln,
          l1: ln,
          weight: lvl === 1 ? 10 : lvl === 2 ? 9 : 8,
          text: txt,
          baseH: lvl === 1 ? 30 : lvl === 2 ? 23 : lvl === 3 ? 19 : 16,
        });
        continue;
      }

      if (t.startsWith("![")) {
        flushAll(ln - 1);
        const m = t.match(/^!\[([^\]]*)\]/);
        stats.images++;
        blocks.push({
          kind: "diagram",
          l0: ln,
          l1: ln,
          weight: 7,
          lang: "image",
          text: (m && m[1]) || "image",
          baseH: 48,
        });
        continue;
      }

      if (t.startsWith("|") && t.includes("|", 1)) {
        flushPara(ln - 1);
        flushList(ln - 1);
        flushQuote(ln - 1);
        if (!tableL0) tableL0 = ln;
        tableRows.push(t);
        continue;
      }
      flushTable(ln - 1);

      if (t.startsWith(">")) {
        flushPara(ln - 1);
        flushList(ln - 1);
        if (!quoteL0) quoteL0 = ln;
        quoteLines.push(cleanMdText(t.replace(/^>\s?/, "")));
        continue;
      }
      flushQuote(ln - 1);

      const lm = t.match(/^([-*+]|\d+\.)\s+(.+)$/);
      if (lm) {
        flushPara(ln - 1);
        if (!listL0) listL0 = ln;
        listItems.push(cleanMdText(lm[2]));
        continue;
      }
      flushList(ln - 1);

      if (!paraL0) paraL0 = ln;
      paraLines.push(cleanMdText(t));
    }

    flushAll(n);
    flushSpacer(n);
    if (inCode) {
      if (codeLang === "mermaid") {
        stats.images++;
        blocks.push({
          kind: "diagram",
          l0: codeL0,
          l1: n,
          weight: 7,
          lang: "mermaid",
          text: "mermaid diagram",
          lines: codeLines,
          baseH: Math.max(36, Math.min(120, 26 + codeLines.length * 6)),
        });
      } else {
        stats.codeBlocks++;
        const fenceLeanState = { blockCommentDepth: 0, inString: false };
        blocks.push({
          kind: "code_fence",
          l0: codeL0,
          l1: n,
          weight: 4,
          lang: codeLang || "code",
          lines: codeLines.map((cl) => classifyCodeLine(cl, codeLang, fenceLeanState)),
          text: codeLines[0] ? codeLines[0].trim() : codeLang,
          baseH: Math.max(20, Math.max(1, codeLines.length) * 12.5 + 10),
        });
      }
    }

    return { blocks, metaFields, stats };
  }

  function parseCodeOrDataBlocks(rawLines, kind, ft) {
    const n = rawLines.length;
    const blocks = [];
    const metaFields = [];
    const stats = { headings: 0, tables: 0, codeBlocks: 0, images: 0, symbols: 0, alerts: 0 };
    const leanState = { blockCommentDepth: 0, inString: false };

    for (let start = 0; start < n; start += CODE_RUN_BLOCK_LINES) {
      const end = Math.min(n, start + CODE_RUN_BLOCK_LINES);
      const classified = new Array(end - start);
      let hasLandmark = false;
      let hasAlert = false;
      let landmarkText = "";

      for (let i = start; i < end; i++) {
        const entry = classifyCodeLine(rawLines[i], ft, leanState);
        classified[i - start] = entry;
        if (entry[2]) {
          hasLandmark = true;
          stats.symbols++;
          if (!landmarkText) landmarkText = entry[3];
        }
        if (entry[1] === TINT.ALERT) {
          hasAlert = true;
          stats.alerts++;
        }
      }

      blocks.push({
        kind: kind === "data" ? "data_run" : "code_run",
        l0: start + 1,
        l1: end,
        weight: hasAlert ? 10 : hasLandmark ? 7 : 3,
        lang: ft || kind,
        lines: classified,
        text: landmarkText || (classified[0] ? classified[0][3] : ""),
        hasLandmark,
        hasAlert,
        baseH: (end - start) * 12.5,
      });
    }

    return { blocks, metaFields, stats };
  }

  const MATHLIB_TUPLE_KINDS = Object.freeze([
    "theorem", "lemma", "def", "structure", "class", "instance", "macro", "docstring",
  ]);

  function decodeSymTuple(tuple, isDag, isLeanDoc) {
    if (!Array.isArray(tuple) || tuple.length < 3) return null;
    // Mathlib4 compact 3-tuple format: [entityKindIdx, line, name]
    if (tuple.length === 3) {
      const ki = Number(tuple[0]);
      const l0 = Number(tuple[1]);
      const name = String(tuple[2] || "").trim();
      if (!name || !Number.isFinite(l0) || l0 < 1) return null;
      const rawKind = MATHLIB_TUPLE_KINDS[ki] || "def";
      const cls = classifyLandmarkKind(rawKind);
      return {
        code: ki,
        l0,
        l1: l0,
        name,
        kind: cls.kind,
        priority: cls.priority,
        tint: cls.tint,
      };
    }
    // Atlas 4-tuple format: [code, l0, l1, name]
    const code = Number(tuple[0]);
    const l0 = Number(tuple[1]);
    const l1 = Number(tuple[2]);
    const name = String(tuple[3] || "").trim();
    if (!name || !Number.isFinite(l0) || l0 < 1) return null;
    const endLine = Number.isFinite(l1) && l1 >= l0 ? l1 : l0;
    if (isDag || isLeanDoc) {
      if (code === 0) {
        return { code, l0, l1: endLine, name, kind: isLeanDoc ? "def" : "type", priority: 3, tint: TINT.TYPE };
      }
      if (code === 1) {
        return { code, l0, l1: endLine, name, kind: isLeanDoc ? "instance" : "fn", priority: 2, tint: TINT.FN };
      }
      if (code === 3) {
        return { code, l0, l1: endLine, name, kind: "theorem", priority: 3, tint: TINT.TYPE };
      }
      if (code === 4) {
        return {
          code,
          l0,
          l1: endLine,
          name,
          kind: isLeanDoc ? "sorry" : "alert",
          priority: 3,
          tint: TINT.ALERT,
        };
      }
      if (code === 5) {
        return { code, l0, l1: endLine, name, kind: "axiom", priority: 3, tint: TINT.TYPE };
      }
      return { code, l0, l1: endLine, name, kind: isLeanDoc ? "lemma" : "sym", priority: 1, tint: TINT.KEYWORD };
    }
    // Standard CODE_KIND_MAP (atlas_data.py):
    // 0: type/struct/enum/trait/interface/class, 1: impl/mod/namespace, 2: fn/method,
    // 3: const/static/field, 4: test_* fn (never TINT.ALERT), 5: explicit alert.
    if (code === 0) {
      return { code, l0, l1: endLine, name, kind: "type", priority: 3, tint: TINT.TYPE };
    }
    if (code === 1) {
      return { code, l0, l1: endLine, name, kind: "mod", priority: 2, tint: TINT.KEYWORD };
    }
    if (code === 2) {
      return { code, l0, l1: endLine, name, kind: "fn", priority: 2, tint: TINT.FN };
    }
    if (code === 3) {
      return { code, l0, l1: endLine, name, kind: "const", priority: 1, tint: TINT.KEY };
    }
    if (code === 4) {
      return { code, l0, l1: endLine, name, kind: "test", priority: 1, tint: TINT.FN };
    }
    if (code === 5) {
      return { code, l0, l1: endLine, name, kind: "alert", priority: 3, tint: TINT.ALERT };
    }
    return { code, l0, l1: endLine, name, kind: "sym", priority: 1, tint: TINT.KEYWORD };
  }

  function buildCoarseFallbackBlocks(docDesc, kind) {
    const totalLines = Math.max(1, (docDesc && docDesc.loc) || 1);
    const blocks = [];
    const metaFields = [];
    const stats = { headings: 0, tables: 0, codeBlocks: 0, images: 0, symbols: (docDesc && docDesc.sc) || 0, alerts: 0 };

    if (kind === "doc" && docDesc && Array.isArray(docDesc.doc) && docDesc.doc.length > 0) {
      const kindMap = { 0: "h1", 1: "h2", 2: "h3", 3: "para", 4: "code_fence", 5: "table", 6: "list", 7: "diagram", 8: "fm" };
      const weightMap = { 0: 10, 1: 9, 2: 8, 3: 3, 4: 4, 5: 6, 6: 3, 7: 7, 8: 5 };
      const sorted = docDesc.doc.slice().sort((a, b) => a[1] - b[1]);
      let cursor = 1;

      for (let i = 0; i < sorted.length; i++) {
        if (cursor > totalLines) break;
        const [bt, rawL0, rawL1, txt] = sorted[i];
        const l0 = Math.max(cursor, Math.min(totalLines, rawL0 || cursor));
        const l1 = Math.max(l0, Math.min(totalLines, rawL1 || l0));
        if (l0 > cursor) {
          blocks.push({
            kind: "para",
            l0: cursor,
            l1: l0 - 1,
            weight: 2,
            lines: [],
            text: "",
            baseH: Math.max(14, (l0 - cursor) * 13.0),
          });
        }
        const bk = kindMap[bt] || "para";
        if (bt <= 2) stats.headings++;
        if (bt === 5) stats.tables++;
        if (bt === 4) stats.codeBlocks++;
        if (bt === 7) stats.images++;
        blocks.push({
          kind: bk,
          level: bt <= 2 ? bt + 1 : undefined,
          l0,
          l1,
          weight: weightMap[bt] || 3,
          text: txt || "",
          lines: txt ? [txt] : [],
          baseH: bt === 0 ? 30 : bt === 1 ? 23 : bt === 2 ? 19 : Math.max(16, (l1 - l0 + 1) * 13.0),
        });
        cursor = l1 + 1;
      }
      if (cursor <= totalLines) {
        blocks.push({
          kind: "para",
          l0: cursor,
          l1: totalLines,
          weight: 2,
          lines: [],
          text: "",
          baseH: Math.max(14, (totalLines - cursor + 1) * 13.0),
        });
      }
    } else if (docDesc && Array.isArray(docDesc.syms) && docDesc.syms.length > 0) {
      const isLeanDoc = isLeanFt(docDesc.ft);
      const isDag = !!docDesc.isDag;
      const decoded = [];
      for (let i = 0; i < docDesc.syms.length; i++) {
        const d = decodeSymTuple(docDesc.syms[i], isDag, isLeanDoc);
        if (d) decoded.push(d);
      }
      decoded.sort((a, b) => a.l0 - b.l0 || b.priority - a.priority);
      stats.symbols = Math.max(stats.symbols, decoded.length);
      let cursor = 1;
      for (let i = 0; i < decoded.length; i++) {
        if (cursor > totalLines) break;
        const d = decoded[i];
        const l0 = Math.max(cursor, Math.min(totalLines, Math.round(d.l0) || cursor));
        const l1 = Math.max(l0, Math.min(totalLines, Math.round(d.l1) || l0));
        if (l0 > cursor) {
          blocks.push({
            kind: kind === "data" ? "data_run" : "code_run",
            l0: cursor,
            l1: l0 - 1,
            weight: 2,
            lines: [],
            text: "",
            hasLandmark: false,
            baseH: (l0 - cursor) * 12.5,
          });
        }
        const isAlertSym = d.tint === TINT.ALERT;
        if (isAlertSym) stats.alerts++;
        blocks.push({
          kind: kind === "data" ? "data_run" : "code_run",
          l0,
          l1,
          weight: isAlertSym ? 10 : d.priority >= 3 ? 8 : d.priority === 2 ? 6 : 4,
          lines: [],
          text: d.name,
          symCode: d.code,
          hasLandmark: true,
          hasAlert: isAlertSym,
          baseH: Math.max(14, (l1 - l0 + 1) * 12.5),
        });
        cursor = l1 + 1;
      }
      if (cursor <= totalLines) {
        blocks.push({
          kind: kind === "data" ? "data_run" : "code_run",
          l0: cursor,
          l1: totalLines,
          weight: 2,
          lines: [],
          text: "",
          hasLandmark: false,
          baseH: (totalLines - cursor + 1) * 12.5,
        });
      }
    } else if (docDesc && Array.isArray(docDesc.symbols) && docDesc.symbols.length > 0) {
      const normalized = [];
      for (let i = 0; i < docDesc.symbols.length; i++) {
        const s = docDesc.symbols[i];
        if (!s || typeof s !== "object") continue;
        const name = String(s.n != null ? s.n : s.name || "").trim();
        const rawL0 = Number(s.l != null ? s.l : s.line);
        if (!name || !Number.isFinite(rawL0) || rawL0 < 1) continue;
        const rawL1 = Number(s.e != null ? s.e : s.endLine);
        const cls = classifyLandmarkKind(s.k != null ? s.k : s.kind);
        normalized.push({
          name,
          l0: rawL0,
          l1: Number.isFinite(rawL1) && rawL1 >= rawL0 ? rawL1 : rawL0,
          priority: cls.priority,
          tint: cls.tint,
        });
      }
      normalized.sort((a, b) => a.l0 - b.l0 || b.priority - a.priority);
      stats.symbols = Math.max(stats.symbols, normalized.length);
      let cursor = 1;
      for (let i = 0; i < normalized.length; i++) {
        if (cursor > totalLines) break;
        const s = normalized[i];
        const l0 = Math.max(cursor, Math.min(totalLines, Math.round(s.l0)));
        const l1 = Math.max(l0, Math.min(totalLines, Math.round(s.l1)));
        if (l0 > cursor) {
          blocks.push({
            kind: kind === "data" ? "data_run" : "code_run",
            l0: cursor,
            l1: l0 - 1,
            weight: 2,
            lines: [],
            text: "",
            hasLandmark: false,
            baseH: (l0 - cursor) * 12.5,
          });
        }
        const isAlertSym = s.tint === TINT.ALERT;
        if (isAlertSym) stats.alerts++;
        blocks.push({
          kind: kind === "data" ? "data_run" : "code_run",
          l0,
          l1,
          weight: isAlertSym ? 10 : s.priority >= 3 ? 8 : s.priority === 2 ? 6 : 4,
          lines: [],
          text: s.name,
          hasLandmark: true,
          hasAlert: isAlertSym,
          baseH: Math.max(14, (l1 - l0 + 1) * 12.5),
        });
        cursor = l1 + 1;
      }
      if (cursor <= totalLines) {
        blocks.push({
          kind: kind === "data" ? "data_run" : "code_run",
          l0: cursor,
          l1: totalLines,
          weight: 2,
          lines: [],
          text: "",
          hasLandmark: false,
          baseH: (totalLines - cursor + 1) * 12.5,
        });
      }
    } else {
      blocks.push({
        kind: kind === "doc" ? "para" : kind === "data" ? "data_run" : "code_run",
        l0: 1,
        l1: totalLines,
        weight: 2,
        lines: [],
        text: (docDesc && (docDesc.lead || docDesc.name || docDesc.n)) || "",
        baseH: Math.max(24, totalLines * 12.5),
      });
    }

    return { blocks, metaFields, stats, totalLines };
  }

  function buildLineIndex(blocks) {
    const n = blocks.length;
    const prefix = new Float32Array(n + 1);
    let acc = 0;
    for (let i = 0; i < n; i++) {
      prefix[i] = acc;
      acc += Math.max(1, blocks[i].baseH || 12);
    }
    prefix[n] = acc;
    return { prefix, totalBaseH: Math.max(1, acc) };
  }

  function computeContentStamp(docDesc, rawText) {
    const hasRaw = typeof rawText === "string";
    const explicitStamp = docDesc && docDesc.contentStamp != null ? String(docDesc.contentStamp) : null;
    if (explicitStamp) return `${hasRaw ? "full" : "coarse"}:${explicitStamp}`;
    if (!hasRaw) return `coarse:${(docDesc && docDesc.loc) || 0}`;
    return `full:${rawText.length}:${fnv1aHash(rawText)}`;
  }

  const LANDMARK_PRI3_KINDS = new Set([
    "class", "struct", "trait", "interface", "enum", "module", "mod",
    "type", "theorem", "lemma", "inductive", "structure", "abbrev", "opaque",
    "axiom", "h1", "h2", "heading1", "heading2", "section",
  ]);
  const LANDMARK_PRI2_KINDS = new Set([
    "function", "def", "fn", "method", "macro", "instance", "constructor",
    "syntax", "elab", "simproc", "h3", "heading3",
  ]);
  const LANDMARK_ALERT_KINDS = new Set(["sorry", "admit", "alert"]);

  const SHORT_LANDMARK_KIND = Object.freeze({
    class: "cls",
    struct: "struct",
    structure: "struct",
    trait: "trait",
    interface: "iface",
    enum: "enum",
    module: "mod",
    mod: "mod",
    type: "type",
    abbrev: "type",
    opaque: "type",
    inductive: "ind",
    theorem: "thm",
    lemma: "lem",
    axiom: "ax",
    function: "fn",
    def: "def",
    fn: "fn",
    method: "def",
    macro: "mac",
    instance: "inst",
    const: "const",
    test: "test",
    h1: "H1",
    h2: "H2",
    h3: "H3",
    h4: "H4",
    sorry: "★",
    admit: "★",
    alert: "★",
  });

  function classifyLandmarkKind(rawKind, fallbackTint) {
    const k = String(rawKind || "").trim().toLowerCase();
    if (LANDMARK_ALERT_KINDS.has(k) || fallbackTint === TINT.ALERT) {
      return { kind: k || "alert", priority: 3, tint: TINT.ALERT };
    }
    if (LANDMARK_PRI3_KINDS.has(k)) {
      return { kind: k, priority: 3, tint: TINT.TYPE };
    }
    if (LANDMARK_PRI2_KINDS.has(k)) {
      return { kind: k, priority: 2, tint: TINT.FN };
    }
    if (fallbackTint === TINT.TYPE) {
      return { kind: k || "type", priority: 3, tint: TINT.TYPE };
    }
    if (fallbackTint === TINT.FN) {
      return { kind: k || "fn", priority: 2, tint: TINT.FN };
    }
    return { kind: k || "sym", priority: 1, tint: TINT.KEYWORD };
  }

  function formatLandmarkLabel(lm, includeKind) {
    if (!lm) return "";
    const name = String(lm.name || "").trim();
    if (!includeKind) return name;
    const rawKind = String(lm.kind || "").toLowerCase();
    const tag = SHORT_LANDMARK_KIND[rawKind] || "";
    if (!tag) return name;
    const lowName = name.toLowerCase();
    const lowTag = tag.toLowerCase();
    if (
      lowName === lowTag ||
      lowName.startsWith(`${lowTag} `) ||
      (rawKind && lowName.startsWith(`${rawKind} `))
    ) {
      return name;
    }
    return `${tag} ${name}`;
  }

  function extractCodeLandmarkMeta(trimmed, tint, ft) {
    const raw = String(trimmed || "").trim();
    if (!raw) return null;
    if (tint === TINT.ALERT) {
      if (isLeanFt(ft)) {
        return {
          kind: "sorry",
          name: /\badmit\b/.test(raw) ? "admit" : "sorry",
          priority: 3,
          tint: TINT.ALERT,
        };
      }
      return {
        kind: "alert",
        name: raw.slice(0, 44).trim() || "alert",
        priority: 3,
        tint: TINT.ALERT,
      };
    }
    if (/^\[+[^\]]+\]+/.test(raw)) {
      const secName = raw.replace(/\s+#.*$/, "").trim();
      return { kind: "section", name: secName, priority: 3, tint: TINT.TYPE };
    }
    let head = raw;
    while (head.startsWith("@[")) {
      let bDepth = 0;
      let endIdx = -1;
      for (let j = 1; j < head.length; j++) {
        if (head[j] === "[") bDepth++;
        else if (head[j] === "]") {
          bDepth--;
          if (bDepth === 0) {
            endIdx = j;
            break;
          }
        }
      }
      if (endIdx < 0) break;
      head = head.slice(endIdx + 1).trimStart();
    }
    const implMatch = head.match(/^(?:unsafe\s+)?impl(?:\s*<[^>]*>)?\s+(?:([A-Za-z0-9_:]+)(?:<[^>]*>)?\s+for\s+)?([A-Za-z0-9_:]+)/);
    if (implMatch) {
      const traitName = implMatch[1] || "";
      const targetName = implMatch[2] || "";
      return {
        kind: "mod",
        name: traitName ? `${traitName} for ${targetName}` : targetName || head.slice(0, 40).trim(),
        priority: 2,
        tint: TINT.KEYWORD,
      };
    }
    const constMatch = raw.match(/^export(?:\s+default)?\s+(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (constMatch) {
      const isArrow = /=>/.test(raw);
      return {
        kind: isArrow ? "fn" : "const",
        name: constMatch[1],
        priority: isArrow ? 2 : 1,
        tint: isArrow ? TINT.FN : TINT.KEYWORD,
      };
    }
    head = head.replace(
      /^(?:(?:pub(?:\([^)]*\))?|export|default|declare|private|protected|public|noncomputable|unsafe|partial|scoped|local|meta|abstract|static|override|readonly|async|const|extern(?:\s+"[^"]*")?)\s+)+/,
      ""
    );
    const m = head.match(
      /^(class|struct|structure|inductive|enum|trait|interface|type|abbrev|opaque|module|theorem|lemma|axiom|def|fn|function|method|macro|instance|syntax|elab|simproc)\b\s*([^\s(:{<=;,[`]+|`[^`]+`)?/
    );
    if (m) {
      const kw = m[1].toLowerCase();
      const symName = (m[2] || "").replace(/^`|`$/g, "").trim();
      const cls = classifyLandmarkKind(kw, tint);
      return {
        kind: cls.kind,
        name: symName || head.slice(0, 40).trim(),
        priority: cls.priority,
        tint: cls.tint,
      };
    }
    const methodMatch = head.match(/^(?:(?:get|set)\s+)?([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::\s*[^={;]+)?\s*\{/);
    if (methodMatch && !NON_METHOD_KEYWORDS.has(methodMatch[1])) {
      return {
        kind: "method",
        name: methodMatch[1],
        priority: 2,
        tint: TINT.FN,
      };
    }
    const cls = classifyLandmarkKind("", tint);
    return {
      kind: cls.kind,
      name: head.slice(0, 44).trim(),
      priority: cls.priority,
      tint: cls.tint,
    };
  }

  function extractLandmarks(desc, blocks, totalLines) {
    const maxLn = Math.max(1, totalLines || 1);
    const explicitByLine = new Map();

    function putExplicit(rawLine, rawName, kind, priority, tint, symCode) {
      const name = String(rawName || "").trim();
      const lnNum = Number(rawLine);
      if (!name || !Number.isFinite(lnNum) || lnNum < 1) return;
      const line = Math.max(1, Math.min(maxLn, Math.round(lnNum)));
      const prev = explicitByLine.get(line);
      if (!prev || priority > prev.priority) {
        const entry = { line, name, kind, priority, tint };
        if (symCode != null) entry.symCode = symCode;
        explicitByLine.set(line, entry);
      }
    }

    // Format 1: docDesc.symbols — dossier fdu symbol format [{ n, k, l }]
    if (desc && Array.isArray(desc.symbols)) {
      for (let i = 0; i < desc.symbols.length; i++) {
        const s = desc.symbols[i];
        if (!s || typeof s !== "object") continue;
        const name = s.n != null ? s.n : s.name;
        const rawKind = s.k != null ? s.k : s.kind;
        const line = s.l != null ? s.l : s.line;
        const cls = classifyLandmarkKind(rawKind);
        putExplicit(line, name, cls.kind, cls.priority, cls.tint);
      }
    }

    // Format 2: docDesc.syms — atlas 4-tuple [[code, l0, l1, name]] or mathlib4 3-tuple [[ki, ln, name]]
    if (desc && Array.isArray(desc.syms)) {
      const isLeanDoc = isLeanFt(desc.ft);
      const isDag = !!desc.isDag;
      for (let i = 0; i < desc.syms.length; i++) {
        const decoded = decodeSymTuple(desc.syms[i], isDag, isLeanDoc);
        if (!decoded) continue;
        putExplicit(decoded.l0, decoded.name, decoded.kind, decoded.priority, decoded.tint, decoded.code);
      }
    }

    // Format 3: docDesc.headings — Markdown headings [{ level, text, line }]
    if (desc && Array.isArray(desc.headings)) {
      for (let i = 0; i < desc.headings.length; i++) {
        const h = desc.headings[i];
        if (!h || typeof h !== "object") continue;
        const lvl = Math.max(1, Math.round(Number(h.level) || 1));
        const pri = lvl <= 2 ? 3 : lvl === 3 ? 2 : 1;
        const tint = lvl <= 2 ? TINT.TYPE : lvl === 3 ? TINT.FN : TINT.KEYWORD;
        putExplicit(h.line, h.text, `h${lvl}`, pri, tint);
      }
    }

    const hasExplicitNear = (ln) =>
      explicitByLine.has(ln) || explicitByLine.has(ln - 1) || explicitByLine.has(ln + 1);

    const mergedByLine = new Map(explicitByLine);

    // Merge regex-detected landmarks from parsed blocks whenever no extracted symbol exists within ±1 line
    if (Array.isArray(blocks)) {
      for (let bi = 0; bi < blocks.length; bi++) {
        const blk = blocks[bi];
        if (!blk) continue;
        if (blk.kind === "h1" || blk.kind === "h2" || blk.kind === "h3") {
          const ln = Math.max(1, Math.min(maxLn, blk.l0));
          const name = String(blk.text || "").trim();
          if (name && !hasExplicitNear(ln) && !mergedByLine.has(ln)) {
            const pri = blk.kind === "h3" ? 2 : 3;
            const tint = blk.kind === "h3" ? TINT.FN : TINT.TYPE;
            mergedByLine.set(ln, { line: ln, name, kind: blk.kind, priority: pri, tint });
          }
        } else if ((blk.kind === "code_run" || blk.kind === "data_run") && Array.isArray(blk.lines)) {
          for (let li = 0; li < blk.lines.length; li++) {
            const entry = blk.lines[li];
            if (!entry || !entry[2] || !entry[3]) continue;
            const ln = Math.max(1, Math.min(maxLn, blk.l0 + li));
            if (hasExplicitNear(ln) || mergedByLine.has(ln)) continue;
            const meta = extractCodeLandmarkMeta(entry[3], entry[1], desc && desc.ft);
            if (meta && meta.name) {
              mergedByLine.set(ln, {
                line: ln,
                name: meta.name,
                kind: meta.kind,
                priority: meta.priority,
                tint: meta.tint,
              });
            }
          }
        }
      }
    }

    const landmarks = Array.from(mergedByLine.values());
    landmarks.sort((a, b) => a.line - b.line || b.priority - a.priority);
    return landmarks;
  }

  function findEnclosingLandmark(landmarks, line) {
    if (!Array.isArray(landmarks) || landmarks.length === 0) return null;
    const ln = Number(line);
    if (!Number.isFinite(ln) || ln < landmarks[0].line) return null;
    let lo = 0;
    let hi = landmarks.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (landmarks[mid].line <= ln) lo = mid;
      else hi = mid - 1;
    }
    return landmarks[lo];
  }

  function findLandmarkRange(landmarks, l0, l1) {
    if (!Array.isArray(landmarks) || landmarks.length === 0 || l1 < l0) return [0, -1];
    const n = landmarks.length;
    if (l1 < landmarks[0].line || l0 > landmarks[n - 1].line) return [0, -1];
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (landmarks[mid].line < l0) lo = mid + 1;
      else hi = mid;
    }
    const start = lo;
    if (landmarks[start].line > l1) return [0, -1];
    lo = start;
    hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (landmarks[mid].line <= l1) lo = mid;
      else hi = mid - 1;
    }
    return [start, lo];
  }

  function buildDisplayList(docDesc, rawText, precomputedStamp) {
    const t0 = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    const desc = docDesc || {};
    const kind = inferDocKind(desc);
    const ft = String(desc.ft || (kind === "doc" ? "markdown" : kind)).toLowerCase();
    const hasRaw = typeof rawText === "string";
    const contentStamp = precomputedStamp != null ? String(precomputedStamp) : computeContentStamp(desc, rawText);

    let parsed;
    let totalLines;
    let byteLen;

    if (hasRaw) {
      const normalized = rawText.indexOf("\r") >= 0 ? rawText.replace(/\r\n?/g, "\n") : rawText;
      const rawLines = normalized.split("\n");
      totalLines = Math.max(1, rawLines.length);
      byteLen = rawText.length;
      parsed = kind === "doc" ? parseMarkdownBlocks(rawLines) : parseCodeOrDataBlocks(rawLines, kind, ft);
    } else {
      parsed = buildCoarseFallbackBlocks(desc, kind);
      totalLines = parsed.totalLines;
      byteLen = desc.bytes || desc.b || 0;
    }

    const blocks = parsed.blocks;
    if (blocks.length === 0) {
      blocks.push({ kind: "spacer", l0: 1, l1: totalLines, weight: 0, baseH: 20 });
    }

    const landmarks = extractLandmarks(desc, blocks, totalLines);
    const { prefix: lineIndex, totalBaseH } = buildLineIndex(blocks);
    const parseMs = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) - t0;
    const alertCount = parsed.stats.alerts || 0;

    const dl = {
      schema: SCHEMA_VERSION,
      complete: hasRaw,
      contentStamp,
      docId: desc.id != null ? String(desc.id) : String(desc.p || desc.path || desc.n || desc.name || "doc"),
      kind,
      ft,
      totalLines,
      totalBaseH,
      parseMs,
      alertCount,
      meta: {
        name: desc.name || desc.n || "",
        path: desc.path || desc.p || "",
        kind,
        ft,
        alertLabel:
          desc.alertLabel != null && String(desc.alertLabel).trim()
            ? String(desc.alertLabel).trim()
            : undefined,
        totalLines,
        byteLen,
        fields: parsed.metaFields,
        stats: parsed.stats,
      },
      blocks,
      landmarks,
      lineIndex,

      // O(log B) mapping: 1-based source line -> virtual Y pixel at given zoom
      lineToY(line, zoom) {
        const z = typeof zoom === "number" && zoom > 0 ? zoom : 1;
        const n = blocks.length;
        if (n === 0) return 0;
        if (line > totalLines) return totalBaseH * z;
        const ln = Math.max(1, Math.min(totalLines, line));
        let lo = 0;
        let hi = n - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (blocks[mid].l1 < ln) lo = mid + 1;
          else hi = mid;
        }
        const b = blocks[lo];
        const y0 = lineIndex[lo];
        const bH = lineIndex[lo + 1] - y0;
        const span = Math.max(1, b.l1 - b.l0 + 1);
        const frac = Math.max(0, Math.min(1, (ln - b.l0) / span));
        return (y0 + frac * bH) * z;
      },

      // O(log B) mapping: virtual Y pixel at given zoom -> 1-based source line (float)
      yToLine(y, zoom) {
        const z = typeof zoom === "number" && zoom > 0 ? zoom : 1;
        const n = blocks.length;
        if (n === 0) return 1;
        const baseY = Math.max(0, Math.min(totalBaseH, y / z));
        let lo = 0;
        let hi = n - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (lineIndex[mid + 1] <= baseY) lo = mid + 1;
          else hi = mid;
        }
        const b = blocks[lo];
        const y0 = lineIndex[lo];
        const bH = Math.max(0.001, lineIndex[lo + 1] - y0);
        const frac = Math.max(0, Math.min(1, (baseY - y0) / bH));
        const span = Math.max(1, b.l1 - b.l0 + 1);
        return Math.max(1, Math.min(totalLines, b.l0 + frac * span));
      },

      // O(log B) block slice intersecting [y0, y1] at zoom (for virtualized TileRibbon)
      findBlockRangeForY(y0, y1, zoom) {
        const z = typeof zoom === "number" && Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
        const n = blocks.length;
        if (n === 0 || y1 <= 0 || y0 >= totalBaseH * z || y1 < y0) return [0, -1];
        const by0 = Math.max(0, y0 / z);
        const by1 = Math.max(by0, y1 / z);

        let lo = 0;
        let hi = n - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (lineIndex[mid + 1] <= by0) lo = mid + 1;
          else hi = mid;
        }
        const startIdx = lo;

        lo = startIdx;
        hi = n - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (lineIndex[mid] < by1) lo = mid;
          else hi = mid - 1;
        }
        return [startIdx, Math.max(startIdx, lo)];
      },
    };

    return dl;
  }

  // ---------------------------------------------------------------------------
  // 6. ZOOM BUCKETING & DOM READER HELPERS (WEBKIT-SAFE CHUNKING + SECTIONS)
  // ---------------------------------------------------------------------------
  function quantizeZoomBucket(zoom) {
    const z = Math.max(0.05, zoom || 1);
    return Math.round(Math.log(z) / Math.log(ZOOM_BUCKET_RATIO));
  }

  function zoomForBucket(bucket) {
    return Math.pow(ZOOM_BUCKET_RATIO, bucket);
  }

  function selectMipStep(scaleFactor) {
    const s = Math.max(0.5, scaleFactor || 1);
    for (let i = 0; i < MIP_STEPS.length; i++) {
      if (s <= MIP_STEPS[i] * 1.08) return MIP_STEPS[i];
    }
    return MIP_STEPS[MIP_STEPS.length - 1];
  }

  let sharedGraphemeSegmenter = null;
  function getGraphemeSegmenter() {
    if (sharedGraphemeSegmenter !== null) return sharedGraphemeSegmenter;
    if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
      try {
        sharedGraphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
        return sharedGraphemeSegmenter;
      } catch (_err) {
        sharedGraphemeSegmenter = false;
        return false;
      }
    }
    sharedGraphemeSegmenter = false;
    return false;
  }

  // Split text into WebKit-safe UTF-16 bounded chunks (<= 65,536 code units),
  // preferring newline boundaries and keeping grapheme clusters & UTF-16 surrogate pairs intact.
  function splitTextChunks(text, maxCodeUnits) {
    const s = String(text || "");
    const maxLen =
      typeof maxCodeUnits === "number" && Number.isFinite(maxCodeUnits) && maxCodeUnits > 0
        ? Math.max(2, Math.floor(maxCodeUnits))
        : TEXT_NODE_MAX_LENGTH;
    if (s.length <= maxLen) return [s];

    const segmenter = getGraphemeSegmenter();
    const out = [];
    let pos = 0;
    while (pos < s.length) {
      let end = Math.min(s.length, pos + maxLen);
      if (end < s.length) {
        // Prefer cutting cleanly right after the last newline inside the window
        const nl = s.lastIndexOf("\n", end - 1);
        if (nl >= pos) {
          end = nl + 1;
        } else if (segmenter) {
          // Walk back to a safe ASCII sync point (including its base char) or chunk start `pos`
          // so Regional Indicator flag runs and long combining-mark clusters never lose parity.
          let winStart = end;
          while (winStart > pos) {
            const code = s.charCodeAt(winStart - 1);
            if (code >= 0x20 && code <= 0x7e) break;
            winStart--;
          }
          if (winStart > pos) winStart--;
          let winEnd = Math.min(s.length, end + 64);
          while (winEnd < s.length && s.charCodeAt(winEnd) > 0x7e && winEnd - end < 4096) {
            winEnd++;
          }
          const slice = s.slice(winStart, winEnd);
          let safeEnd = end;
          for (const seg of segmenter.segment(slice)) {
            const gStart = winStart + seg.index;
            const gEnd = gStart + seg.segment.length;
            if (gStart < end && gEnd > end) {
              if (gStart > pos) {
                safeEnd = gStart;
              } else {
                // Single grapheme exceeds maxLen: still avoid splitting a UTF-16 surrogate pair
                const prevCode = s.charCodeAt(end - 1);
                if (prevCode >= 0xd800 && prevCode <= 0xdbff && end < s.length) {
                  safeEnd = end - 1;
                }
              }
              break;
            }
          }
          end = safeEnd;
        } else {
          // Fallback: avoid splitting a UTF-16 high/low surrogate pair
          const prevCode = s.charCodeAt(end - 1);
          if (prevCode >= 0xd800 && prevCode <= 0xdbff && end < s.length) {
            end -= 1;
          }
        }
      }
      if (end <= pos) end = Math.min(s.length, pos + maxLen);
      out.push(s.slice(pos, end));
      pos = end;
    }
    return out;
  }

  // Partition Markdown DisplayList blocks into ~128-line content-visibility: auto
  // sections with deterministic intrinsic height estimates.
  function groupMarkdownSections(displayList, targetLines) {
    const blocks = (displayList && displayList.blocks) || [];
    const target = Math.max(16, targetLines || MARKDOWN_SECTION_LINES);
    const sections = [];
    if (blocks.length === 0) return sections;

    let startIdx = 0;
    let secL0 = blocks[0].l0;
    let estPx = 0;

    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      estPx += Math.max(14, (b.baseH || 14) * 1.45);
      const span = b.l1 - secL0 + 1;
      const nextIsHeading = i + 1 < blocks.length && (blocks[i + 1].kind === "h1" || blocks[i + 1].kind === "h2");
      const shouldBreak = i === blocks.length - 1 || span >= target || (span >= target * 0.6 && nextIsHeading);
      if (shouldBreak) {
        sections.push({
          startIdx,
          endIdx: i,
          l0: secL0,
          l1: b.l1,
          estHeightPx: Math.max(48, Math.round(estPx)),
        });
        if (i + 1 < blocks.length) {
          startIdx = i + 1;
          secL0 = blocks[i + 1].l0;
          estPx = 0;
        }
      }
    }
    return sections;
  }

  // ---------------------------------------------------------------------------
  // 7. CANVAS SURFACE FACTORY & THEME PALETTE HELPERS
  // OffscreenCanvas preferred with safe HTMLCanvasElement fallback for WebKit.
  // ---------------------------------------------------------------------------
  function createSurfaceCanvas(widthPx, heightPx, customFactory) {
    const w = Math.max(1, Math.round(widthPx || 1));
    const h = Math.max(1, Math.round(heightPx || 1));
    if (typeof customFactory === "function") return customFactory(w, h);
    if (typeof OffscreenCanvas !== "undefined") {
      try {
        const oc = new OffscreenCanvas(w, h);
        if (oc.getContext("2d")) return oc;
      } catch (_err) {
        // Fall back to regular canvas element
      }
    }
    if (typeof document !== "undefined" && document.createElement) {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      return c;
    }
    return null;
  }

  function hexAlpha(hex, alpha) {
    const h = String(hex || "#64748b").replace("#", "");
    const full = h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h;
    const n = parseInt(full, 16);
    if (Number.isNaN(n)) return `rgba(100,116,139,${alpha})`;
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  }

  function parseColorRgba(colorStr) {
    const s = String(colorStr || "").trim();
    if (s.startsWith("#")) {
      const h = s.slice(1);
      if (h.length === 3 || h.length === 4) {
        const r = parseInt(h[0] + h[0], 16);
        const g = parseInt(h[1] + h[1], 16);
        const b = parseInt(h[2] + h[2], 16);
        const a = h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1;
        if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
          return [r, g, b, Number.isNaN(a) ? 1 : a];
        }
      } else if (h.length === 6 || h.length === 8) {
        const r = parseInt(h.slice(0, 2), 16);
        const g = parseInt(h.slice(2, 4), 16);
        const b = parseInt(h.slice(4, 6), 16);
        const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
        if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
          return [r, g, b, Number.isNaN(a) ? 1 : a];
        }
      }
    }
    const m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
    if (m) {
      return [
        Math.max(0, Math.min(255, Number(m[1]))),
        Math.max(0, Math.min(255, Number(m[2]))),
        Math.max(0, Math.min(255, Number(m[3]))),
        m[4] !== undefined ? Math.max(0, Math.min(1, Number(m[4]))) : 1,
      ];
    }
    return null;
  }

  function srgbChannelLum(v255) {
    const c = v255 / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function relativeLuminance(r, g, b) {
    return 0.2126 * srgbChannelLum(r) + 0.7152 * srgbChannelLum(g) + 0.0722 * srgbChannelLum(b);
  }

  function contrastRatioRgb(fgRgba, bgRgb, globalAlpha) {
    const effA = Math.max(
      0,
      Math.min(1, (fgRgba[3] != null ? fgRgba[3] : 1) * (globalAlpha != null ? globalAlpha : 1))
    );
    const r = fgRgba[0] * effA + bgRgb[0] * (1 - effA);
    const g = fgRgba[1] * effA + bgRgb[1] * (1 - effA);
    const b = fgRgba[2] * effA + bgRgb[2] * (1 - effA);
    const l1 = relativeLuminance(r, g, b);
    const l2 = relativeLuminance(bgRgb[0], bgRgb[1], bgRgb[2]);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function ensureContrastInk(color, bgHex, minRatio, fallbackHex) {
    const bg = parseColorRgba(bgHex) || [255, 255, 255, 1];
    const fg = parseColorRgba(color);
    if (fg && contrastRatioRgb(fg, bg, 1) >= minRatio) return color;
    return fallbackHex;
  }

  function measureTextWidth(ctx, str, fontPx, familyKind) {
    if (!str) return 0;
    if (ctx && typeof ctx.measureText === "function") {
      try {
        const m = ctx.measureText(str);
        if (m && typeof m.width === "number" && Number.isFinite(m.width) && m.width > 0) {
          return m.width;
        }
      } catch (_err) {
        // Fall back to calibrated average character advance
      }
    }
    const r = sharedMetrics.ratios[familyKind] || DEFAULT_CHAR_RATIO.sans;
    return str.length * fontPx * r;
  }

  function truncateWithEllipsis(ctx, text, maxW, fontPx, familyKind) {
    const str = String(text || "").trim();
    if (!str || maxW <= 4) return "";
    if (measureTextWidth(ctx, str, fontPx, familyKind) <= maxW) return str;
    const ell = "…";
    const ellW = measureTextWidth(ctx, ell, fontPx, familyKind);
    if (ellW >= maxW) return ell;
    let lo = 1;
    let hi = str.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      const cand = str.slice(0, mid) + ell;
      if (measureTextWidth(ctx, cand, fontPx, familyKind) <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return str.slice(0, Math.max(1, lo)) + ell;
  }

  function resolveTheme(pal) {
    const isDark = !!(pal && pal.isDark);
    const resolved = {
      isDark,
      themeKey: "",
      fontSans:
        (pal && pal.fontSans) ||
        '"Public Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      fontSerif: (pal && pal.fontSerif) || '"Gelasio", "PT Serif", Georgia, serif',
      fontMono:
        (pal && pal.fontMono) ||
        '"Google Sans Code", ui-monospace, "SF Mono", Menlo, monospace',
      weightNormal: (pal && Number.isFinite(pal.weightNormal) && pal.weightNormal) || 400,
      weightMedium: (pal && Number.isFinite(pal.weightMedium) && pal.weightMedium) || 550,
      weightBold: (pal && Number.isFinite(pal.weightBold) && pal.weightBold) || 700,
      weightProseNormal:
        (pal && Number.isFinite(pal.weightProseNormal) && pal.weightProseNormal) || 400,
      weightProseHeading:
        (pal && Number.isFinite(pal.weightProseHeading) && pal.weightProseHeading) || 400,
      weightProseBold: (pal && Number.isFinite(pal.weightProseBold) && pal.weightProseBold) || 610,
      weightMonoNormal: (pal && Number.isFinite(pal.weightMonoNormal) && pal.weightMonoNormal) || 400,
      weightMonoBold: (pal && Number.isFinite(pal.weightMonoBold) && pal.weightMonoBold) || 580,
      fontEpoch: (pal && Number.isFinite(pal.fontEpoch) && pal.fontEpoch) || 0,
      paper: isDark ? "#1b1e27" : "#ffffff",
      surface: (pal && pal.surface) || (isDark ? "#1f232d" : "#ffffff"),
      bg: (pal && pal.bg) || (isDark ? "#15171e" : "#f8fafc"),
      border: (pal && pal.border) || (isDark ? "#373d48" : "#cbd5e1"),
      borderStrong: (pal && pal.borderStrong) || (isDark ? "#49515f" : "#94a3b8"),
      text: (pal && pal.text) || (isDark ? "#e7ebef" : "#16161a"),
      textMeta: (pal && pal.textMeta) || (isDark ? "#b9c0cb" : "#3b3b42"),
      textMuted: (pal && pal.textMuted) || (isDark ? "#a4acb7" : "#64748b"),
      accent: (pal && pal.accent) || (isDark ? "#68b5f8" : "#1474b8"),
      statusError: (pal && pal.statusError) || (isDark ? "#ff7064" : "#dc2828"),
      ftMdBg: (pal && pal.ftMdBg) || (isDark ? "#202e3c" : "#edf2f8"),
      ftMdBorder: (pal && pal.ftMdBorder) || (isDark ? "#3f5263" : "#c3d1df"),
      inkStrong: isDark ? "#e7ebef" : "#121212",
      inkMid: isDark ? "#bcc4d0" : "#384252",
      inkBody: isDark ? "rgba(226,232,240,0.72)" : "rgba(28,36,48,0.68)",
      inkSketch: isDark ? "rgba(231,235,239,0.22)" : "rgba(18,18,18,0.18)",
      codeBg: (pal && pal.codeBg) || (isDark ? "#262b36" : "#f1f4f8"),
      tintColors:
        (pal && Array.isArray(pal.tintColors) && pal.tintColors.length >= 7)
          ? pal.tintColors
          : isDark
            ? ["#c8d0dc", "#7c8899", "#b99ff5", "#81bbf2", "#f1807d", "#81bbf2", "#ff7064"]
            : ["#2d3748", "#6b7685", "#6b35b6", "#245d8f", "#b92733", "#1e5686", "#dc2828"],
    };
    const sig = [
      isDark ? "d" : "l",
      resolved.fontSans,
      resolved.fontSerif,
      resolved.fontMono,
      String(resolved.weightNormal),
      String(resolved.weightMedium),
      String(resolved.weightBold),
      String(resolved.weightProseNormal),
      String(resolved.weightProseHeading),
      String(resolved.weightProseBold),
      String(resolved.weightMonoNormal),
      String(resolved.weightMonoBold),
      String(resolved.fontEpoch),
      resolved.surface,
      resolved.bg,
      resolved.border,
      resolved.borderStrong,
      resolved.text,
      resolved.textMeta,
      resolved.textMuted,
      resolved.accent,
      resolved.statusError,
      resolved.ftMdBg,
      resolved.ftMdBorder,
      resolved.codeBg,
      resolved.tintColors.slice(0, 7).join(","),
    ].join("\0");
    resolved.themeKey = `${isDark ? "dark" : "light"}:${fnv1aHash(sig)}`;
    return resolved;
  }

  function formatCompact(n) {
    if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
    if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
    return String(n);
  }

  function drawFoldedPage(ctx, x, y, w, h, fold) {
    const f = Math.min(fold, w * 0.35, h * 0.25);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w - f, y);
    ctx.lineTo(x + w, y + f);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  }

  // ---------------------------------------------------------------------------
  // 8. L1: CARD ATLAS (SHARED MIP-CACHED GPU TEXTURE PAGES FOR CONTACT SHEETS)
  // Packs contact-sheet card thumbnails into 1024x1024 device-px AtlasPages
  // managed by SurfaceBudget ("atlas" pool, <= 64 MiB default). Supports
  // quantized MipSteps, instant fallback blitting on zoom, and 6ms idle slicing.
  // ---------------------------------------------------------------------------
  function createCardAtlas(budget, telemetry, opts) {
    const pageSize = Math.max(256, Math.min(2048, (opts && opts.pageSize) || 1024));
    const rawBudget = opts && typeof opts.frameBudgetMs === "number" ? opts.frameBudgetMs : 6.0;
    const frameBudgetMs = Number.isFinite(rawBudget) ? Math.max(0, rawBudget) : 6.0;
    const surfaceFactory = opts && opts.surfaceFactory;

    let pageSeq = 0;
    const pages = new Map();       // pageKey -> { key, canvas, ctx, shelfX, shelfY, shelfH, slotKeys: Set }
    const slots = new Map();       // cacheKey -> { pageKey, x, y, w, h, cssW, cssH, mipStep, docKey }
    const docFallbacks = new Map(); // docKey -> cacheKey (most recent rendered slot for instant zoom fallback)
    const pendingQueue = new Map(); // cacheKey -> { docKey, cssW, cssH, mipStep, dpr, drawBaseFn, onDirty }

    let activePageKey = null;
    let frameStartMs = 0;
    let frameRastered = 0;
    let pumpScheduled = false;
    let pumpRafId = null;

    function nowMs() {
      return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    }

    function onPageEvicted(pageKey) {
      const page = pages.get(pageKey);
      if (!page) return;
      for (const sk of page.slotKeys) {
        const rec = slots.get(sk);
        slots.delete(sk);
        if (rec && docFallbacks.get(rec.docKey) === sk) {
          docFallbacks.delete(rec.docKey);
        }
      }
      pages.delete(pageKey);
      if (activePageKey === pageKey) activePageKey = null;
    }

    function allocatePage() {
      const canvas = createSurfaceCanvas(pageSize, pageSize, surfaceFactory);
      if (!canvas) return null;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        releaseCanvasBackingStore(canvas);
        return null;
      }
      const pageKey = `atlas-p${++pageSeq}`;
      const bytes = pageSize * pageSize * 4;
      const page = {
        key: pageKey,
        canvas,
        ctx,
        shelfX: 1,
        shelfY: 1,
        shelfH: 0,
        slotKeys: new Set(),
      };
      pages.set(pageKey, page);
      const ok = budget.put("atlas", pageKey, canvas, bytes, () => onPageEvicted(pageKey));
      if (!ok) {
        pages.delete(pageKey);
        return null;
      }
      activePageKey = pageKey;
      return page;
    }

    function allocateSlot(slotW, slotH) {
      const wPx = Math.min(pageSize - 2, Math.max(8, Math.ceil(slotW)));
      const hPx = Math.min(pageSize - 2, Math.max(8, Math.ceil(slotH)));
      let page = activePageKey ? pages.get(activePageKey) : null;

      if (page) {
        if (page.shelfX + wPx + 1 > pageSize) {
          page.shelfX = 1;
          page.shelfY += page.shelfH + 1;
          page.shelfH = 0;
        }
        if (page.shelfY + hPx + 1 > pageSize) {
          page = null;
        }
      }
      if (!page) {
        page = allocatePage();
        if (!page) return null;
      }

      const x = page.shelfX;
      const y = page.shelfY;
      page.shelfX += wPx + 1;
      if (hPx > page.shelfH) page.shelfH = hPx;
      return { page, x, y, w: wPx, h: hPx };
    }

    function rasterSlot(cacheKey, docKey, cssW, cssH, mipStep, dpr, drawBaseFn) {
      const scale = mipStep * dpr;
      const wPx = Math.min(pageSize - 2, Math.max(8, Math.ceil(cssW * scale)));
      const hPx = Math.min(pageSize - 2, Math.max(8, Math.ceil(cssH * scale)));
      const alloc = allocateSlot(wPx, hPx);
      if (!alloc) return null;

      const t0 = nowMs();
      const sCtx = alloc.page.ctx;
      sCtx.save();
      sCtx.setTransform(1, 0, 0, 1, 0, 0);
      sCtx.clearRect(alloc.x, alloc.y, alloc.w, alloc.h);
      sCtx.beginPath();
      sCtx.rect(alloc.x, alloc.y, alloc.w, alloc.h);
      sCtx.clip();
      const sx = alloc.w / Math.max(1, cssW);
      const sy = alloc.h / Math.max(1, cssH);
      sCtx.setTransform(sx, 0, 0, sy, alloc.x, alloc.y);
      drawBaseFn(sCtx, cssW, cssH, mipStep);
      sCtx.restore();

      const slot = {
        pageKey: alloc.page.key,
        x: alloc.x,
        y: alloc.y,
        w: alloc.w,
        h: alloc.h,
        cssW,
        cssH,
        mipStep,
        docKey,
      };
      alloc.page.slotKeys.add(cacheKey);
      slots.set(cacheKey, slot);
      docFallbacks.set(docKey, cacheKey);

      if (telemetry) {
        telemetry.atlasMisses++;
        telemetry.atlasRasterMs += nowMs() - t0;
      }
      return slot;
    }

    function schedulePump() {
      if (frameBudgetMs <= 0 || pumpScheduled || pendingQueue.size === 0) return;
      const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : null;
      if (!raf) return;
      pumpScheduled = true;
      pumpRafId = raf(() => {
        pumpRafId = null;
        pumpScheduled = false;
        const start = nowMs();
        const dirtyCallbacks = new Set();
        let processed = 0;
        let allocFailed = false;
        while (pendingQueue.size > 0 && (processed === 0 || nowMs() - start < frameBudgetMs)) {
          const entry = pendingQueue.entries().next().value;
          const [ck, job] = entry;
          pendingQueue.delete(ck);
          if (!slots.has(ck)) {
            processed++;
            const slot = rasterSlot(ck, job.docKey, job.cssW, job.cssH, job.mipStep, job.dpr, job.drawBaseFn);
            if (slot !== null) {
              if (typeof job.onDirty === "function") dirtyCallbacks.add(job.onDirty);
            } else {
              allocFailed = true;
              pendingQueue.clear();
              break;
            }
          }
        }
        for (const cb of dirtyCallbacks) cb();
        if (!allocFailed && pendingQueue.size > 0) schedulePump();
      });
    }

    let currentOwner = "default";

    return {
      pageSize,

      beginFrame(activeMipStep, ownerId) {
        currentOwner = ownerId || "default";
        frameStartMs = nowMs();
        frameRastered = 0;
        if (typeof activeMipStep === "number" && pendingQueue.size > 0) {
          for (const [ck, job] of pendingQueue.entries()) {
            if (job.owner === currentOwner && job.mipStep !== activeMipStep) {
              pendingQueue.delete(ck);
            }
          }
        }
      },

      drawCard(ctx, destX, destY, destW, destH, docKey, mipStep, cacheKey, dpr, drawBaseFn, onDirty) {
        const hit = slots.get(cacheKey);
        if (hit) {
          const page = pages.get(hit.pageKey);
          if (page) {
            budget.get("atlas", hit.pageKey); // Touch page LRU
            ctx.drawImage(page.canvas, hit.x, hit.y, hit.w, hit.h, destX, destY, destW, destH);
            if (telemetry) telemetry.atlasHits++;
            return true;
          }
          slots.delete(cacheKey);
        }

        const withinBudget = nowMs() - frameStartMs < frameBudgetMs || frameRastered < 4;
        let attemptedFailed = false;
        if (withinBudget) {
          const created = rasterSlot(cacheKey, docKey, destW, destH, mipStep, dpr, drawBaseFn);
          frameRastered++;
          if (created) {
            const page = pages.get(created.pageKey);
            if (page) {
              ctx.drawImage(page.canvas, created.x, created.y, created.w, created.h, destX, destY, destW, destH);
              return true;
            }
          } else {
            attemptedFailed = true;
          }
        }

        // Over per-frame raster slice: blit best fallback mip slot if cached and queue target mip!
        const fbKey = docFallbacks.get(docKey);
        const fbSlot = fbKey ? slots.get(fbKey) : null;
        if (fbSlot) {
          const fbPage = pages.get(fbSlot.pageKey);
          if (fbPage) {
            ctx.drawImage(fbPage.canvas, fbSlot.x, fbSlot.y, fbSlot.w, fbSlot.h, destX, destY, destW, destH);
          }
        } else {
          // Cold fallback: draw synchronously so card never appears blank on first paint
          ctx.save();
          ctx.translate(destX, destY);
          drawBaseFn(ctx, destW, destH, mipStep);
          ctx.restore();
        }

        const pageFitsBudget = !(budget.caps && pageSize * pageSize * 4 > budget.caps.atlas);
        const MAX_PENDING_CARDS = 256;
        if (!attemptedFailed && pageFitsBudget && !pendingQueue.has(cacheKey)) {
          while (pendingQueue.size >= MAX_PENDING_CARDS) {
            const oldestKey = pendingQueue.keys().next().value;
            pendingQueue.delete(oldestKey);
          }
          pendingQueue.set(cacheKey, { owner: currentOwner, docKey, cssW: destW, cssH: destH, mipStep, dpr, drawBaseFn, onDirty });
          schedulePump();
        }
        return false;
      },

      cancelPending() {
        pendingQueue.clear();
        if (pumpRafId != null && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(pumpRafId);
        }
        pumpRafId = null;
        pumpScheduled = false;
      },

      invalidate() {
        this.cancelPending();
        budget.clearPool("atlas");
        pages.clear();
        slots.clear();
        docFallbacks.clear();
        activePageKey = null;
      },

      dispose() {
        this.invalidate();
      },

      stats() {
        return {
          pages: pages.size,
          slots: slots.size,
          pending: pendingQueue.size,
        };
      },
    };
  }

  // ---------------------------------------------------------------------------
  // 9. L2: FIT STRIP (MONOTONIC WHOLE-DOCUMENT OVERVIEW & TOOLTIP RENDERER)
  // Renders 100% of DisplayList lines [1 .. totalLines] monotonically with
  // physical-pixel LodPolicy cross-fades, font-batched DrawBatch, zero blank
  // bands, and SurfaceBudget ("fit" pool) bitmap caching.
  // ---------------------------------------------------------------------------
  function hash01(seed) {
    let x = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
  }

  function heatColor(deg, T) {
    if (deg >= 25) return "#dc2626";
    if (deg >= 12) return "#ea580c";
    if (deg >= 5) return "#d97706";
    if (deg >= 1) return "#2563eb";
    return T.isDark ? "#334155" : "#cbd5e1";
  }

  function shortTitle(name) {
    return String(name || "").replace(/\.(rs|lean|py|ts|tsx|js|jsx|md|json|jsonl|toml|yaml|yml|txt|sh)$/i, "");
  }

  function drawFitStripLandmarks(ctx, dl, T, trackX, trackW, trackY0, trackY1, bgCol) {
    const landmarks = dl && dl.landmarks;
    if (!Array.isArray(landmarks) || landmarks.length === 0) return;
    const trackH = Math.max(1, trackY1 - trackY0);
    const totalLines = Math.max(1, dl.totalLines);
    const minGap = 14;
    const pillH = 11.5;
    const halfPill = pillH * 0.5;

    const placed = [];
    const canPlace = (y) => {
      for (let i = 0; i < placed.length; i++) {
        if (Math.abs(placed[i].y - y) < minGap) return false;
      }
      return true;
    };

    const tryAdd = (lm) => {
      const rawY = trackY0 + ((lm.line - 1) / totalLines) * trackH;
      const y = Math.max(trackY0 + halfPill + 0.5, Math.min(trackY1 - halfPill - 0.5, rawY));
      if (!canPlace(y)) return;
      placed.push({ lm, rawY, y });
    };

    // First pass: priority >= 3 landmarks (alerts first, then classes / types / H1 / H2 by line)
    for (let i = 0; i < landmarks.length; i++) {
      if (landmarks[i].tint === TINT.ALERT) tryAdd(landmarks[i]);
    }
    for (let i = 0; i < landmarks.length; i++) {
      if (landmarks[i].priority >= 3 && landmarks[i].tint !== TINT.ALERT) tryAdd(landmarks[i]);
    }
    // Second pass: priority === 2 landmarks (functions / defs / methods / H3) filling remaining >= 14px gaps
    for (let i = 0; i < landmarks.length; i++) {
      if (landmarks[i].priority === 2) tryAdd(landmarks[i]);
    }
    // Fallback for files with only priority === 1 symbols
    if (placed.length < 3) {
      for (let i = 0; i < landmarks.length; i++) {
        if (landmarks[i].priority === 1) tryAdd(landmarks[i]);
      }
    }
    if (placed.length === 0) return;

    placed.sort((a, b) => a.y - b.y);

    const fontPx = 8.5;
    const font = `${T.weightBold} ${fontPx}px ${T.fontSans}`;
    const lineFontPx = 7.0;
    const lineFont = `${T.weightMonoNormal} ${lineFontPx}px ${T.fontMono}`;
    const primaryInk = ensureContrastInk(T.text, bgCol, 10.0, T.isDark ? "#f1f5f9" : "#111827");
    const secondaryInk = ensureContrastInk(T.textMeta, bgCol, 5.2, T.isDark ? "#a8b3c2" : "#475569");
    const alertInk = ensureContrastInk(T.statusError, bgCol, 4.8, T.isDark ? "#ff7a70" : "#b91c1c");
    const pillX = trackX + 4.5;
    const maxPillW = Math.max(24, trackW - 6.5);
    const showLineNumbers = maxPillW >= 80;
    const lmBatch = createDrawBatch();

    ctx.save();
    ctx.beginPath();
    ctx.rect(trackX - 1, trackY0, trackW + 2, trackH);
    ctx.clip();

    for (let i = 0; i < placed.length; i++) {
      const { lm, rawY, y } = placed[i];
      const tint = lm.tint === TINT.ALERT ? alertInk : (T.tintColors[lm.tint] || T.accent);

      // Crisp full-width subtle hairline
      ctx.fillStyle = hexAlpha(tint, T.isDark ? 0.24 : 0.16);
      ctx.fillRect(trackX, rawY, trackW, 0.75);

      // 3px left kind bar
      ctx.fillStyle = tint;
      ctx.fillRect(trackX, y - halfPill, 3, pillH);

      const lineLabel = showLineNumbers ? `L${lm.line}` : "";
      let lineW = 0;
      if (showLineNumbers) {
        ctx.font = lineFont;
        lineW = Math.ceil(measureTextWidth(ctx, lineLabel, lineFontPx, "mono")) + 5;
      }

      // Compact high-contrast pill
      const fullLabel = formatLandmarkLabel(lm, true);
      ctx.font = font;
      const availLabelW = Math.max(16, maxPillW - 8 - lineW);
      const clipped = truncateWithEllipsis(ctx, fullLabel, availLabelW, fontPx, "sans");
      const labelW = Math.ceil(measureTextWidth(ctx, clipped, fontPx, "sans"));
      const pillW = Math.min(maxPillW, Math.max(24, labelW + lineW + 8));
      const pillY = y - halfPill;

      ctx.fillStyle = hexAlpha(bgCol, T.isDark ? 0.94 : 0.95);
      ctx.fillRect(pillX, pillY, pillW, pillH);
      ctx.strokeStyle = hexAlpha(tint, 0.42);
      ctx.lineWidth = 0.6;
      ctx.strokeRect(pillX + 0.3, pillY + 0.3, pillW - 0.6, pillH - 0.6);

      lmBatch.push(
        font,
        lm.tint === TINT.ALERT ? alertInk : primaryInk,
        1,
        "middle",
        "left",
        clipped,
        pillX + 4,
        y
      );
      if (showLineNumbers) {
        lmBatch.push(
          lineFont,
          secondaryInk,
          1,
          "middle",
          "right",
          lineLabel,
          pillX + pillW - 3.5,
          y
        );
      }
    }

    lmBatch.flush(ctx);
    ctx.restore();
  }

  function drawFitStripDocument(ctx, dl, T, lod, opts) {
    const cssW = opts.cssW;
    const cssH = opts.cssH;
    const isMinimap = !!opts.isMinimap;
    const accent = opts.accentColor || T.accent;
    const px = 4;
    const py = 4;
    const pw = cssW - 8;
    const ph = cssH - 8;
    const fold = isMinimap ? 10 : 13;

    // Folded archival page frame
    ctx.save();
    ctx.shadowColor = T.isDark ? "rgba(0,0,0,0.45)" : "rgba(0,0,0,0.12)";
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 2;
    drawFoldedPage(ctx, px, py, pw, ph, fold);
    ctx.fillStyle = T.surface;
    ctx.fill();
    ctx.restore();

    drawFoldedPage(ctx, px, py, pw, ph, fold);
    ctx.fillStyle = hexAlpha(T.ftMdBg, 0.42);
    ctx.fill();
    ctx.strokeStyle = T.ftMdBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.fillRect(px + 1, py + 1, 22, 3);

    ctx.beginPath();
    ctx.moveTo(px + pw - fold, py);
    ctx.lineTo(px + pw - fold, py + fold);
    ctx.lineTo(px + pw, py + fold);
    ctx.closePath();
    ctx.fillStyle = T.ftMdBorder;
    ctx.fill();
    ctx.strokeStyle = T.borderStrong;
    ctx.lineWidth = 0.75;
    ctx.stroke();

    const ix = px + 6;
    const iw = pw - 12;
    const batch = createDrawBatch();

    batch.push(
      `${T.weightMonoBold || 580} 6.2px ${T.fontMono}`,
      T.textMuted,
      1,
      "top",
      "left",
      sharedMetrics.clipMicro(shortTitle(dl.meta.name).toUpperCase(), iw - fold, 6.2, "mono"),
      ix,
      py + 5.5
    );

    ctx.strokeStyle = T.isDark ? "rgba(148,163,184,0.18)" : "rgba(15,23,42,0.10)";
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(ix, py + 15);
    ctx.lineTo(px + pw - 6, py + 15);
    ctx.stroke();

    const bodyY0 = py + 18;
    const bodyY1 = py + ph - 15;
    const bodyH = Math.max(24, bodyY1 - bodyY0);
    const totalLines = Math.max(1, dl.totalLines);
    const blocks = dl.blocks;

    // Partition [bodyY0 .. bodyY1] into monotonic vertical Bands mapped 1:1 to source lines
    const pitch = Math.max(lod.minLinePitchPx, bodyH / Math.max(1, Math.min(totalLines, Math.floor(bodyH / lod.minLinePitchPx))));
    const nBands = Math.max(1, Math.min(totalLines, Math.floor(bodyH / pitch)));
    const bandH = bodyH / nBands;
    const bodyPx = Math.max(2.1, Math.min(4.8, bandH * 0.86));
    const h1Px = Math.max(bodyPx + 2.2, Math.min(8.4, bodyPx * 2.0));
    const h2Px = Math.max(bodyPx + 1.2, Math.min(6.6, bodyPx * 1.55));
    const h3Px = Math.max(bodyPx + 0.6, Math.min(5.5, bodyPx * 1.25));

    const rTitle = lod.resolve("title", h1Px, 1);
    const rHead2 = lod.resolve("heading", h2Px, 1);
    const rHead3 = lod.resolve("heading", h3Px, 1);
    const rFm = lod.resolve("frontmatter", Math.min(3.8, bodyPx * 0.92), 1);
    const rTable = lod.resolve("table", Math.min(4.0, bodyPx * 0.92), 1);
    const rDiag = lod.resolve("diagram", Math.min(4.8, bodyPx + 0.6), 1);
    const rProse = lod.resolve("prose", bodyPx, 1);
    const rCode = lod.resolve("code", Math.min(3.9, bodyPx * 0.92), 1);

    ctx.save();
    ctx.beginPath();
    ctx.rect(ix - 1, bodyY0, iw + 2, bodyH);
    ctx.clip();

    // Advance block cursor linearly (O(nBands + blocks.length) total!)
    let bPtr = 0;
    let skipUntilY = bodyY0;

    for (let b = 0; b < nBands; b++) {
      const y = bodyY0 + b * bandH;
      if (y < skipUntilY - 0.5) continue;

      const l0 = 1 + Math.floor((b / nBands) * totalLines);
      const l1 = Math.max(l0, Math.min(totalLines, Math.floor(((b + 1) / nBands) * totalLines)));

      while (bPtr < blocks.length && blocks[bPtr].l1 < l0) bPtr++;

      // Pick highest-weight non-spacer block overlapping [l0 .. l1]
      let pick = null;
      let pickPri = -1;
      for (let bi = bPtr; bi < blocks.length && blocks[bi].l0 <= l1; bi++) {
        const blk = blocks[bi];
        if (blk.kind === "spacer" || blk.kind === "hr") continue;
        if (blk.weight > pickPri) {
          pick = blk;
          pickPri = blk.weight;
        }
      }
      if (!pick) continue;

      // Choose the exact intra-block line corresponding to band midpoint for zero repetition
      const midLn = Math.floor((l0 + l1) * 0.5);
      const relIdx = Math.max(0, midLn - pick.l0);

      if (pick.kind === "h1") {
        const bh = Math.min(bodyY1 - y, Math.max(bandH, h1Px + 3.4));
        ctx.fillStyle = hexAlpha(accent, T.isDark ? 0.22 : 0.11);
        ctx.fillRect(ix, y, iw, bh);
        ctx.fillStyle = accent;
        ctx.fillRect(ix, y, 2.2, bh);
        if (rTitle.sketchAlpha > 0.02) {
          ctx.fillStyle = T.inkStrong;
          ctx.globalAlpha = rTitle.sketchAlpha;
          ctx.fillRect(ix + 4, y + bh * 0.3, iw * 0.72, Math.max(2, bh * 0.4));
          ctx.globalAlpha = 1;
        }
        if (rTitle.textAlpha > 0.02 && pick.text) {
          batch.push(
            `${T.weightProseHeading || 400} ${h1Px.toFixed(1)}px ${T.fontSerif}`,
            T.inkStrong,
            rTitle.textAlpha,
            "middle",
            "left",
            sharedMetrics.clipMicro(pick.text, iw - 5, h1Px, "serif"),
            ix + 4,
            y + bh / 2
          );
        }
        skipUntilY = y + bh + 1.2;
      } else if (pick.kind === "h2") {
        const bh = Math.min(bodyY1 - y, Math.max(bandH, h2Px + 2.4));
        if (rHead2.sketchAlpha > 0.02) {
          ctx.fillStyle = T.inkStrong;
          ctx.globalAlpha = rHead2.sketchAlpha;
          ctx.fillRect(ix, y + 0.8, iw * 0.62, Math.max(1.6, bh * 0.45));
          ctx.globalAlpha = 1;
        }
        if (rHead2.textAlpha > 0.02 && pick.text) {
          batch.push(
            `italic ${T.weightProseHeading || 400} ${h2Px.toFixed(1)}px ${T.fontSerif}`,
            T.inkStrong,
            rHead2.textAlpha,
            "top",
            "left",
            sharedMetrics.clipMicro(pick.text, iw, h2Px, "serif"),
            ix,
            y + 0.4
          );
        }
        ctx.fillStyle = T.isDark ? "rgba(148,163,184,0.20)" : "rgba(15,23,42,0.12)";
        ctx.fillRect(ix, y + bh - 0.8, iw, 0.6);
        skipUntilY = y + bh + 0.8;
      } else if (pick.kind === "h3" || pick.kind === "h4") {
        const bh = Math.min(bodyY1 - y, Math.max(bandH, h3Px + 1.6));
        if (rHead3.sketchAlpha > 0.02) {
          ctx.fillStyle = T.inkMid;
          ctx.globalAlpha = rHead3.sketchAlpha;
          ctx.fillRect(ix + 1.5, y + 0.8, iw * 0.48, Math.max(1.3, bh * 0.4));
          ctx.globalAlpha = 1;
        }
        if (rHead3.textAlpha > 0.02 && pick.text) {
          batch.push(
            `${T.weightBold || 700} ${h3Px.toFixed(1)}px ${T.fontSans}`,
            T.inkMid,
            rHead3.textAlpha,
            "top",
            "left",
            sharedMetrics.clipMicro(pick.text, iw - 2, h3Px, "sans"),
            ix + 1.5,
            y + 0.3
          );
        }
        skipUntilY = y + bh + 0.5;
      } else if (pick.kind === "diagram") {
        const bh = Math.min(bodyY1 - y, Math.max(5.0, Math.min(18, bandH * 3)));
        ctx.fillStyle = T.isDark ? "rgba(104,181,248,0.10)" : "rgba(20,116,184,0.07)";
        ctx.fillRect(ix, y, iw, bh);
        ctx.strokeStyle = hexAlpha(accent, 0.45);
        ctx.lineWidth = 0.6;
        ctx.strokeRect(ix + 0.3, y + 0.3, iw - 0.6, bh - 0.6);
        if (bh >= 8 && rDiag.textAlpha > 0.02 && pick.text) {
          const dPx = Math.min(4.8, bodyPx + 0.6);
          batch.push(
            `${T.weightMedium || 550} ${dPx.toFixed(1)}px ${T.fontSans}`,
            T.inkMid,
            rDiag.textAlpha,
            "middle",
            "left",
            sharedMetrics.clipMicro(`▣ ${pick.text}`, iw - 4, dPx, "sans"),
            ix + 2.5,
            y + bh / 2
          );
        }
        skipUntilY = y + bh + 1;
      } else if (pick.kind === "table") {
        const rh = Math.max(bandH, 2.4);
        ctx.fillStyle = b % 2 === 0
          ? (T.isDark ? "rgba(148,163,184,0.09)" : "rgba(15,23,42,0.045)")
          : (T.isDark ? "rgba(148,163,184,0.03)" : "rgba(15,23,42,0.015)");
        ctx.fillRect(ix, y, iw, rh);
        ctx.strokeStyle = T.isDark ? "rgba(148,163,184,0.28)" : "rgba(15,23,42,0.18)";
        ctx.lineWidth = 0.45;
        ctx.strokeRect(ix, y, iw, rh);
        const rows = pick.rows || [];
        const rowCells = rows.length > 0 ? rows[Math.min(rows.length - 1, relIdx)] : [];
        const nCols = Math.max(2, Math.min(4, pick.cols || (rowCells && rowCells.length) || 3));
        for (let c = 1; c < nCols; c++) {
          const cx = ix + (iw * c) / nCols;
          ctx.beginPath();
          ctx.moveTo(cx, y);
          ctx.lineTo(cx, y + rh);
          ctx.stroke();
        }
        if (rTable.textAlpha > 0.02 && rowCells && rowCells.length > 0) {
          const tPx = Math.max(2.1, Math.min(4.0, bodyPx * 0.92));
          const colW = iw / nCols;
          const font = `${T.weightMedium || 550} ${tPx.toFixed(1)}px ${T.fontSans}`;
          for (let c = 0; c < Math.min(nCols, rowCells.length); c++) {
            if (!rowCells[c]) continue;
            batch.push(
              font,
              T.inkMid,
              rTable.textAlpha,
              "middle",
              "left",
              sharedMetrics.clipMicro(rowCells[c], colW - 2.5, tPx, "sans"),
              ix + c * colW + 1.5,
              y + rh / 2
            );
          }
        }
      } else if (pick.kind === "fm") {
        ctx.fillStyle = T.isDark ? "rgba(148,163,184,0.10)" : "rgba(15,23,42,0.05)";
        ctx.fillRect(ix, y, iw, Math.max(bandH, 2.2));
        const fmLine = (pick.lines && pick.lines[Math.min(pick.lines.length - 1, relIdx)]) || pick.text;
        if (rFm.textAlpha > 0.02 && fmLine) {
          const mPx = Math.max(2.1, Math.min(3.8, bodyPx * 0.92));
          batch.push(
            `${T.weightMonoBold || 580} ${mPx.toFixed(1)}px ${T.fontMono}`,
            T.textMuted,
            rFm.textAlpha,
            "middle",
            "left",
            sharedMetrics.clipMicro(fmLine, iw - 3, mPx, "mono"),
            ix + 2,
            y + bandH / 2
          );
        }
      } else if (pick.kind === "code_fence") {
        ctx.fillStyle = T.codeBg;
        ctx.fillRect(ix, y, iw, Math.max(bandH, 2.2));
        ctx.fillStyle = hexAlpha(accent, 0.35);
        ctx.fillRect(ix, y, 1.2, Math.max(bandH, 2.2));
        const cEntry = pick.lines && pick.lines.length > 0 ? pick.lines[Math.min(pick.lines.length - 1, Math.max(0, relIdx - 1))] : null;
        if (cEntry && cEntry[3]) {
          const ind = Math.min(18, cEntry[0] * 1.4);
          if (rCode.sketchAlpha > 0.02) {
            ctx.fillStyle = T.textMuted;
            ctx.globalAlpha = 0.36 * rCode.sketchAlpha;
            ctx.fillRect(ix + 2.5 + ind, y + bandH * 0.3, Math.min(iw - ind - 4, Math.max(6, cEntry[3].length * 1.3)), Math.max(1, bandH * 0.4));
            ctx.globalAlpha = 1;
          }
          if (rCode.textAlpha > 0.02) {
            const cPx = Math.max(2.0, Math.min(3.9, bodyPx * 0.92));
            batch.push(
              `${T.weightMonoNormal || 400} ${cPx.toFixed(1)}px ${T.fontMono}`,
              T.tintColors[cEntry[1]] || T.inkMid,
              rCode.textAlpha,
              "middle",
              "left",
              sharedMetrics.clipMicro(cEntry[3], iw - ind - 3, cPx, "mono"),
              ix + 2.5 + ind,
              y + bandH / 2
            );
          }
        }
      } else {
        // para / list / quote -> proportional sketch + smooth Retina micro-text crossfade!
        const isList = pick.kind === "list";
        const isQuote = pick.kind === "quote";
        const xOff = isList ? 4.5 : isQuote ? 4.0 : 0;
        if (isList) {
          ctx.fillStyle = accent;
          ctx.fillRect(ix + 1.2, y + bandH * 0.35, 1.5, 1.5);
        } else if (isQuote) {
          ctx.fillStyle = T.borderStrong;
          ctx.fillRect(ix, y, 1.5, Math.max(bandH, 2.2));
        }
        const txt = (pick.lines && pick.lines.length > 0 ? pick.lines[Math.min(pick.lines.length - 1, relIdx)] : pick.text) || "";
        if (rProse.sketchAlpha > 0.02 || !txt) {
          const frac = txt ? Math.min(0.96, Math.max(0.28, txt.length / 72)) : 0.62 + hash01(b * 19 + l0) * 0.32;
          ctx.fillStyle = T.inkSketch;
          ctx.globalAlpha = txt ? rProse.sketchAlpha : 0.85;
          ctx.fillRect(ix + xOff, y + bandH * 0.3, (iw - xOff) * frac, Math.max(1.1, bandH * 0.42));
          ctx.globalAlpha = 1;
        }
        if (rProse.textAlpha > 0.02 && txt) {
          batch.push(
            `${T.weightProseNormal || 400} ${bodyPx.toFixed(1)}px ${T.fontSerif}`,
            T.inkBody,
            rProse.textAlpha,
            "middle",
            "left",
            sharedMetrics.clipMicro(txt, iw - xOff, bodyPx, "serif"),
            ix + xOff,
            y + bandH / 2
          );
        }
      }
    }

    batch.flush(ctx);
    ctx.restore();

    if (
      opts.showLandmarks !== false &&
      cssW >= 150 &&
      cssH >= 240 &&
      Array.isArray(dl.landmarks) &&
      dl.landmarks.length > 0
    ) {
      drawFitStripLandmarks(ctx, dl, T, ix, iw, bodyY0, bodyY1, T.surface);
    }

    // Footer metadata line
    ctx.strokeStyle = T.isDark ? "rgba(148,163,184,0.18)" : "rgba(15,23,42,0.10)";
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(ix, py + ph - 13);
    ctx.lineTo(px + pw - 6, py + ph - 13);
    ctx.stroke();

    ctx.fillStyle = T.textMuted;
    ctx.font = `${T.weightMonoBold} 6.2px ${T.fontMono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText((dl.ft || "DOC").toUpperCase(), ix, py + ph - 3);
    ctx.textAlign = "right";
    ctx.fillText(`${formatCompact(totalLines)}L · ${formatCompact(dl.meta.byteLen || 0)}B`, px + pw - 6, py + ph - 3);

    return { contentTop: bodyY0, contentBottom: bodyY1, totalLines };
  }

  function resolveSymbolMapKindColor(lm, T, opts, fallbackAccent, alertInk) {
    if (!lm) return fallbackAccent;
    if (lm.tint === TINT.ALERT) return alertInk;
    if (Array.isArray(opts.kindColors) && lm.symCode != null && opts.kindColors[lm.symCode]) {
      return opts.kindColors[lm.symCode];
    }
    const k = String(lm.kind || "").toLowerCase();
    if (k === "test") return T.isDark ? "#85da9a" : "#267842";
    if (k === "const") return T.isDark ? "#f7ac77" : "#a1550b";
    if (k === "mod" || k === "module") return T.isDark ? "#f1807d" : "#b92733";
    return T.tintColors[lm.tint] || fallbackAccent;
  }

  function collectSymbolMapCandidates(dl, opts) {
    const raw = [];
    const seen = new Set();
    const pushItem = (item) => {
      if (!item || !item.name) return;
      const key = `${item.line}|${item.name}`;
      if (seen.has(key)) return;
      seen.add(key);
      raw.push(item);
    };
    if (dl && Array.isArray(dl.landmarks)) {
      for (let i = 0; i < dl.landmarks.length; i++) {
        pushItem(dl.landmarks[i]);
      }
    }
    if (raw.length === 0 && opts && Array.isArray(opts.syms) && opts.syms.length > 0) {
      const isLeanDoc = isLeanFt(dl && dl.ft);
      const isDag = !!opts.isDag;
      for (let i = 0; i < opts.syms.length; i++) {
        const d = decodeSymTuple(opts.syms[i], isDag, isLeanDoc);
        if (!d) continue;
        pushItem({
          line: Math.max(1, Math.min(Math.max(1, (dl && dl.totalLines) || 1), Math.round(d.l0))),
          endLine: d.l1,
          name: d.name,
          kind: d.kind,
          priority: d.priority,
          tint: d.tint,
          symCode: d.code,
        });
      }
    }
    raw.sort((a, b) => a.line - b.line || b.priority - a.priority);
    return raw;
  }

  function selectPrioritizedSymbolMapRows(candidates, maxRows) {
    if (candidates.length <= maxRows) return candidates.slice();
    const buckets = [[], [], [], []];
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (c.tint === TINT.ALERT) buckets[0].push(c);
      else if (c.priority >= 3) buckets[1].push(c);
      else if (c.priority === 2) buckets[2].push(c);
      else buckets[3].push(c);
    }
    const picked = [];
    for (let bi = 0; bi < buckets.length && picked.length < maxRows; bi++) {
      const bucket = buckets[bi];
      if (bucket.length === 0) continue;
      const slots = maxRows - picked.length;
      if (bucket.length <= slots) {
        for (let i = 0; i < bucket.length; i++) picked.push(bucket[i]);
      } else {
        // Prefer public (non-underscore) symbols when bucket exceeds remaining slots, spread evenly across file
        const pub = bucket.filter((item) => !String(item.name || "").startsWith("_"));
        const pool = pub.length >= slots ? pub : bucket;
        const usedIdx = new Set();
        for (let s = 0; s < slots; s++) {
          let idx = Math.floor((s * pool.length) / slots);
          while (usedIdx.has(idx) && idx + 1 < pool.length) idx++;
          usedIdx.add(idx);
          picked.push(pool[idx]);
        }
      }
    }
    // Preserve document top-to-bottom flow
    picked.sort((a, b) => a.line - b.line || b.priority - a.priority);
    return picked;
  }

  function collectFallbackSummaryLines(dl, ftTag, totalLines, maxRows) {
    const out = [];
    if (dl && dl.complete && Array.isArray(dl.blocks)) {
      const structural = [];
      for (let bi = 0; bi < dl.blocks.length; bi++) {
        const blk = dl.blocks[bi];
        if (!blk || !Array.isArray(blk.lines)) continue;
        for (let li = 0; li < blk.lines.length; li++) {
          const entry = blk.lines[li];
          if (!entry || !entry[3]) continue;
          const txt = String(entry[3]).trim();
          if (!txt || /^[{}\[\](),;]+$/.test(txt)) continue;
          const pri = entry[1] === TINT.KEY || entry[1] === TINT.TYPE ? 3 : entry[1] === TINT.KEYWORD ? 2 : entry[1] === TINT.COMMENT ? 0 : 1;
          structural.push({ line: blk.l0 + li, text: txt, pri, tint: entry[1] });
        }
      }
      if (structural.length > 0) {
        const chosen = [];
        const step = structural.length > maxRows ? structural.length / maxRows : 1;
        for (let i = 0; i < Math.min(maxRows, structural.length); i++) {
          chosen.push(structural[Math.min(structural.length - 1, Math.floor(i * step))]);
        }
        return chosen;
      }
    }
    if (dl && dl.meta && Array.isArray(dl.meta.fields) && dl.meta.fields.length > 0) {
      for (let i = 0; i < Math.min(maxRows, dl.meta.fields.length); i++) {
        const fld = dl.meta.fields[i];
        out.push({ line: i + 1, text: `${fld.key}: ${fld.value}`, tint: TINT.KEY });
      }
      return out;
    }
    if (dl && Array.isArray(dl.blocks)) {
      for (let i = 0; i < dl.blocks.length && out.length < maxRows; i++) {
        const txt = String((dl.blocks[i] && dl.blocks[i].text) || "").trim();
        if (txt) out.push({ line: dl.blocks[i].l0 || 1, text: txt, tint: TINT.PLAIN });
      }
      if (out.length > 0) return out;
    }
    const baseName = shortTitle((dl && dl.meta && dl.meta.name) || "") || ftTag;
    out.push({ line: 1, text: baseName, tint: TINT.TYPE });
    out.push({ line: totalLines, text: `${ftTag} · ${formatCompact(totalLines)} lines`, tint: TINT.PLAIN });
    if (dl && dl.meta && dl.meta.byteLen) {
      out.push({ line: totalLines, text: `${formatCompact(dl.meta.byteLen)} bytes`, tint: TINT.PLAIN });
    }
    return out;
  }

  function drawFitStripSymbolMap(ctx, dl, T, opts) {
    const cssW = opts.cssW;
    const cssH = opts.cssH;
    const accent = opts.accentColor || T.accent;
    const dlAlerts = (dl && (dl.alertCount || (dl.meta && dl.meta.stats && dl.meta.stats.alerts))) || 0;
    const hasAlert = !!(opts.hasAlert || opts.isSorry || dlAlerts > 0);
    const hasCycle = !!opts.isCycle;

    const px = 4;
    const py = 4;
    const pw = cssW - 8;
    const ph = cssH - 8;
    const paperBg = T.paper || (T.isDark ? "#1b1e27" : "#ffffff");
    const gutterBg = T.isDark ? "#15171e" : "#f4f6f9";

    const primaryInk = ensureContrastInk(T.text, paperBg, 10.0, T.isDark ? "#f1f5f9" : "#111827");
    const secondaryInk = ensureContrastInk(T.textMeta, paperBg, 5.2, T.isDark ? "#a8b3c2" : "#475569");
    const alertInk = ensureContrastInk(T.statusError, paperBg, 4.8, T.isDark ? "#ff7a70" : "#b91c1c");
    const gCol = hasAlert ? alertInk : accent;

    // Crisp outer paper card
    ctx.save();
    ctx.shadowColor = T.isDark ? "rgba(0,0,0,0.55)" : "rgba(15,23,42,0.14)";
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = paperBg;
    ctx.fillRect(px, py, pw, ph);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, pw, ph);
    ctx.clip();

    // Header (~20px tall)
    const headH = 20;
    ctx.fillStyle = hexAlpha(gCol, T.isDark ? 0.16 : 0.08);
    ctx.fillRect(px, py, pw, headH);
    ctx.fillStyle = gCol;
    ctx.fillRect(px, py, pw, 2.5);
    ctx.strokeStyle = T.border;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(px, py + headH);
    ctx.lineTo(px + pw, py + headH);
    ctx.stroke();

    const ftTag = String(opts.ftTag || dl.ft || "CODE").toUpperCase().slice(0, 6);
    const totalLines = Math.max(1, dl.totalLines);
    const candidates = collectSymbolMapCandidates(dl, opts);
    const symTotal = Math.max(
      candidates.length,
      opts.symCount != null ? Number(opts.symCount) || 0 : (dl.meta && dl.meta.stats && dl.meta.stats.symbols) || 0
    );

    const hdrLeftFont = `${T.weightBold} 8px ${T.fontMono}`;
    const hdrRightFont = `${T.weightMonoBold} 7.5px ${T.fontMono}`;
    ctx.globalAlpha = 1;
    ctx.fillStyle = primaryInk;
    ctx.font = hdrLeftFont;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(ftTag, px + 6, py + 11.5);

    ctx.font = hdrRightFont;
    ctx.textAlign = "right";
    if (hasAlert) {
      ctx.fillStyle = alertInk;
      const alertText =
        (opts.alertLabel != null && String(opts.alertLabel).trim()) ||
        (dl.meta && dl.meta.alertLabel != null && String(dl.meta.alertLabel).trim()) ||
        (isLeanFt(dl.ft) ? "★ SORRY" : "ALERT");
      ctx.fillText(alertText, cssW - 6, py + 11.5);
    } else if (hasCycle) {
      ctx.fillStyle = alertInk;
      ctx.fillText("↻ CYCLE", cssW - 6, py + 11.5);
    } else {
      ctx.fillStyle = secondaryInk;
      const rightLabel = symTotal > 0 ? `${formatCompact(symTotal)} SYM` : `${formatCompact(totalLines)}L`;
      ctx.fillText(rightLabel, cssW - 6, py + 11.5);
    }

    // Body layout: left 16px proportional Code-Anatomy Gutter + right prioritized Symbol Outline
    const footerH = 16;
    const trackY0 = py + headH + 4;
    const trackY1 = py + ph - footerH - 3;
    const trackH = Math.max(20, trackY1 - trackY0);
    const gutterW = 16;
    const gutterRight = px + gutterW;

    // Left 16px proportional vertical Code-Anatomy Gutter (1..totalLines)
    ctx.fillStyle = gutterBg;
    ctx.fillRect(px, py + headH, gutterW, trackH + 7);
    ctx.fillStyle = heatColor(opts.couplingDeg || 0, T);
    ctx.fillRect(px, py + headH, 2.5, trackH + 7);
    ctx.strokeStyle = T.border;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(gutterRight, py + headH);
    ctx.lineTo(gutterRight, py + ph - footerH);
    ctx.stroke();

    const innerGutterX = px + 4;
    const innerGutterW = Math.max(4, gutterW - 6);

    // Subtle proportional indent/density silhouette inside the left gutter (rects only, zero micro-text)
    if (dl.complete && Array.isArray(dl.blocks) && dl.blocks.length > 0) {
      const nBands = Math.max(8, Math.min(48, Math.floor(trackH / 3.5)));
      const bandH = trackH / nBands;
      let bPtr = 0;
      ctx.fillStyle = T.isDark ? "rgba(148,163,184,0.22)" : "rgba(15,23,42,0.12)";
      for (let b = 0; b < nBands; b++) {
        const l0 = 1 + Math.floor((b / nBands) * totalLines);
        while (bPtr < dl.blocks.length && dl.blocks[bPtr].l1 < l0) bPtr++;
        const blk = dl.blocks[bPtr];
        if (!blk || !Array.isArray(blk.lines) || blk.lines.length === 0) continue;
        const entry = blk.lines[Math.min(blk.lines.length - 1, Math.max(0, l0 - blk.l0))];
        if (!entry || !entry[3]) continue;
        const indFrac = Math.min(0.45, (entry[0] || 0) / 24);
        const lenFrac = Math.min(1 - indFrac, Math.max(0.2, entry[3].length / 64));
        ctx.fillRect(
          innerGutterX + innerGutterW * indFrac,
          trackY0 + b * bandH,
          Math.max(1.5, innerGutterW * lenFrac),
          Math.max(1.1, bandH * 0.48)
        );
      }
    }

    // Semantic kind ticks/spans for every symbol (or 20-bin opts.bar fallback)
    if (candidates.length > 0) {
      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        const sy = trackY0 + ((c.line - 1) / totalLines) * trackH;
        const spanLines = c.endLine && c.endLine > c.line ? c.endLine - c.line + 1 : 1;
        const sh = Math.max(2.0, Math.min(10, (spanLines / totalLines) * trackH));
        ctx.fillStyle = resolveSymbolMapKindColor(c, T, opts, accent, alertInk);
        ctx.fillRect(innerGutterX, sy, innerGutterW, Math.min(sh, Math.max(1.5, trackY1 - sy)));
      }
    } else if (Array.isArray(opts.bar) && opts.bar.some((v) => v >= 0)) {
      const bins = opts.bar;
      const stepH = trackH / bins.length;
      for (let bi = 0; bi < bins.length; bi++) {
        const code = bins[bi];
        if (code < 0) continue;
        ctx.fillStyle = (Array.isArray(opts.kindColors) && opts.kindColors[code]) || accent;
        ctx.fillRect(innerGutterX, trackY0 + bi * stepH, innerGutterW, Math.max(1.8, stepH - 1.2));
      }
    }

    // Right Prioritized Symbol Outline (gutterRight + 6 to cssW - 6)
    const listX = gutterRight + 6;
    const listRight = cssW - 6;
    const listW = Math.max(24, listRight - listX);
    const minRowPitch = 14.5;
    const maxRows = Math.min(13, Math.max(1, Math.floor(trackH / minRowPitch)));
    const picked = selectPrioritizedSymbolMapRows(candidates, maxRows);
    const hiddenCount = Math.max(0, candidates.length - picked.length);

    if (picked.length > 0) {
      const rowPitch = Math.max(minRowPitch, Math.min(18.0, trackH / picked.length));
      const nameFontPx = 8.5;
      const lineFontPx = 7.0;
      const boldNameFont = `${T.weightBold} ${nameFontPx}px ${T.fontSans}`;
      const medNameFont = `${T.weightMedium} ${nameFontPx}px ${T.fontSans}`;
      const lineFont = `${T.weightMonoNormal} ${lineFontPx}px ${T.fontMono}`;
      const batch = createDrawBatch();

      for (let i = 0; i < picked.length; i++) {
        const lm = picked[i];
        const rowY = trackY0 + rowPitch * 0.5 + i * rowPitch;
        if (rowY + 4 > trackY1 + 1) break;

        const kindCol = resolveSymbolMapKindColor(lm, T, opts, accent, alertInk);

        // Anchor tick on right edge of gutter at true proportional line Y
        const rawY = trackY0 + ((lm.line - 1) / totalLines) * trackH;
        ctx.fillStyle = kindCol;
        ctx.fillRect(gutterRight - 2, Math.max(trackY0, Math.min(trackY1 - 2, rawY)), 2, 2);

        // Clean 3px x 9px semantic kind indicator bar
        ctx.fillStyle = kindCol;
        ctx.fillRect(listX, rowY - 4.5, 3, 9);

        // Right-aligned L<n> line number (>= 7.0px, AA-compliant secondary ink)
        const lineLabel = `L${lm.line}`;
        ctx.font = lineFont;
        const lineW = Math.ceil(measureTextWidth(ctx, lineLabel, lineFontPx, "mono"));
        batch.push(lineFont, secondaryInk, 1, "middle", "right", lineLabel, listRight, rowY);

        // Symbol name at 8.5px in full-contrast primary ink (>= 10:1), ellipsized via measureText
        const nameX = listX + 6;
        const maxNameW = Math.max(12, listRight - lineW - 5 - nameX);
        const nameFont = lm.priority >= 3 || lm.tint === TINT.ALERT ? boldNameFont : medNameFont;
        ctx.font = nameFont;
        const label = truncateWithEllipsis(ctx, lm.name, maxNameW, nameFontPx, "sans");
        batch.push(
          nameFont,
          lm.tint === TINT.ALERT ? alertInk : primaryInk,
          1,
          "middle",
          "left",
          label,
          nameX,
          rowY
        );
      }
      batch.flush(ctx);
    } else {
      // Zero-symbol code/data fallback: clean >= 8.0px readable structural lines / summary (zero micro-dust!)
      const summaryRows = collectFallbackSummaryLines(dl, ftTag, totalLines, maxRows);
      const rowPitch = Math.max(minRowPitch, Math.min(18.0, trackH / Math.max(1, summaryRows.length)));
      const sumFontPx = 8.0;
      const sumFont = `${T.weightMonoNormal} ${sumFontPx}px ${T.fontMono}`;
      const batch = createDrawBatch();
      for (let i = 0; i < summaryRows.length; i++) {
        const row = summaryRows[i];
        const rowY = trackY0 + rowPitch * 0.5 + i * rowPitch;
        if (rowY + 4 > trackY1 + 1) break;
        ctx.fillStyle = T.tintColors[row.tint] || accent;
        ctx.fillRect(listX, rowY - 3.5, 2.5, 7);
        ctx.font = sumFont;
        const clipped = truncateWithEllipsis(ctx, row.text, Math.max(12, listW - 6), sumFontPx, "mono");
        batch.push(sumFont, i === 0 ? primaryInk : secondaryInk, 1, "middle", "left", clipped, listX + 5.5, rowY);
      }
      batch.flush(ctx);
    }

    // Crisp footer (>= 7.5px, >= 4.5:1 AA contrast)
    const fy = py + ph - footerH;
    ctx.fillStyle = gutterBg;
    ctx.fillRect(px, fy, pw, footerH);
    ctx.strokeStyle = T.border;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(px, fy);
    ctx.lineTo(px + pw, fy);
    ctx.stroke();

    const kc = opts.kindCounts;
    const kSum = Array.isArray(kc) ? kc.reduce((a, b) => a + b, 0) : 0;
    if (kSum > 0) {
      let kx = px + 4;
      const kw = pw - 8;
      for (let k = 0; k < kc.length; k++) {
        if (!kc[k]) continue;
        const sw = (kc[k] / kSum) * kw;
        ctx.fillStyle = (opts.kindColors && opts.kindColors[k]) || gCol;
        ctx.fillRect(kx, fy + 1.5, Math.max(1, sw), 2.2);
        kx += sw;
      }
    }

    const footFontPx = 7.5;
    const footFont = `${T.weightMonoBold} ${footFontPx}px ${T.fontMono}`;
    ctx.globalAlpha = 1;
    ctx.fillStyle = secondaryInk;
    ctx.font = footFont;
    ctx.textBaseline = "bottom";
    const footY = py + ph - 2.5;
    if (hiddenCount > 0) {
      const rightMeta = `${formatCompact(totalLines)}L`;
      const rightMetaW = Math.ceil(measureTextWidth(ctx, rightMeta, footFontPx, "mono"));
      const fullMore = `+${hiddenCount} more symbols`;
      const shortMore = `+${hiddenCount} more`;
      const availLeft = Math.max(24, listRight - listX - rightMetaW - 6);
      const moreText =
        measureTextWidth(ctx, fullMore, footFontPx, "mono") <= availLeft
          ? fullMore
          : truncateWithEllipsis(ctx, shortMore, availLeft, footFontPx, "mono");
      ctx.textAlign = "left";
      ctx.fillText(moreText, listX, footY);
      ctx.textAlign = "right";
      ctx.fillText(rightMeta, listRight, footY);
    } else {
      const fLeft = String(opts.footerLeft || `${formatCompact(totalLines)}L`);
      const fRight = String(
        opts.footerRight || (dl.meta && dl.meta.byteLen ? `${formatCompact(dl.meta.byteLen)}B` : "")
      );
      ctx.textAlign = "left";
      ctx.fillText(fLeft, listX, footY);
      if (fRight) {
        const lW = measureTextWidth(ctx, fLeft, footFontPx, "mono");
        const rW = measureTextWidth(ctx, fRight, footFontPx, "mono");
        if (listX + lW + rW + 6 <= listRight) {
          ctx.textAlign = "right";
          ctx.fillText(fRight, listRight, footY);
        }
      }
    }

    ctx.restore();

    ctx.strokeStyle = hasAlert ? alertInk : T.borderStrong;
    ctx.lineWidth = hasAlert ? 1.4 : 1;
    ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);

    return { contentTop: trackY0, contentBottom: trackY1, totalLines };
  }

  function drawFitStripCodeOrData(ctx, dl, T, lod, opts) {
    const cssW = opts.cssW;
    const cssH = opts.cssH;
    const accent = opts.accentColor || T.accent;
    const hasAlert = !!(opts.hasAlert || opts.isSorry || dl.meta.stats.alerts > 0);
    const hasCycle = !!opts.isCycle;

    const px = 4;
    const py = 4;
    const pw = cssW - 8;
    const ph = cssH - 8;
    const bgCol = T.paper || (T.isDark ? "#1b1e27" : "#ffffff");
    const gutterBg = T.isDark ? "#15171e" : "#f9fafb";
    const primaryInk = ensureContrastInk(T.text, bgCol, 10.0, T.isDark ? "#f1f5f9" : "#111827");
    const secondaryInk = ensureContrastInk(T.textMeta, bgCol, 5.2, T.isDark ? "#a8b3c2" : "#475569");
    const alertInk = ensureContrastInk(T.statusError, bgCol, 4.8, T.isDark ? "#ff7a70" : "#b91c1c");
    const gCol = hasAlert ? alertInk : accent;

    ctx.save();
    ctx.shadowColor = T.isDark ? "rgba(0,0,0,0.55)" : "rgba(15,23,42,0.14)";
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = bgCol;
    ctx.fillRect(px, py, pw, ph);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, pw, ph);
    ctx.clip();

    const headH = 18;
    ctx.fillStyle = hexAlpha(gCol, T.isDark ? 0.24 : 0.12);
    ctx.fillRect(px, py, pw, headH);
    ctx.fillStyle = gCol;
    ctx.fillRect(px, py, pw, 2.5);

    const ftTag = String(opts.ftTag || dl.ft || "FILE").toUpperCase().slice(0, 6);
    ctx.fillStyle = primaryInk;
    ctx.font = `${T.weightBold} 7.5px ${T.fontMono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(ftTag, px + 5, py + 10.5);

    ctx.textAlign = "right";
    if (hasAlert) {
      ctx.fillStyle = alertInk;
      const alertText =
        (opts.alertLabel != null && String(opts.alertLabel).trim()) ||
        (dl.meta && dl.meta.alertLabel != null && String(dl.meta.alertLabel).trim()) ||
        (isLeanFt(dl.ft) ? "★ SORRY" : "ALERT");
      ctx.fillText(alertText, px + pw - 5, py + 10.5);
    } else if (hasCycle) {
      ctx.fillStyle = alertInk;
      ctx.fillText("↻ CYCLE", px + pw - 5, py + 10.5);
    } else {
      ctx.fillStyle = secondaryInk;
      ctx.font = `${T.weightMonoBold} 7px ${T.fontMono}`;
      const symCnt = opts.symCount != null ? opts.symCount : dl.meta.stats.symbols;
      ctx.fillText(`${symCnt} sym`, px + pw - 5, py + 10.5);
    }

    const footerH = 15;
    const trackY0 = py + headH + 2;
    const trackY1 = py + ph - footerH - 2;
    const trackH = Math.max(20, trackY1 - trackY0);
    const totalLines = Math.max(1, dl.totalLines);

    const gutterW = 16;
    ctx.fillStyle = gutterBg;
    ctx.fillRect(px, py + headH, gutterW, trackH + 4);
    ctx.fillStyle = heatColor(opts.couplingDeg || 0, T);
    ctx.fillRect(px, py + headH, 2.5, trackH + 4);
    ctx.strokeStyle = T.border;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(px + gutterW, py + headH);
    ctx.lineTo(px + gutterW, trackY1 + 2);
    ctx.stroke();

    ctx.fillStyle = secondaryInk;
    ctx.font = `${T.weightMonoBold} 6.5px ${T.fontMono}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillText("1", px + gutterW - 1.5, trackY0 + 1);
    ctx.textBaseline = "bottom";
    ctx.fillText(formatCompact(totalLines), px + gutterW - 1.5, trackY1 - 1);

    const codeX = px + gutterW + 2.5;
    const fullCodeW = pw - gutterW - 5.5;

    // Clean subtle indent silhouette (suppresses < 6px unreadable text dust behind landmark pills)
    if (dl.complete) {
      const pitch = Math.max(lod.minLinePitchPx, trackH / Math.max(1, Math.min(totalLines, Math.floor(trackH / lod.minLinePitchPx))));
      const nBands = Math.max(1, Math.min(totalLines, Math.floor(trackH / pitch)));
      const bandH = trackH / nBands;
      const blocks = dl.blocks;
      let bPtr = 0;

      ctx.save();
      ctx.beginPath();
      ctx.rect(codeX, trackY0, fullCodeW, trackH);
      ctx.clip();

      for (let b = 0; b < nBands; b++) {
        const l0 = 1 + Math.floor((b / nBands) * totalLines);
        const l1 = Math.max(l0, Math.min(totalLines, Math.floor(((b + 1) / nBands) * totalLines)));
        while (bPtr < blocks.length && blocks[bPtr].l1 < l0) bPtr++;

        let best = null;
        let bestPri = -1;
        for (let bi = bPtr; bi < blocks.length && blocks[bi].l0 <= l1; bi++) {
          const blk = blocks[bi];
          const lines = blk.lines || [];
          const startOff = Math.max(0, l0 - blk.l0);
          const endOff = Math.min(lines.length - 1, l1 - blk.l0);
          for (let oi = startOff; oi <= endOff; oi++) {
            const entry = lines[oi];
            if (!entry || !entry[3]) continue;
            const pri = entry[2] ? 3 : entry[1] === TINT.COMMENT ? 1 : 2;
            if (pri > bestPri) {
              best = entry;
              bestPri = pri;
              if (pri === 3) break;
            }
          }
          if (bestPri === 3) break;
        }
        if (!best) continue;

        const y = trackY0 + b * bandH + bandH / 2;
        const ind = Math.min(20, best[0] * 1.35);
        const tint = T.tintColors[best[1]] || T.textMeta;
        ctx.fillStyle = tint;
        ctx.globalAlpha = best[2] ? (T.isDark ? 0.36 : 0.28) : (T.isDark ? 0.18 : 0.14);
        const lw = Math.min(fullCodeW - ind - 2, Math.max(5, best[3].length * 1.4));
        ctx.fillRect(codeX + ind, y - bandH * 0.28, lw, Math.max(1.1, bandH * 0.5));
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    } else if (Array.isArray(dl.landmarks) && dl.landmarks.length > 0) {
      for (let i = 0; i < dl.landmarks.length; i++) {
        const lm = dl.landmarks[i];
        const ly = trackY0 + ((lm.line - 1) / totalLines) * trackH;
        const col = resolveSymbolMapKindColor(lm, T, opts, gCol, alertInk);
        ctx.fillStyle = col;
        ctx.globalAlpha = T.isDark ? 0.34 : 0.24;
        ctx.fillRect(codeX + (lm.priority >= 3 ? 0 : 4), ly, Math.max(10, fullCodeW * (lm.priority >= 3 ? 0.68 : 0.45)), 2.0);
      }
      ctx.globalAlpha = 1;
    } else if (Array.isArray(opts.bar) && opts.bar.some((v) => v >= 0)) {
      const bins = opts.bar;
      const stepH = trackH / bins.length;
      for (let bi = 0; bi < bins.length; bi++) {
        if (bins[bi] < 0) continue;
        ctx.fillStyle = (opts.kindColors && opts.kindColors[bins[bi]]) || gCol;
        ctx.globalAlpha = T.isDark ? 0.34 : 0.24;
        ctx.fillRect(codeX, trackY0 + bi * stepH, fullCodeW * 0.58, Math.max(1.6, stepH - 1.5));
      }
      ctx.globalAlpha = 1;
    } else {
      const nBg = Math.max(12, Math.floor(trackH / 3.4));
      ctx.fillStyle = T.isDark ? "rgba(148,163,184,0.12)" : "rgba(15,23,42,0.085)";
      for (let li = 0; li < nBg; li++) {
        const ly = trackY0 + (li / nBg) * trackH;
        const ind = (li % 3) * 3;
        const lw = Math.max(6, (fullCodeW * 0.55 - ind) * (0.35 + hash01(li * 13 + totalLines) * 0.6));
        ctx.fillRect(codeX + ind, ly, lw, 1.3);
      }
    }

    // Prominent extracted symbol landmarks for wide/tall Fit overview rails
    const drawProminentLandmarks =
      opts.showLandmarks !== false &&
      cssW >= 140 &&
      cssH >= 200 &&
      Array.isArray(dl.landmarks) &&
      dl.landmarks.length > 0;

    const syms = opts.syms;
    const kindColors = opts.kindColors;
    const isDag = !!opts.isDag;
    if (Array.isArray(syms) && syms.length > 0) {
      const isLeanDoc = isLeanFt(dl.ft);
      let maxL = totalLines;
      for (let si = 0; si < syms.length; si++) {
        const s = syms[si];
        if (!Array.isArray(s) || s.length < 3) continue;
        const endL = s.length >= 4 ? Number(s[2]) || 1 : Number(s[1]) || 1;
        if (endL > maxL) maxL = endL;
      }
      for (let si = 0; si < syms.length; si++) {
        const d = decodeSymTuple(syms[si], isDag, isLeanDoc);
        if (!d) continue;
        const sy = trackY0 + ((d.l0 - 1) / Math.max(1, maxL)) * trackH;
        const sh = Math.max(2.0, ((Math.max(1, d.l1 - d.l0 + 1)) / Math.max(1, maxL)) * trackH);
        const isPrimary = d.priority >= 3;
        ctx.fillStyle = (kindColors && kindColors[d.code]) || gCol;
        ctx.globalAlpha = d.tint === TINT.ALERT ? 0.95 : isPrimary ? 0.78 : 0.42;
        ctx.fillRect(codeX - 2, sy, isPrimary ? 2.6 : 1.5, Math.min(sh, Math.max(1, trackY1 - sy)));
      }
      ctx.globalAlpha = 1;
    }
    if (drawProminentLandmarks) {
      drawFitStripLandmarks(ctx, dl, T, codeX - 1, fullCodeW + 1, trackY0, trackY1, bgCol);
    }

    // Footer with symbol-kind composition bar
    const fy = py + ph - footerH;
    ctx.fillStyle = gutterBg;
    ctx.fillRect(px, fy, pw, footerH);
    const kc = opts.kindCounts;
    const kSum = Array.isArray(kc) ? kc.reduce((a, b) => a + b, 0) : 0;
    if (kSum > 0) {
      let kx = px + 4;
      const kw = pw - 8;
      for (let k = 0; k < kc.length; k++) {
        if (!kc[k]) continue;
        const sw = (kc[k] / kSum) * kw;
        ctx.fillStyle = (kindColors && kindColors[k]) || gCol;
        ctx.fillRect(kx, fy + 2, Math.max(1, sw), 2.8);
        kx += sw;
      }
    }
    ctx.fillStyle = secondaryInk;
    ctx.font = `${T.weightMonoBold} 6.8px ${T.fontMono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(opts.footerLeft || `${formatCompact(totalLines)}L`, px + 4, py + ph - 1.5);
    ctx.textAlign = "right";
    ctx.fillText(opts.footerRight || `${formatCompact(dl.meta.byteLen || 0)}B`, px + pw - 4, py + ph - 1.5);
    ctx.restore();

    ctx.strokeStyle = hasAlert ? alertInk : T.borderStrong;
    ctx.lineWidth = hasAlert ? 1.4 : 1;
    ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);

    return { contentTop: trackY0, contentBottom: trackY1, totalLines };
  }

  const fitSurfaceGeoms = new WeakMap();

  function computeSymsSig(syms) {
    if (!Array.isArray(syms) || syms.length === 0) return "";
    let h = 2166136261 >>> 0;
    for (let i = 0; i < syms.length; i++) {
      const s = syms[i];
      const part = Array.isArray(s) ? `${s[0]}:${s[1]}:${s[2]}:${s[3] || ""};` : `${String(s)};`;
      for (let j = 0; j < part.length; j++) {
        h ^= part.charCodeAt(j);
        h = Math.imul(h, 16777619) >>> 0;
      }
    }
    return `${syms.length}:${h.toString(36)}`;
  }

  function renderFitStrip(canvas, displayList, theme, lodPolicy, opts) {
    if (!canvas || !displayList) return null;
    const o = opts || {};
    const T = resolveTheme(theme);
    const dpr = resolveDevicePixelRatio(o.dpr || (lodPolicy && lodPolicy.dpr));
    const lod = lodPolicy || createLodPolicy(o.lod || "retina", dpr);
    const cssW = Math.max(60, Math.round(o.width || 148));
    const cssH = Math.max(120, Math.round(o.height || 260));
    const tw = Math.round(cssW * dpr);
    const th = Math.round(cssH * dpr);

    if (canvas.style) {
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
    }
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const registry = o.registry || null;
    const budget = (registry && registry.budget) || o.budget || null;
    const telemetry = (registry && registry.telemetry) || null;
    const accentKey = o.accentColor || T.accent;
    const symsSig = computeSymsSig(o.syms);
    const barSig = Array.isArray(o.bar) && o.bar.length > 0 ? o.bar.join(",") : "";
    const kcSig = Array.isArray(o.kindCounts) && o.kindCounts.length > 0 ? o.kindCounts.join(",") : "";
    const kColSig = Array.isArray(o.kindColors) && o.kindColors.length > 0 ? fnv1aHash(o.kindColors.join(",")) : "";
    const renderMode = o.mode != null ? String(o.mode) : "";
    const visualOptsSig = fnv1aHash(
      [
        renderMode,
        o.isMinimap ? "1" : "0",
        o.showLandmarks === false ? "0" : "1",
        o.hasAlert || o.isSorry ? "1" : "0",
        String(o.alertLabel || (displayList.meta && displayList.meta.alertLabel) || ""),
        o.isCycle ? "1" : "0",
        o.isDag ? "1" : "0",
        o.ftTag != null ? String(o.ftTag) : "",
        o.symCount != null ? String(o.symCount) : "",
        o.couplingDeg != null ? String(o.couplingDeg) : "",
        o.footerLeft != null ? String(o.footerLeft) : "",
        o.footerRight != null ? String(o.footerRight) : "",
        symsSig,
        barSig,
        kcSig,
        kColSig,
      ].join("\0")
    );
    const cacheKey = `${displayList.docId}|${displayList.complete ? 1 : 0}|${displayList.contentStamp || ""}|${cssW}x${cssH}@${dpr}|${lod.hash()}|${T.themeKey}|${accentKey}|${visualOptsSig}`;
    const geomMap = registry && registry._fitGeoms;

    const t0 = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    if (budget) {
      const cachedSurface = budget.get("fit", cacheKey);
      const cachedGeom = cachedSurface
        ? (typeof budget.getMeta === "function" ? budget.getMeta("fit", cacheKey) : null) ||
          (geomMap && geomMap.get(cacheKey)) ||
          fitSurfaceGeoms.get(cachedSurface)
        : null;
      if (cachedSurface && cachedGeom) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, tw, th);
        ctx.drawImage(cachedSurface, 0, 0);
        if (telemetry) telemetry.fitHits++;
        return {
          ...cachedGeom,
          rasterMs: (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) - t0,
          cacheHit: true,
        };
      }
    }

    let off = budget ? createSurfaceCanvas(tw, th, o.surfaceFactory) : null;
    let targetCtx = off ? off.getContext("2d") : null;
    if (off && !targetCtx) {
      releaseCanvasBackingStore(off);
      off = null;
    }
    if (!targetCtx) targetCtx = ctx;
    targetCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    targetCtx.clearRect(0, 0, cssW, cssH);

    const drawOpts = { ...o, cssW, cssH };
    const useSymbolMap =
      displayList.kind !== "doc" &&
      (renderMode === "symbolMap" || (renderMode !== "fit" && !o.isMinimap && (cssW < 190 || cssH < 300)));
    const geom =
      displayList.kind === "doc"
        ? drawFitStripDocument(targetCtx, displayList, T, lod, drawOpts)
        : useSymbolMap
          ? drawFitStripSymbolMap(targetCtx, displayList, T, drawOpts)
          : drawFitStripCodeOrData(targetCtx, displayList, T, lod, drawOpts);

    if (off) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, tw, th);
      ctx.drawImage(off, 0, 0);
      let stored = false;
      if (budget) {
        const onEvict = geomMap ? () => geomMap.delete(cacheKey) : null;
        stored = budget.put("fit", cacheKey, off, tw * th * 4, onEvict, geom);
        if (stored) {
          fitSurfaceGeoms.set(off, geom);
          if (geomMap) geomMap.set(cacheKey, geom);
        }
      }
      if (!stored) {
        releaseCanvasBackingStore(off);
      }
    }

    const rasterMs = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) - t0;
    if (telemetry) {
      telemetry.fitMisses++;
      telemetry.fitRasterMs = rasterMs;
    }
    return { ...geom, rasterMs, cacheHit: false };
  }

  // ---------------------------------------------------------------------------
  // 10. L3: VIRTUALIZED 512px RETINA TILE RIBBON (LOSSLESS SCROLLABLE ZOOM)
  // Renders 100% of DisplayList blocks with zero sampling loss across continuous
  // zoom (0.15x -> 0.85x), partitioned into fixed 512 CSS px RetinaTiles cached
  // in SurfaceBudget ("tile" pool, <= 16 tiles, <= 24 MiB VRAM).
  // ---------------------------------------------------------------------------
  function renderRetinaTile(displayList, tileIdx, tileCssW, zoom, theme, lodPolicy, opts) {
    const o = opts || {};
    const T = resolveTheme(theme);
    const dpr = resolveDevicePixelRatio(o.dpr || (lodPolicy && lodPolicy.dpr));
    const lod = lodPolicy || createLodPolicy("retina", dpr);
    const wCss = Math.max(80, Math.round(tileCssW || 260));
    const hCss = TILE_CSS_HEIGHT;
    const tw = Math.round(wCss * dpr);
    const th = Math.round(hCss * dpr);
    const surface = createSurfaceCanvas(tw, th, o.surfaceFactory);
    if (!surface) return null;

    const ctx = surface.getContext("2d");
    if (!ctx) {
      releaseCanvasBackingStore(surface);
      return null;
    }

    const t0 = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Archival page background
    const isDoc = displayList.kind === "doc";
    const tileBg = isDoc ? (T.isDark ? "#1c222d" : "#fcfdff") : (T.isDark ? "#171a22" : "#ffffff");
    ctx.fillStyle = tileBg;
    ctx.fillRect(0, 0, wCss, hCss);

    const accent = o.accentColor || T.accent;
    const y0 = tileIdx * hCss;
    const y1 = y0 + hCss;
    const [startIdx, endIdx] = displayList.findBlockRangeForY(y0, y1, zoom);
    const blocks = displayList.blocks;
    const lineIndex = displayList.lineIndex;
    const batch = createDrawBatch();
    const landmarkOverlays = [];

    const padX = isDoc ? 10 : 6;
    const gutterW = isDoc ? 0 : Math.max(18, Math.min(34, Math.round(28 * Math.max(0.65, zoom * 1.35))));
    const ix = padX + gutterW;
    const iw = Math.max(24, wCss - ix - padX);

    // Draw continuous code gutter strip for code / data files
    if (!isDoc) {
      ctx.fillStyle = T.isDark ? "#13161d" : "#f6f8fa";
      ctx.fillRect(0, 0, gutterW + padX - 2, hCss);
      ctx.strokeStyle = T.border;
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(gutterW + padX - 2, 0);
      ctx.lineTo(gutterW + padX - 2, hCss);
      ctx.stroke();
    }

    // Clamp zoom-derived font sizes cleanly so micro-text scales smoothly from 0.15x to 0.85x
    const z = Math.max(0.12, zoom);
    const h1Px = Math.max(3.2, 15.5 * z);
    const h2Px = Math.max(2.8, 12.4 * z);
    const h3Px = Math.max(2.4, 10.2 * z);
    const bodyPx = Math.max(1.8, 9.4 * z);
    const codePx = Math.max(1.7, 9.0 * z);
    const tblPx = Math.max(1.8, 8.6 * z);
    const fmPx = Math.max(1.8, 8.4 * z);
    const diagPx = Math.max(2.0, 9.0 * z);

    // Note: font sizes above already include zoom (`* z`), so pass zoom=1 to LodPolicy!
    const rTitle = lod.resolve("title", h1Px, 1);
    const rHead2 = lod.resolve("heading", h2Px, 1);
    const rHead3 = lod.resolve("heading", h3Px, 1);
    const rFm = lod.resolve("frontmatter", fmPx, 1);
    const rTbl = lod.resolve("table", tblPx, 1);
    const rDiag = lod.resolve("diagram", diagPx, 1);
    const rProse = lod.resolve("prose", bodyPx, 1);
    const rCode = lod.resolve("code", codePx, 1);
    const rLand = lod.resolve("codeLandmark", codePx, 1);

    const toneColor = (tone) => {
      if (tone === "ok") return T.isDark ? "#4dbf6b" : "#15803d";
      if (tone === "danger") return T.statusError;
      if (tone === "warn") return T.isDark ? "#ff9858" : "#b45309";
      if (tone === "accent") return accent;
      return T.textMuted;
    };

    for (let bi = startIdx; bi <= endIdx && bi < blocks.length; bi++) {
      const blk = blocks[bi];
      const by = lineIndex[bi] * z - y0;
      const bh = Math.max(1, (lineIndex[bi + 1] - lineIndex[bi]) * z);
      if (by + bh < -4 || by > hCss + 4) continue;

      if (blk.kind === "spacer") continue;

      if (blk.kind === "hr") {
        ctx.fillStyle = T.border;
        ctx.fillRect(ix, by + bh * 0.5, iw, Math.max(0.6, 0.8 * z));
        continue;
      }

      if (blk.kind === "fm") {
        ctx.fillStyle = T.isDark ? "rgba(148,163,184,0.09)" : "rgba(15,23,42,0.045)";
        ctx.fillRect(ix, by + 1, iw, Math.max(4, bh - 2));
        ctx.fillStyle = accent;
        ctx.fillRect(ix, by + 1, 2, Math.max(4, bh - 2));
        const fields = blk.fields || [];
        const lines = blk.lines || [];
        if (fields.length > 0) {
          let fx = ix + 5;
          let fy = by + Math.min(4, bh * 0.2);
          const chipH = Math.max(3, fmPx + 2.5);
          for (let fi = 0; fi < fields.length && fy < by + bh - 2; fi++) {
            const fld = fields[fi];
            const label = `${fld.key}: ${fld.value}`;
            const col = toneColor(fld.tone);
            const estW = Math.min(iw - 10, Math.max(16, label.length * fmPx * 0.62 + 6));
            if (fx + estW > ix + iw - 4 && fx > ix + 5) {
              fx = ix + 5;
              fy += chipH + 2;
              if (fy + chipH > by + bh) break;
            }
            ctx.fillStyle = hexAlpha(col, T.isDark ? 0.20 : 0.11);
            ctx.fillRect(fx, fy, estW, chipH);
            if (rFm.textAlpha > 0.02) {
              batch.push(
                `${T.weightMonoBold || 580} ${fmPx.toFixed(1)}px ${T.fontMono}`,
                col,
                rFm.textAlpha,
                "middle",
                "left",
                sharedMetrics.clipMicro(label, estW - 4, fmPx, "mono"),
                fx + 2,
                fy + chipH / 2
              );
            }
            fx += estW + 3;
          }
        } else if (lines.length > 0 && rFm.textAlpha > 0.02) {
          const step = bh / Math.max(1, lines.length);
          for (let li = 0; li < lines.length; li++) {
            batch.push(
              `${T.weightMonoNormal || 400} ${fmPx.toFixed(1)}px ${T.fontMono}`,
              T.textMuted,
              rFm.textAlpha,
              "middle",
              "left",
              sharedMetrics.clipMicro(lines[li], iw - 6, fmPx, "mono"),
              ix + 4,
              by + (li + 0.5) * step
            );
          }
        }
        continue;
      }

      if (blk.kind === "h1") {
        ctx.fillStyle = hexAlpha(accent, T.isDark ? 0.20 : 0.10);
        ctx.fillRect(ix, by + 1, iw, Math.max(3, bh - 2));
        ctx.fillStyle = accent;
        ctx.fillRect(ix, by + 1, Math.max(2, 3 * z), Math.max(3, bh - 2));
        if (rTitle.sketchAlpha > 0.02) {
          ctx.fillStyle = T.inkStrong;
          ctx.globalAlpha = rTitle.sketchAlpha;
          ctx.fillRect(ix + 5, by + bh * 0.28, iw * 0.75, Math.max(2, bh * 0.44));
          ctx.globalAlpha = 1;
        }
        if (rTitle.textAlpha > 0.02 && blk.text) {
          batch.push(
            `${T.weightProseHeading || 400} ${h1Px.toFixed(1)}px ${T.fontSerif}`,
            T.inkStrong,
            rTitle.textAlpha,
            "middle",
            "left",
            sharedMetrics.clipMicro(blk.text, iw - 8, h1Px, "serif"),
            ix + Math.max(4, 5 * z),
            by + bh * 0.5
          );
        }
        continue;
      }

      if (blk.kind === "h2") {
        if (rHead2.sketchAlpha > 0.02) {
          ctx.fillStyle = T.inkStrong;
          ctx.globalAlpha = rHead2.sketchAlpha;
          ctx.fillRect(ix, by + bh * 0.26, iw * 0.62, Math.max(1.6, bh * 0.42));
          ctx.globalAlpha = 1;
        }
        if (rHead2.textAlpha > 0.02 && blk.text) {
          batch.push(
            `italic ${T.weightProseHeading || 400} ${h2Px.toFixed(1)}px ${T.fontSerif}`,
            T.inkStrong,
            rHead2.textAlpha,
            "middle",
            "left",
            sharedMetrics.clipMicro(blk.text, iw - 2, h2Px, "serif"),
            ix,
            by + bh * 0.46
          );
        }
        ctx.fillStyle = T.isDark ? "rgba(148,163,184,0.22)" : "rgba(15,23,42,0.13)";
        ctx.fillRect(ix, by + bh - 1, iw, 0.7);
        continue;
      }

      if (blk.kind === "h3" || blk.kind === "h4") {
        if (rHead3.sketchAlpha > 0.02) {
          ctx.fillStyle = T.inkMid;
          ctx.globalAlpha = rHead3.sketchAlpha;
          ctx.fillRect(ix + 2, by + bh * 0.28, iw * 0.48, Math.max(1.3, bh * 0.38));
          ctx.globalAlpha = 1;
        }
        if (rHead3.textAlpha > 0.02 && blk.text) {
          batch.push(
            `${T.weightBold || 700} ${h3Px.toFixed(1)}px ${T.fontSans}`,
            T.inkMid,
            rHead3.textAlpha,
            "middle",
            "left",
            sharedMetrics.clipMicro(blk.text, iw - 4, h3Px, "sans"),
            ix + 2,
            by + bh * 0.5
          );
        }
        continue;
      }

      if (blk.kind === "diagram") {
        ctx.fillStyle = T.isDark ? "rgba(104,181,248,0.10)" : "rgba(20,116,184,0.065)";
        ctx.fillRect(ix, by + 1, iw, Math.max(5, bh - 2));
        ctx.strokeStyle = hexAlpha(accent, 0.48);
        ctx.lineWidth = 0.75;
        ctx.strokeRect(ix + 0.4, by + 1.4, iw - 0.8, Math.max(4, bh - 2.8));
        // Miniature schematic node-edge motif for Mermaid diagrams
        if (blk.lang === "mermaid" && bh >= 16) {
          const midY = by + bh * 0.58;
          const bw = Math.min(26, iw * 0.22);
          const nh = Math.min(10, bh * 0.28);
          ctx.strokeStyle = hexAlpha(accent, 0.55);
          ctx.strokeRect(ix + 8, midY - nh / 2, bw, nh);
          ctx.strokeRect(ix + iw * 0.5 - bw / 2, midY - nh / 2, bw, nh);
          ctx.strokeRect(ix + iw - bw - 8, midY - nh / 2, bw, nh);
          ctx.beginPath();
          ctx.moveTo(ix + 8 + bw, midY);
          ctx.lineTo(ix + iw * 0.5 - bw / 2, midY);
          ctx.moveTo(ix + iw * 0.5 + bw / 2, midY);
          ctx.lineTo(ix + iw - bw - 8, midY);
          ctx.stroke();
        }
        if (rDiag.textAlpha > 0.02 && blk.text) {
          batch.push(
            `${T.weightMedium || 550} ${diagPx.toFixed(1)}px ${T.fontSans}`,
            T.inkMid,
            rDiag.textAlpha,
            "top",
            "left",
            sharedMetrics.clipMicro(`▣ ${blk.text}`, iw - 8, diagPx, "sans"),
            ix + 4,
            by + 3
          );
        }
        continue;
      }

      if (blk.kind === "table") {
        const rows = blk.rows || [];
        const nRows = Math.max(1, rows.length);
        const nCols = Math.max(2, Math.min(6, blk.cols || (rows[0] && rows[0].length) || 3));
        const rowH = Math.max(1.8, (bh - 2) / nRows);
        const colW = iw / nCols;

        ctx.strokeStyle = T.isDark ? "rgba(148,163,184,0.28)" : "rgba(15,23,42,0.20)";
        ctx.lineWidth = 0.55;
        ctx.strokeRect(ix, by + 1, iw, Math.max(3, bh - 2));

        for (let r = 0; r < nRows; r++) {
          const ry = by + 1 + r * rowH;
          if (ry > hCss || ry + rowH < 0) continue;
          if (r === 0) {
            ctx.fillStyle = hexAlpha(accent, T.isDark ? 0.18 : 0.09);
            ctx.fillRect(ix, ry, iw, rowH);
          } else if (r % 2 === 1) {
            ctx.fillStyle = T.isDark ? "rgba(148,163,184,0.05)" : "rgba(15,23,42,0.028)";
            ctx.fillRect(ix, ry, iw, rowH);
          }
          if (r > 0 && rowH >= 3) {
            ctx.fillStyle = T.isDark ? "rgba(148,163,184,0.16)" : "rgba(15,23,42,0.10)";
            ctx.fillRect(ix, ry, iw, 0.45);
          }
          const cells = rows[r] || [];
          if (rTbl.textAlpha > 0.02 && rowH >= 2.2) {
            const cFont = `${r === 0 ? (T.weightBold || 700) : (T.weightNormal || 400)} ${tblPx.toFixed(1)}px ${T.fontSans}`;
            const cFill = r === 0 ? T.inkStrong : T.inkMid;
            for (let c = 0; c < Math.min(nCols, cells.length); c++) {
              if (!cells[c]) continue;
              batch.push(
                cFont,
                cFill,
                rTbl.textAlpha,
                "middle",
                "left",
                sharedMetrics.clipMicro(cells[c], colW - 3, tblPx, "sans"),
                ix + c * colW + 2,
                ry + rowH * 0.5
              );
            }
          }
        }
        // Vertical column dividers
        ctx.strokeStyle = T.isDark ? "rgba(148,163,184,0.20)" : "rgba(15,23,42,0.13)";
        ctx.lineWidth = 0.45;
        for (let c = 1; c < nCols; c++) {
          const cx = ix + c * colW;
          ctx.beginPath();
          ctx.moveTo(cx, by + 1);
          ctx.lineTo(cx, by + Math.max(3, bh - 1));
          ctx.stroke();
        }
        continue;
      }

      if (blk.kind === "code_fence") {
        ctx.fillStyle = T.codeBg;
        ctx.fillRect(ix, by + 1, iw, Math.max(3, bh - 2));
        ctx.fillStyle = hexAlpha(accent, 0.55);
        ctx.fillRect(ix, by + 1, 1.8, Math.max(3, bh - 2));
        const lines = blk.lines || [];
        const nL = Math.max(1, lines.length);
        const lineH = Math.max(1.6, (bh - 4) / nL);
        const font = `${T.weightMonoNormal || 400} ${codePx.toFixed(1)}px ${T.fontMono}`;
        for (let li = 0; li < lines.length; li++) {
          const ly = by + 2 + (li + 0.5) * lineH;
          if (ly < -4 || ly > hCss + 4) continue;
          const entry = lines[li];
          if (!entry || !entry[3]) continue;
          const ind = Math.min(iw * 0.45, entry[0] * 3.2 * z);
          const tint = T.tintColors[entry[1]] || T.inkMid;
          if (rCode.sketchAlpha > 0.02) {
            ctx.fillStyle = tint;
            ctx.globalAlpha = 0.34 * rCode.sketchAlpha;
            ctx.fillRect(ix + 4 + ind, ly - lineH * 0.25, Math.min(iw - ind - 6, Math.max(5, entry[3].length * codePx * 0.58)), Math.max(1, lineH * 0.5));
            ctx.globalAlpha = 1;
          }
          if (rCode.textAlpha > 0.02) {
            batch.push(
              font,
              tint,
              rCode.textAlpha,
              "middle",
              "left",
              sharedMetrics.clipMicro(entry[3], iw - ind - 6, codePx, "mono"),
              ix + 4 + ind,
              ly
            );
          }
        }
        continue;
      }

      if (blk.kind === "code_run" || blk.kind === "data_run") {
        const lines = blk.lines || [];
        const nL = Math.max(1, lines.length || (blk.l1 - blk.l0 + 1));
        const lineH = Math.max(1.4, bh / nL);
        const landPx = Math.max(8, Math.min(10.5, codePx * 1.65));
        const landPillH = Math.ceil(landPx + 4);

        // Periodic line number marker in left gutter at block boundary
        if (bh >= 5 && gutterW >= 16) {
          const gPx = Math.max(4.5, Math.min(8.5, codePx * 0.92));
          batch.push(
            `${T.weightMonoBold} ${gPx.toFixed(1)}px ${T.fontMono}`,
            T.textMuted,
            0.75,
            "top",
            "right",
            String(blk.l0),
            gutterW + padX - 5,
            by + 1
          );
        }

        // Binary-search extracted landmarks intersecting [blk.l0, blk.l1]
        const [lmStart, lmEnd] = findLandmarkRange(displayList.landmarks, blk.l0, blk.l1);
        let lmByLine = null;
        if (lmStart <= lmEnd) {
          lmByLine = new Map();
          for (let lmi = lmStart; lmi <= lmEnd; lmi++) {
            const lm = displayList.landmarks[lmi];
            lmByLine.set(lm.line, lm);
            const lmOff = lm.line - blk.l0;
            const ly = by + (lmOff + 0.5) * lineH;
            if (ly >= -landPillH && ly <= hCss + landPillH) {
              const lmTint = lm.tint === TINT.ALERT ? T.statusError : (T.tintColors[lm.tint] || accent);
              const bandH = Math.max(lineH, 3);
              ctx.fillStyle = hexAlpha(lmTint, T.isDark ? 0.16 : 0.09);
              ctx.fillRect(ix - 2, ly - bandH * 0.5, iw + 2, bandH);
              ctx.fillStyle = hexAlpha(lmTint, T.isDark ? 0.28 : 0.20);
              ctx.fillRect(ix - 2, ly - bandH * 0.5, iw + 2, 0.75);
              ctx.fillStyle = lmTint;
              ctx.fillRect(ix - 2, ly - bandH * 0.5, 3, bandH);
              landmarkOverlays.push({ lm, ly, tint: lmTint, landPx, landPillH });
            }
          }
        }

        const font = `${T.weightMonoNormal} ${codePx.toFixed(1)}px ${T.fontMono}`;
        const boldFont = `${T.weightMonoBold} ${codePx.toFixed(1)}px ${T.fontMono}`;

        if (lines.length > 0) {
          for (let li = 0; li < lines.length; li++) {
            if (lmByLine && lmByLine.has(blk.l0 + li)) continue;
            const ly = by + (li + 0.5) * lineH;
            if (ly < -4 || ly > hCss + 4) continue;
            const entry = lines[li];
            if (!entry || !entry[3]) continue;
            const isLand = !!entry[2];
            const isAlert = entry[1] === TINT.ALERT;
            const ind = Math.min(iw * 0.48, entry[0] * 3.4 * z);
            const tint = T.tintColors[entry[1]] || T.textMeta;
            const res = isLand ? rLand : rCode;

            if (isAlert) {
              ctx.fillStyle = hexAlpha(T.statusError, T.isDark ? 0.24 : 0.14);
              ctx.fillRect(ix - 2, ly - lineH * 0.5, iw + 2, lineH);
            } else if (isLand) {
              ctx.fillStyle = hexAlpha(tint, T.isDark ? 0.13 : 0.07);
              ctx.fillRect(ix - 2, ly - lineH * 0.5, iw + 2, lineH);
              ctx.fillStyle = tint;
              ctx.fillRect(ix - 2, ly - lineH * 0.5, 1.8, lineH);
            }

            if (res.sketchAlpha > 0.02) {
              ctx.fillStyle = tint;
              ctx.globalAlpha = (isLand ? 0.72 : 0.32) * res.sketchAlpha;
              ctx.fillRect(ix + ind, ly - lineH * 0.25, Math.min(iw - ind - 2, Math.max(5, entry[3].length * codePx * 0.58)), Math.max(1, lineH * 0.52));
              ctx.globalAlpha = 1;
            }
            if (res.textAlpha > 0.02) {
              const alpha = (isLand ? 0.96 : entry[1] === TINT.COMMENT ? 0.58 : 0.84) * res.textAlpha;
              batch.push(
                isLand ? boldFont : font,
                tint,
                alpha,
                "middle",
                "left",
                sharedMetrics.clipMicro(entry[3], iw - ind - 2, codePx, "mono"),
                ix + ind,
                ly
              );
            }
          }
        }
        continue;
      }

      // Markdown prose / list / quote -> lossless line-by-line rendering
      const lines = blk.lines && blk.lines.length > 0 ? blk.lines : blk.text ? [blk.text] : [];
      const isList = blk.kind === "list";
      const isQuote = blk.kind === "quote";
      const xOff = isList ? Math.max(4, 7 * z) : isQuote ? Math.max(4, 6 * z) : 0;
      if (isQuote) {
        ctx.fillStyle = T.borderStrong;
        ctx.fillRect(ix, by + 1, Math.max(1.5, 2.2 * z), Math.max(3, bh - 2));
      }
      const nL = Math.max(1, lines.length);
      const lineH = Math.max(1.6, bh / nL);
      const pFont = `${T.weightProseNormal || 400} ${bodyPx.toFixed(1)}px ${T.fontSerif}`;

      for (let li = 0; li < lines.length; li++) {
        const ly = by + (li + 0.5) * lineH;
        if (ly < -4 || ly > hCss + 4) continue;
        const txt = lines[li] || "";
        if (isList) {
          ctx.fillStyle = accent;
          const dot = Math.max(1.3, 2.2 * z);
          ctx.fillRect(ix + 1.5, ly - dot * 0.5, dot, dot);
        }
        if (rProse.sketchAlpha > 0.02 || !txt) {
          const frac = txt ? Math.min(0.96, Math.max(0.24, txt.length / 78)) : 0.7;
          ctx.fillStyle = T.inkSketch;
          ctx.globalAlpha = txt ? rProse.sketchAlpha : 0.8;
          ctx.fillRect(ix + xOff, ly - lineH * 0.22, (iw - xOff) * frac, Math.max(1, lineH * 0.44));
          ctx.globalAlpha = 1;
        }
        if (rProse.textAlpha > 0.02 && txt) {
          batch.push(
            pFont,
            T.inkBody,
            rProse.textAlpha,
            "middle",
            "left",
            sharedMetrics.clipMicro(txt, iw - xOff - 2, bodyPx, "serif"),
            ix + xOff,
            ly
          );
        }
      }
    }

    batch.flush(ctx);

    // Draw prominent symbol pills AFTER micro-code text so backdrops stay crisp and collision-free
    if (landmarkOverlays.length > 0) {
      const placed = [];
      const canPlace = (py, pH) => {
        const minGap = pH + 1.5;
        for (let i = 0; i < placed.length; i++) {
          if (Math.abs(placed[i].pillY - py) < minGap) return false;
        }
        return true;
      };
      const tryPlace = (ov) => {
        const pillY = Math.max(1, Math.min(hCss - ov.landPillH - 1, ov.ly - ov.landPillH * 0.5));
        if (!canPlace(pillY, ov.landPillH)) return;
        placed.push({ ...ov, pillY });
      };

      for (let i = 0; i < landmarkOverlays.length; i++) {
        if (landmarkOverlays[i].lm.tint === TINT.ALERT) tryPlace(landmarkOverlays[i]);
      }
      for (let i = 0; i < landmarkOverlays.length; i++) {
        if (landmarkOverlays[i].lm.priority >= 3 && landmarkOverlays[i].lm.tint !== TINT.ALERT) {
          tryPlace(landmarkOverlays[i]);
        }
      }
      for (let i = 0; i < landmarkOverlays.length; i++) {
        if (landmarkOverlays[i].lm.priority === 2) tryPlace(landmarkOverlays[i]);
      }
      for (let i = 0; i < landmarkOverlays.length; i++) {
        if (landmarkOverlays[i].lm.priority <= 1) tryPlace(landmarkOverlays[i]);
      }

      placed.sort((a, b) => a.pillY - b.pillY);

      const pillX = ix + 3;
      const maxPillW = Math.max(24, iw - 5);
      const lmBatch = createDrawBatch();

      for (let i = 0; i < placed.length; i++) {
        const { lm, tint, pillY, landPx, landPillH } = placed[i];
        const lmFont = `${T.weightMonoBold} ${landPx.toFixed(1)}px ${T.fontMono}`;
        const chW = landPx * (sharedMetrics.ratios.mono || 0.60) * 1.06;
        const fullLabel = formatLandmarkLabel(lm, true);
        let clipped = sharedMetrics.clipMicro(fullLabel, maxPillW - 10, landPx, "mono");
        if (clipped.length < fullLabel.length && clipped.length > 2) {
          clipped = `${clipped.slice(0, clipped.length - 1)}…`;
        }
        const pillW = Math.min(maxPillW, Math.max(26, Math.ceil(clipped.length * chW + 10)));

        ctx.fillStyle = hexAlpha(tileBg, T.isDark ? 0.88 : 0.90);
        ctx.fillRect(pillX, pillY, pillW, landPillH);
        ctx.strokeStyle = hexAlpha(tint, 0.35);
        ctx.lineWidth = 0.6;
        ctx.strokeRect(pillX + 0.3, pillY + 0.3, pillW - 0.6, landPillH - 0.6);
        ctx.fillStyle = tint;
        ctx.fillRect(pillX, pillY, 2, landPillH);

        lmBatch.push(
          lmFont,
          lm.tint === TINT.ALERT ? T.statusError : (lm.priority >= 3 ? T.inkStrong : T.text),
          1,
          "middle",
          "left",
          clipped,
          pillX + 5,
          pillY + landPillH * 0.5
        );
      }
      lmBatch.flush(ctx);
    }

    const rasterMs = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) - t0;
    return { surface, bytes: tw * th * 4, rasterMs, wCss, hCss };
  }

  let tileCacheSeq = 0;

  function createTileCache(registry, opts) {
    const budget = (registry && registry.budget) || createSurfaceBudget();
    const telemetry = (registry && registry.telemetry) || null;
    const maxTiles = Math.max(1, (opts && opts.maxTiles) || MAX_CACHED_TILES);
    const surfaceFactory = opts && opts.surfaceFactory;
    const scopePrefix = `tc${++tileCacheSeq}|`;
    const activeKeys = new Set(); // O(1) insertion-order LRU secondary count cap <= maxTiles

    function touchKey(key) {
      activeKeys.delete(key);
      activeKeys.add(key);
    }

    function clear() {
      const owned = Array.from(activeKeys);
      activeKeys.clear();
      for (let i = 0; i < owned.length; i++) {
        budget.delete("tile", owned[i]);
      }
    }

    return {
      maxTiles,

      getTile(displayList, tileIdx, tileCssW, zoomBucket, theme, lodPolicy, extraOpts) {
        const T = resolveTheme(theme);
        const dpr = resolveDevicePixelRatio((extraOpts && extraOpts.dpr) || (lodPolicy && lodPolicy.dpr));
        const lod = lodPolicy || createLodPolicy("retina", dpr);
        const accent = (extraOpts && extraOpts.accentColor) || T.accent;
        const key = `${scopePrefix}${displayList.docId}|${displayList.complete ? 1 : 0}|${displayList.contentStamp || ""}|w${Math.round(tileCssW)}|b${zoomBucket}|t${tileIdx}|${lod.hash()}|${T.themeKey}|${accent}`;

        const cached = budget.get("tile", key);
        if (cached) {
          touchKey(key);
          if (telemetry) telemetry.tileHits++;
          return { surface: cached, cacheHit: true, rasterMs: 0, key };
        }

        const bucketZoom = zoomForBucket(zoomBucket);
        const res = renderRetinaTile(displayList, tileIdx, tileCssW, bucketZoom, T, lod, {
          ...extraOpts,
          dpr,
          accentColor: accent,
          surfaceFactory,
        });
        if (!res) return null;

        if (budget.caps && res.bytes > budget.caps.tile) {
          releaseCanvasBackingStore(res.surface);
          return null;
        }

        while (activeKeys.size >= maxTiles) {
          const oldest = activeKeys.values().next().value;
          activeKeys.delete(oldest);
          budget.delete("tile", oldest);
        }

        const stored = budget.put("tile", key, res.surface, res.bytes, () => activeKeys.delete(key));
        if (!stored) return null;
        activeKeys.add(key);
        if (telemetry) {
          telemetry.tileMisses++;
          telemetry.tileRasterMs = res.rasterMs;
        }
        return { surface: res.surface, cacheHit: false, rasterMs: res.rasterMs, key };
      },

      activeCount() {
        return activeKeys.size;
      },

      clear,
      dispose: clear,
    };
  }

  function mountTileRibbon(container, opts) {
    if (!container || typeof document === "undefined") return null;
    const o = opts || {};
    const ownsRegistry = !o.registry;
    const registry = o.registry || createRegistry();
    const tileCache = createTileCache(registry, {
      maxTiles: o.maxTiles || MAX_CACHED_TILES,
      surfaceFactory: o.surfaceFactory,
    });

    const MAX_SPACER_PX = 6000000;
    let displayList = null;
    let theme = resolveTheme(o.theme);
    let lodPolicy = o.lodPolicy || createLodPolicy("retina");
    let accentColor = o.accentColor || theme.accent;
    let zoom = Math.max(0.15, Math.min(0.85, o.initialZoom || 0.20));
    let fitMode = !!o.initialFitMode;
    let fitGeom = null;
    let docVisualOpts = {};
    let lineWindow = { topLine: 1, bottomLine: 40, totalLines: 1 };
    let hoverLine = null;
    let userScrollingUntil = 0;
    let programmaticScrollTop = null;
    let programmaticScrollAt = 0;
    let dragging = false;
    let prefetchRaf = null;
    let disposed = false;
    let lastVisibleTiles = 0;
    let lastCompositeMs = 0;
    let spacerHeightPx = 240;

    container.innerHTML = "";
    const scroller = document.createElement("div");
    scroller.className = "vz-ribbon-scroll";
    const spacer = document.createElement("div");
    spacer.className = "vz-ribbon-spacer";
    const canvas = document.createElement("canvas");
    canvas.className = "vz-ribbon-canvas";
    const hoverTag = document.createElement("div");
    hoverTag.className = "vz-ribbon-hover-tag";
    spacer.appendChild(canvas);
    scroller.appendChild(spacer);
    container.appendChild(scroller);
    container.appendChild(hoverTag);

    const ctx = canvas.getContext("2d");

    function getVirtualHeight() {
      const viewH = Math.max(160, scroller.clientHeight || 560);
      if (!displayList) return 240;
      if (fitMode) return viewH;
      return Math.max(viewH, Math.ceil(displayList.totalBaseH * zoom));
    }

    function getScrollScale() {
      const vh = getVirtualHeight();
      return vh > MAX_SPACER_PX ? vh / MAX_SPACER_PX : 1;
    }

    function syncSpacer() {
      const vh = getVirtualHeight();
      spacerHeightPx = Math.min(MAX_SPACER_PX, vh);
      spacer.style.height = `${spacerHeightPx}px`;
      if (scroller.style) {
        scroller.style.overflowY = fitMode ? "hidden" : "";
      }
    }

    function getViewScrollY() {
      if (fitMode) return 0;
      return scroller.scrollTop * getScrollScale();
    }

    function setViewScrollY(virtualY) {
      if (fitMode) {
        scroller.scrollTop = 0;
        return;
      }
      const scale = getScrollScale();
      const maxS = Math.max(0, spacerHeightPx - (scroller.clientHeight || 0));
      const nextTop = Math.max(0, Math.min(maxS, virtualY / scale));
      if (Math.abs(scroller.scrollTop - nextTop) < 0.25) return;
      programmaticScrollTop = nextTop;
      programmaticScrollAt = Date.now();
      scroller.scrollTop = nextTop;
    }

    function syncScrollToLineWindow() {
      if (!displayList || fitMode) return;
      const docH = displayList.totalBaseH * zoom;
      const viewH = Math.max(160, scroller.clientHeight || 500);
      if (docH > viewH) {
        const rawY0 = displayList.lineToY(lineWindow.topLine, zoom);
        const rawY1 = displayList.lineToY(lineWindow.bottomLine, zoom);
        const vh = Math.max(12, Math.min(viewH, rawY1 - rawY0));
        const maxDocScroll = Math.max(1, docH - vh);
        const frac = Math.max(0, Math.min(1, rawY0 / maxDocScroll));
        setViewScrollY(frac * (docH - viewH));
      } else {
        setViewScrollY(0);
      }
    }

    function cancelPrefetch() {
      if (prefetchRaf != null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(prefetchRaf);
      }
      prefetchRaf = null;
      dragging = false;
    }

    function localYToLine(localY, rectH) {
      if (!displayList) return 1;
      const total = Math.max(1, displayList.totalLines);
      if (fitMode) {
        const cTop = fitGeom ? fitGeom.contentTop : 0;
        const cBot = fitGeom ? fitGeom.contentBottom : Math.max(1, rectH);
        const trackH = Math.max(1, cBot - cTop);
        const frac = Math.max(0, Math.min(1, (localY - cTop) / trackH));
        return Math.max(1, Math.min(total, 1 + frac * Math.max(0, total - 1)));
      }
      return Math.max(1, Math.min(total, displayList.yToLine(getViewScrollY() + localY, zoom)));
    }

    function composite(allowPrefetch) {
      if (disposed || !displayList || !ctx) return;
      const viewW = Math.max(120, Math.floor(scroller.clientWidth || 212));
      const viewH = Math.max(160, Math.floor(scroller.clientHeight || 560));
      const dpr = resolveDevicePixelRatio(lodPolicy && lodPolicy.dpr);
      const t0 = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();

      if (fitMode) {
        const fitOpts = {
          width: viewW,
          height: viewH,
          dpr,
          accentColor,
          registry,
          surfaceFactory: o.surfaceFactory,
          isMinimap: true,
          showLandmarks: true,
          ftTag: docVisualOpts.ftTag != null ? docVisualOpts.ftTag : o.ftTag,
          symCount: docVisualOpts.symCount != null ? docVisualOpts.symCount : o.symCount,
          isDag: docVisualOpts.isDag != null ? docVisualOpts.isDag : o.isDag,
          hasAlert: docVisualOpts.hasAlert != null ? docVisualOpts.hasAlert : o.hasAlert,
          isSorry: docVisualOpts.isSorry != null ? docVisualOpts.isSorry : o.isSorry,
          alertLabel: docVisualOpts.alertLabel != null ? docVisualOpts.alertLabel : o.alertLabel,
          isCycle: docVisualOpts.isCycle != null ? docVisualOpts.isCycle : o.isCycle,
          couplingDeg: docVisualOpts.couplingDeg != null ? docVisualOpts.couplingDeg : o.couplingDeg,
          kindCounts: docVisualOpts.kindCounts != null ? docVisualOpts.kindCounts : o.kindCounts,
          kindColors: docVisualOpts.kindColors != null ? docVisualOpts.kindColors : o.kindColors,
          syms: docVisualOpts.syms != null ? docVisualOpts.syms : o.syms,
        };
        const geom = renderFitStrip(canvas, displayList, theme, lodPolicy, fitOpts);
        fitGeom = geom
          ? { contentTop: geom.contentTop, contentBottom: geom.contentBottom }
          : { contentTop: 0, contentBottom: viewH };
        lastVisibleTiles = 0;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const cTop = fitGeom.contentTop;
        const cBot = fitGeom.contentBottom;
        const trackH = Math.max(20, cBot - cTop);
        const total = Math.max(1, displayList.totalLines);

        // Constant-height blue viewport frame strictly inside [contentTop, contentBottom]
        if (lineWindow && lineWindow.totalLines > 0) {
          const spanLines = Math.max(1, Math.min(total, (lineWindow.bottomLine - lineWindow.topLine) || 1));
          const vpH = Math.max(12, Math.min(trackH, (spanLines / total) * trackH));
          const maxTopLine = Math.max(1, total - spanLines + 1);
          const frac = maxTopLine > 1 ? Math.max(0, Math.min(1, (lineWindow.topLine - 1) / (maxTopLine - 1))) : 0;
          const vpTop = cTop + frac * Math.max(0, trackH - vpH);
          ctx.fillStyle = hexAlpha(theme.accent, theme.isDark ? 0.20 : 0.14);
          ctx.fillRect(5, vpTop, Math.max(8, viewW - 10), vpH);
          ctx.strokeStyle = theme.accent;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(5.5, vpTop + 0.5, Math.max(7, viewW - 11), Math.max(10, vpH - 1));
        }

        // Hover hairline mapped cleanly across [cTop, cBot]
        if (hoverLine != null) {
          const hFrac = total > 1 ? Math.max(0, Math.min(1, (hoverLine - 1) / (total - 1))) : 0;
          const hy = cTop + hFrac * trackH;
          if (hy >= cTop && hy <= cBot) {
            ctx.fillStyle = hexAlpha(theme.text, 0.38);
            ctx.fillRect(4, hy, Math.max(8, viewW - 8), 1);
          }
        }

        lastCompositeMs = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) - t0;
        return;
      }

      const tw = Math.round(viewW * dpr);
      const th = Math.round(viewH * dpr);
      canvas.style.width = `${viewW}px`;
      canvas.style.height = `${viewH}px`;
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = theme.isDark ? "#171a22" : "#fcfdff";
      ctx.fillRect(0, 0, viewW, viewH);

      const bucket = quantizeZoomBucket(zoom);
      const bucketZoom = zoomForBucket(bucket);
      const scaleRatio = zoom / bucketZoom;
      const scrollY = getViewScrollY();

      // Map visible viewport [scrollY, scrollY + viewH] into bucket-space Y
      const bucketY0 = scrollY / scaleRatio;
      const bucketY1 = (scrollY + viewH) / scaleRatio;
      const firstTile = Math.max(0, Math.floor(bucketY0 / TILE_CSS_HEIGHT));
      const lastTile = Math.max(firstTile, Math.floor(bucketY1 / TILE_CSS_HEIGHT));
      const maxTileIdx = Math.max(0, Math.ceil((displayList.totalBaseH * bucketZoom) / TILE_CSS_HEIGHT) - 1);
      const clampedLast = Math.min(maxTileIdx, lastTile);

      let drawnTiles = 0;
      for (let ti = firstTile; ti <= clampedLast; ti++) {
        const entry = tileCache.getTile(displayList, ti, viewW, bucket, theme, lodPolicy, { dpr, accentColor });
        if (!entry || !entry.surface) continue;
        const destY = ti * TILE_CSS_HEIGHT * scaleRatio - scrollY;
        const destH = TILE_CSS_HEIGHT * scaleRatio;
        ctx.drawImage(entry.surface, 0, 0, entry.surface.width, entry.surface.height, 0, destY, viewW, destH);
        drawnTiles++;
      }
      lastVisibleTiles = drawnTiles;

      // Active Reader LineWindow constant-height blue viewport frame, strictly clamped inside strip
      if (lineWindow && lineWindow.totalLines > 0) {
        const docH = displayList.totalBaseH * zoom;
        const contentH = Math.min(viewH, docH);
        const rawY0 = displayList.lineToY(lineWindow.topLine, zoom);
        const rawY1 = displayList.lineToY(lineWindow.bottomLine, zoom);
        const vh = Math.max(12, Math.min(contentH, rawY1 - rawY0));
        const rawVy0 = rawY0 - scrollY;
        const manualOffscreen = Date.now() <= userScrollingUntil && (rawVy0 + vh < 0 || rawVy0 > viewH);
        if (!manualOffscreen) {
          const vy0 = Math.max(0, Math.min(Math.max(0, contentH - vh), rawVy0));
          ctx.fillStyle = hexAlpha(theme.accent, theme.isDark ? 0.18 : 0.14);
          ctx.fillRect(1, vy0, viewW - 2, vh);
          ctx.strokeStyle = theme.accent;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(1.5, vy0 + 0.5, viewW - 3, Math.max(10, vh - 1));
        }
      }

      // Subtle hover hairline
      if (hoverLine != null) {
        const hy = displayList.lineToY(hoverLine, zoom) - scrollY;
        if (hy >= 0 && hy <= viewH) {
          ctx.fillStyle = hexAlpha(theme.text, 0.35);
          ctx.fillRect(0, hy, viewW, 1);
        }
      }

      lastCompositeMs = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) - t0;

      // Schedule 1 overscan tile above and below on next idle frame
      if (allowPrefetch && typeof requestAnimationFrame === "function") {
        if (prefetchRaf != null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(prefetchRaf);
        prefetchRaf = requestAnimationFrame(() => {
          prefetchRaf = null;
          if (disposed || !displayList || fitMode) return;
          if (firstTile > 0) {
            tileCache.getTile(displayList, firstTile - 1, viewW, bucket, theme, lodPolicy, { dpr, accentColor });
          }
          if (clampedLast + 1 <= maxTileIdx) {
            tileCache.getTile(displayList, clampedLast + 1, viewW, bucket, theme, lodPolicy, { dpr, accentColor });
          }
        });
      }
    }

    function jumpFromClientY(clientY) {
      if (!displayList) return;
      const r = scroller.getBoundingClientRect();
      const localY = Math.max(0, Math.min(r.height, clientY - r.top));
      const ln = Math.max(1, Math.min(displayList.totalLines, Math.round(localYToLine(localY, r.height))));
      if (typeof o.onJumpLine === "function") o.onJumpLine(ln);
    }

    const onScroll = () => {
      if (fitMode) return;
      if (
        programmaticScrollTop !== null &&
        Date.now() - programmaticScrollAt < 150 &&
        Math.abs(scroller.scrollTop - programmaticScrollTop) <= 1.5
      ) {
        programmaticScrollTop = null;
        return;
      }
      programmaticScrollTop = null;
      userScrollingUntil = Date.now() + 500;
      composite(true);
    };
    const onWheel = (ev) => {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      if (!displayList) return;
      const r = scroller.getBoundingClientRect();
      const localY = Math.max(0, Math.min(r.height, ev.clientY - r.top));
      if (fitMode) {
        if (ev.deltaY < 0) {
          const anchorLine = localYToLine(localY, r.height);
          fitMode = false;
          zoom = 0.18;
          syncSpacer();
          setViewScrollY(displayList.lineToY(anchorLine, zoom) - localY);
          composite(true);
          if (typeof o.onFitModeChange === "function") o.onFitModeChange(false);
          if (typeof o.onZoomChange === "function") o.onZoomChange(zoom);
        }
        return;
      }
      const anchorLine = displayList.yToLine(getViewScrollY() + localY, zoom);
      const factor = ev.deltaY < 0 ? 1.18 : 1 / 1.18;
      const rawNext = zoom * factor;
      if (ev.deltaY > 0 && rawNext < 0.15) {
        fitMode = true;
        cancelPrefetch();
        scroller.scrollTop = 0;
        syncSpacer();
        composite(false);
        if (typeof o.onFitModeChange === "function") o.onFitModeChange(true);
        return;
      }
      const nextZoom = Math.max(0.15, Math.min(0.85, rawNext));
      if (Math.abs(nextZoom - zoom) < 0.002) return;
      zoom = nextZoom;
      syncSpacer();
      const newAnchorY = displayList.lineToY(anchorLine, zoom);
      setViewScrollY(newAnchorY - localY);
      composite(true);
      if (typeof o.onZoomChange === "function") o.onZoomChange(zoom);
    };
    const onMouseDown = (ev) => {
      if (ev.button !== 0) return;
      dragging = true;
      jumpFromClientY(ev.clientY);
    };
    const onMouseMove = (ev) => {
      if (!displayList) return;
      const r = scroller.getBoundingClientRect();
      const localY = ev.clientY - r.top;
      if (dragging) {
        jumpFromClientY(ev.clientY);
      }
      if (localY >= 0 && localY <= r.height && ev.clientX >= r.left && ev.clientX <= r.right) {
        const ln = Math.max(1, Math.min(displayList.totalLines, Math.round(localYToLine(localY, r.height))));
        hoverTag.style.top = `${Math.max(4, Math.min(r.height - 20, localY - 9))}px`;
        if (!hoverTag.classList.contains("is-vis")) hoverTag.classList.add("is-vis");
        if (ln !== hoverLine) {
          hoverLine = ln;
          const enc = findEnclosingLandmark(displayList.landmarks, ln);
          if (enc) {
            const rawLbl = formatLandmarkLabel(enc, true);
            const shortLbl = rawLbl.length > 22 ? `${rawLbl.slice(0, 21)}…` : rawLbl;
            hoverTag.textContent = `L${ln.toLocaleString()} · ${shortLbl}`;
          } else {
            hoverTag.textContent = `L${ln.toLocaleString()}`;
          }
          composite(false);
        }
      }
    };
    const onMouseLeave = () => {
      hoverTag.classList.remove("is-vis");
      if (hoverLine !== null) {
        hoverLine = null;
        composite(false);
      }
    };
    const onMouseUp = () => {
      dragging = false;
    };

    scroller.addEventListener("scroll", onScroll, { passive: true });
    scroller.addEventListener("wheel", onWheel, { passive: false });
    scroller.addEventListener("mousedown", onMouseDown);
    scroller.addEventListener("mousemove", onMouseMove);
    scroller.addEventListener("mouseleave", onMouseLeave);
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("mouseup", onMouseUp);
    }

    return {
      setDoc(dl, docOpts) {
        if (disposed) return;
        const sameDoc = displayList && dl && displayList.docId === dl.docId && displayList.contentStamp === dl.contentStamp;
        displayList = dl || null;
        if (!sameDoc) docVisualOpts = {};
        if (docOpts) {
          if (docOpts.accentColor) accentColor = docOpts.accentColor;
          if (docOpts.theme) theme = resolveTheme(docOpts.theme);
          if (docOpts.lodPolicy) lodPolicy = docOpts.lodPolicy;
          for (const k of ["ftTag", "symCount", "isDag", "hasAlert", "isSorry", "alertLabel", "isCycle", "couplingDeg", "kindCounts", "kindColors", "syms"]) {
            if (docOpts[k] !== undefined) docVisualOpts[k] = docOpts[k];
          }
        }
        if (!displayList) {
          this.cancelPending();
          hoverLine = null;
          fitGeom = null;
          hoverTag.classList.remove("is-vis");
          lastVisibleTiles = 0;
          syncSpacer();
          scroller.scrollTop = 0;
          if (ctx) {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width || 0, canvas.height || 0);
          }
          return;
        }
        syncSpacer();
        if (!sameDoc || fitMode) scroller.scrollTop = 0;
        composite(!fitMode);
      },

      setFitMode(nextFit) {
        if (disposed) return;
        const next = !!nextFit;
        const changed = next !== fitMode;
        fitMode = next;
        if (fitMode) {
          cancelPrefetch();
          scroller.scrollTop = 0;
        }
        syncSpacer();
        if (!fitMode && displayList) {
          syncScrollToLineWindow();
        }
        composite(!fitMode);
        if (changed && typeof o.onFitModeChange === "function") {
          o.onFitModeChange(fitMode);
        }
      },

      isFitMode() {
        return fitMode;
      },

      setZoom(nextZoom, anchorLine) {
        if (disposed) return;
        const wasFit = fitMode;
        const clamped = Math.max(0.15, Math.min(0.85, nextZoom || 0.20));
        const anchor =
          anchorLine != null
            ? anchorLine
            : displayList
              ? wasFit
                ? lineWindow.topLine || 1
                : displayList.yToLine(getViewScrollY() + (scroller.clientHeight || 400) * 0.35, zoom)
              : 1;
        fitMode = false;
        zoom = clamped;
        syncSpacer();
        if (displayList) {
          if (anchorLine != null || !wasFit) {
            setViewScrollY(displayList.lineToY(anchor, zoom) - (scroller.clientHeight || 400) * 0.35);
          } else {
            syncScrollToLineWindow();
          }
        }
        composite(true);
        if (wasFit && typeof o.onFitModeChange === "function") {
          o.onFitModeChange(false);
        }
      },

      getZoom() {
        return zoom;
      },

      setLodPolicy(policy) {
        if (disposed) return;
        lodPolicy = policy || createLodPolicy("retina");
        composite(!fitMode);
      },

      setTheme(nextTheme, nextAccent) {
        if (disposed) return;
        theme = resolveTheme(nextTheme);
        if (nextAccent) accentColor = nextAccent;
        composite(!fitMode);
      },

      setLineWindow(win) {
        if (disposed) return;
        lineWindow = win || lineWindow;
        if (!fitMode && displayList && Date.now() > userScrollingUntil && !dragging) {
          syncScrollToLineWindow();
        }
        composite(false);
      },

      resize() {
        if (disposed) return;
        syncSpacer();
        if (!fitMode && displayList && Date.now() > userScrollingUntil && !dragging) {
          syncScrollToLineWindow();
        }
        composite(!fitMode);
      },

      getTelemetry() {
        return {
          fitMode,
          zoom,
          zoomBucket: quantizeZoomBucket(zoom),
          visibleTiles: lastVisibleTiles,
          cachedTiles: tileCache.activeCount(),
          lastCompositeMs,
          virtualHeight: getVirtualHeight(),
        };
      },

      cancelPending() {
        cancelPrefetch();
      },

      dispose() {
        if (disposed) return;
        disposed = true;
        this.cancelPending();
        scroller.removeEventListener("scroll", onScroll);
        scroller.removeEventListener("wheel", onWheel);
        scroller.removeEventListener("mousedown", onMouseDown);
        scroller.removeEventListener("mousemove", onMouseMove);
        scroller.removeEventListener("mouseleave", onMouseLeave);
        if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
          window.removeEventListener("mouseup", onMouseUp);
        }
        tileCache.dispose();
        if (ownsRegistry) registry.dispose();
        releaseCanvasBackingStore(canvas);
        displayList = null;
        if (scroller.parentNode) scroller.parentNode.removeChild(scroller);
        if (hoverTag.parentNode) hoverTag.parentNode.removeChild(hoverTag);
      },

      destroy() {
        this.dispose();
      },
    };
  }

  // ---------------------------------------------------------------------------
  // 11. VIZDOC REGISTRY (SHARED CACHE, BUDGET, ATLAS & TELEMETRY COORDINATOR)
  // ---------------------------------------------------------------------------
  function createRegistry(opts) {
    const budget = createSurfaceBudget(opts && opts.budgetLimits);
    const maxDisplayLists = (opts && opts.maxDisplayLists) || MAX_DISPLAY_LISTS;
    const displayLists = new Map();
    const fitGeoms = new Map();
    const telemetry = {
      displayListHits: 0,
      displayListMisses: 0,
      lastParseMs: 0,
      fitRasterMs: 0,
      fitHits: 0,
      fitMisses: 0,
      tileRasterMs: 0,
      tileHits: 0,
      tileMisses: 0,
      atlasRasterMs: 0,
      atlasHits: 0,
      atlasMisses: 0,
    };
    const atlas = createCardAtlas(budget, telemetry, opts && opts.atlasOpts);

    function getDisplayList(docDesc, rawText) {
      const id = docDesc && docDesc.id != null ? String(docDesc.id) : String((docDesc && (docDesc.p || docDesc.path || docDesc.n || docDesc.name)) || "doc");
      const stamp = computeContentStamp(docDesc, rawText);
      const key = `${id}|${stamp}`;

      const cached = displayLists.get(key);
      if (cached) {
        displayLists.delete(key);
        displayLists.set(key, cached);
        telemetry.displayListHits++;
        return cached;
      }

      const dl = buildDisplayList(docDesc, rawText, stamp);
      telemetry.displayListMisses++;
      telemetry.lastParseMs = dl.parseMs;

      while (displayLists.size >= maxDisplayLists) {
        const oldest = displayLists.keys().next().value;
        displayLists.delete(oldest);
      }
      displayLists.set(key, dl);
      return dl;
    }

    return {
      budget,
      telemetry,
      atlas,
      _fitGeoms: fitGeoms,
      getDisplayList,

      getAtlas() {
        return atlas;
      },

      getTelemetry() {
        return {
          ...telemetry,
          displayListCount: displayLists.size,
          atlas: atlas.stats(),
          budget: budget.stats(),
        };
      },

      clear() {
        displayLists.clear();
        fitGeoms.clear();
        atlas.invalidate();
        budget.clearAll();
      },

      dispose() {
        atlas.dispose();
        displayLists.clear();
        fitGeoms.clear();
        budget.dispose();
      },
    };
  }

  // ---------------------------------------------------------------------------
  // PUBLIC EXPORT (Browser global window.VizDoc + Node CommonJS module.exports)
  // ---------------------------------------------------------------------------
  const VizDoc = {
    SCHEMA_VERSION,
    TEXT_NODE_MAX_LENGTH,
    SYNTAX_HIGHLIGHT_MAX_BYTES,
    MARKDOWN_SECTION_LINES,
    TILE_CSS_HEIGHT,
    MAX_CACHED_TILES,
    MAX_DISPLAY_LISTS,
    DEFAULT_BUDGET_LIMITS,
    MIP_STEPS,
    ZOOM_BUCKET_RATIO,
    ELEMENT_CLASSES,
    LOD_PRESETS,
    TINT,
    metrics: sharedMetrics,
    createLodPolicy,
    createTextMetricsCache,
    createDrawBatch,
    createSurfaceBudget,
    createCardAtlas,
    renderFitStrip,
    renderRetinaTile,
    createTileCache,
    mountTileRibbon,
    buildDisplayList,
    createRegistry,
    quantizeZoomBucket,
    zoomForBucket,
    selectMipStep,
    splitTextChunks,
    groupMarkdownSections,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = VizDoc;
  }
  if (typeof window !== "undefined") {
    window.VizDoc = VizDoc;
  }
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
