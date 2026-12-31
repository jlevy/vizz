// Dossier Canvas2D Alternate Lens Plates (Band 2 Module A1) — Layer 3 (`vz-x94w`)
// Exports `makeCouplingMatrixPlate` (`coupling_matrix`, order 2.1) and
// `makePcbBackplanePlate` (`pcb_backplane`, order 2.2).
// Zero-dependency ES2020 UMD/CJS module (`window.VizzDossierPlatesLensesA1` / `module.exports`).
(function () {
  "use strict";

  const SEAM_COLORS = Object.freeze({
    light: Object.freeze({ "declared-seam": "#0277bd", "clean-piercing": "#008b8f", "private-piercing": "#c93b2b", "fuzzy-piercing": "#c46d12", external: "#6e56cf" }),
    dark: Object.freeze({ "declared-seam": "#5caef3", "clean-piercing": "#2ecad0", "private-piercing": "#f27468", "fuzzy-piercing": "#f3a74d", external: "#a89bff" }),
  });
  const MATURITY_COLORS = Object.freeze({
    light: Object.freeze({ "alpha-verified": "#0277bd", production: "#157a4c", beta: "#00898f", "contract-only": "#c46d12", prototype: "#7c54c7", sandbox: "#5e7180", drifting: "#c93b2b", unwired: "#a83a6d", unknown: "#77808a" }),
    dark: Object.freeze({ "alpha-verified": "#5caef3", production: "#4cd48d", beta: "#2ecad0", "contract-only": "#f3a74d", prototype: "#b493f5", sandbox: "#95a8b8", drifting: "#f27468", unwired: "#ec7db0", unknown: "#9ea8b3" }),
  });
  const SUBSYSTEM_COLORS = Object.freeze({
    light: Object.freeze(["#0079c3", "#098b47", "#b45700", "#7562c2", "#008686", "#ba4c42", "#6e7e00", "#a4509a", "#0081a0", "#996a00", "#00896d", "#506ec9"]),
    dark: Object.freeze(["#5ab2fa", "#61c380", "#ed9055", "#aa9bfa", "#00c3c3", "#f4877a", "#a3b64a", "#dc89d1", "#0fbde7", "#d99f36", "#2ac6a1", "#87a7ff"]),
  });

  const _objIds = new WeakMap();
  let _nextObjId = 1;
  const objId = (o) => (!o || typeof o !== "object" ? 0 : _objIds.get(o) || (_objIds.set(o, _nextObjId++), _nextObjId - 1));
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const unwrap = (raw) => (!raw || typeof raw !== "object" ? {} : raw.dossier && typeof raw.dossier === "object" ? raw.dossier : raw);
  const familyHex = (f, d, fb) => (f && (d ? f.colorDark || f.colorLight : f.colorLight || f.colorDark)) || fb;
  const fmtLoc = (n) => { const v = Math.max(0, Number(n) || 0); return v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : String(Math.round(v)); };
  const normCutoff = (ts) => { if (ts == null || ts === "") return null; const n = Number(ts); return !Number.isFinite(n) || n <= 0 ? null : n > 1e12 ? n / 1000 : n; };
  const isPostCutoff = (f, cut) => { if (cut == null || !f) return false; const b = Number.isFinite(f.bornTs) && f.bornTs > 0 ? f.bornTs : (Number.isFinite(f.modTs) && f.modTs > 0 ? f.modTs : 0); return b > 0 && b > cut; };
  const inRect = (x, y, r) => !!(r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  const groupKey = (f) => (!f ? "root" : f.group ? String(f.group) : f.dir ? String(f.dir).split("/")[0] || "root" : "root");
  const pkgMass = (p) => (Number(p.sourceLoc) || 0) + (Number(p.testLoc) || 0) + (Number(p.docLoc) || 0);
  const shortPkg = (p) => (!p ? "" : (String(p.name || "").trim() && !String(p.name).startsWith("ext:")) ? String(p.name).trim() : p.id === "ext:__more__" ? "+more deps" : String(p.id || "").replace(/^ext:/, ""));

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

  function drawTxt(VC, ctx, text, x, y, maxW, font, fill, align, base, alpha) {
    if (maxW <= 4 || text == null || text === "") return;
    ctx.save();
    try {
      if (alpha != null) ctx.globalAlpha *= alpha;
      ctx.font = font; ctx.fillStyle = fill; ctx.textAlign = align || "left"; ctx.textBaseline = base || "top";
      const s = VC.truncateLabel(ctx, String(text), maxW);
      if (s) ctx.fillText(s, x, y);
    } finally { ctx.restore(); }
  }

  function drawDot(ctx, x, y, r, fill, alpha) {
    ctx.save();
    try {
      if (alpha != null) ctx.globalAlpha *= alpha;
      ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    } finally { ctx.restore(); }
  }

  function domColor(files, isDark, idx) {
    const byCol = new Map();
    for (const f of files || []) {
      if (!f || f.role === "generated-harness" || f.role === "fixture") continue;
      const c = familyHex(f, isDark, null);
      if (c) byCol.set(c, (byCol.get(c) || 0) + Math.max(1, Number(f.loc) || 1));
    }
    let best = null, bestW = -1;
    for (const [c, w] of byCol.entries()) if (w > bestW) { bestW = w; best = c; }
    return best || SUBSYSTEM_COLORS[isDark ? "dark" : "light"][idx % 12];
  }

  function nodeAccent(node, pal) {
    const m = pal.isDark ? "dark" : "light", pkg = node.pkg;
    if (pkg && pkg.isExternal) return SEAM_COLORS[m].external;
    if (pkg && pkg.maturity && pkg.maturity !== "unknown" && MATURITY_COLORS[m][pkg.maturity]) return MATURITY_COLORS[m][pkg.maturity];
    return (pal.isDark ? node.domDark : node.domLight) || pal.accent;
  }

  function meanLayer(files) {
    let cs = 0, cc = 0, as = 0, ac = 0;
    for (const f of files || []) {
      if (!f || !Number.isFinite(Number(f.layerCode))) continue;
      const v = Number(f.layerCode); as += v; ac += 1;
      if (f.role === "authored-source" || f.category === "code") { cs += v; cc += 1; }
    }
    return cc > 0 ? cs / cc : ac > 0 ? as / ac : 0;
  }

  function distSeg(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay, t = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1);
    return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
  }

  function distPoly(px, py, pts) {
    let d = Infinity;
    for (let i = 0; i + 1 < pts.length; i++) d = Math.min(d, distSeg(px, py, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y));
    return d;
  }

  // ── Plate 1: Directed N×N Package / Subsystem Coupling Matrix ──────────────

  function makeCouplingMatrixPlate(VC) {
    function cellHex(cell, maxDiag, maxOff, isDark) {
      const eff = cell.activeCount > 0 ? cell.activeCount : cell.count;
      if (eff <= 0) return null;
      const t = clamp(Math.log1p(eff) / Math.log1p(Math.max(1, cell.isSelf ? maxDiag : maxOff)), 0.16, 1);
      if (cell.isSelf) return VC.oklchToHex(isDark ? 0.25 + 0.36 * t : 0.93 - 0.34 * t, 0.034 + 0.095 * t, 190);
      if (cell.privateCount > 0) return VC.oklchToHex(isDark ? 0.28 + 0.34 * t : 0.92 - 0.34 * t, 0.055 + 0.135 * t, 24);
      return VC.oklchToHex(isDark ? 0.24 + 0.40 * t : 0.94 - 0.42 * t, 0.03 + 0.125 * t, 240);
    }

    return {
      id: "coupling_matrix", title: "Directed Package & Subsystem Coupling Matrix",
      category: "architecture", maturity: "core", badge: "Band 2", surface: "dossier", order: 2.1,
      layoutKey(raw, state, dims) {
        const d = unwrap(raw), s = state || {}, eLen = (d.edges && Array.isArray(d.edges.code)) ? d.edges.code.length : 0;
        return `cm2|${objId(d)}|${(d.packages || []).length}|${(d.files || []).length}|${eLen}|${s.selectedPackageId || s.packageFilter || ""}|${normCutoff(s.timeCutoffTs) ?? ""}|${dims.w}x${dims.h}`;
      },
      computeLayout(raw, state, dims) {
        const d = unwrap(raw), s = state || {}, files = Array.isArray(d.files) ? d.files : [];
        const codeEdges = (d.edges && Array.isArray(d.edges.code)) ? d.edges.code : [];
        const cut = normCutoff(s.timeCutoffTs), selectedPackageId = String(s.selectedPackageId || s.packageFilter || "") || null;
        const rawPkgs = (Array.isArray(d.packages) ? d.packages : []).filter((p) => p && p.id && !p.isExternal && p.ecosystem !== "external");
        const useGroups = rawPkgs.length < 2;

        const byNode = new Map(), byIdx = new Map();
        for (let i = 0; i < files.length; i++) {
          const f = files[i]; if (!f) continue;
          byIdx.set(Number.isFinite(f.i) ? f.i : i, f);
          const k = useGroups ? groupKey(f) : String(f.packageId || "");
          if (!k) continue;
          if (!byNode.has(k)) byNode.set(k, []);
          byNode.get(k).push(f);
        }

        let cands = [];
        if (useGroups) {
          for (const [gid, fl] of byNode.entries()) {
            let sf = 0, sl = 0, tf = 0, tl = 0;
            for (const f of fl) { const l = Number(f.loc) || 0; if (f.role === "test") { tf++; tl += l; } else { sf++; sl += l; } }
            cands.push({ pkg: { id: gid, name: gid, dir: gid, ecosystem: "subsystem", sourceFiles: sf, sourceLoc: sl, testFiles: tf, testLoc: tl, maturity: "unknown" }, files: fl });
          }
          cands.sort((a, b) => pkgMass(b.pkg) - pkgMass(a.pkg) || a.pkg.id.localeCompare(b.pkg.id));
        } else {
          cands = rawPkgs.slice().sort((a, b) => pkgMass(b) - pkgMass(a) || String(a.id).localeCompare(String(b.id)))
            .map((pkg) => ({ pkg, files: byNode.get(pkg.id) || [] }));
        }
        cands = cands.slice(0, 18);

        const nodes = cands.map((it, idx) => {
          let pre = 0, loc = 0;
          for (const f of it.files) { loc += Number(f.loc) || 0; if (!isPostCutoff(f, cut)) pre++; }
          return {
            pkg: it.pkg, files: it.files, meanLayer: meanLayer(it.files), mass: pkgMass(it.pkg) + loc,
            domLight: domColor(it.files, false, idx), domDark: domColor(it.files, true, idx),
            postCutoff: cut != null && it.files.length > 0 && pre === 0, fanOut: 0, fanIn: 0, activeFanOut: 0, activeFanIn: 0,
          };
        }).sort((a, b) => a.meanLayer - b.meanLayer || b.mass - a.mass || String(a.pkg.id).localeCompare(String(b.pkg.id)));

        const n = nodes.length, idxById = new Map();
        nodes.forEach((nd, i) => { nd.idx = i; idxById.set(nd.pkg.id, i); });
        if (!n) return { w: dims.w, h: dims.h, nodes: [], cells: [], rowHeaders: [], colHeaders: [], fanBars: [], selectedPackageId, cut, gridX: 0, gridY: 0, cellSize: 0 };

        const mat = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => ({
          r, c, isSelf: r === c, count: 0, activeCount: 0, privateCount: 0, activePrivateCount: 0, topFiles: [], _seen: new Set(),
        })));
        for (const e of codeEdges) {
          if (!e) continue;
          const ff = byIdx.get(e.f) || files[e.f], tf = byIdx.get(e.t) || files[e.t];
          if (!ff || !tf) continue;
          const fk = useGroups ? groupKey(ff) : String(ff.packageId || ""), tk = useGroups ? groupKey(tf) : String(tf.packageId || "");
          const r = idxById.has(fk) ? idxById.get(fk) : -1, c = idxById.has(tk) ? idxById.get(tk) : -1;
          if (r < 0 || c < 0) continue;
          const cell = mat[r][c], active = cut == null || (!isPostCutoff(ff, cut) && !isPostCutoff(tf, cut));
          cell.count++; if (active) cell.activeCount++;
          if (e.privatePiercing) { cell.privateCount++; if (active) cell.activePrivateCount++; }
          const pk = `${ff.path || e.f}->${tf.path || e.t}`;
          if (!cell._seen.has(pk)) {
            cell._seen.add(pk);
            const item = { from: ff.path || ff.name || String(e.f), to: tf.path || tf.name || String(e.t), fromName: ff.name || "", toName: tf.name || "", path: ff.path || "", name: `${ff.name || ff.path || ""} → ${tf.name || tf.path || ""}`, privatePiercing: !!e.privatePiercing, kind: e.k || "static-import" };
            if (e.privatePiercing) cell.topFiles.unshift(item); else cell.topFiles.push(item);
          }
        }

        let maxDiag = 1, maxOff = 1, maxFan = 1;
        for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
          const cell = mat[r][c]; cell.topFiles = cell.topFiles.slice(0, 5); delete cell._seen;
          if (r === c) maxDiag = Math.max(maxDiag, cell.count);
          else { maxOff = Math.max(maxOff, cell.count); nodes[r].fanOut += cell.count; nodes[c].fanIn += cell.count; nodes[r].activeFanOut += cell.activeCount; nodes[c].activeFanIn += cell.activeCount; }
        }
        for (const nd of nodes) maxFan = Math.max(maxFan, nd.fanOut, nd.fanIn);

        const padL = 12, padR = 12, padT = 24, padB = 14, showBars = dims.w >= 400, barGap = showBars ? 14 : 0;
        const rowHeadW = clamp(Math.round(dims.w * 0.21), 82, 160), colHeadH = clamp(Math.round(dims.h * 0.20), 48, 94);
        const barW = showBars ? clamp(Math.round(dims.w * 0.18) + 24, 110, 178) : 0;
        const availW = Math.max(n * 8, dims.w - padL - rowHeadW - barGap - barW - padR), availH = Math.max(n * 8, dims.h - padT - colHeadH - padB);
        const cellSize = Math.max(8, Math.floor(Math.min(availW, availH) / n)), gridW = cellSize * n, gridH = cellSize * n;
        const baseX = Math.max(padL, Math.floor((dims.w - (rowHeadW + gridW + barGap + barW)) * 0.5));
        const gridX = baseX + rowHeadW, gridY = padT + colHeadH + Math.max(0, Math.floor((availH - gridH) * 0.35)), barX = gridX + gridW + barGap;

        const cells = [], rowHeaders = [], colHeaders = [], fanBars = [];
        for (let r = 0; r < n; r++) {
          const y = gridY + r * cellSize;
          rowHeaders.push({ idx: r, pkg: nodes[r].pkg, node: nodes[r], x: baseX, y, w: rowHeadW - 4, h: cellSize });
          colHeaders.push({ idx: r, pkg: nodes[r].pkg, node: nodes[r], x: gridX + r * cellSize, y: padT, w: cellSize, h: gridY - padT - 2 });
          if (showBars) fanBars.push({ idx: r, pkg: nodes[r].pkg, node: nodes[r], x: barX, y, w: barW, h: cellSize });
          for (let c = 0; c < n; c++) { const cell = mat[r][c]; cell.x = gridX + c * cellSize; cell.y = y; cell.w = cellSize; cell.h = cellSize; cells.push(cell); }
        }
        return { w: dims.w, h: dims.h, nodes, idxById, mat, cells, rowHeaders, colHeaders, fanBars, gridX, gridY, gridW, gridH, cellSize, maxDiag, maxOff, maxFan, showBars, barX, barW, selectedPackageId, cut, useGroups };
      },
      paintBase(ctx, L, rawPal) {
        const pal = normPal(rawPal), m = pal.isDark ? "dark" : "light";
        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, lineWidth: 0 });
        if (!L.nodes.length) { drawTxt(VC, ctx, "No packages or subsystems discovered for coupling matrix.", L.w * 0.5, L.h * 0.5, Math.max(40, L.w - 40), `${pal.weightMedium || 550} 12px ${pal.fontSans}`, pal.textMuted, "center", "middle"); return; }

        const privCol = SEAM_COLORS[m]["private-piercing"], outCol = SEAM_COLORS[m]["declared-seam"], inCol = SEAM_COLORS[m]["clean-piercing"];
        drawTxt(VC, ctx, `DIRECTED COUPLING (ROW → COL) · L0 BEDROCK ↘ APEX${L.useGroups ? " · SUBSYSTEMS" : ""}`, 12, 7, Math.max(60, L.w - 24), `${pal.weightBold || 700} 9px ${pal.fontSans}`, pal.textMuted);
        VC.drawCrispRect(ctx, L.gridX, L.gridY, L.gridW, L.gridH, { fillStyle: pal.surface, strokeStyle: pal.borderStrong, lineWidth: 1 });

        for (const cell of L.cells) {
          const ghost = L.cut != null && cell.count > 0 && cell.activeCount === 0, fillHex = cellHex(cell, L.maxDiag, L.maxOff, pal.isDark);
          if (fillHex) VC.drawCrispRect(ctx, cell.x, cell.y, cell.w, cell.h, { fillStyle: fillHex, alpha: ghost ? 0.28 : 1, lineWidth: 0 });
          else if (cell.isSelf) VC.drawCrispRect(ctx, cell.x, cell.y, cell.w, cell.h, { fillStyle: VC.hexWithAlpha(inCol, pal.isDark ? 0.09 : 0.055), lineWidth: 0 });
          VC.drawCrispRect(ctx, cell.x, cell.y, cell.w, cell.h, { strokeStyle: pal.borderSubtle, lineWidth: 1 });
          if (cell.privateCount > 0) {
            const pa = ghost ? 0.35 : 0.95, dr = clamp(cell.w * 0.11, 1.7, 2.8);
            VC.drawCrispRect(ctx, cell.x + 1.5, cell.y + 1.5, Math.max(2, cell.w - 3), Math.max(2, cell.h - 3), { strokeStyle: privCol, lineWidth: 1.4, alpha: pa });
            drawDot(ctx, cell.x + cell.w - dr - 2.5, cell.y + dr + 2.5, dr, privCol, pa);
          }
          if (cell.count > 0 && cell.w >= 18) {
            const ink = fillHex ? VC.pickReadableInk(fillHex, "#11161c", "#ffffff") : pal.text;
            drawTxt(VC, ctx, String(cell.count), cell.x + cell.w * 0.5, cell.y + cell.h * 0.5 + 0.4, cell.w - 4, `${pal.weightMonoBold || 580} ${cell.w >= 26 ? 9.5 : 8}px ${pal.fontMono}`, ink, "center", "middle", ghost ? 0.42 : 0.94);
          }
        }

        const hdrFs = L.cellSize >= 20 ? 10 : L.cellSize >= 14 ? 9 : 8, hdrFont = `${pal.weightMedium || 550} ${hdrFs}px ${pal.fontSans}`;
        for (let i = 0; i < L.nodes.length; i++) {
          const nd = L.nodes[i], rh = L.rowHeaders[i], ch = L.colHeaders[i], dotCol = pal.isDark ? nd.domDark : nd.domLight;
          const alpha = nd.postCutoff ? 0.34 : 1, lbl = shortPkg(nd.pkg), midY = rh.y + rh.h * 0.5, midX = ch.x + ch.w * 0.5;
          drawDot(ctx, L.gridX - 7.5, midY, clamp(L.cellSize * 0.16, 2.2, 3.4), dotCol, alpha);
          drawTxt(VC, ctx, lbl, L.gridX - 14, midY, Math.max(16, rh.w - 28), hdrFont, pal.text, "right", "middle", alpha);
          if (rh.w >= 86) drawTxt(VC, ctx, `L${Math.round(nd.meanLayer)}`, rh.x + 2, midY, 20, `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`, pal.textMuted, "left", "middle", alpha * 0.85);
          drawDot(ctx, midX, L.gridY - 6.5, clamp(L.cellSize * 0.15, 2, 3.1), dotCol, alpha);
          if (typeof ctx.rotate === "function") {
            const maxDiagW = Math.max(20, (ch.h - 14) / Math.sin(42 * Math.PI / 180));
            ctx.save();
            try {
              ctx.globalAlpha *= alpha; ctx.translate(midX, L.gridY - 12); ctx.rotate(-42 * Math.PI / 180);
              ctx.font = hdrFont; ctx.fillStyle = pal.text; ctx.textAlign = "left"; ctx.textBaseline = "middle";
              const s = VC.truncateLabel(ctx, lbl, maxDiagW);
              if (s) ctx.fillText(s, 0, 0);
            } finally { ctx.restore(); }
          } else {
            drawTxt(VC, ctx, lbl, midX, L.gridY - 14, Math.max(10, ch.w - 2), `${pal.weightMedium || 550} ${Math.min(hdrFs, 8.5)}px ${pal.fontSans}`, pal.text, "center", "bottom", alpha);
          }
        }

        if (L.showBars && L.fanBars.length) {
          drawTxt(VC, ctx, "FAN-OUT ↑", L.barX, L.gridY - 13, L.barW * 0.55, `${pal.weightBold || 700} 8px ${pal.fontSans}`, outCol);
          drawTxt(VC, ctx, "IN ↓", L.barX + L.barW, L.gridY - 13, L.barW * 0.45, `${pal.weightBold || 700} 8px ${pal.fontSans}`, inCol, "right");
          const numFont = `${pal.weightMonoNormal || 400} 8px ${pal.fontMono}`;
          let reqNumW = 58;
          if (typeof ctx.measureText === "function") {
            ctx.save();
            try {
              ctx.font = numFont;
              for (const fb of L.fanBars) {
                const mw = ctx.measureText(`${fb.node.fanOut}/${fb.node.fanIn}`).width;
                if (Number.isFinite(mw) && mw + 8 > reqNumW) reqNumW = Math.ceil(mw + 8);
              }
            } finally { ctx.restore(); }
          }
          const numW = L.barW >= 110 ? Math.min(reqNumW, Math.max(58, Math.floor(L.barW * 0.55))) : 0;
          const trackW = Math.max(16, L.barW - numW - (numW > 0 ? 4 : 0));
          for (const fb of L.fanBars) {
            const nd = fb.node, alpha = nd.postCutoff ? 0.34 : 1, bh = clamp(Math.floor((fb.h - 5) * 0.5), 2, 6);
            const y0 = fb.y + Math.max(1, Math.floor((fb.h - bh * 2 - 2) * 0.5));
            VC.drawCrispRect(ctx, fb.x, y0, trackW, bh, { fillStyle: VC.hexWithAlpha(pal.borderSubtle, 0.5), lineWidth: 0 });
            VC.drawCrispRect(ctx, fb.x, y0 + bh + 2, trackW, bh, { fillStyle: VC.hexWithAlpha(pal.borderSubtle, 0.5), lineWidth: 0 });
            const drawBar = (tot, act, y, col) => {
              if (tot <= 0) return;
              const wt = Math.max(2, Math.round((tot / L.maxFan) * trackW)), wa = L.cut != null ? Math.round((act / L.maxFan) * trackW) : wt;
              if (L.cut != null && wt > wa) VC.drawCrispRect(ctx, fb.x, y, wt, bh, { fillStyle: col, alpha: 0.25, lineWidth: 0 });
              if (wa > 0) VC.drawCrispRect(ctx, fb.x, y, Math.max(2, wa), bh, { fillStyle: col, alpha: alpha * 0.88, lineWidth: 0 });
            };
            drawBar(nd.fanOut, nd.activeFanOut, y0, outCol);
            drawBar(nd.fanIn, nd.activeFanIn, y0 + bh + 2, inCol);
            if (numW > 0) drawTxt(VC, ctx, `${nd.fanOut}/${nd.fanIn}`, fb.x + fb.w, fb.y + fb.h * 0.5, numW - 2, numFont, pal.textMeta, "right", "middle", alpha);
          }
        }
      },
      paintOverlay(ctx, L, hover, rawPal) {
        if (!L || !L.nodes.length) return;
        const pal = normPal(rawPal);
        const selIdx = L.selectedPackageId && L.idxById.has(L.selectedPackageId) ? L.idxById.get(L.selectedPackageId) : -1;
        if (selIdx >= 0) {
          const nd = L.nodes[selIdx], sCol = VC.hoverColor(pal.isDark ? nd.domDark : nd.domLight, pal.isDark), rh = L.rowHeaders[selIdx];
          VC.drawCrispRect(ctx, L.gridX, L.gridY + selIdx * L.cellSize, L.gridW, L.cellSize, { fillStyle: VC.hexWithAlpha(sCol, pal.isDark ? 0.14 : 0.085), strokeStyle: VC.hexWithAlpha(sCol, 0.7), lineWidth: 1 });
          VC.drawCrispRect(ctx, L.gridX + selIdx * L.cellSize, L.gridY, L.cellSize, L.gridH, { fillStyle: VC.hexWithAlpha(sCol, pal.isDark ? 0.14 : 0.085), strokeStyle: VC.hexWithAlpha(sCol, 0.7), lineWidth: 1 });
          VC.drawCrispRect(ctx, rh.x, rh.y, rh.w, rh.h, { fillStyle: VC.hexWithAlpha(sCol, pal.isDark ? 0.16 : 0.1), strokeStyle: sCol, lineWidth: 1.5 });
        }

        let hovR = -1, hovC = -1, hovCell = null;
        if (hover && hover.type === "matrix-cell" && hover.fromPkg && hover.toPkg) {
          hovR = L.idxById.has(hover.fromPkg.id) ? L.idxById.get(hover.fromPkg.id) : -1;
          hovC = L.idxById.has(hover.toPkg.id) ? L.idxById.get(hover.toPkg.id) : -1;
          if (hovR >= 0 && hovC >= 0) hovCell = L.mat[hovR][hovC];
        } else {
          const pid = (hover && hover.type === "package" && hover.pkg && hover.pkg.id) || (hover && hover.hoveredPackageId) || null;
          if (pid && L.idxById.has(pid)) { hovR = L.idxById.get(pid); hovC = hovR; hovCell = L.mat[hovR][hovC]; }
        }
        if (hovR < 0 || hovC < 0) return;

        const baseHex = (hovCell && cellHex(hovCell, L.maxDiag, L.maxOff, pal.isDark)) || (pal.isDark ? L.nodes[hovR].domDark : L.nodes[hovR].domLight);
        const hCol = VC.hoverColor(baseHex, pal.isDark), ry = L.gridY + hovR * L.cellSize, cx = L.gridX + hovC * L.cellSize;
        VC.drawCrispRect(ctx, L.gridX, ry, L.gridW, L.cellSize, { fillStyle: VC.hexWithAlpha(hCol, pal.isDark ? 0.15 : 0.09), lineWidth: 0 });
        VC.drawCrispRect(ctx, cx, L.gridY, L.cellSize, L.gridH, { fillStyle: VC.hexWithAlpha(hCol, pal.isDark ? 0.15 : 0.09), lineWidth: 0 });
        ctx.save();
        try {
          ctx.strokeStyle = VC.hexWithAlpha(hCol, 0.72); ctx.lineWidth = 1;
          const my = Math.round(ry + L.cellSize * 0.5) + 0.5, mx = Math.round(cx + L.cellSize * 0.5) + 0.5;
          ctx.beginPath(); ctx.moveTo(L.gridX - 4, my); ctx.lineTo(L.gridX + L.gridW + (L.showBars ? 10 : 0), my); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(mx, L.gridY - 4); ctx.lineTo(mx, L.gridY + L.gridH); ctx.stroke();
        } finally { ctx.restore(); }

        const rh = L.rowHeaders[hovR], ch = L.colHeaders[hovC];
        VC.drawCrispRect(ctx, rh.x, rh.y, rh.w, rh.h, { strokeStyle: hCol, lineWidth: 1.5 });
        VC.drawCrispRect(ctx, ch.x, L.gridY - 12, ch.w, 12, { fillStyle: VC.hexWithAlpha(hCol, pal.isDark ? 0.25 : 0.16), strokeStyle: hCol, lineWidth: 1 });
        if (hovCell) VC.drawCrispRect(ctx, hovCell.x, hovCell.y, hovCell.w, hovCell.h, { fillStyle: VC.hexWithAlpha(hCol, pal.isDark ? 0.22 : 0.14), strokeStyle: hCol, lineWidth: 2 });
      },
      hitTest(L, x, y) {
        if (!L || !L.nodes.length || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        if (x >= L.gridX && x < L.gridX + L.gridW && y >= L.gridY && y < L.gridY + L.gridH) {
          const c = Math.floor((x - L.gridX) / L.cellSize), r = Math.floor((y - L.gridY) / L.cellSize);
          if (r >= 0 && r < L.nodes.length && c >= 0 && c < L.nodes.length) {
            const cell = L.mat[r][c];
            return { type: "matrix-cell", fromPkg: L.nodes[r].pkg, toPkg: L.nodes[c].pkg, count: cell.count, privateCount: cell.privateCount, isSelf: cell.isSelf, topFiles: cell.topFiles, rect: { x: cell.x, y: cell.y, w: cell.w, h: cell.h } };
          }
        }
        for (const h of L.rowHeaders) if (inRect(x, y, h)) return { type: "package", pkg: h.pkg, rect: { x: h.x, y: h.y, w: h.w, h: h.h } };
        for (const h of L.colHeaders) if (inRect(x, y, h)) return { type: "package", pkg: h.pkg, rect: { x: h.x, y: h.y, w: h.w, h: h.h } };
        for (const h of L.fanBars) if (inRect(x, y, h)) return { type: "package", pkg: h.pkg, rect: { x: h.x, y: h.y, w: h.w, h: h.h } };
        return null;
      },
    };
  }

  // ── Plate 2: PCB / VLSI Architectural Backplane & Manhattan Signal Bus ───

  function makePcbBackplanePlate(VC) {
    const heatHex = (h, d) => (h <= 0 ? (d ? "#233041" : "#dce4ee") : VC.oklchToHex(d ? 0.36 + 0.36 * clamp(h, 0.12, 1) : 0.86 - 0.32 * clamp(h, 0.12, 1), 0.06 + 0.13 * clamp(h, 0.12, 1), 52 - 28 * clamp(h, 0.12, 1)));

    function drawDie(ctx, die, pal, borderCol, borderW, cut) {
      const pkg = die.pkg, acc = nodeAccent(die, pal), isExt = !!pkg.isExternal, alpha = die.postCutoff ? 0.34 : 1;
      VC.drawCrispRect(ctx, die.x, die.y, die.w, die.h, {
        fillStyle: isExt ? VC.hexWithAlpha(acc, pal.isDark ? 0.14 : 0.07) : pal.surfaceRaised,
        strokeStyle: borderCol || (isExt ? VC.hexWithAlpha(acc, 0.78) : pal.borderStrong),
        lineWidth: borderW || 1, dash: isExt && !borderCol ? [4, 3] : undefined, alpha,
      });
      VC.drawCrispRect(ctx, die.x, die.bank === "top" ? die.y : die.y + die.h - 2.5, die.w, 2.5, { fillStyle: borderCol || acc, lineWidth: 0, alpha });
      drawDot(ctx, die.x + 6, die.y + (die.bank === "top" ? 8 : 7), 1.8, borderCol || acc, alpha * 0.75);
      const tx = die.x + 11, tw = Math.max(12, die.w - 16);
      drawTxt(VC, ctx, shortPkg(pkg), tx, die.y + 4, tw, `${pal.weightBold || 700} ${die.w < 90 ? 9.5 : 10.5}px ${pal.fontSans}`, pal.text, "left", "top", alpha);
      if (die.h >= 38) {
        let subLbl = "external IC";
        if (!isExt) {
          const srcFiles = Number(pkg.sourceFiles) || 0, srcLoc = Number(pkg.sourceLoc) || 0, testLoc = Number(pkg.testLoc) || 0;
          let docFiles = Number(pkg.docFiles) || 0, docLoc = Number(pkg.docLoc) || 0;
          if (!docFiles || !docLoc) {
            let df = 0, dl = 0;
            for (const f of die.files || []) if (f && (f.role === "doc" || f.category === "doc")) { df++; dl += Number(f.loc) || 0; }
            if (!docFiles) docFiles = df;
            if (!docLoc) docLoc = dl;
          }
          const isDocsPkg = pkg.ecosystem === "docs" || (docLoc > srcLoc && (srcFiles === 0 || docFiles > srcFiles));
          const displayFiles = isDocsPkg ? (docFiles || srcFiles || die.files.length) : (srcFiles || die.files.length);
          const displayLoc = isDocsPkg ? (docLoc || srcLoc) : (srcLoc + testLoc);
          subLbl = `${displayFiles}f · ${fmtLoc(displayLoc)}`;
        }
        drawTxt(VC, ctx, subLbl, tx, die.y + 16, tw, `${pal.weightMonoNormal || 400} 8.5px ${pal.fontMono}`, pal.textMuted, "left", "top", alpha);
      }
      for (const mc of die.microCells) {
        VC.drawCrispRect(ctx, mc.x, mc.y, mc.w, mc.h, { fillStyle: heatHex(mc.heat, pal.isDark), strokeStyle: VC.hexWithAlpha(pal.border, 0.55), lineWidth: 0.75, alpha: cut != null && mc.postCutoff ? 0.22 : alpha });
      }
      const pinY = die.bank === "top" ? die.y + die.h - 1 : die.y - 4, pinCol = borderCol || (pal.isDark ? "#9aa8b8" : "#6d7b8c");
      for (const px of die.pins) VC.drawCrispRect(ctx, px - 1.5, pinY, 3, 5, { fillStyle: pinCol, lineWidth: 0, alpha: alpha * 0.9 });
    }

    function drawVia(ctx, x, y, col, pal, glow, alpha) {
      if (glow) drawDot(ctx, x, y, 5.6, VC.hexWithAlpha(col, pal.isDark ? 0.34 : 0.24), alpha);
      drawDot(ctx, x, y, glow ? 3.3 : 2.5, col, alpha);
      drawDot(ctx, x, y, glow ? 1.3 : 1.0, pal.bg, alpha);
    }

    function drawTrace(ctx, tr, pal, hl, alphaOv) {
      const m = pal.isDark ? "dark" : "light", cls = tr.seam.classification || "declared-seam";
      const base = SEAM_COLORS[m][cls] || SEAM_COLORS[m]["declared-seam"], col = hl ? VC.hoverColor(base, pal.isDark) : base;
      const isPriv = cls === "private-piercing", isFuzzy = cls === "fuzzy-piercing";
      const alpha = alphaOv != null ? alphaOv : (tr.postCutoff ? 0.22 : hl ? 1 : isPriv ? 0.9 : 0.72);
      ctx.save();
      try {
        ctx.globalAlpha *= alpha; ctx.strokeStyle = col; ctx.lineWidth = hl ? 2.2 : isPriv ? 1.5 : 1.2;
        ctx.lineJoin = "miter"; ctx.lineCap = "square";
        if ((isPriv || isFuzzy) && typeof ctx.setLineDash === "function") ctx.setLineDash(isPriv ? [5, 3] : [4, 3]);
        ctx.beginPath(); ctx.moveTo(tr.pts[0].x, tr.pts[0].y);
        for (let i = 1; i < tr.pts.length; i++) ctx.lineTo(tr.pts[i].x, tr.pts[i].y);
        ctx.stroke();
        if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
        const dst = tr.pts[tr.pts.length - 1], dir = tr.tgt.bank === "top" ? -1 : 1, sz = hl ? 4.2 : 3.2;
        ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(dst.x, dst.y); ctx.lineTo(dst.x - sz * 0.7, dst.y - dir * sz); ctx.lineTo(dst.x + sz * 0.7, dst.y - dir * sz); ctx.closePath(); ctx.fill();
      } finally { ctx.restore(); }
      drawVia(ctx, tr.x0, tr.laneY, col, pal, hl, alpha);
      if (Math.abs(tr.x1 - tr.x0) > 3) drawVia(ctx, tr.x1, tr.laneY, col, pal, hl, alpha);
    }

    return {
      id: "pcb_backplane", title: "PCB / VLSI Architectural Backplane & Manhattan Signal Bus",
      category: "architecture", maturity: "core", badge: "Band 2", surface: "dossier", order: 2.2,
      layoutKey(raw, state, dims) {
        const d = unwrap(raw), s = state || {}, eLen = (d.edges && Array.isArray(d.edges.code)) ? d.edges.code.length : 0;
        return `pcb2|${objId(d)}|${(d.packages || []).length}|${(d.seams || []).length}|${(d.files || []).length}|${eLen}|${s.selectedPackageId || s.packageFilter || ""}|${normCutoff(s.timeCutoffTs) ?? ""}|${dims.w}x${dims.h}`;
      },
      computeLayout(raw, state, dims) {
        const d = unwrap(raw), s = state || {}, files = Array.isArray(d.files) ? d.files : [];
        const rawSeams = Array.isArray(d.seams) ? d.seams : [], codeEdges = (d.edges && Array.isArray(d.edges.code)) ? d.edges.code : [];
        const cut = normCutoff(s.timeCutoffTs), selectedPackageId = String(s.selectedPackageId || s.packageFilter || "") || null;
        const byPkg = new Map(), byPath = new Map(), byIdx = new Map();
        for (let i = 0; i < files.length; i++) {
          const f = files[i]; if (!f) continue;
          byIdx.set(Number.isFinite(f.i) ? f.i : i, f);
          if (f.path) byPath.set(f.path, f);
          if (f.packageId) { if (!byPkg.has(f.packageId)) byPkg.set(f.packageId, []); byPkg.get(f.packageId).push(f); }
        }

        const intPkgs = (Array.isArray(d.packages) ? d.packages : [])
          .filter((p) => p && p.id && !p.isExternal && p.ecosystem !== "external")
          .sort((a, b) => pkgMass(b) - pkgMass(a) || String(a.id).localeCompare(String(b.id)))
          .slice(0, 16).map((p) => Object.assign({}, p, { isExternal: false }));
        const known = new Set(intPkgs.map((p) => p.id)), extIds = [], extMap = new Map();
        const mkExt = (id, name, detail) => ({ id, name, dir: "external", ecosystem: "external", isExternal: true, sourceFiles: 0, sourceLoc: 0, testFiles: 0, testLoc: 0, maturity: "production", summary: detail });
        for (const sm of rawSeams) for (const eid of [sm.from, sm.to]) if (eid && !known.has(eid)) {
          known.add(eid); extIds.push(eid);
          const clean = String(eid).replace(/^ext:/, "");
          extMap.set(eid, mkExt(eid, sm.to === eid && sm.label ? sm.label : clean, sm.detail || `External ${clean}`));
        }
        const extPkgs = [], extAlias = new Map();
        if (extIds.length > 4) {
          for (const eid of extIds.slice(0, 3)) extPkgs.push(extMap.get(eid));
          for (const eid of extIds.slice(3)) extAlias.set(eid, "ext:__more__");
          extPkgs.push(mkExt("ext:__more__", `+${extIds.length - 3} external deps`, extIds.slice(3).map((e) => e.replace(/^ext:/, "")).join(", ")));
        } else for (const eid of extIds) extPkgs.push(extMap.get(eid));

        if (!intPkgs.length && !extPkgs.length) return { w: dims.w, h: dims.h, dies: [], dieById: new Map(), traces: [], busRect: { x: 0, y: 0, w: 0, h: 0 }, selectedPackageId, cut };

        const enInt = intPkgs.map((pkg, idx) => {
          const fl = byPkg.get(pkg.id) || [];
          let pre = 0; for (const f of fl) if (!isPostCutoff(f, cut)) pre++;
          return { pkg, files: fl, meanLayer: meanLayer(fl), mass: pkgMass(pkg) + fl.length * 40, domLight: domColor(fl, false, idx), domDark: domColor(fl, true, idx), postCutoff: cut != null && fl.length > 0 && pre === 0 };
        }).sort((a, b) => b.meanLayer - a.meanLayer || b.mass - a.mass || String(a.pkg.id).localeCompare(String(b.pkg.id)));
        const topInt = enInt.slice(0, enInt.length === 1 ? 1 : Math.ceil(enInt.length / 2)), botInt = enInt.slice(topInt.length);
        const enExt = extPkgs.map((pkg) => ({ pkg, files: [], meanLayer: 0, mass: 300, domLight: SEAM_COLORS.light.external, domDark: SEAM_COLORS.dark.external, postCutoff: false }));
        const topExt = enExt.slice(0, Math.ceil(enExt.length / 2)), botExt = enExt.slice(topExt.length);

        const padX = dims.w < 460 ? 10 : 18, padT = 24, padB = 12, innerW = Math.max(80, dims.w - padX * 2), innerH = Math.max(120, dims.h - padT - padB);
        const busH = clamp(Math.round(innerH * 0.34), 60, Math.max(60, Math.round(innerH * 0.40)));
        const topH = Math.max(40, Math.floor((innerH - busH) * 0.5)), botH = Math.max(40, innerH - busH - topH);
        const busY = padT + topH, botY = busY + busH, hasExt = enExt.length > 0;
        const extW = hasExt ? clamp(Math.round(innerW * (enExt.length > 2 ? 0.24 : 0.16)), 88, 210) : 0, extGap = hasExt ? 14 : 0;
        const intW = Math.max(60, innerW - extW - extGap), dies = [], dieById = new Map();

        const placeRow = (items, rx, rw, ry, rh, bank) => {
          if (!items.length) return;
          const gap = items.length > 6 ? 6 : 10, usable = Math.max(items.length * 24, rw - gap * (items.length - 1));
          const weights = items.map((it) => Math.pow(Math.max(120, it.mass), 0.28)), sumW = weights.reduce((a, b) => a + b, 0) || 1;
          let cx = rx;
          items.forEach((it, idx) => {
            const w = idx === items.length - 1 ? Math.max(24, rx + rw - cx) : Math.max(24, Math.round((usable * weights[idx]) / sumW));
            const die = Object.assign({}, it, { x: cx, y: ry, w, h: rh, bank, pins: [], microCells: [] });
            if (!die.pkg.isExternal && die.h >= 46 && die.w >= 46 && die.files.length) {
              const heatOf = (f) => (Number(f.tangleIndex) || 0) * 1.4 + (Number(f.inCode) || 0) + (Number(f.outCode) || 0);
              const ranked = die.files.slice().sort((a, b) => heatOf(b) - heatOf(a) || (Number(b.loc) || 0) - (Number(a.loc) || 0)).slice(0, 24);
              const maxH = Math.max(1, ...ranked.map(heatOf)), mx = die.x + 7, my = die.y + 30, mw = die.w - 14, mh = Math.max(10, die.h - 37);
              const cols = clamp(Math.ceil(Math.sqrt(ranked.length * (mw / Math.max(1, mh)))), 2, Math.max(2, Math.floor(mw / 9)));
              const rows = Math.max(1, Math.min(Math.ceil(ranked.length / cols), Math.max(1, Math.floor(mh / 7)))), cg = 2;
              const cw = Math.max(4, Math.floor((mw - cg * (cols - 1)) / cols)), ch = Math.max(4, Math.floor((mh - cg * (rows - 1)) / rows));
              for (let k = 0; k < Math.min(ranked.length, cols * rows); k++) {
                const f = ranked[k], hv = heatOf(f);
                die.microCells.push({ x: mx + (k % cols) * (cw + cg), y: my + Math.floor(k / cols) * (ch + cg), w: cw, h: ch, heat: hv > 0 ? clamp(Math.log1p(hv) / Math.log1p(maxH), 0.16, 1) : 0, postCutoff: isPostCutoff(f, cut) });
              }
            }
            dies.push(die); dieById.set(die.pkg.id, die); cx += w + gap;
          });
        };
        placeRow(topInt, padX, intW, padT, topH, "top");
        placeRow(botInt, padX, intW, botY, botH, "bottom");
        if (hasExt) { placeRow(topExt, padX + intW + extGap, extW, padT, topH, "top"); placeRow(botExt, padX + intW + extGap, extW, botY, botH, "bottom"); }

        const normSeams = [], seenMore = new Set();
        for (const sm of rawSeams) {
          if (!sm) continue;
          const from = extAlias.get(sm.from) || sm.from, to = extAlias.get(sm.to) || sm.to;
          if (!dieById.has(from) || !dieById.has(to) || from === to) continue;
          const isMore = from === "ext:__more__" || to === "ext:__more__";
          if (isMore && seenMore.has(`${from}->${to}`)) continue;
          if (isMore) seenMore.add(`${from}->${to}`);
          normSeams.push(isMore ? Object.assign({}, sm, { from, to, label: dieById.get("ext:__more__").pkg.name }) : sm);
        }
        if (!normSeams.length && codeEdges.length) {
          const syn = new Map();
          for (const e of codeEdges) {
            const ff = byIdx.get(e.f) || files[e.f], tf = byIdx.get(e.t) || files[e.t];
            if (!ff || !tf || !ff.packageId || !tf.packageId || ff.packageId === tf.packageId || !dieById.has(ff.packageId) || !dieById.has(tf.packageId)) continue;
            const k = `${ff.packageId}->${tf.packageId}`;
            let rec = syn.get(k);
            if (!rec) syn.set(k, (rec = { id: `syn:${k}`, from: ff.packageId, to: tf.packageId, kind: e.k || "static-import", classification: e.privatePiercing ? "private-piercing" : "declared-seam", label: `${ff.packageId} → ${tf.packageId}`, files: [] }));
            if (e.privatePiercing) rec.classification = "private-piercing";
            if (ff.path && rec.files.length < 5 && !rec.files.includes(ff.path)) rec.files.push(ff.path);
          }
          for (const rec of syn.values()) normSeams.push(rec);
        }

        const portsByDie = new Map(dies.map((die) => [die.pkg.id, []]));
        const traces = normSeams.map((sm, idx) => {
          const src = dieById.get(sm.from), tgt = dieById.get(sm.to);
          let post = src.postCutoff || tgt.postCutoff;
          if (!post && cut != null && Array.isArray(sm.files) && sm.files.length) {
            const res = sm.files.map((fp) => byPath.get(fp)).filter(Boolean);
            if (res.length && res.every((f) => isPostCutoff(f, cut))) post = true;
          }
          const tr = { idx, seam: sm, src, tgt, x0: 0, y0: 0, x1: 0, y1: 0, laneY: busY + busH * 0.5, pts: [], postCutoff: post };
          portsByDie.get(src.pkg.id).push({ tr, isSrc: true, peerX: tgt.x + tgt.w * 0.5 });
          portsByDie.get(tgt.pkg.id).push({ tr, isSrc: false, peerX: src.x + src.w * 0.5 });
          return tr;
        });

        for (const die of dies) {
          const list = (portsByDie.get(die.pkg.id) || []).sort((a, b) => a.peerX - b.peerX || a.tr.idx - b.tr.idx);
          const count = Math.max(list.length, Math.min(6, Math.max(3, Math.floor(die.w / 22))));
          const pad = Math.min(12, Math.max(6, die.w * 0.1)), span = Math.max(0, die.w - pad * 2);
          die.pins = Array.from({ length: count }, (_, i) => Math.round(die.x + pad + (count === 1 ? span * 0.5 : (span * i) / (count - 1))) + 0.5);
          const edgeY = die.bank === "top" ? die.y + die.h + 3 : die.y - 3;
          list.forEach((p, i) => {
            const idx = list.length === 1 ? Math.floor(die.pins.length * 0.5) : Math.min(die.pins.length - 1, Math.round((i * (die.pins.length - 1)) / (list.length - 1)));
            if (p.isSrc) { p.tr.x0 = die.pins[idx]; p.tr.y0 = edgeY; } else { p.tr.x1 = die.pins[idx]; p.tr.y1 = edgeY; }
          });
        }

        // Dedicated non-overlapping horizontal bus lanes (direct if room, else Left-Edge VLSI channel packing)
        const busPadY = 10, usableBusH = Math.max(16, busH - busPadY * 2), maxDirect = Math.max(1, Math.floor(usableBusH / 8));
        const prio = (c) => (c === "private-piercing" ? 0 : c === "clean-piercing" ? 1 : c === "declared-seam" ? 2 : 3);
        let trackCount = 1;
        if (traces.length <= maxDirect) {
          const ord = traces.slice().sort((a, b) => prio(a.seam.classification) - prio(b.seam.classification) || Math.min(a.x0, a.x1) - Math.min(b.x0, b.x1));
          trackCount = Math.max(1, ord.length); ord.forEach((tr, ti) => { tr._track = ti; });
        } else {
          const ends = [];
          for (const tr of traces.slice().sort((a, b) => Math.min(a.x0, a.x1) - Math.min(b.x0, b.x1) || prio(a.seam.classification) - prio(b.seam.classification))) {
            const lo = Math.min(tr.x0, tr.x1) - 6, hi = Math.max(tr.x0, tr.x1) + 6;
            let t = ends.findIndex((e) => e <= lo);
            if (t < 0) { t = ends.length; ends.push(hi); } else ends[t] = hi;
            tr._track = t;
          }
          trackCount = Math.max(1, ends.length);
        }
        for (const tr of traces) {
          tr.laneY = Math.round(busY + busPadY + (trackCount === 1 ? 0.5 : tr._track / (trackCount - 1)) * usableBusH) + 0.5;
          tr.pts = [{ x: tr.x0, y: tr.y0 }, { x: tr.x0, y: tr.laneY }, { x: tr.x1, y: tr.laneY }, { x: tr.x1, y: tr.y1 }];
        }
        return { w: dims.w, h: dims.h, dies, dieById, traces, busRect: { x: padX, y: busY, w: innerW, h: busH }, selectedPackageId, cut };
      },
      paintBase(ctx, L, rawPal) {
        const pal = normPal(rawPal), m = pal.isDark ? "dark" : "light";
        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, lineWidth: 0 });
        if (!L.dies.length) { drawTxt(VC, ctx, "No packages discovered for PCB backplane.", L.w * 0.5, L.h * 0.5, Math.max(40, L.w - 40), `${pal.weightMedium || 550} 12px ${pal.fontSans}`, pal.textMuted, "center", "middle"); return; }

        drawTxt(VC, ctx, "PCB BACKPLANE · SILICON IC DIES & MANHATTAN SIGNAL BUS CORRIDOR", 16, 7, Math.max(60, L.w - 32), `${pal.weightBold || 700} 9px ${pal.fontSans}`, pal.textMuted);
        const br = L.busRect;
        VC.drawCrispRect(ctx, br.x, br.y + 4, br.w, br.h - 8, { fillStyle: pal.isDark ? "#0d131a" : "#eef2f6", strokeStyle: pal.borderSubtle, lineWidth: 1 });

        for (const tr of L.traces) if (tr.seam.classification !== "private-piercing") drawTrace(ctx, tr, pal, false);
        for (const tr of L.traces) if (tr.seam.classification === "private-piercing") drawTrace(ctx, tr, pal, false);
        for (const die of L.dies) drawDie(ctx, die, pal, null, 1, L.cut);

        // Paint SIGNAL BUS pill AFTER all bus traces/vias so wires never cut across the label
        const busLbl = `SIGNAL BUS · ${L.traces.length} NET${L.traces.length === 1 ? "" : "S"}`;
        const busFont = `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`;
        let busLblW = busLbl.length * 5.6;
        if (typeof ctx.measureText === "function") {
          ctx.save();
          try {
            ctx.font = busFont;
            const mw = ctx.measureText(busLbl).width;
            if (Number.isFinite(mw) && mw > 0) busLblW = mw;
          } finally { ctx.restore(); }
        }
        const pillW = Math.min(Math.max(40, br.w - 16), Math.ceil(busLblW) + 12), pillH = 15;
        VC.drawCrispRect(ctx, br.x + 6, br.y + 7, pillW, pillH, { fillStyle: pal.surfaceRaised, strokeStyle: pal.borderStrong, lineWidth: 1 });
        drawTxt(VC, ctx, busLbl, br.x + 12, br.y + 7 + pillH * 0.5, pillW - 10, busFont, pal.textMeta, "left", "middle");

        if (L.w >= 540) {
          let lx = L.w - 16;
          for (const [lbl, col] of [["external", SEAM_COLORS[m].external], ["private", SEAM_COLORS[m]["private-piercing"]], ["bridge", SEAM_COLORS[m]["clean-piercing"]], ["declared", SEAM_COLORS[m]["declared-seam"]]]) {
            const tw = lbl.length * 5.6 + 12; lx -= tw;
            VC.drawCrispRect(ctx, lx, 10, 7, 2, { fillStyle: col, lineWidth: 0 });
            drawTxt(VC, ctx, lbl, lx + 10, 7, tw - 8, `${pal.weightMedium || 550} 8.5px ${pal.fontSans}`, pal.textMuted);
            lx -= 8;
          }
        }
      },
      paintOverlay(ctx, L, hover, rawPal) {
        if (!L || !L.dies.length) return;
        const pal = normPal(rawPal), m = pal.isDark ? "dark" : "light";
        const hovSeam = hover && hover.type === "seam" && hover.seam ? hover.seam : null;
        const hovPkgId = (hover && hover.type === "package" && hover.pkg && hover.pkg.id) || (hover && hover.hoveredPackageId) || null;
        const selPkgId = L.selectedPackageId && L.dieById.has(L.selectedPackageId) ? L.selectedPackageId : null;
        const activePkgId = (hovPkgId && L.dieById.has(hovPkgId)) ? hovPkgId : (!hovSeam ? selPkgId : null);
        if (!hovSeam && !activePkgId) return;

        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, alpha: hovSeam || hovPkgId ? 0.56 : 0.36, lineWidth: 0 });
        const hlTraces = [], hlDies = new Set();
        if (hovSeam) {
          const hit = L.traces.find((tr) => tr.seam.id === hovSeam.id || (tr.seam.from === hovSeam.from && tr.seam.to === hovSeam.to && tr.seam.label === hovSeam.label));
          if (hit) { hlTraces.push(hit); hlDies.add(hit.src); hlDies.add(hit.tgt); }
        } else if (activePkgId) {
          const focus = L.dieById.get(activePkgId);
          if (focus) {
            hlDies.add(focus);
            for (const tr of L.traces) if (tr.src.pkg.id === activePkgId || tr.tgt.pkg.id === activePkgId) { hlTraces.push(tr); hlDies.add(tr.src); hlDies.add(tr.tgt); }
          }
        }
        for (const tr of hlTraces) drawTrace(ctx, tr, pal, true, 1);
        for (const die of hlDies) {
          const primary = (activePkgId && die.pkg.id === activePkgId) || !!hovSeam;
          drawDie(ctx, die, pal, primary ? VC.hoverColor(nodeAccent(die, pal), pal.isDark) : nodeAccent(die, pal), primary ? 2 : 1.5, L.cut);
        }
        if (selPkgId && selPkgId !== activePkgId) {
          const sd = L.dieById.get(selPkgId);
          if (sd) VC.drawCrispRect(ctx, sd.x - 2, sd.y - 2, sd.w + 4, sd.h + 4, { strokeStyle: VC.hoverColor(nodeAccent(sd, pal), pal.isDark), lineWidth: 2 });
        }
        if (hovSeam && hlTraces.length) {
          const tr = hlTraces[0], cls = tr.seam.classification || "declared-seam";
          const col = VC.hoverColor(SEAM_COLORS[m][cls] || SEAM_COLORS[m]["declared-seam"], pal.isDark);
          const lbl = `${shortPkg(tr.src.pkg)} → ${shortPkg(tr.tgt.pkg)} · ${tr.seam.label || cls}`;
          const pw = Math.min(L.busRect.w - 16, Math.max(96, Math.ceil(lbl.length * 5.8) + 14));
          const bx = L.busRect.x + L.busRect.w - pw - 6, by = L.busRect.y + L.busRect.h - 23;
          VC.drawCrispRect(ctx, bx, by, pw, 17, { fillStyle: pal.surfaceRaised, strokeStyle: col, lineWidth: 1.25 });
          drawTxt(VC, ctx, lbl, bx + 6, by + 8.5, pw - 12, `${pal.weightMedium || 550} 9px ${pal.fontSans}`, col, "left", "middle");
        }
      },
      hitTest(L, x, y) {
        if (!L || !L.dies.length || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        let bestTr = null, bestD = 7;
        for (const tr of L.traces) { const d = distPoly(x, y, tr.pts); if (d <= bestD) { bestD = d; bestTr = tr; } }
        if (bestTr) return { type: "seam", seam: bestTr.seam, x: (bestTr.x0 + bestTr.x1) * 0.5, y: bestTr.laneY };
        for (let i = L.dies.length - 1; i >= 0; i--) {
          const die = L.dies[i];
          if (inRect(x, y, die)) return { type: "package", pkg: die.pkg, rect: { x: die.x, y: die.y, w: die.w, h: die.h } };
        }
        return null;
      },
    };
  }

  const VizzDossierPlatesLensesA1 = Object.freeze({ makeCouplingMatrixPlate, makePcbBackplanePlate });
  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierPlatesLensesA1;
  if (typeof window !== "undefined") window.VizzDossierPlatesLensesA1 = VizzDossierPlatesLensesA1;
})();
