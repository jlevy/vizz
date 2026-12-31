// CanvasMotion — Unified Metabrowser-Aligned Canvas2D Transition Engine
// Shared zero-dependency 60fps dual-buffer cross-dissolve compositor used by
// both the Repository Orientation Dossier (dossier_app.js) and Mathlib4 Atlas (mathlib4_app.js)
// so every hover highlight, drill-down, axis/layout toggle, filter, and theme
// switch shares one consistent easing curve and CSS-token-driven timing.
//
// Reads live durations from shared atlas.css custom properties (mirrored from
// metabrowser/src/metabrowser/static/styles.css):
//   --viz-hover-duration:  120ms  (hover highlights, sightlines, active marks)
//   --viz-layout-duration: 180ms  (drills, axis/layout switches, filters, themes)
// Respects prefers-reduced-motion: reduce automatically.
(function (global) {
  "use strict";

  const DEFAULT_HOVER_MS = 120;
  const DEFAULT_LAYOUT_MS = 180;

  function parseCssMs(raw, fallbackMs) {
    if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return raw;
    const s = String(raw || "").trim();
    if (!s) return fallbackMs;
    const m = /^([0-9]+(?:\.[0-9]+)?)\s*(ms|s)?$/i.exec(s);
    if (!m) return fallbackMs;
    const val = parseFloat(m[1]);
    if (!Number.isFinite(val)) return fallbackMs;
    return (m[2] && m[2].toLowerCase() === "s") ? val * 1000 : val;
  }

  function readMotionTokens(rootEl) {
    let hoverMs = DEFAULT_HOVER_MS;
    let layoutMs = DEFAULT_LAYOUT_MS;
    const el = rootEl || (typeof document !== "undefined" ? document.documentElement : null);
    if (el && typeof getComputedStyle === "function") {
      const cs = getComputedStyle(el);
      if (cs && typeof cs.getPropertyValue === "function") {
        hoverMs = parseCssMs(cs.getPropertyValue("--viz-hover-duration"), DEFAULT_HOVER_MS);
        layoutMs = parseCssMs(cs.getPropertyValue("--viz-layout-duration"), DEFAULT_LAYOUT_MS);
      }
    }
    return { hoverMs, layoutMs };
  }

  function prefersReducedMotion() {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    return !!(mql && mql.matches);
  }

  // Exact analytical cubic-bezier evaluator matching CSS `ease` (0.25, 0.1, 0.25, 1.0)
  // and `--motion-reveal` (0.2, 0.0, 0.0, 1.0) so Canvas2D and DOM motion feel unified.
  function createCubicBezier(x1, y1, x2, y2) {
    const cx = 3 * x1;
    const bx = 3 * (x2 - x1) - cx;
    const ax = 1 - cx - bx;
    const cy = 3 * y1;
    const by = 3 * (y2 - y1) - cy;
    const ay = 1 - cy - by;

    const sampleX = (t) => ((ax * t + bx) * t + cx) * t;
    const sampleY = (t) => ((ay * t + by) * t + cy) * t;
    const sampleDX = (t) => (3 * ax * t + 2 * bx) * t + cx;

    return function ease(x) {
      if (!Number.isFinite(x) || x <= 0) return 0;
      if (x >= 1) return 1;
      let t = x;
      let converged = false;
      for (let i = 0; i < 8; i++) {
        const dx = sampleX(t) - x;
        if (Math.abs(dx) < 1e-9) {
          converged = true;
          break;
        }
        const d = sampleDX(t);
        if (Math.abs(d) < 1e-6) break;
        t -= dx / d;
        if (t < 0 || t > 1) break;
      }
      if (!converged) {
        let lo = 0;
        let hi = 1;
        t = 0.5;
        for (let i = 0; i < 28; i++) {
          const sx = sampleX(t);
          if (hi - lo < 1e-7) break;
          if (sx < x) lo = t;
          else hi = t;
          t = (lo + hi) * 0.5;
        }
      }
      return Math.max(0, Math.min(1, sampleY(t)));
    };
  }

  const easeCss = createCubicBezier(0.25, 0.1, 0.25, 1.0);
  const easeReveal = createCubicBezier(0.2, 0.0, 0.0, 1.0);

  /**
   * Create a 60fps dual-buffer cross-dissolve compositor for a Canvas2D stage.
   *
   * @param {HTMLCanvasElement} canvas
   * @param {object} [opts]
   *   - createCanvas?: () => HTMLCanvasElement  (test seam)
   *   - raf?: (cb) => number                    (test seam)
   *   - cancelRaf?: (id) => void                (test seam)
   *   - reducedMotionFn?: () => boolean         (test seam)
   *   - tokensFn?: () => { hoverMs, layoutMs }  (test seam)
   */
  function createStageCompositor(canvas, opts) {
    const o = opts || {};
    const mkCanvas =
      typeof o.createCanvas === "function"
        ? o.createCanvas
        : () => (typeof document !== "undefined" ? document.createElement("canvas") : null);
    const raf =
      typeof o.raf === "function"
        ? o.raf
        : (cb) => requestAnimationFrame(cb);
    const cancelRaf =
      typeof o.cancelRaf === "function"
        ? o.cancelRaf
        : (id) => cancelAnimationFrame(id);
    const reducedFn =
      typeof o.reducedMotionFn === "function" ? o.reducedMotionFn : prefersReducedMotion;
    const tokensFn =
      typeof o.tokensFn === "function" ? o.tokensFn : readMotionTokens;

    const ctx = canvas && typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
    let prevBuf = null;
    let nextBuf = null;
    let prevCtx = null;
    let nextCtx = null;
    if (ctx) {
      prevBuf = mkCanvas();
      nextBuf = mkCanvas();
      prevCtx = prevBuf && typeof prevBuf.getContext === "function" ? prevBuf.getContext("2d") : null;
      nextCtx = nextBuf && typeof nextBuf.getContext === "function" ? nextBuf.getContext("2d") : null;
      if (!prevCtx || !nextCtx) {
        if (prevBuf) {
          prevBuf.width = 0;
          prevBuf.height = 0;
        }
        if (nextBuf) {
          nextBuf.width = 0;
          nextBuf.height = 0;
        }
        prevBuf = null;
        nextBuf = null;
        prevCtx = null;
        nextCtx = null;
      }
    }

    let hasPainted = false;
    let animRaf = null;
    let destroyed = false;

    function cancel() {
      if (animRaf != null) {
        cancelRaf(animRaf);
        animRaf = null;
      }
    }

    /**
     * Render a new frame into `canvas`, cross-dissolving smoothly from the
     * currently displayed frame when `transition` is `"hover"` or `"layout"`.
     *
     * @param {object} cfg
     *   - tw: number            backing store width in physical px
     *   - th: number            backing store height in physical px
     *   - resized?: boolean     skip cross-dissolve on canvas resize
     *   - transition?: "hover" | "layout" | "none"
     *   - duration?: number     optional explicit override in ms
     *   - paint: (targetCtx) => any   draws the scene at full resolution
     * @returns {any} return value of `paint`
     */
    function render(cfg) {
      if (destroyed || !ctx) return null;
      const tw = Math.max(1, Math.round(cfg.tw || canvas.width || 1));
      const th = Math.max(1, Math.round(cfg.th || canvas.height || 1));
      const mode = cfg.transition || "none";
      const resized = !!cfg.resized || canvas.width !== tw || canvas.height !== th;
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }

      const tokens = tokensFn();
      const duration =
        cfg.duration != null
          ? cfg.duration
          : mode === "hover"
            ? tokens.hoverMs
            : mode === "layout"
              ? tokens.layoutMs
              : 0;
      const canAnimate = !!(prevBuf && nextBuf && prevCtx && nextCtx);
      const shouldAnimate =
        canAnimate &&
        mode !== "none" &&
        duration > 0 &&
        hasPainted &&
        !resized &&
        !reducedFn();

      // Snapshot current visible composite BEFORE cancelling or mutating canvas
      // so interrupting an in-flight fade blends cleanly from its current visual frame!
      if (shouldAnimate) {
        if (prevBuf.width !== tw || prevBuf.height !== th) {
          prevBuf.width = tw;
          prevBuf.height = th;
        }
        if (nextBuf.width !== tw || nextBuf.height !== th) {
          nextBuf.width = tw;
          nextBuf.height = th;
        }
        prevCtx.setTransform(1, 0, 0, 1, 0, 0);
        prevCtx.clearRect(0, 0, tw, th);
        prevCtx.drawImage(canvas, 0, 0);
      }

      cancel();

      if (!shouldAnimate) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, tw, th);
        const result = cfg.paint(ctx);
        hasPainted = true;
        return result;
      }

      nextCtx.setTransform(1, 0, 0, 1, 0, 0);
      nextCtx.clearRect(0, 0, tw, th);
      const result = cfg.paint(nextCtx);
      hasPainted = true;

      // Fast-pickup ease-out curve (--motion-reveal) + immediate first-frame blend
      // so hover highlights respond on frame 1 (zero double-rAF dead time) while
      // decelerating smoothly over the full token duration.
      const curve = easeReveal;
      const stepSeed = Math.min(16, duration * 0.25);
      const drawBlend = (alpha) => {
        const hasSaveRestore = typeof ctx.save === "function" && typeof ctx.restore === "function";
        if (hasSaveRestore) ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, tw, th);
        if (alpha < 1) {
          ctx.globalAlpha = 1;
          ctx.drawImage(prevBuf, 0, 0);
          ctx.globalAlpha = alpha;
          ctx.drawImage(nextBuf, 0, 0);
          ctx.globalAlpha = 1;
        } else {
          ctx.globalAlpha = 1;
          ctx.drawImage(nextBuf, 0, 0);
        }
        if (hasSaveRestore) ctx.restore();
      };

      drawBlend(curve(Math.min(0.99, stepSeed / duration)));

      let t0 = null;
      const step = (now) => {
        if (destroyed) {
          animRaf = null;
          return;
        }
        if (t0 === null) t0 = now - stepSeed * 2;
        const elapsed = Math.max(stepSeed * 2, now - t0);
        const p = Math.min(1, elapsed / duration);
        drawBlend(p < 1 ? curve(p) : 1);
        if (p < 1) {
          animRaf = raf(step);
        } else {
          animRaf = null;
        }
      };

      animRaf = raf(step);
      return result;
    }

    function destroy() {
      destroyed = true;
      cancel();
      if (prevBuf) {
        prevBuf.width = 0;
        prevBuf.height = 0;
      }
      if (nextBuf) {
        nextBuf.width = 0;
        nextBuf.height = 0;
      }
    }

    return {
      render,
      cancel,
      destroy,
      isAnimating: () => animRaf != null,
    };
  }

  const API = {
    DEFAULT_HOVER_MS,
    DEFAULT_LAYOUT_MS,
    parseCssMs,
    readMotionTokens,
    prefersReducedMotion,
    createCubicBezier,
    easeCss,
    easeReveal,
    createStageCompositor,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = API;
  }
  if (typeof window !== "undefined") {
    window.CanvasMotion = API;
  }
})(typeof window !== "undefined" ? window : globalThis);
