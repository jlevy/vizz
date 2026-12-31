// Deep Code & Lean Visualization Atlas — Plates 7, 8, and 13
// Self-contained, zero-dependency Canvas2D renderers operating on ALL active files:
//   - A.watershed       (Plate 07 — Hydrological Watershed & Strahler River Basin + Chokepoint Dams)
//   - A.small_multiples (Plate 08 — Tufte Small-Multiples Architectural X-Ray Atlas + Spark-Matrices)
//   - A.itol_mandala    (Plate 13 — iTOL Radial Phylogenetic Multi-Track Mandala with 5 Outer Rings)

((global) => {
  const A = (global.AtlasViews = global.AtlasViews || {});

  function util() {
    return A._util || {};
  }

  function fitText(ctx, text, maxW) {
    if (util().fitText) return util().fitText(ctx, text, maxW);
    return String(text || "");
  }

  function hexA(hex, a) {
    if (util().hexA) return util().hexA(hex, a);
    return hex || "#64748b";
  }

  function hoverFill(hex, pal) {
    if (util().hoverFill) return util().hoverFill(hex, pal);
    return hex || "#64748b";
  }

  function rrect(ctx, x, y, w, h, r) {
    if (util().rrect) return util().rrect(ctx, x, y, w, h, r);
    ctx.beginPath();
    ctx.rect(x, y, w, h);
  }

  function fmtK(n) {
    if (util().fmtK) return util().fmtK(n);
    return String(n);
  }

  function fileTip(f, ds, pal) {
    if (util().fileTip) return util().fileTip(f, ds, pal);
    return { title: f.n, path: f.p, html: `${f.loc} LOC` };
  }

  function maxNum(arr, fn, minVal = -Infinity) {
    if (util().maxNum) return util().maxNum(arr, fn, minVal);
    let best = minVal;
    if (!Array.isArray(arr)) return best;
    for (let i = 0; i < arr.length; i++) {
      const v = fn ? fn(arr[i], i) : arr[i];
      if (typeof v === "number" && Number.isFinite(v) && v > best) best = v;
    }
    return best;
  }

  function isLeanDataset(ds) {
    if (util().isLeanDataset) return util().isLeanDataset(ds);
    if (!ds || typeof ds !== "object") return false;
    if (typeof ds.domain === "string") {
      const d = ds.domain.trim().toLowerCase();
      return d === "lean" || d === "lean4";
    }
    if (Array.isArray(ds.files) && ds.files.length > 0) {
      let leanCount = 0;
      for (let i = 0; i < ds.files.length; i++) {
        const f = ds.files[i];
        const ft = String(f?.ft || f?.fam || "").toLowerCase();
        if (ft === "lean" || ft === "lean4") leanCount++;
      }
      if (leanCount > 0) return true;
    }
    return false;
  }

  function buildAdjacency(ds) {
    if (util().buildAdjacency) return util().buildAdjacency(ds);
    if (!ds || !Array.isArray(ds.files)) return { inE: [], outE: [] };
    const n = ds.files.length;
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
    return { inE, outE };
  }

  function resolveFileColor(f, ds, state, pal) {
    if (util().resolveFileColor) return util().resolveFileColor(f, ds, state, pal);
    return ds.groups[f.g]?.color || pal.accent;
  }

  function isFileActive(f, state) {
    if (util().isFileActive) return util().isFileActive(f, state);
    return true;
  }

  function shortGroupLabel(label) {
    if (util().shortGroupLabel) return util().shortGroupLabel(label);
    const s = String(label || "");
    const slashParts = s.split("/").filter(Boolean);
    if (slashParts.length >= 2 && slashParts[0].length <= 16 && s.length > 14) {
      return slashParts.slice(1).join("/");
    }
    return s;
  }

  // =========================================================================
  // PLATE 07: HYDROLOGICAL WATERSHED & TRANSITIVE IMPACT RIVER BASIN
  // Exact transitive reachability (wsi, wsl, wso) rendered as Strahler-order
  // rivers flowing from Headwater Consumers/Theorems (Left) -> Confluence &
  // Chokepoint Dams -> Pure Bedrock Estuary (Right), plus Module Rollup mode!
  // =========================================================================
  A.watershed = function renderWatershed(ctx, w, h, ds, state, pal) {
    const moduleMode = !!state.optA;
    const isLean = isLeanDataset(ds);
    const { inE, outE } = buildAdjacency(ds);

    const padL = 22;
    const padR = 24;
    const padT = 36;
    const padB = 30;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    // Bathymetric / Topographic basin backdrop (4 subtle hydrological elevation zones)
    const zones = [
      { f0: 0.0, f1: 0.27, lbl: isLean ? "HEADWATERS · TARGET THEOREMS" : "HEADWATERS · ENTRY & LEAVES" },
      { f0: 0.27, f1: 0.56, lbl: isLean ? "UPPER BASIN · PROOF MACHINERY" : "TRIBUTARY BASINS · ADAPTERS" },
      { f0: 0.56, f1: 0.82, lbl: isLean ? "CONFLUENCE · CORE LEMMA DAMS" : "MAIN-STEM · CHOKEPOINT DAMS" },
      { f0: 0.82, f1: 1.0, lbl: isLean ? "ESTUARY · FOUNDATION BEDROCK" : "ESTUARY · PURE BEDROCK" },
    ];
    for (let zi = 0; zi < zones.length; zi++) {
      const z = zones[zi];
      const zx = padL + z.f0 * plotW;
      const zw = (z.f1 - z.f0) * plotW;
      ctx.fillStyle = hexA(pal.isDark ? "#0ea5e9" : "#0284c7", pal.isDark ? 0.02 + zi * 0.018 : 0.015 + zi * 0.015);
      ctx.fillRect(zx, padT, zw, plotH);
      if (zi > 0) {
        ctx.strokeStyle = pal.borderSubtle;
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(zx, padT);
        ctx.lineTo(zx, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(fitText(ctx, z.lbl, zw - 12), zx + 6, padT - 15);
    }

    // Top title line
    ctx.fillStyle = pal.textMeta;
    ctx.font = `${pal.weightMonoBold || 580} 10px ${pal.fontMono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(
      moduleMode
        ? "MODULE MAIN-STEM ROLLUP · RIVER WIDTH = CUMULATIVE CROSS-SUBSYSTEM DRAINAGE · HOVER ANY BASIN OR RIVER"
        : "STRAHLER WATERSHED FLOW (LEFT → RIGHT) · WIDTH = √(DOWNSTREAM LOC MASS) · HOVER ANY FILE TO FLOOD ITS EXACT BLAST RADIUS",
      padL,
      6
    );

    const activeFiles = ds.files.filter((f) => isFileActive(f, state));
    if (activeFiles.length === 0) {
      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMedium || 550} 13px ${pal.fontSans}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("No active files match the current category / timeline filters.", w / 2, h / 2);
      return { hitTest: () => null };
    }

    // ── MODE B: MODULE MAIN-STEM RIVERS (optA = true) ───────────────────────
    if (moduleMode) {
      const gKeys = Object.keys(ds.groups).filter((gk) => activeFiles.some((f) => f.g === gk));
      const gStats = new Map();
      for (const gk of gKeys) {
        const fl = activeFiles.filter((f) => f.g === gk);
        const totalLoc = fl.reduce((s, f) => s + f.loc, 0);
        const maxWsi = fl.reduce((m, f) => Math.max(m, f.wsi || 0), 0);
        const sumWsl = fl.reduce((m, f) => Math.max(m, f.wsl || 0), 0);
        const avgL = fl.reduce((s, f) => s + (f.l || 0), 0) / Math.max(1, fl.length);
        const sorryCnt = fl.filter((f) => f.st === "sorry").length;
        const cycCnt = fl.filter((f) => f.cyc).length;
        gStats.set(gk, { gk, gm: ds.groups[gk], fl, totalLoc, maxWsi, sumWsl, avgL, sorryCnt, cycCnt, outW: 0, inW: 0 });
      }

      const flowMap = new Map();
      for (const e of ds.edges) {
        const fu = ds.files[e.f];
        const ft = ds.files[e.t];
        if (!isFileActive(fu, state) || !isFileActive(ft, state)) continue;
        if (fu.g === ft.g) continue;
        const key = `${fu.g}|${ft.g}`;
        const cur = flowMap.get(key) || { fg: fu.g, tg: ft.g, count: 0, weight: 0, locMass: 0, cyc: 0, sorry: 0 };
        cur.count += 1;
        cur.weight += e.w;
        cur.locMass += fu.loc;
        if (e.cyc) cur.cyc += 1;
        if (fu.st === "sorry" || ft.st === "sorry") cur.sorry += 1;
        flowMap.set(key, cur);
        gStats.get(fu.g).outW += e.w;
        gStats.get(ft.g).inW += e.w;
      }

      // Position module basins left-to-right by hydrological drainage score (high avgL / low maxWsi left -> high maxWsi right)
      const list = Array.from(gStats.values());
      const maxL = maxNum(list, (g) => g.avgL, 1);
      const maxWsiAll = maxNum(list, (g) => g.maxWsi, 1);
      for (const g of list) {
        const lScore = 1 - g.avgL / (maxL + 0.01);
        const wScore = Math.log2(g.maxWsi + 1) / Math.log2(maxWsiAll + 2);
        g.drainX = Math.max(0.05, Math.min(0.95, 0.48 * lScore + 0.52 * wScore));
      }
      // Bucket into 4 crisp horizontal columns so module cards never collide
      list.sort((a, b) => a.drainX - b.drainX);
      const nCols = Math.min(4, Math.max(2, Math.ceil(list.length / 3)));
      const cols = Array.from({ length: nCols }, () => []);
      list.forEach((g, idx) => {
        const ci = Math.min(nCols - 1, Math.floor((idx / list.length) * nCols));
        cols[ci].push(g);
      });

      const modPos = new Map();
      const cardW = Math.min(185, (plotW - (nCols - 1) * 70) / nCols);
      for (let ci = 0; ci < nCols; ci++) {
        const col = cols[ci].sort((a, b) => b.sumWsl - a.sumWsl);
        const cx = padL + (ci + 0.5) * (plotW / nCols);
        const slotH = plotH / Math.max(1, col.length);
        col.forEach((g, ri) => {
          const cardH = Math.min(72, Math.max(42, slotH - 16));
          const x = cx - cardW / 2;
          const y = padT + ri * slotH + (slotH - cardH) / 2;
          modPos.set(g.gk, { ...g, x, y, w: cardW, h: cardH, cx, cy: y + cardH / 2 });
        });
      }

      const flows = Array.from(flowMap.values()).sort((a, b) => b.weight - a.weight);
      const maxFW = maxNum(flows, (f) => f.weight, 1);
      const hovId = state.hoverId;
      const hovMod = hovId?.startsWith("wmod:") ? hovId.slice(5) : null;

      // Draw proportional confluent main-stem rivers
      const flowHits = [];
      for (let fi = 0; fi < flows.length; fi++) {
        const fl = flows[fi];
        const a = modPos.get(fl.fg);
        const b = modPos.get(fl.tg);
        if (!a || !b) continue;
        const isHov = hovId === `wfl:${fi}` || hovMod === fl.fg || hovMod === fl.tg;
        const dim = (hovMod || hovId?.startsWith("wfl:")) && !isHov;
        const lw = Math.min(18, Math.max(1.8, 1.5 + Math.sqrt(fl.weight / maxFW) * 15));
        const sx = a.cx <= b.cx ? a.x + a.w : a.x;
        const tx = a.cx <= b.cx ? b.x : b.x + b.w;
        const cpx = (sx + tx) / 2;
        const bend = a.cx === b.cx ? (a.cy < b.cy ? 48 : -48) : 0;

        ctx.beginPath();
        ctx.moveTo(sx, a.cy);
        ctx.bezierCurveTo(cpx + bend, a.cy, cpx + bend, b.cy, tx, b.cy);
        const col = fl.sorry ? "#dc2626" : fl.cyc ? "#e11d48" : a.gm.color;
        ctx.strokeStyle = hexA(col, isHov ? 0.85 : dim ? 0.08 : 0.38);
        ctx.lineWidth = isHov ? lw + 2 : lw;
        ctx.lineCap = "round";
        ctx.stroke();

        // Midpoint directional droplet badge on strong rivers
        const mx = 0.5 * (sx + tx) + bend * 0.75;
        const my = 0.5 * (a.cy + b.cy);
        flowHits.push({ key: `wfl:${fi}`, fl, x: mx, y: my, r: Math.max(9, lw * 0.7) });
        if (isHov || fl.weight >= maxFW * 0.18) {
          ctx.fillStyle = pal.surface;
          ctx.beginPath();
          ctx.arc(mx, my, 8.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.fillStyle = pal.text;
          ctx.font = `${pal.weightMonoBold || 580} 8px ${pal.fontMono}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(fmtK(fl.count), mx, my);
        }
      }

      // Draw module dam boxes (crisp square architectural boxes)
      for (const m of modPos.values()) {
        const isHov = hovMod === m.gk;
        rrect(ctx, m.x, m.y, m.w, m.h, 0);
        ctx.fillStyle = pal.surface;
        ctx.fill();
        ctx.strokeStyle = isHov ? pal.text : m.sorryCnt > 0 ? "#dc2626" : m.gm.color;
        ctx.lineWidth = isHov ? 2.6 : 1.6;
        ctx.stroke();

        // Left dam color strip
        ctx.fillStyle = m.gm.color;
        ctx.fillRect(m.x + 1, m.y + 4, 5, m.h - 8);

        // Basin label & watershed metrics
        ctx.fillStyle = pal.text;
        ctx.font = `${pal.weightBold || 700} 11px ${pal.fontSans}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(fitText(ctx, shortGroupLabel(m.gm.label), m.w - 16), m.x + 11, m.y + 6);

        ctx.fillStyle = pal.textMeta;
        ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
        ctx.fillText(`${m.fl.length}f · ${fmtK(m.totalLoc)} LOC`, m.x + 11, m.y + 22);

        // Mini watershed progress gauge
        const gaugeW = m.w - 22;
        const frac = Math.min(1, Math.log2(m.maxWsi + 1) / Math.log2(maxWsiAll + 2));
        ctx.fillStyle = pal.borderSubtle;
        ctx.fillRect(m.x + 11, m.y + m.h - 14, gaugeW, 5);
        ctx.fillStyle = m.sorryCnt > 0 ? "#dc2626" : "#0284c7";
        ctx.fillRect(m.x + 11, m.y + m.h - 14, Math.max(3, gaugeW * frac), 5);
        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.fillText(`peak ↓${m.maxWsi}f`, m.x + m.w - 8, m.y + m.h - 16);
      }

      return {
        hitTest(mx, my) {
          for (const m of modPos.values()) {
            if (mx >= m.x && mx <= m.x + m.w && my >= m.y && my <= m.y + m.h) {
              return {
                id: `wmod:${m.gk}`,
                anchor: { x: m.x, y: m.y, w: m.w, h: m.h },
                enclosing: { id: `wmod:${m.gk}`, x: m.x, y: m.y, w: m.w, h: m.h },
                tip: {
                  title: m.gm.label,
                  path: `Module Watershed Basin · ${m.fl.length} active files`,
                  html:
                    `<b>${m.totalLoc.toLocaleString()} LOC</b> · Peak downstream blast radius: <b>${m.maxWsi} files</b> (${fmtK(m.sumWsl)} LOC)<br/>` +
                    `Cross-basin traffic: <b>↓${m.inW}</b> inbound refs · <b>↑${m.outW}</b> outbound refs` +
                    (m.sorryCnt
                      ? `<br/><span style="color:#dc2626;font-weight:700">${m.sorryCnt} ${isLean ? "open sorry file(s)" : "alert file(s)"} inside this basin</span>`
                      : ""),
                },
              };
            }
          }
          for (const fh of flowHits) {
            if (Math.hypot(mx - fh.x, my - fh.y) <= fh.r + 3) {
              return {
                id: fh.key,
                anchor: { x: fh.x - fh.r, y: fh.y - fh.r, w: fh.r * 2, h: fh.r * 2 },
                tip: {
                  title: `${ds.groups[fh.fl.fg].label} ──▶ ${ds.groups[fh.fl.tg].label}`,
                  path: "Inter-Basin River Channel",
                  html: `<b>${fh.fl.count}</b> file edges · <b>${fh.fl.weight.toLocaleString()}</b> refs · <b>${fmtK(fh.fl.locMass)}</b> upstream LOC draining`,
                },
              };
            }
          }
          return null;
        },
      };
    }

    // ── MODE A: FULL FILE TRIBUTARIES & CHOKEPOINT DAMS (optA = false) ─────
    const connected = [];
    const endorheic = [];
    for (const f of activeFiles) {
      if ((f.in || 0) > 0 || (f.out || 0) > 0) connected.push(f);
      else endorheic.push(f);
    }

    const pondH = endorheic.length > 0 ? 46 : 0;
    const basinH = plotH - pondH - (pondH > 0 ? 10 : 0);

    // Organize connected files into subsystem horizontal sub-basins!
    const gKeys = Object.keys(ds.groups)
      .filter((gk) => connected.some((f) => f.g === gk))
      .sort((a, b) => (ds.groups[a].tier ?? 2) - (ds.groups[b].tier ?? 2));
    const byG = new Map(gKeys.map((gk) => [gk, []]));
    for (const f of connected) byG.get(f.g)?.push(f);

    const gWeights = gKeys.map((gk) => Math.max(1.6, Math.sqrt(byG.get(gk).length)));
    const gwSum = gWeights.reduce((a, b) => a + b, 0) || 1;
    const subBasins = new Map();
    let curY = padT;
    gKeys.forEach((gk, gi) => {
      const sh = (gWeights[gi] / gwSum) * basinH;
      subBasins.set(gk, { gk, y0: curY, h: sh, cy: curY + sh / 2, gm: ds.groups[gk] });
      // Subtle topographic sub-basin watershed divide line
      if (gi > 0) {
        ctx.strokeStyle = pal.borderSubtle;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(padL, curY);
        ctx.lineTo(padL + plotW, curY);
        ctx.stroke();
      }
      // Left basin tag
      if (sh >= 18) {
        ctx.fillStyle = ds.groups[gk].color;
        ctx.fillRect(padL, curY + 3, 3, Math.max(6, sh - 6));
        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightBold || 700} 9px ${pal.fontSans}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(fitText(ctx, shortGroupLabel(ds.groups[gk].label), 95), padL + 7, curY + 3);
      }
      curY += sh;
    });

    const maxL = maxNum(connected, (f) => f.l || 0, 1);
    const maxWsi = maxNum(connected, (f) => f.wsi || 0, 1);
    const maxWsl = maxNum(connected, (f) => f.wsl || f.loc || 1, 1);

    // Place EVERY connected file deterministically along (hydrological progress X, sub-basin Y)
    const nodePos = new Array(ds.files.length);
    const hits = [];

    for (const gk of gKeys) {
      const fl = byG.get(gk);
      const sb = subBasins.get(gk);
      // Sort by hydrological progress so overlapping files fan cleanly vertically across the sub-basin
      fl.sort((a, b) => (a.wsi || 0) - (b.wsi || 0) || (b.l || 0) - (a.l || 0) || a.i - b.i);
      const usableX0 = padL + 102;
      const usableW = plotW - 114;

      // Quantize into 16 vertical columns inside each sub-basin to pack cleanly with zero clumping
      const buckets = Array.from({ length: 16 }, () => []);
      for (const f of fl) {
        const lFrac = 1 - (f.l || 0) / (maxL + 0.01);
        const wFrac = Math.log2((f.wsi || 0) + 1) / Math.log2(maxWsi + 2);
        const prog = Math.max(0.01, Math.min(0.99, 0.42 * lFrac + 0.58 * wFrac));
        const bi = Math.min(15, Math.floor(prog * 16));
        buckets[bi].push({ f, prog });
      }
      for (let bi = 0; bi < 16; bi++) {
        const b = buckets[bi];
        if (!b.length) continue;
        b.sort((a, c) => (c.f.wsl || 0) - (a.f.wsl || 0));
        b.forEach((item, idx) => {
          const f = item.f;
          const x = usableX0 + item.prog * usableW + ((idx % 2) - 0.5) * 4;
          const fracY = b.length === 1 ? 0.5 : (idx + 0.5) / b.length;
          const y = sb.y0 + 6 + fracY * Math.max(6, sb.h - 12);
          const streamW = Math.min(9.5, Math.max(1.8, 1.5 + (Math.log2((f.wsl || f.loc) + 1) / Math.log2(maxWsl + 2)) * 7.5));
          const r = Math.min(7.5, Math.max(2.1, 1.7 + Math.log2((f.wsi || 0) + 1) * 0.65));
          nodePos[f.i] = { x, y, r, streamW, f };
          hits.push(nodePos[f.i]);
        });
      }
    }

    // Place Endorheic Ponds (0-edge files: docs, JSON artifacts, standalone scripts) cleanly along bottom lagoon!
    let lagoonRect = null;
    if (pondH > 0) {
      const py = padT + basinH + 10;
      lagoonRect = { id: "ws-lagoon", x: padL, y: py, w: plotW, h: pondH };
      rrect(ctx, padL, py, plotW, pondH, 0);
      ctx.fillStyle = pal.bandA;
      ctx.fill();
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 0.9;
      ctx.stroke();

      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(
        `ENDORHEIC LAGOON · ${endorheic.length} ZERO-EDGE FILES (DOCS, DATA, STANDALONE SCRIPTS — NO CODE DRAINAGE)`,
        padL + 8,
        py + 5
      );

      endorheic.sort((a, b) => a.cat.localeCompare(b.cat) || b.loc - a.loc);
      const stripX = padL + 8;
      const stripW = plotW - 16;
      const stripY = py + 20;
      const stripH = pondH - 26;
      const weights = endorheic.map((f) => Math.max(1.5, Math.sqrt(f.loc)));
      const wSum = weights.reduce((a, b) => a + b, 0) || 1;
      let ex = stripX;
      endorheic.forEach((f, idx) => {
        const ew = (weights[idx] / wSum) * stripW;
        const isHov = state.hoverIdx === f.i;
        const baseCol = resolveFileColor(f, ds, state, pal);
        ctx.fillStyle = isHov ? hoverFill(baseCol, pal) : hexA(baseCol, 0.72);
        ctx.fillRect(ex, stripY, Math.max(1, ew - 0.3), stripH);
        if (isHov) {
          ctx.strokeStyle = pal.text;
          ctx.lineWidth = 1.6;
          ctx.strokeRect(ex, stripY, Math.max(2, ew), stripH);
        }
        nodePos[f.i] = { x: ex + ew / 2, y: stripY + stripH / 2, r: 3, streamW: 1, f, rect: { x: ex, y: stripY, w: Math.max(2.5, ew), h: stripH } };
        hits.push(nodePos[f.i]);
        ex += ew;
      });
    }

    // Compute exact live transitive upstream watershed + downstream drain when hovering a file!
    const hovIdx = state.hoverIdx;
    const upstreamSet = new Set();
    const downstreamSet = new Set();
    if (hovIdx != null && nodePos[hovIdx]) {
      // BFS upstream (files that depend on hovIdx -> their blast radius!)
      const qUp = [hovIdx];
      upstreamSet.add(hovIdx);
      while (qUp.length) {
        const u = qUp.shift();
        for (const e of inE[u] || []) {
          if (!upstreamSet.has(e.f) && nodePos[e.f]) {
            upstreamSet.add(e.f);
            qUp.push(e.f);
          }
        }
      }
      // BFS downstream (prerequisites hovIdx drains into)
      const qDn = [hovIdx];
      downstreamSet.add(hovIdx);
      while (qDn.length) {
        const u = qDn.shift();
        for (const e of outE[u] || []) {
          if (!downstreamSet.has(e.t) && nodePos[e.t]) {
            downstreamSet.add(e.t);
            qDn.push(e.t);
          }
        }
      }
    }

    // Draw Strahler River Channels!
    // Each connected file casts its primary hydrological drainage channel to its strongest higher-watershed target
    for (const f of connected) {
      const a = nodePos[f.i];
      if (!a) continue;
      const outs = (outE[f.i] || []).filter((e) => nodePos[e.t]);
      if (!outs.length) continue;
      // Pick top 2 drainage targets (favoring forward hydrological drainage)
      outs.sort((e1, e2) => {
        const f1 = ds.files[e1.t], f2 = ds.files[e2.t];
        const s1 = e1.w * 2 + (f1.wsi >= f.wsi ? 8 : 0) + (f1.g === f.g ? 3 : 0);
        const s2 = e2.w * 2 + (f2.wsi >= f.wsi ? 8 : 0) + (f2.g === f.g ? 3 : 0);
        return s2 - s1;
      });
      const take = outs.slice(0, f.wsi >= 15 ? 2 : 1);
      for (const e of take) {
        const b = nodePos[e.t];
        if (!b) continue;
        const inUp = hovIdx != null && upstreamSet.has(f.i) && upstreamSet.has(e.t);
        const inDn = hovIdx != null && downstreamSet.has(f.i) && downstreamSet.has(e.t);
        const cpx1 = a.x + (b.x - a.x) * 0.45;
        const cpx2 = a.x + (b.x - a.x) * 0.55;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.bezierCurveTo(cpx1, a.y, cpx2, b.y, b.x, b.y);
        const isSorryStream = f.st === "sorry" || f.st === "blocked" || ds.files[e.t].st === "sorry";
        const baseCol = isSorryStream ? "#dc2626" : e.cyc ? "#e11d48" : resolveFileColor(f, ds, state, pal);
        if (hovIdx != null) {
          if (inUp) {
            ctx.strokeStyle = "#2563eb";
            ctx.globalAlpha = 0.85;
            ctx.lineWidth = Math.max(1.6, a.streamW * 0.85);
          } else if (inDn) {
            ctx.strokeStyle = "#ea580c";
            ctx.globalAlpha = 0.85;
            ctx.lineWidth = Math.max(1.6, a.streamW * 0.85);
          } else {
            ctx.strokeStyle = baseCol;
            ctx.globalAlpha = 0.04;
            ctx.lineWidth = Math.max(0.8, a.streamW * 0.45);
          }
        } else {
          ctx.strokeStyle = baseCol;
          ctx.globalAlpha = isSorryStream ? 0.42 : Math.min(0.48, 0.14 + (a.streamW / 10) * 0.32);
          ctx.lineWidth = Math.max(0.9, a.streamW * 0.65);
        }
        ctx.lineCap = "round";
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // Draw connected river nodes
    for (const f of connected) {
      const p = nodePos[f.i];
      if (!p) continue;
      const isHov = f.i === hovIdx;
      const inFlood = hovIdx != null && (upstreamSet.has(f.i) || downstreamSet.has(f.i));
      const col = resolveFileColor(f, ds, state, pal);
      ctx.globalAlpha = hovIdx != null && !inFlood ? 0.16 : 0.94;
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
      if (isHov || f.st === "sorry" || p.r >= 4.4) {
        ctx.strokeStyle = isHov ? pal.text : f.st === "sorry" ? "#dc2626" : pal.surface;
        ctx.lineWidth = isHov ? 2.2 : f.st === "sorry" ? 1.8 : 0.9;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // Pin Top Chokepoint Dams (in Lean: open `sorry` dams + highest leverage; in fdu: highest watershed leverage)
    const dams = connected
      .slice()
      .sort((a, b) => {
        const sa = (ds.isDag && a.st === "sorry" ? 1e6 : 0) + (a.wsi || 0) * Math.log2((a.wso || 0) + 2) + (a.in || 0) * 3;
        const sb = (ds.isDag && b.st === "sorry" ? 1e6 : 0) + (b.wsi || 0) * Math.log2((b.wso || 0) + 2) + (b.in || 0) * 3;
        return sb - sa;
      })
      .slice(0, 12);

    const placedDams = [];
    for (const d of dams) {
      const p = nodePos[d.i];
      if (!p) continue;
      // Draw crisp Dam Weir bar vertically across the node!
      const isSorry = d.st === "sorry";
      ctx.fillStyle = isSorry ? "#dc2626" : "#0f172a";
      if (pal.isDark && !isSorry) ctx.fillStyle = "#f8fafc";
      ctx.fillRect(p.x - 1.5, p.y - p.r - 4, 3, (p.r + 4) * 2);

      const tag = `${d.n.replace(/\.rs$|\.lean$|\.py$/, "")} ↓${d.wsi}f`;
      ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
      const tw = ctx.measureText(tag).width + 10;
      const lx = Math.max(padL + 104, Math.min(w - padR - tw - 4, p.x - tw / 2));
      const ly = p.y - p.r - 20;
      if (ly < padT + 2 || placedDams.some((q) => lx < q.x + q.w + 4 && lx + tw + 4 > q.x && Math.abs(ly - q.y) < 16)) continue;
      placedDams.push({ x: lx, y: ly, w: tw });

      rrect(ctx, lx, ly, tw, 15, 0);
      ctx.fillStyle = pal.surface;
      ctx.globalAlpha = 0.95;
      ctx.fill();
      ctx.strokeStyle = isSorry ? "#dc2626" : "#0284c7";
      ctx.lineWidth = isSorry ? 1.5 : 1.1;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = isSorry ? "#dc2626" : pal.text;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(tag, lx + tw / 2, ly + 7.5);
      if (placedDams.length >= 7) break;
    }

    // Bottom status bar (live blast-radius readout on hover!)
    ctx.fillStyle = pal.textMeta;
    ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    if (hovIdx != null && nodePos[hovIdx]) {
      const hf = ds.files[hovIdx];
      ctx.fillText(
        `LIVE FLOOD SIMULATION [${hf.n}]: ${upstreamSet.size - 1} upstream dependents flooded (blue) · ${downstreamSet.size - 1} prerequisites (orange) · ${fmtK(hf.wsl)} cumulative LOC`,
        padL,
        h - 6
      );
    } else {
      ctx.fillText(
        "Chokepoint Dam bars = highest transitive leverage files · Blue = upstream blast radius on hover · Orange = downstream prerequisites",
        padL,
        h - 6
      );
    }

    return {
      hitTest(mx, my) {
        // Check endorheic strip rectangles first
        for (let i = hits.length - 1; i >= 0; i--) {
          const p = hits[i];
          if (p.rect && mx >= p.rect.x && mx <= p.rect.x + p.rect.w && my >= p.rect.y && my <= p.rect.y + p.rect.h) {
            return {
              id: `ws:${p.f.i}`,
              idx: p.f.i,
              anchor: { x: p.rect.x, y: p.rect.y, w: p.rect.w, h: p.rect.h },
              enclosing: lagoonRect,
              tip: fileTip(p.f, ds, pal),
            };
          }
        }
        let best = null, bestD = 11;
        for (const p of hits) {
          if (p.rect) continue;
          const d = Math.hypot(mx - p.x, my - p.y);
          if (d < Math.min(bestD, p.r + 5)) { bestD = d; best = p; }
        }
        return best
          ? {
              id: `ws:${best.f.i}`,
              idx: best.f.i,
              anchor: { x: best.x - best.r - 3, y: best.y - best.r - 3, w: (best.r + 3) * 2, h: (best.r + 3) * 2 },
              tip: fileTip(best.f, ds, pal),
            }
          : null;
      },
    };
  };

  // =========================================================================
  // PLATE 08: TUFTE SMALL-MULTIPLES ARCHITECTURAL X-RAY ATLAS
  // Uniform comparative subsystem cards with identical micro-scales:
  //   - Internal File & Symbol Skyline (every file hoverable!)
  //   - Corner N×N Internal Coupling Spark-Matrix
  //   - Category composition ribbon & Click-to-Cross-Filter coupling badges!
  // =========================================================================
  A.small_multiples = function renderSmallMultiples(ctx, w, h, ds, state, pal) {
    const activeFiles = ds.files.filter((f) => isFileActive(f, state));
    const gKeys = Object.keys(ds.groups)
      .filter((gk) => activeFiles.some((f) => f.g === gk))
      .sort((a, b) => {
        const ta = ds.groups[a].tier ?? 2;
        const tb = ds.groups[b].tier ?? 2;
        if (ta !== tb) return ta - tb;
        return activeFiles.filter((f) => f.g === b).length - activeFiles.filter((f) => f.g === a).length;
      });

    if (gKeys.length === 0) {
      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMedium || 550} 13px ${pal.fontSans}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("No subsystems active under current category / timeline filters.", w / 2, h / 2);
      return { hitTest: () => null };
    }

    // Precompute cross-group edge counts for live Click-to-Cross-Filter!
    const crossIn = new Map();
    const crossOut = new Map();
    const internalEdges = new Map(gKeys.map((gk) => [gk, []]));
    for (const e of ds.edges) {
      const fu = ds.files[e.f];
      const ft = ds.files[e.t];
      if (!isFileActive(fu, state) || !isFileActive(ft, state)) continue;
      if (fu.g === ft.g) {
        internalEdges.get(fu.g)?.push(e);
      } else {
        const kOut = `${fu.g}|${ft.g}`;
        crossOut.set(kOut, (crossOut.get(kOut) || 0) + 1);
        const kIn = `${ft.g}|${fu.g}`;
        crossIn.set(kIn, (crossIn.get(kIn) || 0) + 1);
      }
    }

    const selG = state.selGroup && gKeys.includes(state.selGroup) ? state.selGroup : null;

    // Header micro-legend
    const padX = 14;
    const padT = 28;
    const padB = 14;
    ctx.fillStyle = pal.textMeta;
    ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(
      selG
        ? `CROSS-FILTER ACTIVE: [${ds.groups[selG].label}] · BLUE BADGES = IMPORTS FROM IT · ORANGE = DEPENDS ON IT (CLICK CARD AGAIN TO CLEAR)`
        : "UNIFORM MICRO-SCALES ACROSS ALL SUBSYSTEMS · LEFT = FILE SKYLINE (log LOC) · RIGHT = INTERNAL N×N COUPLING SPARK-MATRIX · CLICK ANY CARD TO CROSS-FILTER",
      padX,
      8
    );

    // Choose optimal clean grid dimensions
    const n = gKeys.length;
    const cols = n <= 4 ? 2 : n <= 6 ? 3 : 4;
    const rows = Math.ceil(n / cols);
    const gap = 10;
    const cardW = (w - padX * 2 - gap * (cols - 1)) / cols;
    const cardH = (h - padT - padB - gap * (rows - 1)) / rows;

    // Global uniform log scale for Tufte comparability across EVERY card!
    const isLean = isLeanDataset(ds);
    const maxLogLoc = maxNum(activeFiles, (f) => Math.log10(f.loc + 1), 2);
    const fileHits = [];
    const cardHits = [];

    gKeys.forEach((gk, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const x = padX + c * (cardW + gap);
      const y = padT + r * (cardH + gap);
      const gm = ds.groups[gk];
      const fl = activeFiles.filter((f) => f.g === gk).sort((a, b) => b.loc - a.loc);
      const intE = internalEdges.get(gk) || [];

      const isSel = selG === gk;
      // When selG is active, how does gk connect to selG?
      const importsSel = selG && !isSel ? crossOut.get(`${gk}|${selG}`) || 0 : 0; // gk -> selG (gk depends on selG)
      const importedBySel = selG && !isSel ? crossOut.get(`${selG}|${gk}`) || 0 : 0; // selG -> gk (selG depends on gk)
      const relatedToSel = !selG || isSel || importsSel > 0 || importedBySel > 0;

      // Card container (crisp square architectural frame!)
      rrect(ctx, x, y, cardW, cardH, 0);
      ctx.fillStyle = pal.surface;
      ctx.globalAlpha = relatedToSel ? 1 : 0.42;
      ctx.fill();
      ctx.strokeStyle = isSel ? pal.accent : importsSel > 0 ? "#2563eb" : importedBySel > 0 ? "#ea580c" : pal.border;
      ctx.lineWidth = isSel ? 2.4 : importsSel || importedBySel ? 1.8 : 1;
      ctx.stroke();

      // Top subsystem color rule
      ctx.fillStyle = gm.color;
      ctx.fillRect(x + 1, y + 1, cardW - 2, 3.5);

      // Card header
      const totalLoc = fl.reduce((s, f) => s + f.loc, 0);
      const totalSym = fl.reduce((s, f) => s + f.sc, 0);
      const sorryCnt = fl.filter((f) => f.st === "sorry").length;
      const cycCnt = fl.filter((f) => f.cyc).length;

      ctx.fillStyle = pal.text;
      ctx.font = `${pal.weightBold || 700} 11px ${pal.fontSans}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(fitText(ctx, gm.label, cardW - 88), x + 9, y + 8);

      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMonoBold || 580} 9px ${pal.fontMono}`;
      ctx.textAlign = "right";
      ctx.fillText(`${fl.length}f · ${fmtK(totalLoc)}L`, x + cardW - 9, y + 9);

      // Subheader stats / Cross-filter pills
      const subY = y + 23;
      ctx.textAlign = "left";
      ctx.font = `${pal.weightMonoBold || 580} 8.5px ${pal.fontMono}`;
      if (selG && !isSel && (importsSel > 0 || importedBySel > 0)) {
        let bx = x + 9;
        if (importsSel > 0) {
          const txt = `↓ depends on sel (${importsSel})`;
          const tw = ctx.measureText(txt).width + 8;
          rrect(ctx, bx, subY - 1, tw, 13, 3);
          ctx.fillStyle = hexA("#2563eb", 0.14);
          ctx.fill();
          ctx.fillStyle = "#2563eb";
          ctx.fillText(txt, bx + 4, subY + 1);
          bx += tw + 4;
        }
        if (importedBySel > 0) {
          const txt = `↑ used by sel (${importedBySel})`;
          const tw = ctx.measureText(txt).width + 8;
          rrect(ctx, bx, subY - 1, tw, 13, 3);
          ctx.fillStyle = hexA("#ea580c", 0.14);
          ctx.fill();
          ctx.fillStyle = "#ea580c";
          ctx.fillText(txt, bx + 4, subY + 1);
        }
      } else {
        ctx.fillStyle = pal.textMeta;
        const alertTxt = sorryCnt ? (isLean ? ` · ⚡${sorryCnt} sorry` : ` · ⚡${sorryCnt} alert`) : cycCnt ? ` · ↻${cycCnt} cyc` : "";
        ctx.fillText(`${fmtK(totalSym)} sym · ${intE.length} int edges${alertTxt}`, x + 9, subY);
      }

      // Split interior cleanly: Left = File Skyline (58%), Right = Corner N×N Spark-Matrix (square)
      const bodyY = y + 38;
      const bodyH = Math.max(24, cardH - 54);
      const matSize = Math.min(bodyH, Math.max(36, cardW * 0.34));
      const skyX = x + 9;
      const skyW = Math.max(40, cardW - matSize - 26);

      // 1) Internal File & Symbol Skyline (ALL active files inside this subsystem!)
      ctx.fillStyle = pal.bandA;
      ctx.fillRect(skyX, bodyY, skyW, bodyH);
      ctx.strokeStyle = pal.borderSubtle;
      ctx.lineWidth = 0.7;
      ctx.strokeRect(skyX, bodyY, skyW, bodyH);

      const bw = skyW / Math.max(1, fl.length);
      for (let fi = 0; fi < fl.length; fi++) {
        const f = fl[fi];
        const fx = skyX + fi * bw;
        const hFrac = Math.max(0.08, Math.log10(f.loc + 1) / maxLogLoc);
        const bh = hFrac * (bodyH - 4);
        const fy = bodyY + bodyH - bh - 1;
        const isHov = state.hoverIdx === f.i;
        const col = resolveFileColor(f, ds, state, pal);
        ctx.fillStyle = isHov ? hoverFill(col, pal) : hexA(col, 0.85);
        ctx.fillRect(fx, fy, Math.max(0.9, bw - (bw > 3 ? 0.5 : 0)), bh);
        if (isHov) {
          ctx.strokeStyle = pal.text;
          ctx.lineWidth = 1.4;
          ctx.strokeRect(fx - 0.5, fy, Math.max(2.5, bw + 0.5), bh);
        }

        // Symbol-density base tick in deeper tone
        if (f.sc > 0) {
          const symH = Math.min(bh, Math.max(2, (Math.log2(f.sc + 1) / 9) * bh));
          ctx.fillStyle = pal.isDark ? "rgba(255,255,255,0.28)" : "rgba(15,23,42,0.22)";
          ctx.fillRect(fx, bodyY + bodyH - symH - 1, Math.max(0.9, bw - 0.3), symH);
        }
        // Crimson cap for sorry or cycle hotspot
        if (f.st === "sorry" || f.cyc) {
          ctx.fillStyle = "#dc2626";
          ctx.fillRect(fx, fy, Math.max(1.2, bw), 2.2);
        }
        fileHits.push({ f, x: fx, y: bodyY, w: Math.max(2.5, bw), h: bodyH, cardX: x, cardY: y, cardW, cardH });
      }

      // Immediate Visibility: label the #1 anchor file inside this subsystem skyline!
      if (fl.length > 0 && skyW >= 54 && bodyH >= 28) {
        const anchorFile = fl.reduce((best, cur) => (cur.in + cur.out > best.in + best.out || (cur.in + cur.out === best.in + best.out && cur.loc > best.loc) ? cur : best), fl[0]);
        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightMonoBold || 580} 7.5px ${pal.fontMono}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(fitText(ctx, `★ ${anchorFile.n.replace(/\.rs$|\.lean$|\.py$/, "")}`, skyW - 6), skyX + 3, bodyY + 2);
      }

      // 2) Corner N×N Internal Coupling Spark-Matrix!
      const matX = x + cardW - matSize - 9;
      const matY = bodyY + (bodyH - matSize) / 2;
      ctx.fillStyle = pal.bandB;
      ctx.fillRect(matX, matY, matSize, matSize);
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(matX, matY, matSize, matSize);

      // Subtle diagonal spine
      ctx.strokeStyle = pal.borderSubtle;
      ctx.beginPath();
      ctx.moveTo(matX, matY);
      ctx.lineTo(matX + matSize, matY + matSize);
      ctx.stroke();

      // Top K files inside subsystem sorted by internal degree
      const topK = Math.min(24, fl.length);
      const topFiles = fl
        .slice()
        .sort((a, b) => b.in + b.out - (a.in + a.out) || b.loc - a.loc)
        .slice(0, topK);
      const idxMap = new Map(topFiles.map((f, ti) => [f.i, ti]));
      const cell = matSize / Math.max(1, topK);

      for (const e of intE) {
        const ri = idxMap.get(e.f);
        const ci = idxMap.get(e.t);
        if (ri == null || ci == null) continue;
        ctx.fillStyle = e.cyc ? "#dc2626" : e.s === 0 ? "#0d9488" : "#2563eb";
        ctx.fillRect(matX + ci * cell, matY + ri * cell, Math.max(1.8, cell - 0.3), Math.max(1.8, cell - 0.3));
      }

      // Matrix micro-caption
      if (matSize >= 40) {
        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightMonoBold || 580} 7.5px ${pal.fontMono}`;
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.fillText(intE.length ? `${intE.length}e` : "0e", matX + matSize - 2, matY + matSize - 1);
      }

      // 3) Bottom Category Composition Micro-Ribbon (Code / Test / Doc / Data / Other)
      const ribY = y + cardH - 10;
      const ribW = cardW - 18;
      const catCounts = { code: 0, test: 0, doc: 0, data: 0, other: 0 };
      for (const f of fl) catCounts[f.cat] = (catCounts[f.cat] || 0) + 1;
      let rx = x + 9;
      const catPal = (pal.isDark && ds.catColorsDark) ? ds.catColorsDark : (ds.catColors || {});
      for (const cat of ["code", "test", "doc", "data", "other"]) {
        if (!catCounts[cat]) continue;
        const cw = (catCounts[cat] / fl.length) * ribW;
        ctx.fillStyle = catPal[cat] || pal.textMuted;
        ctx.fillRect(rx, ribY, Math.max(1, cw - 0.5), 4.5);
        rx += cw;
      }

      ctx.globalAlpha = 1;
      cardHits.push({ gk, x, y, w: cardW, h: cardH, flCount: fl.length, totalLoc, intCount: intE.length });
    });

    return {
      hitTest(mx, my) {
        for (let i = fileHits.length - 1; i >= 0; i--) {
          const fh = fileHits[i];
          if (mx >= fh.x && mx <= fh.x + fh.w && my >= fh.y && my <= fh.y + fh.h) {
            return {
              id: `smf:${fh.f.i}`,
              idx: fh.f.i,
              gk: fh.f.g,
              anchor: { x: fh.x, y: fh.y, w: fh.w, h: fh.h },
              enclosing: { id: `smcard:${fh.f.g}`, x: fh.cardX, y: fh.cardY, w: fh.cardW, h: fh.cardH },
              tip: fileTip(fh.f, ds, pal),
            };
          }
        }
        for (const ch of cardHits) {
          if (mx >= ch.x && mx <= ch.x + ch.w && my >= ch.y && my <= ch.y + ch.h) {
            return {
              id: `smg:${ch.gk}`,
              gk: ch.gk,
              anchor: { x: ch.x, y: ch.y, w: ch.w, h: ch.h },
              enclosing: { id: `smcard:${ch.gk}`, x: ch.x, y: ch.y, w: ch.w, h: ch.h },
              tip: {
                title: ds.groups[ch.gk].label,
                path: "Subsystem X-Ray Card · Click to cross-filter all other cards",
                html: `<b>${ch.flCount}</b> active files · <b>${ch.totalLoc.toLocaleString()} LOC</b> · <b>${ch.intCount}</b> internal coupling edges`,
              },
            };
          }
        }
        return null;
      },
      onClick(hit) {
        if (hit && hit.gk) {
          state.selGroup = state.selGroup === hit.gk ? null : hit.gk;
          return true;
        }
        return false;
      },
    };
  };

  // =========================================================================
  // PLATE 13: iTOL RADIAL TREE-OF-CODE WITH 5 CONCENTRIC TRAIT RINGS
  // Inner radial phylogenetic hierarchy tree branching to ALL active files,
  // wrapped in 5 synchronized quantitative outer data rings + on-demand
  // hollow-core dependency chords + clean widescreen legend panels!
  // =========================================================================
  A.itol_mandala = function renderItolMandala(ctx, w, h, ds, state, pal) {
    const { inE, outE } = buildAdjacency(ds);
    const activeFiles = ds.files.filter((f) => isFileActive(f, state));
    if (activeFiles.length === 0) {
      ctx.fillStyle = pal.textMuted;
      ctx.font = `${pal.weightMedium || 550} 13px ${pal.fontSans}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("No active files match current filters.", w / 2, h / 2);
      return { hitTest: () => null };
    }

    const cx = w * 0.5;
    const cy = h * 0.50;
    const R = Math.min(w * 0.33, h * 0.405);

    // Ring radii (Inner cladogram -> 5 outer concentric data tracks!)
    const rZone = R * 0.19;
    const rGrp = R * 0.33;
    const rLeaf = R * 0.45;
    const r1In = R * 0.47, r1Out = R * 0.54; // Ring 1: Category / Active Color Axis
    const r2In = R * 0.56, r2Out = R * 0.67; // Ring 2: File Size (log LOC spikes)
    const r3In = R * 0.69, r3Out = R * 0.77; // Ring 3: Symbol / Decl Density
    const r4In = R * 0.79, r4Out = R * 0.87; // Ring 4: Coupling Heat (fan-in + fan-out)
    const r5In = R * 0.89, r5Out = R * 0.96; // Ring 5: Churn / Cycle / Sorry Beacons

    // Order leaves phylogenetically: Zone -> Subsystem -> (category, -loc)
    const zKeys = Object.keys(ds.zones || {});
    const gKeys = Object.keys(ds.groups)
      .filter((gk) => activeFiles.some((f) => f.g === gk))
      .sort((a, b) => {
        const za = zKeys.indexOf(ds.groups[a].zone);
        const zb = zKeys.indexOf(ds.groups[b].zone);
        if (za !== zb) return za - zb;
        return (ds.groups[a].tier ?? 2) - (ds.groups[b].tier ?? 2);
      });

    const grouped = gKeys.map((gk) => ({
      gk,
      gm: ds.groups[gk],
      files: activeFiles.filter((f) => f.g === gk).sort((a, b) => b.loc - a.loc),
    }));

    const gapRad = Math.min(0.035, (Math.PI * 0.22) / Math.max(1, grouped.length));
    const usableRad = Math.PI * 2 - gapRad * grouped.length;
    const totalActive = activeFiles.length;

    const leafPos = new Array(ds.files.length);
    const leafHits = [];
    const grpArcs = [];
    const zoneAngles = new Map();

    let ang = -Math.PI / 2;
    for (const grp of grouped) {
      const span = (grp.files.length / totalActive) * usableRad;
      const a0 = ang;
      const a1 = ang + span;
      const aMid = (a0 + a1) / 2;
      grpArcs.push({ ...grp, a0, a1, aMid });

      const zk = grp.gm.zone || "other";
      if (!zoneAngles.has(zk)) zoneAngles.set(zk, []);
      zoneAngles.get(zk).push(aMid);

      const step = span / Math.max(1, grp.files.length);
      grp.files.forEach((f, fi) => {
        const fa = a0 + (fi + 0.5) * step;
        leafPos[f.i] = {
          f,
          a: fa,
          a0: a0 + fi * step,
          a1: a0 + (fi + 1) * step,
          lx: cx + Math.cos(fa) * rLeaf,
          ly: cy + Math.sin(fa) * rLeaf,
        };
        leafHits.push(leafPos[f.i]);
      });

      ang = a1 + gapRad;
    }

    // Draw subtle concentric guide circles for the 5 outer trait tracks
    ctx.strokeStyle = pal.borderSubtle;
    ctx.lineWidth = 0.7;
    for (const rr of [rLeaf, r1Out, r2Out, r3Out, r4Out, r5Out]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 1. INNER RADIAL PHYLOGENETIC CLADOGRAM (Root -> Zone -> Subsystem -> Files)
    const zoneNodes = new Map();
    for (const [zk, angs] of zoneAngles.entries()) {
      // Circular mean angle
      const sx = angs.reduce((s, a) => s + Math.cos(a), 0);
      const sy = angs.reduce((s, a) => s + Math.sin(a), 0);
      const zm = Math.atan2(sy, sx);
      const zx = cx + Math.cos(zm) * rZone;
      const zy = cy + Math.sin(zm) * rZone;
      zoneNodes.set(zk, { a: zm, x: zx, y: zy, col: ds.zones?.[zk]?.color || pal.borderStrong });

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(zx, zy);
      ctx.strokeStyle = hexA(ds.zones?.[zk]?.color || pal.borderStrong, 0.55);
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    for (const ga of grpArcs) {
      const zn = zoneNodes.get(ga.gm.zone || "other");
      const gx = cx + Math.cos(ga.aMid) * rGrp;
      const gy = cy + Math.sin(ga.aMid) * rGrp;
      if (zn) {
        ctx.beginPath();
        ctx.moveTo(zn.x, zn.y);
        ctx.quadraticCurveTo(cx + Math.cos(ga.aMid) * (rZone * 1.1), cy + Math.sin(ga.aMid) * (rZone * 1.1), gx, gy);
        ctx.strokeStyle = hexA(ga.gm.color, 0.65);
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      // Subsystem inner arc bracket at rGrp
      ctx.beginPath();
      ctx.arc(cx, cy, rGrp, ga.a0, ga.a1);
      ctx.strokeStyle = hexA(ga.gm.color, 0.72);
      ctx.lineWidth = 2;
      ctx.stroke();

      // Spokes from rGrp -> rLeaf (thin when dense so it reads like a crisp cladogram!)
      const stride = ga.files.length > 140 ? 2 : 1;
      for (let i = 0; i < ga.files.length; i += stride) {
        const lp = leafPos[ga.files[i].i];
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(lp.a) * rGrp, cy + Math.sin(lp.a) * rGrp);
        ctx.lineTo(lp.lx, lp.ly);
        ctx.strokeStyle = hexA(ga.gm.color, 0.24);
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }
    }

    // 2. FIVE SYNCHRONIZED CONCENTRIC OUTER DATA RINGS!
    const isLean = isLeanDataset(ds);
    const maxLogLoc = maxNum(activeFiles, (f) => Math.log10(f.loc + 1), 2);
    const maxLogSym = maxNum(activeFiles, (f) => Math.log2(f.sc + 1), 1);
    const maxLogDeg = maxNum(activeFiles, (f) => Math.log2((f.in || 0) + (f.out || 0) + 1), 1);
    const maxCm = maxNum(activeFiles, (f) => f.cm || 0, 1);

    const hovIdx = state.hoverIdx;
    const drawWedge = (rIn, rOut, a0, a1, col, alpha) => {
      const span = Math.max(0.0022, a1 - a0);
      ctx.beginPath();
      ctx.arc(cx, cy, rOut, a0, a0 + span);
      ctx.arc(cx, cy, rIn, a0 + span, a0, true);
      ctx.closePath();
      ctx.fillStyle = hexA(col, alpha);
      ctx.fill();
    };

    for (const lp of leafHits) {
      const f = lp.f;
      const isHov = f.i === hovIdx;
      const boost = isHov ? 1 : hovIdx != null ? 0.55 : 0.88;

      // Ring 1: Metabrowser File Type (default) or Active Color Axis override!
      const famCol = util().familyColor ? util().familyColor(f, ds, pal) : (ds.catColors?.[f.cat] || ds.groups[f.g]?.color);
      const r1Col = state?.colorMode && state.colorMode !== "group" ? resolveFileColor(f, ds, state, pal) : famCol;
      drawWedge(r1In, r1Out, lp.a0, lp.a1, r1Col, boost);

      // Ring 2: File Size (log10 LOC radial spikes!)
      const locFrac = Math.min(1, Math.log10(f.loc + 1) / maxLogLoc);
      drawWedge(r2In, r2In + Math.max(1.5, locFrac * (r2Out - r2In)), lp.a0, lp.a1, ds.groups[f.g]?.color || "#2563eb", boost * 0.92);

      // Ring 3: Symbol / Declaration Density (teal/emerald spikes — instantly contrasts prose vs dense code!)
      if (f.sc > 0) {
        const symFrac = Math.min(1, Math.log2(f.sc + 1) / maxLogSym);
        drawWedge(r3In, r3In + Math.max(1.5, symFrac * (r3Out - r3In)), lp.a0, lp.a1, "#0d9488", boost);
      }

      // Ring 4: Coupling Heat (fan-in + fan-out thermal scale)
      const deg = (f.in || 0) + (f.out || 0);
      if (deg > 0) {
        const dFrac = Math.min(1, Math.log2(deg + 1) / maxLogDeg);
        const hCol = dFrac > 0.72 ? "#dc2626" : dFrac > 0.45 ? "#ea580c" : "#f59e0b";
        drawWedge(r4In, r4In + Math.max(1.5, dFrac * (r4Out - r4In)), lp.a0, lp.a1, hCol, boost);
      }

      // Ring 5: Churn / Cycle / Lean Sorry Beacons!
      if (f.st === "sorry") {
        drawWedge(r5In, r5Out + 3, lp.a0 - 0.004, lp.a1 + 0.004, "#dc2626", 1);
      } else if (f.st === "blocked") {
        drawWedge(r5In, r5Out, lp.a0, lp.a1, "#d97706", 0.85);
      } else if (f.cyc) {
        drawWedge(r5In, r5Out, lp.a0, lp.a1, "#e11d48", 0.82);
      } else if ((f.cm || 0) > 1) {
        const cFrac = Math.min(1, Math.log2((f.cm || 0) + 1) / Math.log2(maxCm + 2));
        drawWedge(r5In, r5In + Math.max(1.5, cFrac * (r5Out - r5In)), lp.a0, lp.a1, "#7c3aed", 0.78);
      }

      // Highlight active hovered radial slice!
      if (isHov) {
        ctx.beginPath();
        ctx.arc(cx, cy, r5Out + 4, lp.a0 - 0.005, lp.a1 + 0.005);
        ctx.arc(cx, cy, rLeaf - 2, lp.a1 + 0.005, lp.a0 - 0.005, true);
        ctx.closePath();
        ctx.strokeStyle = pal.accent;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }

    // 3. HOLLOW-CORE DEPENDENCY CHORDS (subtle top highways at rest, razor-sharp on hover!)
    if (hovIdx != null && leafPos[hovIdx]) {
      const a = leafPos[hovIdx];
      const drawChords = (list, isIn) => {
        for (const e of list) {
          const b = leafPos[isIn ? e.f : e.t];
          if (!b) continue;
          ctx.beginPath();
          ctx.moveTo(a.lx, a.ly);
          ctx.quadraticCurveTo(cx, cy, b.lx, b.ly);
          ctx.strokeStyle = isIn ? "#2563eb" : "#ea580c";
          ctx.globalAlpha = 0.85;
          ctx.lineWidth = Math.min(2.6, 1 + Math.log2(e.w + 1) * 0.35);
          ctx.stroke();
        }
      };
      drawChords(inE[hovIdx] || [], true);
      drawChords(outE[hovIdx] || [], false);
      ctx.globalAlpha = 1;
    } else {
      // Faint ambient top cross-subsystem chords inside the cladogram core
      const topE = ds.edges
        .filter((e) => leafPos[e.f] && leafPos[e.t] && ds.files[e.f].g !== ds.files[e.t].g)
        .sort((a, b) => b.w - a.w)
        .slice(0, 75);
      for (const e of topE) {
        const a = leafPos[e.f], b = leafPos[e.t];
        ctx.beginPath();
        ctx.moveTo(a.lx, a.ly);
        ctx.quadraticCurveTo(cx, cy, b.lx, b.ly);
        ctx.strokeStyle = e.cyc ? "#dc2626" : ds.groups[a.f.g]?.color || pal.edgeDefault;
        ctx.globalAlpha = 0.11;
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // 4. PERIMETER SUBSYSTEM CALLOUT LABELS (collision-free around r5Out + 12)
    const placedLbls = [];
    for (const ga of grpArcs) {
      if (ga.a1 - ga.a0 < 0.045) continue;
      const lr = r5Out + 13;
      const lx = cx + Math.cos(ga.aMid) * lr;
      const ly = cy + Math.sin(ga.aMid) * lr;
      const rightSide = Math.cos(ga.aMid) >= 0;
      if (placedLbls.some((p) => Math.abs(p.y - ly) < 13 && p.rightSide === rightSide)) continue;
      placedLbls.push({ y: ly, rightSide });

      // Leader tick
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ga.aMid) * (r5Out + 2), cy + Math.sin(ga.aMid) * (r5Out + 2));
      ctx.lineTo(lx, ly);
      ctx.strokeStyle = ga.gm.color;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = pal.text;
      ctx.font = `${pal.weightBold || 700} 9.5px ${pal.fontSans}`;
      ctx.textAlign = rightSide ? "left" : "right";
      ctx.textBaseline = "middle";
      ctx.fillText(
        `${shortGroupLabel(ga.gm.label)} (${ga.files.length})`,
        lx + (rightSide ? 4 : -4),
        ly
      );
    }

    // 5. WIDESCREEN LEFT & RIGHT TELEMETRY / RING KEY PANELS (uses full 1340px width gracefully!)
    if (w >= 920) {
      const panelW = Math.min(235, Math.max(175, cx - R - 76));
      // Left panel: 5 Concentric Ring Key (square architectural frame)
      const lx = 16;
      const ly = 24;
      rrect(ctx, lx, ly, panelW, 186, 0);
      ctx.fillStyle = pal.surface;
      ctx.fill();
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = pal.text;
      ctx.font = `${pal.weightMonoBold || 580} 10px ${pal.fontMono}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("5 CONCENTRIC TRAIT RINGS", lx + 12, ly + 11);

      const ringDesc = [
        { num: "R1", col: pal.isDark ? "#fda774" : "#db7837", name: "File Type / Color Axis", sub: "File Type" },
        { num: "R2", col: pal.accent, name: "File Size Spikes", sub: "log₁₀(LOC) relative mass" },
        { num: "R3", col: pal.ftCode || "#3a8870", name: "Symbol / Decl Density", sub: "log₂(extracted symbols)" },
        { num: "R4", col: pal.statusWarn || "#db7706", name: "Coupling Heat", sub: "fan-in + fan-out thermal" },
        { num: "R5", col: pal.statusError || "#dc2828", name: isLean ? "Sorry & Blocked Beacons" : "Cycles & Git Churn", sub: isLean ? "Crimson = open sorryAx" : "Red = SCC · Violet = churn" },
      ];
      ringDesc.forEach((rd, idx) => {
        const ry = ly + 32 + idx * 29;
        ctx.fillStyle = rd.col;
        ctx.fillRect(lx + 12, ry + 2, 10, 10);
        ctx.fillStyle = pal.text;
        ctx.font = `${pal.weightBold || 700} 10px ${pal.fontSans}`;
        ctx.fillText(`${rd.num} · ${rd.name}`, lx + 28, ry);
        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightMonoNormal || 400} 9px ${pal.fontMono}`;
        ctx.fillText(fitText(ctx, rd.sub, panelW - 38), lx + 28, ry + 13);
      });

      // Right panel: Live Radial Audit / Hovered Wedge Breakdown (square architectural frame)
      const rx = w - panelW - 16;
      const ry = 24;
      rrect(ctx, rx, ry, panelW, 186, 0);
      ctx.fillStyle = pal.surface;
      ctx.fill();
      ctx.strokeStyle = hovIdx != null ? pal.accent : pal.border;
      ctx.lineWidth = hovIdx != null ? 1.5 : 1;
      ctx.stroke();

      ctx.fillStyle = pal.text;
      ctx.font = `${pal.weightMonoBold || 580} 10px ${pal.fontMono}`;
      ctx.fillText(hovIdx != null ? "FOCUSED WEDGE PROFILE" : "WHOLE-REPO FINGERPRINT", rx + 12, ry + 11);

      if (hovIdx != null && leafPos[hovIdx]) {
        const hf = ds.files[hovIdx];
        ctx.fillStyle = pal.accent;
        ctx.font = `${pal.weightBold || 700} 11.5px ${pal.fontSans}`;
        ctx.fillText(fitText(ctx, hf.n, panelW - 24), rx + 12, ry + 30);
        ctx.fillStyle = pal.textMuted;
        ctx.font = `${pal.weightMonoNormal || 400} 9px ${pal.fontMono}`;
        ctx.fillText(fitText(ctx, ds.groups[hf.g]?.label || hf.g, panelW - 24), rx + 12, ry + 46);

        const bars = [
          { lbl: `LOC: ${hf.loc.toLocaleString()}`, frac: Math.log10(hf.loc + 1) / maxLogLoc, col: "#2563eb" },
          { lbl: `Symbols: ${hf.sc}`, frac: Math.log2(hf.sc + 1) / maxLogSym, col: "#0d9488" },
          { lbl: `Coupling: ↓${hf.in} / ↑${hf.out}`, frac: Math.log2(hf.in + hf.out + 1) / maxLogDeg, col: "#ea580c" },
          { lbl: `Watershed: ${hf.wsi} files`, frac: Math.min(1, Math.log2((hf.wsi || 0) + 1) / 8), col: "#7c3aed" },
        ];
        bars.forEach((b, bi) => {
          const by = ry + 68 + bi * 27;
          ctx.fillStyle = pal.textMeta;
          ctx.font = `${pal.weightMonoBold || 580} 9.5px ${pal.fontMono}`;
          ctx.fillText(b.lbl, rx + 12, by);
          ctx.fillStyle = pal.borderSubtle;
          ctx.fillRect(rx + 12, by + 13, panelW - 24, 5);
          ctx.fillStyle = b.col;
          ctx.fillRect(rx + 12, by + 13, Math.max(3, (panelW - 24) * Math.min(1, b.frac)), 5);
        });
      } else {
        const tot = activeFiles.length;
        ctx.fillStyle = pal.textMeta;
        ctx.font = `${pal.weightMonoBold || 580} 10px ${pal.fontMono}`;
        ctx.fillText(`${tot.toLocaleString()} active files`, rx + 12, ry + 30);
        ctx.fillText(`${fmtK(activeFiles.reduce((s, f) => s + f.sc, 0))} symbols · ${ds.edges.length} edges`, rx + 12, ry + 45);
        // Immediate Visibility: show top 5 Metabrowser file-type families inside the fingerprint panel!
        const topFams = (ds.topTypes || []).slice(0, 5);
        if (topFams.length > 0) {
          topFams.forEach((tf, ci) => {
            const entry = ds.ftPalette?.[tf.fam];
            const col = entry ? (pal.isDark ? entry.dark : entry.light) : pal.textMuted;
            const by = ry + 70 + ci * 21;
            ctx.fillStyle = col;
            ctx.fillRect(rx + 12, by + 2, 8, 8);
            ctx.fillStyle = pal.textMeta;
            ctx.font = `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`;
            const pPct = Math.round((tf.count / Math.max(1, ds.files.length)) * 100);
            const pStr = pPct === 0 && tf.count > 0 ? "<1%" : `${pPct}%`;
            ctx.fillText(fitText(ctx, `${entry?.label || tf.fam}: ${tf.count} (${pStr})`, panelW - 36), rx + 25, by);
          });
        } else {
          const cats = ["code", "test", "doc", "data", "other"];
          const catPal = (pal.isDark && ds.catColorsDark) ? ds.catColorsDark : (ds.catColors || {});
          cats.forEach((cat, ci) => {
            const cnt = activeFiles.filter((f) => f.cat === cat).length;
            const by = ry + 70 + ci * 21;
            ctx.fillStyle = catPal[cat] || pal.textMuted;
            ctx.fillRect(rx + 12, by + 2, 8, 8);
            ctx.fillStyle = pal.textMeta;
            ctx.font = `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`;
            ctx.fillText(`${cat.toUpperCase()}: ${cnt} (${Math.round((cnt / tot) * 100)}%)`, rx + 25, by);
          });
        }
      }
    }

    return {
      hitTest(mx, my) {
        const dx = mx - cx;
        const dy = my - cy;
        const dist = Math.hypot(dx, dy);
        if (dist < rGrp || dist > r5Out + 12) return null;
        let a = Math.atan2(dy, dx);
        // Normalize angle to match [-PI/2, 3*PI/2)
        if (a < -Math.PI / 2) a += Math.PI * 2;
        for (const lp of leafHits) {
          if (a >= lp.a0 && a <= lp.a1) {
            const rInHit = rGrp;
            const rOutHit = r5Out + 12;
            const x0 = cx + Math.cos(lp.a0) * rInHit;
            const y0 = cy + Math.sin(lp.a0) * rInHit;
            const x1 = cx + Math.cos(lp.a1) * rInHit;
            const y1 = cy + Math.sin(lp.a1) * rInHit;
            const x2 = cx + Math.cos(lp.a0) * rOutHit;
            const y2 = cy + Math.sin(lp.a0) * rOutHit;
            const x3 = cx + Math.cos(lp.a1) * rOutHit;
            const y3 = cy + Math.sin(lp.a1) * rOutHit;
            const minX = Math.min(x0, x1, x2, x3) - 4;
            const maxX = Math.max(x0, x1, x2, x3) + 4;
            const minY = Math.min(y0, y1, y2, y3) - 4;
            const maxY = Math.max(y0, y1, y2, y3) + 4;
            const onRightHalf = Math.cos(lp.a) >= 0;
            return {
              id: `itol:${lp.f.i}`,
              idx: lp.f.i,
              anchor: { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
              preferSide: onRightHalf ? "left" : "right",
              dock: {
                id: onRightHalf ? "itol-margin-L" : "itol-margin-R",
                side: onRightHalf ? "left" : "right",
                y: w >= 920 ? 218 : 20,
              },
              tip: fileTip(lp.f, ds, pal),
            };
          }
        }
        return null;
      },
    };
  };
})(typeof window !== "undefined" ? window : globalThis);
