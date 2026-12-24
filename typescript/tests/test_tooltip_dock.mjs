import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const TD = require("../src/tooltip_dock.js");

test("TooltipDock exports clean standalone API without polluting globalThis", () => {
  assert.equal(globalThis.TooltipDock, undefined, "Node require must not pollute globalThis");
  for (const fn of [
    "rectOverlapsPoint",
    "distPointToRect",
    "pointInSafeCorridor",
    "computeDockSlot",
    "createCorridorGuard",
  ]) {
    assert.equal(typeof TD[fn], "function", `missing export ${fn}`);
  }
});

test("pointInSafeCorridor locks straight & diagonal approach toward panel and rejects perpendicular scan", () => {
  const origin = { x: 200, y: 300 };
  const panel = { left: 700, top: 180, right: 1180, bottom: 440 };

  // Straight horizontal and slight diagonal travel toward the panel stay inside corridor
  assert.equal(TD.pointInSafeCorridor({ x: 350, y: 300 }, origin, panel), true);
  assert.equal(TD.pointInSafeCorridor({ x: 520, y: 260 }, origin, panel), true);
  assert.equal(TD.pointInSafeCorridor({ x: 690, y: 300 }, origin, panel), true, "16px border halo must stay safe");
  assert.equal(TD.pointInSafeCorridor({ x: 750, y: 250 }, origin, panel), true, "inside panel stays safe");

  // Slight start-of-motion wobble near origin (+/-10px perpendicular) is absorbed by originBuffer
  assert.equal(TD.pointInSafeCorridor({ x: 215, y: 308 }, origin, panel), true);

  // Scanning straight down across neighboring rows exits the corridor cleanly
  assert.equal(TD.pointInSafeCorridor({ x: 200, y: 340 }, origin, panel), false);
  // Moving directly away (left) exits immediately
  assert.equal(TD.pointInSafeCorridor({ x: 140, y: 300 }, origin, panel), false);
  // Far above the silhouette cone exits immediately
  assert.equal(TD.pointInSafeCorridor({ x: 400, y: 80 }, origin, panel), false);
});

test("computeDockSlot holds 100% still across sibling items and flips smoothly only on collision", () => {
  const stage = { left: 40, top: 120, right: 1400, bottom: 680, width: 1360, height: 560 };
  const vp = { w: 1440, h: 900 };

  // 1. Initial reveal for left-side item docks cleanly to Top-Right
  let slot = TD.computeDockSlot({
    stageRect: stage,
    panelW: 480,
    panelH: 250,
    pointer: { x: 220, y: 320 },
    viewport: vp,
    plateId: "axiomatic_backbone",
    currentSlot: null,
  });
  assert.equal(slot.side, "right");
  assert.equal(slot.vert, "top");
  assert.equal(TD.rectOverlapsPoint(slot.x, slot.y, 480, 250, 220, 320, 14), false);

  const initialX = slot.x;
  const initialY = slot.y;

  // 2. Sweep 24 vertical rows on the left side -> ZERO pixels of tooltip movement!
  for (let row = 0; row < 24; row++) {
    slot = TD.computeDockSlot({
      stageRect: stage,
      panelW: 480,
      panelH: 250,
      pointer: { x: 240, y: 200 + row * 18 },
      viewport: vp,
      plateId: "axiomatic_backbone",
      currentSlot: slot,
    });
    assert.equal(slot.x, initialX, `row ${row} must not jump horizontally`);
    assert.equal(slot.y, initialY, `row ${row} must not jump vertically`);
    assert.equal(slot.moved, false);
  }

  // 3. Moving onto the right-side matrix (colliding with Top-Right dock) flips ONCE to Top-Left
  slot = TD.computeDockSlot({
    stageRect: stage,
    panelW: 480,
    panelH: 250,
    pointer: { x: 1050, y: 250 },
    viewport: vp,
    plateId: "axiomatic_backbone",
    currentSlot: slot,
  });
  assert.equal(slot.side, "left");
  assert.equal(slot.vert, "top");
  assert.equal(TD.rectOverlapsPoint(slot.x, slot.y, 480, 250, 1050, 250, 14), false);

  const flippedX = slot.x;
  const flippedY = slot.y;

  // 4. Sweep 20 matrix cells on the right side -> stays 100% locked at Top-Left!
  for (let c = 0; c < 20; c++) {
    slot = TD.computeDockSlot({
      stageRect: stage,
      panelW: 480,
      panelH: 250,
      pointer: { x: 820 + (c % 5) * 80, y: 220 + Math.floor(c / 5) * 70 },
      viewport: vp,
      plateId: "axiomatic_backbone",
      currentSlot: slot,
    });
    assert.equal(slot.x, flippedX);
    assert.equal(slot.y, flippedY);
    assert.equal(slot.moved, false);
  }
});

test("computeDockSlot handles narrow 760px viewports cleanly using bottom corner when top corners collide", () => {
  const stage = { left: 22, top: 100, right: 738, bottom: 660, width: 716, height: 560 };
  const vp = { w: 760, h: 900 };
  const ptr = { x: 380, y: 200 }; // upper-middle of narrow screen overlaps both top-left and top-right 518px card!

  const slot = TD.computeDockSlot({
    stageRect: stage,
    panelW: 518,
    panelH: 260,
    pointer: ptr,
    viewport: vp,
    plateId: "axiomatic_backbone",
    currentSlot: null,
  });
  assert.equal(slot.vert, "bottom", "must calmly drop to bottom slot rather than covering upper-center pointer");
  assert.equal(TD.rectOverlapsPoint(slot.x, slot.y, 518, 260, ptr.x, ptr.y, 14), false);
});

