// Mathlib4 Comprehensive Multi-Granularity & Code River Atlas Shell
// Integrates standalone CodeRiver, VizDoc (L2 FitStrip + L3 TileRibbon + L4 DomReader),
// MathlibViews (Plates M1-M6), 5-tier pointer-excluded anchored tooltips, continent
// distribution bar, synchronized historical river playhead, 1x->4x vector zoom/pan,
// and deliberate click-to-expand Lean 4 source reader over embedded gzipped .lean bodies.

((global) => {
  "use strict";

  function boot() {
  const dataEl = document.getElementById("mathlib4-data");
  if (!dataEl) return;
  let DATA;
  try {
    DATA = JSON.parse(dataEl.textContent || "{}");
  } catch (err) {
    const heroMeta = document.getElementById("hero-meta");
    if (heroMeta) {
      heroMeta.textContent = `Failed to parse embedded Mathlib4 dataset: ${err && err.message ? err.message : String(err)}`;
    }
    return;
  }
  const M = global.MathlibViews || {};
  const VZ = global.VizDoc || null;
  const vizRegistry = VZ ? VZ.createRegistry() : null;

  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtK(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
    if (n >= 1e4) return (n / 1e3).toFixed(1) + "k";
    if (n >= 1e3) return (n / 1e3).toFixed(2) + "k";
    return String(Math.round(n || 0));
  }

  // Unpack compact file tuple:
  // [i, p, aIdx, pIdx, spIdx, loc, decls, inD, outD, depth, ws, prs, bt, mt, ents8, hasFull, syms]
  function unpackFile(row) {
    if (!row) return null;
    if (!Array.isArray(row)) return row;
    const p = row[1] || "";
    const parts = p.split("/");
    return {
      i: row[0],
      p,
      n: parts[parts.length - 1] || p,
      mod: p.replace(/\.lean$/, "").replace(/\//g, "."),
      a: row[2],
      pkg: row[3],
      sp: row[4],
      loc: row[5] || 0,
      decls: row[6] || 0,
      inD: row[7] || 0,
      outD: row[8] || 0,
      depth: row[9] || 0,
      ws: row[10] || 0,
      prs: row[11] || 0,
      bt: row[12] != null ? row[12] : 1,
      mt: row[13] != null ? row[13] : 1,
      ents: row[14] || [0, 0, 0, 0, 0, 0, 0, 0],
      hasFull: !!row[15],
      syms: row[16] || [],
    };
  }

  // Lazy decompression of embedded gzipped flagship mathlib4 .lean source archive
  let contentArchive = null;
  let contentPromise = null;
  let contentArchiveError = null;
  async function loadContentArchive() {
    if (contentArchive) return contentArchive;
    if (contentPromise) return contentPromise;
    const el = document.getElementById("mathlib4-content-gz");
    const b64 = el ? el.textContent.trim() : "";
    if (!b64) {
      contentArchive = {};
      contentArchiveError = null;
      return contentArchive;
    }
    if (typeof DecompressionStream !== "function") {
      contentArchiveError = "Browser does not support DecompressionStream('gzip'); showing extracted Lean 4 skeleton.";
      return {};
    }
    contentPromise = (async () => {
      try {
        const binStr = atob(b64);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
        const jsonStr = await new Response(stream).text();
        contentArchive = JSON.parse(jsonStr);
        contentArchiveError = null;
        return contentArchive;
      } catch (err) {
        contentArchiveError = `Embedded Lean 4 source archive could not be decompressed (${err && err.message ? err.message : "unknown error"}); showing extracted skeleton.`;
        console.warn("Failed to decompress mathlib4 source archive:", err);
        contentPromise = null;
        return {};
      }
    })();
    return contentPromise;
  }

  function synthesizeLeanFallback(f) {
    const area = DATA.areas[f.a];
    const pkg = DATA.packages[f.pkg];
    const entNames = DATA.entityMeta.map((e, idx) => `${e.label}: ${f.ents[idx] || 0}`).join(", ");
    const lines = [
      "/-!",
      `# ${f.mod}`,
      "",
      `Real mathlib4 module (\`${f.p}\` · ${f.loc.toLocaleString()} LOC · ${f.decls.toLocaleString()} declarations).`,
      `Area: \`Mathlib.${area ? area.label : "?"}\` · Package: \`${pkg ? pkg.id : "?"}\` · Stratum: \`L${f.depth}\`.`,
      `Direct imports: ↑${f.outD} out · ↓${f.inD} in · Transitive watershed: ${f.ws.toLocaleString()} modules · PR touches: ${f.prs}.`,
      `Entity anatomy: ${entNames}.`,
      "",
      "Full source bodies are embedded inline for the 180 highest-impact flagship mathlib4 modules.",
      "Below is the extracted real Lean 4 declaration skeleton for this module.",
      "-/",
      "",
      `namespace ${f.mod}`,
      "",
    ];
    for (const [ki, ln, name] of f.syms || []) {
      const kw = ["theorem", "lemma", "def", "structure", "class", "instance", "macro", "docstring"][ki] || "def";
      lines.push(`-- line ${ln}`);
      if (kw === "theorem" || kw === "lemma") {
        lines.push(`${kw} ${name} : Prop := ...`);
      } else if (kw === "structure" || kw === "class") {
        lines.push(`${kw} ${name} where`);
      } else {
        lines.push(`${kw} ${name} := ...`);
      }
      lines.push("");
    }
    lines.push(`end ${f.mod}`);
    return lines.join("\n");
  }

  async function loadLeanFileText(f) {
    if (!f) return "";
    if (f.hasFull) {
      const arch = await loadContentArchive();
      if (arch && typeof arch[f.p] === "string") return arch[f.p];
    }
    return synthesizeLeanFallback(f);
  }

  // Theme palette synced with atlas.css OKLCH custom properties
  let isDark = false;
  function getPalette() {
    const cs = getComputedStyle(document.documentElement);
    const v = (name, fb) => cs.getPropertyValue(name).trim() || fb;
    return {
      isDark,
      bg: v("--bg", isDark ? "#15171e" : "#f7f8fa"),
      surface: v("--surface", isDark ? "#1e222b" : "#ffffff"),
      surfaceRaised: v("--surface-raised", isDark ? "#252a36" : "#f8fafc"),
      border: v("--border", isDark ? "#373d48" : "#cbd5e1"),
      borderStrong: v("--border-strong", isDark ? "#4a5364" : "#94a3b8"),
      borderSubtle: v("--border-subtle", isDark ? "#2c3240" : "#e2e8f0"),
      text: v("--text", isDark ? "#e7ebef" : "#16161a"),
      textMeta: v("--text-sec", isDark ? "#b9c0cb" : "#3b3b42"),
      textMuted: v("--text-muted", isDark ? "#9aa3b2" : "#64748b"),
      accent: v("--accent", isDark ? "#68b5f8" : "#1474b8"),
      accentSoft: v("--accent-soft", isDark ? "rgba(104,181,248,0.16)" : "rgba(20,116,184,0.12)"),
      codeBg: v("--code-bg", isDark ? "#262b36" : "#f1f4f8"),
      statusError: isDark ? "#ff7064" : "#dc2828",
      statusWarn: isDark ? "#f59e0b" : "#b45309",
      statusOk: isDark ? "#4ade80" : "#15803d",
      fontSans: v("--font-sans", '"Source Sans 3 Variable", system-ui, -apple-system, sans-serif'),
      fontSerif: v("--font-serif", '"PT Serif", Georgia, serif'),
      fontMono: v("--font-mono", 'ui-monospace, "SF Mono", Menlo, monospace'),
    };
  }

  // Shared application state
  const MONTHS = (DATA.timeline && DATA.timeline.months) || [];
  const state = {
    timeT: 1.0,
    selArea: null,
    zoomArea: null,
    zoomPkg: null,
    riverAxis: "entities",
    riverLayout: "silhouette",
    showPrBars: true,
    showMilestones: true,
    showShockwaves: true,
    showCurrents: true,
    soloSeriesId: null,
    m3OptA: false,       // false = Entities, true = Continents
    m3RiverMode: "silhouette",
    m3SoloId: null,
    m3LockArea: null,
    m6OptA: true,        // true = Top 180 Packages, false = All 36 Areas
    hoverId: null,
    hoverSeries: null,
    hoverBucket: -1,
    activeCont: null,
  };

  // Six specialized Mathlib4 Plates (with live dataset counts)
  const stStats = DATA.stats || {};
  const nAreas = (DATA.areas || []).length;
  const nConts = (DATA.continents || []).length;
  const nPkgsShown = Math.min(180, (DATA.packages || []).length);
  const PLATES = [
    {
      id: "living_river",
      num: "M1",
      kicker: "PLATE M1 · LAYERED THEMERIVER STORYLINE",
      badge: `${fmtK(stStats.decls || 0)} decls · ${(stStats.totalPrs || 0).toLocaleString()} PRs`,
      title: "Living Code River & Layered PR/Entity Storyline",
      subtitle: `${MONTHS.length}-month ThemeRiver across ${fmtK(stStats.decls || 0)} Lean 4 declarations and ${(stStats.totalPrs || 0).toLocaleString()} merged PRs with velocity bars, milestones, shockwaves, and cross-domain currents`,
      height: 540,
      wide: true,
      render: (ctx, w, h, st, pal) => M.living_river(ctx, w, h, DATA, st, pal),
    },
    {
      id: "multi_granularity",
      num: "M2",
      kicker: "PLATE M2 · MULTI-GRANULARITY DRILL-DOWN",
      badge: `${nAreas} areas → ${(DATA.packages || []).length.toLocaleString()} pkgs`,
      title: "Multi-Granularity Mathematical Universe (L0 Areas → L1 Packages → L2 .lean Modules)",
      subtitle: `Click any of the ${nAreas} mathematical areas to drill into its packages, then into individual .lean modules with VizDoc Retina inspection and bundled dependency arcs`,
      height: 560,
      wide: true,
      render: (ctx, w, h, st, pal) => M.multi_granularity(ctx, w, h, DATA, st, pal),
    },
    {
      id: "axiomatic_backbone",
      num: "M3",
      kicker: "PLATE M3 · AXIOMATIC STRATIFICATION & COUPLING",
      badge: `L0→L${stStats.maxDepth || 0} DAG`,
      title: "Axiomatic & Typeclass Backbone (Depth River + Chokepoint Tower + 18×18 Coupling Matrix)",
      subtitle: `How bedrock logic and tactics (L0) feed algebra, analysis, and geometry (L${stStats.maxDepth || 0}) through top chokepoint hubs with lower-triangle DAG flow`,
      height: 570,
      wide: true,
      render: (ctx, w, h, st, pal) => M.axiomatic_backbone(ctx, w, h, DATA, st, pal),
    },
    {
      id: "domain_multiples",
      num: "M4",
      kicker: "PLATE M4 · DOMAIN SMALL MULTIPLES",
      badge: `Top ${Math.min(24, nAreas)} areas`,
      title: "Mathematical Domain X-Ray Small Multiples with Synchronized Mini Code Rivers",
      subtitle: `Top ${Math.min(24, nAreas)} mathematical areas side by side — each card packs its ${MONTHS.length}-month mini growth river, 8-class Lean 4 entity bar, depth range, and PR activity`,
      height: 560,
      wide: true,
      render: (ctx, w, h, st, pal) => M.domain_multiples(ctx, w, h, DATA, st, pal),
    },
    {
      id: "pr_terrain",
      num: "M5",
      kicker: "PLATE M5 · DEPTH × CHURN × COMPLEXITY TERRAIN",
      badge: `${MONTHS.length} months`,
      title: "PR Pulse × Import Depth × Complexity Terrain",
      subtitle: `Major Mathlib packages positioned by topological depth (L0→L${stStats.maxDepth || 0}) and PR merge churn, sized by LOC and scrubbed synchronously by the historical playhead`,
      height: 500,
      wide: true,
      render: (ctx, w, h, st, pal) => M.pr_terrain(ctx, w, h, DATA, st, pal),
    },
    {
      id: "phylo_mandala",
      num: "M6",
      kicker: "PLATE M6 · PHYLOGENETIC TRAIT WHEEL",
      badge: `${nConts} continents · ${nPkgsShown} pkgs`,
      title: "Concentric Phylogenetic Wheel (5 Trait Rings & Hollow-Core Dependency Chords)",
      subtitle: `Radial tree of ${nConts} continents → ${nAreas} areas → top ${nPkgsShown} packages with rings for identity, LOC, proof-vs-def ratio, depth/watershed, and PR churn`,
      height: 600,
      wide: true,
      render: (ctx, w, h, st, pal) => M.phylo_mandala(ctx, w, h, DATA, st, pal),
    },
  ];

  // Populate hero metadata & continent distribution bar
  const s = DATA.stats || {};
  const heroMetaEl = document.getElementById("hero-meta");
  if (heroMetaEl) {
    heroMetaEl.textContent =
      `Real leanprover-community/mathlib4 (${DATA.headSha || ""} · ${DATA.headDate || ""}) — ` +
      `${(s.files || 0).toLocaleString()} .lean modules · ${(s.loc || 0).toLocaleString()} LOC · ` +
      `${(s.decls || 0).toLocaleString()} Lean 4 declarations · ${(s.edges || 0).toLocaleString()} acyclic DAG imports (L0→L${s.maxDepth || 0}) · ` +
      `${(s.totalPrs || 0).toLocaleString()} merged PRs across ${MONTHS.length} months`;
  }

  function renderContinentBar() {
    const barEl = document.getElementById("dist-bar");
    const legEl = document.getElementById("dist-legend");
    if (!barEl || !legEl) return;
    const pal = getPalette();
    const contStats = DATA.continents.map((c, idx) => {
      const areas = DATA.areas.filter((a) => a.cont === idx);
      const files = areas.reduce((sum, a) => sum + (a.files || 0), 0);
      const loc = areas.reduce((sum, a) => sum + (a.loc || 0), 0);
      const decls = areas.reduce((sum, a) => sum + (a.decls || 0), 0);
      return { idx, c, files, loc, decls, areaCount: areas.length };
    });
    const totalFiles = Math.max(1, contStats.reduce((sum, x) => sum + x.files, 0));

    barEl.innerHTML = contStats
      .map((x) => {
        const pct = (x.files / totalFiles) * 100;
        const col = pal.isDark ? x.c.dark : x.c.color;
        const active = state.activeCont === x.idx;
        const dim = state.activeCont != null && !active;
        return `<div class="dist-seg" data-cont="${x.idx}" title="${escHtml(x.c.label)}: ${x.files.toLocaleString()} modules (${pct.toFixed(1)}%) · ${fmtK(x.loc)} LOC" style="width:${pct.toFixed(2)}%;background:${escHtml(col)};opacity:${dim ? 0.25 : 1};outline:${active ? "2px solid var(--text)" : "none"}"></div>`;
      })
      .join("");

    legEl.innerHTML = contStats
      .map((x) => {
        const pct = (x.files / totalFiles) * 100;
        const col = pal.isDark ? x.c.dark : x.c.color;
        const active = state.activeCont === x.idx;
        return `<button type="button" class="dist-item${active ? " is-active" : ""}" data-cont="${x.idx}"><span class="dot" style="background:${escHtml(col)}"></span><span>${escHtml(x.c.short)}</span><span class="dist-pct">${x.files.toLocaleString()} (${pct.toFixed(0)}%)</span></button>`;
      })
      .join("");

    const bindClick = (root) => {
      root.querySelectorAll("[data-cont]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const ci = Number(btn.dataset.cont);
          state.activeCont = state.activeCont === ci ? null : ci;
          if (state.activeCont != null) {
            state.riverAxis = "continents";
            state.soloSeriesId = DATA.continents[ci].id;
          } else {
            state.soloSeriesId = null;
          }
          renderContinentBar();
          syncAllToolbars();
          redrawAll("layout");
        });
      });
    };
    bindClick(barEl);
    bindClick(legEl);
  }

  // Synchronized Timeline Playhead Controls (rAF delta-time loop, stops cleanly on manual scrub)
  const timeSlider = document.getElementById("time-slider");
  const timeLabel = document.getElementById("time-label");
  const timePlayBtn = document.getElementById("time-play-btn");
  let playRaf = null;
  let playLastTs = 0;

  function stopPlay() {
    if (playRaf != null) {
      cancelAnimationFrame(playRaf);
      playRaf = null;
    }
    playLastTs = 0;
    if (timePlayBtn) {
      timePlayBtn.textContent = "▶ Play History";
      timePlayBtn.classList.remove("is-on");
    }
  }

  function updateTimeReadout() {
    if (!timeLabel) return;
    const idx = Math.max(0, Math.min(MONTHS.length - 1, Math.round(state.timeT * Math.max(0, MONTHS.length - 1))));
    const mStr = MONTHS[idx] || "HEAD";
    const pct = Math.round(state.timeT * 100);
    timeLabel.textContent = state.timeT >= 0.999 ? `${mStr} (Full History)` : `${mStr} (${pct}%)`;
    if (timeSlider && Math.abs(Number(timeSlider.value) - pct) > 0.5) {
      timeSlider.value = String(pct);
    }
  }

  if (timeSlider) {
    timeSlider.addEventListener("input", () => {
      stopPlay();
      state.timeT = Math.max(0.02, Math.min(1.0, Number(timeSlider.value) / 100));
      updateTimeReadout();
      redrawAll();
    });
  }
  if (timePlayBtn) {
    timePlayBtn.addEventListener("click", () => {
      if (playRaf != null) {
        stopPlay();
        return;
      }
      if (state.timeT >= 0.99) state.timeT = 0.04;
      timePlayBtn.textContent = "❚❚ Pause";
      timePlayBtn.classList.add("is-on");
      playLastTs = performance.now();
      const tick = (now) => {
        const dt = Math.min(0.12, Math.max(0, (now - playLastTs) / 1000));
        playLastTs = now;
        state.timeT = Math.min(1.0, state.timeT + dt * 0.16);
        updateTimeReadout();
        redrawAll();
        if (state.timeT >= 1.0) {
          stopPlay();
          return;
        }
        playRaf = requestAnimationFrame(tick);
      };
      playRaf = requestAnimationFrame(tick);
    });
  }

  // Theme Toggle
  const themeBtn = document.getElementById("theme-btn");
  function applyTheme(dark) {
    isDark = !!dark;
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    if (themeBtn) themeBtn.textContent = isDark ? "☀ Light" : "☾ Dark";
    renderContinentBar();
    redrawAll("layout");
    if (readerOpen && readerActiveFile) {
      renderReaderChrome(readerActiveFile, readerActiveRawText);
    }
  }
  if (themeBtn) {
    themeBtn.addEventListener("click", () => applyTheme(!isDark));
  }

  // =========================================================================
  // CALM 2-SLOT STAGE DOCK + SAFE-TRIANGLE CORRIDOR TOOLTIP ENGINE + VIZDOC THUMB
  // Uses shared TooltipDock: holds 100% still inside a calm plate corner while
  // scanning items, never repels when approached, and freezes focus across
  // intervening items inside the safe corridor so thumbnails are always clickable.
  // =========================================================================
  const TD = global.TooltipDock;
  const hoverPanel = document.getElementById("hover-panel");
  const htTitle = document.getElementById("ht-title");
  const htPath = document.getElementById("ht-path");
  const htMeta = document.getElementById("ht-meta");
  const hoverThumbCol = document.getElementById("hover-thumb-col");
  const hoverThumbCanvas = document.getElementById("hover-thumb-canvas");
  const hoverThumbCap = document.getElementById("hover-thumb-cap");

  let hoverHideTimer = null;
  let activeHitKey = null;
  let activeDockSlot = null;
  let lastHoverPos = null;
  let hoverActiveFile = null;
  let hoverPanelHovered = false;
  const POINTER_CLEAR = 14;
  const VP_MARGIN = 12;
  const corridorGuard = TD ? TD.createCorridorGuard({ dwellMs: 55 }) : null;

  function getHoverPanelRect() {
    if (!hoverPanel || !hoverPanel.classList.contains("is-vis")) return null;
    return hoverPanel.getBoundingClientRect();
  }

  function renderHoverVizDocThumb(fileIdx) {
    const f = unpackFile(DATA.files[fileIdx]);
    if (!f || !VZ || !vizRegistry || !hoverThumbCanvas || !hoverThumbCol) {
      if (hoverThumbCol) hoverThumbCol.classList.add("is-empty");
      hoverActiveFile = null;
      return;
    }
    hoverActiveFile = f;
    hoverThumbCol.classList.remove("is-empty");
    if (hoverThumbCap) {
      hoverThumbCap.textContent = f.hasFull ? "LEAN 4 · FULL SOURCE" : "LEAN 4 · SKELETON";
    }
    const pal = getPalette();
    const dpr = Math.min(3, global.devicePixelRatio || 1);
    const area = DATA.areas[f.a];
    const cont = area ? DATA.continents[area.cont] : null;
    const accent = cont ? (pal.isDark ? cont.dark : cont.color) : pal.accent;
    const cachedText = contentArchive && f.hasFull ? contentArchive[f.p] : null;
    if (f.hasFull && !contentArchive) {
      loadContentArchive().then(() => {
        if (hoverActiveFile && hoverActiveFile.i === f.i && hoverPanel && hoverPanel.classList.contains("is-vis")) {
          renderHoverVizDocThumb(f.i);
        }
      });
    }
    const rawForThumb = cachedText || synthesizeLeanFallback(f);
    const dl = vizRegistry.getDisplayList(
      {
        id: `mathlib4:${f.i}:${f.p}`,
        name: f.n,
        path: f.p,
        kind: "code",
        cat: "code",
        ft: "lean4",
        loc: f.loc,
        isDag: true,
      },
      rawForThumb
    );
    const lod = VZ.createLodPolicy("retina", dpr);
    VZ.renderFitStrip(hoverThumbCanvas, dl, pal, lod, {
      width: 146,
      height: 224,
      dpr,
      registry: vizRegistry,
      accentColor: accent,
      ftTag: "LEAN4",
      symCount: f.decls,
      couplingDeg: f.inD + f.outD,
      isDag: true,
      footerLeft: `↓${f.inD} ↑${f.outD}`,
      footerRight: `L${f.depth}`,
    });
  }

  function shouldFreezeHoverCorridor(ptr, onDwellBreak) {
    if (!corridorGuard || !hoverPanel || !hoverPanel.classList.contains("is-vis") || hoverPanelHovered) return false;
    const pRect = getHoverPanelRect();
    if (!pRect) return false;
    if (corridorGuard.shouldFreeze(ptr, pRect)) {
      if (hoverHideTimer) { clearTimeout(hoverHideTimer); hoverHideTimer = null; }
      corridorGuard.scheduleDwellBreak(() => {
        if (!hoverPanelHovered && typeof onDwellBreak === "function") onDwellBreak();
      });
      return true;
    }
    return false;
  }

  function showTooltip(hit, stageRect, ptrX, ptrY, plateId) {
    if (!hoverPanel || !hit || hoverPanelHovered) return;
    const tipObj = hit.tip || hit;
    if (hoverHideTimer) {
      clearTimeout(hoverHideTimer);
      hoverHideTimer = null;
    }
    const ptr = { x: ptrX, y: ptrY };
    const hitKey = `${plateId}|${hit.id != null ? hit.id : tipObj.title}`;

    // Staying on the active item: refresh safe-corridor origin and hold 100% still (ZERO repulsion!)
    if (hitKey === activeHitKey && hoverPanel.classList.contains("is-vis")) {
      if (corridorGuard) corridorGuard.noteOnActiveItem(ptr, getHoverPanelRect());
      return;
    }

    htTitle.textContent = tipObj.title || "";
    if (htPath) {
      htPath.textContent = tipObj.path || "";
    }
    htMeta.innerHTML = tipObj.html || "";
    if (hit.fileIdx != null && DATA.files[hit.fileIdx]) {
      renderHoverVizDocThumb(hit.fileIdx);
    } else {
      if (hoverThumbCol) hoverThumbCol.classList.add("is-empty");
      hoverActiveFile = null;
    }

    const wasVis = hoverPanel.classList.contains("is-vis");
    const panelW = Math.min(window.innerWidth - 20, Math.max(220, Math.ceil(hoverPanel.offsetWidth || 340)));
    const panelH = Math.min(window.innerHeight - 20, Math.max(80, Math.ceil(hoverPanel.offsetHeight || 200)));
    const preferredSide = hit.dock && (hit.dock.side === "left" || hit.dock.side === "right") ? hit.dock.side : null;

    const placed = TD
      ? TD.computeDockSlot({
          stageRect,
          panelW,
          panelH,
          pointer: ptr,
          viewport: { w: window.innerWidth, h: window.innerHeight },
          preferredSide,
          currentSlot: wasVis ? activeDockSlot : null,
          plateId,
          vpMargin: VP_MARGIN,
          pointerClear: POINTER_CLEAR,
        })
      : { x: VP_MARGIN, y: VP_MARGIN, side: "right", vert: "top", slotKey: `${plateId}:right:top`, plateId, moved: true };

    activeHitKey = hitKey;
    activeDockSlot = placed;
    hoverPanel.dataset.hitId = hitKey;
    hoverPanel.dataset.anchorKey = placed.slotKey;

    const posChanged = !lastHoverPos || lastHoverPos.x !== placed.x || lastHoverPos.y !== placed.y;
    lastHoverPos = { x: placed.x, y: placed.y };

    if (!wasVis) {
      hoverPanel.classList.add("is-snap");
      hoverPanel.style.transform = `translate3d(${placed.x}px, ${placed.y}px, 0)`;
      void hoverPanel.offsetWidth;
      hoverPanel.classList.remove("is-snap");
      hoverPanel.classList.add("is-vis");
    } else if (posChanged) {
      hoverPanel.style.transform = `translate3d(${placed.x}px, ${placed.y}px, 0)`;
    }

    if (corridorGuard) {
      corridorGuard.noteOnActiveItem(ptr, {
        left: placed.x,
        top: placed.y,
        right: placed.x + panelW,
        bottom: placed.y + panelH,
      });
    }
  }

  function scheduleHideTooltip() {
    if (hoverPanelHovered) return;
    if (hoverHideTimer) clearTimeout(hoverHideTimer);
    hoverHideTimer = setTimeout(() => {
      hoverHideTimer = null;
      if (!hoverPanelHovered) hideTooltipNow();
    }, 260);
  }

  function hideTooltipNow() {
    if (hoverHideTimer) clearTimeout(hoverHideTimer);
    hoverHideTimer = null;
    if (corridorGuard) corridorGuard.reset();
    hoverPanelHovered = false;
    if (hoverPanel) hoverPanel.classList.remove("is-vis");
    activeHitKey = null;
    activeDockSlot = null;
    lastHoverPos = null;
  }

  if (hoverPanel) {
    hoverPanel.addEventListener("mouseenter", () => {
      hoverPanelHovered = true;
      if (corridorGuard) corridorGuard.cancelDwell();
      if (hoverHideTimer) {
        clearTimeout(hoverHideTimer);
        hoverHideTimer = null;
      }
    });
    hoverPanel.addEventListener("mouseleave", () => {
      hoverPanelHovered = false;
      scheduleHideTooltip();
    });
  }
  if (hoverThumbCol) {
    const activateThumb = (ev) => {
      ev.stopPropagation();
      if (hoverActiveFile) {
        openLeanReader(hoverActiveFile.i);
      }
    };
    hoverThumbCol.addEventListener("click", activateThumb);
    hoverThumbCol.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        activateThumb(ev);
      }
    });
  }

  // =========================================================================
  // DELIBERATE 3-LEVEL VIZDOC LEAN 4 SOURCE READER (L2 FitStrip + L3 TileRibbon + L4 DomReader)
  // =========================================================================
  const readerBg = document.getElementById("reader-bg");
  const readerBody = document.getElementById("reader-body");
  const readerTitle = document.getElementById("reader-title");
  const readerPath = document.getElementById("reader-path");
  const readerStats = document.getElementById("reader-stats");
  const readerMain = document.getElementById("reader-main");
  const readerSide = document.getElementById("reader-side");
  const readerRailModeBtn = document.getElementById("reader-rail-mode-btn");
  const readerRailFitBtn = document.getElementById("reader-rail-fit-btn");
  const readerRailRibbonBtn = document.getElementById("reader-rail-ribbon-btn");
  const readerZoomBar = document.getElementById("reader-zoom-bar");
  const readerZoomSlider = document.getElementById("reader-zoom-slider");
  const readerZoomVal = document.getElementById("reader-zoom-val");
  const readerFitWrap = document.getElementById("reader-fit-wrap");
  const readerFitCanvas = document.getElementById("reader-fit-canvas");
  const readerRibbonHost = document.getElementById("reader-ribbon-host");
  const readerCloseBtn = document.getElementById("reader-close-btn");

  let readerOpen = false;
  let readerOpenSeq = 0;
  let readerActiveFile = null;
  let readerActiveRawText = "";
  let readerActiveLineCount = 1;
  let readerRailMode = "ribbon"; // "ribbon" (L3 TileRibbon) | "fit" (L2 FitStrip)
  let readerRibbonHandle = null;
  let readerFitGeom = null;

  function ensureReaderFitVp() {
    if (!readerFitWrap) return null;
    let vp = document.getElementById("reader-fit-vp");
    if (!vp) {
      vp = document.createElement("div");
      vp.id = "reader-fit-vp";
      vp.className = "reader-minimap-vp";
      readerFitWrap.appendChild(vp);
    }
    return vp;
  }

  function computeReaderVisibleLines() {
    const total = Math.max(1, readerActiveLineCount);
    if (!readerMain) return { topLine: 1, bottomLine: Math.min(total, 40), totalLines: total };
    const scrollH = Math.max(1, readerMain.scrollHeight);
    const clientH = Math.max(1, readerMain.clientHeight);
    const maxScr = Math.max(0, scrollH - clientH);
    const fracVis = Math.min(1, clientH / scrollH);
    const visLines = Math.max(1, Math.round(total * fracVis));
    const frac0 = maxScr > 0 ? Math.max(0, Math.min(1, readerMain.scrollTop / maxScr)) : 0;
    const topLine = Math.max(1, Math.round(1 + frac0 * Math.max(0, total - visLines)));
    const bottomLine = Math.min(total, Math.max(topLine + 4, topLine + visLines - 1));
    return { topLine, bottomLine, totalLines: total };
  }

  function syncReaderLineWindow() {
    if (!readerOpen || !readerActiveFile) return;
    const win = computeReaderVisibleLines();
    if (readerRailMode === "ribbon" && readerRibbonHandle) {
      readerRibbonHandle.setLineWindow(win);
      return;
    }
    if (readerRailMode === "fit" && readerFitWrap) {
      const vp = ensureReaderFitVp();
      if (!vp) return;
      const mh = readerFitWrap.clientHeight || 360;
      const cTop = readerFitGeom ? readerFitGeom.contentTop : 18;
      const cBot = readerFitGeom ? readerFitGeom.contentBottom : mh - 15;
      const cH = Math.max(20, cBot - cTop);
      const fTop = Math.max(0, Math.min(1, (win.topLine - 1) / Math.max(1, win.totalLines)));
      const fBot = Math.max(fTop, Math.min(1, win.bottomLine / Math.max(1, win.totalLines)));
      const vpH = Math.max(14, Math.min(cH, (fBot - fTop) * cH));
      const vpTop = Math.max(cTop, Math.min(Math.max(cTop, cBot - vpH), cTop + fTop * cH));
      vp.style.height = `${Math.round(vpH)}px`;
      vp.style.top = `${Math.round(vpTop)}px`;
    }
  }

  function highlightLeanCodeSegment(seg) {
    let out = escHtml(seg);
    out = out.replace(
      /\b(module|public|meta|import|all|private|protected|noncomputable|unsafe|partial|scoped|local|theorem|lemma|def|abbrev|opaque|structure|inductive|class|instance|axiom|macro|syntax|elab|simproc|namespace|section|end|open|variable|universe|where|by|have|calc|exact|apply|simp|intro|rfl|fun|let|match|with|if|then|else|do|return|sorry|admit)\b/g,
      '<span class="tok-keyword">$1</span>'
    );
    out = out.replace(
      /(<span class="tok-keyword">(?:theorem|lemma|def|abbrev|opaque|structure|inductive|class|instance|axiom)<\/span>\s+)([A-Za-z_](?:[A-Za-z0-9_.]|&#39;)*)/g,
      '$1<span class="tok-title">$2</span>'
    );
    out = out.replace(/(?<!&#)\b(\d+(?:\.\d+)?)\b/g, '<span class="tok-number">$1</span>');
    return out;
  }

  // Character-level stateful Lean 4 highlighter: tracks nested /- ... -/ block comments across
  // lines and isolates strings & -- comments cleanly so no sentinel token ever leaks (A3).
  function highlightLeanLine(line, hlState) {
    const s = String(line || "");
    const st = hlState || { blockDepth: 0 };
    let depth = st.blockDepth || 0;
    let i = 0;
    const n = s.length;
    const parts = [];
    let codeBuf = "";

    const flushCode = () => {
      if (codeBuf) {
        parts.push(highlightLeanCodeSegment(codeBuf));
        codeBuf = "";
      }
    };

    while (i < n) {
      if (depth > 0) {
        const start = i;
        while (i < n && depth > 0) {
          if (s[i] === "/" && s[i + 1] === "-") {
            depth++;
            i += 2;
          } else if (s[i] === "-" && s[i + 1] === "/") {
            depth--;
            i += 2;
          } else {
            i++;
          }
        }
        parts.push(`<span class="tok-comment">${escHtml(s.slice(start, i))}</span>`);
        continue;
      }

      if (s[i] === "-" && s[i + 1] === "-") {
        flushCode();
        parts.push(`<span class="tok-comment">${escHtml(s.slice(i))}</span>`);
        i = n;
        break;
      }

      if (s[i] === "/" && s[i + 1] === "-") {
        flushCode();
        const start = i;
        depth = 1;
        i += 2;
        while (i < n && depth > 0) {
          if (s[i] === "/" && s[i + 1] === "-") {
            depth++;
            i += 2;
          } else if (s[i] === "-" && s[i + 1] === "/") {
            depth--;
            i += 2;
          } else {
            i++;
          }
        }
        parts.push(`<span class="tok-comment">${escHtml(s.slice(start, i))}</span>`);
        continue;
      }

      // Skip Lean 4 character literals ('a', '\n', '"', '\x22', '\u0022') so '"' does not enter string mode
      if (s[i] === "'" && (i === 0 || !/[\p{L}\p{N}_']/u.test(s[i - 1]))) {
        const mChr = /^'(?:\\(?:x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4}|.)|[^'\\\n])'/.exec(s.slice(i));
        if (mChr) {
          flushCode();
          parts.push(`<span class="tok-string">${escHtml(mChr[0])}</span>`);
          i += mChr[0].length;
          continue;
        }
      }

      if (s[i] === '"') {
        flushCode();
        const start = i;
        i++;
        let esc = false;
        while (i < n) {
          if (esc) {
            esc = false;
          } else if (s[i] === "\\") {
            esc = true;
          } else if (s[i] === '"') {
            i++;
            break;
          }
          i++;
        }
        parts.push(`<span class="tok-string">${escHtml(s.slice(start, i))}</span>`);
        continue;
      }

      codeBuf += s[i];
      i++;
    }

    flushCode();
    st.blockDepth = depth;
    return parts.join("");
  }

  function mountLeanCodeDom(rawText, noticeText) {
    readerMain.innerHTML = "";
    if (noticeText) {
      const notice = document.createElement("div");
      notice.className = "src-notice-bar";
      notice.textContent = noticeText;
      readerMain.appendChild(notice);
    }
    const lines = rawText.split("\n");
    readerActiveLineCount = Math.max(1, lines.length);
    const maxHighlight = VZ ? VZ.SYNTAX_HIGHLIGHT_MAX_BYTES : 262144;
    if (rawText.length > maxHighlight) {
      const pre = document.createElement("pre");
      pre.className = "lean-plain-pre";
      const chunks = VZ ? VZ.splitTextChunks(rawText) : [rawText];
      for (const ch of chunks) pre.appendChild(document.createTextNode(ch));
      readerMain.appendChild(pre);
      return;
    }
    const wrap = document.createElement("div");
    wrap.className = "code-reader";
    const rows = [];
    const hlState = { blockDepth: 0 };
    for (let i = 0; i < lines.length; i++) {
      rows.push(
        `<div class="code-ln-row" id="RL${i + 1}" data-ln="${i + 1}"><span class="code-ln-num">${i + 1}</span><span class="code-ln-src">${highlightLeanLine(lines[i], hlState) || " "}</span></div>`
      );
    }
    wrap.innerHTML = rows.join("");
    readerMain.appendChild(wrap);
  }

  function scrollReaderToLine(ln) {
    const clamped = Math.max(1, Math.min(readerActiveLineCount, Math.round(ln)));
    const target = readerMain.querySelector(`#RL${clamped}`);
    if (target) {
      target.scrollIntoView({ behavior: "instant", block: "start" });
      return;
    }
    // Plain <pre> fallback (>256 KiB files): proportional scroll by rendered line count
    const maxScroll = Math.max(0, readerMain.scrollHeight - readerMain.clientHeight);
    const frac = (clamped - 1) / Math.max(1, readerActiveLineCount - 1);
    readerMain.scrollTop = Math.round(frac * maxScroll);
  }

  function renderReaderChrome(f, rawText) {
    if (!f || !VZ || !vizRegistry) return;
    const pal = getPalette();
    const dpr = Math.min(3, global.devicePixelRatio || 1);
    const area = DATA.areas[f.a];
    const cont = area ? DATA.continents[area.cont] : null;
    const accent = cont ? (pal.isDark ? cont.dark : cont.color) : pal.accent;
    const dl = vizRegistry.getDisplayList(
      {
        id: `mathlib4:${f.i}:${f.p}`,
        name: f.n,
        path: f.p,
        kind: "code",
        cat: "code",
        ft: "lean4",
        loc: f.loc,
        isDag: true,
      },
      rawText
    );
    const lod = VZ.createLodPolicy("retina", dpr);

    if (readerRibbonHandle) {
      readerRibbonHandle.dispose();
      readerRibbonHandle = null;
    }
    if (readerBody) readerBody.classList.toggle("is-ribbon", readerRailMode === "ribbon");
    if (readerRailFitBtn) readerRailFitBtn.classList.toggle("is-active", readerRailMode === "fit");
    if (readerRailRibbonBtn) readerRailRibbonBtn.classList.toggle("is-active", readerRailMode === "ribbon");
    if (readerRailModeBtn) readerRailModeBtn.textContent = readerRailMode === "ribbon" ? "L3" : "L2";
    if (readerZoomBar) readerZoomBar.style.display = readerRailMode === "ribbon" ? "flex" : "none";

    if (readerRailMode === "ribbon" && readerRibbonHost) {
      if (readerFitWrap) readerFitWrap.style.display = "none";
      readerRibbonHost.style.display = "block";
      const z = readerZoomSlider ? Number(readerZoomSlider.value) / 100 : 0.42;
      readerRibbonHandle = VZ.mountTileRibbon(readerRibbonHost, {
        registry: vizRegistry,
        theme: pal,
        lodPolicy: lod,
        accentColor: accent,
        initialZoom: z,
        onJumpLine: (ln) => scrollReaderToLine(ln),
      });
      if (readerRibbonHandle) {
        readerRibbonHandle.setDoc(dl, { theme: pal, lodPolicy: lod, accentColor: accent });
        syncReaderLineWindow();
      }
    } else if (readerFitCanvas) {
      if (readerRibbonHost) readerRibbonHost.style.display = "none";
      if (readerFitWrap) readerFitWrap.style.display = "block";
      readerFitGeom = VZ.renderFitStrip(readerFitCanvas, dl, pal, lod, {
        width: 166,
        height: Math.max(360, readerMain.clientHeight - 24),
        dpr,
        isMinimap: true,
        registry: vizRegistry,
        accentColor: accent,
        ftTag: "LEAN4",
        symCount: f.decls,
        couplingDeg: f.inD + f.outD,
        isDag: true,
        footerLeft: `↓${f.inD} ↑${f.outD}`,
        footerRight: `L${f.depth}`,
      });
      syncReaderLineWindow();
    }
  }

  async function openLeanReader(fileIdx) {
    const f = unpackFile(DATA.files[fileIdx]);
    if (!f || !readerBg) return;
    const seq = ++readerOpenSeq;
    hideTooltipNow();
    readerActiveFile = f;
    readerOpen = true;
    readerBg.classList.add("is-open");

    const area = DATA.areas[f.a];
    const pkg = DATA.packages[f.pkg];
    readerTitle.textContent = f.mod;
    readerPath.textContent = `${f.p}  ·  ${area ? "Mathlib." + area.label : ""}  ·  ${pkg ? pkg.id : ""}  ·  Stratum L${f.depth}`;
    readerStats.innerHTML = [
      `<span class="reader-kpi"><strong>${f.loc.toLocaleString()}</strong><span>LOC</span></span>`,
      `<span class="reader-kpi"><strong>${f.decls.toLocaleString()}</strong><span>Decls</span></span>`,
      `<span class="reader-kpi"><strong>↓${f.inD} ↑${f.outD}</strong><span>Imports</span></span>`,
      `<span class="reader-kpi"><strong>${f.ws.toLocaleString()}</strong><span>Watershed</span></span>`,
      `<span class="reader-kpi"><strong>${f.prs}</strong><span>PRs</span></span>`,
    ].join("");
    readerMain.innerHTML = `<div style="padding:24px;color:var(--text-muted);font-size:13px">Loading Lean 4 source…</div>`;

    const rawText = await loadLeanFileText(f);
    if (seq !== readerOpenSeq || !readerOpen) return;
    readerActiveRawText = rawText;

    const archNotice = f.hasFull && contentArchiveError ? contentArchiveError : null;
    mountLeanCodeDom(rawText, archNotice);
    readerMain.scrollTop = 0;
    requestAnimationFrame(() => {
      if (seq !== readerOpenSeq || !readerOpen) return;
      renderReaderChrome(f, rawText);
    });

    // Right sidebar: declaration outline + quick flagship peers in same area
    const pal = getPalette();
    const sideParts = [];
    if (f.syms && f.syms.length > 0) {
      const items = f.syms
        .map(([ki, ln, name]) => {
          const em = DATA.entityMeta[ki] || DATA.entityMeta[0];
          const col = pal.isDark ? em.dark : em.color;
          return `<button type="button" class="reader-outline-btn is-mono" data-jump-ln="${ln}"><span style="color:${escHtml(col)};font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(name)}</span><span style="color:var(--text-muted);flex-shrink:0">L${ln}</span></button>`;
        })
        .join("");
      sideParts.push(`<div class="reader-sec-block"><h4 class="reader-sec-hdr">Landmark Declarations (${f.syms.length})</h4><div class="reader-outline-list">${items}</div></div>`);
    }
    const entRows = DATA.entityMeta
      .map((em, idx) => {
        const cnt = f.ents[idx] || 0;
        if (!cnt) return "";
        const col = pal.isDark ? em.dark : em.color;
        return `<div style="display:flex;justify-content:space-between;font-size:11.5px;padding:2px 0"><span style="color:${escHtml(col)};font-weight:600">${escHtml(em.label)}</span><span style="font-family:var(--font-mono)">${cnt.toLocaleString()}</span></div>`;
      })
      .filter(Boolean)
      .join("");
    if (entRows) {
      sideParts.push(`<div class="reader-sec-block"><h4 class="reader-sec-hdr">Entity Breakdown</h4>${entRows}</div>`);
    }
    // Same-area flagship embedded modules for instant horizontal exploration
    const peers = DATA.files
      .filter((row) => row[2] === f.a && row[0] !== f.i && row[15])
      .sort((a, b) => b[10] - a[10])
      .slice(0, 12);
    if (peers.length > 0) {
      const btns = peers
        .map((row) => {
          const pf = unpackFile(row);
          return `<button type="button" class="reader-dep-btn" data-open-file="${pf.i}"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(pf.n)}</span><span style="color:var(--text-muted);font-family:var(--font-mono);font-size:10px;flex-shrink:0">L${pf.depth} · ${fmtK(pf.loc)}L</span></button>`;
        })
        .join("");
      sideParts.push(`<div class="reader-sec-block"><h4 class="reader-sec-hdr">Flagship Peers in ${escHtml(area ? area.label : "Area")}</h4><div class="reader-dep-list">${btns}</div></div>`);
    }
    readerSide.innerHTML = sideParts.join("");
    readerSide.querySelectorAll("[data-jump-ln]").forEach((b) => {
      b.addEventListener("click", () => scrollReaderToLine(Number(b.dataset.jumpLn)));
    });
    readerSide.querySelectorAll("[data-open-file]").forEach((b) => {
      b.addEventListener("click", () => openLeanReader(Number(b.dataset.openFile)));
    });
  }

  function closeLeanReader() {
    readerOpen = false;
    readerOpenSeq++;
    if (readerBg) readerBg.classList.remove("is-open");
    if (readerRibbonHandle) {
      readerRibbonHandle.dispose();
      readerRibbonHandle = null;
    }
    if (readerFitCanvas) {
      readerFitCanvas.width = 0;
      readerFitCanvas.height = 0;
    }
  }

  if (readerCloseBtn) readerCloseBtn.addEventListener("click", closeLeanReader);
  if (readerBg) {
    readerBg.addEventListener("click", (ev) => {
      if (ev.target === readerBg) closeLeanReader();
    });
  }
  function setReaderRailMode(mode) {
    readerRailMode = mode === "fit" ? "fit" : "ribbon";
    if (readerActiveFile) renderReaderChrome(readerActiveFile, readerActiveRawText);
  }
  if (readerRailModeBtn) {
    readerRailModeBtn.addEventListener("click", () => {
      setReaderRailMode(readerRailMode === "ribbon" ? "fit" : "ribbon");
    });
  }
  if (readerRailFitBtn) {
    readerRailFitBtn.addEventListener("click", () => setReaderRailMode("fit"));
  }
  if (readerRailRibbonBtn) {
    readerRailRibbonBtn.addEventListener("click", () => setReaderRailMode("ribbon"));
  }
  if (readerZoomSlider) {
    readerZoomSlider.addEventListener("input", () => {
      const pct = Number(readerZoomSlider.value);
      if (readerZoomVal) readerZoomVal.textContent = `${pct}%`;
      if (readerRibbonHandle) readerRibbonHandle.setZoom(pct / 100);
    });
  }

  // Interactive L2 FitStrip drag-scrubbing + L4 Reader scroll -> L2/L3 LineWindow sync
  if (readerFitWrap) {
    let fitDragging = false;
    const scrubFit = (clientY) => {
      const r = readerFitWrap.getBoundingClientRect();
      const cTop = readerFitGeom ? readerFitGeom.contentTop : 18;
      const cBot = readerFitGeom ? readerFitGeom.contentBottom : r.height - 15;
      const cH = Math.max(20, cBot - cTop);
      const frac = Math.max(0, Math.min(1, (clientY - r.top - cTop) / cH));
      const total = Math.max(1, readerActiveLineCount);
      scrollReaderToLine(Math.round(1 + frac * (total - 1)));
      syncReaderLineWindow();
    };
    readerFitWrap.addEventListener("pointerdown", (ev) => {
      fitDragging = true;
      if (readerFitWrap.setPointerCapture) readerFitWrap.setPointerCapture(ev.pointerId);
      scrubFit(ev.clientY);
    });
    readerFitWrap.addEventListener("pointermove", (ev) => {
      if (fitDragging) scrubFit(ev.clientY);
    });
    readerFitWrap.addEventListener("pointerup", () => { fitDragging = false; });
    readerFitWrap.addEventListener("pointercancel", () => { fitDragging = false; });
  }

  if (readerMain) {
    let scrollSyncRaf = null;
    readerMain.addEventListener("scroll", () => {
      if (scrollSyncRaf != null || !readerActiveFile) return;
      scrollSyncRaf = requestAnimationFrame(() => {
        scrollSyncRaf = null;
        syncReaderLineWindow();
      });
    }, { passive: true });
  }

  // =========================================================================
  // PLATE CANVAS CONTROLLER (1x->4x VECTOR ZOOM/PAN, POINTER-EXCLUDED HOVER, CLEAN TEARDOWN)
  // =========================================================================
  const controllers = [];
  const toolbarSyncers = [];
  const CM = global.CanvasMotion;
  function syncAllToolbars() {
    for (const fn of toolbarSyncers) fn();
  }
  function redrawAll(transition) {
    const mode = transition || "none";
    for (const c of controllers) c.draw(mode);
    if (modalCtrl) modalCtrl.draw(mode);
  }

  function bindCanvas(plate, canvas, stage) {
    const compositor = CM ? CM.createStageCompositor(canvas) : null;
    const fallbackCtx = canvas.getContext("2d");
    let zoom = 1;
    let panX = 0;
    let panY = 0;
    let dragging = false;
    let scrubbing = false;
    let dragMoved = false;
    let dsx = 0;
    let dsy = 0;
    let spx = 0;
    let spy = 0;
    let lastApi = null;
    let rafId = null;
    let leaveTimer = null;
    let destroyed = false;
    let pendingTransition = "none";

    function clampPan(w, h) {
      if (zoom <= 1.001) {
        zoom = 1;
        panX = 0;
        panY = 0;
        return;
      }
      const maxX = 0;
      const minX = w - w * zoom;
      const maxY = 0;
      const minY = h - h * zoom;
      panX = Math.max(minX, Math.min(maxX, panX));
      panY = Math.max(minY, Math.min(maxY, panY));
    }

    function drawNow(transition) {
      const mode = transition || "none";
      const rect = stage.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect.width));
      const h = Math.max(280, Math.round(rect.height || plate.height));
      const dpr = Math.min(3, global.devicePixelRatio || 1);
      const cw = Math.round(w * dpr);
      const ch = Math.round(h * dpr);
      const resized = canvas.width !== cw || canvas.height !== ch;
      if (resized) {
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
      clampPan(w, h);
      const pal = getPalette();
      const paint = (targetCtx) => {
        targetCtx.save();
        targetCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        targetCtx.fillStyle = pal.surface;
        targetCtx.fillRect(0, 0, w, h);
        targetCtx.translate(panX, panY);
        targetCtx.scale(zoom, zoom);
        const api = plate.render(targetCtx, w, h, state, pal) || null;
        targetCtx.restore();
        return api;
      };

      if (compositor) {
        lastApi = compositor.render({
          tw: cw,
          th: ch,
          resized,
          transition: playRaf != null ? "none" : mode,
          paint,
        });
      } else {
        if (resized) {
          canvas.width = cw;
          canvas.height = ch;
        }
        lastApi = paint(fallbackCtx);
      }
    }

    function scheduleDraw(transition) {
      const mode = transition || "none";
      // Upgrade pending transition priority: layout > hover > none
      if (mode === "layout" || (mode === "hover" && pendingTransition === "none")) {
        pendingTransition = mode;
      }
      if (rafId != null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        const t = pendingTransition;
        pendingTransition = "none";
        drawNow(t);
      });
    }

    function toModel(ev) {
      const r = canvas.getBoundingClientRect();
      const sx = ev.clientX - r.left;
      const sy = ev.clientY - r.top;
      return {
        mx: (sx - panX) / zoom,
        my: (sy - panY) / zoom,
        stageRect: r,
      };
    }

    function onMouseMove(ev) {
      if (leaveTimer != null) {
        clearTimeout(leaveTimer);
        leaveTimer = null;
      }
      if (scrubbing && lastApi && typeof lastApi.onDrag === "function") {
        const dx = ev.clientX - dsx;
        const dy = ev.clientY - dsy;
        if (!dragMoved && Math.abs(dx) + Math.abs(dy) <= 3) return;
        dragMoved = true;
        stopPlay();
        const { mx, my } = toModel(ev);
        if (lastApi.onDrag(mx, my)) {
          updateTimeReadout();
          redrawAll();
        }
        return;
      }
      if (dragging) {
        const dx = ev.clientX - dsx;
        const dy = ev.clientY - dsy;
        if (Math.abs(dx) + Math.abs(dy) > 3) dragMoved = true;
        hideTooltipNow();
        panX = spx + dx;
        panY = spy + dy;
        scheduleDraw();
        return;
      }
      if (!lastApi || typeof lastApi.hitTest !== "function") return;
      if (hoverPanelHovered) return;
      const { mx, my, stageRect } = toModel(ev);
      const hit = lastApi.hitTest(mx, my);
      const ptr = { x: ev.clientX, y: ev.clientY };
      const nextKey = hit ? `${plate.id}|${hit.id != null ? hit.id : (hit.tip && hit.tip.title) || ""}` : null;

      const applyHit = (h, p) => {
        const prevHov = state.hoverId;
        const prevSer = state.hoverSeries;
        const prevBkt = state.hoverBucket;
        if (h) {
          canvas.style.cursor = "pointer";
          state.hoverId = h.id != null ? h.id : null;
          if (plate.id === "living_river") {
            state.hoverSeries = h.seriesIdx != null ? h.seriesIdx : null;
            state.hoverBucket = h.bucketIdx != null ? h.bucketIdx : -1;
          }
          const scaledTip = { ...h };
          if (h.anchor) {
            scaledTip.anchor = {
              x: h.anchor.x * zoom + panX,
              y: h.anchor.y * zoom + panY,
              w: (h.anchor.w || 4) * zoom,
              h: (h.anchor.h || 4) * zoom,
            };
          }
          if (h.enclosing) {
            scaledTip.enclosing = {
              x: h.enclosing.x * zoom + panX,
              y: h.enclosing.y * zoom + panY,
              w: (h.enclosing.w || 4) * zoom,
              h: (h.enclosing.h || 4) * zoom,
            };
          }
          showTooltip(scaledTip, stageRect, p.x, p.y, plate.id);
        } else {
          canvas.style.cursor = zoom > 1 ? "grab" : "default";
          state.hoverId = null;
          if (plate.id === "living_river") {
            state.hoverSeries = null;
            state.hoverBucket = -1;
          }
          scheduleHideTooltip();
        }
        if (prevHov !== state.hoverId || prevSer !== state.hoverSeries || prevBkt !== state.hoverBucket) {
          scheduleDraw("hover");
        }
      };

      // Staying over the active item: refresh safe-corridor origin and hold 100% still!
      if (nextKey && nextKey === activeHitKey && hoverPanel && hoverPanel.classList.contains("is-vis")) {
        showTooltip(hit, stageRect, ptr.x, ptr.y, plate.id);
        return;
      }

      // Moving inside the Safe-Triangle Corridor toward #hover-panel: freeze focus across
      // intervening items/gaps so the user can always reach and click the VizDoc preview!
      if (shouldFreezeHoverCorridor(ptr, () => applyHit(hit, ptr))) {
        return;
      }

      applyHit(hit, ptr);
    }

    function onMouseLeave() {
      if (hoverPanelHovered) return;
      scheduleHideTooltip();
      if (leaveTimer != null) clearTimeout(leaveTimer);
      leaveTimer = setTimeout(() => {
        leaveTimer = null;
        if (!destroyed && !hoverPanelHovered && (!hoverPanel || !hoverPanel.classList.contains("is-vis"))) {
          if (state.hoverId != null || state.hoverSeries != null) {
            state.hoverId = null;
            state.hoverSeries = null;
            state.hoverBucket = -1;
            scheduleDraw("hover");
          }
        }
      }, 280);
    }

    function onMouseDown(ev) {
      if (ev.button !== 0) return;
      dragMoved = false;
      dsx = ev.clientX;
      dsy = ev.clientY;
      spx = panX;
      spy = panY;
      // Support direct drag-scrubbing along M1 / M5 historical river scrubRect when unzoomed (A8)
      if (zoom <= 1.01 && lastApi && lastApi.scrubRect && typeof lastApi.onDrag === "function") {
        const { mx, my } = toModel(ev);
        const sr = lastApi.scrubRect;
        if (mx >= sr.x - 6 && mx <= sr.x + sr.w + 6 && my >= sr.y - 10 && my <= sr.y + sr.h + 10) {
          scrubbing = true;
          return;
        }
      }
      dragging = zoom > 1.01;
    }

    function onWindowMouseUp() {
      dragging = false;
      scrubbing = false;
    }

    function onClick(ev) {
      if (dragMoved) return;
      if (!lastApi || typeof lastApi.hitTest !== "function") return;
      const { mx, my } = toModel(ev);
      const hit = lastApi.hitTest(mx, my);
      if (!hit) return;

      // Plate-specific click handler (drilling, soloing, scrubbing, M3/M6 on-canvas pills)
      let handled = false;
      if (typeof lastApi.onClick === "function") {
        handled = !!lastApi.onClick(hit);
      }
      if (handled) {
        updateTimeReadout();
        syncAllToolbars();
        redrawAll("layout");
        return;
      }
      // Deliberate click on a file mark or hub opens the Lean 4 VizDoc Source Reader!
      if (hit.fileIdx != null && DATA.files[hit.fileIdx]) {
        openLeanReader(hit.fileIdx);
      }
    }

    function onWheel(ev) {
      if (ev.ctrlKey || ev.metaKey) {
        ev.preventDefault();
        hideTooltipNow();
        const r = canvas.getBoundingClientRect();
        const sx = ev.clientX - r.left;
        const sy = ev.clientY - r.top;
        const factor = ev.deltaY < 0 ? 1.16 : 0.86;
        const nextZ = Math.max(1, Math.min(4, zoom * factor));
        panX = sx - ((sx - panX) / zoom) * nextZ;
        panY = sy - ((sy - panY) / zoom) * nextZ;
        zoom = nextZ;
        scheduleDraw();
      }
    }

    canvas.addEventListener("mousemove", onMouseMove);
    canvas.addEventListener("mouseleave", onMouseLeave);
    canvas.addEventListener("mousedown", onMouseDown);
    canvas.addEventListener("click", onClick);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("mouseup", onWindowMouseUp);

    return {
      plate,
      draw: drawNow,
      setZoom(nextZ) {
        hideTooltipNow();
        const r = stage.getBoundingClientRect();
        const cx = r.width * 0.5;
        const cy = r.height * 0.5;
        const clamped = Math.max(1, Math.min(4, nextZ));
        panX = cx - ((cx - panX) / zoom) * clamped;
        panY = cy - ((cy - panY) / zoom) * clamped;
        zoom = clamped;
        drawNow();
      },
      resetZoom() {
        hideTooltipNow();
        zoom = 1;
        panX = 0;
        panY = 0;
        drawNow();
      },
      getZoom: () => zoom,
      destroy() {
        destroyed = true;
        if (leaveTimer != null) {
          clearTimeout(leaveTimer);
          leaveTimer = null;
        }
        if (rafId != null) cancelAnimationFrame(rafId);
        rafId = null;
        if (compositor) compositor.destroy();
        canvas.removeEventListener("mousemove", onMouseMove);
        canvas.removeEventListener("mouseleave", onMouseLeave);
        canvas.removeEventListener("mousedown", onMouseDown);
        canvas.removeEventListener("click", onClick);
        canvas.removeEventListener("wheel", onWheel);
        window.removeEventListener("mouseup", onWindowMouseUp);
        canvas.width = 0;
        canvas.height = 0;
      },
    };
  }

  // Full-screen plate modal
  const modalBg = document.getElementById("modal-bg");
  const modalTitle = document.getElementById("modal-title");
  const modalStage = document.getElementById("modal-stage");
  const modalCloseBtn = document.getElementById("modal-close-btn");
  let modalCtrl = null;

  function openModal(plate) {
    if (!modalBg || !modalStage) return;
    closeModal();
    modalTitle.textContent = `${plate.num} · ${plate.title}`;
    modalStage.innerHTML = "";
    const cv = document.createElement("canvas");
    modalStage.appendChild(cv);
    modalBg.classList.add("is-open");
    modalCtrl = bindCanvas({ ...plate, height: Math.max(580, window.innerHeight - 140) }, cv, modalStage);
    requestAnimationFrame(() => modalCtrl && modalCtrl.draw());
  }

  function closeModal() {
    if (modalCtrl) {
      modalCtrl.destroy();
      modalCtrl = null;
    }
    if (modalStage) modalStage.innerHTML = "";
    if (modalBg) modalBg.classList.remove("is-open");
  }

  if (modalCloseBtn) modalCloseBtn.addEventListener("click", closeModal);
  if (modalBg) {
    modalBg.addEventListener("click", (ev) => {
      if (ev.target === modalBg) closeModal();
    });
  }
  window.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      if (readerOpen) closeLeanReader();
      else if (modalCtrl) closeModal();
      else hideTooltipNow();
    }
  });

  // Build per-plate compact toolbar using shared atlas.css .plate-toolbar / .seg / .btn / .zoom-ctl
  function buildPlateToolbar(plate, ctrl) {
    const bar = document.createElement("div");
    bar.className = "plate-toolbar";

    const left = document.createElement("div");
    left.className = "plate-toolbar-left";
    const right = document.createElement("div");
    right.className = "plate-toolbar-right";

    const mkSeg = (options, getVal, setVal) => {
      const grp = document.createElement("div");
      grp.className = "seg";
      const btns = options.map(([val, label]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "seg-btn";
        b.textContent = label;
        b.addEventListener("click", () => {
          setVal(val);
          syncAllToolbars();
          redrawAll("layout");
        });
        grp.appendChild(b);
        return [val, b];
      });
      toolbarSyncers.push(() => {
        const cur = getVal();
        for (const [val, b] of btns) b.classList.toggle("is-active", cur === val);
      });
      left.appendChild(grp);
    };

    const mkToggle = (label, getVal, toggleVal) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn";
      b.textContent = label;
      b.addEventListener("click", () => {
        toggleVal();
        syncAllToolbars();
        redrawAll("layout");
      });
      toolbarSyncers.push(() => b.classList.toggle("is-on", !!getVal()));
      left.appendChild(b);
    };

    if (plate.id === "living_river") {
      mkSeg(
        [
          ["entities", "Entities"],
          ["continents", "Continents"],
          ["areas", "Top Areas"],
          ["pr_kinds", "PR Kinds"],
        ],
        () => state.riverAxis,
        (v) => {
          state.riverAxis = v;
          state.soloSeriesId = null;
        }
      );
      mkSeg(
        [
          ["silhouette", "ThemeRiver"],
          ["wiggle", "Streamgraph"],
          ["stacked", "Stacked"],
          ["normalized", "100% Share"],
        ],
        () => state.riverLayout,
        (v) => {
          state.riverLayout = v;
        }
      );
      mkToggle("PR Bars", () => state.showPrBars, () => { state.showPrBars = !state.showPrBars; });
      mkToggle("Milestones", () => state.showMilestones, () => { state.showMilestones = !state.showMilestones; });
      mkToggle("Shockwaves", () => state.showShockwaves, () => { state.showShockwaves = !state.showShockwaves; });
    } else if (plate.id === "multi_granularity") {
      const resetDrill = document.createElement("button");
      resetDrill.type = "button";
      resetDrill.className = "btn";
      resetDrill.textContent = `L0 All ${nAreas} Areas`;
      resetDrill.addEventListener("click", () => {
        state.zoomArea = null;
        state.zoomPkg = null;
        syncAllToolbars();
        redrawAll("layout");
      });
      left.appendChild(resetDrill);
    } else if (plate.id === "axiomatic_backbone") {
      mkSeg(
        [
          [false, "8 Entities"],
          [true, "6 Continents"],
        ],
        () => state.m3OptA,
        (v) => {
          state.m3OptA = v;
          state.m3SoloId = null;
        }
      );
      mkSeg(
        [
          ["silhouette", "Volume"],
          ["normalized", "100% Share"],
        ],
        () => state.m3RiverMode,
        (v) => {
          state.m3RiverMode = v;
        }
      );
    } else if (plate.id === "phylo_mandala") {
      mkSeg(
        [
          [true, `Top ${nPkgsShown} Packages`],
          [false, `All ${nAreas} Areas`],
        ],
        () => state.m6OptA,
        (v) => {
          state.m6OptA = v;
        }
      );
    } else {
      const hint = document.createElement("span");
      hint.className = "plate-hint";
      hint.textContent = "Hover for anchored VizDoc .lean preview · Click any hub/module to open Reader";
      left.appendChild(hint);
    }

    // Universal 1x->4x zoom + expand controls (shared atlas.css .zoom-ctl)
    const zCtl = document.createElement("div");
    zCtl.className = "zoom-ctl";

    const zOut = document.createElement("button");
    zOut.type = "button";
    zOut.className = "zoom-btn";
    zOut.textContent = "−";
    zOut.title = "Zoom out";
    zOut.addEventListener("click", () => ctrl.setZoom(ctrl.getZoom() / 1.35));

    const zRst = document.createElement("button");
    zRst.type = "button";
    zRst.className = "zoom-btn";
    zRst.textContent = "1×";
    zRst.title = "Reset zoom";
    zRst.addEventListener("click", () => ctrl.resetZoom());

    const zIn = document.createElement("button");
    zIn.type = "button";
    zIn.className = "zoom-btn";
    zIn.textContent = "+";
    zIn.title = "Zoom in";
    zIn.addEventListener("click", () => ctrl.setZoom(ctrl.getZoom() * 1.35));

    zCtl.appendChild(zOut);
    zCtl.appendChild(zRst);
    zCtl.appendChild(zIn);

    const expBtn = document.createElement("button");
    expBtn.type = "button";
    expBtn.className = "btn";
    expBtn.textContent = "⤢ Expand";
    expBtn.addEventListener("click", () => openModal(plate));

    right.appendChild(zCtl);
    right.appendChild(expBtn);
    bar.appendChild(left);
    bar.appendChild(right);
    return bar;
  }

  // Populate Plate Jump Strip & Mount all 6 plates into #plate-grid using shared atlas.css .plate structure
  const jumpStrip = document.getElementById("jump-strip");
  const grid = document.getElementById("plate-grid");
  for (const plate of PLATES) {
    if (jumpStrip) {
      const a = document.createElement("a");
      a.className = "jump-link";
      a.href = `#plate-${plate.id}`;
      a.textContent = `${plate.num} · ${plate.title.split(" (")[0]}`;
      jumpStrip.appendChild(a);
    }

    const card = document.createElement("article");
    card.className = "plate";
    card.id = `plate-${plate.id}`;

    const hdr = document.createElement("header");
    hdr.className = "plate-head";

    const titles = document.createElement("div");
    titles.style.minWidth = "0";
    const kicker = document.createElement("div");
    kicker.className = "plate-kicker";
    kicker.textContent = plate.kicker || `PLATE ${plate.num}`;
    const h2 = document.createElement("h2");
    h2.className = "plate-title";
    h2.textContent = plate.title;
    const sub = document.createElement("p");
    sub.className = "plate-sub";
    sub.textContent = plate.subtitle;
    titles.appendChild(kicker);
    titles.appendChild(h2);
    titles.appendChild(sub);

    const badges = document.createElement("div");
    badges.className = "plate-badges";
    badges.innerHTML = `<span class="badge is-lean">Lean 4</span><span class="badge">${escHtml(plate.badge || plate.num)}</span>`;

    const stage = document.createElement("div");
    stage.className = "plate-stage";
    stage.style.height = `${plate.height}px`;
    const canvas = document.createElement("canvas");
    stage.appendChild(canvas);

    const ctrl = bindCanvas(plate, canvas, stage);
    controllers.push(ctrl);

    hdr.appendChild(titles);
    hdr.appendChild(badges);
    card.appendChild(hdr);
    card.appendChild(buildPlateToolbar(plate, ctrl));
    card.appendChild(stage);
    grid.appendChild(card);
  }

  // Initial mount & responsive resize
  renderContinentBar();
  updateTimeReadout();
  syncAllToolbars();
  redrawAll();

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    hideTooltipNow();
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(redrawAll, 90);
  });
  window.addEventListener("scroll", () => hideTooltipNow(), { passive: true });

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (VZ && VZ.metrics) {
        const p = getPalette();
        VZ.metrics.calibrate({ mono: p.fontMono, sans: p.fontSans, serif: p.fontSerif });
      }
      redrawAll();
    });
  }

  // Expose debug handle for automated verification & interactive scripting
  global.__MATHLIB4_ATLAS__ = {
    data: DATA,
    state,
    plates: PLATES.map((p) => p.id),
    vizRegistry,
    openLeanReader,
    closeLeanReader,
    redrawAll,
    setDark(dark) {
      applyTheme(dark);
    },
  };
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
      boot();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
