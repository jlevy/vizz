// TooltipDock — Calm 2-Slot Stage Dock + Safe-Triangle Hover Corridor
// Shared zero-dependency tooltip placement and reachability engine for both
// the Repository Orientation Dossier (dossier_app.js) and Mathlib4 Atlas (mathlib4_app.js).
//
// Design invariants:
//   1. Calm 2-Slot Stage Dock: Each plate docks its floating preview card in one
//      calm corner of the visible plate stage (top-right when hovering left items,
//      top-left when hovering right items, with bottom-corner fallback on narrow
//      viewports). Once visible on a plate, the card holds 100% still (0px jump)
//      as you sweep across items on that side, gliding smoothly once via GPU
//      transform only when you leave the corridor and hover an item that collides
//      with the docked card.
//   2. Zero Magnetic Repulsion: Pointer-exclusion is enforced on initial reveal
//      and on genuine colliding-item slot flips — NEVER while staying on the
//      active item or approaching the tooltip border to hover/click it.
//   3. Safe-Triangle Corridor (safePolygon): Moving from the active item toward
//      the docked tooltip freezes focus across intervening dense items (rows,
//      bars, treemap tiles, matrix cells, wedges) so the tooltip stays reachable
//      to hover and click its VizDoc thumbnail. Moving perpendicular/away or
//      pausing over a new item releases the lock immediately.
(function (global) {
  "use strict";

  const DEFAULT_VP_MARGIN = 12;
  const DEFAULT_STAGE_INSET = 14;
  const DEFAULT_POINTER_CLEAR = 14;
  const DEFAULT_COLLIDE_PAD = 6;
  const DEFAULT_ORIGIN_BUFFER = 14;
  const DEFAULT_PANEL_PAD = 16;

  function rectOverlapsPoint(x, y, w, h, px, py, pad) {
    const p = pad || 0;
    return px >= x - p && px <= x + w + p && py >= y - p && py <= y + h + p;
  }

  function distPointToRect(px, py, rect) {
    if (!rect) return Infinity;
    const dx = px < rect.left ? rect.left - px : px > rect.right ? px - rect.right : 0;
    const dy = py < rect.top ? rect.top - py : py > rect.bottom ? py - rect.bottom : 0;
    return Math.hypot(dx, dy);
  }

  function pointInConvexQuad(px, py, pts) {
    // pts must be ordered consistently (CW or CCW) around the quad/triangle
    let pos = 0;
    let neg = 0;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
      if (cross > 1e-6) pos++;
      else if (cross < -1e-6) neg++;
      if (pos > 0 && neg > 0) return false;
    }
    return true;
  }

  /**
   * Test whether `pt` lies inside the safe-corridor trapezoid connecting `origin`
   * (expanded perpendicularly by `originBuffer`) to the two extreme silhouette
   * corners of `rect` (expanded by `panelPad`).
   */
  function pointInSafeCorridor(pt, origin, rect, opts) {
    if (!pt || !origin || !rect) return false;
    const o = opts || {};
    const panelPad = o.panelPad != null ? o.panelPad : DEFAULT_PANEL_PAD;
    const originBuffer = o.originBuffer != null ? o.originBuffer : DEFAULT_ORIGIN_BUFFER;

    const L = rect.left - panelPad;
    const T = rect.top - panelPad;
    const R = rect.right + panelPad;
    const B = rect.bottom + panelPad;

    // 1. Inside the padded tooltip box itself: always safe so the pointer glides onto the panel
    if (pt.x >= L && pt.x <= R && pt.y >= T && pt.y <= B) return true;

    // 2. If origin was already inside the padded box, only the padded box applies
    if (origin.x >= L && origin.x <= R && origin.y >= T && origin.y <= B) return false;

    // 3. Unit axis from origin toward box center (branch-cut-free angle projection)
    const cx = (L + R) * 0.5;
    const cy = (T + B) * 0.5;
    const dx = cx - origin.x;
    const dy = cy - origin.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return true;
    const ux = dx / len;
    const uy = dy / len;
    // Perpendicular vector (rotated +90 deg)
    const nx = -uy;
    const ny = ux;

    const corners = [
      { x: L, y: T },
      { x: R, y: T },
      { x: R, y: B },
      { x: L, y: B },
    ];

    let minAng = Infinity;
    let maxAng = -Infinity;
    let cMin = corners[0];
    let cMax = corners[0];
    let aMin = 0;
    let pMin = 0;
    let aMax = 0;
    let pMax = 0;
    for (let i = 0; i < corners.length; i++) {
      const vx = corners[i].x - origin.x;
      const vy = corners[i].y - origin.y;
      const along = vx * ux + vy * uy;
      const perp = vx * nx + vy * ny;
      const ang = Math.atan2(perp, along);
      if (ang < minAng) {
        minAng = ang;
        cMin = corners[i];
        aMin = along;
        pMin = perp;
      }
      if (ang > maxAng) {
        maxAng = ang;
        cMax = corners[i];
        aMax = along;
        pMax = perp;
      }
    }

    // Near the padded panel rect (within originBuffer of a corner/edge) or whenever the
    // un-clamped trapezoid [originMin, cMin, cMax, originMax] would self-intersect into a
    // bowtie quad, test the clean convex union: triangle (origin, cMin, cMax) + disk(origin, originBuffer).
    const distToPadded = distPointToRect(origin.x, origin.y, { left: L, top: T, right: R, bottom: B });
    const triArea2 = aMin * pMax - pMin * aMax;
    const isTrapezoidConvex =
      originBuffer > 0 &&
      distToPadded > originBuffer &&
      aMin >= 0 &&
      aMax >= 0 &&
      originBuffer * Math.abs(aMax - aMin) <= triArea2 - 1e-6;

    if (isTrapezoidConvex) {
      const originMin = { x: origin.x - nx * originBuffer, y: origin.y - ny * originBuffer };
      const originMax = { x: origin.x + nx * originBuffer, y: origin.y + ny * originBuffer };
      return pointInConvexQuad(pt.x, pt.y, [originMin, cMin, cMax, originMax]);
    }

    if (pointInConvexQuad(pt.x, pt.y, [origin, cMin, cMax])) return true;
    return originBuffer > 0 && Math.hypot(pt.x - origin.x, pt.y - origin.y) <= originBuffer;
  }

  /**
   * Compute calm 2-slot (wide) / 4-corner (narrow) stage-dock coordinates with
   * sticky-slot hysteresis so visible tooltips hold completely still (0px jump)
   * across sibling items until the pointer genuinely collides with the card.
   */
  function computeDockSlot(params) {
    const stageRect = params.stageRect;
    const panelW = Math.max(120, Math.ceil(params.panelW || 340));
    const panelH = Math.max(60, Math.ceil(params.panelH || 200));
    const pointer = params.pointer || null;
    const vw = (params.viewport && params.viewport.w) || 1280;
    const vh = (params.viewport && params.viewport.h) || 800;
    const vpMargin = params.vpMargin != null ? params.vpMargin : DEFAULT_VP_MARGIN;
    const stageInset = params.stageInset != null ? params.stageInset : DEFAULT_STAGE_INSET;
    const pointerClear = params.pointerClear != null ? params.pointerClear : DEFAULT_POINTER_CLEAR;
    const collidePad = params.collidePad != null ? params.collidePad : DEFAULT_COLLIDE_PAD;
    const plateId = params.plateId != null ? String(params.plateId) : "";
    const preferredSide = params.preferredSide === "left" || params.preferredSide === "right" ? params.preferredSide : null;
    const currentSlot = params.currentSlot || null;

    const clampX = (x) => Math.round(Math.max(vpMargin, Math.min(x, Math.max(vpMargin, vw - panelW - vpMargin))));
    const clampY = (y) => Math.round(Math.max(vpMargin, Math.min(y, Math.max(vpMargin, vh - panelH - vpMargin))));

    const overlapsPtr = (x, y, pad) =>
      pointer != null &&
      Number.isFinite(pointer.x) &&
      Number.isFinite(pointer.y) &&
      rectOverlapsPoint(x, y, panelW, panelH, pointer.x, pointer.y, pad);

    // 1. Sticky-Slot Hysteresis: if already docked on the SAME plate, keep exact
    //    (x, y) locked unless the newly hovered pointer actually enters the card's
    //    own footprint (never re-running placement on every sibling bar/cell/row!).
    if (currentSlot && currentSlot.plateId === plateId && Number.isFinite(currentSlot.x) && Number.isFinite(currentSlot.y)) {
      const keepX = clampX(currentSlot.x);
      const keepY = clampY(currentSlot.y);
      if (!overlapsPtr(keepX, keepY, collidePad)) {
        return {
          x: keepX,
          y: keepY,
          side: currentSlot.side || "right",
          vert: currentSlot.vert || "top",
          slotKey: currentSlot.slotKey || `${plateId}:${currentSlot.side || "right"}:${currentSlot.vert || "top"}`,
          plateId,
          moved: keepX !== currentSlot.x || keepY !== currentSlot.y,
        };
      }
    }

    // 2. Compute the 4 calm visible corners of this plate stage (2 primary Top slots
    //    on desktop; Bottom slots automatically step in on narrow screens when Top
    //    slots would overlap an upper-center pointer).
    const sLeft = stageRect ? stageRect.left : vpMargin;
    const sRight = stageRect ? stageRect.right : vw - vpMargin;
    const sTop = stageRect ? stageRect.top : vpMargin;
    const sBot = stageRect ? stageRect.bottom : vh - vpMargin;
    const sMidX = (sLeft + sRight) * 0.5;

    const rightX = clampX(Math.min(vw - vpMargin, sRight - stageInset) - panelW);
    const leftX = clampX(Math.max(vpMargin, sLeft + stageInset));

    const visTop = Math.max(vpMargin, sTop + stageInset);
    const visBot = Math.min(vh - vpMargin, sBot - stageInset);
    const topY = clampY(visTop);
    const botY = clampY(visBot - panelH);

    // Choose preferred side:
    // - If flipping away from a colliding currentSlot on the same plate, prefer opposite side first.
    // - Else if plate specifies preferredSide (e.g. M6/iTOL opposite-margin dock), honor it.
    // - Else park on the opposite side of the plate from the pointer.
    let prefSide;
    if (currentSlot && currentSlot.plateId === plateId && (currentSlot.side === "left" || currentSlot.side === "right")) {
      prefSide = currentSlot.side === "right" ? "left" : "right";
    } else if (preferredSide) {
      prefSide = preferredSide;
    } else if (pointer && Number.isFinite(pointer.x)) {
      prefSide = pointer.x < sMidX ? "right" : "left";
    } else {
      prefSide = "right";
    }
    const altSide = prefSide === "right" ? "left" : "right";
    const xFor = (side) => (side === "right" ? rightX : leftX);

    const prefVert = currentSlot && currentSlot.plateId === plateId && currentSlot.vert === "bottom" ? "bottom" : "top";
    const altVert = prefVert === "top" ? "bottom" : "top";
    const yFor = (vert) => (vert === "top" ? topY : botY);

    const candidates = [
      { side: prefSide, vert: prefVert, x: xFor(prefSide), y: yFor(prefVert) },
      { side: altSide, vert: prefVert, x: xFor(altSide), y: yFor(prefVert) },
      { side: prefSide, vert: altVert, x: xFor(prefSide), y: yFor(altVert) },
      { side: altSide, vert: altVert, x: xFor(altSide), y: yFor(altVert) },
      // Extreme viewport-corner safety net when stageRect itself is partially scrolled off-screen
      { side: "right", vert: "top", x: clampX(vw - panelW - vpMargin), y: vpMargin },
      { side: "left", vert: "top", x: vpMargin, y: vpMargin },
      { side: "right", vert: "bottom", x: clampX(vw - panelW - vpMargin), y: clampY(vh - panelH - vpMargin) },
      { side: "left", vert: "bottom", x: vpMargin, y: clampY(vh - panelH - vpMargin) },
    ];

    for (const pad of [pointerClear, 4, 0]) {
      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        if (!overlapsPtr(c.x, c.y, pad)) {
          return {
            x: c.x,
            y: c.y,
            side: c.side,
            vert: c.vert,
            slotKey: `${plateId}:${c.side}:${c.vert}`,
            plateId,
            moved: true,
          };
        }
      }
    }

    const fb = candidates[0];
    return {
      x: fb.x,
      y: fb.y,
      side: fb.side,
      vert: fb.vert,
      slotKey: `${plateId}:${fb.side}:${fb.vert}`,
      plateId,
      moved: true,
    };
  }

  /**
   * Stateful velocity-gated Safe-Triangle Corridor guard that prevents intervening
   * canvas items from stealing tooltip focus during brisk flight toward the docked
   * tooltip (even after an arbitrary reading pause), while keeping non-advancing
   * moves instant (0ms), gentle browsing hops fast (~32ms), and pauses <=55ms.
   */
  function createCorridorGuard(opts) {
    const o = opts || {};
    const panelPad = o.panelPad != null ? o.panelPad : DEFAULT_PANEL_PAD;
    const originBuffer = o.originBuffer != null ? o.originBuffer : DEFAULT_ORIGIN_BUFFER;
    const pullAwayPx = o.pullAwayPx != null ? o.pullAwayPx : 18;
    const dwellMs = o.dwellMs != null ? o.dwellMs : 55;
    const maxTravelMs = o.maxTravelMs != null ? o.maxTravelMs : 900;
    const minFlightSpeed = o.minFlightSpeed != null ? o.minFlightSpeed : 0.20; // px/ms (200 px/s) sustained toward panel
    const nearHaloPx = o.nearHaloPx != null ? o.nearHaloPx : 44;
    const nowFn = typeof o.nowFn === "function" ? o.nowFn : () => Date.now();

    let originPt = null;
    let originDist = Infinity;
    let prevTime = null;
    let prevDist = Infinity;
    let slowStreak = 0;
    let corridorStart = null;
    let lastAdvanceAt = null;
    let minDist = Infinity;
    let dwellTimer = null;

    function cancelDwell() {
      if (dwellTimer != null) {
        clearTimeout(dwellTimer);
        dwellTimer = null;
      }
    }

    function reset() {
      cancelDwell();
      originPt = null;
      originDist = Infinity;
      prevTime = null;
      prevDist = Infinity;
      slowStreak = 0;
      corridorStart = null;
      lastAdvanceAt = null;
      minDist = Infinity;
    }

    function noteOnActiveItem(ptr, panelRect, nowOverride) {
      cancelDwell();
      const now = nowOverride != null ? nowOverride : nowFn();
      if (ptr && Number.isFinite(ptr.x) && Number.isFinite(ptr.y)) {
        originPt = { x: ptr.x, y: ptr.y };
        originDist = panelRect ? distPointToRect(ptr.x, ptr.y, panelRect) : Infinity;
        prevTime = now;
        prevDist = originDist;
        minDist = originDist;
      }
      slowStreak = 0;
      corridorStart = null;
      lastAdvanceAt = null;
    }

    function shouldFreeze(ptr, panelRect, nowOverride) {
      if (!ptr || !originPt || !panelRect) return false;
      const now = nowOverride != null ? nowOverride : nowFn();
      const dist = distPointToRect(ptr.x, ptr.y, panelRect);

      // Inside or right at the tooltip border halo: always hold steady so the user can enter cleanly
      if (dist <= panelPad) {
        if (corridorStart === null) corridorStart = now;
        lastAdvanceAt = now;
        prevTime = now;
        prevDist = dist;
        slowStreak = 0;
        if (dist < minDist) minDist = dist;
        return true;
      }

      if (!pointInSafeCorridor(ptr, originPt, panelRect, { panelPad, originBuffer })) {
        reset();
        return false;
      }

      // First step leaving the active item: never divide by the reading-pause interval!
      // Engage only if actually moving closer to the docked tooltip (or inside nearHaloPx);
      // sideways/non-advancing hops inside the origin buffer stay 0ms instant.
      if (corridorStart === null) {
        if (dist >= originDist - 1 && dist > nearHaloPx) {
          reset();
          return false;
        }
        corridorStart = now;
        lastAdvanceAt = now;
        prevTime = now;
        prevDist = dist;
        minDist = Math.min(minDist, dist);
        slowStreak = 0;
        return true;
      }

      const dt = prevTime === null ? 1 : Math.max(1, now - prevTime);
      const radialSpeed = Number.isFinite(prevDist) ? (prevDist - dist) / dt : 0;
      prevTime = now;
      prevDist = dist;

      // User reversed course away from the tooltip: release immediately
      if (dist > minDist + pullAwayPx) {
        reset();
        return false;
      }

      // Sustained brisk radial flight toward the tooltip: keep locked cleanly
      if (dist < minDist - 0.5 && radialSpeed >= minFlightSpeed) {
        minDist = dist;
        lastAdvanceAt = now;
        slowStreak = 0;
      } else if (dist > nearHaloPx) {
        // Gentle browsing or decelerating onto an intermediate circle/item: release promptly (~32ms)
        slowStreak++;
        if (now - corridorStart >= 24 && slowStreak >= 2 && radialSpeed < minFlightSpeed) {
          reset();
          return false;
        }
      }

      // User lingered inside the corridor without advancing toward the tooltip
      if ((lastAdvanceAt !== null && now - lastAdvanceAt > dwellMs) || now - corridorStart > maxTravelMs) {
        reset();
        return false;
      }

      return true;
    }

    function scheduleDwellBreak(onBreak, customMs) {
      cancelDwell();
      if (typeof onBreak !== "function") return;
      dwellTimer = setTimeout(() => {
        dwellTimer = null;
        reset();
        onBreak();
      }, customMs != null ? customMs : dwellMs + 8);
    }

    return {
      noteOnActiveItem,
      shouldFreeze,
      scheduleDwellBreak,
      cancelDwell,
      reset,
      dispose: reset,
    };
  }

  const API = {
    rectOverlapsPoint,
    distPointToRect,
    pointInSafeCorridor,
    computeDockSlot,
    createCorridorGuard,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = API;
  }
  if (typeof window !== "undefined") {
    window.TooltipDock = API;
  }
})(typeof window !== "undefined" ? window : globalThis);
