import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const CM = require("../src/canvas_motion.js");

function createFakeCanvas(w = 400, h = 240, opts = {}) {
  const ops = [];
  let saveDepth = 0;
  const ctx = {
    globalAlpha: 1,
    save() {
      saveDepth++;
      ops.push({ op: "save" });
    },
    restore() {
      saveDepth--;
      ops.push({ op: "restore" });
    },
    setTransform() {},
    clearRect() {},
    drawImage(src) {
      ops.push({ op: "drawImage", alpha: ctx.globalAlpha, src });
    },
    fillRect() {
      ops.push({ op: "fillRect" });
    },
  };
  return {
    width: w,
    height: h,
    ops,
    getSaveDepth() {
      return saveDepth;
    },
    getContext() {
      return opts.nullCtx ? null : ctx;
    },
  };
}

test("CanvasMotion exports clean standalone API without polluting globalThis", () => {
  assert.equal(globalThis.CanvasMotion, undefined, "Node require must not pollute globalThis");
  assert.equal(typeof CM.createCubicBezier, "function");
  assert.equal(typeof CM.createStageCompositor, "function");
});

test("CanvasMotion parses CSS durations and evaluates monotonic CSS ease, reveal, and zero-slope edge curves", () => {
  assert.equal(CM.parseCssMs("120ms", 99), 120);
  assert.equal(CM.parseCssMs("0.18s", 99), 180);
  assert.equal(CM.parseCssMs("", 120), 120);

  for (const curve of [CM.easeCss, CM.easeReveal]) {
    assert.equal(curve(0), 0);
    assert.equal(curve(1), 1);
    let prev = 0;
    for (let i = 1; i <= 20; i++) {
      const y = curve(i / 20);
      assert.ok(y >= prev && y <= 1, `curve must be monotonic: ${prev} -> ${y}`);
      prev = y;
    }
  }

  // Zero-slope edge cubic curves (sampleDX = 0 at endpoints or midpoint) must stay accurate (< 1e-4)
  const zeroSlopeSpecs = [
    [0, 0, 0, 1],
    [1, 0, 1, 1],
    [0, 0.5, 0, 1],
    [1, 0, 0, 1],
  ];
  for (const [x1, y1, x2, y2] of zeroSlopeSpecs) {
    const curve = CM.createCubicBezier(x1, y1, x2, y2);
    const cx = 3 * x1;
    const bx = 3 * (x2 - x1) - cx;
    const ax = 1 - cx - bx;
    const cy = 3 * y1;
    const by = 3 * (y2 - y1) - cy;
    const ay = 1 - cy - by;
    const sampleX = (t) => ((ax * t + bx) * t + cx) * t;
    const sampleY = (t) => ((ay * t + by) * t + cy) * t;

    for (let i = 1; i < 40; i++) {
      const t = i / 40;
      const x = sampleX(t);
      const expectedY = Math.max(0, Math.min(1, sampleY(t)));
      const actualY = curve(x);
      assert.ok(
        Math.abs(actualY - expectedY) < 1e-4,
        `zero-slope bezier (${x1},${y1},${x2},${y2}) drifted at t=${t} (x=${x}): expected ${expectedY}, got ${actualY}`
      );
    }
  }
});

