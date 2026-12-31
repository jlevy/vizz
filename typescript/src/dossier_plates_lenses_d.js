// Dossier Canvas2D Alternate Lens Plates (Module D) — Layer 5 (`vz-q2uz`)
// Band 5: Architectural Vertebral Spine & Category Ribs (`vertebral_spine`)
// Band 6: Temporal Evolution Chronicle: Spatial Enclave Growth Field (`chronicle_strata`)
// Pure ES2020 UMD/CJS module (`window.VizzDossierPlatesLensesD` / `module.exports`), zero runtime deps.
(function () {
  "use strict";

  const POSTURE_COLORS = Object.freeze({
    light: Object.freeze({ "essential-core": "#157a4c", "clean-piercing": "#007e8c", "possible-accidental": "#c45d14", "boundary-friction": "#c93b2b", "transitional-overlap": "#6b57c7", "verification-gap": "#a66d08", "structural-note": "#4e647a" }),
    dark: Object.freeze({ "essential-core": "#4fd18e", "clean-piercing": "#2ec9d6", "possible-accidental": "#f3a74d", "boundary-friction": "#f27468", "transitional-overlap": "#b493f5", "verification-gap": "#e6b84c", "structural-note": "#8fa8c2" }),
  });
  const ROLE_COLORS = Object.freeze({
    light: Object.freeze({ "authored-source": "#0285d5", test: "#9055ce", doc: "#0070b6", "config-ci": "#cc5121", fixture: "#00999c", "generated-harness": "#6d767e", data: "#00838f" }),
    dark: Object.freeze({ "authored-source": "#5caef3", test: "#b386ec", doc: "#2c98eb", "config-ci": "#ed845f", fixture: "#00c6ca", "generated-harness": "#a4acb7", data: "#2ec9d6" }),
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
  // Symbol-DNA bins: 1=type/struct teal, 2=fn/method blue, 3=const/var amber, 4=mod/import violet, 5=test/doc emerald
  const BAR_COLORS = Object.freeze({
    light: Object.freeze({ 1: "#00838f", 2: "#0277bd", 3: "#c46d12", 4: "#7c54c7", 5: "#157a4c" }),
    dark: Object.freeze({ 1: "#2ec9d6", 2: "#5caef3", 3: "#f3a74d", 4: "#b493f5", 5: "#4fd18e" }),
  });
  const RE_TYPE = /^(class|struct|interface|trait|enum|type|type_alias|union|protocol)$/i;
  const RE_FN = /^(function|fn|def|macro|constructor|method|impl_method|member_function)$/i;
  const RE_CONST = /^(const|constant|static|var|variable|let|field|property|attr|enum_member)$/i;
  const RE_MOD = /^(mod|module|import|namespace|package|use|export|impl)$/i;
  const RE_TDOC = /^(test|doc|heading|section)$/i;
  const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
  const TAU = Math.PI * 2;

  const _dossierIdx = new WeakMap(), _objIds = new WeakMap();
  let _nextObjId = 1;

  const fin = (v, fb) => (typeof v === "number" && Number.isFinite(v) ? v : fb);
  const clamp = (v, lo, hi) => (!Number.isFinite(v) ? lo : v < lo ? lo : v > hi ? hi : v);
  const unwrapD = (raw) => (raw && raw.dossier && typeof raw.dossier === "object" ? raw.dossier : raw && typeof raw === "object" ? raw : {});
  const familyHex = (f, d, fb) => (f && (d ? f.colorDark || f.colorLight : f.colorLight || f.colorDark)) || fb;
  const postureHex = (p, d) => POSTURE_COLORS[d ? "dark" : "light"][p] || POSTURE_COLORS[d ? "dark" : "light"]["structural-note"];
  const fmtLoc = (n) => {
    const v = Number(n) || 0;
    return v >= 1000000 ? `${(v / 1000000).toFixed(1)}M` : v >= 10000 ? `${(v / 1000).toFixed(0)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v));
  };
  const fmtCount = (n) => {
    const v = Math.round(Number(n) || 0);
    return v >= 10000 ? `${(v / 1000).toFixed(1)}k` : String(v);
  };
  const objId = (o) => {
    if (!o || typeof o !== "object") return 0;
    let id = _objIds.get(o);
    if (!id) _objIds.set(o, (id = _nextObjId++));
    return id;
  };
  const strHash = (s) => {
    const x = String(s || "");
    let h = 2166136261;
    for (let i = 0; i < x.length; i++) {
      h ^= x.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };
  const normTs = (ts) => {
    if (ts == null || ts === "") return 0;
    const n = Number(ts);
    return !Number.isFinite(n) || n <= 0 ? 0 : (n > 1e12 ? n / 1000 : n);
  };
  const normCutoff = (ts) => {
    const n = normTs(ts);
    return n > 0 ? n : null;
  };
  const fileBornTs = (f) => {
    if (!f) return 0;
    const b = normTs(f.bornTs);
    return b > 0 ? b : normTs(f.modTs);
  };
  const fileModTs = (f) => (f ? normTs(f.modTs) : 0);
  const isPostCutoff = (f, c) => {
    if (c == null || !f) return false;
    const b = fileBornTs(f);
    return b > 0 && b > c;
  };
  const formatDateIso = (ts) => {
    const n = normTs(ts);
    if (!n) return "Latest";
    try { return new Date(n * 1000).toISOString().slice(0, 10); }
    catch (_err) { return "Latest"; }
  };
  const normLayers = (st) => Object.assign(
    { "static-import": true, "cjs-facade": true, "browser-global": true, "build-seam": true, "doc-link": false },
    (st && (st.layers || st.edgeLayers)) || {}
  );
  const resolveHoverAnnId = (h) => (!h || typeof h !== "object"
    ? null
    : h.type === "annotation"
      ? ((h.annotation && h.annotation.id) || h.id || h.annotationId || null)
      : (h.hoveredAnnotationId || (h.annotation && h.annotation.id) || h.annotationId || null));
  const symKindCode = (sm, role) => {
    const k = String((sm && sm.k) || ""), n = String((sm && sm.n) || "");
    if (role === "doc" || RE_TDOC.test(k) || (role === "test" && /^test/i.test(n))) return 5;
    return RE_TYPE.test(k) ? 1 : RE_FN.test(k) ? 2 : RE_CONST.test(k) ? 3 : RE_MOD.test(k) ? 4 : 2;
  };

  // Zero-allocation bounded O(N * K) top-K insertion into parallel (items, scores) arrays.
  function insertTopK(items, scores, item, score, limit) {
    if (limit <= 0) return;
    const len = items.length;
    if (len >= limit && score <= scores[len - 1]) return;
    let pos = len < limit ? len : limit - 1;
    if (len < limit) { items.push(item); scores.push(score); }
    else { items[pos] = item; scores[pos] = score; }
    while (pos > 0 && scores[pos - 1] < score) {
      items[pos] = items[pos - 1]; scores[pos] = scores[pos - 1];
      items[pos - 1] = item; scores[pos - 1] = score;
      pos -= 1;
    }
  }

  function getDossierIdx(dossier) {
    if (!dossier || typeof dossier !== "object") {
      return {
        pkgById: new Map(), pkgColorIdx: new Map(), roleById: new Map(),
        pathToAnn: new Map(), pathToAnnIds: new Map(), annById: new Map(),
        piercingIdx: new Set(), codeCycleIdx: new Set(), unwiredPaths: new Set(),
        files: [], bornArr: new Float64Array(0), modArr: new Float64Array(0),
        locArr: new Float64Array(0), logLocArr: new Float32Array(0), isLeftArr: new Uint8Array(0),
        pkgIdArr: [], pkgSlotArr: new Int32Array(0), pkgIds: [], pkgSlotById: new Map(),
        getSlot: () => -1, nowTs: 0, minTs: 0, maxTs: 0, _fLen: 0, _eLen: 0, _chronFlagships: null,
      };
    }
    const rawFiles = Array.isArray(dossier.files) ? dossier.files : [];
    const codeEdges = (dossier.edges && Array.isArray(dossier.edges.code)) ? dossier.edges.code : [];
    let idx = _dossierIdx.get(dossier);
    if (idx && idx._fLen === rawFiles.length && idx._eLen === codeEdges.length) return idx;

    const pkgById = new Map(), pkgColorIdx = new Map(), roleById = new Map();
    const pathToAnn = new Map(), pathToAnnIds = new Map(), annById = new Map();
    const piercingIdx = new Set(), codeCycleIdx = new Set(), unwiredPaths = new Set();
    const pkgs = Array.isArray(dossier.packages) ? dossier.packages : [];
    for (let i = 0; i < pkgs.length; i++) {
      if (pkgs[i] && pkgs[i].id) {
        pkgById.set(pkgs[i].id, pkgs[i]);
        pkgColorIdx.set(pkgs[i].id, i);
      }
    }
    const roles = Array.isArray(dossier.roles) ? dossier.roles : [];
    for (let i = 0; i < roles.length; i++) {
      if (roles[i] && roles[i].id) roleById.set(roles[i].id, roles[i]);
    }
    const anns = Array.isArray(dossier.annotations) ? dossier.annotations : [];
    for (let i = 0; i < anns.length; i++) {
      const ann = anns[i];
      if (!ann || !ann.id) continue;
      const entry = { ann, num: i + 1 };
      annById.set(ann.id, entry);
      const tgs = Array.isArray(ann.targets) ? ann.targets : [];
      for (let j = 0; j < tgs.length; j++) {
        const tp = tgs[j];
        if (!tp) continue;
        if (!pathToAnn.has(tp)) pathToAnn.set(tp, entry);
        let ids = pathToAnnIds.get(tp);
        if (!ids) pathToAnnIds.set(tp, (ids = new Set()));
        ids.add(ann.id);
      }
    }
    for (let i = 0; i < codeEdges.length; i++) {
      const e = codeEdges[i];
      if (!e) continue;
      if (e.privatePiercing) { piercingIdx.add(e.f); piercingIdx.add(e.t); }
      if (Number(e.cyc) === 1) { codeCycleIdx.add(e.f); codeCycleIdx.add(e.t); }
    }
    const unwired = (dossier.complexityAudit && Array.isArray(dossier.complexityAudit.unwiredExports)) ? dossier.complexityAudit.unwiredExports : [];
    for (let i = 0; i < unwired.length; i++) if (unwired[i] && unwired[i].path) unwiredPaths.add(unwired[i].path);

    // Dense slot table + pre-extracted numeric timestamps for O(1) zero-alloc 20k+ layouts
    const files = [];
    let maxFileId = -1, minFileId = Infinity;
    for (let i = 0; i < rawFiles.length; i++) {
      const f = rawFiles[i];
      if (!f) continue;
      files.push(f);
      if (typeof f.i === "number" && Number.isInteger(f.i) && f.i >= 0) {
        if (f.i > maxFileId) maxFileId = f.i;
        if (f.i < minFileId) minFileId = f.i;
      }
    }
    const n = files.length;
    const bornArr = new Float64Array(n);
    const modArr = new Float64Array(n);
    const locArr = new Float64Array(n);
    const logLocArr = new Float32Array(n);
    const isLeftArr = new Uint8Array(n);
    const pkgIdArr = new Array(n);
    const pkgSlotArr = new Int32Array(n);
    const pkgIds = [];
    const pkgSlotById = new Map();
    const useDense = maxFileId >= 0 && maxFileId <= Math.max(512, n * 2 + 64);
    const slotArr = useDense ? new Int32Array(maxFileId + 1).fill(-1) : null;
    const slotMap = useDense ? null : new Map();

    let minTs = Infinity, maxTs = 0;
    for (let s = 0; s < n; s++) {
      const f = files[s];
      if (useDense) {
        if (typeof f.i === "number" && Number.isInteger(f.i) && f.i >= 0 && f.i <= maxFileId) slotArr[f.i] = s;
      } else if (f.i != null) {
        slotMap.set(f.i, s);
      }
      const b = normTs(f.bornTs), m = normTs(f.modTs);
      bornArr[s] = b > 0 ? b : m;
      modArr[s] = m;
      const loc = Math.max(0, Number(f.loc) || 0);
      locArr[s] = loc;
      logLocArr[s] = Math.log(loc + 10);
      const role = f.role || "", cat = f.category || "";
      isLeftArr[s] = (role === "authored-source" || role === "test")
        ? 1
        : (role === "doc" || role === "config-ci" || role === "fixture" || role === "generated-harness" || role === "data" || cat === "doc" || cat === "data" || cat === "config")
          ? 0
          : 1;
      const pid = String(f.packageId || f.group || "root");
      pkgIdArr[s] = pid;
      let pSlot = pkgSlotById.get(pid);
      if (pSlot === undefined) { pSlot = pkgIds.length; pkgIds.push(pid); pkgSlotById.set(pid, pSlot); }
      pkgSlotArr[s] = pSlot;
      if (b > 0) { if (b < minTs) minTs = b; if (b > maxTs) maxTs = b; }
      if (m > 0) { if (m < minTs) minTs = m; if (m > maxTs) maxTs = m; }
    }
    const getSlot = useDense
      ? (fi) => (typeof fi === "number" && fi >= 0 && fi < slotArr.length ? slotArr[fi] : -1)
      : (fi) => { const s = slotMap.get(fi); return s === undefined ? -1 : s; };

    const gh = dossier.gitHistory || {};
    const ghFirst = normTs(gh.firstCommitTs), ghLast = normTs(gh.lastCommitTs);
    if (ghFirst > 0 && ghFirst < minTs) minTs = ghFirst;
    if (ghLast > maxTs) maxTs = ghLast;
    const safeMin = Number.isFinite(minTs) ? minTs : 0;
    const recNow = dossier.recency ? normTs(dossier.recency.nowTs) : 0;
    const nowTs = recNow > 0 ? recNow : maxTs;

    idx = {
      pkgById, pkgColorIdx, roleById, pathToAnn, pathToAnnIds, annById,
      piercingIdx, codeCycleIdx, unwiredPaths,
      files, bornArr, modArr, locArr, logLocArr, isLeftArr, pkgIdArr, pkgSlotArr, pkgIds, pkgSlotById, getSlot,
      nowTs, minTs: safeMin, maxTs, _fLen: rawFiles.length, _eLen: codeEdges.length, _chronFlagships: null,
    };
    _dossierIdx.set(dossier, idx);
    return idx;
  }

  function resolveFileColor(file, axis, isDark, dossier) {
    const mode = isDark ? "dark" : "light", fb = isDark ? "#9aa3ae" : "#6d767e", key = String(axis || "filetype").toLowerCase();
    if (!file || key === "filetype" || key === "family") return familyHex(file, isDark, fb);
    const idx = getDossierIdx(dossier);
    if (key === "role") {
      const ri = idx.roleById.get(file.role);
      return ri ? familyHex(ri, isDark, fb) : ROLE_COLORS[mode][file.role] || fb;
    }
    if (key === "subsystem") {
      const sid = file.packageId || file.group || "root", a = SUBSYSTEM_COLORS[mode];
      return a[(idx.pkgColorIdx.has(sid) ? idx.pkgColorIdx.get(sid) : strHash(sid)) % a.length];
    }
    if (key === "coupling") {
      const r = COUPLING_RAMPS[mode], t = Number(file.tangleIndex) || 0, deg = (Number(file.inCode) || 0) + (Number(file.outCode) || 0);
      return t >= 16 ? r[4] : t >= 9 ? r[3] : t >= 3 || deg >= 8 ? r[2] : deg > 0 ? r[1] : r[0];
    }
    if (key === "recency" || key === "age") {
      const tiers = AGE_COLORS[mode], ts = fileModTs(file);
      if (!ts) return tiers.undated;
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
      return (file.exported || file.maturity === "production" || file.maturity === "alpha-verified") ? POSTURE_COLORS[mode]["essential-core"] : POSTURE_COLORS[mode]["structural-note"];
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

  function tintOklch(VC, hex, isDark, dL, cScale) {
    if (VC && typeof VC.hexToOklch === "function" && typeof VC.oklchToHex === "function") {
      const ok = VC.hexToOklch(hex);
      if (ok) return VC.oklchToHex(clamp(ok.L + dL, isDark ? 0.22 : 0.30, isDark ? 0.88 : 0.94), Math.max(0.015, ok.C * cScale), ok.h);
    }
    return hex;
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

  function measureTxtW(ctx, text, font) {
    ctx.save();
    try {
      ctx.font = font;
      const w = ctx.measureText(String(text || "")).width;
      return Number.isFinite(w) ? w : 0;
    } finally { ctx.restore(); }
  }

  function drawEmptyNotice(ctx, w, h, pal, msg) {
    ctx.save();
    try {
      ctx.fillStyle = pal.textMuted; ctx.font = `${pal.weightMedium || 550} 12px ${pal.fontSans}`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(msg, w * 0.5, h * 0.5);
    } finally { ctx.restore(); }
  }

  function drawReadoutPill(VC, ctx, readout, x, y, maxW, pal, stroke) {
    if (!readout || maxW <= 24) return;
    const font = `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`;
    const pw = Math.min(maxW, Math.ceil(measureTxtW(ctx, readout, font)) + 16);
    VC.drawPill(ctx, x, y, pw, 17, {
      radius: 2, fillStyle: pal.surfaceRaised, strokeStyle: stroke || pal.borderStrong,
      label: readout, font, textColor: pal.text, padX: 6,
    });
  }

  function drawLabels(VC, ctx, items, pal, placed, w, h) {
    if (!items.length) return;
    ctx.save();
    try {
      ctx.font = `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`; ctx.textBaseline = "middle"; ctx.textAlign = "left";
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const text = VC.truncateLabel(ctx, it.label, 132);
        if (!text) continue;
        const tw = Math.ceil(ctx.measureText(text).width) + 8, th = 14;
        const lx = clamp(it.x > w * 0.66 ? it.x - it.r - 5 - tw : it.x + it.r + 5, 6, Math.max(6, w - tw - 6));
        const ly = clamp(it.y - th * 0.5, 26, Math.max(26, h - th - 26));
        let collides = false;
        for (let p = 0; p < placed.length; p++) {
          const b = placed[p];
          if (lx < b.x + b.w + 3 && lx + tw + 3 > b.x && ly < b.y + b.h + 2 && ly + th + 2 > b.y) { collides = true; break; }
        }
        if (collides) continue;
        placed.push({ x: lx, y: ly, w: tw, h: th });
        VC.drawCrispRect(ctx, lx, ly, tw, th, { fillStyle: VC.hexWithAlpha(pal.surfaceRaised, 0.94), strokeStyle: it.stroke || pal.border, lineWidth: it.bold ? 1.2 : 0.8 });
        ctx.fillStyle = it.color || pal.text;
        ctx.fillText(text, lx + 4, ly + th * 0.5 + 0.3);
      }
    } finally { ctx.restore(); }
  }

  function edgeStyleMeta(e, pal, fallbackCol) {
    const isP = !!(e && e.privatePiercing);
    const isCodeCyc = !isP && e && e.k !== "doc-link" && Number(e.cyc) === 1;
    const isDocCyc = !isP && e && e.k === "doc-link" && Number(e.cyc) === 1;
    const col = (isP || isCodeCyc)
      ? (pal.isDark ? "#f27468" : "#c93b2b")
      : isDocCyc
        ? (pal.isDark ? "#b493f5" : "#7c54c7")
        : fallbackCol;
    return { isSpecial: isP || isCodeCyc || isDocCyc, col, dash: isP ? [5, 3] : (isCodeCyc || isDocCyc) ? [4, 3] : null };
  }

  function subColor(sid, idx, isDark) {
    const arr = SUBSYSTEM_COLORS[isDark ? "dark" : "light"];
    return arr[(idx.pkgColorIdx.has(sid) ? idx.pkgColorIdx.get(sid) : strHash(sid)) % arr.length];
  }

  // ── Plate 5.3 (Band 5): Architectural Vertebral Spine & Category Ribs ─────

  function makeVertebralSpinePlate(VC) {
    if (!VC) throw new Error("makeVertebralSpinePlate requires VizCanvas");

    const MAX_SPINE = 22;
    const MAX_RIB_NOTCHES = 300;
    const MAX_TAIL_NOTCHES = 60;
    const MAX_SPINAL_ARCS = 96;

    function ribSubgroupRank(f, isLeft) {
      const role = String((f && f.role) || "").toLowerCase();
      const cat = String((f && f.category) || "").toLowerCase();
      if (isLeft) return role === "test" || cat === "test" ? 1 : 0;
      return role === "doc" || cat === "doc" ? 0 : 1;
    }

    function computeSymbolDna(file) {
      const syms = Array.isArray(file && file.symbols) ? file.symbols : [];
      if (!syms.length) return null;
      const counts = [0, 0, 0, 0, 0, 0];
      let total = 0;
      const lim = Math.min(syms.length, 400);
      for (let i = 0; i < lim; i++) {
        const sm = syms[i];
        if (!sm) continue;
        counts[symKindCode(sm, file.role)] += 1;
        total += 1;
      }
      if (!total) return null;
      const segs = [];
      for (let c = 1; c <= 5; c++) if (counts[c] > 0) segs.push({ code: c, frac: counts[c] / total });
      return segs;
    }

    function drawVertebraBar(ctx, vb, pal, L, isFocus, isCoupled, strokeOverride) {
      const f = vb.file;
      const post = isPostCutoff(f, L.timeCutoffTs);
      const col = resolveFileColor(f, L.colorAxis, pal.isDark, L.dossier);
      const hCol = isFocus ? VC.hoverColor(col, pal.isDark) : col;
      const ae = !post && L.showReviewLens && f.path ? L.annMap.pathToAnn.get(f.path) : null;

      ctx.save();
      try {
        if (post && !isFocus) ctx.globalAlpha = pal.isDark ? 0.25 : 0.22;
        const fillStyle = isFocus
          ? VC.hexWithAlpha(hCol, pal.isDark ? 0.30 : 0.18)
          : isCoupled
            ? VC.hexWithAlpha(col, pal.isDark ? 0.18 : 0.11)
            : pal.surface;
        const borderCol = strokeOverride || (isFocus ? pal.text : isCoupled ? hCol : VC.hexWithAlpha(col, pal.isDark ? 0.78 : 0.72));
        VC.drawCrispRect(ctx, vb.x, vb.y, vb.w, vb.h, {
          fillStyle, strokeStyle: borderCol,
          lineWidth: isFocus ? 2 : isCoupled ? 1.45 : 1,
          dash: post ? [3, 2] : null,
        });

        if (ae && ae.ann && ae.ann.posture) {
          VC.drawCrispRect(ctx, vb.x + 1, vb.y + 1, 2.5, Math.max(2, vb.h - 2), {
            fillStyle: postureHex(ae.ann.posture, pal.isDark), lineWidth: 0,
          });
        }

        // Left & right anatomical condyle sockets
        ctx.fillStyle = isFocus ? hCol : col;
        ctx.fillRect(vb.x - 2, vb.cy - 2, 2.5, 4);
        ctx.fillRect(vb.x + vb.w - 0.5, vb.cy - 2, 2.5, 4);

        // Internal Symbol-DNA / category segments along bottom strip
        const dnaH = clamp(vb.h * 0.24, 2.2, 4.2);
        const dnaY = vb.y + vb.h - dnaH - 1;
        const dnaX = vb.x + 3.5;
        const dnaW = Math.max(4, vb.w - 7);
        const barPal = BAR_COLORS[pal.isDark ? "dark" : "light"];
        if (vb.dna && vb.dna.length > 0) {
          let sx = dnaX;
          for (let k = 0; k < vb.dna.length; k++) {
            const seg = vb.dna[k];
            const sw = k === vb.dna.length - 1 ? Math.max(1, dnaX + dnaW - sx) : Math.max(1, seg.frac * dnaW);
            ctx.fillStyle = barPal[seg.code] || col;
            ctx.fillRect(sx, dnaY, sw, dnaH);
            sx += sw;
          }
        } else {
          const roleCol = ROLE_COLORS[pal.isDark ? "dark" : "light"][f.role] || col;
          ctx.fillStyle = VC.hexWithAlpha(col, 0.72);
          ctx.fillRect(dnaX, dnaY, dnaW * 0.65, dnaH);
          ctx.fillStyle = VC.hexWithAlpha(roleCol, 0.55);
          ctx.fillRect(dnaX + dnaW * 0.65, dnaY, dnaW * 0.35, dnaH);
        }

        // Centered crisp filename
        const textY = vb.y + (vb.h - dnaH) * 0.5 + 0.3;
        drawTxt(VC, ctx, f.name || f.path || `file#${f.i}`, vb.cx, textY, Math.max(20, vb.w - 14), `${isFocus ? (pal.weightBold || 700) : (pal.weightMedium || 550)} 9px ${pal.fontSans}`, pal.text, "center", "middle");
      } finally { ctx.restore(); }
    }

    function drawRibNotch(ctx, nb, pal, L, isFocus, ringCol) {
      const col = resolveFileColor(nb.file, L.colorAxis, pal.isDark, L.dossier);
      const post = isPostCutoff(nb.file, L.timeCutoffTs);
      ctx.save();
      try {
        if (post && !isFocus) {
          ctx.globalAlpha = pal.isDark ? 0.22 : 0.20;
          if (typeof ctx.setLineDash === "function") ctx.setLineDash([2, 1.5]);
          ctx.strokeStyle = col; ctx.lineWidth = 0.9;
          ctx.strokeRect(nb.x, nb.y, nb.w, nb.h);
          return;
        }
        ctx.globalAlpha = isFocus ? 1 : 0.92;
        ctx.fillStyle = isFocus ? VC.hoverColor(col, pal.isDark) : col;
        ctx.fillRect(nb.x, nb.y, nb.w, nb.h);
        if (isFocus || ringCol) {
          ctx.strokeStyle = ringCol || pal.text;
          ctx.lineWidth = isFocus ? 1.8 : 1.1;
          ctx.strokeRect(nb.x - 0.5, nb.y - 0.5, nb.w + 1, nb.h + 1);
        }
      } finally { ctx.restore(); }
    }

    function drawSpinalCordArc(ctx, a, b, isDown, canalW, spineOuterX, col, alpha, lineWidth, dash, withArrow) {
      const spanFrac = Math.abs(b.v - a.v) / Math.max(1, a.totalV - 1);
      const bow = 8 + spanFrac * Math.max(6, canalW - 9);
      const sxA = isDown ? a.x + a.w : a.x;
      const sxB = isDown ? b.x + b.w : b.x;
      const ctrlX = isDown ? spineOuterX + bow : spineOuterX - bow;
      const ctrlY = (a.cy + b.cy) * 0.5;
      ctx.save();
      try {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = col;
        ctx.lineWidth = lineWidth;
        ctx.lineCap = "round";
        if (dash && typeof ctx.setLineDash === "function") ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.moveTo(sxA, a.cy);
        ctx.quadraticCurveTo(ctrlX, ctrlY, sxB, b.cy);
        ctx.stroke();
        if (withArrow) {
          if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
          const ang = Math.atan2(b.cy - ctrlY, sxB - ctrlX);
          const sz = clamp(lineWidth + 3.5, 4.5, 7);
          ctx.beginPath();
          ctx.moveTo(sxB, b.cy);
          ctx.lineTo(sxB - Math.cos(ang - 0.42) * sz, b.cy - Math.sin(ang - 0.42) * sz);
          ctx.lineTo(sxB - Math.cos(ang + 0.42) * sz, b.cy - Math.sin(ang + 0.42) * sz);
          ctx.closePath();
          ctx.fillStyle = col;
          ctx.fill();
        }
      } finally { ctx.restore(); }
    }

    return {
      id: "vertebral_spine",
      title: "Architectural Vertebral Spine & Category Ribs",
      category: "dependencies",
      maturity: "core",
      badge: "Band 5",
      surface: "dossier",
      order: 5.3,

      layoutKey(raw, st, dims) {
        const d = unwrapD(raw), s = st || {}, L = normLayers(s);
        const pf = String(s.packageFilter || s.selectedPackageId || "");
        const layerKey = Object.keys(L).sort().map((k) => `${k}:${L[k] ? 1 : 0}`).join(",");
        return `vspine|${objId(d)}|${layerKey}|${pf}|${s.focusedFileIdx ?? ""}|${s.showReviewLens === false ? 0 : 1}|${s.colorAxis || "filetype"}|${normCutoff(s.timeCutoffTs) ?? ""}|${fin(dims && dims.w, 0)}x${fin(dims && dims.h, 0)}`;
      },

      computeLayout(raw, st, dims) {
        const d = unwrapD(raw), s = st || {}, idx = getDossierIdx(d);
        const w = Math.max(120, fin(dims && dims.w, 800));
        const h = Math.max(120, fin(dims && dims.h, 500));
        const layers = normLayers(s);
        const pf = String(s.packageFilter || s.selectedPackageId || "");
        const files = idx.files, nFiles = files.length, getSlot = idx.getSlot;

        const baseOut = {
          w, h, dossier: d, annMap: idx, colorAxis: s.colorAxis || "filetype",
          timeCutoffTs: normCutoff(s.timeCutoffTs), showReviewLens: s.showReviewLens !== false,
          focusedFileIdx: s.focusedFileIdx != null && Number.isFinite(Number(s.focusedFileIdx)) ? Number(s.focusedFileIdx) : null,
          vertebrae: [], vertByIdx: new Map(), spinalEdges: [], ribs: [], notches: [], notchByIdx: new Map(),
          tailBox: null, tailTrays: [], outAdj: new Map(), inAdj: new Map(), activeEdgeCount: 0,
          counts: { total: 0, spine: 0, left: 0, right: 0, detached: 0, shownNotches: 0 },
          cx: w * 0.5, spineTop: 34, spineBot: h - 32, maxSpineW: 150, canalW: 28,
        };
        if (!nFiles) return baseOut;

        // O(N + E) flat typed-array graph pass (zero per-node Map/Array allocations on 20k+ repos!)
        const visMask = new Uint8Array(nFiles);
        const inDegArr = new Int32Array(nFiles);
        const outDegArr = new Int32Array(nFiles);
        for (let sIdx = 0; sIdx < nFiles; sIdx++) {
          if (!pf || idx.pkgIdArr[sIdx] === pf || files[sIdx].group === pf) visMask[sIdx] = 1;
        }

        const eo = d.edges || {};
        const codeArr = Array.isArray(eo.code) ? eo.code : [];
        const docArr = layers["doc-link"] && Array.isArray(eo.doc) ? eo.doc : [];
        const maxAct = codeArr.length + docArr.length;
        const actFrom = new Int32Array(maxAct);
        const actTo = new Int32Array(maxAct);
        const actEdge = new Array(maxAct);
        let nAct = 0;

        for (let i = 0; i < codeArr.length; i++) {
          const e = codeArr[i];
          if (!e || !layers[e.k] || e.f === e.t) continue;
          const su = getSlot(e.f), sv = getSlot(e.t);
          if (su < 0 || sv < 0) continue;
          if (pf && !visMask[su] && !visMask[sv]) continue;
          visMask[su] = 1; visMask[sv] = 1;
          outDegArr[su] += 1; inDegArr[sv] += 1;
          actFrom[nAct] = su; actTo[nAct] = sv; actEdge[nAct] = e; nAct += 1;
        }
        for (let i = 0; i < docArr.length; i++) {
          const e = docArr[i];
          if (!e || e.f === e.t) continue;
          const su = getSlot(e.f), sv = getSlot(e.t);
          if (su < 0 || sv < 0) continue;
          if (pf && !visMask[su] && !visMask[sv]) continue;
          visMask[su] = 1; visMask[sv] = 1;
          outDegArr[su] += 1; inDegArr[sv] += 1;
          actFrom[nAct] = su; actTo[nAct] = sv; actEdge[nAct] = Object.assign({}, e, { k: "doc-link" }); nAct += 1;
        }

        let visCount = 0, connCount = 0;
        for (let sIdx = 0; sIdx < nFiles; sIdx++) {
          if (!visMask[sIdx]) continue;
          visCount += 1;
          if (inDegArr[sIdx] + outDegArr[sIdx] > 0) connCount += 1;
        }
        if (!visCount) return baseOut;

        // 1. Select top <= 22 load-bearing backbone vertebrae ranked by wsiCode + inCode*3 + outCode*2
        const onlyConnected = connCount >= 4;
        const spineTarget = Math.min(MAX_SPINE, onlyConnected ? connCount : visCount);
        const spineSlots = [], spineScores = [];
        for (let sIdx = 0; sIdx < nFiles; sIdx++) {
          if (!visMask[sIdx]) continue;
          const deg = inDegArr[sIdx] + outDegArr[sIdx];
          if (onlyConnected && deg === 0) continue;
          const f = files[sIdx];
          const rankScore =
            (Number(f.wsiCode) || 0) +
            (Number(f.inCode) || 0) * 3 +
            (Number(f.outCode) || 0) * 2 +
            (inDegArr[sIdx] * 3 + outDegArr[sIdx] * 2) * 0.25 +
            idx.logLocArr[sIdx] * 0.065 +
            (f.role === "authored-source" ? 0.4 : 0);
          insertTopK(spineSlots, spineScores, sIdx, rankScore, spineTarget);
        }
        // Order top-to-bottom: orchestrators (highest layerCode / out-ratio) down to deepest bedrock (layerCode 0)
        spineSlots.sort((sa, sb) => {
          const a = files[sa], b = files[sb];
          const la = Number(a.layerCode) || 0, lb = Number(b.layerCode) || 0;
          if (lb !== la) return lb - la;
          const aIn = Number(a.inCode) || 0, aOut = Number(a.outCode) || 0;
          const bIn = Number(b.inCode) || 0, bOut = Number(b.outCode) || 0;
          const ra = aOut / (aIn + aOut + 1), rb = bOut / (bIn + bOut + 1);
          if (Math.abs(rb - ra) > 0.04) return rb - ra;
          const rka = (Number(a.wsiCode) || 0) + aIn * 3 + aOut * 2;
          const rkb = (Number(b.wsiCode) || 0) + bIn * 3 + bOut * 2;
          if (rkb !== rka) return rkb - rka;
          return idx.locArr[sb] - idx.locArr[sa] || String(a.path || "").localeCompare(String(b.path || ""));
        });

        const nSpine = spineSlots.length;
        const spineOfSlot = new Int32Array(nFiles).fill(-1);
        const spineBonus = new Float32Array(nSpine);
        let maxLogLoc = 1;
        for (let v = 0; v < nSpine; v++) {
          const sl = spineSlots[v];
          spineOfSlot[sl] = v;
          const f = files[sl];
          spineBonus[v] = (Number(f.inCode) || 0) * 2 + (Number(f.outCode) || 0);
          const ll = Math.log(idx.locArr[sl] + 10);
          if (ll > maxLogLoc) maxLogLoc = ll;
        }

        // 2. O(E) edge-scan anchoring into flat typed arrays (no giant adjacency lists!)
        const anchorV = new Int32Array(nFiles).fill(-1);
        const anchorHop = new Int8Array(nFiles).fill(99);
        const anchorWt = new Float32Array(nFiles);
        for (let v = 0; v < nSpine; v++) anchorHop[spineSlots[v]] = 0;

        // Pass 1: direct edge to spine vertebra + collect top spinal-cord arcs
        const spinalEdges = [], spinalScores = [];
        for (let i = 0; i < nAct; i++) {
          const su = actFrom[i], sv = actTo[i], e = actEdge[i];
          const va = spineOfSlot[su], vb = spineOfSlot[sv];
          if (va >= 0 && vb >= 0) {
            if (va !== vb) {
              const sc = (e.privatePiercing ? 10000 : 0) + (Number(e.cyc) === 1 ? 5000 : 0) + Math.abs(vb - va) * 10;
              insertTopK(spinalEdges, spinalScores, { e, va, vb }, sc, MAX_SPINAL_ARCS);
            }
            continue;
          }
          if (va >= 0) {
            const sc = (e.privatePiercing ? 500 : 100) + spineBonus[va];
            if (sc > anchorWt[sv]) { anchorWt[sv] = sc; anchorV[sv] = va; anchorHop[sv] = 1; }
          } else if (vb >= 0) {
            const sc = (e.privatePiercing ? 500 : 100) + spineBonus[vb];
            if (sc > anchorWt[su]) { anchorWt[su] = sc; anchorV[su] = vb; anchorHop[su] = 1; }
          }
        }

        // Pass 2: 2-hop edge-scan propagation for indirect connected files
        for (let step = 2; step <= 3; step++) {
          const prev = step - 1;
          let changed = false;
          for (let i = 0; i < nAct; i++) {
            const su = actFrom[i], sv = actTo[i];
            if (anchorHop[su] === prev && anchorHop[sv] > step) {
              const wv = anchorWt[su] * 0.5;
              if (wv > anchorWt[sv]) { anchorWt[sv] = wv; anchorV[sv] = anchorV[su]; anchorHop[sv] = step; changed = true; }
            } else if (anchorHop[sv] === prev && anchorHop[su] > step) {
              const wv = anchorWt[sv] * 0.5;
              if (wv > anchorWt[su]) { anchorWt[su] = wv; anchorV[su] = anchorV[sv]; anchorHop[su] = step; changed = true; }
            }
          }
          if (!changed) break;
        }

        // Bucket files into Left/Right ribs + Detached tail
        const pkgCounts = new Int32Array(idx.pkgIds.length);
        const pkgSlotArr = idx.pkgSlotArr;
        const ribsLeftRaw = Array.from({ length: nSpine }, () => []);
        const ribsRightRaw = Array.from({ length: nSpine }, () => []);
        const detachedLeftRaw = [], detachedRightRaw = [];
        let leftTotal = 0, rightTotal = 0;

        const isLeftArr = idx.isLeftArr;
        for (let sIdx = 0; sIdx < nFiles; sIdx++) {
          if (!visMask[sIdx] || spineOfSlot[sIdx] >= 0) continue;
          const f = files[sIdx];
          const pSlot = pkgSlotArr[sIdx];
          pkgCounts[pSlot] += 1;
          const left = isLeftArr[sIdx] === 1;
          if (inDegArr[sIdx] + outDegArr[sIdx] === 0) {
            if (left) detachedLeftRaw.push(sIdx);
            else detachedRightRaw.push(sIdx);
            continue;
          }
          let v = anchorV[sIdx];
          if (v < 0) {
            const fl = Number(f.layerCode) || 0;
            let bestV = 0, bestDiff = Infinity;
            for (let k = 0; k < nSpine; k++) {
              const svSlot = spineSlots[k];
              const samePkg = pkgSlotArr[svSlot] === pSlot ? 0 : 10;
              const diff = samePkg + Math.abs((Number(files[svSlot].layerCode) || 0) - fl);
              if (diff < bestDiff) { bestDiff = diff; bestV = k; }
            }
            v = bestV;
            anchorV[sIdx] = v;
            anchorHop[sIdx] = 9;
          }
          if (left) { ribsLeftRaw[v].push(sIdx); leftTotal += 1; }
          else { ribsRightRaw[v].push(sIdx); rightTotal += 1; }
        }

        // 3. Layout geometry
        const padX = 14, headerH = 28;
        const detachedTotal = detachedLeftRaw.length + detachedRightRaw.length;
        const tailH = detachedTotal > 0 ? 44 : 22;
        const spineTop = headerH + 6;
        const spineBot = Math.max(spineTop + 72, h - tailH - 10);
        const spineH = spineBot - spineTop;

        const cx = Math.round(w * 0.5);
        const maxSpineW = clamp(Math.round(w * 0.21), 116, 208);
        const minSpineW = Math.round(maxSpineW * 0.62);
        const canalW = clamp(Math.round(w * 0.036), 20, 42);
        const wingLeftStart = cx - Math.round(maxSpineW * 0.5) - canalW;
        const wingRightStart = cx + Math.round(maxSpineW * 0.5) + canalW;
        const wingAvail = Math.max(44, wingLeftStart - padX - 4);
        const rowStep = spineH / Math.max(1, nSpine);
        const vertH = clamp(rowStep - 2.6, 10.5, 19);

        const vertebrae = [], vertByIdx = new Map();
        const renderedSlots = new Uint8Array(nFiles);
        for (let v = 0; v < nSpine; v++) {
          const sl = spineSlots[v], f = files[sl];
          renderedSlots[sl] = 1;
          const cy = spineTop + (v + 0.5) * rowStep;
          const frac = clamp(Math.log(idx.locArr[sl] + 10) / maxLogLoc, 0, 1);
          const vw = minSpineW + frac * (maxSpineW - minSpineW);
          const vx = cx - vw * 0.5, vy = cy - vertH * 0.5;
          const vb = {
            v, totalV: nSpine, file: f, x: vx, y: vy, w: vw, h: vertH, cx, cy,
            inDeg: inDegArr[sl], outDeg: outDegArr[sl], dna: computeSymbolDna(f),
          };
          vertebrae.push(vb);
          vertByIdx.set(f.i, vb);
        }

        // 4. Cap & place Left/Right rib notches cleanly (<= MAX_RIB_NOTCHES total)
        let maxRibCount = 1, sqrtSum = 0;
        const activeRibSpecs = [];
        for (let v = 0; v < nSpine; v++) {
          if (ribsLeftRaw[v].length > 0) {
            if (ribsLeftRaw[v].length > maxRibCount) maxRibCount = ribsLeftRaw[v].length;
            const sq = Math.sqrt(ribsLeftRaw[v].length);
            sqrtSum += sq;
            activeRibSpecs.push({ v, dir: -1, raw: ribsLeftRaw[v], sq });
          }
          if (ribsRightRaw[v].length > 0) {
            if (ribsRightRaw[v].length > maxRibCount) maxRibCount = ribsRightRaw[v].length;
            const sq = Math.sqrt(ribsRightRaw[v].length);
            sqrtSum += sq;
            activeRibSpecs.push({ v, dir: 1, raw: ribsRightRaw[v], sq });
          }
        }
        const totalAttached = leftTotal + rightTotal;
        const ribs = [], notches = [], notchByIdx = new Map();

        const pickRibItems = (rawSlots, quota, isLeft) => {
          let keptSlots;
          if (rawSlots.length <= quota) {
            keptSlots = rawSlots.slice();
          } else {
            const topItems = [], topScores = [];
            for (let i = 0; i < rawSlots.length; i++) {
              const sl = rawSlots[i];
              const hop = anchorHop[sl];
              const deg = inDegArr[sl] + outDegArr[sl];
              const sc = (hop === 1 ? 5000 : hop === 2 ? 1500 : 200) + deg * 25 + idx.logLocArr[sl] * 26;
              insertTopK(topItems, topScores, sl, sc, quota);
            }
            keptSlots = topItems;
          }
          keptSlots.sort((sa, sb) => {
            const a = files[sa], b = files[sb];
            const ra = ribSubgroupRank(a, isLeft), rb = ribSubgroupRank(b, isLeft);
            if (ra !== rb) return ra - rb;
            if (isLeft && ra === 0) {
              const psa = pkgSlotArr[sa], psb = pkgSlotArr[sb];
              if (psa !== psb) return (pkgCounts[psb] - pkgCounts[psa]) || idx.pkgIdArr[sa].localeCompare(idx.pkgIdArr[sb]);
            }
            if (anchorHop[sa] !== anchorHop[sb]) return anchorHop[sa] - anchorHop[sb];
            return idx.locArr[sb] - idx.locArr[sa] || String(a.path || "").localeCompare(String(b.path || ""));
          });
          return keptSlots;
        };

        const labelPad = clamp(Math.round(wingAvail * 0.24), 34, 58);
        const maxRibLen = Math.max(24, wingAvail - labelPad);
        let maxRibLogLoc = 1;
        const keptSpecs = [];
        for (let i = 0; i < activeRibSpecs.length; i++) {
          const sp = activeRibSpecs[i];
          const quota = totalAttached <= MAX_RIB_NOTCHES
            ? sp.raw.length
            : Math.max(1, Math.min(sp.raw.length, Math.floor((sp.sq / Math.max(1e-6, sqrtSum)) * MAX_RIB_NOTCHES)));
          const kept = pickRibItems(sp.raw, quota, sp.dir < 0);
          for (let j = 0; j < kept.length; j++) {
            const ll = Math.log(idx.locArr[kept[j]] + 10);
            if (ll > maxRibLogLoc) maxRibLogLoc = ll;
          }
          keptSpecs.push({ v: sp.v, dir: sp.dir, totalCount: sp.raw.length, kept });
        }

        for (let i = 0; i < keptSpecs.length; i++) {
          const sp = keptSpecs[i];
          const vb = vertebrae[sp.v];
          const rootX = sp.dir < 0 ? wingLeftStart : wingRightStart;
          const socketX = sp.dir < 0 ? vb.x : vb.x + vb.w;
          const ribLen = clamp((Math.sqrt(sp.totalCount) / Math.sqrt(maxRibCount)) * maxRibLen, 22, maxRibLen);
          const tipX = rootX + sp.dir * ribLen;
          const archY = Math.min(4.2, ribLen * 0.012);
          const baseHalf = Math.min(vertH * 0.38, 2.2 + Math.log2(sp.totalCount + 1) * 0.62);
          const tipHalf = 1.1;

          const domMap = new Map();
          for (let j = 0; j < sp.kept.length; j++) {
            const sl = sp.kept[j], f = files[sl];
            const k = sp.dir < 0 ? (f.role === "test" ? "tests" : idx.pkgIdArr[sl]) : (f.role === "doc" ? "docs" : (f.role || "config"));
            domMap.set(k, (domMap.get(k) || 0) + 1);
          }
          let domKey = "", domC = 0;
          for (const [k, c] of domMap.entries()) if (c > domC) { domC = c; domKey = k; }

          const tracks = sp.kept.length > 36 ? 2 : 1;
          const perTrack = Math.max(1, Math.ceil(sp.kept.length / tracks));
          const slotW = ribLen / perTrack;
          const notchW = clamp(slotW - 1.1, 1.8, 5.4);
          const trackSpan = Math.min(vertH - 2.5, tracks === 1 ? Math.min(9, baseHalf * 2.1) : Math.min(12.5, vertH - 3));

          ribs.push({
            v: sp.v, dir: sp.dir, rootX, socketX, tipX, cy: vb.cy, ribLen, archY, baseHalf, tipHalf,
            totalCount: sp.totalCount, shownCount: sp.kept.length, domKey,
            tag: sp.totalCount >= 3 && domKey ? `${fmtCount(sp.totalCount)} · ${domKey}` : fmtCount(sp.totalCount),
          });

          for (let fi = 0; fi < sp.kept.length; fi++) {
            const sl = sp.kept[fi], f = files[sl];
            renderedSlots[sl] = 1;
            const tr = fi % tracks, ci = Math.floor(fi / tracks);
            const frac = (ci + 0.5) / perTrack;
            const nx = rootX + sp.dir * (frac * ribLen);
            const archOff = -4 * frac * (1 - frac) * archY;
            const locRatio = clamp(Math.log(idx.locArr[sl] + 10) / maxRibLogLoc, 0.25, 1);
            const maxNh = tracks === 1 ? Math.max(4, trackSpan) : Math.max(3, trackSpan * 0.5 - 0.8);
            const nh = clamp(maxNh * (0.52 + 0.48 * locRatio), 3, maxNh);
            const trackOff = tracks === 1 ? 0 : ((tr === 0 ? -0.5 : 0.5) * (trackSpan - nh));
            const ny = vb.cy + archOff + trackOff;
            const rec = {
              file: f, v: sp.v, dir: sp.dir, isTail: false, hop: anchorHop[sl],
              inDeg: inDegArr[sl], outDeg: outDegArr[sl],
              x: nx - notchW * 0.5, y: ny - nh * 0.5, w: notchW, h: nh, cx: nx, cy: ny,
            };
            notches.push(rec);
            notchByIdx.set(f.i, rec);
          }
        }

        // 5. Bottom tail rib for unattached 0-edge isolated files (<= MAX_TAIL_NOTCHES)
        const tailY = spineBot + 10;
        let tailBox = null;
        const tailTrays = [];
        if (detachedTotal > 0) {
          const boxH = Math.max(22, h - tailY - 8);
          const tailMidY = tailY + boxH * 0.5;
          const badgeW = maxSpineW;
          const bx0 = cx - badgeW * 0.5;
          tailBox = { x: bx0, y: tailY + 2, w: badgeW, h: Math.max(16, boxH - 4), midY: tailMidY, total: detachedTotal };

          const leftQuota = detachedLeftRaw.length > 0
            ? Math.max(1, Math.min(detachedLeftRaw.length, Math.round((detachedLeftRaw.length / detachedTotal) * MAX_TAIL_NOTCHES)))
            : 0;
          const rightQuota = detachedRightRaw.length > 0
            ? Math.max(1, Math.min(detachedRightRaw.length, MAX_TAIL_NOTCHES - leftQuota))
            : 0;

          const buildTailWing = (rawSlots, quota, dir) => {
            if (!rawSlots.length || quota <= 0) return;
            const kept = [], kScores = [];
            for (let i = 0; i < rawSlots.length; i++) insertTopK(kept, kScores, rawSlots[i], idx.locArr[rawSlots[i]], quota);
            const startX = dir < 0 ? bx0 - 10 : bx0 + badgeW + 10;
            const trayW = Math.max(36, (dir < 0 ? startX - padX : w - padX - startX) - 4);
            const rx = dir < 0 ? startX - trayW : startX;
            const trayH = Math.max(16, boxH - 4);
            tailTrays.push({ dir, x: rx, y: tailY + 2, w: trayW, h: trayH, total: rawSlots.length, shown: kept.length });
            const tracks = kept.length > 24 ? 2 : 1;
            const perTrack = Math.max(1, Math.ceil(kept.length / tracks));
            const innerW = Math.max(16, trayW - 10);
            const stepX = innerW / perTrack;
            const nw = clamp(stepX - 1, 1.8, 5);
            const nh = clamp((trayH - 8) / tracks - 1, 3, 6.5);
            for (let i = 0; i < kept.length; i++) {
              const sl = kept[i], f = files[sl];
              renderedSlots[sl] = 1;
              const tr = i % tracks, ci = Math.floor(i / tracks);
              const nx = (dir < 0 ? startX - 5 : startX + 5) + dir * ((ci + 0.5) * stepX);
              const ny = tailMidY + (tracks === 1 ? 0 : (tr === 0 ? -0.5 : 0.5) * (trayH - 10 - nh));
              const rec = {
                file: f, v: -1, dir, isTail: true, hop: 99, inDeg: 0, outDeg: 0,
                x: nx - nw * 0.5, y: ny - nh * 0.5, w: nw, h: nh, cx: nx, cy: ny,
              };
              notches.push(rec);
              notchByIdx.set(f.i, rec);
            }
          };
          buildTailWing(detachedLeftRaw, leftQuota, -1);
          buildTailWing(detachedRightRaw, rightQuota, 1);
        }

        // Build compact adjacency ONLY for edges between the <= 382 rendered nodes (for instant O(1) hover overlays!)
        const outAdj = new Map(), inAdj = new Map();
        for (let i = 0; i < nAct; i++) {
          const su = actFrom[i], sv = actTo[i];
          if (!renderedSlots[su] || !renderedSlots[sv]) continue;
          const e = actEdge[i];
          let oa = outAdj.get(e.f); if (!oa) outAdj.set(e.f, (oa = [])); oa.push(e);
          let ia = inAdj.get(e.t); if (!ia) inAdj.set(e.t, (ia = [])); ia.push(e);
        }

        return Object.assign(baseOut, {
          vertebrae, vertByIdx, spinalEdges, ribs, notches, notchByIdx, tailBox, tailTrays,
          outAdj, inAdj, activeEdgeCount: nAct,
          cx, spineTop, spineBot, maxSpineW, canalW,
          counts: { total: visCount, spine: vertebrae.length, left: leftTotal, right: rightTotal, detached: detachedTotal, shownNotches: notches.length },
        });
      },

      paintBase(ctx, L, rawPal) {
        const pal = normPal(rawPal);
        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, lineWidth: 0 });
        if (!L.vertebrae.length) return drawEmptyNotice(ctx, L.w, L.h, pal, "No files match the active Vertebral Spine filters.");

        const cHdr = `VERTEBRAL SPINE (${L.counts.spine} HUBS · ORCHESTRATOR ↓ BEDROCK)`;
        const cHdrW = measureTxtW(ctx, cHdr, `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`);
        const wingHdrMax = Math.max(48, L.cx - cHdrW * 0.5 - 22);
        drawTxt(VC, ctx, cHdr, L.cx, 8, Math.max(110, L.w * 0.44), `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`, pal.text, "center", "top");
        drawTxt(VC, ctx, `← RUNTIME & TESTS (${fmtCount(L.counts.left)})`, 14, 8, wingHdrMax, `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`, pal.textMuted, "left", "top");
        drawTxt(VC, ctx, `DOCS, CONFIG & DATA (${fmtCount(L.counts.right)}) →`, L.w - 14, 8, wingHdrMax, `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`, pal.textMuted, "right", "top");

        const colX = L.cx - L.maxSpineW * 0.5 - L.canalW + 4;
        const colW = L.maxSpineW + (L.canalW - 4) * 2;
        VC.drawCrispRect(ctx, colX, L.spineTop - 3, colW, L.spineBot - L.spineTop + 6, {
          fillStyle: pal.trayBg, strokeStyle: pal.borderSubtle, lineWidth: 1,
        });
        ctx.save();
        try {
          ctx.beginPath(); ctx.moveTo(L.cx, L.spineTop); ctx.lineTo(L.cx, L.spineBot);
          ctx.strokeStyle = pal.border; ctx.lineWidth = 1.2; ctx.stroke();
        } finally { ctx.restore(); }

        // Ambient spinal-cord arcs between directly coupled vertebrae
        const downCol = pal.isDark ? "#2ec9d6" : "#007e8c";
        const upCol = pal.isDark ? "#5caef3" : "#0277bd";
        const spineEdgeOuterR = L.cx + L.maxSpineW * 0.5;
        const spineEdgeOuterL = L.cx - L.maxSpineW * 0.5;
        for (let i = 0; i < L.spinalEdges.length; i++) {
          const { e, va, vb } = L.spinalEdges[i];
          const a = L.vertebrae[va], b = L.vertebrae[vb];
          const isDown = va < vb;
          const post = isPostCutoff(a.file, L.timeCutoffTs) || isPostCutoff(b.file, L.timeCutoffTs);
          const meta = edgeStyleMeta(e, pal, isDown ? downCol : upCol);
          drawSpinalCordArc(
            ctx, a, b, isDown, L.canalW, isDown ? spineEdgeOuterR : spineEdgeOuterL,
            meta.col, post ? 0.04 : meta.isSpecial ? 0.55 : (pal.isDark ? 0.28 : 0.24),
            meta.isSpecial ? 1.35 : 0.9, meta.dash, false
          );
        }

        // Flanking tapered bone/bar ribs + tendon bridges + tip tags
        for (let i = 0; i < L.ribs.length; i++) {
          const r = L.ribs[i];
          const vb = L.vertebrae[r.v];
          const vCol = resolveFileColor(vb.file, L.colorAxis, pal.isDark, L.dossier);
          ctx.save();
          try {
            ctx.beginPath();
            ctx.moveTo(r.socketX, r.cy);
            ctx.bezierCurveTo(
              r.socketX + r.dir * L.canalW * 0.45, r.cy,
              r.rootX - r.dir * L.canalW * 0.35, r.cy,
              r.rootX, r.cy
            );
            ctx.strokeStyle = VC.hexWithAlpha(vCol, pal.isDark ? 0.52 : 0.42);
            ctx.lineWidth = clamp(0.85 + Math.log2(r.totalCount + 1) * 0.28, 0.9, 2.3);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(r.rootX, r.cy - r.baseHalf);
            ctx.quadraticCurveTo(r.rootX + r.dir * r.ribLen * 0.5, r.cy - r.baseHalf * 0.65 - r.archY, r.tipX, r.cy - r.tipHalf);
            ctx.lineTo(r.tipX, r.cy + r.tipHalf);
            ctx.quadraticCurveTo(r.rootX + r.dir * r.ribLen * 0.5, r.cy + r.baseHalf * 0.65 - r.archY * 0.4, r.rootX, r.cy + r.baseHalf);
            ctx.closePath();
            ctx.fillStyle = pal.isDark ? "rgba(148,163,184,0.13)" : "rgba(15,23,42,0.065)";
            ctx.fill();
            ctx.strokeStyle = pal.borderSubtle;
            ctx.lineWidth = 0.7;
            ctx.stroke();
          } finally { ctx.restore(); }

          const availLblW = r.dir < 0 ? Math.max(14, r.tipX - 18) : Math.max(14, L.w - 18 - r.tipX);
          drawTxt(VC, ctx, r.tag, r.tipX + r.dir * 5, r.cy, availLblW, `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`, pal.textMuted, r.dir < 0 ? "right" : "left", "middle");
        }

        // Bottom detached tail rib (0-edge isolated files)
        if (L.tailBox) {
          ctx.save();
          try {
            if (typeof ctx.setLineDash === "function") ctx.setLineDash([3, 3]);
            ctx.beginPath(); ctx.moveTo(L.cx, L.spineBot + 1); ctx.lineTo(L.cx, L.tailBox.y);
            ctx.strokeStyle = pal.borderStrong; ctx.lineWidth = 1.1; ctx.stroke();
          } finally { ctx.restore(); }
          VC.drawCrispRect(ctx, L.tailBox.x, L.tailBox.y, L.tailBox.w, L.tailBox.h, {
            fillStyle: pal.surface, strokeStyle: pal.borderStrong, lineWidth: 1, dash: [3, 2],
          });
          drawTxt(VC, ctx, `DETACHED TAIL · ${fmtCount(L.tailBox.total)} (0-EDGE)`, L.cx, L.tailBox.midY, L.tailBox.w - 10, `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`, pal.textMeta, "center", "middle");
          for (let i = 0; i < L.tailTrays.length; i++) {
            const tr = L.tailTrays[i];
            VC.drawCrispRect(ctx, tr.x, tr.y, tr.w, tr.h, {
              fillStyle: pal.trayBg, strokeStyle: pal.border, lineWidth: 0.9, dash: [2, 3],
            });
          }
        } else {
          drawTxt(VC, ctx, "0 DETACHED FILES · 100% CONNECTED ARCHITECTURAL SKELETON", L.cx, L.spineBot + 13, L.w - 28, `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`, pal.isDark ? "#4fd18e" : "#157a4c", "center", "middle");
        }

        for (let i = 0; i < L.notches.length; i++) drawRibNotch(ctx, L.notches[i], pal, L, false, null);
        for (let v = 0; v < L.vertebrae.length; v++) drawVertebraBar(ctx, L.vertebrae[v], pal, L, false, false, null);
      },

      paintOverlay(ctx, L, hover, rawPal) {
        if (!L || !L.vertebrae.length) return;
        const pal = normPal(rawPal);
        const activeAnnId = resolveHoverAnnId(hover);
        const focusIdx = hover && hover.file && hover.file.i != null ? hover.file.i : L.focusedFileIdx;
        const focusVert = focusIdx != null ? (L.vertByIdx.get(focusIdx) || null) : null;
        const focusNotch = focusIdx != null && !focusVert ? (L.notchByIdx.get(focusIdx) || null) : null;
        if (!focusVert && !focusNotch && !activeAnnId) return;

        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, alpha: 0.56, lineWidth: 0 });
        const placed = [];

        if (activeAnnId && L.annMap.annById.has(activeAnnId)) {
          const ae = L.annMap.annById.get(activeAnnId);
          const pCol = postureHex(ae.ann.posture, pal.isDark);
          const annLbls = [];
          for (let v = 0; v < L.vertebrae.length; v++) {
            const vb = L.vertebrae[v];
            const ids = vb.file.path ? L.annMap.pathToAnnIds.get(vb.file.path) : null;
            if (ids && ids.has(activeAnnId)) drawVertebraBar(ctx, vb, pal, L, true, true, pCol);
          }
          for (let i = 0; i < L.notches.length; i++) {
            const nb = L.notches[i];
            const ids = nb.file.path ? L.annMap.pathToAnnIds.get(nb.file.path) : null;
            if (ids && ids.has(activeAnnId)) {
              drawRibNotch(ctx, nb, pal, L, true, pCol);
              annLbls.push({ label: nb.file.name, x: nb.cx, y: nb.cy, r: 4, color: pal.text, stroke: pCol, bold: true });
            }
          }
          drawLabels(VC, ctx, annLbls.slice(0, 8), pal, placed, L.w, L.h);
        }

        if (!focusVert && !focusNotch) return;

        const inCol = pal.isDark ? "#4fd18e" : "#157a4c";
        const outCol = pal.isDark ? "#f3a74d" : "#c46d12";
        const fFile = focusVert ? focusVert.file : focusNotch.file;
        const inEdges = L.inAdj.get(fFile.i) || [];
        const outEdges = L.outAdj.get(fFile.i) || [];
        const totalIn = focusVert ? focusVert.inDeg : focusNotch.inDeg;
        const totalOut = focusVert ? focusVert.outDeg : focusNotch.outDeg;

        const coupledVerts = new Map(), coupledNotches = new Map(), lblItems = [];
        const resolvePos = (fi) => {
          const vb = L.vertByIdx.get(fi);
          if (vb) return { kind: "vert", vb, x: vb.cx, y: vb.cy };
          const nb = L.notchByIdx.get(fi);
          if (nb) return { kind: "notch", nb, x: nb.cx, y: nb.cy };
          return null;
        };

        const spineOuterR = L.cx + L.maxSpineW * 0.5;
        const spineOuterL = L.cx - L.maxSpineW * 0.5;
        const MAX_OV_ARCS = 84;
        let drawnArcs = 0;

        const drawTendonList = (edges, isOut) => {
          const baseCol = isOut ? outCol : inCol;
          for (let i = 0; i < edges.length && drawnArcs < MAX_OV_ARCS; i++) {
            const e = edges[i];
            const peer = resolvePos(isOut ? e.t : e.f);
            if (!peer) continue;
            const meta = edgeStyleMeta(e, pal, baseCol);
            const lw = meta.isSpecial ? 2.1 : 1.55;

            if (focusVert && peer.kind === "vert") {
              const a = isOut ? focusVert : peer.vb;
              const b = isOut ? peer.vb : focusVert;
              const isDown = a.v < b.v;
              drawSpinalCordArc(ctx, a, b, isDown, L.canalW, isDown ? spineOuterR : spineOuterL, meta.col, 0.94, lw, meta.dash, true);
              if (!coupledVerts.has(peer.vb.file.i)) coupledVerts.set(peer.vb.file.i, { vb: peer.vb, col: meta.col });
            } else {
              let x0, y0, x1, y1, curv;
              if (focusVert && peer.kind === "notch") {
                const sockX = peer.nb.dir < 0 ? focusVert.x : focusVert.x + focusVert.w;
                x0 = isOut ? sockX : peer.x; y0 = isOut ? focusVert.cy : peer.y;
                x1 = isOut ? peer.x : sockX; y1 = isOut ? peer.y : focusVert.cy;
                curv = peer.nb.dir < 0 ? (isOut ? -0.22 : 0.22) : (isOut ? 0.22 : -0.22);
                if (!coupledNotches.has(peer.nb.file.i)) coupledNotches.set(peer.nb.file.i, { nb: peer.nb, col: meta.col });
              } else if (focusNotch && peer.kind === "vert") {
                const sockX = focusNotch.dir < 0 ? peer.vb.x : peer.vb.x + peer.vb.w;
                x0 = isOut ? focusNotch.cx : sockX; y0 = isOut ? focusNotch.cy : peer.vb.cy;
                x1 = isOut ? sockX : focusNotch.cx; y1 = isOut ? peer.vb.cy : focusNotch.cy;
                curv = focusNotch.dir < 0 ? (isOut ? 0.22 : -0.22) : (isOut ? -0.22 : 0.22);
                if (!coupledVerts.has(peer.vb.file.i)) coupledVerts.set(peer.vb.file.i, { vb: peer.vb, col: meta.col });
              } else {
                x0 = isOut ? focusNotch.cx : peer.x; y0 = isOut ? focusNotch.cy : peer.y;
                x1 = isOut ? peer.x : focusNotch.cx; y1 = isOut ? peer.y : focusNotch.cy;
                curv = 0.24;
                if (peer.kind === "notch" && !coupledNotches.has(peer.nb.file.i)) coupledNotches.set(peer.nb.file.i, { nb: peer.nb, col: meta.col });
              }
              VC.drawGracefulArc(ctx, x0, y0, x1, y1, {
                curvature: curv, maxOffset: 44, strokeStyle: meta.col, alpha: 0.90,
                lineWidth: lw, dash: meta.dash, arrow: { size: 5.5, fill: true },
              });
            }
            drawnArcs += 1;
          }
        };

        drawTendonList(inEdges, false);
        drawTendonList(outEdges, true);

        if (focusNotch && focusNotch.v >= 0 && L.vertebrae[focusNotch.v] && !coupledVerts.has(L.vertebrae[focusNotch.v].file.i)) {
          const av = L.vertebrae[focusNotch.v];
          const sockX = focusNotch.dir < 0 ? av.x : av.x + av.w;
          const vCol = resolveFileColor(av.file, L.colorAxis, pal.isDark, L.dossier);
          VC.drawGracefulArc(ctx, focusNotch.cx, focusNotch.cy, sockX, av.cy, {
            curvature: focusNotch.dir < 0 ? 0.16 : -0.16, maxOffset: 28,
            strokeStyle: vCol, alpha: 0.65, lineWidth: 1.25, dash: [3, 3],
          });
          coupledVerts.set(av.file.i, { vb: av, col: vCol });
        }

        for (const { vb, col } of coupledVerts.values()) drawVertebraBar(ctx, vb, pal, L, false, true, col);
        for (const { nb, col } of coupledNotches.values()) {
          drawRibNotch(ctx, nb, pal, L, false, col);
          lblItems.push({ label: nb.file.name, x: nb.cx, y: nb.cy, r: Math.max(nb.w, nb.h) * 0.6 + 2, color: pal.text, stroke: col, bold: false });
        }

        if (focusVert) {
          drawVertebraBar(ctx, focusVert, pal, L, true, true, pal.text);
          drawLabels(VC, ctx, lblItems.slice(0, 10), pal, placed, L.w, L.h);
          drawReadoutPill(
            VC, ctx,
            `${fFile.name} · Spine #${focusVert.v + 1} (L${fFile.layerCode || 0}) · ${fmtLoc(fFile.loc)} LOC · ${totalIn} in / ${totalOut} out · WSI ${Number(fFile.wsiCode) || 0}`,
            12, L.h - 22, L.w - 24, pal
          );
        } else if (focusNotch) {
          drawRibNotch(ctx, focusNotch, pal, L, true, pal.text);
          const allLbls = [{ label: fFile.name, x: focusNotch.cx, y: focusNotch.cy, r: 6, color: pal.text, stroke: pal.text, bold: true }].concat(lblItems.slice(0, 8));
          drawLabels(VC, ctx, allLbls, pal, placed, L.w, L.h);
          const anchorTag = focusNotch.isTail
            ? "Detached 0-Edge Tail"
            : (focusNotch.v >= 0 && L.vertebrae[focusNotch.v] ? `Rib -> ${L.vertebrae[focusNotch.v].file.name}` : "Category Rib");
          drawReadoutPill(
            VC, ctx,
            `${fFile.name} · ${anchorTag} · ${fmtLoc(fFile.loc)} LOC · ${totalIn} in / ${totalOut} out`,
            12, L.h - 22, L.w - 24, pal
          );
        }
      },

      hitTest(L, x, y) {
        if (!L || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        for (let v = 0; v < L.vertebrae.length; v++) {
          const vb = L.vertebrae[v];
          if (x >= vb.x - 2 && x <= vb.x + vb.w + 2 && y >= vb.y - 1 && y <= vb.y + vb.h + 1) {
            return { type: "file", file: vb.file, x: vb.cx, y: vb.cy, rect: { x: vb.x, y: vb.y, w: vb.w, h: vb.h } };
          }
        }
        let best = null, bestD = Infinity;
        for (let i = 0; i < L.notches.length; i++) {
          const nb = L.notches[i];
          const padX = Math.max(3, (6 - nb.w) * 0.5);
          const padY = Math.max(3, (8 - nb.h) * 0.5);
          if (x >= nb.x - padX && x <= nb.x + nb.w + padX && y >= nb.y - padY && y <= nb.y + nb.h + padY) {
            const d = Math.hypot(x - nb.cx, y - nb.cy);
            if (d < bestD) { bestD = d; best = nb; }
          }
        }
        if (best) return { type: "file", file: best.file, x: best.cx, y: best.cy, rect: { x: best.x, y: best.y, w: best.w, h: best.h } };
        return null;
      },
    };
  }

  // ── Plate 6.2 (Band 6): Temporal Evolution Chronicle: Spatial Enclave Growth Field ──

  function makeChronicleStrataPlate(VC) {
    if (!VC) throw new Error("makeChronicleStrataPlate requires VizCanvas");

    const MAX_ENCLAVES = 14;
    const MAX_FILES_PER_ENCLAVE = 28;
    const MAX_SYNAPSES = 64;
    const QUARTILES = Object.freeze([0.25, 0.50, 0.75, 1.00]);

    function pickEnclaveHue(enc, isDark, colorAxis, dIdx) {
      const mode = isDark ? "dark" : "light";
      const ax = String(colorAxis || "subsystem").toLowerCase();
      if (ax === "maturity" && enc.pkg && enc.pkg.maturity) {
        return MATURITY_COLORS[mode][enc.pkg.maturity] || MATURITY_COLORS[mode].unknown;
      }
      if (enc.seriesColor) return isDark ? (enc.seriesColor.dark || enc.seriesColor.light) : (enc.seriesColor.light || enc.seriesColor.dark);
      return subColor(enc.id, dIdx, isDark);
    }

    function resolveEffectiveCutoff(dIdx, s) {
      const explicit = normCutoff(s && s.timeCutoffTs);
      const minTs = dIdx.minTs, maxTs = dIdx.maxTs;
      if (explicit != null) return { cutoff: explicit, hasWindow: maxTs > minTs };
      const rawT = s && s.timePlayheadT != null && Number.isFinite(Number(s.timePlayheadT)) ? clamp(Number(s.timePlayheadT), 0, 1) : null;
      if (rawT != null && rawT < 0.9999 && maxTs > minTs) {
        return { cutoff: minTs + rawT * (maxTs - minTs), hasWindow: true };
      }
      return { cutoff: maxTs > 0 ? maxTs : null, hasWindow: maxTs > minTs };
    }

    function drawEnclaveCard(ctx, enc, pal, L, isHov, isPeer, isSelected, dimmed) {
      const baseHue = pickEnclaveHue(enc, pal.isDark, L.colorAxis, L.dIdx);
      const hue = (isHov || isSelected) ? VC.hoverColor(baseHue, pal.isDark) : baseHue;
      const active = enc.activeFiles > 0;
      const fillAlpha = isHov
        ? (pal.isDark ? 0.16 : 0.095)
        : active
          ? (pal.isDark ? 0.055 + enc.locFillFrac * 0.045 : 0.03 + enc.locFillFrac * 0.035)
          : 0;

      ctx.save();
      try {
        if (dimmed) ctx.globalAlpha = 0.36;
        VC.drawCrispRect(ctx, enc.x, enc.y, enc.w, enc.h, {
          fillStyle: active || isHov ? VC.hexWithAlpha(hue, fillAlpha) : pal.trayBg,
          strokeStyle: isHov ? hue : isSelected ? hue : isPeer ? VC.hexWithAlpha(hue, 0.8) : (active ? VC.hexWithAlpha(hue, pal.isDark ? 0.44 : 0.36) : pal.borderSubtle),
          lineWidth: isHov ? 2 : isSelected ? 1.75 : isPeer ? 1.3 : 1,
        });
        VC.drawCrispRect(ctx, enc.x, enc.y, enc.w, isHov || isSelected ? 2.5 : 2, {
          fillStyle: active || isHov ? hue : pal.border, lineWidth: 0,
        });

        const cntTxt = `${fmtCount(enc.activeFiles)}/${fmtCount(enc.totalFiles)}`;
        const cntW = measureTxtW(ctx, cntTxt, `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`) + 8;
        drawTxt(VC, ctx, enc.label, enc.x + 7, enc.y + 5.5, Math.max(18, enc.w - cntW - 12), `${pal.weightBold || 700} 9.5px ${pal.fontSans}`, active || isHov ? pal.text : pal.textMuted, "left", "top");
        if (enc.w >= 64) {
          drawTxt(VC, ctx, cntTxt, enc.x + enc.w - 6, enc.y + 6, cntW, `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`, active || isHov ? hue : pal.textMuted, "right", "top");
        }

        // Concentric chronological growth rings (25%, 50%, 75%, 100% cumulative LOC quartiles)
        const maxR = enc.maxRingR;
        const activeR = maxR * enc.locFillFrac;
        if (activeR > 1.2) {
          const fillTint = tintOklch(VC, hue, pal.isDark, pal.isDark ? -0.05 : 0.14, 0.85);
          ctx.beginPath(); ctx.arc(enc.ecx, enc.ecy, activeR, 0, TAU);
          ctx.fillStyle = VC.hexWithAlpha(fillTint, isHov ? (pal.isDark ? 0.22 : 0.16) : (pal.isDark ? 0.13 : 0.10));
          ctx.fill();
        }
        for (let qi = QUARTILES.length - 1; qi >= 0; qi--) {
          const q = QUARTILES[qi], qr = maxR * q;
          if (qr < 2) continue;
          const reached = enc.locFillFrac >= q - 1e-4;
          ctx.save();
          try {
            if (!reached && typeof ctx.setLineDash === "function") ctx.setLineDash([2.5, 2.5]);
            ctx.beginPath(); ctx.arc(enc.ecx, enc.ecy, qr, 0, TAU);
            if (reached) { ctx.fillStyle = VC.hexWithAlpha(hue, pal.isDark ? 0.045 : 0.032); ctx.fill(); }
            ctx.strokeStyle = reached
              ? VC.hexWithAlpha(hue, isHov ? 0.72 : (pal.isDark ? 0.44 : 0.36))
              : VC.hexWithAlpha(pal.borderStrong, pal.isDark ? 0.34 : 0.42);
            ctx.lineWidth = reached ? (isHov ? 1.2 : 0.9) : 0.7;
            ctx.stroke();
          } finally { ctx.restore(); }
        }
        if (maxR >= 36) {
          drawTxt(VC, ctx, "50%", enc.ecx + maxR * 0.50 + 2, enc.ecy - 3, 24, `${pal.weightMonoNormal || 400} 7px ${pal.fontMono}`, pal.textMuted, "left", "top");
          drawTxt(VC, ctx, "100%", enc.ecx + maxR - 2, enc.ecy - maxR + 2, 26, `${pal.weightMonoNormal || 400} 7px ${pal.fontMono}`, pal.textMuted, "right", "top");
        }
        if (enc.h >= 92) {
          const pct = Math.round(enc.locFillFrac * 100);
          drawTxt(VC, ctx, `${fmtLoc(enc.activeLoc)} / ${fmtLoc(enc.totalLoc)} LOC (${pct}%)`, enc.x + 7, enc.y + enc.h - 13, enc.w - 14, `${pal.weightMonoNormal || 400} 7.5px ${pal.fontMono}`, pal.textMuted, "left", "top");
        }
      } finally { ctx.restore(); }
    }

    function drawFlagshipNode(ctx, n, pal, L, isFocus, ringCol, dimmed) {
      const col = resolveFileColor(n.file, L.colorAxis, pal.isDark, L.dossier);
      const r = isFocus ? n.r + 2.4 : n.r;
      ctx.save();
      try {
        if (dimmed) ctx.globalAlpha = 0.24;
        if (n.isGhost) {
          ctx.globalAlpha = dimmed ? 0.12 : (isFocus ? 0.72 : (pal.isDark ? 0.28 : 0.26));
          if (typeof ctx.setLineDash === "function") ctx.setLineDash([2, 2]);
          ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, TAU);
          ctx.strokeStyle = isFocus ? VC.hoverColor(col, pal.isDark) : col;
          ctx.lineWidth = isFocus ? 1.5 : 0.95;
          ctx.stroke();
          return;
        }
        if (n.isBirth) {
          const em = pal.isDark ? "#34d399" : "#10b981";
          const prog = clamp(n.birthProg, 0, 1);
          const haloR = r + 2.6 + prog * 6.5;
          const a = (1 - prog * 0.65) * (pal.isDark ? 0.85 : 0.78);
          ctx.beginPath(); ctx.arc(n.x, n.y, r + 2 + prog * 2.5, 0, TAU);
          ctx.fillStyle = VC.hexWithAlpha(em, a * 0.26); ctx.fill();
          ctx.beginPath(); ctx.arc(n.x, n.y, haloR, 0, TAU);
          ctx.strokeStyle = VC.hexWithAlpha(em, a); ctx.lineWidth = 1.45; ctx.stroke();
        } else if (n.isEdit) {
          const am = pal.isDark ? "#fbbf24" : "#d97706";
          const prox = clamp(n.editProx, 0.2, 1);
          const haloR = r + 2.2 + (1 - prox) * 4.5;
          ctx.beginPath(); ctx.arc(n.x, n.y, haloR, 0, TAU);
          ctx.strokeStyle = VC.hexWithAlpha(am, prox * (pal.isDark ? 0.78 : 0.70));
          ctx.lineWidth = 1.25; ctx.stroke();
        }

        if (isFocus) {
          ctx.beginPath(); ctx.arc(n.x, n.y, r + 4.8, 0, TAU);
          ctx.fillStyle = VC.hexWithAlpha(col, pal.isDark ? 0.28 : 0.20);
          ctx.fill();
        }
        ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, TAU);
        ctx.fillStyle = isFocus ? VC.hoverColor(col, pal.isDark) : col;
        ctx.fill();
        if (isFocus || ringCol || n.r >= 3.8) {
          ctx.strokeStyle = ringCol || (isFocus ? pal.text : pal.surface);
          ctx.lineWidth = isFocus ? 1.9 : (ringCol ? 1.35 : 0.75);
          ctx.stroke();
        }
      } finally { ctx.restore(); }
    }

    return {
      id: "chronicle_strata",
      title: "Temporal Evolution Chronicle: Spatial Enclave Growth Field",
      category: "evolution",
      maturity: "core",
      badge: "Band 6",
      surface: "dossier",
      order: 6.2,

      layoutKey(raw, st, dims) {
        const d = unwrapD(raw), s = st || {};
        const cut = normCutoff(s.timeCutoffTs);
        const pT = s.timePlayheadT != null && Number.isFinite(Number(s.timePlayheadT)) ? clamp(Number(s.timePlayheadT), 0, 1).toFixed(4) : "";
        const sel = String(s.selectedPackageId || s.packageFilter || s.riverSoloId || "");
        return `cstrata|${objId(d)}|${cut ?? ""}|${pT}|${sel}|${s.colorAxis || "subsystem"}|${fin(dims && dims.w, 0)}x${fin(dims && dims.h, 0)}`;
      },

      computeLayout(raw, st, dims) {
        const d = unwrapD(raw), s = st || {}, dIdx = getDossierIdx(d);
        const w = Math.max(120, fin(dims && dims.w, 800));
        const h = Math.max(120, fin(dims && dims.h, 460));
        const selPkg = String(s.selectedPackageId || s.packageFilter || s.riverSoloId || "");
        const { cutoff, hasWindow } = resolveEffectiveCutoff(dIdx, s);
        const minTs = dIdx.minTs, maxTs = dIdx.maxTs;
        const span = Math.max(1, maxTs - minTs);
        const birthWindow = span * 0.10, editWindow = span * 0.10, editMinGap = span * 0.01;
        const files = dIdx.files, nFiles = files.length, bornArr = dIdx.bornArr, modArr = dIdx.modArr, locArr = dIdx.locArr;

        const baseOut = {
          w, h, dossier: d, dIdx, colorAxis: s.colorAxis || "subsystem", selectedPackageId: selPkg,
          cutoff, minTs, maxTs, dateStr: formatDateIso(cutoff || maxTs),
          enclaves: [], encById: new Map(), nodes: [], nodeByIdx: new Map(),
          synapses: [], fileSynOut: new Map(), fileSynIn: new Map(),
          telemetry: { activeFiles: 0, totalFiles: nFiles, activeLoc: 0, totalLoc: 0, activeEnclaves: 0, totalEnclaves: 0, activeSynapseEdges: 0, activeSynapsePairs: 0, births: 0, edits: 0 },
          footerH: 24,
        };
        if (!nFiles) return baseOut;

        const seriesColorMap = new Map();
        const riverSeries = (d.gitHistory && d.gitHistory.river && Array.isArray(d.gitHistory.river.series)) ? d.gitHistory.river.series : [];
        for (let i = 0; i < riverSeries.length; i++) {
          const sr = riverSeries[i];
          if (sr && sr.id) seriesColorMap.set(sr.id, { light: sr.colorLight || sr.color, dark: sr.colorDark || sr.dark });
        }

        // Pass 1 (O(N), pure flat TypedArray indexing — zero Map/string lookups!): aggregate per-subsystem totals & active counts
        const numPkgs = dIdx.pkgIds.length;
        const pkgSlotArr = dIdx.pkgSlotArr;
        const gTotF = new Int32Array(numPkgs);
        const gActF = new Int32Array(numPkgs);
        const gTotL = new Float64Array(numPkgs);
        const gActL = new Float64Array(numPkgs);
        const gBirth = new Int32Array(numPkgs);
        const gEdit = new Int32Array(numPkgs);
        const hasCut = cutoff != null;
        let activeFiles = 0, totalLoc = 0, activeLoc = 0, births = 0, edits = 0;

        for (let i = 0; i < nFiles; i++) {
          const ps = pkgSlotArr[i];
          const loc = locArr[i], born = bornArr[i], mod = modArr[i];
          const isGhost = hasCut && born > 0 && born > cutoff;
          const isBirth = !isGhost && hasWindow && hasCut && born > 0 && (cutoff - born) >= 0 && (cutoff - born) <= birthWindow;
          const isEdit = !isGhost && !isBirth && hasWindow && hasCut && mod > 0 && Math.abs(cutoff - mod) <= editWindow && (born <= 0 || mod > born + editMinGap);

          totalLoc += loc;
          gTotF[ps] += 1; gTotL[ps] += loc;
          if (!isGhost) { activeFiles += 1; activeLoc += loc; gActF[ps] += 1; gActL[ps] += loc; }
          if (isBirth) { births += 1; gBirth[ps] += 1; }
          if (isEdit) { edits += 1; gEdit[ps] += 1; }
        }

        // Select top <= 14 subsystems by totalLoc (ensuring selPkg is included if present)
        const allGroups = new Array(numPkgs);
        for (let ps = 0; ps < numPkgs; ps++) {
          allGroups[ps] = {
            ps, id: dIdx.pkgIds[ps],
            totalFiles: gTotF[ps], activeFiles: gActF[ps],
            totalLoc: gTotL[ps], activeLoc: gActL[ps],
            births: gBirth[ps], edits: gEdit[ps],
          };
        }
        allGroups.sort((a, b) => b.totalLoc - a.totalLoc || b.totalFiles - a.totalFiles || a.id.localeCompare(b.id));
        const chosen = allGroups.slice(0, MAX_ENCLAVES);
        if (selPkg && dIdx.pkgSlotById.has(selPkg) && !chosen.some((g) => g.id === selPkg)) {
          const selSlot = dIdx.pkgSlotById.get(selPkg);
          const selObj = {
            ps: selSlot, id: selPkg,
            totalFiles: gTotF[selSlot], activeFiles: gActF[selSlot],
            totalLoc: gTotL[selSlot], activeLoc: gActL[selSlot],
            births: gBirth[selSlot], edits: gEdit[selSlot],
          };
          if (chosen.length >= MAX_ENCLAVES) chosen[chosen.length - 1] = selObj;
          else chosen.push(selObj);
        }
        const nE = chosen.length;
        const pkgToEnc = new Int8Array(numPkgs).fill(-1);
        for (let i = 0; i < nE; i++) pkgToEnc[chosen[i].ps] = i;

        // Cached per-subsystem top-28 flagship file slots (independent of timeCutoffTs -> O(1) across playback frames!)
        if (!dIdx._chronFlagships) {
          const flItems = Array.from({ length: numPkgs }, () => []);
          const flScores = Array.from({ length: numPkgs }, () => []);
          for (let i = 0; i < nFiles; i++) {
            const ps = pkgSlotArr[i], f = files[i];
            const sc =
              (Number(f.wsiCode) || 0) * 4 +
              ((Number(f.inCode) || 0) + (Number(f.outCode) || 0)) * 3 +
              dIdx.logLocArr[i] * 2.17 +
              (Number(f.commits) || 0) * 0.6 +
              (f.role === "authored-source" ? 1.5 : 0);
            insertTopK(flItems[ps], flScores[ps], i, sc, MAX_FILES_PER_ENCLAVE);
          }
          for (let ps = 0; ps < numPkgs; ps++) {
            flItems[ps].sort((sa, sb) => (bornArr[sa] - bornArr[sb]) || (modArr[sa] - modArr[sb]) || (locArr[sb] - locArr[sa]) || String(files[sa].path || "").localeCompare(String(files[sb].path || "")));
          }
          dIdx._chronFlagships = flItems;
        }
        const flagshipByPkg = dIdx._chronFlagships;

        // Deterministic organic grid (1-4 rows depending on count & aspect ratio)
        const padX = 12, topH = 26, footerH = 24, padB = 6, gap = 8;
        const fieldW = Math.max(100, w - padX * 2);
        const fieldH = Math.max(84, h - topH - footerH - padB);
        const targetRows = nE <= 3 ? 1 : nE <= 8 ? 2 : (nE <= 12 ? (fieldH >= 340 ? 3 : 2) : (fieldH >= 480 && w < 860 ? 4 : 3));
        const rows = [];
        for (let r = 0, cursor = 0; r < targetRows; r++) {
          const cnt = Math.ceil((nE - cursor) / (targetRows - r));
          if (cnt > 0) { rows.push({ start: cursor, count: cnt }); cursor += cnt; }
        }

        const rowWts = [];
        let rowWtSum = 0;
        for (let ri = 0; ri < rows.length; ri++) {
          let rw = 0;
          for (let ci = 0; ci < rows[ri].count; ci++) rw += Math.pow(Math.max(1, chosen[rows[ri].start + ci].totalLoc), 0.32);
          const norm = 0.6 + rw;
          rowWts.push(norm); rowWtSum += norm;
        }

        const enclaves = new Array(nE), encById = new Map(), nodes = [], nodeByIdx = new Map();
        const isFlagshipSlot = new Uint8Array(nFiles);
        let activeEnclaves = 0, curY = topH;

        for (let ri = 0; ri < rows.length; ri++) {
          const rSpec = rows[ri];
          const rh = rows.length === 1
            ? fieldH
            : (ri === rows.length - 1
              ? Math.max(54, topH + fieldH - curY)
              : Math.max(54, Math.floor((rowWts[ri] / Math.max(1e-6, rowWtSum)) * (fieldH - gap * (rows.length - 1)))));
          const colAvailW = Math.max(60, fieldW - gap * Math.max(0, rSpec.count - 1));
          const colWts = [];
          let colWtSum = 0;
          for (let ci = 0; ci < rSpec.count; ci++) {
            const wt = Math.max(1.4, Math.pow(Math.max(1, chosen[rSpec.start + ci].totalLoc), 0.28));
            colWts.push(wt); colWtSum += wt;
          }

          let curX = padX;
          for (let ci = 0; ci < rSpec.count; ci++) {
            const ei = rSpec.start + ci;
            const gs = chosen[ei];
            const cw = ci === rSpec.count - 1
              ? Math.max(54, padX + fieldW - curX)
              : Math.max(54, (colWts[ci] / Math.max(1e-6, colWtSum)) * colAvailW);
            const rawPkg = dIdx.pkgById.get(gs.id);
            const pkg = rawPkg || {
              id: gs.id, name: gs.id, dir: gs.id, sourceFiles: gs.totalFiles, sourceLoc: gs.totalLoc, maturity: "unknown",
            };
            const headH = 21, footPad = rh >= 92 ? 15 : 6;
            const innerW = Math.max(18, cw - 14), innerH = Math.max(18, rh - headH - footPad);
            const ecx = curX + cw * 0.5;
            const ecy = curY + headH + innerH * 0.5;
            const maxRingR = Math.max(10, Math.min(innerW, innerH) * 0.46);
            const locFillFrac = gs.totalLoc > 0
              ? clamp(gs.activeLoc / gs.totalLoc, 0, 1)
              : (gs.totalFiles > 0 ? clamp(gs.activeFiles / gs.totalFiles, 0, 1) : 0);
            if (gs.activeFiles > 0) activeEnclaves += 1;

            const enc = {
              id: gs.id, label: String((rawPkg && rawPkg.name) || gs.id), pkg, idx: ei,
              seriesColor: seriesColorMap.get(gs.id) || null,
              x: curX, y: curY, w: cw, h: rh, ecx, ecy, maxRingR,
              totalFiles: gs.totalFiles, activeFiles: gs.activeFiles,
              totalLoc: gs.totalLoc, activeLoc: gs.activeLoc, locFillFrac,
              births: gs.births, edits: gs.edits, nodes: [],
            };

            const fSlots = flagshipByPkg[gs.ps] || [];

            const spiralR = maxRingR * 0.88;
            for (let fi = 0; fi < fSlots.length; fi++) {
              const sl = fSlots[fi], f = files[sl];
              isFlagshipSlot[sl] = 1;
              const frac = fSlots.length === 1 ? 0 : Math.sqrt((fi + 0.4) / fSlots.length);
              const ang = fi * GOLDEN_ANGLE + ei * 0.65;
              const nx = ecx + Math.cos(ang) * frac * spiralR;
              const ny = ecy + Math.sin(ang) * frac * spiralR;
              const nr = clamp(
                2.3 + Math.log10(locArr[sl] + 10) * 0.85 + Math.log2((Number(f.inCode) || 0) + (Number(f.outCode) || 0) + 1) * 0.28,
                2.4, Math.min(6.4, Math.max(3, maxRingR * 0.16))
              );
              const born = bornArr[sl], mod = modArr[sl];
              const isGhost = hasCut && born > 0 && born > cutoff;
              const isBirth = !isGhost && hasWindow && hasCut && born > 0 && (cutoff - born) >= 0 && (cutoff - born) <= birthWindow;
              const isEdit = !isGhost && !isBirth && hasWindow && hasCut && mod > 0 && Math.abs(cutoff - mod) <= editWindow && (born <= 0 || mod > born + editMinGap);
              const birthProg = isBirth ? clamp((cutoff - born) / Math.max(1, birthWindow), 0, 1) : 0;
              const editProx = isEdit ? (1 - clamp(Math.abs(cutoff - mod) / Math.max(1, editWindow), 0, 1)) : 0;
              const node = { file: f, encId: gs.id, x: nx, y: ny, r: nr, isGhost, isBirth, isEdit, birthProg, editProx };
              enc.nodes.push(node);
              nodes.push(node);
              if (f.i != null) nodeByIdx.set(f.i, node);
            }

            enclaves[ei] = enc;
            encById.set(gs.id, enc);
            curX += cw + gap;
          }
          curY += rh + gap;
        }

        // Pass 3 (O(E), zero string allocations via flat nE x nE typed matrix!): inter-enclave synapses
        const synCnt = new Int32Array(nE * nE);
        const synPriv = new Int32Array(nE * nE);
        const synCyc = new Int32Array(nE * nE);
        const fileSynOut = new Map(), fileSynIn = new Map();
        const codeEdges = (d.edges && Array.isArray(d.edges.code)) ? d.edges.code : [];
        const getSlot = dIdx.getSlot;
        let activeSynapseEdges = 0;

        for (let i = 0; i < codeEdges.length; i++) {
          const e = codeEdges[i];
          if (!e || e.f === e.t) continue;
          const su = getSlot(e.f), sv = getSlot(e.t);
          if (su < 0 || sv < 0) continue;
          if (hasCut && ((bornArr[su] > 0 && bornArr[su] > cutoff) || (bornArr[sv] > 0 && bornArr[sv] > cutoff))) continue;

          if (isFlagshipSlot[su] && isFlagshipSlot[sv]) {
            let oa = fileSynOut.get(e.f); if (!oa) fileSynOut.set(e.f, (oa = [])); oa.push(e);
            let ia = fileSynIn.get(e.t); if (!ia) fileSynIn.set(e.t, (ia = [])); ia.push(e);
          }

          const eu = pkgToEnc[pkgSlotArr[su]], ev = pkgToEnc[pkgSlotArr[sv]];
          if (eu < 0 || ev < 0 || eu === ev) continue;
          activeSynapseEdges += 1;
          const cell = eu * nE + ev;
          synCnt[cell] += 1;
          if (e.privatePiercing) synPriv[cell] += 1;
          if (Number(e.cyc) === 1) synCyc[cell] += 1;
        }

        const allSyns = [];
        for (let a = 0; a < nE; a++) {
          for (let b = 0; b < nE; b++) {
            const c = synCnt[a * nE + b];
            if (c > 0) allSyns.push({ from: chosen[a].id, to: chosen[b].id, count: c, privateCount: synPriv[a * nE + b], cycleCount: synCyc[a * nE + b] });
          }
        }
        allSyns.sort((a, b) => ((b.privateCount > 0 ? 10000 : 0) + b.count) - ((a.privateCount > 0 ? 10000 : 0) + a.count));
        const synapses = allSyns.slice(0, MAX_SYNAPSES);

        return Object.assign(baseOut, {
          enclaves, encById, nodes, nodeByIdx, synapses, fileSynOut, fileSynIn,
          telemetry: {
            activeFiles, totalFiles: nFiles, activeLoc, totalLoc,
            activeEnclaves, totalEnclaves: enclaves.length,
            activeSynapseEdges, activeSynapsePairs: allSyns.length,
            births, edits,
          },
          footerH,
        });
      },

      paintBase(ctx, L, rawPal) {
        const pal = normPal(rawPal);
        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, lineWidth: 0 });
        if (!L.enclaves.length) return drawEmptyNotice(ctx, L.w, L.h, pal, "No files available for Temporal Evolution Chronicle.");

        drawTxt(
          VC, ctx,
          `CHRONICLE GROWTH FIELD · ${L.enclaves.length} ENCLAVES · CONCENTRIC QUARTILES (25/50/75/100% LOC) · EMERALD BIRTHS · AMBER EDITS`,
          12, 8, L.w - 24, `${pal.weightBold || 700} 8.5px ${pal.fontSans}`, pal.textMeta, "left", "top"
        );

        const sel = L.selectedPackageId;
        for (let i = 0; i < L.enclaves.length; i++) {
          const enc = L.enclaves[i];
          const isSel = !!sel && enc.id === sel;
          drawEnclaveCard(ctx, enc, pal, L, false, false, isSel, !!sel && !isSel);
        }

        // Faint curved inter-enclave dependency synapses (only lighting up once both endpoints exist!)
        for (let i = 0; i < L.synapses.length; i++) {
          const syn = L.synapses[i];
          const a = L.encById.get(syn.from), b = L.encById.get(syn.to);
          if (!a || !b) continue;
          const touchesSel = !sel || syn.from === sel || syn.to === sel;
          const isRisk = syn.privateCount > 0 || syn.cycleCount > 0;
          const baseCol = isRisk ? (pal.isDark ? "#f27468" : "#c93b2b") : pickEnclaveHue(a, pal.isDark, L.colorAxis, L.dIdx);
          VC.drawGracefulArc(ctx, a.ecx, a.ecy, b.ecx, b.ecy, {
            curvature: syn.from < syn.to ? 0.18 : -0.18,
            maxOffset: 36,
            strokeStyle: baseCol,
            alpha: touchesSel ? (isRisk ? 0.44 : (pal.isDark ? 0.24 : 0.20)) : 0.05,
            lineWidth: clamp(0.75 + Math.log2(syn.count + 1) * 0.35, 0.8, 2.4),
            dash: syn.privateCount > 0 ? [5, 3] : (syn.cycleCount > 0 ? [3, 3] : null),
          });
        }

        for (let i = 0; i < L.nodes.length; i++) {
          const n = L.nodes[i];
          drawFlagshipNode(ctx, n, pal, L, false, null, !!sel && n.encId !== sel);
        }

        // Live temporal telemetry footer strip
        const fy = L.h - L.footerH;
        const tm = L.telemetry;
        VC.drawCrispRect(ctx, 0, fy, L.w, L.footerH, { fillStyle: pal.surface, lineWidth: 0 });
        ctx.save();
        try {
          ctx.beginPath(); ctx.moveTo(0, fy + 0.5); ctx.lineTo(L.w, fy + 0.5);
          ctx.strokeStyle = pal.border; ctx.lineWidth = 1; ctx.stroke();
        } finally { ctx.restore(); }

        const dateTag = `PLAYHEAD ${L.dateStr}`;
        const dateW = Math.min(140, Math.ceil(measureTxtW(ctx, dateTag, `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`)) + 14);
        VC.drawPill(ctx, L.w - dateW - 10, fy + 3.5, dateW, 17, {
          radius: 2, fillStyle: pal.trayBg, strokeStyle: pal.borderStrong,
          label: dateTag, font: `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`, textColor: pal.text, padX: 5,
        });

        const pulseTxt = tm.births > 0 || tm.edits > 0 ? ` · ${fmtCount(tm.births)} born · ${fmtCount(tm.edits)} edited` : "";
        const stripTxt = `Active: ${fmtCount(tm.activeFiles)} / ${fmtCount(tm.totalFiles)} files · Active LOC: ${fmtLoc(tm.activeLoc)} / ${fmtLoc(tm.totalLoc)} · Enclaves: ${tm.activeEnclaves}/${tm.totalEnclaves} · Active Synapses: ${fmtCount(tm.activeSynapseEdges)} (${tm.activeSynapsePairs} links)${pulseTxt}`;
        drawTxt(VC, ctx, stripTxt, 12, fy + L.footerH * 0.5, Math.max(40, L.w - dateW - 28), `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`, pal.textMeta, "left", "middle");
      },

      paintOverlay(ctx, L, hover, rawPal) {
        if (!L || !L.enclaves.length || !hover || typeof hover !== "object") return;
        const pal = normPal(rawPal);
        const focusNode = hover.type === "file" && hover.file && hover.file.i != null ? (L.nodeByIdx.get(hover.file.i) || null) : null;
        const hovPkgId = hover.type === "package"
          ? ((hover.pkg && hover.pkg.id) || hover.id || hover.packageId || null)
          : (focusNode ? focusNode.encId : (hover.file ? (hover.file.packageId || hover.file.group || null) : null));
        const focusEnc = hovPkgId ? (L.encById.get(String(hovPkgId)) || null) : null;
        if (!focusNode && !focusEnc) return;

        VC.drawCrispRect(ctx, 0, 0, L.w, L.h - L.footerH, { fillStyle: pal.bg, alpha: 0.48, lineWidth: 0 });

        const inCol = pal.isDark ? "#4fd18e" : "#157a4c";
        const outCol = pal.isDark ? "#f3a74d" : "#c46d12";
        const riskCol = pal.isDark ? "#f27468" : "#c93b2b";

        const peerEncIds = new Set(), touchSyns = [];
        let inSynCount = 0, outSynCount = 0;

        if (focusEnc) {
          for (let i = 0; i < L.synapses.length; i++) {
            const syn = L.synapses[i];
            if (syn.from !== focusEnc.id && syn.to !== focusEnc.id) continue;
            const a = L.encById.get(syn.from), b = L.encById.get(syn.to);
            if (!a || !b) continue;
            const isOut = syn.from === focusEnc.id;
            if (isOut) { outSynCount += syn.count; peerEncIds.add(syn.to); }
            else { inSynCount += syn.count; peerEncIds.add(syn.from); }
            touchSyns.push({ syn, a, b, isOut });
          }

          for (const pid of peerEncIds) {
            const pe = L.encById.get(pid);
            if (!pe) continue;
            drawEnclaveCard(ctx, pe, pal, L, false, true, false, false);
            for (let j = 0; j < pe.nodes.length; j++) drawFlagshipNode(ctx, pe.nodes[j], pal, L, false, null, false);
          }

          drawEnclaveCard(ctx, focusEnc, pal, L, !focusNode, !!focusNode, L.selectedPackageId === focusEnc.id, false);
          for (let j = 0; j < focusEnc.nodes.length; j++) {
            const fn = focusEnc.nodes[j];
            drawFlagshipNode(ctx, fn, pal, L, !!(focusNode && fn.file.i === focusNode.file.i), null, false);
          }

          for (let i = 0; i < touchSyns.length; i++) {
            const { syn, a, b, isOut } = touchSyns[i];
            const isRisk = syn.privateCount > 0 || syn.cycleCount > 0;
            const col = isRisk ? riskCol : (isOut ? outCol : inCol);
            VC.drawGracefulArc(ctx, a.ecx, a.ecy, b.ecx, b.ecy, {
              curvature: syn.from < syn.to ? 0.20 : -0.20,
              maxOffset: 42,
              strokeStyle: col,
              alpha: focusNode ? 0.56 : 0.90,
              lineWidth: clamp(1.3 + Math.log2(syn.count + 1) * 0.45, 1.4, 3.2),
              dash: syn.privateCount > 0 ? [5, 3] : (syn.cycleCount > 0 ? [4, 3] : null),
              arrow: { size: 6, fill: true },
            });
          }
        }

        if (focusNode) {
          const outList = L.fileSynOut.get(focusNode.file.i) || [];
          const inList = L.fileSynIn.get(focusNode.file.i) || [];
          const peerNodes = new Map();
          const drawFileSyns = (edges, isOut) => {
            const dirCol = isOut ? outCol : inCol;
            const lim = Math.min(edges.length, 48);
            for (let i = 0; i < lim; i++) {
              const e = edges[i];
              const peer = L.nodeByIdx.get(isOut ? e.t : e.f);
              if (!peer || peer.isGhost) continue;
              const meta = edgeStyleMeta(e, pal, dirCol);
              VC.drawGracefulArc(
                ctx,
                isOut ? focusNode.x : peer.x, isOut ? focusNode.y : peer.y,
                isOut ? peer.x : focusNode.x, isOut ? peer.y : focusNode.y,
                {
                  curvature: isOut ? 0.22 : -0.22, maxOffset: 40,
                  strokeStyle: meta.col, alpha: 0.92, lineWidth: meta.isSpecial ? 2.1 : 1.65,
                  dash: meta.dash, arrow: { size: 5.5, fill: true },
                }
              );
              if (!peerNodes.has(peer.file.i)) peerNodes.set(peer.file.i, { node: peer, col: meta.col });
            }
          };
          drawFileSyns(inList, false);
          drawFileSyns(outList, true);

          const placed = [];
          const lbls = [{ label: focusNode.file.name, x: focusNode.x, y: focusNode.y, r: focusNode.r + 4, color: pal.text, stroke: pal.text, bold: true }];
          for (const { node, col } of peerNodes.values()) {
            drawFlagshipNode(ctx, node, pal, L, false, col, false);
            lbls.push({ label: node.file.name, x: node.x, y: node.y, r: node.r + 1.5, color: pal.text, stroke: col, bold: false });
          }
          drawFlagshipNode(ctx, focusNode, pal, L, true, pal.text, false);
          drawLabels(VC, ctx, lbls.slice(0, 9), pal, placed, L.w, L.h);

          const statusTxt = focusNode.isGhost ? "Future (post-cutoff)" : focusNode.isBirth ? "Recent Birth" : focusNode.isEdit ? "Recent Edit" : "Active";
          const encLbl = focusEnc ? focusEnc.label : focusNode.encId;
          const fReadout = `${focusNode.file.name} (${encLbl}) · ${fmtLoc(focusNode.file.loc)} LOC · ${statusTxt} · ${inList.length} in / ${outList.length} out`;
          const pw = Math.min(L.w - 24, Math.ceil(measureTxtW(ctx, fReadout, `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`)) + 16);
          drawReadoutPill(VC, ctx, fReadout, L.w - pw - 12, 4, L.w - 24, pal, VC.hoverColor(resolveFileColor(focusNode.file, L.colorAxis, pal.isDark, L.dossier), pal.isDark));
        } else if (focusEnc) {
          const pct = Math.round(focusEnc.locFillFrac * 100);
          const eReadout = `${focusEnc.label} · ${fmtCount(focusEnc.activeFiles)}/${fmtCount(focusEnc.totalFiles)} files · ${fmtLoc(focusEnc.activeLoc)} LOC (${pct}%) · ${fmtCount(inSynCount)} in / ${fmtCount(outSynCount)} out synapses`;
          const pw = Math.min(L.w - 24, Math.ceil(measureTxtW(ctx, eReadout, `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`)) + 16);
          drawReadoutPill(VC, ctx, eReadout, L.w - pw - 12, 4, L.w - 24, pal, VC.hoverColor(pickEnclaveHue(focusEnc, pal.isDark, L.colorAxis, L.dIdx), pal.isDark));
        }
      },

      hitTest(L, x, y) {
        if (!L || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        if (y >= L.h - L.footerH) return null;
        for (let i = 0; i < L.enclaves.length; i++) {
          const enc = L.enclaves[i];
          if (x < enc.x || x > enc.x + enc.w || y < enc.y || y > enc.y + enc.h) continue;
          let best = null, bestD = Infinity;
          for (let j = 0; j < enc.nodes.length; j++) {
            const n = enc.nodes[j];
            const d = Math.hypot(x - n.x, y - n.y);
            if (d <= Math.max(7, n.r + 4) && d < bestD) { bestD = d; best = n; }
          }
          if (best) return { type: "file", file: best.file, x: best.x, y: best.y };
          return { type: "package", pkg: enc.pkg, rect: { x: enc.x, y: enc.y, w: enc.w, h: enc.h } };
        }
        return null;
      },
    };
  }

  const VizzDossierPlatesLensesD = Object.freeze({ makeVertebralSpinePlate, makeChronicleStrataPlate });
  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierPlatesLensesD;
  if (typeof window !== "undefined") window.VizzDossierPlatesLensesD = VizzDossierPlatesLensesD;
})();
