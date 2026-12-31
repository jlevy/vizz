// Mathlib4 Visual Suite — Plates M1, M2, M4, M5
//   M1: Living Code River & Layered PR/Entity Storyline (reusable CodeRiver + composable overlays)
//   M2: 4-Level Multi-Granularity Mathematical Universe & Bundled Dependency Horizon
//       (Continent -> Area -> Package -> Individual .lean Modules + VizDoc zoom!)
//   M4: 36-Domain Architectural X-Ray Small Multiples with Synchronized Mini Code Rivers
//   M5: PR Pulse x Import Depth x Complexity Terrain with Synchronized River Scrubbing
//
// Zero external dependencies; strict HTML escaping on all tooltip fragments;
// identity-preserving hover; pointer-exclusion-ready anchor & enclosing rects.

((global) => {
  "use strict";

  const M = (global.MathlibViews = global.MathlibViews || {});

  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function hexA(hex, a) {
    const h = String(hex || "#64748b").replace("#", "");
    const full = h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h;
    const n = parseInt(full, 16);
    if (Number.isNaN(n)) return `rgba(100,116,139,${a})`;
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  function hoverShade(hex, isDark) {
    const h = String(hex || "#64748b").replace("#", "");
    const full = h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h;
    const n = parseInt(full, 16);
    if (Number.isNaN(n)) return hex;
    let r = (n >> 16) & 255;
    let g = (n >> 8) & 255;
    let b = n & 255;
    if (isDark) {
      r = Math.min(255, Math.round(r + (255 - r) * 0.26));
      g = Math.min(255, Math.round(g + (255 - g) * 0.26));
      b = Math.min(255, Math.round(b + (255 - b) * 0.26));
    } else {
      r = Math.round(r * 0.72);
      g = Math.round(g * 0.72);
      b = Math.round(b * 0.72);
    }
    return `rgb(${r},${g},${b})`;
  }

  function fmtK(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
    if (n >= 1e4) return (n / 1e3).toFixed(1) + "k";
    if (n >= 1e3) return (n / 1e3).toFixed(2) + "k";
    return String(Math.round(n || 0));
  }

  function fitText(ctx, text, maxW) {
    if (!text || maxW <= 6) return "";
    if (ctx.measureText(text).width <= maxW) return text;
    const ell = "…";
    const ew = ctx.measureText(ell).width;
    let lo = 1;
    let hi = text.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(text.slice(0, mid)).width + ew <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return text.slice(0, lo) + ell;
  }

  function contColor(data, contIdx, pal) {
    const c = data.continents[contIdx] || data.continents[data.continents.length - 1];
    return pal.isDark ? c.dark : c.color;
  }

  function safeCssColor(col, fallback = "currentColor") {
    const vc = global.VizCanvas;
    if (vc && typeof vc.safeCssColor === "function") return vc.safeCssColor(col, fallback);
    const s = typeof col === "string" ? col.trim() : "";
    return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s) ||
      /^var\(\s*--[a-zA-Z0-9_-]{1,48}\s*\)$/.test(s)
      ? s
      : fallback;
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

  function entBarHtml(ents, data, pal) {
    const tot = Math.max(1, ents.reduce((s, v) => s + v, 0));
    const chips = data.entityMeta
      .map((em, idx) => {
        const v = ents[idx] || 0;
        if (!v) return "";
        const col = safeCssColor(pal.isDark ? em.dark : em.color, "currentColor");
        return `<span style="color:${col};font-weight:700">${fmtK(v)}</span> ${escHtml(em.short)}`;
      })
      .filter(Boolean)
      .join(" · ");
    const segs = data.entityMeta
      .map((em, idx) => {
        const v = ents[idx] || 0;
        if (!v) return "";
        const col = safeCssColor(pal.isDark ? em.dark : em.color, "#64748b");
        return `<span style="width:${((v / tot) * 100).toFixed(1)}%;background:${col};display:inline-block;height:100%"></span>`;
      })
      .join("");
    return `<div style="display:flex;height:5px;width:100%;margin:5px 0 4px;background:var(--border-subtle)">${segs}</div><div style="font-size:11px;line-height:1.45">${chips}</div>`;
  }

  // Unpack compact file record:
  // [i, p, aIdx, pIdx, spIdx, loc, decls, inD, outD, depth, ws, prs, bt, mt, ents8, hasFull, syms]
  function unpackFile(row) {
    return {
      i: row[0],
      p: row[1],
      n: row[1].split("/").pop(),
      a: row[2],
      pkg: row[3],
      sp: row[4],
      loc: row[5],
      decls: row[6],
      inD: row[7],
      outD: row[8],
      depth: row[9],
      ws: row[10],
      prs: row[11],
      bt: row[12],
      mt: row[13],
      ents: row[14],
      hasFull: !!row[15],
      syms: row[16] || [],
    };
  }
  M._util = { escHtml, hexA, hoverShade, fmtK, fitText, contColor, entBarHtml, unpackFile };

  // =========================================================================
  // PLATE M1: LIVING CODE RIVER & LAYERED PR / ENTITY STORYLINE
  // Reusable CodeRiver engine switching across 4 rich storytelling axes:
  //   - "entities":   264k+ declarations (Theorems, Lemmas, Defs, Structs, Classes, Instances, Tactics, Docs)
  //   - "continents": 6 Mathematical Continents across 5.6 years
  //   - "areas":      Top 12 Mathematical Areas + Other
  //   - "pr_kinds":   37,160 Real Merged PRs by Conventional Type (feat, Lean 4 port, chore, refactor, fix, doc)
  // Layered with toggleable PR Velocity bars, Milestones, Refactoring Shockwaves,
  // Cross-Continent Dependency Currents, and click-to-solo + drag-to-scrub playhead!
  // =========================================================================
  M.living_river = function renderLivingRiver(ctx, w, h, data, state, pal) {
    const CR = global.CodeRiver;
    if (!CR) return { hitTest: () => null };

    const tl = data.timeline;
    const axis = state.riverAxis || "entities";
    const layoutMode = state.riverLayout || "silhouette";
    const showPrBars = state.showPrBars !== false;
    const showMilestones = state.showMilestones !== false;
    const showShockwaves = state.showShockwaves !== false;
    const showCurrents = !!state.showCurrents;

    let series = [];
    let unit = "";
    let currents = [];

    if (axis === "continents") {
      unit = "files";
      series = data.continents.map((c, ci) => ({
        id: c.id,
        label: c.label,
        short: c.short,
        color: c.color,
        dark: c.dark,
        values: tl.continentFiles[ci] || [],
      }));
      if (showCurrents) {
        // Compute continent -> continent import flows
        const cFlow = new Map();
        for (const [ua, va, cnt] of data.areaEdges) {
          const uc = data.areas[ua].cont;
          const vc = data.areas[va].cont;
          if (uc !== vc) {
            const k = `${vc}|${uc}`; // foundation vc feeds consumer uc
            cFlow.set(k, (cFlow.get(k) || 0) + cnt);
          }
        }
        currents = Array.from(cFlow.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 12)
          .map(([k, weight]) => {
            const [f, t] = k.split("|").map(Number);
            return { fromIdx: f, toIdx: t, weight };
          });
      }
    } else if (axis === "areas") {
      unit = "files";
      const areaPalette = [
        ["#b45309", "#f59e0b"], ["#6b35b6", "#b99ff5"], ["#0d7c66", "#4fd1b5"],
        ["#9a3412", "#fb923c"], ["#0e7490", "#67d4e8"], ["#245d8f", "#75b3ef"],
        ["#475569", "#94a3b8"], ["#a16207", "#facc15"], ["#15803d", "#74d68c"],
        ["#1d4ed8", "#7fb0ff"], ["#be185d", "#f472b6"], ["#7c2d12", "#fdba74"],
        ["#64748b", "#cbd5e1"],
      ];
      series = tl.topAreaNames.map((name, idx) => {
        const pair = areaPalette[idx % areaPalette.length];
        return {
          id: `area:${name}`,
          label: name,
          short: name.slice(0, 11),
          color: pair[0],
          dark: pair[1],
          values: tl.topAreaFiles[idx] || [],
        };
      });
    } else if (axis === "pr_kinds") {
      unit = "PRs/mo";
      series = data.prKindMeta.map((pk, idx) => ({
        id: `pr:${pk.id}`,
        label: pk.label,
        short: pk.id,
        color: pk.color,
        dark: pk.dark,
        values: tl.prKindCounts[idx] || [],
      }));
    } else {
      // Default: Lean 4 Entity-Type Storyline (Theorems, Lemmas, Defs, Structures, Typeclasses, Instances, Tactics, Docstrings)
      unit = "entities";
      series = data.entityMeta.map((em, idx) => ({
        id: `ent:${em.id}`,
        label: em.label,
        short: em.short,
        color: em.color,
        dark: em.dark,
        values: tl.entityCounts[idx] || [],
      }));
    }

    // Header KPI strip inside canvas top (18px)
    ctx.fillStyle = pal.surface;
    ctx.fillRect(0, 0, w, h);

    // Legend strip along bottom-left / top-right
    const legendH = 22;
    const riverRect = { x: 4, y: legendH + 2, w: w - 8, h: h - legendH - 6 };

    // Top compact stream legend swatches (click-to-solo hint!)
    let lx = 16;
    const ly = 13;
    ctx.font = `${pal.weightMedium || 550} 10px ${pal.fontSans}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const legHits = [];
    for (let s = 0; s < series.length; s++) {
      const sr = series[s];
      const lbl = sr.short || sr.label;
      const tw = ctx.measureText(lbl).width + 20;
      if (lx + tw > w - 16) break;
      const isSolo = state.soloSeriesId === sr.id;
      const col = pal.isDark && sr.dark ? sr.dark : sr.color;
      if (isSolo) {
        ctx.fillStyle = pal.accentSoft;
        ctx.fillRect(lx - 3, 3, tw + 2, 18);
        ctx.strokeStyle = pal.accent;
        ctx.lineWidth = 1;
        ctx.strokeRect(lx - 3, 3, tw + 2, 18);
      }
      ctx.fillStyle = col;
      ctx.fillRect(lx, ly - 4, 8, 8);
      ctx.fillStyle = isSolo ? pal.text : pal.textMeta;
      ctx.fillText(lbl, lx + 12, ly);
      legHits.push({ x: lx - 3, y: 3, w: tw + 2, h: 18, seriesId: sr.id, sr });
      lx += tw + 8;
    }

    const ctrl = CR.renderRiver(ctx, riverRect, {
      labels: tl.months,
      series,
      mode: layoutMode,
      labelValueMode: axis === "pr_kinds" ? "sum" : "last",
      unit,
      pal,
      soloId: state.soloSeriesId || null,
      hoverBucket: state.hoverBucket != null ? state.hoverBucket : null,
      hoverSeries: state.hoverSeries != null ? state.hoverSeries : null,
      playheadT: state.timeT != null ? state.timeT : 1,
      enclosingId: "m1-river",
      overlays: {
        prBars: showPrBars
          ? { values: tl.monthlyPrs, label: "Merged PRs / Month", unit: "/MO", title: "Merged PRs", color: pal.accent }
          : null,
        milestones: showMilestones ? tl.milestones : null,
        shockwaves:
          showShockwaves && Array.isArray(tl.shockwaves)
            ? tl.shockwaves.map((sw) => ({
                ...sw,
                kindLabel: "Refactoring Shockwave",
                badge: "Shockwave",
                unit: ".lean files",
                event: "PR",
              }))
            : null,
        currents: showCurrents ? currents : null,
      },
    });

    return {
      scrubRect: ctrl.scrubRect,
      hitTest(mx, my) {
        for (const lh of legHits) {
          if (mx >= lh.x && mx <= lh.x + lh.w && my >= lh.y && my <= lh.y + lh.h) {
            const isRate = axis === "pr_kinds";
            const totalVal = lh.sr.values.reduce((acc, v) => acc + (Number(v) || 0), 0);
            const latestVal = lh.sr.values[lh.sr.values.length - 1] || 0;
            return {
              id: `m1:leg:${lh.seriesId}`,
              seriesId: lh.seriesId,
              isLegend: true,
              anchor: { x: lh.x, y: lh.y, w: lh.w, h: lh.h },
              tip: {
                title: lh.sr.label,
                path: "Click to solo or un-solo this river stream",
                html: isRate
                  ? `Total across ${tl.months.length} months: <b>${totalVal.toLocaleString()}</b> PRs (latest month: <b>${latestVal.toLocaleString()}</b>)`
                  : `Latest value: <b>${latestVal.toLocaleString()}</b> ${escHtml(unit)}`,
              },
            };
          }
        }
        return ctrl.hitTest(mx, my);
      },
      onClick(hit) {
        if (!hit) return false;
        if (hit.isLegend && hit.seriesId) {
          state.soloSeriesId = state.soloSeriesId === hit.seriesId ? null : hit.seriesId;
          return true;
        }
        if (hit.seriesId && hit.scrubT != null) {
          state.timeT = hit.scrubT;
          state.soloSeriesId = state.soloSeriesId === hit.seriesId ? null : hit.seriesId;
          return true;
        }
        if (hit.scrubT != null) {
          state.timeT = hit.scrubT;
          return true;
        }
        return false;
      },
      onDrag(mx, my) {
        const sr = ctrl.scrubRect;
        if (mx >= sr.x - 10 && mx <= sr.x + sr.w + 10 && my >= sr.y - 16 && my <= sr.y + sr.h + 16) {
          state.timeT = Math.max(0, Math.min(1, (mx - sr.x) / Math.max(1, sr.w)));
          return true;
        }
        return false;
      },
    };
  };

  // =========================================================================
  // PLATE M2: MULTI-GRANULARITY MATHEMATICAL UNIVERSE & DEPENDENCY HORIZON
  // Interactive 3-Level Drillable Structural Atlas covering ALL 9,355 modules:
  //   Level 0 (zoomArea == null): 6 Macro Continents x 36 Mathematical Areas
  //            sized by sqrt(LOC), ordered left-to-right by avg topological depth,
  //            with bundled translucent curved cross-area dependency arcs!
  //   Level 1 (zoomArea != null, zoomPkg == null): Click any Area to drill into
  //            ALL its Packages (up to hundreds!) packed as proportional tiles
  //            with internal entity-type stripes + inter-package import arcs!
  //   Level 2 (zoomPkg != null): Click any Package to inspect EVERY individual
  //            .lean module inside it with live VizDoc L1 CardAtlas thumbnails
  //            and click-to-open real Lean 4 source code in L2/L3/L4 Reader!
  // =========================================================================
  M.multi_granularity = function renderMultiGranularity(ctx, w, h, data, state, pal) {
    ctx.fillStyle = pal.surface;
    ctx.fillRect(0, 0, w, h);

    // Subtle drafting blueprint dot grid
    ctx.fillStyle = pal.isDark ? "rgba(117,179,239,0.07)" : "rgba(36,93,143,0.06)";
    for (let gx = 16; gx < w; gx += 24) {
      for (let gy = 28; gy < h; gy += 24) ctx.fillRect(gx, gy, 1.1, 1.1);
    }

    const hits = [];
    const padX = 14;
    const topBarH = 28;

    // Breadcrumb navigation bar
    const zoomArea = state.zoomArea != null ? state.zoomArea : null;
    const zoomPkg = state.zoomPkg != null ? state.zoomPkg : null;

    ctx.fillStyle = pal.surfaceRaised;
    ctx.fillRect(0, 0, w, topBarH);
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, topBarH);
    ctx.lineTo(w, topBarH);
    ctx.stroke();

    let bcX = padX;
    const drawCrumb = (label, action, active) => {
      ctx.font = `${active ? (pal.weightBold || 700) : (pal.weightMedium || 550)} 11px ${pal.fontSans}`;
      const cw = ctx.measureText(label).width + 14;
      ctx.fillStyle = active ? pal.accentSoft : pal.surface;
      ctx.fillRect(bcX, 5, cw, 18);
      ctx.strokeStyle = active ? pal.accent : pal.borderStrong;
      ctx.lineWidth = 1;
      ctx.strokeRect(bcX, 5, cw, 18);
      ctx.fillStyle = active ? pal.accent : pal.text;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(label, bcX + 7, 14);
      hits.push({
        id: `m2:bc:${label}`,
        kind: "crumb",
        action,
        x: bcX,
        y: 5,
        w: cw,
        h: 18,
        tip: {
          title: label,
          path: "Granularity Navigation",
          html: "Click to switch structural zoom level.",
        },
      });
      bcX += cw + 8;
    };

    const totalAreasCnt = (data.areas || []).length;
    const totalFilesCnt = (data.stats && data.stats.files) || (data.files || []).length;
    const totalContsCnt = (data.continents || []).length;

    drawCrumb(`L0 · All ${totalAreasCnt} Areas (${totalFilesCnt.toLocaleString()} files)`, { level: 0 }, zoomArea == null);
    if (zoomArea != null && data.areas[zoomArea]) {
      const aObj = data.areas[zoomArea];
      drawCrumb(`L1 · Mathlib.${aObj.label} (${aObj.files} files)`, { level: 1, area: zoomArea }, zoomPkg == null);
    }
    if (zoomPkg != null && data.packages[zoomPkg]) {
      const pObj = data.packages[zoomPkg];
      drawCrumb(`L2 · ${pObj.id} (${pObj.files} modules)`, { level: 2, area: pObj.a, pkg: zoomPkg }, true);
    }

    ctx.fillStyle = pal.textMuted;
    ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(
      zoomPkg != null
        ? "LEVEL 2 · INDIVIDUAL .LEAN MODULES (CLICK FILE TO OPEN IN VIZDOC READER)"
        : zoomArea != null
          ? "LEVEL 1 · PACKAGES INSIDE AREA (CLICK ANY PACKAGE TO INSPECT .LEAN FILES)"
          : `LEVEL 0 · ${totalContsCnt} CONTINENTS × ${totalAreasCnt} AREAS · ORDERED BY TOPOLOGICAL DEPTH (CLICK TO DRILL)`,
      w - padX,
      14
    );

    const timeT = state.timeT != null ? state.timeT : 1;

    // ── LEVEL 2: INDIVIDUAL .LEAN MODULES INSIDE ONE PACKAGE ──────────────
    if (zoomPkg != null && data.packages[zoomPkg]) {
      const pObj = data.packages[zoomPkg];
      const modFiles = data.files
        .filter((row) => row[3] === zoomPkg && (timeT >= 0.999 || row[12] <= timeT + 1e-6))
        .map(unpackFile)
        .sort((a, b) => b.ws - a.ws || b.loc - a.loc);

      const gx0 = padX;
      const gy0 = topBarH + 14;
      const gw = w - padX * 2;
      const gh = h - gy0 - 14;
      const n = Math.max(1, modFiles.length);
      const cols = Math.max(1, Math.min(10, Math.ceil(Math.sqrt((n * gw) / Math.max(1, gh)))));
      const rows = Math.max(1, Math.ceil(n / cols));
      const gap = 8;
      const cw = Math.max(36, (gw - gap * (cols - 1)) / cols);
      const ch = Math.max(36, Math.min(126, (gh - gap * (rows - 1)) / rows));
      const baseCol = contColor(data, pObj.c, pal);

      let shownCount = 0;
      modFiles.forEach((f, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const fx = gx0 + col * (cw + gap);
        const fy = gy0 + row * (ch + gap);
        if (fy + ch > h - 16) return;
        shownCount++;

        const isHov = state.hoverId === `m2:f:${f.i}`;
        ctx.fillStyle = pal.surface;
        ctx.fillRect(fx, fy, cw, ch);
        ctx.fillStyle = hexA(baseCol, isHov ? 0.22 : 0.08);
        ctx.fillRect(fx, fy, cw, 18);
        ctx.fillStyle = isHov ? hoverShade(baseCol, pal.isDark) : baseCol;
        ctx.fillRect(fx, fy, 3, ch);

        ctx.strokeStyle = isHov ? pal.text : pal.borderStrong;
        ctx.lineWidth = isHov ? 1.8 : 1;
        ctx.strokeRect(fx, fy, cw, ch);

        // Filename header
        ctx.fillStyle = pal.text;
        ctx.font = `${pal.weightBold || 700} 10px ${pal.fontSans}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(fitText(ctx, f.n, cw - 12), fx + 7, fy + 9.5);

        // Mini entity-type bar + compact stats / landmark declarations inside card!
        const eTot = Math.max(1, f.ents.reduce((s, v) => s + v, 0));
        const ew = Math.max(4, cw - 12);
        if (ch >= 48) {
          let ex = fx + 7;
          for (let k = 0; k < 8; k++) {
            if (!f.ents[k]) continue;
            const segW = (f.ents[k] / eTot) * (cw - 14);
            ctx.fillStyle = pal.isDark ? data.entityMeta[k].dark : data.entityMeta[k].color;
            ctx.fillRect(ex, fy + 22, Math.max(1, segW), 4);
            ex += segW;
          }
          ctx.fillStyle = pal.textMeta;
          ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
          ctx.textBaseline = "top";
          ctx.fillText(
            fitText(ctx, `${f.loc}L · ${f.decls}d · L${f.depth} · ws ${fmtK(f.ws)}`, cw - 14),
            fx + 7,
            fy + 29
          );
          if (ch >= 68 && f.syms.length > 0) {
            const maxS = Math.min(f.syms.length, Math.floor((ch - 46) / 11));
            ctx.font = `${pal.weightMonoNormal || 400} 8.5px ${pal.fontMono}`;
            for (let si = 0; si < maxS; si++) {
              const [ki, _ln, name] = f.syms[si];
              const sc = pal.isDark ? data.entityMeta[ki]?.dark : data.entityMeta[ki]?.color;
              ctx.fillStyle = sc || pal.textMuted;
              ctx.fillRect(fx + 7, fy + 44 + si * 11 + 2, 4, 4);
              ctx.fillStyle = pal.textMeta;
              ctx.fillText(fitText(ctx, name, cw - 23), fx + 14, fy + 44 + si * 11);
            }
          }
        } else if (ch >= 26) {
          // Dense L2 grid card: compact metadata + bottom 8-class entity micro-bar so no card looks empty
          ctx.fillStyle = pal.textMeta;
          ctx.font = `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`;
          ctx.textBaseline = "top";
          ctx.fillText(
            fitText(ctx, `${f.loc}L · ${f.decls}d · L${f.depth}`, ew),
            fx + 7,
            fy + 18.5
          );
          let ex = fx + 6;
          for (let k = 0; k < 8; k++) {
            if (!f.ents[k]) continue;
            const segW = (f.ents[k] / eTot) * ew;
            ctx.fillStyle = pal.isDark ? data.entityMeta[k].dark : data.entityMeta[k].color;
            ctx.fillRect(ex, fy + ch - 4, Math.max(1, segW), 3);
            ex += segW;
          }
        }

        hits.push({
          id: `m2:f:${f.i}`,
          kind: "file",
          fileIdx: f.i,
          x: fx,
          y: fy,
          w: cw,
          h: ch,
          tip: {
            title: f.n,
            path: `${f.p} · Depth L${f.depth}${f.hasFull ? " · Full .lean source embedded" : ""}`,
            html:
              `<b>${f.loc.toLocaleString()} LOC</b> · <b>${f.decls.toLocaleString()}</b> decls · ` +
              `Watershed: <b>${f.ws.toLocaleString()}</b> downstream modules · <b>${f.prs}</b> PRs` +
              entBarHtml(f.ents, data, pal),
          },
        });
      });

      const hiddenCount = modFiles.length - shownCount;
      if (hiddenCount > 0) {
        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.fillText(
          `Showing top ${shownCount} of ${modFiles.length} modules by watershed (+${hiddenCount} more — expand plate or zoom in)`,
          w - padX,
          h - 3
        );
      }

      return {
        hitTest(mx, my) {
          for (let i = hits.length - 1; i >= 0; i--) {
            const it = hits[i];
            if (mx >= it.x && mx <= it.x + it.w && my >= it.y && my <= it.y + it.h) {
              return { ...it, anchor: { x: it.x, y: it.y, w: it.w, h: it.h } };
            }
          }
          return null;
        },
        onClick(hit) {
          if (!hit) return false;
          if (hit.kind === "crumb") {
            if (hit.action.level === 0) {
              state.zoomArea = null;
              state.zoomPkg = null;
              return true;
            }
            if (hit.action.level === 1 && state.zoomPkg != null) {
              state.zoomPkg = null;
              return true;
            }
            return false;
          }
          return false;
        },
      };
    }

    // ── LEVEL 1: ALL PACKAGES INSIDE ONE MATHEMATICAL AREA ────────────────
    if (zoomArea != null && data.areas[zoomArea]) {
      const aObj = data.areas[zoomArea];
      const pkgs = data.packages
        .filter((pk) => pk.a === zoomArea && (timeT >= 0.999 || pk.bt <= timeT + 1e-6))
        .sort((a, b) => b.loc - a.loc);

      const gx0 = padX;
      const gy0 = topBarH + 14;
      const gw = w - padX * 2;
      const gh = h - gy0 - 14;
      const n = Math.max(1, pkgs.length);
      const cols = Math.max(2, Math.min(12, Math.ceil(Math.sqrt((n * gw) / Math.max(1, gh)))));
      const rows = Math.max(1, Math.ceil(n / cols));
      const gap = 6;
      const cw = Math.max(38, (gw - gap * (cols - 1)) / cols);
      const ch = Math.max(30, Math.min(92, (gh - gap * (rows - 1)) / rows));
      const pkgPos = new Map();
      const baseCol = contColor(data, aObj.cont, pal);

      pkgs.forEach((pk, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const px = gx0 + col * (cw + gap);
        const py = gy0 + row * (ch + gap);
        if (py + ch > h - 4) return;
        pkgPos.set(pk.i, { x: px, y: py, w: cw, h: ch, cx: px + cw * 0.5, cy: py + ch * 0.5 });

        const isHov = state.hoverId === `m2:p:${pk.i}`;
        ctx.fillStyle = pal.surface;
        ctx.fillRect(px, py, cw, ch);
        ctx.fillStyle = hexA(baseCol, isHov ? 0.25 : 0.11);
        ctx.fillRect(px, py, cw, ch);
        ctx.fillStyle = isHov ? hoverShade(baseCol, pal.isDark) : baseCol;
        ctx.fillRect(px, py, cw, 3);
        ctx.strokeStyle = isHov ? pal.text : hexA(baseCol, 0.55);
        ctx.lineWidth = isHov ? 1.8 : 1;
        ctx.strokeRect(px, py, cw, ch);

        ctx.fillStyle = pal.text;
        ctx.font = `${pal.weightBold || 700} ${cw >= 95 ? 10 : 8.5}px ${pal.fontSans}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(fitText(ctx, pk.short, cw - 8), px + 4, py + 6);

        if (ch >= 38) {
          ctx.fillStyle = pal.textMeta;
          ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
          ctx.fillText(fitText(ctx, `${pk.files}f · ${fmtK(pk.loc)}L · ${pk.prs}PR`, cw - 8), px + 4, py + 19);
        }
        if (ch >= 48) {
          const eTot = Math.max(1, pk.ents.reduce((s, v) => s + v, 0));
          let ex = px + 4;
          const ew = cw - 8;
          for (let k = 0; k < 8; k++) {
            if (!pk.ents[k]) continue;
            const sw = (pk.ents[k] / eTot) * ew;
            ctx.fillStyle = pal.isDark ? data.entityMeta[k].dark : data.entityMeta[k].color;
            ctx.fillRect(ex, py + ch - 7, Math.max(1, sw), 3.5);
            ex += sw;
          }
        }

        hits.push({
          id: `m2:p:${pk.i}`,
          kind: "pkg",
          pkgIdx: pk.i,
          fileIdx: pk.topFile,
          x: px,
          y: py,
          w: cw,
          h: ch,
          tip: {
            title: pk.id,
            path: `Package · ${pk.files} modules · Click to inspect every .lean file`,
            html:
              `<b>${pk.loc.toLocaleString()} LOC</b> · <b>${pk.decls.toLocaleString()}</b> decls · ` +
              `Avg depth <b>L${pk.avgD}</b> · Peak watershed: <b>${pk.maxWs.toLocaleString()}</b> · <b>${pk.prs}</b> PRs` +
              entBarHtml(pk.ents, data, pal),
          },
        });
      });

      // Graceful curved intra-area package dependency arcs on hover!
      if (state.hoverId && state.hoverId.startsWith("m2:p:")) {
        const hp = Number(state.hoverId.slice(5));
        const aPos = pkgPos.get(hp);
        if (aPos) {
          for (const [up, vp, cnt] of data.pkgEdges) {
            if (up !== hp && vp !== hp) continue;
            const other = up === hp ? vp : up;
            const bPos = pkgPos.get(other);
            if (!bPos) continue;
            const isOut = up === hp;
            const col = isOut ? (pal.isDark ? "#fb923c" : "#ea580c") : (pal.isDark ? "#60a5fa" : "#2563eb");
            const midX = (aPos.cx + bPos.cx) * 0.5;
            const lift = Math.min(80, 22 + Math.hypot(bPos.cx - aPos.cx, bPos.cy - aPos.cy) * 0.16);
            const midY = Math.min(aPos.cy, bPos.cy) - lift;
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(aPos.cx, aPos.cy);
            ctx.quadraticCurveTo(midX, midY, bPos.cx, bPos.cy);
            ctx.strokeStyle = col;
            ctx.globalAlpha = 0.72;
            ctx.lineWidth = Math.min(3.2, 1 + Math.log2(cnt + 1) * 0.45);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      return {
        hitTest(mx, my) {
          for (let i = hits.length - 1; i >= 0; i--) {
            const it = hits[i];
            if (mx >= it.x && mx <= it.x + it.w && my >= it.y && my <= it.y + it.h) {
              return { ...it, anchor: { x: it.x, y: it.y, w: it.w, h: it.h } };
            }
          }
          return null;
        },
        onClick(hit) {
          if (!hit) return false;
          if (hit.kind === "crumb") {
            if (hit.action && hit.action.level === 0) {
              state.zoomArea = null;
              state.zoomPkg = null;
              return true;
            }
            return false;
          }
          if (hit.kind === "pkg") {
            state.zoomPkg = hit.pkgIdx;
            return true;
          }
          return false;
        },
      };
    }

    // ── LEVEL 0: 6 MACRO CONTINENTS × 36 MATHEMATICAL AREAS + BUNDLED ARCS ─
    const upperArcH = 92;
    const contY = topBarH + upperArcH;
    const contH = h - contY - 14;
    const contGap = 10;
    const usableW = w - padX * 2 - contGap * (data.continents.length - 1);

    // Continent widths proportional to sqrt(total LOC) so even smaller domains stay legible!
    const contStats = data.continents.map((c, ci) => {
      const aList = data.areas
        .filter((a) => a.cont === ci)
        .sort((a, b) => b.loc - a.loc);
      const loc = aList.reduce((s, a) => s + a.loc, 0);
      return { c, ci, aList, loc, mass: Math.max(120, Math.sqrt(loc)) };
    });
    const totMass = contStats.reduce((s, x) => s + x.mass, 0);

    const areaPos = new Map();
    const contRects = [];
    let cx = padX;

    for (const cs of contStats) {
      const cw = Math.max(120, (cs.mass / totMass) * usableW);
      const col = pal.isDark ? cs.c.dark : cs.c.color;
      contRects.push({ x: cx, y: contY, w: cw, h: contH, ci: cs.ci, col });

      // Continent square architectural bay
      ctx.fillStyle = hexA(col, pal.isDark ? 0.08 : 0.045);
      ctx.fillRect(cx, contY, cw, contH);
      ctx.strokeStyle = hexA(col, pal.isDark ? 0.55 : 0.45);
      ctx.lineWidth = 1.2;
      ctx.strokeRect(cx, contY, cw, contH);

      // Bay header band
      ctx.fillStyle = hexA(col, pal.isDark ? 0.24 : 0.14);
      ctx.fillRect(cx, contY, cw, 24);
      ctx.fillStyle = col;
      ctx.fillRect(cx, contY, cw, 2.5);
      ctx.fillStyle = pal.text;
      ctx.font = `${pal.weightBold || 700} 10.5px ${pal.fontSans}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(fitText(ctx, cs.c.short.toUpperCase(), cw - 54), cx + 7, contY + 12.5);
      ctx.fillStyle = pal.textMeta;
      ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
      ctx.textAlign = "right";
      ctx.fillText(`${fmtK(cs.loc)}L`, cx + cw - 6, contY + 12.5);

      // Pack Area tiles vertically inside the continent bay proportionally by sqrt(LOC)
      const innerX = cx + 6;
      const innerW = cw - 12;
      const innerY0 = contY + 30;
      const innerH = contH - 36;
      const aGap = 5;
      const aMasses = cs.aList.map((a) => Math.max(18, Math.sqrt(Math.max(100, a.loc))));
      const aMassSum = aMasses.reduce((s, v) => s + v, 0);
      let ay = innerY0;

      cs.aList.forEach((a, ai) => {
        const ah = Math.max(22, ((aMasses[ai] / aMassSum) * (innerH - aGap * Math.max(0, cs.aList.length - 1))));
        if (ay + 16 > contY + contH - 4) return;
        const clampedH = Math.min(ah, contY + contH - 6 - ay);
        areaPos.set(a.i, { x: innerX, y: ay, w: innerW, h: clampedH, cx: innerX + innerW * 0.5, cy: ay + clampedH * 0.5, topX: innerX + innerW * 0.5, topY: contY });

        const isHov = state.hoverId === `m2:a:${a.i}`;
        ctx.fillStyle = pal.surface;
        ctx.fillRect(innerX, ay, innerW, clampedH);
        ctx.fillStyle = hexA(col, isHov ? 0.24 : 0.08);
        ctx.fillRect(innerX, ay, innerW, clampedH);
        ctx.fillStyle = isHov ? hoverShade(col, pal.isDark) : col;
        ctx.fillRect(innerX, ay, 3, clampedH);
        ctx.strokeStyle = isHov ? pal.text : pal.borderStrong;
        ctx.lineWidth = isHov ? 1.8 : 0.9;
        ctx.strokeRect(innerX, ay, innerW, clampedH);

        ctx.fillStyle = pal.text;
        ctx.font = `${pal.weightBold || 700} ${clampedH >= 34 ? 10.5 : 9}px ${pal.fontSans}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(fitText(ctx, a.label, innerW - 44), innerX + 7, ay + 4);

        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
        ctx.textAlign = "right";
        ctx.fillText(`${a.files}f`, innerX + innerW - 5, ay + 4.5);

        if (clampedH >= 32) {
          ctx.fillStyle = pal.textMeta;
          ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
          ctx.textAlign = "left";
          ctx.fillText(fitText(ctx, `${fmtK(a.loc)}L · ${fmtK(a.decls)}d · L${a.avgDepth}`, innerW - 12), innerX + 7, ay + 17);
        }
        if (clampedH >= 42) {
          const eTot = Math.max(1, a.ents.reduce((s, v) => s + v, 0));
          let ex = innerX + 7;
          const ew = innerW - 14;
          for (let k = 0; k < 8; k++) {
            if (!a.ents[k]) continue;
            const sw = (a.ents[k] / eTot) * ew;
            ctx.fillStyle = pal.isDark ? data.entityMeta[k].dark : data.entityMeta[k].color;
            ctx.fillRect(ex, ay + clampedH - 6.5, Math.max(1, sw), 3.5);
            ex += sw;
          }
        }

        // Representative landmark file for instant VizDoc tooltip preview
        const repPkg = data.packages.find((pk) => pk.a === a.i);
        hits.push({
          id: `m2:a:${a.i}`,
          kind: "area",
          areaIdx: a.i,
          fileIdx: repPkg ? repPkg.topFile : null,
          x: innerX,
          y: ay,
          w: innerW,
          h: clampedH,
          enclosing: { id: `m2:cont:${cs.ci}`, x: cx, y: contY, w: cw, h: contH },
          tip: {
            title: `Mathlib.${a.label}`,
            path: `${cs.c.label} · ${a.files.toLocaleString()} modules · Click to drill into packages`,
            html:
              `<b>${a.loc.toLocaleString()} LOC</b> · <b>${a.decls.toLocaleString()}</b> decls · ` +
              `Avg depth <b>L${a.avgDepth}</b> (max L${a.maxDepth}) · <b>${a.prs.toLocaleString()}</b> PR touches` +
              entBarHtml(a.ents, data, pal),
          },
        });

        ay += clampedH + aGap;
      });

      cx += cw + contGap;
    }

    // Draw graceful translucent bundled cross-area dependency arches in upper sky channel!
    const hovArea = state.hoverId && state.hoverId.startsWith("m2:a:") ? Number(state.hoverId.slice(5)) : null;
    const drawnEdges = hovArea != null
      ? data.areaEdges.filter(([u, v]) => u === hovArea || v === hovArea).slice(0, 36)
      : data.areaEdges.slice(0, 48);

    const maxEdgeCnt = maxNum(drawnEdges, (e) => e[2], 1);
    for (const [ua, va, cnt] of drawnEdges) {
      const pa = areaPos.get(ua);
      const pb = areaPos.get(va);
      if (!pa || !pb) continue;
      const ca = contRects[data.areas[ua].cont];
      const cb = contRects[data.areas[va].cont];
      if (!ca || !cb || ca.ci === cb.ci) continue;

      const x0 = ca.x + ca.w * 0.5 + ((ua % 5) - 2) * 8;
      const x1 = cb.x + cb.w * 0.5 + ((va % 5) - 2) * 8;
      const span = Math.abs(x1 - x0);
      const archH = Math.min(upperArcH - 12, 18 + (span / w) * (upperArcH - 18));
      const peakY = contY - archH;

      const isFocus = hovArea != null;
      const isOut = hovArea === ua;
      const strokeCol = isFocus
        ? (isOut ? (pal.isDark ? "#fb923c" : "#ea580c") : (pal.isDark ? "#60a5fa" : "#2563eb"))
        : ca.col;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x0, contY);
      ctx.bezierCurveTo(x0, peakY, x1, peakY, x1, contY);
      ctx.strokeStyle = strokeCol;
      ctx.globalAlpha = isFocus ? 0.78 : 0.22;
      ctx.lineWidth = Math.max(1.1, Math.min(6.5, 1 + (Math.log2(cnt + 1) / Math.log2(maxEdgeCnt + 1)) * 5.2));
      ctx.stroke();
      ctx.restore();
    }

    // Channel caption
    ctx.fillStyle = pal.textMuted;
    ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(
      hovArea != null
        ? `INTER-CONTINENT IMPORT HORIZON · FOCUSED ON MATHLIB.${data.areas[hovArea].label.toUpperCase()} (BLUE = IMPORTED BY · ORANGE = IMPORTS)`
        : "INTER-CONTINENT IMPORT HORIZON · TOP 48 CROSS-DOMAIN DEPENDENCY HIGHWAYS (HOVER ANY AREA TO TRACE · CLICK TO DRILL)",
      padX,
      topBarH + 5
    );

    return {
      hitTest(mx, my) {
        for (let i = hits.length - 1; i >= 0; i--) {
          const it = hits[i];
          if (mx >= it.x && mx <= it.x + it.w && my >= it.y && my <= it.y + it.h) {
            return { ...it, anchor: { x: it.x, y: it.y, w: it.w, h: it.h } };
          }
        }
        return null;
      },
      onClick(hit) {
        if (!hit) return false;
        if (hit.kind === "area") {
          state.zoomArea = hit.areaIdx;
          state.zoomPkg = null;
          return true;
        }
        return false;
      },
    };
  };

  // =========================================================================
  // PLATE M4: 32-DOMAIN ARCHITECTURAL X-RAY SMALL MULTIPLES + MINI CODE RIVERS
  // Uniform comparative grid of mathlib4's top 24 mathematical domains, each
  // showing:
  //   - Synchronized Mini Code River (5.6-year growth shape via CodeRiver.drawMiniRiver!)
  //   - Entity-Type Composition Ribbon (Theorem/Lemma vs Def/Struct/Class/Instance/Tactic/Doc)
  //   - Proof-to-Definition ratio + Average DAG depth + PR churn KPI strip
  //   - Click any card to cross-highlight its coupling peers & inspect landmark .lean file!
  // =========================================================================
  M.domain_multiples = function renderDomainMultiples(ctx, w, h, data, state, pal) {
    const CR = global.CodeRiver;
    ctx.fillStyle = pal.surface;
    ctx.fillRect(0, 0, w, h);

    const areas = data.areas.slice(0, 24);
    const padX = 14;
    const padT = 14;
    const padB = 14;
    const cols = w >= 1180 ? 6 : w >= 860 ? 4 : 3;
    const rows = Math.ceil(areas.length / cols);
    const gap = 10;
    const cw = (w - padX * 2 - gap * (cols - 1)) / cols;
    const ch = (h - padT - padB - gap * (rows - 1)) / rows;

    const selArea = state.selArea != null ? state.selArea : null;
    const coupledMap = new Map();
    if (selArea != null) {
      for (const [u, v, cnt] of data.areaEdges) {
        if (u === selArea) coupledMap.set(v, { dir: "out", cnt });
        else if (v === selArea) coupledMap.set(u, { dir: "in", cnt });
      }
    }

    const hits = [];
    areas.forEach((a, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = padX + col * (cw + gap);
      const y = padT + row * (ch + gap);
      const cCol = contColor(data, a.cont, pal);
      const isHov = state.hoverId === `m4:a:${a.i}`;
      const isSel = selArea === a.i;
      const cpl = coupledMap.get(a.i);
      const isDim = selArea != null && !isSel && !cpl;

      ctx.save();
      ctx.globalAlpha = isDim ? 0.35 : 1;
      ctx.fillStyle = pal.surface;
      ctx.fillRect(x, y, cw, ch);
      ctx.fillStyle = isHov || isSel ? hoverShade(cCol, pal.isDark) : cCol;
      ctx.fillRect(x, y, cw, 3);
      ctx.strokeStyle = isSel ? pal.accent : isHov ? pal.text : pal.borderStrong;
      ctx.lineWidth = isSel || isHov ? 1.8 : 1;
      ctx.strokeRect(x, y, cw, ch);

      // Domain title & file count
      ctx.fillStyle = pal.text;
      ctx.font = `${pal.weightBold || 700} 10.5px ${pal.fontSans}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(fitText(ctx, a.label, cw - 46), x + 8, y + 7);
      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
      ctx.textAlign = "right";
      ctx.fillText(`${a.files}f`, x + cw - 7, y + 8);

      // KPI row: LOC, Proof ratio, Depth
      const proofs = (a.ents[0] || 0) + (a.ents[1] || 0);
      const defs = Math.max(1, (a.ents[2] || 0) + (a.ents[3] || 0) + (a.ents[4] || 0) + (a.ents[5] || 0));
      const ratio = (proofs / defs).toFixed(1);
      ctx.fillStyle = pal.textMeta;
      ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
      ctx.textAlign = "left";
      ctx.fillText(fitText(ctx, `${fmtK(a.loc)}L · ${ratio}× prf/def · L${a.avgDepth}`, cw - 14), x + 8, y + 21);

      // Synchronized Mini Code River (growth contour!)
      const riverY = y + 36;
      const riverH = Math.max(20, ch - 62);
      if (CR && a.spark && a.spark.length >= 2) {
        ctx.fillStyle = pal.isDark ? "rgba(255,255,255,0.03)" : "rgba(15,23,42,0.025)";
        ctx.fillRect(x + 8, riverY, cw - 16, riverH);
        CR.drawMiniRiver(ctx, { x: x + 8, y: riverY + 2, w: cw - 16, h: riverH - 4 }, a.spark, cCol, pal.isDark);
      }

      // Entity composition ribbon along bottom
      const barY = y + ch - 18;
      const eTot = Math.max(1, a.ents.reduce((s, v) => s + v, 0));
      let ex = x + 8;
      const ew = cw - 16;
      for (let k = 0; k < 8; k++) {
        if (!a.ents[k]) continue;
        const sw = (a.ents[k] / eTot) * ew;
        ctx.fillStyle = pal.isDark ? data.entityMeta[k].dark : data.entityMeta[k].color;
        ctx.fillRect(ex, barY, Math.max(1, sw), 5);
        ex += sw;
      }

      // Footer: PR activity or coupling badge when cross-filtered
      ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      if (cpl) {
        ctx.fillStyle = cpl.dir === "in" ? "#2563eb" : "#ea580c";
        ctx.fillText(cpl.dir === "in" ? `↓ ${cpl.cnt} imports from selected` : `↑ ${cpl.cnt} imported by selected`, x + 8, y + ch - 3);
      } else {
        ctx.fillStyle = pal.textMuted;
        ctx.fillText(`${fmtK(a.decls)} decls · ${fmtK(a.prs)} PR touches`, x + 8, y + ch - 3);
      }
      ctx.restore();

      const repPkg = data.packages.find((pk) => pk.a === a.i);
      hits.push({
        id: `m4:a:${a.i}`,
        areaIdx: a.i,
        fileIdx: repPkg ? repPkg.topFile : null,
        x,
        y,
        w: cw,
        h: ch,
        enclosing: { id: `m4:card:${a.i}`, x, y, w: cw, h: ch },
        tip: {
          title: `Mathlib.${a.label}`,
          path: `Click card to cross-filter coupling · ${a.files} modules`,
          html:
            `<b>${a.loc.toLocaleString()} LOC</b> · Proof/Def ratio: <b>${ratio}×</b> · ` +
            `Avg depth <b>L${a.avgDepth}</b> · Peak watershed: <b>${a.maxWs.toLocaleString()}</b>` +
            entBarHtml(a.ents, data, pal),
        },
      });
    });

    return {
      hitTest(mx, my) {
        for (let i = hits.length - 1; i >= 0; i--) {
          const it = hits[i];
          if (mx >= it.x && mx <= it.x + it.w && my >= it.y && my <= it.y + it.h) {
            return { ...it, anchor: { x: it.x, y: it.y, w: it.w, h: it.h } };
          }
        }
        return null;
      },
      onClick(hit) {
        if (!hit || hit.areaIdx == null) return false;
        state.selArea = state.selArea === hit.areaIdx ? null : hit.areaIdx;
        return true;
      },
    };
  };

  // =========================================================================
  // PLATE M5: PR PULSE × IMPORT DEPTH × COMPLEXITY TERRAIN + SYNCHRONIZED RIVER
  // Top 68%: All ~500+ largest packages plotted by:
  //            X = Average Topological Import Depth (L0 Bedrock -> Lmax Apex)
  //            Y = PR Merge Churn Intensity (log2 PR touches)
  //            Area = Package LOC mass; Hue = Mathematical Continent (identity-preserving hover!)
  // Bottom 32%: Synchronized CodeRiver scrub strip animating package emergence over 5.6 years!
  // =========================================================================
  M.pr_terrain = function renderPrTerrain(ctx, w, h, data, state, pal) {
    const CR = global.CodeRiver;
    ctx.fillStyle = pal.surface;
    ctx.fillRect(0, 0, w, h);

    const timeT = state.timeT != null ? state.timeT : 1;
    const splitY = Math.round(h * 0.67);
    const padL = 58;
    const padR = 24;
    const padT = 46;
    const plotW = w - padL - padR;
    const plotH = splitY - padT - 26;

    // Filter active packages born by timeT (show top 420 by LOC/PR so every major package is visible without muddy overplot)
    const allPkgs = data.packages.filter((pk) => pk.files >= 1 && (timeT >= 0.999 || pk.bt <= timeT + 1e-6));
    const shownPkgs = allPkgs.length > 420
      ? allPkgs.slice().sort((a, b) => (b.loc + b.prs * 80) - (a.loc + a.prs * 80)).slice(0, 420)
      : allPkgs;

    const maxD = maxNum(data.packages, (p) => p.avgD, 20);
    const maxLogPr = maxNum(data.packages, (p) => Math.log2((p.prs || 0) + 1), 2);
    const maxSqrtLoc = maxNum(data.packages, (p) => Math.sqrt(Math.max(1, p.loc)), 10);

    // Axes & crisp grid
    ctx.strokeStyle = pal.borderSubtle;
    ctx.lineWidth = 0.8;
    for (let i = 0; i <= 5; i++) {
      const gx = padL + (i / 5) * plotW;
      ctx.beginPath();
      ctx.moveTo(gx, padT);
      ctx.lineTo(gx, padT + plotH);
      ctx.stroke();
      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(`L${Math.round((i / 5) * maxD)}`, gx, padT + plotH + 5);
    }
    for (let j = 0; j <= 4; j++) {
      const gy = padT + plotH - (j / 4) * plotH;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
      const prVal = Math.round(Math.pow(2, (j / 4) * maxLogPr) - 1);
      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(`${prVal} PR`, padL - 6, gy);
    }

    ctx.fillStyle = pal.textMeta;
    ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(
      `PACKAGE COMPLEXITY TERRAIN · ${allPkgs.length.toLocaleString()} ACTIVE PACKAGES AT T=${Math.round(timeT * 100)}% (X = AVG IMPORT DEPTH · Y = PR CHURN · SIZE = LOC)`,
      padL,
      8
    );

    const pts = [];
    const hovId = state.hoverId;
    const placedLabels = [];

    // Draw largest packages underneath so small hot packages stay hoverable,
    // and promote the currently hovered package + its label last on top!
    const ordered = shownPkgs.slice().sort((a, b) => b.loc - a.loc);
    let hoveredPt = null;
    for (const pk of ordered) {
      const px = padL + (pk.avgD / maxD) * plotW;
      const py = padT + plotH - (Math.log2((pk.prs || 0) + 1) / maxLogPr) * plotH;
      const r = Math.max(3, Math.min(18, 2.5 + (Math.sqrt(Math.max(1, pk.loc)) / maxSqrtLoc) * 16));
      const cCol = contColor(data, pk.c, pal);
      const isHov = hovId === `m5:p:${pk.i}`;
      const isFresh = timeT < 0.999 && Math.abs(pk.bt - timeT) < 0.04;

      pts.push({ pk, x: px, y: py, r });
      if (isHov) {
        hoveredPt = { pk, x: px, y: py, r, cCol };
        continue;
      }

      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = hexA(cCol, pal.isDark ? 0.68 : 0.64);
      ctx.fill();
      ctx.strokeStyle = isFresh ? "#f59e0b" : hexA(cCol, 0.95);
      ctx.lineWidth = isFresh ? 1.8 : 0.8;
      ctx.stroke();

      // Label top landmark packages without overlaps
      if ((r >= 8.5 || pk.prs >= 350) && placedLabels.length < 22) {
        ctx.font = `${pal.weightMedium || 550} 9px ${pal.fontSans}`;
        const tw = ctx.measureText(pk.id).width;
        const lx = px + r + 4;
        const ly = py;
        if (lx + tw < padL + plotW && !placedLabels.some((b) => Math.abs(b.y - ly) < 11 && lx < b.x + b.w + 4 && lx + tw + 4 > b.x)) {
          placedLabels.push({ x: lx, y: ly, w: tw });
          ctx.fillStyle = pal.text;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(pk.id, lx, ly);
        }
      }
    }

    // Paint the active hovered circle + pill label last on top so dense clusters never occlude it
    if (hoveredPt) {
      const { pk, x: px, y: py, r, cCol } = hoveredPt;
      const hr = r + 2.5;
      ctx.beginPath();
      ctx.arc(px, py, hr, 0, Math.PI * 2);
      ctx.fillStyle = hoverShade(cCol, pal.isDark);
      ctx.fill();
      ctx.strokeStyle = pal.text;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.font = `${pal.weightBold || 700} 9.5px ${pal.fontSans}`;
      const tw = ctx.measureText(pk.id).width;
      const lx = px + hr + 5 + tw + 8 < padL + plotW ? px + hr + 5 : Math.max(padL + 4, px - hr - 5 - tw - 8);
      ctx.fillStyle = pal.surface;
      ctx.fillRect(lx - 3, py - 8, tw + 6, 16);
      ctx.strokeStyle = pal.borderStrong;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(lx - 3, py - 8, tw + 6, 16);
      ctx.fillStyle = pal.text;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(pk.id, lx, py);
    }

    // Bottom 32%: Synchronized CodeRiver Playhead Strip!
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, splitY);
    ctx.lineTo(w, splitY);
    ctx.stroke();

    const tl = data.timeline;
    const riverSeries = data.continents.map((c, ci) => ({
      id: c.id,
      label: c.label,
      short: c.short,
      color: c.color,
      dark: c.dark,
      values: tl.continentFiles[ci] || [],
    }));
    const riverCtrl = CR
      ? CR.renderRiver(ctx, { x: 4, y: splitY + 4, w: w - 8, h: h - splitY - 6 }, {
          labels: tl.months,
          series: riverSeries,
          mode: "stacked",
          unit: "files",
          pal,
          playheadT: timeT,
          padT: 18,
          padB: 20,
          enclosingId: "m5-river",
          overlays: { prBars: null, milestones: null, shockwaves: null },
        })
      : { scrubRect: { x: padL, y: splitY, w: plotW, h: h - splitY }, hitTest: () => null };

    return {
      scrubRect: riverCtrl.scrubRect,
      hitTest(mx, my) {
        if (my >= splitY) return riverCtrl.hitTest(mx, my);
        let best = null;
        let bestD = Infinity;
        for (let i = pts.length - 1; i >= 0; i--) {
          const pt = pts[i];
          const d = Math.hypot(mx - pt.x, my - pt.y);
          if (d <= Math.max(8, pt.r + 3) && d - pt.r * 0.15 < bestD) {
            bestD = d - pt.r * 0.15;
            best = pt;
          }
        }
        if (!best) return null;
        const pk = best.pk;
        return {
          id: `m5:p:${pk.i}`,
          pkgIdx: pk.i,
          fileIdx: pk.topFile,
          anchor: { x: best.x - best.r - 3, y: best.y - best.r - 3, w: (best.r + 3) * 2, h: (best.r + 3) * 2 },
          tip: {
            title: pk.id,
            path: `${data.continents[pk.c].label} · ${pk.files} modules`,
            html:
              `<b>${pk.loc.toLocaleString()} LOC</b> · <b>${pk.decls.toLocaleString()}</b> decls · ` +
              `Avg depth: <b>L${pk.avgD}</b> · PR touches: <b>${pk.prs.toLocaleString()}</b> · ` +
              `Peak watershed: <b>${pk.maxWs.toLocaleString()}</b>` +
              entBarHtml(pk.ents, data, pal),
          },
        };
      },
      onClick(hit) {
        if (hit && hit.scrubT != null) {
          state.timeT = hit.scrubT;
          return true;
        }
        return false;
      },
      onDrag(mx, my) {
        const sr = riverCtrl.scrubRect;
        if (mx >= sr.x - 10 && mx <= sr.x + sr.w + 10 && my >= sr.y - 16 && my <= sr.y + sr.h + 16) {
          state.timeT = Math.max(0, Math.min(1, (mx - sr.x) / Math.max(1, sr.w)));
          return true;
        }
        return false;
      },
    };
  };
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
