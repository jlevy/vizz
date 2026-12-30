// Dossier Canvas2D Alternate Lens Plates (Band 3 Lenses A2) — Layer 3 (`vz-x94w`).
// Zero-dependency ES2020 PlateRegistry renderers (`window.VizzDossierPlatesLensesA2` / `module.exports`):
//   - makeGeologicalTectonicsPlate(VC)    (`geological_tectonics`, order 3.1)
//   - makeSubsystemXrayMultiplesPlate(VC) (`subsystem_xray_multiples`, order 3.2)
(function () {
  "use strict";

  const POSTURE_COLORS = Object.freeze({
    light: Object.freeze({ "essential-core": "#157a4c", "clean-piercing": "#007e8c", "possible-accidental": "#c45d14", "boundary-friction": "#c93b2b", "transitional-overlap": "#6b57c7", "verification-gap": "#a66d08", "structural-note": "#4e647a" }),
    dark: Object.freeze({ "essential-core": "#4fd18e", "clean-piercing": "#2ec9d6", "possible-accidental": "#f3a74d", "boundary-friction": "#f27468", "transitional-overlap": "#b493f5", "verification-gap": "#e6b84c", "structural-note": "#8fa8c2" }),
  });
  const ROLE_COLORS = Object.freeze({
    light: Object.freeze({ "authored-source": "#0285d5", test: "#9055ce", doc: "#0070b6", "config-ci": "#cc5121", fixture: "#00999c", "generated-harness": "#6d767e" }),
    dark: Object.freeze({ "authored-source": "#5caef3", test: "#b386ec", doc: "#2c98eb", "config-ci": "#ed845f", fixture: "#00c6ca", "generated-harness": "#a4acb7" }),
  });
  const MATURITY_COLORS = Object.freeze({
    light: Object.freeze({ "alpha-verified": "#0277bd", production: "#157a4c", beta: "#00898f", "contract-only": "#c46d12", prototype: "#7c54c7", sandbox: "#5e7180", drifting: "#c93b2b", unwired: "#a83a6d", unknown: "#77808a" }),
    dark: Object.freeze({ "alpha-verified": "#5caef3", production: "#4cd48d", beta: "#2ecad0", "contract-only": "#f3a74d", prototype: "#b493f5", sandbox: "#95a8b8", drifting: "#f27468", unwired: "#ec7db0", unknown: "#9ea8b3" }),
  });
  const SUBSYSTEM_COLORS = Object.freeze({
    light: Object.freeze(["#0079c3", "#098b47", "#b45700", "#7562c2", "#008686", "#ba4c42", "#6e7e00", "#a4509a", "#0081a0", "#996a00", "#00896d", "#506ec9"]),
    dark: Object.freeze(["#5ab2fa", "#61c380", "#ed9055", "#aa9bfa", "#00c3c3", "#f4877a", "#a3b64a", "#dc89d1", "#0fbde7", "#d99f36", "#2ac6a1", "#87a7ff"]),
  });
  const COUPLING_RAMPS = Object.freeze({ light: ["#7b848e", "#008491", "#b87408", "#cc5121", "#c93b2b"], dark: ["#8f99a4", "#2ec9d6", "#f0b443", "#ed845f", "#f27468"] });
  const AGE_COLORS = Object.freeze({
    light: Object.freeze({ live: "#da8f0b", hour: "#bea400", day: "#9a8f00", week: "#7d7800", month: "#676635", older: "#5e5e56", undated: "#6b7280" }),
    dark: Object.freeze({ live: "#fab558", hour: "#f3db6a", day: "#ded573", week: "#c6c481", month: "#adae8f", older: "#9e9e9a", undated: "#a4acb7" }),
  });
  const STRATA_META = Object.freeze([
    { label: "S0 Bedrock (L0)", tintL: "#5c6470", tintD: "#3a4554" }, { label: "S1 Sub-Core (L1)", tintL: "#7b6c58", tintD: "#47413a" },
    { label: "S2 Mid-Tier (L2)", tintL: "#58706e", tintD: "#374848" }, { label: "S3 Service (L3)", tintL: "#6f6478", tintD: "#433d4f" },
    { label: "S4 Surface (L4)", tintL: "#7c7058", tintD: "#4b4538" }, { label: "S5 Apex", tintL: "#556b82", tintD: "#374759" },
  ]);

  const _objIds = new WeakMap(), _idxCache = new WeakMap();
  let _nextObjId = 1;
  const objId = (o) => (!o || typeof o !== "object" ? 0 : _objIds.get(o) || (_objIds.set(o, _nextObjId++), _nextObjId - 1));
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const unwrapD = (raw) => (!raw || typeof raw !== "object" ? {} : raw.dossier && typeof raw.dossier === "object" ? raw.dossier : raw);
  const fmtLoc = (n) => { const v = Math.max(0, Number(n) || 0); return v >= 10000 ? `${(v / 1000).toFixed(0)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)); };
  const postureHex = (p, d) => POSTURE_COLORS[d ? "dark" : "light"][p] || POSTURE_COLORS[d ? "dark" : "light"]["structural-note"];
  const familyHex = (f, d, fb) => (f && (d ? f.colorDark || f.colorLight : f.colorLight || f.colorDark)) || fb;
  const strHash = (s) => { const t = String(s || ""); let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const normCutoff = (ts) => { if (ts == null || ts === "") return null; const n = Number(ts); return !Number.isFinite(n) || n <= 0 ? null : n > 1e12 ? n / 1000 : n; };
  const isPostCutoff = (f, c) => { if (c == null || !f) return false; const b = Number.isFinite(f.bornTs) && f.bornTs > 0 ? f.bornTs : (Number.isFinite(f.modTs) && f.modTs > 0 ? f.modTs : 0); return b > 0 && b > c; };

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

  function getIdx(dossier) {
    if (!dossier || typeof dossier !== "object") {
      return { pkgById: new Map(), pkgColorIdx: new Map(), roleById: new Map(), pathToAnn: new Map(), piercingIdx: new Set(), codeCycleIdx: new Set(), unwiredPaths: new Set(), nowTs: 0 };
    }
    let idx = _idxCache.get(dossier);
    if (idx) return idx;
    const pkgById = new Map(), pkgColorIdx = new Map(), roleById = new Map(), pathToAnn = new Map();
    const piercingIdx = new Set(), codeCycleIdx = new Set(), unwiredPaths = new Set();
    const pkgs = Array.isArray(dossier.packages) ? dossier.packages : [];
    for (let i = 0; i < pkgs.length; i++) if (pkgs[i] && pkgs[i].id) { pkgById.set(pkgs[i].id, pkgs[i]); pkgColorIdx.set(pkgs[i].id, i); }
    for (const r of Array.isArray(dossier.roles) ? dossier.roles : []) if (r && r.id) roleById.set(r.id, r);
    for (const ann of Array.isArray(dossier.annotations) ? dossier.annotations : []) {
      if (ann && Array.isArray(ann.targets)) for (const tp of ann.targets) if (tp && !pathToAnn.has(tp)) pathToAnn.set(tp, ann);
    }
    for (const e of (dossier.edges && Array.isArray(dossier.edges.code)) ? dossier.edges.code : []) {
      if (!e) continue;
      if (e.privatePiercing) { piercingIdx.add(e.f); piercingIdx.add(e.t); }
      if (Number(e.cyc) === 1) { codeCycleIdx.add(e.f); codeCycleIdx.add(e.t); }
    }
    for (const u of (dossier.complexityAudit && Array.isArray(dossier.complexityAudit.unwiredExports)) ? dossier.complexityAudit.unwiredExports : []) if (u && u.path) unwiredPaths.add(u.path);
    let maxTs = 0;
    for (const f of Array.isArray(dossier.files) ? dossier.files : []) if (f && Number.isFinite(f.modTs) && f.modTs > maxTs) maxTs = f.modTs;
    const nowTs = dossier.recency && Number.isFinite(dossier.recency.nowTs) && dossier.recency.nowTs > 0 ? dossier.recency.nowTs : maxTs;
    _idxCache.set(dossier, (idx = { pkgById, pkgColorIdx, roleById, pathToAnn, piercingIdx, codeCycleIdx, unwiredPaths, nowTs }));
    return idx;
  }

  function resolveFileColor(file, axis, isDark, dossier) {
    const m = isDark ? "dark" : "light", fb = isDark ? "#9aa3ae" : "#6d767e", key = String(axis || "filetype").toLowerCase();
    if (!file || key === "filetype" || key === "family") return familyHex(file, isDark, fb);
    const idx = getIdx(dossier);
    if (key === "role") { const ri = idx.roleById.get(file.role); return ri ? familyHex(ri, isDark, fb) : ROLE_COLORS[m][file.role] || fb; }
    if (key === "subsystem") { const sid = file.packageId || file.group || "root", a = SUBSYSTEM_COLORS[m]; return a[(idx.pkgColorIdx.has(sid) ? idx.pkgColorIdx.get(sid) : strHash(sid)) % a.length]; }
    if (key === "coupling") { const r = COUPLING_RAMPS[m], t = Number(file.tangleIndex) || 0, deg = (Number(file.inCode) || 0) + (Number(file.outCode) || 0); return t >= 16 ? r[4] : t >= 9 ? r[3] : t >= 3 || deg >= 8 ? r[2] : deg > 0 ? r[1] : r[0]; }
    if (key === "age" || key === "recency") {
      const t = AGE_COLORS[m], ts = file.modTs; if (!Number.isFinite(ts) || ts <= 0) return t.undated;
      const age = Math.max(0, (idx.nowTs || ts) - ts);
      return age <= 90 ? t.live : age < 3600 ? t.hour : age < 86400 ? t.day : age < 604800 ? t.week : age < 2592000 ? t.month : t.older;
    }
    if (key === "status") {
      if (idx.piercingIdx.has(file.i) || Number(file.cycCode) === 1 || idx.codeCycleIdx.has(file.i)) return POSTURE_COLORS[m]["boundary-friction"];
      const ann = file.path ? idx.pathToAnn.get(file.path) : null; if (ann && ann.posture) return postureHex(ann.posture, isDark);
      if (file.isMonolith) return POSTURE_COLORS[m]["possible-accidental"];
      if (file.maturity === "drifting") return POSTURE_COLORS[m]["boundary-friction"];
      if (file.maturity === "unwired" || (file.path && idx.unwiredPaths.has(file.path))) return POSTURE_COLORS[m]["verification-gap"];
      return file.exported || file.maturity === "production" || file.maturity === "alpha-verified" ? POSTURE_COLORS[m]["essential-core"] : POSTURE_COLORS[m]["structural-note"];
    }
    if (key === "maturity") { const pkg = file.packageId ? idx.pkgById.get(file.packageId) : null; return MATURITY_COLORS[m][file.maturity || (pkg && pkg.maturity) || "unknown"] || MATURITY_COLORS[m].unknown; }
    return familyHex(file, isDark, fb);
  }

  function pkgColor(pkgId, isDark, dossier) {
    const idx = getIdx(dossier), arr = SUBSYSTEM_COLORS[isDark ? "dark" : "light"];
    return arr[(idx.pkgColorIdx.has(pkgId) ? idx.pkgColorIdx.get(pkgId) : strHash(pkgId)) % arr.length];
  }

  function drawTxt(VC, ctx, text, x, y, maxW, font, fill, align, base) {
    if (maxW <= 4 || text == null || text === "") return;
    ctx.save(); ctx.font = font; ctx.fillStyle = fill; ctx.textAlign = align || "left"; ctx.textBaseline = base || "top";
    const s = VC.truncateLabel(ctx, String(text), maxW); if (s) ctx.fillText(s, x, y);
    ctx.restore();
  }

  function drawNumBadge(VC, ctx, x, y, num, col, pal, active, radius) {
    const r = Number.isFinite(radius) ? radius : (active ? 9.2 : 7.5);
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = active ? col : pal.surfaceRaised; ctx.fill();
    ctx.strokeStyle = active ? col : VC.hexWithAlpha(col, 0.88); ctx.lineWidth = active ? 1.8 : 1.2; ctx.stroke();
    ctx.font = `${pal.weightBold || 700} ${num >= 10 ? 8 : 9}px ${pal.fontSans}`;
    ctx.fillStyle = active ? VC.pickReadableInk(col, "#11161c", "#ffffff") : col;
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(String(num), x, y + 0.4);
    ctx.restore();
  }

  // ── Plate 1: Geological Tectonics & Stratigraphic Cross-Section ──────────

  function makeGeologicalTectonicsPlate(VC) {
    const horizonY = (b, x, padL, plotW, padT, plotH) => {
      if (b <= 0) return padT; if (b >= 6) return padT + plotH;
      const bandH = plotH / 6, amp = Math.min(5, bandH * 0.10), u = (x - padL) / Math.max(1, plotW);
      return padT + b * bandH + Math.sin(u * Math.PI * 2.1 + b * 1.15) * amp + Math.cos(u * Math.PI * 4.2 - b * 0.8) * (amp * 0.35);
    };

    function drawBrick(ctx, b, fillCol, pal, opts) {
      const o = opts || {}, isFault = b.isCycle || b.isPiercing, isMono = b.isMonolith;
      const crimson = pal.isDark ? "#f27468" : "#c93b2b";
      const stroke = o.stroke || (isFault ? crimson : isMono ? VC.hoverColor(fillCol, pal.isDark) : VC.hexWithAlpha(pal.surface, 0.85));
      const lw = o.lineWidth != null ? o.lineWidth : (isFault ? 1.65 : isMono ? 1.6 : 0.75);
      const a = o.alpha != null ? o.alpha : 1;
      VC.drawCrispRect(ctx, b.x, b.y, b.w, b.h, { fillStyle: fillCol, strokeStyle: stroke, lineWidth: lw, alpha: a });
      if (isMono && b.h >= 7 && !o.ghost) VC.drawCrispRect(ctx, b.x + 1, b.y + 1, Math.max(1, b.w - 2), 2, { fillStyle: VC.hexWithAlpha(pal.text, pal.isDark ? 0.28 : 0.22), lineWidth: 0, alpha: a });
      if (b.w >= 34 && b.h >= 10 && !o.ghost) {
        ctx.save(); ctx.globalAlpha = a;
        drawTxt(VC, ctx, b.file.name, b.x + 4, b.y + b.h * 0.5, b.w - 8, `${isMono ? (pal.weightBold || 700) : (pal.weightMedium || 550)} 8.5px ${pal.fontSans}`, VC.pickReadableInk(fillCol, "#11161c", "#ffffff"), "left", "middle");
        ctx.restore();
      }
    }

    function drawFaultLine(ctx, x0, y0, x1, y1, col, seed) {
      const dx = x1 - x0, dy = y1 - y0, dist = Math.hypot(dx, dy) || 1;
      const steps = clamp(Math.round(dist / 24), 4, 10), nx = -dy / dist, ny = dx / dist;
      ctx.save(); ctx.beginPath(); ctx.moveTo(x0, y0);
      for (let i = 1; i < steps; i++) {
        const t = i / steps, jag = (3.4 + ((seed + i * 7) % 3)) * ((i + seed) % 2 === 0 ? 1 : -1);
        ctx.lineTo(x0 + dx * t + nx * jag, y0 + dy * t + ny * jag);
      }
      ctx.lineTo(x1, y1);
      ctx.strokeStyle = VC.hexWithAlpha(col, 0.18); ctx.lineWidth = 4.6; ctx.stroke();
      ctx.strokeStyle = VC.hexWithAlpha(col, 0.9); ctx.lineWidth = 1.5; ctx.stroke();
      ctx.restore();
    }

    return {
      id: "geological_tectonics", title: "Geological Tectonics & Stratigraphic Cross-Section",
      category: "complexity", maturity: "core", badge: "Band 3", surface: "dossier", order: 3.1,
      layoutKey(raw, st, dims) {
        const d = unwrapD(raw), s = st || {};
        return `tect|${objId(d)}|${(d.files || []).length}|${(d.annotations || []).length}|${s.showReviewLens === false ? 0 : 1}|${s.includeAllRoles ? 1 : 0}|${s.selectedPackageId || ""}|${s.colorAxis || "filetype"}|${normCutoff(s.timeCutoffTs) ?? ""}|${dims.w}x${dims.h}`;
      },
      computeLayout(raw, st, dims) {
        const d = unwrapD(raw), s = st || {}, idx = getIdx(d);
        const allFiles = Array.isArray(d.files) ? d.files : [], rawAnns = Array.isArray(d.annotations) ? d.annotations : [];
        const edgesCode = (d.edges && Array.isArray(d.edges.code)) ? d.edges.code : [];
        const showReviewLens = s.showReviewLens !== false, includeAll = !!s.includeAllRoles;
        const colorAxis = s.colorAxis || "filetype", timeCutoffTs = normCutoff(s.timeCutoffTs), selectedPackageId = s.selectedPackageId || null;
        const padL = 96, padR = 14, padT = 34, padB = 20, plotW = Math.max(120, dims.w - padL - padR), plotH = Math.max(120, dims.h - padT - padB);

        const annTargets = new Set();
        if (showReviewLens) for (const a of rawAnns) if (a && Array.isArray(a.targets)) for (const tp of a.targets) if (tp) annTargets.add(tp);
        const nonHarness = allFiles.filter((f) => f && f.role !== "generated-harness" && f.role !== "fixture");
        let vis = includeAll ? nonHarness : nonHarness.filter((f) => f.role === "authored-source" || (showReviewLens && f.path && annTargets.has(f.path)));
        if (!vis.length) vis = nonHarness.length ? nonHarness : allFiles.filter(Boolean);

        // Top 6–8 subsystem/package columns
        const byPkg = new Map();
        for (const f of vis) {
          const pid = f.packageId || f.group || "root";
          let g = byPkg.get(pid); if (!g) byPkg.set(pid, (g = { id: pid, pkg: idx.pkgById.get(pid) || null, files: [], loc: 0 }));
          g.files.push(f); g.loc += Math.max(0, Number(f.loc) || 0);
        }
        const sortedPkgs = Array.from(byPkg.values()).sort((a, b) => b.loc - a.loc || b.files.length - a.files.length || a.id.localeCompare(b.id));
        const colGroups = sortedPkgs.length > 8 ? sortedPkgs.slice(0, 7) : sortedPkgs.slice(0, 8);
        if (sortedPkgs.length > 8) {
          const tail = sortedPkgs.slice(7), files = []; let loc = 0;
          for (const g of tail) { files.push(...g.files); loc += g.loc; }
          colGroups.push({ id: "__other__", pkg: null, label: `Other (${tail.length})`, files, loc });
        }
        const weights = colGroups.map((g) => 0.45 + 0.55 * Math.sqrt(Math.max(10, g.loc)));
        const totW = weights.reduce((a, b) => a + b, 0) || 1, columns = [];
        let curX = padL;
        for (let ci = 0; ci < colGroups.length; ci++) {
          const g = colGroups[ci], cw = ci === colGroups.length - 1 ? padL + plotW - curX : Math.max(44, (weights[ci] / totW) * plotW);
          columns.push({ id: g.id, name: g.label || (g.pkg && g.pkg.name) || g.id, files: g.files, loc: g.loc, x: curX, w: Math.max(20, cw) });
          curX += cw;
        }

        // Pack horizontal mineral masonry bricks sized by √LOC inside 6 depth strata (S0 bottom -> S5 top)
        let maxLayer = 0, maxSqrtLoc = 10;
        for (const f of vis) {
          const lv = Math.max(0, Number(f.layerCode) || 0); if (lv > maxLayer) maxLayer = lv;
          const sq = Math.sqrt(Math.max(10, Number(f.loc) || 10)); if (sq > maxSqrtLoc) maxSqrtLoc = sq;
        }
        const toStratum = (f) => { const lv = Math.max(0, Number(f.layerCode) || 0); return lv === 0 ? 0 : maxLayer <= 5 ? Math.min(5, lv) : 1 + Math.min(4, Math.floor(((lv - 1) / Math.max(1, maxLayer - 1)) * 4.999)); };
        const bandH = plotH / 6, amp = Math.min(5, bandH * 0.10);
        const bricks = [], brickByIdx = new Map(), brickByPath = new Map();
        for (const col of columns) {
          const cells = [[], [], [], [], [], []];
          for (const f of col.files) cells[toStratum(f)].push(f);
          for (let sIdx = 0; sIdx < 6; sIdx++) {
            const list = cells[sIdx]; if (!list.length) continue;
            list.sort((a, b) => (Number(b.loc) || 0) - (Number(a.loc) || 0) || (Number(b.wsiCode) || 0) - (Number(a.wsiCode) || 0) || String(a.name).localeCompare(String(b.name)));
            const cellY = padT + (5 - sIdx) * bandH + amp + 2.5, cellH = Math.max(8, bandH - amp * 2 - 5);
            const cellX = col.x + 3.5, cellW = Math.max(12, col.w - 7);
            const nRows = clamp(Math.ceil(Math.sqrt(list.length * (cellH / Math.max(20, cellW)) * 1.9)), 1, Math.min(list.length, Math.max(1, Math.floor((cellH + 2) / 6.5))));
            const rows = Array.from({ length: nRows }, () => ({ items: [], sum: 0 }));
            for (const f of list) {
              let best = rows[0]; for (let r = 1; r < nRows; r++) if (rows[r].sum < best.sum) best = rows[r];
              const wt = Math.sqrt(Math.max(10, Number(f.loc) || 10)); best.items.push({ f, wt }); best.sum += wt;
            }
            const used = rows.filter((r) => r.items.length > 0), rowGap = 2;
            const bh = clamp((cellH - (used.length - 1) * rowGap) / used.length, 4.5, 14);
            const y0 = cellY + Math.max(0, cellH - (used.length * bh + (used.length - 1) * rowGap));
            for (let ri = 0; ri < used.length; ri++) {
              const row = used[ri], by = y0 + (used.length - 1 - ri) * (bh + rowGap), gap = row.items.length > 10 ? 1 : 2;
              const availW = Math.max(8, cellW - (row.items.length - 1) * gap);
              const rowW = Math.min(availW, Math.max(row.items.length * 5, availW * clamp(row.sum / (maxSqrtLoc * 1.55), 0.24, 1)));
              let bx = cellX + (ri % 2 === 1 && rowW + 5 < availW ? 4 : 0);
              for (const { f, wt } of row.items) {
                const cw = Math.min(Math.max(4, (wt / (row.sum || 1)) * rowW), cellX + cellW - bx);
                if (cw < 2) break;
                const b = {
                  file: f, pkgId: f.packageId || f.group || "root", colId: col.id, stratum: sIdx,
                  x: bx, y: by, w: cw, h: bh, cx: bx + cw * 0.5, cy: by + bh * 0.5,
                  isMonolith: !!(f.isMonolith || Number(f.loc) >= 1000),
                  isCycle: Number(f.cycCode) === 1 || idx.codeCycleIdx.has(f.i), isPiercing: idx.piercingIdx.has(f.i),
                };
                bricks.push(b); brickByIdx.set(f.i, b); if (f.path) brickByPath.set(f.path, b);
                bx += cw + gap;
              }
            }
          }
        }

        // Warm-amber Hub Magma Conduits rising from top watershed bedrock hubs (wsiCode)
        const maxConsumerY = new Map();
        for (const e of edgesCode) {
          const bf = brickByIdx.get(e.f), bt = brickByIdx.get(e.t);
          if (bf && bt) maxConsumerY.set(e.t, Math.min(maxConsumerY.has(e.t) ? maxConsumerY.get(e.t) : bt.cy, bf.cy));
        }
        const conduits = bricks.filter((b) => (Number(b.file.wsiCode) || 0) > 0 || (Number(b.file.inCode) || 0) > 0)
          .sort((a, b) => (a.stratum === 0 ? -1 : 0) - (b.stratum === 0 ? -1 : 0) || (Number(b.file.wsiCode) || 0) - (Number(a.file.wsiCode) || 0) || (Number(b.file.inCode) || 0) - (Number(a.file.inCode) || 0))
          .slice(0, 5)
          .map((b, i) => ({
            x: b.cx, yBot: b.cy, seed: i + 1,
            yTop: clamp(Math.min(maxConsumerY.has(b.file.i) ? maxConsumerY.get(b.file.i) - 6 : b.cy - bandH * 2, b.cy - bandH * 1.4), padT + 6, b.cy - 10),
            strength: clamp(0.45 + Math.log2(1 + (Number(b.file.wsiCode) || Number(b.file.inCode) || 1)) * 0.22, 0.5, 1.3),
          }));

        // Jagged crimson Fault Lines for code cycles & private-piercing hotspots
        const faults = [], seenFault = new Set();
        for (const e of edgesCode) {
          if (!e || (!e.privatePiercing && Number(e.cyc) !== 1)) continue;
          const bf = brickByIdx.get(e.f), bt = brickByIdx.get(e.t);
          if (!bf || !bt || bf === bt) continue;
          const key = `${Math.min(e.f, e.t)}:${Math.max(e.f, e.t)}`; if (seenFault.has(key)) continue; seenFault.add(key);
          faults.push({ x0: bf.cx, y0: bf.cy, x1: bt.cx, y1: bt.cy, seed: faults.length + 1 });
          if (faults.length >= 14) break;
        }
        if (!faults.length) {
          for (const b of bricks) if (b.isCycle || b.isPiercing) {
            faults.push({ x0: b.cx - 8, y0: Math.max(padT + 4, b.y - 14), x1: b.cx + 8, y1: Math.min(padT + plotH - 4, b.y + b.h + 14), seed: faults.length + 1 });
            if (faults.length >= 8) break;
          }
        }

        // Review Lens pins anchored to annotated bricks
        const pins = [];
        for (let i = 0; i < rawAnns.length; i++) {
          const ann = rawAnns[i]; if (!ann || !Array.isArray(ann.targets)) continue;
          const members = [], seenM = new Set();
          for (const tp of ann.targets) { const b = brickByPath.get(tp); if (b && !seenM.has(b.file.i)) { seenM.add(b.file.i); members.push(b); } }
          if (!members.length) continue;
          const anchor = members[0];
          let px = clamp(anchor.x + anchor.w - 4, padL + 10, padL + plotW - 10), py = clamp(anchor.y - 3, padT + 10, padT + plotH - 10);
          for (const prev of pins) if (Math.hypot(px - prev.x, py - prev.y) < 17) px = clamp(px - 17, padL + 10, padL + plotW - 10);
          pins.push({ annotation: ann, annIndex: i + 1, x: px, y: py, file: anchor.file, members });
        }

        return { w: dims.w, h: dims.h, padL, padT, plotW, plotH, bandH, columns, bricks, brickByIdx, conduits, faults, pins, showReviewLens, colorAxis, timeCutoffTs, selectedPackageId, edgesCode, dossier: d };
      },
      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal), { padL, padT, plotW, plotH } = layout;
        VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, lineWidth: 0 });
        if (!layout.bricks.length) { drawTxt(VC, ctx, "No files match current Tectonics filters.", layout.w * 0.5, layout.h * 0.5, Math.max(40, layout.w - 40), `${pal.weightMedium || 550} 12px ${pal.fontSans}`, pal.textMuted, "center", "middle"); return; }

        VC.drawCrispRect(ctx, padL, padT, plotW, plotH, { fillStyle: pal.surface, strokeStyle: pal.border, lineWidth: 1 });
        const segs = Math.max(24, Math.min(72, Math.round(plotW / 14)));
        ctx.save(); ctx.beginPath(); ctx.rect(padL + 1, padT + 1, Math.max(0, plotW - 2), Math.max(0, plotH - 2)); ctx.clip();
        for (let sIdx = 0; sIdx < 6; sIdx++) {
          const topB = 5 - sIdx, meta = STRATA_META[sIdx];
          ctx.beginPath();
          for (let k = 0; k <= segs; k++) { const x = padL + (k / segs) * plotW, y = horizonY(topB, x, padL, plotW, padT, plotH); k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
          for (let k = segs; k >= 0; k--) { const x = padL + (k / segs) * plotW; ctx.lineTo(x, horizonY(topB + 1, x, padL, plotW, padT, plotH)); }
          ctx.closePath();
          ctx.fillStyle = VC.hexWithAlpha(pal.isDark ? meta.tintD : meta.tintL, pal.isDark ? 0.16 + (5 - sIdx) * 0.025 : 0.055 + (5 - sIdx) * 0.012); ctx.fill();
        }
        for (let b = 1; b <= 5; b++) {
          ctx.beginPath();
          for (let k = 0; k <= segs; k++) { const x = padL + (k / segs) * plotW, y = horizonY(b, x, padL, plotW, padT, plotH); k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
          ctx.strokeStyle = VC.hexWithAlpha(pal.borderStrong, pal.isDark ? 0.58 : 0.65); ctx.lineWidth = 1; ctx.stroke();
        }
        for (let ci = 0; ci < layout.columns.length; ci++) {
          const c = layout.columns[ci];
          if (layout.selectedPackageId && c.id === layout.selectedPackageId) VC.drawCrispRect(ctx, c.x, padT, c.w, plotH, { fillStyle: VC.hexWithAlpha(pkgColor(c.id, pal.isDark, layout.dossier), pal.isDark ? 0.11 : 0.06), lineWidth: 0 });
          if (ci > 0) { const lx = Math.round(c.x) + 0.5; ctx.beginPath(); ctx.moveTo(lx, padT); ctx.lineTo(lx, padT + plotH); ctx.strokeStyle = pal.borderSubtle; ctx.lineWidth = 1; ctx.stroke(); }
        }
        const magmaCol = pal.isDark ? "#fbbf24" : "#d97706";
        for (const mc of layout.conduits) {
          const dy = mc.yBot - mc.yTop; if (dy <= 6) continue;
          const steps = Math.max(8, Math.round(dy / 16));
          const trace = () => {
            ctx.beginPath(); ctx.moveTo(mc.x, mc.yBot);
            for (let i = 1; i <= steps; i++) { const t = i / steps; ctx.lineTo(mc.x + Math.sin(t * Math.PI * 3 + mc.seed * 1.7) * 2.4 * (1 - Math.abs(t - 0.5)), mc.yBot - dy * t); }
          };
          trace(); ctx.strokeStyle = VC.hexWithAlpha(magmaCol, pal.isDark ? 0.13 : 0.11); ctx.lineWidth = 11 * mc.strength; ctx.stroke();
          trace(); ctx.strokeStyle = VC.hexWithAlpha(magmaCol, pal.isDark ? 0.28 : 0.22); ctx.lineWidth = 5 * mc.strength; ctx.stroke();
          trace(); ctx.strokeStyle = VC.hexWithAlpha(magmaCol, 0.85); ctx.lineWidth = 1.5; ctx.stroke();
          ctx.beginPath(); ctx.arc(mc.x, mc.yBot, 5, 0, Math.PI * 2); ctx.fillStyle = VC.hexWithAlpha(magmaCol, 0.3); ctx.fill(); ctx.strokeStyle = magmaCol; ctx.lineWidth = 1.1; ctx.stroke();
        }
        const selPkg = layout.selectedPackageId, cutoff = layout.timeCutoffTs;
        for (const b of layout.bricks) {
          const post = isPostCutoff(b.file, cutoff);
          drawBrick(ctx, b, resolveFileColor(b.file, layout.colorAxis, pal.isDark, layout.dossier), pal, { alpha: post ? 0.18 : (selPkg && b.pkgId !== selPkg ? 0.22 : 0.88), ghost: post });
        }
        const faultCol = pal.isDark ? "#f27468" : "#c93b2b";
        for (const fl of layout.faults) drawFaultLine(ctx, fl.x0, fl.y0, fl.x1, fl.y1, faultCol, fl.seed);
        if (layout.showReviewLens) {
          for (const pin of layout.pins) {
            const pCol = postureHex(pin.annotation.posture, pal.isDark);
            if (cutoff != null && isPostCutoff(pin.file, cutoff)) { ctx.save(); ctx.globalAlpha = 0.24; drawNumBadge(VC, ctx, pin.x, pin.y, pin.annIndex, pCol, pal, false, 7.5); ctx.restore(); }
            else drawNumBadge(VC, ctx, pin.x, pin.y, pin.annIndex, pCol, pal, false, 7.5);
          }
        }
        ctx.restore();

        for (const c of layout.columns) {
          const acc = pkgColor(c.id, pal.isDark, layout.dossier), isSel = layout.selectedPackageId === c.id;
          VC.drawCrispRect(ctx, c.x, 4, c.w, padT - 6, { fillStyle: isSel ? VC.hexWithAlpha(acc, pal.isDark ? 0.18 : 0.10) : pal.surfaceRaised, strokeStyle: isSel ? acc : pal.border, lineWidth: isSel ? 1.4 : 1 });
          VC.drawCrispRect(ctx, c.x + 1, 5, Math.max(1, c.w - 2), 2, { fillStyle: acc, lineWidth: 0 });
          drawTxt(VC, ctx, c.name, c.x + 5, 9, c.w - 10, `${pal.weightBold || 700} 9.5px ${pal.fontSans}`, pal.text, "left", "top");
          drawTxt(VC, ctx, `${c.files.length}f · ${fmtLoc(c.loc)}`, c.x + 5, 20, c.w - 10, `${pal.weightMonoNormal || 400} 8.5px ${pal.fontMono}`, pal.textMuted, "left", "top");
        }
        for (let sIdx = 0; sIdx < 6; sIdx++) drawTxt(VC, ctx, STRATA_META[sIdx].label, padL - 7, padT + (5 - sIdx + 0.5) * layout.bandH, padL - 12, `${sIdx === 0 || sIdx === 5 ? (pal.weightBold || 700) : (pal.weightMedium || 550)} 9px ${pal.fontSans}`, sIdx === 0 ? pal.text : pal.textMeta, "right", "middle");
        drawTxt(VC, ctx, "Bedrock L0 → Apex · Brick Width ∝ √LOC · Amber: Hub Magma · Crimson: Faults", padL + plotW * 0.5, layout.h - 4, plotW, `${pal.weightMedium || 550} 8.5px ${pal.fontSans}`, pal.textMuted, "center", "bottom");
      },
      paintOverlay(ctx, layout, hover, rawPal) {
        if (!layout || !layout.bricks.length || !hover) return;
        const pal = normPal(rawPal), { padL, padT, plotW, plotH } = layout;
        const ptrAnnId = hover.type === "annotation" ? ((hover.annotation && hover.annotation.id) || hover.id || hover.annotationId || null) : null;
        const ptrFile = hover.type === "file" && hover.file ? layout.brickByIdx.get(hover.file.i) : null;
        const activeAnnId = ptrAnnId || (!ptrFile && (hover.hoveredAnnotationId || hover.annotationId) ? (hover.hoveredAnnotationId || hover.annotationId) : null);

        if (activeAnnId) {
          const pin = layout.pins.find((p) => p.annotation.id === activeAnnId); if (!pin) return;
          const pCol = postureHex(pin.annotation.posture, pal.isDark);
          ctx.save(); ctx.beginPath(); ctx.rect(padL + 1, padT + 1, Math.max(0, plotW - 2), Math.max(0, plotH - 2)); ctx.clip();
          VC.drawCrispRect(ctx, padL, padT, plotW, plotH, { fillStyle: pal.surface, alpha: pal.isDark ? 0.62 : 0.64, lineWidth: 0 });
          for (let i = 1; i < pin.members.length; i++) VC.drawGracefulArc(ctx, pin.members[0].cx, pin.members[0].cy, pin.members[i].cx, pin.members[i].cy, { curvature: i % 2 ? 0.18 : -0.18, maxOffset: 42, color: pCol, alpha: 0.9, lineWidth: 1.6, dash: [4, 3] });
          for (const mb of pin.members) drawBrick(ctx, mb, VC.hoverColor(resolveFileColor(mb.file, layout.colorAxis, pal.isDark, layout.dossier), pal.isDark), pal, { stroke: pCol, lineWidth: 2, alpha: 1 });
          drawNumBadge(VC, ctx, pin.x, pin.y, pin.annIndex, pCol, pal, true, 9.2);
          const lbl = `#${pin.annIndex} · ${pin.annotation.title || pin.file.name}`;
          ctx.font = `${pal.weightBold || 700} 9.5px ${pal.fontSans}`;
          const tw = Math.min(240, Math.max(84, Math.ceil(ctx.measureText(lbl).width) + 14));
          VC.drawPill(ctx, clamp(pin.x + 12, padL + 6, padL + plotW - tw - 6), clamp(pin.y - 9, padT + 6, padT + plotH - 24), tw, 18, { radius: 2, fillStyle: pal.surfaceRaised, strokeStyle: pCol, lineWidth: 1.3, label: lbl, font: `${pal.weightBold || 700} 9.5px ${pal.fontSans}`, textColor: pCol, alpha: 0.98 });
          ctx.restore();
          return;
        }
        if (ptrFile) {
          const fi = ptrFile.file.i, inCol = pal.isDark ? "#4fd18e" : "#0d8a5f", outCol = pal.isDark ? "#f3a74d" : "#cc5121", faultCol = pal.isDark ? "#f27468" : "#c93b2b";
          ctx.save(); ctx.beginPath(); ctx.rect(padL + 1, padT + 1, Math.max(0, plotW - 2), Math.max(0, plotH - 2)); ctx.clip();
          for (const e of layout.edgesCode) {
            const isOut = e.f === fi, isIn = e.t === fi; if (!isOut && !isIn) continue;
            const peer = layout.brickByIdx.get(isOut ? e.t : e.f); if (!peer || peer === ptrFile) continue;
            const eCol = (e.privatePiercing || Number(e.cyc) === 1) ? faultCol : isOut ? outCol : inCol;
            VC.drawGracefulArc(ctx, isOut ? ptrFile.cx : peer.cx, isOut ? ptrFile.cy : peer.cy, isOut ? peer.cx : ptrFile.cx, isOut ? peer.cy : ptrFile.cy, { curvature: isOut ? 0.18 : -0.18, maxOffset: 46, color: eCol, alpha: 0.88, lineWidth: e.privatePiercing ? 1.9 : 1.4, dash: e.privatePiercing ? [5, 3] : undefined, arrow: { size: 6, fill: true } });
            drawBrick(ctx, peer, VC.hoverColor(resolveFileColor(peer.file, layout.colorAxis, pal.isDark, layout.dossier), pal.isDark), pal, { stroke: eCol, lineWidth: 1.6, alpha: 1 });
          }
          const hCol = VC.hoverColor(resolveFileColor(ptrFile.file, layout.colorAxis, pal.isDark, layout.dossier), pal.isDark);
          drawBrick(ctx, ptrFile, hCol, pal, { stroke: pal.text, lineWidth: 2, alpha: 1 });
          const tag = `${ptrFile.file.name} · ${fmtLoc(ptrFile.file.loc)} LOC · L${ptrFile.file.layerCode || 0}`;
          ctx.font = `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`;
          const tw = Math.min(230, Math.ceil(ctx.measureText(tag).width) + 12);
          VC.drawPill(ctx, clamp(ptrFile.cx - tw * 0.5, padL + 4, padL + plotW - tw - 4), clamp(ptrFile.y - 21, padT + 4, padT + plotH - 22), tw, 17, { radius: 2, fillStyle: pal.surfaceRaised, strokeStyle: hCol, lineWidth: 1.25, label: tag, font: `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`, textColor: pal.text, alpha: 0.96 });
          ctx.restore();
          return;
        }
        if (hover.hoveredPackageId) {
          const col = layout.columns.find((c) => c.id === hover.hoveredPackageId);
          if (col) VC.drawCrispRect(ctx, col.x, padT, col.w, plotH, { strokeStyle: VC.hoverColor(pkgColor(col.id, pal.isDark, layout.dossier), pal.isDark), lineWidth: 1.8 });
        }
      },
      hitTest(layout, x, y) {
        if (!layout || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        if (layout.showReviewLens) {
          for (let i = layout.pins.length - 1; i >= 0; i--) {
            const p = layout.pins[i]; if (Math.hypot(x - p.x, y - p.y) <= 12) return { type: "annotation", annotation: p.annotation, annIndex: p.annIndex, x: p.x, y: p.y, file: p.file };
          }
        }
        for (let i = layout.bricks.length - 1; i >= 0; i--) {
          const b = layout.bricks[i]; if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return { type: "file", file: b.file, rect: { x: b.x, y: b.y, w: b.w, h: b.h } };
        }
        return null;
      },
    };
  }

  // ── Plate 2: Tufte Small-Multiples Architectural X-Ray Grid ──────────────

  function makeSubsystemXrayMultiplesPlate(VC) {
    const RIBBON_ROLES = ["authored-source", "test", "doc", "config-ci", "fixture", "generated-harness"];

    return {
      id: "subsystem_xray_multiples", title: "Tufte Small-Multiples Architectural X-Ray Grid",
      category: "complexity", maturity: "core", badge: "Band 3", surface: "dossier", order: 3.2,
      layoutKey(raw, st, dims) {
        const d = unwrapD(raw), s = st || {};
        return `xray|${objId(d)}|${(d.files || []).length}|${(d.packages || []).length}|${s.selectedPackageId || ""}|${s.colorAxis || "filetype"}|${normCutoff(s.timeCutoffTs) ?? ""}|${dims.w}x${dims.h}`;
      },
      computeLayout(raw, st, dims) {
        const d = unwrapD(raw), s = st || {}, allFiles = Array.isArray(d.files) ? d.files : [];
        const edgesCode = (d.edges && Array.isArray(d.edges.code)) ? d.edges.code : [];
        const colorAxis = s.colorAxis || "filetype", timeCutoffTs = normCutoff(s.timeCutoffTs), selectedPackageId = s.selectedPackageId || null;

        const byPkg = new Map(), fileByIdx = new Map();
        for (const p of Array.isArray(d.packages) ? d.packages : []) if (p && p.id) byPkg.set(p.id, { id: p.id, pkg: p, files: [], authored: [], authoredLoc: 0, totalLoc: 0, roleLoc: {} });
        for (const f of allFiles) {
          if (!f) continue; fileByIdx.set(f.i, f);
          const pid = f.packageId || f.group || "root", loc = Math.max(0, Number(f.loc) || 0);
          let g = byPkg.get(pid); if (!g) byPkg.set(pid, (g = { id: pid, pkg: { id: pid, name: pid }, files: [], authored: [], authoredLoc: 0, totalLoc: 0, roleLoc: {} }));
          g.files.push(f); g.totalLoc += loc;
          if (f.role === "authored-source") { g.authored.push(f); g.authoredLoc += loc; }
          g.roleLoc[f.role || "authored-source"] = (g.roleLoc[f.role || "authored-source"] || 0) + Math.max(1, loc);
        }
        const groups = Array.from(byPkg.values()).filter((g) => g.files.length > 0)
          .sort((a, b) => b.authoredLoc - a.authoredLoc || b.totalLoc - a.totalLoc || b.files.length - a.files.length || a.id.localeCompare(b.id)).slice(0, 12);

        let globalMaxLog = Math.log10(50);
        for (const g of groups) for (const f of (g.authored.length ? g.authored : g.files)) { const lv = Math.log10(Math.max(10, Number(f.loc) || 10)); if (lv > globalMaxLog) globalMaxLog = lv; }

        const crossOut = new Map(), crossIn = new Map(), internalEdgesByPkg = new Map();
        const incMap = (outer, a, b) => { let m = outer.get(a); if (!m) outer.set(a, (m = new Map())); m.set(b, (m.get(b) || 0) + 1); };
        for (const e of edgesCode) {
          if (!e) continue; const ff = fileByIdx.get(e.f), ft = fileByIdx.get(e.t); if (!ff || !ft) continue;
          const pf = ff.packageId || ff.group || "root", pt = ft.packageId || ft.group || "root";
          if (pf === pt) { let l = internalEdgesByPkg.get(pf); if (!l) internalEdgesByPkg.set(pf, (l = [])); l.push(e); }
          else { incMap(crossOut, pf, pt); incMap(crossIn, pt, pf); }
        }
        for (const sm of Array.isArray(d.seams) ? d.seams : []) {
          if (sm && sm.from && sm.to && sm.from !== sm.to && byPkg.has(sm.from) && byPkg.has(sm.to) && !(crossOut.get(sm.from) && crossOut.get(sm.from).has(sm.to))) { incMap(crossOut, sm.from, sm.to); incMap(crossIn, sm.to, sm.from); }
        }

        const n = groups.length;
        const cols = n <= 1 ? 1 : (n === 4 && dims.w < 1100 ? 2 : clamp(dims.w >= 1020 ? 4 : dims.w >= 640 ? 3 : 2, 2, Math.min(4, Math.max(2, n))));
        const rows = Math.max(1, Math.ceil(n / cols)), pad = 12, gap = 10;
        const cardW = Math.max(120, (dims.w - pad * 2 - (cols - 1) * gap) / cols), cardH = Math.max(84, (dims.h - pad * 2 - (rows - 1) * gap) / rows);
        const cards = [], cardById = new Map();

        for (let ci = 0; ci < n; ci++) {
          const g = groups[ci], x = pad + (ci % cols) * (cardW + gap), y = pad + Math.floor(ci / cols) * (cardH + gap);
          const headH = 24, bodyY = y + headH + 5, bodyH = Math.max(28, cardH - headH - 17), bodyX = x + 8, bodyW = Math.max(40, cardW - 16);
          const skyW = Math.max(24, Math.floor(bodyW * 0.65)), matX = bodyX + skyW + 6, matW = Math.max(16, bodyW - skyW - 6);

          const pool = (g.authored.length ? g.authored : g.files).slice().sort((a, b) => (Number(b.loc) || 0) - (Number(a.loc) || 0) || String(a.name).localeCompare(String(b.name)));
          const topSky = pool.slice(0, 18), barGap = topSky.length > 12 ? 1.5 : 2.5;
          const bw = Math.max(3, Math.min(18, (skyW - Math.max(0, topSky.length - 1) * barGap) / Math.max(1, topSky.length)));
          const bars = topSky.map((f, bi) => {
            const bh = Math.max(3, Math.round(clamp(Math.log10(Math.max(10, Number(f.loc) || 10)) / Math.max(1, globalMaxLog), 0.08, 1) * (bodyH - 4)));
            return { file: f, x: bodyX + bi * (bw + barGap), y: bodyY + bodyH - bh, w: bw, h: bh, isMonolith: !!(f.isMonolith || Number(f.loc) >= 1000) };
          });

          const intEdges = internalEdgesByPkg.get(g.id) || [], degMap = new Map();
          for (const e of intEdges) { degMap.set(e.f, (degMap.get(e.f) || 0) + 1); degMap.set(e.t, (degMap.get(e.t) || 0) + 1); }
          const matFiles = pool.slice().sort((a, b) => (degMap.get(b.i) || 0) - (degMap.get(a.i) || 0) || (Number(b.loc) || 0) - (Number(a.loc) || 0)).slice(0, 10);
          const posByFile = new Map(matFiles.map((f, i) => [f.i, i])), matCells = [], seenCell = new Set();
          for (const e of intEdges) {
            const r = posByFile.get(e.f), c = posByFile.get(e.t);
            if (r != null && c != null && !seenCell.has(`${r}:${c}`)) { seenCell.add(`${r}:${c}`); matCells.push({ r, c, fault: !!(e.privatePiercing || Number(e.cyc) === 1) }); }
          }
          const matSize = Math.max(14, Math.min(matW, bodyH - 8));
          const matRect = { x: matX + Math.max(0, Math.floor((matW - matSize) * 0.5)), y: bodyY + Math.max(0, Math.floor((bodyH - matSize) * 0.5)), size: matSize, n: matFiles.length, cells: matCells };
          const roleTot = RIBBON_ROLES.reduce((acc, r) => acc + (g.roleLoc[r] || 0), 0) || 1;
          const ribbon = RIBBON_ROLES.map((r) => ({ role: r, share: (g.roleLoc[r] || 0) / roleTot })).filter((seg) => seg.share > 0);
          const card = {
            id: g.id, pkg: g.pkg, name: (g.pkg && g.pkg.name) || g.id, x, y, w: cardW, h: cardH, headH, bodyX, bodyY, bodyH, skyW,
            authoredFiles: g.authored.length, authoredLoc: g.authoredLoc, totalFiles: g.files.length, totalLoc: g.totalLoc,
            bars, matRect, ribbon, domFile: topSky[0] || g.files[0] || null,
          };
          cards.push(card); cardById.set(g.id, card);
        }
        return { w: dims.w, h: dims.h, cards, cardById, crossOut, crossIn, colorAxis, timeCutoffTs, selectedPackageId, dossier: d };
      },
      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal), m = pal.isDark ? "dark" : "light", cutoff = layout.timeCutoffTs;
        VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, lineWidth: 0 });
        if (!layout.cards.length) { drawTxt(VC, ctx, "No subsystems discovered for X-Ray small multiples.", layout.w * 0.5, layout.h * 0.5, Math.max(40, layout.w - 40), `${pal.weightMedium || 550} 12px ${pal.fontSans}`, pal.textMuted, "center", "middle"); return; }

        for (const c of layout.cards) {
          const domCol = c.domFile ? resolveFileColor(c.domFile, layout.colorAxis, pal.isDark, layout.dossier) : pkgColor(c.id, pal.isDark, layout.dossier);
          const isSel = layout.selectedPackageId === c.id;
          VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, { fillStyle: pal.surface, strokeStyle: isSel ? domCol : pal.border, lineWidth: isSel ? 1.8 : 1 });
          const hdrBot = Math.round(c.y + c.headH) + 0.5;
          ctx.save(); ctx.beginPath(); ctx.moveTo(c.x + 1, hdrBot); ctx.lineTo(c.x + c.w - 1, hdrBot); ctx.strokeStyle = pal.borderSubtle; ctx.lineWidth = 1; ctx.stroke();
          ctx.beginPath(); ctx.arc(c.x + 11, c.y + c.headH * 0.5, 3.6, 0, Math.PI * 2); ctx.fillStyle = domCol; ctx.fill(); ctx.restore();

          const stat = c.authoredFiles > 0 ? `${c.authoredFiles}f · ${fmtLoc(c.authoredLoc)}` : `${c.totalFiles}f · ${fmtLoc(c.totalLoc)}`;
          drawTxt(VC, ctx, stat, c.x + c.w - 7, c.y + c.headH * 0.5, Math.min(92, c.w * 0.44), `${pal.weightMonoNormal || 400} 9px ${pal.fontMono}`, pal.textMuted, "right", "middle");
          drawTxt(VC, ctx, c.name, c.x + 19, c.y + c.headH * 0.5, Math.max(24, c.w - Math.min(108, c.w * 0.48) - 18), `${pal.weightBold || 700} 10.5px ${pal.fontSans}`, pal.text, "left", "middle");

          const baseY = Math.round(c.bodyY + c.bodyH) + 0.5, midY = Math.round(c.bodyY + c.bodyH * 0.5) + 0.5, divX = Math.round(c.bodyX + c.skyW + 3) + 0.5;
          ctx.save();
          ctx.beginPath(); ctx.moveTo(c.bodyX, baseY); ctx.lineTo(c.bodyX + c.skyW, baseY); ctx.strokeStyle = pal.borderStrong; ctx.lineWidth = 0.8; ctx.stroke();
          ctx.beginPath(); ctx.moveTo(c.bodyX, midY); ctx.lineTo(c.bodyX + c.skyW, midY); ctx.moveTo(divX, c.bodyY); ctx.lineTo(divX, c.bodyY + c.bodyH); ctx.strokeStyle = pal.borderSubtle; ctx.lineWidth = 0.8; ctx.stroke();
          ctx.restore();
          for (const b of c.bars) {
            const bCol = resolveFileColor(b.file, layout.colorAxis, pal.isDark, layout.dossier);
            VC.drawCrispRect(ctx, b.x, b.y, b.w, b.h, { fillStyle: bCol, alpha: isPostCutoff(b.file, cutoff) ? 0.18 : 0.86, strokeStyle: b.isMonolith ? VC.hoverColor(bCol, pal.isDark) : "", lineWidth: b.isMonolith ? 1 : 0 });
          }

          const mr = c.matRect;
          VC.drawCrispRect(ctx, mr.x, mr.y, mr.size, mr.size, { fillStyle: VC.hexWithAlpha(pal.bg, pal.isDark ? 0.55 : 0.65), strokeStyle: pal.border, lineWidth: 1 });
          if (mr.n > 0) {
            const step = (mr.size - 2) / mr.n, faultCol = pal.isDark ? "#f27468" : "#c93b2b";
            ctx.save();
            ctx.fillStyle = pal.borderSubtle;
            for (let i = 0; i < mr.n; i++) ctx.fillRect(mr.x + 1 + i * step, mr.y + 1 + i * step, Math.max(1, step - 0.5), Math.max(1, step - 0.5));
            for (const cell of mr.cells) { ctx.fillStyle = cell.fault ? faultCol : domCol; ctx.fillRect(mr.x + 1 + cell.c * step, mr.y + 1 + cell.r * step, Math.max(1.5, step - 0.5), Math.max(1.5, step - 0.5)); }
            ctx.restore();
          }

          let rx = c.x + 1; const rwTot = Math.max(1, c.w - 2), ry = c.y + c.h - 6;
          for (let ri = 0; ri < c.ribbon.length; ri++) {
            const seg = c.ribbon[ri], sw = ri === c.ribbon.length - 1 ? c.x + c.w - 1 - rx : seg.share * rwTot;
            if (sw >= 0.5) VC.drawCrispRect(ctx, rx, ry, sw, 5, { fillStyle: ROLE_COLORS[m][seg.role] || pal.textMuted, lineWidth: 0 });
            rx += sw;
          }
        }
      },
      paintOverlay(ctx, layout, hover, rawPal) {
        if (!layout || !layout.cards.length) return;
        const pal = normPal(rawPal);
        const hovFile = hover && hover.type === "file" && hover.file ? hover.file : null;
        const hovPkgId = (hover && hover.type === "package" && hover.pkg && hover.pkg.id) || (hovFile && (hovFile.packageId || hovFile.group)) || (hover && hover.hoveredPackageId) || null;
        const activeId = hovPkgId || layout.selectedPackageId || null;
        if (!activeId || !layout.cardById.has(activeId)) return;

        const depBlue = pal.isDark ? "#5caef3" : "#0277bd", usedAmber = pal.isDark ? "#f3a74d" : "#c45d14";
        const outMap = layout.crossOut.get(activeId) || new Map(), inMap = layout.crossIn.get(activeId) || new Map();

        for (const c of layout.cards) {
          if (c.id === activeId) {
            const domCol = c.domFile ? resolveFileColor(c.domFile, layout.colorAxis, pal.isDark, layout.dossier) : pkgColor(c.id, pal.isDark, layout.dossier);
            const hCol = VC.hoverColor(domCol, pal.isDark);
            VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, { fillStyle: VC.hexWithAlpha(hCol, pal.isDark ? 0.08 : 0.05), strokeStyle: hCol, lineWidth: 2 });
            continue;
          }
          const deps = outMap.get(c.id) || 0, usedBy = inMap.get(c.id) || 0;
          if (!deps && !usedBy) {
            if (hovPkgId) VC.drawCrispRect(ctx, c.x + 1, c.y + 1, c.w - 2, c.h - 2, { fillStyle: pal.bg, alpha: 0.34, lineWidth: 0 });
            continue;
          }
          VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, { strokeStyle: VC.hexWithAlpha(deps && !usedBy ? depBlue : usedAmber, 0.85), lineWidth: 1.5 });
          let by = c.y + c.headH + 4;
          const drawBadge = (txt, col) => {
            ctx.save(); ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`; const bw = Math.min(c.w - 12, Math.ceil(ctx.measureText(txt).width) + 12); ctx.restore();
            VC.drawPill(ctx, c.x + c.w - bw - 6, by, bw, 16, { radius: 2, fillStyle: pal.surfaceRaised, strokeStyle: col, lineWidth: 1.25, label: txt, font: `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`, textColor: col, alpha: 0.96, padX: 4 });
            by += 19;
          };
          if (deps > 0) drawBadge(`↓ ${deps} deps`, depBlue);
          if (usedBy > 0) drawBadge(`↑ ${usedBy} used-by`, usedAmber);
        }

        if (hovFile) {
          const card = layout.cardById.get(activeId), bar = card && card.bars.find((b) => b.file.i === hovFile.i);
          if (bar) {
            const hCol = VC.hoverColor(resolveFileColor(bar.file, layout.colorAxis, pal.isDark, layout.dossier), pal.isDark);
            VC.drawCrispRect(ctx, bar.x, bar.y, bar.w, bar.h, { fillStyle: hCol, strokeStyle: pal.text, lineWidth: 1.5 });
            const tag = `${bar.file.name} · ${fmtLoc(bar.file.loc)} LOC`;
            ctx.save(); ctx.font = `${pal.weightMedium || 550} 9px ${pal.fontSans}`; const tw = Math.min(card.w - 10, Math.ceil(ctx.measureText(tag).width) + 10); ctx.restore();
            VC.drawPill(ctx, clamp(bar.x + bar.w * 0.5 - tw * 0.5, card.x + 5, card.x + card.w - tw - 5), Math.max(card.y + card.headH + 2, bar.y - 19), tw, 16, { radius: 2, fillStyle: pal.surfaceRaised, strokeStyle: hCol, lineWidth: 1.15, label: tag, font: `${pal.weightMedium || 550} 9px ${pal.fontSans}`, textColor: pal.text, alpha: 0.96, padX: 4 });
          }
        }
      },
      hitTest(layout, x, y) {
        if (!layout || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        for (const c of layout.cards) {
          if (x < c.x || x > c.x + c.w || y < c.y || y > c.y + c.h) continue;
          for (let bi = c.bars.length - 1; bi >= 0; bi--) {
            const b = c.bars[bi]; if (x >= b.x - 1 && x <= b.x + b.w + 1 && y >= b.y - 2 && y <= b.y + b.h + 1) return { type: "file", file: b.file, rect: { x: b.x, y: b.y, w: b.w, h: b.h } };
          }
          return { type: "package", pkg: c.pkg, rect: { x: c.x, y: c.y, w: c.w, h: c.h } };
        }
        return null;
      },
    };
  }

  const VizzDossierPlatesLensesA2 = Object.freeze({ makeGeologicalTectonicsPlate, makeSubsystemXrayMultiplesPlate });
  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierPlatesLensesA2;
  if (typeof window !== "undefined") window.VizzDossierPlatesLensesA2 = VizzDossierPlatesLensesA2;
})();
