// Deep Code & Lean Visualization Atlas — Experimental Temporal & Scientific Plates
// 0. code_river       : Living CodeRiver — Repository Evolution & Composition Streamgraph
// 1. chronicle_strata : Temporal Evolution Chronicle & Synchronized ThemeRiver Streamgraph
// 2. spine_ribs       : Architectural Vertebral Spine & Category Ribs ("Skeleton of the Codebase")
// 3. hive_loom        : Krzywinski 4-Axis Radial Hive Plot & Cross-Boundary Loom
//
// Zero external dependencies. Attaches cleanly to window.AtlasViews and reuses
// window.AtlasViews._util (with safe self-contained fallbacks).

((global) => {
  const A = (global.AtlasViews = global.AtlasViews || {});
  const U = A._util || {};

  // ---------------------------------------------------------------------------
  // Shared Utilities (delegate to window.AtlasViews._util when loaded)
  // ---------------------------------------------------------------------------
  const fitText =
    U.fitText ||
    function fitTextFallback(ctx, text, maxW) {
      if (!text || maxW <= 6) return "";
      if (ctx.measureText(text).width <= maxW) return text;
      const ell = "…";
      const ew = ctx.measureText(ell).width;
      let lo = 1,
        hi = text.length;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (ctx.measureText(text.slice(0, mid)).width + ew <= maxW) lo = mid;
        else hi = mid - 1;
      }
      return text.slice(0, lo) + ell;
    };

  const hexA =
    U.hexA ||
    function hexAFallback(hex, a) {
      const safeA = Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 1;
      const vc = global.VizCanvas;
      if (vc && typeof vc.parseHex === "function" && typeof vc.hexWithAlpha === "function" && vc.parseHex(hex)) {
        return vc.hexWithAlpha(hex, safeA);
      }
      const h = String(hex || "").trim().replace(/^#/, "");
      if (/^[0-9a-fA-F]{3}$/.test(h)) {
        return `rgba(${parseInt(h[0] + h[0], 16)},${parseInt(h[1] + h[1], 16)},${parseInt(h[2] + h[2], 16)},${safeA})`;
      }
      if (/^[0-9a-fA-F]{6}$/.test(h)) {
        const n = parseInt(h, 16);
        return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${safeA})`;
      }
      return `rgba(100,116,139,${safeA})`;
    };

  const safeCssColor =
    U.safeCssColor ||
    function safeCssColorFallback(col, fallback = "currentColor") {
      const vc = global.VizCanvas;
      if (vc && typeof vc.safeCssColor === "function") return vc.safeCssColor(col, fallback);
      const s = typeof col === "string" ? col.trim() : "";
      if (
        /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s) ||
        /^var\(\s*--[a-zA-Z0-9_-]{1,48}\s*\)$/.test(s)
      ) {
        return s;
      }
      return fallback;
    };

  const maxNum =
    U.maxNum ||
    function maxNumFallback(arr, fn, minVal = -Infinity) {
      let best = minVal;
      if (!Array.isArray(arr)) return best;
      for (let i = 0; i < arr.length; i++) {
        const v = fn ? fn(arr[i], i) : arr[i];
        if (typeof v === "number" && Number.isFinite(v) && v > best) best = v;
      }
      return best;
    };

  const isLeanDataset =
    U.isLeanDataset ||
    function isLeanDatasetFallback(ds) {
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
    };

  const hoverFill =
    U.hoverFill ||
    function hoverFillFallback(hex, pal) {
      return hex || "#64748b";
    };

  const rrect =
    U.rrect ||
    function rrectFallback(ctx, x, y, w, h, r) {
      const rr = Math.max(0, Math.min(r, w / 2, h / 2));
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    };

  const fmtK =
    U.fmtK ||
    function fmtKFallback(n) {
      if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
      if (n >= 1000) return (n / 1000).toFixed(1) + "k";
      return String(n);
    };

  const fileTip =
    U.fileTip ||
    function fileTipFallback(f, ds, _pal) {
      const g = (ds.groups[f.g] && ds.groups[f.g].label) || f.g;
      return {
        title: f.n,
        path: `${f.p}  ·  ${g}`,
        html: `<b>${f.loc.toLocaleString()} LOC</b> · <b>${f.sc}</b> symbols · ↓${f.in} in · ↑${f.out} out`,
      };
    };

  const buildAdjacency =
    U.buildAdjacency ||
    function buildAdjacencyFallback(ds) {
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
    };

  // ---------------------------------------------------------------------------
  // Internal Domain Helpers
  // ---------------------------------------------------------------------------
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const CAT_ORDER = ["code", "test", "doc", "data", "other"];
  const CAT_LABELS = { code: "Code", test: "Tests", doc: "Docs", data: "Data", other: "Other" };

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function escHtml(s) {
    return U.escHtml
      ? U.escHtml(s)
      : String(s == null ? "" : s)
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
          .replace(/'/g, "&#39;");
  }

  function isCatActive(f, state) {
    const ac = state && state.activeCats;
    if (!ac) return true;
    if (ac instanceof Set) return ac.has(f.cat);
    if (Array.isArray(ac)) return ac.includes(f.cat);
    if (typeof ac === "object") return f.cat in ac ? !!ac[f.cat] : true;
    return true;
  }

  function getTimeT(state) {
    if (!state || state.timeT == null || Number.isNaN(state.timeT)) return 1.0;
    return clamp01(Number(state.timeT));
  }

  function fmtDateAt(t, ds, compact) {
    const span = ds.timeSpan || { minTs: 0, maxTs: 1 };
    const ts = span.minTs + clamp01(t) * Math.max(1, span.maxTs - span.minTs);
    const d = new Date(ts * 1000);
    if (Number.isNaN(d.getTime())) return `${Math.round(t * 100)}%`;
    const m = MONTHS[d.getUTCMonth()];
    const day = d.getUTCDate();
    const yr = d.getUTCFullYear();
    const totalDays = (span.maxTs - span.minTs) / 86400;
    if (compact) {
      return totalDays > 220 ? `${m} ${yr}` : `${m} ${day}`;
    }
    return `${m} ${day}, ${yr}`;
  }

  function stripExt(name) {
    return name.replace(/\.(rs|lean|py|md|ts|tsx|js|jsx|json|jsonl|toml|yaml|yml)$/i, "");
  }

  function shortGroupLabel(lbl) {
    if (U.shortGroupLabel) return U.shortGroupLabel(lbl);
    const s = String(lbl || "");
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

  function lerpColor(hex1, hex2, t) {
    const parse = (h) => {
      const s = h.replace("#", "");
      const n = parseInt(s.length === 3 ? s.split("").map((c) => c + c).join("") : s, 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };
    const [r1, g1, b1] = parse(hex1);
    const [r2, g2, b2] = parse(hex2);
    const k = clamp01(t);
    const r = Math.round(r1 + (r2 - r1) * k);
    const g = Math.round(g1 + (g2 - g1) * k);
    const b = Math.round(b1 + (b2 - b1) * k);
    return `rgb(${r},${g},${b})`;
  }

  function getFileColor(f, ds, state, pal) {
    if (U.resolveFileColor) return U.resolveFileColor(f, ds, state, pal);
    const mode = state && state.colorMode;
    if (mode === "category" || mode === "cat") {
      const cats = pal && pal.isDark && ds.catColorsDark ? ds.catColorsDark : ds.catColors;
      return (cats && cats[f.cat]) || pal.accent;
    }
    if (isLeanDataset(ds) && f.st === "sorry") return pal.statusError || "#dc2828";
    return (ds.groups[f.g] && ds.groups[f.g].color) || pal.accent;
  }

  function enrichTip(f, ds, extraHtml, pal) {
    const base = fileTip(f, ds, pal);
    return {
      title: base.title,
      path: base.path,
      html: extraHtml ? `${base.html}<br/>${extraHtml}` : base.html,
    };
  }

  function createLabelPlacer() {
    const boxes = [];
    return {
      tryPlace(x, y, w, h, pad) {
        const p = pad || 3;
        for (let i = 0; i < boxes.length; i++) {
          const b = boxes[i];
          if (x - p < b.x + b.w && x + w + p > b.x && y - p < b.y + b.h && y + h + p > b.y) {
            return false;
          }
        }
        boxes.push({ x, y, w, h });
        return true;
      },
    };
  }

  function isFileActive(f, state) {
    if (!isCatActive(f, state)) return false;
    const t = getTimeT(state);
    if (t < 0.999 && (f.bt ?? 0) > t + 1e-6) return false;
    return true;
  }

  function drawEmptyNotice(ctx, w, h, pal, msg) {
    ctx.fillStyle = pal.textMuted;
    ctx.font = `${pal.weightMedium || 550} 12px ${pal.fontSans}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(msg, w / 2, h / 2);
  }

  // ===========================================================================
  // PLATE D1: TEMPORAL EVOLUTION CHRONICLE & GROWTH STREAMGRAPH
  // Top 64%: Live Evolving Spatial Field (subsystem enclaves with chronological
  //          growth rings, emerald birth ripples, amber edit pulses, fading-in
  //          dependency synapses & Lean formalization progress meter)
  // Bottom 36%: Synchronized Category / Subsystem ThemeRiver Streamgraph with
  //          commit-activity rug & interactive click/drag vertical playhead!
  // ===========================================================================
  A.chronicle_strata = function renderChronicleStrata(ctx, w, h, ds, state, pal) {
    const t = getTimeT(state);
    const isLean = isLeanDataset(ds);
    const { inE, outE } = buildAdjacency(ds);
    const bySubsystem = !!(state && state.optA);
    const metricLoc = !!(state && state.optB);

    const activeMask = new Uint8Array(ds.files.length);
    const activeFiles = [];
    for (let i = 0; i < ds.files.length; i++) {
      if (isCatActive(ds.files[i], state)) {
        activeMask[i] = 1;
        activeFiles.push(ds.files[i]);
      }
    }

    // Panel geometry: Top 64% spatial field, Bottom 36% ThemeRiver streamgraph
    const padX = 14;
    const headerH = 26;
    const splitY = Math.round(h * 0.64);
    const fieldTop = headerH + 2;
    const fieldH = Math.max(80, splitY - fieldTop - 6);
    const sgPanelTop = splitY + 4;
    const sgPanelH = Math.max(72, h - sgPanelTop - 8);

    // Subtle canvas background separation
    ctx.fillStyle = pal.bandB;
    ctx.fillRect(0, 0, w, splitY);

    if (activeFiles.length === 0) {
      drawEmptyNotice(ctx, w, h, pal, "No files match the active category filter — enable a category to inspect the temporal chronicle.");
      return { hitTest: () => null, onClick: () => false };
    }

    // -------------------------------------------------------------------------
    // 1. Deterministic Subsystem Enclave Layout in Top 64% (fixed across all t!)
    // -------------------------------------------------------------------------
    const gKeysAll = Object.keys(ds.groups).sort(
      (a, b) => (ds.groups[a].tier ?? 2) - (ds.groups[b].tier ?? 2) || a.localeCompare(b)
    );
    const byG = new Map();
    for (const gk of gKeysAll) byG.set(gk, []);
    for (const f of activeFiles) {
      const arr = byG.get(f.g);
      if (arr) arr.push(f);
    }
    const activeG = gKeysAll.filter((gk) => byG.get(gk).length > 0);

    // Partition active subsystems into 2 balanced rows ordered by architectural tier
    const nG = activeG.length;
    const rowSplit = nG <= 5 ? nG : Math.ceil(nG / 2);
    const rows = nG <= 5 ? [activeG] : [activeG.slice(0, rowSplit), activeG.slice(rowSplit)];

    // Compute row heights proportional to max file weight in each row
    const rowWeights = rows.map((r) =>
      r.reduce((s, gk) => s + Math.pow(byG.get(gk).length, 0.52), 0)
    );
    const rowGap = 7;
    const totalRowW = rowWeights.reduce((a, b) => a + b, 0) || 1;
    const rowHeights =
      rows.length === 1
        ? [fieldH]
        : rows.map((rw, ri) => {
            const frac = 0.36 + 0.28 * (rowWeights[ri] / totalRowW);
            return frac;
          });
    const rhSum = rowHeights.reduce((a, b) => a + b, 0) || 1;

    const enclaves = [];
    const filePos = new Array(ds.files.length);
    const golden = Math.PI * (3 - Math.sqrt(5));

    let curY = fieldTop;
    for (let ri = 0; ri < rows.length; ri++) {
      const rList = rows[ri];
      const rh =
        rows.length === 1
          ? fieldH
          : Math.floor(((rowHeights[ri] / rhSum) * (fieldH - rowGap)));
      const colGap = 7;
      const availW = w - padX * 2 - colGap * Math.max(0, rList.length - 1);
      const colWts = rList.map((gk) => Math.max(1.8, Math.pow(byG.get(gk).length, 0.54)));
      const cwSum = colWts.reduce((a, b) => a + b, 0) || 1;

      let curX = padX;
      for (let ci = 0; ci < rList.length; ci++) {
        const gk = rList[ci];
        const gm = ds.groups[gk];
        const cw = (colWts[ci] / cwSum) * availW;
        const flist = byG.get(gk).slice().sort((a, b) => a.bt - b.bt || (b.in + b.out) - (a.in + a.out));

        const innerX = curX + 8;
        const innerY = curY + 21;
        const innerW = Math.max(16, cw - 16);
        const innerH = Math.max(16, rh - 27);
        const ecx = innerX + innerW / 2;
        const ecy = innerY + innerH / 2;
        const rx = innerW * 0.46;
        const ry = innerH * 0.46;

        let bornCount = 0;
        for (let fi = 0; fi < flist.length; fi++) {
          const f = flist[fi];
          const frac = flist.length === 1 ? 0 : Math.sqrt((fi + 0.35) / flist.length);
          const ang = fi * golden + (gm.tier || 0) * 0.7;
          const x = ecx + Math.cos(ang) * frac * rx;
          const y = ecy + Math.sin(ang) * frac * ry;
          const baseR =
            flist.length > 260
              ? 1.9 + Math.min(2.8, Math.log10(f.loc + 10) * 0.55)
              : flist.length > 90
                ? 2.2 + Math.min(3.4, Math.log10(f.loc + 10) * 0.7)
                : 2.6 + Math.min(4.0, Math.log10(f.loc + 10) * 0.85 + Math.log2(f.in + f.out + 1) * 0.28);
          const exists = f.bt <= t + 1e-6;
          if (exists) bornCount++;
          filePos[f.i] = { x, y, r: baseR, f, exists, gk };
        }

        enclaves.push({ gk, gm, x: curX, y: curY, w: cw, h: rh, total: flist.length, born: bornCount });
        curX += cw + colGap;
      }
      curY += rh + rowGap;
    }

    // Draw subsystem enclaves
    for (const enc of enclaves) {
      const hasAny = enc.born > 0;
      const fillFrac = enc.born / Math.max(1, enc.total);
      rrect(ctx, enc.x, enc.y, enc.w, enc.h, 0);
      ctx.fillStyle = hasAny
        ? hexA(enc.gm.color, pal.isDark ? 0.065 + fillFrac * 0.05 : 0.038 + fillFrac * 0.035)
        : pal.bandA;
      ctx.fill();
      ctx.strokeStyle = hasAny
        ? hexA(enc.gm.color, pal.isDark ? 0.42 : 0.34)
        : pal.borderSubtle;
      ctx.lineWidth = hasAny ? 1.1 : 0.8;
      ctx.stroke();

      // Subtle header strip inside enclave
      ctx.fillStyle = hasAny ? enc.gm.color : pal.border;
      ctx.fillRect(enc.x + 6, enc.y + 5, 3, 10);

      ctx.font = `${pal.weightBold || 700} 9.5px ${pal.fontSans}`;
      ctx.fillStyle = hasAny ? pal.text : pal.textMuted;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      const countText = `${enc.born}/${enc.total}`;
      ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
      const cwBadge = ctx.measureText(countText).width + 6;
      ctx.font = `${pal.weightBold || 700} 9.5px ${pal.fontSans}`;
      const lbl = fitText(ctx, shortGroupLabel(enc.gm.label), Math.max(12, enc.w - cwBadge - 18));
      ctx.fillText(lbl, enc.x + 12, enc.y + 5);

      if (enc.w >= 54) {
        ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
        ctx.fillStyle = hasAny ? pal.textMeta : pal.textMuted;
        ctx.textAlign = "right";
        ctx.fillText(countText, enc.x + enc.w - 6, enc.y + 5.5);
      }
    }

    // -------------------------------------------------------------------------
    // 2. Dependency Filaments Fading In As BOTH Endpoints Come Into Existence
    // -------------------------------------------------------------------------
    const activeEdges = [];
    const freshEdges = [];
    for (let i = 0; i < ds.edges.length; i++) {
      const e = ds.edges[i];
      if (!activeMask[e.f] || !activeMask[e.t]) continue;
      const a = filePos[e.f];
      const b = filePos[e.t];
      if (!a || !b || !a.exists || !b.exists) continue;
      const bornBoth = Math.max(a.f.bt, b.f.bt);
      const age = t - bornBoth;
      if (age < 0.085) freshEdges.push({ e, a, b, age });
      else activeEdges.push({ e, a, b, age });
    }

    const totalActiveEdges = activeEdges.length + freshEdges.length;
    const focusIdx =
      state && state.hoverIdx != null && filePos[state.hoverIdx] && filePos[state.hoverIdx].exists
        ? state.hoverIdx
        : state && state.selFile != null && filePos[state.selFile] && filePos[state.selFile].exists
          ? state.selFile
          : null;

    // Draw up to 260 strongest established ambient filaments
    activeEdges.sort((p, q) => {
      const crossP = p.a.gk !== p.b.gk ? 1 : 0;
      const crossQ = q.a.gk !== q.b.gk ? 1 : 0;
      if (crossP !== crossQ) return crossQ - crossP;
      return q.e.w - p.e.w;
    });
    const ambientLimit = Math.min(260, activeEdges.length);
    for (let i = 0; i < ambientLimit; i++) {
      const { e, a, b } = activeEdges[i];
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2 - Math.min(26, Math.hypot(b.x - a.x, b.y - a.y) * 0.1);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(mx, my, b.x, b.y);
      const isRisk = e.cyc || (isLean && (a.f.st === "sorry" || b.f.st === "sorry"));
      ctx.strokeStyle = isRisk ? "#dc2626" : ds.groups[a.f.g].color;
      ctx.globalAlpha = focusIdx != null ? 0.03 : isRisk ? 0.15 : 0.095;
      ctx.lineWidth = Math.min(1.6, 0.55 + Math.log2(e.w + 1) * 0.18);
      ctx.stroke();
    }

    // Draw freshly forged filaments (within 0.085 of birth) with glowing fade-in!
    const freshLimit = Math.min(180, freshEdges.length);
    for (let i = 0; i < freshLimit; i++) {
      const { e, a, b, age } = freshEdges[i];
      const ramp = Math.min(1, age / 0.025) * (1 - clamp01((age - 0.025) / 0.06) * 0.55);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2 - Math.min(28, Math.hypot(b.x - a.x, b.y - a.y) * 0.12);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(mx, my, b.x, b.y);
      ctx.strokeStyle = e.cyc ? "#dc2626" : "#0ea5e9";
      ctx.globalAlpha = focusIdx != null ? 0.08 : 0.18 + ramp * 0.36;
      ctx.lineWidth = 1.05;
      ctx.stroke();
    }

    // Highlight incident filaments for hovered/selected existing file
    const focusNbrs = new Set();
    if (focusIdx != null && filePos[focusIdx] && filePos[focusIdx].exists) {
      focusNbrs.add(focusIdx);
      const a = filePos[focusIdx];
      const drawFocusList = (list, isIn) => {
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          const oi = isIn ? e.f : e.t;
          const b = filePos[oi];
          if (!b || !b.exists) continue;
          focusNbrs.add(oi);
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2 + (isIn ? -20 : 20);
          ctx.beginPath();
          ctx.moveTo(isIn ? b.x : a.x, isIn ? b.y : a.y);
          ctx.quadraticCurveTo(mx, my, isIn ? a.x : b.x, isIn ? a.y : b.y);
          ctx.strokeStyle = e.cyc ? "#dc2626" : isIn ? "#2563eb" : "#ea580c";
          ctx.globalAlpha = 0.88;
          ctx.lineWidth = Math.min(2.6, 1.1 + Math.log2(e.w + 1) * 0.3);
          ctx.stroke();
        }
      };
      drawFocusList(inE[focusIdx] || [], true);
      drawFocusList(outE[focusIdx] || [], false);
    }
    ctx.globalAlpha = 1;

    // -------------------------------------------------------------------------
    // 3. Render Existing Nodes + Glowing Birth & Modification Pulse Rings
    // -------------------------------------------------------------------------
    const hitNodes = [];
    let bornFiles = 0,
      bornLoc = 0,
      recentBirths = 0,
      recentEdits = 0;
    let leanProved = 0,
      leanExternal = 0,
      leanSorry = 0,
      leanBlocked = 0;

    // First draw pulse rings underneath nodes so node cores stay razor-sharp
    for (let i = 0; i < activeFiles.length; i++) {
      const f = activeFiles[i];
      const p = filePos[f.i];
      if (!p || !p.exists) continue;

      bornFiles++;
      bornLoc += f.loc;
      if (isLean && f.cat === "code") {
        if (f.st === "sorry") leanSorry++;
        else if (f.st === "blocked") leanBlocked++;
        else if (f.st === "external") leanExternal++;
        else leanProved++;
      }

      const dBirth = t - f.bt;
      const dMod = Math.abs(t - f.mt);
      const isBirthPulse = dBirth >= -1e-6 && dBirth < 0.08;
      const isModPulse = dMod < 0.08 && f.mt > f.bt + 0.012;

      if (isBirthPulse) {
        recentBirths++;
        const prog = clamp01(dBirth / 0.08);
        const haloR = p.r + 3 + prog * 11;
        const alpha = (1 - prog) * (pal.isDark ? 0.85 : 0.78);
        ctx.beginPath();
        ctx.arc(p.x, p.y, haloR, 0, Math.PI * 2);
        ctx.strokeStyle = hexA("#10b981", alpha);
        ctx.lineWidth = 1.6 * (1 - prog * 0.4);
        ctx.stroke();

        // Inner soft radial bloom
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r + 2 + prog * 4, 0, Math.PI * 2);
        ctx.fillStyle = hexA("#10b981", alpha * 0.24);
        ctx.fill();
      } else if (isModPulse) {
        recentEdits++;
        const prox = 1 - clamp01(dMod / 0.08);
        const churnBoost = Math.min(6, Math.log2((f.cm || 1) + 1) * 1.1);
        const haloR = p.r + 2.5 + (1 - prox) * (4 + churnBoost);
        ctx.beginPath();
        ctx.arc(p.x, p.y, haloR, 0, Math.PI * 2);
        ctx.strokeStyle = hexA("#f59e0b", prox * (pal.isDark ? 0.78 : 0.7));
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }

      // Lean open sorry persistent crimson beacon once born
      if (isLean && f.st === "sorry") {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r + 4.5, 0, Math.PI * 2);
        ctx.strokeStyle = hexA("#dc2626", 0.85);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Draw node dots
    for (let i = 0; i < activeFiles.length; i++) {
      const f = activeFiles[i];
      const p = filePos[f.i];
      if (!p || !p.exists) continue;
      hitNodes.push(p);

      const isFocus = f.i === focusIdx;
      const isNbr = focusNbrs.has(f.i);
      const col = getFileColor(f, ds, state, pal);
      const dimmed = focusIdx != null && !isNbr;
      ctx.globalAlpha = dimmed ? 0.2 : 0.93;

      if (isFocus) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r + 6.2, 0, Math.PI * 2);
        ctx.fillStyle = hexA(col, 0.25);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, isFocus ? p.r + 3.0 : p.r, 0, Math.PI * 2);
      ctx.fillStyle = isFocus ? hoverFill(col, pal) : col;
      ctx.fill();

      if (isFocus || isNbr || (isLean && f.st === "sorry") || p.r >= 4.6) {
        ctx.strokeStyle = isFocus ? pal.text : pal.surface;
        ctx.lineWidth = isFocus ? 2.2 : 0.8;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // Label top recent births / hovered node without collisions
    const placer = createLabelPlacer();
    const callouts = [];
    if (focusIdx != null && filePos[focusIdx] && filePos[focusIdx].exists) {
      callouts.push({ p: filePos[focusIdx], accent: getFileColor(filePos[focusIdx].f, ds, state, pal), priority: 3 });
    }
    if (isLean) {
      for (const p of hitNodes) {
        if (p.f.st === "sorry") callouts.push({ p, accent: "#dc2626", priority: 2 });
      }
    }
    const pulseCands = hitNodes
      .filter((p) => t - p.f.bt < 0.06 || p.f.in + p.f.out >= 22)
      .sort(
        (a, b) =>
          (t - b.f.bt < 0.06 ? 1 : 0) - (t - a.f.bt < 0.06 ? 1 : 0) ||
          b.f.in + b.f.out - (a.f.in + a.f.out)
      )
      .slice(0, 10);
    for (const p of pulseCands) {
      callouts.push({ p, accent: t - p.f.bt < 0.06 ? "#10b981" : pal.borderStrong, priority: 1 });
    }

    let placedCount = 0;
    for (const c of callouts) {
      if (placedCount >= 7) break;
      const p = c.p;
      const lbl = stripExt(p.f.n);
      ctx.font = `${pal.weightBold || 700} 9px ${pal.fontSans}`;
      const tw = Math.min(118, ctx.measureText(lbl).width + 8);
      const th = 14;
      const lx = Math.max(padX + 2, Math.min(w - padX - tw - 2, p.x - tw / 2));
      const ly = p.y - p.r - th - 3 > fieldTop + 18 ? p.y - p.r - th - 3 : p.y + p.r + 3;
      if (ly + th > splitY - 4) continue;
      if (!placer.tryPlace(lx, ly, tw, th, 3)) continue;
      placedCount++;
      rrect(ctx, lx, ly, tw, th, 0);
      ctx.fillStyle = pal.surface;
      ctx.globalAlpha = 0.92;
      ctx.fill();
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = pal.text;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(fitText(ctx, lbl, tw - 6), lx + tw / 2, ly + th / 2);
    }

    // Right-aligned live HUD: Lean formalization progress bar OR Birth/Edit pulse counters
    let rightHudLeft = w - padX;
    if (isLean) {
      const leanTotal = Math.max(1, leanProved + leanExternal + leanSorry + leanBlocked);
      const barW = Math.min(180, w * 0.16);
      const barX = w - padX - barW;
      const barY = 8;
      const barH = 10;
      const segs = [
        { n: leanExternal, col: "#0d9488" },
        { n: leanProved, col: "#16a34a" },
        { n: leanBlocked, col: "#f59e0b" },
        { n: leanSorry, col: "#dc2626" },
      ];
      let sx = barX;
      rrect(ctx, barX, barY, barW, barH, 0);
      ctx.fillStyle = pal.bandA;
      ctx.fill();
      for (const s of segs) {
        if (!s.n) continue;
        const sw = (s.n / leanTotal) * barW;
        ctx.fillStyle = s.col;
        ctx.fillRect(sx, barY, Math.max(1.5, sw), barH);
        sx += sw;
      }
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(barX, barY, barW, barH);

      ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      const hudTxt = `PROVED ${leanProved + leanExternal}  ·  SORRY ${leanSorry}  ·  BLOCKED ${leanBlocked}`;
      ctx.fillStyle = leanSorry > 0 ? "#dc2626" : "#16a34a";
      ctx.fillText(hudTxt, barX - 10, 13);
      rightHudLeft = barX - 10 - ctx.measureText(hudTxt).width - 12;
    } else {
      ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      const editTxt = `~${recentEdits} edited near t`;
      const bornTxt = `+${recentBirths} born`;
      let rx = w - padX;
      ctx.fillStyle = pal.textMeta;
      ctx.fillText(editTxt, rx, 13);
      rx -= ctx.measureText(editTxt).width + 7;
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.arc(rx, 13, 3.2, 0, Math.PI * 2);
      ctx.fill();
      rx -= 14;
      ctx.fillStyle = pal.textMeta;
      ctx.fillText(bornTxt, rx, 13);
      rx -= ctx.measureText(bornTxt).width + 7;
      ctx.fillStyle = "#10b981";
      ctx.beginPath();
      ctx.arc(rx, 13, 3.2, 0, Math.PI * 2);
      ctx.fill();
      rightHudLeft = rx - 14;
    }

    // Left-aligned header fitted cleanly against right HUD
    ctx.font = `${pal.weightMonoBold || 580} 10px ${pal.fontMono}`;
    ctx.fillStyle = pal.text;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const dateNow = fmtDateAt(t, ds, false);
    const titleStr = `CHRONICLE · ${dateNow} (t=${Math.round(t * 100)}%)  ·  ${bornFiles.toLocaleString()}/${activeFiles.length.toLocaleString()} files  ·  ${fmtK(bornLoc)} LOC  ·  ${totalActiveEdges.toLocaleString()} links`;
    ctx.fillText(fitText(ctx, titleStr, Math.max(120, rightHudLeft - padX)), padX, 13);

    // -------------------------------------------------------------------------
    // 5. Bottom 36%: Synchronized Category / Subsystem ThemeRiver Streamgraph
    // -------------------------------------------------------------------------
    rrect(ctx, padX, sgPanelTop, w - padX * 2, sgPanelH, 0);
    ctx.fillStyle = pal.surface;
    ctx.fill();
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Streamgraph inner coordinates
    const sgLeft = padX + 12;
    const sgRight = w - padX - 12;
    const sgX = sgLeft;
    const sgW = Math.max(80, sgRight - sgLeft);
    const sgTop = sgPanelTop + 22;
    const sgBot = sgPanelTop + sgPanelH - 22;
    const sgH = Math.max(30, sgBot - sgTop);
    const sgMidY = sgTop + sgH / 2;

    // Build series list (either Category or Subsystem when optA is toggled)
    let series = [];
    if (!bySubsystem) {
      for (const cat of CAT_ORDER) {
        const list = activeFiles.filter((f) => f.cat === cat);
        if (list.length > 0) {
          series.push({
            key: cat,
            label: CAT_LABELS[cat] || cat,
            color: (ds.catColors && ds.catColors[cat]) || "#64748b",
            files: list,
          });
        }
      }
    } else {
      // Group by subsystem, keep up to top 8 distinct + fold tail into "Other Subsystems" if > 9
      const subEntries = activeG
        .map((gk) => ({
          key: gk,
          label: shortGroupLabel(ds.groups[gk].label),
          color: ds.groups[gk].color,
          files: byG.get(gk),
          mass: byG.get(gk).reduce((s, f) => s + (metricLoc ? f.loc : 1), 0),
        }))
        .sort((a, b) => b.mass - a.mass);
      if (subEntries.length <= 9) {
        series = subEntries;
      } else {
        series = subEntries.slice(0, 8);
        const restFiles = subEntries.slice(8).flatMap((x) => x.files);
        series.push({ key: "_rest", label: "Other Subsystems", color: "#64748b", files: restFiles });
      }
      // Order symmetrically for a classic ThemeRiver silhouette (heaviest toward middle)
      const ordered = [];
      for (let i = 0; i < series.length; i++) {
        if (i % 2 === 0) ordered.push(series[i]);
        else ordered.unshift(series[i]);
      }
      series = ordered;
    }

    // Sample cumulative curves across N=64 bins + modification churn rug
    const N = 64;
    const vals = series.map(() => new Float64Array(N + 1));
    const totals = new Float64Array(N + 1);
    const modBins = new Float64Array(N + 1);

    for (let si = 0; si < series.length; si++) {
      const arr = series[si].files;
      // Sort by bt to sweep linearly in O(|files| + N)
      const sorted = arr.slice().sort((a, b) => a.bt - b.bt);
      let ptr = 0;
      let acc = 0;
      for (let k = 0; k <= N; k++) {
        const tk = k / N;
        while (ptr < sorted.length && sorted[ptr].bt <= tk + 1e-6) {
          acc += metricLoc ? sorted[ptr].loc : 1;
          ptr++;
        }
        vals[si][k] = acc;
        totals[k] += acc;
      }
    }
    for (let i = 0; i < activeFiles.length; i++) {
      const f = activeFiles[i];
      const bi = Math.min(N, Math.max(0, Math.round(f.mt * N)));
      modBins[bi] += Math.log2((f.cm || 1) + 1);
    }
    let maxMod = 1;
    for (let k = 0; k <= N; k++) if (modBins[k] > maxMod) maxMod = modBins[k];
    const maxTot = Math.max(1, totals[N]);
    const streamMaxH = sgH * 0.88;

    // Precompute stacked y0[si][k], y1[si][k] centered around sgMidY (symmetric ThemeRiver silhouette)
    const y0 = series.map(() => new Float64Array(N + 1));
    const y1 = series.map(() => new Float64Array(N + 1));
    for (let k = 0; k <= N; k++) {
      const totH = (totals[k] / maxTot) * streamMaxH;
      let cy = sgMidY - totH / 2;
      for (let si = 0; si < series.length; si++) {
        const sh = (vals[si][k] / maxTot) * streamMaxH;
        y0[si][k] = cy;
        cy += sh;
        y1[si][k] = cy;
      }
    }

    // Subtle vertical quarter-time gridlines + bottom date labels
    ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
    ctx.textBaseline = "top";
    for (let q = 0; q <= 4; q++) {
      const qt = q / 4;
      const gx = sgX + qt * sgW;
      ctx.beginPath();
      ctx.moveTo(gx, sgTop);
      ctx.lineTo(gx, sgBot);
      ctx.strokeStyle = pal.borderSubtle;
      ctx.lineWidth = 0.8;
      ctx.stroke();

      ctx.fillStyle = pal.textMuted;
      ctx.textAlign = q === 0 ? "left" : q === 4 ? "right" : "center";
      ctx.fillText(fmtDateAt(qt, ds, true), gx, sgBot + 5);
    }

    // Helper to build smooth ribbon path for series si
    const traceRibbon = (si) => {
      ctx.beginPath();
      ctx.moveTo(sgX, y0[si][0]);
      for (let k = 0; k < N; k++) {
        const x1 = sgX + (k / N) * sgW;
        const x2 = sgX + ((k + 1) / N) * sgW;
        const mx = (x1 + x2) / 2;
        ctx.quadraticCurveTo(x1, y0[si][k], mx, (y0[si][k] + y0[si][k + 1]) / 2);
      }
      ctx.lineTo(sgX + sgW, y0[si][N]);
      ctx.lineTo(sgX + sgW, y1[si][N]);
      for (let k = N; k > 0; k--) {
        const x1 = sgX + (k / N) * sgW;
        const x2 = sgX + ((k - 1) / N) * sgW;
        const mx = (x1 + x2) / 2;
        ctx.quadraticCurveTo(x1, y1[si][k], mx, (y1[si][k] + y1[si][k - 1]) / 2);
      }
      ctx.lineTo(sgX, y1[si][0]);
      ctx.closePath();
    };

    const playheadX = sgX + t * sgW;

    // Draw Past (0..playheadX) richly + Future (playheadX..1) softly ghosted
    ctx.save();
    ctx.beginPath();
    ctx.rect(sgX - 1, sgTop - 2, Math.max(0, playheadX - sgX + 1), sgH + 4);
    ctx.clip();
    for (let si = 0; si < series.length; si++) {
      traceRibbon(si);
      ctx.fillStyle = hexA(series[si].color, pal.isDark ? 0.78 : 0.74);
      ctx.fill();
      ctx.strokeStyle = hexA(pal.surface, 0.5);
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
    ctx.restore();

    if (playheadX < sgX + sgW - 1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(playheadX, sgTop - 2, sgX + sgW - playheadX + 2, sgH + 4);
      ctx.clip();
      for (let si = 0; si < series.length; si++) {
        traceRibbon(si);
        ctx.fillStyle = hexA(series[si].color, pal.isDark ? 0.2 : 0.16);
        ctx.fill();
        ctx.strokeStyle = hexA(series[si].color, 0.35);
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Modification activity rug ticks along bottom edge of streamgraph
    for (let k = 0; k <= N; k++) {
      const mFrac = modBins[k] / maxMod;
      if (mFrac < 0.05) continue;
      const rx = sgX + (k / N) * sgW;
      const rh = Math.max(2, mFrac * 9);
      ctx.fillStyle = rx <= playheadX ? hexA("#f59e0b", 0.7) : hexA("#f59e0b", 0.25);
      ctx.fillRect(rx - 1.5, sgBot - rh, 3, rh);
    }

    // Place crisp inline ribbon labels inside each series' widest visible band (zero overlap!)
    const sgPlacer = createLabelPlacer();
    for (let si = 0; si < series.length; si++) {
      // Find bin with max height (preferring right half where stream is mature)
      let bestK = Math.floor(N * 0.75);
      let bestH = 0;
      for (let k = Math.floor(N * 0.25); k <= Math.floor(N * 0.94); k++) {
        const bh = y1[si][k] - y0[si][k];
        if (bh > bestH) {
          bestH = bh;
          bestK = k;
        }
      }
      if (bestH < 13) continue;
      const lx = sgX + (bestK / N) * sgW;
      const ly = (y0[si][bestK] + y1[si][bestK]) / 2;
      const endVal = vals[si][Math.round(t * N)];
      const txt = `${series[si].label} (${metricLoc ? fmtK(endVal) : endVal})`;
      ctx.font = `${pal.weightBold || 700} 9.5px ${pal.fontSans}`;
      const tw = ctx.measureText(txt).width + 6;
      const clampedX = Math.max(sgX + tw / 2 + 4, Math.min(sgX + sgW - tw / 2 - 4, lx));
      if (!sgPlacer.tryPlace(clampedX - tw / 2, ly - 6, tw, 12, 2)) continue;
      // High-contrast halo text so it's legible on both saturated fills and ghosted future
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = pal.isDark ? "rgba(15,23,42,0.85)" : "rgba(255,255,255,0.88)";
      ctx.strokeText(txt, clampedX, ly);
      ctx.fillStyle = pal.isDark ? "#f8fafc" : "#0f172a";
      ctx.fillText(txt, clampedX, ly);
    }

    // Streamgraph header & compact series legend strip
    ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
    ctx.fillStyle = pal.textMeta;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(
      `THEMERIVER · ${bySubsystem ? "SUBSYSTEMS" : "CATEGORIES"} (${metricLoc ? "CUMULATIVE LOC" : "FILE COUNT"}) · CLICK OR DRAG TO SCRUB`,
      sgX,
      sgPanelTop + 11
    );

    // Right-aligned compact swatches for all series (especially narrow ones that didn't fit inline labels)
    let swX = sgX + sgW;
    ctx.font = `${pal.weightMedium || 550} 8.5px ${pal.fontSans}`;
    ctx.textAlign = "right";
    for (let si = series.length - 1; si >= 0; si--) {
      const s = series[si];
      const lbl = fitText(ctx, s.label, 84);
      const tw = ctx.measureText(lbl).width;
      if (swX - tw - 18 < sgX + 380) break;
      ctx.fillStyle = pal.textMeta;
      ctx.fillText(lbl, swX, sgPanelTop + 11);
      ctx.fillStyle = s.color;
      ctx.fillRect(swX - tw - 10, sgPanelTop + 7.5, 7, 7);
      swX -= tw + 18;
    }

    // Interactive Vertical Playhead Line & Scrub Handle at state.timeT
    ctx.beginPath();
    ctx.moveTo(playheadX, sgTop - 4);
    ctx.lineTo(playheadX, sgBot + 2);
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Top scrub knob pill
    const pillTxt = `◀ ${fmtDateAt(t, ds, true)} ▶`;
    ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
    const pillW = ctx.measureText(pillTxt).width + 12;
    const pillX = Math.max(sgX, Math.min(sgX + sgW - pillW, playheadX - pillW / 2));
    const pillY = sgTop - 11;
    rrect(ctx, pillX, pillY, pillW, 15, 7);
    ctx.fillStyle = pal.accent;
    ctx.fill();
    ctx.fillStyle = pal.isDark ? "#0f172a" : "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(pillTxt, pillX + pillW / 2, pillY + 7.5);

    // Bottom playhead diamond marker
    ctx.beginPath();
    ctx.moveTo(playheadX, sgBot - 3);
    ctx.lineTo(playheadX + 4.5, sgBot + 2);
    ctx.lineTo(playheadX, sgBot + 7);
    ctx.lineTo(playheadX - 4.5, sgBot + 2);
    ctx.closePath();
    ctx.fillStyle = pal.accent;
    ctx.fill();

    // Streamgraph scrub bounds (atlas_app.js handles zoom-aware drag via scrubRect + onDrag)
    const scrubRect = { x: sgX, y: sgTop - 10, w: sgW, h: sgH + 22 };

    const buildStreamTip = (tAt) => {
      const k = Math.min(N, Math.max(0, Math.round(tAt * N)));
      const lines = series
        .map((s, si) => {
          const v = vals[si][k];
          return v > 0
            ? `<span style="color:${safeCssColor(s.color, "currentColor")};font-weight:700">■</span> ${escHtml(s.label)}: <b>${metricLoc ? fmtK(v) + " LOC" : v}</b>`
            : "";
        })
        .filter(Boolean)
        .join(" · ");
      return {
        title: `Timeline Scrub · ${fmtDateAt(tAt, ds, false)}`,
        path: `t = ${Math.round(tAt * 100)}% · Click or drag to scrub live`,
        html: `${lines}<br/>Total at t: <b>${metricLoc ? fmtK(totals[k]) + " LOC" : totals[k] + " files"}</b>`,
      };
    };

    return {
      scrubRect,
      hitTest(mx, my) {
        // 1. Streamgraph scrub zone (supports both hover inspection AND live drag scrubbing!)
        if (mx >= sgX - 6 && mx <= sgX + sgW + 6 && my >= sgTop - 12 && my <= sgBot + 14) {
          const tScrub = clamp01((mx - sgX) / sgW);
          const bucket = Math.round(tScrub * 80);
          const bx = sgX + (bucket / 80) * sgW;
          const sgEnc = { id: "stream-strip", x: sgX, y: sgTop - 6, w: sgW, h: (sgBot - sgTop) + 20 };
          return {
            id: `stream:${bucket}`,
            scrubT: tScrub,
            anchor: { x: bx - 4, y: sgTop, w: 8, h: sgBot - sgTop },
            enclosing: sgEnc,
            tip: buildStreamTip(tScrub),
          };
        }
        // 2. Top spatial field existing files
        if (my <= splitY) {
          let best = null,
            bestD = 12;
          for (let i = hitNodes.length - 1; i >= 0; i--) {
            const p = hitNodes[i];
            const d = Math.hypot(mx - p.x, my - p.y);
            if (d < Math.min(bestD, p.r + 5.5)) {
              bestD = d;
              best = p;
            }
          }
          if (best) {
            const f = best.f;
            const enc = enclaves.find((e) => e.gk === f.g);
            const extra =
              `Born: <b>${fmtDateAt(f.bt, ds, false)}</b> · Last modified: <b>${fmtDateAt(f.mt, ds, false)}</b> · ` +
              `Churn: <b>${f.cm}</b> commits`;
            return {
              id: `ch:${f.i}`,
              idx: f.i,
              anchor: { x: best.x - best.r - 3, y: best.y - best.r - 3, w: (best.r + 3) * 2, h: (best.r + 3) * 2 },
              enclosing: enc ? { id: `enc:${enc.gk}`, x: enc.x, y: enc.y, w: enc.w, h: enc.h } : null,
              tip: enrichTip(f, ds, extra, pal),
            };
          }
        }
        return null;
      },
      onClick(hit) {
        if (hit && hit.scrubT != null) {
          state.timeT = hit.scrubT;
          return true;
        }
        if (hit && hit.idx != null) {
          state.selFile = hit.idx;
          return true;
        }
        return false;
      },
      onDrag(mx, my) {
        if (mx >= sgX - 10 && mx <= sgX + sgW + 10 && my >= sgTop - 16 && my <= sgBot + 16) {
          state.timeT = clamp01((mx - sgX) / sgW);
          return true;
        }
        return false;
      },
    };
  };

  // ===========================================================================
  // PLATE D2: ARCHITECTURAL VERTEBRAL SPINE & CATEGORY RIBS
  // ("Skeleton of the Codebase")
  // Central vertical spine of 24 highest-watershed / highest-coupling backbone
  // files ordered top-to-bottom (Entry/Main -> Core -> Bedrock) with internal
  // symbol-kind stacked segments + vertical spinal cord coupling arcs;
  // ALL remaining files radiating outward as crisp tapered Left/Right ribs
  // with individual file notches + an explicit unattached zero-edge tail rib!
  // ===========================================================================
  A.spine_ribs = function renderSpineRibs(ctx, w, h, ds, state, pal) {
    const { inE, outE } = buildAdjacency(ds);
    const groupByCat = !!(state && state.optA);

    const activeMask = new Uint8Array(ds.files.length);
    const activeFiles = [];
    for (let i = 0; i < ds.files.length; i++) {
      if (isFileActive(ds.files[i], state)) {
        activeMask[i] = 1;
        activeFiles.push(ds.files[i]);
      }
    }

    if (activeFiles.length === 0) {
      drawEmptyNotice(ctx, w, h, pal, "No files match the active category or timeline filter — adjust filters to inspect the vertebral spine.");
      return { hitTest: () => null, onClick: () => false };
    }

    // Build undirected weighted adjacency among active files
    const adj = Array.from({ length: ds.files.length }, () => []);
    const activeDeg = new Int32Array(ds.files.length);
    for (let i = 0; i < ds.edges.length; i++) {
      const e = ds.edges[i];
      if (!activeMask[e.f] || !activeMask[e.t]) continue;
      adj[e.f].push({ nb: e.t, w: e.w, dir: 1, e });
      adj[e.t].push({ nb: e.f, w: e.w, dir: -1, e });
      activeDeg[e.f]++;
      activeDeg[e.t]++;
    }

    // -------------------------------------------------------------------------
    // 1. Select Top 24 Backbone Vertebrae (Entry/Main -> Core -> Bedrock)
    // -------------------------------------------------------------------------
    const isLean = isLeanDataset(ds);
    const connected = activeFiles.filter((f) => activeDeg[f.i] > 0);
    const pool = connected.length >= 6 ? connected : activeFiles;
    const spineTarget = Math.min(24, pool.length);

    const groupPoolCounts = new Map();
    let maxTier = 0;
    for (let i = 0; i < pool.length; i++) {
      const f = pool[i];
      groupPoolCounts.set(f.g, (groupPoolCounts.get(f.g) || 0) + 1);
      const tVal = (ds.groups && ds.groups[f.g] && ds.groups[f.g].tier) ?? 0;
      if (tVal > maxTier) maxTier = tVal;
    }
    const distinctGroupCount = Math.max(1, groupPoolCounts.size);

    let spine = [];
    if (!ds.isDag) {
      const scoreFn = (f) => {
        const cb = f.cat === "code" ? 3.6 : f.cat === "test" ? 0.55 : 0.25;
        const zRank = ds.zones && ds.zones[f.z] ? (ds.zones[f.z].rank ?? 2) : 2;
        const eb = zRank <= 1 ? 1.8 : zRank === 2 ? 1.5 : 0.65;
        return (
          cb *
          eb *
          (f.in * 4.8 +
            f.out * 2.7 +
            Math.sqrt(f.wsi + 1) * 7.5 +
            Math.log2(f.loc + 1) * 5.0 +
            Math.sqrt(f.sc + 1) * 3.0)
        );
      };
      const ranked = pool.slice().sort((a, b) => scoreFn(b) - scoreFn(a));
      const gCap = new Map();
      for (const f of ranked) {
        if (spine.length >= spineTarget) break;
        const c = gCap.get(f.g) || 0;
        const share = (groupPoolCounts.get(f.g) || 1) / Math.max(1, pool.length);
        const limit = Math.max(2, Math.min(12, Math.ceil(share * spineTarget * 1.65)));
        if (c >= limit && ranked.length > spineTarget + 8) continue;
        spine.push(f);
        gCap.set(f.g, c + 1);
      }
      if (spine.length < spineTarget) {
        const used = new Set(spine.map((f) => f.i));
        for (const f of ranked) {
          if (spine.length >= spineTarget) break;
          if (!used.has(f.i)) {
            spine.push(f);
            used.add(f.i);
          }
        }
      }
      // Order top-to-bottom: Entry/Surfaces -> Mid -> Core -> Bedrock
      spine.sort((a, b) => {
        const ta = (ds.groups[a.g] && ds.groups[a.g].tier) ?? 2;
        const tb = (ds.groups[b.g] && ds.groups[b.g].tier) ?? 2;
        if (tb !== ta) return tb - ta;
        if (b.l !== a.l) return b.l - a.l;
        const ra = a.out / (a.in + a.out + 1);
        const rb = b.out / (b.in + b.out + 1);
        if (Math.abs(rb - ra) > 0.04) return rb - ra;
        return b.loc - a.loc;
      });
    } else {
      // Acyclic DAG: span top-tier entry / frontier down to foundational bedrock
      const scoreFn = (f) => {
        const codeM = f.cat === "code" ? 1 : 0.08;
        const bn = Math.sqrt((f.wsi + 1) * (f.wso + 1));
        const sb = f.st === "sorry" || f.st === "alert" ? 68 : 0;
        const tier = (ds.groups && ds.groups[f.g] && ds.groups[f.g].tier) ?? 0;
        const tb = maxTier > 0 && tier >= maxTier ? 64 : maxTier > 1 && tier === maxTier - 1 ? 32 : 0;
        return codeM * (bn * 1.25 + f.in * 3.8 + f.out * 2.8 + f.loc / 18 + sb + tb);
      };
      const ranked = pool.slice().sort((a, b) => scoreFn(b) - scoreFn(a));
      const gCap = new Map();
      const baseLimit = Math.max(2, Math.min(4, Math.ceil(spineTarget / Math.max(4, distinctGroupCount)) + 1));
      for (const f of ranked) {
        if (spine.length >= spineTarget) break;
        const c = gCap.get(f.g) || 0;
        const tier = (ds.groups && ds.groups[f.g] && ds.groups[f.g].tier) ?? 1;
        const limit = tier === 0 ? 2 : baseLimit;
        if (c >= limit && ranked.length > spineTarget + 10) continue;
        spine.push(f);
        gCap.set(f.g, c + 1);
      }
      if (spine.length < spineTarget) {
        const used = new Set(spine.map((f) => f.i));
        for (const f of ranked) {
          if (spine.length >= spineTarget) break;
          if (!used.has(f.i)) {
            spine.push(f);
            used.add(f.i);
          }
        }
      }
      spine.sort((a, b) => {
        const ta = (ds.groups[a.g] && ds.groups[a.g].tier) ?? 2;
        const tb = (ds.groups[b.g] && ds.groups[b.g].tier) ?? 2;
        if (tb !== ta) return tb - ta;
        if (b.l !== a.l) return b.l - a.l;
        return b.loc - a.loc;
      });
    }

    const spineIndexOf = new Map();
    for (let v = 0; v < spine.length; v++) spineIndexOf.set(spine[v].i, v);

    // -------------------------------------------------------------------------
    // 2. Assign Every Non-Spine File to Its Strongest-Coupled Vertebra or Tail
    // -------------------------------------------------------------------------
    const anchorV = new Int32Array(ds.files.length).fill(-1);
    const anchorWeight = new Float64Array(ds.files.length);
    const anchorHop = new Int32Array(ds.files.length).fill(99);
    const anchorDir = new Int8Array(ds.files.length); // +1: file -> spine, -1: spine -> file, 0: indirect

    // Pass 1: direct edge to spine vertebra
    for (let i = 0; i < activeFiles.length; i++) {
      const f = activeFiles[i];
      if (spineIndexOf.has(f.i)) {
        anchorHop[f.i] = 0;
        continue;
      }
      if (activeDeg[f.i] === 0) continue;
      let bestV = -1,
        bestScore = -1,
        bestW = 0,
        bestDir = 0;
      const list = adj[f.i];
      for (let j = 0; j < list.length; j++) {
        const item = list[j];
        const v = spineIndexOf.get(item.nb);
        if (v !== undefined) {
          const sv = spine[v];
          const sc = item.w * 100 + sv.in * 2 + sv.out;
          if (sc > bestScore) {
            bestScore = sc;
            bestV = v;
            bestW = item.w;
            bestDir = item.dir;
          }
        }
      }
      if (bestV >= 0) {
        anchorV[f.i] = bestV;
        anchorWeight[f.i] = bestW;
        anchorHop[f.i] = 1;
        anchorDir[f.i] = bestDir;
      }
    }

    // Pass 2: weighted multi-hop propagation for indirect connected files
    for (let step = 2; step <= 6; step++) {
      const updates = [];
      for (let i = 0; i < activeFiles.length; i++) {
        const f = activeFiles[i];
        if (spineIndexOf.has(f.i) || anchorV[f.i] >= 0 || activeDeg[f.i] === 0) continue;
        const vSums = new Map();
        const list = adj[f.i];
        for (let j = 0; j < list.length; j++) {
          const nb = list[j].nb;
          if (anchorV[nb] >= 0 && anchorHop[nb] === step - 1) {
            const v = anchorV[nb];
            vSums.set(v, (vSums.get(v) || 0) + list[j].w + 1);
          }
        }
        if (vSums.size > 0) {
          let bestV = -1,
            bestW = -1;
          for (const [v, wt] of vSums.entries()) {
            if (wt > bestW) {
              bestW = wt;
              bestV = v;
            }
          }
          updates.push([f.i, bestV, bestW]);
        }
      }
      if (updates.length === 0) break;
      for (const [fi, v, wt] of updates) {
        anchorV[fi] = v;
        anchorWeight[fi] = wt;
        anchorHop[fi] = step;
      }
    }

    // Pass 3: small disconnected non-zero-edge islands -> match closest architectural tier vertebra
    const detachedLeft = [];
    const detachedRight = [];
    const ribsLeft = Array.from({ length: spine.length }, () => []);
    const ribsRight = Array.from({ length: spine.length }, () => []);

    const isLeftSide = (f, sv) => {
      if (!ds.isDag) {
        return f.cat === "test" || f.cat === "doc" || f.z === "surfaces" || f.z === "verify";
      }
      return (
        f.cat === "doc" ||
        f.z === "frontier" ||
        f.z === "blueprint" ||
        (f.z === "infra" && sv && f.l > sv.l)
      );
    };

    for (let i = 0; i < activeFiles.length; i++) {
      const f = activeFiles[i];
      if (spineIndexOf.has(f.i)) continue;
      if (activeDeg[f.i] === 0) {
        if (isLeftSide(f, null)) detachedLeft.push(f);
        else detachedRight.push(f);
        continue;
      }
      let v = anchorV[f.i];
      if (v < 0) {
        const ft = (ds.groups[f.g] && ds.groups[f.g].tier) ?? 2;
        let bestV = 0,
          bestDiff = 999;
        for (let k = 0; k < spine.length; k++) {
          const st = (ds.groups[spine[k].g] && ds.groups[spine[k].g].tier) ?? 2;
          const diff = Math.abs(st - ft);
          if (diff < bestDiff) {
            bestDiff = diff;
            bestV = k;
          }
        }
        v = bestV;
        anchorV[f.i] = v;
        anchorHop[f.i] = 9;
      }
      if (isLeftSide(f, spine[v])) ribsLeft[v].push(f);
      else ribsRight[v].push(f);
    }

    // Sort files within every rib by bundle key (subsystem or category) then strongest coupling first
    const sortRib = (arr) => {
      arr.sort((a, b) => {
        const ka = groupByCat ? a.cat : a.g;
        const kb = groupByCat ? b.cat : b.g;
        if (ka !== kb) return ka.localeCompare(kb);
        return anchorHop[a.i] - anchorHop[b.i] || anchorWeight[b.i] - anchorWeight[a.i] || b.loc - a.loc;
      });
    };
    for (let v = 0; v < spine.length; v++) {
      sortRib(ribsLeft[v]);
      sortRib(ribsRight[v]);
    }
    sortRib(detachedLeft);
    sortRib(detachedRight);

    // -------------------------------------------------------------------------
    // 3. Layout Geometry: Central Spine, Flanking Spinal Canals, Wing Ribs & Tail
    // -------------------------------------------------------------------------
    const padX = 16;
    const headerH = 30;
    const hasDetached = detachedLeft.length + detachedRight.length > 0;
    const tailH = hasDetached ? 40 : 22;
    const spineTop = headerH + 6;
    const spineBot = h - tailH - 12;
    const spineH = Math.max(120, spineBot - spineTop);

    const cx = Math.round(w * 0.5);
    const spineW = Math.min(182, Math.max(132, Math.round(w * 0.138)));
    const spineX0 = cx - Math.round(spineW / 2);
    const spineX1 = spineX0 + spineW;
    const canalW = Math.min(44, Math.max(24, Math.round(w * 0.032)));
    const wingLeftStart = spineX0 - canalW;
    const wingRightStart = spineX1 + canalW;
    const wingAvail = Math.max(60, wingLeftStart - padX - 8);

    const rowStep = spineH / Math.max(1, spine.length);
    const vertH = Math.min(18, Math.max(11, rowStep - 2.6));

    // Focus determination (hover overrides selection)
    const rawFocus =
      state && state.hoverIdx != null && activeMask[state.hoverIdx]
        ? state.hoverIdx
        : state && state.selFile != null && activeMask[state.selFile]
          ? state.selFile
          : null;
    const focusIsSpine = rawFocus != null && spineIndexOf.has(rawFocus);
    const focusVertebra =
      rawFocus == null
        ? -1
        : focusIsSpine
          ? spineIndexOf.get(rawFocus)
          : anchorV[rawFocus];

    // Header & anatomical wing titles (collision-proof across all widths)
    ctx.font = `${pal.weightMonoBold || 580} 10px ${pal.fontMono}`;
    ctx.textBaseline = "top";
    const centerHdr = `VERTEBRAL SPINE (${spine.length} BACKBONE HUBS · ENTRY ↓ BEDROCK)`;
    const centerHdrW = ctx.measureText(centerHdr).width;
    const wingHdrMax = Math.max(60, cx - centerHdrW / 2 - padX - 12);
    ctx.fillStyle = pal.text;
    ctx.textAlign = "center";
    ctx.fillText(fitText(ctx, centerHdr, w * 0.44), cx, 8);
    ctx.fillStyle = pal.textMuted;
    ctx.textAlign = "left";
    ctx.fillText(
      fitText(
        ctx,
        isLean
          ? "← LEFT RIBS: FRONTIER · TARGETS · DOCS"
          : ds.isDag
            ? "← LEFT RIBS: TOP LAYERS · ENTRY · DOCS"
            : "← LEFT RIBS: CONSUMERS · SURFACES · TESTS · DOCS",
        wingHdrMax
      ),
      padX,
      8
    );
    ctx.textAlign = "right";
    ctx.fillText(
      fitText(
        ctx,
        isLean
          ? "RIGHT RIBS: FOUNDATIONS · INFRA · DATA →"
          : ds.isDag
            ? "RIGHT RIBS: CORE · FOUNDATIONS · DATA →"
            : "RIGHT RIBS: CORE · IMPLEMENTATIONS · DATA →",
        wingHdrMax
      ),
      w - padX,
      8
    );

    // Subtle central vertebral column backdrop
    rrect(ctx, spineX0 - canalW + 4, spineTop - 3, spineW + (canalW - 4) * 2, spineH + 6, 0);
    ctx.fillStyle = pal.bandA;
    ctx.fill();
    ctx.strokeStyle = pal.borderSubtle;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Central spinal axis hairline
    ctx.beginPath();
    ctx.moveTo(cx, spineTop);
    ctx.lineTo(cx, spineBot);
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Precompute vertebra coordinates
    const vBoxes = spine.map((f, v) => {
      const cy = spineTop + (v + 0.5) * rowStep;
      return { v, f, x: spineX0, y: cy - vertH / 2, w: spineW, h: vertH, cy };
    });

    // -------------------------------------------------------------------------
    // 4. Vertical Spinal Cord Arcs (Backbone-to-Backbone Coupling)
    // -------------------------------------------------------------------------
    const spineEdges = [];
    for (let i = 0; i < ds.edges.length; i++) {
      const e = ds.edges[i];
      const va = spineIndexOf.get(e.f);
      const vb = spineIndexOf.get(e.t);
      if (va !== undefined && vb !== undefined && va !== vb) {
        spineEdges.push({ e, va, vb });
      }
    }

    for (let i = 0; i < spineEdges.length; i++) {
      const { e, va, vb } = spineEdges[i];
      const a = vBoxes[va];
      const b = vBoxes[vb];
      const isDown = va < vb; // Entry (top) -> Bedrock (bottom)
      const isInvolved =
        focusIsSpine && (va === focusVertebra || vb === focusVertebra);
      const dim = rawFocus != null && !isInvolved;
      const spanFrac = Math.abs(vb - va) / Math.max(1, spine.length - 1);
      const bow = 8 + spanFrac * (canalW - 9);
      const sideX = isDown ? spineX1 : spineX0;
      const ctrlX = isDown ? spineX1 + bow : spineX0 - bow;

      ctx.beginPath();
      ctx.moveTo(sideX, a.cy);
      ctx.quadraticCurveTo(ctrlX, (a.cy + b.cy) / 2, sideX, b.cy);
      const isCycleOrSorry =
        e.cyc || (isLean && (a.f.st === "sorry" || b.f.st === "sorry"));
      ctx.strokeStyle = isCycleOrSorry
        ? "#dc2626"
        : isDown
          ? "#0d9488"
          : "#2563eb";
      ctx.globalAlpha = isInvolved ? 0.92 : dim ? 0.04 : isCycleOrSorry ? 0.34 : 0.24;
      ctx.lineWidth = isInvolved
        ? Math.min(2.6, 1.2 + Math.log2(e.w + 1) * 0.35)
        : Math.min(1.5, 0.65 + Math.log2(e.w + 1) * 0.16);
      if (!isDown && !ds.isDag && e.cyc) ctx.setLineDash([3, 2]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;

    // -------------------------------------------------------------------------
    // 5. Draw Left & Right Tapered Horizontal Ribs with Individual File Notches
    // -------------------------------------------------------------------------
    const maxRibCount = Math.max(
      maxNum(ribsLeft, (r) => r.length, 1),
      maxNum(ribsRight, (r) => r.length, 1)
    );
    const notchPos = new Map();
    const ribHits = [];

    const drawSideRibs = (ribsArr, dir) => {
      // dir = -1 (Left), +1 (Right)
      const rootX = dir < 0 ? wingLeftStart : wingRightStart;
      const socketX = dir < 0 ? spineX0 : spineX1;

      for (let v = 0; v < spine.length; v++) {
        const list = ribsArr[v];
        const vb = vBoxes[v];
        const isActiveV = focusVertebra === v;
        const dimRib = rawFocus != null && !isActiveV;

        if (list.length === 0) continue;

        // Rib length proportional to sqrt(count), always reserving room for tip count label
        const labelPad = 46;
        const maxLen = Math.max(30, wingAvail - labelPad);
        const ribLen = Math.min(
          maxLen,
          Math.max(26, (Math.sqrt(list.length) / Math.sqrt(maxRibCount)) * maxLen)
        );
        const tipX = rootX + dir * ribLen;
        const archY = Math.min(4.5, ribLen * 0.012);

        // Tendon bridge across spinal canal into exact vertebra condyle socket
        ctx.beginPath();
        ctx.moveTo(socketX, vb.cy);
        ctx.bezierCurveTo(
          socketX + dir * canalW * 0.45,
          vb.cy,
          rootX - dir * canalW * 0.35,
          vb.cy,
          rootX,
          vb.cy
        );
        const vCol = ds.groups[vb.f.g].color;
        ctx.strokeStyle = isActiveV
          ? hoverFill(vCol, pal)
          : hexA(vCol, pal.isDark ? 0.55 : 0.45);
        ctx.globalAlpha = dimRib ? 0.12 : isActiveV ? 0.95 : 0.72;
        ctx.lineWidth = isActiveV ? 2.2 : Math.min(2.6, 0.9 + Math.log2(list.length + 1) * 0.32);
        ctx.stroke();

        // Tapered anatomical rib bone polygon
        const baseHalf = Math.min(vertH * 0.36, 2.2 + Math.log2(list.length + 1) * 0.65);
        const tipHalf = 1.1;
        ctx.beginPath();
        ctx.moveTo(rootX, vb.cy - baseHalf);
        ctx.quadraticCurveTo(rootX + dir * ribLen * 0.5, vb.cy - baseHalf * 0.65 - archY, tipX, vb.cy - tipHalf);
        ctx.lineTo(tipX, vb.cy + tipHalf);
        ctx.quadraticCurveTo(rootX + dir * ribLen * 0.5, vb.cy + baseHalf * 0.65 - archY * 0.4, rootX, vb.cy + baseHalf);
        ctx.closePath();
        ctx.fillStyle = isActiveV
          ? hexA(vCol, pal.isDark ? 0.28 : 0.18)
          : pal.isDark
            ? "rgba(148,163,184,0.14)"
            : "rgba(15,23,42,0.075)";
        ctx.globalAlpha = dimRib ? 0.22 : 1;
        ctx.fill();
        ctx.strokeStyle = isActiveV ? hexA(vCol, 0.75) : pal.borderSubtle;
        ctx.lineWidth = isActiveV ? 1.1 : 0.6;
        ctx.stroke();

        // Pack EVERY file notch along the rib (1, 2, or 3 crisp micro-tracks for mega-ribs)
        const tracks = list.length > 90 ? 3 : list.length > 26 ? 2 : 1;
        const perTrack = Math.ceil(list.length / tracks);
        const slotW = ribLen / Math.max(1, perTrack);
        const notchW = Math.max(1.8, Math.min(6.2, slotW - 0.8));
        const trackSpan = Math.min(vertH - 3, tracks === 1 ? 5.5 : tracks === 2 ? 9.5 : 13);
        const notchH = Math.max(2.6, Math.min(6.2, trackSpan / tracks - 0.8));

        for (let fi = 0; fi < list.length; fi++) {
          const f = list[fi];
          const tr = fi % tracks;
          const colIdx = Math.floor(fi / tracks);
          const frac = (colIdx + 0.5) / Math.max(1, perTrack);
          const nx = rootX + dir * (frac * ribLen);
          const archOff = -4 * frac * (1 - frac) * archY;
          const trackOff = tracks === 1 ? 0 : ((tr / (tracks - 1)) - 0.5) * (trackSpan - notchH);
          const ny = vb.cy + archOff + trackOff;

          const isHov = rawFocus === f.i;
          const col = getFileColor(f, ds, state, pal);
          ctx.globalAlpha = isHov ? 1 : dimRib ? 0.16 : 0.9;
          ctx.fillStyle = isHov ? hoverFill(col, pal) : col;
          ctx.fillRect(nx - notchW / 2, ny - notchH / 2, notchW, notchH);

          if (isHov || (isLean && f.st === "sorry")) {
            ctx.strokeStyle = isHov ? pal.text : "#dc2626";
            ctx.lineWidth = isHov ? 1.8 : 1;
            ctx.strokeRect(nx - notchW / 2 - 0.5, ny - notchH / 2 - 0.5, notchW + 1, notchH + 1);
          }

          const rec = {
            f,
            v,
            dir,
            x: nx - Math.max(3, notchW) / 2,
            y: ny - Math.max(3.5, notchH) / 2,
            w: Math.max(3, notchW),
            h: Math.max(3.5, notchH),
            cx: nx,
            cy: ny,
          };
          notchPos.set(f.i, rec);
          ribHits.push(rec);
        }

        // Crisp outer rib tip count + dominant subsystem/category tag
        ctx.globalAlpha = dimRib ? 0.25 : 0.92;
        const domCounts = new Map();
        for (const f of list) {
          const k = groupByCat ? f.cat : f.g;
          domCounts.set(k, (domCounts.get(k) || 0) + 1);
        }
        let domKey = "",
          domC = 0;
        for (const [k, c] of domCounts.entries()) {
          if (c > domC) {
            domC = c;
            domKey = k;
          }
        }
        const domLbl = groupByCat
          ? CAT_LABELS[domKey] || domKey
          : shortGroupLabel((ds.groups[domKey] && ds.groups[domKey].label) || domKey);
        const tag = list.length >= 6 ? `${list.length} · ${domLbl}` : `${list.length}`;
        ctx.font = `${isActiveV ? (pal.weightMonoBold || 580) : (pal.weightMonoNormal || 400)} 8.5px ${pal.fontMono}`;
        ctx.fillStyle = isActiveV ? pal.text : pal.textMuted;
        ctx.textAlign = dir < 0 ? "right" : "left";
        ctx.textBaseline = "middle";
        const availLblW = dir < 0 ? Math.max(16, tipX - padX - 4) : Math.max(16, w - padX - tipX - 4);
        ctx.fillText(fitText(ctx, tag, availLblW), tipX + dir * 5, vb.cy);
      }
      ctx.globalAlpha = 1;
    };

    drawSideRibs(ribsLeft, -1);
    drawSideRibs(ribsRight, 1);

    // -------------------------------------------------------------------------
    // 6. Explicit Unattached Tail Rib (Zero-Edge Detached Files)
    // -------------------------------------------------------------------------
    const tailY = spineBot + 10;
    const tailTotal = detachedLeft.length + detachedRight.length;

    if (tailTotal > 0) {
      const boxH = h - tailY - 8;
      const tailMidY = tailY + boxH / 2;

      // Dashed anatomical separation gap between spine tip and detached coccyx tail
      ctx.beginPath();
      ctx.setLineDash([3, 3]);
      ctx.moveTo(cx, spineBot + 1);
      ctx.lineTo(cx, tailY + 2);
      ctx.strokeStyle = pal.borderStrong;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.setLineDash([]);

      // Center detached tail badge
      const badgeW = spineW;
      rrect(ctx, spineX0, tailY + 2, badgeW, boxH - 4, 0);
      ctx.fillStyle = pal.surface;
      ctx.fill();
      ctx.setLineDash([3, 2]);
      ctx.strokeStyle = pal.borderStrong;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
      ctx.fillStyle = pal.textMeta;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`DETACHED TAIL (${tailTotal} · 0-EDGE)`, cx, tailMidY);

      const drawDetachedWing = (list, dir) => {
        if (list.length === 0) return;
        const startX = dir < 0 ? spineX0 - 12 : spineX1 + 12;
        const maxW = Math.max(40, (dir < 0 ? startX - padX : w - padX - startX) - 6);
        const tracks = list.length > 160 ? 3 : list.length > 60 ? 2 : 1;
        const perTrack = Math.ceil(list.length / tracks);
        const stepX = maxW / Math.max(1, perTrack);
        const nw = Math.max(1.5, Math.min(4.8, stepX - 0.5));
        const nh = Math.max(3, Math.min(6.5, (boxH - 10) / tracks - 1));

        // Dashed container bar
        const rx = dir < 0 ? startX - maxW : startX;
        rrect(ctx, rx, tailY + 2, maxW, boxH - 4, 0);
        ctx.fillStyle = pal.bandA;
        ctx.fill();
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = pal.border;
        ctx.lineWidth = 0.8;
        ctx.stroke();
        ctx.setLineDash([]);

        for (let i = 0; i < list.length; i++) {
          const f = list[i];
          const tr = i % tracks;
          const ci = Math.floor(i / tracks);
          const nx = startX + dir * ((ci + 0.5) * stepX);
          const ny =
            tailMidY +
            (tracks === 1 ? 0 : (tr / (tracks - 1) - 0.5) * (boxH - 12 - nh));
          const isHov = rawFocus === f.i;
          const col = getFileColor(f, ds, state, pal);
          ctx.fillStyle = isHov ? hoverFill(col, pal) : col;
          ctx.globalAlpha = rawFocus != null && !isHov ? 0.25 : 0.82;
          ctx.fillRect(nx - nw / 2, ny - nh / 2, nw, nh);
          if (isHov) {
            ctx.strokeStyle = pal.text;
            ctx.lineWidth = 1.6;
            ctx.strokeRect(nx - nw / 2 - 0.5, ny - nh / 2 - 0.5, nw + 1, nh + 1);
          }
          const rec = {
            f,
            v: -1,
            dir,
            x: nx - Math.max(3, nw) / 2,
            y: ny - Math.max(4, nh) / 2,
            w: Math.max(3, nw),
            h: Math.max(4, nh),
            cx: nx,
            cy: ny,
          };
          notchPos.set(f.i, rec);
          ribHits.push(rec);
        }
        ctx.globalAlpha = 1;
      };

      drawDetachedWing(detachedLeft, -1);
      drawDetachedWing(detachedRight, 1);
    } else {
      ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
      ctx.fillStyle = "#16a34a";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("0 DETACHED ZERO-EDGE FILES — 100% CONNECTED ARCHITECTURAL SKELETON", cx, tailY + 6);
    }

    // -------------------------------------------------------------------------
    // 7. Render Central Vertebrae (Internal Symbol-Kind Stacked Segments + Labels)
    // -------------------------------------------------------------------------
    const vertHits = [];
    for (let v = 0; v < vBoxes.length; v++) {
      const vb = vBoxes[v];
      const f = vb.f;
      const gm = ds.groups[f.g];
      const isFocus = rawFocus === f.i || focusVertebra === v;
      const dim = rawFocus != null && !isFocus;

      ctx.globalAlpha = dim ? 0.35 : 1;

      // Vertebra body (preserve natural group hue on hover — crisp high-contrast text outline!)
      rrect(ctx, vb.x, vb.y, vb.w, vb.h, 0);
      ctx.fillStyle = isFocus
        ? hexA(gm.color, pal.isDark ? 0.28 : 0.16)
        : pal.surface;
      ctx.fill();
      ctx.strokeStyle =
        rawFocus === f.i
          ? pal.text
          : isLean && f.st === "sorry"
            ? "#dc2626"
            : isFocus
              ? hoverFill(gm.color, pal)
              : hexA(gm.color, 0.75);
      ctx.lineWidth = rawFocus === f.i ? 2.2 : isLean && f.st === "sorry" ? 1.6 : isFocus ? 1.6 : 1.1;
      ctx.stroke();

      // Left & right condyle joint sockets
      ctx.fillStyle = isFocus ? hoverFill(gm.color, pal) : gm.color;
      ctx.fillRect(vb.x - 2, vb.cy - 2, 3, 4);
      ctx.fillRect(vb.x + vb.w - 1, vb.cy - 2, 3, 4);

      // Internal stacked symbol-kind bar along bottom strip of vertebra!
      const dnaH = Math.max(3, Math.min(4.5, vb.h * 0.26));
      const dnaY = vb.y + vb.h - dnaH - 1;
      const dnaX = vb.x + 3;
      const dnaW = vb.w - 6;
      if (f.sc > 0) {
        let sx = dnaX;
        for (let k = 0; k < f.kc.length; k++) {
          if (!f.kc[k]) continue;
          const sw = (f.kc[k] / f.sc) * dnaW;
          ctx.fillStyle = ds.kindColors[k] || gm.color;
          ctx.fillRect(sx, dnaY, Math.max(1, sw), dnaH);
          sx += sw;
        }
      } else {
        ctx.fillStyle = hexA(gm.color, 0.45);
        ctx.fillRect(dnaX, dnaY, dnaW, dnaH);
      }

      // Vertebra filename + compact degree readout
      const degTxt = `↓${f.in}↑${f.out}`;
      ctx.font = `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`;
      const degW = ctx.measureText(degTxt).width + 4;
      const textY = vb.y + (vb.h - dnaH) / 2 + 0.5;

      ctx.fillStyle = pal.textMuted;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(degTxt, vb.x + vb.w - 4, textY);

      ctx.font = `${isFocus ? (pal.weightBold || 700) : (pal.weightMedium || 550)} 9.2px ${pal.fontSans}`;
      ctx.fillStyle = isLean && f.st === "sorry" ? "#dc2626" : pal.text;
      ctx.textAlign = "left";
      ctx.fillText(fitText(ctx, stripExt(f.n), vb.w - degW - 10), vb.x + 5, textY);

      vertHits.push(vb);
    }
    ctx.globalAlpha = 1;

    // -------------------------------------------------------------------------
    // 8. Hover Tendon Highlight (Rib Notch -> Spine Socket + Direct Neighbors!)
    // -------------------------------------------------------------------------
    if (rawFocus != null && !focusIsSpine) {
      const np = notchPos.get(rawFocus);
      if (np) {
        const av = anchorV[rawFocus];
        if (av >= 0 && vBoxes[av]) {
          const vb = vBoxes[av];
          const sockX = np.dir < 0 ? vb.x : vb.x + vb.w;
          ctx.beginPath();
          ctx.moveTo(np.cx, np.cy);
          ctx.bezierCurveTo(
            (np.cx + sockX) / 2,
            np.cy - 14,
            (np.cx + sockX) / 2,
            vb.cy - 10,
            sockX,
            vb.cy
          );
          ctx.strokeStyle =
            anchorDir[rawFocus] > 0
              ? "#2563eb"
              : anchorDir[rawFocus] < 0
                ? "#ea580c"
                : "#0d9488";
          ctx.lineWidth = 2.4;
          ctx.stroke();

          // Glowing joint ping
          ctx.beginPath();
          ctx.arc(sockX, vb.cy, 4.2, 0, Math.PI * 2);
          ctx.fillStyle = pal.accent;
          ctx.fill();
        }

        // Also highlight direct edges to any other spine vertebra or visible rib notch
        const drawExtraTendons = (list, isIn) => {
          for (let i = 0; i < list.length; i++) {
            const e = list[i];
            const oi = isIn ? e.f : e.t;
            if (!activeMask[oi]) continue;
            const svIdx = spineIndexOf.get(oi);
            let tx, ty;
            if (svIdx !== undefined) {
              const vb = vBoxes[svIdx];
              tx = np.dir < 0 ? vb.x : vb.x + vb.w;
              ty = vb.cy;
            } else {
              const op = notchPos.get(oi);
              if (!op) continue;
              tx = op.cx;
              ty = op.cy;
            }
            ctx.beginPath();
            ctx.moveTo(np.cx, np.cy);
            ctx.quadraticCurveTo((np.cx + tx) / 2, (np.cy + ty) / 2 - 16, tx, ty);
            ctx.strokeStyle = e.cyc ? "#dc2626" : isIn ? "#2563eb" : "#ea580c";
            ctx.globalAlpha = 0.78;
            ctx.lineWidth = 1.4;
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        };
        drawExtraTendons(inE[rawFocus] || [], true);
        drawExtraTendons(outE[rawFocus] || [], false);

        // Crisp floating callout label for hovered rib file
        const lbl = np.f.n;
        ctx.font = `${pal.weightBold || 700} 9.5px ${pal.fontSans}`;
        const tw = Math.min(180, ctx.measureText(lbl).width + 12);
        const lx = Math.max(padX, Math.min(w - padX - tw, np.cx - tw / 2));
        const ly = np.cy - 22 > headerH ? np.cy - 22 : np.cy + 10;
        rrect(ctx, lx, ly, tw, 16, 0);
        ctx.fillStyle = pal.surface;
        ctx.fill();
        ctx.strokeStyle = getFileColor(np.f, ds, state, pal);
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.fillStyle = pal.text;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(fitText(ctx, lbl, tw - 8), lx + tw / 2, ly + 8);
      }
    }

    return {
      hitTest(mx, my) {
        // 1. Check central vertebrae first
        for (let i = 0; i < vertHits.length; i++) {
          const vb = vertHits[i];
          if (mx >= vb.x - 3 && mx <= vb.x + vb.w + 3 && my >= vb.y - 1 && my <= vb.y + vb.h + 1) {
            const lc = ribsLeft[vb.v].length;
            const rc = ribsRight[vb.v].length;
            const extra = `Spine Vertebra <b>#${vb.v + 1}</b> · Attached Ribs: <b>${lc}</b> left / <b>${rc}</b> right`;
            return {
              id: `spv:${vb.f.i}`,
              idx: vb.f.i,
              anchor: { x: vb.x, y: vb.y, w: vb.w, h: vb.h },
              enclosing: { id: "spine-canal", x: spineX0 - canalW + 4, y: spineTop - 3, w: spineW + (canalW - 4) * 2, h: spineH + 6 },
              tip: enrichTip(vb.f, ds, extra, pal),
            };
          }
        }
        // 2. Check all rib & tail notches (nearest within generous pad)
        let best = null,
          bestD = 10;
        for (let i = ribHits.length - 1; i >= 0; i--) {
          const r = ribHits[i];
          if (mx >= r.x - 2 && mx <= r.x + r.w + 2 && my >= r.y - 2 && my <= r.y + r.h + 2) {
            const d = Math.hypot(mx - r.cx, my - r.cy);
            if (d < bestD) {
              bestD = d;
              best = r;
            }
          }
        }
        if (best) {
          const av = anchorV[best.f.i];
          const extra =
            av >= 0 && spine[av]
              ? `Attached to Vertebra <b>${escHtml(spine[av].n)}</b> (${anchorHop[best.f.i] === 1 ? `direct weight ${anchorWeight[best.f.i]}` : `${anchorHop[best.f.i]}-hop tendon`})`
              : `Unattached Tail Rib (0 resolved dependency edges)`;
          return {
            id: `spr:${best.f.i}`,
            idx: best.f.i,
            anchor: { x: best.x, y: best.y, w: best.w, h: best.h },
            tip: enrichTip(best.f, ds, extra, pal),
          };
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

  // ===========================================================================
  // PLATE D3: KRZYWINSKI RADIAL HIVE PLOT & CROSS-BOUNDARY LOOM
  // Deterministic, zero-jitter, anti-hairball 4-axis widescreen radial hive plot!
  // Radial coordinate = log10(LOC + 1) (or Topological Depth f.l when optA=true)
  // Perpendicular mini LOC / symbol density histogram along every axis +
  // silky color-coded quadratic Bezier inter-axis loom ribbons!
  // ===========================================================================
  A.hive_loom = function renderHiveLoom(ctx, w, h, ds, state, pal) {
    const { inE, outE } = buildAdjacency(ds);
    const useTopo = !!(state && state.optA);
    const showIntra = !!(state && state.optB);

    const activeMask = new Uint8Array(ds.files.length);
    const activeFiles = [];
    for (let i = 0; i < ds.files.length; i++) {
      if (isFileActive(ds.files[i], state)) {
        activeMask[i] = 1;
        activeFiles.push(ds.files[i]);
      }
    }

    if (activeFiles.length === 0) {
      drawEmptyNotice(ctx, w, h, pal, "No files match the active category or timeline filter — adjust filters to inspect the 4-axis hive loom.");
      return { hitTest: () => null, onClick: () => false };
    }

    // -------------------------------------------------------------------------
    // 1. Define 4 Semantic Axes Dynamically From ds.zones / ds.groups / Categories
    //    Ordered clockwise around hub so heaviest cross-boundary flows are ADJACENT!
    // -------------------------------------------------------------------------
    const isLean = isLeanDataset(ds);
    const tilt = Math.max(0.42, Math.min(0.76, Math.atan2(h * 0.4, w * 0.4)));
    // Clockwise from Top-Left (NW): NW (-PI+tilt), NE (-tilt), SE (+tilt), SW (+PI-tilt)
    const axisAngles = [-Math.PI + tilt, -tilt, tilt, Math.PI - tilt];
    const axisFallbackColors = ["#c85a32", "#2563eb", "#16a34a", "#7c3aed"];

    function buildDynamicHiveAxes() {
      const zonesObj = ds.zones && typeof ds.zones === "object" ? ds.zones : {};
      const zoneCounts = new Map();
      for (let i = 0; i < activeFiles.length; i++) {
        const zk = activeFiles[i].z;
        if (zk && Object.prototype.hasOwnProperty.call(zonesObj, zk)) {
          zoneCounts.set(zk, (zoneCounts.get(zk) || 0) + 1);
        }
      }
      const rankedZones = Object.keys(zonesObj)
        .filter((zk) => (zoneCounts.get(zk) || 0) > 0)
        .sort((a, b) => (zonesObj[a].rank ?? 99) - (zonesObj[b].rank ?? 99) || a.localeCompare(b))
        .map((zk) => ({
          keys: [zk],
          labels: [String(zonesObj[zk].label || zk)],
          color: zonesObj[zk].color || "",
          count: zoneCounts.get(zk) || 0,
        }));

      if (rankedZones.length >= 2) {
        // Merge smallest adjacent-rank zones down to 4 balanced axes when there are >4 zones
        while (rankedZones.length > 4) {
          let bestIdx = 0;
          let bestSum = Infinity;
          for (let i = 0; i < rankedZones.length - 1; i++) {
            const sum = rankedZones[i].count + rankedZones[i + 1].count;
            if (sum < bestSum) {
              bestSum = sum;
              bestIdx = i;
            }
          }
          const left = rankedZones[bestIdx];
          const right = rankedZones[bestIdx + 1];
          rankedZones.splice(bestIdx, 2, {
            keys: left.keys.concat(right.keys),
            labels: left.labels.concat(right.labels),
            color: left.count >= right.count ? left.color || right.color : right.color || left.color,
            count: left.count + right.count,
          });
        }
        // Pad to 4 axes if the repository has only 2 or 3 active zones
        const unusedZones = Object.keys(zonesObj)
          .filter((zk) => !(zoneCounts.get(zk) > 0))
          .sort((a, b) => (zonesObj[a].rank ?? 99) - (zonesObj[b].rank ?? 99));
        while (rankedZones.length < 4) {
          const zk = unusedZones.shift();
          if (zk) {
            rankedZones.push({
              keys: [zk],
              labels: [String(zonesObj[zk].label || zk)],
              color: zonesObj[zk].color || "",
              count: 0,
            });
          } else {
            const slotIdx = rankedZones.length;
            const fallbackTitles = ["Core", "Modules", "Docs & Data", "Tests & Other"];
            rankedZones.push({
              keys: [],
              labels: [fallbackTitles[slotIdx] || `Layer ${slotIdx + 1}`],
              color: axisFallbackColors[slotIdx],
              count: 0,
            });
          }
        }
        return rankedZones.slice(0, 4).map((b, idx) => {
          const keySet = new Set(b.keys);
          const title = b.labels.length > 1 ? b.labels.slice(0, 2).join(" & ") : b.labels[0];
          const short = title.toUpperCase().slice(0, 20);
          return {
            id: idx,
            title,
            short,
            color: b.color || axisFallbackColors[idx],
            angle: axisAngles[idx],
            match: (f) => keySet.has(f.z),
          };
        });
      }

      // Fallback when ds.zones is absent or has < 2 populated zones: 4 clean category axes
      return [
        {
          id: 0,
          title: "Source Code",
          short: "CODE",
          color: (ds.catColors && ds.catColors.code) || axisFallbackColors[0],
          angle: axisAngles[0],
          match: (f) => f.cat === "code",
        },
        {
          id: 1,
          title: "Tests & Verification",
          short: "TESTS",
          color: (ds.catColors && ds.catColors.test) || axisFallbackColors[1],
          angle: axisAngles[1],
          match: (f) => f.cat === "test",
        },
        {
          id: 2,
          title: "Documentation",
          short: "DOCS",
          color: (ds.catColors && ds.catColors.doc) || axisFallbackColors[2],
          angle: axisAngles[2],
          match: (f) => f.cat === "doc",
        },
        {
          id: 3,
          title: "Data & Other",
          short: "DATA · OTHER",
          color: (ds.catColors && ds.catColors.data) || axisFallbackColors[3],
          angle: axisAngles[3],
          match: (f) => f.cat === "data" || f.cat === "other",
        },
      ];
    }

    const axisSpecs = buildDynamicHiveAxes();

    const axisFiles = [[], [], [], []];
    const axisOf = new Int8Array(ds.files.length).fill(-1);
    for (let i = 0; i < activeFiles.length; i++) {
      const f = activeFiles[i];
      let aid = 2; // fallback
      for (let a = 0; a < 4; a++) {
        if (axisSpecs[a].match(f)) {
          aid = a;
          break;
        }
      }
      axisOf[f.i] = aid;
      axisFiles[aid].push(f);
    }

    // Geometry: centered hub + equal-length radial axes with clean exterior card margins
    const cx = Math.round(w * 0.5);
    const cy = Math.round(h * 0.515);
    const r0 = Math.min(50, Math.max(36, Math.round(Math.min(w, h) * 0.082)));
    const cardW = Math.min(156, Math.max(122, Math.round(w * 0.125)));
    const cardH = 38;
    const maxRx = (w * 0.5 - cardW - 26) / Math.max(0.35, Math.abs(Math.cos(tilt)));
    const maxRy = (h * 0.44 - 24) / Math.max(0.35, Math.abs(Math.sin(tilt)));
    const r1 = Math.max(r0 + 80, Math.min(maxRx, maxRy));
    const axisLen = r1 - r0;

    // Global radial scale (equal across all 4 axes — true Krzywinski fidelity!)
    let maxLogLoc = 1;
    let maxLayer = 1;
    for (let i = 0; i < activeFiles.length; i++) {
      const f = activeFiles[i];
      const ll = Math.log10(f.loc + 1);
      if (ll > maxLogLoc) maxLogLoc = ll;
      if (f.l > maxLayer) maxLayer = f.l;
    }

    const normR = (f) => {
      if (useTopo) return clamp01(f.l / Math.max(1, maxLayer));
      return clamp01(Math.log10(f.loc + 1) / Math.max(0.5, maxLogLoc));
    };

    // Place every active file strictly along its radial axis!
    const nodePos = new Array(ds.files.length);
    const allNodes = [];
    for (let a = 0; a < 4; a++) {
      const spec = axisSpecs[a];
      const cosA = Math.cos(spec.angle);
      const sinA = Math.sin(spec.angle);
      // Sort small/low-degree first so hubs sit cleanly on top
      const sorted = axisFiles[a]
        .slice()
        .sort((p, q) => (p.in + p.out) - (q.in + q.out) || p.loc - q.loc);
      for (let i = 0; i < sorted.length; i++) {
        const f = sorted[i];
        const frac = normR(f);
        const rad = r0 + 8 + frac * (axisLen - 14);
        const x = cx + cosA * rad;
        const y = cy + sinA * rad;
        const nr = Math.min(
          6.2,
          Math.max(2.1, 1.9 + Math.log2(f.in + f.out + 1) * 0.65 + (f.st === "sorry" ? 1.2 : 0))
        );
        const rec = { f, a, rad, frac, x, y, r: nr };
        nodePos[f.i] = rec;
        allNodes.push(rec);
      }
    }

    // Focus determination
    const focusIdx =
      state && state.hoverIdx != null && nodePos[state.hoverIdx]
        ? state.hoverIdx
        : state && state.selFile != null && nodePos[state.selFile]
          ? state.selFile
          : null;

    // -------------------------------------------------------------------------
    // 2. Subtle Concentric Metric Reference Rings + Header
    // -------------------------------------------------------------------------
    const ticks = useTopo
      ? [0, 0.25, 0.5, 0.75, 1.0].map((fr) => ({
          fr,
          lbl: `L${Math.round(fr * maxLayer)}`,
        }))
      : [10, 100, 1000, 10000]
          .filter((v) => Math.log10(v + 1) <= maxLogLoc + 0.15)
          .map((v) => ({
            fr: clamp01(Math.log10(v + 1) / Math.max(0.5, maxLogLoc)),
            lbl: v >= 1000 ? `${v / 1000}k` : String(v),
          }));

    for (const tk of ticks) {
      const rr = r0 + 8 + tk.fr * (axisLen - 14);
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.strokeStyle = pal.borderSubtle;
      ctx.setLineDash([2, 4]);
      ctx.lineWidth = 0.7;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Top-left & top-right legend (fitted cleanly without overlap at any width)
    ctx.font = `${pal.weightMonoBold || 580} 10px ${pal.fontMono}`;
    ctx.textBaseline = "top";
    const rightLeg = isLean
      ? "TEAL = TYPE DEP · BLUE = PROOF DEP · CRIMSON = SORRY-TAINTED"
      : ds.isDag
        ? "TEAL = TYPE DEP · BLUE = IMPORT DEP · CRIMSON = ALERT"
        : "TEAL = TYPE/TRAIT · BLUE = IMPORT · CRIMSON = SCC CYCLE";
    const rightLegW = ctx.measureText(rightLeg).width;
    ctx.textAlign = "right";
    ctx.fillStyle = pal.textMeta;
    ctx.fillText(rightLeg, w - 14, 8);
    ctx.fillStyle = pal.textMuted;
    ctx.textAlign = "left";
    ctx.fillText(
      fitText(
        ctx,
        `4-AXIS HIVE LOOM · RADIAL = ${useTopo ? "TOPOLOGICAL DEPTH (L)" : "log₁₀(LOC + 1)"} · PERPENDICULAR BARS = DENSITY & SYMBOL MASS`,
        Math.max(100, w - 36 - rightLegW)
      ),
      14,
      8
    );

    // -------------------------------------------------------------------------
    // 3. Silky Quadratic Bezier Inter-Axis Loom Ribbons!
    // -------------------------------------------------------------------------
    const crossEdges = [];
    const intraEdges = [];
    const axisCrossCount = [0, 0, 0, 0];
    let riskCount = 0;

    for (let i = 0; i < ds.edges.length; i++) {
      const e = ds.edges[i];
      const pa = nodePos[e.f];
      const pb = nodePos[e.t];
      if (!pa || !pb) continue;
      const isRisk =
        !!e.cyc ||
        (isLean &&
          (pa.f.st === "sorry" ||
            pb.f.st === "sorry" ||
            !!(pa.f.ax & 8) ||
            !!(pb.f.ax & 8))) ||
        (!isLean && (pa.f.st === "alert" || pb.f.st === "alert"));
      if (pa.a !== pb.a) {
        crossEdges.push({ e, pa, pb, isRisk });
        axisCrossCount[pa.a]++;
        axisCrossCount[pb.a]++;
        if (isRisk) riskCount++;
      } else {
        intraEdges.push({ e, pa, pb, isRisk });
      }
    }

    // Compute clean Bezier control point for any inter-axis edge (adjacent vs diagonal)
    const loomControlPoint = (pa, pb) => {
      const diff = (pb.a - pa.a + 4) % 4;
      const a1 = axisSpecs[pa.a].angle;
      const a2 = axisSpecs[pb.a].angle;
      if (diff === 1 || diff === 3) {
        // Adjacent axes: control point along shortest angular bisector!
        let da = a2 - a1;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        const midAng = a1 + da * 0.5;
        // Larger sweep radius on wide North/South bays, tauter curve on East/West bays
        const spanBoost = Math.abs(da) > 1.5 ? 0.72 : 0.92;
        const midR = ((pa.rad + pb.rad) * 0.5) * spanBoost;
        return { x: cx + Math.cos(midAng) * midR, y: cy + Math.sin(midAng) * midR };
      }
      // Opposite (diagonal) axes: curve gracefully around central hub ring so center stays spotless!
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const sign = pa.a === 0 || pa.a === 2 ? -1 : 1;
      const bow = r0 * 1.45 + Math.abs(pa.rad - pb.rad) * 0.15;
      return {
        x: (pa.x + pb.x) * 0.5 + nx * bow * sign,
        y: (pa.y + pb.y) * 0.5 + ny * bow * sign,
      };
    };

    const drawIntraArc = (pa, pb, col, alpha, lw) => {
      const ang = axisSpecs[pa.a].angle;
      // Curve gently outward perpendicular to axis
      const px = -Math.sin(ang);
      const py = Math.cos(ang);
      const bow = Math.min(48, Math.max(12, Math.abs(pb.rad - pa.rad) * 0.35));
      const sign = pa.a === 0 || pa.a === 1 ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.quadraticCurveTo(
        (pa.x + pb.x) / 2 + px * bow * sign,
        (pa.y + pb.y) / 2 + py * bow * sign,
        pb.x,
        pb.y
      );
      ctx.strokeStyle = col;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = lw;
      ctx.stroke();
    };

    // Optional faint intra-axis arcs when optB is toggled
    if (showIntra && intraEdges.length > 0) {
      const topIntra = intraEdges.slice().sort((x, y) => y.e.w - x.e.w).slice(0, 140);
      for (const item of topIntra) {
        const col = item.isRisk ? "#dc2626" : axisSpecs[item.pa.a].color;
        drawIntraArc(item.pa, item.pb, col, focusIdx != null ? 0.025 : 0.12, 0.75);
      }
    }

    // Draw ambient cross-axis loom ribbons (clean first, crimson risk crisp on top!)
    const baseAlpha =
      focusIdx != null
        ? 0.032
        : Math.max(0.08, Math.min(0.28, 36 / Math.max(80, crossEdges.length)));
    const cleanCross = crossEdges.filter((x) => !x.isRisk);
    const riskCross = crossEdges.filter((x) => x.isRisk);

    for (let i = 0; i < cleanCross.length; i++) {
      const { e, pa, pb } = cleanCross[i];
      const cp = loomControlPoint(pa, pb);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.quadraticCurveTo(cp.x, cp.y, pb.x, pb.y);
      ctx.strokeStyle = e.s === 0 ? "#0d9488" : "#2563eb";
      ctx.globalAlpha = baseAlpha;
      ctx.lineWidth = Math.min(2.0, 0.6 + Math.log2(e.w + 1) * 0.22);
      ctx.stroke();
    }
    for (let i = 0; i < riskCross.length; i++) {
      const { e, pa, pb } = riskCross[i];
      const cp = loomControlPoint(pa, pb);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.quadraticCurveTo(cp.x, cp.y, pb.x, pb.y);
      ctx.strokeStyle = "#dc2626";
      ctx.globalAlpha = focusIdx != null ? 0.045 : Math.min(0.45, baseAlpha * 1.9);
      ctx.lineWidth = Math.min(2.2, 0.8 + Math.log2(e.w + 1) * 0.26);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // -------------------------------------------------------------------------
    // 4. Draw the 4 Axes, Tick Marks, and Perpendicular Mini Density Bars
    // -------------------------------------------------------------------------
    const N_BINS = 26;
    const axisCardBoxes = [];
    for (let a = 0; a < 4; a++) {
      const spec = axisSpecs[a];
      const cosA = Math.cos(spec.angle);
      const sinA = Math.sin(spec.angle);
      // Outward-facing normal for histogram bars
      const nx = -sinA;
      const ny = cosA;

      const x0 = cx + cosA * r0;
      const y0 = cy + sinA * r0;
      const x1 = cx + cosA * r1;
      const y1 = cy + sinA * r1;

      // Bucket files along this axis into N_BINS radial intervals for perpendicular mini bars
      const cntBins = new Float64Array(N_BINS);
      const massBins = new Float64Array(N_BINS);
      const flist = axisFiles[a];
      for (let i = 0; i < flist.length; i++) {
        const f = flist[i];
        const bi = Math.min(N_BINS - 1, Math.floor(normR(f) * N_BINS));
        cntBins[bi] += 1;
        massBins[bi] += Math.log10((f.sc || 0) + f.loc * 0.08 + 1);
      }
      let maxCntB = 1,
        maxMassB = 1;
      for (let b = 0; b < N_BINS; b++) {
        if (cntBins[b] > maxCntB) maxCntB = cntBins[b];
        if (massBins[b] > maxMassB) maxMassB = massBins[b];
      }

      const maxBarH = 19;
      for (let b = 0; b < N_BINS; b++) {
        if (cntBins[b] === 0) continue;
        const fr = (b + 0.5) / N_BINS;
        const rad = r0 + 8 + fr * (axisLen - 14);
        const bx = cx + cosA * rad;
        const by = cy + sinA * rad;

        // Side +1: file count density bar
        const h1 = 2 + (cntBins[b] / maxCntB) * maxBarH;
        ctx.beginPath();
        ctx.moveTo(bx + nx * 3.5, by + ny * 3.5);
        ctx.lineTo(bx + nx * (3.5 + h1), by + ny * (3.5 + h1));
        ctx.strokeStyle = hexA(spec.color, pal.isDark ? 0.5 : 0.42);
        ctx.lineWidth = Math.max(2, (axisLen / N_BINS) * 0.42);
        ctx.stroke();

        // Side -1: symbol/LOC mass bar
        const h2 = 2 + (massBins[b] / maxMassB) * (maxBarH * 0.78);
        ctx.beginPath();
        ctx.moveTo(bx - nx * 3.5, by - ny * 3.5);
        ctx.lineTo(bx - nx * (3.5 + h2), by - ny * (3.5 + h2));
        ctx.strokeStyle = hexA(spec.color, pal.isDark ? 0.25 : 0.2);
        ctx.lineWidth = Math.max(2, (axisLen / N_BINS) * 0.42);
        ctx.stroke();
      }

      // Main crisp axis rail
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.strokeStyle = spec.color;
      ctx.lineWidth = 2.6;
      ctx.stroke();

      // Axis tick marks & compact tick labels (placed cleanly on outer side of axis)
      const labelSide = a === 0 || a === 1 ? -1 : 1;
      for (const tk of ticks) {
        const rad = r0 + 8 + tk.fr * (axisLen - 14);
        const tx = cx + cosA * rad;
        const ty = cy + sinA * rad;
        ctx.beginPath();
        ctx.moveTo(tx - nx * 4, ty - ny * 4);
        ctx.lineTo(tx + nx * 4, ty + ny * 4);
        ctx.strokeStyle = pal.borderStrong;
        ctx.lineWidth = 1.1;
        ctx.stroke();

        // Label ticks on top-left and bottom-right axes to stay ultra-clean and readable
        if (a === 0 || a === 2) {
          ctx.font = `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`;
          ctx.fillStyle = pal.textMuted;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const lx = tx + nx * 13 * labelSide;
          const ly = ty + ny * 13 * labelSide;
          ctx.fillText(tk.lbl, lx, ly);
        }
      }

      // Crisp Axis End-Cap Telemetry Card placed cleanly OUTSIDE the axis tip (ZERO node overlap!)
      const isLeft = cosA < 0;
      const bx = isLeft
        ? Math.max(10, x1 - cardW - 14)
        : Math.min(w - cardW - 10, x1 + 14);
      const by = Math.max(26, Math.min(h - cardH - 10, y1 - cardH / 2));

      // Leader tick from axis tip to end-cap card edge
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(isLeft ? bx + cardW : bx, by + cardH / 2);
      ctx.strokeStyle = hexA(spec.color, 0.7);
      ctx.lineWidth = 1.2;
      ctx.stroke();

      rrect(ctx, bx, by, cardW, cardH, 0);
      ctx.fillStyle = pal.surface;
      ctx.globalAlpha = 0.94;
      ctx.fill();
      ctx.strokeStyle = spec.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.globalAlpha = 1;

      axisCardBoxes.push({ x: bx, y: by, w: cardW, h: cardH });

      ctx.fillStyle = spec.color;
      ctx.fillRect(bx + 1, by + 5, 3.5, cardH - 10);

      ctx.font = `${pal.weightBold || 700} 9.5px ${pal.fontSans}`;
      ctx.fillStyle = pal.text;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(fitText(ctx, spec.title, cardW - 16), bx + 9, by + 6);

      const totLoc = flist.reduce((s, f) => s + f.loc, 0);
      ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
      ctx.fillStyle = pal.textMeta;
      ctx.fillText(
        `${flist.length}f · ${fmtK(totLoc)} LOC · ${axisCrossCount[a]} loom`,
        bx + 9,
        by + 21
      );
    }

    // -------------------------------------------------------------------------
    // 5. Focused Hover Loom Arcs (Illuminates ALL Exact Incident Arcs!)
    // -------------------------------------------------------------------------
    const focusNbrs = new Set();
    const topNbrList = [];
    if (focusIdx != null && nodePos[focusIdx]) {
      focusNbrs.add(focusIdx);
      const pa = nodePos[focusIdx];

      const drawIncident = (list, isIn) => {
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          const oi = isIn ? e.f : e.t;
          const pb = nodePos[oi];
          if (!pb) continue;
          focusNbrs.add(oi);
          topNbrList.push({ pb, w: e.w, isIn });
          const isRisk =
            !!e.cyc ||
            (isLean &&
              (pa.f.st === "sorry" ||
                pb.f.st === "sorry" ||
                !!(pa.f.ax & 8) ||
                !!(pb.f.ax & 8))) ||
            (!isLean && (pa.f.st === "alert" || pb.f.st === "alert"));
          const col = isRisk ? "#dc2626" : isIn ? "#2563eb" : "#ea580c";
          const lw = Math.min(3.0, 1.3 + Math.log2(e.w + 1) * 0.35);

          if (pa.a === pb.a) {
            drawIntraArc(pa, pb, col, 0.88, lw);
          } else {
            const cp = loomControlPoint(isIn ? pb : pa, isIn ? pa : pb);
            ctx.beginPath();
            ctx.moveTo(pa.x, pa.y);
            ctx.quadraticCurveTo(cp.x, cp.y, pb.x, pb.y);
            ctx.strokeStyle = col;
            ctx.globalAlpha = 0.92;
            ctx.lineWidth = lw;
            ctx.stroke();
          }
        }
      };

      drawIncident(inE[focusIdx] || [], true);
      drawIncident(outE[focusIdx] || [], false);
      ctx.globalAlpha = 1;
    }

    // -------------------------------------------------------------------------
    // 6. Plot All File Beads Strictly on the 4 Axes
    // -------------------------------------------------------------------------
    for (let i = 0; i < allNodes.length; i++) {
      const p = allNodes[i];
      const isFocus = p.f.i === focusIdx;
      const isNbr = focusNbrs.has(p.f.i);
      const col = getFileColor(p.f, ds, state, pal);
      const dimmed = focusIdx != null && !isNbr;

      ctx.globalAlpha = dimmed ? 0.2 : 0.94;
      if (isFocus) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r + 6.5, 0, Math.PI * 2);
        ctx.fillStyle = hexA(col, 0.25);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, isFocus ? p.r + 3.2 : isNbr ? p.r + 1.1 : p.r, 0, Math.PI * 2);
      ctx.fillStyle = isFocus ? hoverFill(col, pal) : col;
      ctx.fill();

      if (isFocus || isNbr || (isLean && p.f.st === "sorry") || p.r >= 4.5) {
        ctx.strokeStyle = isFocus ? pal.text : pal.surface;
        ctx.lineWidth = isFocus ? 2.2 : 0.9;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // -------------------------------------------------------------------------
    // 7. Central Hub Medallion (Metric & Cross-Boundary Summary)
    // -------------------------------------------------------------------------
    ctx.beginPath();
    ctx.arc(cx, cy, r0 - 2, 0, Math.PI * 2);
    ctx.fillStyle = pal.surface;
    ctx.fill();
    ctx.strokeStyle = pal.borderStrong;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r0 - 6, 0, Math.PI * 2);
    ctx.strokeStyle = pal.borderSubtle;
    ctx.lineWidth = 0.8;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `${pal.weightMonoBold || 580} 13px ${pal.fontMono}`;
    ctx.fillStyle = pal.text;
    ctx.fillText(fmtK(crossEdges.length), cx, cy - 9);
    ctx.font = `${pal.weightMonoBold || 580} 7.5px ${pal.fontMono}`;
    ctx.fillStyle = pal.textMuted;
    ctx.fillText("LOOM ARCS", cx, cy + 4);
    ctx.font = `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`;
    ctx.fillStyle = riskCount > 0 ? "#dc2626" : "#16a34a";
    ctx.fillText(
      riskCount > 0
        ? isLean
          ? `${riskCount} SORRY`
          : ds.isDag
            ? `${riskCount} ALERT`
            : `${riskCount} CYC`
        : "CLEAN",
      cx,
      cy + 16
    );

    // -------------------------------------------------------------------------
    // 8. Collision-Free Callout Labels for Focused File & Top Connected Nodes
    // -------------------------------------------------------------------------
    const placer = createLabelPlacer();
    // Reserve central hub and all 4 axis telemetry cards from label collisions
    placer.tryPlace(cx - r0, cy - r0, r0 * 2, r0 * 2, 4);
    for (const cb of axisCardBoxes) placer.tryPlace(cb.x, cb.y, cb.w, cb.h, 4);

    if (focusIdx != null && nodePos[focusIdx]) {
      const fp = nodePos[focusIdx];
      topNbrList.sort((a, b) => b.w - a.w);
      const labelQueue = [{ p: fp, accent: getFileColor(fp.f, ds, state, pal) }].concat(
        topNbrList.slice(0, 6).map((x) => ({
          p: x.pb,
          accent: x.isIn ? "#2563eb" : "#ea580c",
        }))
      );
      for (const item of labelQueue) {
        const p = item.p;
        const lbl = stripExt(p.f.n);
        ctx.font = `${pal.weightBold || 700} 9px ${pal.fontSans}`;
        const tw = Math.min(132, ctx.measureText(lbl).width + 10);
        const th = 15;
        const lx = Math.max(12, Math.min(w - 12 - tw, p.x - tw / 2));
        const ly = p.y - p.r - th - 4 > 24 ? p.y - p.r - th - 4 : p.y + p.r + 4;
        if (!placer.tryPlace(lx, ly, tw, th, 3)) continue;
        rrect(ctx, lx, ly, tw, th, 0);
        ctx.fillStyle = pal.surface;
        ctx.globalAlpha = 0.94;
        ctx.fill();
        ctx.strokeStyle = item.accent;
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = pal.text;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(fitText(ctx, lbl, tw - 6), lx + tw / 2, ly + th / 2);
      }
    } else {
      // Resting state: label top 1–2 highest-degree landmark hubs per axis without collisions
      for (let a = 0; a < 4; a++) {
        const top = axisFiles[a]
          .slice()
          .sort((p, q) => q.in + q.out - (p.in + p.out) || q.loc - p.loc)
          .slice(0, 3);
        let axisPlaced = 0;
        for (const f of top) {
          if (axisPlaced >= 2) break;
          const p = nodePos[f.i];
          if (!p) continue;
          const lbl = stripExt(f.n);
          ctx.font = `${pal.weightBold || 700} 8.5px ${pal.fontSans}`;
          const tw = Math.min(110, ctx.measureText(lbl).width + 8);
          const th = 14;
          const lx = Math.max(12, Math.min(w - 12 - tw, p.x - tw / 2));
          const ly = p.y - p.r - th - 4 > 26 ? p.y - p.r - th - 4 : p.y + p.r + 4;
          if (!placer.tryPlace(lx, ly, tw, th, 4)) continue;
          axisPlaced++;
          rrect(ctx, lx, ly, tw, th, 0);
          ctx.fillStyle = pal.surface;
          ctx.globalAlpha = 0.88;
          ctx.fill();
          ctx.strokeStyle = hexA(axisSpecs[a].color, 0.65);
          ctx.lineWidth = 0.9;
          ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.fillStyle = pal.text;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(fitText(ctx, lbl, tw - 6), lx + tw / 2, ly + th / 2);
        }
      }
    }

    return {
      hitTest(mx, my) {
        let best = null,
          bestD = 12;
        for (let i = allNodes.length - 1; i >= 0; i--) {
          const p = allNodes[i];
          const d = Math.hypot(mx - p.x, my - p.y);
          if (d < Math.min(bestD, p.r + 5.5)) {
            bestD = d;
            best = p;
          }
        }
        if (!best) return null;
        const f = best.f;
        const spec = axisSpecs[best.a];
        let crossIn = 0,
          crossOut = 0;
        for (const e of inE[f.i] || []) {
          if (nodePos[e.f] && nodePos[e.f].a !== best.a) crossIn++;
        }
        for (const e of outE[f.i] || []) {
          if (nodePos[e.t] && nodePos[e.t].a !== best.a) crossOut++;
        }
        const extra =
          `Axis: <b style="color:${safeCssColor(spec.color, "currentColor")}">${escHtml(spec.title)}</b> · ` +
          `Radial: <b>${useTopo ? "L" + f.l : "log₁₀=" + Math.log10(f.loc + 1).toFixed(2)}</b> · ` +
          `Cross-axis loom: <b>↓${crossIn} / ↑${crossOut}</b>`;
        return {
          id: `hv:${f.i}`,
          idx: f.i,
          anchor: { x: best.x - best.r - 3, y: best.y - best.r - 3, w: (best.r + 3) * 2, h: (best.r + 3) * 2 },
          tip: enrichTip(f, ds, extra, pal),
        };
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

  // ===========================================================================
  // PLATE 01: LIVING CODERIVER — REPOSITORY EVOLUTION & COMPOSITION STREAMGRAPH
  // Standalone ThemeRiver / Streamgraph storyline powered by window.CodeRiver:
  //   - 4 storytelling axes: Categories | Subsystems | Languages | Entities
  //   - 3 layout modes: Silhouette (ThemeRiver) | Wiggle (Streamgraph) | Stacked
  //   - Bottom activity velocity bars (file births + edits per bucket)
  //   - Deconflicted peak-burst & frontier milestones
  //   - Click any stream or legend swatch to solo/unsolo; drag anywhere to scrub
  //     the global TIMELINE playhead across all 14 Atlas plates!
  // ===========================================================================
  const RIVER_FALLBACK_COLORS = [
    ["#db7837", "#fda774"],
    ["#0285d5", "#5caef3"],
    ["#3a8870", "#5bb99c"],
    ["#8367f2", "#a89bff"],
    ["#d58239", "#ee9b57"],
    ["#00999c", "#00c6ca"],
    ["#9b5bb7", "#bf89d7"],
    ["#6d767e", "#a4acb7"],
  ];

  const DEFAULT_CAT_COLORS_LIGHT = {
    code: "#3a8870",
    test: "#695eba",
    doc: "#0070b6",
    data: "#d58239",
    other: "#6d767e",
  };
  const DEFAULT_CAT_COLORS_DARK = {
    code: "#5bb99c",
    test: "#9e96f8",
    doc: "#2c98eb",
    data: "#ee9b57",
    other: "#a4acb7",
  };
  const DEFAULT_ENTITY_LABELS = [
    "Types / Classes",
    "Functions / Defs",
    "Methods / Fields",
    "Imports / Modules",
    "Theorems / Sorrys",
    "Axioms",
  ];
  const DEFAULT_ENTITY_COLORS_LIGHT = [
    "#6b35b6",
    "#b92733",
    "#245d8f",
    "#a1550b",
    "#267842",
    "#626a71",
  ];
  const DEFAULT_ENTITY_COLORS_DARK = [
    "#b99ff5",
    "#f1807d",
    "#81bbf2",
    "#f7ac77",
    "#85da9a",
    "#a4acb7",
  ];

  function resolveCodeRiver() {
    if (global && global.CodeRiver && typeof global.CodeRiver.renderRiver === "function") {
      return global.CodeRiver;
    }
    if (typeof window !== "undefined" && window && window.CodeRiver && typeof window.CodeRiver.renderRiver === "function") {
      return window.CodeRiver;
    }
    if (typeof globalThis !== "undefined" && globalThis && globalThis.CodeRiver && typeof globalThis.CodeRiver.renderRiver === "function") {
      return globalThis.CodeRiver;
    }
    if (typeof require === "function") {
      try {
        const cr = require("./code_river.js");
        if (cr && typeof cr.renderRiver === "function") return cr;
      } catch (_err) {
        // Standalone fallback when code_river.js is unavailable
      }
    }
    return null;
  }

  function isRiverCatActive(f, state) {
    const ac = state && (state.activeCats || state.cats);
    if (!ac) return true;
    if (ac instanceof Set) return ac.has(f.cat);
    if (Array.isArray(ac)) return ac.includes(f.cat);
    if (typeof ac === "object") return f.cat in ac ? !!ac[f.cat] : true;
    return true;
  }

  function getRiverPlayheadT(state) {
    if (state && state.timeCutoff != null && Number.isFinite(Number(state.timeCutoff))) {
      return clamp01(Number(state.timeCutoff));
    }
    return getTimeT(state);
  }

  function fmtRiverBucketLabel(tk, minTs, spanSec) {
    const ts = minTs + clamp01(tk) * Math.max(1, spanSec);
    const d = new Date(ts * 1000);
    if (Number.isNaN(d.getTime())) return `${Math.round(tk * 100)}%`;
    const m = MONTHS[d.getUTCMonth()];
    const day = d.getUTCDate();
    const yr = d.getUTCFullYear();
    const spanDays = spanSec / 86400;
    if (spanDays > 365) {
      return `${m} '${String(yr).slice(-2)}`;
    }
    if (spanDays > 14) {
      const startYr = new Date(minTs * 1000).getUTCFullYear();
      const endYr = new Date((minTs + spanSec) * 1000).getUTCFullYear();
      return startYr !== endYr ? `${m} ${day} '${String(yr).slice(-2)}` : `${m} ${day}`;
    }
    const hh = String(d.getUTCHours()).padStart(2, "0");
    const mm = String(d.getUTCMinutes()).padStart(2, "0");
    if (spanDays > 1) return `${m} ${day} ${hh}h`;
    return `${hh}:${mm}`;
  }

  function countDocHeadings(f) {
    if (!f || !Array.isArray(f.doc) || f.doc.length === 0) return 0;
    let explicitHeadings = 0;
    let hasTypedBlocks = false;
    for (let i = 0; i < f.doc.length; i++) {
      const blk = f.doc[i];
      if (Array.isArray(blk) && typeof blk[0] === "number") {
        hasTypedBlocks = true;
        if (blk[0] === 0 || blk[0] === 1 || blk[0] === 2) explicitHeadings++;
      }
    }
    if (explicitHeadings > 0) return explicitHeadings;
    return hasTypedBlocks ? Math.max(1, Math.round(f.doc.length * 0.25)) : f.doc.length;
  }

  function tallyFileEntityKinds(f, maxKinds) {
    const out = new Array(maxKinds).fill(0);
    let hasKc = false;
    if (Array.isArray(f.kc)) {
      for (let c = 0; c < f.kc.length && c < maxKinds; c++) {
        const v = Number(f.kc[c]) || 0;
        if (v > 0) {
          out[c] = v;
          hasKc = true;
        }
      }
    }
    if (!hasKc && Array.isArray(f.syms) && f.syms.length > 0) {
      for (let i = 0; i < f.syms.length; i++) {
        const sym = f.syms[i];
        const code = Array.isArray(sym) ? Math.floor(Number(sym[0]) || 0) : 0;
        const clamped = Math.max(0, Math.min(maxKinds - 1, code));
        out[clamped] += 1;
      }
      hasKc = true;
    }
    if (!hasKc && (Number(f.sc) || 0) > 0) {
      const targetIdx = Math.min(2, maxKinds - 1);
      out[targetIdx] = Number(f.sc) || 0;
    }
    return out;
  }

  function renderCodeRiverFallback(ctx, rect, cfg) {
    const pal = cfg.pal || {};
    const series = cfg.series || [];
    const labels = cfg.labels || [];
    const N = labels.length;
    const S = series.length;
    const padL = 14;
    const padR = 14;
    const padT = 18;
    const padB = 26;
    const rx = rect.x + padL;
    const ry = rect.y + padT;
    const rw = Math.max(1, rect.w - padL - padR);
    const rh = Math.max(1, rect.h - padT - padB);
    const scrubRect = { x: rx, y: ry, w: rw, h: rh };

    if (S === 0 || N === 0) {
      return { layout: { S: 0, N: 0 }, plotRect: scrubRect, scrubRect, hitTest: () => null };
    }

    const totals = new Float64Array(N);
    let maxTot = 1;
    for (let t = 0; t < N; t++) {
      let sum = 0;
      for (let s = 0; s < S; s++) sum += Math.max(0, Number(series[s].values[t]) || 0);
      totals[t] = sum;
      if (sum > maxTot) maxTot = sum;
    }

    const mode = cfg.mode || "silhouette";
    const xs = new Float64Array(N);
    for (let t = 0; t < N; t++) xs[t] = N === 1 ? rx + rw * 0.5 : rx + (t / (N - 1)) * rw;

    const screenY0 = [];
    const screenY1 = [];
    for (let s = 0; s < S; s++) {
      screenY0.push(new Float64Array(N));
      screenY1.push(new Float64Array(N));
    }
    for (let t = 0; t < N; t++) {
      const totH = (totals[t] / maxTot) * (rh * 0.9);
      let cy = mode === "stacked" ? ry + rh : ry + rh * 0.5 + totH * 0.5;
      for (let s = 0; s < S; s++) {
        const v = Math.max(0, Number(series[s].values[t]) || 0);
        const sh = (v / maxTot) * (rh * 0.9);
        screenY0[s][t] = cy;
        cy -= sh;
        screenY1[s][t] = cy;
      }
    }

    for (let s = 0; s < S; s++) {
      const sr = series[s];
      const isSolo = cfg.soloId != null && sr.id === cfg.soloId;
      const isDim = (cfg.soloId != null && !isSolo) || (cfg.soloId == null && cfg.hoverSeries != null && cfg.hoverSeries !== s);
      const col = pal.isDark && sr.dark ? sr.dark : sr.color;
      ctx.beginPath();
      ctx.moveTo(xs[0], screenY1[s][0]);
      for (let t = 1; t < N; t++) ctx.lineTo(xs[t], screenY1[s][t]);
      for (let t = N - 1; t >= 0; t--) ctx.lineTo(xs[t], screenY0[s][t]);
      ctx.closePath();
      ctx.fillStyle = hexA(col, isDim ? 0.16 : isSolo || cfg.hoverSeries === s ? 0.92 : 0.78);
      ctx.fill();
      ctx.strokeStyle = pal.surface || "#ffffff";
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }

    if (typeof cfg.playheadT === "number" && cfg.playheadT >= 0 && cfg.playheadT <= 1) {
      const px = rx + cfg.playheadT * rw;
      ctx.strokeStyle = pal.accent || "#1474b8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, ry);
      ctx.lineTo(px, ry + rh);
      ctx.stroke();
    }

    ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
    ctx.fillStyle = pal.textMuted;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillText(String(labels[0] || ""), rx, ry + rh + 6);
    if (N > 1) {
      ctx.textAlign = "right";
      ctx.fillText(String(labels[N - 1] || ""), rx + rw, ry + rh + 6);
    }

    return {
      layout: { S, N, mode },
      plotRect: scrubRect,
      scrubRect,
      hitTest(mx, my) {
        if (mx < rx - 6 || mx > rx + rw + 6 || my < ry - 6 || my > ry + rh + 6) return null;
        const frac = clamp01((mx - rx) / Math.max(1, rw));
        const t = Math.min(N - 1, Math.max(0, Math.round(frac * (N - 1))));
        let hitS = null;
        for (let s = 0; s < S; s++) {
          if (my >= screenY1[s][t] - 1 && my <= screenY0[s][t] + 1) {
            hitS = s;
            break;
          }
        }
        const tot = totals[t] || 0;
        const rows = series
          .map((sr, si) => ({
            id: sr.id,
            label: sr.label,
            color: pal.isDark && sr.dark ? sr.dark : sr.color,
            value: Math.max(0, Number(sr.values[t]) || 0),
            pct: tot > 0 ? Number((((Math.max(0, Number(sr.values[t]) || 0)) / tot) * 100).toFixed(1)) : 0,
            isHovered: si === hitS,
          }))
          .filter((r) => r.value > 0)
          .sort((a, b) => b.value - a.value);
        const label = String(labels[t] || `Slice #${t + 1}`);
        return {
          id: `atlas-code-river:t:${t}:s:${hitS != null ? hitS : -1}`,
          bucketIdx: t,
          seriesIdx: hitS,
          seriesId: hitS != null ? series[hitS].id : null,
          scrubT: N > 1 ? t / (N - 1) : 1,
          anchor: { x: xs[t] - 6, y: ry, w: 12, h: rh },
          structuredTip: { bucketIdx: t, label, total: tot, rows, prValue: null, shockwave: null },
          tip: {
            title: `${label}${hitS != null ? ` · ${series[hitS].label}` : ""}`,
            path: `Total: ${tot.toLocaleString()}${cfg.unit ? " " + cfg.unit : ""} · Click a stream to solo, drag to scrub`,
            html: rows
              .map(
                (r) =>
                  `<div><span style="color:${safeCssColor(r.color, "currentColor")}">■</span> ${escHtml(r.label)}: <b>${r.value.toLocaleString()}</b> (${r.pct.toFixed(1)}%)</div>`
              )
              .join(""),
          },
        };
      },
    };
  }

  A.code_river = function renderAtlasCodeRiver(ctx, w, h, ds, state, pal) {
    const st = state || {};
    const axis =
      st.riverAxis === "subsystems" ||
      st.riverAxis === "languages" ||
      st.riverAxis === "entities"
        ? st.riverAxis
        : "categories";
    const mode =
      st.riverMode === "wiggle" || st.riverMode === "stacked" || st.riverMode === "normalized"
        ? st.riverMode
        : "silhouette";
    const playheadT = getRiverPlayheadT(st);
    const soloId = st.riverSoloId || null;

    ctx.fillStyle = pal.surface;
    ctx.fillRect(0, 0, w, h);

    const allFiles = Array.isArray(ds && ds.files) ? ds.files : [];
    const activeFiles = [];
    for (let i = 0; i < allFiles.length; i++) {
      if (isRiverCatActive(allFiles[i], st)) activeFiles.push(allFiles[i]);
    }

    if (activeFiles.length === 0) {
      drawEmptyNotice(
        ctx,
        w,
        h,
        pal,
        "No files match the active category filter — enable a category to inspect the Living CodeRiver."
      );
      return {
        hitTest: () => null,
        scrubToX: () => playheadT,
        onClick: () => false,
        onDrag: () => false,
        scrubRect: { x: 0, y: 0, w: Math.max(1, w), h: Math.max(1, h) },
      };
    }

    // 1. Chronological bucketing (N = 14..22) with graceful degenerate 0-span distribution
    const span = (ds && ds.timeSpan) || { minTs: 0, maxTs: 0 };
    const minTs = Number(span.minTs) || 0;
    const maxTs = Number(span.maxTs) || 0;
    const spanSec = Math.max(0, maxTs - minTs);

    const normTime = (raw, fb) => {
      const v = Number(raw);
      if (!Number.isFinite(v)) return fb;
      if (v >= 0 && v <= 1.0001) return clamp01(v);
      if (spanSec > 0 && v >= minTs - 1 && v <= maxTs + 1) return clamp01((v - minTs) / spanSec);
      return clamp01(v);
    };

    let minBt = Infinity;
    let maxBt = -Infinity;
    let minL = Infinity;
    let maxL = -Infinity;
    for (let i = 0; i < activeFiles.length; i++) {
      const f = activeFiles[i];
      const bt = normTime(f.bt, 0);
      if (bt < minBt) minBt = bt;
      if (bt > maxBt) maxBt = bt;
      const lv = Number(f.l) || 0;
      if (lv < minL) minL = lv;
      if (lv > maxL) maxL = lv;
    }

    const hasTimeSpread = spanSec > 60 && maxBt - minBt > 1e-4;
    const hasDepthSpread = maxL > minL;
    const N = Math.max(
      14,
      Math.min(22, activeFiles.length >= 240 ? 20 : activeFiles.length >= 60 ? 18 : 16)
    );

    const records = new Array(activeFiles.length);
    if (hasTimeSpread) {
      for (let i = 0; i < activeFiles.length; i++) {
        const f = activeFiles[i];
        const bt = normTime(f.bt, 0);
        const mt = Math.max(bt, normTime(f.mt, bt));
        records[i] = { f, bt, mt };
      }
    } else {
      // Degenerate 0-span repo: distribute smoothly across topological depth or deterministic file order
      const ordered = activeFiles.slice().sort((a, b) => {
        if (hasDepthSpread && (Number(a.l) || 0) !== (Number(b.l) || 0)) {
          return (Number(a.l) || 0) - (Number(b.l) || 0);
        }
        const ga = String(a.g || a.sub || "");
        const gb = String(b.g || b.sub || "");
        if (ga !== gb) return ga < gb ? -1 : 1;
        const pa = String(a.p || a.n || "");
        const pb = String(b.p || b.n || "");
        return pa < pb ? -1 : pa > pb ? 1 : 0;
      });
      const denom = Math.max(1, ordered.length - 1);
      for (let i = 0; i < ordered.length; i++) {
        const pos = ordered.length === 1 ? 0 : i / denom;
        records[i] = { f: ordered[i], bt: pos, mt: Math.min(1, pos + 0.08) };
      }
    }

    records.sort((a, b) => a.bt - b.bt);

    const labels = new Array(N);
    for (let k = 0; k < N; k++) {
      const tk = N > 1 ? k / (N - 1) : 1;
      if (hasTimeSpread) {
        labels[k] = fmtRiverBucketLabel(tk, minTs, spanSec);
      } else if (hasDepthSpread) {
        const sampleIdx = Math.min(records.length - 1, Math.round(tk * (records.length - 1)));
        labels[k] = `L${Number(records[sampleIdx].f.l) || 0}`;
      } else {
        labels[k] = `${Math.round(tk * 100)}%`;
      }
    }

    // 2. Build Series & Activity Velocity Bars for the selected axis
    const activityBars = new Array(N).fill(0);
    const cumFiles = new Array(N).fill(0);
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      const bi = Math.min(N - 1, Math.max(0, Math.round(r.bt * (N - 1))));
      const mi = Math.min(N - 1, Math.max(0, Math.round(r.mt * (N - 1))));
      activityBars[bi] += 1;
      if (mi !== bi || (Number(r.f.cm) || 0) > 1) {
        activityBars[mi] += 1;
      }
    }
    {
      let ptr = 0;
      for (let k = 0; k < N; k++) {
        const tk = N > 1 ? k / (N - 1) : 1;
        while (ptr < records.length && records[ptr].bt <= tk + 1e-6) ptr++;
        cumFiles[k] = ptr;
      }
    }

    let series = [];
    let unit = "LOC";

    const buildCumulativeFromBuckets = (entries) => {
      for (let e = 0; e < entries.length; e++) {
        const item = entries[e];
        const sorted = item.recs.slice().sort((a, b) => a.bt - b.bt);
        const vals = new Array(N);
        let ptr = 0;
        let acc = 0;
        for (let k = 0; k < N; k++) {
          const tk = N > 1 ? k / (N - 1) : 1;
          while (ptr < sorted.length && sorted[ptr].bt <= tk + 1e-6) {
            acc += sorted[ptr].weight;
            ptr++;
          }
          vals[k] = acc;
        }
        item.values = vals;
      }
      return entries.map((item) => ({
        id: item.id,
        label: item.label,
        short: item.short || item.label,
        color: item.color,
        dark: item.dark,
        values: item.values,
      }));
    };

    if (axis === "categories") {
      unit = "LOC";
      const catMeta = (ds && ds.catMeta) || {};
      const byCat = new Map();
      for (const c of CAT_ORDER) byCat.set(c, []);
      for (let i = 0; i < records.length; i++) {
        const r = records[i];
        const cat = byCat.has(r.f.cat) ? r.f.cat : "other";
        byCat.get(cat).push({ bt: r.bt, weight: Math.max(1, Number(r.f.loc) || 1) });
      }
      const entries = [];
      for (const cat of CAT_ORDER) {
        const list = byCat.get(cat);
        if (!list || list.length === 0) continue;
        const meta = catMeta[cat] || {};
        const lightCol =
          (ds && ds.catColors && ds.catColors[cat]) ||
          meta.color ||
          DEFAULT_CAT_COLORS_LIGHT[cat] ||
          "#6d767e";
        const darkCol =
          (ds && ds.catColorsDark && ds.catColorsDark[cat]) ||
          meta.dark ||
          DEFAULT_CAT_COLORS_DARK[cat] ||
          lightCol;
        entries.push({
          id: `cat:${cat}`,
          label: meta.label || CAT_LABELS[cat] || cat,
          short: meta.short || CAT_LABELS[cat] || cat,
          color: lightCol,
          dark: darkCol,
          recs: list,
        });
      }
      series = buildCumulativeFromBuckets(entries);
    } else if (axis === "subsystems") {
      unit = "LOC";
      const groupMap = (ds && (ds.groups || ds.subsystems)) || {};
      const bySub = new Map();
      for (let i = 0; i < records.length; i++) {
        const r = records[i];
        const key = String(r.f.g || r.f.sub || "root");
        let bucket = bySub.get(key);
        if (!bucket) {
          bucket = { key, total: 0, recs: [] };
          bySub.set(key, bucket);
        }
        const loc = Math.max(1, Number(r.f.loc) || 1);
        bucket.total += loc;
        bucket.recs.push({ bt: r.bt, weight: loc });
      }
      const ranked = Array.from(bySub.values()).sort(
        (a, b) => b.total - a.total || (a.key < b.key ? -1 : 1)
      );
      const top = ranked.slice(0, 7);
      const tail = ranked.slice(7);
      const entries = top.map((b, idx) => {
        const gm = groupMap[b.key] || {};
        const pair = RIVER_FALLBACK_COLORS[idx % RIVER_FALLBACK_COLORS.length];
        const col = gm.color || pair[0];
        const darkCol = gm.dark || gm.color || pair[1];
        const lbl = shortGroupLabel(gm.label || b.key);
        return {
          id: `sub:${b.key}`,
          label: lbl,
          short: lbl.slice(0, 14),
          color: col,
          dark: darkCol,
          recs: b.recs,
        };
      });
      if (tail.length > 0) {
        const restRecs = [];
        for (let i = 0; i < tail.length; i++) {
          for (let j = 0; j < tail[i].recs.length; j++) restRecs.push(tail[i].recs[j]);
        }
        entries.push({
          id: "sub:_other",
          label: "Other",
          short: "Other",
          color: "#6d767e",
          dark: "#a4acb7",
          recs: restRecs,
        });
      }
      series = buildCumulativeFromBuckets(entries);
    } else if (axis === "languages") {
      unit = "LOC";
      const ftPal = (ds && ds.ftPalette) || {};
      const byFam = new Map();
      for (let i = 0; i < records.length; i++) {
        const r = records[i];
        const key = String(r.f.fam || r.f.ft || "other");
        let bucket = byFam.get(key);
        if (!bucket) {
          bucket = { key, total: 0, recs: [] };
          byFam.set(key, bucket);
        }
        const loc = Math.max(1, Number(r.f.loc) || 1);
        bucket.total += loc;
        bucket.recs.push({ bt: r.bt, weight: loc });
      }
      const ranked = Array.from(byFam.values()).sort(
        (a, b) => b.total - a.total || (a.key < b.key ? -1 : 1)
      );
      const top = ranked.slice(0, 7);
      const tail = ranked.slice(7);
      const entries = top.map((b, idx) => {
        const fm = ftPal[b.key] || {};
        const pair = RIVER_FALLBACK_COLORS[idx % RIVER_FALLBACK_COLORS.length];
        const lightCol = fm.light || fm.color || pair[0];
        const darkCol = fm.dark || lightCol || pair[1];
        const lbl = fm.label || b.key;
        return {
          id: `lang:${b.key}`,
          label: lbl,
          short: lbl.slice(0, 14),
          color: lightCol,
          dark: darkCol,
          recs: b.recs,
        };
      });
      if (tail.length > 0) {
        const restRecs = [];
        for (let i = 0; i < tail.length; i++) {
          for (let j = 0; j < tail[i].recs.length; j++) restRecs.push(tail[i].recs[j]);
        }
        entries.push({
          id: "lang:_other",
          label: "Other",
          short: "Other",
          color: "#6d767e",
          dark: "#a4acb7",
          recs: restRecs,
        });
      }
      series = buildCumulativeFromBuckets(entries);
    } else {
      // axis === "entities": parsed symbol kinds (f.kc / f.syms) + f.doc headings
      unit = "entities";
      const kLabels =
        Array.isArray(ds && ds.kindLabels) && ds.kindLabels.length > 0
          ? ds.kindLabels
          : DEFAULT_ENTITY_LABELS;
      const kLight =
        Array.isArray(ds && ds.kindColors) && ds.kindColors.length > 0
          ? ds.kindColors
          : DEFAULT_ENTITY_COLORS_LIGHT;
      const kDark =
        Array.isArray(ds && ds.kindColorsDark) && ds.kindColorsDark.length > 0
          ? ds.kindColorsDark
          : DEFAULT_ENTITY_COLORS_DARK;
      const numKinds = Math.max(5, kLabels.length);
      const kindRecs = Array.from({ length: numKinds }, () => []);
      const docRecs = [];

      for (let i = 0; i < records.length; i++) {
        const r = records[i];
        const counts = tallyFileEntityKinds(r.f, numKinds);
        for (let c = 0; c < numKinds; c++) {
          if (counts[c] > 0) kindRecs[c].push({ bt: r.bt, weight: counts[c] });
        }
        const dh = countDocHeadings(r.f);
        if (dh > 0) docRecs.push({ bt: r.bt, weight: dh });
      }

      const entries = [];
      for (let c = 0; c < numKinds; c++) {
        if (kindRecs[c].length === 0) continue;
        const lbl = kLabels[c] || DEFAULT_ENTITY_LABELS[c] || `Kind ${c}`;
        const lightCol = kLight[c] || DEFAULT_ENTITY_COLORS_LIGHT[c % DEFAULT_ENTITY_COLORS_LIGHT.length];
        const darkCol = kDark[c] || lightCol;
        entries.push({
          id: `ent:${c}`,
          label: lbl,
          short: lbl.split("/")[0].trim().slice(0, 14),
          color: lightCol,
          dark: darkCol,
          recs: kindRecs[c],
        });
      }
      if (docRecs.length > 0) {
        const docLight = (ds && ds.catColors && ds.catColors.doc) || DEFAULT_CAT_COLORS_LIGHT.doc;
        const docDark = (ds && ds.catColorsDark && ds.catColorsDark.doc) || DEFAULT_CAT_COLORS_DARK.doc;
        entries.push({
          id: "ent:doc_headings",
          label: "Doc Headings",
          short: "Doc Headings",
          color: docLight,
          dark: docDark,
          recs: docRecs,
        });
      }
      if (entries.length === 0) {
        // Fallback when a repo has zero extracted symbols/headings: count files so river never renders empty
        unit = "files";
        entries.push({
          id: "ent:files",
          label: "Files",
          short: "Files",
          color: (ds && ds.catColors && ds.catColors.code) || DEFAULT_CAT_COLORS_LIGHT.code,
          dark: (ds && ds.catColorsDark && ds.catColorsDark.code) || DEFAULT_CAT_COLORS_DARK.code,
          recs: records.map((r) => ({ bt: r.bt, weight: 1 })),
        });
      }
      series = buildCumulativeFromBuckets(entries);
    }

    // 3. Data-driven deconflicted milestones (up to 2 crisp pins)
    const milestones = [];
    if (N >= 6) {
      let peakIdx = -1;
      let peakVal = 0;
      for (let k = 1; k < N; k++) {
        if (activityBars[k] > peakVal) {
          peakVal = activityBars[k];
          peakIdx = k;
        }
      }
      if (peakIdx > 0 && peakVal >= 2) {
        milestones.push({ idx: peakIdx, label: `Peak Burst (${peakVal}f)`, kind: "peak" });
      }
      if (isLeanDataset(ds)) {
        let sorryIdx = -1;
        for (let i = 0; i < records.length; i++) {
          if (records[i].f.st === "sorry") {
            const bi = Math.min(N - 1, Math.max(0, Math.round(records[i].bt * (N - 1))));
            if (sorryIdx < 0 || bi < sorryIdx) sorryIdx = bi;
          }
        }
        if (sorryIdx >= 0 && sorryIdx !== peakIdx) {
          milestones.push({ idx: sorryIdx, label: "Sorry Frontier", kind: "highlight" });
        }
      } else {
        const halfTarget = Math.ceil(records.length * 0.5);
        let halfIdx = -1;
        for (let k = 1; k < N - 1; k++) {
          if (cumFiles[k] >= halfTarget) {
            halfIdx = k;
            break;
          }
        }
        if (halfIdx > 0 && Math.abs(halfIdx - peakIdx) >= 2) {
          milestones.push({ idx: halfIdx, label: "50% Repo Mass", kind: "milestone" });
        }
      }
    }

    // 4. Top Live KPI Header Strip (0..24px) & Interactive Legend Strip (24..46px)
    const hudH = 24;
    const legH = 22;
    const padX = 14;

    ctx.fillStyle = pal.bandB;
    ctx.fillRect(0, 0, w, hudH);
    ctx.strokeStyle = pal.borderSubtle;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, hudH);
    ctx.lineTo(w, hudH);
    ctx.stroke();

    const pIdx = Math.min(N - 1, Math.max(0, Math.round(playheadT * (N - 1))));
    let totAtPlayhead = 0;
    for (let s = 0; s < series.length; s++) {
      totAtPlayhead += Number(series[s].values[pIdx]) || 0;
    }
    const axisName =
      axis === "categories"
        ? "CATEGORIES"
        : axis === "subsystems"
          ? "SUBSYSTEMS"
          : axis === "languages"
            ? "LANGUAGES"
            : "ENTITIES";
    const modeLabel =
      mode === "normalized"
        ? "100% SHARE"
        : mode === "silhouette"
          ? "STREAM"
          : mode.toUpperCase();
    const rightTag = hasTimeSpread
      ? `${axisName} · ${modeLabel}`
      : hasDepthSpread
        ? `${axisName} · DEPTH ORDER`
        : `${axisName} · SNAPSHOT ORDER`;

    ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
    const rightTagW = ctx.measureText(rightTag).width;
    ctx.fillStyle = pal.textMuted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(rightTag, w - padX, hudH * 0.5);

    const soloSeries = soloId ? series.find((sr) => sr.id === soloId) : null;
    const dateTag = hasTimeSpread ? fmtDateAt(playheadT, ds, false) : labels[pIdx] || "100%";
    const leftHud =
      `CODERIVER · ${dateTag} (${Math.round(playheadT * 100)}%)  ·  ` +
      `${cumFiles[pIdx].toLocaleString()}/${activeFiles.length.toLocaleString()} files  ·  ` +
      `${fmtK(totAtPlayhead)} ${unit}` +
      (soloSeries ? `  ·  SOLO: ${soloSeries.label}` : "");
    ctx.fillStyle = soloSeries ? pal.accent : pal.text;
    ctx.textAlign = "left";
    ctx.fillText(fitText(ctx, leftHud, Math.max(120, w - padX * 2 - rightTagW - 14)), padX, hudH * 0.5);

    // Interactive stream legend swatches (click to solo/unsolo!)
    let clearSoloHit = null;
    let maxLegRight = w - padX;
    if (soloSeries) {
      const clearTxt = "✕ Clear Solo";
      ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
      const cw = ctx.measureText(clearTxt).width + 12;
      const cx = w - padX - cw;
      const cy = hudH + 3;
      const ch = 16;
      rrect(ctx, cx, cy, cw, ch, 2);
      ctx.fillStyle = pal.accentSoft;
      ctx.fill();
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = pal.accent;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(clearTxt, cx + cw * 0.5, cy + ch * 0.5);
      clearSoloHit = { x: cx, y: cy, w: cw, h: ch };
      maxLegRight = cx - 8;
    }

    const legHits = [];
    let lx = padX;
    const ly = hudH + legH * 0.5;
    for (let s = 0; s < series.length; s++) {
      const sr = series[s];
      const isSolo = soloId != null && sr.id === soloId;
      const isHov = st.hoverSeries === s;
      const wt = isSolo || isHov ? (pal.weightBold || 700) : (pal.weightMedium || 550);
      ctx.font = `${wt} 10px ${pal.fontSans}`;
      const lbl = sr.short || sr.label;
      const tw = ctx.measureText(lbl).width + 18;
      if (lx + tw > maxLegRight) break;
      const col = pal.isDark && sr.dark ? sr.dark : sr.color;
      if (isSolo || isHov) {
        ctx.fillStyle = isSolo ? pal.accentSoft : pal.bandA;
        ctx.fillRect(lx - 3, hudH + 2, tw + 2, 18);
        ctx.strokeStyle = isSolo ? pal.accent : pal.borderStrong;
        ctx.lineWidth = 1;
        ctx.strokeRect(lx - 3, hudH + 2, tw + 2, 18);
      }
      ctx.fillStyle = col;
      ctx.fillRect(lx, ly - 4, 8, 8);
      ctx.fillStyle = isSolo ? pal.text : pal.textMeta;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(lbl, lx + 12, ly);
      legHits.push({ x: lx - 3, y: hudH + 2, w: tw + 2, h: 18, seriesIdx: s, seriesId: sr.id, sr });
      lx += tw + 8;
    }

    // 5. Render Main CodeRiver Engine (with clean fallback if CodeRiver is absent)
    const riverRect = {
      x: 4,
      y: hudH + legH + 2,
      w: Math.max(40, w - 8),
      h: Math.max(120, h - hudH - legH - 6),
    };
    const riverConfig = {
      labels,
      series,
      mode,
      labelValueMode: "last",
      unit,
      pal,
      soloId,
      hoverBucket: st.hoverBucket != null ? st.hoverBucket : null,
      hoverSeries: st.hoverSeries != null ? st.hoverSeries : null,
      playheadT,
      enclosingId: "atlas-code-river",
      overlays: {
        prBars: {
          values: activityBars,
          label: hasTimeSpread ? "File Births + Edits" : "Files / Slice",
          unit: "",
          title: hasTimeSpread ? "File Births + Edits" : "Files / Slice",
          color: pal.accent,
        },
        milestones: milestones.length > 0 ? milestones : null,
      },
    };

    const CR = resolveCodeRiver();
    const ctrl = CR
      ? CR.renderRiver(ctx, riverRect, riverConfig)
      : renderCodeRiverFallback(ctx, riverRect, riverConfig);

    const scrubRect = ctrl.scrubRect || ctrl.plotRect || riverRect;
    const scrubToX = (x) => {
      const nextT = clamp01((x - scrubRect.x) / Math.max(1, scrubRect.w));
      if (state) {
        state.timeT = nextT;
        if ("timeCutoff" in state) state.timeCutoff = nextT;
      }
      return nextT;
    };

    return {
      layout: ctrl.layout,
      plotRect: ctrl.plotRect || scrubRect,
      scrubRect,
      scrubToX,
      hitTest(mx, my) {
        if (
          clearSoloHit &&
          mx >= clearSoloHit.x &&
          mx <= clearSoloHit.x + clearSoloHit.w &&
          my >= clearSoloHit.y &&
          my <= clearSoloHit.y + clearSoloHit.h
        ) {
          return {
            id: "atlas-code-river:clear-solo",
            isClearSolo: true,
            anchor: { ...clearSoloHit },
            tip: {
              title: "Clear Solo Stream",
              path: "Restore all CodeRiver streams",
              html: `Currently isolating <b>${escHtml(soloSeries ? soloSeries.label : "")}</b>. Click to show every stream.`,
            },
          };
        }
        for (let i = 0; i < legHits.length; i++) {
          const lh = legHits[i];
          if (mx >= lh.x && mx <= lh.x + lh.w && my >= lh.y && my <= lh.y + lh.h) {
            const latestVal = Number(lh.sr.values[N - 1]) || 0;
            const atPlayheadVal = Number(lh.sr.values[pIdx]) || 0;
            const isSolo = soloId === lh.seriesId;
            return {
              id: `atlas-code-river:leg:${lh.seriesId}`,
              bucketIdx: null,
              seriesIdx: lh.seriesIdx,
              seriesId: lh.seriesId,
              isLegend: true,
              anchor: { x: lh.x, y: lh.y, w: lh.w, h: lh.h },
              tip: {
                title: lh.sr.label,
                path: isSolo ? "Click to unsolo and show all streams" : "Click to solo this stream",
                html:
                  `At playhead (${escHtml(dateTag)}): <b>${atPlayheadVal.toLocaleString()}</b> ${escHtml(unit)}<br/>` +
                  `Latest total: <b>${latestVal.toLocaleString()}</b> ${escHtml(unit)}`,
              },
            };
          }
        }
        return ctrl.hitTest(mx, my);
      },
      onClick(hit) {
        if (!state) return false;
        if (hit && hit.isClearSolo) {
          state.riverSoloId = null;
          return true;
        }
        if (hit && hit.seriesId) {
          state.riverSoloId = state.riverSoloId === hit.seriesId ? null : hit.seriesId;
          return true;
        }
        if (state.riverSoloId != null) {
          state.riverSoloId = null;
          return true;
        }
        return false;
      },
      onDrag(mx, my) {
        if (
          mx >= scrubRect.x - 10 &&
          mx <= scrubRect.x + scrubRect.w + 10 &&
          my >= scrubRect.y - 16 &&
          my <= scrubRect.y + scrubRect.h + 16
        ) {
          scrubToX(mx);
          return true;
        }
        return false;
      },
    };
  };
})(typeof window !== "undefined" ? window : globalThis);
