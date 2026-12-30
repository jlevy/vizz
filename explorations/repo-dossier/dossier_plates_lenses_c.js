// Dossier Canvas2D Alternate Lens Plates (Module C) — Layer 3 (`vz-x94w`)
// Band 5: Watershed Basin (`watershed_basin`) & Radial 4-Axis Hive Plot (`radial_hive_plot`)
// Band 6: Tufte Subsystem Mini-River Multiples (`subsystem_mini_rivers`)
// Pure ES2020 UMD/CJS module (`window.VizzDossierPlatesLensesC` / `module.exports`), zero runtime deps.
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

  const _dossierIdx = new WeakMap(), _objIds = new WeakMap();
  let _nextObjId = 1;
  const fin = (v, fb) => (typeof v === "number" && Number.isFinite(v) ? v : fb);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const unwrapD = (raw) => (raw && raw.dossier ? raw.dossier : raw && typeof raw === "object" ? raw : {});
  const familyHex = (f, d, fb) => (f && (d ? f.colorDark || f.colorLight : f.colorLight || f.colorDark)) || fb;
  const postureHex = (p, d) => POSTURE_COLORS[d ? "dark" : "light"][p] || POSTURE_COLORS[d ? "dark" : "light"]["structural-note"];
  const fmtLoc = (n) => { const v = Number(n) || 0; return v >= 10000 ? `${(v / 1000).toFixed(0)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)); };
  const objId = (o) => { if (!o || typeof o !== "object") return 0; let id = _objIds.get(o); if (!id) _objIds.set(o, (id = _nextObjId++)); return id; };
  const strHash = (s) => { let h = 2166136261, x = String(s || ""); for (let i = 0; i < x.length; i++) { h ^= x.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const normCutoff = (ts) => { if (ts == null || ts === "") return null; const n = Number(ts); return !Number.isFinite(n) || n <= 0 ? null : n > 1e12 ? n / 1000 : n; };
  const isPostCutoff = (f, c) => { if (c == null || !f) return false; const b = Number.isFinite(f.bornTs) && f.bornTs > 0 ? f.bornTs : (Number.isFinite(f.modTs) && f.modTs > 0 ? f.modTs : 0); return b > 0 && b > c; };
  const normLayers = (st) => Object.assign({ "static-import": true, "cjs-facade": true, "browser-global": true, "build-seam": true, "doc-link": false }, (st && (st.layers || st.edgeLayers)) || {});
  const resolveHoverAnnId = (h) => (!h || typeof h !== "object"
    ? null
    : h.type === "annotation"
      ? ((h.annotation && h.annotation.id) || h.id || h.annotationId || null)
      : (h.hoveredAnnotationId || (h.annotation && h.annotation.id) || h.annotationId || null));
  const band5Key = (tag, raw, st, dims) => {
    const d = unwrapD(raw), s = st || {}, L = normLayers(s);
    return `${tag}|${objId(d)}|${Object.keys(L).sort().map((k) => `${k}:${L[k] ? 1 : 0}`).join(",")}|${s.packageFilter || ""}|${s.focusedFileIdx ?? ""}|${s.showReviewLens === false ? 0 : 1}|${s.colorAxis || "filetype"}|${normCutoff(s.timeCutoffTs) ?? ""}|${dims.w}x${dims.h}`;
  };

  function getDossierIdx(dossier) {
    if (!dossier || typeof dossier !== "object") {
      return { pkgById: new Map(), pkgColorIdx: new Map(), roleById: new Map(), pathToAnn: new Map(), pathToAnnIds: new Map(), annById: new Map(), piercingIdx: new Set(), codeCycleIdx: new Set(), unwiredPaths: new Set(), nowTs: 0 };
    }
    let idx = _dossierIdx.get(dossier);
    if (idx) return idx;
    const pkgById = new Map(), pkgColorIdx = new Map(), roleById = new Map(), pathToAnn = new Map(), pathToAnnIds = new Map(), annById = new Map();
    const piercingIdx = new Set(), codeCycleIdx = new Set(), unwiredPaths = new Set();
    const pkgs = Array.isArray(dossier.packages) ? dossier.packages : [];
    for (let i = 0; i < pkgs.length; i++) if (pkgs[i] && pkgs[i].id) { pkgById.set(pkgs[i].id, pkgs[i]); pkgColorIdx.set(pkgs[i].id, i); }
    for (const r of Array.isArray(dossier.roles) ? dossier.roles : []) if (r && r.id) roleById.set(r.id, r);
    for (let i = 0, anns = Array.isArray(dossier.annotations) ? dossier.annotations : []; i < anns.length; i++) {
      const ann = anns[i]; if (!ann || !ann.id) continue;
      const entry = { ann, num: i + 1 }; annById.set(ann.id, entry);
      for (const tp of Array.isArray(ann.targets) ? ann.targets : []) {
        if (!tp) continue;
        if (!pathToAnn.has(tp)) pathToAnn.set(tp, entry);
        let ids = pathToAnnIds.get(tp); if (!ids) pathToAnnIds.set(tp, (ids = new Set())); ids.add(ann.id);
      }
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
    idx = { pkgById, pkgColorIdx, roleById, pathToAnn, pathToAnnIds, annById, piercingIdx, codeCycleIdx, unwiredPaths, nowTs };
    _dossierIdx.set(dossier, idx);
    return idx;
  }

  function resolveFileColor(file, axis, isDark, dossier) {
    const mode = isDark ? "dark" : "light", fb = isDark ? "#9aa3ae" : "#6d767e", key = String(axis || "filetype").toLowerCase();
    if (!file || key === "filetype" || key === "family") return familyHex(file, isDark, fb);
    const idx = getDossierIdx(dossier);
    if (key === "role") { const ri = idx.roleById.get(file.role); return ri ? familyHex(ri, isDark, fb) : ROLE_COLORS[mode][file.role] || fb; }
    if (key === "subsystem") { const sid = file.packageId || file.group || "root", a = SUBSYSTEM_COLORS[mode]; return a[(idx.pkgColorIdx.has(sid) ? idx.pkgColorIdx.get(sid) : strHash(sid)) % a.length]; }
    if (key === "coupling") { const r = COUPLING_RAMPS[mode], t = Number(file.tangleIndex) || 0, deg = (Number(file.inCode) || 0) + (Number(file.outCode) || 0); return t >= 16 ? r[4] : t >= 9 ? r[3] : t >= 3 || deg >= 8 ? r[2] : deg > 0 ? r[1] : r[0]; }
    if (key === "recency" || key === "age") {
      const tiers = AGE_COLORS[mode], ts = file.modTs; if (!Number.isFinite(ts) || ts <= 0) return tiers.undated;
      const age = Math.max(0, (idx.nowTs || ts) - ts);
      return age <= 90 ? tiers.live : age < 3600 ? tiers.hour : age < 86400 ? tiers.day : age < 604800 ? tiers.week : age < 2592000 ? tiers.month : tiers.older;
    }
    if (key === "status") {
      if (idx.piercingIdx.has(file.i) || Number(file.cycCode) === 1 || idx.codeCycleIdx.has(file.i)) return POSTURE_COLORS[mode]["boundary-friction"];
      const ae = file.path ? idx.pathToAnn.get(file.path) : null; if (ae && ae.ann && ae.ann.posture) return postureHex(ae.ann.posture, isDark);
      if (file.isMonolith) return POSTURE_COLORS[mode]["possible-accidental"];
      if (file.maturity === "drifting") return POSTURE_COLORS[mode]["boundary-friction"];
      if (file.maturity === "unwired" || (file.path && idx.unwiredPaths.has(file.path))) return POSTURE_COLORS[mode]["verification-gap"];
      return (file.exported || file.maturity === "production" || file.maturity === "alpha-verified") ? POSTURE_COLORS[mode]["essential-core"] : POSTURE_COLORS[mode]["structural-note"];
    }
    if (key === "maturity") { const pkg = file.packageId ? idx.pkgById.get(file.packageId) : null; return MATURITY_COLORS[mode][file.maturity || (pkg && pkg.maturity) || "unknown"] || MATURITY_COLORS[mode].unknown; }
    return familyHex(file, isDark, fb);
  }

  function normPal(pal) {
    const p = pal && typeof pal === "object" ? pal : {}, d = !!p.isDark;
    return {
      isDark: d, bg: p.bg || (d ? "#11161c" : "#f7f8fa"), surface: p.surface || (d ? "#161c24" : "#ffffff"),
      surfaceRaised: p.surfaceRaised || (d ? "#1d2530" : "#ffffff"), trayBg: p.bandA || (d ? "#131922" : "#f1f4f8"),
      border: p.border || (d ? "#2d3846" : "#d8dee6"), borderStrong: p.borderStrong || (d ? "#425164" : "#b8c2ce"),
      borderSubtle: p.borderSubtle || (d ? "#232d39" : "#e7ecf2"), text: p.text || (d ? "#e6edf5" : "#1c2430"),
      textMeta: p.textMeta || (d ? "#9fb0c4" : "#516072"), textMuted: p.textMuted || (d ? "#7c8ea3" : "#6f7d8f"),
      accent: p.accent || (d ? "#5caef3" : "#0277bd"),
      fontSans: p.fontSans || "'Source Sans 3 Variable', 'Source Sans 3', -apple-system, BlinkMacSystemFont, sans-serif",
      fontMono: p.fontMono || "ui-monospace, SFMono-Regular, Menlo, Monaco, monospace",
      weightNormal: p.weightNormal || 400, weightMedium: p.weightMedium || 550, weightBold: p.weightBold || 700,
      weightProseNormal: p.weightProseNormal || 400, weightProseBold: p.weightProseBold || 610,
      weightMonoNormal: p.weightMonoNormal || 400, weightMonoBold: p.weightMonoBold || 580,
    };
  }

  function drawTxt(VC, ctx, text, x, y, maxW, font, fill, align, base) {
    if (!Number.isFinite(maxW) || maxW <= 4 || text == null || text === "") return;
    ctx.save(); ctx.font = font; ctx.fillStyle = fill; ctx.textAlign = align || "left"; ctx.textBaseline = base || "top";
    const s = VC.truncateLabel(ctx, String(text), maxW); if (s) ctx.fillText(s, x, y); ctx.restore();
  }
  function measureTxtW(ctx, text, font) { ctx.save(); ctx.font = font; const w = ctx.measureText(String(text || "")).width; ctx.restore(); return Number.isFinite(w) ? w : 0; }
  function drawEmptyNotice(ctx, w, h, pal, msg) { ctx.save(); ctx.fillStyle = pal.textMuted; ctx.font = `${pal.weightMedium || 550} 12px ${pal.fontSans}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(msg, w * 0.5, h * 0.5); ctx.restore(); }

  function buildActiveGraph(d, s) {
    const L = normLayers(s), pf = s.packageFilter || null, allFiles = Array.isArray(d.files) ? d.files.filter(Boolean) : [];
    const fileByIdx = new Map(allFiles.map((f) => [f.i, f])), rawEdges = [], eo = d.edges || {};
    for (const e of Array.isArray(eo.code) ? eo.code : []) if (e && L[e.k] && e.f !== e.t && fileByIdx.has(e.f) && fileByIdx.has(e.t)) rawEdges.push(e);
    if (L["doc-link"]) for (const e of Array.isArray(eo.doc) ? eo.doc : []) if (e && e.f !== e.t && fileByIdx.has(e.f) && fileByIdx.has(e.t)) rawEdges.push(Object.assign({}, e, { k: "doc-link" }));
    const activeEdges = pf ? rawEdges.filter((e) => { const u = fileByIdx.get(e.f), v = fileByIdx.get(e.t); return (u && (u.packageId === pf || u.group === pf)) || (v && (v.packageId === pf || v.group === pf)); }) : rawEdges;
    const visIdx = new Set();
    for (const f of allFiles) if (!pf || f.packageId === pf || f.group === pf) visIdx.add(f.i);
    for (const e of activeEdges) { visIdx.add(e.f); visIdx.add(e.t); }
    const outAdj = new Map(), inAdj = new Map();
    for (const e of activeEdges) {
      let oa = outAdj.get(e.f); if (!oa) outAdj.set(e.f, (oa = [])); oa.push(e);
      let ia = inAdj.get(e.t); if (!ia) inAdj.set(e.t, (ia = [])); ia.push(e);
    }
    return { visibleFiles: Array.from(visIdx).map((fi) => fileByIdx.get(fi)).filter(Boolean), activeEdges, outAdj, inAdj };
  }

  function runBfs(startIdx, adj, pickNext, nodeByIdx) {
    const dist = new Map(), edges = [], q = [{ idx: startIdx, hop: 0 }], seen = new Set([startIdx]);
    let locSum = 0;
    for (let qi = 0; qi < q.length; qi++) {
      const cur = q[qi];
      for (const e of adj.get(cur.idx) || []) {
        const nxt = pickNext(e); if (!nodeByIdx.has(nxt)) continue;
        edges.push({ e, hop: cur.hop + 1 });
        if (!seen.has(nxt)) { seen.add(nxt); dist.set(nxt, cur.hop + 1); locSum += Number(nodeByIdx.get(nxt).file.loc) || 0; q.push({ idx: nxt, hop: cur.hop + 1 }); }
      }
    }
    return { dist, edges, locSum };
  }
  function traceWatershed(idx, outAdj, inAdj, nodeByIdx) {
    const up = runBfs(idx, inAdj, (e) => e.f, nodeByIdx), dn = runBfs(idx, outAdj, (e) => e.t, nodeByIdx);
    return { upstream: up.dist, downstream: dn.dist, upEdges: up.edges, downEdges: dn.edges, upstreamCount: up.dist.size, upstreamLoc: up.locSum, downstreamCount: dn.dist.size, downstreamLoc: dn.locSum };
  }

  function drawNodeDot(VC, ctx, n, pal, col, isFocus, ringCol, ringW, ghost, ae) {
    const r = isFocus ? n.r + 2.8 : n.r;
    ctx.save();
    if (ghost) {
      ctx.globalAlpha = pal.isDark ? 0.22 : 0.20;
      if (typeof ctx.setLineDash === "function") ctx.setLineDash([2, 2]);
      ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2); ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.stroke();
      ctx.restore(); return;
    }
    if (isFocus) { ctx.beginPath(); ctx.arc(n.x, n.y, r + 5, 0, Math.PI * 2); ctx.fillStyle = VC.hexWithAlpha(col, pal.isDark ? 0.28 : 0.20); ctx.fill(); }
    if (ae) {
      ctx.save(); ctx.beginPath(); ctx.arc(n.x, n.y, r + 3.2, 0, Math.PI * 2);
      ctx.strokeStyle = postureHex(ae.ann.posture, pal.isDark); ctx.lineWidth = isFocus ? 1.5 : 1.05;
      if (typeof ctx.setLineDash === "function") ctx.setLineDash([2.5, 2]); ctx.stroke(); ctx.restore();
    }
    ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2); ctx.fillStyle = isFocus ? VC.hoverColor(col, pal.isDark) : col; ctx.fill();
    if (ringCol || isFocus || n.r >= 4) { ctx.strokeStyle = ringCol || (isFocus ? pal.text : pal.surface); ctx.lineWidth = ringW || (isFocus ? 2 : 0.85); ctx.stroke(); }
    ctx.restore();
  }

  function drawLabels(VC, ctx, items, pal, placed, w, h) {
    ctx.save(); ctx.font = `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`; ctx.textBaseline = "middle"; ctx.textAlign = "left";
    for (const it of items) {
      const text = VC.truncateLabel(ctx, it.label, 132); if (!text) continue;
      const tw = Math.ceil(ctx.measureText(text).width) + 8, th = 14;
      const lx = clamp(it.x > w * 0.68 ? it.x - it.r - 5 - tw : it.x + it.r + 5, 6, w - tw - 6), ly = clamp(it.y - th * 0.5, 28, h - th - 6);
      if (placed.some((p) => lx < p.x + p.w + 3 && lx + tw + 3 > p.x && ly < p.y + p.h + 2 && ly + th + 2 > p.y)) continue;
      placed.push({ x: lx, y: ly, w: tw, h: th });
      VC.drawCrispRect(ctx, lx, ly, tw, th, { fillStyle: VC.hexWithAlpha(pal.surfaceRaised, 0.93), strokeStyle: it.stroke || pal.border, lineWidth: it.bold ? 1.2 : 0.8 });
      ctx.fillStyle = it.color || pal.text; ctx.fillText(text, lx + 4, ly + th * 0.5 + 0.3);
    }
    ctx.restore();
  }

  function paintAnnOverlay(VC, ctx, L, activeAnnId, pal, placed) {
    if (!activeAnnId || !L.annMap.annById.has(activeAnnId)) return;
    const ae = L.annMap.annById.get(activeAnnId), pCol = postureHex(ae.ann.posture, pal.isDark), annLbls = [];
    for (const n of L.nodes) {
      const ids = L.annMap.pathToAnnIds.get(n.file.path); if (!ids || !ids.has(activeAnnId)) continue;
      drawNodeDot(VC, ctx, n, pal, resolveFileColor(n.file, L.colorAxis, pal.isDark, L.dossier), true, pCol, 2, false, ae);
      annLbls.push({ label: n.file.name, x: n.x, y: n.y, r: n.r + 3, color: pal.text, stroke: pCol, bold: true });
    }
    drawLabels(VC, ctx, annLbls.slice(0, 8), pal, placed, L.w, L.h);
  }

  function hitNearestNode(L, x, y) {
    if (!L || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    let best = null, bestD = Infinity;
    for (const n of L.nodes) { const d = Math.hypot(x - n.x, y - n.y); if (d <= Math.max(8, n.r + 5) && d < bestD) { bestD = d; best = n; } }
    return best;
  }

  function drawReadoutPill(VC, ctx, readout, x, y, maxW, pal, stroke) {
    const font = `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`, pw = Math.min(maxW, Math.ceil(measureTxtW(ctx, readout, font)) + 16);
    VC.drawPill(ctx, x, y, pw, 17, { radius: 2, fillStyle: pal.surfaceRaised, strokeStyle: stroke || pal.borderStrong, label: readout, font, textColor: pal.text, padX: 6 });
  }

  function edgeStyleMeta(e, pal, fallbackCol) {
    const isP = !!e.privatePiercing, isCodeCyc = !isP && e.k !== "doc-link" && Number(e.cyc) === 1, isDocCyc = !isP && e.k === "doc-link" && Number(e.cyc) === 1;
    const col = (isP || isCodeCyc) ? (pal.isDark ? "#f27468" : "#c93b2b") : isDocCyc ? (pal.isDark ? "#b493f5" : "#7c54c7") : fallbackCol;
    return { isSpecial: isP || isCodeCyc || isDocCyc, col, dash: isP ? [5, 4] : (isCodeCyc || isDocCyc) ? [4, 3] : null };
  }

  // ── Plate 5.1 (Band 5): Hydrological Watershed & Transitive Impact River Basin ──

  function makeWatershedBasinPlate(VC) {
    const BANDS = [
      { id: "headwaters", label: "01 · HEADWATERS / ENTRYPOINTS", light: "#0277bd", dark: "#5caef3" },
      { id: "midstream", label: "02 · MIDSTREAM CHANNELS", light: "#008491", dark: "#2ec9d6" },
      { id: "confluence", label: "03 · CONFLUENCE HUBS", light: "#c46d12", dark: "#f3a74d" },
      { id: "estuary", label: "04 · ESTUARY / LOAD-BEARING BEDROCK", light: "#157a4c", dark: "#4fd18e" },
    ];

    function drawStreamCurve(ctx, u, v, color, alpha, lineWidth, dash, withArrow) {
      ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = lineWidth; ctx.lineCap = "round";
      if (dash && typeof ctx.setLineDash === "function") ctx.setLineDash(dash);
      const dy = v.y - u.y;
      if (Math.abs(dy) >= 14) {
        const c1x = u.x + (v.x - u.x) * 0.14, c1y = u.y + dy * 0.52, c2x = v.x + (u.x - v.x) * 0.14, c2y = v.y - dy * 0.48;
        ctx.beginPath(); ctx.moveTo(u.x, u.y); ctx.bezierCurveTo(c1x, c1y, c2x, c2y, v.x, v.y); ctx.stroke();
        if (withArrow) {
          const ang = Math.atan2(v.y - c2y, v.x - c2x), sz = clamp(lineWidth + 3.8, 4.8, 7.5);
          const ax = v.x - Math.cos(ang) * (v.r + 2), ay = v.y - Math.sin(ang) * (v.r + 2);
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax - Math.cos(ang - 0.42) * sz, ay - Math.sin(ang - 0.42) * sz);
          ctx.lineTo(ax - Math.cos(ang + 0.42) * sz, ay - Math.sin(ang + 0.42) * sz); ctx.closePath(); ctx.fillStyle = color; ctx.fill();
        }
      } else {
        VC.drawGracefulArc(ctx, u.x, u.y, v.x, v.y, { curvature: dy >= 0 ? 0.24 : -0.24, maxOffset: 34, color, alpha: 1, lineWidth, dash, arrow: withArrow ? { size: 5.5, fill: true } : false });
      }
      ctx.restore();
    }

    return {
      id: "watershed_basin", title: "Hydrological Watershed & Transitive Impact River Basin",
      category: "dependencies", maturity: "core", badge: "Band 5", surface: "dossier", order: 5.1,
      layoutKey: (raw, st, dims) => band5Key("wbasin", raw, st, dims),
      computeLayout(raw, st, dims) {
        const d = unwrapD(raw), s = st || {}, idx = getDossierIdx(d), { visibleFiles, activeEdges, outAdj, inAdj } = buildActiveGraph(d, s);
        const buckets = [[], [], [], []], pondFiles = [];
        for (const f of visibleFiles) {
          const iDeg = (inAdj.get(f.i) || []).length, oDeg = (outAdj.get(f.i) || []).length, rec = { f, inDeg: iDeg, outDeg: oDeg, wsi: Math.max(Number(f.wsiCode) || 0, iDeg) };
          if (iDeg === 0 && oDeg === 0) pondFiles.push(rec);
          else if (iDeg === 0 && oDeg > 0) buckets[0].push(rec);
          else if (iDeg > 0 && oDeg === 0) buckets[3].push(rec);
          else if (oDeg > iDeg || (oDeg === iDeg && (Number(f.layerCode) || 0) >= 2)) buckets[1].push(rec);
          else buckets[2].push(rec);
        }
        const ribbonH = 26, padX = 10, padB = 10, hasPond = pondFiles.length > 0, sidePond = hasPond && dims.w >= 620;
        const pondW = sidePond ? clamp(Math.round(dims.w * 0.175), 116, 174) : 0;
        const pondH = hasPond && !sidePond ? clamp(Math.round((dims.h - ribbonH - padB) * 0.2), 46, 68) : 0;
        const basinX = padX, basinY = ribbonH + 4, basinW = Math.max(120, dims.w - padX * 2 - (sidePond ? pondW + 8 : 0)), basinH = Math.max(120, dims.h - basinY - padB - (pondH ? pondH + 6 : 0));
        const bandH = basinH / 4, dScale = visibleFiles.length > 420 ? 0.68 : visibleFiles.length > 160 ? 0.84 : 1;
        const bands = [], nodes = [], nodeByIdx = new Map();

        for (let bi = 0; bi < 4; bi++) {
          const arr = buckets[bi].sort((a, b) => String(a.f.packageId || a.f.group || "").localeCompare(String(b.f.packageId || b.f.group || "")) || b.wsi - a.wsi || (b.f.loc || 0) - (a.f.loc || 0));
          const by = basinY + bi * bandH;
          let maxWsi = 1;
          for (let i = 0; i < arr.length; i++) if (arr[i].wsi > maxWsi) maxWsi = arr[i].wsi;
          const rows = arr.length > 36 ? 3 : arr.length > 16 ? 2 : 1, perRow = Math.max(1, Math.ceil(arr.length / rows));
          bands.push(Object.assign({}, BANDS[bi], { x: basinX, y: by, w: basinW, h: bandH, count: arr.length }));
          for (let i = 0; i < arr.length; i++) {
            const rec = arr[i], row = i % rows, col = Math.floor(i / rows);
            const nx = basinX + 18 + ((col + 0.5) / perRow) * Math.max(20, basinW - 36);
            const ny = clamp(by + 20 + ((row + 0.5) / rows) * Math.max(12, bandH - 28) + (rec.wsi / maxWsi) * Math.min(4, bandH * 0.08), by + 18, by + bandH - 9);
            const n = { file: rec.f, x: nx, y: ny, r: Math.max(2, clamp(2.8 + Math.sqrt(rec.wsi + 1) * 1.45, 2.8, 10.5) * dScale), inDeg: rec.inDeg, outDeg: rec.outDeg, wsi: rec.wsi, bandIdx: bi, isPond: false };
            nodes.push(n); nodeByIdx.set(rec.f.i, n);
          }
        }
        let pondRect = null;
        if (hasPond) {
          pondRect = sidePond ? { x: basinX + basinW + 8, y: basinY, w: pondW, h: basinH, count: pondFiles.length } : { x: basinX, y: basinY + basinH + 6, w: basinW, h: pondH, count: pondFiles.length };
          pondFiles.sort((a, b) => (b.f.loc || 0) - (a.f.loc || 0) || String(a.f.path).localeCompare(String(b.f.path)));
          const px0 = pondRect.x + 12, py0 = pondRect.y + 24, pw = Math.max(16, pondRect.w - 24), ph = Math.max(14, pondRect.h - 32);
          const pCols = Math.max(1, Math.round(Math.sqrt(pondFiles.length * (pw / Math.max(1, ph))))), pRows = Math.max(1, Math.ceil(pondFiles.length / pCols));
          for (let i = 0; i < pondFiles.length; i++) {
            const rec = pondFiles[i], n = { file: rec.f, x: px0 + (((i % pCols) + 0.5) / pCols) * pw, y: py0 + ((Math.floor(i / pCols) + 0.5) / pRows) * ph, r: Math.max(1.8, clamp(2.4 + Math.log10((Number(rec.f.loc) || 0) + 10) * 0.65, 2.4, 5.2) * dScale), inDeg: 0, outDeg: 0, wsi: 0, bandIdx: 4, isPond: true };
            nodes.push(n); nodeByIdx.set(rec.f.i, n);
          }
        }
        const chokepoints = nodes.filter((n) => !n.isPond && (n.wsi > 0 || n.inDeg > 0)).sort((a, b) => (b.wsi * 3 + b.inDeg * 2 + (b.outDeg > 0 ? 3 : 0)) - (a.wsi * 3 + a.inDeg * 2 + (a.outDeg > 0 ? 3 : 0)) || (b.file.loc || 0) - (a.file.loc || 0)).slice(0, 6);
        const prio = [], rest = [];
        for (const e of activeEdges) (e.privatePiercing || Number(e.cyc) === 1 ? prio : rest).push(e);
        rest.sort((a, b) => ((nodeByIdx.get(b.t) && nodeByIdx.get(b.t).wsi) || 0) - ((nodeByIdx.get(a.t) && nodeByIdx.get(a.t).wsi) || 0));
        return {
          w: dims.w, h: dims.h, bands, pondRect, nodes, nodeByIdx, outAdj, inAdj, activeEdges, ambientEdges: rest.slice(0, 260).concat(prio.slice(0, 120)),
          chokepoints, chokepointSet: new Set(chokepoints.map((n) => n.file.i)), annMap: idx, dossier: d,
          colorAxis: s.colorAxis || "filetype", timeCutoffTs: normCutoff(s.timeCutoffTs), showReviewLens: s.showReviewLens !== false,
          focusedFileIdx: s.focusedFileIdx != null ? Number(s.focusedFileIdx) : null,
          counts: { headwaters: buckets[0].length, midstream: buckets[1].length, confluence: buckets[2].length, estuary: buckets[3].length, pond: pondFiles.length, total: visibleFiles.length },
        };
      },
      paintBase(ctx, L, rawPal) {
        const pal = normPal(rawPal);
        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, lineWidth: 0 });
        if (!L.nodes.length) return drawEmptyNotice(ctx, L.w, L.h, pal, "No files match the active Watershed filters.");
        const c = L.counts, tot = Math.max(1, c.total), barW = Math.max(60, L.w - 20);
        const segs = [c.headwaters, c.midstream, c.confluence, c.estuary, c.pond];
        for (let sx = 10, i = 0; i < segs.length; i++) {
          if (!segs[i]) continue;
          const col = i < 4 ? (pal.isDark ? BANDS[i].dark : BANDS[i].light) : pal.textMuted, sw = Math.max(3, (segs[i] / tot) * barW);
          ctx.fillStyle = VC.hexWithAlpha(col, 0.85); ctx.fillRect(sx, 7, Math.max(1.5, sw - 1.5), 5); sx += sw;
        }
        drawTxt(VC, ctx, `Headwaters ${c.headwaters} · Midstream ${c.midstream} · Confluence ${c.confluence} · Estuary ${c.estuary} · Endorheic Pond ${c.pond}`, 10, 14, barW, `${pal.weightMedium || 550} 9px ${pal.fontSans}`, pal.textMeta);

        for (let bi = 0; bi < L.bands.length; bi++) {
          const b = L.bands[bi], col = pal.isDark ? b.dark : b.light;
          VC.drawCrispRect(ctx, b.x, b.y, b.w, b.h, { fillStyle: VC.hexWithAlpha(col, (pal.isDark ? 0.045 : 0.03) + bi * (pal.isDark ? 0.018 : 0.014)), strokeStyle: pal.borderSubtle, lineWidth: 1 });
          VC.drawCrispRect(ctx, b.x, b.y, 3, b.h, { fillStyle: VC.hexWithAlpha(col, 0.82), lineWidth: 0 });
          drawTxt(VC, ctx, `${b.label} (${b.count})`, b.x + 8, b.y + 4, b.w - 16, `${pal.weightBold || 700} 8.5px ${pal.fontSans}`, col);
        }
        if (L.pondRect) {
          const pr = L.pondRect;
          VC.drawCrispRect(ctx, pr.x, pr.y, pr.w, pr.h, { fillStyle: pal.trayBg, strokeStyle: pal.border, lineWidth: 1, dash: [3, 3] });
          drawTxt(VC, ctx, `ENDORHEIC 0-EDGE POND (${pr.count})`, pr.x + 6, pr.y + 5, pr.w - 12, `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`, pal.textMuted);
        }
        const cutoff = L.timeCutoffTs;
        for (const e of L.ambientEdges) {
          const u = L.nodeByIdx.get(e.f), v = L.nodeByIdx.get(e.t); if (!u || !v) continue;
          const post = isPostCutoff(u.file, cutoff) || isPostCutoff(v.file, cutoff);
          const meta = edgeStyleMeta(e, pal, resolveFileColor(v.file, L.colorAxis, pal.isDark, L.dossier));
          const sw = clamp(0.65 + Math.sqrt((Number(v.file.wsiCode) || v.inDeg) + 1) * 0.48, 0.7, 3.8);
          drawStreamCurve(ctx, u, v, meta.col, post ? 0.04 : meta.isSpecial ? 0.68 : (pal.isDark ? 0.24 : 0.22), meta.isSpecial ? Math.max(1.3, sw) : sw, meta.dash, false);
        }
        const damCol = pal.isDark ? "#f3a74d" : "#c45d14";
        for (const n of L.nodes) {
          const post = isPostCutoff(n.file, cutoff), isDam = !post && L.chokepointSet.has(n.file.i);
          if (isDam) {
            ctx.save(); ctx.strokeStyle = damCol; ctx.lineWidth = 1.6; const sp = n.r + 5.5;
            ctx.beginPath(); ctx.moveTo(n.x - sp, n.y); ctx.lineTo(n.x - n.r - 1.5, n.y); ctx.moveTo(n.x + n.r + 1.5, n.y); ctx.lineTo(n.x + sp, n.y);
            ctx.moveTo(n.x - sp, n.y - 3.5); ctx.lineTo(n.x - sp, n.y + 3.5); ctx.moveTo(n.x + sp, n.y - 3.5); ctx.lineTo(n.x + sp, n.y + 3.5); ctx.stroke(); ctx.restore();
          }
          const ae = !post && L.showReviewLens ? L.annMap.pathToAnn.get(n.file.path) : null;
          drawNodeDot(VC, ctx, n, pal, resolveFileColor(n.file, L.colorAxis, pal.isDark, L.dossier), false, isDam ? damCol : null, isDam ? 1.5 : null, post, ae);
        }
        drawLabels(VC, ctx, L.chokepoints.map((n) => ({ label: `DAM · ${n.file.name} (${n.wsi})`, x: n.x, y: n.y, r: n.r + 5, color: pal.text, stroke: damCol, bold: true })), pal, [], L.w, L.h);
      },
      paintOverlay(ctx, L, hover, rawPal) {
        if (!L.nodes.length) return;
        const pal = normPal(rawPal), activeAnnId = resolveHoverAnnId(hover);
        const focusIdx = hover && hover.file ? hover.file.i : L.focusedFileIdx, focusNode = focusIdx != null ? L.nodeByIdx.get(focusIdx) || null : null;
        if (!focusNode && !activeAnnId) return;
        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, alpha: 0.56, lineWidth: 0 });
        const placed = [];
        paintAnnOverlay(VC, ctx, L, activeAnnId, pal, placed);
        if (!focusNode) return;

        const ws = traceWatershed(focusNode.file.i, L.outAdj, L.inAdj, L.nodeByIdx);
        const upCol = pal.isDark ? "#4fd18e" : "#157a4c", downCol = pal.isDark ? "#f3a74d" : "#cc5121";
        const flood = (list, dirCol) => {
          for (const { e, hop } of list) {
            const u = L.nodeByIdx.get(e.f), v = L.nodeByIdx.get(e.t); if (!u || !v) continue;
            const meta = edgeStyleMeta(e, pal, dirCol), sw = clamp(1.1 + Math.sqrt((Number(v.file.wsiCode) || v.inDeg) + 1) * 0.55, 1.2, 4.4);
            drawStreamCurve(ctx, u, v, meta.col, hop === 1 ? 0.92 : 0.56, hop === 1 ? sw : Math.max(1, sw * 0.72), meta.dash, hop === 1);
          }
        };
        flood(ws.upEdges, upCol); flood(ws.downEdges, downCol);
        const directLbls = [];
        for (const [uid, hop] of ws.upstream.entries()) {
          const n = L.nodeByIdx.get(uid); if (!n) continue;
          drawNodeDot(VC, ctx, n, pal, resolveFileColor(n.file, L.colorAxis, pal.isDark, L.dossier), false, upCol, hop === 1 ? 1.8 : 1.1, false, L.showReviewLens ? L.annMap.pathToAnn.get(n.file.path) : null);
          if (hop === 1) directLbls.push({ label: n.file.name, x: n.x, y: n.y, r: n.r + 1, color: pal.text, stroke: upCol, bold: false });
        }
        for (const [did, hop] of ws.downstream.entries()) {
          const n = L.nodeByIdx.get(did); if (!n) continue;
          drawNodeDot(VC, ctx, n, pal, resolveFileColor(n.file, L.colorAxis, pal.isDark, L.dossier), false, downCol, hop === 1 ? 1.8 : 1.1, false, L.showReviewLens ? L.annMap.pathToAnn.get(n.file.path) : null);
          if (hop === 1 && !ws.upstream.has(did)) directLbls.push({ label: n.file.name, x: n.x, y: n.y, r: n.r + 1, color: pal.text, stroke: downCol, bold: false });
        }
        drawNodeDot(VC, ctx, focusNode, pal, resolveFileColor(focusNode.file, L.colorAxis, pal.isDark, L.dossier), true, pal.text, 2.2, false, L.showReviewLens ? L.annMap.pathToAnn.get(focusNode.file.path) : null);
        drawLabels(VC, ctx, [{ label: focusNode.file.name, x: focusNode.x, y: focusNode.y, r: focusNode.r + 4, color: pal.text, stroke: pal.text, bold: true }].concat(directLbls.slice(0, 10)), pal, placed, L.w, L.h);
        drawReadoutPill(VC, ctx, `${focusNode.file.name} · Upstream Blast: ${ws.upstreamCount} callers (${fmtLoc(ws.upstreamLoc)} LOC) · Downstream Deps: ${ws.downstreamCount} (${fmtLoc(ws.downstreamLoc)} LOC)`, 12, L.h - 24, L.w - 24, pal);
      },
      hitTest(L, x, y) {
        const best = hitNearestNode(L, x, y); if (!best) return null;
        const ws = traceWatershed(best.file.i, L.outAdj, L.inAdj, L.nodeByIdx);
        return { type: "file", file: best.file, x: best.x, y: best.y, upstreamCount: ws.upstreamCount, downstreamCount: ws.downstreamCount, upstreamLoc: ws.upstreamLoc, downstreamLoc: ws.downstreamLoc };
      },
    };
  }

  // ── Plate 5.2 (Band 5): Radial 4-Axis Hive Plot & Cross-Boundary Loom ──

  function makeRadialHivePlotPlate(VC) {
    const AXES = [
      { id: "nw", deg: 225, label: "NW · CORE & BEDROCK", light: "#0277bd", dark: "#5caef3" },
      { id: "ne", deg: 315, label: "NE · MIDSTREAM & ORCHESTRATION", light: "#c46d12", dark: "#f3a74d" },
      { id: "se", deg: 45, label: "SE · TESTS, CONFIG & PLUGINS", light: "#7c54c7", dark: "#b493f5" },
      { id: "sw", deg: 135, label: "SW · DOCS & SCHEMAS", light: "#008491", dark: "#2ec9d6" },
    ];
    function classifyAxis(f) {
      const role = String(f.role || "").toLowerCase(), cat = String(f.category || "").toLowerCase(), zone = String(f.zone || "").toLowerCase(), grp = String(f.group || "").toLowerCase(), pkg = String(f.packageId || "").toLowerCase();
      if (role === "doc" || cat === "doc" || cat === "data" || role === "data") return 3;
      if (role === "test" || role === "config-ci" || role === "fixture" || role === "generated-harness" || zone === "plugin" || zone === "test" || grp === "plugins" || pkg.indexOf("plugin") >= 0) return 2;
      return (Number(f.layerCode) || 0) >= 2 ? 1 : 0;
    }

    function drawHiveRibbon(ctx, u, v, cx, cy, innerR, color, alpha, lineWidth, dash, withArrow) {
      ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = lineWidth; ctx.lineCap = "round";
      if (dash && typeof ctx.setLineDash === "function") ctx.setLineDash(dash);
      if (u.axisIdx === v.axisIdx) {
        VC.drawGracefulArc(ctx, u.x, u.y, v.x, v.y, { curvature: 0.25, maxOffset: 36, color, alpha: 1, lineWidth, dash, arrow: withArrow ? { size: 5.5, fill: true } : false });
        ctx.restore(); return;
      }
      let cpx, cpy;
      if (Math.abs(u.axisIdx - v.axisIdx) === 2) {
        const dx = v.x - u.x, dy = v.y - u.y, len = Math.hypot(dx, dy) || 1, sign = u.axisIdx < v.axisIdx ? 1 : -1;
        cpx = cx + (-dy / len) * innerR * 1.15 * sign; cpy = cy + (dx / len) * innerR * 1.15 * sign;
      } else {
        const mx = (u.x + v.x) * 0.5, my = (u.y + v.y) * 0.5;
        cpx = mx + (cx - mx) * 0.52; cpy = my + (cy - my) * 0.52;
      }
      ctx.beginPath(); ctx.moveTo(u.x, u.y); ctx.quadraticCurveTo(cpx, cpy, v.x, v.y); ctx.stroke();
      if (withArrow) {
        const ang = Math.atan2(v.y - cpy, v.x - cpx), sz = clamp(lineWidth + 4, 5, 7.5), ax = v.x - Math.cos(ang) * (v.r + 2), ay = v.y - Math.sin(ang) * (v.r + 2);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax - Math.cos(ang - 0.42) * sz, ay - Math.sin(ang - 0.42) * sz);
        ctx.lineTo(ax - Math.cos(ang + 0.42) * sz, ay - Math.sin(ang + 0.42) * sz); ctx.closePath(); ctx.fillStyle = color; ctx.fill();
      }
      ctx.restore();
    }

    return {
      id: "radial_hive_plot", title: "Radial 4-Axis Hive Plot & Cross-Boundary Loom",
      category: "dependencies", maturity: "core", badge: "Band 5", surface: "dossier", order: 5.2,
      layoutKey: (raw, st, dims) => band5Key("hive4", raw, st, dims),
      computeLayout(raw, st, dims) {
        const d = unwrapD(raw), s = st || {}, idx = getDossierIdx(d), { visibleFiles, activeEdges, outAdj, inAdj } = buildActiveGraph(d, s);
        const ribbonH = 26, availH = Math.max(150, dims.h - ribbonH - 12), cx = dims.w * 0.5, cy = ribbonH + availH * 0.52;
        const innerR = clamp(Math.min(dims.w, availH) * 0.105, 24, 52), outerR = Math.max(innerR + 46, Math.min(Math.max(60, dims.w * 0.5 - 86), Math.max(60, availH * 0.5 - 32)) / Math.SQRT1_2);
        let maxLoc = 100;
        for (let i = 0; i < visibleFiles.length; i++) {
          const v = Number(visibleFiles[i].loc) || 0;
          if (v > maxLoc) maxLoc = v;
        }
        const maxLogLoc = Math.log(maxLoc + 1);
        const dScale = visibleFiles.length > 420 ? 0.68 : visibleFiles.length > 160 ? 0.84 : 1;
        const buckets = [[], [], [], []], axisInfo = [], nodes = [], nodeByIdx = new Map();
        for (const f of visibleFiles) buckets[classifyAxis(f)].push(f);

        for (let ai = 0; ai < 4; ai++) {
          const spec = AXES[ai], rad = (spec.deg * Math.PI) / 180, ux = Math.cos(rad), uy = Math.sin(rad), px = -uy, py = ux;
          const arr = buckets[ai].sort((a, b) => (Number(a.loc) || 0) - (Number(b.loc) || 0) || String(a.path).localeCompare(String(b.path)));
          axisInfo.push(Object.assign({}, spec, { ux, uy, px, py, count: arr.length, x0: cx + ux * innerR, y0: cy + uy * innerR, x1: cx + ux * outerR, y1: cy + uy * outerR }));
          let prevDist = -Infinity;
          for (const f of arr) {
            const inDeg = (inAdj.get(f.i) || []).length, outDeg = (outAdj.get(f.i) || []).length;
            const rawDist = innerR + clamp(Math.log((Number(f.loc) || 0) + 1) / maxLogLoc, 0, 1) * (outerR - innerR);
            const dist = Math.min(outerR, rawDist - prevDist < 1.6 ? prevDist + 1.6 : rawDist); prevDist = dist;
            const n = { file: f, x: cx + ux * dist, y: cy + uy * dist, r: Math.max(2, clamp(2.5 + Math.log2(inDeg + outDeg + 1) * 1.15, 2.5, 8.8) * dScale), dist, axisIdx: ai, inDeg, outDeg, tickLen: clamp(4 + Math.log2((Number(f.loc) || 0) + 2) * 1.6 + (inDeg + outDeg) * 0.4, 5, 19), px, py };
            nodes.push(n); nodeByIdx.set(f.i, n);
          }
        }
        const rank = (e) => { const u = nodeByIdx.get(e.f), v = nodeByIdx.get(e.t); return (e.privatePiercing ? 10000 : 0) + (Number(e.cyc) === 1 ? 5000 : 0) + (u && v && u.axisIdx !== v.axisIdx ? 1000 : 0) + (u ? u.inDeg + u.outDeg : 0) + (v ? v.inDeg + v.outDeg : 0); };
        const restEdges = activeEdges.slice().sort((a, b) => rank(b) - rank(a)).slice(0, 500);
        const crossCount = activeEdges.filter((e) => { const u = nodeByIdx.get(e.f), v = nodeByIdx.get(e.t); return u && v && u.axisIdx !== v.axisIdx; }).length;
        return {
          w: dims.w, h: dims.h, cx, cy, innerR, outerR, maxLoc, maxLogLoc, axisInfo, nodes, nodeByIdx, outAdj, inAdj, activeEdges, restEdges, crossCount,
          annMap: idx, dossier: d, colorAxis: s.colorAxis || "filetype", timeCutoffTs: normCutoff(s.timeCutoffTs),
          showReviewLens: s.showReviewLens !== false, focusedFileIdx: s.focusedFileIdx != null ? Number(s.focusedFileIdx) : null,
        };
      },
      paintBase(ctx, L, rawPal) {
        const pal = normPal(rawPal);
        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, lineWidth: 0 });
        if (!L.nodes.length) return drawEmptyNotice(ctx, L.w, L.h, pal, "No files match the active Hive Plot filters.");
        drawTxt(VC, ctx, `4-Axis Hive Loom · ${L.nodes.length} files · ${L.activeEdges.length} edges (${L.crossCount} cross-axis) · Radial scale: log(LOC + 1)`, 12, 8, L.w - 24, `${pal.weightMedium || 550} 9px ${pal.fontSans}`, pal.textMeta);
        const marks = [10, 50, 250, 1000, 4000].filter((m) => m <= L.maxLoc * 1.05);
        ctx.save();
        for (const m of marks) {
          const r = L.innerR + clamp(Math.log(m + 1) / L.maxLogLoc, 0, 1) * (L.outerR - L.innerR);
          ctx.beginPath(); ctx.arc(L.cx, L.cy, r, 0, Math.PI * 2); ctx.strokeStyle = VC.hexWithAlpha(pal.borderSubtle, pal.isDark ? 0.55 : 0.72); ctx.lineWidth = 0.75; ctx.stroke();
        }
        ctx.beginPath(); ctx.arc(L.cx, L.cy, L.innerR, 0, Math.PI * 2); ctx.fillStyle = pal.trayBg; ctx.fill(); ctx.strokeStyle = pal.border; ctx.lineWidth = 1; ctx.stroke();
        ctx.restore();
        drawTxt(VC, ctx, "LOG LOC", L.cx, L.cy - 4, L.innerR * 1.7, `${pal.weightMonoBold || 580} 7.5px ${pal.fontMono}`, pal.textMuted, "center", "top");

        const cutoff = L.timeCutoffTs;
        for (const e of L.restEdges) {
          const u = L.nodeByIdx.get(e.f), v = L.nodeByIdx.get(e.t); if (!u || !v) continue;
          const post = isPostCutoff(u.file, cutoff) || isPostCutoff(v.file, cutoff);
          const meta = edgeStyleMeta(e, pal, resolveFileColor(u.file, L.colorAxis, pal.isDark, L.dossier));
          drawHiveRibbon(ctx, u, v, L.cx, L.cy, L.innerR, meta.col, post ? 0.035 : meta.isSpecial ? 0.72 : (pal.isDark ? 0.19 : 0.17), meta.isSpecial ? 1.45 : 0.85, meta.dash, false);
        }
        for (const ax of L.axisInfo) {
          const col = pal.isDark ? ax.dark : ax.light;
          ctx.save(); ctx.beginPath(); ctx.moveTo(ax.x0, ax.y0); ctx.lineTo(ax.x1, ax.y1); ctx.strokeStyle = VC.hexWithAlpha(col, 0.72); ctx.lineWidth = 1.6; ctx.stroke();
          for (const m of marks) {
            const r = L.innerR + clamp(Math.log(m + 1) / L.maxLogLoc, 0, 1) * (L.outerR - L.innerR), tx = L.cx + ax.ux * r, ty = L.cy + ax.uy * r;
            ctx.beginPath(); ctx.moveTo(tx - ax.px * 4, ty - ax.py * 4); ctx.lineTo(tx + ax.px * 4, ty + ax.py * 4); ctx.strokeStyle = pal.borderStrong; ctx.lineWidth = 0.8; ctx.stroke();
          }
          ctx.restore();
          const isR = ax.ux > 0, isT = ax.uy < 0;
          drawTxt(VC, ctx, `${ax.label} (${ax.count})`, clamp(ax.x1 + (isR ? 8 : -8), 10, L.w - 10), clamp(ax.y1 + (isT ? -14 : 4), 24, L.h - 16), Math.max(96, L.w * 0.28), `${pal.weightBold || 700} 8.5px ${pal.fontSans}`, col, isR ? "left" : "right", "top");
        }
        for (const n of L.nodes) {
          const post = isPostCutoff(n.file, cutoff), col = resolveFileColor(n.file, L.colorAxis, pal.isDark, L.dossier);
          ctx.save(); ctx.globalAlpha = post ? 0.14 : (pal.isDark ? 0.55 : 0.48); ctx.strokeStyle = col; ctx.lineWidth = 1.1;
          ctx.beginPath(); ctx.moveTo(n.x - n.px * n.tickLen * 0.45, n.y - n.py * n.tickLen * 0.45); ctx.lineTo(n.x + n.px * n.tickLen * 0.85, n.y + n.py * n.tickLen * 0.85); ctx.stroke(); ctx.restore();
          drawNodeDot(VC, ctx, n, pal, col, false, null, null, post, !post && L.showReviewLens ? L.annMap.pathToAnn.get(n.file.path) : null);
        }
      },
      paintOverlay(ctx, L, hover, rawPal) {
        if (!L.nodes.length) return;
        const pal = normPal(rawPal), activeAnnId = resolveHoverAnnId(hover);
        const focusIdx = hover && hover.file ? hover.file.i : L.focusedFileIdx, focusNode = focusIdx != null ? L.nodeByIdx.get(focusIdx) || null : null;
        if (!focusNode && !activeAnnId) return;
        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, alpha: 0.58, lineWidth: 0 });
        const placed = [];
        paintAnnOverlay(VC, ctx, L, activeAnnId, pal, placed);
        if (!focusNode) return;

        const inCol = pal.isDark ? "#4fd18e" : "#157a4c", outCol = pal.isDark ? "#f3a74d" : "#cc5121", peers = new Map();
        const drawDir = (edges, isOut) => {
          for (const e of edges) {
            const u = L.nodeByIdx.get(e.f), v = L.nodeByIdx.get(e.t); if (!u || !v) continue;
            const meta = edgeStyleMeta(e, pal, isOut ? outCol : inCol);
            drawHiveRibbon(ctx, u, v, L.cx, L.cy, L.innerR, meta.col, 0.92, meta.isSpecial ? 2.1 : 1.75, meta.dash, true);
            const peer = isOut ? v : u; if (!peers.has(peer.file.i)) peers.set(peer.file.i, { node: peer, col: meta.col });
          }
        };
        const inEdges = L.inAdj.get(focusNode.file.i) || [], outEdges = L.outAdj.get(focusNode.file.i) || [];
        drawDir(inEdges, false); drawDir(outEdges, true);
        const peerLbls = [];
        for (const { node, col } of peers.values()) {
          drawNodeDot(VC, ctx, node, pal, resolveFileColor(node.file, L.colorAxis, pal.isDark, L.dossier), false, col, 1.8, false, L.showReviewLens ? L.annMap.pathToAnn.get(node.file.path) : null);
          peerLbls.push({ label: node.file.name, x: node.x, y: node.y, r: node.r + 1, color: pal.text, stroke: col, bold: false });
        }
        drawNodeDot(VC, ctx, focusNode, pal, resolveFileColor(focusNode.file, L.colorAxis, pal.isDark, L.dossier), true, pal.text, 2.2, false, L.showReviewLens ? L.annMap.pathToAnn.get(focusNode.file.path) : null);
        drawLabels(VC, ctx, [{ label: focusNode.file.name, x: focusNode.x, y: focusNode.y, r: focusNode.r + 4, color: pal.text, stroke: pal.text, bold: true }].concat(peerLbls.slice(0, 10)), pal, placed, L.w, L.h);
        drawReadoutPill(VC, ctx, `${focusNode.file.name} · ${L.axisInfo[focusNode.axisIdx].label} · ${fmtLoc(focusNode.file.loc)} LOC · ${inEdges.length} in / ${outEdges.length} out`, 12, L.h - 24, L.w - 24, pal);
      },
      hitTest(L, x, y) { const best = hitNearestNode(L, x, y); return best ? { type: "file", file: best.file, x: best.x, y: best.y } : null; },
    };
  }

  // ── Plate 6.1 (Band 6): Tufte Subsystem Mini-River Multiples ──

  function makeSubsystemMiniRiversPlate(VC) {
    const _temporalByDossier = new WeakMap();
    function tintOklch(hex, isDark, dL, cScale) {
      if (typeof VC.hexToOklch === "function" && typeof VC.oklchToHex === "function") {
        const ok = VC.hexToOklch(hex);
        if (ok) return VC.oklchToHex(clamp(ok.L + dL, isDark ? 0.22 : 0.34, isDark ? 0.88 : 0.94), Math.max(0.02, ok.C * cScale), ok.h);
      }
      return hex;
    }
    function pickCardHue(s, idx, isDark, colorAxis, dIdx) {
      const mode = isDark ? "dark" : "light";
      if (String(colorAxis || "").toLowerCase() === "maturity" && dIdx.pkgById.has(s.id)) {
        const mat = dIdx.pkgById.get(s.id).maturity || "unknown";
        return MATURITY_COLORS[mode][mat] || MATURITY_COLORS[mode].unknown;
      }
      return (isDark ? (s.colorDark || s.dark || s.colorLight || s.color) : (s.colorLight || s.color || s.colorDark || s.dark)) || SUBSYSTEM_COLORS[mode][idx % SUBSYSTEM_COLORS[mode].length];
    }

    return {
      id: "subsystem_mini_rivers", title: "Tufte Subsystem Mini-River Multiples",
      category: "evolution", maturity: "core", badge: "Band 6", surface: "dossier", order: 6.1,
      layoutKey(raw, st, dims) {
        const d = unwrapD(raw), s = st || {};
        if (d && typeof d === "object") {
          const playheadT = s.timePlayheadT != null && Number.isFinite(Number(s.timePlayheadT)) ? clamp(Number(s.timePlayheadT), 0, 1) : null;
          _temporalByDossier.set(d, { playheadT, cutoffTs: normCutoff(s.timeCutoffTs) });
        }
        return `mriv|${objId(d)}|${(s.riverMetric === "delta" || s.riverMetric === "churn") ? "delta" : "cum"}|${s.colorAxis || "subsystem"}|${s.riverSoloId || ""}|${dims.w}x${dims.h}`;
      },
      computeLayout(raw, st, dims) {
        const d = unwrapD(raw), s = st || {}, dIdx = getDossierIdx(d), gh = d.gitHistory || {}, riv = gh.river || {};
        const labels = Array.isArray(riv.labels) ? riv.labels : [], hasDelta = Array.isArray(riv.deltaSeries) && riv.deltaSeries.length > 0;
        const isDelta = (s.riverMetric === "delta" || s.riverMetric === "churn") && hasDelta;
        const rawSeries = (isDelta ? riv.deltaSeries : (Array.isArray(riv.series) && riv.series.length ? riv.series : (hasDelta ? riv.deltaSeries : []))).slice(0, 16);
        const padX = 12, topH = 26, padB = 10, gap = 10, availW = Math.max(120, dims.w - padX * 2), availH = Math.max(80, dims.h - topH - padB);
        const maxCols = dims.w >= 860 ? 4 : dims.w >= 540 ? 3 : 2, cols = clamp(rawSeries.length >= 2 ? Math.min(maxCols, rawSeries.length) : 2, 2, 4);
        const rows = Math.max(1, Math.ceil(rawSeries.length / cols)), cardW = (availW - gap * (cols - 1)) / cols, cardH = clamp((availH - gap * (rows - 1)) / rows, 54, 164);
        const cutoffTs = normCutoff(s.timeCutoffTs), firstTs = fin(gh.firstCommitTs, 0), lastTs = fin(gh.lastCommitTs, 0);
        const defaultCutoffRatio = (cutoffTs != null && lastTs > firstTs) ? clamp((cutoffTs - firstTs) / (lastTs - firstTs), 0, 1) : null;
        const defaultPlayheadT = s.timePlayheadT != null && Number.isFinite(Number(s.timePlayheadT)) ? clamp(Number(s.timePlayheadT), 0, 1) : null;
        if (d && typeof d === "object") _temporalByDossier.set(d, { playheadT: defaultPlayheadT, cutoffTs });
        const cards = rawSeries.map((sr, i) => {
          const obj = sr || {}, values = Array.isArray(obj.values) ? obj.values.map((v) => Math.max(0, Number(v) || 0)) : [];
          const peakVal = values.reduce((a, v) => (v > a ? v : a), 0), latestVal = values.length ? values[values.length - 1] : 0;
          const x = padX + (i % cols) * (cardW + gap), y = topH + Math.floor(i / cols) * (cardH + gap), headH = 22, footH = cardH >= 88 ? 14 : 6;
          return {
            id: String(obj.id || obj.name || `sub-${i}`), label: String(obj.name || obj.label || obj.id || `Subsystem ${i + 1}`),
            rawSeries: obj, idx: i, values, peakVal, latestVal, yMax: Math.max(1, peakVal),
            x, y, w: cardW, h: cardH, headH, plotX: x + 8, plotY: y + headH + 4, plotW: Math.max(20, cardW - 16), plotH: Math.max(16, cardH - headH - footH - 8),
          };
        });
        return { w: dims.w, h: dims.h, dossier: d, firstTs, lastTs, labels, isDelta, unit: isDelta ? "Δ LOC" : "LOC", cards, cols, rows, defaultPlayheadT, defaultCutoffRatio, colorAxis: s.colorAxis || "subsystem", soloId: s.riverSoloId || null, dIdx };
      },
      paintBase(ctx, L, rawPal) {
        const pal = normPal(rawPal);
        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, lineWidth: 0 });
        if (!L.cards.length) return drawEmptyNotice(ctx, L.w, L.h, pal, "No subsystem git-history series available.");
        const spanTxt = L.labels.length ? `${L.labels[0]} → ${L.labels[L.labels.length - 1]}` : "0 slices";
        drawTxt(VC, ctx, `SUBSYSTEM MINI-RIVERS (${L.cards.length}) · ${L.isDelta ? "PEAK Δ LOC CHURN" : "CUMULATIVE NET LOC"} · ${spanTxt}`, 12, 8, L.w - 24, `${pal.weightBold || 700} 9px ${pal.fontSans}`, pal.textMeta);

        for (const c of L.cards) {
          const baseHue = pickCardHue(c.rawSeries, c.idx, pal.isDark, L.colorAxis, L.dIdx);
          const strokeCol = tintOklch(baseHue, pal.isDark, pal.isDark ? 0.04 : -0.04, 1.05), fillTop = tintOklch(baseHue, pal.isDark, pal.isDark ? -0.06 : 0.14, 0.85);
          ctx.save();
          if (L.soloId && L.soloId !== c.id) ctx.globalAlpha = 0.34;
          VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, { fillStyle: pal.surface, strokeStyle: pal.border, lineWidth: 1 });
          VC.drawCrispRect(ctx, c.x, c.y, c.w, 2, { fillStyle: strokeCol, lineWidth: 0 });
          drawTxt(VC, ctx, c.label, c.x + 8, c.y + 6, Math.max(24, c.w - 74), `${pal.weightBold || 700} 10px ${pal.fontSans}`, pal.text);
          drawTxt(VC, ctx, L.isDelta ? `Δ ${fmtLoc(c.peakVal)}` : `${fmtLoc(c.latestVal)} LOC`, c.x + c.w - 8, c.y + 7, 64, `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`, strokeCol, "right", "top");

          const baseY = c.plotY + c.plotH, n = c.values.length;
          ctx.strokeStyle = pal.borderSubtle; ctx.lineWidth = 0.85; ctx.beginPath(); ctx.moveTo(c.plotX, baseY + 0.5); ctx.lineTo(c.plotX + c.plotW, baseY + 0.5); ctx.stroke();
          if (n > 0) {
            const ptX = (i) => (n === 1 ? c.plotX + c.plotW : c.plotX + (i / (n - 1)) * c.plotW), ptY = (v) => baseY - (v / c.yMax) * (c.plotH - 2);
            ctx.beginPath(); ctx.moveTo(c.plotX, baseY);
            if (n === 1) { ctx.lineTo(c.plotX, ptY(c.values[0])); ctx.lineTo(c.plotX + c.plotW, ptY(c.values[0])); }
            else for (let i = 0; i < n; i++) ctx.lineTo(ptX(i), ptY(c.values[i]));
            ctx.lineTo(c.plotX + c.plotW, baseY); ctx.closePath();
            if (typeof ctx.createLinearGradient === "function") {
              const g = ctx.createLinearGradient(0, c.plotY, 0, baseY);
              g.addColorStop(0, VC.hexWithAlpha(fillTop, pal.isDark ? 0.42 : 0.30)); g.addColorStop(1, VC.hexWithAlpha(fillTop, pal.isDark ? 0.05 : 0.04)); ctx.fillStyle = g;
            } else ctx.fillStyle = VC.hexWithAlpha(fillTop, pal.isDark ? 0.28 : 0.20);
            ctx.fill();
            ctx.beginPath();
            if (n === 1) { ctx.moveTo(c.plotX, ptY(c.values[0])); ctx.lineTo(c.plotX + c.plotW, ptY(c.values[0])); }
            else for (let i = 0; i < n; i++) { const x = ptX(i), y = ptY(c.values[i]); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
            ctx.strokeStyle = strokeCol; ctx.lineWidth = 1.6; ctx.lineJoin = "round"; ctx.stroke();
            ctx.beginPath(); ctx.arc(ptX(n - 1), ptY(c.values[n - 1]), 2.2, 0, Math.PI * 2); ctx.fillStyle = strokeCol; ctx.fill();
          }
          if (c.h >= 88 && L.labels.length >= 2) {
            drawTxt(VC, ctx, L.labels[0], c.plotX, baseY + 3, c.plotW * 0.48, `${pal.weightMonoNormal || 400} 7.5px ${pal.fontMono}`, pal.textMuted, "left", "top");
            drawTxt(VC, ctx, L.labels[L.labels.length - 1], c.plotX + c.plotW, baseY + 3, c.plotW * 0.48, `${pal.weightMonoNormal || 400} 7.5px ${pal.fontMono}`, pal.textMuted, "right", "top");
          }
          ctx.restore();
        }
      },
      paintOverlay(ctx, L, hover, rawPal) {
        if (!L || !L.cards.length) return;
        const pal = normPal(rawPal);
        const live = (L.dossier && typeof L.dossier === "object") ? _temporalByDossier.get(L.dossier) : null;
        const pT = (hover && hover.timePlayheadT != null && Number.isFinite(Number(hover.timePlayheadT)))
          ? clamp(Number(hover.timePlayheadT), 0, 1)
          : (live ? live.playheadT : L.defaultPlayheadT);
        const rawCut = (hover && hover.timeCutoffTs != null)
          ? normCutoff(hover.timeCutoffTs)
          : (live ? live.cutoffTs : undefined);
        const cutRatio = rawCut !== undefined
          ? ((rawCut != null && L.lastTs > L.firstTs) ? clamp((rawCut - L.firstTs) / (L.lastTs - L.firstTs), 0, 1) : null)
          : L.defaultCutoffRatio;

        if (cutRatio != null && cutRatio < 0.999) {
          for (const c of L.cards) {
            const cutX = c.plotX + cutRatio * c.plotW, baseY = c.plotY + c.plotH;
            ctx.save();
            try {
              if (L.soloId && L.soloId !== c.id) ctx.globalAlpha = 0.34;
              VC.drawCrispRect(ctx, cutX, c.plotY, Math.max(0, c.plotX + c.plotW - cutX), c.plotH + 1, { fillStyle: pal.bg, alpha: 0.62, lineWidth: 0 });
              ctx.strokeStyle = pal.borderStrong; ctx.lineWidth = 1;
              if (typeof ctx.setLineDash === "function") ctx.setLineDash([2, 2]);
              ctx.beginPath(); ctx.moveTo(cutX, c.plotY); ctx.lineTo(cutX, baseY); ctx.stroke();
            } finally { ctx.restore(); }
          }
        }
        if (pT != null) {
          for (const c of L.cards) {
            const px = c.plotX + pT * c.plotW, baseY = c.plotY + c.plotH, n = c.values.length;
            ctx.save();
            try {
              if (L.soloId && L.soloId !== c.id) ctx.globalAlpha = 0.34;
              ctx.strokeStyle = pal.accent; ctx.lineWidth = 1.1;
              ctx.beginPath(); ctx.moveTo(px, c.plotY - 2); ctx.lineTo(px, baseY + 2); ctx.stroke();
              if (n > 0) {
                const sIdx = n > 1 ? clamp(Math.round(pT * (n - 1)), 0, n - 1) : 0;
                ctx.beginPath(); ctx.arc(px, baseY - (c.values[sIdx] / c.yMax) * (c.plotH - 2), 2.6, 0, Math.PI * 2);
                ctx.fillStyle = pal.accent; ctx.fill();
              }
            } finally { ctx.restore(); }
          }
        }

        if (!hover || hover.type !== "river-subsystem") return;
        const nLbl = Math.max(L.labels.length, L.cards[0].values.length);
        const sliceIdx = hover.sliceIdx != null && Number.isFinite(Number(hover.sliceIdx)) ? clamp(Math.round(Number(hover.sliceIdx)), 0, Math.max(0, nLbl - 1)) : 0;
        const ratio = Number.isFinite(hover.sliceRatio) ? clamp(hover.sliceRatio, 0, 1) : (nLbl > 1 ? sliceIdx / (nLbl - 1) : 1);
        const hovCard = L.cards.find((c) => c.id === hover.id) || null;
        let sliceTotal = 0;

        for (const c of L.cards) {
          const baseHue = pickCardHue(c.rawSeries, c.idx, pal.isDark, L.colorAxis, L.dIdx), hCol = VC.hoverColor(baseHue, pal.isDark);
          const isHov = hovCard && hovCard.id === c.id, val = c.values.length ? (c.values[Math.min(sliceIdx, c.values.length - 1)] || 0) : 0;
          sliceTotal += val;
          if (isHov) VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, { fillStyle: VC.hexWithAlpha(hCol, pal.isDark ? 0.10 : 0.065), strokeStyle: hCol, lineWidth: 2 });
          const cx = c.plotX + ratio * c.plotW, baseY = c.plotY + c.plotH, cy = baseY - (val / c.yMax) * (c.plotH - 2);
          ctx.save(); ctx.strokeStyle = isHov ? hCol : VC.hexWithAlpha(pal.textMeta, pal.isDark ? 0.72 : 0.65); ctx.lineWidth = isHov ? 1.35 : 0.9;
          if (!isHov && typeof ctx.setLineDash === "function") ctx.setLineDash([2, 2]);
          ctx.beginPath(); ctx.moveTo(cx, c.plotY - 2); ctx.lineTo(cx, baseY + 1); ctx.stroke();
          if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
          ctx.beginPath(); ctx.arc(cx, cy, isHov ? 3.8 : 2.6, 0, Math.PI * 2); ctx.fillStyle = isHov ? hCol : baseHue; ctx.fill();
          ctx.strokeStyle = pal.surface; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
          const lblRight = cx < c.plotX + c.plotW * 0.68;
          drawTxt(VC, ctx, fmtLoc(val), lblRight ? cx + 4 : cx - 4, clamp(cy - 5, c.plotY, baseY - 10), 42, `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`, isHov ? hCol : pal.textMeta, lblRight ? "left" : "right", "top");
        }
        const sliceLabel = L.labels[sliceIdx] || hover.sliceLabel || `Slice ${sliceIdx + 1}`;
        const hVal = hovCard && hovCard.values.length ? (hovCard.values[Math.min(sliceIdx, hovCard.values.length - 1)] || 0) : (Number(hover.value) || 0);
        const readout = `${hovCard ? hovCard.label : (hover.label || hover.id)} · ${sliceLabel} · ${fmtLoc(hVal)} ${L.unit} (All: ${fmtLoc(sliceTotal)})`;
        const pillFont = `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`, pw = Math.min(L.w - 24, Math.ceil(measureTxtW(ctx, readout, pillFont)) + 16);
        const stroke = hovCard ? VC.hoverColor(pickCardHue(hovCard.rawSeries, hovCard.idx, pal.isDark, L.colorAxis, L.dIdx), pal.isDark) : pal.borderStrong;
        VC.drawPill(ctx, L.w - pw - 12, 5, pw, 17, { radius: 2, fillStyle: pal.surfaceRaised, strokeStyle: stroke, label: readout, font: pillFont, textColor: pal.text, padX: 6 });
      },
      hitTest(L, x, y) {
        if (!L || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        for (const c of L.cards) {
          if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
            const n = Math.max(L.labels.length, c.values.length), ratio = clamp((x - c.plotX) / Math.max(1, c.plotW), 0, 1);
            const sliceIdx = n > 1 ? clamp(Math.round(ratio * (n - 1)), 0, n - 1) : 0;
            const value = c.values.length ? (c.values[Math.min(sliceIdx, c.values.length - 1)] || 0) : 0;
            return { type: "river-subsystem", id: c.id, label: c.label, value, sliceIdx, sliceLabel: L.labels[sliceIdx] || "", sliceRatio: ratio, rect: { x: c.x, y: c.y, w: c.w, h: c.h } };
          }
        }
        return null;
      },
    };
  }

  const VizzDossierPlatesLensesC = Object.freeze({ makeWatershedBasinPlate, makeRadialHivePlotPlate, makeSubsystemMiniRiversPlate });
  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierPlatesLensesC;
  if (typeof window !== "undefined") window.VizzDossierPlatesLensesC = VizzDossierPlatesLensesC;
})();
