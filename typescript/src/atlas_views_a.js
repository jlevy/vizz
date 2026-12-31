// Repository Visualization Atlas — Plates 1–4
// Full-scale high-density Canvas2D renderers for arbitrary repositories and DAGs.

((global) => {
  const A = (global.AtlasViews = global.AtlasViews || {});

  const RE_HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
  const NUM_PCT = "[-+]?(?:\\d+\\.?\\d*|\\.\\d+)%?";
  const HUE_TOK = "[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:deg|rad|grad|turn)?";
  const RE_RGB_COMMA = new RegExp(`^rgba?\\(\\s*${NUM_PCT}\\s*,\\s*${NUM_PCT}\\s*,\\s*${NUM_PCT}(?:\\s*,\\s*${NUM_PCT})?\\s*\\)$`, "i");
  const RE_RGB_SPACE = new RegExp(`^rgba?\\(\\s*${NUM_PCT}\\s+${NUM_PCT}\\s+${NUM_PCT}(?:\\s*\\/\\s*${NUM_PCT})?\\s*\\)$`, "i");
  const RE_HSL_COMMA = new RegExp(`^hsla?\\(\\s*${HUE_TOK}\\s*,\\s*${NUM_PCT}\\s*,\\s*${NUM_PCT}(?:\\s*,\\s*${NUM_PCT})?\\s*\\)$`, "i");
  const RE_HSL_SPACE = new RegExp(`^hsla?\\(\\s*${HUE_TOK}\\s+${NUM_PCT}\\s+${NUM_PCT}(?:\\s*\\/\\s*${NUM_PCT})?\\s*\\)$`, "i");
  const RE_OKLCH = new RegExp(`^oklch\\(\\s*${NUM_PCT}\\s+${NUM_PCT}\\s+${HUE_TOK}(?:\\s*\\/\\s*${NUM_PCT})?\\s*\\)$`, "i");
  const RE_CSS_VAR = /^var\(\s*--[a-zA-Z0-9_-]{1,48}\s*\)$/;
  const SAFE_NAMED_COLORS = new Set([
    "currentcolor",
    "transparent",
    "inherit",
    "black",
    "white",
    "gray",
    "grey",
    "silver",
    "red",
    "maroon",
    "orange",
    "yellow",
    "olive",
    "lime",
    "green",
    "aqua",
    "teal",
    "blue",
    "navy",
    "fuchsia",
    "purple",
  ]);

  function isAllowedCssColor(s) {
    if (typeof s !== "string") return false;
    if (!s || s.length > 64 || /[\x00-\x1f\x7f;{}'"`\\<>]/.test(s)) return false;
    if (SAFE_NAMED_COLORS.has(s.toLowerCase())) return true;
    return (
      RE_HEX_COLOR.test(s) ||
      RE_RGB_COMMA.test(s) ||
      RE_RGB_SPACE.test(s) ||
      RE_HSL_COMMA.test(s) ||
      RE_HSL_SPACE.test(s) ||
      RE_OKLCH.test(s) ||
      RE_CSS_VAR.test(s)
    );
  }

  function safeCssColor(col, fallback = "currentColor") {
    const vc = global.VizCanvas;
    if (vc && typeof vc.safeCssColor === "function") {
      return vc.safeCssColor(col, fallback);
    }
    const fbCand = typeof fallback === "string" ? fallback.trim() : "";
    const fb = isAllowedCssColor(fbCand) ? fbCand : "currentColor";
    if (typeof col !== "string") return fb;
    const s = col.trim();
    return isAllowedCssColor(s) ? s : fb;
  }

  function maxNum(arr, fn, minVal = -Infinity) {
    let best = minVal;
    if (!Array.isArray(arr)) return best;
    for (let i = 0; i < arr.length; i++) {
      const v = fn ? fn(arr[i], i) : arr[i];
      if (typeof v === "number" && Number.isFinite(v) && v > best) best = v;
    }
    return best;
  }

  function isLeanDataset(ds) {
    if (!ds || typeof ds !== "object") return false;
    if (typeof ds.domain === "string") {
      const d = ds.domain.trim().toLowerCase();
      return d === "lean" || d === "lean4";
    }
    if (typeof ds.primaryLang === "string") {
      const p = ds.primaryLang.trim().toLowerCase();
      return p === "lean" || p === "lean4";
    }
    if (Array.isArray(ds.files) && ds.files.length > 0) {
      let leanCount = 0;
      let codeCount = 0;
      for (let i = 0; i < ds.files.length; i++) {
        const f = ds.files[i];
        if (!f) continue;
        const ft = String(f.ft || f.fam || "").toLowerCase();
        if (ft === "lean" || ft === "lean4" || (typeof f.p === "string" && f.p.toLowerCase().endsWith(".lean"))) {
          leanCount++;
        }
        if (f.cat === "code") codeCount++;
      }
      if (leanCount > 0 && leanCount >= Math.max(1, codeCount * 0.3)) return true;
    }
    return false;
  }

  function shortGroupLabel(lbl) {
    const s = String(lbl || "");
    if (!s) return "";
    const slashParts = s.split("/").filter(Boolean);
    if (slashParts.length >= 2 && slashParts[0].length <= 16 && s.length > 14) {
      return slashParts.slice(1).join("/");
    }
    const dotParts = s.split(".").filter(Boolean);
    if (dotParts.length >= 2 && dotParts[0].length <= 12 && s.length > 14) {
      return dotParts.slice(1).join(".");
    }
    return s;
  }

  function drawEmptyState(ctx, w, h, pal, msg) {
    ctx.fillStyle = pal?.textMuted || "#64748b";
    ctx.font = `${pal?.weightMedium || 550} 12px ${pal?.fontSans || "sans-serif"}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(msg || "No files in dataset.", w / 2, h / 2);
  }

  function fitText(ctx, text, maxW) {
    if (!text || maxW <= 6) return "";
    if (ctx.measureText(text).width <= maxW) return text;
    const ell = "…";
    const ew = ctx.measureText(ell).width;
    let lo = 1, hi = text.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(text.slice(0, mid)).width + ew <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return text.slice(0, lo) + ell;
  }

  function hexA(hex, a) {
    const safeA = Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 1;
    const vc = global.VizCanvas;
    if (vc && typeof vc.parseHex === "function" && typeof vc.hexWithAlpha === "function" && vc.parseHex(hex)) {
      return vc.hexWithAlpha(hex, safeA);
    }
    if (typeof hex === "string") {
      const s = hex.trim();
      const mRgb = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*([0-9.]+))?\s*\)$/i.exec(s);
      if (mRgb) {
        const r = Math.max(0, Math.min(255, Math.round(Number(mRgb[1]))));
        const g = Math.max(0, Math.min(255, Math.round(Number(mRgb[2]))));
        const b = Math.max(0, Math.min(255, Math.round(Number(mRgb[3]))));
        const ba = mRgb[4] != null ? Math.max(0, Math.min(1, Number(mRgb[4]))) : 1;
        return `rgba(${r},${g},${b},${ba * safeA})`;
      }
      const h = s.startsWith("#") ? s.slice(1) : "";
      if (/^[0-9a-fA-F]{3}$/.test(h)) {
        return `rgba(${parseInt(h[0] + h[0], 16)},${parseInt(h[1] + h[1], 16)},${parseInt(h[2] + h[2], 16)},${safeA})`;
      }
      if (/^[0-9a-fA-F]{4}$/.test(h)) {
        const ba = parseInt(h[3] + h[3], 16) / 255;
        return `rgba(${parseInt(h[0] + h[0], 16)},${parseInt(h[1] + h[1], 16)},${parseInt(h[2] + h[2], 16)},${ba * safeA})`;
      }
      if (/^[0-9a-fA-F]{6}$/.test(h)) {
        const n = parseInt(h, 16);
        return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${safeA})`;
      }
      if (/^[0-9a-fA-F]{8}$/.test(h)) {
        const ba = parseInt(h.slice(6, 8), 16) / 255;
        return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${ba * safeA})`;
      }
    }
    return `rgba(100,116,139,${safeA})`;
  }

  function rrect(ctx, x, y, w, h, r) {
    if (!r || r <= 0) {
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      return;
    }
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function fmtK(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (n >= 1000) return (n / 1000).toFixed(1) + "k";
    return String(n);
  }

  function familyColor(f, ds, pal) {
    if (f && f.cat === "doc" && /runbook/i.test(f.n || "")) {
      return pal?.ftMdRunbook || "#46b970";
    }
    const entry = ds?.ftPalette?.[f?.fam];
    if (entry) return pal?.isDark ? entry.dark : entry.light;
    const cats = pal?.isDark ? ds?.catColorsDark : ds?.catColors;
    return cats?.[f?.cat] || pal?.textMuted || "#6d767e";
  }

  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fileTip(f, ds, pal) {
    const g = ds?.groups?.[f.g]?.label || f.g;
    const isDark = !!(pal && pal.isDark);
    const isLean = isLeanDataset(ds);
    const famEntry = ds?.ftPalette?.[f.fam];
    const famLabel = famEntry?.label || (f.ft || f.cat || "Other");
    const famCol = safeCssColor(famEntry ? (isDark ? famEntry.dark : famEntry.light) : "#6d767e", "#6d767e");
    const kCols = (isDark && ds?.kindColorsDark) ? ds.kindColorsDark : (ds?.kindColors || []);
    const kLabels = Array.isArray(ds?.kindLabels) ? ds.kindLabels : [];
    const kLines = kLabels
      .map((lbl, idx) => (f.kc?.[idx] > 0 ? `<span style="color:${safeCssColor(kCols[idx], "currentColor")};font-weight:700">${f.kc[idx]}</span> ${escHtml(lbl)}` : ""))
      .filter(Boolean)
      .join(" · ");
    const axNames = [];
    if (isLean && f.ax) {
      if (f.ax & 1) axNames.push("propext");
      if (f.ax & 2) axNames.push("Classical.choice");
      if (f.ax & 4) axNames.push("Quot.sound");
      if (f.ax & 8) axNames.push("sorryAx");
    }
    const alertChipLabel =
      (typeof ds?.alertLabel === "string" && ds.alertLabel.trim()) ||
      (isLean ? "★ Open sorry" : "Alert");
    const statusChip =
      f.st === "sorry" || f.st === "alert"
        ? `<span class="ht-status-chip is-danger">${escHtml(alertChipLabel)}</span>`
        : f.cyc
          ? `<span class="ht-status-chip is-danger">↻ SCC Cycle</span>`
          : isLean && f.st
            ? `<span class="ht-status-chip">${escHtml(f.st)}</span>`
            : `<span class="ht-status-chip">L${f.l} · ${escHtml(f.sh)}</span>`;

    return {
      title: f.n,
      path: `${f.p}  ·  ${g}`,
      html:
        `<div class="ht-fam-row">` +
        `<span style="display:inline-flex;align-items:center;gap:5px;font-weight:700;font-size:12px;color:${famCol}"><span style="width:8px;height:8px;border-radius:50%;background:${famCol};display:inline-block"></span>${escHtml(famLabel)}</span>` +
        statusChip +
        `</div>` +
        `<div class="ht-kpis">` +
        `<div class="ht-kpi"><strong>${fmtK(f.loc)}</strong><span>Lines</span></div>` +
        `<div class="ht-kpi"><strong>${f.sc > 0 ? fmtK(f.sc) : "—"}</strong><span>${isLean ? "Decls" : "Syms"}</span></div>` +
        `<div class="ht-kpi"><strong>↓${f.in} ↑${f.out}</strong><span>Direct</span></div>` +
        `<div class="ht-kpi"><strong>${f.wsi > 0 ? `${f.wsi}f` : "0"}</strong><span>Blast</span></div>` +
        `</div>` +
        `<div class="ht-secondary">` +
        (f.wsi > 0 ? `Watershed: <b>${f.wsi}</b> transitive dependents (${fmtK(f.wsl)} LOC)` : `Standalone / leaf in Stratum <b>L${f.l}</b> (${escHtml(f.sh)})`) +
        (kLines ? `<br/>Anatomy: ${kLines}` : "") +
        (axNames.length ? `<br/>Axioms: <span style="font-family:var(--font-mono)">${escHtml(axNames.join(", "))}</span>` : "") +
        `</div>`,
    };
  }

  function buildAdjacency(ds) {
    if (!ds || !Array.isArray(ds.files)) return { inE: [], outE: [] };
    const n = ds.files.length;
    if (ds._adj && ds._adj.inE.length === n) return ds._adj;
    const inE = Array.from({ length: n }, () => []);
    const outE = Array.from({ length: n }, () => []);
    const edges = Array.isArray(ds.edges) ? ds.edges : [];
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      if (!e || typeof e.f !== "number" || typeof e.t !== "number") continue;
      if (e.f < 0 || e.f >= n || e.t < 0 || e.t >= n) continue;
      outE[e.f].push(e);
      inE[e.t].push(e);
    }
    ds._adj = { inE, outE };
    return ds._adj;
  }

  function resolveFileColor(f, ds, state, pal) {
    const mode = state?.colorMode || "group";
    if (mode === "filetype") return familyColor(f, ds, pal);
    if (mode === "cat") {
      const cats = pal?.isDark ? ds.catColorsDark : ds.catColors;
      return cats?.[f.cat] || ds.catColors?.[f.cat] || pal?.textMuted || "#6d767e";
    }
    if (mode === "time") {
      // Exact Metabrowser 6-step File-Age ramp (ancient neutral -> bright yellow -> live warm amber)
      const age = pal?.age || ["#5e5e56", "#676635", "#7f7900", "#a28e00", "#cda000", "#da8f0b"];
      const t = Math.max(0, Math.min(1, f.mt ?? 0.5));
      if (t >= 0.92) return age[5];
      if (t >= 0.78) return age[4];
      if (t >= 0.62) return age[3];
      if (t >= 0.44) return age[2];
      if (t >= 0.25) return age[1];
      return age[0];
    }
    if (mode === "heat") {
      const deg = (f.in || 0) + (f.out || 0);
      if (deg >= 25) return pal?.statusError || "#dc2828";
      if (deg >= 10) return pal?.statusWarn || "#db7706";
      if (deg >= 4) return pal?.age?.[4] || "#cda000";
      if (deg >= 1) return pal?.accent || "#1474b8";
      return pal?.textMuted || "#6b7280";
    }
    if (mode === "status") {
      if (f.st === "sorry" || f.cyc) return pal?.statusError || "#dc2828";
      if (f.st === "blocked" || f.st === "hotspot") return pal?.statusWarn || "#db7706";
      if (f.st === "proved") return pal?.statusSuccess || "#16a249";
      return pal?.statusInfo || "#4686ec";
    }
    return f.st === "sorry" ? (pal?.statusError || "#dc2828") : ds.groups[f.g]?.color || pal.accent;
  }

  function hoverFill(hex, pal) {
    const h = (hex || "#64748b").replace("#", "");
    const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
    if (Number.isNaN(n)) return hex || "#64748b";
    let r = (n >> 16) & 255;
    let g = (n >> 8) & 255;
    let b = n & 255;
    const avg = (r + g + b) / 3;
    const sat = 1.22;
    r = avg + (r - avg) * sat;
    g = avg + (g - avg) * sat;
    b = avg + (b - avg) * sat;
    if (pal?.isDark) {
      r = Math.min(255, Math.max(0, Math.round(r + (255 - r) * 0.24)));
      g = Math.min(255, Math.max(0, Math.round(g + (255 - g) * 0.24)));
      b = Math.min(255, Math.max(0, Math.round(b + (255 - b) * 0.24)));
    } else {
      r = Math.min(255, Math.max(0, Math.round(r * 0.72)));
      g = Math.min(255, Math.max(0, Math.round(g * 0.72)));
      b = Math.min(255, Math.max(0, Math.round(b * 0.72)));
    }
    return `rgb(${r},${g},${b})`;
  }

  function isFileActive(f, state) {
    if (state?.activeCats && state.activeCats[f.cat] === false) return false;
    if (state?.timeT != null && state.timeT < 0.999 && (f.bt ?? 0) > state.timeT) return false;
    return true;
  }

  A._util = {
    fitText,
    hexA,
    rrect,
    fmtK,
    escHtml,
    safeCssColor,
    maxNum,
    isLeanDataset,
    shortGroupLabel,
    fileTip,
    buildAdjacency,
    resolveFileColor,
    familyColor,
    hoverFill,
    isFileActive,
  };

  // =========================================================================
  // PLATE 1: GENOME & CHROMOSOME SYNTENY BROWSER ("Codebase Karyotype")
  // All active files as chromosome bands + line-ordered symbol barcodes +
  // synchronized fan-in/fan-out ridge sparklines + cross-chromosome synteny
  // ribbons + live bottom Magnified Micro-Locus sequence strip on click!
  // =========================================================================
  A.genome = function renderGenome(ctx, w, h, ds, state, pal) {
    if (!ds || !Array.isArray(ds.files) || ds.files.length === 0) {
      drawEmptyState(ctx, w, h, pal, "No files in dataset.");
      return { hitTest: () => null, onClick: () => false };
    }
    const isLean = isLeanDataset(ds);
    const { inE, outE } = buildAdjacency(ds);
    const gKeys = Object.keys(ds.groups || {}).sort((a, b) => (ds.groups[a].tier ?? 2) - (ds.groups[b].tier ?? 2));
    const byG = new Map(gKeys.map((k) => [k, []]));
    for (const f of ds.files) byG.get(f.g)?.push(f);
    const activeG = gKeys.filter((k) => byG.get(k).length > 0);

    // Reserve bottom 96px for the live Magnified Micro-Locus Sequence Viewer!
    const magH = 92;
    const padL = 152;
    const padR = 18;
    const padT = 26;
    const plotW = w - padL - padR;
    const tracksH = h - padT - magH - 12;
    const rowStep = tracksH / Math.max(1, activeG.length);
    const barH = Math.min(20, Math.max(10, rowStep * 0.44));
    const sparkH = Math.min(13, Math.max(5, rowStep * 0.28));

    // Default magnified file = highest-degree file with detailed symbol sequence
    if (state.selFile == null || state.selFile >= ds.files.length) {
      let best = 0;
      for (const f of ds.files) {
        if (f.syms && f.syms.length > 0 && (f.in + f.out > ds.files[best].in + ds.files[best].out || !ds.files[best].syms)) {
          best = f.i;
        }
      }
      state.selFile = best;
    }

    const focusIdx = state.hoverIdx != null ? state.hoverIdx : state.selFile;
    const fileRects = new Array(ds.files.length);
    const hitList = [];

    // Header legend
    ctx.font = `${pal.weightMonoBold || 580} 10px ${pal.fontMono}`;
    ctx.fillStyle = pal.textMuted;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("CHROMOSOME TRACKS (SUBSYSTEMS) · BAND WIDTH = √LOC · MICRO-BARCODE = REAL LINE-ORDERED SYMBOLS · RIDGE = COUPLING", 12, 7);

    // Compute per-chromosome layouts & draw synchronized tracks
    let maxDeg = 1;
    for (const f of ds.files) maxDeg = Math.max(maxDeg, f.in + f.out);

    for (let gi = 0; gi < activeG.length; gi++) {
      const gk = activeG[gi];
      const gm = ds.groups[gk];
      const flist = byG.get(gk);
      const yBase = padT + gi * rowStep;
      const barY = yBase + sparkH + 2;

      // Left chromosome label + stats
      ctx.fillStyle = gm.color;
      ctx.fillRect(8, barY, 4, barH);
      ctx.fillStyle = pal.text;
      ctx.font = `${pal.weightBold || 700} 10.5px ${pal.fontSans}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(fitText(ctx, gm.label, padL - 22), 16, barY - 2);
      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoNormal || 400} 9px ${pal.fontMono}`;
      const gSyms = flist.reduce((s, f) => s + f.sc, 0);
      ctx.fillText(`${flist.length}f · ${fmtK(gSyms)} sym`, 16, barY + 10);

      // Weight each file by sqrt(loc) so both 10k-LOC titans and 200-LOC hub files are clearly visible!
      const weights = flist.map((f) => Math.max(3, Math.sqrt(f.loc)));
      const wSum = weights.reduce((a, b) => a + b, 0) || 1;

      // Track container outline
      ctx.fillStyle = pal.bandB;
      ctx.fillRect(padL, barY, plotW, barH);
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(padL, barY, plotW, barH);

      let cx = padL;
      const customColor = state?.colorMode && state.colorMode !== "group";
      for (let fi = 0; fi < flist.length; fi++) {
        const f = flist[fi];
        const fw = (weights[fi] / wSum) * plotW;
        const active = isFileActive(f, state);
        const rect = { x: cx, y: barY, w: fw, h: barH, cy: barY + barH / 2, gi, active };
        fileRects[f.i] = rect;
        if (active) hitList.push({ f, gk, x: cx, y: barY - sparkH, w: Math.max(2.5, fw), h: barH + sparkH + 2, trkY: barY - sparkH, trkH: barH + sparkH + 2 });

        if (!active) {
          ctx.fillStyle = pal.isDark ? "rgba(255,255,255,0.03)" : "rgba(15,23,42,0.03)";
          ctx.fillRect(cx, barY, Math.max(0.8, fw), barH);
          cx += fw;
          continue;
        }

        // Base file band tint (preserves natural hue on hover — darken/lift, never blue-swap!)
        const isFocus = f.i === focusIdx;
        const fCol = resolveFileColor(f, ds, state, pal);
        const bandBase = customColor ? fCol : f.st === "sorry" ? "#dc2626" : gm.color;
        ctx.fillStyle = isFocus
          ? hexA(bandBase, pal.isDark ? 0.48 : 0.36)
          : customColor
            ? hexA(fCol, pal.isDark ? 0.68 : 0.62)
            : f.st === "sorry"
              ? hexA("#dc2626", 0.38)
              : hexA(gm.color, pal.isDark ? 0.16 : 0.11);
        ctx.fillRect(cx, barY, Math.max(0.8, fw), barH);

        // REAL 20-BIN SYMBOL-DNA MICRO-BARCODE inside EVERY file band!
        if (f.sc > 0 && fw >= 1.5) {
          const bins = f.bar;
          const nBins = fw < 6 ? 4 : fw < 14 ? 8 : 20;
          const step = Math.floor(20 / nBins);
          const bw = fw / nBins;
          const bTop = customColor ? barY + barH * 0.45 : barY + 1;
          const bH = customColor ? barH * 0.55 - 1 : barH - 2;
          for (let bi = 0; bi < nBins; bi++) {
            const code = bins[bi * step];
            if (code >= 0) {
              ctx.fillStyle = ds.kindColors[code] || gm.color;
              ctx.globalAlpha = isFocus ? 0.96 : customColor ? 0.85 : 0.78;
              ctx.fillRect(cx + bi * bw, bTop, Math.max(0.8, bw - 0.2), Math.max(1, bH));
            }
          }
          ctx.globalAlpha = 1;
        }

        // Crisp band separator when wide enough (preserve natural identity with high-contrast text ink)
        if (fw >= 4 || isFocus) {
          ctx.strokeStyle = isFocus ? pal.text : pal.isDark ? "rgba(0,0,0,0.45)" : "rgba(255,255,255,0.75)";
          ctx.lineWidth = isFocus ? 1.8 : 0.7;
          ctx.strokeRect(cx, barY, Math.max(2, fw), barH);
        }

        // Synchronized Coupling Ridge Sparkline directly above the chromosome band!
        if (f.in > 0 || f.out > 0) {
          const inH = Math.min(sparkH, (Math.log2(f.in + 1) / Math.log2(maxDeg + 2)) * sparkH);
          const outH = Math.min(sparkH * 0.75, (Math.log2(f.out + 1) / Math.log2(maxDeg + 2)) * sparkH * 0.75);
          const mx = cx + fw / 2;
          if (inH > 0.8) {
            ctx.fillStyle = "#2563eb";
            ctx.globalAlpha = isFocus ? 1 : 0.72;
            ctx.fillRect(mx - Math.max(1, fw * 0.25), barY - inH - 1, Math.max(1.5, Math.min(5, fw * 0.5)), inH);
          }
          if (outH > 0.8 && !isFocus) {
            ctx.fillStyle = "#ea580c";
            ctx.globalAlpha = 0.5;
            ctx.fillRect(mx, barY - outH - 1, Math.max(1, Math.min(3, fw * 0.3)), outH);
          }
          ctx.globalAlpha = 1;
        }

        // Inline mini name on prominent files (immediate visibility down to 34px)
        if (fw >= 34 && barH >= 13) {
          ctx.fillStyle = pal.isDark ? "#ffffff" : "#0f172a";
          ctx.font = `${pal.weightBold || 700} ${fw >= 52 ? 9 : 8}px ${pal.fontSans}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(fitText(ctx, f.n.replace(/\.rs$|\.lean$|\.py$/, ""), fw - 5), cx + 3, barY + barH / 2);
        }

        cx += fw;
      }
    }

    // Draw Cross-Chromosome Synteny Ribbons!
    // Soft ambient top highways + razor-sharp blue/orange synteny ribbons for the focused/selected file locus!
    const focusFile = ds.files[focusIdx];
    const focusRect = fileRects[focusIdx];

    // 1) Faint ambient major cross-chromosome highways
    const topCross = ds.edges
      .filter((e) => fileRects[e.f]?.active && fileRects[e.t]?.active && fileRects[e.f].gi !== fileRects[e.t].gi)
      .slice()
      .sort((a, b) => b.w - a.w)
      .slice(0, 90);
    for (const e of topCross) {
      const a = fileRects[e.f];
      const b = fileRects[e.t];
      const ax = a.x + a.w / 2;
      const bx = b.x + b.w / 2;
      const midY = (a.cy + b.cy) / 2;
      ctx.beginPath();
      ctx.moveTo(ax, a.cy);
      ctx.bezierCurveTo(ax, midY, bx, midY, bx, b.cy);
      ctx.strokeStyle = e.cyc ? "#dc2626" : ds.groups[ds.files[e.f].g].color;
      ctx.globalAlpha = 0.08;
      ctx.lineWidth = Math.min(2.4, 0.7 + Math.log2(e.w + 1) * 0.25);
      ctx.stroke();
    }

    // 2) High-contrast synteny links for the focused/hovered file!
    if (focusFile && focusRect) {
      const fx = focusRect.x + focusRect.w / 2;
      const drawSyn = (list, isIn) => {
        for (const e of list) {
          const otherIdx = isIn ? e.f : e.t;
          const oRect = fileRects[otherIdx];
          if (!oRect) continue;
          const ox = oRect.x + oRect.w / 2;
          const sameRow = oRect.gi === focusRect.gi;
          ctx.beginPath();
          if (sameRow) {
            const arch = Math.min(24, Math.abs(ox - fx) * 0.15 + 8);
            ctx.moveTo(fx, focusRect.y);
            ctx.quadraticCurveTo((fx + ox) / 2, focusRect.y - arch, ox, oRect.y);
          } else {
            const midY = (focusRect.cy + oRect.cy) / 2;
            ctx.moveTo(fx, focusRect.cy);
            ctx.bezierCurveTo(fx, midY, ox, midY, ox, oRect.cy);
          }
          ctx.strokeStyle = isIn ? "#2563eb" : "#ea580c";
          ctx.globalAlpha = 0.85;
          ctx.lineWidth = Math.min(3, 1.1 + Math.log2(e.w + 1) * 0.35);
          ctx.stroke();

          // Highlight target locus pin
          ctx.fillStyle = isIn ? "#2563eb" : "#ea580c";
          ctx.fillRect(oRect.x, oRect.y - 2, Math.max(3, oRect.w), 3);
        }
      };
      drawSyn(inE[focusIdx] || [], true);
      drawSyn(outE[focusIdx] || [], false);
      ctx.globalAlpha = 1;

      // Highlight focused locus box cleanly
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 2.2;
      ctx.strokeRect(focusRect.x - 1, focusRect.y - 1, Math.max(4, focusRect.w + 2), focusRect.h + 2);
    }

    // 3) BOTTOM MAGNIFIED MICRO-LOCUS SEQUENCE VIEWER (Real line-1 → line-N declaration anatomy!)
    const magY = h - magH;
    ctx.fillStyle = pal.surface;
    ctx.fillRect(8, magY, w - 16, magH - 6);
    ctx.strokeStyle = pal.borderStrong;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(8, magY, w - 16, magH - 6);

    const mf = ds.files[focusIdx] || ds.files[0];
    if (!mf) {
      return { hitTest: () => null, onClick: () => false };
    }
    ctx.fillStyle = pal.text;
    ctx.font = `${pal.weightBold || 700} 11px ${pal.fontSans}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(
      `MAGNIFIED LOCUS: ${mf.p}  (${mf.loc.toLocaleString()} LOC · ${mf.sc} ${isLean ? "declarations" : "symbols"} · ↓${mf.in} in / ↑${mf.out} out)`,
      18,
      magY + 7
    );

    // Draw kind legend top-right of magnifier
    let legX = w - 18;
    ctx.font = `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`;
    ctx.textAlign = "right";
    for (let k = ds.kindLabels.length - 1; k >= 0; k--) {
      const lbl = `${ds.kindLabels[k]} (${mf.kc[k] || 0})`;
      const tw = ctx.measureText(lbl).width;
      ctx.fillStyle = pal.textMeta;
      ctx.fillText(lbl, legX, magY + 8);
      ctx.fillStyle = ds.kindColors[k];
      ctx.fillRect(legX - tw - 11, magY + 9, 8, 8);
      legX -= tw + 22;
    }

    // Draw actual line-positioned declaration blocks from L1 -> L_end!
    const seqX = 18;
    const seqW = w - 36;
    const seqY = magY + 28;
    const seqH = 26;
    ctx.fillStyle = pal.bandA;
    ctx.fillRect(seqX, seqY, seqW, seqH);
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 0.8;
    ctx.strokeRect(seqX, seqY, seqW, seqH);

    const symHits = [];
    if (mf.syms && mf.syms.length > 0) {
      const maxL = Math.max(mf.loc, mf.syms[mf.syms.length - 1][2] || 1, 1);
      const labelPlaced = [];
      for (const s of mf.syms) {
        const [code, l0, l1, name] = s;
        const sx = seqX + ((l0 - 1) / maxL) * seqW;
        const sw = Math.max(2.5, ((Math.max(1, l1 - l0 + 1)) / maxL) * seqW);
        ctx.fillStyle = ds.kindColors[code] || pal.accent;
        ctx.globalAlpha = 0.88;
        ctx.fillRect(sx, seqY + 2, sw, seqH - 4);
        symHits.push({ x: sx, y: seqY, w: Math.max(4, sw), h: seqH, code, l0, l1, name });

        // Label key structural declarations below the sequence strip cleanly without collisions
        if (code === 0 || code === 3 || code === 4 || code === 5 || sw >= 16) {
          ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
          const tw = Math.min(92, ctx.measureText(name).width);
          if (!labelPlaced.some((p) => sx < p.x + p.w + 8 && sx + tw + 8 > p.x) && sx + tw < seqX + seqW) {
            labelPlaced.push({ x: sx, w: tw });
            ctx.globalAlpha = 1;
            ctx.fillStyle = pal.textMeta;
            ctx.textAlign = "left";
            ctx.textBaseline = "top";
            ctx.fillText(fitText(ctx, name, 92), sx, seqY + seqH + 5);
          }
        }
      }
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoNormal || 400} 10.5px ${pal.fontMono}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        mf.sc === 0
          ? "No extracted code declarations in this file (docs / JSON / config) — click any code file band above to inspect its symbol sequence"
          : `${mf.sc} declarations summarized in chromosome barcode above`,
        seqX + seqW / 2,
        seqY + seqH / 2
      );
    }

    return {
      hitTest(mx, my) {
        // Check magnified individual symbol ticks first!
        for (let i = symHits.length - 1; i >= 0; i--) {
          const sh = symHits[i];
          if (mx >= sh.x && mx <= sh.x + sh.w && my >= sh.y && my <= sh.y + sh.h) {
            return {
              id: `sym:${mf.i}:${sh.name}:${sh.l0}`,
              idx: mf.i,
              anchor: { x: sh.x, y: sh.y, w: sh.w, h: sh.h },
              enclosing: { id: "genome-mag", x: 8, y: magY, w: w - 16, h: Math.max(24, magH - 4) },
              tip: {
                title: sh.name,
                path: `${mf.p}:${sh.l0}–${sh.l1}`,
                html: `Kind: <b style="color:${safeCssColor(ds.kindColors?.[sh.code], "currentColor")}">${escHtml(ds.kindLabels?.[sh.code] || "symbol")}</b> · Span: ${sh.l1 - sh.l0 + 1} lines`,
              },
            };
          }
        }
        for (let i = hitList.length - 1; i >= 0; i--) {
          const it = hitList[i];
          if (mx >= it.x && mx <= it.x + it.w && my >= it.y && my <= it.y + it.h) {
            return {
              id: `f:${it.f.i}`,
              idx: it.f.i,
              anchor: { x: it.x, y: it.y, w: it.w, h: it.h },
              enclosing: { id: `trk:${it.gk}`, x: padL, y: it.trkY, w: plotW, h: it.trkH },
              tip: fileTip(it.f, ds, pal),
            };
          }
        }
        return null;
      },
      onClick(hit) {
        if (hit && hit.idx != null) {
          state.selFile = hit.idx;
          return true;
        }
        return false;
      },
    };
  };

  // =========================================================================
  // PLATE 2: BOW-TIE / ONION CORE-PERIPHERY GRAVITY WELL
  // Physically separates ALL files into:
  //   West Entry Shells (consumers) -> Center Tangled Nucleus (SCC / Spine)
  //   -> East Pure Bedrock (foundations) + Detached Satellite Halo!
  // =========================================================================
  A.bowtie = function renderBowTie(ctx, w, h, ds, state, pal) {
    if (!ds || !Array.isArray(ds.files) || ds.files.length === 0) {
      drawEmptyState(ctx, w, h, pal, "No files in dataset.");
      return { hitTest: () => null };
    }
    const isLean = isLeanDataset(ds);
    const { inE, outE } = buildAdjacency(ds);
    const cx = w / 2;
    const cy = h * 0.53;
    const nucR = Math.min(w * 0.145, h * 0.25);

    const groups = { nucleus: [], west: [], east: [], tendril: [], satellite: [] };
    const activeGroups = { nucleus: 0, west: 0, east: 0, tendril: 0, satellite: 0 };
    let activeTotal = 0;
    for (const f of ds.files) {
      const sh = groups[f.sh] ? f.sh : "satellite";
      groups[sh].push(f);
      if (isFileActive(f, state)) {
        activeGroups[sh]++;
        activeTotal++;
      }
    }

    // Top quantitative ratio ribbon showing exact Bow-Tie mass breakdown!
    const totalF = Math.max(1, activeTotal);
    const segments = [
      { key: "west", label: isLean ? "Target / Downstream Theorems" : "West Entry & Consumers", col: "#2563eb", cnt: activeGroups.west },
      { key: "nucleus", label: ds.isDag ? "Bottleneck Spine Nucleus" : "Tangled Core Nucleus (SCC)", col: "#dc2626", cnt: activeGroups.nucleus },
      { key: "east", label: isLean ? "Foundation & Axiom Bedrock" : "East Pure Bedrock", col: "#0d9488", cnt: activeGroups.east },
      { key: "tendril", label: "Side Bridges", col: "#d97706", cnt: activeGroups.tendril },
      { key: "satellite", label: "Detached Satellites (0-edge)", col: "#64748b", cnt: activeGroups.satellite },
    ];
    let sx = 14;
    const barW = w - 28;
    for (const seg of segments) {
      if (!seg.cnt) continue;
      const sw = Math.max(4, (seg.cnt / totalF) * barW);
      ctx.fillStyle = hexA(seg.col, 0.85);
      ctx.fillRect(sx, 8, sw - 1.5, 10);
      if (sw >= 96) {
        ctx.fillStyle = pal.text;
        ctx.font = `${pal.weightBold || 700} 9.5px ${pal.fontSans}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(fitText(ctx, `${seg.label}: ${seg.cnt} (${Math.round((seg.cnt / totalF) * 100)}%)`, sw - 4), sx + 2, 21);
      }
      sx += sw;
    }

    // Draw Gravity Well backdrops: West Blue Wing, Center Red Nucleus, East Teal Wing, Outer Satellite Ring
    const wingOuterR = Math.min(w * 0.43, h * 0.40);

    // West curved wing shells (angles 125° .. 235°)
    for (let hop = 3; hop >= 1; hop--) {
      const rIn = nucR + 18 + (hop - 1) * ((wingOuterR - nucR - 24) / 3);
      const rOut = nucR + 18 + hop * ((wingOuterR - nucR - 24) / 3) - 4;
      ctx.beginPath();
      ctx.arc(cx, cy, rOut, Math.PI * 0.68, Math.PI * 1.32);
      ctx.arc(cx, cy, rIn, Math.PI * 1.32, Math.PI * 0.68, true);
      ctx.closePath();
      ctx.fillStyle = hexA("#2563eb", 0.055 + (4 - hop) * 0.025);
      ctx.fill();
      ctx.strokeStyle = hexA("#2563eb", 0.25);
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    // East curved wing shells (angles -55° .. +55°)
    for (let hop = 3; hop >= 1; hop--) {
      const rIn = nucR + 18 + (hop - 1) * ((wingOuterR - nucR - 24) / 3);
      const rOut = nucR + 18 + hop * ((wingOuterR - nucR - 24) / 3) - 4;
      ctx.beginPath();
      ctx.arc(cx, cy, rOut, -Math.PI * 0.32, Math.PI * 0.32);
      ctx.arc(cx, cy, rIn, Math.PI * 0.32, -Math.PI * 0.32, true);
      ctx.closePath();
      ctx.fillStyle = hexA("#0d9488", 0.055 + (4 - hop) * 0.025);
      ctx.fill();
      ctx.strokeStyle = hexA("#0d9488", 0.25);
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    // Center Nucleus Gravity Well
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, nucR);
    grad.addColorStop(0, hexA(ds.isDag ? "#d97706" : "#dc2626", pal.isDark ? 0.26 : 0.16));
    grad.addColorStop(1, hexA(ds.isDag ? "#d97706" : "#dc2626", 0.03));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, nucR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = hexA(ds.isDag ? "#d97706" : "#dc2626", 0.65);
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Place EVERY single file deterministically inside its exact shell!
    const pos = new Array(ds.files.length);
    const hits = [];

    // 1. Nucleus: golden-angle phyllotaxis spiral sorted by degree descending (hottest hubs dead-center!)
    groups.nucleus.sort((a, b) => b.in + b.out - (a.in + a.out));
    const golden = Math.PI * (3 - Math.sqrt(5));
    groups.nucleus.forEach((f, idx) => {
      const frac = Math.sqrt((idx + 0.5) / Math.max(1, groups.nucleus.length));
      const r = frac * (nucR - 10);
      const ang = idx * golden;
      const x = cx + Math.cos(ang) * r;
      const y = cy + Math.sin(ang) * r;
      const nr = Math.min(8.5, Math.max(2.6, 2.2 + Math.log2(f.in + f.out + 1) * 0.9));
      pos[f.i] = { x, y, r: nr, f };
      hits.push(pos[f.i]);
    });

    // 2. West & East Wings by exact hop distance (1, 2, 3+)
    const placeWing = (list, a0, a1) => {
      const byHop = { 1: [], 2: [], 3: [] };
      for (const f of list) byHop[Math.min(3, Math.max(1, f.hp))].push(f);
      const bandSpan = (wingOuterR - nucR - 24) / 3;
      for (let hop = 1; hop <= 3; hop++) {
        const arr = byHop[hop].sort((a, b) => a.g.localeCompare(b.g) || b.loc - a.loc);
        const rBase = nucR + 18 + (hop - 1) * bandSpan;
        const subRows = arr.length > 55 ? 4 : arr.length > 25 ? 2 : 1;
        arr.forEach((f, idx) => {
          const sr = idx % subRows;
          const colIdx = Math.floor(idx / subRows);
          const colCount = Math.ceil(arr.length / subRows);
          const ang = a0 + ((colIdx + 0.5) / Math.max(1, colCount)) * (a1 - a0);
          const rad = rBase + ((sr + 0.5) / subRows) * (bandSpan - 6);
          const x = cx + Math.cos(ang) * rad;
          const y = cy + Math.sin(ang) * rad;
          const nr = Math.min(6.5, Math.max(2.1, 1.8 + Math.log10(f.loc + 10) * 0.85));
          pos[f.i] = { x, y, r: nr, f };
          hits.push(pos[f.i]);
        });
      }
    };
    placeWing(groups.west, Math.PI * 0.7, Math.PI * 1.3);
    placeWing(groups.east, -Math.PI * 0.3, Math.PI * 0.3);

    // 3. Tendrils + Satellites along crisp top & bottom orbital arcs (ZERO overlap with wings!)
    const outerList = groups.tendril.concat(groups.satellite).sort((a, b) => a.g.localeCompare(b.g));
    const halfOut = Math.ceil(outerList.length / 2);
    const placeArcHalo = (arr, a0, a1, rMin, rMax) => {
      const rings = arr.length > 180 ? 5 : arr.length > 60 ? 3 : 1;
      arr.forEach((f, idx) => {
        const rr = idx % rings;
        const ci = Math.floor(idx / rings);
        const cc = Math.ceil(arr.length / rings);
        const ang = a0 + ((ci + 0.5) / Math.max(1, cc)) * (a1 - a0);
        const rad = rMin + ((rr + 0.5) / rings) * (rMax - rMin);
        const x = cx + Math.cos(ang) * rad;
        const y = cy + Math.sin(ang) * rad;
        const nr = arr.length > 200 ? 1.7 : 2.6;
        pos[f.i] = { x, y, r: nr, f };
        hits.push(pos[f.i]);
      });
    };
    placeArcHalo(outerList.slice(0, halfOut), -Math.PI * 0.65, -Math.PI * 0.35, nucR + 30, wingOuterR + 8);
    placeArcHalo(outerList.slice(halfOut), Math.PI * 0.35, Math.PI * 0.65, nucR + 30, wingOuterR + 8);

    // Draw edges: subtle ambient cross-shell trajectories + bold focused trajectories on hover!
    const hovIdx = state.hoverIdx;
    const ambient = ds.edges
      .filter((e) => isFileActive(ds.files[e.f], state) && isFileActive(ds.files[e.t], state))
      .sort((a, b) => b.w - a.w)
      .slice(0, 260);
    for (const e of ambient) {
      const a = pos[e.f], b = pos[e.t];
      if (!a || !b) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 - 12, b.x, b.y);
      ctx.strokeStyle = e.cyc ? "#dc2626" : resolveFileColor(a.f, ds, state, pal);
      ctx.globalAlpha = hovIdx != null ? 0.03 : e.cyc ? 0.14 : 0.12;
      ctx.lineWidth = 0.75;
      ctx.stroke();
    }

    const nbrs = new Set();
    if (hovIdx != null && pos[hovIdx] && isFileActive(pos[hovIdx].f, state)) {
      nbrs.add(hovIdx);
      const a = pos[hovIdx];
      for (const e of inE[hovIdx] || []) {
        const b = pos[e.f];
        if (!b || !isFileActive(b.f, state)) continue;
        nbrs.add(e.f);
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 - 18, a.x, a.y);
        ctx.strokeStyle = "#2563eb";
        ctx.globalAlpha = 0.88;
        ctx.lineWidth = 1.65;
        ctx.stroke();
      }
      for (const e of outE[hovIdx] || []) {
        const b = pos[e.t];
        if (!b || !isFileActive(b.f, state)) continue;
        nbrs.add(e.t);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 + 18, b.x, b.y);
        ctx.strokeStyle = "#ea580c";
        ctx.globalAlpha = 0.88;
        ctx.lineWidth = 1.65;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // Draw all nodes (filtered by active categories + timeT, colored by Color Axis!)
    const activeHits = [];
    for (const p of hits) {
      const f = p.f;
      if (!isFileActive(f, state)) {
        if (state?.timeT != null && state.timeT < 0.999 && (f.bt ?? 0) > state.timeT) continue;
        ctx.globalAlpha = 0.08;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 0.8, 0, Math.PI * 2);
        ctx.fillStyle = pal.textMuted;
        ctx.fill();
        continue;
      }
      activeHits.push(p);
      const col = resolveFileColor(f, ds, state, pal);
      const isHov = f.i === hovIdx;
      const isNbr = nbrs.has(f.i);
      ctx.globalAlpha = hovIdx != null && !isNbr ? 0.25 : 0.94;
      if (isHov) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r + 6.5, 0, Math.PI * 2);
        ctx.fillStyle = hexA(col, 0.26);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, isHov ? p.r + 3.2 : p.r, 0, Math.PI * 2);
      ctx.fillStyle = isHov ? hoverFill(col, pal) : col;
      ctx.fill();
      if (isHov || isNbr || p.r >= 4.5) {
        ctx.strokeStyle = isHov ? pal.text : pal.surface;
        ctx.lineWidth = isHov ? 2.2 : 0.8;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // Crisp region headers + top Nucleus hub callouts
    ctx.font = `${pal.weightBold || 700} 11px ${pal.fontSans}`;
    ctx.fillStyle = "#2563eb";
    ctx.textAlign = "left";
    ctx.fillText(isLean ? "← TARGET & DOWNSTREAM THEOREMS" : "← ENTRY CONSUMERS & LEAVES", 16, cy - wingOuterR + 18);
    ctx.fillStyle = "#0d9488";
    ctx.textAlign = "right";
    ctx.fillText(isLean ? "FOUNDATION & AXIOM BEDROCK →" : "PURE FOUNDATION BEDROCK →", w - 16, cy - wingOuterR + 18);

    // Label top hubs across Nucleus + East/West wings cleanly without collisions (Visibility + Prominence!)
    const placedL = [];
    const hubCands = [
      ...groups.nucleus.slice(0, 10),
      ...groups.west.slice(0, 4),
      ...groups.east.slice(0, 4),
    ];
    for (let hi = 0; hi < hubCands.length; hi++) {
      const f = hubCands[hi];
      const p = pos[f.i];
      if (!p || !isFileActive(f, state)) continue;
      const isTop = hi < 4;
      ctx.font = `${isTop ? (pal.weightBold || 700) : (pal.weightMedium || 550)} ${isTop ? 9.5 : 8.8}px ${pal.fontSans}`;
      const lbl = fitText(ctx, f.n.replace(/\.rs$|\.lean$/, ""), 138);
      const tw = ctx.measureText(lbl).width + 8;
      if (placedL.some((q) => Math.abs(q.x - p.x) < (q.w + tw) / 2 + 2 && Math.abs(q.y - (p.y - p.r - 8)) < 15)) continue;
      placedL.push({ x: p.x, y: p.y - p.r - 8, w: tw });
      rrect(ctx, p.x - tw / 2, p.y - p.r - 15, tw, 14, 0);
      ctx.fillStyle = pal.surface;
      ctx.globalAlpha = 0.92;
      ctx.fill();
      ctx.strokeStyle = isTop ? pal.borderStrong : pal.border;
      ctx.lineWidth = isTop ? 1 : 0.7;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = isTop ? pal.text : pal.textMeta;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(lbl, p.x, p.y - p.r - 8);
      if (placedL.length >= 14) break;
    }

    // Bottom topological tip
    ctx.fillStyle = pal.textMuted;
    ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(
      isLean
        ? "Top/Bottom halos = side bridges & zero-edge files · Center = bottleneck spine connecting foundations to targets"
        : "Tip: toggle Docs off in the top bar to separate code dependency cycles from documentation cross-link clusters",
      14,
      h - 6
    );

    return {
      hitTest(mx, my) {
        let best = null, bestD = 12;
        for (const p of activeHits) {
          const d = Math.hypot(mx - p.x, my - p.y);
          if (d < Math.min(bestD, p.r + 5)) { bestD = d; best = p; }
        }
        return best
          ? {
              id: `bt:${best.f.i}`,
              idx: best.f.i,
              anchor: { x: best.x - best.r - 3, y: best.y - best.r - 3, w: (best.r + 3) * 2, h: (best.r + 3) * 2 },
              tip: fileTip(best.f, ds, pal),
            }
          : null;
      },
    };
  };

  // =========================================================================
  // PLATE 3: GEOLOGICAL TECTONICS & STRATIGRAPHIC CROSS-SECTION
  // Sedimentary depth strata (L0 Bedrock -> Lmax Apex) × Subsystem columns,
  // micro-stratified symbol-kind masonry bricks, vertical Hub Magma Conduits,
  // and fault lines!
  // =========================================================================
  A.tectonics = function renderTectonics(ctx, w, h, ds, state, pal) {
    if (!ds || !Array.isArray(ds.files) || ds.files.length === 0) {
      drawEmptyState(ctx, w, h, pal, "No files in dataset.");
      return { hitTest: () => null };
    }
    const isLean = isLeanDataset(ds);
    const gKeys = Object.keys(ds.groups || {}).sort((a, b) => (ds.groups[a].tier ?? 2) - (ds.groups[b].tier ?? 2));
    const activeG = gKeys.filter((gk) => ds.files.some((f) => f.g === gk));

    // Compress layers cleanly into 6 geological strata (0=Bedrock bottom .. 5=Surface/Apex top)
    const maxRawL = maxNum(ds.files, (f) => f.l, 1);
    const numStrata = 6;
    const stratumOf = (f) => Math.min(numStrata - 1, Math.round((f.l / maxRawL) * (numStrata - 1)));

    const padL = 78;
    const padR = 16;
    const padT = 36;
    const padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const stratH = plotH / numStrata;

    // Proportional column widths by sqrt(file count) so every subsystem gets clear masonry room
    const gWeights = activeG.map((gk) => {
      const cnt = ds.files.filter((f) => f.g === gk).length;
      return Math.max(1.8, Math.sqrt(cnt));
    });
    const wSum = gWeights.reduce((a, b) => a + b, 0) || 1;
    const colMeta = [];
    let cx = padL;
    activeG.forEach((gk, i) => {
      const cw = (gWeights[i] / wSum) * plotW;
      colMeta.push({ gk, x: cx, w: cw, gm: ds.groups[gk] });
      cx += cw;
    });
    const colByG = new Map(colMeta.map((c) => [c.gk, c]));

    // 1. Draw wavy geological sedimentary strata horizons!
    const strataNames =
      Array.isArray(ds.strata) && ds.strata.length >= numStrata
        ? ds.strata.slice(0, numStrata)
        : ds.isDag
          ? ["L0 Bedrock", "L1 Low", "L2 Mid-Low", "L3 Mid", "L4 Upper", `L${maxRawL} Apex`]
          : ["S0 Bedrock", "S1 Core", "S2 Mid", "S3 Upper", "S4 Surface", "S5 Entry"];

    for (let s = 0; s < numStrata; s++) {
      const row = numStrata - 1 - s;
      const y0 = padT + row * stratH;
      ctx.beginPath();
      ctx.moveTo(padL, y0);
      for (let x = padL; x <= w - padR; x += 28) {
        const wave = Math.sin((x - padL) * 0.015 + s * 1.4) * 3.2;
        ctx.lineTo(x, y0 + wave);
      }
      ctx.lineTo(w - padR, y0 + stratH);
      ctx.lineTo(padL, y0 + stratH);
      ctx.closePath();
      ctx.fillStyle = s % 2 === 0 ? pal.bandA : pal.bandB;
      ctx.fill();
      ctx.strokeStyle = pal.borderSubtle;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = pal.textMeta;
      ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(strataNames[s], padL - 8, y0 + stratH / 2);
    }

    // Column headers along top ridge
    for (const cm of colMeta) {
      ctx.fillStyle = cm.gm.color;
      ctx.fillRect(cm.x + 1, padT - 6, cm.w - 2, 4);
      ctx.fillStyle = pal.text;
      ctx.font = `${pal.weightBold || 700} 9.5px ${pal.fontSans}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(fitText(ctx, shortGroupLabel(cm.gm.label), cm.w - 4), cm.x + cm.w / 2, padT - 9);
      ctx.strokeStyle = pal.borderSubtle;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(cm.x, padT);
      ctx.lineTo(cm.x, padT + plotH);
      ctx.stroke();
    }

    // 2. Pack EVERY file as a micro-stratified mineral masonry brick — and promote any brick with
    // enough screen room (>= 34×28 effective px) into a live VizDoc L1 CardAtlas page/code/data thumbnail!
    const { inE, outE } = buildAdjacency(ds);
    const focusIdx = state.hoverIdx;
    const connectedSet = new Set();
    if (focusIdx != null) {
      connectedSet.add(focusIdx);
      for (const e of inE[focusIdx] || []) connectedSet.add(e.f);
      for (const e of outE[focusIdx] || []) connectedSet.add(e.t);
    }
    const vizAtlas = A._vizRegistry && A._vizRegistry.getAtlas ? A._vizRegistry.getAtlas() : null;
    const viewZoom = (state && state.viewZoom) || 1;
    const mipStep = global.VizDoc ? global.VizDoc.selectMipStep(viewZoom) : 1;
    if (vizAtlas) vizAtlas.beginFrame(mipStep, "stratigraphy");

    const pockets = new Map();
    for (const f of ds.files) {
      const k = `${f.g}:${stratumOf(f)}`;
      if (!pockets.has(k)) pockets.set(k, []);
      pockets.get(k).push(f);
    }

    const brickPos = new Array(ds.files.length);
    const hits = [];
    for (const [k, flist] of pockets.entries()) {
      const [gk, sStr] = k.split(":");
      const s = Number(sStr);
      const cm = colByG.get(gk);
      if (!cm) continue;
      const row = numStrata - 1 - s;
      const y0 = padT + row * stratH + 5;
      const availH = stratH - 10;
      const availW = cm.w - 8;
      flist.sort((a, b) => b.loc - a.loc);

      // Compute balanced brick grid inside pocket
      const cols = Math.max(1, Math.min(flist.length, Math.ceil(Math.sqrt(flist.length * (availW / Math.max(10, availH))))));
      const rows = Math.ceil(flist.length / cols);
      const bw = Math.max(2, (availW - (cols - 1) * 1.5) / cols);
      const bh = Math.max(2, (availH - (rows - 1) * 1.5) / rows);

      const customColor = state?.colorMode && state.colorMode !== "group";
      const promoteToCard = !!(A._drawVizDocCard && bw * viewZoom >= 34 && bh * viewZoom >= 28);

      flist.forEach((f, idx) => {
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        const bx = cm.x + 4 + c * (bw + 1.5);
        const by = y0 + r * (bh + 1.5);
        const active = isFileActive(f, state);
        const isHov = focusIdx === f.i;
        const isConn = connectedSet.has(f.i);
        const dim = focusIdx != null && connectedSet.size > 0 && !isConn;
        brickPos[f.i] = { x: bx, y: by, w: bw, h: bh, cx: bx + bw / 2, cy: by + bh / 2, f, active, pockId: k, pockX: cm.x, pockY: y0 - 5, pockW: cm.w, pockH: stratH };

        if (!active) {
          if (state?.timeT != null && state.timeT < 0.999 && (f.bt ?? 0) > state.timeT) return;
          ctx.fillStyle = pal.isDark ? "rgba(255,255,255,0.04)" : "rgba(15,23,42,0.04)";
          ctx.fillRect(bx, by, bw, bh);
          return;
        }
        hits.push(brickPos[f.i]);

        if (promoteToCard) {
          A._drawVizDocCard(ctx, f, bx, by, bw, bh, ds, state, pal, { born: true, isHov, isConn, dim });
          return;
        }

        // Compact masonry brick (L0 Mark): stacked internal symbol-kind mineral striations OR Color Axis tint
        const dimMul = dim ? 0.34 : 1;
        if (!customColor && f.sc > 0 && bh >= 4) {
          let sy = by + bh;
          for (let ki = 0; ki < f.kc.length; ki++) {
            if (!f.kc[ki]) continue;
            const sh = (f.kc[ki] / f.sc) * bh;
            sy -= sh;
            ctx.fillStyle = ds.kindColors[ki];
            ctx.globalAlpha = (isHov ? 1 : f.st === "blocked" ? 0.55 : 0.85) * dimMul;
            ctx.fillRect(bx, sy, bw, Math.max(0.8, sh));
          }
          ctx.globalAlpha = 1;
        } else {
          const fCol = customColor ? resolveFileColor(f, ds, state, pal) : cm.gm.color;
          ctx.fillStyle = hexA(fCol, (customColor ? (isHov ? 1 : 0.82) : 0.55) * dimMul);
          ctx.fillRect(bx, by, bw, bh);
        }

        // Crisp border: high-contrast pal.text on hover (never swap hue!), crimson on sorry/cyclic bricks!
        if (isHov || isConn || f.st === "sorry" || (f.cyc && bw >= 6)) {
          ctx.strokeStyle = isHov ? pal.text : f.st === "sorry" ? "#dc2626" : isConn ? cm.gm.color : hexA("#dc2626", 0.55);
          ctx.lineWidth = isHov ? 2.2 : f.st === "sorry" ? 1.8 : isConn ? 1.2 : 0.8;
          ctx.strokeRect(bx, by, bw, bh);
        }

        // Inline brick name on prominent masonry bricks (Immediate Visibility!)
        if (bw >= 38 && bh >= 16) {
          ctx.fillStyle = pal.isDark ? "rgba(21,23,30,0.72)" : "rgba(255,255,255,0.82)";
          ctx.fillRect(bx + 1, by + bh - 11, bw - 2, 10);
          ctx.fillStyle = pal.text;
          ctx.font = `${pal.weightBold || 700} 7.5px ${pal.fontSans}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(fitText(ctx, f.n.replace(/\.rs$|\.lean$|\.py$/, ""), bw - 4), bx + 2.5, by + bh - 6);
        }
      });
    }

    // 3. Vertical "Magma Conduits" (Top 7 highest-watershed hub pillars piercing upward through strata!)
    const magmaHubs = ds.files
      .filter((f) => isFileActive(f, state) && f.wsi >= 8)
      .sort((a, b) => b.wsi * 2 + b.in * 3 - (a.wsi * 2 + a.in * 3))
      .slice(0, 7);

    const placedHubs = [];
    for (const hub of magmaHubs) {
      const bp = brickPos[hub.i];
      if (!bp) continue;
      // Glowing vertical tectonic plume rising from bedrock to top consumer stratum
      const grad = ctx.createLinearGradient(bp.cx, padT + plotH, bp.cx, padT + 12);
      grad.addColorStop(0, hexA("#ea580c", 0.05));
      grad.addColorStop(0.5, hexA("#ea580c", 0.28));
      grad.addColorStop(1, hexA("#2563eb", 0.08));
      ctx.fillStyle = grad;
      ctx.fillRect(bp.cx - 3, padT + 8, 6, plotH - 8);

      // Hub badge with collision-free vertical offset
      const lbl = hub.n.replace(/\.rs$|\.lean$/, "");
      ctx.font = `${pal.weightBold || 700} 9px ${pal.fontSans}`;
      const tw = ctx.measureText(lbl).width + 8;
      let lx = Math.max(padL + 2, Math.min(w - padR - tw - 2, bp.cx - tw / 2));
      let ly = bp.cy - 8;
      for (let tries = 0; tries < 5; tries++) {
        if (!placedHubs.some((q) => lx < q.x + q.w + 3 && lx + tw + 3 > q.x && Math.abs(ly - q.y) < 17)) break;
        ly -= 18;
      }
      if (ly < padT + 2) ly = bp.cy + 10;
      placedHubs.push({ x: lx, y: ly, w: tw });

      rrect(ctx, lx, ly, tw, 15, 0);
      ctx.fillStyle = pal.surface;
      ctx.globalAlpha = 0.95;
      ctx.fill();
      ctx.strokeStyle = "#ea580c";
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = pal.text;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(lbl, lx + tw / 2, ly + 7.5);
    }

    // 4. Jagged Crimson Fault Line across open alert / Lean `sorry` frontier!
    if (isLean || ds.isDag) {
      const alertBricks = ds.files
        .filter((f) => f.st === "sorry" || f.st === "alert")
        .map((f) => brickPos[f.i])
        .filter(Boolean);
      if (alertBricks.length) {
        const avgY = alertBricks.reduce((s, b) => s + b.cy, 0) / alertBricks.length;
        ctx.beginPath();
        ctx.moveTo(padL, avgY);
        for (let x = padL; x <= w - padR; x += 18) {
          ctx.lineTo(x, avgY + ((x / 18) % 2 === 0 ? -4.5 : 4.5));
        }
        ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = 2;
        ctx.stroke();
        const blockedCnt = ds.stats?.blockedFiles || 0;
        const fTxt = isLean
          ? `⚡ SORRY SEISMIC FAULT (${blockedCnt} DOWNSTREAM FILES IN UNSTABLE ZONE ABOVE)`
          : `⚡ ALERT FAULT LINE (${alertBricks.length} FLAGGED · ${blockedCnt} DOWNSTREAM)`;
        ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
        const ftw = ctx.measureText(fTxt).width + 12;
        const fx = w - padR - ftw - 4;
        const fy = avgY - 22;
        rrect(ctx, fx, fy, ftw, 16, 0);
        ctx.fillStyle = pal.surface;
        ctx.globalAlpha = 0.94;
        ctx.fill();
        ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#dc2626";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(fTxt, fx + 6, fy + 8);
      }
    }

    // On hover, cast graceful translucent curved Bézier sightline arcs (matching Plate 02 aesthetics)
    if (focusIdx != null && brickPos[focusIdx]) {
      const a = brickPos[focusIdx];
      const focusFile = ds.files[focusIdx];
      const drawArcs = (edges, isIn) => {
        const sorted =
          edges.length > 48
            ? edges.slice().sort((x, y) => (y.cyc ? 1000 : 0) + (y.w || 1) - ((x.cyc ? 1000 : 0) + (x.w || 1)))
            : edges;
        let idx = 0;
        for (const e of sorted) {
          const otherIdx = isIn ? e.f : e.t;
          const b = brickPos[otherIdx];
          if (!b || !b.active) continue;
          const otherFile = ds.files[otherIdx];
          const isTail = idx >= 48;
          idx++;

          const x0 = isIn ? b.cx : a.cx;
          const y0 = isIn ? b.cy : a.cy;
          const x1 = isIn ? a.cx : b.cx;
          const y1 = isIn ? a.cy : b.cy;
          const dx = x1 - x0;
          const dy = y1 - y0;
          const dist = Math.hypot(dx, dy) || 1;
          // Graceful upward/perpendicular curve lift proportional to span
          const lift = Math.min(82, 18 + dist * 0.16);
          const mx = (x0 + x1) * 0.5;
          const my = Math.min(y0, y1) - lift * (isIn ? 0.85 : 1.05);
          const cx = mx - (dy / dist) * Math.min(26, dist * 0.08) * (isIn ? -1 : 1);
          const cy = Math.max(padT + 4, my);

          const isAlert = e.cyc || otherFile?.st === "sorry" || focusFile?.st === "sorry";
          const col = isAlert ? "#dc2626" : isIn ? (pal.isDark ? "#60a5fa" : "#2563eb") : pal.isDark ? "#fb923c" : "#ea580c";

          ctx.save();
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.quadraticCurveTo(cx, cy, x1, y1);
          ctx.strokeStyle = col;
          if (!isTail) {
            // Soft luminous translucent outer glow
            ctx.globalAlpha = pal.isDark ? 0.22 : 0.14;
            ctx.lineWidth = Math.min(6, 3.2 + Math.log2((e.w || 1) + 1) * 0.7);
            ctx.stroke();
            // Crisp translucent inner arc
            ctx.globalAlpha = pal.isDark ? 0.76 : 0.66;
            ctx.lineWidth = Math.min(2.1, 1.15 + Math.log2((e.w || 1) + 1) * 0.28);
            if (isAlert) ctx.setLineDash([4, 3]);
            ctx.stroke();
            ctx.setLineDash([]);

            // Subtle directional tip near target end
            const ang = Math.atan2(y1 - cy, x1 - cx);
            const tipX = x1 - Math.cos(ang) * 4;
            const tipY = y1 - Math.sin(ang) * 4;
            ctx.beginPath();
            ctx.moveTo(tipX, tipY);
            ctx.lineTo(tipX - Math.cos(ang - 0.45) * 5.2, tipY - Math.sin(ang - 0.45) * 5.2);
            ctx.lineTo(tipX - Math.cos(ang + 0.45) * 5.2, tipY - Math.sin(ang + 0.45) * 5.2);
            ctx.closePath();
            ctx.fillStyle = col;
            ctx.globalAlpha = pal.isDark ? 0.72 : 0.64;
            ctx.fill();
          } else {
            ctx.globalAlpha = pal.isDark ? 0.16 : 0.12;
            ctx.lineWidth = 0.85;
            ctx.stroke();
          }
          ctx.restore();
        }
      };
      drawArcs(inE[focusIdx] || [], true);
      drawArcs(outE[focusIdx] || [], false);
    }

    // Bottom legend
    ctx.fillStyle = pal.textMuted;
    ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText("Brick mineral layers = real symbol kinds inside every file · Orange vertical plumes = highest-watershed backbone conduits", 12, h - 5);

    return {
      hitTest(mx, my) {
        for (let i = hits.length - 1; i >= 0; i--) {
          const b = hits[i];
          if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
            return {
              id: `tec:${b.f.i}`,
              idx: b.f.i,
              anchor: { x: b.x, y: b.y, w: b.w, h: b.h },
              enclosing: { id: `pock:${b.pockId}`, x: b.pockX, y: b.pockY, w: b.pockW, h: b.pockH },
              tip: fileTip(b.f, ds, pal),
            };
          }
        }
        return null;
      },
    };
  };

  // =========================================================================
  // PLATE 4: PCB / VLSI ARCHITECTURAL BACKPLANE & MANHATTAN BUS ROUTING
  // Subsystems as silicon IC die packages (top & bottom rows) packed with real
  // file micro-cells + edge connector pins + central zero-crossing orthogonal
  // Manhattan multi-lane signal bus!
  // =========================================================================
  A.pcb = function renderPcb(ctx, w, h, ds, state, pal) {
    if (!ds || !Array.isArray(ds.files) || ds.files.length === 0) {
      drawEmptyState(ctx, w, h, pal, "No files in dataset.");
      return { hitTest: () => null };
    }
    const isLean = isLeanDataset(ds);
    const typeOnlyBus = !!state.optA;
    // PCB solder-mask aesthetic (crisp blueprint slate in light mode, rich dark PCB board in dark mode!)
    ctx.fillStyle = pal.isDark ? "#0b1a16" : "#f1f5f9";
    ctx.fillRect(0, 0, w, h);

    // Subtle PCB alignment grid dots
    ctx.fillStyle = pal.isDark ? "rgba(45,212,191,0.1)" : "rgba(15,23,42,0.08)";
    for (let x = 20; x < w; x += 24) {
      for (let y = 20; y < h; y += 24) ctx.fillRect(x, y, 1.2, 1.2);
    }

    const gKeys = Object.keys(ds.groups).sort((a, b) => (ds.groups[b].tier ?? 2) - (ds.groups[a].tier ?? 2));
    const activeG = gKeys.filter((gk) => ds.files.some((f) => f.g === gk));

    // Split chips into TOP ROW (higher-tier / consumers / main theorems) & BOTTOM ROW (core / bedrock foundations)
    const half = Math.ceil(activeG.length / 2);
    const topG = activeG.slice(0, half);
    const botG = activeG.slice(half);

    const padX = 18;
    const chipH = Math.min(138, h * 0.27);
    const topY = 28;
    const botY = h - chipH - 22;
    const busY0 = topY + chipH + 18;
    const busY1 = botY - 18;

    // Draw Central Backplane Bus Channel backdrop
    ctx.fillStyle = pal.isDark ? "rgba(15, 36, 31, 0.85)" : "rgba(226, 232, 240, 0.65)";
    ctx.fillRect(padX, busY0 - 6, w - padX * 2, busY1 - busY0 + 12);
    ctx.strokeStyle = pal.isDark ? "#1f4e45" : "#94a3b8";
    ctx.lineWidth = 1;
    ctx.strokeRect(padX, busY0 - 6, w - padX * 2, busY1 - busY0 + 12);

    const chips = new Map();
    const hits = [];

    const layoutRow = (list, y, isTop) => {
      const gap = 10;
      const availW = w - padX * 2 - gap * Math.max(0, list.length - 1);
      const weights = list.map((gk) => Math.max(1.5, Math.sqrt(ds.files.filter((f) => f.g === gk).length)));
      const wSum = weights.reduce((a, b) => a + b, 0) || 1;
      let x = padX;
      list.forEach((gk, idx) => {
        const cw = (weights[idx] / wSum) * availW;
        const gm = ds.groups[gk];
        const flist = ds.files.filter((f) => f.g === gk).sort((a, b) => b.in + b.out - (a.in + a.out));

        // IC Package body (crisp architectural square package!)
        rrect(ctx, x, y, cw, chipH, 0);
        ctx.fillStyle = pal.isDark ? "#13212c" : "#ffffff";
        ctx.fill();
        ctx.strokeStyle = gm.color;
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // Silkscreen header band
        ctx.fillStyle = hexA(gm.color, pal.isDark ? 0.25 : 0.14);
        ctx.fillRect(x + 1, y + 1, cw - 2, 20);
        ctx.fillStyle = pal.isDark ? "#f8fafc" : "#0f172a";
        ctx.font = `${pal.weightMonoBold || 580} 10px ${pal.fontMono}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        const part = `U${isTop ? idx + 1 : idx + 1 + topG.length}·${shortGroupLabel(gm.label).toUpperCase()}`;
        ctx.fillText(fitText(ctx, part, cw - 10), x + 6, y + 11);

        // Silicon micro-die cell array inside the IC package (EVERY real file!)
        const dieX = x + 6;
        const dieY = y + 25;
        const dieW = cw - 12;
        const dieH = chipH - 36;
        const cols = Math.max(1, Math.ceil(Math.sqrt(flist.length * (dieW / Math.max(10, dieH)))));
        const rows = Math.ceil(flist.length / cols);
        const cellW = Math.max(2, (dieW - (cols - 1) * 1.2) / cols);
        const cellH = Math.max(2, (dieH - (rows - 1) * 1.2) / rows);

        flist.forEach((f, fi) => {
          const c = fi % cols;
          const r = Math.floor(fi / cols);
          const fx = dieX + c * (cellW + 1.2);
          const fy = dieY + r * (cellH + 1.2);
          const active = isFileActive(f, state);
          if (!active) {
            ctx.fillStyle = pal.isDark ? "rgba(255,255,255,0.04)" : "rgba(15,23,42,0.05)";
            ctx.fillRect(fx, fy, cellW, cellH);
            return;
          }
          const isHov = state.hoverIdx === f.i;
          // Copper brightness proportional to symbol density / coupling heat!
          const heat = Math.min(1, 0.3 + Math.log2(f.in + f.out + f.sc * 0.1 + 1) * 0.16);
          const fCol = resolveFileColor(f, ds, state, pal);
          ctx.fillStyle = isHov ? hoverFill(fCol, pal) : hexA(fCol, state?.colorMode && state.colorMode !== "group" ? 0.88 : heat);
          ctx.fillRect(fx, fy, cellW, cellH);
          if (isHov) {
            ctx.strokeStyle = pal.text;
            ctx.lineWidth = 1.6;
            ctx.strokeRect(fx - 0.5, fy - 0.5, cellW + 1, cellH + 1);
          }
          hits.push({ type: "file", f, gk, x: fx, y: fy, w: Math.max(3, cellW), h: Math.max(3, cellH), chipX: x, chipY: y, chipW: cw, chipH });
        });

        // Gold connector pins along the bus-facing edge!
        const pinY = isTop ? y + chipH : y;
        const pinCount = Math.min(10, Math.max(3, Math.floor(cw / 16)));
        for (let p = 0; p < pinCount; p++) {
          const px = x + 10 + ((p + 0.5) / pinCount) * (cw - 20);
          ctx.fillStyle = "#d97706";
          ctx.fillRect(px - 2.5, isTop ? pinY - 2 : pinY - 3, 5, 5);
        }

        chips.set(gk, { gk, x, y, w: cw, h: chipH, isTop, pinY, gm, pinCursor: 0, pinCount });
        x += cw + gap;
      });
    };

    layoutRow(topG, topY, true);
    layoutRow(botG, botY, false);

    // Aggregate inter-chip nets by (fromGroup, toGroup, busType: type/import/cycle)
    const netMap = new Map();
    for (const e of ds.edges) {
      if (typeOnlyBus && e.s !== 0) continue;
      if (!isFileActive(ds.files[e.f], state) || !isFileActive(ds.files[e.t], state)) continue;
      const fg = ds.files[e.f].g;
      const tg = ds.files[e.t].g;
      if (fg === tg) continue;
      const busKind = e.cyc ? "cycle" : e.s === 0 ? "type" : "import";
      const k = `${fg}|${tg}|${busKind}`;
      const prev = netMap.get(k) || { fg, tg, busKind, weight: 0, count: 0 };
      prev.weight += e.w;
      prev.count += 1;
      netMap.set(k, prev);
    }

    const nets = Array.from(netMap.values())
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 28);

    const busColor = {
      type: "#0d9488",
      import: "#2563eb",
      cycle: "#dc2626",
    };

    // Route every net strictly orthogonally across dedicated horizontal Manhattan bus lanes (ZERO diagonal clutter!)
    const laneCount = Math.max(1, nets.length);
    const laneGap = (busY1 - busY0) / Math.max(1, laneCount);
    const busHits = [];

    nets.forEach((net, li) => {
      const ca = chips.get(net.fg);
      const cb = chips.get(net.tg);
      if (!ca || !cb) return;
      const ly = busY0 + (li + 0.5) * laneGap;

      const pinX = (ch) => {
        const slot = ch.pinCursor % ch.pinCount;
        ch.pinCursor++;
        return ch.x + 12 + ((slot + 0.5) / ch.pinCount) * Math.max(8, ch.w - 24);
      };
      const ax = pinX(ca);
      const bx = pinX(cb);
      const key = `net:${li}`;
      const isHov = state.hoverId === key || (state.hoverIdx != null && (ds.files[state.hoverIdx].g === net.fg || ds.files[state.hoverIdx].g === net.tg));
      const dim = (state.hoverId?.startsWith("net:") || state.hoverIdx != null) && !isHov;

      ctx.beginPath();
      ctx.moveTo(ax, ca.pinY);
      ctx.lineTo(ax, ly);
      ctx.lineTo(bx, ly);
      ctx.lineTo(bx, cb.pinY);
      ctx.strokeStyle = busColor[net.busKind];
      ctx.globalAlpha = isHov ? 0.96 : dim ? 0.12 : 0.68;
      ctx.lineWidth = isHov ? 2.6 : Math.min(2.6, 0.9 + Math.log2(net.weight + 1) * 0.28);
      if (net.busKind === "cycle") ctx.setLineDash([5, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      // PCB copper via pads at exact 90° bus turns!
      ctx.fillStyle = busColor[net.busKind];
      ctx.beginPath();
      ctx.arc(ax, ly, isHov ? 3.2 : 2, 0, Math.PI * 2);
      ctx.arc(bx, ly, isHov ? 3.2 : 2, 0, Math.PI * 2);
      ctx.fill();

      busHits.push({ key, net, x0: Math.min(ax, bx), x1: Math.max(ax, bx), y: ly });
    });
    ctx.globalAlpha = 1;

    // Header legend
    ctx.font = `${pal.weightMonoBold || 580} 10px ${pal.fontMono}`;
    ctx.fillStyle = pal.isDark ? "#94a3b8" : "#334155";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(
      `MANHATTAN SIGNAL BUS (${nets.length} HIGH-TRAFFIC INTER-CHIP NETS) · TEAL = TYPE/TRAIT · BLUE = ${isLean ? "PROOF" : "IMPORT"} · RED DASHED = CYCLE`,
      padX,
      8
    );

    return {
      hitTest(mx, my) {
        // Check bus lanes first inside central channel
        if (my >= busY0 - 6 && my <= busY1 + 6) {
          let best = null, bestD = 7;
          for (const bh of busHits) {
            if (mx >= bh.x0 - 4 && mx <= bh.x1 + 4) {
              const d = Math.abs(my - bh.y);
              if (d < bestD) { bestD = d; best = bh; }
            }
          }
          if (best) {
            return {
              id: best.key,
              anchor: { x: best.x0, y: best.y - 4, w: Math.max(24, best.x1 - best.x0), h: 8 },
              enclosing: { id: `bus:${best.key}`, x: padX, y: best.y - 7, w: w - padX * 2, h: 14 },
              tip: {
                title: `${ds.groups[best.net.fg].label} ══▶ ${ds.groups[best.net.tg].label}`,
                path: `Manhattan Signal Bus · Lane type: ${best.net.busKind.toUpperCase()}`,
                html: `<b>${best.net.count}</b> cross-chip file edges · <b>${best.net.weight.toLocaleString()}</b> total references`,
              },
            };
          }
        }
        for (let i = hits.length - 1; i >= 0; i--) {
          const it = hits[i];
          if (mx >= it.x && mx <= it.x + it.w && my >= it.y && my <= it.y + it.h) {
            return {
              id: `pcb:${it.f.i}`,
              idx: it.f.i,
              anchor: { x: it.x, y: it.y, w: it.w, h: it.h },
              enclosing: { id: `chip:${it.gk}`, x: it.chipX, y: it.chipY, w: it.chipW, h: it.chipH },
              tip: fileTip(it.f, ds, pal),
            };
          }
        }
        return null;
      },
    };
  };
})(typeof window !== "undefined" ? window : globalThis);
