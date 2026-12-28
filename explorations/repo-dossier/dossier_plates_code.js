// Dossier Canvas2D Plates (Module B) — Band 4 Object-Mnemonic Contact Sheet & Symbol-DNA Wall
// and Band 5 Bow-Tie Core-Periphery Gravity Well & Blast-Radius Loom.
// Pure ES2020 UMD module (`window.VizzDossierPlatesCode` / `module.exports`), zero runtime deps.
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
  const COUPLING_RAMPS = Object.freeze({ light: ["#7b848e", "#008491", "#b87408", "#cc5121", "#c93b2b"], dark: ["#8f99a4", "#2ec9d6", "#f0b443", "#ed845f", "#f27468"] });
  const RECENCY_RAMPS = Object.freeze({ light: ["#8a94a0", "#7d8790", "#8e8474", "#ab7d3c", "#c67614", "#cc5121"], dark: ["#6b7684", "#7e8a98", "#998f7c", "#c4984e", "#e39f38", "#f38042"] });
  const SYM_DNA = Object.freeze({ light: { type: "#7c54c7", fn: "#0277bd", method: "#008491", other: "#7b848e" }, dark: { type: "#b493f5", fn: "#5caef3", method: "#2ec9d6", other: "#95a1ae" } });
  const RE_TYPE = /^(class|struct|interface|trait|enum|type|type_alias|union|protocol)$/i;
  const RE_FN = /^(function|fn|def|macro|constructor)$/i;
  const RE_METHOD = /^(method|impl_method|member_function)$/i;

  const _dossierIdx = new WeakMap(), _objIds = new WeakMap(), _dlCache = new WeakMap();
  let _nextObjId = 1, _thumbSurface = null;

  const fin = (v, fb) => (typeof v === "number" && Number.isFinite(v) ? v : fb);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const familyHex = (f, d, fb) => (f && (d ? f.colorDark || f.colorLight : f.colorLight || f.colorDark)) || fb;
  const postureHex = (p, d) => POSTURE_COLORS[d ? "dark" : "light"][p] || POSTURE_COLORS[d ? "dark" : "light"]["structural-note"];
  const symKindColor = (k, d) => { const p = SYM_DNA[d ? "dark" : "light"], s = String(k || ""); return RE_TYPE.test(s) ? p.type : RE_FN.test(s) ? p.fn : RE_METHOD.test(s) ? p.method : p.other; };
  const fmtLoc = (n) => { const v = Number(n) || 0; return v >= 10000 ? `${(v / 1000).toFixed(0)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)); };

  function objId(obj) {
    if (!obj || typeof obj !== "object") return 0;
    let id = _objIds.get(obj);
    if (!id) _objIds.set(obj, (id = _nextObjId++));
    return id;
  }

  function getDossierIdx(dossier) {
    if (!dossier || typeof dossier !== "object") {
      return { pkgById: new Map(), roleById: new Map(), docByPath: new Map(), pathToAnn: new Map(), pathToAnnIds: new Map(), annById: new Map(), minTs: 0, maxTs: 0 };
    }
    let idx = _dossierIdx.get(dossier);
    if (idx) return idx;
    const pkgById = new Map(), roleById = new Map(), docByPath = new Map();
    for (const p of Array.isArray(dossier.packages) ? dossier.packages : []) if (p && p.id) pkgById.set(p.id, p);
    for (const r of Array.isArray(dossier.roles) ? dossier.roles : []) if (r && r.id) roleById.set(r.id, r);
    for (const d of Array.isArray(dossier.docsCatalog) ? dossier.docsCatalog : []) if (d && d.path) docByPath.set(d.path, d);
    const pathToAnn = new Map(), pathToAnnIds = new Map(), annById = new Map();
    const anns = Array.isArray(dossier.annotations) ? dossier.annotations : [];
    for (let i = 0; i < anns.length; i++) {
      const ann = anns[i];
      if (!ann || !ann.id) continue;
      const entry = { ann, num: i + 1 };
      annById.set(ann.id, entry);
      for (const tp of Array.isArray(ann.targets) ? ann.targets : []) {
        if (!tp) continue;
        if (!pathToAnn.has(tp)) pathToAnn.set(tp, entry);
        let ids = pathToAnnIds.get(tp);
        if (!ids) pathToAnnIds.set(tp, (ids = new Set()));
        ids.add(ann.id);
      }
    }
    let minTs = Infinity, maxTs = -Infinity;
    for (const f of Array.isArray(dossier.files) ? dossier.files : []) {
      if (f && Number.isFinite(f.modTs) && f.modTs > 0) { if (f.modTs < minTs) minTs = f.modTs; if (f.modTs > maxTs) maxTs = f.modTs; }
    }
    if (!Number.isFinite(minTs)) { minTs = 0; maxTs = 0; }
    _dossierIdx.set(dossier, (idx = { pkgById, roleById, docByPath, pathToAnn, pathToAnnIds, annById, minTs, maxTs }));
    return idx;
  }

  function resolveAxisColor(file, axis, isDark, dossier) {
    const mode = isDark ? "dark" : "light", fb = isDark ? "#9aa3ae" : "#6d767e", key = axis || "family";
    if (!file || key === "family") return familyHex(file, isDark, fb);
    const idx = getDossierIdx(dossier);
    if (key === "role") { const ri = idx.roleById.get(file.role); return ri ? familyHex(ri, isDark, fb) : ROLE_COLORS[mode][file.role] || fb; }
    if (key === "coupling") {
      const r = COUPLING_RAMPS[mode], t = Number(file.tangleIndex) || 0, deg = (Number(file.inCode) || 0) + (Number(file.outCode) || 0);
      return t >= 16 ? r[4] : t >= 9 ? r[3] : t >= 3 || deg >= 8 ? r[2] : deg > 0 ? r[1] : r[0];
    }
    if (key === "recency") {
      const r = RECENCY_RAMPS[mode], ts = file.modTs;
      if (!Number.isFinite(ts) || ts <= 0 || idx.maxTs <= idx.minTs) return Number.isFinite(ts) && ts > 0 ? r[3] : r[0];
      return r[Math.min(r.length - 1, Math.floor(clamp((ts - idx.minTs) / (idx.maxTs - idx.minTs), 0, 1) * (r.length - 0.001)))];
    }
    return familyHex(file, isDark, fb);
  }

  function normPal(pal) {
    const p = pal && typeof pal === "object" ? pal : {}, d = !!p.isDark;
    return {
      isDark: d, bg: p.bg || (d ? "#11161c" : "#f7f8fa"), surface: p.surface || (d ? "#161c24" : "#ffffff"),
      surfaceRaised: p.surfaceRaised || (d ? "#1d2530" : "#ffffff"), paper: d ? "#1f2632" : "#fcfaf4",
      paperBorder: d ? "#394659" : "#d0c8b6", paperFold: d ? "#2d3849" : "#e7e0d0", trayBg: p.bandA || (d ? "#131922" : "#f1f4f8"),
      border: p.border || (d ? "#2d3846" : "#d8dee6"), borderStrong: p.borderStrong || (d ? "#425164" : "#b8c2ce"),
      borderSubtle: p.borderSubtle || (d ? "#232d39" : "#e7ecf2"), text: p.text || (d ? "#e6edf5" : "#1c2430"),
      textMeta: p.textMeta || (d ? "#9fb0c4" : "#516072"), textMuted: p.textMuted || (d ? "#7c8ea3" : "#6f7d8f"),
      accent: p.accent || (d ? "#5caef3" : "#0277bd"), codeBg: p.codeBg || (d ? "#1a212c" : "#f5f7fa"),
      fontSans: p.fontSans || "'Source Sans 3 Variable', 'Source Sans 3', -apple-system, BlinkMacSystemFont, sans-serif",
      fontSerif: p.fontSerif || "'PT Serif', Georgia, serif",
      fontMono: p.fontMono || "ui-monospace, SFMono-Regular, Menlo, Monaco, monospace",
    };
  }

  function drawTxt(VC, ctx, text, x, y, maxW, font, fill, align, base) {
    if (!Number.isFinite(maxW) || maxW <= 4 || text == null || text === "") return;
    ctx.save(); ctx.font = font; ctx.fillStyle = fill; ctx.textAlign = align || "left"; ctx.textBaseline = base || "top";
    const s = VC.truncateLabel(ctx, String(text), maxW);
    if (s) ctx.fillText(s, x, y);
    ctx.restore();
  }

  function drawFoldedPage(ctx, x, y, w, h, fold) {
    const f = Math.max(0, Math.min(fold, w * 0.32, h * 0.25));
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w - f, y); ctx.lineTo(x + w, y + f); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.closePath();
  }

  function drawEmptyNotice(ctx, w, h, pal, msg) {
    ctx.save(); ctx.fillStyle = pal.textMuted; ctx.font = `600 12px ${pal.fontSans}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(msg, w * 0.5, h * 0.5); ctx.restore();
  }

  function renderVizDocBody(ctx, file, kind, box, data, pal, VD, col, lodMode, viewZoom, docMeta) {
    const { x, y, w, h } = box;
    if (w < 24 || h < 18 || !VD || typeof VD.buildDisplayList !== "function" || typeof VD.renderFitStrip !== "function" || typeof ctx.drawImage !== "function") return false;
    try {
      if (!_thumbSurface) {
        if (typeof OffscreenCanvas === "function") _thumbSurface = new OffscreenCanvas(Math.max(60, Math.ceil(w)), Math.max(120, Math.ceil(h)));
        else if (typeof document !== "undefined" && typeof document.createElement === "function") _thumbSurface = document.createElement("canvas");
      }
      if (!_thumbSurface) return false;
      const cc = data && data.contentCache;
      const raw = cc ? (typeof cc.get === "function" ? cc.get(file.path) : cc[file.path]) : null;
      let text = typeof raw === "string" && raw.length > 0 ? raw : "";
      if (!text) {
        if (kind === "doc") {
          const lines = [(docMeta && docMeta.title) || file.lead || file.name ? `# ${(docMeta && docMeta.title) || file.lead || file.name}` : ""];
          for (const hd of ((docMeta && docMeta.headings) || []).slice(0, 10)) if (hd && hd.text) lines.push(`${"#".repeat(clamp(Number(hd.level) || 2, 1, 3))} ${hd.text}`);
          if (file.lead) lines.push("", file.lead);
          text = lines.filter(Boolean).join("\n") || file.name || "";
        } else {
          const lines = file.lead ? [`// ${file.lead}`] : [];
          for (const sm of (Array.isArray(file.symbols) ? file.symbols : []).slice(0, 16)) if (sm && sm.n) lines.push(`${sm.k || "fn"} ${sm.n}() {}`);
          text = lines.join("\n") || file.name || "";
        }
      }
      const stamp = `${raw ? "r" : "s"}:${text.length}`;
      let entry = _dlCache.get(file);
      if (!entry || entry.stamp !== stamp) {
        const ext = String(file.name || "").split(".").pop() || "";
        entry = { stamp, dl: VD.buildDisplayList({ id: file.path || file.name || String(file.i || 0), name: file.name || "", path: file.path || "", ft: ext, kind: kind === "doc" ? "doc" : kind === "schema" ? "data" : "code", loc: Math.max(1, Number(file.loc) || 1), lead: file.lead || "" }, text) };
        _dlCache.set(file, entry);
      }
      const baseDpr = typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio) ? clamp(window.devicePixelRatio, 1, 2) : 1;
      const effDpr = clamp(baseDpr * Math.max(1, viewZoom), 1, 3);
      const stripW = Math.max(64, Math.min(220, Math.round(w * 1.15)));
      const stripH = Math.max(120, Math.min(340, Math.round((stripW * h) / Math.max(24, w)) + 42));
      const lod = typeof VD.createLodPolicy === "function" ? VD.createLodPolicy(lodMode || "retina", effDpr) : null;
      const geom = VD.renderFitStrip(_thumbSurface, entry.dl, pal, lod, {
        width: stripW, height: stripH, dpr: effDpr, budget: (data && data.vizDocBudget) || null,
        accentColor: col, isMinimap: true, symCount: file.symbolCount || (file.symbols ? file.symbols.length : 0), couplingDeg: (file.inCode || 0) + (file.outCode || 0),
      });
      if (!geom || !_thumbSurface.width || !_thumbSurface.height) return false;
      const sxCss = kind === "doc" ? 9 : 19, syCss = fin(geom.contentTop, kind === "doc" ? 22 : 24);
      const sx = Math.round(sxCss * effDpr), sy = Math.round(syCss * effDpr);
      const sw = Math.min(_thumbSurface.width - sx, Math.round(Math.max(24, stripW - sxCss - 9) * effDpr));
      const sh = Math.min(_thumbSurface.height - sy, Math.round(Math.max(24, fin(geom.contentBottom, stripH - 20) - syCss) * effDpr));
      if (sw <= 2 || sh <= 2) return false;
      ctx.save();
      try {
        ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.globalAlpha = pal.isDark ? 0.92 : 0.96;
        ctx.drawImage(_thumbSurface, sx, sy, sw, sh, x, y, w, h);
      } finally { ctx.restore(); }
      return true;
    } catch (_err) { return false; }
  }

  function drawReviewBadge(VC, ctx, x, y, w, annEntry, pal, offsetRight, enlarged) {
    if (!annEntry) return;
    const pCol = postureHex(annEntry.ann.posture, pal.isDark), rx = x + w - offsetRight;
    const r = enlarged ? 6.4 : 5.1, cx = rx - r - 2.5, cy = y + r + 3;
    ctx.save();
    ctx.fillStyle = pCol;
    ctx.beginPath(); ctx.moveTo(rx - 5, y + 1); ctx.lineTo(rx - 1, y + 1); ctx.lineTo(rx - 1, y + 5); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = pal.surface; ctx.lineWidth = enlarged ? 1.5 : 1; ctx.stroke();
    ctx.fillStyle = VC.pickReadableInk(pCol, "#11161c", "#ffffff");
    ctx.font = `700 ${enlarged ? 7.5 : 6.5}px ${pal.fontSans}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(annEntry.num), cx, cy + 0.3);
    ctx.restore();
  }

  // ── Plate 3 (Band 4): Whole-Repo Object-Mnemonic Contact Sheet & Symbol-DNA Wall ──

  const mnemonicKind = (f) => (f.role === "doc" || f.category === "doc" ? "doc" : (f.role === "config-ci" || f.category === "data" || (Array.isArray(f.schemaKeys) && f.schemaKeys.length > 0 && f.category !== "code")) ? "schema" : "code");
  const prominence = (f, p2a) => Math.log2((Number(f.loc) || 0) + 2) * 4.2 + Math.log2((Number(f.symbolCount) || (Array.isArray(f.symbols) ? f.symbols.length : 0)) + 1) * 3.8 + (Number(f.inCode) || 0) * 4.5 + (Number(f.outCode) || 0) * 2.2 + (f.role === "doc" || f.category === "doc" ? 12 : 0) + (Array.isArray(f.schemaKeys) && f.schemaKeys.length ? 7 : 0) + (p2a.has(f.path) ? 26 : 0) + (f.isMonolith ? 10 : 0);

  function makeMnemonicWallPlate(VC, VD) {
    const unwrap = (raw) => (raw && raw.dossier ? raw : { dossier: raw && typeof raw === "object" ? raw : {}, contentCache: null, vizDocBudget: null });
    const toScreenRect = (r, L) => ({ x: (r.x - L.w * 0.5) * L.viewZoom + L.w * 0.5 + L.panX, y: (r.y - L.h * 0.5) * L.viewZoom + L.h * 0.5 + L.panY, w: r.w * L.viewZoom, h: r.h * L.viewZoom });
    const toWorldPt = (sx, sy, L) => ({ x: (sx - L.w * 0.5 - L.panX) / (L.viewZoom || 1) + L.w * 0.5, y: (sy - L.h * 0.5 - L.panY) / (L.viewZoom || 1) + L.h * 0.5 });

    function applyCamera(ctx, L) {
      ctx.beginPath(); ctx.rect(0, 0, L.w, L.h); ctx.clip();
      if (L.viewZoom !== 1 || L.panX !== 0 || L.panY !== 0) {
        ctx.translate(L.w * 0.5 + L.panX, L.h * 0.5 + L.panY); ctx.scale(L.viewZoom, L.viewZoom); ctx.translate(-L.w * 0.5, -L.h * 0.5);
      }
    }

    function drawDnaRailAndOutline(ctx, f, x, y, w, h, pal, col, useLive, L) {
      const railW = useLive ? 5 : 3.5, syms = Array.isArray(f.symbols) ? f.symbols : [];
      ctx.save();
      ctx.fillStyle = pal.isDark ? "rgba(148,163,184,0.10)" : "rgba(15,23,42,0.055)";
      ctx.fillRect(x, y, railW, h);
      if (syms.length > 0 && h > 4) {
        const last = syms[syms.length - 1], maxL = Math.max(Number(f.physicalLoc || f.loc) || 1, last && typeof last.e === "number" ? last.e : (Number(last && last.l) || 1), 1);
        for (let i = 0, step = Math.max(1, Math.floor(syms.length / 32)); i < syms.length; i += step) {
          const s = syms[i]; if (!s) continue;
          const l0 = Math.max(1, Number(s.l) || 1), l1 = typeof s.e === "number" ? Math.max(l0, s.e) : l0 + 2;
          const sy = y + ((l0 - 1) / maxL) * h;
          ctx.fillStyle = symKindColor(s.k, pal.isDark);
          ctx.fillRect(x + 0.5, sy, Math.max(1.5, railW - 1), clamp(((l1 - l0 + 1) / maxL) * h, 1.8, Math.max(2, h - (sy - y))));
        }
      } else if (h > 4) {
        ctx.fillStyle = VC.hexWithAlpha(col, pal.isDark ? 0.45 : 0.35);
        ctx.fillRect(x + 1, y + 2, Math.max(1, railW - 2), Math.max(2, h - 4));
      }
      ctx.restore();

      const bx = x + railW + 2.5, bw = Math.max(8, w - railW - 2.5);
      if (useLive && renderVizDocBody(ctx, f, "code", { x: bx, y, w: bw, h }, L.data, pal, VD, col, L.lodMode, L.viewZoom, null)) return;
      if (syms.length > 0 && h >= 10) {
        const top = syms.slice().sort((a, b) =>
          ((RE_TYPE.test(a.k || "") ? 0 : RE_FN.test(a.k || "") ? 1 : 2) + (String(a.n || "").startsWith("_") ? 4 : 0)) -
          ((RE_TYPE.test(b.k || "") ? 0 : RE_FN.test(b.k || "") ? 1 : 2) + (String(b.n || "").startsWith("_") ? 4 : 0)) || (Number(a.l) || 0) - (Number(b.l) || 0)
        ).slice(0, 4);
        const rowH = Math.min(11, Math.max(7.5, h / Math.max(1, top.length)));
        for (let i = 0; i < top.length; i++) {
          const ry = y + i * rowH; if (ry + 5.5 > y + h) break;
          ctx.fillStyle = symKindColor(top[i] && top[i].k, pal.isDark);
          ctx.fillRect(bx, ry + 2, 2, Math.max(3, rowH - 4));
          drawTxt(VC, ctx, (top[i] && top[i].n) || "", bx + 4, ry + rowH * 0.5, bw - 5, `500 7px ${pal.fontMono}`, pal.textMeta, "left", "middle");
        }
        return;
      }
      for (let r = 0, ly = y + 1; r < 6 && ly + 2 < y + h; r++, ly += 3.6) {
        const ind = ((r + (f.i || 0)) % 3) * 3;
        ctx.fillStyle = r === 0 ? VC.hexWithAlpha(col, 0.45) : pal.isDark ? "rgba(148,163,184,0.20)" : "rgba(15,23,42,0.13)";
        ctx.fillRect(bx + ind, ly, Math.max(5, (bw - ind) * (0.4 + (((f.i || 1) * 13 + r * 23) % 52) / 100)), r === 0 ? 1.8 : 1.2);
      }
    }

    function drawSpecimenCard(ctx, card, L, pal) {
      const f = card.file, { x, y, w, h, kind } = card;
      const col = resolveAxisColor(f, L.colorAxis, pal.isDark, L.data.dossier);
      const annEntry = L.showReviewLens ? L.annMap.pathToAnn.get(f.path) || null : null;

      if (kind === "doc") {
        const fold = Math.min(9, w * 0.2, h * 0.22), footH = h >= 44 ? 13 : 10, docMeta = L.docByPath.get(f.path) || null;
        ctx.save();
        drawFoldedPage(ctx, x, y, w, h, fold); ctx.fillStyle = pal.paper; ctx.fill(); ctx.strokeStyle = pal.paperBorder; ctx.lineWidth = 0.9; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x + w - fold, y); ctx.lineTo(x + w - fold, y + fold); ctx.lineTo(x + w, y + fold); ctx.closePath();
        ctx.fillStyle = pal.paperFold; ctx.fill(); ctx.strokeStyle = pal.paperBorder; ctx.lineWidth = 0.65; ctx.stroke();
        ctx.fillStyle = col; ctx.fillRect(x + 1, y + 1, Math.min(20, Math.max(8, w - fold - 4)), 2.2);
        ctx.restore();
        const box = { x: x + 4, y: y + 5, w: Math.max(8, w - 8), h: Math.max(8, h - footH - 7) };
        if (!renderVizDocBody(ctx, f, "doc", box, L.data, pal, VD, col, L.lodMode, L.viewZoom, docMeta) && box.h >= 12) {
          drawTxt(VC, ctx, (docMeta && docMeta.title) || f.lead || f.name, box.x + 2, box.y + 1, Math.max(8, box.w - fold), `700 7.5px ${pal.fontSerif}`, pal.text);
          ctx.fillStyle = pal.isDark ? "rgba(226,232,240,0.20)" : "rgba(28,36,48,0.14)";
          for (let r = 0, ly = box.y + 11; r < 6 && ly + 2 < box.y + box.h; r++, ly += r % 3 === 0 ? 4.2 : 3) {
            ctx.fillRect(box.x + 1, ly, Math.min(box.w - 2, box.w * (0.48 + (((f.i || 1) * 17 + r * 29) % 45) / 100)), r % 3 === 0 ? 1.8 : 1.15);
          }
        }
        ctx.fillStyle = pal.isDark ? "rgba(15,21,30,0.75)" : "rgba(244,240,231,0.92)"; ctx.fillRect(x + 1, y + h - footH, w - 2, footH - 1);
        const showLoc = w >= 86;
        drawTxt(VC, ctx, f.name, x + 4, y + h - footH * 0.5, w - (showLoc ? 30 : 8), `600 8px ${pal.fontSans}`, pal.text, "left", "middle");
        if (showLoc) drawTxt(VC, ctx, fmtLoc(f.loc), x + w - 4, y + h - footH * 0.5, 24, `500 7.5px ${pal.fontMono}`, pal.textMuted, "right", "middle");
        if (annEntry) drawReviewBadge(VC, ctx, x, y, w, annEntry, pal, fold + 1, false);
        return;
      }

      if (kind === "schema") {
        const hdrH = Math.min(18, Math.max(13, h * 0.25)), isToml = String(f.name || "").endsWith(".toml"), showLoc = w >= 88;
        VC.drawCrispRect(ctx, x, y, w, h, { fillStyle: pal.surfaceRaised, strokeStyle: pal.border, lineWidth: 1 });
        VC.drawCrispRect(ctx, x + 1, y + 1, Math.max(0, w - 2), hdrH, { fillStyle: VC.hexWithAlpha(col, pal.isDark ? 0.18 : 0.09), lineWidth: 0 });
        VC.drawCrispRect(ctx, x, y, w, 2, { fillStyle: col, lineWidth: 0 });
        ctx.save(); ctx.strokeStyle = VC.hexWithAlpha(col, 0.55); ctx.lineWidth = 0.85;
        if (typeof ctx.setLineDash === "function") ctx.setLineDash([3, 2]);
        ctx.beginPath(); ctx.moveTo(x + 2, y + hdrH + 1); ctx.lineTo(x + w - 2, y + hdrH + 1); ctx.stroke(); ctx.restore();
        drawTxt(VC, ctx, f.name, x + 5, y + hdrH * 0.5 + 1, w - (showLoc ? 32 : 12), `700 8.5px ${pal.fontSans}`, pal.text, "left", "middle");
        if (showLoc) drawTxt(VC, ctx, fmtLoc(f.loc), x + w - (annEntry ? 18 : 5), y + hdrH * 0.5 + 1, 26, `500 7.5px ${pal.fontMono}`, pal.textMuted, "right", "middle");
        const keys = Array.isArray(f.schemaKeys) ? f.schemaKeys : [], by0 = y + hdrH + 4, bh = h - hdrH - 7, rowH = bh >= 48 ? 10 : 8.5, maxR = Math.max(1, Math.floor(bh / rowH));
        if (keys.length) {
          for (let ki = 0; ki < Math.min(keys.length, maxR); ki++) {
            const ry = by0 + ki * rowH, rk = String(keys[ki]);
            if (ki % 2 === 1) { ctx.fillStyle = VC.hexWithAlpha(col, pal.isDark ? 0.08 : 0.045); ctx.fillRect(x + 3, ry, w - 6, rowH - 1); }
            ctx.fillStyle = col; ctx.fillRect(x + 4, ry + rowH * 0.5 - 1, 2.2, 2.2);
            drawTxt(VC, ctx, isToml && !rk.startsWith("[") ? `[${rk}]` : rk, x + 9, ry + rowH * 0.5, w - 13, `500 7.5px ${pal.fontMono}`, pal.textMeta, "left", "middle");
          }
        } else {
          for (let r = 0; r < Math.min(5, maxR); r++) {
            ctx.fillStyle = VC.hexWithAlpha(col, r % 2 === 0 ? 0.25 : 0.14);
            ctx.fillRect(x + 5, by0 + r * rowH + 2, (w - 10) * (0.45 + ((r * 19 + (f.i || 0)) % 45) / 100), 2);
          }
        }
        if (annEntry) drawReviewBadge(VC, ctx, x, y, w, annEntry, pal, 1, false);
        return;
      }

      const hdrH = Math.min(16, Math.max(12, h * 0.24)), showLoc = w >= 72;
      VC.drawCrispRect(ctx, x, y, w, h, { fillStyle: pal.surfaceRaised, strokeStyle: pal.border, lineWidth: 1 });
      VC.drawCrispRect(ctx, x, y, 2.5, h, { fillStyle: col, lineWidth: 0 });
      drawTxt(VC, ctx, f.name, x + 6, y + hdrH * 0.5 + 0.5, w - (showLoc ? 34 : 14), `600 8.5px ${pal.fontSans}`, pal.text, "left", "middle");
      if (showLoc) drawTxt(VC, ctx, fmtLoc(f.loc), x + w - (annEntry ? 18 : 4), y + hdrH * 0.5 + 0.5, 26, `500 7.5px ${pal.fontMono}`, pal.textMuted, "right", "middle");
      ctx.fillStyle = pal.borderSubtle; ctx.fillRect(x + 3, y + hdrH, Math.max(0, w - 4), 0.75);
      drawDnaRailAndOutline(ctx, f, x + 4.5, y + hdrH + 3, Math.max(10, w - 7), Math.max(6, h - hdrH - 6), pal, col, (w >= 96 && h >= 76) || L.viewZoom >= 1.3, L);
      if (annEntry) drawReviewBadge(VC, ctx, x, y, w, annEntry, pal, 1, false);
    }

    return {
      id: "mnemonic_wall", title: "Whole-Repo Object-Mnemonic Contact Sheet & Symbol-DNA Wall",
      category: "anatomy", maturity: "core", badge: "Band 4", surface: "dossier", order: 3,
      layoutKey(raw, st, dims) {
        const data = unwrap(raw), s = st || {}, cc = data.contentCache;
        const ccLen = cc ? (typeof cc.size === "number" ? cc.size : Object.keys(cc).length) : 0;
        return `mnem|${objId(data.dossier)}|${s.colorAxis || s.lens || "family"}|${s.lodMode || "retina"}|${clamp(fin(s.viewZoom, 1), 1, 3.5).toFixed(2)}|${Math.round(fin(s.panX, 0))},${Math.round(fin(s.panY, 0))}|${s.includeHarness ? 1 : 0}${s.includeFixtures ? 1 : 0}|${s.packageFilter || ""}|${s.showReviewLens === false ? 0 : 1}|${s.hoveredAnnotationId || ""}|${ccLen}|${dims.w}x${dims.h}`;
      },
      computeLayout(raw, st, dims) {
        const data = unwrap(raw), dossier = data.dossier || {}, s = st || {}, idx = getDossierIdx(dossier);
        const colorAxis = s.colorAxis || s.lens || "family", lodMode = s.lodMode === "ultra" || s.lodMode === "sketch" ? s.lodMode : "retina";
        const viewZoom = clamp(fin(s.viewZoom, 1), 1, 3.5), panX = fin(s.panX, 0), panY = fin(s.panY, 0);
        const showReviewLens = s.showReviewLens !== false, hoveredAnnotationId = s.hoveredAnnotationId || null;

        const visible = [], byBay = new Map();
        for (const f of Array.isArray(dossier.files) ? dossier.files : []) {
          if (!f || (!s.includeHarness && f.role === "generated-harness") || (!s.includeFixtures && f.role === "fixture")) continue;
          if (s.packageFilter && f.packageId !== s.packageFilter && f.group !== s.packageFilter) continue;
          visible.push(f);
          const gid = f.packageId || f.group || "root";
          let arr = byBay.get(gid); if (!arr) byBay.set(gid, (arr = [])); arr.push(f);
        }

        const rawBays = Array.from(byBay.entries()).map(([gid, bayFiles]) => {
          const pkg = idx.pkgById.get(gid), bayLoc = bayFiles.reduce((a, f) => a + (Number(f.loc) || 0), 0);
          const weight = Math.pow(bayFiles.length, 0.36) * 0.55 + Math.pow(bayLoc + 100, 0.28) * 0.45;
          const roleCounts = new Map(), famLoc = new Map();
          for (const f of bayFiles) {
            roleCounts.set(f.role || "authored-source", (roleCounts.get(f.role || "authored-source") || 0) + 1);
            const fk = `${f.colorLight || ""}|${f.colorDark || ""}`;
            famLoc.set(fk, (famLoc.get(fk) || 0) + Math.max(1, Number(f.loc) || 1));
          }
          let domKey = "|", domVal = -1;
          for (const [k, v] of famLoc.entries()) if (v > domVal) { domVal = v; domKey = k; }
          const [accentLight, accentDark] = domKey.split("|");
          return { id: gid, label: (pkg && (pkg.name || pkg.id)) || gid, files: bayFiles, loc: bayLoc, weight, roleCounts, accentLight: accentLight || "#0277bd", accentDark: accentDark || "#5caef3" };
        }).sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id));

        const padX = 10, topY = 22, botPad = 8, bayGap = 8, rowGap = 8;
        const bays = [], cards = [], microTiles = [], itemByIdx = new Map();
        if (rawBays.length) {
          const rowGroups = rawBays.length > 6 ? [rawBays.slice(0, Math.ceil(rawBays.length / 2)), rawBays.slice(Math.ceil(rawBays.length / 2))] : [rawBays];
          const totalH = Math.max(80, dims.h - topY - botPad - (rowGroups.length - 1) * rowGap);
          const rw = rowGroups.map((rg) => rg.reduce((a, b) => a + b.weight, 0) || 1), r0H = Math.round(totalH * clamp(rw[0] / (rw.reduce((a, b) => a + b, 0) || 1), 0.44, 0.56));
          const rowHeights = rowGroups.length === 1 ? [totalH] : [r0H, totalH - r0H];

          for (let rIdx = 0, curY = topY; rIdx < rowGroups.length; rIdx++) {
            const rg = rowGroups[rIdx], bh = Math.max(60, rowHeights[rIdx]);
            const availW = Math.max(60, dims.w - padX * 2 - bayGap * Math.max(0, rg.length - 1));
            const wSum = rg.reduce((a, b) => a + b.weight, 0) || 1, minBayW = Math.min(138, availW / rg.length);
            const rawW = rg.map((b) => Math.max(minBayW, (b.weight / wSum) * availW)), normW = rawW.reduce((a, b) => a + b, 0) || 1;
            for (let bi = 0, curX = padX; bi < rg.length; bi++) {
              const rb = rg[bi], bw = (rawW[bi] / normW) * availW, headH = 34, innerH = Math.max(24, bh - headH), gp = 6, gap = 5;
              const gridW = Math.max(20, bw - gp * 2), estStripH = clamp(Math.round(innerH * 0.25), 28, 52);
              let cols = clamp(Math.floor((gridW + gap) / 76), 1, 6), rows = clamp(Math.floor((Math.max(28, innerH - estStripH - 10) + gap) / 68), 1, 5);
              if (rb.files.length < cols * rows) { cols = Math.max(1, Math.min(cols, rb.files.length)); rows = Math.max(1, Math.min(rows, Math.ceil(rb.files.length / cols))); }
              const maxCards = Math.min(rb.files.length, cols * rows), microH = rb.files.length > maxCards ? estStripH : 16;
              const cw = Math.min(185, (gridW - (cols - 1) * gap) / cols), ch = Math.min(156, (Math.max(28, innerH - microH - 10) - (rows - 1) * gap) / rows);

              const ranked = rb.files.slice().sort((a, b) => prominence(b, idx.pathToAnn) - prominence(a, idx.pathToAnn) || String(a.path).localeCompare(String(b.path)));
              const picked = [], pickedSet = new Set();
              if (maxCards >= 4) {
                for (const k of ["code", "doc", "schema"]) {
                  const hit = ranked.find((f) => !pickedSet.has(f.i) && mnemonicKind(f) === k);
                  if (hit && picked.length < maxCards) { picked.push(hit); pickedSet.add(hit.i); }
                }
              }
              for (const f of ranked) { if (picked.length >= maxCards) break; if (!pickedSet.has(f.i)) { picked.push(f); pickedSet.add(f.i); } }
              const kOrd = { code: 0, doc: 1, schema: 2 };
              picked.sort((a, b) => (kOrd[mnemonicKind(a)] || 0) - (kOrd[mnemonicKind(b)] || 0) || prominence(b, idx.pathToAnn) - prominence(a, idx.pathToAnn));

              for (let pi = 0; pi < picked.length; pi++) {
                const f = picked[pi], card = { file: f, bayId: rb.id, kind: mnemonicKind(f), isCard: true, x: curX + gp + (pi % cols) * (cw + gap), y: curY + headH + 5 + Math.floor(pi / cols) * (ch + gap), w: cw, h: ch };
                cards.push(card); itemByIdx.set(f.i, card);
              }
              const rest = ranked.filter((f) => !pickedSet.has(f.i)), trayY = curY + bh - microH;
              if (rest.length) {
                const barX = curX + gp, barW = Math.max(12, bw - gp * 2), barY = trayY + 12, barH = Math.max(8, microH - 15);
                const subRows = rest.length > barW * 0.55 ? 3 : rest.length > barW * 0.25 ? 2 : 1, perRow = Math.ceil(rest.length / subRows), subH = (barH - (subRows - 1) * 1.5) / subRows;
                for (let sr = 0; sr < subRows; sr++) {
                  const slice = rest.slice(sr * perRow, (sr + 1) * perRow); if (!slice.length) continue;
                  const ws = slice.map((f) => Math.max(1.1, Math.log10((Number(f.loc) || 0) + 10))), swSum = ws.reduce((a, b) => a + b, 0) || 1;
                  const ry = barY + sr * (subH + 1.5);
                  for (let ri = 0, mx = barX; ri < slice.length; ri++) {
                    const f = slice[ri], tw = (ws[ri] / swSum) * barW;
                    const fh = subRows === 1 ? clamp((Math.log10((Number(f.loc) || 0) + 10) / 4.2) * subH, Math.min(5, subH), subH) : subH;
                    const tile = { file: f, bayId: rb.id, kind: mnemonicKind(f), isCard: false, x: mx, y: ry + (subH - fh), w: Math.max(1.5, tw), h: fh, hitY: ry, hitH: subH };
                    microTiles.push(tile); itemByIdx.set(f.i, tile); mx += tw;
                  }
                }
              }
              bays.push({ id: rb.id, label: rb.label, fileCount: rb.files.length, loc: rb.loc, restCount: rest.length, roleCounts: rb.roleCounts, accentLight: rb.accentLight, accentDark: rb.accentDark, x: curX, y: curY, w: bw, h: bh, headH, trayY, microH });
              curX += bw + bayGap;
            }
            curY += bh + rowGap;
          }
        }
        return { w: dims.w, h: dims.h, data, colorAxis, lodMode, viewZoom, panX, panY, showReviewLens, hoveredAnnotationId, annMap: idx, docByPath: idx.docByPath, totalVisible: visible.length, totalLoc: visible.reduce((a, f) => a + (Number(f.loc) || 0), 0), bays, cards, microTiles, itemByIdx };
      },
      paintBase(ctx, L, rawPal) {
        const pal = normPal(rawPal), mode = pal.isDark ? "dark" : "light";
        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, lineWidth: 0 });
        if (!L.bays.length) return drawEmptyNotice(ctx, L.w, L.h, pal, "No repository files match the active filters.");
        ctx.save(); applyCamera(ctx, L);
        drawTxt(VC, ctx, `SUBSYSTEM BAYS (${L.bays.length}) · ${L.totalVisible.toLocaleString()} FILES · ${fmtLoc(L.totalLoc)} LOC · SPECIMENS + 100% MICRO-TILE STRIP`, 10, 6, L.w - 86, `700 9px ${pal.fontSans}`, pal.textMuted);
        if (L.viewZoom > 1.01) drawTxt(VC, ctx, `${L.viewZoom.toFixed(1)}×`, L.w - 10, 6, 56, `700 9px ${pal.fontMono}`, pal.accent, "right", "top");
        const roleOrder = ["authored-source", "test", "doc", "config-ci", "fixture", "generated-harness"];
        for (const b of L.bays) {
          const acc = pal.isDark ? b.accentDark : b.accentLight, meta = `${b.fileCount} files · ${fmtLoc(b.loc)} LOC`;
          VC.drawCrispRect(ctx, b.x, b.y, b.w, b.h, { fillStyle: pal.surface, strokeStyle: pal.border, lineWidth: 1 });
          VC.drawCrispRect(ctx, b.x + 1, b.y + 1, Math.max(0, b.w - 2), b.headH - 1, { fillStyle: VC.hexWithAlpha(acc, pal.isDark ? 0.14 : 0.065), lineWidth: 0 });
          VC.drawCrispRect(ctx, b.x, b.y, b.w, 2.5, { fillStyle: acc, lineWidth: 0 });
          if (b.w >= 210) {
            drawTxt(VC, ctx, String(b.label).toUpperCase(), b.x + 7, b.y + 7, b.w - 116, `700 10px ${pal.fontSans}`, pal.text);
            drawTxt(VC, ctx, meta, b.x + b.w - 7, b.y + 8, 102, `600 8.5px ${pal.fontSans}`, pal.textMeta, "right", "top");
          } else {
            drawTxt(VC, ctx, String(b.label).toUpperCase(), b.x + 7, b.y + 5.5, b.w - 14, `700 9.5px ${pal.fontSans}`, pal.text);
            drawTxt(VC, ctx, meta, b.x + 7, b.y + 17.5, b.w - 14, `500 8px ${pal.fontSans}`, pal.textMuted);
          }
          for (let sx = b.x + 6, i = 0; i < roleOrder.length; i++) {
            const cnt = b.roleCounts.get(roleOrder[i]) || 0; if (!cnt) continue;
            const sw = (cnt / Math.max(1, b.fileCount)) * Math.max(4, b.w - 12);
            ctx.fillStyle = ROLE_COLORS[mode][roleOrder[i]] || pal.textMuted;
            ctx.fillRect(sx, b.y + b.headH - 3.5, Math.max(1.5, sw), 3); sx += sw;
          }
          VC.drawCrispRect(ctx, b.x + 1, b.trayY, Math.max(0, b.w - 2), Math.max(0, b.microH - 1), { fillStyle: pal.trayBg, lineWidth: 0 });
          ctx.fillStyle = pal.borderSubtle; ctx.fillRect(b.x + 1, b.trayY, Math.max(0, b.w - 2), 0.75);
          drawTxt(VC, ctx, b.restCount > 0 ? `+${b.restCount} MORE (100% ACCOUNTED)` : `ALL ${b.fileCount} FILES SHOWN AS SPECIMENS`, b.x + 6, b.trayY + 2.5, b.w - 12, `700 7px ${pal.fontMono}`, pal.textMuted);
        }
        for (const card of L.cards) drawSpecimenCard(ctx, card, L, pal);
        for (const t of L.microTiles) {
          ctx.fillStyle = resolveAxisColor(t.file, L.colorAxis, pal.isDark, L.data.dossier);
          ctx.globalAlpha = pal.isDark ? 0.78 : 0.74;
          ctx.fillRect(t.x, t.y, Math.max(1, t.w - (t.w > 2.6 ? 0.5 : 0)), t.h);
          ctx.globalAlpha = 1;
          if (L.showReviewLens && L.annMap.pathToAnn.has(t.file.path)) {
            ctx.fillStyle = postureHex(L.annMap.pathToAnn.get(t.file.path).ann.posture, pal.isDark);
            ctx.fillRect(t.x, t.hitY, Math.max(2, Math.min(4, t.w)), 2.5);
          }
        }
        ctx.restore();
      },
      paintOverlay(ctx, L, hover, rawPal) {
        if (!L.bays.length) return;
        const pal = normPal(rawPal), activeAnnId = (hover && hover.hoveredAnnotationId) || L.hoveredAnnotationId || null;
        const hovItem = hover && hover.file ? L.itemByIdx.get(hover.file.i) || null : null;
        if (!hovItem && !activeAnnId) return;
        ctx.save(); applyCamera(ctx, L);
        if (activeAnnId && L.annMap.annById.has(activeAnnId)) {
          const ae = L.annMap.annById.get(activeAnnId), pCol = postureHex(ae.ann.posture, pal.isDark);
          VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, alpha: 0.28, lineWidth: 0 });
          for (const item of L.itemByIdx.values()) {
            const ids = L.annMap.pathToAnnIds.get(item.file.path);
            if (!ids || !ids.has(activeAnnId)) continue;
            const ry = item.isCard ? item.y : item.hitY, rh = item.isCard ? item.h : item.hitH;
            VC.drawCrispRect(ctx, item.x - 1, ry - 1, item.w + 2, rh + 2, { fillStyle: VC.hexWithAlpha(pCol, pal.isDark ? 0.22 : 0.14), strokeStyle: pCol, lineWidth: 2 });
            if (item.isCard) drawReviewBadge(VC, ctx, item.x, item.y, item.w, ae, pal, item.kind === "doc" ? 10 : 1, true);
          }
        }
        let inCnt = 0, outCnt = 0;
        if (hovItem) {
          const hCol = VC.hoverColor(resolveAxisColor(hovItem.file, L.colorAxis, pal.isDark, L.data.dossier), pal.isDark);
          const hy = hovItem.isCard ? hovItem.y : hovItem.hitY, hh = hovItem.isCard ? hovItem.h : hovItem.hitH;
          if (hovItem.isCard && hovItem.kind === "doc") {
            ctx.save(); drawFoldedPage(ctx, hovItem.x, hovItem.y, hovItem.w, hovItem.h, Math.min(9, hovItem.w * 0.2, hovItem.h * 0.22));
            ctx.fillStyle = VC.hexWithAlpha(hCol, pal.isDark ? 0.20 : 0.12); ctx.fill(); ctx.strokeStyle = hCol; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
          } else {
            VC.drawCrispRect(ctx, hovItem.x, hy, hovItem.w, hh, { fillStyle: VC.hexWithAlpha(hCol, pal.isDark ? 0.24 : 0.14), strokeStyle: hCol, lineWidth: 2 });
          }
          const cx = hovItem.x + hovItem.w * 0.5, cy = hy + hh * 0.5;
          const inCol = pal.isDark ? "#4fd18e" : "#157a4c", outCol = pal.isDark ? "#f3a74d" : "#cc5121", pierceCol = pal.isDark ? "#f27468" : "#c93b2b";
          const edges = (L.data.dossier && L.data.dossier.edges) || {}, rels = [];
          for (const e of (Array.isArray(edges.code) ? edges.code : []).concat(hovItem.kind === "doc" && Array.isArray(edges.doc) ? edges.doc : [])) {
            if (!e) continue;
            if (e.f === hovItem.file.i) { outCnt++; rels.push({ e, isOut: true, peerIdx: e.t }); }
            else if (e.t === hovItem.file.i) { inCnt++; rels.push({ e, isOut: false, peerIdx: e.f }); }
          }
          for (const rel of rels.slice(0, 48)) {
            const peer = L.itemByIdx.get(rel.peerIdx); if (!peer || peer === hovItem) continue;
            const py = peer.isCard ? peer.y : peer.hitY, ph = peer.isCard ? peer.h : peer.hitH, px = peer.x + peer.w * 0.5, pcy = py + ph * 0.5;
            const isP = !!rel.e.privatePiercing, eCol = isP ? pierceCol : rel.isOut ? outCol : inCol;
            VC.drawCrispRect(ctx, peer.x, py, peer.w, ph, { strokeStyle: VC.hexWithAlpha(eCol, 0.85), lineWidth: 1.4 });
            VC.drawGracefulArc(ctx, rel.isOut ? cx : px, rel.isOut ? cy : pcy, rel.isOut ? px : cx, rel.isOut ? pcy : cy, { curvature: rel.isOut ? 0.2 : -0.2, maxOffset: 62, color: eCol, alpha: 0.82, lineWidth: isP ? 1.9 : 1.45, dash: isP ? [5, 4] : undefined, arrow: { size: 6.5, fill: true } });
          }
        }
        ctx.restore();
        if (hovItem) {
          const readout = `${hovItem.file.name} · ↓${inCnt} callers · ↑${outCnt} deps`;
          ctx.save(); ctx.font = `600 9.5px ${pal.fontSans}`;
          const pw = Math.min(L.w * 0.48, Math.ceil(ctx.measureText(readout).width) + 16);
          VC.drawPill(ctx, L.w - 10 - pw, 3, pw, 16, { radius: 3, fillStyle: pal.surfaceRaised, strokeStyle: pal.borderStrong, label: readout, font: `600 9.5px ${pal.fontSans}`, textColor: pal.text, padX: 6 });
          ctx.restore();
        }
      },
      hitTest(L, x, y) {
        if (!L || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        const pt = toWorldPt(x, y, L);
        for (let i = L.cards.length - 1; i >= 0; i--) { const c = L.cards[i]; if (pt.x >= c.x && pt.x <= c.x + c.w && pt.y >= c.y && pt.y <= c.y + c.h) return { type: "file", file: c.file, rect: toScreenRect(c, L) }; }
        for (let i = L.microTiles.length - 1; i >= 0; i--) { const t = L.microTiles[i]; if (pt.x >= t.x && pt.x <= t.x + t.w && pt.y >= t.hitY && pt.y <= t.hitY + t.hitH) return { type: "file", file: t.file, rect: toScreenRect({ x: t.x, y: t.hitY, w: t.w, h: t.hitH }, L) }; }
        return null;
      },
    };
  }

  // ── Plate 4 (Band 5): Bow-Tie Core-Periphery Gravity Well & Blast-Radius Loom ──

  function makeBowTieLoomPlate(VC) {
    const unwrapD = (raw) => (raw && raw.dossier ? raw.dossier : raw && typeof raw === "object" ? raw : {});
    const normLayers = (st) => Object.assign({ "static-import": true, "cjs-facade": true, "browser-global": true, "build-seam": true, "doc-link": false }, (st && st.layers) || {});

    function runBfs(startIdx, adj, pickNext, nodeByIdx) {
      const dist = new Map(), edges = [], q = [{ idx: startIdx, hop: 0 }], seen = new Set([startIdx]);
      let locSum = 0;
      for (let qi = 0; qi < q.length; qi++) {
        const cur = q[qi];
        for (const e of adj.get(cur.idx) || []) {
          const nxt = pickNext(e);
          if (!nodeByIdx.has(nxt)) continue;
          edges.push({ e, hop: cur.hop + 1 });
          if (!seen.has(nxt)) { seen.add(nxt); dist.set(nxt, cur.hop + 1); locSum += Number(nodeByIdx.get(nxt).file.loc) || 0; q.push({ idx: nxt, hop: cur.hop + 1 }); }
        }
      }
      return { dist, edges, locSum };
    }

    function traceWatershed(idx, outAdj, inAdj, nodeByIdx) {
      const up = runBfs(idx, inAdj, (e) => e.f, nodeByIdx), dn = runBfs(idx, outAdj, (e) => e.t, nodeByIdx);
      return { upstream: up.dist, downstream: dn.dist, upEdges: up.edges, downEdges: dn.edges, upstreamCount: up.dist.size, downstreamCount: dn.dist.size, downstreamLoc: dn.locSum };
    }

    function drawNode(ctx, n, pal, col, isFocus, ringCol, ringW, showHalo, ae) {
      const r = isFocus ? n.r + 3 : n.r;
      if (isFocus) { ctx.beginPath(); ctx.arc(n.x, n.y, r + 5.5, 0, Math.PI * 2); ctx.fillStyle = VC.hexWithAlpha(col, pal.isDark ? 0.28 : 0.20); ctx.fill(); }
      if (showHalo && ae) {
        ctx.save(); ctx.beginPath(); ctx.arc(n.x, n.y, r + 3.4, 0, Math.PI * 2);
        ctx.strokeStyle = postureHex(ae.ann.posture, pal.isDark); ctx.lineWidth = isFocus ? 1.5 : 1.1;
        if (typeof ctx.setLineDash === "function") ctx.setLineDash([2.5, 2]);
        ctx.stroke(); ctx.restore();
      }
      ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2); ctx.fillStyle = isFocus ? VC.hoverColor(col, pal.isDark) : col; ctx.fill();
      if (ringCol || isFocus || n.r >= 4.2) { ctx.strokeStyle = ringCol || (isFocus ? pal.text : pal.surface); ctx.lineWidth = ringW || (isFocus ? 2 : 0.85); ctx.stroke(); }
    }

    function drawLabels(ctx, items, pal, placed, w, h) {
      ctx.save(); ctx.font = `600 9.5px ${pal.fontSans}`; ctx.textBaseline = "middle"; ctx.textAlign = "left";
      for (const it of items) {
        const text = VC.truncateLabel(ctx, it.label, 128); if (!text) continue;
        const tw = Math.ceil(ctx.measureText(text).width) + 8, th = 14;
        const lx = clamp(it.x > w * 0.68 ? it.x - it.r - 5 - tw : it.x + it.r + 5, 6, w - tw - 6), ly = clamp(it.y - th * 0.5, 28, h - th - 6);
        if (placed.some((p) => lx < p.x + p.w + 3 && lx + tw + 3 > p.x && ly < p.y + p.h + 2 && ly + th + 2 > p.y)) continue;
        placed.push({ x: lx, y: ly, w: tw, h: th });
        VC.drawCrispRect(ctx, lx, ly, tw, th, { fillStyle: VC.hexWithAlpha(pal.surfaceRaised, 0.92), strokeStyle: it.stroke || pal.border, lineWidth: it.bold ? 1.2 : 0.8 });
        ctx.fillStyle = it.color || pal.text; ctx.fillText(text, lx + 4, ly + th * 0.5 + 0.3);
      }
      ctx.restore();
    }

    return {
      id: "bowtie_loom", title: "Bow-Tie Core-Periphery Gravity Well & Blast-Radius Loom",
      category: "dependencies", maturity: "core", badge: "Band 5", surface: "dossier", order: 4,
      layoutKey(raw, st, dims) {
        const d = unwrapD(raw), s = st || {}, L = normLayers(s);
        return `bowtie|${objId(d)}|${Object.keys(L).sort().map((k) => `${k}:${L[k] ? 1 : 0}`).join(",")}|${s.packageFilter || ""}|${s.focusedFileIdx ?? ""}|${s.showReviewLens === false ? 0 : 1}|${s.hoveredAnnotationId || ""}|${dims.w}x${dims.h}`;
      },
      computeLayout(raw, st, dims) {
        const d = unwrapD(raw), s = st || {}, L = normLayers(s), idx = getDossierIdx(d), pf = s.packageFilter || null;
        const allFiles = Array.isArray(d.files) ? d.files.filter(Boolean) : [], fileByIdx = new Map(allFiles.map((f) => [f.i, f]));
        const rawEdges = [], eo = d.edges || {};
        for (const e of Array.isArray(eo.code) ? eo.code : []) if (e && L[e.k] && e.f !== e.t && fileByIdx.has(e.f) && fileByIdx.has(e.t)) rawEdges.push(e);
        if (L["doc-link"]) for (const e of Array.isArray(eo.doc) ? eo.doc : []) if (e && e.f !== e.t && fileByIdx.has(e.f) && fileByIdx.has(e.t)) rawEdges.push(Object.assign({}, e, { k: "doc-link" }));
        const activeEdges = pf ? rawEdges.filter((e) => { const u = fileByIdx.get(e.f), v = fileByIdx.get(e.t); return (u && (u.packageId === pf || u.group === pf)) || (v && (v.packageId === pf || v.group === pf)); }) : rawEdges;

        const visIdx = new Set();
        for (const f of allFiles) if (!pf || f.packageId === pf || f.group === pf) visIdx.add(f.i);
        for (const e of activeEdges) { visIdx.add(e.f); visIdx.add(e.t); }
        const visibleFiles = Array.from(visIdx).map((fi) => fileByIdx.get(fi)).filter(Boolean);

        const outAdj = new Map(), inAdj = new Map(), docCycleIdx = new Set();
        for (const e of activeEdges) {
          let oa = outAdj.get(e.f); if (!oa) outAdj.set(e.f, (oa = [])); oa.push(e);
          let ia = inAdj.get(e.t); if (!ia) inAdj.set(e.t, (ia = [])); ia.push(e);
          if (e.k === "doc-link" && Number(e.cyc) === 1) { docCycleIdx.add(e.f); docCycleIdx.add(e.t); }
        }

        const west = [], spine = [], docCycleNodes = [], east = [], satellites = [];
        for (const f of visibleFiles) {
          const iDeg = (inAdj.get(f.i) || []).length, oDeg = (outAdj.get(f.i) || []).length, rec = { f, inDeg: iDeg, outDeg: oDeg };
          if (oDeg > 0 && iDeg === 0) west.push(rec);
          else if (iDeg > 0 && oDeg > 0) (L["doc-link"] && docCycleIdx.has(f.i) ? docCycleNodes : spine).push(rec);
          else if (iDeg > 0 && oDeg === 0) east.push(rec);
          else satellites.push(rec);
        }

        const ribbonH = 26, availH = Math.max(140, dims.h - ribbonH - 12), cx = dims.w * 0.5, cy = ribbonH + availH * 0.44;
        const nucR = clamp(Math.min(dims.w * 0.14, availH * 0.26), 44, 122), wingOuterR = Math.max(nucR + 62, Math.min(dims.w * 0.45, availH * 0.46));
        const dScale = visibleFiles.length > 500 ? 0.68 : visibleFiles.length > 180 ? 0.84 : 1;
        const nodes = [], nodeByIdx = new Map();
        const push = (rec, x, y, r, region, isDocCycle) => {
          const n = { file: rec.f, x: clamp(x, 12, dims.w - 12), y: clamp(y, ribbonH + 10, dims.h - 12), r: Math.max(1.8, r * dScale), inDeg: rec.inDeg, outDeg: rec.outDeg, region, isDocCycle: !!isDocCycle };
          nodes.push(n); nodeByIdx.set(rec.f.i, n);
        };

        spine.sort((a, b) => (b.inDeg + b.outDeg) - (a.inDeg + a.outDeg) || (b.f.tangleIndex || 0) - (a.f.tangleIndex || 0));
        const hasDocRing = docCycleNodes.length > 0, spineMaxR = hasDocRing ? nucR * 0.56 : nucR - 10, golden = Math.PI * (3 - Math.sqrt(5));
        for (let i = 0; i < spine.length; i++) {
          const rec = spine[i], rad = Math.sqrt((i + 0.5) / Math.max(1, spine.length)) * Math.max(12, spineMaxR), ang = i * golden;
          push(rec, cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, clamp(3 + Math.log2(rec.inDeg + rec.outDeg + 1) * 1.1, 3, 9.2), "nucleus", false);
        }
        const docRingR = hasDocRing ? nucR * 0.78 : 0;
        if (hasDocRing) {
          docCycleNodes.sort((a, b) => String(a.f.path).localeCompare(String(b.f.path)));
          for (let i = 0; i < docCycleNodes.length; i++) {
            const rec = docCycleNodes[i], ang = -Math.PI * 0.5 + (i / docCycleNodes.length) * Math.PI * 2;
            push(rec, cx + Math.cos(ang) * docRingR, cy + Math.sin(ang) * docRingR, clamp(3.6 + Math.log2(rec.inDeg + rec.outDeg + 1) * 0.8, 3.6, 7.2), "nucleus", true);
          }
        }

        const placeWing = (list, deg0, deg1, region, byBlast) => {
          const nSh = list.length > 36 ? 3 : 2, bandW = (wingOuterR - nucR - 20) / nSh, a0 = (deg0 * Math.PI) / 180, a1 = (deg1 * Math.PI) / 180;
          const sorted = list.slice().sort((a, b) => byBlast ? Math.max(b.f.wsiCode || 0, b.inDeg) - Math.max(a.f.wsiCode || 0, a.inDeg) || (b.f.loc || 0) - (a.f.loc || 0) : b.outDeg - a.outDeg || String(a.f.packageId || "").localeCompare(String(b.f.packageId || "")));
          const bks = Array.from({ length: nSh }, () => []);
          for (let i = 0; i < sorted.length; i++) bks[Math.min(nSh - 1, Math.floor((i / Math.max(1, sorted.length)) * nSh))].push(sorted[i]);
          for (let sh = 0; sh < nSh; sh++) {
            const arr = bks[sh], rBase = nucR + 18 + sh * bandW, subRows = arr.length > 60 ? 3 : arr.length > 22 ? 2 : 1;
            for (let i = 0; i < arr.length; i++) {
              const rec = arr[i], ang = a0 + ((Math.floor(i / subRows) + 0.5) / Math.max(1, Math.ceil(arr.length / subRows))) * (a1 - a0);
              const rad = rBase + (((i % subRows) + 0.5) / subRows) * Math.max(6, bandW - 5);
              const nr = byBlast ? clamp(2.6 + Math.sqrt(Math.max(Number(rec.f.wsiCode) || 0, rec.inDeg)) * 1.45, 2.6, 11.2) : clamp(2.4 + Math.log10((Number(rec.f.loc) || 0) + 10) * 0.95, 2.4, 7.2);
              push(rec, cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, nr, region, false);
            }
          }
          return nSh;
        };
        const westShells = placeWing(west, 125, 235, "west", false), eastShells = placeWing(east, -55, 55, "east", true);

        satellites.sort((a, b) => (idx.pathToAnn.has(b.f.path) ? 1 : 0) - (idx.pathToAnn.has(a.f.path) ? 1 : 0) || (b.f.exported ? 1 : 0) - (a.f.exported ? 1 : 0) || (b.f.loc || 0) - (a.f.loc || 0));
        const satRMin = nucR + 22, satRMax = Math.max(satRMin + 18, Math.min(dims.h - cy - 22, wingOuterR + 12));
        const satRings = satellites.length > 120 ? 4 : satellites.length > 48 ? 3 : satellites.length > 18 ? 2 : 1;
        const satA0 = ((satellites.length > 60 ? 50 : 60) * Math.PI) / 180, satA1 = ((satellites.length > 60 ? 130 : 120) * Math.PI) / 180;
        for (let i = 0; i < satellites.length; i++) {
          const rec = satellites[i], ang = satA0 + ((Math.floor(i / satRings) + 0.5) / Math.max(1, Math.ceil(satellites.length / satRings))) * (satA1 - satA0);
          const rad = satRMin + (((i % satRings) + 0.5) / satRings) * (satRMax - satRMin);
          const notable = idx.pathToAnn.has(rec.f.path) || !!rec.f.exported;
          push(rec, cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, notable ? clamp(3.6 + Math.log10((rec.f.loc || 0) + 10) * 0.5, 3.6, 5.8) : satellites.length > 150 ? 2.1 : 2.9, "satellite", false);
        }

        const prio = [], norm = [];
        for (const e of activeEdges) (e.privatePiercing || (e.k === "doc-link" && Number(e.cyc) === 1) ? prio : norm).push(e);
        return {
          w: dims.w, h: dims.h, cx, cy, nucR, wingOuterR, westShells, eastShells, hasDocRing, docRingR, satRMin, satRMax, satA0, satA1,
          counts: { west: west.length, nucleus: spine.length + docCycleNodes.length, docCycles: docCycleNodes.length, east: east.length, satellite: satellites.length, total: visibleFiles.length },
          nodes, nodeByIdx, outAdj, inAdj, ambientEdges: norm.slice(0, 240).concat(prio), activeEdges,
          annMap: idx, showReviewLens: s.showReviewLens !== false, hoveredAnnotationId: s.hoveredAnnotationId || null, focusedFileIdx: s.focusedFileIdx != null ? Number(s.focusedFileIdx) : null,
        };
      },
      paintBase(ctx, L, rawPal) {
        const pal = normPal(rawPal);
        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, lineWidth: 0 });
        if (!L.nodes.length) return drawEmptyNotice(ctx, L.w, L.h, pal, "No files match the active Bow-Tie filters.");
        const c = L.counts, tot = Math.max(1, c.total), padX = 12, barW = Math.max(60, L.w - padX * 2);
        const wCol = pal.isDark ? "#5caef3" : "#2563eb", nCol = pal.isDark ? "#f3a74d" : "#c46d12", eCol = pal.isDark ? "#2ec9d6" : "#008491", sCol = pal.isDark ? "#8f99a4" : "#6d767e";
        for (let sx = padX, i = 0, segs = [{ cnt: c.west, col: wCol }, { cnt: c.nucleus, col: nCol }, { cnt: c.east, col: eCol }, { cnt: c.satellite, col: sCol }]; i < segs.length; i++) {
          if (!segs[i].cnt) continue;
          const sw = Math.max(3, (segs[i].cnt / tot) * barW);
          ctx.fillStyle = VC.hexWithAlpha(segs[i].col, 0.84); ctx.fillRect(sx, 7, Math.max(1.5, sw - 1.5), 6); sx += sw;
        }
        drawTxt(VC, ctx, `West Consumers ${c.west} · Core Spine ${c.nucleus}${c.docCycles ? ` (${c.docCycles} doc-cycle)` : ""} · East Bedrock ${c.east} · Satellites ${c.satellite}`, padX, 15, barW, `600 9px ${pal.fontSans}`, pal.textMeta);

        const { cx, cy, nucR, wingOuterR } = L;
        const drawWing = (nSh, d0, d1, col) => {
          const bw = (wingOuterR - nucR - 20) / nSh, a0 = (d0 * Math.PI) / 180, a1 = (d1 * Math.PI) / 180;
          for (let sh = nSh - 1; sh >= 0; sh--) {
            ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, nucR + 16 + (sh + 1) * bw - 3, a0, a1); ctx.arc(cx, cy, nucR + 16 + sh * bw, a1, a0, true); ctx.closePath();
            ctx.fillStyle = VC.hexWithAlpha(col, pal.isDark ? 0.065 : 0.045); ctx.fill(); ctx.strokeStyle = VC.hexWithAlpha(col, 0.24); ctx.lineWidth = 0.85; ctx.stroke(); ctx.restore();
          }
        };
        drawWing(L.westShells, 125, 235, wCol); drawWing(L.eastShells, -55, 55, eCol);

        ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, nucR, 0, Math.PI * 2);
        if (typeof ctx.createRadialGradient === "function") {
          const g = ctx.createRadialGradient(cx, cy, 3, cx, cy, nucR);
          g.addColorStop(0, VC.hexWithAlpha(nCol, pal.isDark ? 0.20 : 0.13)); g.addColorStop(1, VC.hexWithAlpha(nCol, 0.02)); ctx.fillStyle = g;
        } else ctx.fillStyle = VC.hexWithAlpha(nCol, pal.isDark ? 0.12 : 0.08);
        ctx.fill(); ctx.strokeStyle = VC.hexWithAlpha(nCol, 0.55); ctx.lineWidth = 1.25; ctx.stroke(); ctx.restore();

        if (L.hasDocRing) {
          const vCol = pal.isDark ? "#b493f5" : "#7c54c7";
          ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, L.docRingR, 0, Math.PI * 2); ctx.strokeStyle = vCol; ctx.lineWidth = 1.3;
          if (typeof ctx.setLineDash === "function") ctx.setLineDash([4, 3]);
          ctx.stroke(); ctx.restore();
          drawTxt(VC, ctx, "DOC CYCLE RING", cx, cy - L.docRingR - 11, 110, `700 8px ${pal.fontSans}`, vCol, "center", "top");
        }
        if (c.satellite > 0) {
          ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, (L.satRMin + L.satRMax) * 0.5, L.satA0, L.satA1);
          ctx.strokeStyle = VC.hexWithAlpha(pal.borderStrong, 0.55); ctx.lineWidth = 1;
          if (typeof ctx.setLineDash === "function") ctx.setLineDash([3, 4]);
          ctx.stroke(); ctx.restore();
        }
        const topLY = Math.max(30, cy - wingOuterR + 4);
        drawTxt(VC, ctx, "WEST · CONSUMERS & APPS", padX, topLY, 200, `700 9px ${pal.fontSans}`, wCol);
        drawTxt(VC, ctx, "CENTER · CORE SPINE", cx, Math.max(30, cy - nucR - 15), 160, `700 9px ${pal.fontSans}`, nCol, "center", "top");
        drawTxt(VC, ctx, "EAST · BEDROCK LEAVES", L.w - padX, topLY, 200, `700 9px ${pal.fontSans}`, eCol, "right", "top");
        drawTxt(VC, ctx, "SOUTH · UNWIRED & ISOLATED SATELLITES", cx, L.h - 14, 260, `700 8.5px ${pal.fontSans}`, pal.textMuted, "center", "top");

        const pierceCol = pal.isDark ? "#f27468" : "#c93b2b", cycleCol = pal.isDark ? "#b493f5" : "#7c54c7";
        for (const e of L.ambientEdges) {
          const u = L.nodeByIdx.get(e.f), v = L.nodeByIdx.get(e.t); if (!u || !v) continue;
          const isP = !!e.privatePiercing, isC = e.k === "doc-link" && Number(e.cyc) === 1;
          VC.drawGracefulArc(ctx, u.x, u.y, v.x, v.y, { curvature: isC ? 0.28 : 0.14, maxOffset: 38, color: isP ? pierceCol : isC ? cycleCol : familyHex(u.file, pal.isDark, pal.textMuted), alpha: isP ? 0.65 : isC ? 0.70 : pal.isDark ? 0.14 : 0.13, lineWidth: isP || isC ? 1.35 : 0.75, dash: isP ? [5, 4] : isC ? [4, 3] : undefined });
        }
        for (const n of L.nodes) drawNode(ctx, n, pal, familyHex(n.file, pal.isDark, pal.accent), false, null, null, L.showReviewLens, L.showReviewLens ? L.annMap.pathToAnn.get(n.file.path) : null);
        const score = (n) => (n.inDeg + n.outDeg) * 3 + (n.file.wsiCode || 0) * 2 + (L.annMap.pathToAnn.has(n.file.path) ? 8 : 0);
        drawLabels(ctx, L.nodes.slice().sort((a, b) => score(b) - score(a)).slice(0, 7).map((n) => ({ label: n.file.name, x: n.x, y: n.y, r: n.r, color: pal.textMeta, stroke: pal.borderSubtle, bold: false })), pal, [], L.w, L.h);
      },
      paintOverlay(ctx, L, hover, rawPal) {
        if (!L.nodes.length) return;
        const pal = normPal(rawPal), activeAnnId = (hover && hover.hoveredAnnotationId) || L.hoveredAnnotationId || null;
        const focusIdx = hover && hover.file ? hover.file.i : L.focusedFileIdx;
        const focusNode = focusIdx != null ? L.nodeByIdx.get(focusIdx) || null : null;
        if (!focusNode && !activeAnnId) return;
        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, alpha: 0.56, lineWidth: 0 });
        const placed = [];

        if (activeAnnId && L.annMap.annById.has(activeAnnId)) {
          const ae = L.annMap.annById.get(activeAnnId), pCol = postureHex(ae.ann.posture, pal.isDark), annLbls = [];
          for (const n of L.nodes) {
            const ids = L.annMap.pathToAnnIds.get(n.file.path); if (!ids || !ids.has(activeAnnId)) continue;
            drawNode(ctx, n, pal, familyHex(n.file, pal.isDark, pal.accent), true, pCol, 2, true, ae);
            annLbls.push({ label: n.file.name, x: n.x, y: n.y, r: n.r + 3, color: pal.text, stroke: pCol, bold: true });
          }
          drawLabels(ctx, annLbls.slice(0, 8), pal, placed, L.w, L.h);
        }
        if (!focusNode) return;

        const ws = traceWatershed(focusNode.file.i, L.outAdj, L.inAdj, L.nodeByIdx);
        const upCol = pal.isDark ? "#4fd18e" : "#157a4c", downCol = pal.isDark ? "#f3a74d" : "#cc5121";
        const pierceCol = pal.isDark ? "#f27468" : "#c93b2b", cycleCol = pal.isDark ? "#b493f5" : "#7c54c7";
        const drawCascade = (list, dirCol, sign) => {
          let sec = 0;
          for (const { e, hop } of list) {
            const isP = !!e.privatePiercing, isC = e.k === "doc-link" && Number(e.cyc) === 1;
            if (hop > 1 && !isP && !isC && ++sec > 70) continue;
            const u = L.nodeByIdx.get(e.f), v = L.nodeByIdx.get(e.t); if (!u || !v) continue;
            VC.drawGracefulArc(ctx, u.x, u.y, v.x, v.y, { curvature: sign * (hop === 1 ? 0.18 : 0.12), maxOffset: 48, color: isP ? pierceCol : isC ? cycleCol : dirCol, alpha: hop === 1 || isP || isC ? 0.90 : 0.52, lineWidth: isP || isC ? 2.0 : hop === 1 ? 1.85 : 1.1, dash: isP ? [5, 4] : isC ? [4, 3] : undefined, arrow: { size: hop === 1 ? 7 : 5.5, fill: true } });
          }
        };
        drawCascade(ws.upEdges, upCol, -1); drawCascade(ws.downEdges, downCol, 1);

        const directLbls = [];
        for (const [uid, hop] of ws.upstream.entries()) {
          const n = L.nodeByIdx.get(uid); if (!n) continue;
          drawNode(ctx, n, pal, familyHex(n.file, pal.isDark, pal.accent), false, upCol, hop === 1 ? 1.6 : 1, L.showReviewLens, L.showReviewLens ? L.annMap.pathToAnn.get(n.file.path) : null);
          if (hop === 1) directLbls.push({ label: n.file.name, x: n.x, y: n.y, r: n.r + 1, color: pal.text, stroke: upCol, bold: false });
        }
        for (const [did, hop] of ws.downstream.entries()) {
          const n = L.nodeByIdx.get(did); if (!n) continue;
          drawNode(ctx, n, pal, familyHex(n.file, pal.isDark, pal.accent), false, downCol, hop === 1 ? 1.6 : 1, L.showReviewLens, L.showReviewLens ? L.annMap.pathToAnn.get(n.file.path) : null);
          if (hop === 1 && !ws.upstream.has(did)) directLbls.push({ label: n.file.name, x: n.x, y: n.y, r: n.r + 1, color: pal.text, stroke: downCol, bold: false });
        }
        drawNode(ctx, focusNode, pal, familyHex(focusNode.file, pal.isDark, pal.accent), true, pal.text, 2.2, L.showReviewLens, L.showReviewLens ? L.annMap.pathToAnn.get(focusNode.file.path) : null);
        drawLabels(ctx, [{ label: focusNode.file.name, x: focusNode.x, y: focusNode.y, r: focusNode.r + 4, color: pal.text, stroke: pal.text, bold: true }].concat(directLbls.slice(0, 10)), pal, placed, L.w, L.h);

        const readout = `${focusNode.file.name} · ↑${ws.upstreamCount} callers · ↓${ws.downstreamCount} deps (${fmtLoc(ws.downstreamLoc)} LOC)`;
        ctx.save(); ctx.font = `600 9.5px ${pal.fontSans}`;
        const pw = Math.min(L.w * 0.56, Math.ceil(ctx.measureText(readout).width) + 16);
        VC.drawPill(ctx, L.w - 12 - pw, 28, pw, 17, { radius: 3, fillStyle: pal.surfaceRaised, strokeStyle: pal.borderStrong, label: readout, font: `600 9.5px ${pal.fontSans}`, textColor: pal.text, padX: 6 });
        ctx.restore();
      },
      hitTest(L, x, y) {
        if (!L || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        let best = null, bestD = Infinity;
        for (const n of L.nodes) { const d = Math.hypot(x - n.x, y - n.y); if (d <= Math.max(8, n.r + 5) && d < bestD) { bestD = d; best = n; } }
        if (!best) return null;
        const ws = traceWatershed(best.file.i, L.outAdj, L.inAdj, L.nodeByIdx);
        return { type: "file", file: best.file, x: best.x, y: best.y, upstreamCount: ws.upstreamCount, downstreamCount: ws.downstreamCount, downstreamLoc: ws.downstreamLoc };
      },
    };
  }

  const VizzDossierPlatesCode = Object.freeze({ makeMnemonicWallPlate, makeBowTieLoomPlate });
  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierPlatesCode;
  if (typeof window !== "undefined") window.VizzDossierPlatesCode = VizzDossierPlatesCode;
})();
