// Deep Code & Lean Visualization Atlas — Object Mnemonics, System Boundaries & Terrain
// Provides:
//   1. AtlasViews.drawLongThumbnail(canvas, f, ds, pal)  — Signature Tall Scroll-Strip Preview
//   2. AtlasViews.blueprint_wall(ctx, w, h, ds, state, pal)     — Plate 02: Object-Mnemonic Pinboard Wall
//   3. AtlasViews.boundary_blueprint(ctx, w, h, ds, state, pal) — Plate 03: System-Boundary Blueprint (3-Level Zoom)
//   4. AtlasViews.scatter_terrain(ctx, w, h, ds, state, pal)    — Plate 10: 4-Axis Complexity × Coupling Terrain

((global) => {
  const A = (global.AtlasViews = global.AtlasViews || {});
  const U = A._util || {};
  const VZ = global.VizDoc || null;
  const vizRegistry = VZ ? VZ.createRegistry() : null;
  A._vizRegistry = vizRegistry;

  const fitText =
    U.fitText ||
    function (ctx, text, maxW) {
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
    function (hex, a) {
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

  const hoverFill =
    U.hoverFill ||
    function (hex, pal) {
      return hex || "#64748b";
    };

  const rrect =
    U.rrect ||
    function (ctx, x, y, w, h, r) {
      const rr = Math.min(r, w / 2, h / 2);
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
    function (n) {
      if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
      if (n >= 1000) return (n / 1000).toFixed(1) + "k";
      return String(n);
    };

  const escHtml =
    U.escHtml ||
    function (s) {
      return String(s == null ? "" : s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    };

  const isLeanDataset =
    U.isLeanDataset ||
    function (ds) {
      if (!ds || typeof ds !== "object") return false;
      if (typeof ds.domain === "string") {
        const d = ds.domain.trim().toLowerCase();
        return d === "lean" || d === "lean4";
      }
      if (Array.isArray(ds.files)) {
        for (let i = 0; i < ds.files.length; i++) {
          const ft = String(ds.files[i]?.ft || ds.files[i]?.fam || "").toLowerCase();
          if (ft === "lean" || ft === "lean4") return true;
        }
      }
      return false;
    };

  const BARREL_FILE_RE = /^(?:(?:lib|mod)\.rs|__init__\.py|index\.(?:[mc]?[jt]sx?))$/i;

  const fileTip =
    U.fileTip ||
    function (f, ds, _pal) {
      const g = ds.groups[f.g]?.label || f.g;
      return {
        title: f.n,
        path: `${f.p} · ${g}`,
        html: `<b>${f.loc.toLocaleString()} LOC</b> · ${f.sc} symbols · ↓${f.in} in / ↑${f.out} out`,
      };
    };

  const buildAdjacency =
    U.buildAdjacency ||
    function (ds) {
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

  function isCatActive(state, cat) {
    const ac = state && state.activeCats;
    if (!ac) return true;
    if (ac instanceof Set) return ac.has(cat);
    if (Array.isArray(ac)) return ac.includes(cat);
    if (typeof ac === "object") return ac[cat] !== false;
    return true;
  }

  function isBorn(state, f) {
    if (!state || typeof state.timeT !== "number" || state.timeT >= 0.999) return true;
    return (f.bt ?? 0) <= state.timeT + 1e-6;
  }

  function isFileVisible(f, state) {
    if (U.isFileActive && state && state.activeCats && !Array.isArray(state.activeCats) && !(state.activeCats instanceof Set)) {
      return U.isFileActive(f, state);
    }
    return isCatActive(state, f.cat) && isBorn(state, f);
  }

  function isFreshlyBorn(f, state) {
    if (!state || typeof state.timeT !== "number" || state.timeT >= 0.995) return false;
    const dt = state.timeT - (f.bt ?? 0);
    return dt >= -1e-6 && dt <= 0.055;
  }

  function fileColor(f, ds, state, pal) {
    if (U.resolveFileColor) return U.resolveFileColor(f, ds, state, pal);
    if (f.st === "sorry") return pal.statusError || "#dc2828";
    return ds.groups[f.g]?.color || pal.accent;
  }

  function mbFamilyColor(f, ds, pal) {
    if (U.familyColor) return U.familyColor(f, ds, pal);
    const entry = ds?.ftPalette?.[f?.fam];
    if (entry) return pal?.isDark ? entry.dark : entry.light;
    return pal?.accent || "#1474b8";
  }

  function hash01(seed) {
    let x = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
  }

  function shortName(n) {
    return n.replace(/\.(rs|lean|py|ts|tsx|js|jsx|md|json|jsonl|toml|yaml|yml|txt|sh)$/i, "");
  }

  function dedupeKeys(keys) {
    if (!keys || !keys.length) return [];
    const order = [];
    const counts = new Map();
    for (const k of keys) {
      if (!counts.has(k)) {
        counts.set(k, 1);
        order.push(k);
      } else {
        counts.set(k, counts.get(k) + 1);
      }
    }
    return order.map((k) => ({ key: k, count: counts.get(k) }));
  }

  function drawFoldedPagePath(ctx, x, y, w, h, fold, r) {
    const f = Math.min(fold, w * 0.35, h * 0.25);
    if (!r || r <= 0) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w - f, y);
      ctx.lineTo(x + w, y + f);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      return;
    }
    const rr = Math.min(r, w * 0.15, h * 0.15);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - f, y);
    ctx.lineTo(x + w, y + f);
    ctx.lineTo(x + w, y + h - rr);
    ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
    ctx.lineTo(x + rr, y + h);
    ctx.arcTo(x, y + h, x, y + h - rr, rr);
    ctx.lineTo(x, y + rr);
    ctx.arcTo(x, y, x + rr, y, rr);
    ctx.closePath();
  }

  function drawArrowHead(ctx, x, y, angle, size, color, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-size, -size * 0.52);
    ctx.lineTo(-size * 0.72, 0);
    ctx.lineTo(-size, size * 0.52);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    ctx.fill();
    ctx.restore();
  }

  function drawEmptyNotice(ctx, w, h, pal, msg) {
    ctx.save();
    ctx.fillStyle = pal.textMuted;
    ctx.font = `${pal.weightMedium || 550} 12px ${pal.fontSans}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(msg || "No files match the active Category & Timeline filters.", w / 2, h / 2);
    ctx.restore();
  }

  function heatColor(deg, pal) {
    if (deg >= 25) return "#dc2626";
    if (deg >= 12) return "#ea580c";
    if (deg >= 5) return "#d97706";
    if (deg >= 1) return "#2563eb";
    return pal.isDark ? "#334155" : "#cbd5e1";
  }

  function kindOfFile(f) {
    if (f.cat === "doc" || (f.doc && f.doc.length > 0)) return "doc";
    if (f.cat === "data" || f.dat) return "data";
    if (f.cat === "code" || f.cat === "test" || (f.syms && f.syms.length > 0)) return "code";
    return "other";
  }

  // O(1) micro-text clipper shared by L1 CardAtlas miniature cards.
  function clipMicro(str, maxW, pxSize, mono) {
    if (!str || maxW <= 4) return "";
    const chW = pxSize * (mono ? 0.6 : 0.49);
    const maxCh = Math.max(2, Math.floor(maxW / Math.max(0.8, chW)));
    return str.length > maxCh ? str.slice(0, maxCh) : str;
  }

  // =========================================================================
  // 1. SIGNATURE TALL LONG-THUMBNAIL FILE PREVIEW & READER MINIMAP RENDERER
  // Used inside the anchored tooltip (Level 2, 148px wide) AND as the left-hand
  // synchronized minimap inside the expanded full-document reader (Level 3)!
  // Returns { contentTop, contentBottom, totalLines } for 100% accurate scroll sync.
  // =========================================================================
  A.drawLongThumbnail = function drawLongThumbnail(canvas, f, ds, pal, opts) {
    if (!canvas || !f) return null;
    const P = pal || {
      isDark: false,
      fontSans: '-apple-system, BlinkMacSystemFont, "Inter", sans-serif',
      fontMono: 'ui-monospace, "SF Mono", Menlo, monospace',
      weightNormal: 400,
      weightMedium: 550,
      weightBold: 700,
      weightProseNormal: 400,
      weightProseHeading: 400,
      weightProseBold: 610,
      weightMonoNormal: 400,
      weightMonoBold: 580,
      surface: "#ffffff",
      border: "#cbd5e1",
      borderStrong: "#94a3b8",
      text: "#16161a",
      textMeta: "#3b3b42",
      textMuted: "#64748b",
      accent: "#1d4ed8",
    };

    const rawText = opts && typeof opts.rawText === "string" && opts.rawText.length > 0 ? opts.rawText : null;
    const isMinimap = !!(opts && opts.isMinimap);
    const cssW = Math.round((opts && opts.width) || 164);
    const logVal = Math.log10(Math.max(1, f.loc || 1) + 10);
    const minH = (opts && opts.minHeight) || 164;
    const maxH = (opts && opts.maxHeight) || 370;
    const cssH =
      opts && opts.height
        ? Math.max(140, Math.round(opts.height))
        : Math.round(Math.max(minH, Math.min(maxH, minH + ((logVal - 1.1) / 3.65) * (maxH - minH))));
    const dpr = Math.min(3, (typeof global.devicePixelRatio === "number" && global.devicePixelRatio) || 1);
    const kind = kindOfFile(f);

    // Delegate Document, Code, and full-line Data minimap rendering to VizDoc L2 FitStrip
    // (shared DisplayList IR + physical-pixel LodPolicy + DrawBatch + SurfaceBudget bitmap cache).
    if (VZ && vizRegistry && !(kind === "data" && !(isMinimap && rawText))) {
      const dsId = (ds && (ds.id || ds.name)) || "ds";
      const dl = vizRegistry.getDisplayList(
        {
          id: `${dsId}:${f.i}:${f.p || f.n}`,
          name: f.n,
          path: f.p,
          kind,
          cat: f.cat,
          ft: f.ft,
          loc: f.loc,
          bytes: f.b,
          doc: f.doc,
          syms: f.syms,
          dat: f.dat,
          lead: f.lead,
          isDag: !!(ds && ds.isDag),
        },
        rawText
      );
      const lodPolicy =
        (opts && opts.lodPolicy) ||
        VZ.createLodPolicy(typeof (opts && opts.lod) === "string" ? opts.lod : "retina", dpr);
      const kCols = (P.isDark && ds && ds.kindColorsDark) ? ds.kindColorsDark : (ds && ds.kindColors);
      return VZ.renderFitStrip(canvas, dl, P, lodPolicy, {
        width: cssW,
        height: cssH,
        dpr,
        isMinimap,
        mode: (opts && opts.mode) || (isMinimap ? "fit" : "symbolMap"),
        registry: vizRegistry,
        accentColor: mbFamilyColor(f, ds, P),
        isSorry: f.st === "sorry",
        isCycle: !!f.cyc,
        ftTag: f.cat === "test" ? "TEST" : f.ft || "FILE",
        symCount: f.sc || 0,
        couplingDeg: (f.in || 0) + (f.out || 0),
        syms: kind === "code" ? f.syms : null,
        bar: Array.isArray(f.bar) ? f.bar : null,
        kindColors: kCols,
        kindCounts: f.kc,
        isDag: !!(ds && ds.isDag),
        footerLeft: `↓${f.in || 0} ↑${f.out || 0}`,
        footerRight: `${f.cm || 1}c`,
      });
    }

    canvas.style.width = cssW + "px";
    canvas.style.height = cssH + "px";
    const tw = Math.round(cssW * dpr);
    const th = Math.round(cssH * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const px = 4;
    const py = 4;
    const pw = cssW - 8;
    const ph = cssH - 8;

    // -----------------------------------------------------------------------
    // B. STRUCTURED DATA SCHEMA LEDGER (Level 2 tooltip OR full-line Level 3 Minimap)
    // -----------------------------------------------------------------------
    if (kind === "data" && !(isMinimap && rawText)) {
      const headCol = mbFamilyColor(f, ds, P);
      const sheetBg = P.isDark ? "#1b2029" : "#ffffff";

      ctx.save();
      ctx.shadowColor = P.isDark ? "rgba(0,0,0,0.45)" : "rgba(0,0,0,0.12)";
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      rrect(ctx, px, py, pw, ph, 0);
      ctx.fillStyle = sheetBg;
      ctx.fill();
      ctx.restore();

      // Faint format-tinted spreadsheet / ledger wash + grid lines
      ctx.save();
      rrect(ctx, px, py, pw, ph, 0);
      ctx.clip();
      ctx.fillStyle = hexA(headCol, P.isDark ? 0.09 : 0.05);
      ctx.fillRect(px, py, pw, ph);
      ctx.strokeStyle = hexA(headCol, P.isDark ? 0.12 : 0.10);
      ctx.lineWidth = 0.6;
      for (let gx = px + 14; gx < px + pw; gx += 14) {
        ctx.beginPath();
        ctx.moveTo(gx, py + 20);
        ctx.lineTo(gx, py + ph - 14);
        ctx.stroke();
      }
      for (let gy = py + 26; gy < py + ph - 14; gy += 10) {
        ctx.beginPath();
        ctx.moveTo(px, gy);
        ctx.lineTo(px + pw, gy);
        ctx.stroke();
      }

      // Header band
      ctx.fillStyle = headCol;
      ctx.fillRect(px, py, pw, 20);
      const dat = f.dat;
      const fmtBadge = (dat?.t || f.ft || "DATA").toUpperCase().replace("JSON-OBJ", "JSON {}").replace("JSON-ARR", "JSON []");
      const rowsCnt = dat?.r || f.loc || 0;

      ctx.fillStyle = "#ffffff";
      ctx.font = `${P.weightMonoBold || 580} 7.5px ${P.fontMono}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(fitText(ctx, fmtBadge, pw - 38), px + 6, py + 10.5);

      ctx.font = `${P.weightMonoBold || 580} 6.5px ${P.fontMono}`;
      ctx.textAlign = "right";
      ctx.fillStyle = "rgba(255,255,255,0.88)";
      ctx.fillText(`${fmtK(rowsCnt)}r`, px + pw - 6, py + 10.5);

      // Key-Value Schema Tree section
      const keys = dedupeKeys(dat?.k || []);
      const ix = px + 7;
      const iw = pw - 14;
      let y = py + 26;
      const footerY = py + ph - 15;

      if (keys.length > 0) {
        ctx.fillStyle = P.textMuted;
        ctx.font = `${P.weightMonoBold || 580} 6px ${P.fontMono}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(`SCHEMA KEYS (${dat.n || keys.length})`, ix, y);
        y += 9;

        const maxKeys = Math.min(keys.length, Math.max(4, Math.floor((footerY - y - 34) / 10.5)));
        const railX = ix + 3;
        const railY0 = y;
        const railY1 = y + (maxKeys - 1) * 10.5 + 4;

        ctx.strokeStyle = hexA("#0284c7", P.isDark ? 0.55 : 0.45);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(railX, railY0);
        ctx.lineTo(railX, railY1);
        ctx.stroke();

        for (let ki = 0; ki < maxKeys; ki++) {
          const item = keys[ki];
          const ky = y + ki * 10.5;
          // Branch tick
          ctx.strokeStyle = hexA("#0284c7", P.isDark ? 0.55 : 0.45);
          ctx.beginPath();
          ctx.moveTo(railX, ky + 4);
          ctx.lineTo(railX + 5, ky + 4);
          ctx.stroke();

          // Key dot
          ctx.fillStyle = ki % 2 === 0 ? "#0284c7" : "#0d9488";
          ctx.fillRect(railX + 5, ky + 2.5, 3, 3);

          // Key label
          const lbl = item.count > 1 ? `${item.key} ×${item.count}` : item.key;
          ctx.fillStyle = P.text;
          ctx.font = `${P.weightMonoBold || 580} 7px ${P.fontMono}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(fitText(ctx, lbl, iw - 24), railX + 10, ky + 4.2);

          // Mini value density bar on right
          const valW = 8 + hash01(f.i * 53 + ki * 17) * 8;
          ctx.fillStyle = hexA(ki % 2 === 0 ? "#0284c7" : "#0d9488", P.isDark ? 0.38 : 0.25);
          ctx.fillRect(ix + iw - valW, ky + 2, valW, 4);
        }
        y += maxKeys * 10.5 + 5;
      }

      // Array / Record Density Matrix below keys!
      if (footerY - y >= 22) {
        ctx.fillStyle = P.textMuted;
        ctx.font = `${P.weightMonoBold || 580} 6px ${P.fontMono}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText("RECORD DENSITY", ix, y);
        y += 8.5;

        const matH = footerY - y - 4;
        const nRows = Math.max(3, Math.min(26, Math.floor(matH / 4.2)));
        const rowH = matH / nRows;
        for (let ri = 0; ri < nRows; ri++) {
          const ry = y + ri * rowH;
          if (ri % 2 === 0) {
            ctx.fillStyle = P.isDark ? "rgba(56,189,248,0.06)" : "rgba(2,132,199,0.055)";
            ctx.fillRect(ix, ry, iw, rowH);
          }
          // Left row index tick
          ctx.fillStyle = hexA("#0284c7", 0.5);
          ctx.fillRect(ix + 1, ry + 1, 2.5, Math.max(1.4, rowH - 2));
          // Proportional field density segments
          const segs = 3;
          let sx = ix + 6;
          const avail = iw - 8;
          for (let si = 0; si < segs; si++) {
            const sw = (avail / segs) * (0.35 + hash01(f.i * 101 + ri * 23 + si * 11) * 0.55);
            ctx.fillStyle = hexA(si === 0 ? "#0284c7" : si === 1 ? "#0d9488" : "#6366f1", P.isDark ? 0.55 : 0.42);
            ctx.fillRect(sx, ry + 1.1, Math.max(2, sw - 2), Math.max(1.3, rowH - 2.2));
            sx += avail / segs;
          }
        }
      }

      // Footer
      ctx.fillStyle = P.isDark ? "#0f172a" : "#e8f2fc";
      ctx.fillRect(px, footerY, pw, py + ph - footerY);
      ctx.fillStyle = P.textMuted;
      ctx.font = `${P.weightMonoBold || 580} 6.5px ${P.fontMono}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(`${fmtK(f.loc)}L`, px + 6, footerY + 7.5);
      ctx.textAlign = "right";
      ctx.fillText(`${fmtK(f.b || 0)}B`, px + pw - 6, footerY + 7.5);
      ctx.restore();

      rrect(ctx, px, py, pw, ph, 0);
      ctx.strokeStyle = hexA(headCol, P.isDark ? 0.7 : 0.55);
      ctx.lineWidth = 1;
      ctx.stroke();
      return { contentTop: py + 20, contentBottom: py + ph - 15, totalLines: Math.max(1, f.loc || 1) };
    }

    // Minimal fallback when VizDoc is unavailable outside the full bundle.
    rrect(ctx, px, py, pw, ph, 0);
    ctx.fillStyle = P.surface || "#ffffff";
    ctx.fill();
    ctx.strokeStyle = P.borderStrong || "#94a3b8";
    ctx.lineWidth = 1;
    ctx.stroke();
    return { contentTop: py + 18, contentBottom: py + ph - 15, totalLines: Math.max(1, f.loc || 1) };
  };

  // =========================================================================
  // 1B. SHARED VIZDOC L1 CARD-ATLAS MNEMONIC RENDERER (Plates 02, 05, ...)
  // Draws a mip-cached L1 Retina miniature document page, structured data
  // schema ledger, or code outline card via VizDocRegistry's CardAtlas, with
  // dynamic hover / connected / fresh-birth frame overlays painted on top.
  // =========================================================================
  A._drawVizDocCard = function drawVizDocCard(ctx, f, x, y, cw, ch, ds, state, pal, opts) {
    const o = opts || {};
    const born = o.born !== undefined ? !!o.born : true;
    const isHov = !!o.isHov;
    const isConn = !!o.isConn;
    const dim = !!o.dim;
    const kind = kindOfFile(f);
    const baseAlpha = !born ? 0.08 : dim ? 0.28 : 1;
    const fresh = born && isFreshlyBorn(f, state);
    const accentCol = fileColor(f, ds, state, pal);
    const cardAtlas = vizRegistry ? vizRegistry.getAtlas() : null;
    const plateDpr = Math.min(3, (typeof global.devicePixelRatio === "number" && global.devicePixelRatio) || 1);
    const mipStep = VZ ? VZ.selectMipStep(state && state.viewZoom ? state.viewZoom : 1) : 1;
    const cardLodPolicy =
      (state && state.lodPolicy) ||
      (VZ ? VZ.createLodPolicy(state && state.lodMode ? state.lodMode : "retina", plateDpr) : null);

    ctx.save();
    ctx.globalAlpha = baseAlpha;

    if (!born) {
      rrect(ctx, x, y, cw, ch, 0);
      ctx.setLineDash([2.5, 2.5]);
      ctx.strokeStyle = pal.borderStrong;
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      return;
    }

    function renderCardBase(c, wCard, hCard, cardMip) {
      const effZoom = cardMip || 1;
      const resolveEl = (elCls, pxSz) =>
        cardLodPolicy
          ? cardLodPolicy.resolve(elCls, pxSz, effZoom)
          : { mode: pxSz * effZoom >= 2.2 ? "text" : "sketch", textAlpha: pxSz * effZoom >= 2.2 ? 1 : 0, sketchAlpha: pxSz * effZoom >= 2.2 ? 0 : 1 };

      if (kind === "doc") {
        const fold = Math.min(9, wCard * 0.2, hCard * 0.24);
        const docCol = !state || state.colorMode === "group" || state.colorMode === "cat" || state.colorMode === "filetype" ? mbFamilyColor(f, ds, pal) : accentCol;
        const paper = pal.isDark ? "#1f2733" : "#f8fafd";
        const serifFont = pal.fontSerif || '"PT Serif", Georgia, serif';
        drawFoldedPagePath(c, 0, 0, wCard, hCard, fold, 0);
        c.fillStyle = paper;
        c.fill();
        c.strokeStyle = pal.ftMdBorder || pal.borderStrong;
        c.lineWidth = 0.85;
        c.stroke();

        c.beginPath();
        c.moveTo(wCard - fold, 0);
        c.lineTo(wCard - fold, fold);
        c.lineTo(wCard, fold);
        c.closePath();
        c.fillStyle = pal.ftMdBorder || pal.border;
        c.fill();

        c.fillStyle = docCol;
        c.fillRect(1, 1, Math.min(14, wCard * 0.32), 2.2);

        const ix = 3.5;
        const iw = wCard - 7;
        const by0 = 5.5;
        const by1 = hCard - 13;
        const bhAvail = Math.max(6, by1 - by0);
        const inkD = pal.isDark ? "#e7ebef" : "#121212";
        const inkSub = pal.isDark ? "#b9c0cb" : "#384252";
        const inkBody = pal.isDark ? "rgba(226,232,240,0.64)" : "rgba(28,36,48,0.64)";
        const inkL = pal.isDark ? "rgba(231,235,239,0.18)" : "rgba(18,18,18,0.15)";
        const h1Sz = wCard >= 68 ? 6.0 : wCard >= 46 ? 5.1 : 4.2;
        const h2Sz = wCard >= 68 ? 5.0 : wCard >= 46 ? 4.3 : 3.6;
        const h3Sz = wCard >= 68 ? 4.4 : wCard >= 46 ? 3.8 : 3.2;
        const bodySz = wCard >= 68 ? 3.2 : wCard >= 46 ? 2.8 : 2.5;

        const rTitle = resolveEl("title", h1Sz);
        const rH2 = resolveEl("heading", h2Sz);
        const rH3 = resolveEl("heading", h3Sz);
        const rFm = resolveEl("frontmatter", bodySz);
        const rTbl = resolveEl("table", bodySz);
        const rBody = resolveEl("prose", bodySz);
        const batch = VZ ? VZ.createDrawBatch() : null;

        if (f.doc && f.doc.length > 0) {
          const maxL = Math.max(f.loc || 1, f.doc[f.doc.length - 1][2] || 1, 10);
          let cy = by0;
          for (let bi = 0; bi < f.doc.length && cy < by1 - 2.5; bi++) {
            const [bt, l0, l1, txt] = f.doc[bi];
            const ty = by0 + ((l0 - 1) / maxL) * bhAvail;
            const py = Math.max(cy, Math.min(by1 - 3, ty));
            if (bt === 8) {
              c.fillStyle = pal.isDark ? "rgba(148,163,184,0.14)" : "rgba(15,23,42,0.06)";
              c.fillRect(ix, py, iw - fold, 3.6);
              if (txt && rFm.textAlpha > 0.02 && wCard * effZoom >= 48) {
                const cl = clipMicro(txt, iw - fold - 1, bodySz, true);
                if (batch) batch.push(`${pal.weightMonoBold || 580} ${bodySz}px ${pal.fontMono}`, pal.textMuted, rFm.textAlpha, "top", "left", cl, ix + 1, py + 0.3);
              }
              cy = py + 4.4;
            } else if (bt === 0) {
              c.fillStyle = docCol;
              c.fillRect(ix, py, 1.8, h1Sz + 1.2);
              const maxTw = Math.max(8, iw - (py < fold + 2 ? fold + 1 : 0) - 3.5);
              if (rTitle.sketchAlpha > 0.02 || !txt) {
                c.fillStyle = inkD;
                c.globalAlpha = txt ? rTitle.sketchAlpha : 0.85;
                c.fillRect(ix + 3, py + 0.5, maxTw * 0.85, 2.2);
                c.globalAlpha = 1;
              }
              if (txt && rTitle.textAlpha > 0.02) {
                const cl = clipMicro(txt, maxTw, h1Sz, false);
                if (batch) batch.push(`${pal.weightProseHeading || 400} ${h1Sz}px ${serifFont}`, inkD, rTitle.textAlpha, "top", "left", cl, ix + 3.2, py);
              }
              cy = py + h1Sz + 2.0;
            } else if (bt === 1) {
              const maxTw = Math.max(8, iw - (py < fold + 2 ? fold + 1 : 0));
              if (rH2.sketchAlpha > 0.02 || !txt) {
                c.fillStyle = inkD;
                c.globalAlpha = txt ? rH2.sketchAlpha : 0.85;
                c.fillRect(ix, py, iw * 0.65, 1.6);
                c.globalAlpha = 1;
              }
              if (txt && rH2.textAlpha > 0.02) {
                const cl = clipMicro(txt, maxTw, h2Sz, false);
                if (batch) batch.push(`italic ${pal.weightProseHeading || 400} ${h2Sz}px ${serifFont}`, inkD, rH2.textAlpha, "top", "left", cl, ix, py);
              }
              cy = py + h2Sz + 1.6;
            } else if (bt === 2) {
              const maxTw = Math.max(8, iw - (py < fold + 2 ? fold + 1 : 0));
              if (rH3.sketchAlpha > 0.02 || !txt) {
                c.fillStyle = inkSub;
                c.globalAlpha = txt ? rH3.sketchAlpha : 0.85;
                c.fillRect(ix, py, iw * 0.48, 1.4);
                c.globalAlpha = 1;
              }
              if (txt && rH3.textAlpha > 0.02) {
                const cl = clipMicro(txt, maxTw, h3Sz, false);
                if (batch) batch.push(`${pal.weightMedium || 550} ${h3Sz}px ${pal.fontSans}`, inkSub, rH3.textAlpha, "top", "left", cl, ix + 1.5, py);
              }
              cy = py + h3Sz + 1.4;
            } else if (bt === 7) {
              const chB = Math.min(by1 - py, Math.max(5.5, ((l1 - l0 + 1) / maxL) * bhAvail));
              c.fillStyle = pal.isDark ? "rgba(104,181,248,0.12)" : "rgba(20,116,184,0.08)";
              c.fillRect(ix, py, iw, chB);
              c.strokeStyle = hexA(docCol, 0.45);
              c.lineWidth = 0.5;
              c.strokeRect(ix, py, iw, chB);
              cy = py + chB + 1.8;
            } else if (bt === 4) {
              const chB = Math.min(by1 - py, Math.max(4.5, ((l1 - l0 + 1) / maxL) * bhAvail));
              c.fillStyle = pal.isDark ? "#262b36" : "#eef2f6";
              c.fillRect(ix, py, iw, chB);
              c.strokeStyle = pal.isDark ? "#373d48" : "#d6dde6";
              c.lineWidth = 0.5;
              c.strokeRect(ix, py, iw, chB);
              c.fillStyle = hexA(docCol, 0.45);
              c.fillRect(ix + 1.8, py + 1.5, iw * 0.38, 1);
              cy = py + chB + 1.8;
            } else if (bt === 5) {
              const chB = Math.min(by1 - py, Math.max(6.0, ((l1 - l0 + 1) / maxL) * bhAvail));
              c.fillStyle = pal.isDark ? "rgba(148,163,184,0.09)" : "rgba(15,23,42,0.04)";
              c.fillRect(ix, py, iw, chB);
              c.strokeStyle = pal.isDark ? "rgba(148,163,184,0.48)" : "rgba(15,23,42,0.34)";
              c.lineWidth = 0.5;
              c.strokeRect(ix, py, iw, chB);
              c.beginPath();
              c.moveTo(ix + iw * 0.5, py);
              c.lineTo(ix + iw * 0.5, py + chB);
              c.moveTo(ix, py + chB * 0.45);
              c.lineTo(ix + iw, py + chB * 0.45);
              c.stroke();
              if (txt && txt !== "table" && rTbl.textAlpha > 0.02 && wCard * effZoom >= 44) {
                const cl = clipMicro(txt, iw - 2, bodySz, false);
                if (batch) batch.push(`${pal.weightMedium || 550} ${bodySz}px ${pal.fontSans}`, inkD, rTbl.textAlpha, "top", "left", cl, ix + 1, py + 0.4);
              }
              cy = py + chB + 1.8;
            } else {
              const snippet = txt || (bi <= 2 && f.lead ? f.lead : "");
              if (rBody.sketchAlpha > 0.02 || !snippet) {
                c.fillStyle = inkL;
                c.globalAlpha = snippet ? rBody.sketchAlpha : 0.85;
                c.fillRect(ix, py, iw * (0.72 + hash01(f.i + bi * 11) * 0.26), 1.15);
                if (py + 2.3 < by1) c.fillRect(ix, py + 2.2, iw * 0.58, 1.15);
                c.globalAlpha = 1;
              }
              if (snippet && rBody.textAlpha > 0.02 && wCard * effZoom >= 38) {
                const cl = clipMicro(snippet, iw, bodySz, false);
                if (batch) batch.push(`${pal.weightProseNormal || 400} ${bodySz}px ${serifFont}`, inkBody, rBody.textAlpha, "top", "left", cl, ix, py);
                cy = py + bodySz + 1.2;
              } else {
                cy = py + 3.8;
              }
            }
          }
        } else {
          const titleGuess = shortName(f.n).replace(/[-_]+/g, " ");
          if (rTitle.textAlpha > 0.02) {
            c.fillStyle = docCol;
            c.fillRect(ix, by0, 1.8, h1Sz + 1);
            if (batch) batch.push(`${pal.weightProseHeading || 400} ${h1Sz}px ${serifFont}`, inkD, rTitle.textAlpha, "top", "left", clipMicro(titleGuess, Math.max(8, iw - fold - 3), h1Sz, false), ix + 3.2, by0);
          } else {
            c.fillStyle = inkD;
            c.fillRect(ix, by0, Math.max(8, iw - fold), 2.4);
          }
          c.fillStyle = inkL;
          for (let ly = by0 + h1Sz + 3.5; ly < by1 - 1; ly += 3.0) {
            c.fillRect(ix, ly, iw * (0.55 + hash01(f.i * 19 + Math.round(ly)) * 0.42), 1.15);
          }
        }
        if (batch) batch.flush(c);
      } else if (kind === "data") {
        const headCol = !state || state.colorMode === "group" || state.colorMode === "cat" || state.colorMode === "filetype" ? mbFamilyColor(f, ds, pal) : accentCol;
        rrect(c, 0, 0, wCard, hCard, 0);
        c.fillStyle = pal.isDark ? "#1b2029" : "#ffffff";
        c.fill();
        c.fillStyle = hexA(headCol, pal.isDark ? 0.12 : 0.06);
        c.fillRect(0, 0, wCard, hCard);
        c.strokeStyle = hexA(headCol, pal.isDark ? 0.65 : 0.50);
        c.lineWidth = 0.9;
        c.stroke();

        c.fillStyle = headCol;
        c.fillRect(0.5, 0.5, wCard - 1, 9.5);
        c.fillStyle = "#ffffff";
        c.font = `${pal.weightMonoBold || 580} 6px ${pal.fontMono}`;
        c.textAlign = "left";
        c.textBaseline = "middle";
        const datHdr = (f.ft || "DAT").toUpperCase() + (f.dat?.r ? ` · ${fmtK(f.dat.r)}` : "");
        c.fillText(clipMicro(datHdr, wCard - 6, 6, true), 3, 5.5);

        const ix = 3.5;
        const iw = wCard - 7;
        const by0 = 12.5;
        const by1 = hCard - 13;
        const keys = dedupeKeys(f.dat?.k || []);
        const maxK = Math.min(keys.length, Math.max(2, Math.floor((by1 - by0) / 5.5)));
        const kSz = wCard >= 56 ? 5.4 : wCard >= 40 ? 4.6 : 3.8;
        const rKey = resolveEl("codeLandmark", kSz);

        if (maxK > 0) {
          c.fillStyle = hexA(headCol, 0.55);
          c.fillRect(ix, by0, 1.2, maxK * 5.2);
          const batch = VZ ? VZ.createDrawBatch() : null;
          for (let ki = 0; ki < maxK; ki++) {
            const ky = by0 + ki * 5.2;
            c.fillStyle = headCol;
            c.fillRect(ix + 1.5, ky + 1.2, 2.2, 2.2);
            if (rKey.sketchAlpha > 0.02) {
              c.fillStyle = hexA(headCol, pal.isDark ? 0.5 : 0.35);
              c.globalAlpha = rKey.sketchAlpha;
              c.fillRect(ix + 5, ky + 1.4, (iw - 6) * (0.45 + hash01(f.i + ki * 7) * 0.5), 1.8);
              c.globalAlpha = 1;
            }
            if (rKey.textAlpha > 0.02 && batch) {
              batch.push(`${pal.weightMonoNormal || 400} ${kSz}px ${pal.fontMono}`, pal.textMeta, rKey.textAlpha, "middle", "left", clipMicro(keys[ki].key, iw - 6, kSz, true), ix + 5, ky + 2.4);
            }
          }
          if (batch) batch.flush(c);
          let gy = by0 + maxK * 5.2 + 2;
          let ri = 0;
          while (gy < by1 - 2) {
            c.fillStyle = hexA(headCol, ri % 2 === 0 ? 0.16 : 0.08);
            c.fillRect(ix, gy, iw, 2.4);
            gy += 3.6;
            ri++;
          }
        } else {
          let gy = by0;
          let ri = 0;
          while (gy < by1 - 2) {
            c.fillStyle = hexA(headCol, ri % 2 === 0 ? 0.22 : 0.10);
            c.fillRect(ix, gy, iw, 2.6);
            c.fillStyle = hexA(headCol, 0.48);
            c.fillRect(ix + 1, gy + 0.5, iw * (0.3 + hash01(f.i * 17 + ri) * 0.55), 1.5);
            gy += 4.2;
            ri++;
          }
        }
      } else {
        const codeFamCol = !state || state.colorMode === "group" || state.colorMode === "filetype" ? mbFamilyColor(f, ds, pal) : accentCol;
        rrect(c, 0, 0, wCard, hCard, 0);
        c.fillStyle = pal.isDark ? "#151d2b" : "#ffffff";
        c.fill();
        c.strokeStyle = f.st === "sorry" ? "#dc2626" : pal.border;
        c.lineWidth = f.st === "sorry" ? 1.5 : 0.85;
        c.stroke();

        const deg = (f.in || 0) + (f.out || 0);
        c.fillStyle = heatColor(deg, pal);
        c.fillRect(0.8, 1, 3.2, hCard - 2);

        c.fillStyle = codeFamCol;
        c.fillRect(4, 0.8, wCard - 5, 2.4);

        if (f.cat === "test") {
          c.fillStyle = hexA((pal.isDark ? ds.catColorsDark?.test : ds.catColors?.test) || "#695eba", pal.isDark ? 0.35 : 0.22);
          c.beginPath();
          c.moveTo(wCard - 9, 1);
          c.lineTo(wCard - 1, 1);
          c.lineTo(wCard - 1, 9);
          c.closePath();
          c.fill();
        }

        const ix = 6.5;
        const iw = wCard - 9.5;
        const by0 = 5.5;
        const by1 = hCard - 13;
        const bhAvail = Math.max(8, by1 - by0);
        const kCols = (pal.isDark && ds.kindColorsDark) ? ds.kindColorsDark : ds.kindColors;

        // Crisp left 4px proportional DNA rail (f.syms or f.bar) — zero dimmed bars behind text!
        const railW = 4;
        const hasSyms = Array.isArray(f.syms) && f.syms.length > 0;
        const hasBar = Array.isArray(f.bar) && f.bar.some((b) => b >= 0);
        c.fillStyle = pal.isDark ? "rgba(148,163,184,0.12)" : "rgba(15,23,42,0.06)";
        c.fillRect(ix, by0, railW, bhAvail);
        if (hasSyms) {
          const maxL = Math.max(f.loc || 1, f.syms[f.syms.length - 1][2] || 1, 1);
          const step = Math.max(1, Math.floor(f.syms.length / 32));
          for (let si = 0; si < f.syms.length; si += step) {
            const [code, l0, l1] = f.syms[si];
            const sy = by0 + ((l0 - 1) / maxL) * bhAvail;
            const sh = Math.max(1.6, Math.min(5.0, ((Math.max(1, l1 - l0 + 1)) / maxL) * bhAvail));
            c.fillStyle = kCols?.[code] || codeFamCol;
            c.fillRect(ix + 0.5, sy, railW - 1, Math.min(sh, Math.max(1.4, by1 - sy)));
          }
        } else if (hasBar) {
          const stepH = bhAvail / f.bar.length;
          for (let bi = 0; bi < f.bar.length; bi++) {
            const code = f.bar[bi];
            if (code >= 0) {
              c.fillStyle = kCols?.[code] || codeFamCol;
              c.fillRect(ix + 0.5, by0 + bi * stepH, railW - 1, Math.max(1.4, stepH - 0.8));
            }
          }
        } else {
          c.fillStyle = hexA(codeFamCol, pal.isDark ? 0.55 : 0.42);
          c.fillRect(ix + 1, by0 + 1, railW - 2, Math.max(2, bhAvail - 2));
        }

        // Clean right prioritized symbol outline on pure card background (7.5-8.0px, >= 4.5:1 contrast)
        const outX = ix + railW + 3;
        const outW = Math.max(8, ix + iw - outX);
        if (hasSyms && bhAvail >= 12 && outW >= 18) {
          const lSz = wCard >= 84 ? 8.0 : 7.5;
          const rLand = resolveEl("codeLandmark", lSz);
          if (rLand.textAlpha > 0.02) {
            const symPriRank = (code) => {
              if (ds.isDag) {
                return code === 4 ? 0 : code === 3 ? 1 : code === 0 ? 2 : code === 5 ? 3 : code === 2 ? 4 : 5;
              }
              // Non-DAG CODE_KIND_MAP: 0=type, 2=fn/method, 1=impl/mod, 3=const, 4=test
              return code === 0 ? 0 : code === 2 ? 1 : code === 1 ? 2 : code === 3 ? 3 : 4;
            };
            const maxRows = Math.max(2, Math.min(5, Math.floor(bhAvail / 10.5)));
            const landmarks = f.syms
              .filter((s) => s[3])
              .sort((a, b) => symPriRank(a[0]) - symPriRank(b[0]) || (b[2] - b[1]) - (a[2] - a[1]) || a[1] - b[1])
              .slice(0, maxRows)
              .sort((a, b) => a[1] - b[1]);
            const rowH = Math.min(13.5, Math.max(9.5, bhAvail / Math.max(1, landmarks.length)));
            const textInk = pal.isDark ? "#f1f5f9" : "#111827";
            const batch = VZ ? VZ.createDrawBatch() : null;
            landmarks.forEach(([code, _l0, _l1, nm], li) => {
              const ly = by0 + li * rowH;
              if (ly + lSz > by1 + 1) return;
              const midY = ly + rowH * 0.5;
              c.fillStyle = kCols?.[code] || codeFamCol;
              c.fillRect(outX, midY - lSz * 0.45, 2.2, Math.max(5.5, lSz * 0.9));
              let clipped = clipMicro(nm, outW - 4.5, lSz, true);
              if (clipped.length < nm.length && clipped.length > 2) clipped = `${clipped.slice(0, clipped.length - 1)}…`;
              const rowFont = `${code === 0 ? (pal.weightMonoBold || 580) : (pal.weightMonoNormal || 400)} ${lSz}px ${pal.fontMono}`;
              if (batch) {
                batch.push(rowFont, textInk, rLand.textAlpha, "middle", "left", clipped, outX + 4.2, midY);
              } else {
                c.fillStyle = textInk;
                c.font = rowFont;
                c.textAlign = "left";
                c.textBaseline = "middle";
                c.fillText(clipped, outX + 4.2, midY);
              }
            });
            if (batch) batch.flush(c);
          }
        } else {
          c.fillStyle = pal.isDark ? "rgba(148,163,184,0.18)" : "rgba(15,23,42,0.13)";
          for (let ly = by0 + 1; ly < by1 - 1; ly += 3.6) {
            const ind = ((Math.round(ly) + f.i) % 3) * 2.5;
            c.fillRect(outX + ind, ly, Math.max(4, (outW - ind) * (0.45 + hash01(f.i + Math.round(ly)) * 0.5)), 1.3);
          }
        }

        if (f.st === "sorry" || f.cyc) {
          const fx = wCard - 11;
          const fy = 4;
          rrect(c, fx, fy, 9, 9, 2);
          c.fillStyle = "#dc2626";
          c.fill();
          c.fillStyle = "#ffffff";
          c.font = `${pal.weightMonoBold || 580} 7px ${pal.fontMono}`;
          c.textAlign = "center";
          c.textBaseline = "middle";
          c.fillText(f.st === "sorry" ? "!" : "↻", fx + 4.5, fy + 4.8);
        }
      }

      // Crisp filename footer strip inside cached base card
      c.fillStyle = pal.isDark ? "rgba(15,23,42,0.82)" : "rgba(248,250,252,0.95)";
      c.fillRect(1, hCard - 12, wCard - 2, 11);
      c.fillStyle = pal.borderSubtle;
      c.fillRect(1, hCard - 12, wCard - 2, 0.6);
      c.fillStyle = pal.text;
      c.font = `${pal.weightMedium || 550} 7.5px ${pal.fontSans}`;
      c.textAlign = "left";
      c.textBaseline = "middle";
      c.fillText(clipMicro(shortName(f.n), wCard - 6, 7.5, false), 3, hCard - 6.2);
    }

    if (cardAtlas) {
      const dsId = (ds && (ds.id || ds.name)) || "ds";
      const docKey = `${dsId}:${f.i}:${f.p || f.n}`;
      const cacheKey = `${docKey}|${Math.round(cw)}x${Math.round(ch)}|m${mipStep}|${pal.isDark ? "d" : "l"}|${(state && state.colorMode) || "group"}|${cardLodPolicy ? cardLodPolicy.hash() : "def"}`;
      cardAtlas.drawCard(ctx, x, y, cw, ch, docKey, mipStep, cacheKey, plateDpr, renderCardBase, state && state.requestRepaint);
    } else {
      ctx.save();
      ctx.translate(x, y);
      renderCardBase(ctx, cw, ch, mipStep);
      ctx.restore();
    }

    if (isHov || isConn) {
      const hlCol = kind === "doc" || kind === "data" || kind === "code" ? mbFamilyColor(f, ds, pal) : accentCol;
      if (kind === "doc") {
        drawFoldedPagePath(ctx, x, y, cw, ch, Math.min(9, cw * 0.2, ch * 0.24), 0);
      } else {
        rrect(ctx, x, y, cw, ch, 0);
      }
      ctx.strokeStyle = isHov ? pal.text : hlCol;
      ctx.lineWidth = isHov ? 2 : 1.5;
      ctx.stroke();
    }

    if (fresh) {
      rrect(ctx, x - 1.5, y - 1.5, cw + 3, ch + 3, 0);
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    ctx.restore();
  };

  // =========================================================================
  // 2. PLATE 02: WHOLE-REPO OBJECT-MNEMONIC CONTACT SHEET & PINBOARD WALL
  // Groups repo into Logical System Zones (or Category bays via optA),
  // renders tactile per-category miniature cards (code outlines, folded-corner
  // real Markdown pages, structured JSON/TOML data sheets) + 100% micro-strip
  // + luminous curved cross-bay dependency sightlines on hover!
  // =========================================================================
  A.blueprint_wall = function renderBlueprintWall(ctx, w, h, ds, state, pal) {
    const { inE, outE } = buildAdjacency(ds);
    const byCatMode = !!state.optA;

    // Filter files by activeCats (keep unborn files in layout as faint ghosts for smooth timeline playback!)
    const catFiltered = ds.files.filter((f) => isCatActive(state, f.cat));
    if (catFiltered.length === 0) {
      drawEmptyNotice(ctx, w, h, pal, "All categories are toggled off — enable at least one category pill above.");
      return { hitTest: () => null };
    }

    // Build bays (either Logical System Zones or Categories)
    const bays = [];
    if (!byCatMode) {
      const zKeys = Object.keys(ds.zones || {}).sort((a, b) => (ds.zones[a].rank ?? 0) - (ds.zones[b].rank ?? 0));
      for (const zk of zKeys) {
        const list = catFiltered.filter((f) => f.z === zk);
        if (list.length > 0) {
          bays.push({
            key: zk,
            label: ds.zones[zk].label,
            color: ds.zones[zk].color,
            desc: ds.zones[zk].desc || "",
            files: list,
          });
        }
      }
    } else {
      const catMeta = [
        { key: "code", label: isLeanDataset(ds) ? "Lean 4 Theories & Proofs" : "Production Source Code", color: ds.catColors?.code || "#c85a32" },
        { key: "test", label: "Test & Verification Suites", color: ds.catColors?.test || "#9333ea" },
        { key: "doc", label: "Markdown Docs & Blueprints", color: ds.catColors?.doc || "#16a34a" },
        { key: "data", label: "JSON / TOML / Schema Data", color: ds.catColors?.data || "#0284c7" },
        { key: "other", label: "Configs & Other Assets", color: ds.catColors?.other || "#64748b" },
      ];
      for (const cm of catMeta) {
        const list = catFiltered.filter((f) => f.cat === cm.key);
        if (list.length > 0) {
          bays.push({ key: cm.key, label: cm.label, color: cm.color, desc: "", files: list });
        }
      }
    }

    const padX = 12;
    const topY = 24;
    const botPad = 10;
    const bayGap = 9;
    const bayH = h - topY - botPad;
    const availW = w - padX * 2 - bayGap * Math.max(0, bays.length - 1);

    // Top compact legend bar
    ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
    ctx.fillStyle = pal.textMuted;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    const bornTotal = catFiltered.filter((f) => isBorn(state, f)).length;
    ctx.fillText(
      `${byCatMode ? "CATEGORY BAYS" : "LOGICAL SYSTEM BAYS"} · ${bornTotal.toLocaleString()}/${ds.files.length.toLocaleString()} FILES · CARDS = HIGH-SIGNAL SPECIMENS · BOTTOM STRIP = 100% REMAINING FILES`,
      padX,
      7
    );

    // Compressed bay width weighting with guaranteed readable minimum
    const rawW = bays.map((b) => Math.pow(b.files.length, 0.34));
    const rawSum = rawW.reduce((a, b) => a + b, 0) || 1;
    const minBayW = Math.min(165, availW / bays.length);
    const bayWidths = rawW.map((rw) => Math.max(minBayW, (rw / rawSum) * availW));
    const bwSum = bayWidths.reduce((a, b) => a + b, 0) || 1;
    for (let i = 0; i < bayWidths.length; i++) bayWidths[i] = (bayWidths[i] / bwSum) * availW;

    const focusIdx = state.hoverIdx;
    const focusFile = focusIdx != null ? ds.files[focusIdx] : null;
    const connectedSet = new Set();
    if (focusFile && isFileVisible(focusFile, state)) {
      connectedSet.add(focusIdx);
      for (const e of inE[focusIdx] || []) {
        if (isFileVisible(ds.files[e.f], state)) connectedSet.add(e.f);
      }
      for (const e of outE[focusIdx] || []) {
        if (isFileVisible(ds.files[e.t], state)) connectedSet.add(e.t);
      }
    }

    const fileAnchors = new Array(ds.files.length);
    const hitList = [];
    const cardAtlas = vizRegistry ? vizRegistry.getAtlas() : null;
    const plateDpr = Math.min(3, (typeof global.devicePixelRatio === "number" && global.devicePixelRatio) || 1);
    const mipStep = VZ ? VZ.selectMipStep(state && state.viewZoom ? state.viewZoom : 1) : 1;
    const cardLodPolicy =
      (state && state.lodPolicy) ||
      (VZ ? VZ.createLodPolicy(state && state.lodMode ? state.lodMode : "retina", plateDpr) : null);
    if (cardAtlas) cardAtlas.beginFrame(mipStep, "blueprint_wall");

    // Signal score for picking representative & highest-signal cards inside each bay
    function signalScore(f) {
      const hasRich = f.doc || f.dat || (f.syms && f.syms.length > 0) ? 18 : 0;
      return (
        (f.st === "sorry" ? 300 : 0) +
        (f.cyc ? 28 : 0) +
        f.in * 4.2 +
        f.out * 2.2 +
        Math.log2(f.loc + 2) * 3.2 +
        (f.cm || 0) * 0.35 +
        hasRich
      );
    }

    // Helper: draw one tactile miniature mnemonic card (delegates to shared VizDoc L1 CardAtlas renderer)
    function drawMnemonicCard(f, x, y, cw, ch, born, isHov, isConn, dim) {
      A._drawVizDocCard(ctx, f, x, y, cw, ch, ds, state, pal, { born, isHov, isConn, dim });
    }

    // Layout & render every bay
    let bx = padX;
    for (let bi = 0; bi < bays.length; bi++) {
      const bay = bays[bi];
      const bw = bayWidths[bi];
      const by = topY;

      // Bay enclosure (crisp architectural square frame!)
      rrect(ctx, bx, by, bw, bayH, 0);
      ctx.fillStyle = pal.surface;
      ctx.fill();
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Colored bay header
      const headH = 34;
      ctx.save();
      rrect(ctx, bx, by, bw, bayH, 0);
      ctx.clip();
      ctx.fillStyle = hexA(bay.color, pal.isDark ? 0.2 : 0.09);
      ctx.fillRect(bx, by, bw, headH);
      ctx.fillStyle = bay.color;
      ctx.fillRect(bx, by, bw, 3.2);
      ctx.restore();

      const bayBorn = bay.files.filter((f) => isBorn(state, f));
      const bayLoc = bayBorn.reduce((s, f) => s + f.loc, 0);

      ctx.fillStyle = pal.text;
      ctx.font = `${pal.weightBold || 700} 10.5px ${pal.fontSans}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(fitText(ctx, bay.label, bw - 14), bx + 7, by + 6);

      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
      ctx.fillText(fitText(ctx, `${bayBorn.length}f · ${fmtK(bayLoc)} LOC`, bw - 14), bx + 7, by + 19);

      // Tiny category proportion strip right below header
      const catCounts = { code: 0, test: 0, doc: 0, data: 0, other: 0 };
      for (const f of bayBorn) catCounts[f.cat] = (catCounts[f.cat] || 0) + 1;
      const cTot = Math.max(1, bayBorn.length);
      let cxStrip = bx + 6;
      const stripW = bw - 12;
      for (const ck of ["code", "test", "doc", "data", "other"]) {
        if (!catCounts[ck]) continue;
        const sw = (catCounts[ck] / cTot) * stripW;
        ctx.fillStyle = ds.catColors?.[ck] || "#64748b";
        ctx.fillRect(cxStrip, by + headH - 3.5, Math.max(1.5, sw), 2.5);
        cxStrip += sw;
      }

      // Reserve bottom micro-strip tray if bay has more files than card slots
      const microTrayH = 38;
      const gridPad = 7;
      const gridX = bx + gridPad;
      const gridY = by + headH + 6;
      const gridW = bw - gridPad * 2;
      const gridH = bayH - headH - microTrayH - 12;

      // Determine optimal crisp card grid size (~18–32 cards per bay depending on width)
      const cols = Math.max(2, Math.min(7, Math.floor((gridW + 5) / 53)));
      const rows = Math.max(3, Math.min(6, Math.floor((gridH + 5) / 68)));
      const maxCards = Math.min(bay.files.length, cols * rows);
      const cardGap = 5;
      const cw = (gridW - (cols - 1) * cardGap) / cols;
      const ch = (gridH - (rows - 1) * cardGap) / rows;

      // Select representative & high-signal files (guarantee category diversity in zone mode!)
      const ranked = bay.files.slice().sort((a, b) => signalScore(b) - signalScore(a));
      const picked = [];
      const pickedSet = new Set();

      if (!byCatMode && maxCards >= 6) {
        const catsPresent = ["code", "doc", "data", "test"].filter((ck) => ranked.some((f) => f.cat === ck));
        if (catsPresent.length > 1) {
          const minPerCat = Math.max(1, Math.min(3, Math.floor(maxCards / (catsPresent.length * 2))));
          for (const ck of catsPresent) {
            let added = 0;
            for (const f of ranked) {
              if (f.cat === ck && !pickedSet.has(f.i)) {
                picked.push(f);
                pickedSet.add(f.i);
                added++;
                if (added >= minPerCat || picked.length >= maxCards) break;
              }
            }
          }
        }
      }
      for (const f of ranked) {
        if (picked.length >= maxCards) break;
        if (!pickedSet.has(f.i)) {
          picked.push(f);
          pickedSet.add(f.i);
        }
      }
      // Sort cards cleanly by category (Code -> Test -> Doc -> Data -> Other) then signal for crisp visual texture!
      const catOrd = { code: 0, test: 1, doc: 2, data: 3, other: 4 };
      picked.sort((a, b) => (catOrd[a.cat] ?? 5) - (catOrd[b.cat] ?? 5) || signalScore(b) - signalScore(a));

      for (let pi = 0; pi < picked.length; pi++) {
        const f = picked[pi];
        const col = pi % cols;
        const row = Math.floor(pi / cols);
        const fx = gridX + col * (cw + cardGap);
        const fy = gridY + row * (ch + cardGap);
        const born = isBorn(state, f);
        const isHov = focusIdx === f.i;
        const isConn = connectedSet.has(f.i);
        const dim = focusFile != null && connectedSet.size > 0 && !isConn;

        drawMnemonicCard(f, fx, fy, cw, ch, born, isHov, isConn, dim);
        fileAnchors[f.i] = { x: fx + cw / 2, y: fy + ch / 2, isCard: true, bay: bi };
        if (born) {
          hitList.push({ f, x: fx, y: fy, w: cw, h: ch, bayKey: bay.key, bayX: bx, bayY: by, bayW: bw, bayH });
        }
      }

      // Bottom proportional 100%-accounting micro-strip for ALL remaining files in this bay!
      const rest = ranked.filter((f) => !pickedSet.has(f.i));
      const trayY = by + bayH - microTrayH;
      ctx.fillStyle = pal.bandA;
      ctx.fillRect(bx + 1, trayY, bw - 2, microTrayH - 1);
      ctx.strokeStyle = pal.borderSubtle;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(bx + 1, trayY);
      ctx.lineTo(bx + bw - 1, trayY);
      ctx.stroke();

      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoBold || 580} 7.5px ${pal.fontMono}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      if (rest.length === 0) {
        ctx.fillText(`ALL ${bay.files.length} FILES SHOWN AS CARDS`, bx + 7, trayY + 13);
      } else {
        const restBorn = rest.filter((f) => isBorn(state, f)).length;
        ctx.fillText(fitText(ctx, `+${restBorn} MORE FILES (100% ACCOUNTED · HOVERABLE)`, bw - 14), bx + 7, trayY + 4);

        const barX0 = bx + 7;
        const barW = bw - 14;
        const barY = trayY + 16;
        const barH = 17;
        const weights = rest.map((f) => Math.max(1.2, Math.log10(f.loc + 10)));
        const wSum = weights.reduce((a, b) => a + b, 0) || 1;
        let mx = barX0;

        for (let ri = 0; ri < rest.length; ri++) {
          const f = rest[ri];
          const rw = (weights[ri] / wSum) * barW;
          const born = isBorn(state, f);
          const isHov = focusIdx === f.i;
          const isConn = connectedSet.has(f.i);
          const dim = focusFile != null && connectedSet.size > 0 && !isConn;

          const fh = Math.max(4, Math.min(barH, (Math.log10(f.loc + 10) / 4.8) * barH));
          const fy = barY + barH - fh;

          if (born) {
            const baseCol = fileColor(f, ds, state, pal);
            ctx.fillStyle = isHov ? hoverFill(baseCol, pal) : baseCol;
            ctx.globalAlpha = isHov || isConn ? 1 : dim ? 0.16 : 0.72;
            ctx.fillRect(mx, fy, Math.max(1, rw - (rw > 2.2 ? 0.4 : 0)), fh);
            if (isHov || isConn) {
              ctx.strokeStyle = isHov ? pal.text : baseCol;
              ctx.lineWidth = isHov ? 1.5 : 1.1;
              ctx.strokeRect(mx - 0.5, barY, Math.max(3, rw + 1), barH);
            }
            ctx.globalAlpha = 1;
            hitList.push({ f, x: mx, y: barY, w: Math.max(2.5, rw), h: barH, bayKey: bay.key, bayX: bx, bayY: by, bayW: bw, bayH });
          } else {
            ctx.fillStyle = pal.borderSubtle;
            ctx.fillRect(mx, barY + barH - 2, Math.max(0.8, rw), 2);
          }

          fileAnchors[f.i] = { x: mx + rw / 2, y: fy + fh / 2, isCard: false, bay: bi };
          mx += rw;
        }
      }

      bx += bw + bayGap;
    }

    // Cast luminous curved cross-bay DEPENDENCY SIGHTLINES on hover!
    if (focusFile && isFileVisible(focusFile, state) && fileAnchors[focusIdx]) {
      const fa = fileAnchors[focusIdx];
      let inVis = 0,
        outVis = 0,
        crossBay = 0;

      const drawSightlines = (list, isIn) => {
        const sorted =
          list.length > 44
            ? list
                .slice()
                .sort(
                  (a, b) =>
                    (b.cyc ? 1000 : 0) +
                    (fileAnchors[isIn ? b.f : b.t]?.bay !== fa.bay ? 120 : 0) +
                    b.w -
                    ((a.cyc ? 1000 : 0) + (fileAnchors[isIn ? a.f : a.t]?.bay !== fa.bay ? 120 : 0) + a.w)
                )
            : list;
        let drawnIdx = 0;
        for (const e of sorted) {
          const otherIdx = isIn ? e.f : e.t;
          const other = ds.files[otherIdx];
          if (!isFileVisible(other, state)) continue;
          const oa = fileAnchors[otherIdx];
          if (!oa) continue;

          if (isIn) inVis++;
          else outVis++;
          if (oa.bay !== fa.bay) crossBay++;
          const isTail = drawnIdx >= 44;
          drawnIdx++;

          const x0 = isIn ? oa.x : fa.x;
          const y0 = isIn ? oa.y : fa.y;
          const x1 = isIn ? fa.x : oa.x;
          const y1 = isIn ? fa.y : oa.y;

          const dx = x1 - x0;
          const dy = y1 - y0;
          const dist = Math.hypot(dx, dy) || 1;
          const lift = Math.min(95, 22 + dist * 0.18);
          const cx = (x0 + x1) / 2;
          const cy = Math.min(y0, y1) - lift * (isIn ? 0.85 : 1.05);

          const isAlert = e.cyc || other.st === "sorry" || focusFile.st === "sorry";
          const col = isAlert ? "#dc2626" : isIn ? (pal.isDark ? "#60a5fa" : "#2563eb") : pal.isDark ? "#fb923c" : "#ea580c";

          ctx.save();
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.quadraticCurveTo(cx, cy, x1, y1);
          ctx.strokeStyle = col;
          if (!isTail) {
            // Soft luminous outer glow
            ctx.globalAlpha = pal.isDark ? 0.25 : 0.16;
            ctx.lineWidth = Math.min(7, 3.2 + Math.log2(e.w + 1) * 0.6);
            ctx.stroke();

            // Crisp core sightline
            ctx.globalAlpha = 0.92;
            ctx.lineWidth = Math.min(2.8, 1.1 + Math.log2(e.w + 1) * 0.35);
            if (e.cyc) ctx.setLineDash([5, 3]);
            ctx.stroke();
            ctx.setLineDash([]);

            // Endpoint beacon + directional arrowhead
            const ang = Math.atan2(y1 - cy, x1 - cx);
            drawArrowHead(ctx, x1, y1, ang, 6.5, col, 0.95);
            ctx.fillStyle = col;
            ctx.beginPath();
            ctx.arc(x0, y0, 3, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.globalAlpha = 0.16;
            ctx.lineWidth = 0.8;
            ctx.stroke();
          }
          ctx.restore();
        }
      };

      drawSightlines(inE[focusIdx] || [], true);
      drawSightlines(outE[focusIdx] || [], false);

      // Compact floating sightline readout pill top-right
      const pillTxt = `${focusFile.n}: ↓${inVis} in (blue) · ↑${outVis} out (orange) · ${crossBay} cross-bay`;
      ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
      const pw = Math.min(w * 0.45, ctx.measureText(pillTxt).width + 16);
      const px = w - padX - pw;
      rrect(ctx, px, 3, pw, 17, 4);
      ctx.fillStyle = pal.surface;
      ctx.fill();
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = pal.text;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(fitText(ctx, pillTxt, pw - 12), px + 8, 11.5);
    }

    return {
      hitTest(mx, my) {
        for (let i = hitList.length - 1; i >= 0; i--) {
          const it = hitList[i];
          if (mx >= it.x && mx <= it.x + it.w && my >= it.y && my <= it.y + it.h) {
            return {
              id: `bw:${it.f.i}`,
              idx: it.f.i,
              anchor: { x: it.x, y: it.y, w: it.w, h: it.h },
              enclosing: { id: `bay:${it.bayKey}`, x: it.bayX, y: it.bayY, w: it.bayW, h: it.bayH },
              tip: fileTip(it.f, ds, pal),
            };
          }
        }
        return null;
      },
    };
  };

  // =========================================================================
  // 3. PLATE 03: LOGICAL SYSTEM-BOUNDARY & MULTI-GRANULARITY ARCHITECTURE MAP
  // 3-Level Switchable Granularity:
  //   Level 0 (!optA && !zoomZone): Macro System Zones + Docked Interface Port
  //     Walls + Cohesion % + Overhead Contract Ribbons + Lower Violation Bus!
  //   Level 1 (optA && !zoomZone): Expanded Subsystem Modules inside Zone
  //     Enclosures + Inter-Module Contracts + Cross-Boundary Violations!
  //   Level 2 (zoomZone != null): Click ANY Zone to Drill Into its Internal
  //     Modules, File Cards, Docked Public Ports & Live Boundary Violation Lasers!
  // =========================================================================
  A.boundary_blueprint = function renderBoundaryBlueprint(ctx, w, h, ds, state, pal) {
    const visibleFiles = ds.files.filter((f) => isFileVisible(f, state));
    if (visibleFiles.length === 0) {
      drawEmptyNotice(ctx, w, h, pal, "No visible files — enable categories or advance the timeline.");
      return { hitTest: () => null, onClick: () => false };
    }

    const visSet = new Set(visibleFiles.map((f) => f.i));
    const visEdges = ds.edges.filter((e) => visSet.has(e.f) && visSet.has(e.t));

    // Architectural drafting blueprint dot-grid backdrop
    ctx.fillStyle = pal.isDark ? "rgba(96,165,250,0.09)" : "rgba(29,78,216,0.075)";
    for (let gx = 16; gx < w; gx += 22) {
      for (let gy = 16; gy < h; gy += 22) {
        ctx.fillRect(gx, gy, 1.1, 1.1);
      }
    }

    // Compute per-file external (cross-zone) & internal edge stats
    const nF = ds.files.length;
    const extIn = new Int32Array(nF);
    const extOut = new Int32Array(nF);
    const modExtIn = new Int32Array(nF);
    const modExtOut = new Int32Array(nF);
    const zIntE = new Map();
    const zExtE = new Map();
    const gIntE = new Map();
    const gExtE = new Map();

    for (const e of visEdges) {
      const u = ds.files[e.f];
      const v = ds.files[e.t];
      if (u.z === v.z) {
        zIntE.set(u.z, (zIntE.get(u.z) || 0) + 1);
      } else {
        extOut[u.i]++;
        extIn[v.i]++;
        zExtE.set(u.z, (zExtE.get(u.z) || 0) + 1);
        zExtE.set(v.z, (zExtE.get(v.z) || 0) + 1);
      }
      if (u.g === v.g) {
        gIntE.set(u.g, (gIntE.get(u.g) || 0) + 1);
      } else {
        modExtOut[u.i]++;
        modExtIn[v.i]++;
        gExtE.set(u.g, (gExtE.get(u.g) || 0) + 1);
        gExtE.set(v.g, (gExtE.get(v.g) || 0) + 1);
      }
    }

    const zKeys = Object.keys(ds.zones || {})
      .sort((a, b) => (ds.zones[a].rank ?? 0) - (ds.zones[b].rank ?? 0))
      .filter((zk) => visibleFiles.some((f) => f.z === zk));

    // Validate state.zoomZone
    if (state.zoomZone && !zKeys.includes(state.zoomZone)) {
      state.zoomZone = null;
    }

    // Identify Public Interface Ports per Zone (top cross-zone files)
    const zonePorts = new Map();
    const portFileSet = new Set();
    for (const zk of zKeys) {
      const zf = visibleFiles.filter((f) => f.z === zk);
      const ranked = zf
        .filter((f) => extIn[f.i] + extOut[f.i] > 0)
        .sort((a, b) => extIn[b.i] * 2.2 + extOut[b.i] - (extIn[a.i] * 2.2 + extOut[a.i]));
      const top = ranked.slice(0, Math.min(6, Math.max(3, Math.ceil(zf.length * 0.08))));
      zonePorts.set(zk, top);
      for (const p of top) portFileSet.add(p.i);
    }

    // Classify cross-zone violations!
    // 1. Reverse-layer leak: lower rank zone depending on higher rank zone
    // 2. Cross-zone SCC cycle edge
    // 3. Private-internal bypass: test/doc reaching past public ports into non-port internal file of rank-0/1 zone
    // 4. Cross-zone alert / Lean sorryAx fault propagation!
    const isLean = isLeanDataset(ds);
    function classifyEdgeViolation(e) {
      const u = ds.files[e.f];
      const v = ds.files[e.t];
      if (u.z === v.z) return null;
      const ru = ds.zones[u.z]?.rank ?? 0;
      const rv = ds.zones[v.z]?.rank ?? 0;
      if (e.cyc) return { kind: "cycle", sev: 3, label: "Cross-Boundary Cycle (SCC)" };
      if (ru < rv) return { kind: "reverse", sev: 3, label: "Upward / Reverse-Layer Leak" };
      if (isLean && (v.st === "sorry" || (v.ax & 8))) {
        return { kind: "sorry", sev: 3, label: "Cross-Boundary sorryAx Fault Propagation" };
      }
      if (!isLean && (v.st === "alert" || v.st === "sorry")) {
        return { kind: "sorry", sev: 3, label: "Cross-Boundary Alert Propagation" };
      }
      if ((u.cat === "test" || u.cat === "doc") && rv <= 1 && !portFileSet.has(v.i) && !BARREL_FILE_RE.test(v.n)) {
        return { kind: "bypass", sev: 2, label: "Private-Internal Encapsulation Bypass" };
      }
      if (ds.isDag && ru - rv >= 2) {
        return { kind: "skip", sev: 1, label: "Multi-Layer Skip Shortcut" };
      }
      return null;
    }

    const hits = [];

    // =====================================================================
    // LEVEL 2: ZOOMED ZONE DEEP-DIVE (Zone -> Modules -> Files + Boundary Ports!)
    // =====================================================================
    if (state.zoomZone) {
      const zk = state.zoomZone;
      const zm = ds.zones[zk];
      const zFiles = visibleFiles.filter((f) => f.z === zk);
      const zSet = new Set(zFiles.map((f) => f.i));
      const intCnt = zIntE.get(zk) || 0;
      const extCnt = zExtE.get(zk) || 0;
      const cohesion = intCnt + extCnt > 0 ? Math.round((intCnt / (intCnt + extCnt)) * 100) : 100;

      // Top Breadcrumb & Back Control Bar
      const backRect = { x: 12, y: 7, w: 142, h: 22 };
      const isBackHov = state.hoverId === "bb:back";
      rrect(ctx, backRect.x, backRect.y, backRect.w, backRect.h, 5);
      ctx.fillStyle = isBackHov ? hexA(pal.accent, 0.16) : pal.surface;
      ctx.fill();
      ctx.strokeStyle = isBackHov ? pal.accent : pal.borderStrong;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = isBackHov ? pal.accent : pal.text;
      ctx.font = `${pal.weightBold || 700} 10px ${pal.fontSans}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("← All System Zones", backRect.x + backRect.w / 2, backRect.y + backRect.h / 2);
      hits.push({
        type: "back",
        id: "bb:back",
        x: backRect.x,
        y: backRect.y,
        w: backRect.w,
        h: backRect.h,
        tip: { title: "Return to Macro System Blueprint", path: "Granularity Level 2 → Level 0", html: "Click to zoom back out to all system boundaries." },
      });

      ctx.fillStyle = zm.color;
      ctx.fillRect(164, 11, 5, 14);
      ctx.fillStyle = pal.text;
      ctx.font = `${pal.weightBold || 700} 12px ${pal.fontSans}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(
        fitText(ctx, `ZONE ZOOM: ${zm.label}  ·  ${zFiles.length} files  ·  Cohesion ${cohesion}% (${intCnt} int / ${extCnt} ext)`, w - 200),
        175,
        18
      );

      // Layout: Left External Callers Dock | Center Zoomed Zone Enclosure | Right External Dependencies Dock
      const dockW = Math.min(182, w * 0.155);
      const topY = 38;
      const mainH = h - topY - 14;
      const leftDockX = 12;
      const rightDockX = w - dockW - 12;
      const encX = leftDockX + dockW + 26;
      const encW = rightDockX - encX - 26;

      // Gather external inbound callers (other zone -> zk) & external outbound targets (zk -> other zone)
      const inCallers = new Map();
      const outTargets = new Map();
      const crossEdges = [];
      for (const e of visEdges) {
        const uIn = zSet.has(e.f);
        const vIn = zSet.has(e.t);
        if (uIn === vIn) continue;
        crossEdges.push(e);
        if (!uIn && vIn) {
          const prev = inCallers.get(e.f) || { f: ds.files[e.f], count: 0, viol: 0 };
          prev.count++;
          if (classifyEdgeViolation(e)) prev.viol++;
          inCallers.set(e.f, prev);
        } else if (uIn && !vIn) {
          const prev = outTargets.get(e.t) || { f: ds.files[e.t], count: 0, viol: 0 };
          prev.count++;
          if (classifyEdgeViolation(e)) prev.viol++;
          outTargets.set(e.t, prev);
        }
      }

      const topCallers = Array.from(inCallers.values()).sort((a, b) => b.viol * 5 + b.count - (a.viol * 5 + a.count)).slice(0, 12);
      const topTargets = Array.from(outTargets.values()).sort((a, b) => b.viol * 5 + b.count - (a.viol * 5 + a.count)).slice(0, 12);

      // Draw Central Zoomed Zone Architectural Enclosure
      rrect(ctx, encX, topY, encW, mainH, 0);
      ctx.fillStyle = pal.surface;
      ctx.fill();
      ctx.strokeStyle = zm.color;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Inner dashed encapsulation wall
      rrect(ctx, encX + 4, topY + 4, encW - 8, mainH - 8, 0);
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = hexA(zm.color, 0.35);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);

      // Public Interface Port Wall Strip docked along left/right inner edges of zoomed zone!
      const zPorts = zonePorts.get(zk) || [];
      const zPortSet = new Set(zPorts.map((p) => p.i));
      const portColW = Math.min(138, encW * 0.2);

      // Draw Public Ports strip on the left boundary wall of the zoomed enclosure
      const portWallX = encX + 10;
      const portWallY = topY + 26;
      const portWallH = mainH - 36;
      rrect(ctx, portWallX, portWallY, portColW, portWallH, 0);
      ctx.fillStyle = hexA(zm.color, pal.isDark ? 0.14 : 0.07);
      ctx.fill();
      ctx.strokeStyle = hexA(zm.color, 0.45);
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = zm.color;
      ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("PUBLIC PORT WALL", portWallX + 6, portWallY + 6);

      const posMap = new Map();
      const portStep = Math.min(54, (portWallH - 26) / Math.max(1, zPorts.length));
      zPorts.forEach((pf, pi) => {
        const py = portWallY + 22 + pi * portStep;
        const ph = Math.min(44, portStep - 6);
        const isHov = state.hoverIdx === pf.i || state.selFile === pf.i;

        // Protruding connector lug on zone's outer wall!
        ctx.fillStyle = zm.color;
        ctx.fillRect(encX - 5, py + ph / 2 - 4, 11, 8);

        rrect(ctx, portWallX + 5, py, portColW - 10, ph, 0);
        ctx.fillStyle = isHov ? hexA(zm.color, pal.isDark ? 0.24 : 0.14) : pal.surface;
        ctx.fill();
        ctx.strokeStyle = isHov ? pal.text : pf.st === "sorry" ? "#dc2626" : zm.color;
        ctx.lineWidth = isHov ? 2 : 1.2;
        ctx.stroke();

        ctx.fillStyle = pal.text;
        ctx.font = `${pal.weightBold || 700} 9px ${pal.fontSans}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(fitText(ctx, pf.n, portColW - 18), portWallX + 10, py + 5);

        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`;
        ctx.fillText(`↓${extIn[pf.i]} ext · ↑${extOut[pf.i]} ext`, portWallX + 10, py + 19);

        posMap.set(pf.i, { x: encX - 5, y: py + ph / 2, rx: portWallX + portColW - 5, ry: py + ph / 2 });
        hits.push({ type: "file", id: `bbf:${pf.i}`, idx: pf.i, x: portWallX + 5, y: py, w: portColW - 10, h: ph, enc: { id: "l2-portwall", x: portWallX, y: portWallY, w: portColW, h: portWallH }, tip: fileTip(pf, ds, pal) });
      });

      // Internal Subsystem Modules inside the rest of the zoomed enclosure!
      const modsX = portWallX + portColW + 12;
      const modsW = encX + encW - modsX - 10;
      const modsY = topY + 26;
      const modsH = mainH - 36;

      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("ENCAPSULATED SUBSYSTEM MODULES & INTERNAL FILES (CLICK FILE TO PIN CABLES)", modsX, topY + 11);

      const modKeys = Object.keys(ds.groups)
        .filter((gk) => zFiles.some((f) => f.g === gk))
        .sort((a, b) => (ds.groups[a].tier ?? 0) - (ds.groups[b].tier ?? 0));
      const mCols = modKeys.length <= 2 ? modKeys.length : Math.min(3, Math.ceil(Math.sqrt(modKeys.length * 1.4)));
      const mRows = Math.ceil(modKeys.length / Math.max(1, mCols));
      const mGap = 8;
      const mw = (modsW - (mCols - 1) * mGap) / Math.max(1, mCols);
      const mh = (modsH - (mRows - 1) * mGap) / Math.max(1, mRows);

      modKeys.forEach((gk, mi) => {
        const gm = ds.groups[gk];
        const mc = mi % mCols;
        const mr = Math.floor(mi / mCols);
        const mx0 = modsX + mc * (mw + mGap);
        const my0 = modsY + mr * (mh + mGap);
        const mFiles = zFiles
          .filter((f) => f.g === gk && !zPortSet.has(f.i))
          .sort((a, b) => b.in + b.out + extIn[b.i] * 3 - (a.in + a.out + extIn[a.i] * 3));

        const gi = gIntE.get(gk) || 0;
        const ge = gExtE.get(gk) || 0;
        const mCoh = gi + ge > 0 ? Math.round((gi / (gi + ge)) * 100) : 100;

        rrect(ctx, mx0, my0, mw, mh, 0);
        ctx.fillStyle = pal.bandA;
        ctx.fill();
        ctx.strokeStyle = hexA(gm.color, 0.65);
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Module header
        ctx.fillStyle = hexA(gm.color, pal.isDark ? 0.25 : 0.12);
        ctx.fillRect(mx0 + 1, my0 + 1, mw - 2, 20);
        ctx.fillStyle = pal.text;
        ctx.font = `${pal.weightBold || 700} 9.5px ${pal.fontSans}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(fitText(ctx, gm.label, mw - 64), mx0 + 6, my0 + 11);
        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`;
        ctx.textAlign = "right";
        ctx.fillText(`${mFiles.length}f · ${mCoh}%`, mx0 + mw - 6, my0 + 11);

        // File chips inside module
        const fx0 = mx0 + 6;
        const fy0 = my0 + 26;
        const fwAvail = mw - 12;
        const fhAvail = mh - 32;
        const fCols = Math.max(1, Math.min(3, Math.floor(fwAvail / 72)));
        const fRows = Math.max(1, Math.floor(fhAvail / 22));
        const maxChips = Math.min(mFiles.length, fCols * fRows);
        const chipW = (fwAvail - (fCols - 1) * 4) / fCols;
        const chipH = Math.min(20, (fhAvail - (Math.max(1, Math.ceil(maxChips / fCols)) - 1) * 3) / Math.max(1, Math.ceil(maxChips / fCols)));

        for (let fi = 0; fi < maxChips; fi++) {
          const f = mFiles[fi];
          const fc = fi % fCols;
          const fr = Math.floor(fi / fCols);
          const cx = fx0 + fc * (chipW + 4);
          const cy = fy0 + fr * (chipH + 3);
          const isHov = state.hoverIdx === f.i || state.selFile === f.i;
          const hasExtBypass = extIn[f.i] > 0;

          const fColChip = fileColor(f, ds, state, pal);
          rrect(ctx, cx, cy, chipW, chipH, 0);
          ctx.fillStyle = isHov ? hexA(fColChip, pal.isDark ? 0.26 : 0.15) : pal.surface;
          ctx.fill();
          ctx.strokeStyle = isHov ? pal.text : f.st === "sorry" ? "#dc2626" : hasExtBypass ? "#d97706" : pal.border;
          ctx.lineWidth = isHov ? 1.8 : hasExtBypass || f.st === "sorry" ? 1.3 : 0.75;
          ctx.stroke();

          ctx.fillStyle = isHov ? hoverFill(fColChip, pal) : fColChip;
          ctx.fillRect(cx + 1, cy + 1, 3, chipH - 2);

          ctx.fillStyle = pal.text;
          ctx.font = `${pal.weightMedium || 550} 8px ${pal.fontSans}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(fitText(ctx, shortName(f.n), chipW - 10), cx + 6, cy + chipH / 2);

          posMap.set(f.i, { x: cx + chipW / 2, y: cy + chipH / 2, rx: cx + chipW, ry: cy + chipH / 2 });
          hits.push({ type: "file", id: `bbf:${f.i}`, idx: f.i, x: cx, y: cy, w: chipW, h: chipH, enc: { id: `l2-mod:${gk}`, x: mx0, y: my0, w: mw, h: mh }, tip: fileTip(f, ds, pal) });
        }

        // Remaining unshown files mapped to module center
        for (let fi = maxChips; fi < mFiles.length; fi++) {
          posMap.set(mFiles[fi].i, { x: mx0 + mw / 2, y: my0 + mh - 6, rx: mx0 + mw, ry: my0 + mh - 6 });
        }
      });

      // Helper to render left/right External Neighbor Docks
      const drawExternalDock = (dx, title, list, isLeft) => {
        rrect(ctx, dx, topY, dockW, mainH, 0);
        ctx.fillStyle = pal.bandA;
        ctx.fill();
        ctx.strokeStyle = pal.border;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(fitText(ctx, title, dockW - 12), dx + 7, topY + 8);

        if (list.length === 0) {
          ctx.fillStyle = pal.textMuted;
          ctx.font = `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`;
          ctx.fillText("None (clean boundary)", dx + 7, topY + 28);
          return;
        }

        const step = Math.min(34, (mainH - 30) / list.length);
        list.forEach((item, idx) => {
          const f = item.f;
          const zCol = ds.zones[f.z]?.color || "#64748b";
          const iy = topY + 24 + idx * step;
          const ih = Math.min(28, step - 4);
          const isHov = state.hoverIdx === f.i || state.selFile === f.i;

          rrect(ctx, dx + 6, iy, dockW - 12, ih, 0);
          ctx.fillStyle = isHov ? hexA(zCol, pal.isDark ? 0.24 : 0.14) : pal.surface;
          ctx.fill();
          ctx.strokeStyle = isHov ? pal.text : item.viol > 0 ? "#dc2626" : zCol;
          ctx.lineWidth = isHov ? 1.8 : item.viol > 0 ? 1.4 : 0.9;
          ctx.stroke();

          ctx.fillStyle = zCol;
          ctx.fillRect(dx + 7, iy + 1, 3, ih - 2);

          ctx.fillStyle = pal.text;
          ctx.font = `${pal.weightBold || 700} 8.5px ${pal.fontSans}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "top";
          ctx.fillText(fitText(ctx, f.n, dockW - 44), dx + 13, iy + 3);

          ctx.fillStyle = pal.textMuted;
          ctx.font = `${pal.weightMonoBold || 580} 7.5px ${pal.fontMono}`;
          ctx.fillText(fitText(ctx, ds.zones[f.z]?.label.split(" ")[0] || f.z, dockW - 44), dx + 13, iy + 15);

          ctx.textAlign = "right";
          ctx.fillStyle = item.viol > 0 ? "#dc2626" : pal.textMeta;
          ctx.fillText(`${item.count}e`, dx + dockW - 10, iy + 9);

          posMap.set(f.i, { x: isLeft ? dx + dockW - 6 : dx + 6, y: iy + ih / 2 });
          hits.push({ type: "file", id: `bbf:${f.i}`, idx: f.i, x: dx + 6, y: iy, w: dockW - 12, h: ih, enc: { id: `l2-dock:${isLeft ? "in" : "out"}`, x: dx, y: topY, w: dockW, h: mainH }, tip: fileTip(f, ds, pal) });
        });
      };

      drawExternalDock(leftDockX, `INBOUND CALLERS (${inCallers.size})`, topCallers, true);
      drawExternalDock(rightDockX, `OUTBOUND DEPS (${outTargets.size})`, topTargets, false);

      // Draw exact file-to-file boundary cables!
      const pinIdx = state.hoverIdx != null ? state.hoverIdx : state.selFile;
      let drawn = 0;
      for (const e of crossEdges) {
        const pa = posMap.get(e.f);
        const pb = posMap.get(e.t);
        if (!pa || !pb) continue;
        const viol = classifyEdgeViolation(e);
        const touchesPin = pinIdx != null && (e.f === pinIdx || e.t === pinIdx);
        if (!touchesPin && !viol && drawn > 55) continue;
        drawn++;

        const ax = zSet.has(e.f) ? pa.rx || pa.x : pa.x;
        const ay = pa.y;
        const bx = zSet.has(e.t) ? pb.x : pb.x;
        const by = pb.y;
        const midX = (ax + bx) / 2;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.bezierCurveTo(midX, ay, midX, by, bx, by);
        const col = viol
          ? viol.sev >= 3
            ? "#dc2626"
            : "#d97706"
          : zSet.has(e.t)
            ? "#2563eb"
            : "#0d9488";
        ctx.strokeStyle = col;
        ctx.globalAlpha = touchesPin ? 0.96 : pinIdx != null ? 0.1 : viol ? 0.72 : 0.34;
        ctx.lineWidth = touchesPin ? 2.2 : viol ? 1.5 : 1;
        if (viol) ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      return {
        hitTest(mx, my) {
          for (let i = hits.length - 1; i >= 0; i--) {
            const it = hits[i];
            if (mx >= it.x && mx <= it.x + it.w && my >= it.y && my <= it.y + it.h) {
              return {
                id: it.id,
                idx: it.idx ?? null,
                type: it.type,
                anchor: { x: it.x, y: it.y, w: it.w, h: it.h },
                enclosing: it.enc || null,
                tip: it.tip,
              };
            }
          }
          return null;
        },
        onClick(hit) {
          if (!hit) return false;
          if (hit.type === "back") {
            state.zoomZone = null;
            state.selFile = null;
            return true;
          }
          if (hit.type === "file" && hit.idx != null) {
            state.selFile = state.selFile === hit.idx ? null : hit.idx;
            return true;
          }
          return false;
        },
      };
    }

    // =====================================================================
    // LEVEL 0 (Macro System Zones) & LEVEL 1 (Expanded Subsystem Modules)
    // =====================================================================
    const isModLevel = !!state.optA;
    const padX = 14;
    const upperChanH = 80;
    const lowerChanH = 92;
    const topBarH = 22;
    const encY = topBarH + upperChanH;
    const encH = Math.max(180, h - encY - lowerChanH - 8);
    const zGap = 14;
    const availW = w - padX * 2 - zGap * Math.max(0, zKeys.length - 1);

    // Header legend
    ctx.fillStyle = pal.textMuted;
    ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(
      isModLevel
        ? "LEVEL 1 · SUBSYSTEM MODULES INSIDE SYSTEM ZONES · TOP = CLEAN CONTRACTS · BOTTOM = BOUNDARY VIOLATIONS / CYCLES · CLICK ZONE TO DRILL"
        : "LEVEL 0 · MACRO SYSTEM BOUNDARIES & DOCKED INTERFACE PORT WALLS · TOP = CONTRACT RIBBONS · BOTTOM = VIOLATIONS · CLICK ANY ZONE TO ZOOM",
      padX,
      6
    );

    // Zone box widths (compressed power weighting so all zones are spacious)
    const zCounts = zKeys.map((zk) => visibleFiles.filter((f) => f.z === zk).length);
    const zWts = zCounts.map((c) => Math.pow(c, 0.28));
    const zWtSum = zWts.reduce((a, b) => a + b, 0) || 1;
    const zoneRects = new Map();
    const modRects = new Map();
    const portAnchors = new Map();

    let zx = padX;
    zKeys.forEach((zk, zi) => {
      const zw = (zWts[zi] / zWtSum) * availW;
      const zm = ds.zones[zk];
      const zFiles = visibleFiles.filter((f) => f.z === zk);
      const zLoc = zFiles.reduce((s, f) => s + f.loc, 0);
      const intCnt = zIntE.get(zk) || 0;
      const extCnt = zExtE.get(zk) || 0;
      const cohesion = intCnt + extCnt > 0 ? Math.round((intCnt / (intCnt + extCnt)) * 100) : 100;
      const isZHov = state.hoverId === `bbz:${zk}`;

      zoneRects.set(zk, { x: zx, y: encY, w: zw, h: encH, cx: zx + zw / 2, zm, zi, count: zFiles.length, cohesion });

      // Zone Architectural Enclosure (crisp square architectural frame!)
      rrect(ctx, zx, encY, zw, encH, 0);
      ctx.fillStyle = pal.surface;
      ctx.fill();
      ctx.strokeStyle = isZHov ? pal.accent : zm.color;
      ctx.lineWidth = isZHov ? 2.4 : 1.8;
      ctx.stroke();

      // Zone Header Band
      ctx.save();
      rrect(ctx, zx, encY, zw, encH, 0);
      ctx.clip();
      ctx.fillStyle = hexA(zm.color, pal.isDark ? 0.22 : 0.1);
      ctx.fillRect(zx, encY, zw, 40);
      ctx.fillStyle = zm.color;
      ctx.fillRect(zx, encY, zw, 3.5);
      ctx.restore();

      // Rank badge + Zone label
      rrect(ctx, zx + 7, encY + 8, 22, 14, 3);
      ctx.fillStyle = zm.color;
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`Z${zm.rank}`, zx + 18, encY + 15.2);

      ctx.fillStyle = pal.text;
      ctx.font = `${pal.weightBold || 700} 10.5px ${pal.fontSans}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(fitText(ctx, zm.label, zw - 38), zx + 33, encY + 15);

      // Cohesion % Gauge + Stats
      const cohCol = cohesion >= 65 ? "#15803d" : cohesion >= 40 ? "#d97706" : "#dc2626";
      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(fitText(ctx, `${zFiles.length}f · ${fmtK(zLoc)}L`, zw - 78), zx + 8, encY + 26);

      ctx.fillStyle = cohCol;
      ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
      ctx.textAlign = "right";
      ctx.fillText(`${cohesion}% coh`, zx + zw - 8, encY + 26);

      // Register zone click hit (behind ports/modules so specific ports take priority)
      hits.push({
        type: "zone",
        zoneKey: zk,
        id: `bbz:${zk}`,
        x: zx,
        y: encY,
        w: zw,
        h: encH,
        tip: {
          title: `${zm.label} (Click to Zoom In)`,
          path: `System Boundary Z${zm.rank} · ${zFiles.length} files · ${fmtK(zLoc)} LOC`,
          html:
            `${escHtml(zm.desc || "")}<br/>` +
            `<b>Cohesion: ${cohesion}%</b> (${intCnt} internal edges vs ${extCnt} cross-boundary edges)<br/>` +
            `<i>Click enclosure to drill down into internal modules &amp; boundary violation cables.</i>`,
        },
      });

      const innerY = encY + 46;
      const innerH = encH - 54;

      if (!isModLevel) {
        // LEVEL 0: Split enclosure into DOCKED PUBLIC INTERFACE PORT WALL (top) + ENCAPSULATED INTERNALS (bottom)
        const ports = (zonePorts.get(zk) || []).slice(0, 5);
        const portSecH = Math.min(innerH * 0.56, 22 + ports.length * 25);

        // Public Interface Port Wall container
        ctx.fillStyle = hexA(zm.color, pal.isDark ? 0.11 : 0.055);
        rrect(ctx, zx + 6, innerY, zw - 12, portSecH, 0);
        ctx.fill();
        ctx.strokeStyle = hexA(zm.color, 0.35);
        ctx.lineWidth = 0.8;
        ctx.stroke();

        ctx.fillStyle = zm.color;
        ctx.font = `${pal.weightMonoBold || 580} 7.5px ${pal.fontMono}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText("INTERFACE PORT WALL", zx + 11, innerY + 5);

        const pStep = (portSecH - 20) / Math.max(1, ports.length);
        ports.forEach((pf, pi) => {
          const py = innerY + 18 + pi * pStep;
          const ph = Math.min(21, pStep - 3);
          const isHov = state.hoverIdx === pf.i;
          const isInboundHeavy = extIn[pf.i] >= extOut[pf.i];

          // Docked brass/colored connector pin right onto the outer boundary wall!
          const lugX = isInboundHeavy ? zx + zw - 3 : zx - 4;
          ctx.fillStyle = isInboundHeavy ? "#2563eb" : "#ea580c";
          ctx.fillRect(lugX, py + ph / 2 - 3, 7, 6);

          rrect(ctx, zx + 10, py, zw - 20, ph, 0);
          ctx.fillStyle = isHov ? hexA(zm.color, pal.isDark ? 0.24 : 0.14) : pal.surface;
          ctx.fill();
          ctx.strokeStyle = isHov ? pal.text : pf.st === "sorry" ? "#dc2626" : pal.border;
          ctx.lineWidth = isHov ? 1.8 : pf.st === "sorry" ? 1.5 : 0.8;
          ctx.stroke();

          ctx.fillStyle = pal.text;
          ctx.font = `${pal.weightBold || 700} 8.5px ${pal.fontSans}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(fitText(ctx, pf.n, zw - 66), zx + 15, py + ph / 2);

          ctx.fillStyle = pal.textMuted;
          ctx.font = `${pal.weightMonoBold || 580} 7.5px ${pal.fontMono}`;
          ctx.textAlign = "right";
          ctx.fillText(`↓${extIn[pf.i]} ↑${extOut[pf.i]}`, zx + zw - 14, py + ph / 2);

          portAnchors.set(pf.i, { x: zx + zw / 2, y: py + ph / 2 });
          hits.push({ type: "file", id: `bbp:${pf.i}`, idx: pf.i, zoneKey: zk, x: zx + 10, y: py, w: zw - 20, h: ph, tip: fileTip(pf, ds, pal) });
        });

        // Encapsulated Internal Modules & Micro-Cells below Port Wall!
        const intY = innerY + portSecH + 7;
        const intH = Math.max(36, encY + encH - intY - 8);
        const modKeys = Object.keys(ds.groups).filter((gk) => zFiles.some((f) => f.g === gk));

        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightMonoBold || 580} 7.5px ${pal.fontMono}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(`ENCAPSULATED INTERNALS (${modKeys.length} mod)`, zx + 9, intY);

        const mAreaY = intY + 13;
        const mAreaH = Math.max(18, intH - 15);
        const mStep = mAreaH / Math.max(1, modKeys.length);

        modKeys.forEach((gk, mi) => {
          const gm = ds.groups[gk];
          const mf = zFiles.filter((f) => f.g === gk);
          const my = mAreaY + mi * mStep;
          const mh = Math.max(12, mStep - 3);

          rrect(ctx, zx + 8, my, zw - 16, mh, 0);
          ctx.fillStyle = pal.bandA;
          ctx.fill();
          ctx.strokeStyle = hexA(gm.color, 0.45);
          ctx.lineWidth = 0.75;
          ctx.stroke();

          ctx.fillStyle = gm.color;
          ctx.fillRect(zx + 9, my + 1, 3, mh - 2);

          ctx.fillStyle = pal.textMeta;
          ctx.font = `${pal.weightMedium || 550} 8px ${pal.fontSans}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(fitText(ctx, gm.label, zw - 56), zx + 15, my + mh / 2);

          ctx.fillStyle = pal.textMuted;
          ctx.font = `${pal.weightMonoBold || 580} 7.5px ${pal.fontMono}`;
          ctx.textAlign = "right";
          ctx.fillText(`${mf.length}f`, zx + zw - 12, my + mh / 2);
        });
      } else {
        // LEVEL 1: Expanded Subsystem Modules inside each Zone Enclosure!
        const modKeys = Object.keys(ds.groups)
          .filter((gk) => zFiles.some((f) => f.g === gk))
          .sort((a, b) => (ds.groups[a].tier ?? 0) - (ds.groups[b].tier ?? 0));
        const mGap = 5;
        const mH = (innerH - (modKeys.length - 1) * mGap) / Math.max(1, modKeys.length);

        modKeys.forEach((gk, mi) => {
          const gm = ds.groups[gk];
          const mf = zFiles.filter((f) => f.g === gk).sort((a, b) => modExtIn[b.i] + modExtOut[b.i] - (modExtIn[a.i] + modExtOut[a.i]));
          const my = innerY + mi * (mH + mGap);
          const gi = gIntE.get(gk) || 0;
          const ge = gExtE.get(gk) || 0;
          const mCoh = gi + ge > 0 ? Math.round((gi / (gi + ge)) * 100) : 100;
          const isMHov = state.hoverId === `bbm:${gk}`;

          modRects.set(gk, { x: zx + 7, y: my, w: zw - 14, h: mH, cx: zx + zw / 2, cy: my + mH / 2, zk, gm });

          rrect(ctx, zx + 7, my, zw - 14, mH, 0);
          ctx.fillStyle = isMHov ? hexA(gm.color, 0.14) : pal.bandA;
          ctx.fill();
          ctx.strokeStyle = isMHov ? pal.accent : gm.color;
          ctx.lineWidth = isMHov ? 1.8 : 1.1;
          ctx.stroke();

          ctx.fillStyle = gm.color;
          ctx.fillRect(zx + 8, my + 1, 3.5, mH - 2);

          ctx.fillStyle = pal.text;
          ctx.font = `${pal.weightBold || 700} 8.5px ${pal.fontSans}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "top";
          ctx.fillText(fitText(ctx, gm.label, zw - 62), zx + 15, my + 4);

          ctx.fillStyle = pal.textMuted;
          ctx.font = `${pal.weightMonoBold || 580} 7.5px ${pal.fontMono}`;
          ctx.textAlign = "right";
          ctx.fillText(`${mf.length}f·${mCoh}%`, zx + zw - 11, my + 4.5);

          // Mini file heat strip inside module + top port name
          if (mH >= 28) {
            const topP = mf[0];
            if (topP && mH >= 38) {
              ctx.fillStyle = pal.textMuted;
              ctx.font = `${pal.weightMonoNormal || 400} 7.5px ${pal.fontMono}`;
              ctx.textAlign = "left";
              ctx.fillText(fitText(ctx, `port: ${topP.n}`, zw - 28), zx + 15, my + 16);
            }
            const stripY = my + mH - 10;
            const stripW = zw - 26;
            const shown = Math.min(mf.length, 40);
            const cellW = stripW / Math.max(1, shown);
            for (let fi = 0; fi < shown; fi++) {
              const f = mf[fi];
              ctx.fillStyle = f.st === "sorry" ? "#dc2626" : fileColor(f, ds, state, pal);
              ctx.globalAlpha = state.hoverIdx === f.i ? 1 : 0.72;
              ctx.fillRect(zx + 15 + fi * cellW, stripY, Math.max(1.2, cellW - 0.6), 6);
              hits.push({
                type: "file",
                id: `bbmf:${f.i}`,
                idx: f.i,
                x: zx + 15 + fi * cellW,
                y: stripY - 1,
                w: Math.max(3, cellW),
                h: 8,
                tip: fileTip(f, ds, pal),
              });
            }
            ctx.globalAlpha = 1;
          }

          hits.push({
            type: "zone",
            zoneKey: zk,
            id: `bbm:${gk}`,
            x: zx + 7,
            y: my,
            w: zw - 14,
            h: Math.min(20, mH),
            tip: {
              title: `${gm.label} (Click to Zoom Zone)`,
              path: `Zone: ${zm.label} · ${mf.length} files · Cohesion ${mCoh}%`,
              html: `${escHtml(gm.desc || "")}<br/>Internal edges: <b>${gi}</b> · Cross-module edges: <b>${ge}</b>`,
            },
          });
        });
      }

      zx += zw + zGap;
    });

    // Aggregate inter-zone Clean Contract Ribbons (Upper Channel) & Boundary Violations (Lower Channel)!
    const cleanMap = new Map();
    const violMap = new Map();
    for (const e of visEdges) {
      const u = ds.files[e.f];
      const v = ds.files[e.t];
      if (u.z === v.z) continue;
      const viol = classifyEdgeViolation(e);
      if (viol) {
        const vk = `${u.z}|${v.z}|${viol.kind}`;
        const rec = violMap.get(vk) || { fz: u.z, tz: v.z, viol, count: 0, weight: 0, samples: [] };
        rec.count++;
        rec.weight += e.w;
        if (rec.samples.length < 4) rec.samples.push(`${escHtml(u.n)} → ${escHtml(v.n)}`);
        violMap.set(vk, rec);
      } else {
        const ck = `${u.z}|${v.z}`;
        const rec = cleanMap.get(ck) || { fz: u.z, tz: v.z, count: 0, weight: 0, samples: [] };
        rec.count++;
        rec.weight += e.w;
        if (rec.samples.length < 4) rec.samples.push(`${escHtml(u.n)} → ${escHtml(v.n)}`);
        cleanMap.set(ck, rec);
      }
    }

    const cleanRibbons = Array.from(cleanMap.values()).sort((a, b) => b.count - a.count);
    const violRibbons = Array.from(violMap.values()).sort((a, b) => b.viol.sev - a.viol.sev || b.count - a.count);

    // Draw UPPER CLEAN CONTRACT RIBBONS (sweeping overhead architectural arches!)
    const pillPlaced = [];
    cleanRibbons.forEach((rb, ri) => {
      const za = zoneRects.get(rb.fz);
      const zb = zoneRects.get(rb.tz);
      if (!za || !zb) return;
      const span = Math.abs(za.zi - zb.zi);
      const ax = za.cx + (zb.cx > za.cx ? 14 : -14) + ((ri % 3) - 1) * 8;
      const bx = zb.cx + (za.cx > zb.cx ? 14 : -14) + ((ri % 3) - 1) * 8;
      const archH = Math.min(upperChanH - 12, 22 + span * 16 + (ri % 3) * 6);
      const peakY = encY - archH;
      const midX = (ax + bx) / 2;

      const key = `bbr:c:${ri}`;
      const isHov = state.hoverId === key || (state.hoverIdx != null && (ds.files[state.hoverIdx].z === rb.fz || ds.files[state.hoverIdx].z === rb.tz));
      const dim = state.hoverId?.startsWith("bbr:") && !isHov;
      const lw = Math.min(10, 1.8 + Math.log2(rb.count + 1) * 1.15);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ax, encY);
      ctx.bezierCurveTo(ax, peakY, bx, peakY, bx, encY);
      ctx.strokeStyle = za.zm.color;
      ctx.globalAlpha = isHov ? 0.92 : dim ? 0.1 : 0.45;
      ctx.lineWidth = lw;
      ctx.stroke();

      // Directional arrowhead arriving at target zone top boundary
      drawArrowHead(ctx, bx, encY - 1, Math.PI / 2, Math.min(8, 4.5 + lw * 0.4), za.zm.color, isHov ? 1 : dim ? 0.15 : 0.85);

      // Non-overlapping edge-count pill at arch apex
      const lbl = `${rb.count}e`;
      ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
      const pw = ctx.measureText(lbl).width + 8;
      const py = peakY + archH * 0.22;
      if (!pillPlaced.some((p) => Math.abs(p.x - midX) < (p.w + pw) / 2 + 4 && Math.abs(p.y - py) < 14)) {
        pillPlaced.push({ x: midX, y: py, w: pw });
        rrect(ctx, midX - pw / 2, py - 7, pw, 14, 4);
        ctx.globalAlpha = dim ? 0.25 : 0.95;
        ctx.fillStyle = pal.surface;
        ctx.fill();
        ctx.strokeStyle = isHov ? pal.accent : za.zm.color;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = pal.text;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(lbl, midX, py + 0.3);
      }
      ctx.restore();

      hits.push({
        type: "ribbon",
        id: key,
        x: midX - Math.max(16, pw / 2 + 4),
        y: py - 10,
        w: Math.max(32, pw + 8),
        h: 20,
        tip: {
          title: `${za.zm.label}  ──▶  ${zb.zm.label}`,
          path: "Clean Inter-Zone Architectural Contract",
          html: `<b>${rb.count}</b> cross-boundary file edges · <b>${rb.weight.toLocaleString()}</b> references<br/>Examples: <span style="font-family:var(--font-mono)">${rb.samples.join(", ")}</span>`,
        },
      });
    });

    // Draw LOWER BOUNDARY VIOLATIONS / FEEDBACK / FAULT CHANNEL!
    const botY = encY + encH;
    const violPillPlaced = [];
    if (violRibbons.length === 0) {
      ctx.fillStyle = "#15803d";
      ctx.font = `${pal.weightMonoBold || 580} 10px ${pal.fontMono}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("✓ ZERO CROSS-BOUNDARY VIOLATIONS OR CYCLES DETECTED UNDER CURRENT FILTERS", w / 2, botY + lowerChanH * 0.48);
    } else {
      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.fillText(
        isLean
          ? "LOWER CHANNEL: CROSS-BOUNDARY sorryAx FAULT PROPAGATION & MULTI-LAYER SHORTCUTS (HOVER PILLS TO INSPECT)"
          : ds.isDag
            ? "LOWER CHANNEL: CROSS-BOUNDARY ALERTS & MULTI-LAYER SHORTCUTS (HOVER PILLS TO INSPECT)"
            : "LOWER CHANNEL: BOUNDARY VIOLATIONS — RED DASHED = CYCLES / REVERSE-LAYER LEAKS · AMBER = PRIVATE INTERNAL BYPASSES",
        padX,
        h - 4
      );

      violRibbons.forEach((rb, ri) => {
        const za = zoneRects.get(rb.fz);
        const zb = zoneRects.get(rb.tz);
        if (!za || !zb) return;
        const span = Math.abs(za.zi - zb.zi);
        const ax = za.cx + ((ri % 3) - 1) * 12;
        const bx = zb.cx + ((ri % 3) - 1) * 12;
        const drop = Math.min(lowerChanH - 30, 18 + span * 12 + (ri % 3) * 5);
        const peakY = botY + drop;
        const midX = (ax + bx) / 2;

        const key = `bbr:v:${ri}`;
        const isHov = state.hoverId === key;
        const dim = state.hoverId?.startsWith("bbr:") && !isHov;
        const col = rb.viol.sev >= 3 ? "#dc2626" : rb.viol.sev === 2 ? "#d97706" : "#6366f1";
        const lw = Math.min(6, 1.5 + Math.log2(rb.count + 1) * 0.85);

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ax, botY);
        ctx.bezierCurveTo(ax, peakY, bx, peakY, bx, botY);
        ctx.strokeStyle = col;
        ctx.globalAlpha = isHov ? 0.98 : dim ? 0.12 : 0.72;
        ctx.lineWidth = lw;
        ctx.setLineDash(rb.viol.sev >= 2 ? [5, 3] : [2, 2]);
        ctx.stroke();
        ctx.setLineDash([]);

        drawArrowHead(ctx, bx, botY + 1, -Math.PI / 2, 6, col, isHov ? 1 : dim ? 0.15 : 0.9);

        const tag =
          rb.viol.kind === "cycle"
            ? `↻ ${rb.count}`
            : rb.viol.kind === "reverse"
              ? `↑ ${rb.count}`
              : rb.viol.kind === "sorry"
                ? `★ ${rb.count}`
                : rb.viol.kind === "bypass"
                  ? `⚡ ${rb.count}`
                  : `⇢ ${rb.count}`;
        ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
        const pw = ctx.measureText(tag).width + 10;
        const py = peakY - drop * 0.22;
        if (!violPillPlaced.some((p) => Math.abs(p.x - midX) < (p.w + pw) / 2 + 4 && Math.abs(p.y - py) < 15)) {
          violPillPlaced.push({ x: midX, y: py, w: pw });
          rrect(ctx, midX - pw / 2, py - 7.5, pw, 15, 4);
          ctx.globalAlpha = dim ? 0.25 : 0.98;
          ctx.fillStyle = pal.surface;
          ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = isHov ? 1.8 : 1.1;
          ctx.stroke();
          ctx.fillStyle = col;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(tag, midX, py + 0.3);
        }
        ctx.restore();

        hits.push({
          type: "ribbon",
          id: key,
          x: midX - Math.max(18, pw / 2 + 4),
          y: py - 10,
          w: Math.max(36, pw + 8),
          h: 20,
          tip: {
            title: `${rb.viol.label}: ${za.zm.label} → ${zb.zm.label}`,
            path: `Boundary Violation Audit · ${rb.count} offending edges`,
            html: `<b>${rb.count}</b> edges (${rb.weight.toLocaleString()} refs) crossing boundary.<br/>Top pairs: <span style="font-family:var(--font-mono)">${rb.samples.join("<br/>")}</span>`,
          },
        });
      });
    }

    // Level 0 Port Hover Sightlines + Level 1 Live Inter-Module Contract & Violation Curves!
    if (!isModLevel && state.hoverIdx != null && portAnchors.has(state.hoverIdx)) {
      const pf = ds.files[state.hoverIdx];
      const pa = portAnchors.get(state.hoverIdx);
      const zConn = new Map();
      for (const e of visEdges) {
        if (e.f === pf.i && ds.files[e.t].z !== pf.z) {
          const k = `out:${ds.files[e.t].z}`;
          const prev = zConn.get(k) || { z: ds.files[e.t].z, isIn: false, count: 0, viol: false };
          prev.count++;
          if (classifyEdgeViolation(e)) prev.viol = true;
          zConn.set(k, prev);
        } else if (e.t === pf.i && ds.files[e.f].z !== pf.z) {
          const k = `in:${ds.files[e.f].z}`;
          const prev = zConn.get(k) || { z: ds.files[e.f].z, isIn: true, count: 0, viol: false };
          prev.count++;
          if (classifyEdgeViolation(e)) prev.viol = true;
          zConn.set(k, prev);
        }
      }
      for (const rec of zConn.values()) {
        const zb = zoneRects.get(rec.z);
        if (!zb) continue;
        const x0 = rec.isIn ? zb.cx : pa.x;
        const y0 = rec.isIn ? zb.y + 44 : pa.y;
        const x1 = rec.isIn ? pa.x : zb.cx;
        const y1 = rec.isIn ? pa.y : zb.y + 44;
        const col = rec.viol ? "#dc2626" : rec.isIn ? "#2563eb" : "#ea580c";
        const midX = (x0 + x1) / 2;
        const midY = Math.min(y0, y1) - 34;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(midX, midY, x1, y1);
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = Math.min(4, 1.5 + Math.log2(rec.count + 1) * 0.7);
        if (rec.viol) ctx.setLineDash([5, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
        drawArrowHead(ctx, x1, y1, Math.atan2(y1 - midY, x1 - midX), 6.5, col, 0.95);
        ctx.restore();
      }
    } else if (isModLevel) {
      // Draw crisp inter-module curves when hovering a module or file (plus top ambient cross-module violations!)
      const focusMod =
        state.hoverId?.startsWith("bbm:")
          ? state.hoverId.slice(4)
          : state.hoverIdx != null
            ? ds.files[state.hoverIdx]?.g
            : null;
      const modPairs = new Map();
      for (const e of visEdges) {
        const u = ds.files[e.f];
        const v = ds.files[e.t];
        if (u.g === v.g) continue;
        const viol = classifyEdgeViolation(e);
        if (focusMod && u.g !== focusMod && v.g !== focusMod) continue;
        if (!focusMod && !viol) continue;
        const mk = `${u.g}|${v.g}|${viol ? viol.kind : "ok"}`;
        const prev = modPairs.get(mk) || { fg: u.g, tg: v.g, viol, count: 0 };
        prev.count++;
        modPairs.set(mk, prev);
      }
      const mList = Array.from(modPairs.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, focusMod ? 24 : 14);
      for (const mp of mList) {
        const ma = modRects.get(mp.fg);
        const mb = modRects.get(mp.tg);
        if (!ma || !mb) continue;
        const sameZone = ma.zk === mb.zk;
        const x0 = sameZone ? ma.x + ma.w - 4 : mb.cx > ma.cx ? ma.x + ma.w : ma.x;
        const y0 = ma.cy;
        const x1 = sameZone ? mb.x + mb.w - 4 : mb.cx > ma.cx ? mb.x : mb.x + mb.w;
        const y1 = mb.cy;
        const cx = sameZone ? x0 + 22 : (x0 + x1) / 2;
        const cy = sameZone ? (y0 + y1) / 2 : (y0 + y1) / 2 - 18;
        const col = mp.viol
          ? mp.viol.sev >= 3
            ? "#dc2626"
            : "#d97706"
          : mp.fg === focusMod
            ? "#ea580c"
            : "#2563eb";
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cx, cy, x1, y1);
        ctx.strokeStyle = col;
        ctx.globalAlpha = focusMod ? 0.88 : 0.42;
        ctx.lineWidth = Math.min(3.2, 1.1 + Math.log2(mp.count + 1) * 0.45);
        if (mp.viol) ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
        drawArrowHead(ctx, x1, y1, Math.atan2(y1 - cy, x1 - cx), 5.5, col, focusMod ? 0.95 : 0.6);
        ctx.restore();
      }
    }

    return {
      hitTest(mx, my) {
        // Check high-priority elements (ribbons, ports, files) before background zone enclosures!
        for (let i = hits.length - 1; i >= 0; i--) {
          const it = hits[i];
          if (it.type === "zone") continue;
          if (mx >= it.x && mx <= it.x + it.w && my >= it.y && my <= it.y + it.h) {
            const zKey = it.zoneKey || (it.idx != null ? ds.files[it.idx]?.z : null);
            const zr = zKey && it.type !== "ribbon" ? zoneRects.get(zKey) : null;
            return {
              id: it.id,
              idx: it.idx ?? null,
              type: it.type,
              zoneKey: it.zoneKey,
              anchor: { x: it.x, y: it.y, w: it.w, h: it.h },
              enclosing: zr ? { id: `bbz:${zKey}`, x: zr.x, y: zr.y, w: zr.w, h: zr.h } : null,
              tip: it.tip,
            };
          }
        }
        for (let i = hits.length - 1; i >= 0; i--) {
          const it = hits[i];
          if (it.type !== "zone") continue;
          if (mx >= it.x && mx <= it.x + it.w && my >= it.y && my <= it.y + it.h) {
            return {
              id: it.id,
              idx: null,
              type: it.type,
              zoneKey: it.zoneKey,
              anchor: { x: it.x, y: it.y, w: it.w, h: it.h },
              enclosing: { id: `bbz:${it.zoneKey}`, x: it.x, y: it.y, w: it.w, h: it.h },
              tip: it.tip,
            };
          }
        }
        return null;
      },
      onClick(hit) {
        if (hit && hit.zoneKey) {
          state.zoomZone = hit.zoneKey;
          state.selFile = null;
          return true;
        }
        return false;
      },
    };
  };

  // =========================================================================
  // 4. PLATE 10: MULTI-AXIS COMPLEXITY × COUPLING × CATEGORY TERRAIN
  // Plots ALL 1,234 files simultaneously on continuous log axes with:
  //   - True 2D Gaussian Kernel-Density Marching-Squares Topographic Contours
  //   - 4 Labeled Insight Quadrants with live counts
  //   - Distinct Category Glyphs (code bracket, folded page, data hexagon,
  //     test diamond, pulsing crimson sorry star)
  //   - Zero-overlap Outlier Landmark Callouts
  //   - Curved Hover Dependency Rays across the terrain!
  // =========================================================================
  A.scatter_terrain = function renderScatterTerrain(ctx, w, h, ds, state, pal) {
    const { inE, outE } = buildAdjacency(ds);
    const altY = !!state.optA; // false = Coupling log2(in+out+1), true = Churn log2(cm+1) or Proof Stratum f.l

    const padL = 58;
    const padR = 22;
    const padT = 30;
    const padB = 42;
    const plotW = Math.max(120, w - padL - padR);
    const plotH = Math.max(120, h - padT - padB);

    // Compute stable axis ranges over the FULL dataset so timeline scrubbing doesn't jump axes!
    const xVal = (f) => Math.log10(Math.max(1, f.loc || 1) + 1);
    const yVal = (f) => {
      if (!altY) return Math.log2((f.in || 0) + (f.out || 0) + 1);
      if (ds.isDag) return f.l || 0;
      return Math.log2((f.cm || 1) + 1);
    };

    let xMin = Infinity,
      xMax = -Infinity,
      yMin = 0,
      yMax = 1;
    for (const f of ds.files) {
      const xv = xVal(f);
      const yv = yVal(f);
      if (xv < xMin) xMin = xv;
      if (xv > xMax) xMax = xv;
      if (yv > yMax) yMax = yv;
    }
    xMin = Math.max(0, Math.floor(xMin * 2) / 2 - 0.15);
    xMax = xMax + 0.25;
    yMax = yMax * 1.08 + 0.2;

    const toX = (xv) => padL + ((xv - xMin) / Math.max(0.1, xMax - xMin)) * plotW;
    const toY = (yv) => padT + plotH - ((yv - yMin) / Math.max(0.1, yMax - yMin)) * plotH;

    // Collect visible points (with tiny deterministic micro-jitter ONLY for exact integer ties at y=0!)
    const visPts = [];
    const ptByIdx = new Array(ds.files.length);
    for (const f of ds.files) {
      if (!isFileVisible(f, state)) continue;
      const xv = xVal(f);
      const yv = yVal(f);
      let px = toX(xv);
      let py = toY(yv);
      if (!altY && (f.in || 0) + (f.out || 0) === 0) {
        py -= hash01(f.i * 37 + 5) * 14 + 2;
      } else {
        px += (hash01(f.i * 19 + 3) - 0.5) * 2.2;
        py += (hash01(f.i * 29 + 7) - 0.5) * 2.2;
      }
      px = Math.max(padL + 4, Math.min(padL + plotW - 4, px));
      py = Math.max(padT + 4, Math.min(padT + plotH - 4, py));
      const r =
        f.st === "sorry"
          ? 6.5
          : Math.max(3.0, Math.min(7.8, 2.8 + Math.log2((f.wsi || 0) + (f.sc || 0) * 0.25 + 2) * 0.55));
      const pt = { f, x: px, y: py, xv, yv, r };
      visPts.push(pt);
      ptByIdx[f.i] = pt;
    }

    // Plot surface
    ctx.fillStyle = pal.surface;
    ctx.fillRect(padL, padT, plotW, plotH);

    if (visPts.length === 0) {
      ctx.strokeStyle = pal.border;
      ctx.strokeRect(padL, padT, plotW, plotH);
      drawEmptyNotice(ctx, w, h, pal, "No visible files match current Category & Timeline filters.");
      return { hitTest: () => null };
    }

    // -----------------------------------------------------------------------
    // 1. 2D GAUSSIAN KERNEL-DENSITY TOPOGRAPHIC CONTOUR BANDS (Cached + Marching Squares!)
    // -----------------------------------------------------------------------
    const GX = 48;
    const GY = 30;
    const catSig = ["code", "test", "doc", "data", "other"].map((c) => (isCatActive(state, c) ? "1" : "0")).join("");
    const tBucket = Math.round(((state && typeof state.timeT === "number" ? state.timeT : 1) || 1) * 40);
    const cacheKey = `${ds.id}|${altY ? 1 : 0}|${catSig}|${tBucket}`;

    let gridObj = ds._kdeCache && ds._kdeCache.key === cacheKey ? ds._kdeCache : null;
    if (!gridObj) {
      const grid = new Float32Array(GX * GY);
      const rad = 3;
      const sigma2 = 2.6;
      for (let i = 0; i < visPts.length; i++) {
        const pt = visPts[i];
        const gx = ((pt.x - padL) / plotW) * (GX - 1);
        const gy = ((pt.y - padT) / plotH) * (GY - 1);
        const ix0 = Math.max(0, Math.floor(gx) - rad);
        const ix1 = Math.min(GX - 1, Math.ceil(gx) + rad);
        const iy0 = Math.max(0, Math.floor(gy) - rad);
        const iy1 = Math.min(GY - 1, Math.ceil(gy) + rad);
        for (let iy = iy0; iy <= iy1; iy++) {
          const dy = iy - gy;
          for (let ix = ix0; ix <= ix1; ix++) {
            const dx = ix - gx;
            const d2 = dx * dx + dy * dy;
            if (d2 <= rad * rad + 1) {
              grid[iy * GX + ix] += Math.exp(-d2 / sigma2);
            }
          }
        }
      }
      let peak = 0.001;
      for (let i = 0; i < grid.length; i++) if (grid[i] > peak) peak = grid[i];
      gridObj = { key: cacheKey, grid, peak };
      ds._kdeCache = gridObj;
    }

    const { grid, peak } = gridObj;
    const cellW = plotW / (GX - 1);
    const cellH = plotH / (GY - 1);
    const levels = [0.1, 0.24, 0.42, 0.64, 0.84];
    const bandTone = ds.isDag ? "#0d9488" : "#2563eb";

    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();

    // Soft filled elevation shading
    for (let iy = 0; iy < GY - 1; iy++) {
      for (let ix = 0; ix < GX - 1; ix++) {
        const v = (grid[iy * GX + ix] + grid[iy * GX + ix + 1] + grid[(iy + 1) * GX + ix] + grid[(iy + 1) * GX + ix + 1]) / (4 * peak);
        if (v < levels[0]) continue;
        let lvl = 0;
        for (let li = 0; li < levels.length; li++) if (v >= levels[li]) lvl = li + 1;
        ctx.fillStyle = hexA(bandTone, (pal.isDark ? 0.036 : 0.026) * lvl);
        ctx.fillRect(padL + ix * cellW, padT + iy * cellH, cellW + 0.6, cellH + 0.6);
      }
    }

    // Crisp Marching-Squares iso-contour line segments!
    for (let li = 0; li < levels.length; li++) {
      const thr = levels[li] * peak;
      ctx.beginPath();
      for (let iy = 0; iy < GY - 1; iy++) {
        const y0 = padT + iy * cellH;
        const y1 = y0 + cellH;
        for (let ix = 0; ix < GX - 1; ix++) {
          const v0 = grid[iy * GX + ix];
          const v1 = grid[iy * GX + ix + 1];
          const v2 = grid[(iy + 1) * GX + ix + 1];
          const v3 = grid[(iy + 1) * GX + ix];
          const mask = (v0 >= thr ? 1 : 0) | (v1 >= thr ? 2 : 0) | (v2 >= thr ? 4 : 0) | (v3 >= thr ? 8 : 0);
          if (mask === 0 || mask === 15) continue;

          const x0 = padL + ix * cellW;
          const x1 = x0 + cellW;
          const interp = (a, b) => (Math.abs(b - a) < 1e-6 ? 0.5 : (thr - a) / (b - a));
          const top = [x0 + interp(v0, v1) * cellW, y0];
          const right = [x1, y0 + interp(v1, v2) * cellH];
          const bot = [x0 + interp(v3, v2) * cellW, y1];
          const left = [x0, y0 + interp(v0, v3) * cellH];

          const seg = (a, b) => {
            ctx.moveTo(a[0], a[1]);
            ctx.lineTo(b[0], b[1]);
          };
          switch (mask) {
            case 1: case 14: seg(left, top); break;
            case 2: case 13: seg(top, right); break;
            case 3: case 12: seg(left, right); break;
            case 4: case 11: seg(right, bot); break;
            case 5: seg(left, top); seg(right, bot); break;
            case 6: case 9: seg(top, bot); break;
            case 7: case 8: seg(left, bot); break;
            case 10: seg(top, right); seg(left, bot); break;
          }
        }
      }
      ctx.strokeStyle = hexA(bandTone, (pal.isDark ? 0.2 : 0.16) + li * 0.045);
      ctx.lineWidth = li === levels.length - 1 ? 1.15 : 0.75;
      ctx.stroke();
    }

    // -----------------------------------------------------------------------
    // 2. LOG GRIDLINES & 4 LABELED INSIGHT QUADRANTS
    // -----------------------------------------------------------------------
    const xTicks = [1, 10, 50, 100, 500, 1000, 5000, 10000, 50000].filter((v) => Math.log10(v + 1) >= xMin && Math.log10(v + 1) <= xMax);
    ctx.strokeStyle = pal.borderSubtle;
    ctx.lineWidth = 0.7;
    for (const tv of xTicks) {
      const tx = toX(Math.log10(tv + 1));
      ctx.beginPath();
      ctx.moveTo(tx, padT);
      ctx.lineTo(tx, padT + plotH);
      ctx.stroke();
    }

    const yTicks = !altY
      ? [0, 1, 3, 7, 15, 31, 63, 127, 255].filter((v) => Math.log2(v + 1) <= yMax)
      : ds.isDag
        ? [0, 20, 40, 60, 80, 100, 120, 140].filter((v) => v <= yMax)
        : [1, 3, 7, 15, 31, 63, 127, 255].filter((v) => Math.log2(v + 1) <= yMax);
    for (const tv of yTicks) {
      const yv = !altY || !ds.isDag ? Math.log2(tv + 1) : tv;
      const ty = toY(yv);
      ctx.beginPath();
      ctx.moveTo(padL, ty);
      ctx.lineTo(padL + plotW, ty);
      ctx.stroke();
    }

    // Insight Quadrant dividers (anchored at interpretable domain thresholds!)
    const splitXv = Math.max(xMin + (xMax - xMin) * 0.34, Math.min(xMin + (xMax - xMin) * 0.68, Math.log10(300 + 1)));
    const splitYv = !altY
      ? Math.max(yMax * 0.32, Math.min(yMax * 0.66, Math.log2(8 + 1)))
      : ds.isDag
        ? yMax * 0.48
        : Math.max(yMax * 0.35, Math.min(yMax * 0.68, Math.log2(12 + 1)));
    const qx = toX(splitXv);
    const qy = toY(splitYv);

    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = pal.borderStrong;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(qx, padT);
    ctx.lineTo(qx, padT + plotH);
    ctx.moveTo(padL, qy);
    ctx.lineTo(padL + plotW, qy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Count points in each quadrant
    let qTL = 0,
      qTR = 0,
      qBL = 0,
      qBR = 0;
    for (const pt of visPts) {
      if (pt.xv < splitXv && pt.yv >= splitYv) qTL++;
      else if (pt.xv >= splitXv && pt.yv >= splitYv) qTR++;
      else if (pt.xv < splitXv && pt.yv < splitYv) qBL++;
      else qBR++;
    }

    const drawQuadTag = (label, sub, x, y, align, base, tint) => {
      ctx.fillStyle = hexA(tint, pal.isDark ? 0.85 : 0.78);
      ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
      ctx.textAlign = align;
      ctx.textBaseline = base;
      ctx.fillText(label, x, y);
      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMedium || 550} 8px ${pal.fontSans}`;
      ctx.fillText(sub, x, base === "top" ? y + 12 : y - 12);
    };

    drawQuadTag(`HIGH-LEVERAGE CONTRACTS (${qTL})`, altY && ds.isDag ? "Compact high-stratum theorems" : "Small files carrying heavy load", padL + 10, padT + 8, "left", "top", "#2563eb");
    drawQuadTag(`GOD-FILE TITANS (${qTR})`, altY && ds.isDag ? "Large deep-stratum proof engines" : "Large & heavily coupled / churning", padL + plotW - 10, padT + 8, "right", "top", "#dc2626");
    drawQuadTag(`QUIET LEAVES (${qBL})`, "Compact peripheral files", padL + 10, padT + plotH - 8, "left", "bottom", "#64748b");
    drawQuadTag(
      ds.isDag ? `HEAVY BEDROCK & DOCS (${qBR})` : `MASSIVE DOCS / DATA (${qBR})`,
      "High LOC · low code coupling",
      padL + plotW - 10,
      padT + plotH - 8,
      "right",
      "bottom",
      "#16a34a"
    );

    // -----------------------------------------------------------------------
    // 3. DISTINCT GEOMETRIC CATEGORY GLYPHS FOR ALL VISIBLE FILES
    // -----------------------------------------------------------------------
    const focusIdx = state.hoverIdx;
    const focusPt = focusIdx != null ? ptByIdx[focusIdx] : null;
    const connSet = new Set();
    if (focusPt) {
      connSet.add(focusIdx);
      for (const e of inE[focusIdx] || []) if (ptByIdx[e.f]) connSet.add(e.f);
      for (const e of outE[focusIdx] || []) if (ptByIdx[e.t]) connSet.add(e.t);
    }

    function drawCategoryGlyph(pt, alpha, highlight) {
      const { f, x, y, r } = pt;
      // Identity-Preserving Hover (fdu-vy18): NEVER swap natural color to blue!
      // Darken/deepen (Light) or brighten (Dark) same hue, scale larger, and cast a same-hue halo!
      const baseCol = fileColor(f, ds, state, pal);
      const col = highlight === "focus" ? hoverFill(baseCol, pal) : baseCol;
      const R = highlight === "focus" ? r + 2.8 : highlight === "conn" ? r + 1.0 : r;

      ctx.save();
      ctx.globalAlpha = alpha;

      // Soft same-hue halo around focused glyph for unmistakable focus without color confusion
      if (highlight === "focus" && f.st !== "sorry") {
        ctx.beginPath();
        ctx.arc(x, y, R + 5.5, 0, Math.PI * 2);
        ctx.fillStyle = hexA(baseCol, pal.isDark ? 0.28 : 0.22);
        ctx.fill();
      }

      // Fresh birth warm pulse ring during timeline scrub
      if (isFreshlyBorn(f, state)) {
        ctx.beginPath();
        ctx.arc(x, y, R + 3.5, 0, Math.PI * 2);
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // Cycle outer halo ring
      if (f.cyc && (highlight || state.colorMode === "status")) {
        ctx.beginPath();
        ctx.arc(x, y, R + 2.4, 0, Math.PI * 2);
        ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      if (f.st === "sorry") {
        // Pulsing Crimson 6-Point Beacon Star!
        ctx.beginPath();
        ctx.arc(x, y, R + 4.5, 0, Math.PI * 2);
        ctx.fillStyle = hexA("#dc2626", 0.22);
        ctx.fill();

        ctx.beginPath();
        const spikes = 6;
        for (let k = 0; k < spikes * 2; k++) {
          const rad = k % 2 === 0 ? R + 1.6 : R * 0.48;
          const a = (k * Math.PI) / spikes - Math.PI / 2;
          const sx = x + Math.cos(a) * rad;
          const sy = y + Math.sin(a) * rad;
          if (k === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fillStyle = "#dc2626";
        ctx.fill();
        ctx.strokeStyle = pal.isDark ? "#fef2f2" : "#7f1d1d";
        ctx.lineWidth = 1;
        ctx.stroke();
      } else if (f.cat === "doc") {
        // Folded-Corner Page Glyph!
        const gw = R * 1.65;
        const gh = R * 2.05;
        drawFoldedPagePath(ctx, x - gw / 2, y - gh / 2, gw, gh, R * 0.55, 1);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.strokeStyle = highlight ? pal.text : pal.surface;
        ctx.lineWidth = highlight ? 1.4 : 0.75;
        ctx.stroke();
      } else if (f.cat === "data") {
        // Precision Hexagon (Table/Schema) Glyph!
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3 - Math.PI / 6;
          const sx = x + Math.cos(a) * (R * 1.12);
          const sy = y + Math.sin(a) * (R * 1.12);
          if (k === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.fill();
        ctx.strokeStyle = highlight ? pal.text : pal.surface;
        ctx.lineWidth = highlight ? 1.4 : 0.75;
        ctx.stroke();
      } else if (f.cat === "test") {
        // Rotated Diamond Glyph!
        const d = R * 1.15;
        ctx.beginPath();
        ctx.moveTo(x, y - d);
        ctx.lineTo(x + d, y);
        ctx.lineTo(x, y + d);
        ctx.lineTo(x - d, y);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.fill();
        ctx.strokeStyle = highlight ? pal.text : pal.surface;
        ctx.lineWidth = highlight ? 1.4 : 0.75;
        ctx.stroke();
      } else if (f.cat === "code") {
        // Rounded Code Square with inner bracket accent!
        const s = R * 1.75;
        rrect(ctx, x - s / 2, y - s / 2, s, s, 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.strokeStyle = highlight ? pal.text : pal.surface;
        ctx.lineWidth = highlight ? 1.5 : 0.75;
        ctx.stroke();
        if (R >= 4.4) {
          ctx.fillStyle = "rgba(255,255,255,0.65)";
          ctx.fillRect(x - s * 0.28, y - 0.8, s * 0.56, 1.6);
        }
      } else {
        // Clean Circle for Other
        ctx.beginPath();
        ctx.arc(x, y, R * 0.9, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.strokeStyle = highlight ? pal.text : pal.surface;
        ctx.lineWidth = highlight ? 1.3 : 0.6;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Pass 1: Draw all non-focused glyphs
    for (let i = 0; i < visPts.length; i++) {
      const pt = visPts[i];
      if (focusPt && connSet.has(pt.f.i)) continue;
      drawCategoryGlyph(pt, focusPt ? 0.14 : 0.78, null);
    }

    // -----------------------------------------------------------------------
    // 4. HOVER DEPENDENCY RAYS ACROSS THE TERRAIN!
    // -----------------------------------------------------------------------
    const neighborLabelCands = [];
    if (focusPt) {
      const drawRayList = (list, isIn) => {
        const sorted =
          list.length > 48
            ? list.slice().sort((a, b) => (b.cyc ? 1000 : 0) + b.w - ((a.cyc ? 1000 : 0) + a.w))
            : list;
        let drawnIdx = 0;
        for (const e of sorted) {
          const otherIdx = isIn ? e.f : e.t;
          const opt = ptByIdx[otherIdx];
          if (!opt) continue;
          const isTail = drawnIdx >= 48;
          drawnIdx++;

          const x0 = isIn ? opt.x : focusPt.x;
          const y0 = isIn ? opt.y : focusPt.y;
          const x1 = isIn ? focusPt.x : opt.x;
          const y1 = isIn ? focusPt.y : opt.y;

          const dx = x1 - x0;
          const dy = y1 - y0;
          const dist = Math.hypot(dx, dy) || 1;
          const nx = -dy / dist;
          const ny = dx / dist;
          const bend = Math.min(48, dist * 0.18) * (isIn ? 1 : -1);
          const cx = (x0 + x1) / 2 + nx * bend;
          const cy = (y0 + y1) / 2 + ny * bend;

          const isAlert = e.cyc || opt.f.st === "sorry" || focusPt.f.st === "sorry";
          const col = isAlert ? "#dc2626" : isIn ? (pal.isDark ? "#60a5fa" : "#2563eb") : pal.isDark ? "#fb923c" : "#ea580c";

          ctx.save();
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.quadraticCurveTo(cx, cy, x1, y1);
          ctx.strokeStyle = col;
          ctx.globalAlpha = isTail ? 0.15 : 0.85;
          ctx.lineWidth = isTail ? 0.75 : Math.min(2.8, 1.0 + Math.log2(e.w + 1) * 0.35);
          if (e.cyc) ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.setLineDash([]);

          if (!isTail) {
            const ang = Math.atan2(y1 - cy, x1 - cx);
            const tipX = x1 - Math.cos(ang) * (isIn ? focusPt.r + 3 : opt.r + 3);
            const tipY = y1 - Math.sin(ang) * (isIn ? focusPt.r + 3 : opt.r + 3);
            drawArrowHead(ctx, tipX, tipY, ang, 6, col, 0.95);
          }
          ctx.restore();

          neighborLabelCands.push({ pt: opt, score: e.w * 2 + opt.f.in + opt.f.out, col });
        }
      };

      drawRayList(inE[focusIdx] || [], true);
      drawRayList(outE[focusIdx] || [], false);

      // Re-draw connected neighbor glyphs & focus glyph crisply on top
      for (const idx of connSet) {
        if (idx === focusIdx) continue;
        if (ptByIdx[idx]) drawCategoryGlyph(ptByIdx[idx], 0.96, "conn");
      }
      drawCategoryGlyph(focusPt, 1.0, "focus");
    }

    // -----------------------------------------------------------------------
    // 5. ZERO-OVERLAP OUTLIER / NEIGHBOR LANDMARK LABELS
    // -----------------------------------------------------------------------
    const placedLabels = [
      // Reserve quadrant title corners so point labels never collide with them!
      { x: padL, y: padT, w: 225, h: 32 },
      { x: padL + plotW - 225, y: padT, w: 225, h: 32 },
      { x: padL, y: padT + plotH - 32, w: 185, h: 32 },
      { x: padL + plotW - 225, y: padT + plotH - 32, w: 225, h: 32 },
    ];

    function tryPlaceLabel(pt, text, col, bold) {
      ctx.font = `${bold ? (pal.weightMonoBold || 580) : (pal.weightMonoNormal || 400)} 8.5px ${pal.fontMono}`;
      const tw = Math.min(118, ctx.measureText(text).width) + 8;
      const th = 14;
      const offsets = [
        [pt.r + 5, -th / 2],
        [-tw - pt.r - 5, -th / 2],
        [-tw / 2, -pt.r - th - 4],
        [-tw / 2, pt.r + 4],
      ];
      for (const [ox, oy] of offsets) {
        const lx = pt.x + ox;
        const ly = pt.y + oy;
        if (lx < padL + 3 || lx + tw > padL + plotW - 3 || ly < padT + 3 || ly + th > padT + plotH - 3) continue;
        if (placedLabels.some((p) => lx < p.x + p.w + 3 && lx + tw + 3 > p.x && ly < p.y + p.h + 2 && ly + th + 2 > p.y)) continue;
        placedLabels.push({ x: lx, y: ly, w: tw, h: th });

        rrect(ctx, lx, ly, tw, th, 0);
        ctx.fillStyle = pal.isDark ? "rgba(18,23,33,0.9)" : "rgba(255,255,255,0.92)";
        ctx.fill();
        ctx.strokeStyle = hexA(col, 0.7);
        ctx.lineWidth = 0.85;
        ctx.stroke();

        ctx.fillStyle = bold ? col : pal.text;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(fitText(ctx, text, tw - 6), lx + 4, ly + th / 2 + 0.2);
        return true;
      }
      return false;
    }

    if (focusPt) {
      tryPlaceLabel(focusPt, focusPt.f.n, fileColor(focusPt.f, ds, state, pal), true);
      neighborLabelCands.sort((a, b) => b.score - a.score);
      let placedN = 0;
      for (const c of neighborLabelCands) {
        if (placedN >= 8) break;
        if (tryPlaceLabel(c.pt, shortName(c.pt.f.n), c.col, false)) placedN++;
      }
    } else {
      // Pick top landmark outliers across all 4 quadrants + all sorry files!
      const landmarks = [];
      const seen = new Set();
      const addTop = (arr, k) => {
        for (const pt of arr) {
          if (k <= 0) break;
          if (!seen.has(pt.f.i)) {
            seen.add(pt.f.i);
            landmarks.push(pt);
            k--;
          }
        }
      };
      addTop(visPts.filter((p) => p.f.st === "sorry"), 6);
      addTop(visPts.filter((p) => p.xv >= splitXv && p.yv >= splitYv).sort((a, b) => b.xv + b.yv * 1.4 - (a.xv + a.yv * 1.4)), 4);
      addTop(visPts.filter((p) => p.xv < splitXv && p.yv >= splitYv).sort((a, b) => b.yv * 2 - b.xv - (a.yv * 2 - a.xv)), 4);
      addTop(visPts.filter((p) => p.xv >= splitXv && p.yv < splitYv).sort((a, b) => b.xv - a.xv), 3);

      for (const pt of landmarks) {
        const col = pt.f.st === "sorry" ? "#dc2626" : fileColor(pt.f, ds, state, pal);
        tryPlaceLabel(pt, shortName(pt.f.n), col, pt.f.st === "sorry");
      }
    }

    ctx.restore(); // end plot clip

    // -----------------------------------------------------------------------
    // 6. CRISP AXES, TICKS & TOP GLYPH KEY LEGEND
    // -----------------------------------------------------------------------
    ctx.strokeStyle = pal.borderStrong;
    ctx.lineWidth = 1.1;
    ctx.strokeRect(padL, padT, plotW, plotH);

    // X-Axis ticks & title
    ctx.fillStyle = pal.textMuted;
    ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const tv of xTicks) {
      const tx = toX(Math.log10(tv + 1));
      ctx.beginPath();
      ctx.moveTo(tx, padT + plotH);
      ctx.lineTo(tx, padT + plotH + 4);
      ctx.stroke();
      ctx.fillText(fmtK(tv), tx, padT + plotH + 6);
    }
    ctx.fillStyle = pal.textMeta;
    ctx.font = `${pal.weightBold || 700} 10px ${pal.fontSans}`;
    ctx.fillText("FILE SIZE — LOG₁₀(LOC + 1)", padL + plotW / 2, h - 14);

    // Y-Axis ticks & rotated title
    ctx.fillStyle = pal.textMuted;
    ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const tv of yTicks) {
      const yv = !altY || !ds.isDag ? Math.log2(tv + 1) : tv;
      const ty = toY(yv);
      ctx.beginPath();
      ctx.moveTo(padL - 4, ty);
      ctx.lineTo(padL, ty);
      ctx.stroke();
      ctx.fillText(ds.isDag && altY ? `L${tv}` : String(tv), padL - 7, ty);
    }

    ctx.save();
    ctx.translate(14, padT + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = pal.textMeta;
    ctx.font = `${pal.weightBold || 700} 10px ${pal.fontSans}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const yTitle = !altY
      ? "COUPLING — LOG₂(FAN-IN + FAN-OUT + 1)"
      : ds.isDag
        ? "PROOF STRATUM DEPTH (L0 BEDROCK → APEX)"
        : "GIT CHURN — LOG₂(COMMITS + 1)";
    ctx.fillText(yTitle, 0, 0);
    ctx.restore();

    // Top bar: Left title + Right crisp glyph key legend
    ctx.fillStyle = pal.textMuted;
    ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(
      `4-AXIS TOPOGRAPHIC TERRAIN · ${visPts.length.toLocaleString()}/${ds.files.length.toLocaleString()} FILES · ISO-DENSITY CONTOURS`,
      padL,
      9
    );

    const catPal = (pal.isDark && ds.catColorsDark) ? ds.catColorsDark : (ds.catColors || {});
    const legend = [
      { sym: "■", label: "Code", col: catPal.code || "#3a8870" },
      { sym: "◆", label: "Test", col: catPal.test || "#695eba" },
      { sym: "▯", label: "Doc Page", col: catPal.doc || "#0070b6" },
      { sym: "⬡", label: "Data", col: catPal.data || "#d58239" },
    ];
    if (ds.isDag) legend.push({ sym: "★", label: "Sorry", col: pal.statusError || "#dc2828" });

    let lx = padL + plotW;
    ctx.font = `${pal.weightBold || 700} 9px ${pal.fontSans}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    for (let li = legend.length - 1; li >= 0; li--) {
      const it = legend[li];
      const lbl = `${it.sym} ${it.label}`;
      ctx.fillStyle = it.col;
      ctx.fillText(lbl, lx, 9);
      lx -= ctx.measureText(lbl).width + 14;
    }

    return {
      hitTest(mx, my) {
        if (mx < padL - 6 || mx > padL + plotW + 6 || my < padT - 6 || my > padT + plotH + 6) return null;
        let best = null;
        let bestDist = Infinity;
        for (let i = 0; i < visPts.length; i++) {
          const pt = visPts[i];
          const d = Math.hypot(mx - pt.x, my - pt.y);
          const tol = Math.max(8, pt.r + 4);
          if (d <= tol && d - pt.r * 0.15 < bestDist) {
            bestDist = d - pt.r * 0.15;
            best = pt;
          }
        }
        if (!best) return null;
        return {
          id: `sc:${best.f.i}`,
          idx: best.f.i,
          anchor: { x: best.x - best.r - 3, y: best.y - best.r - 3, w: (best.r + 3) * 2, h: (best.r + 3) * 2 },
          tip: fileTip(best.f, ds, pal),
        };
      },
    };
  };
})(typeof window !== "undefined" ? window : globalThis);