test("createCorridorGuard freezes brisk flight even after a reading pause, releases gentle hops in ~32ms, and breaks pauses in <=55ms", () => {
  let t = 1000;
  const guard = TD.createCorridorGuard({ nowFn: () => t, dwellMs: 55 });
  const panel = { left: 760, top: 140, right: 1240, bottom: 400 };
  const start = { x: 180, y: 310 };
  guard.noteOnActiveItem(start, panel);

  // 1. User pauses 600ms reading the tooltip, then takes a brisk 20-step flight into panel!
  t += 600;
  for (let step = 1; step <= 20; step++) {
    t += 16;
    const f = step / 20;
    const px = start.x + (panel.left + 40 - start.x) * f;
    const py = start.y + (panel.top + 120 - start.y) * f;
    assert.equal(
      guard.shouldFreeze({ x: px, y: py }, panel),
      true,
      `step ${step} during brisk flight after reading pause must remain frozen`
    );
  }

  // 2. Non-advancing sideways hop inside origin buffer -> 0ms delay!
  guard.noteOnActiveItem(start, panel);
  t += 16;
  assert.equal(
    guard.shouldFreeze({ x: 180, y: 302 }, panel),
    false,
    "non-advancing sideways hop must switch immediately with 0ms freeze"
  );

  // 3. Gentle slow browsing hop inside cone (e.g. creeping onto adjacent scatter circles at ~100 px/s) -> releases within ~32ms!
  guard.noteOnActiveItem(start, panel);
  t += 300;
  assert.equal(guard.shouldFreeze({ x: 184, y: 309 }, panel), true, "step 1 enters provisionally");
  t += 16;
  assert.equal(guard.shouldFreeze({ x: 185.5, y: 309 }, panel), true, "slow sample 1");
  t += 16;
  assert.equal(
    guard.shouldFreeze({ x: 187, y: 309 }, panel),
    false,
    "gentle browsing hop (<200 px/s) must release cleanly by ~32ms"
  );

  // 4. Pull-away releases immediately
  guard.noteOnActiveItem(start, panel);
  t += 16;
  assert.equal(guard.shouldFreeze({ x: 360, y: 280 }, panel), true);
  t += 16;
  assert.equal(guard.shouldFreeze({ x: 300, y: 290 }, panel), false, "pulling away must break corridor lock");

  // 5. Pausing motionless inside corridor releases promptly after dwellMs (55ms)
  guard.noteOnActiveItem(start, panel);
  t += 16;
  assert.equal(guard.shouldFreeze({ x: 320, y: 290 }, panel), true);
  t += 65;
  assert.equal(guard.shouldFreeze({ x: 321, y: 290 }, panel), false, "lingering without advancing must break lock within ~55ms");

  // 6. dispose() alias cleans up guard state identically to reset()
  assert.equal(typeof guard.dispose, "function");
  guard.noteOnActiveItem(start, panel);
  t += 16;
  assert.equal(guard.shouldFreeze({ x: 320, y: 290 }, panel), true);
  guard.dispose();
  assert.equal(guard.shouldFreeze({ x: 360, y: 280 }, panel), false, "dispose() must clear active corridor origin");
});

test("pointInSafeCorridor avoids near-corner bowtie quad collapse when origin is within originBuffer of padded corner", () => {
  const panel = { left: 100, top: 100, right: 400, bottom: 300 };
  const origin = { x: 80, y: 84 };

  // Directly heading toward panel near top-left padded corner (84, 84) must stay inside safe corridor
  assert.equal(TD.pointInSafeCorridor({ x: 82, y: 90 }, origin, panel), true);
  // Also test origins strictly below and above the padded corner edge (aMin < 0 and aMin > 0)
  assert.equal(TD.pointInSafeCorridor({ x: 82, y: 90 }, { x: 80, y: 85 }, panel), true);
  assert.equal(TD.pointInSafeCorridor({ x: 82, y: 90 }, { x: 80, y: 95 }, panel), true);
  assert.equal(TD.pointInSafeCorridor({ x: 82, y: 90 }, { x: 80, y: 83 }, panel), true);

  // Moving well away from origin & panel still exits corridor cleanly
  assert.equal(TD.pointInSafeCorridor({ x: 40, y: 84 }, origin, panel), false);
  assert.equal(TD.pointInSafeCorridor({ x: 80, y: 130 }, origin, panel), false);
  assert.equal(TD.pointInSafeCorridor({ x: 200, y: 20 }, origin, panel), false);
});

test("createCorridorGuard handles injected clocks starting at timestamp 0 identically to non-zero clocks", () => {
  let t = 0;
  const guard = TD.createCorridorGuard({ nowFn: () => t, dwellMs: 55 });
  const panel = { left: 760, top: 140, right: 1240, bottom: 400 };
  const start = { x: 180, y: 310 };
  guard.noteOnActiveItem(start, panel);

  // Step 1 engages at exact t = 0 (must not treat 0 as falsy/uninitialized!)
  assert.equal(guard.shouldFreeze({ x: 200, y: 305 }, panel), true);
  // Step 2 at t = 16 with slow browsing speed (< 200 px/s) increments slowStreak instead of re-entering step 1
  t = 16;
  assert.equal(guard.shouldFreeze({ x: 201, y: 305 }, panel), true);
  t = 32;
  assert.equal(guard.shouldFreeze({ x: 202, y: 305 }, panel), false, "slow hop starting at t=0 must release after ~32ms");

  // Dwell timeout also works cleanly starting from t = 0
  t = 0;
  guard.noteOnActiveItem(start, panel);
  assert.equal(guard.shouldFreeze({ x: 320, y: 290 }, panel), true);
  t = 65;
  assert.equal(guard.shouldFreeze({ x: 321, y: 290 }, panel), false, "dwell break must fire from t=0 corridorStart");
});
