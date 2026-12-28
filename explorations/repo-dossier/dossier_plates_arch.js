// Dossier Architectural & Complexity Plates — Module A of Layer 3.
// Zero-dependency ES2020 PlateRegistry renderers for Band 2 (System-Boundary Blueprint)
// and Band 3 (Complexity Contour Terrain & Spatial Review Lens).
// UMD exports (`window.VizzDossierPlatesArch` / `module.exports`):
//   POSTURE_COLORS, SEAM_COLORS, MATURITY_COLORS,
//   makeArchBlueprintPlate, makeComplexityTerrainPlate
(function () {
  "use strict";

  const POSTURE_COLORS = Object.freeze({
    light: Object.freeze({
      "essential-core": "#157a4c", "clean-piercing": "#007e8c", "possible-accidental": "#c45d14",
      "boundary-friction": "#c93b2b", "transitional-overlap": "#6b57c7", "verification-gap": "#a66d08", "structural-note": "#4e647a",
    }),
    dark: Object.freeze({
      "essential-core": "#4fd18e", "clean-piercing": "#2ec9d6", "possible-accidental": "#f3a74d",
      "boundary-friction": "#f27468", "transitional-overlap": "#b493f5", "verification-gap": "#e6b84c", "structural-note": "#8fa8c2",
    }),
  });
  const SEAM_COLORS = Object.freeze({
    light: Object.freeze({ "declared-seam": "#0277bd", "clean-piercing": "#008b8f", "private-piercing": "#c93b2b", "fuzzy-piercing": "#c46d12", external: "#6e56cf" }),
    dark: Object.freeze({ "declared-seam": "#5caef3", "clean-piercing": "#2ecad0", "private-piercing": "#f27468", "fuzzy-piercing": "#f3a74d", external: "#a89bff" }),
  });
  const MATURITY_COLORS = Object.freeze({
    light: Object.freeze({ "alpha-verified": "#0277bd", production: "#157a4c", beta: "#00898f", "contract-only": "#c46d12", prototype: "#7c54c7", sandbox: "#5e7180", drifting: "#c93b2b", unwired: "#a83a6d", unknown: "#77808a" }),
    dark: Object.freeze({ "alpha-verified": "#5caef3", production: "#4cd48d", beta: "#2ecad0", "contract-only": "#f3a74d", prototype: "#b493f5", sandbox: "#95a8b8", drifting: "#f27468", unwired: "#ec7db0", unknown: "#9ea8b3" }),
  });

  const _objIds = new WeakMap(), _kdeCache = new WeakMap();
  let _nextObjId = 1;
  const objId = (o) => (!o || typeof o !== "object" ? 0 : _objIds.get(o) || (_objIds.set(o, _nextObjId++), _nextObjId - 1));
  const fin = (v, fb) => (Number.isFinite(v) ? v : fb);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const postureHex = (p, d) => POSTURE_COLORS[d ? "dark" : "light"][p] || POSTURE_COLORS[d ? "dark" : "light"]["structural-note"];
  const familyHex = (f, d, fb) => (f && (d ? f.colorDark || f.colorLight : f.colorLight || f.colorDark)) || fb;
  const fmtLoc = (n) => { const v = Math.max(0, Number(n) || 0); return v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : String(Math.round(v)); };
  const rectsOverlap = (a, b, p) => a.x < b.x + b.w + (p || 0) && a.x + a.w + (p || 0) > b.x && a.y < b.y + b.h + (p || 0) && a.y + a.h + (p || 0) > b.y;

  function hash01(seed) {
    let x = (seed | 0) ^ 0x9e3779b9;
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
  }

  function normPal(pal) {
    const p = pal && typeof pal === "object" ? pal : {}, d = !!p.isDark;
    return {
      isDark: d, bg: p.bg || (d ? "#11161c" : "#f7f8fa"), surface: p.surface || (d ? "#161c24" : "#ffffff"),
      surfaceRaised: p.surfaceRaised || (d ? "#1d2530" : "#ffffff"), border: p.border || (d ? "#2d3846" : "#d8dee6"),
      borderStrong: p.borderStrong || (d ? "#425164" : "#b8c2ce"), borderSubtle: p.borderSubtle || (d ? "#232d39" : "#e7ecf2"),
      text: p.text || (d ? "#e6edf5" : "#1c2430"), textMeta: p.textMeta || (d ? "#9fb0c4" : "#516072"),
      textMuted: p.textMuted || (d ? "#7c8ea3" : "#6f7d8f"), accent: p.accent || (d ? "#5caef3" : "#0277bd"),
      fontSans: p.fontSans || "'Source Sans 3 Variable', 'Source Sans 3', -apple-system, BlinkMacSystemFont, sans-serif",
      fontMono: p.fontMono || "ui-monospace, SFMono-Regular, Menlo, Monaco, monospace",
    };
  }

  function drawTxt(VC, ctx, text, x, y, maxW, font, fill, align, base) {
    if (maxW <= 4 || text == null || text === "") return;
    ctx.save();
    ctx.font = font; ctx.fillStyle = fill; ctx.textAlign = align || "left"; ctx.textBaseline = base || "top";
    const s = VC.truncateLabel(ctx, String(text), maxW);
    if (s) ctx.fillText(s, x, y);
    ctx.restore();
  }

  function drawNumBadge(VC, ctx, x, y, num, col, pal, active) {
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, active ? 9.5 : 8.5, 0, Math.PI * 2);
    ctx.fillStyle = active ? col : pal.surfaceRaised; ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = active ? 1.8 : 1.35; ctx.stroke();
    ctx.font = `700 ${num >= 10 ? 8.5 : 9.5}px ${pal.fontSans}`;
    ctx.fillStyle = active ? VC.pickReadableInk(col, "#11161c", "#ffffff") : col;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(num), x, y + 0.4);
    ctx.restore();
  }

  function drawPortPin(ctx, x, y, col, pal, breached) {
    const px = Math.round(x - 2.5) + 0.5, py = Math.round(y - 2.5) + 0.5;
    ctx.save();
    ctx.fillStyle = breached ? col : pal.surfaceRaised; ctx.strokeStyle = col; ctx.lineWidth = 1.2;
    ctx.fillRect(px, py, 5, 5); ctx.strokeRect(px, py, 5, 5);
    ctx.restore();
  }

  function quadControl(x0, y0, x1, y1, curvature, maxOffset) {
    const dx = x1 - x0, dy = y1 - y0, dist = Math.hypot(dx, dy) || 1;
    const raw = dist * curvature, off = Math.sign(raw) * Math.min(Math.abs(raw), maxOffset);
    const cpx = (x0 + x1) * 0.5 + (-dy / dist) * off, cpy = (y0 + y1) * 0.5 + (dx / dist) * off;
    return { cpx, cpy, midX: 0.25 * x0 + 0.5 * cpx + 0.25 * x1, midY: 0.25 * y0 + 0.5 * cpy + 0.25 * y1 };
  }

  function distPointToSeg(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay, p = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1);
    return Math.hypot(px - (ax + p * vx), py - (ay + p * vy));
  }

  function distPointToQuad(px, py, x0, y0, cpx, cpy, x1, y1) {
    let minD = Infinity, ax = x0, ay = y0;
    for (let i = 1; i <= 16; i++) {
      const t = i / 16, mt = 1 - t;
      const bx = mt * mt * x0 + 2 * mt * t * cpx + t * t * x1, by = mt * mt * y0 + 2 * mt * t * cpy + t * t * y1;
      minD = Math.min(minD, distPointToSeg(px, py, ax, ay, bx, by));
      ax = bx; ay = by;
    }
    return minD;
  }

  function shortAnnLabel(ann, members) {
    const raw = String((ann && ann.title) || "").trim();
    if (!raw) return members && members.length === 1 ? members[0].f.name : "Review note";
    const ci = raw.indexOf(":");
    if (ci > 3 && ci <= 30) {
      const pref = raw.slice(0, ci).trim();
      if (/^(unwired|high-centrality|private cross-package)/i.test(pref) && members && members.length === 1) {
        const nm = String(members[0].f.name || "").replace(/\.(py|js|ts|rs)$/, "");
        const tag = /^high-centrality/i.test(pref) ? "Hub" : pref.split(/\s+/)[0];
        return `${tag}: ${nm}`.slice(0, 22);
      }
      const pw = pref.split(/\s+/).slice(0, 3).join(" ");
      if (pw.length <= 22) return pw;
    }
    const cleaned = raw.replace(/\([^)]*\)/g, "").replace(/^\d+(?:\.\d+)?(?:k|%|:\d+)?\s+(?:LOC\s+of\s+)?/i, "").trim();
    const words = cleaned.split(/\s+/).filter((w) => w && !/^\d+$/.test(w)), out = [];
    for (let i = 0; i < words.length && out.length < 3; i++) {
      if (out.concat(words[i]).join(" ").length > 24 && out.length >= 1) break;
      out.push(words[i]);
    }
    while (out.length > 1 && /^(in|of|on|to|for|with|from|into|ahead|inside|over|under|by|&|run|lags)$/i.test(out[out.length - 1])) out.pop();
    const res = out.length === 1 ? out[0].slice(0, 24) : out.join(" ");
    return res ? res[0].toUpperCase() + res.slice(1) : "Review note";
  }

  // ── Geometry for Terrain Smooth Convex Hulls & Capsules ──────────────────

  function convexHull(pts) {
    const uniq = [], sorted = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y);
    for (const p of sorted) if (!uniq.length || Math.hypot(p.x - uniq[uniq.length - 1].x, p.y - uniq[uniq.length - 1].y) > 0.5) uniq.push({ x: p.x, y: p.y });
    if (uniq.length <= 2) return uniq;
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x), lo = [], hi = [];
    for (const p of uniq) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = uniq.length - 1; i >= 0; i--) { const p = uniq[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
    lo.pop(); hi.pop();
    return lo.concat(hi);
  }

  function expandHull(hull, pad) {
    const n = hull.length;
    if (n < 3) return hull.slice();
    let area2 = 0;
    for (let i = 0; i < n; i++) area2 += hull[i].x * hull[(i + 1) % n].y - hull[(i + 1) % n].x * hull[i].y;
    const pts = area2 < 0 ? hull.slice().reverse() : hull;
    const norms = pts.map((a, i) => { const b = pts[(i + 1) % n], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1; return { x: dy / l, y: -dx / l }; });
    return pts.map((p, i) => {
      const n0 = norms[(i + n - 1) % n], n1 = norms[i];
      let bx = n0.x + n1.x, by = n0.y + n1.y;
      const bl = Math.hypot(bx, by);
      if (bl < 1e-4) { bx = n1.x; by = n1.y; } else { bx /= bl; by /= bl; }
      const d = Math.min(pad * 1.65, pad / Math.max(0.55, bx * n1.x + by * n1.y));
      return { x: p.x + bx * d, y: p.y + by * d };
    });
  }

  function polyArea(pts) {
    let a = 0;
    for (let i = 0; i < pts.length; i++) a += pts[i].x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * pts[i].y;
    return Math.abs(a) * 0.5;
  }

  function pointInPoly(px, py, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-9) + xi) inside = !inside;
    }
    return inside;
  }

  function traceSmoothPoly(ctx, poly) {
    const n = poly.length, mid = (a, b) => ({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 });
    if (n < 3) return;
    const st = mid(poly[n - 1], poly[0]);
    ctx.beginPath(); ctx.moveTo(st.x, st.y);
    for (let i = 0; i < n; i++) { const m = mid(poly[i], poly[(i + 1) % n]); ctx.quadraticCurveTo(poly[i].x, poly[i].y, m.x, m.y); }
    ctx.closePath();
  }

  function traceCapsule(ctx, a, b, r) {
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.beginPath();
    ctx.arc(a.x, a.y, r, ang + Math.PI * 0.5, ang + Math.PI * 1.5);
    ctx.arc(b.x, b.y, r, ang - Math.PI * 0.5, ang + Math.PI * 0.5);
    ctx.closePath();
  }

  // ── Plate 1: Band 2 — Proportional System-Boundary & Interface-Port Blueprint

  function archTier(pkg) {
    if (pkg.isExternal || pkg.ecosystem === "external") return { row: 1, rank: 40 };
    const id = String(pkg.id || "").toLowerCase(), eco = String(pkg.ecosystem || "").toLowerCase();
    if (eco === "tooling" || id === "devtools") return { row: 1, rank: 10 };
    if (eco === "sandbox" || id === "explorations") return { row: 1, rank: 20 };
    if (eco === "docs" || id === "docs") return { row: 1, rank: 30 };
    if (eco === "plugin" || id.includes("plugin") || id.includes("metabrowser")) return { row: 0, rank: 20 };
    return id === "python" || eco === "python" ? { row: 0, rank: 1 } : id === "typescript" || eco === "typescript" || eco === "node" ? { row: 0, rank: 2 } : { row: 0, rank: 5 };
  }

  function distributeWidths(items, availW, minFloor) {
    const n = items.length;
    if (!n) return [];
    const minW = Math.min(minFloor, Math.floor(availW / n));
    const weights = items.map(({ pkg }) => Math.pow(Math.max(120, (Number(pkg.sourceLoc) || 0) + (Number(pkg.testLoc) || 0) + (pkg.isExternal ? 900 : 0)), 0.36));
    const widths = new Array(n).fill(0), pinned = new Array(n).fill(false);
    let remW = n === 1 ? Math.min(availW, Math.max(240, Math.round(availW * 0.56))) : availW;
    for (let it = 0; it < n; it++) {
      let sumW = 0, anyPinned = false;
      for (let i = 0; i < n; i++) if (!pinned[i]) sumW += weights[i];
      if (sumW <= 0) break;
      for (let i = 0; i < n; i++) if (!pinned[i]) {
        const w = (remW * weights[i]) / sumW;
        if (w < minW) { widths[i] = minW; pinned[i] = true; remW = Math.max(0, remW - minW); anyPinned = true; } else widths[i] = w;
      }
      if (!anyPinned) break;
    }
    return widths.map((w) => Math.max(48, Math.round(w)));
  }

  function makeArchBlueprintPlate(VC) {
    const cardAccent = (pkg, pal) => (pkg.isExternal ? SEAM_COLORS[pal.isDark ? "dark" : "light"].external : MATURITY_COLORS[pal.isDark ? "dark" : "light"][pkg.maturity] || pal.accent);
    const shortSeamLabel = (sm) => {
      const cls = sm.classification || "declared-seam";
      if (cls === "private-piercing") return sm.label && sm.label.length <= 22 ? sm.label : "private._* breach";
      return cls === "clean-piercing" ? "asset bridge" : cls === "external" ? sm.label || "external" : sm.label || cls;
    };

    function drawCard(ctx, c, pal, outCol, outW) {
      const pkg = c.pkg, acc = cardAccent(pkg, pal), m = pal.isDark ? "dark" : "light";
      VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, {
        fillStyle: pkg.isExternal ? VC.hexWithAlpha(acc, pal.isDark ? 0.12 : 0.06) : pal.surfaceRaised,
        strokeStyle: outCol || (pkg.isExternal ? VC.hexWithAlpha(acc, 0.75) : pal.borderStrong),
        lineWidth: outW || 1, dash: pkg.isExternal && !outCol ? [4, 3] : undefined,
      });
      VC.drawCrispRect(ctx, c.x, c.y, c.w, 2.5, { fillStyle: acc, lineWidth: 0 });
      const mat = !pkg.isExternal && pkg.maturity && c.w >= 145 ? String(pkg.maturity) : "", matRes = mat ? Math.min(82, mat.length * 5.6 + 10) : 0;
      drawTxt(VC, ctx, pkg.name || pkg.id, c.x + 8, c.y + 8, c.w - 16 - matRes, `700 12.5px ${pal.fontSans}`, pal.text);
      if (mat) drawTxt(VC, ctx, mat, c.x + c.w - 8, c.y + 9.5, matRes, `600 9px ${pal.fontSans}`, VC.hexWithAlpha(acc, 0.9), "right", "top");
      drawTxt(VC, ctx, pkg.isExternal ? "external engine" : `${pkg.dir || "."}/`, c.x + 8, c.y + 24, c.w - 16, `500 10px ${pal.fontMono}`, pal.textMuted);
      if (!pkg.isExternal && c.h >= 64) drawTxt(VC, ctx, `${pkg.sourceFiles || 0} src · ${fmtLoc(pkg.sourceLoc)} LOC` + (pkg.testFiles ? ` · ${pkg.testFiles} test` : ""), c.x + 8, c.y + 39, c.w - 16, `600 10px ${pal.fontSans}`, pal.textMeta);
      if (c.strata) {
        const st = c.strata, er = st.exportedRect, ur = st.unexportedRect;
        const eCol = POSTURE_COLORS[m]["essential-core"], uCol = POSTURE_COLORS[m]["possible-accidental"];
        VC.drawCrispRect(ctx, er.x, er.y, er.w, er.h, { fillStyle: VC.hexWithAlpha(eCol, pal.isDark ? 0.13 : 0.07), strokeStyle: VC.hexWithAlpha(eCol, 0.58), lineWidth: 1 });
        VC.drawCrispRect(ctx, ur.x, ur.y, ur.w, ur.h, { fillStyle: VC.hexWithAlpha(uCol, pal.isDark ? 0.13 : 0.07), strokeStyle: VC.hexWithAlpha(uCol, 0.65), lineWidth: 1, dash: [3, 2] });
        drawTxt(VC, ctx, `Exported Kit (${st.exportedRuntime})`, er.x + 5, er.y + 4, er.w - 10, `700 9.5px ${pal.fontSans}`, eCol);
        drawTxt(VC, ctx, `Unexported Globals (${st.unexportedCount})`, ur.x + 5, ur.y + 4, ur.w - 10, `700 9.5px ${pal.fontSans}`, uCol);
        if (er.h >= 34) {
          if (st.wrapperCount > 0) {
            const ticks = Math.min(st.wrapperCount, Math.max(4, Math.floor((er.w - 12) / 4))), step = (er.w - 10) / Math.max(1, ticks);
            ctx.save(); ctx.fillStyle = VC.hexWithAlpha(uCol, pal.isDark ? 0.65 : 0.55);
            for (let i = 0; i < ticks; i++) ctx.fillRect(Math.round(er.x + 5 + i * step), er.y + er.h - 10, 1.8, 6);
            ctx.restore();
            if (er.h >= 44) drawTxt(VC, ctx, `${st.wrapperCount} wrapper shims`, er.x + 5, er.y + 16, er.w - 10, `500 8.5px ${pal.fontSans}`, pal.textMuted);
          } else drawTxt(VC, ctx, `${fmtLoc(st.exportedLoc)} LOC`, er.x + 5, er.y + 17, er.w - 10, `500 9px ${pal.fontSans}`, pal.textMuted);
          drawTxt(VC, ctx, `${fmtLoc(st.unexportedLoc)} LOC app`, ur.x + 5, ur.y + 16, ur.w - 10, `500 9px ${pal.fontSans}`, pal.textMuted);
          VC.drawCrispRect(ctx, ur.x + 5, ur.y + ur.h - 8, Math.max(8, Math.round((ur.w - 10) * clamp(st.unexportedLoc / Math.max(1, st.exportedLoc + st.unexportedLoc), 0.14, 1))), 3, { fillStyle: VC.hexWithAlpha(uCol, 0.55), lineWidth: 0 });
        }
      }
      if (c.privateChamber) {
        const pc = c.privateChamber, pCol = SEAM_COLORS[m]["private-piercing"];
        VC.drawCrispRect(ctx, pc.x, pc.y, pc.w, pc.h, { fillStyle: VC.hexWithAlpha(pCol, pal.isDark ? 0.14 : 0.08), strokeStyle: VC.hexWithAlpha(pCol, 0.62), lineWidth: 1, dash: [3, 2] });
        drawTxt(VC, ctx, pc.w >= 76 ? "private · _*" : "private", pc.x + 5, pc.y + pc.h * 0.5, pc.w - 10, `600 8.5px ${pal.fontMono}`, pCol, "left", "middle");
      }
    }

    function drawSeam(ctx, s, pal, opt) {
      const o = opt || {}, m = pal.isDark ? "dark" : "light", cls = s.seam.classification || "declared-seam";
      const col = SEAM_COLORS[m][cls] || SEAM_COLORS[m]["declared-seam"], isPriv = cls === "private-piercing", isClean = cls === "clean-piercing";
      const dash = isClean ? [5, 3] : isPriv || cls === "fuzzy-piercing" ? [4, 3] : undefined;
      const alpha = o.alpha != null ? o.alpha : isPriv ? 0.92 : isClean ? 0.8 : 0.56, lw = o.lineWidth || (isPriv ? 1.8 : isClean ? 1.5 : 1.2);
      drawPortPin(ctx, s.x0, s.y0, col, pal, false);
      if (isPriv && s.breachX != null && s.breachY != null) {
        VC.drawGracefulArc(ctx, s.x0, s.y0, s.x1, s.y1, { curvature: s.curvature, maxOffset: s.maxOffset, color: col, alpha, lineWidth: lw, dash, arrow: false });
        drawPortPin(ctx, s.x1, s.y1, col, pal, true);
        VC.drawGracefulArc(ctx, s.x1, s.y1, s.breachX, s.breachY, { curvature: 0, maxOffset: 0, color: col, alpha: Math.min(1, alpha + 0.08), lineWidth: lw + 0.2, dash: [3, 2], arrow: { size: o.arrowSize || 6.5, fill: true } });
      } else {
        VC.drawGracefulArc(ctx, s.x0, s.y0, s.x1, s.y1, { curvature: s.curvature, maxOffset: s.maxOffset, color: col, alpha, lineWidth: lw, dash, arrow: { size: o.arrowSize || 6.5, fill: true } });
        drawPortPin(ctx, s.x1, s.y1, col, pal, false);
      }
      if (o.forceLabel || s.showPill) {
        const lbl = o.forceLabel ? s.seam.label || cls : shortSeamLabel(s.seam);
        ctx.save(); ctx.font = `600 9.5px ${pal.fontSans}`;
        const pw = Math.min(176, Math.max(48, Math.ceil(ctx.measureText(lbl).width) + 12));
        VC.drawPill(ctx, clamp(s.pillX - pw * 0.5, 6, Math.max(6, s.canvasW - pw - 6)), (o.labelY != null ? o.labelY : s.pillY) - 8, pw, 16, {
          radius: 3, fillStyle: pal.surfaceRaised, strokeStyle: col, lineWidth: isPriv ? 1.25 : 1, label: lbl, font: `600 9.5px ${pal.fontSans}`, textColor: col, alpha: 0.96, padX: 5,
        });
        ctx.restore();
      }
    }

    return {
      id: "arch_blueprint", title: "Proportional System-Boundary & Interface-Port Blueprint",
      category: "architecture", maturity: "core", badge: "Band 2", surface: "dossier", order: 1,
      layoutKey(d, s, dims) {
        const st = s || {};
        return `arch2|${objId(d)}|${((d && d.packages) || []).length}|${((d && d.seams) || []).length}|${((d && d.annotations) || []).length}|${st.selectedPackageId || ""}|${st.hoveredPackageId || ""}|${st.hoveredAnnotationId || ""}|${st.showReviewLens === false ? 0 : 1}|${dims.w}x${dims.h}`;
      },
      computeLayout(dossier, state, dims) {
        const d = dossier || {}, s = state || {}, rawSeams = Array.isArray(d.seams) ? d.seams : [], rawAnns = Array.isArray(d.annotations) ? d.annotations : [];
        const filesByPath = new Map((d.files || []).map((f) => [f.path, f]));
        const rawNodes = (d.packages || []).map((p) => Object.assign({}, p, { isExternal: false })), known = new Set(rawNodes.map((p) => p.id)), extIds = [], extMap = new Map();
        const mkExt = (id, name, summary) => ({ id, name, dir: "external", ecosystem: "external", isExternal: true, sourceFiles: 0, sourceLoc: 0, testFiles: 0, testLoc: 0, exportedFiles: [], unexportedFiles: [], maturity: "production", summary });
        for (const sm of rawSeams) for (const eid of [sm.from, sm.to]) if (eid && !known.has(eid)) {
          known.add(eid); extIds.push(eid);
          const clean = String(eid).replace(/^ext:/, "");
          extMap.set(eid, mkExt(eid, sm.to === eid && sm.label ? sm.label : clean, sm.detail || `External ${clean}`));
        }
        const extAlias = new Map();
        if (extIds.length > 4) {
          for (const eid of extIds.slice(0, 3)) rawNodes.push(extMap.get(eid));
          const rest = extIds.slice(3);
          for (const eid of rest) extAlias.set(eid, "ext:__more__");
          rawNodes.push(mkExt("ext:__more__", `+${rest.length} external deps`, rest.map((e) => e.replace(/^ext:/, "")).join(", ")));
        } else for (const eid of extIds) rawNodes.push(extMap.get(eid));

        const top = [], bot = [], cmp = (a, b) => a.rank - b.rank || String(a.pkg.id).localeCompare(String(b.pkg.id));
        for (const n of rawNodes) { const t = archTier(n); (t.row === 0 ? top : bot).push({ pkg: n, rank: t.rank }); }
        top.sort(cmp); bot.sort(cmp);
        if (!top.length && bot.length) top.push(...bot.splice(0, Math.ceil(bot.length / 2)));
        while (top.length > Math.max(4, Math.ceil(rawNodes.length * 0.6))) bot.unshift(top.pop());

        const privTargets = new Set(rawSeams.filter((sm) => sm.classification === "private-piercing").map((sm) => extAlias.get(sm.to) || sm.to));
        const padX = 24, topPad = 52, botPad = 24, rowGap = bot.length ? 82 : 0, rows = bot.length ? [top, bot] : top.length ? [top] : [];
        const availH = Math.max(110, dims.h - topPad - botPad - rowGap);
        const rowH = rows.length === 2 ? [Math.round(availH * 0.58), Math.round(availH * 0.42)] : [Math.min(220, availH)];
        const cards = [], cardById = new Map();

        rows.forEach((items, rIdx) => {
          const n = Math.max(1, items.length), colGap = n > 6 ? 10 : 18;
          const widths = distributeWidths(items, Math.max(n * 50, dims.w - padX * 2 - colGap * (n - 1)), n > 5 ? 92 : 116);
          let cx = Math.max(padX, Math.round((dims.w - (widths.reduce((a, b) => a + b, 0) + colGap * (n - 1))) * 0.5));
          const y = rIdx === 0 ? topPad : topPad + rowH[0] + rowGap, h = rowH[rIdx];
          items.forEach(({ pkg }, cIdx) => {
            const w = widths[cIdx], exp = pkg.exportedFiles || [], unexp = pkg.unexportedFiles || [];
            let strata = null, privateChamber = null;
            if (exp.length > 0 && unexp.length > 0 && h >= 92 && w >= 150) {
              const sumLoc = (arr) => arr.reduce((a, p) => a + ((filesByPath.get(p) || {}).loc || 0), 0);
              const expLoc = sumLoc(exp), unexpLoc = sumLoc(unexp), sy = y + Math.max(56, Math.round(h * 0.44)), sh = Math.max(30, y + h - sy - 8), innerW = w - 16;
              const expW = Math.round((innerW - 6) * clamp((expLoc + 400) / Math.max(1, expLoc + unexpLoc + 800), 0.36, 0.62));
              const wrapperCount = Number(pkg.wrapperFiles) || exp.filter((p) => (filesByPath.get(p) || {}).isWrapper).length;
              const exportedRuntime = exp.filter((p) => !(filesByPath.get(p) || {}).isWrapper && p.endsWith(".js")).length || Math.max(1, exp.length - wrapperCount);
              strata = { exportedRect: { x: Math.round(cx + 8), y: sy, w: expW, h: sh }, unexportedRect: { x: Math.round(cx + 8 + expW + 6), y: sy, w: innerW - 6 - expW, h: sh }, exportedRuntime, wrapperCount, unexportedCount: unexp.length, exportedLoc: expLoc, unexportedLoc: unexpLoc };
            } else if (privTargets.has(pkg.id) && h >= 78 && w >= 104) {
              const cw = clamp(Math.round(w * 0.56), 66, Math.max(66, w - 16)), ch = clamp(Math.round(h * 0.22), 20, 26);
              privateChamber = { x: cx + w - cw - 8, y: y + h - ch - 7, w: cw, h: ch };
            }
            const card = { pkg, row: rIdx, col: cIdx, x: cx, y, w, h, strata, privateChamber };
            cards.push(card); cardById.set(pkg.id, card); cx += w + colGap;
          });
        });

        const normSeams = [], seenGrouped = new Set(), buckets = new Map();
        for (const sm of rawSeams) {
          const from = extAlias.get(sm.from) || sm.from, to = extAlias.get(sm.to) || sm.to;
          if (!cardById.has(from) || !cardById.has(to)) continue;
          const isMore = from === "ext:__more__" || to === "ext:__more__";
          if (isMore && seenGrouped.has(`${from}->${to}`)) continue;
          if (isMore) seenGrouped.add(`${from}->${to}`);
          const nsm = isMore ? Object.assign({}, sm, { from, to, label: cardById.get("ext:__more__").pkg.name }) : sm;
          normSeams.push(nsm);
          const k = from < to ? `${from}||${to}` : `${to}||${from}`;
          if (!buckets.has(k)) buckets.set(k, []);
          buckets.get(k).push(nsm);
        }

        const seams = [], placedPills = [], labeledPairs = new Set();
        for (const sm of normSeams) {
          const src = cardById.get(sm.from), tgt = cardById.get(sm.to), k = sm.from < sm.to ? `${sm.from}||${sm.to}` : `${sm.to}||${sm.from}`;
          const grp = buckets.get(k), slot = grp.indexOf(sm), shift = (slot - (grp.length - 1) * 0.5) * 16;
          const isPriv = sm.classification === "private-piercing", isClean = sm.classification === "clean-piercing";
          let x0, y0, x1, y1, curvature, breachX = null, breachY = null;
          if (src.row === tgt.row) {
            const goR = tgt.x >= src.x, useBot = isPriv ? true : isClean ? false : slot % 2 === 1;
            x0 = clamp(src.x + src.w * (goR ? 0.68 : 0.32) + shift * 0.45, src.x + 14, src.x + src.w - 14);
            x1 = tgt.privateChamber && isPriv ? tgt.privateChamber.x + tgt.privateChamber.w * 0.62 : clamp(tgt.x + tgt.w * (goR ? 0.32 : 0.68) + shift * 0.45, tgt.x + 14, tgt.x + tgt.w - 14);
            y0 = useBot ? src.y + src.h : src.y; y1 = useBot ? tgt.y + tgt.h : tgt.y;
            curvature = (useBot ? 1 : -1) * (goR ? 1 : -1) * (0.16 + Math.min(0.14, Math.abs(tgt.col - src.col) * 0.045) + Math.floor(slot / 2) * 0.07);
            if (isPriv && tgt.privateChamber) { breachX = x1; breachY = tgt.privateChamber.y + tgt.privateChamber.h * 0.58; }
          } else {
            const down = tgt.row > src.row;
            x0 = clamp(src.x + src.w * 0.5 + shift, src.x + 14, src.x + src.w - 14);
            x1 = tgt.privateChamber && isPriv ? tgt.privateChamber.x + tgt.privateChamber.w * 0.5 : clamp(tgt.x + tgt.w * 0.5 + shift, tgt.x + 14, tgt.x + tgt.w - 14);
            y0 = down ? src.y + src.h : src.y; y1 = down ? tgt.y : tgt.y + tgt.h;
            curvature = (slot % 2 === 0 ? 1 : -1) * (0.11 + slot * 0.05);
            if (isPriv && tgt.privateChamber) { breachX = x1; breachY = tgt.privateChamber.y + tgt.privateChamber.h * 0.5; }
          }
          const maxOffset = src.row === tgt.row ? 36 : 42, q = quadControl(x0, y0, x1, y1, curvature, maxOffset);
          const isKey = (isPriv || isClean || sm.classification === "external") && !labeledPairs.has(`${k}:${sm.classification}`);
          if (isKey) labeledPairs.add(`${k}:${sm.classification}`);
          const estW = Math.min(148, Math.max(56, shortSeamLabel(sm).length * 6.0 + 14));
          let pillX = clamp(q.midX, estW * 0.5 + 8, Math.max(estW * 0.5 + 8, dims.w - estW * 0.5 - 8)), pillY = clamp(q.midY, 14, Math.max(14, dims.h - 14));
          if (isKey) {
            for (let t = 0; t < 5; t++) {
              const cand = { x: pillX - estW * 0.5, y: pillY - 8, w: estW, h: 16 };
              if (!cards.some((c) => rectsOverlap(cand, c, 2)) && !placedPills.some((p) => rectsOverlap(cand, p, 3))) break;
              pillY = clamp(pillY + (t % 2 === 0 ? 18 : -18) * (Math.floor(t / 2) + 1), 14, Math.max(14, dims.h - 14));
            }
            placedPills.push({ x: pillX - estW * 0.5, y: pillY - 8, w: estW, h: 16 });
          }
          seams.push({ seam: sm, src, tgt, x0, y0, x1, y1, breachX, breachY, curvature, maxOffset, ...q, pillX, pillY, pillW: estW, showPill: isKey, canvasW: dims.w });
        }

        // Uneven Spatial Review Lens: quiet circled numeral badges ONLY on 3–5 targeted places
        const showReviewLens = s.showReviewLens !== false, pins = [], pinnedCards = new Set(), pinnedSeams = new Set();
        const addPin = (ann, annIndex, kind, targetObj, x, y) => {
          let px = clamp(x, 14, Math.max(14, dims.w - 14)), py = clamp(y, 14, Math.max(14, dims.h - 14));
          for (const prev of pins) if (Math.hypot(px - prev.x, py - prev.y) < 22) px = clamp(px + 22, 14, Math.max(14, dims.w - 14));
          pins.push({ annotation: ann, annIndex, kind, seam: kind === "seam" ? targetObj : null, card: kind === "package" ? targetObj : null, file: (ann.targets || []).map((tp) => filesByPath.get(tp)).find(Boolean) || null, x: px, y: py });
        };
        for (const mode of ["seam", "package", "cluster"]) {
          for (let i = 0; i < rawAnns.length && pins.length < 5; i++) {
            const ann = rawAnns[i];
            if (!ann || ann.scope !== mode) continue;
            if (mode === "seam") {
              const pkgs = new Set(ann.packages || []), tgts = new Set(ann.targets || []);
              let best = null, bestSc = 2;
              for (const se of seams) if (!pinnedSeams.has(se.seam.id)) {
                let sc = (ann.posture === "boundary-friction" && se.seam.classification === "private-piercing" ? 6 : 0) + (ann.posture === "clean-piercing" && se.seam.classification === "clean-piercing" ? 6 : 0) + (pkgs.has(se.seam.from) ? 2 : 0) + (pkgs.has(se.seam.to) ? 2 : 0);
                for (const sf of se.seam.files || []) if (tgts.has(sf)) sc += 3;
                if (sc > bestSc) { bestSc = sc; best = se; }
              }
              if (best) { pinnedSeams.add(best.seam.id); addPin(ann, i + 1, "seam", best, best.showPill ? best.pillX - best.pillW * 0.5 - 12 : best.midX, best.showPill ? best.pillY : best.midY); }
            } else if (mode === "package" || ((ann.posture === "boundary-friction" || ann.posture === "verification-gap") && (ann.packages || []).length === 1)) {
              const card = (ann.packages || []).map((pid) => cardById.get(pid)).find((c) => c && !pinnedCards.has(c.pkg.id));
              if (card) {
                pinnedCards.add(card.pkg.id);
                const ur = mode === "cluster" && card.strata && card.strata.unexportedRect;
                addPin(ann, i + 1, "package", card, ur ? ur.x + ur.w - 2 : card.x + card.w - 3, ur ? ur.y - 1 : card.y - 1);
              }
            }
          }
        }
        return {
          w: dims.w, h: dims.h, cards, cardById, seams, pins, showReviewLens,
          annById: new Map(rawAnns.map((a, idx) => [a.id, { ann: a, annIndex: idx + 1 }])),
          selectedPackageId: s.selectedPackageId || null, hoveredPackageId: s.hoveredPackageId || null, hoveredAnnotationId: s.hoveredAnnotationId || null,
        };
      },
      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal);
        VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, lineWidth: 0 });
        if (!layout.cards.length) { drawTxt(VC, ctx, "No packages discovered for architecture blueprint.", layout.w * 0.5, layout.h * 0.5, Math.max(40, layout.w - 40), `500 12px ${pal.fontSans}`, pal.textMuted, "center", "middle"); return; }
        for (const c of layout.cards) drawCard(ctx, c, pal, null, 1);
        for (const s of layout.seams) drawSeam(ctx, s, pal, null);
        if (layout.showReviewLens) for (const pin of layout.pins) drawNumBadge(VC, ctx, pin.x, pin.y, pin.annIndex, postureHex(pin.annotation.posture, pal.isDark), pal, false);
      },
      paintOverlay(ctx, layout, hover, rawPal) {
        const pal = normPal(rawPal);
        const effAnnId = hover && hover.type === "annotation" && hover.annotation ? hover.annotation.id : !hover ? layout.hoveredAnnotationId : null;
        const effPkgId = hover && hover.type === "package" && hover.pkg ? hover.pkg.id : !hover && !effAnnId ? layout.hoveredPackageId : null;
        if (effAnnId) {
          const pin = layout.pins.find((p) => p.annotation.id === effAnnId), ann = pin ? pin.annotation : (layout.annById.get(effAnnId) || {}).ann;
          if (ann) {
            const pCol = postureHex(ann.posture, pal.isDark);
            VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, alpha: 0.46, lineWidth: 0 });
            if (pin && pin.seam) {
              drawCard(ctx, pin.seam.src, pal, pCol, 1.8); drawCard(ctx, pin.seam.tgt, pal, pCol, 1.8);
              drawSeam(ctx, pin.seam, pal, { alpha: 1, lineWidth: 2.5, arrowSize: 8, forceLabel: true });
            } else for (const pid of ann.packages || []) { const c = layout.cardById.get(pid); if (c) drawCard(ctx, c, pal, pCol, 2); }
            if (pin) drawNumBadge(VC, ctx, pin.x, pin.y, pin.annIndex, pCol, pal, true);
          }
        } else if (effPkgId && layout.cardById.has(effPkgId)) {
          const card = layout.cardById.get(effPkgId), peers = new Set(), used = [];
          VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, alpha: 0.44, lineWidth: 0 });
          for (const s of layout.seams) if (s.seam.from === effPkgId || s.seam.to === effPkgId) { peers.add(s.seam.from); peers.add(s.seam.to); }
          for (const pid of peers) if (pid !== effPkgId) { const pc = layout.cardById.get(pid); if (pc) drawCard(ctx, pc, pal, cardAccent(pc.pkg, pal), 1.5); }
          const hCol = VC.hoverColor(cardAccent(card.pkg, pal), pal.isDark);
          drawCard(ctx, card, pal, hCol, 2);
          VC.drawCrispRect(ctx, card.x, card.y, card.w, card.h, { fillStyle: VC.hexWithAlpha(hCol, pal.isDark ? 0.14 : 0.08), lineWidth: 0 });
          for (const s of layout.seams) if (s.seam.from === effPkgId || s.seam.to === effPkgId) {
            let ly = s.pillY;
            for (const pt of used) if (Math.abs(pt.x - s.pillX) < 135 && Math.abs(pt.y - ly) < 19) ly = clamp(ly + 19, 14, layout.h - 14);
            used.push({ x: s.pillX, y: ly });
            drawSeam(ctx, s, pal, { alpha: 0.98, lineWidth: 2.2, arrowSize: 7.5, forceLabel: true, labelY: ly });
          }
        } else if (hover && hover.type === "seam" && hover.seam) {
          const hit = layout.seams.find((s) => s.seam.id === hover.seam.id);
          if (hit) {
            VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, alpha: 0.44, lineWidth: 0 });
            drawCard(ctx, hit.src, pal, VC.hoverColor(cardAccent(hit.src.pkg, pal), pal.isDark), 2);
            drawCard(ctx, hit.tgt, pal, VC.hoverColor(cardAccent(hit.tgt.pkg, pal), pal.isDark), 2);
            drawSeam(ctx, hit, pal, { alpha: 1, lineWidth: 2.6, arrowSize: 8.5, forceLabel: true });
          }
        }
        if (layout.selectedPackageId && layout.cardById.has(layout.selectedPackageId)) {
          const sc = layout.cardById.get(layout.selectedPackageId);
          VC.drawCrispRect(ctx, sc.x - 2, sc.y - 2, sc.w + 4, sc.h + 4, { strokeStyle: VC.hoverColor(cardAccent(sc.pkg, pal), pal.isDark), lineWidth: 2 });
        }
      },
      hitTest(layout, x, y) {
        if (!layout || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        if (layout.showReviewLens) {
          for (let i = layout.pins.length - 1; i >= 0; i--) {
            const p = layout.pins[i];
            if (Math.hypot(x - p.x, y - p.y) <= 13) return { type: "annotation", annotation: p.annotation, annIndex: p.annIndex, x: p.x, y: p.y, file: p.file };
          }
        }
        for (const s of layout.seams) if (s.showPill && Math.abs(x - s.pillX) <= s.pillW * 0.5 + 3 && Math.abs(y - s.pillY) <= 10) return { type: "seam", seam: s.seam, x: s.pillX, y: s.pillY };
        let bestS = null, bestD = 9.5;
        for (const s of layout.seams) {
          let d = distPointToQuad(x, y, s.x0, s.y0, s.cpx, s.cpy, s.x1, s.y1);
          if (s.breachX != null && s.breachY != null) d = Math.min(d, distPointToSeg(x, y, s.x1, s.y1, s.breachX, s.breachY));
          if (d < bestD) { bestD = d; bestS = s; }
        }
        if (bestS) return { type: "seam", seam: bestS.seam, x: bestS.midX, y: bestS.midY };
        for (let i = layout.cards.length - 1; i >= 0; i--) {
          const c = layout.cards[i];
          if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) return { type: "package", pkg: c.pkg, rect: c };
        }
        return null;
      },
    };
  }

  // ── Plate 2: Band 3 — Complexity Contour Terrain & Spatial Review Lens ───

  function makeComplexityTerrainPlate(VC) {
    const GX = 44, GY = 28, LEVELS = [0.12, 0.28, 0.48, 0.68, 0.85];
    const glyphShape = (f, pkgById) => {
      if (f.isWrapper) return "diamond";
      if (f.role === "doc" || f.category === "doc") return "page";
      const pkg = f.packageId ? pkgById.get(f.packageId) : null;
      return pkg && pkg.ecosystem === "plugin" ? "triangle" : !f.exported && f.role === "authored-source" ? "square" : "circle";
    };

    function drawGlyph(ctx, pt, col, pal, opts) {
      const o = opts || {}, r = o.radius || pt.r, x = pt.x, y = pt.y, shape = pt.shape;
      ctx.save();
      if (o.alpha != null) ctx.globalAlpha = o.alpha;
      if (shape === "diamond") {
        ctx.beginPath(); ctx.moveTo(x, y - r * 1.18); ctx.lineTo(x + r * 0.84, y); ctx.lineTo(x, y + r * 1.18); ctx.lineTo(x - r * 0.84, y); ctx.closePath();
        ctx.fillStyle = VC.hexWithAlpha(col, o.highlight ? 0.45 : pal.isDark ? 0.26 : 0.2); ctx.strokeStyle = col; ctx.lineWidth = o.highlight ? 1.8 : 1.3;
        ctx.fill(); ctx.stroke();
      } else if (shape === "page") {
        const w = r * 1.55, h = r * 1.88, f = Math.max(2.2, r * 0.55), x0 = x - w * 0.5, y0 = y - h * 0.5;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + w - f, y0); ctx.lineTo(x0 + w, y0 + f); ctx.lineTo(x0 + w, y0 + h); ctx.lineTo(x0, y0 + h); ctx.closePath();
        ctx.fillStyle = VC.hexWithAlpha(col, o.highlight ? 0.4 : pal.isDark ? 0.22 : 0.16); ctx.strokeStyle = col; ctx.lineWidth = o.highlight ? 1.7 : 1.2;
        ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x0 + w - f, y0); ctx.lineTo(x0 + w - f, y0 + f); ctx.lineTo(x0 + w, y0 + f); ctx.stroke();
      } else if (shape === "triangle") {
        ctx.beginPath(); ctx.moveTo(x, y - r * 1.15); ctx.lineTo(x + r * 1.05, y + r * 0.86); ctx.lineTo(x - r * 1.05, y + r * 0.86); ctx.closePath();
        ctx.fillStyle = VC.hexWithAlpha(col, o.highlight ? 0.96 : 0.82); ctx.strokeStyle = o.highlight ? pal.text : pal.surface; ctx.lineWidth = o.highlight ? 1.4 : 0.85;
        ctx.fill(); ctx.stroke();
      } else if (shape === "square") {
        const s = r * 1.62;
        ctx.fillStyle = VC.hexWithAlpha(col, o.highlight ? 0.42 : pal.isDark ? 0.24 : 0.18); ctx.strokeStyle = col; ctx.lineWidth = o.highlight ? 1.85 : 1.35;
        ctx.fillRect(x - s * 0.5, y - s * 0.5, s, s); ctx.strokeRect(x - s * 0.5, y - s * 0.5, s, s);
      } else {
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = VC.hexWithAlpha(col, o.highlight ? 0.98 : 0.86); ctx.fill();
        ctx.strokeStyle = o.highlight ? pal.text : pal.surface; ctx.lineWidth = o.highlight ? 1.4 : 0.85; ctx.stroke();
      }
      if (o.ring) { ctx.beginPath(); ctx.arc(x, y, r + 4.5, 0, Math.PI * 2); ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.stroke(); }
      ctx.restore();
    }

    function drawAnnHalo(ctx, item, pal, active) {
      const col = postureHex(item.annotation.posture, pal.isDark);
      ctx.save();
      ctx.fillStyle = VC.hexWithAlpha(col, active ? (pal.isDark ? 0.19 : 0.14) : (pal.isDark ? 0.08 : 0.065));
      ctx.strokeStyle = VC.hexWithAlpha(col, active ? 0.96 : 0.72);
      ctx.lineWidth = active ? 2.0 : 1.3; ctx.setLineDash([4.5, 3]);
      if (item.kind === "single") { ctx.beginPath(); ctx.arc(item.cx, item.cy, item.haloR, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      else if (item.kind === "capsule") { traceCapsule(ctx, item.capA, item.capB, item.capR); ctx.fill(); ctx.stroke(); }
      else if (item.kind === "hull" && item.poly.length >= 3) { traceSmoothPoly(ctx, item.poly); ctx.fill(); ctx.stroke(); }
      ctx.setLineDash([]);
      if (item.leaderFrom) {
        ctx.beginPath(); ctx.moveTo(item.leaderFrom.x, item.leaderFrom.y); ctx.lineTo(item.badgeX, item.badgeY);
        ctx.strokeStyle = VC.hexWithAlpha(col, active ? 0.85 : 0.45); ctx.lineWidth = active ? 1.2 : 0.85; ctx.stroke();
      }
      ctx.restore();
      drawNumBadge(VC, ctx, item.badgeX, item.badgeY, item.annIndex, col, pal, active);
      if (item.labelText && (active || item.showLabel)) {
        const lx = item.labelLeft ? item.badgeX - 12 : item.badgeX + 12, lbl = active ? String(item.annotation.title || item.labelText) : item.labelText;
        ctx.save(); ctx.font = `${active ? 700 : 600} 9.5px ${pal.fontSans}`;
        const txt = VC.truncateLabel(ctx, lbl, active ? Math.min(220, item.plotW * 0.48) : item.labelW);
        const tw = Math.ceil(ctx.measureText(txt).width) + 8, rx = item.labelLeft ? lx - tw : lx;
        VC.drawCrispRect(ctx, rx, item.badgeY - 8, tw, 16, { fillStyle: VC.hexWithAlpha(pal.surfaceRaised, active ? 0.96 : 0.88), strokeStyle: VC.hexWithAlpha(col, active ? 0.8 : 0.35), lineWidth: active ? 1.2 : 0.8 });
        ctx.fillStyle = active ? col : pal.text; ctx.textAlign = item.labelLeft ? "right" : "left"; ctx.textBaseline = "middle";
        ctx.fillText(txt, item.labelLeft ? lx - 4 : lx + 4, item.badgeY + 0.3);
        ctx.restore();
      }
    }

    return {
      id: "complexity_terrain", title: "Complexity Contour Terrain & Spatial Review Lens",
      category: "complexity", maturity: "core", badge: "Band 3", surface: "dossier", order: 2,
      layoutKey(d, s, dims) {
        const st = s || {};
        return `terr|${objId(d)}|${((d && d.files) || []).length}|${((d && d.annotations) || []).length}|${st.showReviewLens === false ? 0 : 1}|${st.includeAllRoles ? 1 : 0}|${st.selectedPackageId || ""}|${st.hoveredAnnotationId || ""}|${dims.w}x${dims.h}`;
      },
      computeLayout(dossier, state, dims) {
        const d = dossier || {}, s = state || {}, allFiles = Array.isArray(d.files) ? d.files : [];
        const pkgById = new Map((d.packages || []).map((p) => [p.id, p])), includeAll = !!s.includeAllRoles, showReviewLens = s.showReviewLens !== false;
        const padL = 54, padR = 20, padT = 22, padB = 40, plotW = Math.max(80, dims.w - padL - padR), plotH = Math.max(80, dims.h - padT - padB);
        const nonHarness = allFiles.filter((f) => f && f.role !== "generated-harness" && f.role !== "fixture");
        let visFiles = includeAll ? nonHarness : nonHarness.filter((f) => f.role === "authored-source");
        if (!visFiles.length && nonHarness.length) visFiles = nonHarness;

        const xVal = (f) => Math.log2(1 + Math.max(0, Number(f.inCode) || 0) + Math.max(0, Number(f.outCode) || 0) + 0.5 * Math.max(0, Number(f.tangleIndex) || 0));
        const yVal = (f) => Math.log10(Math.max(5, Number(f.loc) || 5));
        let maxXv = 3.2, maxYv = Math.log10(4000);
        for (const f of nonHarness) { const xv = xVal(f), yv = yVal(f); if (xv > maxXv) maxXv = xv; if (yv > maxYv) maxYv = yv; }
        const xMin = -0.18, xMax = Math.max(Math.log2(31) + 0.3, maxXv + 0.35), yMin = Math.log10(5) - 0.12, yMax = maxYv + 0.18;
        const toX = (xv) => padL + ((xv - xMin) / Math.max(0.1, xMax - xMin)) * plotW;
        const toY = (yv) => padT + plotH - ((yv - yMin) / Math.max(0.1, yMax - yMin)) * plotH;

        const pts = [], ptByIdx = new Map(), ptByPath = new Map();
        for (let idx = 0; idx < visFiles.length; idx++) {
          const f = visFiles[idx], xv = xVal(f), yv = yVal(f), seed = (Number(f.i) || idx) + 1;
          const jx = (Number(f.inCode) || 0) + (Number(f.outCode) || 0) === 0 ? (hash01(seed * 37 + 3) - 0.5) * 9 : (hash01(seed * 19 + 5) - 0.5) * 3;
          const x = clamp(fin(toX(xv) + jx, padL + 8), padL + 6, padL + plotW - 6);
          const y = clamp(fin(toY(yv) + (hash01(seed * 29 + 7) - 0.5) * 3, padT + plotH - 8), padT + 6, padT + plotH - 6);
          const r = clamp(3.0 + Math.sqrt(Math.max(0, Number(f.symbolCount) || 0)) * 0.42, 3.2, 8.5);
          const pt = { f, x, y, xv, yv, r, shape: glyphShape(f, pkgById), primaryAnn: null, primaryAnnIndex: null };
          pts.push(pt); ptByIdx.set(f.i, pt); if (f.path) ptByPath.set(f.path, pt);
        }

        // Cached 44×28 2D Gaussian KDE elevation grid
        const kdeKey = `${includeAll ? 1 : 0}|${pts.length}|${Math.round(plotW)}x${Math.round(plotH)}`;
        let kde = d && typeof d === "object" ? _kdeCache.get(d) : null;
        if (!kde || kde.key !== kdeKey) {
          const grid = new Float32Array(GX * GY), rad = 3, sigma2 = pts.length < 18 ? 3.4 : 2.6;
          for (let i = 0; i < pts.length; i++) {
            const pt = pts[i], gx = ((pt.x - padL) / plotW) * (GX - 1), gy = ((pt.y - padT) / plotH) * (GY - 1);
            const ix0 = Math.max(0, Math.floor(gx) - rad), ix1 = Math.min(GX - 1, Math.ceil(gx) + rad);
            const iy0 = Math.max(0, Math.floor(gy) - rad), iy1 = Math.min(GY - 1, Math.ceil(gy) + rad);
            for (let iy = iy0; iy <= iy1; iy++) for (let ix = ix0; ix <= ix1; ix++) {
              const d2 = (ix - gx) * (ix - gx) + (iy - gy) * (iy - gy);
              if (d2 <= rad * rad + 1) grid[iy * GX + ix] += Math.exp(-d2 / sigma2);
            }
          }
          let peak = 1e-4;
          for (let i = 0; i < grid.length; i++) if (grid[i] > peak) peak = grid[i];
          kde = { key: kdeKey, grid, peak };
          if (d && typeof d === "object") _kdeCache.set(d, kde);
        }

        // Uneven Spatial Review Lens halos, smooth convex hulls & non-overlapping callouts
        const rawAnns = Array.isArray(d.annotations) ? d.annotations : [], annItems = [], placed = [];
        const plotBox = { x: padL + 2, y: padT + 2, w: plotW - 4, h: plotH - 4 };
        const placeCallout = (cands, labelW, requireLabel) => {
          const makeBox = (bx, by, left) => ({ x: left ? bx - 12 - labelW : bx - 10, y: by - 10, w: labelW + 22, h: 20 });
          const inBox = (b) => b.x >= plotBox.x && b.x + b.w <= plotBox.x + plotBox.w && b.y >= plotBox.y && b.y + b.h <= plotBox.y + plotBox.h;
          for (const cd of cands) {
            const bx = clamp(cd.x, padL + 13, padL + plotW - 13), by = clamp(cd.y, padT + 13, padT + plotH - 13);
            const left = cd.left != null ? cd.left : bx + 14 + labelW > padL + plotW - 3;
            const box = makeBox(bx, by, left);
            if (inBox(box) && !placed.some((b) => rectsOverlap(box, b, 2))) { placed.push(box); return { bx, by, left, showLabel: true, box }; }
          }
          for (const cd of cands) {
            const bx = clamp(cd.x, padL + 13, padL + plotW - 13), by = clamp(cd.y, padT + 13, padT + plotH - 13), bBox = { x: bx - 10, y: by - 10, w: 20, h: 20 };
            if (!placed.some((b) => rectsOverlap(bBox, b, 2))) {
              const left = bx + 14 + labelW > padL + plotW - 3, fb = makeBox(bx, by, left), ok = requireLabel && inBox(fb) && !placed.some((b) => rectsOverlap(fb, b, 2));
              placed.push(ok ? fb : bBox);
              return { bx, by, left, showLabel: ok, box: ok ? fb : bBox };
            }
          }
          const fb = cands[0] || { x: padL + 20, y: padT + 20 }, bx = clamp(fb.x, padL + 13, padL + plotW - 13), by = clamp(fb.y, padT + 13, padT + plotH - 13);
          const bBox = { x: bx - 10, y: by - 10, w: 20, h: 20 };
          placed.push(bBox);
          return { bx, by, left: bx + 14 + labelW > padL + plotW - 3, showLabel: false, box: bBox };
        };

        for (let i = 0; i < rawAnns.length; i++) {
          const ann = rawAnns[i];
          if (!ann) continue;
          const members = [], seenM = new Set();
          for (const tp of ann.targets || []) { const pt = ptByPath.get(tp); if (pt && !seenM.has(pt.f.i)) { seenM.add(pt.f.i); members.push(pt); } }
          if (!members.length) continue;
          const annIndex = i + 1;
          for (const m of members) if (!m.primaryAnn) { m.primaryAnn = ann; m.primaryAnnIndex = annIndex; }
          const labelText = shortAnnLabel(ann, members), labelW = Math.min(132, Math.max(54, labelText.length * 5.6 + 10));
          if (members.length === 1) {
            const p = members[0], haloR = p.r + 7, cands = [];
            const dirs = [[haloR + 12, -haloR - 4, false], [-haloR - 12, -haloR - 4, true], [haloR + 12, haloR + 4, false], [-haloR - 12, haloR + 4, true], [haloR + 18, 0, false], [-haloR - 18, 0, true], [0, -haloR - 14, null], [0, haloR + 14, null]];
            for (let st = 0; st < 3; st++) for (const [dx, dy, lf] of dirs) cands.push({ x: p.x + dx * (1 + st * 0.65), y: p.y + dy * (1 + st * 0.65), left: lf });
            const pl = placeCallout(cands, labelW, true), dist = Math.hypot(pl.bx - p.x, pl.by - p.y) || 1;
            const leaderFrom = dist > haloR + 11 ? { x: p.x + ((pl.bx - p.x) / dist) * haloR, y: p.y + ((pl.by - p.y) / dist) * haloR } : null;
            annItems.push({ kind: "single", annotation: ann, annIndex, members, primaryFile: p.f, cx: p.x, cy: p.y, haloR, area: Math.PI * haloR * haloR, badgeX: pl.bx, badgeY: pl.by, labelLeft: pl.left, labelText, labelW, showLabel: pl.showLabel, box: pl.box, leaderFrom, plotW });
          } else {
            const hull = convexHull(members), capR = 13;
            if (hull.length <= 1) {
              const c = hull[0] || members[0], pl = placeCallout([{ x: c.x + 22, y: c.y - 14 }], labelW, false);
              annItems.push({ kind: "single", annotation: ann, annIndex, members, primaryFile: members[0].f, cx: c.x, cy: c.y, haloR: 16, area: Math.PI * 256, badgeX: pl.bx, badgeY: pl.by, labelLeft: pl.left, labelText, labelW, showLabel: pl.showLabel, box: pl.box, leaderFrom: null, plotW });
            } else if (hull.length === 2) {
              const capA = hull[0], capB = hull[1], len = Math.hypot(capB.x - capA.x, capB.y - capA.y), mx = (capA.x + capB.x) * 0.5, my = (capA.y + capB.y) * 0.5;
              const dx = (capB.x - capA.x) / (len || 1), dy = (capB.y - capA.y) / (len || 1);
              const pl = placeCallout([{ x: mx + dy * 19, y: my - dx * 19 }, { x: mx - dy * 19, y: my + dx * 19 }, { x: capA.x - dx * 17, y: capA.y - dy * 17 }, { x: capB.x + dx * 17, y: capB.y + dy * 17 }], labelW, false);
              annItems.push({ kind: "capsule", annotation: ann, annIndex, members, primaryFile: members[0].f, poly: [], capA, capB, capR, area: len * capR * 2 + Math.PI * capR * capR, badgeX: pl.bx, badgeY: pl.by, labelLeft: pl.left, labelText, labelW, showLabel: pl.showLabel, box: pl.box, leaderFrom: null, plotW });
            } else {
              const poly = expandHull(hull, 15), pl = placeCallout(poly.slice().sort((a, b) => a.y - b.y || b.x - a.x), labelW, false);
              annItems.push({ kind: "hull", annotation: ann, annIndex, members, primaryFile: members[0].f, poly, capA: null, capB: null, capR, area: polyArea(poly), badgeX: pl.bx, badgeY: pl.by, labelLeft: pl.left, labelText, labelW, showLabel: pl.showLabel, box: pl.box, leaderFrom: null, plotW });
            }
          }
        }

        const xTicks = [0, 1, 3, 7, 15, 30, 63, 127].filter((v) => Math.log2(1 + v) <= xMax - 0.08);
        const yTicks = [10, 50, 200, 1000, 4000, 10000].filter((v) => Math.log10(v) >= yMin && Math.log10(v) <= yMax);
        return {
          w: dims.w, h: dims.h, padL, padR, padT, padB, plotW, plotH,
          qx: toX(clamp(Math.log2(8), xMin + (xMax - xMin) * 0.34, xMin + (xMax - xMin) * 0.68)),
          qy: toY(clamp(Math.log10(250), yMin + (yMax - yMin) * 0.32, yMin + (yMax - yMin) * 0.66)),
          xTicks: xTicks.map((v, i) => ({ v, x: toX(Math.log2(1 + v)), label: v === 30 && i === xTicks.length - 1 ? "30+" : String(v) })),
          yTicks: yTicks.map((v) => ({ v, y: toY(Math.log10(v)), label: fmtLoc(v) })),
          pts, ptByIdx, kde, annItems, showReviewLens,
          selectedPackageId: s.selectedPackageId || null, hoveredAnnotationId: s.hoveredAnnotationId || null,
          edgesCode: (d.edges && d.edges.code) || [],
        };
      },
      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal), { padL, padT, plotW, plotH } = layout;
        VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, lineWidth: 0 });
        VC.drawCrispRect(ctx, padL, padT, plotW, plotH, { fillStyle: pal.surface, strokeStyle: pal.border, lineWidth: 1 });
        if (!layout.pts.length) { drawTxt(VC, ctx, "No files match current Complexity Terrain filters.", layout.w * 0.5, layout.h * 0.5, Math.max(40, layout.w - 40), `500 12px ${pal.fontSans}`, pal.textMuted, "center", "middle"); return; }

        const { grid, peak } = layout.kde, cellW = plotW / (GX - 1), cellH = plotH / (GY - 1), tone = pal.isDark ? "#8ea4bd" : "#5a6b7d";
        ctx.save();
        ctx.beginPath(); ctx.rect(padL + 1, padT + 1, Math.max(0, plotW - 2), Math.max(0, plotH - 2)); ctx.clip();

        for (let iy = 0; iy < GY - 1; iy++) for (let ix = 0; ix < GX - 1; ix++) {
          const v = (grid[iy * GX + ix] + grid[iy * GX + ix + 1] + grid[(iy + 1) * GX + ix] + grid[(iy + 1) * GX + ix + 1]) / (4 * peak);
          if (v < LEVELS[0]) continue;
          let lvl = 0;
          for (let li = 0; li < LEVELS.length; li++) if (v >= LEVELS[li]) lvl = li + 1;
          ctx.fillStyle = VC.hexWithAlpha(tone, (pal.isDark ? 0.025 : 0.019) * lvl);
          ctx.fillRect(padL + ix * cellW, padT + iy * cellH, cellW + 0.6, cellH + 0.6);
        }
        for (let li = 0; li < LEVELS.length; li++) {
          const thr = LEVELS[li] * peak;
          ctx.beginPath();
          for (let iy = 0; iy < GY - 1; iy++) {
            const y0 = padT + iy * cellH, y1 = y0 + cellH;
            for (let ix = 0; ix < GX - 1; ix++) {
              const v0 = grid[iy * GX + ix], v1 = grid[iy * GX + ix + 1], v2 = grid[(iy + 1) * GX + ix + 1], v3 = grid[(iy + 1) * GX + ix];
              const mask = (v0 >= thr ? 1 : 0) | (v1 >= thr ? 2 : 0) | (v2 >= thr ? 4 : 0) | (v3 >= thr ? 8 : 0);
              if (mask === 0 || mask === 15) continue;
              const x0 = padL + ix * cellW, x1 = x0 + cellW, it = (a, b) => (Math.abs(b - a) < 1e-6 ? 0.5 : (thr - a) / (b - a));
              const top = [x0 + it(v0, v1) * cellW, y0], right = [x1, y0 + it(v1, v2) * cellH], bot = [x0 + it(v3, v2) * cellW, y1], left = [x0, y0 + it(v0, v3) * cellH];
              const seg = (a, b) => { ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); };
              switch (mask) {
                case 1: case 14: seg(left, top); break; case 2: case 13: seg(top, right); break;
                case 3: case 12: seg(left, right); break; case 4: case 11: seg(right, bot); break;
                case 5: seg(left, top); seg(right, bot); break; case 6: case 9: seg(top, bot); break;
                case 7: case 8: seg(left, bot); break; case 10: seg(top, right); seg(left, bot); break;
              }
            }
          }
          ctx.strokeStyle = VC.hexWithAlpha(tone, (pal.isDark ? 0.16 : 0.14) + li * 0.032);
          ctx.lineWidth = li === LEVELS.length - 1 ? 1.0 : 0.65; ctx.stroke();
        }

        ctx.strokeStyle = pal.borderSubtle; ctx.lineWidth = 0.7;
        for (const tk of layout.xTicks) { ctx.beginPath(); ctx.moveTo(tk.x, padT); ctx.lineTo(tk.x, padT + plotH); ctx.stroke(); }
        for (const tk of layout.yTicks) { ctx.beginPath(); ctx.moveTo(padL, tk.y); ctx.lineTo(padL + plotW, tk.y); ctx.stroke(); }
        ctx.setLineDash([4, 4]); ctx.strokeStyle = VC.hexWithAlpha(pal.borderStrong, 0.75); ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.moveTo(layout.qx, padT); ctx.lineTo(layout.qx, padT + plotH); ctx.moveTo(padL, layout.qy); ctx.lineTo(padL + plotW, layout.qy); ctx.stroke();
        ctx.setLineDash([]);

        const qInk = VC.hexWithAlpha(pal.textMuted, pal.isDark ? 0.62 : 0.66), qFont = `700 8.5px ${pal.fontSans}`;
        drawTxt(VC, ctx, "ISOLATED HEAVYWEIGHTS", padL + 8, padT + 7, plotW * 0.45, qFont, qInk, "left", "top");
        drawTxt(VC, ctx, "COUPLED HUBS & ORCHESTRATORS", padL + plotW - 8, padT + 7, plotW * 0.48, qFont, qInk, "right", "top");
        drawTxt(VC, ctx, "SMALL LEAVES & PRIMITIVES", padL + 8, padT + plotH - 7, plotW * 0.45, qFont, qInk, "left", "bottom");
        drawTxt(VC, ctx, "WRAPPER / SHIM BAND", padL + plotW - 8, padT + plotH - 7, plotW * 0.45, qFont, qInk, "right", "bottom");

        const selPkg = layout.selectedPackageId;
        for (let i = 0; i < layout.pts.length; i++) {
          const pt = layout.pts[i];
          drawGlyph(ctx, pt, familyHex(pt.f, pal.isDark, pal.textMuted), pal, { alpha: selPkg && pt.f.packageId !== selPkg ? 0.18 : 1 });
        }
        if (layout.showReviewLens) for (const item of layout.annItems) drawAnnHalo(ctx, item, pal, false);
        ctx.restore();

        const tFont = `500 9.5px ${pal.fontMono}`;
        for (const tk of layout.xTicks) drawTxt(VC, ctx, tk.label, tk.x, padT + plotH + 5, 40, tFont, pal.textMuted, "center", "top");
        for (const tk of layout.yTicks) drawTxt(VC, ctx, tk.label, padL - 7, tk.y, 44, tFont, pal.textMuted, "right", "middle");
        drawTxt(VC, ctx, "Architectural Coupling  log₂(1 + in + out + 0.5·tangle)   ·   Leaves → Orchestrators", padL + plotW * 0.5, layout.h - 4, plotW, `600 9.5px ${pal.fontSans}`, pal.textMeta, "center", "bottom");
        if (typeof ctx.rotate === "function") {
          ctx.save(); ctx.translate(13, padT + plotH * 0.5); ctx.rotate(-Math.PI * 0.5);
          drawTxt(VC, ctx, "Code Mass (LOC, log₁₀)", 0, 0, plotH, `600 9.5px ${pal.fontSans}`, pal.textMeta, "center", "middle");
          ctx.restore();
        } else {
          drawTxt(VC, ctx, "LOC", 6, padT - 12, 42, `600 9px ${pal.fontSans}`, pal.textMeta, "left", "top");
        }
      },
      paintOverlay(ctx, layout, hover, rawPal) {
        if (!layout || !layout.pts.length) return;
        const pal = normPal(rawPal), m = pal.isDark ? "dark" : "light", { padL, padT, plotW, plotH } = layout;
        const hoverPt = hover && hover.type === "file" && hover.file ? layout.ptByIdx.get(hover.file.i) : null;
        const activeAnnId = hover && hover.type === "annotation" && hover.annotation ? hover.annotation.id : !hoverPt ? layout.hoveredAnnotationId : null;
        if (activeAnnId) {
          const item = layout.annItems.find((a) => a.annotation.id === activeAnnId);
          if (!item) return;
          ctx.save(); ctx.beginPath(); ctx.rect(padL + 1, padT + 1, Math.max(0, plotW - 2), Math.max(0, plotH - 2)); ctx.clip();
          VC.drawCrispRect(ctx, padL, padT, plotW, plotH, { fillStyle: pal.surface, alpha: pal.isDark ? 0.54 : 0.6, lineWidth: 0 });
          drawAnnHalo(ctx, item, pal, true);
          for (const pt of item.members) drawGlyph(ctx, pt, VC.hoverColor(familyHex(pt.f, pal.isDark, pal.accent), pal.isDark), pal, { radius: pt.r + 1.2, highlight: true, ring: item.members.length <= 4 });
          ctx.restore();
          return;
        }
        if (hoverPt) {
          const fi = hoverPt.f.i, inCol = pal.isDark ? "#4fd18e" : "#0d8a5f", outCol = pal.isDark ? "#f3a74d" : "#cc5121";
          ctx.save(); ctx.beginPath(); ctx.rect(padL + 1, padT + 1, Math.max(0, plotW - 2), Math.max(0, plotH - 2)); ctx.clip();
          for (const e of layout.edgesCode) {
            const isOut = e.f === fi, isIn = e.t === fi;
            if (!isOut && !isIn) continue;
            const peer = layout.ptByIdx.get(isOut ? e.t : e.f);
            if (!peer || peer === hoverPt) continue;
            const eCol = e.privatePiercing ? SEAM_COLORS[m]["private-piercing"] : isOut ? outCol : inCol;
            VC.drawGracefulArc(ctx, isOut ? hoverPt.x : peer.x, isOut ? hoverPt.y : peer.y, isOut ? peer.x : hoverPt.x, isOut ? peer.y : hoverPt.y, {
              curvature: isOut ? 0.16 : -0.16, maxOffset: 44, color: eCol, alpha: 0.78, lineWidth: e.privatePiercing ? 1.8 : 1.35, dash: e.privatePiercing ? [5, 3] : undefined, arrow: { size: 6, fill: true },
            });
            drawGlyph(ctx, peer, VC.hoverColor(familyHex(peer.f, pal.isDark, eCol), pal.isDark), pal, { radius: peer.r + 0.8, highlight: true });
          }
          const hCol = VC.hoverColor(familyHex(hoverPt.f, pal.isDark, pal.accent), pal.isDark);
          drawGlyph(ctx, hoverPt, hCol, pal, { radius: hoverPt.r + 1.8, highlight: true, ring: true });
          const tag = `${hoverPt.f.name} · ${fmtLoc(hoverPt.f.loc)} LOC`;
          ctx.font = `600 10px ${pal.fontSans}`;
          const tw = Math.min(200, Math.ceil(ctx.measureText(tag).width) + 12);
          VC.drawPill(ctx, clamp(hoverPt.x + hoverPt.r + 10, padL + 4, padL + plotW - tw - 4), clamp(hoverPt.y - 18, padT + 4, padT + plotH - 20), tw, 17, {
            radius: 3, fillStyle: pal.surfaceRaised, strokeStyle: hCol, lineWidth: 1.25, label: tag, font: `600 10px ${pal.fontSans}`, textColor: pal.text, alpha: 0.96, padX: 5,
          });
          ctx.restore();
        }
      },
      hitTest(layout, x, y) {
        if (!layout || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        let bestPt = null, bestD = Infinity;
        for (let i = 0; i < layout.pts.length; i++) {
          const pt = layout.pts[i], d = Math.hypot(x - pt.x, y - pt.y);
          if (d <= pt.r + 5 && d < bestD) { bestD = d; bestPt = pt; }
        }
        if (bestPt) return { type: "file", file: bestPt.f, x: bestPt.x, y: bestPt.y, rect: { x: bestPt.x - bestPt.r, y: bestPt.y - bestPt.r, w: bestPt.r * 2, h: bestPt.r * 2 }, annotation: bestPt.primaryAnn, annIndex: bestPt.primaryAnnIndex };
        if (layout.showReviewLens) {
          for (let i = layout.annItems.length - 1; i >= 0; i--) {
            const it = layout.annItems[i];
            if (Math.hypot(x - it.badgeX, y - it.badgeY) <= 13) return { type: "annotation", annotation: it.annotation, annIndex: it.annIndex, x: it.badgeX, y: it.badgeY, file: it.primaryFile };
          }
          let bestHull = null, bestArea = Infinity;
          for (const it of layout.annItems) {
            if (it.members.length < 2) continue;
            const inside = it.kind === "capsule" ? distPointToSeg(x, y, it.capA.x, it.capA.y, it.capB.x, it.capB.y) <= it.capR : it.kind === "hull" && it.poly.length >= 3 && pointInPoly(x, y, it.poly);
            if (inside && it.area < bestArea) { bestArea = it.area; bestHull = it; }
          }
          if (bestHull) return { type: "annotation", annotation: bestHull.annotation, annIndex: bestHull.annIndex, x: bestHull.badgeX, y: bestHull.badgeY, file: bestHull.primaryFile };
        }
        return null;
      },
    };
  }

  const VizzDossierPlatesArch = Object.freeze({
    POSTURE_COLORS, SEAM_COLORS, MATURITY_COLORS, makeArchBlueprintPlate, makeComplexityTerrainPlate,
  });
  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierPlatesArch;
  if (typeof window !== "undefined") window.VizzDossierPlatesArch = VizzDossierPlatesArch;
})();
