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
  const ROLE_COLORS = Object.freeze({
    light: Object.freeze({ "authored-source": "#0285d5", test: "#9055ce", doc: "#0070b6", "config-ci": "#cc5121", fixture: "#00999c", "generated-harness": "#6d767e" }),
    dark: Object.freeze({ "authored-source": "#5caef3", test: "#b386ec", doc: "#2c98eb", "config-ci": "#ed845f", fixture: "#00c6ca", "generated-harness": "#a4acb7" }),
  });
  const SUBSYSTEM_COLORS = Object.freeze({
    light: Object.freeze(["#0079c3", "#098b47", "#b45700", "#7562c2", "#008686", "#ba4c42", "#6e7e00", "#a4509a", "#0081a0", "#996a00", "#00896d", "#506ec9"]),
    dark: Object.freeze(["#5ab2fa", "#61c380", "#ed9055", "#aa9bfa", "#00c3c3", "#f4877a", "#a3b64a", "#dc89d1", "#0fbde7", "#d99f36", "#2ac6a1", "#87a7ff"]),
  });
  const COUPLING_RAMPS = Object.freeze({
    light: Object.freeze(["#7b848e", "#008491", "#b87408", "#cc5121", "#c93b2b"]),
    dark: Object.freeze(["#8f99a4", "#2ec9d6", "#f0b443", "#ed845f", "#f27468"]),
  });
  // Exact 6-tier MetaBrowser OKLCH file-age ramp (oklchToHex gamut-clamped)
  const AGE_COLORS = Object.freeze({
    light: Object.freeze({ live: "#da8f0b", hour: "#bea400", day: "#9a8f00", week: "#7d7800", month: "#676635", older: "#5e5e56", undated: "#6b7280" }),
    dark: Object.freeze({ live: "#fab558", hour: "#f3db6a", day: "#ded573", week: "#c6c481", month: "#adae8f", older: "#9e9e9a", undated: "#a4acb7" }),
  });

  const _objIds = new WeakMap(), _kdeCache = new WeakMap(), _terrainIdxCache = new WeakMap();
  let _nextObjId = 1;
  const objId = (o) => (!o || typeof o !== "object" ? 0 : _objIds.get(o) || (_objIds.set(o, _nextObjId++), _nextObjId - 1));
  const fin = (v, fb) => (Number.isFinite(v) ? v : fb);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const postureHex = (p, d) => POSTURE_COLORS[d ? "dark" : "light"][p] || POSTURE_COLORS[d ? "dark" : "light"]["structural-note"];
  const familyHex = (f, d, fb) => (f && (d ? f.colorDark || f.colorLight : f.colorLight || f.colorDark)) || fb;
  const fmtLoc = (n) => { const v = Math.max(0, Number(n) || 0); return v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : String(Math.round(v)); };
  const rectsOverlap = (a, b, p) => a.x < b.x + b.w + (p || 0) && a.x + a.w + (p || 0) > b.x && a.y < b.y + b.h + (p || 0) && a.y + a.h + (p || 0) > b.y;

  function normCutoff(ts) {
    if (ts == null || ts === "") return null;
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return null;
    return n > 1e12 ? n / 1000 : n;
  }

  function isPostCutoff(file, cutoffTs) {
    if (cutoffTs == null || !file) return false;
    const born = Number.isFinite(file.bornTs) && file.bornTs > 0
      ? file.bornTs
      : (Number.isFinite(file.modTs) && file.modTs > 0 ? file.modTs : 0);
    return born > 0 && born > cutoffTs;
  }

  function strHash(str) {
    const s = String(str || "");
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function getTerrainIdx(dossier) {
    if (!dossier || typeof dossier !== "object") {
      return { pkgById: new Map(), pkgColorIdx: new Map(), roleById: new Map(), pathToAnn: new Map(), piercingIdx: new Set(), codeCycleIdx: new Set(), unwiredPaths: new Set(), nowTs: 0 };
    }
    let idx = _terrainIdxCache.get(dossier);
    if (idx) return idx;
    const pkgById = new Map(), pkgColorIdx = new Map(), roleById = new Map(), pathToAnn = new Map();
    const pkgs = Array.isArray(dossier.packages) ? dossier.packages : [];
    for (let i = 0; i < pkgs.length; i++) {
      const p = pkgs[i];
      if (p && p.id) { pkgById.set(p.id, p); pkgColorIdx.set(p.id, i); }
    }
    for (const r of Array.isArray(dossier.roles) ? dossier.roles : []) if (r && r.id) roleById.set(r.id, r);
    for (const ann of Array.isArray(dossier.annotations) ? dossier.annotations : []) {
      if (!ann || !Array.isArray(ann.targets)) continue;
      for (const tp of ann.targets) if (tp && !pathToAnn.has(tp)) pathToAnn.set(tp, ann);
    }
    const piercingIdx = new Set(), codeCycleIdx = new Set();
    for (const e of (dossier.edges && Array.isArray(dossier.edges.code)) ? dossier.edges.code : []) {
      if (!e) continue;
      if (e.privatePiercing) { piercingIdx.add(e.f); piercingIdx.add(e.t); }
      if (Number(e.cyc) === 1) { codeCycleIdx.add(e.f); codeCycleIdx.add(e.t); }
    }
    const unwiredPaths = new Set();
    for (const u of (dossier.complexityAudit && Array.isArray(dossier.complexityAudit.unwiredExports)) ? dossier.complexityAudit.unwiredExports : []) {
      if (u && u.path) unwiredPaths.add(u.path);
    }
    let maxTs = 0;
    for (const f of Array.isArray(dossier.files) ? dossier.files : []) {
      if (f && Number.isFinite(f.modTs) && f.modTs > maxTs) maxTs = f.modTs;
    }
    const nowTs = dossier.recency && Number.isFinite(dossier.recency.nowTs) && dossier.recency.nowTs > 0 ? dossier.recency.nowTs : maxTs;
    idx = { pkgById, pkgColorIdx, roleById, pathToAnn, piercingIdx, codeCycleIdx, unwiredPaths, nowTs };
    _terrainIdxCache.set(dossier, idx);
    return idx;
  }

  function resolveFileColor(file, axis, isDark, dossier) {
    const mode = isDark ? "dark" : "light", fb = isDark ? "#9aa3ae" : "#6d767e";
    const key = String(axis || "filetype").toLowerCase();
    if (!file || key === "filetype" || key === "family") return familyHex(file, isDark, fb);
    const idx = getTerrainIdx(dossier);
    if (key === "role") {
      const ri = idx.roleById.get(file.role);
      return ri ? familyHex(ri, isDark, fb) : ROLE_COLORS[mode][file.role] || fb;
    }
    if (key === "subsystem") {
      const sid = file.packageId || file.group || "root";
      const palArr = SUBSYSTEM_COLORS[mode];
      const ci = idx.pkgColorIdx.has(sid) ? idx.pkgColorIdx.get(sid) : strHash(sid);
      return palArr[ci % palArr.length];
    }
    if (key === "coupling") {
      const r = COUPLING_RAMPS[mode], t = Number(file.tangleIndex) || 0, deg = (Number(file.inCode) || 0) + (Number(file.outCode) || 0);
      return t >= 16 ? r[4] : t >= 9 ? r[3] : t >= 3 || deg >= 8 ? r[2] : deg > 0 ? r[1] : r[0];
    }
    if (key === "age" || key === "recency") {
      const tiers = AGE_COLORS[mode], ts = file.modTs;
      if (!Number.isFinite(ts) || ts <= 0) return tiers.undated;
      const ageSec = Math.max(0, (idx.nowTs || ts) - ts);
      if (ageSec <= 90) return tiers.live;
      if (ageSec < 3600) return tiers.hour;
      if (ageSec < 86400) return tiers.day;
      if (ageSec < 86400 * 7) return tiers.week;
      if (ageSec < 86400 * 30) return tiers.month;
      return tiers.older;
    }
    if (key === "status") {
      if (idx.piercingIdx.has(file.i) || Number(file.cycCode) === 1 || idx.codeCycleIdx.has(file.i)) {
        return POSTURE_COLORS[mode]["boundary-friction"];
      }
      const ann = file.path ? idx.pathToAnn.get(file.path) : null;
      if (ann && ann.posture) return postureHex(ann.posture, isDark);
      if (file.isMonolith) return POSTURE_COLORS[mode]["possible-accidental"];
      if (file.maturity === "drifting") return POSTURE_COLORS[mode]["boundary-friction"];
      if (file.maturity === "unwired" || (file.path && idx.unwiredPaths.has(file.path))) return POSTURE_COLORS[mode]["verification-gap"];
      if (file.exported || file.maturity === "production" || file.maturity === "alpha-verified") return POSTURE_COLORS[mode]["essential-core"];
      return POSTURE_COLORS[mode]["structural-note"];
    }
    if (key === "maturity") {
      const pkg = file.packageId ? idx.pkgById.get(file.packageId) : null;
      return MATURITY_COLORS[mode][file.maturity || (pkg && pkg.maturity) || "unknown"] || MATURITY_COLORS[mode].unknown;
    }
    return familyHex(file, isDark, fb);
  }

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
      weightNormal: p.weightNormal || 400, weightMedium: p.weightMedium || 550, weightBold: p.weightBold || 700,
      weightProseNormal: p.weightProseNormal || 400, weightProseBold: p.weightProseBold || 610,
      weightMonoNormal: p.weightMonoNormal || 400, weightMonoBold: p.weightMonoBold || 580,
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

  function drawNumBadge(VC, ctx, x, y, num, col, pal, active, radius) {
    const r = Number.isFinite(radius) ? radius : (active ? 9.2 : 7.5);
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = active ? col : pal.surfaceRaised; ctx.fill();
    ctx.strokeStyle = active ? col : VC.hexWithAlpha(col, 0.88);
    ctx.lineWidth = active ? 1.8 : 1.2; ctx.stroke();
    ctx.font = `${pal.weightBold || 700} ${num >= 10 ? 8 : 9}px ${pal.fontSans}`;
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

  // ── Geometry for Terrain Tight Local Clusters & Constellations ───────────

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

  function buildConstellationArcs(members, isSeam) {
    const n = members.length;
    if (n < 2) return [];
    if (n === 2) return [[members[0], members[1]]];
    if (isSeam && n <= 4) {
      const star = [];
      for (let i = 1; i < n; i++) star.push([members[0], members[i]]);
      return star;
    }
    // Prim's MST yields exactly N-1 crisp, non-hairball constellation filaments
    const inTree = new Uint8Array(n), minDist = new Float64Array(n).fill(Infinity), parent = new Int32Array(n).fill(-1);
    inTree[0] = 1;
    for (let i = 1; i < n; i++) { minDist[i] = Math.hypot(members[i].x - members[0].x, members[i].y - members[0].y); parent[i] = 0; }
    const arcs = [];
    for (let step = 1; step < n; step++) {
      let best = -1, bestD = Infinity;
      for (let i = 0; i < n; i++) if (!inTree[i] && minDist[i] < bestD) { bestD = minDist[i]; best = i; }
      if (best < 0) break;
      inTree[best] = 1;
      if (parent[best] >= 0) arcs.push([members[parent[best]], members[best]]);
      for (let i = 0; i < n; i++) if (!inTree[i]) {
        const d = Math.hypot(members[i].x - members[best].x, members[i].y - members[best].y);
        if (d < minDist[i]) { minDist[i] = d; parent[i] = best; }
      }
    }
    return arcs;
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

  function compactPkgTitle(pkg, maxW, ctx) {
    const id = String((pkg && pkg.id) || "");
    const cleanId = id.replace(/^ext:/, "");
    const rawName = String((pkg && pkg.name) || "").trim();
    const raw = rawName && !rawName.startsWith("ext:")
      ? rawName
      : (id === "ext:__more__" ? "+more deps" : cleanId);
    if (!raw) return "";
    if (id === "ext:__more__") {
      if (!ctx || typeof ctx.measureText !== "function" || ctx.measureText(raw).width <= maxW) return raw;
      return raw.replace(/\s*external\s*deps/i, " deps");
    }
    if (!ctx || typeof ctx.measureText !== "function" || ctx.measureText(raw).width <= maxW) return raw;
    const eco = String((pkg && pkg.ecosystem) || "").toLowerCase();
    const safeId = id.startsWith("ext:") ? cleanId : id;
    if ((eco === "plugin" || String((pkg && pkg.dir) || "").startsWith("plugins/")) && safeId && safeId.length < raw.length) {
      if (ctx.measureText(safeId).width <= maxW) return safeId;
    }
    const amp = raw.indexOf(" & ");
    if (amp >= 5) {
      const head = raw.slice(0, amp).trim();
      if (ctx.measureText(head).width <= maxW) return head;
    }
    if (safeId && safeId.length < raw.length && safeId.length >= 4 && ctx.measureText(safeId).width <= maxW) return safeId;
    return raw;
  }

  function distributeWidths(items, availW, minFloor) {
    const n = items.length;
    if (!n) return [];
    const safeAvail = Math.max(n * 16, Math.floor(availW));
    const targetW = n === 1 ? Math.min(safeAvail, Math.max(Math.min(safeAvail, 240), Math.round(safeAvail * 0.56))) : safeAvail;
    const rawMins = items.map(({ hasStrata }) => {
      const base = hasStrata ? Math.min(280, Math.max(minFloor + 90, Math.floor(targetW * 0.36))) : minFloor;
      return Math.min(base, Math.floor(targetW / Math.max(1, hasStrata ? Math.max(1.8, n * 0.62) : n)));
    });
    const sumMin = rawMins.reduce((a, b) => a + b, 0);
    const mins = sumMin > targetW && sumMin > 0
      ? rawMins.map((m) => Math.max(16, Math.floor((m * targetW) / sumMin)))
      : rawMins;
    const weights = items.map(({ pkg, isDocsPkg, docLoc, hasStrata }) => {
      const mass = isDocsPkg
        ? (Number(docLoc) || 0)
        : (Number(pkg.sourceLoc) || 0) + (Number(pkg.testLoc) || 0) + (pkg.isExternal ? 900 : 0);
      return Math.pow(Math.max(120, mass), 0.34) * (hasStrata ? 1.38 : 1);
    });
    const widths = new Array(n).fill(0), pinned = new Array(n).fill(false);
    let remW = targetW;
    for (let it = 0; it < n; it++) {
      let sumW = 0, anyPinned = false;
      for (let i = 0; i < n; i++) if (!pinned[i]) sumW += weights[i];
      if (sumW <= 0) break;
      for (let i = 0; i < n; i++) if (!pinned[i]) {
        const w = (remW * weights[i]) / sumW;
        if (w < mins[i]) { widths[i] = mins[i]; pinned[i] = true; remW = Math.max(0, remW - mins[i]); anyPinned = true; }
        else widths[i] = w;
      }
      if (!anyPinned) break;
    }
    const rounded = widths.map((w) => Math.max(16, Math.floor(w)));
    let diff = Math.floor(targetW) - rounded.reduce((a, b) => a + b, 0);
    while (diff > 0) {
      let bi = 0;
      for (let i = 1; i < n; i++) if (weights[i] > weights[bi]) bi = i;
      rounded[bi] += 1; diff -= 1;
    }
    while (diff < 0) {
      let bi = 0;
      for (let i = 1; i < n; i++) if (rounded[i] > rounded[bi]) bi = i;
      if (rounded[bi] <= 16) break;
      rounded[bi] -= 1; diff += 1;
    }
    return rounded;
  }

  function makeArchBlueprintPlate(VC) {
    const dominantPkgHex = (pFiles, isDark) => {
      const byCol = new Map();
      for (const f of pFiles || []) {
        if (!f || f.role === "generated-harness" || f.role === "fixture") continue;
        const col = familyHex(f, isDark, null);
        if (col) byCol.set(col, (byCol.get(col) || 0) + Math.max(1, Number(f.loc) || 1));
      }
      let best = null, bestW = -1;
      for (const [col, w] of byCol.entries()) if (w > bestW) { bestW = w; best = col; }
      return best;
    };
    const cardAccent = (cardOrPkg, pal) => {
      const c = cardOrPkg && cardOrPkg.pkg ? cardOrPkg : null;
      const pkg = c ? c.pkg : cardOrPkg;
      const m = pal.isDark ? "dark" : "light";
      if (pkg && pkg.isExternal) return SEAM_COLORS[m].external;
      if (pkg && pkg.maturity && pkg.maturity !== "unknown" && MATURITY_COLORS[m][pkg.maturity]) {
        return MATURITY_COLORS[m][pkg.maturity];
      }
      const dom = c ? (pal.isDark ? c.domColorDark : c.domColorLight) : null;
      return dom || MATURITY_COLORS[m].unknown || pal.accent;
    };
    const shortSeamLabel = (sm) => {
      const cls = sm.classification || "declared-seam";
      if (cls === "private-piercing") return sm.label && sm.label.length <= 24 ? sm.label : "private._* breach";
      return cls === "clean-piercing" ? "asset bridge" : cls === "external" ? sm.label || "external" : sm.label || cls;
    };

    function drawCard(ctx, c, pal, outCol, outW) {
      const pkg = c.pkg, acc = cardAccent(c, pal), m = pal.isDark ? "dark" : "light";
      VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, {
        fillStyle: pkg.isExternal ? VC.hexWithAlpha(acc, pal.isDark ? 0.12 : 0.06) : pal.surfaceRaised,
        strokeStyle: outCol || (pkg.isExternal ? VC.hexWithAlpha(acc, 0.75) : pal.borderStrong),
        lineWidth: outW || 1, dash: pkg.isExternal && !outCol ? [4, 3] : undefined,
      });
      VC.drawCrispRect(ctx, c.x, c.y, c.w, 2.5, { fillStyle: acc, lineWidth: 0 });

      const mat = !pkg.isExternal && pkg.maturity && c.w >= 145 ? String(pkg.maturity) : "";
      const matRes = mat ? Math.min(82, mat.length * 5.6 + 10) : 0;
      const titleFont = `${pal.weightBold || 700} ${c.w < 110 ? 11 : 12.5}px ${pal.fontSans}`;
      const titleMaxW = Math.max(12, c.w - 16 - matRes);
      ctx.save();
      ctx.font = titleFont;
      const titleStr = compactPkgTitle(pkg, titleMaxW, ctx);
      ctx.restore();
      drawTxt(VC, ctx, titleStr, c.x + 8, c.y + 8, titleMaxW, titleFont, pal.text);
      if (mat) drawTxt(VC, ctx, mat, c.x + c.w - 8, c.y + 9.5, matRes, `${pal.weightMedium || 550} 9px ${pal.fontSans}`, VC.hexWithAlpha(acc, 0.9), "right", "top");

      if (c.h >= 42) {
        drawTxt(VC, ctx, pkg.isExternal ? (pkg.id === "ext:__more__" ? "external deps" : "external engine") : `${pkg.dir || "."}/`, c.x + 8, c.y + 24, c.w - 16, `${pal.weightMonoNormal || 400} 10px ${pal.fontMono}`, pal.textMuted);
      }
      if (!pkg.isExternal && c.h >= 58) {
        const subLine = c.isDocsPkg
          ? `${c.docFiles} docs · ${fmtLoc(c.docLoc)} LOC`
          : `${pkg.sourceFiles || 0} src · ${fmtLoc(pkg.sourceLoc)} LOC` + (pkg.testFiles ? ` · ${pkg.testFiles} test` : "");
        drawTxt(VC, ctx, subLine, c.x + 8, c.y + 39, c.w - 16, `${pal.weightMedium || 550} 10px ${pal.fontSans}`, pal.textMeta);
      }

      if (c.strata) {
        const st = c.strata, er = st.exportedRect, ur = st.unexportedRect;
        const eCol = POSTURE_COLORS[m]["essential-core"], uCol = POSTURE_COLORS[m]["possible-accidental"];
        VC.drawCrispRect(ctx, er.x, er.y, er.w, er.h, { fillStyle: VC.hexWithAlpha(eCol, pal.isDark ? 0.13 : 0.07), strokeStyle: VC.hexWithAlpha(eCol, 0.58), lineWidth: 1 });
        VC.drawCrispRect(ctx, ur.x, ur.y, ur.w, ur.h, { fillStyle: VC.hexWithAlpha(uCol, pal.isDark ? 0.13 : 0.07), strokeStyle: VC.hexWithAlpha(uCol, 0.65), lineWidth: 1, dash: [3, 2] });
        const expLbl = st.wrapperCount > 0 ? `Exported Kit (${st.exportedRuntime} mod · ${st.wrapperCount} shims)` : `Exported Kit (${st.exportedRuntime} mod)`;
        const unexpLbl = `Unexported Globals (${st.unexportedCount} app · ${fmtLoc(st.unexportedLoc)})`;
        drawTxt(VC, ctx, expLbl, er.x + 5, er.y + 4, er.w - 8, `${pal.weightBold || 700} 8.5px ${pal.fontSans}`, eCol);
        drawTxt(VC, ctx, unexpLbl, ur.x + 5, ur.y + 4, ur.w - 8, `${pal.weightBold || 700} 8.5px ${pal.fontSans}`, uCol);
        if (er.h >= 34) {
          if (st.wrapperCount > 0) {
            const ticks = Math.min(st.wrapperCount, Math.max(4, Math.floor((er.w - 12) / 4))), step = (er.w - 10) / Math.max(1, ticks);
            ctx.save(); ctx.fillStyle = VC.hexWithAlpha(uCol, pal.isDark ? 0.65 : 0.55);
            for (let i = 0; i < ticks; i++) ctx.fillRect(Math.round(er.x + 5 + i * step), er.y + er.h - 10, 1.8, 6);
            ctx.restore();
            if (er.h >= 44) drawTxt(VC, ctx, `${fmtLoc(st.exportedLoc)} LOC · ${st.wrapperCount} wrapper shims`, er.x + 5, er.y + 17, er.w - 10, `${pal.weightMedium || 550} 8.5px ${pal.fontSans}`, pal.textMuted);
          } else {
            drawTxt(VC, ctx, `${fmtLoc(st.exportedLoc)} LOC`, er.x + 5, er.y + 17, er.w - 10, `${pal.weightMedium || 550} 9px ${pal.fontSans}`, pal.textMuted);
          }
          drawTxt(VC, ctx, `${st.unexportedCount} browser-global scripts`, ur.x + 5, ur.y + 17, ur.w - 10, `${pal.weightMedium || 550} 8.5px ${pal.fontSans}`, pal.textMuted);
          const barMaxW = ur.w - 10 - (c.hasBottomRightPin ? 16 : 0);
          if (barMaxW > 12) {
            VC.drawCrispRect(ctx, ur.x + 5, ur.y + ur.h - 8, Math.max(8, Math.round(barMaxW * clamp(st.unexportedLoc / Math.max(1, st.exportedLoc + st.unexportedLoc), 0.14, 1))), 3, { fillStyle: VC.hexWithAlpha(uCol, 0.55), lineWidth: 0 });
          }
        }
      } else if (c.landmarks && c.landmarks.length) {
        // Internal Landmark Micro-Bars (Creative Push #4): genuine proportional density inside enclosures
        for (let i = 0; i < c.landmarks.length; i++) {
          const lm = c.landmarks[i], fCol = familyHex(lm.file, pal.isDark, acc);
          const barW = Math.max(8, Math.round(lm.w * lm.frac));
          VC.drawCrispRect(ctx, lm.x, lm.y, lm.w, lm.h, { fillStyle: VC.hexWithAlpha(pal.borderSubtle, pal.isDark ? 0.32 : 0.42), lineWidth: 0 });
          VC.drawCrispRect(ctx, lm.x, lm.y, barW, lm.h, { fillStyle: VC.hexWithAlpha(fCol, 0.16), lineWidth: 0 });
          VC.drawCrispRect(ctx, lm.x, lm.y, 2, lm.h, { fillStyle: VC.hexWithAlpha(fCol, pal.isDark ? 0.85 : 0.78), lineWidth: 0 });
          const isDocLm = lm.file && (lm.file.role === "doc" || lm.file.category === "doc");
          const lmLocVal = isDocLm ? (Number(lm.file.physicalLoc) || Number(lm.file.loc) || 0) : (Number(lm.file.loc) || 0);
          const locStr = fmtLoc(lmLocVal), locW = Math.min(34, locStr.length * 5.4 + 6);
          const midY = lm.y + lm.h * 0.5 + 0.3;
          if (lm.w >= 106) {
            drawTxt(VC, ctx, lm.file.name || "", lm.x + 6, midY, lm.w - 10 - locW, `${pal.weightMonoNormal || 400} 8.8px ${pal.fontMono}`, pal.textMeta, "left", "middle");
            drawTxt(VC, ctx, locStr, lm.x + lm.w - 3, midY, locW, `${pal.weightMonoNormal || 400} 8.5px ${pal.fontMono}`, pal.textMuted, "right", "middle");
          } else if (c.w < 96 || lm.w < 80) {
            drawTxt(VC, ctx, lm.file.name || "", lm.x + 5, midY, lm.w - 7, `${pal.weightMonoNormal || 400} 8.2px ${pal.fontMono}`, pal.textMeta, "left", "middle");
          } else {
            drawTxt(VC, ctx, `${lm.file.name || ""} · ${locStr}`, lm.x + 5, midY, lm.w - 7, `${pal.weightMonoNormal || 400} 8.5px ${pal.fontMono}`, pal.textMeta, "left", "middle");
          }
        }
      }

      if (c.privateChamber) {
        const pc = c.privateChamber, pCol = SEAM_COLORS[m]["private-piercing"];
        const rightPad = c.hasBottomRightPin ? 22 : 10;
        VC.drawCrispRect(ctx, pc.x, pc.y, pc.w, pc.h, { fillStyle: VC.hexWithAlpha(pCol, pal.isDark ? 0.14 : 0.08), strokeStyle: VC.hexWithAlpha(pCol, 0.62), lineWidth: 1, dash: [3, 2] });
        drawTxt(VC, ctx, pc.w >= 76 ? "private · _*" : "private", pc.x + 5, pc.y + pc.h * 0.5, Math.max(12, pc.w - rightPad), `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`, pCol, "left", "middle");
      }
    }

    function drawSeamArc(ctx, s, pal, opt) {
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
    }

    function drawSeamPill(ctx, x, y, w, h, lbl, col, isPriv, pal) {
      VC.drawPill(ctx, x, y, w, h, {
        radius: 3, fillStyle: pal.surfaceRaised, strokeStyle: col, lineWidth: isPriv ? 1.25 : 1,
        label: lbl, font: `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`, textColor: col, alpha: 0.96, padX: 5,
      });
    }

    const PILL_OFFSETS = [
      [0, 0], [0, -22], [0, 22], [-42, 0], [42, 0],
      [-42, -22], [42, -22], [-42, 22], [42, 22],
      [0, -44], [0, 44], [-84, 0], [84, 0],
      [-84, -22], [84, -22], [-84, 22], [84, 22],
      [-42, -44], [42, -44], [-42, 44], [42, 44],
      [-126, 0], [126, 0], [0, -66], [0, 66],
      [-126, -22], [126, -22], [-126, 22], [126, 22],
      [-84, -44], [84, -44], [-84, 44], [84, 44],
      [-168, 0], [168, 0], [-126, -44], [126, -44],
      [-126, 44], [126, 44], [0, -88], [0, 88],
      [-168, -24], [168, -24], [-168, 24], [168, 24],
      [-210, 0], [210, 0], [-210, -24], [210, -24], [-210, 24], [210, 24],
    ];

    // Shared 2D bounding-box collision solver used for BOTH resting and hover seam pills (>= 4px gap)
    function solveSeamPillBoxes(items, layout, avoidRects, hardAvoidRects) {
      const placed = [], results = [];
      const avoid = Array.isArray(avoidRects) ? avoidRects : [];
      const hardAvoid = Array.isArray(hardAvoidRects) ? hardAvoidRects : [];
      const ordered = items.slice().sort((a, b) => a.ay - b.ay || a.ax - b.ax);
      for (const it of ordered) {
        const maxX = Math.max(6, layout.w - it.pw - 6), maxY = Math.max(6, layout.h - it.ph - 6);
        let best = null, bestScore = Infinity;
        for (let oi = 0; oi < PILL_OFFSETS.length; oi++) {
          const [ox, oy] = PILL_OFFSETS[oi];
          const rx = clamp(Math.round(it.ax - it.pw * 0.5 + ox), 6, maxX);
          const ry = clamp(Math.round(it.ay - it.ph * 0.5 + oy), 6, maxY);
          const box = { x: rx, y: ry, w: it.pw, h: it.ph };
          let hardHits = 0;
          for (const p of placed) if (rectsOverlap(box, p, 4)) hardHits += 1;
          for (const h of hardAvoid) if (rectsOverlap(box, h, 4)) hardHits += 1;
          let avoidHits = 0;
          for (const a of avoid) if (rectsOverlap(box, a, 2)) avoidHits += 1;
          const distPen = Math.hypot(rx + it.pw * 0.5 - it.ax, ry + it.ph * 0.5 - it.ay) * 0.015;
          const sc = hardHits * 1000 + avoidHits * 20 + distPen;
          if (sc < bestScore) { bestScore = sc; best = box; }
          if (hardHits === 0 && avoidHits === 0) break;
        }
        placed.push(best);
        results.push({ item: it, box: best });
      }
      return results;
    }

    function paintSolvedPills(ctx, solved, pal) {
      for (const { item: it, box } of solved) {
        const cx = box.x + box.w * 0.5, cy = box.y + box.h * 0.5;
        if (Math.hypot(cx - it.ax, cy - it.ay) > 18) {
          ctx.save();
          ctx.beginPath(); ctx.moveTo(it.ax, it.ay); ctx.lineTo(cx, cy);
          ctx.strokeStyle = VC.hexWithAlpha(it.col, 0.5); ctx.lineWidth = 0.8; ctx.setLineDash([2.5, 2.5]); ctx.stroke();
          ctx.restore();
        }
        drawSeamPill(ctx, box.x, box.y, box.w, box.h, it.lbl, it.col, it.isPriv, pal);
      }
    }

    // Deduplicate identical parallel/generic hover seam pills and nudge in 2D so ZERO overlap or header occlusion occurs
    function drawHoverSeamPills(ctx, seamItems, layout, pal, avoidRects) {
      if (!seamItems.length) return;
      const m = pal.isDark ? "dark" : "light", groups = new Map(), order = [];
      const foldGeneric = seamItems.length > 3;
      for (const s of seamItems) {
        const cls = s.seam.classification || "declared-seam";
        const baseLbl = String(s.seam.label || cls);
        const isGenericDeclared = cls === "declared-seam" && /^cross-package import$/i.test(baseLbl);
        const key = (foldGeneric && (isGenericDeclared || cls === "external"))
          ? `${cls}|${baseLbl}`
          : `${s.seam.from}|${s.seam.to}|${baseLbl}`;
        let g = groups.get(key);
        if (!g) { g = { s, baseLbl, cls, count: 0, sumX: 0, sumY: 0 }; groups.set(key, g); order.push(g); }
        g.count += 1; g.sumX += s.pillX; g.sumY += s.pillY;
      }
      ctx.save();
      ctx.font = `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`;
      const ph = 17, items = order.map((g) => {
        const lbl = g.count > 1 ? `${g.baseLbl} ×${g.count}` : g.baseLbl;
        const pw = Math.min(196, Math.max(52, Math.ceil(ctx.measureText(lbl).width) + 14));
        return {
          lbl, pw, ph, col: SEAM_COLORS[m][g.cls] || SEAM_COLORS[m]["declared-seam"],
          isPriv: g.cls === "private-piercing",
          ax: g.sumX / g.count, ay: g.sumY / g.count,
        };
      });
      ctx.restore();
      const cardHeaders = (layout.cards || []).map((c) => ({ x: c.x, y: c.y, w: c.w, h: Math.min(40, c.h) }));
      const mergedAvoid = Array.isArray(avoidRects) ? avoidRects.concat(cardHeaders) : cardHeaders;
      const solved = solveSeamPillBoxes(items, layout, mergedAvoid, []);
      paintSolvedPills(ctx, solved, pal);
    }

    return {
      id: "arch_blueprint", title: "Proportional System-Boundary & Interface-Port Blueprint",
      category: "architecture", maturity: "core", badge: "Band 2", surface: "dossier", order: 1,
      layoutKey(d, s, dims) {
        const st = s || {};
        return `arch2|${objId(d)}|${((d && d.packages) || []).length}|${((d && d.seams) || []).length}|${((d && d.annotations) || []).length}|${st.selectedPackageId || ""}|${st.showReviewLens === false ? 0 : 1}|${dims.w}x${dims.h}`;
      },
      computeLayout(dossier, state, dims) {
        const d = dossier || {}, s = state || {}, rawSeams = Array.isArray(d.seams) ? d.seams : [], rawAnns = Array.isArray(d.annotations) ? d.annotations : [];
        const allFiles = Array.isArray(d.files) ? d.files : [];
        const filesByPath = new Map(allFiles.map((f) => [f.path, f]));
        const filesByPkg = new Map();
        for (const f of allFiles) {
          if (!f || !f.packageId) continue;
          if (!filesByPkg.has(f.packageId)) filesByPkg.set(f.packageId, []);
          filesByPkg.get(f.packageId).push(f);
        }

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

        // Resolve docs-package mass for every package (P0 #6 + docLoc > sourceLoc rule)
        const enrichItem = (pkg, rank) => {
          const pFiles = filesByPkg.get(pkg.id) || [];
          const pDocs = pFiles.filter((f) => f.role === "doc" || f.category === "doc");
          const hasNoSrc = (Number(pkg.sourceFiles) || 0) === 0;
          const srcLoc = Number(pkg.sourceLoc) || 0;
          const rawDF = Number(pkg.docFiles) || 0, rawDL = Number(pkg.docLoc) || 0;
          const fbDF = pDocs.length, fbDL = pDocs.reduce((a, f) => a + (Number(f.loc) || 0), 0);
          const resolvedDF = rawDF > 0 ? rawDF : fbDF;
          const resolvedDL = rawDL > 0 ? rawDL : fbDL;
          const isDocsPkg = !pkg.isExternal && (
            pkg.ecosystem === "docs" ||
            (hasNoSrc && (resolvedDF > 0 || resolvedDL > 0)) ||
            (resolvedDF > (Number(pkg.sourceFiles) || 0) && resolvedDL > srcLoc * 2)
          );
          const docFiles = resolvedDF > 0 ? resolvedDF : (Number(pkg.sourceFiles) || 0);
          const docLoc = resolvedDL > 0 ? resolvedDL : srcLoc;
          const hasStrata = !pkg.isExternal && (pkg.exportedFiles || []).length > 0 && (pkg.unexportedFiles || []).length > 0;
          return { pkg, rank, isDocsPkg, docFiles, docLoc, hasStrata, pFiles };
        };

        const top = [], bot = [], cmp = (a, b) => a.rank - b.rank || String(a.pkg.id).localeCompare(String(b.pkg.id));
        for (const n of rawNodes) { const t = archTier(n); (t.row === 0 ? top : bot).push(enrichItem(n, t.rank)); }
        top.sort(cmp); bot.sort(cmp);
        if (!top.length && bot.length) top.push(...bot.splice(0, Math.ceil(bot.length / 2)));
        while (top.length > Math.max(4, Math.ceil(rawNodes.length * 0.6))) bot.unshift(top.pop());

        // Narrow-viewport & high-cardinality wrapping: keep desktop enclosures legible (>=130px) by wrapping into 3+ balanced rows
        const padX = dims.w < 440 ? 10 : 24;
        const minCardW = dims.w >= 760 ? 130 : 90;
        const maxPerRow = Math.max(1, Math.floor((dims.w - padX * 2) / minCardW));
        let rows = bot.length ? [top, bot] : top.length ? [top] : [];
        if (rows.some((r) => dims.w < r.length * minCardW + padX * 2)) {
          const flat = top.concat(bot);
          const numRows = Math.max(1, Math.ceil(flat.length / maxPerRow));
          const baseSz = Math.floor(flat.length / numRows), rem = flat.length % numRows;
          rows = [];
          let cursor = 0;
          for (let ri = 0; ri < numRows; ri++) {
            const sz = baseSz + (ri < rem ? 1 : 0);
            if (sz > 0) rows.push(flat.slice(cursor, cursor + sz));
            cursor += sz;
          }
        }

        const privTargets = new Set(rawSeams.filter((sm) => sm.classification === "private-piercing").map((sm) => extAlias.get(sm.to) || sm.to));
        const topPad = dims.h < 300 ? 16 : 52, botPad = dims.h < 300 ? 14 : (rows.length >= 2 && rawSeams.length >= 8 ? 44 : 26);
        const rowGap = rows.length <= 1 ? 0 : rows.length === 2 && dims.h >= 320 ? 82 : Math.max(16, Math.min(48, Math.round((dims.h - topPad - botPad) * 0.16 / Math.max(1, rows.length - 1))));
        const availH = Math.max(48 * rows.length, dims.h - topPad - botPad - rowGap * Math.max(0, rows.length - 1));
        const rowH = rows.length === 1
          ? [Math.min(220, availH)]
          : rows.length === 2
            ? [Math.round(availH * 0.58), availH - Math.round(availH * 0.58)]
            : rows.map((_, ri) => {
              const base = Math.floor(availH / rows.length);
              return ri === 0 ? base + (availH - base * rows.length) : base;
            });

        const cards = [], cardById = new Map();
        let curY = topPad;
        rows.forEach((items, rIdx) => {
          const n = Math.max(1, items.length);
          const colGap = dims.w < 440 ? 8 : n > 6 ? 10 : 18;
          const usableW = Math.max(n * 16, dims.w - padX * 2 - colGap * (n - 1));
          const widths = distributeWidths(items, usableW, dims.w < 440 ? 64 : n > 5 ? 92 : 118);
          const rowTotalW = widths.reduce((a, b) => a + b, 0) + colGap * (n - 1);
          let cx = Math.max(padX, Math.floor((dims.w - rowTotalW) * 0.5));
          const y = curY, h = rowH[rIdx];
          items.forEach((item, cIdx) => {
            const pkg = item.pkg;
            const maxAllowedW = Math.max(16, dims.w - padX - cx);
            const w = Math.min(widths[cIdx], maxAllowedW);
            const exp = pkg.exportedFiles || [], unexp = pkg.unexportedFiles || [];
            let strata = null, privateChamber = null;
            if (exp.length > 0 && unexp.length > 0 && h >= 92 && w >= 150) {
              const sumLoc = (arr) => arr.reduce((a, p) => a + ((filesByPath.get(p) || {}).loc || 0), 0);
              const expLoc = sumLoc(exp), unexpLoc = sumLoc(unexp), sy = y + Math.max(56, Math.round(h * 0.44)), sh = Math.max(30, y + h - sy - 8), innerW = w - 16;
              const expW = Math.round((innerW - 6) * clamp((expLoc + 400) / Math.max(1, expLoc + unexpLoc + 800), 0.45, 0.54));
              const isWrap = (p) => !!(filesByPath.get(p) || {}).isWrapper;
              const exportedRuntime = exp.filter((p) => !isWrap(p)).length;
              const wrapperCount = Number(pkg.wrapperFiles) || exp.filter(isWrap).length;
              strata = {
                exportedRect: { x: Math.round(cx + 8), y: sy, w: expW, h: sh },
                unexportedRect: { x: Math.round(cx + 8 + expW + 6), y: sy, w: innerW - 6 - expW, h: sh },
                exportedRuntime, wrapperCount, unexportedCount: unexp.length, exportedLoc: expLoc, unexportedLoc: unexpLoc,
              };
            } else if (privTargets.has(pkg.id) && h >= 78 && w >= 104) {
              const cw = clamp(Math.round(w * 0.56), 66, Math.max(66, w - 16)), ch = clamp(Math.round(h * 0.22), 20, 26);
              privateChamber = { x: cx + w - cw - 8, y: y + h - ch - 7, w: cw, h: ch };
            }
            const card = {
              pkg, row: rIdx, col: cIdx, x: cx, y, w, h, strata, privateChamber,
              isDocsPkg: item.isDocsPkg, docFiles: item.docFiles, docLoc: item.docLoc,
              domColorLight: pkg.isExternal ? null : dominantPkgHex(item.pFiles, false),
              domColorDark: pkg.isExternal ? null : dominantPkgHex(item.pFiles, true),
              pFiles: item.pFiles, landmarks: [], hasBottomRightPin: false,
            };
            cards.push(card); cardById.set(pkg.id, card); cx += w + colGap;
          });
          curY += h + rowGap;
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

        const seams = [], labeledPairs = new Set();
        let shownMoreExtPill = false;
        for (const sm of normSeams) {
          const src = cardById.get(sm.from), tgt = cardById.get(sm.to), k = sm.from < sm.to ? `${sm.from}||${sm.to}` : `${sm.to}||${sm.from}`;
          const grp = buckets.get(k), slot = grp.indexOf(sm), shift = (slot - (grp.length - 1) * 0.5) * 16;
          const isPriv = sm.classification === "private-piercing", isClean = sm.classification === "clean-piercing";
          const isMoreExt = sm.from === "ext:__more__" || sm.to === "ext:__more__";
          let x0, y0, x1, y1, curvature, breachX = null, breachY = null;
          if (src.row === tgt.row) {
            const goR = tgt.x >= src.x, useBot = isPriv ? true : isClean ? false : slot % 2 === 1;
            x0 = clamp(src.x + src.w * (goR ? 0.68 : 0.32) + shift * 0.45, src.x + 10, src.x + src.w - 10);
            x1 = tgt.privateChamber && isPriv ? tgt.privateChamber.x + tgt.privateChamber.w * 0.62 : clamp(tgt.x + tgt.w * (goR ? 0.32 : 0.68) + shift * 0.45, tgt.x + 10, tgt.x + tgt.w - 10);
            y0 = useBot ? src.y + src.h : src.y; y1 = useBot ? tgt.y + tgt.h : tgt.y;
            curvature = (useBot ? 1 : -1) * (goR ? 1 : -1) * (0.16 + Math.min(0.14, Math.abs(tgt.col - src.col) * 0.045) + Math.floor(slot / 2) * 0.07);
            if (isPriv && tgt.privateChamber) { breachX = x1; breachY = tgt.privateChamber.y + tgt.privateChamber.h * 0.58; }
          } else {
            const down = tgt.row > src.row;
            x0 = clamp(src.x + src.w * 0.5 + shift, src.x + 10, src.x + src.w - 10);
            x1 = tgt.privateChamber && isPriv ? tgt.privateChamber.x + tgt.privateChamber.w * 0.5 : clamp(tgt.x + tgt.w * 0.5 + shift, tgt.x + 10, tgt.x + tgt.w - 10);
            y0 = down ? src.y + src.h : src.y; y1 = down ? tgt.y : tgt.y + tgt.h;
            curvature = (slot % 2 === 0 ? 1 : -1) * (0.11 + slot * 0.05);
            if (isPriv && tgt.privateChamber) { breachX = x1; breachY = tgt.privateChamber.y + tgt.privateChamber.h * 0.5; }
          }
          const maxOffset = src.row === tgt.row ? 36 : 42, q = quadControl(x0, y0, x1, y1, curvature, maxOffset);
          let isKey = (isPriv || isClean || sm.classification === "external") && !labeledPairs.has(`${k}:${sm.classification}`);
          if (isKey && isMoreExt) {
            if (shownMoreExtPill) isKey = false;
            else shownMoreExtPill = true;
          }
          if (isKey) labeledPairs.add(`${k}:${sm.classification}`);
          const baseLbl = shortSeamLabel(sm);
          const estW = Math.min(196, Math.max(52, Math.ceil(baseLbl.length * 6.2) + 14));
          seams.push({
            seam: sm, src, tgt, x0, y0, x1, y1, breachX, breachY, curvature, maxOffset, ...q,
            pillX: clamp(q.midX, estW * 0.5 + 8, Math.max(estW * 0.5 + 8, dims.w - estW * 0.5 - 8)),
            pillY: clamp(q.midY, 14, Math.max(14, dims.h - 14)),
            pillW: estW, pillH: 17, pillBox: null, restPillLabel: baseLbl, showPill: isKey, canvasW: dims.w,
          });
        }

        // Deduplicate identical resting private-piercing labels when >2 seams crowd the same vertical band
        const seamAnnTargets = new Set();
        for (const ann of rawAnns) if (ann && ann.scope === "seam") {
          for (const tp of ann.targets || []) if (tp) seamAnnTargets.add(tp);
        }
        const privByLabel = new Map();
        for (const se of seams) {
          if (!se.showPill || se.seam.classification !== "private-piercing") continue;
          const lbl = se.restPillLabel;
          if (!privByLabel.has(lbl)) privByLabel.set(lbl, []);
          privByLabel.get(lbl).push(se);
        }
        for (const [lbl, list] of privByLabel.entries()) {
          if (list.length <= 2) continue;
          const byY = list.slice().sort((a, b) => a.midY - b.midY || a.midX - b.midX);
          const clusters = [];
          for (const se of byY) {
            const cur = clusters[clusters.length - 1];
            if (cur && Math.abs(se.midY - cur[0].midY) <= 52) cur.push(se);
            else clusters.push([se]);
          }
          for (const cl of clusters) {
            if (cl.length <= 2) continue;
            const byX = cl.slice().sort((a, b) => a.midX - b.midX);
            const medX = byX[Math.floor(byX.length * 0.5)].midX;
            let rep = byX[Math.floor(byX.length * 0.5)];
            let bestRepScore = -Infinity;
            for (const cand of byX) {
              const annHit = (cand.seam.files || []).some((fp) => seamAnnTargets.has(fp)) ? 100 : 0;
              const sc = annHit - Math.abs(cand.midX - medX) * 0.1;
              if (sc > bestRepScore) { bestRepScore = sc; rep = cand; }
            }
            rep.restPillLabel = `${lbl} ×${cl.length}`;
            rep.pillW = Math.min(196, Math.max(52, Math.ceil(rep.restPillLabel.length * 6.2) + 14));
            for (const other of cl) if (other !== rep) other.showPill = false;
          }
        }

        // Deduplicate resting external-dependency pills per unique target (e.g. 11 crates -> anyhow collapses to "anyhow ×11")
        const extByTarget = new Map();
        for (const se of seams) {
          if (!se.showPill || se.seam.classification !== "external") continue;
          const tgtId = se.tgt && se.tgt.pkg ? se.tgt.pkg.id : se.seam.to;
          if (!extByTarget.has(tgtId)) extByTarget.set(tgtId, []);
          extByTarget.get(tgtId).push(se);
        }
        for (const [tgtId, list] of extByTarget.entries()) {
          if (list.length <= 1) continue;
          const byX = list.slice().sort((a, b) => a.midX - b.midX);
          const rep = byX[Math.floor(byX.length * 0.5)];
          if (tgtId !== "ext:__more__") {
            rep.restPillLabel = `${rep.restPillLabel} ×${list.length}`;
            rep.pillW = Math.min(196, Math.max(52, Math.ceil(rep.restPillLabel.length * 6.2) + 14));
          }
          for (const other of list) if (other !== rep) other.showPill = false;
        }

        // First solve resting seam pills in 2D avoiding cards (so seam pins & hitTest share the solved geometry)
        const preRestItems = seams.filter((se) => se.showPill).map((se) => ({
          lbl: se.restPillLabel, pw: se.pillW, ph: 17, col: "#0277bd",
          isPriv: se.seam.classification === "private-piercing",
          ax: se.midX, ay: se.midY, seamRef: se,
        }));
        const preSolvedPills = solveSeamPillBoxes(preRestItems, { w: dims.w, h: dims.h }, cards, []);
        for (const { item, box } of preSolvedPills) {
          item.seamRef.pillX = box.x + box.w * 0.5;
          item.seamRef.pillY = box.y + box.h * 0.5;
          item.seamRef.pillW = box.w;
          item.seamRef.pillH = box.h;
          item.seamRef.pillBox = box;
        }
        const restPillBoxes = preSolvedPills.map((r) => r.box);

        // Uneven Spatial Review Lens: quiet circled numeral badges ONLY on 3–5 targeted places
        // Card pins parked cleanly at bottom-right corner (c.x + c.w - 13, c.y + c.h - 13), away from top-right maturity label
        const showReviewLens = s.showReviewLens !== false, pins = [], pinnedCards = new Set(), pinnedSeams = new Set();
        const addPin = (ann, annIndex, kind, targetObj, x, y, avoidPills) => {
          const trySpots = [[x, y]];
          if (avoidPills && kind === "seam" && targetObj && targetObj.showPill && targetObj.pillBox) {
            const b = targetObj.pillBox;
            trySpots.push(
              [b.x - 13, b.y + b.h * 0.5],
              [b.x + b.w + 13, b.y + b.h * 0.5],
              [b.x + b.w * 0.5, b.y - 13],
              [b.x + b.w * 0.5, b.y + b.h + 13],
              [b.x - 13, b.y - 11],
              [b.x + b.w + 13, b.y - 11],
              [b.x - 13, b.y + b.h + 11],
              [b.x + b.w + 13, b.y + b.h + 11],
              [targetObj.midX, targetObj.midY - 18],
              [targetObj.midX, targetObj.midY + 18]
            );
          } else {
            trySpots.push([x - 20, y], [x + 20, y], [x, y - 20], [x, y + 20]);
          }
          let chosenX = clamp(x, 12, Math.max(12, dims.w - 12)), chosenY = clamp(y, 12, Math.max(12, dims.h - 12));
          let bestPen = Infinity;
          for (const [cx, cy] of trySpots) {
            const px = clamp(cx, 12, Math.max(12, dims.w - 12)), py = clamp(cy, 12, Math.max(12, dims.h - 12));
            const pBox = { x: px - 9, y: py - 9, w: 18, h: 18 };
            let pen = 0;
            for (const prev of pins) if (Math.hypot(px - prev.x, py - prev.y) < 20) pen += 1000;
            if (avoidPills) for (const pb of restPillBoxes) if (rectsOverlap(pBox, pb, 4)) pen += 500;
            pen += Math.hypot(px - x, py - y) * 0.05;
            if (pen < bestPen) { bestPen = pen; chosenX = px; chosenY = py; }
            if (pen < 10) break;
          }
          pins.push({ annotation: ann, annIndex, kind, seam: kind === "seam" ? targetObj : null, card: kind === "package" ? targetObj : null, file: (ann.targets || []).map((tp) => filesByPath.get(tp)).find(Boolean) || null, x: chosenX, y: chosenY });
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
                if (se.showPill) sc += 1;
                if (sc > bestSc) { bestSc = sc; best = se; }
              }
              if (best) {
                pinnedSeams.add(best.seam.id);
                const bx = best.showPill && best.pillBox ? best.pillBox.x - 13 : best.midX;
                const by = best.showPill && best.pillBox ? best.pillBox.y + best.pillBox.h * 0.5 : best.midY;
                addPin(ann, i + 1, "seam", best, bx, by, true);
              }
            } else if (mode === "package" || ((ann.posture === "boundary-friction" || ann.posture === "verification-gap") && (ann.packages || []).length === 1)) {
              const card = (ann.packages || []).map((pid) => cardById.get(pid)).find((c) => c && !pinnedCards.has(c.pkg.id));
              if (card) {
                pinnedCards.add(card.pkg.id);
                card.hasBottomRightPin = true;
                addPin(ann, i + 1, "package", card, card.x + card.w - 13, card.y + card.h - 13, false);
              }
            }
          }
        }

        // Compute internal landmark micro-bars for every non-external, non-strata enclosure with vertical room
        const RE_NON_CODE_FAM = /^(?:css|scss|less|html|svg|json|jsonl|yaml|toml|markdown|text)$/i;
        const RE_NON_CODE_EXT = /\.(?:css|scss|less|html|svg|md|markdown|json|jsonl|ya?ml|toml)$/i;
        const landmarkTier = (f, isDocsPkg) => {
          if (isDocsPkg) {
            if (f.role === "doc" || f.category === "doc") return 0;
            if (f.role === "authored-source") return 1;
            return 2;
          }
          const isAuthored = f.role === "authored-source";
          const isCodeCat = f.category === "code";
          const isStyleOrData = RE_NON_CODE_FAM.test(String(f.family || "")) || RE_NON_CODE_EXT.test(String(f.name || ""));
          if (isAuthored && isCodeCat && !isStyleOrData) return 0;
          if (isAuthored && isCodeCat) return 1;
          if (isAuthored) return 2;
          if (f.role === "doc") return 3;
          return 4;
        };
        for (const c of cards) {
          if (c.pkg.isExternal || c.strata || c.h < 92 || c.w < 68) continue;
          let cand = c.pFiles.filter((f) => f && (f.role === "authored-source" || f.role === "doc"));
          if (!cand.length) cand = c.pFiles.filter((f) => f && f.role !== "test" && f.role !== "generated-harness" && f.role !== "fixture");
          if (!cand.length) continue;
          const isDocsLandmarkPkg = !!c.isDocsPkg || (Number(c.pkg.sourceFiles) || 0) === 0;
          const lmLoc = (f) => ((f.role === "doc" || f.category === "doc") ? (Number(f.physicalLoc) || Number(f.loc) || 0) : (Number(f.loc) || 0));
          cand = cand.slice().sort((a, b) =>
            landmarkTier(a, isDocsLandmarkPkg) - landmarkTier(b, isDocsLandmarkPkg) ||
            lmLoc(b) - lmLoc(a) ||
            String(a.name || "").localeCompare(String(b.name || ""))
          );
          const lzTop = c.y + 55;
          const lzBot = c.privateChamber ? c.privateChamber.y - 5 : c.y + c.h - 7;
          const availLzH = lzBot - lzTop;
          const gap = 3, minBarH = 11;
          const maxRows = Math.min(4, cand.length, Math.floor((availLzH + gap) / (minBarH + gap)));
          if (maxRows < 1) continue;
          const barH = clamp(Math.floor((availLzH - (maxRows - 1) * gap) / maxRows), minBarH, 15);
          const topFiles = cand.slice(0, maxRows);
          const maxLoc = Math.max(1, ...topFiles.map(lmLoc));
          const stackH = maxRows * barH + (maxRows - 1) * gap;
          // Anchor smoothly toward lower half of available interior space
          const startY = Math.round(lzTop + Math.max(0, (availLzH - stackH) * 0.55));
          const sidePad = c.w < 96 ? 6 : 8;
          for (let li = 0; li < topFiles.length; li++) {
            const f = topFiles[li], ly = startY + li * (barH + gap);
            if (ly + barH > lzBot + 1) break;
            const hitsPin = showReviewLens && c.hasBottomRightPin && (ly + barH >= c.y + c.h - 24);
            const lw = Math.max(24, c.w - sidePad * 2 - (hitsPin ? 20 : 0));
            c.landmarks.push({
              file: f, x: c.x + sidePad, y: ly, w: lw, h: barH,
              frac: clamp(lmLoc(f) / maxLoc, 0.14, 1),
            });
          }
        }

        return {
          w: dims.w, h: dims.h, cards, cardById, seams, pins, showReviewLens,
          annById: new Map(rawAnns.map((a, idx) => [a.id, { ann: a, annIndex: idx + 1 }])),
          selectedPackageId: s.selectedPackageId || null,
        };
      },
      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal), m = pal.isDark ? "dark" : "light";
        VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, lineWidth: 0 });
        if (!layout.cards.length) { drawTxt(VC, ctx, "No packages discovered for architecture blueprint.", layout.w * 0.5, layout.h * 0.5, Math.max(40, layout.w - 40), `${pal.weightMedium || 550} 12px ${pal.fontSans}`, pal.textMuted, "center", "middle"); return; }
        // Paint multi-row jump arcs (e.g. Row 1 -> Row 3 externals) behind middle-row enclosures at rest so they never strike through card text
        for (const s of layout.seams) if (Math.abs(s.src.row - s.tgt.row) >= 2) drawSeamArc(ctx, s, pal, { alpha: 0.34 });
        for (const c of layout.cards) drawCard(ctx, c, pal, null, 1);
        for (const s of layout.seams) if (Math.abs(s.src.row - s.tgt.row) < 2) drawSeamArc(ctx, s, pal, null);
        // Paint resting key seam pills AFTER all seam arcs with the same 2D collision solver (>= 4px gap, zero pin overlap)
        ctx.save(); ctx.font = `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`;
        const restItems = [];
        for (const s of layout.seams) if (s.showPill) {
          const cls = s.seam.classification || "declared-seam", col = SEAM_COLORS[m][cls] || SEAM_COLORS[m]["declared-seam"];
          const lbl = s.restPillLabel || shortSeamLabel(s.seam);
          const pw = Math.min(196, Math.max(52, Math.ceil(ctx.measureText(lbl).width) + 14));
          restItems.push({ lbl, pw, ph: 17, col, isPriv: cls === "private-piercing", ax: s.midX, ay: s.midY, seamRef: s });
        }
        ctx.restore();
        const pinAvoid = layout.showReviewLens ? layout.pins.map((p) => ({ x: p.x - 9.5, y: p.y - 9.5, w: 19, h: 19 })) : [];
        const solvedRest = solveSeamPillBoxes(restItems, layout, layout.cards, pinAvoid);
        for (const { item, box } of solvedRest) {
          item.seamRef.pillX = box.x + box.w * 0.5;
          item.seamRef.pillY = box.y + box.h * 0.5;
          item.seamRef.pillW = box.w;
          item.seamRef.pillH = box.h;
          item.seamRef.pillBox = box;
        }
        paintSolvedPills(ctx, solvedRest, pal);
        if (layout.showReviewLens) for (const pin of layout.pins) drawNumBadge(VC, ctx, pin.x, pin.y, pin.annIndex, postureHex(pin.annotation.posture, pal.isDark), pal, false, 7.5);
      },
      paintOverlay(ctx, layout, hover, rawPal) {
        const pal = normPal(rawPal);
        const ptrAnnId = hover && hover.type === "annotation" && hover.annotation ? hover.annotation.id : null;
        const ptrSeam = hover && hover.type === "seam" && hover.seam ? hover.seam : null;
        const ptrPkgId = hover && hover.type === "package" && hover.pkg ? hover.pkg.id : null;
        const extAnnId = hover && hover.hoveredAnnotationId ? hover.hoveredAnnotationId : null;
        const extPkgId = hover && hover.hoveredPackageId ? hover.hoveredPackageId : null;
        const effAnnId = ptrAnnId || (!ptrSeam && !ptrPkgId ? extAnnId : null);
        const effPkgId = ptrPkgId || (!effAnnId && !ptrSeam ? extPkgId : null);

        if (effAnnId) {
          const pin = layout.pins.find((p) => p.annotation.id === effAnnId);
          const ann = pin ? pin.annotation : (layout.annById.get(effAnnId) || {}).ann;
          if (ann) {
            const pCol = postureHex(ann.posture, pal.isDark);
            VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, alpha: 0.46, lineWidth: 0 });
            const hlSeams = [];
            if (pin && pin.seam) {
              drawCard(ctx, pin.seam.src, pal, pCol, 1.8);
              drawCard(ctx, pin.seam.tgt, pal, pCol, 1.8);
              hlSeams.push(pin.seam);
            } else {
              const pkgSet = new Set(ann.packages || []);
              for (const pid of pkgSet) { const c = layout.cardById.get(pid); if (c) drawCard(ctx, c, pal, pCol, 2); }
              if (ann.scope === "seam") {
                for (const s of layout.seams) if (pkgSet.has(s.seam.from) && pkgSet.has(s.seam.to)) hlSeams.push(s);
              }
            }
            for (const s of hlSeams) drawSeamArc(ctx, s, pal, { alpha: 1, lineWidth: 2.5, arrowSize: 8 });
            drawHoverSeamPills(ctx, hlSeams, layout, pal, []);
            if (pin) drawNumBadge(VC, ctx, pin.x, pin.y, pin.annIndex, pCol, pal, true, 9.2);
          }
        } else if (ptrSeam) {
          const hit = layout.seams.find((s) => s.seam.id === ptrSeam.id);
          if (hit) {
            VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, alpha: 0.44, lineWidth: 0 });
            drawCard(ctx, hit.src, pal, VC.hoverColor(cardAccent(hit.src, pal), pal.isDark), 2);
            drawCard(ctx, hit.tgt, pal, VC.hoverColor(cardAccent(hit.tgt, pal), pal.isDark), 2);
            drawSeamArc(ctx, hit, pal, { alpha: 1, lineWidth: 2.6, arrowSize: 8.5 });
            drawHoverSeamPills(ctx, [hit], layout, pal, []);
          }
        } else if (effPkgId && layout.cardById.has(effPkgId)) {
          const card = layout.cardById.get(effPkgId), peers = new Set(), hlSeams = [];
          VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, alpha: 0.44, lineWidth: 0 });
          for (const s of layout.seams) if (s.seam.from === effPkgId || s.seam.to === effPkgId) { peers.add(s.seam.from); peers.add(s.seam.to); hlSeams.push(s); }
          for (const pid of peers) if (pid !== effPkgId) { const pc = layout.cardById.get(pid); if (pc) drawCard(ctx, pc, pal, cardAccent(pc, pal), 1.5); }
          const hCol = VC.hoverColor(cardAccent(card, pal), pal.isDark);
          drawCard(ctx, card, pal, hCol, 2);
          VC.drawCrispRect(ctx, card.x, card.y, card.w, card.h, { fillStyle: VC.hexWithAlpha(hCol, pal.isDark ? 0.14 : 0.08), lineWidth: 0 });
          for (const s of hlSeams) drawSeamArc(ctx, s, pal, { alpha: 0.98, lineWidth: 2.2, arrowSize: 7.5 });
          drawHoverSeamPills(ctx, hlSeams, layout, pal, [{ x: card.x, y: card.y, w: card.w, h: Math.min(48, card.h) }]);
        }

        if (layout.selectedPackageId && layout.cardById.has(layout.selectedPackageId)) {
          const sc = layout.cardById.get(layout.selectedPackageId);
          VC.drawCrispRect(ctx, sc.x - 2, sc.y - 2, sc.w + 4, sc.h + 4, { strokeStyle: VC.hoverColor(cardAccent(sc, pal), pal.isDark), lineWidth: 2 });
        }
      },
      hitTest(layout, x, y) {
        if (!layout || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        if (layout.showReviewLens) {
          for (let i = layout.pins.length - 1; i >= 0; i--) {
            const p = layout.pins[i];
            if (Math.hypot(x - p.x, y - p.y) <= 12) return { type: "annotation", annotation: p.annotation, annIndex: p.annIndex, x: p.x, y: p.y, file: p.file };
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

  function isCycleAnnotation(ann) {
    if (!ann || typeof ann !== "object") return false;
    const id = String(ann.id || "");
    if (id === "code-cycles" || id === "h-code-cycles") return true;
    if (/doc[-_\s]?loop|doc[-_\s]?link/i.test(id)) return false;
    const text = `${id} ${String(ann.title || "")}`;
    if (/\b0\s+(?:code\s+)?cycles?\b/i.test(text)) return false;
    return /cycle|scc/i.test(text);
  }

  function pointInBox(px, py, box, pad) {
    if (!box) return false;
    const p = pad || 0;
    return px >= box.x - p && px <= box.x + box.w + p && py >= box.y - p && py <= box.y + box.h + p;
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
      const o = opts || {}, r = o.radius || pt.r, x = pt.x, y = pt.y, shape = pt.shape, ghost = !!o.outlineOnly;
      ctx.save();
      if (o.alpha != null) ctx.globalAlpha = o.alpha;
      if (ghost && typeof ctx.setLineDash === "function") ctx.setLineDash([2, 2]);
      if (shape === "diamond") {
        ctx.beginPath(); ctx.moveTo(x, y - r * 1.18); ctx.lineTo(x + r * 0.84, y); ctx.lineTo(x, y + r * 1.18); ctx.lineTo(x - r * 0.84, y); ctx.closePath();
        ctx.strokeStyle = col; ctx.lineWidth = ghost ? 1.0 : (o.highlight ? 1.8 : 1.3);
        if (!ghost) { ctx.fillStyle = VC.hexWithAlpha(col, o.highlight ? 0.45 : pal.isDark ? 0.26 : 0.2); ctx.fill(); }
        ctx.stroke();
      } else if (shape === "page") {
        const w = r * 1.55, h = r * 1.88, f = Math.max(2.2, r * 0.55), x0 = x - w * 0.5, y0 = y - h * 0.5;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + w - f, y0); ctx.lineTo(x0 + w, y0 + f); ctx.lineTo(x0 + w, y0 + h); ctx.lineTo(x0, y0 + h); ctx.closePath();
        ctx.strokeStyle = col; ctx.lineWidth = ghost ? 0.95 : (o.highlight ? 1.7 : 1.2);
        if (!ghost) { ctx.fillStyle = VC.hexWithAlpha(col, o.highlight ? 0.4 : pal.isDark ? 0.22 : 0.16); ctx.fill(); }
        ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x0 + w - f, y0); ctx.lineTo(x0 + w - f, y0 + f); ctx.lineTo(x0 + w, y0 + f); ctx.stroke();
      } else if (shape === "triangle") {
        ctx.beginPath(); ctx.moveTo(x, y - r * 1.15); ctx.lineTo(x + r * 1.05, y + r * 0.86); ctx.lineTo(x - r * 1.05, y + r * 0.86); ctx.closePath();
        if (!ghost) { ctx.fillStyle = VC.hexWithAlpha(col, o.highlight ? 0.96 : 0.82); ctx.fill(); }
        ctx.strokeStyle = ghost ? col : (o.highlight ? pal.text : pal.surface); ctx.lineWidth = ghost ? 1.0 : (o.highlight ? 1.4 : 0.85);
        ctx.stroke();
      } else if (shape === "square") {
        const s = r * 1.62;
        ctx.strokeStyle = col; ctx.lineWidth = ghost ? 1.0 : (o.highlight ? 1.85 : 1.35);
        if (!ghost) { ctx.fillStyle = VC.hexWithAlpha(col, o.highlight ? 0.42 : pal.isDark ? 0.24 : 0.18); ctx.fillRect(x - s * 0.5, y - s * 0.5, s, s); }
        ctx.strokeRect(x - s * 0.5, y - s * 0.5, s, s);
      } else {
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
        if (!ghost) { ctx.fillStyle = VC.hexWithAlpha(col, o.highlight ? 0.98 : 0.86); ctx.fill(); }
        ctx.strokeStyle = ghost ? col : (o.highlight ? pal.text : pal.surface); ctx.lineWidth = ghost ? 1.0 : (o.highlight ? 1.4 : 0.85);
        ctx.stroke();
      }
      if (ghost && typeof ctx.setLineDash === "function") ctx.setLineDash([]);
      if (o.ring) {
        ctx.beginPath(); ctx.arc(x, y, r + 4.5, 0, Math.PI * 2);
        ctx.strokeStyle = o.ringColor || col; ctx.lineWidth = 1.6; ctx.stroke();
      }
      ctx.restore();
    }

    function focalPriority(item, seenBoundaryFriction) {
      const pos = item.annotation.posture;
      if (item.kind === "anchor" && pos === "essential-core") return 100;
      if (item.kind === "anchor" && pos === "possible-accidental") return 90;
      if (pos === "boundary-friction") return seenBoundaryFriction ? 55 : (item.annotation.scope === "seam" ? 86 : 82);
      if (pos === "clean-piercing") return 46;
      if (pos === "possible-accidental") return 40;
      if (pos === "verification-gap" || pos === "transitional-overlap") return 30;
      return 20;
    }

    function drawRestingAnnotation(ctx, item, pal) {
      const col = postureHex(item.annotation.posture, pal.isDark);
      ctx.save();
      if (item.kind === "anchor") {
        // Whisper-soft concentric anchor halo at rest (r + 5px, alpha 0.24, NO thick dashed fence)
        ctx.beginPath(); ctx.arc(item.cx, item.cy, item.haloR, 0, Math.PI * 2);
        ctx.strokeStyle = VC.hexWithAlpha(col, 0.24); ctx.lineWidth = 1.15; ctx.stroke();
      } else if (item.kind === "local_cluster") {
        // Tight local cluster: ultra-soft 5% fill + delicate dashed hairline perimeter
        ctx.fillStyle = VC.hexWithAlpha(col, 0.05);
        ctx.strokeStyle = VC.hexWithAlpha(col, pal.isDark ? 0.48 : 0.42);
        ctx.lineWidth = 0.85; ctx.setLineDash([3.5, 3]);
        if (item.subKind === "capsule") { traceCapsule(ctx, item.capA, item.capB, item.capR); ctx.fill(); ctx.stroke(); }
        else if (item.poly.length >= 3) { traceSmoothPoly(ctx, item.poly); ctx.fill(); ctx.stroke(); }
        ctx.setLineDash([]);
      }
      // Dispersed constellations draw ZERO hulls and ZERO capsules at rest — only quiet numeral pin (+ optional focal label)
      if (item.leaderFrom && item.leaderTo) {
        ctx.beginPath(); ctx.moveTo(item.leaderFrom.x, item.leaderFrom.y); ctx.lineTo(item.leaderTo.x, item.leaderTo.y);
        ctx.strokeStyle = VC.hexWithAlpha(col, pal.isDark ? 0.46 : 0.38); ctx.lineWidth = 0.75; ctx.stroke();
      }
      ctx.restore();

      drawNumBadge(VC, ctx, item.badgeX, item.badgeY, item.annIndex, col, pal, false, 7.5);

      if (item.showLabel && item.labelText) {
        const lx = item.labelLeft ? item.badgeX - 10 : item.badgeX + 10;
        ctx.save(); ctx.font = `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`;
        const txt = VC.truncateLabel(ctx, item.labelText, item.labelW);
        const tw = Math.ceil(ctx.measureText(txt).width) + 8, rx = item.labelLeft ? lx - tw : lx;
        item.labelBox = { x: rx, y: item.badgeY - 8, w: tw, h: 16 };
        VC.drawCrispRect(ctx, rx, item.badgeY - 8, tw, 16, {
          fillStyle: VC.hexWithAlpha(pal.surfaceRaised, 0.90),
          strokeStyle: VC.hexWithAlpha(col, 0.34), lineWidth: 0.75,
        });
        ctx.fillStyle = pal.text; ctx.textAlign = item.labelLeft ? "right" : "left"; ctx.textBaseline = "middle";
        ctx.fillText(txt, item.labelLeft ? lx - 4 : lx + 4, item.badgeY + 0.3);
        ctx.restore();
      }
    }

    function drawActiveConstellation(ctx, item, layout, pal, opts) {
      const o = opts || {}, col = postureHex(item.annotation.posture, pal.isDark);
      const { padL, padT, plotW, plotH } = layout;

      ctx.save();
      if (item.kind === "anchor") {
        ctx.beginPath(); ctx.arc(item.cx, item.cy, item.haloR + 3, 0, Math.PI * 2);
        ctx.fillStyle = VC.hexWithAlpha(col, pal.isDark ? 0.14 : 0.10); ctx.fill();
        ctx.strokeStyle = VC.hexWithAlpha(col, 0.85); ctx.lineWidth = 1.4; ctx.stroke();
      } else if (item.kind === "local_cluster") {
        ctx.fillStyle = VC.hexWithAlpha(col, pal.isDark ? 0.15 : 0.10);
        ctx.strokeStyle = VC.hexWithAlpha(col, 0.90); ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
        if (item.subKind === "capsule") { traceCapsule(ctx, item.capA, item.capB, item.capR); ctx.fill(); ctx.stroke(); }
        else if (item.poly.length >= 3) { traceSmoothPoly(ctx, item.poly); ctx.fill(); ctx.stroke(); }
        ctx.setLineDash([]);
      }
      ctx.restore();

      // Graceful curved dashed constellation arcs connecting exact member points
      if (item.constellationArcs && item.constellationArcs.length) {
        const isSeam = item.annotation.scope === "seam";
        for (let ai = 0; ai < item.constellationArcs.length; ai++) {
          const [pa, pb] = item.constellationArcs[ai];
          VC.drawGracefulArc(ctx, pa.x, pa.y, pb.x, pb.y, {
            curvature: ai % 2 === 0 ? 0.16 : -0.16, maxOffset: 34, color: col,
            alpha: 0.86, lineWidth: isSeam ? 1.75 : 1.4, dash: [5, 3],
            arrow: isSeam ? { size: 6.5, fill: true } : false,
          });
        }
      }

      // Crisp highlight rings around EVERY exact member glyph
      for (const pt of item.members) {
        const baseCol = resolveFileColor(pt.f, layout.colorAxis, pal.isDark, layout.dossier);
        drawGlyph(ctx, pt, VC.hoverColor(baseCol, pal.isDark), pal, {
          radius: pt.r + 1.2, highlight: true, ring: true, ringColor: col,
        });
      }

      if (item.leaderFrom && item.leaderTo) {
        ctx.save();
        ctx.beginPath(); ctx.moveTo(item.leaderFrom.x, item.leaderFrom.y); ctx.lineTo(item.leaderTo.x, item.leaderTo.y);
        ctx.strokeStyle = VC.hexWithAlpha(col, 0.85); ctx.lineWidth = 1.1; ctx.stroke();
        ctx.restore();
      }
      drawNumBadge(VC, ctx, item.badgeX, item.badgeY, item.annIndex, col, pal, true, 9.2);

      // Clean floating title pill (clamped strictly inside plot frame)
      if (!o.skipTitlePill) {
        const title = `#${item.annIndex} · ${String(item.annotation.title || item.labelText || "Review note")}`;
        ctx.save(); ctx.font = `${pal.weightBold || 700} 9.5px ${pal.fontSans}`;
        const maxW = Math.min(270, Math.max(110, plotW * 0.56));
        const fitted = VC.truncateLabel(ctx, title, maxW - 14);
        const tw = Math.min(maxW, Math.ceil(ctx.measureText(fitted).width) + 14), th = 19;
        const preferRight = item.badgeX + 13 + tw <= padL + plotW - 6;
        const px = clamp(preferRight ? item.badgeX + 13 : item.badgeX - 13 - tw, padL + 6, Math.max(padL + 6, padL + plotW - tw - 6));
        const py = clamp(item.badgeY - th * 0.5, padT + 6, Math.max(padT + 6, padT + plotH - th - 6));
        VC.drawPill(ctx, px, py, tw, th, {
          radius: 3, fillStyle: pal.surfaceRaised, strokeStyle: col, lineWidth: 1.35,
          label: fitted, font: `${pal.weightBold || 700} 9.5px ${pal.fontSans}`, textColor: col, alpha: 0.98, padX: 6,
        });
        ctx.restore();
        return { x: px, y: py, w: tw, h: th };
      }
      return null;
    }

    function drawSightline(ctx, item, hover, layout, pal) {
      const col = postureHex(item.annotation.posture, pal.isDark);
      const ax = item.anchor.x, ay = item.anchor.y;
      const bx = layout.w - 1;
      const by = Number.isFinite(hover.noteY)
        ? clamp(hover.noteY, layout.padT + 8, layout.padT + layout.plotH - 8)
        : clamp(ay, layout.padT + 8, layout.padT + layout.plotH - 8);
      const entryX = Math.max(ax + 16, Math.min(layout.padL + layout.plotW - 4, bx - 16));
      const dx = ax - entryX, dy = ay - by, dist = Math.hypot(dx, dy) || 1;
      const stopR = item.anchor.r + 6.5;
      const tx = dist > stopR ? ax - (dx / dist) * stopR : ax;
      const ty = dist > stopR ? ay - (dy / dist) * stopR : ay;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(bx, by);
      if (Math.abs(by - ay) <= 3) {
        ctx.lineTo(tx, ay);
      } else {
        ctx.lineTo(entryX, by);
        ctx.lineTo(tx, ty);
      }
      ctx.strokeStyle = VC.hexWithAlpha(col, pal.isDark ? 0.72 : 0.62);
      ctx.lineWidth = 1;
      ctx.stroke();

      // Tiny 3px terminal dot at the right border seam
      ctx.beginPath();
      ctx.arc(layout.w - 2, by, 1.8, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.restore();
    }

    return {
      id: "complexity_terrain", title: "Complexity Contour Terrain & Spatial Review Lens",
      category: "complexity", maturity: "core", badge: "Band 3", surface: "dossier", order: 2,
      layoutKey(d, s, dims) {
        const st = s || {};
        const yAxis = st.terrainYAxis === "churn" || st.terrainYAxis === "depth" ? st.terrainYAxis : "coupling";
        const cAxis = st.colorAxis || "filetype";
        const cutoff = normCutoff(st.timeCutoffTs);
        return `terr|${objId(d)}|${((d && d.files) || []).length}|${((d && d.annotations) || []).length}|${st.showReviewLens === false ? 0 : 1}|${st.includeAllRoles ? 1 : 0}|${st.selectedPackageId || ""}|${yAxis}|${cAxis}|${cutoff ?? ""}|${dims.w}x${dims.h}`;
      },
      computeLayout(dossier, state, dims) {
        const d = dossier || {}, s = state || {}, allFiles = Array.isArray(d.files) ? d.files : [];
        const rawAnns = Array.isArray(d.annotations) ? d.annotations : [];
        const terrainIdx = getTerrainIdx(d);
        const pkgById = new Map((d.packages || []).map((p) => [p.id, p])), includeAll = !!s.includeAllRoles, showReviewLens = s.showReviewLens !== false;
        const terrainYAxis = s.terrainYAxis === "churn" || s.terrainYAxis === "depth" ? s.terrainYAxis : "coupling";
        const colorAxis = s.colorAxis || "filetype";
        const timeCutoffTs = normCutoff(s.timeCutoffTs);
        const padL = 54, padR = 20, padT = 22, padB = 40, plotW = Math.max(80, dims.w - padL - padR), plotH = Math.max(80, dims.h - padT - padB);
        const topGutter = 16, botGutter = 20;

        // M5: When Review Lens is on, always include files explicitly targeted by spatial annotations (e.g. docs)
        const annTargetPaths = new Set();
        if (showReviewLens) for (const ann of rawAnns) if (ann && Array.isArray(ann.targets)) for (const tp of ann.targets) if (tp) annTargetPaths.add(tp);
        const nonHarness = allFiles.filter((f) => f && f.role !== "generated-harness" && f.role !== "fixture");
        let visFiles = includeAll
          ? nonHarness
          : nonHarness.filter((f) => f.role === "authored-source" || (showReviewLens && f.path && annTargetPaths.has(f.path)));
        if (!visFiles.length && nonHarness.length) visFiles = nonHarness;

        const xVal = (f) => Math.log2(1 + Math.max(0, Number(f.inCode) || 0) + Math.max(0, Number(f.outCode) || 0) + 0.5 * Math.max(0, Number(f.tangleIndex) || 0));
        const yVal = terrainYAxis === "churn"
          ? (f) => Math.log1p(Math.max(0, Number(f.commits) || 0))
          : terrainYAxis === "depth"
            ? (f) => Math.max(0, Number(f.layerCode) || 0)
            : (f) => Math.log10(Math.max(5, Number(f.loc) || 5));

        let maxXv = 3.2;
        let maxYv = terrainYAxis === "churn" ? Math.log1p(10) : terrainYAxis === "depth" ? 2 : Math.log10(4000);
        for (const f of nonHarness) { const xv = xVal(f), yv = yVal(f); if (xv > maxXv) maxXv = xv; if (yv > maxYv) maxYv = yv; }
        const xMin = -0.18, xMax = Math.max(Math.log2(31) + 0.3, maxXv + 0.35);
        // Pad yMin downward so bottom quadrant labels NEVER collide with low-end glyphs
        let yMin, yMax;
        if (terrainYAxis === "churn") {
          yMin = -0.18;
          yMax = maxYv + 0.18;
        } else if (terrainYAxis === "depth") {
          yMin = -0.35;
          yMax = Math.ceil(maxYv) + 0.35;
        } else {
          yMin = Math.log10(5) - 0.32;
          yMax = maxYv + 0.18;
        }
        const innerH = Math.max(40, plotH - topGutter - botGutter);
        const toX = (xv) => padL + ((xv - xMin) / Math.max(0.1, xMax - xMin)) * plotW;
        const toY = (yv) => padT + topGutter + innerH - ((yv - yMin) / Math.max(0.1, yMax - yMin)) * innerH;

        const denseTerrain = visFiles.length > 220;
        const veryDenseTerrain = visFiles.length > 400;
        const depthJyAmp = terrainYAxis === "depth" ? Math.min(7, Math.max(3, (innerH / Math.max(3, Math.ceil(maxYv) + 2)) * 0.22)) : 3;
        const pts = [], ptByIdx = new Map(), ptByPath = new Map();
        for (let idx = 0; idx < visFiles.length; idx++) {
          const f = visFiles[idx], xv = xVal(f), yv = yVal(f), seed = (Number(f.i) || idx) + 1;
          const isUncoupled = (Number(f.inCode) || 0) + (Number(f.outCode) || 0) === 0;
          const jx = isUncoupled ? (hash01(seed * 37 + 3) - 0.5) * (denseTerrain ? 14 : 9) : (hash01(seed * 19 + 5) - 0.5) * 3;
          const jy = (hash01(seed * 29 + 7) - 0.5) * depthJyAmp;
          const x = clamp(fin(toX(xv) + jx, padL + 8), padL + 5, padL + plotW - 5);
          const y = clamp(fin(toY(yv) + jy, padT + topGutter + innerH - 6), padT + topGutter + 4, padT + plotH - botGutter - 4);
          const baseR = clamp(3.0 + Math.sqrt(Math.max(0, Number(f.symbolCount) || 0)) * 0.42, 3.2, 8.5);
          const isAnnTarget = showReviewLens && f.path && annTargetPaths.has(f.path);
          const r = veryDenseTerrain && !isAnnTarget ? baseR * 0.85 : baseR;
          const pt = { f, x, y, xv, yv, r, shape: glyphShape(f, pkgById), primaryAnn: null, primaryAnnIndex: null };
          pts.push(pt); ptByIdx.set(f.i, pt); if (f.path) ptByPath.set(f.path, pt);
        }

        // Cached 44×28 2D Gaussian KDE elevation grid (keyed by terrainYAxis too)
        const kdeKey = `${terrainYAxis}|${includeAll ? 1 : 0}|${showReviewLens ? 1 : 0}|${pts.length}|${Math.round(plotW)}x${Math.round(plotH)}`;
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

        // Classify spatial annotations: Anchor Halo | Tight Local Cluster | Dispersed Constellation (P0 #3)
        const plotDiag = Math.hypot(plotW, plotH) || 1, rawItems = [];
        for (let i = 0; i < rawAnns.length; i++) {
          const ann = rawAnns[i];
          if (!ann) continue;
          const members = [], memberSet = new Set();
          for (const tp of ann.targets || []) { const pt = ptByPath.get(tp); if (pt && !memberSet.has(pt.f.i)) { memberSet.add(pt.f.i); members.push(pt); } }
          if (!members.length) continue;
          const annIndex = i + 1;
          for (const mp of members) if (!mp.primaryAnn) { mp.primaryAnn = ann; mp.primaryAnnIndex = annIndex; }
          const anchor = members[0], labelText = shortAnnLabel(ann, members);
          const labelW = Math.min(136, Math.max(54, labelText.length * 5.6 + 10));

          let kind = "anchor", subKind = "single", poly = [], capA = null, capB = null, capR = 11, area = Math.PI * (anchor.r + 5) * (anchor.r + 5);
          if (members.length >= 2) {
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            for (const mp of members) { if (mp.x < minX) minX = mp.x; if (mp.x > maxX) maxX = mp.x; if (mp.y < minY) minY = mp.y; if (mp.y > maxY) maxY = mp.y; }
            const diag = Math.hypot(maxX - minX, maxY - minY);
            const hull = convexHull(members);
            if (hull.length <= 1) {
              kind = "anchor";
            } else if (ann.scope !== "seam" && diag <= 0.24 * plotDiag) {
              if (hull.length === 2) {
                capA = hull[0]; capB = hull[1];
                let bystanders = 0;
                for (const pt of pts) if (!memberSet.has(pt.f.i) && distPointToSeg(pt.x, pt.y, capA.x, capA.y, capB.x, capB.y) <= capR) bystanders += 1;
                if (bystanders <= 3) { kind = "local_cluster"; subKind = "capsule"; area = Math.hypot(capB.x - capA.x, capB.y - capA.y) * capR * 2 + Math.PI * capR * capR; }
                else kind = "constellation";
              } else {
                const candPoly = expandHull(hull, 12);
                let bystanders = 0;
                for (const pt of pts) if (!memberSet.has(pt.f.i) && pointInPoly(pt.x, pt.y, candPoly)) bystanders += 1;
                if (bystanders <= 3) { kind = "local_cluster"; subKind = "hull"; poly = candPoly; area = polyArea(candPoly); }
                else kind = "constellation";
              }
            } else {
              kind = "constellation";
            }
          }

          const constellationArcs = members.length >= 2 ? buildConstellationArcs(members, ann.scope === "seam") : [];
          rawItems.push({
            kind, subKind, annotation: ann, annIndex, members, memberSet, anchor, primaryFile: anchor.f,
            cx: anchor.x, cy: anchor.y, haloR: anchor.r + 5,
            poly, capA, capB, capR, area, constellationArcs,
            labelText, labelW, isFocal: false, showLabel: false,
            isCycleAnnotation: isCycleAnnotation(ann),
            badgeX: anchor.x, badgeY: anchor.y, badgeBox: null, labelBox: null,
            labelLeft: false, leaderFrom: null, leaderTo: null, plotW,
          });
        }

        // Two-Tier Resting Prominence: pick top 4–5 highest-leverage anchors for non-occluding text callouts
        const maxFocal = plotW < 520 ? 4 : 5;
        let seenBF = false;
        const scored = rawItems.map((it) => {
          const sc = focalPriority(it, seenBF);
          if (it.annotation.posture === "boundary-friction") seenBF = true;
          return { it, sc };
        }).sort((a, b) => b.sc - a.sc || (Number(b.it.primaryFile.loc) || 0) - (Number(a.it.primaryFile.loc) || 0) || a.it.annIndex - b.it.annIndex);
        for (let fi = 0; fi < Math.min(maxFocal, scored.length); fi++) scored[fi].it.isFocal = true;

        // Zero-glyph-occlusion & zero-box-collision placement (focal callouts first, then quiet 15px pins)
        const plotInner = { x: padL + 4, y: padT + topGutter + 1, w: Math.max(20, plotW - 8), h: Math.max(20, plotH - topGutter - botGutter - 2) };
        const glyphBoxes = pts.map((pt) => ({ x: pt.x - pt.r - 2.5, y: pt.y - pt.r - 2.5, w: pt.r * 2 + 5, h: pt.r * 2 + 5 }));
        const placed = [
          { x: padL + 4, y: padT + 2, w: Math.min(180, plotW * 0.45), h: 16 },
          { x: padL + plotW - Math.min(200, plotW * 0.48) - 4, y: padT + 2, w: Math.min(200, plotW * 0.48), h: 16 },
          { x: padL + 4, y: padT + plotH - 18, w: Math.min(185, plotW * 0.45), h: 16 },
          { x: padL + plotW - Math.min(205, plotW * 0.48) - 4, y: padT + plotH - 18, w: Math.min(205, plotW * 0.48), h: 16 },
        ];
        const inPlot = (b) => b.x >= plotInner.x && b.x + b.w <= plotInner.x + plotInner.w && b.y >= plotInner.y && b.y + b.h <= plotInner.y + plotInner.h;
        const dirs = [
          [1, -0.55, false], [-1, -0.55, true], [1, 0.55, false], [-1, 0.55, true],
          [1, 0, false], [-1, 0, true], [0.45, -1, false], [-0.45, -1, true],
          [0.45, 1, false], [-0.45, 1, true], [0, -1, null], [0, 1, null],
        ];

        const placeOrder = rawItems.slice().sort((a, b) => (b.isFocal ? 1 : 0) - (a.isFocal ? 1 : 0) || a.annIndex - b.annIndex);
        for (const it of placeOrder) {
          const ax = it.anchor.x, ay = it.anchor.y, minDist = it.anchor.r + 13;
          const rings = it.isFocal ? [minDist, minDist + 14, minDist + 28, minDist + 44, minDist + 62, minDist + 82] : [minDist, minDist + 11, minDist + 23, minDist + 36, minDist + 52];
          let best = null, bestSc = Infinity;

          const evalBox = (bx, by, withLabel, forceLeft) => {
            const left = forceLeft != null ? forceLeft : (bx + 12 + it.labelW > plotInner.x + plotInner.w);
            const box = withLabel
              ? { x: left ? bx - 10 - it.labelW : bx - 8, y: by - 8.5, w: it.labelW + 18, h: 17 }
              : { x: bx - 8.5, y: by - 8.5, w: 17, h: 17 };
            if (!inPlot(box)) return null;
            if (placed.some((p) => rectsOverlap(box, p, 2.5))) return null;
            let gHits = 0;
            for (let gi = 0; gi < glyphBoxes.length; gi++) if (rectsOverlap(box, glyphBoxes[gi], 1)) gHits += 1;
            const d = Math.hypot(bx - ax, by - ay);
            const sc = gHits * 500 + d + (withLabel ? 0 : 1200);
            return { bx, by, left, showLabel: withLabel, box, gHits, sc };
          };

          for (let ri = 0; ri < rings.length; ri++) {
            const rad = rings[ri];
            for (let di = 0; di < dirs.length; di++) {
              const [ux, uy, lf] = dirs[di], norm = Math.hypot(ux, uy) || 1;
              const bx = clamp(ax + (ux / norm) * rad, plotInner.x + 9, plotInner.x + plotInner.w - 9);
              const by = clamp(ay + (uy / norm) * rad, plotInner.y + 9, plotInner.y + plotInner.h - 9);
              const cand = evalBox(bx, by, it.isFocal, lf);
              if (cand && cand.sc < bestSc) { bestSc = cand.sc; best = cand; }
            }
            if (best && best.gHits === 0) break;
          }
          // If a focal label couldn't find zero-collision space with text, fall back cleanly to quiet 15px pin
          if (!best || (it.isFocal && best.gHits > 0)) {
            for (let ri = 0; ri < rings.length; ri++) {
              const rad = rings[ri];
              for (let di = 0; di < dirs.length; di++) {
                const [ux, uy] = dirs[di], norm = Math.hypot(ux, uy) || 1;
                const bx = clamp(ax + (ux / norm) * rad, plotInner.x + 9, plotInner.x + plotInner.w - 9);
                const by = clamp(ay + (uy / norm) * rad, plotInner.y + 9, plotInner.y + plotInner.h - 9);
                const cand = evalBox(bx, by, false, null);
                if (cand && (!best || cand.gHits < best.gHits)) { best = cand; if (cand.gHits === 0) break; }
              }
              if (best && best.gHits === 0) break;
            }
          }
          if (!best) {
            const bx = clamp(ax + minDist, plotInner.x + 9, plotInner.x + plotInner.w - 9);
            const by = clamp(ay - 10, plotInner.y + 9, plotInner.y + plotInner.h - 9);
            best = { bx, by, left: bx + 12 + it.labelW > plotInner.x + plotInner.w, showLabel: false, box: { x: bx - 8.5, y: by - 8.5, w: 17, h: 17 } };
          }
          placed.push(best.box);
          it.badgeX = best.bx; it.badgeY = best.by; it.labelLeft = best.left; it.showLabel = best.showLabel;
          it.badgeBox = { x: best.bx - 10, y: best.by - 10, w: 20, h: 20 };
          it.labelBox = best.showLabel
            ? { x: best.left ? best.bx - 10 - it.labelW : best.bx + 10, y: best.by - 8, w: it.labelW, h: 16 }
            : null;
          const dist = Math.hypot(best.bx - ax, best.by - ay);
          if (dist > it.anchor.r + 9) {
            const ux = (best.bx - ax) / dist, uy = (best.by - ay) / dist;
            const startOff = it.kind === "anchor" ? it.haloR : it.anchor.r + 2.5;
            const endOff = 8.2;
            if (dist > startOff + endOff + 2) {
              it.leaderFrom = { x: ax + ux * startOff, y: ay + uy * startOff };
              it.leaderTo = { x: best.bx - ux * endOff, y: best.by - uy * endOff };
            }
          }
        }

        const xTicks = [0, 1, 3, 7, 15, 30, 63, 127].filter((v) => Math.log2(1 + v) <= xMax - 0.08);
        let yTicks, qyVal, yAxisLabel, yShortLabel, quadLabels;
        if (terrainYAxis === "churn") {
          const rawChurn = [0, 1, 3, 7, 15, 30, 60, 120, 250, 500, 1000].filter((v) => Math.log1p(v) <= yMax - 0.04);
          yTicks = [];
          let lastTickY = Infinity;
          for (const v of rawChurn) {
            const ty = toY(Math.log1p(v));
            if (Math.abs(lastTickY - ty) >= 18) {
              yTicks.push({ v, y: ty, label: fmtLoc(v) });
              lastTickY = ty;
            }
          }
          qyVal = clamp(Math.log1p(5), yMin + (yMax - yMin) * 0.32, yMin + (yMax - yMin) * 0.66);
          yAxisLabel = "GIT CHURN (LOG COMMITS)";
          yShortLabel = "CHURN";
          quadLabels = {
            tl: "ISOLATED HOTSPOTS",
            tr: "HIGH-CHURN HUBS & ORCHESTRATORS",
            bl: "STABLE LEAVES & PRIMITIVES",
            br: "STABLE HIGH-FANIN BRIDGES",
          };
        } else if (terrainYAxis === "depth") {
          const maxD = Math.max(2, Math.ceil(maxYv));
          const step = maxD > 8 ? Math.ceil(maxD / 6) : 1;
          yTicks = [];
          for (let lv = 0; lv <= maxD; lv += step) yTicks.push({ v: lv, y: toY(lv), label: `L${lv}` });
          if (yTicks.length && yTicks[yTicks.length - 1].v !== maxD) yTicks.push({ v: maxD, y: toY(maxD), label: `L${maxD}` });
          qyVal = maxD * 0.5;
          yAxisLabel = "TOPOLOGICAL DEPTH (L0 → LMAX)";
          yShortLabel = "DEPTH";
          quadLabels = {
            tl: "ISOLATED ENTRYPOINTS (HIGH DEPTH)",
            tr: "COUPLED ORCHESTRATORS (HIGH DEPTH)",
            bl: "BEDROCK LEAVES (L0)",
            br: "HIGH-FANIN BEDROCK UTILITIES",
          };
        } else {
          const rawLoc = [10, 50, 200, 1000, 4000, 10000].filter((v) => Math.log10(v) >= yMin + 0.14 && Math.log10(v) <= yMax);
          yTicks = rawLoc.map((v) => ({ v, y: toY(Math.log10(v)), label: fmtLoc(v) }));
          qyVal = clamp(Math.log10(250), yMin + (yMax - yMin) * 0.32, yMin + (yMax - yMin) * 0.66);
          yAxisLabel = "Code Mass (LOC, log₁₀)";
          yShortLabel = "LOC";
          quadLabels = {
            tl: "ISOLATED HEAVYWEIGHTS",
            tr: "COUPLED HUBS & ORCHESTRATORS",
            bl: "SMALL LEAVES & PRIMITIVES",
            br: "HIGH-FANIN UTILITIES & BRIDGES",
          };
        }
        return {
          w: dims.w, h: dims.h, padL, padR, padT, padB, plotW, plotH, topGutter, botGutter,
          qx: toX(clamp(Math.log2(8), xMin + (xMax - xMin) * 0.34, xMin + (xMax - xMin) * 0.68)),
          qy: toY(qyVal),
          xTicks: xTicks.map((v, i) => ({ v, x: toX(Math.log2(1 + v)), label: v === 30 && i === xTicks.length - 1 ? "30+" : String(v) })),
          yTicks,
          yAxisLabel, yShortLabel, quadLabels,
          terrainYAxis, colorAxis, timeCutoffTs, dossier: d, idx: terrainIdx,
          pts, ptByIdx, kde, annItems: rawItems, showReviewLens, denseTerrain, veryDenseTerrain,
          selectedPackageId: s.selectedPackageId || null,
          edgesCode: (d.edges && d.edges.code) || [],
        };
      },
      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal), { padL, padT, plotW, plotH } = layout;
        VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, lineWidth: 0 });
        VC.drawCrispRect(ctx, padL, padT, plotW, plotH, { fillStyle: pal.surface, strokeStyle: pal.border, lineWidth: 1 });
        if (!layout.pts.length) { drawTxt(VC, ctx, "No files match current Complexity Terrain filters.", layout.w * 0.5, layout.h * 0.5, Math.max(40, layout.w - 40), `${pal.weightMedium || 550} 12px ${pal.fontSans}`, pal.textMuted, "center", "middle"); return; }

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

        const qInk = VC.hexWithAlpha(pal.textMuted, pal.isDark ? 0.62 : 0.66), qFont = `${pal.weightBold || 700} 8.5px ${pal.fontSans}`;
        const ql = layout.quadLabels || { tl: "ISOLATED HEAVYWEIGHTS", tr: "COUPLED HUBS & ORCHESTRATORS", bl: "SMALL LEAVES & PRIMITIVES", br: "HIGH-FANIN UTILITIES & BRIDGES" };
        drawTxt(VC, ctx, ql.tl, padL + 8, padT + 5, plotW * 0.45, qFont, qInk, "left", "top");
        drawTxt(VC, ctx, ql.tr, padL + plotW - 8, padT + 5, plotW * 0.48, qFont, qInk, "right", "top");
        drawTxt(VC, ctx, ql.bl, padL + 8, padT + plotH - 5, plotW * 0.45, qFont, qInk, "left", "bottom");
        drawTxt(VC, ctx, ql.br, padL + plotW - 8, padT + plotH - 5, plotW * 0.46, qFont, qInk, "right", "bottom");

        const selPkg = layout.selectedPackageId, cutoff = layout.timeCutoffTs;
        for (let i = 0; i < layout.pts.length; i++) {
          const pt = layout.pts[i];
          const isAnn = !!(layout.showReviewLens && pt.primaryAnn);
          const col = resolveFileColor(pt.f, layout.colorAxis, pal.isDark, layout.dossier);
          const postCut = isPostCutoff(pt.f, cutoff);
          if (postCut) {
            drawGlyph(ctx, pt, col, pal, { alpha: pal.isDark ? 0.22 : 0.20, outlineOnly: true });
          } else {
            const baseAlpha = layout.denseTerrain && !isAnn ? 0.72 : 1;
            drawGlyph(ctx, pt, col, pal, { alpha: selPkg && pt.f.packageId !== selPkg ? 0.18 : baseAlpha });
          }
        }
        if (layout.showReviewLens) {
          // Paint quiet pins first, then focal callout labels on top
          const drawItemWithCutoff = (item) => {
            if (cutoff != null && isPostCutoff(item.primaryFile, cutoff)) {
              ctx.save(); ctx.globalAlpha = 0.22; drawRestingAnnotation(ctx, item, pal); ctx.restore();
            } else {
              drawRestingAnnotation(ctx, item, pal);
            }
          };
          for (const item of layout.annItems) if (!item.showLabel) drawItemWithCutoff(item);
          for (const item of layout.annItems) if (item.showLabel) drawItemWithCutoff(item);
        }
        ctx.restore();

        const tFont = `${pal.weightMonoNormal || 400} 9.5px ${pal.fontMono}`;
        for (const tk of layout.xTicks) drawTxt(VC, ctx, tk.label, tk.x, padT + plotH + 5, 40, tFont, pal.textMuted, "center", "top");
        for (const tk of layout.yTicks) drawTxt(VC, ctx, tk.label, padL - 7, tk.y, 44, tFont, pal.textMuted, "right", "middle");
        drawTxt(VC, ctx, "Architectural Coupling  log₂(1 + in + out + 0.5·tangle)   ·   Leaves → Orchestrators", padL + plotW * 0.5, layout.h - 4, plotW, `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`, pal.textMeta, "center", "bottom");
        if (typeof ctx.rotate === "function") {
          ctx.save(); ctx.translate(13, padT + plotH * 0.5); ctx.rotate(-Math.PI * 0.5);
          drawTxt(VC, ctx, layout.yAxisLabel || "Code Mass (LOC, log₁₀)", 0, 0, plotH, `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`, pal.textMeta, "center", "middle");
          ctx.restore();
        } else {
          drawTxt(VC, ctx, layout.yShortLabel || "LOC", 6, padT - 12, 42, `${pal.weightMedium || 550} 9px ${pal.fontSans}`, pal.textMeta, "left", "top");
        }
      },
      paintOverlay(ctx, layout, hover, rawPal) {
        if (!layout || !layout.pts.length || !hover) return;
        const pal = normPal(rawPal), m = pal.isDark ? "dark" : "light", { padL, padT, plotW, plotH } = layout;
        const hoverPt = hover.type === "file" && hover.file ? layout.ptByIdx.get(hover.file.i) : null;
        const ptrAnnId = hover.type === "annotation" && hover.annotation ? hover.annotation.id : null;
        const extAnnId = hover.hoveredAnnotationId || null;
        const activeAnnId = ptrAnnId || (!hoverPt ? extAnnId : null);

        if (activeAnnId) {
          const item = layout.annItems.find((a) => a.annotation.id === activeAnnId);
          if (!item) return;
          ctx.save();
          ctx.beginPath(); ctx.rect(padL + 1, padT + 1, Math.max(0, plotW - 2), Math.max(0, plotH - 2)); ctx.clip();
          // Smoothly dim non-member glyphs to ~20% opacity while keeping contours softly legible
          VC.drawCrispRect(ctx, padL, padT, plotW, plotH, { fillStyle: pal.surface, alpha: pal.isDark ? 0.78 : 0.80, lineWidth: 0 });
          drawActiveConstellation(ctx, item, layout, pal);
          ctx.restore();
          // Creative Push #2: Margin-to-Terrain Sightline Hairline when driven from Band 3 Tufte sidenote
          if (extAnnId && extAnnId === activeAnnId) drawSightline(ctx, item, hover, layout, pal);
          return;
        }

        if (hoverPt) {
          const fi = hoverPt.f.i, inCol = pal.isDark ? "#4fd18e" : "#0d8a5f", outCol = pal.isDark ? "#f3a74d" : "#cc5121";
          const memberAnn = layout.showReviewLens
            ? (hoverPt.primaryAnn && layout.annItems.find((a) => a.annotation.id === hoverPt.primaryAnn.id)) || layout.annItems.find((a) => a.memberSet.has(fi)) || null
            : null;
          ctx.save();
          ctx.beginPath(); ctx.rect(padL + 1, padT + 1, Math.max(0, plotW - 2), Math.max(0, plotH - 2)); ctx.clip();

          let annPillBox = null;
          if (memberAnn && memberAnn.members.length >= 2) {
            // Hovering any member glyph of a constellation/cluster reveals its full constellation + dims non-members to 20%
            VC.drawCrispRect(ctx, padL, padT, plotW, plotH, { fillStyle: pal.surface, alpha: pal.isDark ? 0.78 : 0.80, lineWidth: 0 });
            annPillBox = drawActiveConstellation(ctx, memberAnn, layout, pal);
          } else if (memberAnn) {
            const pCol = postureHex(memberAnn.annotation.posture, pal.isDark);
            ctx.beginPath(); ctx.arc(memberAnn.cx, memberAnn.cy, memberAnn.haloR + 3, 0, Math.PI * 2);
            ctx.fillStyle = VC.hexWithAlpha(pCol, pal.isDark ? 0.14 : 0.10); ctx.fill();
            ctx.strokeStyle = VC.hexWithAlpha(pCol, 0.85); ctx.lineWidth = 1.4; ctx.stroke();
            drawNumBadge(VC, ctx, memberAnn.badgeX, memberAnn.badgeY, memberAnn.annIndex, pCol, pal, true, 9.2);
          }

          for (const e of layout.edgesCode) {
            const isOut = e.f === fi, isIn = e.t === fi;
            if (!isOut && !isIn) continue;
            const peer = layout.ptByIdx.get(isOut ? e.t : e.f);
            if (!peer || peer === hoverPt) continue;
            const eCol = e.privatePiercing ? SEAM_COLORS[m]["private-piercing"] : isOut ? outCol : inCol;
            VC.drawGracefulArc(ctx, isOut ? hoverPt.x : peer.x, isOut ? hoverPt.y : peer.y, isOut ? peer.x : hoverPt.x, isOut ? peer.y : hoverPt.y, {
              curvature: isOut ? 0.16 : -0.16, maxOffset: 44, color: eCol, alpha: 0.78, lineWidth: e.privatePiercing ? 1.8 : 1.35, dash: e.privatePiercing ? [5, 3] : undefined, arrow: { size: 6, fill: true },
            });
            drawGlyph(ctx, peer, VC.hoverColor(resolveFileColor(peer.f, layout.colorAxis, pal.isDark, layout.dossier), pal.isDark), pal, { radius: peer.r + 0.8, highlight: true });
          }
          const hCol = VC.hoverColor(resolveFileColor(hoverPt.f, layout.colorAxis, pal.isDark, layout.dossier), pal.isDark);
          drawGlyph(ctx, hoverPt, hCol, pal, { radius: hoverPt.r + 1.8, highlight: true, ring: true });

          const tag = `${hoverPt.f.name} · ${fmtLoc(hoverPt.f.loc)} LOC`;
          ctx.font = `${pal.weightMedium || 550} 10px ${pal.fontSans}`;
          const tw = Math.min(200, Math.ceil(ctx.measureText(tag).width) + 12);
          let px = clamp(hoverPt.x + hoverPt.r + 10, padL + 4, padL + plotW - tw - 4);
          let py = clamp(hoverPt.y - 18, padT + 4, padT + plotH - 20);
          if (annPillBox && rectsOverlap({ x: px, y: py, w: tw, h: 17 }, annPillBox, 3)) {
            py = clamp(hoverPt.y + hoverPt.r + 8, padT + 4, padT + plotH - 20);
          }
          VC.drawPill(ctx, px, py, tw, 17, {
            radius: 3, fillStyle: pal.surfaceRaised, strokeStyle: hCol, lineWidth: 1.25, label: tag, font: `${pal.weightMedium || 550} 10px ${pal.fontSans}`, textColor: pal.text, alpha: 0.96, padX: 5,
          });
          ctx.restore();
        }
      },
      hitTest(layout, x, y) {
        if (!layout || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        const idx = layout.idx || getTerrainIdx(layout.dossier);
        const codeCycleIdx = (idx && idx.codeCycleIdx) || new Set();

        const testAnnBadgeOrLabel = (it) => {
          const onBadge = Math.hypot(x - it.badgeX, y - it.badgeY) <= 12;
          const onLabel = !!(it.showLabel && it.labelBox && pointInBox(x, y, it.labelBox, 1.5));
          if (!onBadge && !onLabel) return null;
          return {
            type: "annotation",
            annotation: it.annotation,
            annIndex: it.annIndex,
            x: it.badgeX,
            y: it.badgeY,
            file: it.primaryFile,
            isCycleAnnotation: Boolean(it.isCycleAnnotation || isCycleAnnotation(it.annotation)),
            hitPart: onBadge ? "badge" : "label",
          };
        };

        if (layout.showReviewLens) {
          // Priority 1: Cycle annotation badges & focal callout pills (never shadowed by nearby file glyphs)
          for (let i = layout.annItems.length - 1; i >= 0; i--) {
            const it = layout.annItems[i];
            if (!it.isCycleAnnotation) continue;
            const hit = testAnnBadgeOrLabel(it);
            if (hit) return hit;
          }
          // Priority 2: Other focal callout pills (painted on top) and numbered badges
          for (let i = layout.annItems.length - 1; i >= 0; i--) {
            const it = layout.annItems[i];
            if (it.isCycleAnnotation || !it.showLabel) continue;
            const hit = testAnnBadgeOrLabel(it);
            if (hit) return hit;
          }
          for (let i = layout.annItems.length - 1; i >= 0; i--) {
            const it = layout.annItems[i];
            if (it.isCycleAnnotation || it.showLabel) continue;
            const hit = testAnnBadgeOrLabel(it);
            if (hit) return hit;
          }
        }

        // Priority 3: File glyphs
        let bestPt = null, bestD = Infinity;
        for (let i = 0; i < layout.pts.length; i++) {
          const pt = layout.pts[i], d = Math.hypot(x - pt.x, y - pt.y);
          if (d <= pt.r + 5 && d < bestD) { bestD = d; bestPt = pt; }
        }
        if (bestPt) {
          const isCycleFile = Boolean(Number(bestPt.f.cycCode) === 1 || codeCycleIdx.has(bestPt.f.i));
          return {
            type: "file",
            file: bestPt.f,
            x: bestPt.x,
            y: bestPt.y,
            rect: { x: bestPt.x - bestPt.r, y: bestPt.y - bestPt.r, w: bestPt.r * 2, h: bestPt.r * 2 },
            annotation: bestPt.primaryAnn,
            annIndex: bestPt.primaryAnnIndex,
            isCycleFile,
          };
        }

        // Priority 4: Tight local cluster hulls/capsules (drawn behind glyphs)
        if (layout.showReviewLens) {
          let bestCluster = null, bestArea = Infinity;
          for (const it of layout.annItems) {
            if (it.kind !== "local_cluster") continue;
            const inside = it.subKind === "capsule"
              ? distPointToSeg(x, y, it.capA.x, it.capA.y, it.capB.x, it.capB.y) <= it.capR
              : it.poly.length >= 3 && pointInPoly(x, y, it.poly);
            if (inside && it.area < bestArea) { bestArea = it.area; bestCluster = it; }
          }
          if (bestCluster) {
            return {
              type: "annotation",
              annotation: bestCluster.annotation,
              annIndex: bestCluster.annIndex,
              x: bestCluster.badgeX,
              y: bestCluster.badgeY,
              file: bestCluster.primaryFile,
              isCycleAnnotation: Boolean(bestCluster.isCycleAnnotation || isCycleAnnotation(bestCluster.annotation)),
              hitPart: "cluster",
            };
          }
        }
        return null;
      },
    };
  }

  const VizzDossierPlatesArch = Object.freeze({
    POSTURE_COLORS, SEAM_COLORS, MATURITY_COLORS, resolveFileColor, makeArchBlueprintPlate, makeComplexityTerrainPlate,
  });
  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierPlatesArch;
  if (typeof window !== "undefined") window.VizzDossierPlatesArch = VizzDossierPlatesArch;
})();
