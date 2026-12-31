// Dossier Canvas2D Plates (Band 4 Alternate Lenses B) — Codebase Karyotype / Genome
// with Magnified Micro-Locus Sequence Strip, and iTOL Radial Tree-of-Code with 5 Trait Rings.
// Pure ES2020 UMD/CJS module (`window.VizzDossierPlatesLensesB` / `module.exports`), zero deps.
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
  // 20-bin Symbol-DNA barcode: 1=type/struct teal, 2=fn/method blue, 3=const/var amber, 4=mod/import violet, 5=test/doc emerald
  const BAR_COLORS = Object.freeze({
    light: Object.freeze({ 1: "#00838f", 2: "#0277bd", 3: "#c46d12", 4: "#7c54c7", 5: "#157a4c" }),
    dark: Object.freeze({ 1: "#2ec9d6", 2: "#5caef3", 3: "#f3a74d", 4: "#b493f5", 5: "#4fd18e" }),
  });
  const BAR_LABELS = Object.freeze(["", "Type", "Fn", "Const", "Mod", "Test/Doc"]);
  const RE_TYPE = /^(class|struct|interface|trait|enum|type|type_alias|union|protocol)$/i;
  const RE_FN = /^(function|fn|def|macro|constructor|method|impl_method|member_function)$/i;
  const RE_CONST = /^(const|constant|static|var|variable|let|field|property|attr|enum_member)$/i;
  const RE_MOD = /^(mod|module|import|namespace|package|use|export|impl)$/i;
  const RE_TDOC = /^(test|doc|heading|section)$/i;
  const TAU = Math.PI * 2, HALF_PI = Math.PI * 0.5;
  const _dossierIdx = new WeakMap(), _objIds = new WeakMap();
  let _nextObjId = 1;

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const fin = (v, fb) => (typeof v === "number" && Number.isFinite(v) ? v : fb);
  const fmtLoc = (n) => { const v = Number(n) || 0; return v >= 10000 ? `${(v / 1000).toFixed(0)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)); };
  const familyHex = (f, d, fb) => (f && (d ? f.colorDark || f.colorLight : f.colorLight || f.colorDark)) || fb;
  const postureHex = (p, d) => POSTURE_COLORS[d ? "dark" : "light"][p] || POSTURE_COLORS[d ? "dark" : "light"]["structural-note"];
  const objId = (o) => { if (!o || typeof o !== "object") return 0; let id = _objIds.get(o); if (!id) _objIds.set(o, (id = _nextObjId++)); return id; };
  const strHash = (s) => { const t = String(s || ""); let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const normCutoff = (ts) => { if (ts == null || ts === "") return null; const n = Number(ts); return !Number.isFinite(n) || n <= 0 ? null : (n > 1e12 ? n / 1000 : n); };
  const isPostCutoff = (f, cut) => { if (cut == null || !f) return false; const b = Number.isFinite(f.bornTs) && f.bornTs > 0 ? f.bornTs : (Number.isFinite(f.modTs) && f.modTs > 0 ? f.modTs : 0); return b > 0 && b > cut; };
  const unwrapDossier = (raw) => (!raw || typeof raw !== "object" ? {} : (raw.dossier && typeof raw.dossier === "object" ? raw.dossier : raw));
  const normState = (st) => {
    const s = st && typeof st === "object" ? st : {};
    return {
      selectedPackageId: String(s.selectedPackageId || s.packageFilter || ""),
      colorAxis: String(s.colorAxis || s.lens || "filetype").toLowerCase(),
      timeCutoffTs: normCutoff(s.timeCutoffTs),
      showHarness: !!(s.showHarness || s.includeHarness),
      showFixtures: !!(s.showFixtures || s.includeFixtures),
    };
  };
  const symKindCode = (sm, role) => {
    const k = String((sm && sm.k) || ""), n = String((sm && sm.n) || "");
    if (role === "doc" || RE_TDOC.test(k) || (role === "test" && /^test/i.test(n))) return 5;
    return RE_TYPE.test(k) ? 1 : RE_FN.test(k) ? 2 : RE_CONST.test(k) ? 3 : RE_MOD.test(k) ? 4 : 2;
  };

  function getDossierIdx(dossier) {
    if (!dossier || typeof dossier !== "object") {
      return { pkgById: new Map(), pkgColorIdx: new Map(), roleById: new Map(), pathToAnn: new Map(), codeOutByIdx: new Map(), codeInByIdx: new Map(), piercingIdx: new Set(), codeCycleIdx: new Set(), unwiredPaths: new Set(), nowTs: 0 };
    }
    let idx = _dossierIdx.get(dossier);
    if (idx) return idx;
    const pkgById = new Map(), pkgColorIdx = new Map(), roleById = new Map(), pathToAnn = new Map();
    const pkgs = Array.isArray(dossier.packages) ? dossier.packages : [];
    for (let i = 0; i < pkgs.length; i++) if (pkgs[i] && pkgs[i].id) { pkgById.set(pkgs[i].id, pkgs[i]); pkgColorIdx.set(pkgs[i].id, i); }
    for (const r of Array.isArray(dossier.roles) ? dossier.roles : []) if (r && r.id) roleById.set(r.id, r);
    const anns = Array.isArray(dossier.annotations) ? dossier.annotations : [];
    for (let i = 0; i < anns.length; i++) {
      const ann = anns[i]; if (!ann || !ann.id) continue;
      for (const tp of Array.isArray(ann.targets) ? ann.targets : []) if (tp && !pathToAnn.has(tp)) pathToAnn.set(tp, { ann, num: i + 1 });
    }
    const outMap = new Map(), inMap = new Map(), seen = new Map(), piercingIdx = new Set(), codeCycleIdx = new Set(), unwiredPaths = new Set();
    for (const e of Array.isArray(dossier.edges && dossier.edges.code) ? dossier.edges.code : []) {
      if (!e) continue;
      if (e.privatePiercing) { piercingIdx.add(e.f); piercingIdx.add(e.t); }
      if (Number(e.cyc) === 1) { codeCycleIdx.add(e.f); codeCycleIdx.add(e.t); }
      if (e.f === e.t) continue;
      const key = `${e.f}->${e.t}`, prev = seen.get(key);
      if (prev) { if (e.privatePiercing) prev.privatePiercing = true; if (Number(e.cyc) === 1) prev.cyc = 1; continue; }
      const rec = { f: e.f, t: e.t, k: e.k, cyc: Number(e.cyc) === 1 ? 1 : 0, privatePiercing: !!e.privatePiercing };
      seen.set(key, rec);
      let oa = outMap.get(e.f); if (!oa) outMap.set(e.f, (oa = [])); oa.push(rec);
      let ia = inMap.get(e.t); if (!ia) inMap.set(e.t, (ia = [])); ia.push(rec);
    }
    for (const u of (dossier.complexityAudit && Array.isArray(dossier.complexityAudit.unwiredExports)) ? dossier.complexityAudit.unwiredExports : []) if (u && u.path) unwiredPaths.add(u.path);
    let maxTs = 0;
    for (const f of Array.isArray(dossier.files) ? dossier.files : []) if (f && Number.isFinite(f.modTs) && f.modTs > maxTs) maxTs = f.modTs;
    const nowTs = dossier.recency && Number.isFinite(dossier.recency.nowTs) && dossier.recency.nowTs > 0 ? dossier.recency.nowTs : maxTs;
    _dossierIdx.set(dossier, (idx = { pkgById, pkgColorIdx, roleById, pathToAnn, codeOutByIdx: outMap, codeInByIdx: inMap, piercingIdx, codeCycleIdx, unwiredPaths, nowTs }));
    return idx;
  }

  function resolveFileColor(file, axis, isDark, dossier) {
    const mode = isDark ? "dark" : "light", fb = isDark ? "#9aa3ae" : "#6d767e", key = String(axis || "filetype").toLowerCase();
    if (!file || key === "filetype" || key === "family") return familyHex(file, isDark, fb);
    const idx = getDossierIdx(dossier);
    if (key === "role") { const ri = idx.roleById.get(file.role); return ri ? familyHex(ri, isDark, fb) : ROLE_COLORS[mode][file.role] || fb; }
    if (key === "subsystem") {
      const sid = file.packageId || file.group || "root", arr = SUBSYSTEM_COLORS[mode];
      return arr[(idx.pkgColorIdx.has(sid) ? idx.pkgColorIdx.get(sid) : strHash(sid)) % arr.length];
    }
    if (key === "coupling") {
      const r = COUPLING_RAMPS[mode], t = Number(file.tangleIndex) || 0, deg = (Number(file.inCode) || 0) + (Number(file.outCode) || 0);
      return t >= 16 ? r[4] : t >= 9 ? r[3] : t >= 3 || deg >= 8 ? r[2] : deg > 0 ? r[1] : r[0];
    }
    if (key === "recency" || key === "age") {
      const tiers = AGE_COLORS[mode], ts = file.modTs;
      if (!Number.isFinite(ts) || ts <= 0) return tiers.undated;
      const age = Math.max(0, (idx.nowTs || ts) - ts);
      return age <= 90 ? tiers.live : age < 3600 ? tiers.hour : age < 86400 ? tiers.day : age < 604800 ? tiers.week : age < 2592000 ? tiers.month : tiers.older;
    }
    if (key === "status") {
      if (idx.piercingIdx.has(file.i) || Number(file.cycCode) === 1 || idx.codeCycleIdx.has(file.i)) return POSTURE_COLORS[mode]["boundary-friction"];
      const ae = file.path ? idx.pathToAnn.get(file.path) : null;
      if (ae && ae.ann && ae.ann.posture) return postureHex(ae.ann.posture, isDark);
      if (file.isMonolith) return POSTURE_COLORS[mode]["possible-accidental"];
      if (file.maturity === "drifting") return POSTURE_COLORS[mode]["boundary-friction"];
      if (file.maturity === "unwired" || (file.path && idx.unwiredPaths.has(file.path))) return POSTURE_COLORS[mode]["verification-gap"];
      return file.exported || file.maturity === "production" || file.maturity === "alpha-verified" ? POSTURE_COLORS[mode]["essential-core"] : POSTURE_COLORS[mode]["structural-note"];
    }
    if (key === "maturity") {
      const pkg = file.packageId ? idx.pkgById.get(file.packageId) : null;
      return MATURITY_COLORS[mode][file.maturity || (pkg && pkg.maturity) || "unknown"] || MATURITY_COLORS[mode].unknown;
    }
    return familyHex(file, isDark, fb);
  }

  function normPal(pal) {
    const p = pal && typeof pal === "object" ? pal : {}, d = !!p.isDark;
    const rawBg = typeof p.bg === "string" ? p.bg.trim() : "";
    const solidBg = rawBg && rawBg !== "transparent" && rawBg !== "rgba(0, 0, 0, 0)" && rawBg !== "rgba(0,0,0,0)" ? rawBg : (d ? "#11161c" : "#f7f8fa");
    return {
      isDark: d, bg: solidBg, surface: p.surface || (d ? "#161c24" : "#ffffff"),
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
    ctx.save();
    try {
      ctx.font = font; ctx.fillStyle = fill; ctx.textAlign = align || "left"; ctx.textBaseline = base || "top";
      const s = VC.truncateLabel(ctx, String(text), maxW);
      if (s) ctx.fillText(s, x, y);
    } finally { ctx.restore(); }
  }

  function drawEmptyNotice(ctx, w, h, pal, msg) {
    ctx.save();
    try { ctx.fillStyle = pal.textMuted; ctx.font = `${pal.weightMedium || 550} 12px ${pal.fontSans}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(msg, w * 0.5, h * 0.5); }
    finally { ctx.restore(); }
  }

  function filterVisibleFiles(dossier, s) {
    const out = [];
    for (const f of Array.isArray(dossier.files) ? dossier.files : []) {
      if (!f || (!s.showHarness && f.role === "generated-harness") || (!s.showFixtures && f.role === "fixture")) continue;
      if (s.selectedPackageId && f.packageId !== s.selectedPackageId && f.group !== s.selectedPackageId) continue;
      out.push(f);
    }
    return out;
  }

  const subColor = (sid, idx, isDark) => SUBSYSTEM_COLORS[isDark ? "dark" : "light"][(idx.pkgColorIdx.has(sid) ? idx.pkgColorIdx.get(sid) : strHash(sid)) % 12];

  // ── Plate 1: karyotype_genome ────────────────────────────────────────────

  function makeKaryotypeGenomePlate(VC) {
    if (!VC) throw new Error("makeKaryotypeGenomePlate requires VizCanvas");

    function computeLocusBlocks(file, strip) {
      if (!file || !strip || strip.w < 20) return [];
      const syms = (Array.isArray(file.symbols) ? file.symbols : []).filter((s) => s && s.n)
        .sort((a, b) => (Number(a.l) || 0) - (Number(b.l) || 0) || String(a.n).localeCompare(String(b.n)));
      if (!syms.length) return [];
      const innerX = strip.x + 8, innerW = Math.max(20, strip.w - 16), bodyY = strip.y + 23, bodyH = Math.max(20, strip.h - 38);
      const gap = syms.length > 24 ? 1.5 : 3, availW = Math.max(16, innerW - gap * Math.max(0, syms.length - 1));
      const weights = syms.map((sm) => Math.sqrt(Math.max(1, (Number(sm.e) || Number(sm.l) || 1) - (Number(sm.l) || 1) + 1)) + 0.85);
      const wSum = weights.reduce((a, b) => a + b, 0) || 1, blocks = [];
      for (let i = 0, cx = innerX; i < syms.length; i++) {
        const w = Math.min(Math.max(4, (weights[i] / wSum) * availW), innerX + innerW - cx);
        if (w <= 1) break;
        const rect = { x: cx, y: bodyY, w, h: bodyH };
        blocks.push({ symbol: syms[i], code: symKindCode(syms[i], file.role), x: cx, y: bodyY, w, h: bodyH, rect });
        cx += w + gap;
      }
      return blocks;
    }

    function drawMicroLocusStrip(ctx, L, file, blocks, hoveredSym, pal) {
      const st = L.strip, barPal = BAR_COLORS[pal.isDark ? "dark" : "light"];
      VC.drawCrispRect(ctx, st.x, st.y, st.w, st.h, { fillStyle: pal.surfaceRaised, strokeStyle: pal.borderStrong, lineWidth: 1 });
      if (!file) return drawTxt(VC, ctx, "MICRO-LOCUS SEQUENCE · NO FILE SELECTED", st.x + 8, st.y + 7, st.w - 16, `${pal.weightBold || 700} 8.5px ${pal.fontSans}`, pal.textMuted);
      const axisCol = resolveFileColor(file, L.colorAxis, pal.isDark, L.dossier);
      const maxLine = Math.max(1, Number(file.physicalLoc) || Number(file.loc) || 1);
      VC.drawCrispRect(ctx, st.x, st.y, 3, st.h, { fillStyle: axisCol, lineWidth: 0 });
      drawTxt(VC, ctx, `MICRO-LOCUS · ${file.path || file.name}`, st.x + 9, st.y + 6, Math.max(40, st.w * 0.56), `${pal.weightBold || 700} 9px ${pal.fontSans}`, pal.text);
      drawTxt(VC, ctx, `L1→L${maxLine} · ${fmtLoc(file.loc)} LOC · ${blocks.length} sym · ↓${file.inCode || 0} ↑${file.outCode || 0}`, st.x + st.w - 8, st.y + 6.5, Math.max(40, st.w * 0.42), `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`, pal.textMeta, "right", "top");
      ctx.fillStyle = pal.borderSubtle; ctx.fillRect(st.x + 4, st.y + 19, Math.max(0, st.w - 6), 0.75);

      const innerX = st.x + 8, innerW = Math.max(20, st.w - 16), bodyY = st.y + 23, bodyH = Math.max(20, st.h - 38);
      if (blocks.length) {
        for (const b of blocks) {
          const baseCol = barPal[b.code] || barPal[2], isHov = hoveredSym === b.symbol, col = isHov ? VC.hoverColor(baseCol, pal.isDark) : baseCol;
          VC.drawCrispRect(ctx, b.x, b.y, b.w, b.h, { fillStyle: VC.hexWithAlpha(col, isHov ? (pal.isDark ? 0.34 : 0.24) : (pal.isDark ? 0.16 : 0.10)), strokeStyle: isHov ? col : VC.hexWithAlpha(col, 0.55), lineWidth: isHov ? 2 : 0.85 });
          VC.drawCrispRect(ctx, b.x, b.y, b.w, 2.5, { fillStyle: col, lineWidth: 0 });
          if (b.w >= 26) {
            drawTxt(VC, ctx, b.symbol.n, b.x + 4, b.y + 6, b.w - 7, `${isHov ? (pal.weightMonoBold || 580) : (pal.weightMonoNormal || 400)} 8.5px ${pal.fontMono}`, pal.text);
            if (b.h >= 34) drawTxt(VC, ctx, `L${b.symbol.l || 1} · ${b.symbol.k || "sym"}`, b.x + 4, b.y + 20, b.w - 7, `${pal.weightMonoNormal || 400} 7.5px ${pal.fontMono}`, pal.textMeta);
          }
        }
      } else {
        const bar = Array.isArray(file.bar) ? file.bar : [];
        if (bar.some((v) => v > 0)) {
          const sw = innerW / bar.length;
          for (let k = 0; k < bar.length; k++) { ctx.fillStyle = bar[k] ? VC.hexWithAlpha(barPal[bar[k]] || axisCol, 0.55) : pal.trayBg; ctx.fillRect(innerX + k * sw, bodyY + 4, Math.max(1, sw - 1), bodyH - 8); }
        } else {
          VC.drawCrispRect(ctx, innerX, bodyY + 4, innerW, bodyH - 8, { fillStyle: pal.trayBg, strokeStyle: pal.borderSubtle, lineWidth: 0.75 });
          drawTxt(VC, ctx, `No parsed symbol declarations (${file.role || "file"} · lines 1–${maxLine})`, innerX + 8, bodyY + bodyH * 0.5, innerW - 16, `${pal.weightMedium || 550} 8.5px ${pal.fontSans}`, pal.textMuted, "left", "middle");
        }
      }
      const rulerY = st.y + st.h - 12;
      ctx.fillStyle = pal.borderSubtle; ctx.fillRect(innerX, rulerY, innerW, 0.75);
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const tx = innerX + t * innerW;
        ctx.fillStyle = pal.borderStrong; ctx.fillRect(tx, rulerY - 2, 0.75, 3);
        drawTxt(VC, ctx, `L${Math.max(1, Math.round(1 + t * (maxLine - 1)))}`, tx, rulerY + 2, 48, `${pal.weightMonoNormal || 400} 7px ${pal.fontMono}`, pal.textMuted, t === 0 ? "left" : t === 1 ? "right" : "center", "top");
      }
    }

    return {
      id: "karyotype_genome",
      title: "Codebase Karyotype / Genome & Magnified Micro-Locus Strip",
      category: "anatomy", maturity: "core", badge: "Band 4", surface: "dossier", order: 4.1,
      layoutKey(raw, st, dims) {
        const d = unwrapDossier(raw), s = normState(st);
        return `karyo|${objId(d)}|${s.selectedPackageId}|${s.colorAxis}|${s.timeCutoffTs ?? ""}|${s.showHarness ? 1 : 0}${s.showFixtures ? 1 : 0}|${fin(dims && dims.w, 0)}x${fin(dims && dims.h, 0)}`;
      },
      computeLayout(raw, st, dims) {
        const dossier = unwrapDossier(raw), s = normState(st), idx = getDossierIdx(dossier);
        const w = Math.max(120, fin(dims && dims.w, 800)), h = Math.max(180, fin(dims && dims.h, 520));
        const byGroup = new Map();
        for (const f of filterVisibleFiles(dossier, s)) {
          const gid = f.packageId || f.group || "root";
          let arr = byGroup.get(gid); if (!arr) byGroup.set(gid, (arr = [])); arr.push(f);
        }
        const groups = Array.from(byGroup.entries()).map(([id, files]) => {
          const pkg = idx.pkgById.get(id);
          let authoredLoc = 0, totalLoc = 0;
          for (const f of files) { const loc = Math.max(0, Number(f.loc) || 0); totalLoc += loc; if (f.role === "authored-source") authoredLoc += loc; }
          files.sort((a, b) => String(a.dir || "").localeCompare(String(b.dir || "")) || (Number(b.loc) || 0) - (Number(a.loc) || 0) || String(a.name || "").localeCompare(String(b.name || "")));
          return { id, label: (pkg && (pkg.name || pkg.id)) || id, files, authoredLoc, loc: totalLoc };
        }).sort((a, b) => b.authoredLoc - a.authoredLoc || b.loc - a.loc || a.id.localeCompare(b.id));

        const chosen = groups.slice(0, h >= 460 ? 8 : 6);
        const stripH = 92, strip = { x: 10, y: Math.max(60, h - stripH - 6), w: Math.max(60, w - 20), h: stripH };
        const topY = 24, karyoH = Math.max(64, strip.y - topY - 8), labelW = clamp(Math.round(w * 0.16), 88, 146);
        const trackX = 10 + labelW + 8, trackW = Math.max(60, w - trackX - 10), rowGap = 5, n = chosen.length;
        const rowH = n ? Math.max(20, (karyoH - rowGap * Math.max(0, n - 1)) / n) : 24;
        const tracks = [], bands = [], bandByIdx = new Map();
        let maxCoupling = 1;
        for (const g of chosen) for (const f of g.files) maxCoupling = Math.max(maxCoupling, Number(f.inCode) || 0, Number(f.outCode) || 0);

        for (let ti = 0; ti < n; ti++) {
          const g = chosen[ti], ry = topY + ti * (rowH + rowGap);
          const ridgeH = clamp(rowH * 0.28, 6, 13), bandY = ry + ridgeH + 2, bandH = Math.max(10, rowH - ridgeH - 3);
          const gap = g.files.length > 55 ? 0.5 : 1, availW = Math.max(20, trackW - gap * Math.max(0, g.files.length - 1));
          const weights = g.files.map((f) => Math.sqrt(Math.max(1, Number(f.loc) || 1))), wSum = weights.reduce((a, b) => a + b, 0) || 1;
          const tBands = [];
          for (let fi = 0, bx = trackX; fi < g.files.length; fi++) {
            const f = g.files[fi], bw = Math.min(Math.max(1.5, (weights[fi] / wSum) * availW), trackX + trackW - bx);
            if (bw <= 0.5) break;
            const rect = { x: bx, y: bandY, w: bw, h: bandH };
            const band = { file: f, trackIdx: ti, x: bx, y: bandY, w: bw, h: bandH, cx: bx + bw * 0.5, cy: bandY + bandH * 0.5, rect, inCode: Number(f.inCode) || 0, outCode: Number(f.outCode) || 0 };
            tBands.push(band); bands.push(band); bandByIdx.set(f.i, band);
            bx += bw + gap;
          }
          tracks.push({ id: g.id, label: g.label, loc: g.loc, fileCount: g.files.length, y: ry, h: rowH, ridgeY: ry, ridgeH, bandY, bandH, trackX, trackW, labelW, bands: tBands });
        }

        let defaultFile = null, bestSc = -1;
        for (const b of bands) {
          const sc = (Array.isArray(b.file.symbols) ? b.file.symbols.length : 0) * 100 + Math.log2((Number(b.file.loc) || 0) + 1) * 4 + b.inCode + b.outCode;
          if (sc > bestSc) { bestSc = sc; defaultFile = b.file; }
        }
        const defaultBlocks = computeLocusBlocks(defaultFile, strip);
        return { w, h, dossier, idx, colorAxis: s.colorAxis, timeCutoffTs: s.timeCutoffTs, tracks, bands, bandByIdx, maxCoupling, strip, defaultFile, defaultBlocks, _stripFile: defaultFile, _stripBlocks: defaultBlocks };
      },
      paintBase(ctx, L, rawPal) {
        const pal = normPal(rawPal), barPal = BAR_COLORS[pal.isDark ? "dark" : "light"];
        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, lineWidth: 0 });
        if (!L.tracks.length) return drawEmptyNotice(ctx, L.w, L.h, pal, "No repository files match the active filters.");
        drawTxt(VC, ctx, `CODEBASE KARYOTYPE · ${L.tracks.length} CHROMOSOMES · ${L.bands.length} LOCI · AXIS: ${L.colorAxis.toUpperCase()}`, 10, 6, Math.max(80, L.w - 230), `${pal.weightBold || 700} 9px ${pal.fontSans}`, pal.textMuted);
        for (let c = 5, lx = L.w - 10; c >= 1; c--) {
          const tw = BAR_LABELS[c].length * 5.2 + 12; lx -= tw; if (lx < L.w * 0.45) break;
          ctx.fillStyle = barPal[c]; ctx.fillRect(lx, 7.5, 6, 6);
          drawTxt(VC, ctx, BAR_LABELS[c], lx + 8, 6.5, tw - 8, `${pal.weightMedium || 550} 7.5px ${pal.fontSans}`, pal.textMeta);
        }
        const inCol = pal.isDark ? "#4fd18e" : "#157a4c", outCol = pal.isDark ? "#f3a74d" : "#c46d12";
        for (const t of L.tracks) {
          VC.drawCrispRect(ctx, 10, t.bandY, 3, t.bandH, { fillStyle: subColor(t.id, L.idx, pal.isDark), lineWidth: 0 });
          drawTxt(VC, ctx, String(t.label).toUpperCase(), 16, t.bandY + 1, t.labelW - 8, `${pal.weightBold || 700} 8.5px ${pal.fontSans}`, pal.text);
          if (t.bandH >= 18) drawTxt(VC, ctx, `${t.fileCount}f · ${fmtLoc(t.loc)} LOC`, 16, t.bandY + 11.5, t.labelW - 8, `${pal.weightMonoNormal || 400} 7.5px ${pal.fontMono}`, pal.textMuted);
          const baseY = t.ridgeY + t.ridgeH;
          ctx.fillStyle = pal.borderSubtle; ctx.fillRect(t.trackX, baseY, t.trackW, 0.75);
          if (t.bands.length) {
            ctx.save();
            try {
              ctx.beginPath(); ctx.moveTo(t.trackX, baseY);
              for (const b of t.bands) ctx.lineTo(b.cx, baseY - (b.inCode / L.maxCoupling) * Math.max(3, t.ridgeH - 1));
              ctx.lineTo(t.trackX + t.trackW, baseY); ctx.closePath();
              ctx.fillStyle = VC.hexWithAlpha(inCol, pal.isDark ? 0.22 : 0.16); ctx.fill();
              ctx.strokeStyle = VC.hexWithAlpha(inCol, 0.75); ctx.lineWidth = 0.85; ctx.stroke();
              ctx.beginPath();
              for (let i = 0; i < t.bands.length; i++) {
                const yh = baseY - (t.bands[i].outCode / L.maxCoupling) * Math.max(3, t.ridgeH - 1);
                if (i === 0) ctx.moveTo(t.bands[i].cx, yh); else ctx.lineTo(t.bands[i].cx, yh);
              }
              ctx.strokeStyle = VC.hexWithAlpha(outCol, 0.78); ctx.lineWidth = 0.85; ctx.stroke();
            } finally { ctx.restore(); }
          }
          VC.drawCrispRect(ctx, t.trackX, t.bandY, t.trackW, t.bandH, { fillStyle: pal.surface, strokeStyle: pal.border, lineWidth: 0.9 });
          for (const b of t.bands) {
            const postCut = isPostCutoff(b.file, L.timeCutoffTs), axisCol = resolveFileColor(b.file, L.colorAxis, pal.isDark, L.dossier);
            const bar = Array.isArray(b.file.bar) && b.file.bar.length ? b.file.bar : null, hasBar = !!bar && bar.some((v) => v > 0);
            ctx.save();
            try {
              if (postCut) ctx.globalAlpha = 0.20;
              if (hasBar) {
                const bw = b.w / bar.length;
                for (let k = 0; k < bar.length; k++) {
                  ctx.fillStyle = bar[k] ? (barPal[bar[k]] || axisCol) : pal.trayBg;
                  ctx.fillRect(b.x + k * bw, b.y + 2.5, Math.max(0.75, bw), Math.max(1, b.h - 3));
                }
              } else {
                ctx.fillStyle = VC.hexWithAlpha(axisCol, pal.isDark ? 0.62 : 0.56);
                ctx.fillRect(b.x, b.y, b.w, b.h);
              }
              ctx.fillStyle = axisCol; ctx.fillRect(b.x, b.y, b.w, 2.5);
              ctx.fillStyle = pal.bg; ctx.fillRect(b.x + b.w - 0.6, b.y, 0.6, b.h);
              if (b.w >= 44 && b.h >= 15) {
                ctx.fillStyle = VC.hexWithAlpha(pal.surface, 0.84); ctx.fillRect(b.x + 1, b.y + b.h - 11, b.w - 2, 10);
                drawTxt(VC, ctx, b.file.name, b.x + 3, b.y + b.h - 10, b.w - 5, `${pal.weightMedium || 550} 7.5px ${pal.fontSans}`, pal.text);
              }
            } finally { ctx.restore(); }
          }
        }
        L._stripFile = L.defaultFile; L._stripBlocks = L.defaultBlocks;
        drawMicroLocusStrip(ctx, L, L.defaultFile, L.defaultBlocks, null, pal);
      },
      paintOverlay(ctx, L, hover, rawPal) {
        if (!L.tracks.length) return;
        const hovFile = hover && hover.file ? hover.file : null;
        const isValidHover = !!hovFile && (!hover.type || hover.type === "file" || hover.type === "symbol");
        const hovBand = isValidHover ? (L.bandByIdx.get(hovFile.i) || null) : null;
        if (!hovBand) {
          L._stripFile = L.defaultFile;
          L._stripBlocks = L.defaultBlocks;
          return;
        }
        const pal = normPal(rawPal), hovSym = hover.type === "symbol" ? hover.symbol : null;
        const inCol = pal.isDark ? "#4fd18e" : "#157a4c", outCol = pal.isDark ? "#f3a74d" : "#c46d12", pierceCol = pal.isDark ? "#f27468" : "#c93b2b";
        if (hovBand) {
          const drawSynteny = (edges, isOut) => {
            const ranked = edges.slice().sort((a, b) => {
              const oa = L.bandByIdx.get(isOut ? a.t : a.f), ob = L.bandByIdx.get(isOut ? b.t : b.f);
              const sa = (a.privatePiercing ? 4 : 0) + (oa && oa.trackIdx !== hovBand.trackIdx ? 2 : 0);
              const sb = (b.privatePiercing ? 4 : 0) + (ob && ob.trackIdx !== hovBand.trackIdx ? 2 : 0);
              return sb - sa;
            });
            let drawn = 0;
            for (const e of ranked) {
              if (drawn >= 28) break;
              const other = L.bandByIdx.get(isOut ? e.t : e.f); if (!other) continue;
              const isP = !!e.privatePiercing, col = isP ? pierceCol : (isOut ? outCol : inCol);
              const src = isOut ? hovBand : other, dst = isOut ? other : hovBand;
              VC.drawGracefulArc(ctx, src.cx, src.cy, dst.cx, dst.cy, {
                curvature: other.trackIdx !== hovBand.trackIdx ? (isOut ? 0.20 : -0.20) : -0.32, maxOffset: 54,
                color: col, alpha: isP ? 0.94 : 0.84, lineWidth: isP ? 2.0 : 1.45, dash: isP ? [5, 3] : undefined, arrow: { size: 6, fill: true },
              });
              VC.drawCrispRect(ctx, other.x - 0.5, other.y - 0.5, other.w + 1, other.h + 1, { fillStyle: VC.hexWithAlpha(col, 0.16), strokeStyle: col, lineWidth: 1.5 });
              drawn++;
            }
          };
          drawSynteny(L.idx.codeInByIdx.get(hovFile.i) || [], false);
          drawSynteny(L.idx.codeOutByIdx.get(hovFile.i) || [], true);
          const hCol = VC.hoverColor(resolveFileColor(hovFile, L.colorAxis, pal.isDark, L.dossier), pal.isDark);
          VC.drawCrispRect(ctx, hovBand.x - 1, hovBand.y - 1, hovBand.w + 2, hovBand.h + 2, { fillStyle: VC.hexWithAlpha(hCol, pal.isDark ? 0.28 : 0.18), strokeStyle: hCol, lineWidth: 2 });
        }
        const blocks = computeLocusBlocks(hovFile, L.strip);
        L._stripFile = hovFile; L._stripBlocks = blocks;
        drawMicroLocusStrip(ctx, L, hovFile, blocks, hovSym, pal);
      },
      hitTest(L, x, y) {
        if (!L || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        const st = L.strip;
        if (st && x >= st.x && x <= st.x + st.w && y >= st.y && y <= st.y + st.h) {
          const blocks = Array.isArray(L._stripBlocks) ? L._stripBlocks : L.defaultBlocks, af = L._stripFile || L.defaultFile;
          if (af && blocks) for (const b of blocks) if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return { type: "symbol", file: af, symbol: b.symbol, line: Number(b.symbol.l) || 1, rect: b.rect };
          return null;
        }
        for (const b of L.bands) if (x >= b.x && x <= b.x + b.w && y >= b.y - 2 && y <= b.y + b.h + 2) return { type: "file", file: b.file, rect: b.rect };
        return null;
      },
    };
  }

  // ── Plate 2: itol_radial_tree ────────────────────────────────────────────

  function makeItolRadialTreePlate(VC) {
    if (!VC) throw new Error("makeItolRadialTreePlate requires VizCanvas");

    function drawAnnularWedge(ctx, cx, cy, r0, r1, a0, a1, fill, stroke, lw) {
      if (r1 <= r0 || a1 <= a0) return;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(0.5, r1), a0, a1, false);
      ctx.arc(cx, cy, Math.max(0.5, r0), a1, a0, true);
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke && lw > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
    }

    function drawWedgeProfileBox(ctx, L, leaf, pal) {
      const rb = L.rightBox; if (!rb) return;
      VC.drawCrispRect(ctx, rb.x, rb.y, rb.w, rb.h, { fillStyle: pal.surfaceRaised, strokeStyle: pal.borderStrong, lineWidth: 1 });
      drawTxt(VC, ctx, "LIVE WEDGE PROFILE", rb.x + 8, rb.y + 7, rb.w - 16, `${pal.weightBold || 700} 8.5px ${pal.fontSans}`, pal.textMuted);
      ctx.fillStyle = pal.borderSubtle; ctx.fillRect(rb.x + 6, rb.y + 20, rb.w - 12, 0.75);
      if (!leaf) {
        drawTxt(VC, ctx, "Hover any radial wedge to inspect traits & chords.", rb.x + 8, rb.y + 30, rb.w - 16, `${pal.weightMedium || 550} 8.5px ${pal.fontSans}`, pal.textMeta);
        drawTxt(VC, ctx, `${L.leaves.length} leaves · ${L.subsystems.length} subsystems`, rb.x + 8, rb.y + 48, rb.w - 16, `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`, pal.textMuted);
        drawTxt(VC, ctx, `${L.zones.length} zones · axis: ${L.colorAxis}`, rb.x + 8, rb.y + 62, rb.w - 16, `${pal.weightMonoNormal || 400} 8px ${pal.fontMono}`, pal.textMuted);
        return;
      }
      const f = leaf.file, col = resolveFileColor(f, L.colorAxis, pal.isDark, L.dossier), flags = [];
      if (L.idx.piercingIdx.has(f.i)) flags.push("PIERCING");
      if (Number(f.cycCode) === 1 || L.idx.codeCycleIdx.has(f.i)) flags.push("CYCLE");
      if (f.isMonolith) flags.push("MONOLITH");
      VC.drawCrispRect(ctx, rb.x, rb.y, 3, rb.h, { fillStyle: col, lineWidth: 0 });
      drawTxt(VC, ctx, f.name, rb.x + 9, rb.y + 26, rb.w - 18, `${pal.weightBold || 700} 10px ${pal.fontSans}`, pal.text);
      drawTxt(VC, ctx, f.path || f.dir || "", rb.x + 9, rb.y + 40, rb.w - 18, `${pal.weightMonoNormal || 400} 7.5px ${pal.fontMono}`, pal.textMuted);
      const rows = [
        ["Zone / Sub", `${leaf.zoneId} / ${leaf.subId}`],
        ["R1 Axis", f.family || f.role || "file"],
        ["R2 LOC", `${fmtLoc(f.loc)} (${f.physicalLoc || f.loc || 0} phys)`],
        ["R3 Symbols", `${leaf.symCount} (${leaf.symDensity.toFixed(1)}/100L)`],
        ["R4 Coupling", `↓${f.inCode || 0} in · ↑${f.outCode || 0} out`],
        ["R5 Churn", `${f.commits || 0} commits${flags.length ? ` · ${flags[0]}` : ""}`],
      ];
      for (let i = 0, ry = rb.y + 58; i < rows.length && ry + 14 <= rb.y + rb.h - 4; i++, ry += 17) {
        drawTxt(VC, ctx, rows[i][0], rb.x + 9, ry, 64, `${pal.weightMedium || 550} 8px ${pal.fontSans}`, pal.textMuted);
        drawTxt(VC, ctx, rows[i][1], rb.x + rb.w - 8, ry, rb.w - 80, `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`, pal.text, "right", "top");
      }
      if (flags.length) drawTxt(VC, ctx, flags.join(" · "), rb.x + 9, rb.y + rb.h - 16, rb.w - 18, `${pal.weightMonoBold || 580} 7.5px ${pal.fontMono}`, pal.isDark ? "#f27468" : "#c93b2b");
    }

    return {
      id: "itol_radial_tree",
      title: "iTOL Radial Tree-of-Code with 5 Concentric Trait Rings",
      category: "anatomy", maturity: "core", badge: "Band 4", surface: "dossier", order: 4.2,
      layoutKey(raw, st, dims) {
        const d = unwrapDossier(raw), s = normState(st);
        return `itol|${objId(d)}|${s.selectedPackageId}|${s.colorAxis}|${s.timeCutoffTs ?? ""}|${s.showHarness ? 1 : 0}${s.showFixtures ? 1 : 0}|${fin(dims && dims.w, 0)}x${fin(dims && dims.h, 0)}`;
      },
      computeLayout(raw, st, dims) {
        const dossier = unwrapDossier(raw), s = normState(st), idx = getDossierIdx(dossier);
        const w = Math.max(160, fin(dims && dims.w, 960)), h = Math.max(160, fin(dims && dims.h, 520));
        const signal = (f) => (f.role === "authored-source" ? 40 : f.role === "doc" ? 20 : 8) + Math.log2((Number(f.loc) || 0) + 1) * 6 + ((Number(f.inCode) || 0) + (Number(f.outCode) || 0)) * 4 + (Number(f.symbolCount) || 0) * 0.6 + (Number(f.commits) || 0) * 1.2 + (f.isMonolith ? 15 : 0) + (Number(f.cycCode) === 1 ? 15 : 0);
        const picked = filterVisibleFiles(dossier, s).sort((a, b) => signal(b) - signal(a) || (a.i || 0) - (b.i || 0)).slice(0, 160);

        const zoneMap = new Map();
        for (const f of picked) {
          const zId = f.zone || (f.role === "doc" ? "docs" : "core"), sId = f.packageId || f.group || "root";
          let z = zoneMap.get(zId); if (!z) zoneMap.set(zId, (z = { id: zId, loc: 0, subs: new Map() }));
          z.loc += Number(f.loc) || 0;
          let sb = z.subs.get(sId); if (!sb) z.subs.set(sId, (sb = { id: sId, zoneId: zId, loc: 0, files: [] }));
          sb.loc += Number(f.loc) || 0; sb.files.push(f);
        }
        const orderedZones = Array.from(zoneMap.values()).sort((a, b) => b.loc - a.loc || a.id.localeCompare(b.id));
        let subCount = 0;
        for (const z of orderedZones) {
          z.orderedSubs = Array.from(z.subs.values()).sort((a, b) => b.loc - a.loc || a.id.localeCompare(b.id));
          subCount += z.orderedSubs.length;
          for (const sb of z.orderedSubs) sb.files.sort((a, b) => String(a.dir || "").localeCompare(String(b.dir || "")) || (Number(b.loc) || 0) - (Number(a.loc) || 0) || String(a.name || "").localeCompare(String(b.name || "")));
        }

        const isWide = w >= 860, leftW = isWide ? clamp(Math.round(w * 0.175), 148, 182) : 0, rightW = isWide ? clamp(Math.round(w * 0.215), 184, 224) : 0;
        const leftBox = isWide ? { x: 10, y: 30, w: leftW, h: 174 } : null, rightBox = isWide ? { x: w - rightW - 10, y: 30, w: rightW, h: 192 } : null;
        const topPad = 32, botPad = 30;
        const cx = isWide ? (10 + leftW + (w - rightW - 10)) * 0.5 : w * 0.5, cy = topPad + (h - topPad - botPad) * 0.5;
        const availRx = isWide ? Math.min(cx - (10 + leftW) - 16, (w - rightW - 10) - cx - 16) : w * 0.5 - 18;
        const outerR = Math.max(40, Math.min(availRx, (h - topPad - botPad) * 0.5));
        const radii = {
          rRoot: outerR * 0.05, rZone: outerR * 0.21, rSub: outerR * 0.38, rLeaf: outerR * 0.51,
          r1In: outerR * 0.535, r1Out: outerR * 0.615, r2In: outerR * 0.630, r2Out: outerR * 0.745,
          r3In: outerR * 0.760, r3Out: outerR * 0.825, r4In: outerR * 0.840, r4Out: outerR * 0.905,
          r5In: outerR * 0.920, r5Out: outerR * 0.990,
        };

        const rawGap = subCount * 0.028 + orderedZones.length * 0.036, gScale = rawGap > TAU * 0.16 ? (TAU * 0.16) / rawGap : 1;
        const subGap = 0.028 * gScale, zoneGap = 0.036 * gScale, stepAng = Math.max(0.5, TAU - subCount * subGap - orderedZones.length * zoneGap) / Math.max(1, picked.length);
        let maxLogLoc = 1, maxSymDensity = 1, maxCoupling = 1, maxCommits = 1;
        for (const f of picked) {
          const sc = Number(f.symbolCount) || (Array.isArray(f.symbols) ? f.symbols.length : 0);
          maxLogLoc = Math.max(maxLogLoc, Math.log10(Math.max(1, Number(f.loc) || 1) + 1));
          maxSymDensity = Math.max(maxSymDensity, (sc * 100) / Math.max(20, Number(f.loc) || 20));
          maxCoupling = Math.max(maxCoupling, (Number(f.inCode) || 0) + (Number(f.outCode) || 0));
          maxCommits = Math.max(maxCommits, Number(f.commits) || 0);
        }

        const zones = [], subsystems = [], leaves = [], leafByIdx = new Map(), subByKey = new Map();
        let cur = -HALF_PI;
        for (const z of orderedZones) {
          const zStart = cur, zSubs = [];
          for (const sb of z.orderedSubs) {
            const sStart = cur, sLeaves = [];
            for (const f of sb.files) {
              const a0 = cur, a1 = cur + stepAng, mid = (a0 + a1) * 0.5, rMid = (radii.r1In + radii.r1Out) * 0.5;
              const symCount = Number(f.symbolCount) || (Array.isArray(f.symbols) ? f.symbols.length : 0);
              const leaf = {
                file: f, zoneId: z.id, subId: sb.id, subKey: `${z.id}/${sb.id}`, a0, a1, mid, na0: a0 + HALF_PI, na1: a1 + HALF_PI,
                lx: cx + Math.cos(mid) * radii.rLeaf, ly: cy + Math.sin(mid) * radii.rLeaf,
                rx: cx + Math.cos(mid) * rMid, ry: cy + Math.sin(mid) * rMid,
                logLoc: Math.log10(Math.max(1, Number(f.loc) || 1) + 1), symCount,
                symDensity: (symCount * 100) / Math.max(20, Number(f.loc) || 20),
                coupling: (Number(f.inCode) || 0) + (Number(f.outCode) || 0), commits: Number(f.commits) || 0,
              };
              sLeaves.push(leaf); leaves.push(leaf); leafByIdx.set(f.i, leaf); cur += stepAng;
            }
            const subObj = { key: `${z.id}/${sb.id}`, id: sb.id, zoneId: z.id, a0: sStart, a1: cur, mid: (sStart + cur) * 0.5, leaves: sLeaves };
            zSubs.push(subObj); subsystems.push(subObj); subByKey.set(subObj.key, subObj); cur += subGap;
          }
          const zEnd = Math.max(zStart, cur - subGap);
          zones.push({ id: z.id, a0: zStart, a1: zEnd, mid: (zStart + zEnd) * 0.5, subs: zSubs }); cur += zoneGap;
        }
        return { w, h, cx, cy, outerR, radii, isWide, leftBox, rightBox, dossier, idx, colorAxis: s.colorAxis, timeCutoffTs: s.timeCutoffTs, zones, subsystems, subByKey, leaves, leafByIdx, maxLogLoc, maxSymDensity, maxCoupling, maxCommits };
      },
      paintBase(ctx, L, rawPal) {
        const pal = normPal(rawPal), mode = pal.isDark ? "dark" : "light", R = L.radii;
        ctx.save();
        try {
          ctx.globalAlpha = 1;
          ctx.fillStyle = pal.bg;
          ctx.fillRect(0, 0, L.w, L.h);
        } finally { ctx.restore(); }
        if (!L.leaves.length) return drawEmptyNotice(ctx, L.w, L.h, pal, "No repository files match the active filters.");
        drawTxt(VC, ctx, `iTOL RADIAL TREE-OF-CODE · ${L.leaves.length} LEAVES · ${L.subsystems.length} SUBSYSTEMS · 5 TRAIT RINGS`, 10, 6, L.w - 20, `${pal.weightBold || 700} 9px ${pal.fontSans}`, pal.textMuted);

        ctx.save();
        try {
          ctx.strokeStyle = pal.borderSubtle; ctx.lineWidth = 0.6;
          for (const gr of [R.rZone, R.rSub, R.rLeaf, R.r1In, R.r2In, R.r3In, R.r4In, R.r5In, R.r5Out]) { ctx.beginPath(); ctx.arc(L.cx, L.cy, Math.max(0.5, gr), 0, TAU); ctx.stroke(); }
          for (const z of L.zones) {
            ctx.strokeStyle = pal.borderStrong; ctx.lineWidth = 0.9;
            ctx.beginPath(); ctx.moveTo(L.cx + Math.cos(z.mid) * R.rRoot, L.cy + Math.sin(z.mid) * R.rRoot); ctx.lineTo(L.cx + Math.cos(z.mid) * R.rZone, L.cy + Math.sin(z.mid) * R.rZone); ctx.stroke();
            if (z.subs.length > 1) { ctx.beginPath(); ctx.arc(L.cx, L.cy, Math.max(0.5, R.rZone), z.subs[0].mid, z.subs[z.subs.length - 1].mid, false); ctx.stroke(); }
            for (const sb of z.subs) {
              const sCol = subColor(sb.id, L.idx, pal.isDark);
              ctx.strokeStyle = VC.hexWithAlpha(sCol, 0.72); ctx.lineWidth = 0.95;
              ctx.beginPath(); ctx.moveTo(L.cx + Math.cos(sb.mid) * R.rZone, L.cy + Math.sin(sb.mid) * R.rZone); ctx.lineTo(L.cx + Math.cos(sb.mid) * R.rSub, L.cy + Math.sin(sb.mid) * R.rSub); ctx.stroke();
              if (sb.leaves.length > 1) { ctx.beginPath(); ctx.arc(L.cx, L.cy, Math.max(0.5, R.rSub), sb.leaves[0].mid, sb.leaves[sb.leaves.length - 1].mid, false); ctx.stroke(); }
              ctx.strokeStyle = VC.hexWithAlpha(sCol, 0.42); ctx.lineWidth = 0.7;
              for (const lf of sb.leaves) { ctx.beginPath(); ctx.moveTo(L.cx + Math.cos(lf.mid) * R.rSub, L.cy + Math.sin(lf.mid) * R.rSub); ctx.lineTo(lf.lx, lf.ly); ctx.stroke(); }
              ctx.fillStyle = sCol; ctx.beginPath(); ctx.arc(L.cx + Math.cos(sb.mid) * R.rSub, L.cy + Math.sin(sb.mid) * R.rSub, 2, 0, TAU); ctx.fill();
            }
          }
          ctx.fillStyle = pal.textMeta; ctx.beginPath(); ctx.arc(L.cx, L.cy, Math.max(2, R.rRoot * 0.55), 0, TAU); ctx.fill();
        } finally { ctx.restore(); }

        const cRamp = COUPLING_RAMPS[mode], pierceCol = pal.isDark ? "#f27468" : "#c93b2b", monoCol = pal.isDark ? "#f3a74d" : "#c46d12", churnCol = pal.isDark ? "#b493f5" : "#7c54c7";
        const padA = L.leaves.length > 90 ? 0.002 : 0.005;
        for (const lf of L.leaves) {
          const a0 = lf.a0 + padA * 0.5, a1 = Math.max(a0 + 0.003, lf.a1 - padA * 0.5), cos = Math.cos(lf.mid), sin = Math.sin(lf.mid);
          const axisCol = resolveFileColor(lf.file, L.colorAxis, pal.isDark, L.dossier);
          ctx.save();
          try {
            if (isPostCutoff(lf.file, L.timeCutoffTs)) ctx.globalAlpha = 0.20;
            // R1: File Family / active colorAxis band
            drawAnnularWedge(ctx, L.cx, L.cy, R.r1In, R.r1Out, a0, a1, axisCol, pal.bg, 0.45);
            // R2: log(LOC) outward spikes
            const r2Tip = R.r2In + (R.r2Out - R.r2In) * clamp(lf.logLoc / L.maxLogLoc, 0.08, 1);
            ctx.strokeStyle = axisCol; ctx.lineWidth = L.leaves.length > 100 ? 1.4 : 2.1;
            ctx.beginPath(); ctx.moveTo(L.cx + cos * R.r2In, L.cy + sin * R.r2In); ctx.lineTo(L.cx + cos * r2Tip, L.cy + sin * r2Tip); ctx.stroke();
            // R3: Symbol Density ticks
            if (lf.symCount > 0) {
              const r3Tip = R.r3In + (R.r3Out - R.r3In) * Math.max(0.18, clamp(lf.symDensity / L.maxSymDensity, 0, 1));
              ctx.strokeStyle = pal.isDark ? "#2ec9d6" : "#00838f"; ctx.lineWidth = L.leaves.length > 100 ? 1.15 : 1.7;
              ctx.beginPath(); ctx.moveTo(L.cx + cos * R.r3In, L.cy + sin * R.r3In); ctx.lineTo(L.cx + cos * r3Tip, L.cy + sin * r3Tip); ctx.stroke();
            }
            // R4: Coupling Heat (inCode + outCode) band
            const cf = lf.coupling / L.maxCoupling, tier = lf.coupling <= 0 ? 0 : cf >= 0.75 ? 4 : cf >= 0.45 ? 3 : cf >= 0.2 ? 2 : 1;
            drawAnnularWedge(ctx, L.cx, L.cy, R.r4In, R.r4Out, a0, a1, tier === 0 ? VC.hexWithAlpha(pal.borderSubtle, 0.45) : cRamp[tier], pal.bg, 0.35);
            // R5: Churn / Cycle / Monolith outer beacons
            if (lf.commits > 0) {
              const r5Tip = R.r5In + (R.r5Out - R.r5In) * clamp(lf.commits / L.maxCommits, 0.18, 1) * 0.65;
              ctx.strokeStyle = VC.hexWithAlpha(churnCol, 0.75); ctx.lineWidth = 1.25;
              ctx.beginPath(); ctx.moveTo(L.cx + cos * R.r5In, L.cy + sin * R.r5In); ctx.lineTo(L.cx + cos * r5Tip, L.cy + sin * r5Tip); ctx.stroke();
            }
            const isDanger = L.idx.piercingIdx.has(lf.file.i) || Number(lf.file.cycCode) === 1 || L.idx.codeCycleIdx.has(lf.file.i);
            if (isDanger || lf.file.isMonolith) {
              const bR = (R.r5In + R.r5Out) * 0.52;
              ctx.fillStyle = isDanger ? pierceCol : monoCol;
              ctx.beginPath(); ctx.arc(L.cx + cos * bR, L.cy + sin * bR, isDanger ? 2.6 : 2.1, 0, TAU); ctx.fill();
            }
          } finally { ctx.restore(); }
        }

        if (L.isWide && L.leftBox) {
          const lb = L.leftBox;
          VC.drawCrispRect(ctx, lb.x, lb.y, lb.w, lb.h, { fillStyle: pal.surfaceRaised, strokeStyle: pal.borderStrong, lineWidth: 1 });
          drawTxt(VC, ctx, "RING KEY (R1–R5)", lb.x + 8, lb.y + 7, lb.w - 16, `${pal.weightBold || 700} 8.5px ${pal.fontSans}`, pal.textMuted);
          ctx.fillStyle = pal.borderSubtle; ctx.fillRect(lb.x + 6, lb.y + 20, lb.w - 12, 0.75);
          const keys = [["R1", "Family / Active Axis", pal.accent], ["R2", "log(LOC) Spikes", pal.isDark ? "#5caef3" : "#0277bd"], ["R3", "Symbol Density Ticks", pal.isDark ? "#2ec9d6" : "#00838f"], ["R4", "Coupling Heat Band", cRamp[3]], ["R5", "Churn / Cycle / Mono", pierceCol]];
          let ky = lb.y + 27;
          for (const [tag, desc, c] of keys) { ctx.fillStyle = c; ctx.fillRect(lb.x + 8, ky + 2, 7, 7); drawTxt(VC, ctx, `${tag} · ${desc}`, lb.x + 19, ky, lb.w - 25, `${pal.weightMedium || 550} 8px ${pal.fontSans}`, pal.text); ky += 19; }
          ctx.fillStyle = pal.borderSubtle; ctx.fillRect(lb.x + 6, ky + 2, lb.w - 12, 0.75); ky += 8;
          for (const [lbl, c] of [["Inbound chord", pal.isDark ? "#4fd18e" : "#157a4c"], ["Outbound chord", monoCol], ["Private piercing", pierceCol]]) {
            ctx.fillStyle = c; ctx.fillRect(lb.x + 8, ky + 3, 9, 2.5); drawTxt(VC, ctx, lbl, lb.x + 21, ky, lb.w - 27, `${pal.weightMedium || 550} 7.5px ${pal.fontSans}`, pal.textMeta); ky += 13;
          }
          drawWedgeProfileBox(ctx, L, null, pal);
        }
      },
      paintOverlay(ctx, L, hover, rawPal) {
        if (!L.leaves.length || !hover || !hover.file) return;
        const pal = normPal(rawPal), hovLeaf = L.leafByIdx.get(hover.file.i); if (!hovLeaf) return;
        const R = L.radii, inCol = pal.isDark ? "#4fd18e" : "#157a4c", outCol = pal.isDark ? "#f3a74d" : "#c46d12", pierceCol = pal.isDark ? "#f27468" : "#c93b2b";
        const sub = L.subByKey.get(hovLeaf.subKey);
        if (sub) {
          const sCol = VC.hoverColor(subColor(sub.id, L.idx, pal.isDark), pal.isDark);
          ctx.save();
          try {
            ctx.strokeStyle = sCol; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.arc(L.cx, L.cy, Math.max(1, R.r5Out + 3.5), sub.a0, sub.a1, false); ctx.stroke();
            ctx.strokeStyle = VC.hexWithAlpha(sCol, 0.75); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(L.cx, L.cy, Math.max(1, R.rSub), sub.a0, sub.a1, false); ctx.stroke();
          } finally { ctx.restore(); }
        }
        const drawChords = (edges, isOut) => {
          let drawn = 0;
          for (const e of edges) {
            if (drawn >= 32) break;
            const other = L.leafByIdx.get(isOut ? e.t : e.f); if (!other) continue;
            const isP = !!e.privatePiercing, col = isP ? pierceCol : (isOut ? outCol : inCol);
            const cpx = L.cx + ((hovLeaf.lx + other.lx) * 0.5 - L.cx) * 0.28, cpy = L.cy + ((hovLeaf.ly + other.ly) * 0.5 - L.cy) * 0.28;
            ctx.save();
            try {
              ctx.lineCap = "round";
              ctx.strokeStyle = VC.hexWithAlpha(col, isP ? 0.92 : 0.82); ctx.lineWidth = isP ? 3.6 : 3.0;
              if (isP && typeof ctx.setLineDash === "function") ctx.setLineDash([5, 3]);
              ctx.beginPath(); ctx.moveTo(hovLeaf.lx, hovLeaf.ly); ctx.quadraticCurveTo(cpx, cpy, other.lx, other.ly); ctx.stroke();
              if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
              ctx.strokeStyle = VC.hexWithAlpha(pal.bg, 0.78); ctx.lineWidth = 1.05;
              ctx.beginPath(); ctx.moveTo(hovLeaf.lx, hovLeaf.ly); ctx.quadraticCurveTo(cpx, cpy, other.lx, other.ly); ctx.stroke();
            } finally { ctx.restore(); }
            drawAnnularWedge(ctx, L.cx, L.cy, R.r1In, R.r1Out, other.a0, other.a1, VC.hexWithAlpha(col, 0.28), col, 1.5);
            drawn++;
          }
        };
        drawChords(L.idx.codeInByIdx.get(hovLeaf.file.i) || [], false);
        drawChords(L.idx.codeOutByIdx.get(hovLeaf.file.i) || [], true);

        const hCol = VC.hoverColor(resolveFileColor(hovLeaf.file, L.colorAxis, pal.isDark, L.dossier), pal.isDark);
        drawAnnularWedge(ctx, L.cx, L.cy, R.rLeaf, R.r5Out, hovLeaf.a0, hovLeaf.a1, VC.hexWithAlpha(hCol, pal.isDark ? 0.24 : 0.16), hCol, 2);
        if (L.isWide) drawWedgeProfileBox(ctx, L, hovLeaf, pal);
        else VC.drawPill(ctx, 10, L.h - 24, Math.min(L.w - 20, 320), 17, { radius: 3, fillStyle: pal.surfaceRaised, strokeStyle: hCol, label: `${hovLeaf.file.name} · ${fmtLoc(hovLeaf.file.loc)} LOC · ${hovLeaf.symCount} sym · ↓${hovLeaf.file.inCode || 0} ↑${hovLeaf.file.outCode || 0}`, font: `${pal.weightMedium || 550} 8.5px ${pal.fontSans}`, textColor: pal.text, padX: 6 });
      },
      hitTest(L, x, y) {
        if (!L || !L.leaves.length || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        const dx = x - L.cx, dy = y - L.cy, dist = Math.hypot(dx, dy);
        if (dist < L.radii.rLeaf * 0.88 || dist > L.outerR + 8) return null;
        let ang = Math.atan2(dy, dx) + HALF_PI;
        while (ang < 0) ang += TAU; while (ang >= TAU) ang -= TAU;
        for (const lf of L.leaves) if (ang >= lf.na0 && ang <= lf.na1) return { type: "file", file: lf.file, x: lf.rx, y: lf.ry };
        for (const lf of L.leaves) if (ang >= lf.na0 - 0.004 && ang <= lf.na1 + 0.004) return { type: "file", file: lf.file, x: lf.rx, y: lf.ry };
        return null;
      },
    };
  }

  const VizzDossierPlatesLensesB = Object.freeze({ makeKaryotypeGenomePlate, makeItolRadialTreePlate, resolveFileColor });
  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierPlatesLensesB;
  if (typeof window !== "undefined") window.VizzDossierPlatesLensesB = VizzDossierPlatesLensesB;
})();