test("createStageCompositor runs multi-frame hover & layout cross-dissolves, respects reduced motion, and zeroes offscreen buffers on destroy", () => {
  const onscreen = createFakeCanvas(400, 240);
  const offscreens = [];
  const queue = [];
  let nextId = 1;
  let reduced = false;

  const comp = CM.createStageCompositor(onscreen, {
    createCanvas: () => {
      const c = createFakeCanvas(400, 240);
      offscreens.push(c);
      return c;
    },
    raf: (cb) => {
      const id = nextId++;
      queue.push({ id, cb, active: true });
      return id;
    },
    cancelRaf: (id) => {
      for (const item of queue) if (item.id === id) item.active = false;
    },
    reducedMotionFn: () => reduced,
    tokensFn: () => ({ hoverMs: 120, layoutMs: 180 }),
  });

  // Initial paint draws directly without animation
  const api0 = comp.render({
    tw: 400,
    th: 240,
    transition: "hover",
    paint: (ctx) => {
      ctx.fillRect();
      return { tag: "init" };
    },
  });
  assert.deepEqual(api0, { tag: "init" });
  assert.equal(comp.isAnimating(), false);

  // Subsequent hover paints frame-1 pickup immediately (zero double-rAF lag) and schedules smooth multi-frame cross-dissolve
  onscreen.ops.length = 0;
  comp.render({
    tw: 400,
    th: 240,
    transition: "hover",
    paint: (ctx) => {
      ctx.fillRect();
      return { tag: "hov1" };
    },
  });
  assert.equal(comp.isAnimating(), true);
  assert.equal(onscreen.getSaveDepth(), 0, "drawBlend must balance ctx.save()/ctx.restore()");
  assert.ok(onscreen.ops.some((o) => o.op === "save") && onscreen.ops.some((o) => o.op === "restore"));
  const frame1Alphas = onscreen.ops.filter((o) => o.op === "drawImage" && o.alpha > 0 && o.alpha < 1).map((o) => o.alpha);
  assert.equal(frame1Alphas.length, 1, "must paint an immediate frame-1 blend with zero extra rAF dead-time");
  assert.ok(frame1Alphas[0] >= 0.25 && frame1Alphas[0] < 0.7, `expected crisp frame-1 pickup alpha, got ${frame1Alphas[0]}`);

  // Step through 3 frames at 0ms, 45ms, 130ms
  const runTick = (ts) => {
    const item = queue.shift();
    if (item && item.active) item.cb(ts);
  };
  runTick(1000);
  runTick(1045);
  assert.equal(comp.isAnimating(), true, "must still be cross-dissolving mid-way through 120ms");
  assert.equal(onscreen.getSaveDepth(), 0, "balanced save/restore across mid-animation frames");
  const blendAlphas = onscreen.ops.filter((o) => o.op === "drawImage" && o.alpha > 0 && o.alpha < 1).map((o) => o.alpha);
  assert.ok(blendAlphas.length >= 2, `expected intermediate blended frames, got ${JSON.stringify(blendAlphas)}`);
  assert.ok(blendAlphas[blendAlphas.length - 1] > blendAlphas[0], "blend alpha must increase across frames");

  runTick(1130);
  assert.equal(comp.isAnimating(), false, "must finish cleanly once duration elapses");
  assert.equal(onscreen.getSaveDepth(), 0);

  // Reduced motion disables animation and paints directly in 1 frame
  reduced = true;
  comp.render({
    tw: 400,
    th: 240,
    transition: "layout",
    paint: (ctx) => {
      ctx.fillRect();
      return { tag: "reduced" };
    },
  });
  assert.equal(comp.isAnimating(), false);

  // Destroy zeroes internal offscreen backing stores cleanly
  assert.equal(offscreens.length, 2);
  assert.ok(offscreens[0].width > 0 && offscreens[1].width > 0);
  comp.destroy();
  assert.equal(comp.isAnimating(), false);
  for (const buf of offscreens) {
    assert.equal(buf.width, 0, "destroy() must zero offscreen buffer width");
    assert.equal(buf.height, 0, "destroy() must zero offscreen buffer height");
  }
});

test("createStageCompositor handles null onscreen and offscreen 2D contexts gracefully", () => {
  // 1. Null onscreen context: render returns null without throwing
  const nullOnscreen = createFakeCanvas(320, 200, { nullCtx: true });
  const cNull = CM.createStageCompositor(nullOnscreen, {
    createCanvas: () => createFakeCanvas(320, 200),
  });
  assert.equal(
    cNull.render({ tw: 320, th: 200, transition: "hover", paint: () => "never" }),
    null
  );
  cNull.destroy();

  // 2. Null offscreen context: releases offscreen buffers and falls back cleanly to direct paint
  const onscreen = createFakeCanvas(320, 200);
  const badOffscreens = [];
  const cFallback = CM.createStageCompositor(onscreen, {
    createCanvas: () => {
      const b = createFakeCanvas(320, 200, { nullCtx: true });
      badOffscreens.push(b);
      return b;
    },
    reducedMotionFn: () => false,
    tokensFn: () => ({ hoverMs: 120, layoutMs: 180 }),
  });
  assert.equal(badOffscreens.length, 2);
  for (const b of badOffscreens) {
    assert.equal(b.width, 0);
    assert.equal(b.height, 0);
  }
  const r1 = cFallback.render({ tw: 320, th: 200, transition: "hover", paint: (ctx) => { ctx.fillRect(); return "p1"; } });
  const r2 = cFallback.render({ tw: 320, th: 200, transition: "hover", paint: (ctx) => { ctx.fillRect(); return "p2"; } });
  assert.equal(r1, "p1");
  assert.equal(r2, "p2");
  assert.equal(cFallback.isAnimating(), false);
  assert.equal(onscreen.ops.filter((o) => o.op === "fillRect").length, 2);
  cFallback.destroy();
});
