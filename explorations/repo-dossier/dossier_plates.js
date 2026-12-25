// Dossier Canvas2D Plates — Custom PlateRegistry Renderers for the Repository Orientation Dossier.
// UMD exports (`window.VizzDossierPlates` / `module.exports`):
//   COMPLEXITY_COLORS, MATURITY_COLORS, SEAM_COLORS, resolveFileColor, registerDossierPlates
(function () {
  "use strict";

  const COMPLEXITY_COLORS = Object.freeze({
    light: Object.freeze({ essential: "#1a8754", "clean-piercing": "#008491", mixed: "#b87408", transitional: "#6c5ce7", accidental: "#c93b2b", unclassified: "#6d767e" }),
    dark: Object.freeze({ essential: "#4fd18e", "clean-piercing": "#2ec9d6", mixed: "#f0b443", transitional: "#a89bff", accidental: "#f27468", unclassified: "#9aa3ae" }),
  });
  const MATURITY_COLORS = Object.freeze({
    light: Object.freeze({ "alpha-verified": "#0277bd", production: "#157a4c", beta: "#00898f", "contract-only": "#c46d12", prototype: "#7c54c7", sandbox: "#5e7180", drifting: "#c93b2b", unwired: "#a83a6d", unknown: "#77808a" }),
    dark: Object.freeze({ "alpha-verified": "#5caef3", production: "#4cd48d", beta: "#2ecad0", "contract-only": "#f3a74d", prototype: "#b493f5", sandbox: "#95a8b8", drifting: "#f27468", unwired: "#ec7db0", unknown: "#9ea8b3" }),
  });
  const SEAM_COLORS = Object.freeze({
    light: Object.freeze({ "declared-seam": "#0277bd", "clean-piercing": "#008b8f", "private-piercing": "#c93b2b", "fuzzy-piercing": "#c46d12", external: "#6e56cf" }),
    dark: Object.freeze({ "declared-seam": "#5caef3", "clean-piercing": "#2ecad0", "private-piercing": "#f27468", "fuzzy-piercing": "#f3a74d", external: "#a89bff" }),
  });
  const ROLE_COLORS = Object.freeze({
    light: Object.freeze({ "authored-source": "#0285d5", test: "#9055ce", doc: "#0070b6", "config-ci": "#cc5121", fixture: "#00999c", "generated-harness": "#6d767e" }),
    dark: Object.freeze({ "authored-source": "#5caef3", test: "#b386ec", doc: "#2c98eb", "config-ci": "#ed845f", fixture: "#00c6ca", "generated-harness": "#a4acb7" }),
  });
  const COUPLING_RAMPS = Object.freeze({ light: ["#7b848e", "#008491", "#b87408", "#cc5121", "#c93b2b"], dark: ["#8f99a4", "#2ec9d6", "#f0b443", "#ed845f", "#f27468"] });
  const RECENCY_RAMPS = Object.freeze({ light: ["#7b848e", "#6e56cf", "#0277bd", "#008491", "#1a8754"], dark: ["#8f99a4", "#a89bff", "#5caef3", "#2ec9d6", "#4fd18e"] });

  const _dossierIndex = new WeakMap(), _objIds = new WeakMap(), _dlCache = new WeakMap();
  let _nextObjId = 1, _thumbCanvas = null;

  function objId(obj) {
    if (!obj || typeof obj !== "object") return 0;
    let id = _objIds.get(obj);
    if (!id) _objIds.set(obj, (id = _nextObjId++));
    return id;
  }

  function getDossierIndex(dossier) {
    if (!dossier || typeof dossier !== "object") return { pkgById: new Map(), roleById: new Map(), minTs: 0, maxTs: 0, unwired: new Set() };
    let idx = _dossierIndex.get(dossier);
    if (idx) return idx;
    const pkgById = new Map((dossier.packages || []).map((p) => [p.id, p]));
    const roleById = new Map((dossier.roles || []).map((r) => [r.id, r]));
    let minTs = Infinity, maxTs = -Infinity;
    for (const f of dossier.files || []) if (f && Number.isFinite(f.modTs) && f.modTs > 0) { if (f.modTs < minTs) minTs = f.modTs; if (f.modTs > maxTs) maxTs = f.modTs; }
    if (!Number.isFinite(minTs)) { minTs = 0; maxTs = 0; }
    const unwired = new Set(((dossier.complexityAudit && dossier.complexityAudit.unwiredExports) || []).map((u) => u && u.path).filter(Boolean));
    _dossierIndex.set(dossier, (idx = { pkgById, roleById, minTs, maxTs, unwired }));
    return idx;
  }

  const familyHex = (f, isDark, fb) => (f && (isDark ? f.colorDark || f.colorLight : f.colorLight || f.colorDark)) || fb;

  function resolveFileColor(file, lens, isDark, dossier) {
    const mode = isDark ? "dark" : "light", fb = isDark ? "#9aa3ae" : "#6d767e", key = lens || "family";
    if (!file || key === "family") return familyHex(file, isDark, fb);
    const idx = getDossierIndex(dossier), pkg = file.packageId ? idx.pkgById.get(file.packageId) : null;
    if (key === "complexity") return COMPLEXITY_COLORS[mode][file.complexityBalance || (pkg && pkg.complexityBalance) || "unclassified"] || COMPLEXITY_COLORS[mode].unclassified;
    if (key === "maturity") return MATURITY_COLORS[mode][file.maturity || (pkg && pkg.maturity) || "unknown"] || MATURITY_COLORS[mode].unknown;
    if (key === "role") { const ri = idx.roleById.get(file.role); return ri ? familyHex(ri, isDark, fb) : ROLE_COLORS[mode][file.role] || fb; }
    if (key === "coupling") {
      const r = COUPLING_RAMPS[mode], t = Number(file.tangleIndex) || 0, deg = (Number(file.inCode) || 0) + (Number(file.outCode) || 0);
      return t >= 16 ? r[4] : t >= 9 ? r[3] : (t >= 3 || deg >= 8) ? r[2] : deg > 0 ? r[1] : r[0];
    }
    if (key === "recency") {
      const r = RECENCY_RAMPS[mode], ts = file.modTs;
      if (!Number.isFinite(ts) || ts <= 0 || idx.maxTs <= idx.minTs) return Number.isFinite(ts) && ts > 0 ? r[3] : r[0];
      return r[Math.min(4, Math.floor(Math.max(0, Math.min(1, (ts - idx.minTs) / (idx.maxTs - idx.minTs))) * 4.999))];
    }
    return familyHex(file, isDark, fb);
  }

  function normPal(pal) {
    const p = pal && typeof pal === "object" ? pal : {}, d = !!p.isDark;
    return {
      isDark: d, bg: p.bg || (d ? "#11161c" : "#f7f8fa"), surface: p.surface || (d ? "#161c24" : "#ffffff"),
      surfaceRaised: p.surfaceRaised || (d ? "#1d2530" : "#ffffff"), border: p.border || (d ? "#2d3846" : "#d8dee6"),
      borderStrong: p.borderStrong || (d ? "#425164" : "#b8c2ce"), borderSubtle: p.borderSubtle || (d ? "#232d39" : "#e7ecf2"),
      text: p.text || (d ? "#e6edf5" : "#1c2430"), textMeta: p.textMeta || (d ? "#9fb0c4" : "#516072"),
      textMuted: p.textMuted || (d ? "#7c8ea3" : "#6f7d8f"), accent: p.accent || (d ? "#5caef3" : "#0277bd"),
      fontSans: p.fontSans || "'Source Sans 3', -apple-system, BlinkMacSystemFont, sans-serif",
      fontMono: p.fontMono || "ui-monospace, SFMono-Regular, Menlo, Monaco, monospace",
    };
  }

  const fmtLoc = (n) => ((Number(n) || 0) >= 1000 ? `${((Number(n) || 0) / 1000).toFixed((Number(n) || 0) >= 10000 ? 0 : 1)}k` : String(Number(n) || 0));

  function drawTxt(VC, ctx, text, x, y, maxW, font, fill, align, base) {
    if (maxW <= 4 || text == null || text === "") return;
    ctx.save();
    ctx.font = font; ctx.fillStyle = fill; ctx.textAlign = align || "left"; ctx.textBaseline = base || "top";
    const s = VC.truncateLabel(ctx, String(text), maxW);
    if (s) ctx.fillText(s, x, y);
    ctx.restore();
  }

  function hitRect(items, x, y) {
    for (let i = items.length - 1; i >= 0; i--) {
      const r = items[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
    }
    return null;
  }

  function quadControl(x0, y0, x1, y1, curvature, maxOffset) {
    const dx = x1 - x0, dy = y1 - y0, dist = Math.hypot(dx, dy) || 1;
    const raw = dist * curvature, off = Math.sign(raw) * Math.min(Math.abs(raw), maxOffset);
    const cpx = (x0 + x1) * 0.5 + (-dy / dist) * off, cpy = (y0 + y1) * 0.5 + (dx / dist) * off;
    return { cpx, cpy, midX: 0.25 * x0 + 0.5 * cpx + 0.25 * x1, midY: 0.25 * y0 + 0.5 * cpy + 0.25 * y1 };
  }

  function distPointToQuad(px, py, x0, y0, cpx, cpy, x1, y1) {
    let minD = Infinity, ax = x0, ay = y0;
    for (let i = 1; i <= 16; i++) {
      const t = i / 16, mt = 1 - t;
      const bx = mt * mt * x0 + 2 * mt * t * cpx + t * t * x1;
      const by = mt * mt * y0 + 2 * mt * t * cpy + t * t * y1;
      const vx = bx - ax, vy = by - ay, p = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
      minD = Math.min(minD, Math.hypot(px - (ax + p * vx), py - (ay + p * vy)));
      ax = bx; ay = by;
    }
    return minD;
  }

  function squarify(items, x, y, w, h) {
    const out = [];
    if (!items.length || w <= 0 || h <= 0) return out;
    const total = items.reduce((s, it) => s + Math.max(1, it.weight), 0) || 1;
    const scaled = items.map((it) => ({ item: it.item, area: (Math.max(1, it.weight) * w * h) / total }));
    let rx = x, ry = y, rw = w, rh = h, i = 0;
    const worst = (row, side) => {
      if (!row.length || side <= 0) return Infinity;
      let sum = 0, mn = Infinity, mx = 0;
      for (const r of row) { sum += r.area; if (r.area < mn) mn = r.area; if (r.area > mx) mx = r.area; }
      const s2 = side * side, sum2 = sum * sum || 1;
      return Math.max((s2 * mx) / sum2, sum2 / (s2 * (mn || 1)));
    };
    while (i < scaled.length && rw > 0.5 && rh > 0.5) {
      const horiz = rw >= rh, side = horiz ? rh : rw, row = [scaled[i++]];
      while (i < scaled.length && worst(row.concat(scaled[i]), side) <= worst(row, side)) row.push(scaled[i++]);
      const thick = Math.min(horiz ? rw : rh, row.reduce((s, r) => s + r.area, 0) / (side || 1));
      let cur = horiz ? ry : rx;
      for (const r of row) {
        const len = thick > 0 ? r.area / thick : 0;
        out.push(horiz
          ? { item: r.item, x: rx, y: cur, w: thick, h: Math.max(0, Math.min(len, ry + rh - cur)) }
          : { item: r.item, x: cur, y: ry, w: Math.max(0, Math.min(len, rx + rw - cur)), h: thick });
        cur += len;
      }
      if (horiz) { rx += thick; rw -= thick; } else { ry += thick; rh -= thick; }
    }
    return out;
  }

  function drawVizDocThumb(ctx, tile, data, pal, VC, VD, tileColor) {
    const px = Math.round(tile.x) + 5, py = Math.round(tile.y) + 17, pw = Math.round(tile.w) - 8, ph = Math.round(tile.h) - 20;
    if (pw < 26 || ph < 16) return;
    const file = tile.file;
    if (VD && typeof VD.buildDisplayList === "function" && typeof VD.renderFitStrip === "function" && typeof ctx.drawImage === "function") {
      try {
        const surf = _thumbCanvas || (typeof OffscreenCanvas !== "undefined" ? (_thumbCanvas = new OffscreenCanvas(Math.max(60, pw), Math.max(120, ph)))
          : (typeof document !== "undefined" && typeof document.createElement === "function" ? (_thumbCanvas = document.createElement("canvas")) : null));
        if (surf) {
          const cc = data.contentCache, raw = cc ? (typeof cc.get === "function" ? cc.get(file.path) : cc[file.path]) : null;
          const text = typeof raw === "string" ? raw : [file.lead ? (file.category === "doc" ? `# ${file.lead}` : `// ${file.lead}`) : "", ...(file.symbols || []).slice(0, 14).map((s) => `${s.k || "fn"} ${s.n || "sym"}() {}`)].filter(Boolean).join("\n") || file.name || "";
          const stamp = `${raw ? "r" : "s"}:${text.length}`;
          let entry = _dlCache.get(file);
          if (!entry || entry.stamp !== stamp) {
            entry = { stamp, dl: VD.buildDisplayList({ id: file.path || file.name, name: file.name, path: file.path, ft: (file.name || "").split(".").pop() || "", kind: file.category === "doc" ? "doc" : file.category === "data" ? "data" : "code", loc: file.loc || 1, lead: file.lead || "" }, text) };
            _dlCache.set(file, entry);
          }
          const dpr = typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio) ? Math.min(2, Math.max(1, window.devicePixelRatio)) : 1;
          const stripW = Math.max(60, pw), stripH = Math.max(120, Math.round((stripW * ph) / Math.max(26, pw)));
          const lod = typeof VD.createLodPolicy === "function" ? VD.createLodPolicy("sketch", dpr) : null;
          if (VD.renderFitStrip(surf, entry.dl, pal, lod, { width: stripW, height: stripH, dpr, budget: data.vizDocBudget || null, accentColor: tileColor, isMinimap: true }) && surf.width > 0 && surf.height > 0) {
            ctx.save(); ctx.beginPath(); ctx.rect(px, py, pw, ph); ctx.clip(); ctx.globalAlpha = pal.isDark ? 0.85 : 0.92;
            ctx.drawImage(surf, 0, 0, surf.width, Math.min(surf.height, Math.max(1, Math.round((surf.width * ph) / pw))), px, py, pw, ph);
            ctx.restore();
            return;
          }
        }
      } catch (_err) { /* fall through to structural micro-lines */ }
    }
    const syms = file.symbols || [], maxRows = Math.min(Math.floor(ph / 4), Math.max(3, Math.ceil((file.loc || 12) / 14)));
    ctx.save();
    for (let r = 0; r < maxRows; r++) {
      const sym = syms[r], ry = py + r * 4 + 1;
      if (ry + 2 > py + ph) break;
      const lm = !!sym && /^(class|function|struct|interface|trait)$/.test(sym.k || "");
      const ind = sym ? (lm ? 0 : 6) : ((r * 7 + (file.i || 0) * 3) % 3) * 4;
      const frac = sym ? Math.min(0.88, 0.28 + ((sym.n || "").length % 14) * 0.04) : 0.24 + (((r * 13 + (file.i || 0) * 5) % 11) * 0.058);
      ctx.fillStyle = lm ? VC.hexWithAlpha(tileColor, pal.isDark ? 0.62 : 0.54) : VC.hexWithAlpha(pal.textMuted, pal.isDark ? 0.34 : 0.26);
      ctx.fillRect(px + ind, ry, Math.max(6, Math.min(pw - ind, Math.round((pw - ind) * frac))), lm ? 2 : 1.5);
    }
    ctx.restore();
  }

  // ── Plate 1: Band 2 — Package, Runtime & Cross-Language Architecture Map ──

  function archTier(pkg) {
    if (pkg.isExternal || pkg.ecosystem === "external") return { row: 1, rank: 40 };
    const id = String(pkg.id || "").toLowerCase(), eco = String(pkg.ecosystem || "").toLowerCase();
    if (eco === "tooling" || id === "devtools") return { row: 1, rank: 10 };
    if (eco === "sandbox" || id === "explorations") return { row: 1, rank: 20 };
    if (eco === "docs" || id === "docs") return { row: 1, rank: 30 };
    if (eco === "plugin" || id.includes("plugin") || id.includes("metabrowser")) return { row: 0, rank: 20 };
    return id === "python" || eco === "python" ? { row: 0, rank: 1 } : id === "typescript" || eco === "typescript" ? { row: 0, rank: 2 } : { row: 0, rank: 5 };
  }

  function makeArchPlate(VC) {
    const cardAccent = (pkg, pal) => {
      const m = pal.isDark ? "dark" : "light";
      return pkg.isExternal ? SEAM_COLORS[m].external : COMPLEXITY_COLORS[m][pkg.complexityBalance] || MATURITY_COLORS[m][pkg.maturity] || pal.accent;
    };

    function drawCard(ctx, c, pal, outCol, outW) {
      const pkg = c.pkg, acc = cardAccent(pkg, pal), m = pal.isDark ? "dark" : "light";
      VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, {
        fillStyle: pkg.isExternal ? VC.hexWithAlpha(acc, pal.isDark ? 0.14 : 0.07) : pal.surfaceRaised,
        strokeStyle: outCol || (pkg.isExternal ? acc : pal.borderStrong), lineWidth: outW || 1,
        dash: pkg.isExternal && !outCol ? [4, 3] : undefined,
      });
      VC.drawCrispRect(ctx, c.x, c.y, c.w, 3, { fillStyle: acc, lineWidth: 0 });
      drawTxt(VC, ctx, pkg.name || pkg.id, c.x + 8, c.y + 8, c.w - 16, `700 12.5px ${pal.fontSans}`, pal.text);
      drawTxt(VC, ctx, pkg.isExternal ? "external engine" : `${pkg.dir || "."}/`, c.x + 8, c.y + 24, c.w - 16, `500 10px ${pal.fontMono}`, pal.textMuted);
      if (!pkg.isExternal && c.h >= 72) {
        drawTxt(VC, ctx, `${pkg.sourceFiles || 0} src · ${fmtLoc(pkg.sourceLoc)} LOC` + (pkg.testFiles ? ` · ${pkg.testFiles} test` : ""), c.x + 8, c.y + 39, c.w - 16, `600 10.5px ${pal.fontSans}`, pal.textMeta);
      }
      const tags = [
        pkg.maturity && { t: pkg.maturity, col: MATURITY_COLORS[m][pkg.maturity] || pal.textMeta },
        pkg.complexityBalance && { t: pkg.complexityBalance, col: COMPLEXITY_COLORS[m][pkg.complexityBalance] || pal.textMeta },
      ].filter(Boolean);
      const pillY = c.strata ? c.strata.exportedRect.y - 19 : Math.min(c.y + c.h - 22, c.y + 57);
      if (tags.length && pillY >= c.y + 52) {
        let px = c.x + 8; ctx.save(); ctx.font = `600 9px ${pal.fontSans}`;
        for (const tg of tags) {
          const pw = Math.min(c.x + c.w - 8 - px, Math.ceil(ctx.measureText(tg.t).width) + 12);
          if (pw < 34) break;
          VC.drawPill(ctx, px, pillY, pw, 15, { radius: 3, fillStyle: VC.hexWithAlpha(tg.col, pal.isDark ? 0.22 : 0.12), strokeStyle: VC.hexWithAlpha(tg.col, 0.55), label: tg.t, font: `600 9px ${pal.fontSans}`, textColor: tg.col, padX: 4 });
          px += pw + 5;
        }
        ctx.restore();
      }
      if (c.strata) {
        const st = c.strata, er = st.exportedRect, ur = st.unexportedRect, eCol = COMPLEXITY_COLORS[m].essential, uCol = COMPLEXITY_COLORS[m].mixed;
        VC.drawCrispRect(ctx, er.x, er.y, er.w, er.h, { fillStyle: VC.hexWithAlpha(eCol, pal.isDark ? 0.16 : 0.1), strokeStyle: VC.hexWithAlpha(eCol, 0.6), lineWidth: 1 });
        VC.drawCrispRect(ctx, ur.x, ur.y, ur.w, ur.h, { fillStyle: VC.hexWithAlpha(uCol, pal.isDark ? 0.16 : 0.1), strokeStyle: VC.hexWithAlpha(uCol, 0.65), lineWidth: 1, dash: [3, 2] });
        drawTxt(VC, ctx, `Exported (${st.exportedCount})`, er.x + 4, er.y + 4, er.w - 8, `700 9.5px ${pal.fontSans}`, eCol);
        drawTxt(VC, ctx, `Unexported (${st.unexportedCount})`, ur.x + 4, ur.y + 4, ur.w - 8, `700 9.5px ${pal.fontSans}`, uCol);
        if (er.h >= 30) {
          drawTxt(VC, ctx, "Library stratum", er.x + 4, er.y + 16, er.w - 8, `500 9px ${pal.fontSans}`, pal.textMuted);
          drawTxt(VC, ctx, `${fmtLoc(st.unexportedLoc)} LOC · app`, ur.x + 4, ur.y + 16, ur.w - 8, `500 9px ${pal.fontSans}`, pal.textMuted);
        }
      }
    }

    function shortSeamLabel(sm) {
      const cls = sm.classification || "declared-seam";
      if (cls === "private-piercing") return sm.label && sm.label.length <= 22 ? sm.label : "Private piercing";
      if (cls === "clean-piercing") return "Asset bridge";
      if (cls === "external") return sm.label || "external";
      return sm.label || cls;
    }

    function drawSeam(ctx, s, pal, o) {
      const m = pal.isDark ? "dark" : "light", cls = s.seam.classification || "declared-seam", col = SEAM_COLORS[m][cls] || SEAM_COLORS[m]["declared-seam"], dashed = cls === "private-piercing" || cls === "fuzzy-piercing", opt = o || {};
      VC.drawGracefulArc(ctx, s.x0, s.y0, s.x1, s.y1, { curvature: s.curvature, maxOffset: s.maxOffset, color: col, alpha: opt.alpha != null ? opt.alpha : dashed ? 0.88 : 0.62, lineWidth: opt.lineWidth || (dashed ? 1.9 : 1.3), dash: dashed ? [5, 4] : undefined, arrow: { size: opt.arrowSize || 7, fill: true } });
      if (opt.forceLabel || s.showPill) {
        const lbl = opt.forceLabel ? (s.seam.label || cls) : shortSeamLabel(s.seam);
        ctx.save(); ctx.font = `600 9.5px ${pal.fontSans}`;
        const pw = Math.min(168, Math.max(46, Math.ceil(ctx.measureText(lbl).width) + 12));
        const ly = opt.labelY != null ? opt.labelY : s.labelY;
        VC.drawPill(ctx, s.midX - pw * 0.5, ly - 8, pw, 16, { radius: 8, fillStyle: pal.surfaceRaised, strokeStyle: col, lineWidth: dashed ? 1.2 : 1, label: lbl, font: `600 9.5px ${pal.fontSans}`, textColor: col, alpha: 0.96, padX: 5 });
        ctx.restore();
      }
    }

    return {
      id: "arch_blueprint", title: "Architecture & Seam Blueprint", category: "architecture",
      maturity: "core", badge: "Band 2", surface: "dossier", order: 1,
      layoutKey: (d, s, dims) => `arch|${objId(d)}|${(d && d.packages || []).length}|${(d && d.seams || []).length}|${(s && s.selectedPackageId) || ""}|${dims.w}x${dims.h}`,
      computeLayout(dossier, state, dims) {
        const d = dossier || {}, s = state || {}, rawSeams = Array.isArray(d.seams) ? d.seams : [];
        const filesByPath = new Map((d.files || []).map((f) => [f.path, f]));
        const rawNodes = (d.packages || []).map((p) => Object.assign({}, p, { isExternal: false })), known = new Set(rawNodes.map((p) => p.id)), extIds = [], extMap = new Map();
        const mkExt = (id, name, summary) => ({ id, name, dir: "external", ecosystem: "external", isExternal: true, sourceFiles: 0, sourceLoc: 0, testFiles: 0, exportedFiles: [], unexportedFiles: [], maturity: "production", complexityBalance: "essential", summary });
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

        const padX = 28, topPad = 48, botPad = 28, rowGap = bot.length ? 76 : 0, rows = bot.length ? [top, bot] : [top];
        const availH = Math.max(120, dims.h - topPad - botPad - rowGap);
        const rowH = rows.length === 2 ? [Math.round(availH * 0.55), Math.round(availH * 0.45)] : [Math.min(220, availH)];
        const cards = [], cardById = new Map();
        rows.forEach((items, rIdx) => {
          const n = Math.max(1, items.length), colGap = n > 6 ? 10 : 20;
          const cardW = Math.max(64, Math.floor((dims.w - padX * 2 - colGap * (n - 1)) / n));
          const startX = Math.max(padX, Math.round((dims.w - (cardW * n + colGap * (n - 1))) * 0.5));
          const y = rIdx === 0 ? topPad : topPad + rowH[0] + rowGap, h = rowH[rIdx];
          items.forEach(({ pkg }, cIdx) => {
            const x = startX + cIdx * (cardW + colGap), exp = pkg.exportedFiles || [], unexp = pkg.unexportedFiles || [];
            let strata = null;
            if (exp.length > 0 && unexp.length > 0 && h >= 96 && cardW >= 140) {
              const sumLoc = (arr) => arr.reduce((a, p) => a + ((filesByPath.get(p) || {}).loc || 0), 0);
              const sy = y + Math.max(60, Math.round(h * 0.54)), sh = Math.max(28, y + h - sy - 8), innerW = cardW - 16;
              const expW = Math.round((innerW - 6) * Math.max(0.38, Math.min(0.62, exp.length / (exp.length + unexp.length))));
              strata = {
                exportedRect: { x: x + 8, y: sy, w: expW, h: sh }, unexportedRect: { x: x + 8 + expW + 6, y: sy, w: innerW - 6 - expW, h: sh },
                exportedCount: exp.filter((p) => p.endsWith(".js")).length || exp.length, unexportedCount: unexp.length, exportedLoc: sumLoc(exp), unexportedLoc: sumLoc(unexp),
              };
            }
            const card = { pkg, row: rIdx, col: cIdx, x, y, w: cardW, h, strata };
            cards.push(card); cardById.set(pkg.id, card);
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
        const seams = [], usedLbl = [], labeledPairs = new Set();
        for (const sm of normSeams) {
          const src = cardById.get(sm.from), tgt = cardById.get(sm.to);
          const k = sm.from < sm.to ? `${sm.from}||${sm.to}` : `${sm.to}||${sm.from}`;
          const grp = buckets.get(k), slot = grp.indexOf(sm), shift = (slot - (grp.length - 1) * 0.5) * 18;
          let x0, y0, x1, y1, curvature;
          if (src.row === tgt.row) {
            const goR = tgt.x >= src.x, useBot = slot % 2 === 1;
            x0 = src.x + src.w * (goR ? 0.65 : 0.35) + shift * 0.45; x1 = tgt.x + tgt.w * (goR ? 0.35 : 0.65) + shift * 0.45;
            y0 = useBot ? src.y + src.h : src.y; y1 = useBot ? tgt.y + tgt.h : tgt.y;
            curvature = (useBot ? 1 : -1) * (goR ? 1 : -1) * (0.19 + Math.min(0.14, Math.abs(tgt.col - src.col) * 0.04) + Math.floor(slot / 2) * 0.08);
          } else {
            const down = tgt.row > src.row;
            x0 = src.x + src.w * 0.5 + shift; x1 = tgt.x + tgt.w * 0.5 + shift;
            y0 = down ? src.y + src.h : src.y; y1 = down ? tgt.y : tgt.y + tgt.h;
            curvature = (slot % 2 === 0 ? 1 : -1) * (0.12 + slot * 0.06);
          }
          const maxOffset = src.row === tgt.row ? 40 : 46, q = quadControl(x0, y0, x1, y1, curvature, maxOffset);
          const isKey = (sm.classification === "private-piercing" || sm.classification === "clean-piercing" || sm.classification === "external") && !labeledPairs.has(`${k}:${sm.classification}`);
          if (isKey) labeledPairs.add(`${k}:${sm.classification}`);
          let ly = Math.max(14, Math.min(dims.h - 14, q.midY));
          if (isKey) { for (const pt of usedLbl) if (Math.abs(pt.x - q.midX) < 110 && Math.abs(pt.y - ly) < 20) ly = Math.min(dims.h - 14, ly + 20); usedLbl.push({ x: q.midX, y: ly }); }
          seams.push({ seam: sm, src, tgt, x0, y0, x1, y1, curvature, maxOffset, ...q, labelY: ly, showPill: isKey });
        }
        return { w: dims.w, h: dims.h, cards, cardById, seams, selectedPackageId: s.selectedPackageId || null };
      },
      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal);
        VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, lineWidth: 0 });
        for (const c of layout.cards) drawCard(ctx, c, pal, null, 1);
        for (const s of layout.seams) drawSeam(ctx, s, pal, null);
      },
      paintOverlay(ctx, layout, hover, rawPal) {
        const pal = normPal(rawPal);
        if (hover && hover.type === "package" && hover.pkg && layout.cardById.has(hover.pkg.id)) {
          const card = layout.cardById.get(hover.pkg.id), peers = new Set();
          VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, alpha: 0.44, lineWidth: 0 });
          for (const s of layout.seams) if (s.seam.from === card.pkg.id || s.seam.to === card.pkg.id) { peers.add(s.seam.from); peers.add(s.seam.to); }
          for (const pid of peers) if (pid !== card.pkg.id) { const pc = layout.cardById.get(pid); if (pc) drawCard(ctx, pc, pal, cardAccent(pc.pkg, pal), 1.5); }
          const hCol = VC.hoverColor(cardAccent(card.pkg, pal), pal.isDark);
          drawCard(ctx, card, pal, hCol, 2);
          VC.drawCrispRect(ctx, card.x, card.y, card.w, card.h, { fillStyle: VC.hexWithAlpha(hCol, pal.isDark ? 0.14 : 0.08), lineWidth: 0 });
          const hoverUsed = [];
          for (const s of layout.seams) if (s.seam.from === card.pkg.id || s.seam.to === card.pkg.id) {
            let ly = s.labelY;
            for (const pt of hoverUsed) if (Math.abs(pt.x - s.midX) < 140 && Math.abs(pt.y - ly) < 20) ly = Math.min(layout.h - 14, ly + 20);
            hoverUsed.push({ x: s.midX, y: ly });
            drawSeam(ctx, s, pal, { alpha: 0.98, lineWidth: 2.3, arrowSize: 8, forceLabel: true, labelY: ly });
          }
        } else if (hover && hover.type === "seam" && hover.seam) {
          const hit = layout.seams.find((s) => s.seam.id === hover.seam.id);
          if (hit) {
            VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, alpha: 0.44, lineWidth: 0 });
            drawCard(ctx, hit.src, pal, VC.hoverColor(cardAccent(hit.src.pkg, pal), pal.isDark), 2);
            drawCard(ctx, hit.tgt, pal, VC.hoverColor(cardAccent(hit.tgt.pkg, pal), pal.isDark), 2);
            drawSeam(ctx, hit, pal, { alpha: 1, lineWidth: 2.7, arrowSize: 9, forceLabel: true });
          }
        }
        if (layout.selectedPackageId && layout.cardById.has(layout.selectedPackageId)) {
          const sc = layout.cardById.get(layout.selectedPackageId);
          VC.drawCrispRect(ctx, sc.x - 2, sc.y - 2, sc.w + 4, sc.h + 4, { strokeStyle: VC.hoverColor(cardAccent(sc.pkg, pal), pal.isDark), lineWidth: 2 });
        }
      },
      hitTest(layout, x, y) {
        for (const s of layout.seams) if (s.showPill && Math.abs(x - s.midX) <= 68 && Math.abs(y - s.labelY) <= 10) return { type: "seam", seam: s.seam, x: s.midX, y: s.labelY };
        const card = hitRect(layout.cards, x, y);
        if (card) return { type: "package", pkg: card.pkg, rect: card };
        let best = null, bestD = 11;
        for (const s of layout.seams) {
          const d = distPointToQuad(x, y, s.x0, s.y0, s.cpx, s.cpy, s.x1, s.y1);
          if (d < bestD) { bestD = d; best = s; }
        }
        return best ? { type: "seam", seam: best.seam, x: best.midX, y: best.labelY } : null;
      },
    };
  }

  // ── Plate 2: Band 4 — Squarified Repository Anatomy Treemap + VizDoc ─────

  function makeAnatomyPlate(VC, VD) {
    const unwrap = (d) => (d && d.dossier ? d : { dossier: d || {}, contentCache: null, vizDocBudget: null });
    return {
      id: "anatomy_treemap", title: "Repository Anatomy Treemap", category: "anatomy",
      maturity: "core", badge: "Band 4", surface: "dossier", order: 2,
      layoutKey(raw, st, dims) {
        const data = unwrap(raw), s = st || {}, cc = data.contentCache;
        return `anat|${objId(data.dossier)}|${s.lens || "family"}|${s.includeHarness ? 1 : 0}|${s.includeFixtures ? 1 : 0}|${s.packageFilter || ""}|${s.complexityFilter || ""}|${cc ? (typeof cc.size === "number" ? cc.size : Object.keys(cc).length) : 0}|${dims.w}x${dims.h}`;
      },
      computeLayout(raw, st, dims) {
        const data = unwrap(raw), dossier = data.dossier || {}, s = st || {}, lens = s.lens || "family", idx = getDossierIndex(dossier), byGroup = new Map();
        for (const f of dossier.files || []) {
          if ((!s.includeHarness && f.role === "generated-harness") || (!s.includeFixtures && f.role === "fixture")) continue;
          if (s.packageFilter && f.packageId !== s.packageFilter && f.group !== s.packageFilter) continue;
          if (s.complexityFilter && (f.complexityBalance || (f.packageId && (idx.pkgById.get(f.packageId) || {}).complexityBalance) || "unclassified") !== s.complexityFilter) continue;
          const gid = f.packageId || f.group || "root";
          if (!byGroup.has(gid)) byGroup.set(gid, []);
          byGroup.get(gid).push(f);
        }
        const gInputs = Array.from(byGroup.entries()).map(([gid, files]) => {
          files.sort((a, b) => (b.loc || 0) - (a.loc || 0) || String(a.path).localeCompare(String(b.path)));
          const pkg = idx.pkgById.get(gid);
          return { item: { id: gid, label: (pkg && pkg.name) || gid, files, totalLoc: files.reduce((a, f) => a + (f.loc || 0), 0) }, weight: files.reduce((a, f) => a + Math.max(f.loc || 0, 12), 0) };
        }).sort((a, b) => b.weight - a.weight);

        const groups = [], tiles = [], tileByIdx = new Map();
        for (const gr of squarify(gInputs, 6, 6, Math.max(10, dims.w - 12), Math.max(10, dims.h - 12))) {
          const headerH = gr.h >= 34 && gr.w >= 48 ? 18 : 0;
          const g = { ...gr.item, x: gr.x + 1, y: gr.y + 1, w: Math.max(0, gr.w - 2), h: Math.max(0, gr.h - 2), headerH };
          groups.push(g);
          for (const tr of squarify(gr.item.files.map((f) => ({ item: f, weight: Math.max(f.loc || 0, 12) })), g.x + 2, g.y + headerH + 2, Math.max(0, g.w - 4), Math.max(0, g.h - headerH - 4))) {
            const f = tr.item, colorLight = resolveFileColor(f, lens, false, dossier), colorDark = resolveFileColor(f, lens, true, dossier);
            const tile = { file: f, x: tr.x + 0.5, y: tr.y + 0.5, w: Math.max(0, tr.w - 1), h: Math.max(0, tr.h - 1), color: colorLight, colorLight, colorDark, isUnwired: idx.unwired.has(f.path) };
            tiles.push(tile); tileByIdx.set(f.i, tile);
          }
        }
        return { w: dims.w, h: dims.h, lens, data, groups, tiles, tileByIdx };
      },
      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal), m = pal.isDark ? "dark" : "light";
        VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, lineWidth: 0 });
        for (const g of layout.groups) {
          VC.drawCrispRect(ctx, g.x, g.y, g.w, g.h, { fillStyle: pal.surface, strokeStyle: pal.borderStrong, lineWidth: 1 });
          if (g.headerH > 0) {
            VC.drawCrispRect(ctx, g.x + 1, g.y + 1, Math.max(0, g.w - 2), g.headerH - 1, { fillStyle: pal.isDark ? "#1c2430" : "#eef2f6", lineWidth: 0 });
            const showMeta = g.w >= 130;
            drawTxt(VC, ctx, String(g.label).toUpperCase(), g.x + 5, g.y + 9.5, g.w - (showMeta ? 64 : 10), `700 9.5px ${pal.fontSans}`, pal.textMeta, "left", "middle");
            if (showMeta) drawTxt(VC, ctx, `${g.files.length} · ${fmtLoc(g.totalLoc)}`, g.x + g.w - 5, g.y + 9.5, 58, `600 9px ${pal.fontMono}`, pal.textMuted, "right", "middle");
          }
        }
        for (const t of layout.tiles) {
          if (t.w < 1.5 || t.h < 1.5) continue;
          const col = pal.isDark ? t.colorDark : t.colorLight;
          VC.drawCrispRect(ctx, t.x, t.y, t.w, t.h, { fillStyle: VC.hexWithAlpha(col, pal.isDark ? 0.17 : 0.11), strokeStyle: pal.borderSubtle, lineWidth: 1 });
          if (t.w >= 6 && t.h >= 4) VC.drawCrispRect(ctx, t.x, t.y, 2, t.h, { fillStyle: col, lineWidth: 0 });
          if (t.isUnwired && t.w >= 12 && t.h >= 12) VC.drawCrispRect(ctx, t.x + 2, t.y + 2, t.w - 4, t.h - 4, { strokeStyle: COMPLEXITY_COLORS[m].accidental, lineWidth: 1, dash: [3, 2] });
          if (t.file.isMonolith && t.w >= 16 && t.h >= 16) {
            ctx.save(); ctx.fillStyle = COMPLEXITY_COLORS[m].mixed; ctx.beginPath();
            ctx.moveTo(t.x + t.w - 7, t.y + 1); ctx.lineTo(t.x + t.w - 1, t.y + 1); ctx.lineTo(t.x + t.w - 1, t.y + 7);
            ctx.closePath(); ctx.fill(); ctx.restore();
          }
          if (t.w >= 56 && t.h >= 40) {
            const locStr = t.w >= 128 ? fmtLoc(t.file.loc) : "";
            drawTxt(VC, ctx, t.file.name, t.x + 5, t.y + 3, t.w - 10 - (locStr ? 36 : 0), `600 10px ${pal.fontSans}`, pal.text);
            if (locStr) drawTxt(VC, ctx, locStr, t.x + t.w - 4, t.y + 4, 34, `500 9px ${pal.fontMono}`, pal.textMuted, "right", "top");
            drawVizDocThumb(ctx, t, layout.data, pal, VC, VD, col);
          }
        }
      },
      paintOverlay(ctx, layout, hover, rawPal) {
        if (!hover || !hover.file) return;
        const tile = layout.tileByIdx.get(hover.file.i) || hover.rect;
        if (!tile) return;
        const pal = normPal(rawPal), m = pal.isDark ? "dark" : "light", hCol = VC.hoverColor(pal.isDark ? tile.colorDark : tile.colorLight, pal.isDark);
        VC.drawCrispRect(ctx, tile.x, tile.y, tile.w, tile.h, { fillStyle: VC.hexWithAlpha(hCol, pal.isDark ? 0.24 : 0.16), strokeStyle: hCol, lineWidth: 2 });
        const cx = tile.x + tile.w * 0.5, cy = tile.y + tile.h * 0.5;
        const inCol = pal.isDark ? "#4fd18e" : "#0d8a5f", outCol = pal.isDark ? "#f3a74d" : "#cc5121";
        for (const e of (layout.data.dossier && layout.data.dossier.edges && layout.data.dossier.edges.code) || []) {
          const isOut = e.f === hover.file.i, isIn = e.t === hover.file.i;
          if (!isOut && !isIn) continue;
          const peer = layout.tileByIdx.get(isOut ? e.t : e.f);
          if (!peer || peer === tile) continue;
          const px = peer.x + peer.w * 0.5, py = peer.y + peer.h * 0.5, eCol = e.privatePiercing ? SEAM_COLORS[m]["private-piercing"] : (isOut ? outCol : inCol);
          VC.drawCrispRect(ctx, peer.x, peer.y, peer.w, peer.h, { strokeStyle: VC.hexWithAlpha(eCol, 0.8), lineWidth: 1.5 });
          VC.drawGracefulArc(ctx, isOut ? cx : px, isOut ? cy : py, isOut ? px : cx, isOut ? py : cy, {
            curvature: isOut ? 0.18 : -0.18, maxOffset: 48, color: eCol, alpha: 0.72, lineWidth: e.privatePiercing ? 1.8 : 1.3,
            dash: e.privatePiercing ? [5, 4] : undefined, arrow: { size: 6, fill: true },
          });
        }
      },
      hitTest(layout, x, y) { const t = hitRect(layout.tiles, x, y); return t ? { type: "file", file: t.file, rect: t } : null; },
    };
  }

  // ── Plate 3: Band 5 — Multi-Layer File Dependency & Entanglement Explorer ─

  const DEP_COLUMNS = Object.freeze(["Bedrock & Leaves", "Core Libraries", "Aggregators & Pipelines", "Apps, Views & Plugins", "Tests & Docs"]);
  const APP_NAME_RE = /(?:^|[_-])(app|views?|index|sidekick|main|ribbon|demo)(?:[_.-]|$)/i;
  const AGG_NAME_RE = /(?:^|[_-])(cli|serve|build|extract|atlas_data|dossier|pipeline|verify)/i;

  function classifyDepCol(file, pkgById) {
    if (file.role === "test" || file.role === "doc" || file.category === "doc") return 4;
    if ((file.outCode || 0) === 0) return 0;
    const pkg = file.packageId ? pkgById.get(file.packageId) : null;
    if ((pkg && pkg.ecosystem === "plugin") || String(file.path || "").startsWith("plugins/") || APP_NAME_RE.test(file.name || "") || (!file.exported && file.packageId === "typescript")) return 3;
    return AGG_NAME_RE.test(file.name || "") || ((file.inCode || 0) > 0 && (file.outCode || 0) >= 3) ? 2 : 1;
  }

  function makeDepExplorerPlate(VC) {
    const MAX_FILES = 95;
    const getLayers = (st) => Object.assign({ "static-import": true, "cjs-facade": true, "browser-global": true, "build-seam": true, "doc-link": false }, (st && st.layers) || {});

    function edgeStyle(e, pal, dir) {
      const m = pal.isDark ? "dark" : "light", risk = !!(e.privatePiercing || e.cyc);
      if (dir) {
        const col = e.privatePiercing ? SEAM_COLORS[m]["private-piercing"] : e.cyc ? SEAM_COLORS[m]["fuzzy-piercing"]
          : dir === "in" ? (pal.isDark ? "#4fd18e" : "#0d8a5f") : (pal.isDark ? "#f3a74d" : "#cc5121");
        return { color: col, alpha: 0.9, lineWidth: risk ? 2.2 : 1.8, dash: risk ? [5, 4] : undefined, arrow: { size: 7, fill: true } };
      }
      if (risk) return { color: e.privatePiercing ? SEAM_COLORS[m]["private-piercing"] : SEAM_COLORS[m]["fuzzy-piercing"], alpha: 0.72, lineWidth: 1.5, dash: [5, 4] };
      if (e.k === "browser-global") return { color: pal.isDark ? "#2ec9d6" : "#008491", alpha: 0.3, lineWidth: 1.1, dash: [2, 3] };
      if (e.k === "build-seam") return { color: pal.isDark ? "#4fd18e" : "#1a8754", alpha: 0.32, lineWidth: 1.2 };
      if (e.k === "doc-link") return { color: pal.isDark ? "#b493f5" : "#7c54c7", alpha: 0.22, lineWidth: 1 };
      return { color: pal.isDark ? "#7ca3c9" : "#4b6b8a", alpha: 0.22, lineWidth: 1 };
    }

    function drawEdge(ctx, item, pal, dir) {
      const { u, v, e } = item, uy = u.y + u.h * 0.5, vy = v.y + v.h * 0.5;
      const same = u.col === v.col, goR = v.col > u.col, rs = u.col < 4;
      const x0 = same ? (rs ? u.x + u.w : u.x) : (goR ? u.x + u.w : u.x);
      const x1 = same ? (rs ? v.x + v.w : v.x) : (goR ? v.x : v.x + v.w);
      const curvature = same ? (rs ? -1 : 1) * (vy >= uy ? 0.3 : -0.3) : (goR ? 0.12 : -0.16) * (Math.abs(v.col - u.col) > 1 ? 1.25 : 1);
      VC.drawGracefulArc(ctx, x0, uy, x1, vy, Object.assign({ curvature, maxOffset: same ? 34 : 44 }, edgeStyle(e, pal, dir)));
    }

    function drawNode(ctx, n, pal, bCol, bW, fillOv) {
      const f = n.file, m = pal.isDark ? "dark" : "light", hot = (f.tangleIndex || 0) >= 9;
      VC.drawCrispRect(ctx, n.x, n.y, n.w, n.h, { fillStyle: fillOv || pal.surfaceRaised, strokeStyle: bCol || pal.border, lineWidth: bW || 1 });
      VC.drawCrispRect(ctx, n.x, n.y, 3, n.h, { fillStyle: familyHex(f, pal.isDark, pal.accent), lineWidth: 0 });
      if (n.h >= 12) drawTxt(VC, ctx, n.displayName || f.name, n.x + 6, n.y + n.h * 0.5, n.w - (hot ? 18 : 10), `600 ${n.h >= 17 ? 10.5 : 9.5}px ${pal.fontSans}`, pal.text, "left", "middle");
      if (hot && n.w >= 20) {
        ctx.save(); ctx.fillStyle = f.tangleIndex >= 16 ? COMPLEXITY_COLORS[m].accidental : COMPLEXITY_COLORS[m].mixed;
        ctx.beginPath(); ctx.arc(n.x + n.w - 7, n.y + n.h * 0.5, 3, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
    }

    return {
      id: "dep_explorer", title: "Multi-Layer Dependency Explorer", category: "dependencies",
      maturity: "core", badge: "Band 5", surface: "dossier", order: 3,
      layoutKey(d, st, dims) {
        const s = st || {}, L = getLayers(s);
        return `dep|${objId(d)}|${Object.keys(L).sort().map((k) => `${k}:${L[k] ? 1 : 0}`).join(",")}|${s.packageFilter || ""}|${s.focusedFileIdx ?? ""}|${dims.w}x${dims.h}`;
      },
      computeLayout(dossier, st, dims) {
        const d = dossier || {}, s = st || {}, L = getLayers(s), idx = getDossierIndex(d);
        const files = Array.isArray(d.files) ? d.files : [], edgesAll = [];
        for (const e of (d.edges && d.edges.code) || []) if (L[e.k]) edgesAll.push(e);
        if (L["doc-link"]) for (const e of (d.edges && d.edges.doc) || []) edgesAll.push(Object.assign({}, e, { k: "doc-link" }));
        const pf = s.packageFilter || null;
        const scoped = pf ? edgesAll.filter((e) => (files[e.f] && files[e.f].packageId === pf) || (files[e.t] && files[e.t].packageId === pf)) : edgesAll;
        const deg = new Map();
        for (const e of scoped) { deg.set(e.f, (deg.get(e.f) || 0) + 1); deg.set(e.t, (deg.get(e.t) || 0) + 1); }
        if (pf) for (const f of files) if (f.packageId === pf && f.role === "authored-source" && !deg.has(f.i)) deg.set(f.i, 0);

        const cands = Array.from(deg.keys()).map((fi) => files[fi]).filter(Boolean)
          .sort((a, b) => (deg.get(b.i) - deg.get(a.i)) || ((b.loc || 0) - (a.loc || 0)) || (a.i - b.i));
        const overflowCount = Math.max(0, cands.length - MAX_FILES), visible = cands.slice(0, MAX_FILES), visSet = new Set(visible.map((f) => f.i));
        const baseCounts = new Map();
        for (const f of visible) baseCounts.set(f.name, (baseCounts.get(f.name) || 0) + 1);
        const disambig = (f) => {
          if ((baseCounts.get(f.name) || 0) <= 1) return f.name;
          const parts = String(f.path || f.name).split("/");
          return parts.length >= 2 ? `${parts[parts.length - 2]}/${parts[parts.length - 1]}` : f.name;
        };
        const buckets = [[], [], [], [], []];
        for (const f of visible) buckets[classifyDepCol(f, idx.pkgById)].push(f);

        const padX = 18, topY = 34, botPad = overflowCount > 0 ? 22 : 14, colGap = 24, emptyW = 54;
        const nonEmpty = buckets.filter((b) => b.length > 0).length || 1;
        const activeW = Math.max(86, Math.floor((dims.w - padX * 2 - colGap * 4 - emptyW * (5 - nonEmpty)) / nonEmpty));
        const availH = Math.max(80, dims.h - topY - botPad), columns = [], nodes = [], nodeByIdx = new Map();
        let cx = padX;
        for (let c = 0; c < 5; c++) {
          const list = buckets[c], cw = list.length ? activeW : emptyW, n = list.length;
          columns.push({ index: c, title: DEP_COLUMNS[c], x: cx, w: cw, count: n });
          if (n > 0) {
            const gap = n > 24 ? 2 : 4, rowH = Math.max(10, Math.min(22, Math.floor((availH - gap * (n - 1)) / n)));
            for (let r = 0; r < n; r++) {
              const f = list[r], node = { file: f, displayName: disambig(f), col: c, x: cx, y: topY + r * (rowH + gap), w: cw, h: rowH, deg: deg.get(f.i) || 0 };
              nodes.push(node); nodeByIdx.set(f.i, node);
            }
          }
          cx += cw + colGap;
        }
        const edges = [];
        for (const e of scoped) if (visSet.has(e.f) && visSet.has(e.t) && e.f !== e.t) edges.push({ e, u: nodeByIdx.get(e.f), v: nodeByIdx.get(e.t) });
        return { w: dims.w, h: dims.h, columns, nodes, nodeByIdx, edges, overflowCount, focusedFileIdx: s.focusedFileIdx != null ? s.focusedFileIdx : null };
      },
      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal);
        VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, lineWidth: 0 });
        for (const col of layout.columns) {
          drawTxt(VC, ctx, `${col.title.toUpperCase()} (${col.count})`, col.x, 12, col.w, `700 10px ${pal.fontSans}`, col.count ? pal.textMeta : pal.textMuted);
          VC.drawCrispRect(ctx, col.x, 26, col.w, 1, { fillStyle: pal.borderSubtle, lineWidth: 0 });
        }
        const risk = [];
        for (const it of layout.edges) if (it.e.privatePiercing || it.e.cyc) risk.push(it); else drawEdge(ctx, it, pal, null);
        for (const it of risk) drawEdge(ctx, it, pal, null);
        for (const n of layout.nodes) drawNode(ctx, n, pal, null, 1, null);
        if (layout.overflowCount > 0) drawTxt(VC, ctx, `+${layout.overflowCount} lower-degree files omitted (top ${MAX_FILES} shown)`, layout.w - 18, layout.h - 4, layout.w - 36, `500 10px ${pal.fontSans}`, pal.textMuted, "right", "bottom");
      },
      paintOverlay(ctx, layout, hover, rawPal) {
        const focusIdx = hover && hover.file ? hover.file.i : layout.focusedFileIdx;
        if (focusIdx == null || !layout.nodeByIdx.has(focusIdx)) return;
        const pal = normPal(rawPal), focusNode = layout.nodeByIdx.get(focusIdx);
        VC.drawCrispRect(ctx, 0, 0, layout.w, layout.h, { fillStyle: pal.bg, alpha: 0.62, lineWidth: 0 });
        const adj = new Map(), rel = [];
        for (const it of layout.edges) {
          if (it.e.t === focusIdx) { rel.push({ it, dir: "in" }); adj.set(it.u.file.i, "in"); }
          else if (it.e.f === focusIdx) { rel.push({ it, dir: "out" }); if (!adj.has(it.v.file.i)) adj.set(it.v.file.i, "out"); }
        }
        for (const r of rel) drawEdge(ctx, r.it, pal, r.dir);
        const inCol = pal.isDark ? "#4fd18e" : "#0d8a5f", outCol = pal.isDark ? "#f3a74d" : "#cc5121";
        for (const [pIdx, dir] of adj.entries()) { const pn = layout.nodeByIdx.get(pIdx); if (pn) drawNode(ctx, pn, pal, dir === "in" ? inCol : outCol, 1.5, null); }
        const hCol = VC.hoverColor(familyHex(focusNode.file, pal.isDark, pal.accent), pal.isDark);
        drawNode(ctx, focusNode, pal, hCol, 2, VC.hexWithAlpha(hCol, pal.isDark ? 0.22 : 0.14));
      },
      hitTest(layout, x, y) { const n = hitRect(layout.nodes, x, y); return n ? { type: "file", file: n.file, rect: n } : null; },
    };
  }

  // ── Public Registration Entrypoint & UMD Export ──────────────────────────

  function registerDossierPlates(registry, deps) {
    if (!registry || typeof registry.register !== "function") throw new TypeError("registerDossierPlates requires a PlateRegistry instance");
    const d = deps && typeof deps === "object" ? deps : {};
    const VC = d.VizCanvas || (typeof window !== "undefined" ? window.VizCanvas : null);
    const VD = d.VizDoc || (typeof window !== "undefined" ? window.VizDoc : null);
    if (!VC) throw new Error("registerDossierPlates requires VizCanvas dependency");
    return [makeArchPlate(VC), makeAnatomyPlate(VC, VD), makeDepExplorerPlate(VC)].map((p) => registry.register(p, { replace: true }));
  }

  const VizzDossierPlates = Object.freeze({ COMPLEXITY_COLORS, MATURITY_COLORS, SEAM_COLORS, resolveFileColor, registerDossierPlates });
  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierPlates;
  if (typeof window !== "undefined") window.VizzDossierPlates = VizzDossierPlates;
})();
