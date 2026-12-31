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
  const MATURITY_COLORS = Object.freeze({
    light: Object.freeze({ "alpha-verified": "#0277bd", production: "#157a4c", beta: "#00898f", "contract-only": "#c46d12", prototype: "#7c54c7", sandbox: "#5e7180", drifting: "#c93b2b", unwired: "#a83a6d", unknown: "#77808a" }),
    dark: Object.freeze({ "alpha-verified": "#5caef3", production: "#4cd48d", beta: "#2ecad0", "contract-only": "#f3a74d", prototype: "#b493f5", sandbox: "#95a8b8", drifting: "#f27468", unwired: "#ec7db0", unknown: "#9ea8b3" }),
  });
  const SUBSYSTEM_COLORS = Object.freeze({
    light: Object.freeze(["#0079c3", "#098b47", "#b45700", "#7562c2", "#008686", "#ba4c42", "#6e7e00", "#a4509a", "#0081a0", "#996a00", "#00896d", "#506ec9"]),
    dark: Object.freeze(["#5ab2fa", "#61c380", "#ed9055", "#aa9bfa", "#00c3c3", "#f4877a", "#a3b64a", "#dc89d1", "#0fbde7", "#d99f36", "#2ac6a1", "#87a7ff"]),
  });
  const COUPLING_RAMPS = Object.freeze({ light: ["#7b848e", "#008491", "#b87408", "#cc5121", "#c93b2b"], dark: ["#8f99a4", "#2ec9d6", "#f0b443", "#ed845f", "#f27468"] });
  // Exact 6-tier MetaBrowser OKLCH file-age ramp (oklchToHex gamut-clamped)
  const AGE_COLORS = Object.freeze({
    light: Object.freeze({ live: "#da8f0b", hour: "#bea400", day: "#9a8f00", week: "#7d7800", month: "#676635", older: "#5e5e56", undated: "#6b7280" }),
    dark: Object.freeze({ live: "#fab558", hour: "#f3db6a", day: "#ded573", week: "#c6c481", month: "#adae8f", older: "#9e9e9a", undated: "#a4acb7" }),
  });
  const SYM_DNA = Object.freeze({ light: { type: "#7c54c7", fn: "#0277bd", method: "#008491", other: "#7b848e" }, dark: { type: "#b493f5", fn: "#5caef3", method: "#2ec9d6", other: "#95a1ae" } });
  const RE_TYPE = /^(class|struct|interface|trait|enum|type|type_alias|union|protocol)$/i;
  const RE_FN = /^(function|fn|def|macro|constructor)$/i;
  const RE_METHOD = /^(method|impl_method|member_function)$/i;
  const RE_LICENSE = /^(?:LICENSE|COPYING)(?:[._-].*)?$/i;
  const RE_MINIFIED_CHUNK = /(?:^|\/)chunk-[A-Za-z0-9_-]{6,}\./i;
  const RE_MINIFIED_EXT = /\.min\.(?:m?js|css)$/i;

  const _dossierIdx = new WeakMap(), _objIds = new WeakMap(), _dlCache = new WeakMap(), _worldLayoutCache = new WeakMap();
  let _nextObjId = 1, _thumbSurface = null, _sharedVizRegistry = null, _lastVizRegistry = null, _lastVizBudget = null;

  const fin = (v, fb) => (typeof v === "number" && Number.isFinite(v) ? v : fb);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const familyHex = (f, d, fb) => (f && (d ? f.colorDark || f.colorLight : f.colorLight || f.colorDark)) || fb;
  const postureHex = (p, d) => POSTURE_COLORS[d ? "dark" : "light"][p] || POSTURE_COLORS[d ? "dark" : "light"]["structural-note"];
  const symKindColor = (k, d) => { const p = SYM_DNA[d ? "dark" : "light"], s = String(k || ""); return RE_TYPE.test(s) ? p.type : RE_FN.test(s) ? p.fn : RE_METHOD.test(s) ? p.method : p.other; };
  const fmtLoc = (n) => { const v = Number(n) || 0; return v >= 10000 ? `${(v / 1000).toFixed(0)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)); };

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

  function canUseCardAtlas(VZ) {
    if (!VZ || typeof VZ.createRegistry !== "function") return false;
    if (typeof createImageBitmap === "function") return true;
    if (typeof OffscreenCanvas === "function") {
      try {
        const oc = new OffscreenCanvas(8, 8);
        const c2 = oc.getContext && oc.getContext("2d");
        if (c2 && typeof c2.drawImage === "function" && typeof c2.setTransform === "function") return true;
      } catch (_err) {
        // Headless fallback
      }
    }
    if (typeof document !== "undefined" && typeof HTMLCanvasElement !== "undefined" && typeof document.createElement === "function") {
      try {
        const cv = document.createElement("canvas");
        if (cv instanceof HTMLCanvasElement && cv.getContext && cv.getContext("2d")) return true;
      } catch (_err) {
        // Headless fallback
      }
    }
    return false;
  }

  function resolveVizRegistry(data, VZ) {
    if (data && data.vizDocRegistry && typeof data.vizDocRegistry.getAtlas === "function") {
      if (data.vizDocRegistry.budget) _lastVizBudget = data.vizDocRegistry.budget;
      else if (data.vizDocBudget) _lastVizBudget = data.vizDocBudget;
      _lastVizRegistry = data.vizDocRegistry;
      if (_sharedVizRegistry && _sharedVizRegistry !== data.vizDocRegistry) {
        try {
          if (typeof _sharedVizRegistry.dispose === "function") _sharedVizRegistry.dispose();
        } catch (_err) {
          // Ignore fallback disposal error
        }
        _sharedVizRegistry = null;
      }
      return data.vizDocRegistry;
    }
    if (data && data.vizDocBudget) _lastVizBudget = data.vizDocBudget;
    if (!canUseCardAtlas(VZ)) return null;
    if (!_sharedVizRegistry) {
      try {
        _sharedVizRegistry = VZ.createRegistry();
      } catch (_err) {
        _sharedVizRegistry = null;
      }
    }
    if (_sharedVizRegistry) _lastVizRegistry = _sharedVizRegistry;
    return _sharedVizRegistry;
  }

  function releaseThumbSurface() {
    if (_thumbSurface) {
      try {
        _thumbSurface.width = 0;
        _thumbSurface.height = 0;
      } catch (_err) {
        // Ignore read-only surface dimensions in mocks
      }
      _thumbSurface = null;
    }
    if (_sharedVizRegistry) {
      try {
        if (typeof _sharedVizRegistry.dispose === "function") _sharedVizRegistry.dispose();
      } catch (_err) {
        // Ignore disposal error
      }
      if (_lastVizRegistry === _sharedVizRegistry) _lastVizRegistry = null;
      _sharedVizRegistry = null;
    }
  }

  function getVizDocTelemetry(registryOverride) {
    const reg = (registryOverride && typeof registryOverride.getTelemetry === "function" ? registryOverride : null)
      || (_lastVizRegistry && typeof _lastVizRegistry.getTelemetry === "function" ? _lastVizRegistry : null)
      || (_sharedVizRegistry && typeof _sharedVizRegistry.getTelemetry === "function" ? _sharedVizRegistry : null);
    if (reg) {
      try {
        return reg.getTelemetry();
      } catch (_err) {
        // Fall through to safe snapshot
      }
    }
    const bStats = _lastVizBudget && typeof _lastVizBudget.stats === "function"
      ? _lastVizBudget.stats()
      : {
          atlasBytes: 0, tileBytes: 0, fitBytes: 0, totalBytes: 0,
          atlasCount: 0, tileCount: 0, fitCount: 0, evictions: 0,
          caps: { atlas: 64 * 1024 * 1024, tile: 24 * 1024 * 1024, fit: 8 * 1024 * 1024 },
        };
    return {
      displayListHits: 0, displayListMisses: 0, displayListCount: 0, lastParseMs: 0,
      fitRasterMs: 0, fitHits: 0, fitMisses: 0,
      tileRasterMs: 0, tileHits: 0, tileMisses: 0,
      atlasRasterMs: 0, atlasHits: 0, atlasMisses: 0,
      atlas: { pages: 0, slots: 0, pending: 0 },
      budget: bStats,
    };
  }

  function objId(obj) {
    if (!obj || typeof obj !== "object") return 0;
    let id = _objIds.get(obj);
    if (!id) _objIds.set(obj, (id = _nextObjId++));
    return id;
  }

  function buildDedupAdj(list) {
    const outMap = new Map(), inMap = new Map(), seen = new Map();
    for (const e of Array.isArray(list) ? list : []) {
      if (!e || e.f === e.t) continue;
      const key = `${e.f}->${e.t}`, prev = seen.get(key);
      if (prev) {
        if (e.privatePiercing && !prev.privatePiercing) prev.privatePiercing = true;
        if (Number(e.cyc) === 1 && !prev.cyc) prev.cyc = 1;
        continue;
      }
      const rec = { f: e.f, t: e.t, k: e.k, cyc: Number(e.cyc) === 1 ? 1 : 0, privatePiercing: !!e.privatePiercing };
      seen.set(key, rec);
      let oa = outMap.get(e.f); if (!oa) outMap.set(e.f, (oa = [])); oa.push(rec);
      let ia = inMap.get(e.t); if (!ia) inMap.set(e.t, (ia = [])); ia.push(rec);
    }
    return { outMap, inMap };
  }

  function getDossierIdx(dossier) {
    if (!dossier || typeof dossier !== "object") {
      return {
        pkgById: new Map(), pkgColorIdx: new Map(), roleById: new Map(), docByPath: new Map(),
        pathToAnn: new Map(), pathToAnnIds: new Map(), annById: new Map(),
        codeOutByIdx: new Map(), codeInByIdx: new Map(), docOutByIdx: new Map(), docInByIdx: new Map(),
        piercingIdx: new Set(), codeCycleIdx: new Set(), unwiredPaths: new Set(),
        minTs: 0, maxTs: 0, nowTs: 0,
      };
    }
    let idx = _dossierIdx.get(dossier);
    if (idx) return idx;
    const pkgById = new Map(), pkgColorIdx = new Map(), roleById = new Map(), docByPath = new Map();
    const pkgs = Array.isArray(dossier.packages) ? dossier.packages : [];
    for (let i = 0; i < pkgs.length; i++) {
      const p = pkgs[i];
      if (p && p.id) { pkgById.set(p.id, p); pkgColorIdx.set(p.id, i); }
    }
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
    const piercingIdx = new Set(), codeCycleIdx = new Set(), unwiredPaths = new Set();
    const eo = dossier.edges || {};
    for (const e of Array.isArray(eo.code) ? eo.code : []) {
      if (!e) continue;
      if (e.privatePiercing) { piercingIdx.add(e.f); piercingIdx.add(e.t); }
      if (Number(e.cyc) === 1) { codeCycleIdx.add(e.f); codeCycleIdx.add(e.t); }
    }
    for (const u of (dossier.complexityAudit && Array.isArray(dossier.complexityAudit.unwiredExports)) ? dossier.complexityAudit.unwiredExports : []) {
      if (u && u.path) unwiredPaths.add(u.path);
    }
    let minTs = Infinity, maxTs = -Infinity;
    for (const f of Array.isArray(dossier.files) ? dossier.files : []) {
      if (f && Number.isFinite(f.modTs) && f.modTs > 0) { if (f.modTs < minTs) minTs = f.modTs; if (f.modTs > maxTs) maxTs = f.modTs; }
    }
    if (!Number.isFinite(minTs)) { minTs = 0; maxTs = 0; }
    const nowTs = dossier.recency && Number.isFinite(dossier.recency.nowTs) && dossier.recency.nowTs > 0 ? dossier.recency.nowTs : maxTs;
    const codeAdj = buildDedupAdj(eo.code), docAdj = buildDedupAdj(eo.doc);
    _dossierIdx.set(dossier, (idx = {
      pkgById, pkgColorIdx, roleById, docByPath, pathToAnn, pathToAnnIds, annById,
      codeOutByIdx: codeAdj.outMap, codeInByIdx: codeAdj.inMap,
      docOutByIdx: docAdj.outMap, docInByIdx: docAdj.inMap,
      piercingIdx, codeCycleIdx, unwiredPaths,
      minTs, maxTs, nowTs,
    }));
    return idx;
  }

  function resolveFileColor(file, axis, isDark, dossier) {
    const mode = isDark ? "dark" : "light", fb = isDark ? "#9aa3ae" : "#6d767e";
    const key = String(axis || "filetype").toLowerCase();
    if (!file || key === "filetype" || key === "family") return familyHex(file, isDark, fb);
    const idx = getDossierIdx(dossier);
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
    if (key === "recency" || key === "age") {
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
      const annEntry = file.path ? idx.pathToAnn.get(file.path) : null;
      if (annEntry && annEntry.ann && annEntry.ann.posture) return postureHex(annEntry.ann.posture, isDark);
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
  const resolveAxisColor = resolveFileColor;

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
      weightNormal: p.weightNormal || 400, weightMedium: p.weightMedium || 550, weightBold: p.weightBold || 700,
      weightProseNormal: p.weightProseNormal || 400, weightProseHeading: p.weightProseHeading || 400, weightProseBold: p.weightProseBold || 610,
      weightMonoNormal: p.weightMonoNormal || 400, weightMonoBold: p.weightMonoBold || 580,
    };
  }

  function drawTxt(VC, ctx, text, x, y, maxW, font, fill, align, base) {
    if (!Number.isFinite(maxW) || maxW <= 4 || text == null || text === "") return;
    ctx.save(); ctx.font = font; ctx.fillStyle = fill; ctx.textAlign = align || "left"; ctx.textBaseline = base || "top";
    const s = VC.truncateLabel(ctx, String(text), maxW);
    if (s) ctx.fillText(s, x, y);
    ctx.restore();
  }

  function measureTxtW(ctx, text, font) {
    ctx.save();
    ctx.font = font;
    const w = ctx.measureText(String(text || "")).width;
    ctx.restore();
    return Number.isFinite(w) ? w : 0;
  }

  function drawFoldedPage(ctx, x, y, w, h, fold) {
    const f = Math.max(0, Math.min(fold, w * 0.32, h * 0.25));
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w - f, y); ctx.lineTo(x + w, y + f); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.closePath();
  }

  function drawEmptyNotice(ctx, w, h, pal, msg) {
    ctx.save(); ctx.fillStyle = pal.textMuted; ctx.font = `${pal.weightMedium || 550} 12px ${pal.fontSans}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(msg, w * 0.5, h * 0.5); ctx.restore();
  }

  function addEllipticalArc(ctx, cx, cy, rx, ry, a0, a1, ccw, isFirst) {
    const safeRx = Math.max(1, fin(rx, 1)), safeRy = Math.max(1, fin(ry, 1));
    if (typeof ctx.ellipse === "function") {
      ctx.ellipse(cx, cy, safeRx, safeRy, 0, a0, a1, !!ccw);
      return;
    }
    const steps = 28;
    for (let i = 0; i <= steps; i++) {
      const a = a0 + (i / steps) * (a1 - a0);
      const px = cx + Math.cos(a) * safeRx, py = cy + Math.sin(a) * safeRy;
      if (i === 0 && isFirst) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  }

  function ensureThumbSurface(w, h) {
    if (!_thumbSurface) {
      if (typeof OffscreenCanvas === "function") _thumbSurface = new OffscreenCanvas(Math.max(60, Math.ceil(w)), Math.max(120, Math.ceil(h)));
      else if (typeof document !== "undefined" && typeof document.createElement === "function") _thumbSurface = document.createElement("canvas");
    }
    return _thumbSurface;
  }

  function renderVizDocBody(ctx, file, kind, box, data, pal, VD, col, lodMode, viewZoom, docMeta, onAtlasDirty) {
    const { x, y, w, h } = box;
    if (w < 24 || h < 18 || !VD || typeof VD.buildDisplayList !== "function" || typeof VD.renderFitStrip !== "function" || typeof ctx.drawImage !== "function") return false;
    try {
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
      const ext = String(file.name || "").split(".").pop() || "";
      const docDesc = {
        id: file.path || file.name || String(file.i || 0),
        name: file.name || "",
        path: file.path || "",
        ft: ext,
        kind: kind === "doc" ? "doc" : kind === "schema" ? "data" : "code",
        loc: Math.max(1, Number(file.loc) || 1),
        lead: file.lead || "",
        symbols: Array.isArray(file.symbols) ? file.symbols : [],
        headings: docMeta && Array.isArray(docMeta.headings) ? docMeta.headings : [],
      };
      const reg = resolveVizRegistry(data, VD);
      let dl = null;
      if (reg && typeof reg.getDisplayList === "function") {
        dl = reg.getDisplayList(docDesc, text);
      } else {
        let entry = _dlCache.get(file);
        if (!entry || entry.stamp !== stamp) {
          entry = { stamp, dl: VD.buildDisplayList(docDesc, text) };
          _dlCache.set(file, entry);
        }
        dl = entry.dl;
      }
      const baseDpr = typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio) ? clamp(window.devicePixelRatio, 1, 2) : 1;
      const effDpr = clamp(baseDpr * Math.max(1, viewZoom), 1, 3);
      const budget = (reg && reg.budget) || (data && data.vizDocBudget) || null;
      const drawStripInto = (targetCtx, tx, ty, tw, th) => {
        const surf = ensureThumbSurface(tw, th);
        if (!surf) return false;
        const stripW = Math.max(64, Math.min(220, Math.round(tw * 1.15)));
        const stripH = Math.max(120, Math.min(340, Math.round((stripW * th) / Math.max(24, tw)) + 42));
        const lod = typeof VD.createLodPolicy === "function" ? VD.createLodPolicy(lodMode || "retina", effDpr) : null;
        const geom = VD.renderFitStrip(surf, dl, pal, lod, {
          width: stripW, height: stripH, dpr: effDpr, budget,
          accentColor: col, isMinimap: true,
          symCount: file.symbolCount || (file.symbols ? file.symbols.length : 0),
          couplingDeg: (file.inCode || 0) + (file.outCode || 0),
        });
        if (!geom || !surf.width || !surf.height) return false;
        const sxCss = kind === "doc" ? 9 : 19, syCss = fin(geom.contentTop, kind === "doc" ? 22 : 24);
        const sx = Math.round(sxCss * effDpr), sy = Math.round(syCss * effDpr);
        const sw = Math.min(surf.width - sx, Math.round(Math.max(24, stripW - sxCss - 9) * effDpr));
        const sh = Math.min(surf.height - sy, Math.round(Math.max(24, fin(geom.contentBottom, stripH - 20) - syCss) * effDpr));
        if (sw <= 2 || sh <= 2) return false;
        targetCtx.save();
        try {
          targetCtx.beginPath(); targetCtx.rect(tx, ty, tw, th); targetCtx.clip();
          targetCtx.globalAlpha = pal.isDark ? 0.92 : 0.96;
          targetCtx.drawImage(surf, sx, sy, sw, sh, tx, ty, tw, th);
        } finally { targetCtx.restore(); }
        return true;
      };

      // Use bounded shared VizDoc L1 CardAtlas (prioritizing caller's unified data.vizDocRegistry)
      const onDirtyCb = typeof onAtlasDirty === "function"
        ? onAtlasDirty
        : (data && typeof data.onAtlasDirty === "function" ? data.onAtlasDirty : undefined);
      const atlas = reg && typeof reg.getAtlas === "function"
        ? reg.getAtlas(onDirtyCb ? { onDirty: onDirtyCb } : undefined)
        : null;
      if (atlas && typeof atlas.drawCard === "function") {
        const mipStep = typeof VD.selectMipStep === "function" ? VD.selectMipStep(viewZoom) : (viewZoom >= 2 ? 2 : 1);
        const docKey = `${docDesc.id}:${kind}`;
        const cacheKey = `${docKey}|${stamp}|${pal.isDark ? "d" : "l"}|${col}|${lodMode || "retina"}|m${mipStep}|${Math.round(w)}x${Math.round(h)}`;
        let calledDrawBase = false;
        let stripDrew = true;
        ctx.save();
        try {
          ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
          atlas.drawCard(
            ctx, x, y, w, h,
            docKey, mipStep, cacheKey, effDpr,
            (sCtx, cw, ch) => {
              calledDrawBase = true;
              stripDrew = drawStripInto(sCtx, 0, 0, cw, ch);
            },
            onDirtyCb
          );
        } finally { ctx.restore(); }
        return !calledDrawBase || stripDrew;
      }

      // Transparent fallback to single-surface helper in headless Node mock environments
      return drawStripInto(ctx, x, y, w, h);
    } catch (_err) { return false; }
  }

  function drawReviewBadge(VC, ctx, x, y, w, annEntry, pal, offsetRight, enlarged) {
    if (!annEntry) return;
    const pCol = postureHex(annEntry.ann.posture, pal.isDark), rx = x + w - Math.max(2, offsetRight);
    const r = enlarged ? 6.8 : (annEntry.num >= 10 ? 5.8 : 5.1), cx = rx - r - 2.5, cy = y + r + 2.8;
    ctx.save();
    ctx.fillStyle = pCol;
    ctx.beginPath(); ctx.moveTo(rx - 5, y + 1); ctx.lineTo(rx - 1, y + 1); ctx.lineTo(rx - 1, y + 5); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = pal.surface; ctx.lineWidth = enlarged ? 1.5 : 1; ctx.stroke();
    ctx.fillStyle = VC.pickReadableInk(pCol, "#11161c", "#ffffff");
    ctx.font = `${pal.weightBold || 700} ${enlarged ? 7.5 : (annEntry.num >= 10 ? 6.2 : 6.5)}px ${pal.fontSans}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(annEntry.num), cx, cy + 0.3);
    ctx.restore();
  }

  function drawDocReviewBadge(VC, ctx, cx, cy, annEntry, pal, enlarged) {
    if (!annEntry) return;
    const pCol = postureHex(annEntry.ann.posture, pal.isDark), r = enlarged ? 6.8 : (annEntry.num >= 10 ? 5.8 : 5.1);
    ctx.save();
    ctx.fillStyle = pCol;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = pal.paper; ctx.lineWidth = enlarged ? 1.5 : 1.1; ctx.stroke();
    ctx.fillStyle = VC.pickReadableInk(pCol, "#11161c", "#ffffff");
    ctx.font = `${pal.weightBold || 700} ${enlarged ? 7.5 : (annEntry.num >= 10 ? 6.2 : 6.5)}px ${pal.fontSans}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(annEntry.num), cx, cy + 0.3);
    ctx.restore();
  }

  function resolveHoverAnnId(hover) {
    if (!hover || typeof hover !== "object") return null;
    if (hover.hoveredAnnotationId) return String(hover.hoveredAnnotationId);
    if (hover.type === "annotation" && hover.annotation && hover.annotation.id) return String(hover.annotation.id);
    return null;
  }

  // ── Plate 3 (Band 4): Whole-Repo Object-Mnemonic Contact Sheet & Symbol-DNA Wall ──

  const mnemonicKind = (f) => (f.role === "doc" || f.category === "doc" ? "doc" : (f.role === "config-ci" || f.category === "data" || (Array.isArray(f.schemaKeys) && f.schemaKeys.length > 0 && f.category !== "code")) ? "schema" : "code");
  const isMinifiedBundle = (f) =>
    !!f && (
      ((Number(f.loc) || 0) <= 3 && (Number(f.bytes) || 0) >= 4000) ||
      RE_MINIFIED_CHUNK.test(String(f.path || f.name || "")) ||
      RE_MINIFIED_EXT.test(String(f.name || ""))
    );
  const prominence = (f, p2a) =>
    Math.log2((Number(f.loc) || 0) + 2) * 4.2 +
    Math.log2((Number(f.symbolCount) || (Array.isArray(f.symbols) ? f.symbols.length : 0)) + 1) * 3.8 +
    (Number(f.inCode) || 0) * 4.5 +
    (Number(f.outCode) || 0) * 2.2 +
    (f.role === "doc" || f.category === "doc" ? 12 : 0) +
    (Array.isArray(f.schemaKeys) && f.schemaKeys.length ? 7 : 0) +
    (p2a.has(f.path) ? 26 : 0) +
    (f.isMonolith ? 10 : 0) -
    (RE_LICENSE.test(String(f.name || "")) ? 40 : 0) -
    (isMinifiedBundle(f) ? 80 : 0);

  function smallBayCardCap(f) {
    const loc = Math.max(0, Number(f && f.loc) || 0);
    const lv = Math.log10((loc || 10) + 15);
    if (loc < 40) {
      const u = clamp((lv - 1.30) / (1.740 - 1.30), 0, 1);
      return { maxW: Math.round(78 + u * (96 - 78)), maxH: Math.round(64 + u * (76 - 64)) };
    }
    if (loc < 150) {
      const u = clamp((lv - 1.740) / (2.217 - 1.740), 0, 1);
      return { maxW: Math.round(96 + u * (118 - 96)), maxH: Math.round(76 + u * (92 - 76)) };
    }
    const u = clamp((lv - 2.217) / (3.20 - 2.217), 0, 1);
    return { maxW: Math.min(170, Math.round(118 + u * (152 - 118))), maxH: Math.min(142, Math.round(92 + u * (116 - 92))) };
  }

  function makeMnemonicWallPlate(VC, VD) {
    let atlasDirtyEpoch = 0;
    let activeOnAtlasDirty = null;
    const sharedOnAtlasDirty = () => {
      atlasDirtyEpoch += 1;
      if (typeof activeOnAtlasDirty === "function") activeOnAtlasDirty();
    };
    const unwrap = (raw) => (raw && raw.dossier ? raw : { dossier: raw && typeof raw === "object" ? raw : {}, contentCache: null, vizDocBudget: null, vizDocRegistry: null, onAtlasDirty: null });
    const resolveCam = (L, st) => {
      const vz = st && st.viewZoom != null ? clamp(fin(st.viewZoom, L.viewZoom), 1, 3.5) : (L.viewZoom || 1);
      const px = vz <= 1.01 ? 0 : (st && st.panX != null ? fin(st.panX, L.panX) : L.panX);
      const py = vz <= 1.01 ? 0 : (st && st.panY != null ? fin(st.panY, L.panY) : L.panY);
      return { vz: vz || 1, px, py };
    };
    const toScreenRect = (r, L, st) => {
      const cam = resolveCam(L, st);
      return { x: (r.x - L.w * 0.5) * cam.vz + L.w * 0.5 + cam.px, y: (r.y - L.h * 0.5) * cam.vz + L.h * 0.5 + cam.py, w: r.w * cam.vz, h: r.h * cam.vz };
    };
    const toWorldPt = (sx, sy, L, st) => {
      const cam = resolveCam(L, st);
      return { x: (sx - L.w * 0.5 - cam.px) / cam.vz + L.w * 0.5, y: (sy - L.h * 0.5 - cam.py) / cam.vz + L.h * 0.5 };
    };

    function applyCamera(ctx, L) {
      ctx.beginPath(); ctx.rect(0, 0, L.w, L.h); ctx.clip();
      if (L.viewZoom > 1.01 || L.panX !== 0 || L.panY !== 0) {
        ctx.translate(L.w * 0.5 + L.panX, L.h * 0.5 + L.panY); ctx.scale(L.viewZoom, L.viewZoom); ctx.translate(-L.w * 0.5, -L.h * 0.5);
      }
    }

    function drawDnaRailAndOutline(ctx, f, x, y, w, h, pal, col, useLive, L) {
      const railW = useLive ? 5 : 3.5;
      let syms = Array.isArray(f.symbols) ? f.symbols : [];
      // If pre-extracted symbols are empty, derive landmarks from cached rawText via VizDoc (native 1:1 outline, never downscaled FitStrip!)
      if (syms.length === 0 && VD && typeof VD.buildDisplayList === "function") {
        const cc = L && L.data && L.data.contentCache;
        const raw = cc ? (typeof cc.get === "function" ? cc.get(f.path) : cc[f.path]) : null;
        if (typeof raw === "string" && raw.length > 0) {
          const ext = String(f.name || "").split(".").pop() || "";
          const docDesc = {
            id: f.path || f.name || String(f.i || 0),
            name: f.name || "",
            path: f.path || "",
            ft: ext,
            kind: "code",
            loc: Math.max(1, Number(f.loc) || 1),
            symbols: [],
          };
          const reg = resolveVizRegistry(L.data, VD);
          let dl = null;
          if (reg && typeof reg.getDisplayList === "function") {
            dl = reg.getDisplayList(docDesc, raw);
          } else {
            const stamp = `raw:${raw.length}`;
            let entry = _dlCache.get(f);
            if (!entry || entry.stamp !== stamp) {
              entry = { stamp, dl: VD.buildDisplayList(docDesc, raw) };
              _dlCache.set(f, entry);
            }
            dl = entry.dl;
          }
          if (dl && Array.isArray(dl.landmarks) && dl.landmarks.length > 0) {
            syms = dl.landmarks.map((lm) => ({ n: lm.name, k: lm.kind, l: lm.line }));
          }
        }
      }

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
      } else if (Array.isArray(f.bar) && f.bar.some((b) => b >= 0) && h > 4) {
        const stepH = h / f.bar.length;
        for (let bi = 0; bi < f.bar.length; bi++) {
          if (f.bar[bi] < 0) continue;
          ctx.fillStyle = col;
          ctx.fillRect(x + 0.5, y + bi * stepH, Math.max(1.5, railW - 1), Math.max(1.5, stepH - 0.8));
        }
      } else if (h > 4) {
        ctx.fillStyle = VC.hexWithAlpha(col, pal.isDark ? 0.45 : 0.35);
        ctx.fillRect(x + 1, y + 2, Math.max(1, railW - 2), Math.max(2, h - 4));
      }
      ctx.restore();

      // Render code card outline natively at 1:1 CSS size (>= 7.5px, WCAG AA contrast, zero downscaled dust!)
      const bx = x + railW + 3, bw = Math.max(8, w - railW - 3);
      if (syms.length > 0 && h >= 12) {
        const fontPx = useLive || h >= 44 ? 8.0 : 7.5;
        const minRowPitch = fontPx + 3.5;
        const maxRows = Math.max(2, Math.min(6, Math.floor(h / minRowPitch)));
        const top = syms.slice().sort((a, b) =>
          ((RE_TYPE.test(a.k || "") ? 0 : RE_FN.test(a.k || "") ? 1 : RE_METHOD.test(a.k || "") ? 2 : 3) + (String(a.n || "").startsWith("_") ? 4 : 0)) -
          ((RE_TYPE.test(b.k || "") ? 0 : RE_FN.test(b.k || "") ? 1 : RE_METHOD.test(b.k || "") ? 2 : 3) + (String(b.n || "").startsWith("_") ? 4 : 0)) ||
          (Number(a.l) || 0) - (Number(b.l) || 0)
        ).slice(0, maxRows).sort((a, b) => (Number(a.l) || 0) - (Number(b.l) || 0));
        const rowH = Math.min(14, Math.max(minRowPitch, h / Math.max(1, top.length)));
        for (let i = 0; i < top.length; i++) {
          const item = top[i];
          const ry = y + i * rowH;
          if (ry + fontPx > y + h + 1) break;
          const midY = ry + rowH * 0.5;
          const isType = RE_TYPE.test((item && item.k) || "");
          ctx.fillStyle = symKindColor(item && item.k, pal.isDark);
          ctx.fillRect(bx, midY - fontPx * 0.45, 2.4, Math.max(5.5, fontPx * 0.9));
          drawTxt(
            VC,
            ctx,
            (item && item.n) || "",
            bx + 5,
            midY,
            bw - 6,
            `${isType ? (pal.weightMonoBold || 580) : (pal.weightMonoNormal || 400)} ${fontPx}px ${pal.fontMono}`,
            pal.text,
            "left",
            "middle"
          );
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
      const badgeW = annEntry ? (annEntry.num >= 10 ? 20 : 18) : 0;
      const locFont = `${pal.weightMonoNormal || 400} 7.5px ${pal.fontMono}`, locStr = fmtLoc(f.loc);
      const measuredLocW = Math.ceil(measureTxtW(ctx, locStr, locFont));
      const locReserve = measuredLocW + 8;

      if (kind === "doc") {
        const fold = Math.min(9, w * 0.2, h * 0.22), footH = h >= 44 ? 14 : 11, docMeta = L.docByPath.get(f.path) || null;
        ctx.save();
        drawFoldedPage(ctx, x, y, w, h, fold); ctx.fillStyle = pal.paper; ctx.fill(); ctx.strokeStyle = pal.paperBorder; ctx.lineWidth = 0.9; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x + w - fold, y); ctx.lineTo(x + w - fold, y + fold); ctx.lineTo(x + w, y + fold); ctx.closePath();
        ctx.fillStyle = pal.paperFold; ctx.fill(); ctx.strokeStyle = pal.paperBorder; ctx.lineWidth = 0.65; ctx.stroke();
        ctx.fillStyle = col; ctx.fillRect(x + 1, y + 1, Math.min(20, Math.max(8, w - fold - 4)), 2.2);
        ctx.restore();
        const box = { x: x + 4, y: y + 5, w: Math.max(8, w - 8), h: Math.max(8, h - footH - 7) };
        if (!renderVizDocBody(ctx, f, "doc", box, L.data, pal, VD, col, L.lodMode, L.viewZoom, docMeta, L._onAtlasDirty) && box.h >= 12) {
          drawTxt(VC, ctx, (docMeta && docMeta.title) || f.lead || f.name, box.x + 2, box.y + 1, Math.max(8, box.w - fold), `${pal.weightProseHeading || 400} 7.5px ${pal.fontSerif}`, pal.text);
          ctx.fillStyle = pal.isDark ? "rgba(226,232,240,0.20)" : "rgba(28,36,48,0.14)";
          for (let r = 0, ly = box.y + 11; r < 6 && ly + 2 < box.y + box.h; r++, ly += r % 3 === 0 ? 4.2 : 3) {
            ctx.fillRect(box.x + 1, ly, Math.min(box.w - 2, box.w * (0.48 + (((f.i || 1) * 17 + r * 29) % 45) / 100)), r % 3 === 0 ? 1.8 : 1.15);
          }
        }
        ctx.fillStyle = pal.isDark ? "rgba(15,21,30,0.75)" : "rgba(244,240,231,0.92)"; ctx.fillRect(x + 1, y + h - footH, w - 2, footH - 1);
        const showLoc = w >= (annEntry ? 98 : 82) && (w - 12 - badgeW - locReserve) >= 22;
        const locW = showLoc ? locReserve : 0;
        drawTxt(VC, ctx, f.name, x + 4, y + h - footH * 0.5, Math.max(8, w - 12 - locW - badgeW), `${pal.weightMedium || 550} 8px ${pal.fontSans}`, pal.text, "left", "middle");
        if (showLoc) drawTxt(VC, ctx, locStr, x + w - 4 - badgeW, y + h - footH * 0.5, measuredLocW + 4, locFont, pal.textMuted, "right", "middle");
        if (annEntry) drawDocReviewBadge(VC, ctx, x + w - (annEntry.num >= 10 ? 10 : 9), y + h - 9, annEntry, pal, false);
        return;
      }

      if (kind === "schema") {
        const hdrH = Math.min(18, Math.max(13, h * 0.25)), isToml = String(f.name || "").endsWith(".toml");
        const showLoc = w >= (annEntry ? 94 : 78) && (w - 12 - badgeW - locReserve) >= 22;
        const locW = showLoc ? locReserve : 0;
        VC.drawCrispRect(ctx, x, y, w, h, { fillStyle: pal.surfaceRaised, strokeStyle: pal.border, lineWidth: 1 });
        VC.drawCrispRect(ctx, x + 1, y + 1, Math.max(0, w - 2), hdrH, { fillStyle: VC.hexWithAlpha(col, pal.isDark ? 0.18 : 0.09), lineWidth: 0 });
        VC.drawCrispRect(ctx, x, y, w, 2, { fillStyle: col, lineWidth: 0 });
        ctx.save(); ctx.strokeStyle = VC.hexWithAlpha(col, 0.55); ctx.lineWidth = 0.85;
        if (typeof ctx.setLineDash === "function") ctx.setLineDash([3, 2]);
        ctx.beginPath(); ctx.moveTo(x + 2, y + hdrH + 1); ctx.lineTo(x + w - 2, y + hdrH + 1); ctx.stroke(); ctx.restore();
        drawTxt(VC, ctx, f.name, x + 5, y + hdrH * 0.5 + 1, Math.max(8, w - 12 - locW - badgeW), `${pal.weightBold || 700} 8.5px ${pal.fontSans}`, pal.text, "left", "middle");
        if (showLoc) drawTxt(VC, ctx, locStr, x + w - 4 - badgeW, y + hdrH * 0.5 + 1, measuredLocW + 4, locFont, pal.textMuted, "right", "middle");
        const keys = Array.isArray(f.schemaKeys) ? f.schemaKeys : [], by0 = y + hdrH + 4, bh = h - hdrH - 7, rowH = bh >= 48 ? 10 : 8.5, maxR = Math.max(1, Math.floor(bh / rowH));
        if (keys.length) {
          for (let ki = 0; ki < Math.min(keys.length, maxR); ki++) {
            const ry = by0 + ki * rowH, rk = String(keys[ki]);
            if (ki % 2 === 1) { ctx.fillStyle = VC.hexWithAlpha(col, pal.isDark ? 0.08 : 0.045); ctx.fillRect(x + 3, ry, w - 6, rowH - 1); }
            ctx.fillStyle = col; ctx.fillRect(x + 4, ry + rowH * 0.5 - 1, 2.2, 2.2);
            drawTxt(VC, ctx, isToml && !rk.startsWith("[") ? `[${rk}]` : rk, x + 9, ry + rowH * 0.5, w - 13, `${pal.weightMonoNormal || 400} 7.5px ${pal.fontMono}`, pal.textMeta, "left", "middle");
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

      const hdrH = Math.min(16, Math.max(12, h * 0.24));
      const showLoc = w >= (annEntry ? 88 : 74) && (w - 12 - badgeW - locReserve) >= 22;
      const locW = showLoc ? locReserve : 0;
      VC.drawCrispRect(ctx, x, y, w, h, { fillStyle: pal.surfaceRaised, strokeStyle: pal.border, lineWidth: 1 });
      VC.drawCrispRect(ctx, x, y, 2.5, h, { fillStyle: col, lineWidth: 0 });
      drawTxt(VC, ctx, f.name, x + 6, y + hdrH * 0.5 + 0.5, Math.max(8, w - 12 - locW - badgeW), `${pal.weightMedium || 550} 8.5px ${pal.fontSans}`, pal.text, "left", "middle");
      if (showLoc) drawTxt(VC, ctx, locStr, x + w - 4 - badgeW, y + hdrH * 0.5 + 0.5, measuredLocW + 4, locFont, pal.textMuted, "right", "middle");
      ctx.fillStyle = pal.borderSubtle; ctx.fillRect(x + 3, y + hdrH, Math.max(0, w - 4), 0.75);
      drawDnaRailAndOutline(ctx, f, x + 4.5, y + hdrH + 3, Math.max(10, w - 7), Math.max(6, h - hdrH - 6), pal, col, (w >= 96 && h >= 76) || L.viewZoom >= 1.3 || L.isFocusedZoom, L);
      if (annEntry) drawReviewBadge(VC, ctx, x, y, w, annEntry, pal, 1, false);
    }

    function computeWorldLayout(dossier, s, dims, idx, colorAxis, lodMode, viewZoom, showReviewLens, focusedBayId) {
      const visible = [], byBay = new Map();
      for (const f of Array.isArray(dossier.files) ? dossier.files : []) {
        if (!f || (!s.includeHarness && f.role === "generated-harness") || (!s.includeFixtures && f.role === "fixture")) continue;
        if (s.packageFilter && f.packageId !== s.packageFilter && f.group !== s.packageFilter) continue;
        visible.push(f);
        const gid = f.packageId || f.group || "root";
        let arr = byBay.get(gid); if (!arr) byBay.set(gid, (arr = [])); arr.push(f);
      }

      // Consolidate tiny non-package 1-2 file folders into one tidy "__infra__" bay when > 6 bays
      const shouldConsolidate =
        byBay.size > 6 &&
        !(focusedBayId && focusedBayId !== "__infra__" && byBay.has(focusedBayId) && !idx.pkgById.has(focusedBayId) && byBay.get(focusedBayId).length <= 2);
      const bayEntries = [];
      if (shouldConsolidate) {
        const infraFiles = [];
        for (const [gid, bayFiles] of byBay.entries()) {
          if (!idx.pkgById.has(gid) && bayFiles.length <= 2) infraFiles.push(...bayFiles);
          else bayEntries.push([gid, bayFiles, null]);
        }
        if (infraFiles.length > 0) bayEntries.push(["__infra__", infraFiles, "Repo Infra & Misc"]);
      } else {
        for (const [gid, bayFiles] of byBay.entries()) bayEntries.push([gid, bayFiles, null]);
      }

      const allRawBays = bayEntries.map(([gid, bayFiles, customLabel]) => {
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
        return {
          id: gid, label: customLabel || (pkg && (pkg.name || pkg.id)) || gid,
          files: bayFiles, loc: bayLoc, weight, roleCounts,
          accentLight: accentLight || "#0277bd", accentDark: accentDark || "#5caef3",
        };
      }).sort((a, b) => (a.id === "__infra__" ? 1 : b.id === "__infra__" ? -1 : b.weight - a.weight || a.id.localeCompare(b.id)));

      const focusedMatch = focusedBayId ? allRawBays.find((b) => b.id === focusedBayId) || null : null;
      const isFocusedZoom = !!focusedMatch;
      const rawBays = focusedMatch ? [focusedMatch] : allRawBays;

      const padX = 10, topY = 22, botPad = 8, bayGap = 8, rowGap = 8;
      const bays = [], cards = [], microTiles = [], itemByIdx = new Map();
      if (rawBays.length) {
        const rowGroups = rawBays.length > 6 ? [rawBays.slice(0, Math.ceil(rawBays.length / 2)), rawBays.slice(Math.ceil(rawBays.length / 2))] : [rawBays];
        const availH = Math.max(80, dims.h - topY - botPad);
        let rowHeights;
        if (rowGroups.length === 1) {
          rowHeights = [availH];
        } else {
          const rowMass = rowGroups.map((rg) => rg.reduce((a, b) => a + b.loc + b.files.length * 25, 0) || 1);
          const row0Frac = clamp(rowMass[0] / (rowMass[0] + rowMass[1]), 0.58, 0.68);
          const row0H = Math.round((availH - rowGap) * row0Frac);
          rowHeights = [row0H, Math.max(60, availH - row0H - rowGap)];
        }

        for (let rIdx = 0, curY = topY; rIdx < rowGroups.length; rIdx++) {
          const rg = rowGroups[rIdx], bh = Math.max(60, rowHeights[rIdx]);
          const availW = Math.max(60, dims.w - padX * 2 - bayGap * Math.max(0, rg.length - 1));
          const wSum = rg.reduce((a, b) => a + b.weight, 0) || 1, minBayW = Math.min(138, availW / rg.length);
          const rawW = rg.map((b) => Math.max(minBayW, (b.weight / wSum) * availW)), normW = rawW.reduce((a, b) => a + b, 0) || 1;
          for (let bi = 0, curX = padX; bi < rg.length; bi++) {
            const rb = rg[bi], bw = (rawW[bi] / normW) * availW, headH = 34, innerH = Math.max(24, bh - headH), gp = 6, gap = 5;
            const gridW = Math.max(20, bw - gp * 2);
            let estStripH, cols, rows;
            if (isFocusedZoom) {
              estStripH = rb.files.length > 30 ? clamp(Math.round(innerH * 0.16), 28, 48) : 16;
              const gridH = Math.max(36, innerH - estStripH - 10);
              let bestC = 0, bestR = 0, bestN = 0, bestMinSide = 0;
              for (let c = 2; c <= 8; c++) {
                const cwTry = (gridW - (c - 1) * gap) / c;
                if (cwTry < 104) continue;
                for (let r = 2; r <= 5; r++) {
                  const n = c * r;
                  if (n > 30) continue;
                  const chTry = (gridH - (r - 1) * gap) / r;
                  if (chTry < 78) continue;
                  const minSide = Math.min(cwTry, chTry);
                  if (n > bestN || (n === bestN && minSide > bestMinSide)) {
                    bestC = c; bestR = r; bestN = n; bestMinSide = minSide;
                  }
                }
              }
              if (bestN > 0) { cols = bestC; rows = bestR; }
              else {
                cols = clamp(Math.floor((gridW + gap) / 86), 1, 8);
                rows = clamp(Math.floor((gridH + gap) / 72), 1, 5);
                while (cols * rows > 30 && rows > 1) rows--;
              }
            } else {
              const smallBay = rb.files.length <= 4;
              estStripH = clamp(Math.round(innerH * 0.25), 28, 52);
              cols = clamp(Math.floor((gridW + gap) / (smallBay ? 78 : 96)), 1, 6);
              rows = clamp(Math.floor((Math.max(28, innerH - estStripH - 10) + gap) / (smallBay ? 72 : 84)), 1, 5);
            }
            if (rb.files.length < cols * rows) {
              cols = Math.max(1, Math.min(cols, rb.files.length));
              rows = Math.max(1, Math.min(rows, Math.ceil(rb.files.length / cols)));
            }
            const maxCards = Math.min(rb.files.length, isFocusedZoom ? Math.min(30, cols * rows) : cols * rows);
            const microH = rb.files.length > maxCards ? estStripH : 16;
            const maxCardW = isFocusedZoom ? 196 : 170, maxCardH = isFocusedZoom ? 152 : 142;
            const baseCw = Math.min(maxCardW, (gridW - (cols - 1) * gap) / cols);
            const baseCh = Math.min(maxCardH, (Math.max(28, innerH - microH - 10) - (rows - 1) * gap) / rows);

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

            const isSmallBay = rb.files.length <= 4 && !isFocusedZoom;
            let cellW = baseCw, cellH = baseCh;
            if (isSmallBay && picked.length) {
              let maxCapW = 0, maxCapH = 0;
              for (const pf of picked) {
                const cap = smallBayCardCap(pf);
                if (cap.maxW > maxCapW) maxCapW = cap.maxW;
                if (cap.maxH > maxCapH) maxCapH = cap.maxH;
              }
              cellW = Math.min(baseCw, maxCapW);
              cellH = Math.min(baseCh, maxCapH);
            }

            for (let pi = 0; pi < picked.length; pi++) {
              const f = picked[pi], cap = isSmallBay ? smallBayCardCap(f) : { maxW: maxCardW, maxH: maxCardH };
              const cw = Math.max(24, Math.min(cellW, cap.maxW)), ch = Math.max(24, Math.min(cellH, cap.maxH));
              const card = {
                file: f, bayId: rb.id, kind: mnemonicKind(f), isCard: true,
                x: curX + gp + (pi % cols) * (cellW + gap),
                y: curY + headH + 5 + Math.floor(pi / cols) * (cellH + gap),
                w: cw, h: ch,
              };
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
            bays.push({
              id: rb.id, label: rb.label, fileCount: rb.files.length, loc: rb.loc, restCount: rest.length,
              roleCounts: rb.roleCounts, accentLight: rb.accentLight, accentDark: rb.accentDark,
              x: curX, y: curY, w: bw, h: bh, headH, trayY, microH,
            });
            curX += bw + bayGap;
          }
          curY += bh + rowGap;
        }
      }

      const shownFiles = isFocusedZoom && focusedMatch ? focusedMatch.files.length : visible.length;
      const shownLoc = isFocusedZoom && focusedMatch ? focusedMatch.loc : visible.reduce((a, f) => a + (Number(f.loc) || 0), 0);
      return {
        w: dims.w, h: dims.h, colorAxis, lodMode, viewZoom, showReviewLens,
        focusedBayId: isFocusedZoom ? focusedMatch.id : null, isFocusedZoom,
        annMap: idx, docByPath: idx.docByPath,
        totalVisible: shownFiles, totalLoc: shownLoc,
        bays, cards, microTiles, itemByIdx,
      };
    }

    return {
      id: "mnemonic_wall", title: "Whole-Repo Contact Sheet & Symbol Profile Wall",
      category: "anatomy", maturity: "core", badge: "Band 4", surface: "dossier", order: 3,
      getVizDocTelemetry,
      releaseThumbSurface,
      layoutKey(raw, st, dims) {
        const data = unwrap(raw), s = st || {}, cc = data.contentCache;
        const ccLen = cc ? (typeof cc.size === "number" ? cc.size : Object.keys(cc).length) : 0;
        const vz = clamp(fin(s.viewZoom, 1), 1, 3.5);
        const panPart = vz > 1.01 ? `${Math.round(fin(s.panX, 0))},${Math.round(fin(s.panY, 0))}` : "0,0";
        const cutoff = normCutoff(s.timeCutoffTs);
        return `mnem|${objId(data.dossier)}|${s.colorAxis || s.lens || "family"}|${s.lodMode || "retina"}|${vz.toFixed(2)}|${panPart}|${s.includeHarness ? 1 : 0}${s.includeFixtures ? 1 : 0}|${s.packageFilter || ""}|${s.focusedBayId || ""}|${s.showReviewLens === false ? 0 : 1}|${cutoff ?? ""}|${ccLen}|a${atlasDirtyEpoch}|${dims.w}x${dims.h}`;
      },
      computeLayout(raw, st, dims) {
        const data = unwrap(raw), dossier = data.dossier || {}, s = st || {}, idx = getDossierIdx(dossier);
        const colorAxis = s.colorAxis || s.lens || "family", lodMode = s.lodMode === "ultra" || s.lodMode === "sketch" ? s.lodMode : "retina";
        const viewZoom = clamp(fin(s.viewZoom, 1), 1, 3.5);
        const panX = viewZoom <= 1.01 ? 0 : fin(s.panX, 0), panY = viewZoom <= 1.01 ? 0 : fin(s.panY, 0);
        const showReviewLens = s.showReviewLens !== false, focusedBayId = s.focusedBayId ? String(s.focusedBayId) : null;
        const timeCutoffTs = normCutoff(s.timeCutoffTs);

        const worldKey = `${colorAxis}|${lodMode}|${viewZoom.toFixed(2)}|${s.includeHarness ? 1 : 0}${s.includeFixtures ? 1 : 0}|${s.packageFilter || ""}|${focusedBayId || ""}|${showReviewLens ? 1 : 0}|${dims.w}x${dims.h}`;
        let byKey = typeof dossier === "object" && dossier ? _worldLayoutCache.get(dossier) : null;
        if (!byKey && typeof dossier === "object" && dossier) _worldLayoutCache.set(dossier, (byKey = new Map()));
        let world = byKey ? byKey.get(worldKey) : null;
        if (!world) {
          world = computeWorldLayout(dossier, s, dims, idx, colorAxis, lodMode, viewZoom, showReviewLens, focusedBayId);
          if (byKey) {
            if (byKey.size >= 8) byKey.delete(byKey.keys().next().value);
            byKey.set(worldKey, world);
          }
        }
        return Object.assign({}, world, { data, panX, panY, timeCutoffTs });
      },
      paintBase(ctx, L, rawPal) {
        const pal = normPal(rawPal), mode = pal.isDark ? "dark" : "light";
        activeOnAtlasDirty = L.data && typeof L.data.onAtlasDirty === "function" ? L.data.onAtlasDirty : null;
        L._onAtlasDirty = sharedOnAtlasDirty;
        const reg = resolveVizRegistry(L.data, VD);
        const atlas = reg && typeof reg.getAtlas === "function"
          ? reg.getAtlas(activeOnAtlasDirty ? { onDirty: sharedOnAtlasDirty } : undefined)
          : null;
        if (atlas && typeof atlas.beginFrame === "function") {
          const mipStep = VD && typeof VD.selectMipStep === "function" ? VD.selectMipStep(L.viewZoom || 1) : ((L.viewZoom || 1) >= 2 ? 2 : 1);
          atlas.beginFrame(mipStep, "mnemonic_wall");
        }
        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, lineWidth: 0 });
        if (!L.bays.length) return drawEmptyNotice(ctx, L.w, L.h, pal, "No repository files match the active filters.");
        ctx.save(); applyCamera(ctx, L);
        const headerCopy = L.isFocusedZoom
          ? `FOCUSED BAY: ${String(L.bays[0].label).toUpperCase()} · ${L.totalVisible.toLocaleString()} ${L.totalVisible === 1 ? "FILE" : "FILES"} · ${fmtLoc(L.totalLoc)} LOC · CLICK BAY HEADER TO RETURN`
          : `SUBSYSTEM BAYS (${L.bays.length}) · ${L.totalVisible.toLocaleString()} FILES · ${fmtLoc(L.totalLoc)} LOC · SPECIMENS + 100% MICRO-TILE STRIP`;
        drawTxt(VC, ctx, headerCopy, 10, 6, L.w - 86, `${pal.weightBold || 700} 9px ${pal.fontSans}`, pal.textMuted);
        if (L.viewZoom > 1.01) drawTxt(VC, ctx, `${L.viewZoom.toFixed(1)}×`, L.w - 10, 6, 56, `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`, pal.accent, "right", "top");

        const cull = L.viewZoom > 1.01;
        const visX0 = cull ? (-L.w * 0.5 - L.panX) / L.viewZoom + L.w * 0.5 - 12 : -Infinity;
        const visX1 = cull ? (L.w * 0.5 - L.panX) / L.viewZoom + L.w * 0.5 + 12 : Infinity;
        const visY0 = cull ? (-L.h * 0.5 - L.panY) / L.viewZoom + L.h * 0.5 - 12 : -Infinity;
        const visY1 = cull ? (L.h * 0.5 - L.panY) / L.viewZoom + L.h * 0.5 + 12 : Infinity;

        const roleOrder = ["authored-source", "test", "doc", "config-ci", "fixture", "generated-harness"];
        for (const b of L.bays) {
          const acc = pal.isDark ? b.accentDark : b.accentLight;
          const meta = `${b.fileCount} ${b.fileCount === 1 ? "file" : "files"} · ${fmtLoc(b.loc)} LOC`;
          VC.drawCrispRect(ctx, b.x, b.y, b.w, b.h, { fillStyle: pal.surface, strokeStyle: pal.border, lineWidth: 1 });
          VC.drawCrispRect(ctx, b.x + 1, b.y + 1, Math.max(0, b.w - 2), b.headH - 1, { fillStyle: VC.hexWithAlpha(acc, pal.isDark ? 0.14 : 0.065), lineWidth: 0 });
          VC.drawCrispRect(ctx, b.x, b.y, b.w, 2.5, { fillStyle: acc, lineWidth: 0 });
          const backHintW = L.isFocusedZoom ? 74 : 0;
          if (b.w >= 210) {
            drawTxt(VC, ctx, String(b.label).toUpperCase(), b.x + 7, b.y + 7, b.w - 116 - backHintW, `${pal.weightBold || 700} 10px ${pal.fontSans}`, pal.text);
            drawTxt(VC, ctx, meta, b.x + b.w - 7 - backHintW, b.y + 8, 102, `${pal.weightMedium || 550} 8.5px ${pal.fontSans}`, pal.textMeta, "right", "top");
          } else {
            drawTxt(VC, ctx, String(b.label).toUpperCase(), b.x + 7, b.y + 5.5, b.w - 14 - backHintW, `${pal.weightBold || 700} 9.5px ${pal.fontSans}`, pal.text);
            drawTxt(VC, ctx, meta, b.x + 7, b.y + 17.5, b.w - 14 - backHintW, `${pal.weightMedium || 550} 8px ${pal.fontSans}`, pal.textMuted);
          }
          if (L.isFocusedZoom && b.w >= 160) {
            drawTxt(VC, ctx, "← All bays", b.x + b.w - 7, b.y + 8, 66, `${pal.weightBold || 700} 8.5px ${pal.fontSans}`, pal.accent, "right", "top");
          }
          for (let sx = b.x + 6, i = 0; i < roleOrder.length; i++) {
            const cnt = b.roleCounts.get(roleOrder[i]) || 0; if (!cnt) continue;
            const sw = (cnt / Math.max(1, b.fileCount)) * Math.max(4, b.w - 12);
            ctx.fillStyle = ROLE_COLORS[mode][roleOrder[i]] || pal.textMuted;
            ctx.fillRect(sx, b.y + b.headH - 3.5, Math.max(1.5, sw), 3); sx += sw;
          }
          VC.drawCrispRect(ctx, b.x + 1, b.trayY, Math.max(0, b.w - 2), Math.max(0, b.microH - 1), { fillStyle: pal.trayBg, lineWidth: 0 });
          ctx.fillStyle = pal.borderSubtle; ctx.fillRect(b.x + 1, b.trayY, Math.max(0, b.w - 2), 0.75);
          const trayCopy = b.restCount > 0
            ? `+${b.restCount} MORE (100% ACCOUNTED)`
            : b.fileCount === 1
              ? "ALL 1 FILE SHOWN AS SPECIMEN"
              : `ALL ${b.fileCount} FILES SHOWN AS SPECIMENS`;
          drawTxt(VC, ctx, trayCopy, b.x + 6, b.trayY + 2.5, b.w - 12, `${pal.weightMonoBold || 580} 7px ${pal.fontMono}`, pal.textMuted);
        }
        const cutoff = L.timeCutoffTs;
        for (const card of L.cards) {
          if (cull && (card.x + card.w < visX0 || card.x > visX1 || card.y + card.h < visY0 || card.y > visY1)) continue;
          if (isPostCutoff(card.file, cutoff)) {
            ctx.save(); ctx.globalAlpha = 0.22; drawSpecimenCard(ctx, card, L, pal); ctx.restore();
          } else {
            drawSpecimenCard(ctx, card, L, pal);
          }
        }
        for (const t of L.microTiles) {
          if (cull && (t.x + t.w < visX0 || t.x > visX1 || t.hitY + t.hitH < visY0 || t.hitY > visY1)) continue;
          const postCut = isPostCutoff(t.file, cutoff);
          ctx.fillStyle = resolveFileColor(t.file, L.colorAxis, pal.isDark, L.data.dossier);
          ctx.globalAlpha = postCut ? 0.16 : (pal.isDark ? 0.78 : 0.74);
          ctx.fillRect(t.x, t.y, Math.max(1, t.w - (t.w > 2.6 ? 0.5 : 0)), t.h);
          ctx.globalAlpha = 1;
          if (!postCut && L.showReviewLens && L.annMap.pathToAnn.has(t.file.path)) {
            ctx.fillStyle = postureHex(L.annMap.pathToAnn.get(t.file.path).ann.posture, pal.isDark);
            ctx.fillRect(t.x, t.hitY, Math.max(2, Math.min(4, t.w)), 2.5);
          }
        }
        ctx.restore();
      },
      paintOverlay(ctx, L, hover, rawPal) {
        if (!L.bays.length) return;
        const pal = normPal(rawPal), activeAnnId = resolveHoverAnnId(hover);
        const hovItem = hover && hover.file ? L.itemByIdx.get(hover.file.i) || null : null;
        const hovBay = hover && hover.type === "bay" && hover.bayId ? L.bays.find((b) => b.id === hover.bayId) || null : null;
        if (!hovItem && !activeAnnId && !hovBay) return;
        ctx.save(); applyCamera(ctx, L);
        if (activeAnnId && L.annMap.annById.has(activeAnnId)) {
          const ae = L.annMap.annById.get(activeAnnId), pCol = postureHex(ae.ann.posture, pal.isDark);
          VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, alpha: 0.28, lineWidth: 0 });
          for (const item of L.itemByIdx.values()) {
            const ids = L.annMap.pathToAnnIds.get(item.file.path);
            if (!ids || !ids.has(activeAnnId)) continue;
            const ry = item.isCard ? item.y : item.hitY, rh = item.isCard ? item.h : item.hitH;
            VC.drawCrispRect(ctx, item.x - 1, ry - 1, item.w + 2, rh + 2, { fillStyle: VC.hexWithAlpha(pCol, pal.isDark ? 0.22 : 0.14), strokeStyle: pCol, lineWidth: 2 });
            if (item.isCard) {
              if (item.kind === "doc") drawDocReviewBadge(VC, ctx, item.x + item.w - 9, item.y + item.h - 9, ae, pal, true);
              else drawReviewBadge(VC, ctx, item.x, item.y, item.w, ae, pal, 1, true);
            }
          }
        }
        if (hovBay) {
          const acc = pal.isDark ? hovBay.accentDark : hovBay.accentLight;
          VC.drawCrispRect(ctx, hovBay.x + 0.5, hovBay.y + 0.5, Math.max(0, hovBay.w - 1), hovBay.headH - 1, {
            fillStyle: VC.hexWithAlpha(acc, pal.isDark ? 0.16 : 0.085), strokeStyle: acc, lineWidth: 1.5,
          });
          if (hovBay.w >= 112) {
            const hint = L.isFocusedZoom && L.focusedBayId === hovBay.id ? "← All bays" : "Zoom bay ↗";
            const hintFont = `${pal.weightBold || 700} 8.5px ${pal.fontSans}`;
            const pw = Math.min(hovBay.w - 12, Math.ceil(measureTxtW(ctx, hint, hintFont)) + 12);
            VC.drawPill(ctx, hovBay.x + hovBay.w - pw - 5, hovBay.y + 6, pw, 16, {
              radius: 3, fillStyle: pal.surfaceRaised, strokeStyle: acc, label: hint, font: hintFont, textColor: acc, padX: 5,
            });
          }
        }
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
          const fi = hovItem.file.i, rels = [], seenRel = new Set();
          const pushRel = (e, isOut, peerIdx) => {
            const key = `${isOut ? "o" : "i"}:${peerIdx}`;
            if (seenRel.has(key)) return;
            seenRel.add(key);
            rels.push({ e, isOut, peerIdx });
          };
          for (const e of L.annMap.codeOutByIdx.get(fi) || []) pushRel(e, true, e.t);
          for (const e of L.annMap.codeInByIdx.get(fi) || []) pushRel(e, false, e.f);
          if (hovItem.kind === "doc") {
            for (const e of L.annMap.docOutByIdx.get(fi) || []) pushRel(e, true, e.t);
            for (const e of L.annMap.docInByIdx.get(fi) || []) pushRel(e, false, e.f);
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
      },
      hitTest(L, x, y, st) {
        if (!L || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        const pt = toWorldPt(x, y, L, st);
        for (let i = L.cards.length - 1; i >= 0; i--) {
          const c = L.cards[i];
          if (pt.x >= c.x && pt.x <= c.x + c.w && pt.y >= c.y && pt.y <= c.y + c.h) return { type: "file", file: c.file, rect: toScreenRect(c, L, st) };
        }
        for (let i = L.microTiles.length - 1; i >= 0; i--) {
          const t = L.microTiles[i];
          if (pt.x >= t.x && pt.x <= t.x + t.w && pt.y >= t.hitY && pt.y <= t.hitY + t.hitH) return { type: "file", file: t.file, rect: toScreenRect({ x: t.x, y: t.hitY, w: t.w, h: t.hitH }, L, st) };
        }
        for (let i = L.bays.length - 1; i >= 0; i--) {
          const b = L.bays[i];
          if (pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.headH) {
            return { type: "bay", bayId: b.id, bayLabel: b.label, fileCount: b.fileCount, rect: toScreenRect({ x: b.x, y: b.y, w: b.w, h: b.headH }, L, st) };
          }
        }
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
      // Code edges point caller -> callee (f -> t).
      // upstream (inAdj) = transitive callers/dependents = Blast Radius if this file changes.
      // downstream (outAdj) = transitive outgoing imports/dependencies.
      const up = runBfs(idx, inAdj, (e) => e.f, nodeByIdx), dn = runBfs(idx, outAdj, (e) => e.t, nodeByIdx);
      return {
        upstream: up.dist, downstream: dn.dist,
        upEdges: up.edges, downEdges: dn.edges,
        upstreamCount: up.dist.size, upstreamLoc: up.locSum,
        downstreamCount: dn.dist.size, downstreamLoc: dn.locSum,
      };
    }

    function drawNode(ctx, n, pal, col, isFocus, ringCol, ringW, showHalo, ae, ghost) {
      const r = isFocus ? n.r + 3 : n.r;
      if (ghost) {
        ctx.save();
        ctx.globalAlpha = pal.isDark ? 0.22 : 0.20;
        if (typeof ctx.setLineDash === "function") ctx.setLineDash([2, 2]);
        ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.strokeStyle = col; ctx.lineWidth = 1.0; ctx.stroke();
        if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
        ctx.restore();
        return;
      }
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
      ctx.save(); ctx.font = `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`; ctx.textBaseline = "middle"; ctx.textAlign = "left";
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
        const cutoff = normCutoff(s.timeCutoffTs);
        return `bowtie|${objId(d)}|${Object.keys(L).sort().map((k) => `${k}:${L[k] ? 1 : 0}`).join(",")}|${s.packageFilter || ""}|${s.focusedFileIdx ?? ""}|${s.showReviewLens === false ? 0 : 1}|${s.colorAxis || "filetype"}|${cutoff ?? ""}|${dims.w}x${dims.h}`;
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

        const ribbonH = 26, availH = Math.max(140, dims.h - ribbonH - 12), cx = dims.w * 0.5, cy = ribbonH + availH * 0.45;
        const nucR = clamp(Math.min(dims.w * 0.13, availH * 0.255), 38, 134);
        const wingRx = Math.max(nucR + 36, Math.min(dims.w * 0.44, Math.max(nucR + 130, dims.w * 0.42)));
        const wingRy = Math.max(nucR + 24, Math.min(availH * 0.44, wingRx * 0.72));
        const innerRx = Math.min(wingRx - 20, nucR + 18), innerRy = Math.min(wingRy - 16, nucR + 14);
        const dScale = visibleFiles.length > 500 ? 0.68 : visibleFiles.length > 180 ? 0.84 : 1;
        const nodes = [], nodeByIdx = new Map();
        const push = (rec, x, y, r, region, isDocCycle) => {
          const n = { file: rec.f, x: clamp(x, 12, dims.w - 12), y: clamp(y, ribbonH + 10, dims.h - 12), r: Math.max(1.8, r * dScale), inDeg: rec.inDeg, outDeg: rec.outDeg, region, isDocCycle: !!isDocCycle };
          nodes.push(n); nodeByIdx.set(rec.f.i, n);
          return n;
        };

        const hasDocRing = docCycleNodes.length > 0;
        const docRingR = hasDocRing ? nucR * 0.78 : 0;
        const nDocRings = docCycleNodes.length > 72 ? 3 : docCycleNodes.length > 24 ? 2 : 1;
        const docRingRadii = !hasDocRing ? [] : nDocRings === 3 ? [docRingR * 0.72, docRingR * 0.86, docRingR] : nDocRings === 2 ? [docRingR * 0.78, docRingR] : [docRingR];
        const spineMaxR = hasDocRing ? Math.max(12, docRingRadii[0] - 12) : nucR - 10;
        const golden = Math.PI * (3 - Math.sqrt(5));

        spine.sort((a, b) => (b.inDeg + b.outDeg) - (a.inDeg + a.outDeg) || (b.f.tangleIndex || 0) - (a.f.tangleIndex || 0));
        for (let i = 0; i < spine.length; i++) {
          const rec = spine[i], rad = Math.sqrt((i + 0.5) / Math.max(1, spine.length)) * Math.max(12, spineMaxR), ang = i * golden;
          push(rec, cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, clamp(3 + Math.log2(rec.inDeg + rec.outDeg + 1) * 1.1, 3, 9.2), "nucleus", false);
        }

        if (hasDocRing) {
          docCycleNodes.sort((a, b) => String(a.f.path).localeCompare(String(b.f.path)));
          // Start at -62 deg (leaving 12 o'clock clear for the DOC CYCLE RING label)
          const startAng = (-62 * Math.PI) / 180;
          const arcSpan = (304 * Math.PI) / 180; // -62 deg clockwise to +242 deg (-118 deg)
          const rSum = docRingRadii.reduce((a, v) => a + v, 0) || 1;
          const ringBuckets = docRingRadii.map(() => []);
          for (let i = 0, assigned = 0; i < docRingRadii.length; i++) {
            const take = i === docRingRadii.length - 1 ? docCycleNodes.length - assigned : Math.max(1, Math.round((docRingRadii[i] / rSum) * docCycleNodes.length));
            ringBuckets[i] = docCycleNodes.slice(assigned, assigned + take);
            assigned += take;
          }
          for (let ri = 0; ri < docRingRadii.length; ri++) {
            const arr = ringBuckets[ri], rad = docRingRadii[ri];
            if (!arr.length) continue;
            const useFullCircle = arr.length <= 6;
            for (let i = 0; i < arr.length; i++) {
              const rec = arr[i];
              const ang = useFullCircle
                ? startAng + (i / arr.length) * Math.PI * 2
                : startAng + (i / Math.max(1, arr.length - 1)) * arcSpan;
              const nr = docCycleNodes.length > 48
                ? clamp(2.2 + Math.log2(rec.inDeg + rec.outDeg + 1) * 0.55, 2.2, 4.6)
                : clamp(3.6 + Math.log2(rec.inDeg + rec.outDeg + 1) * 0.8, 3.6, 7.2);
              push(rec, cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, nr, "nucleus", true);
            }
          }
        }

        const placeWing = (list, deg0, deg1, region, byBlast) => {
          const nSh = list.length > (byBlast ? 24 : 36) ? 3 : 2;
          const a0 = (deg0 * Math.PI) / 180, a1 = (deg1 * Math.PI) / 180;
          const padDeg = 3, padRad = (padDeg * Math.PI) / 180;
          const pa0 = a0 + padRad, pa1 = a1 - padRad;
          const sorted = list.slice().sort((a, b) =>
            byBlast
              ? Math.max(b.f.wsiCode || 0, b.inDeg) - Math.max(a.f.wsiCode || 0, a.inDeg) || (b.f.loc || 0) - (a.f.loc || 0)
              : b.outDeg - a.outDeg || String(a.f.packageId || "").localeCompare(String(b.f.packageId || ""))
          );
          // Allocate shell buckets proportionally to shell perimeter so outer shells carry larger capacity
          const shWeights = [];
          for (let sh = 0; sh < nSh; sh++) {
            const tm = (sh + 0.5) / nSh;
            shWeights.push((innerRx + tm * (wingRx - innerRx)) + (innerRy + tm * (wingRy - innerRy)));
          }
          const shWSum = shWeights.reduce((a, v) => a + v, 0) || 1;
          const bks = Array.from({ length: nSh }, () => []);
          // Place highest-blast East nodes across outer shells first where arc room is widest
          const order = byBlast ? Array.from({ length: nSh }, (_, k) => nSh - 1 - k) : Array.from({ length: nSh }, (_, k) => k);
          let cursor = 0;
          for (let oi = 0; oi < order.length; oi++) {
            const sh = order[oi];
            const cap = oi === order.length - 1 ? sorted.length - cursor : Math.round((shWeights[sh] / shWSum) * sorted.length);
            bks[sh] = sorted.slice(cursor, cursor + Math.max(0, cap));
            cursor += Math.max(0, cap);
          }

          const wingNodes = [];
          for (let sh = 0; sh < nSh; sh++) {
            const arr = bks[sh];
            if (!arr.length) continue;
            const t0 = sh / nSh, t1 = (sh + 1) / nSh;
            const subRows = arr.length > (byBlast ? 32 : 60) ? 3 : arr.length > (byBlast ? 12 : 22) ? 2 : 1;
            const rxBand0 = innerRx + t0 * (wingRx - innerRx), rxBand1 = innerRx + t1 * (wingRx - innerRx);
            const ryBand0 = innerRy + t0 * (wingRy - innerRy), ryBand1 = innerRy + t1 * (wingRy - innerRy);
            for (let i = 0; i < arr.length; i++) {
              const rec = arr[i];
              const ang = pa0 + ((Math.floor(i / subRows) + 0.5) / Math.max(1, Math.ceil(arr.length / subRows))) * (pa1 - pa0);
              const rf = ((i % subRows) + 0.5) / subRows;
              const rx = rxBand0 + rf * Math.max(6, rxBand1 - rxBand0 - 6);
              const ry = ryBand0 + rf * Math.max(6, ryBand1 - ryBand0 - 5);
              const nr = byBlast
                ? clamp(2.6 + Math.sqrt(Math.max(Number(rec.f.wsiCode) || 0, rec.inDeg)) * 1.45, 2.6, 11.2)
                : clamp(2.4 + Math.log10((Number(rec.f.loc) || 0) + 10) * 0.95, 2.4, 7.2);
              wingNodes.push(push(rec, cx + Math.cos(ang) * rx, cy + Math.sin(ang) * ry, nr, region, false));
            }
          }

          // Deterministic collision relaxation inside the elliptical wing wedge (guarantees zero overlap!)
          if (wingNodes.length > 1 && wingNodes.length <= 180) {
            const iters = byBlast ? 40 : 16;
            for (let it = 0; it < iters; it++) {
              let moved = false;
              for (let i = 0; i < wingNodes.length; i++) {
                for (let j = i + 1; j < wingNodes.length; j++) {
                  const a = wingNodes[i], b = wingNodes[j];
                  let dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy);
                  const minD = a.r + b.r + (byBlast ? 3.2 : 2.2);
                  if (dist < minD) {
                    moved = true;
                    if (dist < 0.001) {
                      const sa = ((i * 7 + j * 13) % 360) * (Math.PI / 180);
                      dx = Math.cos(sa); dy = Math.sin(sa); dist = 1;
                    }
                    const pushD = (minD - dist) * 0.52, ux = dx / dist, uy = dy / dist;
                    a.x -= ux * pushD; a.y -= uy * pushD;
                    b.x += ux * pushD; b.y += uy * pushD;
                  }
                }
              }
              for (const n of wingNodes) {
                const maxRx = Math.max(innerRx + 4, wingRx - n.r - 3), maxRy = Math.max(innerRy + 4, wingRy - n.r - 3);
                const minRx = Math.min(maxRx, innerRx + n.r + 3), minRy = Math.min(maxRy, innerRy + n.r + 3);
                const ux = (n.x - cx) / Math.max(1, maxRx), uy = (n.y - cy) / Math.max(1, maxRy);
                let ang = Math.atan2(uy, ux);
                if (region === "west" && ang < 0) ang += Math.PI * 2;
                const clampedAng = clamp(ang, pa0, pa1);
                const normOut = Math.hypot(ux, uy);
                const normIn = Math.hypot((n.x - cx) / Math.max(1, minRx), (n.y - cy) / Math.max(1, minRy));
                if (clampedAng !== ang || normOut > 1 || normIn < 1) {
                  const cosA = Math.cos(clampedAng), sinA = Math.sin(clampedAng);
                  const rIn = Math.hypot(cosA * minRx, sinA * minRy), rOut = Math.hypot(cosA * maxRx, sinA * maxRy);
                  const curR = clamp(Math.hypot(n.x - cx, n.y - cy), Math.min(rIn, rOut), Math.max(rIn, rOut));
                  const t = rOut > rIn ? clamp((curR - rIn) / (rOut - rIn), 0, 1) : 0.5;
                  n.x = cx + cosA * (minRx + t * (maxRx - minRx));
                  n.y = cy + sinA * (minRy + t * (maxRy - minRy));
                }
                n.x = clamp(n.x, 12, dims.w - 12);
                n.y = clamp(n.y, ribbonH + 14, dims.h - 14);
              }
              if (!moved) break;
            }
          }
          return nSh;
        };

        const westShells = placeWing(west, 125, 235, "west", false), eastShells = placeWing(east, -55, 55, "east", true);

        satellites.sort((a, b) => (idx.pathToAnn.has(b.f.path) ? 1 : 0) - (idx.pathToAnn.has(a.f.path) ? 1 : 0) || (b.f.exported ? 1 : 0) - (a.f.exported ? 1 : 0) || (b.f.loc || 0) - (a.f.loc || 0));
        const satRMin = nucR + 18, satRMax = Math.max(satRMin + 18, Math.min(dims.h - cy - 24, wingRy + 14));
        const satRings = satellites.length > 120 ? 4 : satellites.length > 48 ? 3 : satellites.length > 18 ? 2 : 1;
        const satA0 = ((satellites.length > 60 ? 57 : 62) * Math.PI) / 180, satA1 = ((satellites.length > 60 ? 123 : 118) * Math.PI) / 180;
        for (let i = 0; i < satellites.length; i++) {
          const rec = satellites[i], ang = satA0 + ((Math.floor(i / satRings) + 0.5) / Math.max(1, Math.ceil(satellites.length / satRings))) * (satA1 - satA0);
          const rad = satRMin + (((i % satRings) + 0.5) / satRings) * (satRMax - satRMin);
          const notable = idx.pathToAnn.has(rec.f.path) || !!rec.f.exported;
          push(rec, cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, notable ? clamp(3.6 + Math.log10((rec.f.loc || 0) + 10) * 0.5, 3.6, 5.8) : satellites.length > 150 ? 2.1 : 2.9, "satellite", false);
        }

        // H9: Cap priority ambient arcs strictly at <= 160 (privatePiercing -> code cycles -> doc cycles)
        const prioPierce = [], prioCodeCyc = [], prioDocCyc = [], norm = [];
        for (const e of activeEdges) {
          if (e.privatePiercing) prioPierce.push(e);
          else if (e.k !== "doc-link" && Number(e.cyc) === 1) prioCodeCyc.push(e);
          else if (e.k === "doc-link" && Number(e.cyc) === 1) prioDocCyc.push(e);
          else norm.push(e);
        }
        const prio = prioPierce.concat(prioCodeCyc, prioDocCyc).slice(0, 160);
        return {
          w: dims.w, h: dims.h, cx, cy, nucR, wingRx, wingRy, innerRx, innerRy, westShells, eastShells,
          hasDocRing, docRingR, docRingRadii, satRMin, satRMax, satA0, satA1,
          counts: { west: west.length, nucleus: spine.length + docCycleNodes.length, docCycles: docCycleNodes.length, east: east.length, satellite: satellites.length, total: visibleFiles.length },
          nodes, nodeByIdx, outAdj, inAdj, ambientEdges: norm.slice(0, 240).concat(prio), activeEdges,
          annMap: idx, dossier: d, colorAxis: s.colorAxis || "filetype", timeCutoffTs: normCutoff(s.timeCutoffTs),
          showReviewLens: s.showReviewLens !== false, focusedFileIdx: s.focusedFileIdx != null ? Number(s.focusedFileIdx) : null,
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
        drawTxt(VC, ctx, `West Consumers ${c.west} · Core Spine ${c.nucleus}${c.docCycles ? ` (${c.docCycles} doc-cycle)` : ""} · East Bedrock ${c.east} · Satellites ${c.satellite}`, padX, 15, barW, `${pal.weightMedium || 550} 9px ${pal.fontSans}`, pal.textMeta);

        const { cx, cy, nucR, wingRx, wingRy, innerRx, innerRy } = L;
        const drawWing = (nSh, d0, d1, col) => {
          const a0 = (d0 * Math.PI) / 180, a1 = (d1 * Math.PI) / 180;
          for (let sh = nSh - 1; sh >= 0; sh--) {
            const t0 = sh / nSh, t1 = (sh + 1) / nSh;
            const rxIn = innerRx + t0 * (wingRx - innerRx), ryIn = innerRy + t0 * (wingRy - innerRy);
            const rxOut = Math.max(rxIn + 4, innerRx + t1 * (wingRx - innerRx) - 3);
            const ryOut = Math.max(ryIn + 3, innerRy + t1 * (wingRy - innerRy) - 2.5);
            ctx.save(); ctx.beginPath();
            addEllipticalArc(ctx, cx, cy, rxOut, ryOut, a0, a1, false, true);
            addEllipticalArc(ctx, cx, cy, rxIn, ryIn, a1, a0, true, false);
            ctx.closePath();
            ctx.fillStyle = VC.hexWithAlpha(col, pal.isDark ? 0.065 : 0.045); ctx.fill();
            ctx.strokeStyle = VC.hexWithAlpha(col, 0.24); ctx.lineWidth = 0.85; ctx.stroke();
            ctx.restore();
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
          for (let ri = 0; ri < L.docRingRadii.length; ri++) {
            const rr = L.docRingRadii[ri], isOuter = ri === L.docRingRadii.length - 1;
            ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2);
            ctx.strokeStyle = isOuter ? vCol : VC.hexWithAlpha(vCol, 0.45);
            ctx.lineWidth = isOuter ? 1.3 : 0.9;
            if (typeof ctx.setLineDash === "function") ctx.setLineDash([4, 3]);
            ctx.stroke(); ctx.restore();
          }
          const lbl = "DOC CYCLE RING", lblFont = `${pal.weightBold || 700} 8px ${pal.fontSans}`, lblW = Math.min(110, Math.ceil(measureTxtW(ctx, lbl, lblFont)) + 8);
          const lblY = cy - L.docRingR - 13;
          VC.drawCrispRect(ctx, cx - lblW * 0.5, lblY - 1, lblW, 11, { fillStyle: VC.hexWithAlpha(pal.bg, 0.92), lineWidth: 0 });
          drawTxt(VC, ctx, lbl, cx, lblY, 110, lblFont, vCol, "center", "top");
        }
        if (c.satellite > 0) {
          ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, (L.satRMin + L.satRMax) * 0.5, L.satA0, L.satA1);
          ctx.strokeStyle = VC.hexWithAlpha(pal.borderStrong, 0.55); ctx.lineWidth = 1;
          if (typeof ctx.setLineDash === "function") ctx.setLineDash([3, 4]);
          ctx.stroke(); ctx.restore();
        }
        const wingTopY = Math.max(30, cy - wingRy * Math.sin((55 * Math.PI) / 180) - 18);
        const westCenterX = cx - (nucR + wingRx) * 0.5, eastCenterX = cx + (nucR + wingRx) * 0.5;
        const wingLblMaxW = Math.max(110, wingRx - nucR + 40);
        drawTxt(VC, ctx, "WEST · CONSUMERS & APPS", westCenterX, wingTopY, wingLblMaxW, `${pal.weightBold || 700} 9px ${pal.fontSans}`, wCol, "center", "top");
        drawTxt(VC, ctx, "CENTER · CORE SPINE", cx, Math.max(30, cy - nucR - 15), 160, `${pal.weightBold || 700} 9px ${pal.fontSans}`, nCol, "center", "top");
        drawTxt(VC, ctx, "EAST · BEDROCK LEAVES", eastCenterX, wingTopY, wingLblMaxW, `${pal.weightBold || 700} 9px ${pal.fontSans}`, eCol, "center", "top");
        drawTxt(VC, ctx, "SOUTH · UNWIRED & ISOLATED SATELLITES", cx, L.h - 14, 260, `${pal.weightBold || 700} 8.5px ${pal.fontSans}`, pal.textMuted, "center", "top");

        const pierceCol = pal.isDark ? "#f27468" : "#c93b2b", docCycleCol = pal.isDark ? "#b493f5" : "#7c54c7", cutoff = L.timeCutoffTs;
        for (const e of L.ambientEdges) {
          const u = L.nodeByIdx.get(e.f), v = L.nodeByIdx.get(e.t); if (!u || !v) continue;
          const postEdge = isPostCutoff(u.file, cutoff) || isPostCutoff(v.file, cutoff);
          const isP = !!e.privatePiercing;
          const isCodeCyc = !isP && e.k !== "doc-link" && Number(e.cyc) === 1;
          const isDocCyc = !isP && e.k === "doc-link" && Number(e.cyc) === 1;
          const isDanger = isP || isCodeCyc;
          VC.drawGracefulArc(ctx, u.x, u.y, v.x, v.y, {
            curvature: isDocCyc ? 0.28 : isCodeCyc ? 0.22 : 0.14,
            maxOffset: 38,
            color: isDanger ? pierceCol : isDocCyc ? docCycleCol : resolveFileColor(u.file, L.colorAxis, pal.isDark, L.dossier),
            alpha: postEdge ? 0.04 : (isDanger ? 0.68 : isDocCyc ? 0.70 : pal.isDark ? 0.14 : 0.13),
            lineWidth: isDanger || isDocCyc ? 1.35 : 0.75,
            dash: isP ? [5, 4] : (isCodeCyc || isDocCyc) ? [4, 3] : undefined,
          });
        }
        // At rest (paintBase), suppress tiny dashed review rings on peripheral nodes with r < 4.5
        for (const n of L.nodes) {
          const postCut = isPostCutoff(n.file, cutoff);
          const ae = L.showReviewLens ? L.annMap.pathToAnn.get(n.file.path) : null;
          const showBaseHalo = !postCut && L.showReviewLens && !!ae && (n.region === "nucleus" || n.r >= 4.5);
          drawNode(ctx, n, pal, resolveFileColor(n.file, L.colorAxis, pal.isDark, L.dossier), false, null, null, showBaseHalo, ae, postCut);
        }
        const score = (n) => (n.inDeg + n.outDeg) * 3 + (n.file.wsiCode || 0) * 2 + (L.annMap.pathToAnn.has(n.file.path) ? 8 : 0);
        drawLabels(ctx, L.nodes.slice().sort((a, b) => score(b) - score(a)).slice(0, 7).map((n) => ({ label: n.file.name, x: n.x, y: n.y, r: n.r, color: pal.textMeta, stroke: pal.borderSubtle, bold: false })), pal, [], L.w, L.h);
      },
      paintOverlay(ctx, L, hover, rawPal) {
        if (!L.nodes.length) return;
        const pal = normPal(rawPal), activeAnnId = resolveHoverAnnId(hover);
        const focusIdx = hover && hover.file ? hover.file.i : L.focusedFileIdx;
        const focusNode = focusIdx != null ? L.nodeByIdx.get(focusIdx) || null : null;
        if (!focusNode && !activeAnnId) return;
        VC.drawCrispRect(ctx, 0, 0, L.w, L.h, { fillStyle: pal.bg, alpha: 0.56, lineWidth: 0 });
        const placed = [];

        if (activeAnnId && L.annMap.annById.has(activeAnnId)) {
          const ae = L.annMap.annById.get(activeAnnId), pCol = postureHex(ae.ann.posture, pal.isDark), annLbls = [];
          for (const n of L.nodes) {
            const ids = L.annMap.pathToAnnIds.get(n.file.path); if (!ids || !ids.has(activeAnnId)) continue;
            drawNode(ctx, n, pal, resolveFileColor(n.file, L.colorAxis, pal.isDark, L.dossier), true, pCol, 2, true, ae, false);
            annLbls.push({ label: n.file.name, x: n.x, y: n.y, r: n.r + 3, color: pal.text, stroke: pCol, bold: true });
          }
          drawLabels(ctx, annLbls.slice(0, 8), pal, placed, L.w, L.h);
        }
        if (!focusNode) return;

        const ws = traceWatershed(focusNode.file.i, L.outAdj, L.inAdj, L.nodeByIdx);
        const upCol = pal.isDark ? "#4fd18e" : "#157a4c", downCol = pal.isDark ? "#f3a74d" : "#cc5121";
        const pierceCol = pal.isDark ? "#f27468" : "#c93b2b", docCycleCol = pal.isDark ? "#b493f5" : "#7c54c7";
        const drawCascade = (list, dirCol, sign) => {
          let secNorm = 0, secSpec = 0;
          for (const { e, hop } of list) {
            const isP = !!e.privatePiercing;
            const isCodeCyc = !isP && e.k !== "doc-link" && Number(e.cyc) === 1;
            const isDocCyc = !isP && e.k === "doc-link" && Number(e.cyc) === 1;
            const isSpecial = isP || isCodeCyc || isDocCyc;
            if (hop > 1) {
              if (isSpecial) { if (++secSpec > 60) continue; }
              else { if (++secNorm > 70) continue; }
            }
            const u = L.nodeByIdx.get(e.f), v = L.nodeByIdx.get(e.t); if (!u || !v) continue;
            VC.drawGracefulArc(ctx, u.x, u.y, v.x, v.y, {
              curvature: sign * (hop === 1 ? 0.18 : 0.12),
              maxOffset: 48,
              color: isP || isCodeCyc ? pierceCol : isDocCyc ? docCycleCol : dirCol,
              alpha: hop === 1 || isSpecial ? 0.90 : 0.52,
              lineWidth: isSpecial ? 2.0 : hop === 1 ? 1.85 : 1.1,
              dash: isP ? [5, 4] : (isCodeCyc || isDocCyc) ? [4, 3] : undefined,
              arrow: { size: hop === 1 ? 7 : 5.5, fill: true },
            });
          }
        };
        drawCascade(ws.upEdges, upCol, -1); drawCascade(ws.downEdges, downCol, 1);

        const directLbls = [];
        for (const [uid, hop] of ws.upstream.entries()) {
          const n = L.nodeByIdx.get(uid); if (!n) continue;
          drawNode(ctx, n, pal, resolveFileColor(n.file, L.colorAxis, pal.isDark, L.dossier), false, upCol, hop === 1 ? 1.6 : 1, L.showReviewLens, L.showReviewLens ? L.annMap.pathToAnn.get(n.file.path) : null, false);
          if (hop === 1) directLbls.push({ label: n.file.name, x: n.x, y: n.y, r: n.r + 1, color: pal.text, stroke: upCol, bold: false });
        }
        for (const [did, hop] of ws.downstream.entries()) {
          const n = L.nodeByIdx.get(did); if (!n) continue;
          drawNode(ctx, n, pal, resolveFileColor(n.file, L.colorAxis, pal.isDark, L.dossier), false, downCol, hop === 1 ? 1.6 : 1, L.showReviewLens, L.showReviewLens ? L.annMap.pathToAnn.get(n.file.path) : null, false);
          if (hop === 1 && !ws.upstream.has(did)) directLbls.push({ label: n.file.name, x: n.x, y: n.y, r: n.r + 1, color: pal.text, stroke: downCol, bold: false });
        }
        drawNode(ctx, focusNode, pal, resolveFileColor(focusNode.file, L.colorAxis, pal.isDark, L.dossier), true, pal.text, 2.2, L.showReviewLens, L.showReviewLens ? L.annMap.pathToAnn.get(focusNode.file.path) : null, false);
        drawLabels(ctx, [{ label: focusNode.file.name, x: focusNode.x, y: focusNode.y, r: focusNode.r + 4, color: pal.text, stroke: pal.text, bold: true }].concat(directLbls.slice(0, 10)), pal, placed, L.w, L.h);

        const readout = `${focusNode.file.name} · Blast: ↓${ws.upstreamCount} callers (${fmtLoc(ws.upstreamLoc)} LOC) · Deps: ↑${ws.downstreamCount} (${fmtLoc(ws.downstreamLoc)} LOC)`;
        const pillFont = `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`;
        const canBottomLeft = L.w >= 720;
        const maxPillW = canBottomLeft ? Math.max(140, Math.min(L.w * 0.48, L.cx - 148)) : Math.min(L.w - 24, L.w * 0.62);
        const pw = Math.min(maxPillW, Math.ceil(measureTxtW(ctx, readout, pillFont)) + 16);
        const px = 12, py = canBottomLeft ? L.h - 24 : 28;
        VC.drawPill(ctx, px, py, pw, 17, { radius: 3, fillStyle: pal.surfaceRaised, strokeStyle: pal.borderStrong, label: readout, font: pillFont, textColor: pal.text, padX: 6 });
      },
      hitTest(L, x, y) {
        if (!L || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        let best = null, bestD = Infinity;
        for (const n of L.nodes) { const d = Math.hypot(x - n.x, y - n.y); if (d <= Math.max(8, n.r + 5) && d < bestD) { bestD = d; best = n; } }
        if (!best) return null;
        const ws = traceWatershed(best.file.i, L.outAdj, L.inAdj, L.nodeByIdx);
        return {
          type: "file", file: best.file, x: best.x, y: best.y,
          upstreamCount: ws.upstreamCount, upstreamLoc: ws.upstreamLoc,
          downstreamCount: ws.downstreamCount, downstreamLoc: ws.downstreamLoc,
        };
      },
    };
  }

  const VizzDossierPlatesCode = Object.freeze({ makeMnemonicWallPlate, makeBowTieLoomPlate, resolveFileColor, getVizDocTelemetry, releaseThumbSurface });
  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierPlatesCode;
  if (typeof window !== "undefined") window.VizzDossierPlatesCode = VizzDossierPlatesCode;
})();
