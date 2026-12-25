// One-Page Repository Orientation Dossier — Application Shell Runtime (Layer 3, Module D)
// Zero-dependency ES2020 UMD (`window.VizzDossierApp` / `module.exports`) mounting all 6 editorial
// bands atop @vizz/web-kit (VizDoc, VizCanvas, TooltipDock, CanvasMotion, AtlasShell, CodeRiver,
// PlateRegistry) and VizzDossierPlates.
((global) => {
  "use strict";

  const RE_SAFE_COLOR = /^(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|(?:rgba?|hsla?|oklch)\([^;{}'"`\\<>]{1,52}\))$/;
  const KW_SETS = {
    python: new Set(["def", "class", "return", "import", "from", "as", "if", "elif", "else", "for", "while", "in", "not", "and", "or", "try", "except", "finally", "with", "yield", "async", "await", "pass", "break", "continue", "raise", "lambda", "None", "True", "False"]),
    javascript: new Set(["function", "const", "let", "var", "return", "if", "else", "for", "while", "switch", "case", "break", "continue", "class", "extends", "new", "try", "catch", "finally", "throw", "async", "await", "import", "export", "from", "default", "typeof", "in", "of", "null", "true", "false", "this"]),
    typescript: new Set(["function", "const", "let", "var", "return", "if", "else", "for", "while", "class", "interface", "type", "enum", "export", "import", "from", "readonly", "extends", "implements", "as", "async", "await", "null", "true", "false", "unknown", "never", "void"]),
    rust: new Set(["fn", "pub", "struct", "enum", "impl", "trait", "let", "mut", "const", "use", "mod", "match", "if", "else", "for", "while", "loop", "return", "where", "async", "await", "crate", "self", "Self", "true", "false"]),
    shell: new Set(["if", "then", "else", "elif", "fi", "for", "do", "done", "while", "case", "esac", "function", "local", "export", "return", "exit", "set"]),
  };
  const POSTURE_META = {
    "essential-core": { label: "Essential Core", tone: "ok" }, "clean-piercing": { label: "Clean Piercing", tone: "accent" },
    "possible-accidental": { label: "Possible Accidental", tone: "warn" }, "boundary-friction": { label: "Boundary Friction", tone: "danger" },
    "transitional-overlap": { label: "Transitional Overlap", tone: "accent" }, "verification-gap": { label: "Verification Gap", tone: "warn" },
    "structural-note": { label: "Structural Note", tone: "muted" },
  };
  const MATURITY_TONE = { "alpha-verified": "ok", production: "ok", beta: "ok", stable: "ok", "contract-only": "warn", prototype: "warn", drifting: "danger", unwired: "danger", sandbox: "muted" };
  const SEAM_TONE = { "declared-seam": "accent", "clean-piercing": "ok", "fuzzy-piercing": "warn", "private-piercing": "danger", external: "neutral" };
  const EDGE_LAYERS = [
    { id: "static-import", label: "Static Imports", defaultOn: true }, { id: "cjs-facade", label: "CJS Facades", defaultOn: true },
    { id: "browser-global", label: "Browser Globals", defaultOn: true }, { id: "build-seam", label: "Build Seams", defaultOn: true },
    { id: "doc-link", label: "Doc Links", defaultOn: false },
  ];
  const WALL_AXES = [{ id: "family", label: "File Type" }, { id: "role", label: "Role" }, { id: "coupling", label: "Coupling" }, { id: "recency", label: "Recency" }];
  const RIVER_MODES = ["silhouette", "wiggle", "stacked", "normalized"];
  const FALLBACK_MATURITY = {
    light: { "alpha-verified": "#0277bd", production: "#157a4c", beta: "#00898f", "contract-only": "#c46d12", prototype: "#7c54c7", sandbox: "#5e7180", drifting: "#c93b2b", unwired: "#a83a6d", unknown: "#77808a" },
    dark: { "alpha-verified": "#5caef3", production: "#4cd48d", beta: "#2ecad0", "contract-only": "#f3a74d", prototype: "#b493f5", sandbox: "#95a8b8", drifting: "#f27468", unwired: "#ec7db0", unknown: "#9ea8b3" },
  };

  // ── Pure, Browserless-Testable Helpers ────────────────────────────────────

  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const fmtInline = (s) => esc(s).replace(/`([^`\n]+)`/g, "<code>$1</code>").replace(/`/g, "");
  const safeColor = (col, fb) => { const d = typeof fb === "string" && RE_SAFE_COLOR.test(fb.trim()) ? fb.trim() : "#64748b"; return typeof col === "string" && RE_SAFE_COLOR.test(col.trim()) ? col.trim() : d; };
  const safeHref = (url) => (typeof url === "string" && /^https?:\/\/[^\s"'<>]+$/i.test(url.trim()) ? url.trim() : null);
  const fmtNum = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n)).toLocaleString("en-US") : "0");
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const tipTone = (t) => (t === "ok" || t === "accent" || t === "warn" || t === "danger" ? t : "neutral");
  const postureMeta = (p) => POSTURE_META[p] || { label: p ? String(p).replace(/-/g, " ") : "Note", tone: "muted" };
  const shortMilestone = (title) => { const s = String(title || ""), m = /^Merge pull request #(\d+) from [^/]+\/(?:feat\/)?(.+)$/i.exec(s); return m ? `PR #${m[1]} · ${m[2]}` : (s.length > 42 ? `${s.slice(0, 39)}…` : s); };

  function buildSearchIndex(dossier) {
    const items = [];
    if (!dossier || typeof dossier !== "object") return items;
    const files = Array.isArray(dossier.files) ? dossier.files : [], pathToIdx = new Map();
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (!f || !f.path) continue;
      const idx = f.i != null ? f.i : i, path = String(f.path), name = String(f.name || path.split("/").pop() || path), kind = String(f.family || f.role || "file");
      pathToIdx.set(path, idx);
      items.push({ type: "file", name, kind, path, line: 1, fileIdx: idx, loc: Number(f.loc || 0), role: f.role || "", packageId: f.packageId || "", inCode: Number(f.inCode || 0), nameLo: name.toLowerCase(), pathLo: path.toLowerCase(), kindLo: kind.toLowerCase() });
      for (const sym of Array.isArray(f.symbols) ? f.symbols : []) {
        if (!sym || !sym.n) continue;
        const sName = String(sym.n), sKind = String(sym.k || "symbol");
        items.push({ type: "symbol", name: sName, kind: sKind, path, line: Math.max(1, Number(sym.l || 1)), exported: !!sym.e, fileIdx: idx, packageId: f.packageId || "", nameLo: sName.toLowerCase(), pathLo: path.toLowerCase(), kindLo: sKind.toLowerCase() });
      }
    }
    for (const d of Array.isArray(dossier.docsCatalog) ? dossier.docsCatalog : []) {
      if (!d || !d.path) continue;
      const path = String(d.path), fileIdx = pathToIdx.has(path) ? pathToIdx.get(path) : null;
      for (const h of Array.isArray(d.headings) ? d.headings : []) {
        if (!h || !h.text) continue;
        const hName = String(h.text), hKind = `h${h.level || 1}`;
        items.push({ type: "heading", name: hName, kind: hKind, level: Number(h.level || 1), path, line: Math.max(1, Number(h.line || 1)), fileIdx, nameLo: hName.toLowerCase(), pathLo: path.toLowerCase(), kindLo: hKind });
      }
    }
    return items;
  }

  function searchDossier(index, query, limit) {
    const cap = Math.max(1, Number(limit || 40));
    if (!Array.isArray(index) || !index.length) return [];
    const q = String(query == null ? "" : query).trim().toLowerCase();
    if (!q) return index.filter((it) => it.type === "file").sort((a, b) => (b.inCode || 0) - (a.inCode || 0) || (b.loc || 0) - (a.loc || 0) || a.path.localeCompare(b.path)).slice(0, cap);
    const tokens = q.split(/\s+/).filter(Boolean), typeBonus = { file: 22, symbol: 16, heading: 8 }, scored = [];
    for (let i = 0; i < index.length; i++) {
      const it = index[i], hay = `${it.nameLo} ${it.pathLo} ${it.kindLo}`;
      if (!tokens.every((tk) => hay.includes(tk))) continue;
      let score = typeBonus[it.type] || 0;
      if (it.nameLo === q) score += 1000;
      else if (it.pathLo === q) score += 950;
      else if (it.nameLo.startsWith(q)) score += 620;
      else if (it.pathLo.endsWith("/" + q)) score += 560;
      else if (it.nameLo.includes(q)) { const pos = it.nameLo.indexOf(q); score += pos > 0 && /[_.\-/\s]/.test(it.nameLo[pos - 1]) ? 340 : 210; }
      else score += it.pathLo.includes(q) ? 140 : 90;
      if (it.exported) score += 12;
      scored.push({ it, score: score - Math.min(40, it.name.length * 0.4) });
    }
    scored.sort((a, b) => b.score - a.score || a.it.name.length - b.it.name.length || a.it.path.localeCompare(b.it.path));
    return scored.slice(0, cap).map((s) => s.it);
  }

  function formatInlineMd(raw) {
    const codeSpans = [];
    let s = esc(raw).replace(/`([^`\n]+)`/g, (_, inner) => { codeSpans.push(`<code>${inner}</code>`); return `\u0000CODE${codeSpans.length - 1}\u0000`; });
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, dest) => {
      const rawUrl = dest.replace(/&amp;/g, "&").trim();
      if (/^(?:javascript|data|vbscript):/i.test(rawUrl)) return label;
      return /^https?:\/\//i.test(rawUrl) ? `<a href="${dest}" target="_blank" rel="noopener noreferrer">${label}</a>` : `<a href="#" data-md-link="${dest}">${label}</a>`;
    });
    s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_\n]+)__/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>").replace(/(^|[^\w])_([^_\n]+)_(?=[^\w]|$)/g, "$1<em>$2</em>");
    return s.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[Number(idx)] || "");
  }

  function renderMarkdownHtml(text) {
    const lines = String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n"), out = [];
    let i = 0;
    if (lines[0] && lines[0].trim() === "---") {
      const endFm = lines.findIndex((l, k) => k > 0 && k < 45 && l.trim() === "---");
      if (endFm > 0) { out.push(`<details class="md-fm" data-line="1"><summary>Frontmatter</summary><pre>${esc(lines.slice(1, endFm).join("\n"))}</pre></details>`); i = endFm + 1; }
    }
    const splitCells = (ln) => ln.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
    const isTableSep = (ln) => /^\|?[\s:|-]+\|[\s:|-]*$/.test(ln.trim());
    while (i < lines.length) {
      const line = lines[i], trim = line.trim(), ln = i + 1;
      if (!trim) { i++; continue; }
      if (/^(?:```|~~~)/.test(trim)) {
        const fence = trim.slice(0, 3), buf = [];
        for (i++; i < lines.length && !lines[i].trim().startsWith(fence); i++) buf.push(lines[i]);
        if (i < lines.length) i++;
        out.push(`<pre data-line="${ln}"><code>${esc(buf.join("\n"))}</code></pre>`); continue;
      }
      const hm = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trim);
      if (hm) { const lv = Math.min(4, hm[1].length); out.push(`<h${lv} data-line="${ln}">${formatInlineMd(hm[2])}<span class="md-ln-tag">L${ln}</span></h${lv}>`); i++; continue; }
      if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trim)) { out.push(`<hr data-line="${ln}">`); i++; continue; }
      if (trim.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        const head = splitCells(line), rows = [];
        for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes("|"); i++) rows.push({ ln: i + 1, cells: splitCells(lines[i]) });
        out.push(`<table data-line="${ln}"><thead><tr>${head.map((c) => `<th>${formatInlineMd(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr data-line="${r.ln}">${r.cells.map((c) => `<td>${formatInlineMd(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`); continue;
      }
      if (/^>\s?/.test(trim)) { const ql = []; while (i < lines.length && /^>\s?/.test(lines[i].trim())) ql.push(lines[i++].trim().replace(/^>\s?/, "")); out.push(`<blockquote data-line="${ln}"><p>${formatInlineMd(ql.join(" "))}</p></blockquote>`); continue; }
      if (/^(?:[-*+]|\d+\.)\s+/.test(trim)) {
        const ord = /^\d+\.\s+/.test(trim), reIt = ord ? /^\d+\.\s+(.+)$/ : /^[-*+]\s+(.+)$/, lis = [];
        for (; i < lines.length; i++) { const m = reIt.exec(lines[i].trim()); if (!m) break; lis.push(`<li data-line="${i + 1}">${formatInlineMd(m[1])}</li>`); }
        out.push(`<${ord ? "ol" : "ul"} data-line="${ln}">${lis.join("")}</${ord ? "ol" : "ul"}>`); continue;
      }
      const pl = [];
      while (i < lines.length && lines[i].trim() && !/^(?:```|~~~|#{1,6}\s|>\s?|(?:[-*+]|\d+\.)\s|(?:-{3,}|\*{3,}|_{3,})$)/.test(lines[i].trim())) { if (lines[i].includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) break; pl.push(lines[i++].trim()); }
      out.push(`<p data-line="${ln}">${formatInlineMd(pl.join(" "))}</p>`);
    }
    return `<div class="md-reader">${out.join("\n")}</div>`;
  }

  function highlightCodeLine(line, family) {
    const fam = String(family || "").toLowerCase(), kws = KW_SETS[fam] || KW_SETS.javascript;
    const re = /^(?:python|shell|yaml|toml)$/.test(fam)
      ? /(#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)\b/g
      : /(\/\/.*$|\/\*.*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)\b/g;
    let res = "", last = 0, m;
    while ((m = re.exec(line)) !== null) {
      if (m.index > last) res += esc(line.slice(last, m.index));
      if (m[1]) res += `<span class="tok-comment">${esc(m[1])}</span>`;
      else if (m[2]) res += `<span class="tok-string">${esc(m[2])}</span>`;
      else if (m[3]) res += `<span class="tok-number">${esc(m[3])}</span>`;
      else if (m[4]) res += kws.has(m[4]) ? `<span class="tok-keyword">${esc(m[4])}</span>` : esc(m[4]);
      last = m.index + m[0].length;
    }
    return (last < line.length ? res + esc(line.slice(last)) : res) || " ";
  }

  function renderSourceHtml(text, targetLine, family) {
    const raw = String(text == null ? "" : text).replace(/\r\n?/g, "\n"), lines = raw.split("\n"), target = Number(targetLine) > 0 ? Math.round(Number(targetLine)) : 0, doHi = raw.length <= 262144 && lines.length <= 5000;
    return `<div class="src-table-wrap"><table class="src-table"><tbody>${lines.map((line, i) => `<tr data-line="${i + 1}"${i + 1 === target ? ' class="src-row-target"' : ""}><td class="src-ln">${i + 1}</td><td class="src-code">${doHi ? highlightCodeLine(line, family) : (esc(line) || " ")}</td></tr>`).join("")}</tbody></table></div>`;
  }

  function computeLiveSccSummary(dossier, includeDocLinks) {
    const k = (dossier && dossier.kpis) || {}, ce = (dossier && dossier.edges && dossier.edges.code) || [], de = (dossier && dossier.edges && dossier.edges.doc) || [];
    const codeCycles = k.codeCycles != null ? Number(k.codeCycles) : (ce.some((e) => e && e.cyc) ? 1 : 0);
    const docCycles = k.docLinkCycles != null ? Number(k.docLinkCycles) : (de.some((e) => e && e.cyc) ? 1 : 0);
    const activeCycles = includeDocLinks ? codeCycles + docCycles : codeCycles, isClean = activeCycles === 0, pl = (n) => (n === 1 ? "" : "s");
    const label = !includeDocLinks
      ? (codeCycles === 0 ? `Code Graph: Pure DAG (0 cycles)${docCycles > 0 ? ` · ${docCycles} doc loop${pl(docCycles)} isolated` : ""}` : `Code Graph: ${codeCycles} code cycle SCC${pl(codeCycles)}`)
      : activeCycles === 0 ? "Combined Graph: 0 cycles"
      : codeCycles === 0 ? `Doc Links On: ${docCycles} doc-link cycle${pl(docCycles)} (0 code cycles)`
      : `Combined Graph: ${activeCycles} cycle${pl(activeCycles)} (${codeCycles} code + ${docCycles} doc)`;
    return { codeCycles, docCycles, activeCycles, label, isClean };
  }

  // ── Interactive Dossier Shell (`mount`) ───────────────────────────────────

  function mount(dossier, opts) {
    if (!dossier || typeof document === "undefined") return null;
    const o = opts || {}, $ = (id) => document.getElementById(id);
    const Shell = o.atlasShell || global.AtlasShell, VC = o.vizCanvas || global.VizCanvas, TD = o.tooltipDock || global.TooltipDock;
    const PR = o.plateRegistry || global.PlateRegistry, VZ = o.vizDoc || global.VizDoc, CR = o.codeRiver || global.CodeRiver;
    const DP = o.dossierPlates || global.VizzDossierPlates, CM = o.canvasMotion || global.CanvasMotion;
    const canMotion = !!(CM && typeof CM.createStageCompositor === "function" && typeof requestAnimationFrame === "function" && typeof cancelAnimationFrame === "function");

    const files = Array.isArray(dossier.files) ? dossier.files : [], packages = Array.isArray(dossier.packages) ? dossier.packages : [];
    const seams = Array.isArray(dossier.seams) ? dossier.seams : [], docsCatalog = Array.isArray(dossier.docsCatalog) ? dossier.docsCatalog : [];
    const annotations = Array.isArray(dossier.annotations) ? dossier.annotations : [];
    const overlay = dossier.overlay || null, repo = dossier.repo || {}, kpis = dossier.kpis || {};
    const filesByIdx = new Map(), filesByPath = new Map(), docsByPath = new Map(), pkgById = new Map(), annById = new Map(), pathToAnns = new Map(), summaryPreviews = new Map();

    files.forEach((f, idx) => { filesByIdx.set(f.i != null ? f.i : idx, f); if (f.path) filesByPath.set(f.path, f); });
    docsCatalog.forEach((d) => { if (d && d.path) docsByPath.set(d.path, d); });
    packages.forEach((p) => { if (p && p.id) pkgById.set(p.id, p); });
    annotations.forEach((ann, idx) => {
      if (!ann || !ann.id) return;
      const entry = { ann, num: idx + 1 };
      annById.set(ann.id, entry);
      for (const tp of Array.isArray(ann.targets) ? ann.targets : []) { if (!pathToAnns.has(tp)) pathToAnns.set(tp, []); pathToAnns.get(tp).push(entry); }
    });

    const searchIndex = buildSearchIndex(dossier), plateContentCache = new Map();
    const state = {
      showReviewLens: true, selectedPackageId: null, hoveredPackageId: null, hoveredAnnotationId: null,
      includeAllRoles: false, postureFilter: "all", colorAxis: "family", lodMode: "retina",
      viewZoom: 1, panX: 0, panY: 0, includeHarness: false, includeFixtures: false,
      edgeLayers: Object.fromEntries(EDGE_LAYERS.map((l) => [l.id, l.defaultOn])),
      focusedFileIdx: null, riverMode: "silhouette", riverHoverBucket: null, riverHoverSeries: null,
    };

    const contentLoader = Shell && Shell.createContentLoader ? Shell.createContentLoader({ embeddedGzBase64: () => dossier.fileContentsGzB64 || "" }) : null;
    const vizRegistry = VZ && VZ.createRegistry ? VZ.createRegistry() : null;
    const activeLodPolicy = VZ && VZ.createLodPolicy ? VZ.createLodPolicy("retina") : null;
    const themeCtrl = Shell && Shell.createThemeController ? Shell.createThemeController({ doc: document, storageKey: "vizz-dossier-theme", defaultTheme: "light", onChange: () => repaintAllCanvases("layout") }) : null;
    const getPal = () => (themeCtrl ? themeCtrl.readPalette() : (Shell && Shell.DEFAULT_PALETTES && Shell.DEFAULT_PALETTES.light) || { isDark: false, text: "#1c1917", surface: "#ffffff", accent: "#2563eb", border: "#d6d3d1" });
    const isDark = () => (themeCtrl ? themeCtrl.isDark() : false);
    const fileAccent = (f) => safeColor(f && (isDark() ? (f.colorDark || f.colorLight) : (f.colorLight || f.colorDark)), getPal().accent);
    const matHex = (m, dark) => { const t = (DP && DP.MATURITY_COLORS) || FALLBACK_MATURITY, s = dark ? t.dark : t.light; return safeColor((s && s[m]) || (s && s.unknown), "#77808a"); };
    const makeDocDesc = (f) => { const kind = f.family === "markdown" || f.role === "doc" ? "doc" : (/^(?:json|yaml|toml)$/.test(f.family || "") ? "data" : "code"); return { id: `dossier:${f.i}:${f.path}`, name: f.name, path: f.path, kind, cat: f.category || kind, ft: f.family, loc: f.loc, bytes: f.bytes, lead: f.lead || "" }; };

    function createStagePainter(canvasEl) {
      const comp = canMotion && canvasEl ? CM.createStageCompositor(canvasEl) : null;
      let lastTw = 0, lastTh = 0;
      return (w, h, transition, drawFn) => {
        const dpr = clamp(typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1, 1, 3);
        const tw = Math.max(1, Math.round(w * dpr)), th = Math.max(1, Math.round(h * dpr)), resized = lastTw !== tw || lastTh !== th;
        lastTw = tw; lastTh = th;
        if (comp) return comp.render({ tw, th, resized, transition: transition || "none", paint: (ctx) => { if (typeof ctx.setTransform === "function") ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return drawFn(ctx, w, h, dpr); } });
        const setup = VC && VC.setupHiDpiCanvas ? VC.setupHiDpiCanvas(canvasEl, w, h, dpr) : { ctx: canvasEl.getContext("2d"), w, h, dpr };
        if (!setup || !setup.ctx) return null;
        if (typeof setup.ctx.clearRect === "function") setup.ctx.clearRect(0, 0, setup.w, setup.h);
        return drawFn(setup.ctx, setup.w, setup.h, setup.dpr);
      };
    }

    // ── Level 2: Calm 2-Slot Anchored Hover Preview Card ────────────────────
    const hoverPanel = $("hover-panel"), htThumbCol = $("ht-thumb-col"), htThumbCanvas = $("ht-thumb-canvas"), htThumbCap = $("ht-thumb-cap");
    const htTitle = $("ht-title"), htPath = $("ht-path"), htMeta = $("ht-meta"), htActions = $("ht-actions"), htZoomBtn = $("ht-zoom-btn"), htUnpinBtn = $("ht-unpin-btn");
    let hoverFilePath = null, hoverFileLine = 1, lastThumbKey = null, readerOpen = false;
    const dockCtrl = Shell && Shell.createDockController && hoverPanel
      ? Shell.createDockController({ tooltipDock: TD, panelEl: hoverPanel, handleEscape: false, dwellMs: 55, hideDelayMs: 240, leaveHideDelayMs: 160, onVisibilityChange: (v) => { if (!v) { hoverFilePath = null; hoverFileLine = 1; lastThumbKey = null; } } })
      : null;

    const hitKey = (h) => (!h ? null : h.id != null ? String(h.id) : h.type === "annotation" && h.annotation ? `ann:${h.annotation.id}` : h.type === "package" && h.pkg ? `pkg:${h.pkg.id}` : h.type === "seam" && h.seam ? `seam:${h.seam.id}` : h.type === "file" && h.file ? `file:${h.file.i}` : null);
    const resolveHitPkgId = (h) => { const id = (h && h.pkg && h.pkg.id) || (h && (h.pkgId || h.packageId)); return id && pkgById.has(id) ? id : null; };
    const resolveHitFile = (h) => {
      if (!h) return null;
      if (h.file && h.file.path) return h.file;
      if (h.type === "annotation" && h.annotation && Array.isArray(h.annotation.targets)) { for (const p of h.annotation.targets) if (filesByPath.has(p)) return filesByPath.get(p); }
      if (h.type === "seam" && h.seam && Array.isArray(h.seam.files)) { for (const p of h.seam.files) if (filesByPath.has(p)) return filesByPath.get(p); }
      const idx = h.fileIdx != null ? h.fileIdx : h.idx;
      return idx != null && filesByIdx.has(idx) ? filesByIdx.get(idx) : (h.path && filesByPath.has(h.path) ? filesByPath.get(h.path) : null);
    };

    function buildTooltipPayload(hit) {
      const renderSpec = (sp) => (VC && VC.renderTooltipSpec ? VC.renderTooltipSpec(sp) : { title: sp.title || "", path: sp.path || "", html: "" });
      if (hit.tooltipSpec || hit.spec) return renderSpec(hit.tooltipSpec || hit.spec);
      if (hit.tip && typeof hit.tip === "object") return hit.tip;
      if (hit.type === "annotation" && hit.annotation) {
        const a = hit.annotation, pm = postureMeta(a.posture);
        return renderSpec({
          title: `${hit.annIndex ? `#${hit.annIndex} · ` : ""}${a.title || a.id}`, path: (a.targets || []).slice(0, 2).join(", ") || (a.packages || []).join(", "),
          badges: [{ label: pm.label, tone: tipTone(pm.tone) }, { label: a.provenance || "heuristic", tone: a.provenance === "curated" ? "accent" : "neutral" }, { label: a.scope || "file", tone: "neutral" }],
          rows: a.evidence ? [{ label: "Evidence", value: a.evidence }] : [], note: [a.observation, a.whyItMatters].filter(Boolean).join(" — "),
        });
      }
      if (hit.type === "seam" && hit.seam) {
        const s = hit.seam;
        return renderSpec({
          title: s.label || s.kind || "Cross-Boundary Seam", path: `${s.from} → ${s.to}`,
          badges: [{ label: s.classification || "seam", tone: tipTone(SEAM_TONE[s.classification]) }, { label: s.kind || "seam", tone: "neutral" }],
          rows: (s.files || []).slice(0, 4).map((p) => ({ label: "File", value: p })), note: s.detail || "",
        });
      }
      if (hit.type === "package" && hit.pkg) {
        const p = hit.pkg, exp = (p.exportedFiles || []).length, unexp = (p.unexportedFiles || []).length, rows = [];
        if (exp || unexp) rows.push({ label: "Exports", value: `${exp} exported · ${unexp} unexported` });
        if (p.supplyChain && p.supplyChain.coolOff) rows.push({ label: "Supply Chain", value: `${p.supplyChain.lockfile || "lock"} · ${p.supplyChain.coolOff}` });
        (p.gaps || []).slice(0, 2).forEach((g) => rows.push({ label: "Gap", value: g }));
        return renderSpec({
          title: p.name || p.id, path: `${p.dir || p.id}${p.version ? ` · v${p.version}` : ""}`,
          badges: [{ label: p.maturity || "unrated", tone: tipTone(MATURITY_TONE[p.maturity]) }, { label: p.ecosystem || "package", tone: "neutral" }, { label: p.provenance || "measured", tone: p.provenance === "curated" ? "accent" : "neutral" }],
          kpis: [{ label: "Src LOC", value: fmtNum(p.sourceLoc) }, { label: "Test LOC", value: fmtNum(p.testLoc) }, { label: "Files", value: p.sourceFiles || 0 }, { label: "Ceremony", value: `${Number(p.ceremonyRatio || 0).toFixed(1)}×` }],
          rows, note: p.summary || "",
        });
      }
      const f = resolveHitFile(hit);
      if (!f) return { title: String(hit.label || hit.title || hit.id || ""), path: String(hit.path || ""), html: "" };
      const doc = docsByPath.get(f.path), anns = state.showReviewLens ? (pathToAnns.get(f.path) || []) : [];
      const activeAnn = hit.annotation || (anns.length ? anns[0].ann : null), activeNum = hit.annIndex || (anns.length ? anns[0].num : null);
      const badges = [{ label: f.family || f.role || "file", tone: "neutral", color: fileAccent(f) }, { label: f.role || "file", tone: "neutral" }];
      if (f.role === "authored-source") badges.push({ label: f.exported ? "Exported" : "Unexported", tone: f.exported ? "ok" : "neutral" });
      if (f.isWrapper) badges.push({ label: "Wrapper", tone: "warn" });
      if (f.isMonolith) badges.push({ label: "Monolith", tone: "warn" });
      if (activeAnn && state.showReviewLens) { const pm = postureMeta(activeAnn.posture); badges.push({ label: `${activeNum ? `#${activeNum} ` : ""}${pm.label}`, tone: tipTone(pm.tone) }); }
      const kpisList = doc
        ? [{ label: "LOC", value: fmtNum(doc.loc || f.loc) }, { label: "Headings", value: (doc.headings || []).length }, { label: "In Links", value: doc.inLinks || 0 }, { label: "Out Links", value: doc.outLinks || 0 }]
        : [{ label: "LOC", value: fmtNum(f.loc) }, { label: "Syms", value: fmtNum(f.symbolCount) }, { label: "In", value: f.inCode || 0 }, { label: "Out", value: f.outCode || 0 }];
      const rows = [];
      if (hit.upstreamCount != null || hit.downstreamCount != null) {
        rows.push({ label: "Upstream Callers", value: fmtNum(hit.upstreamCount || 0) }, { label: "Downstream Blast", value: `${fmtNum(hit.downstreamCount || 0)} files`, detail: `${fmtNum(hit.downstreamLoc || 0)} LOC` });
      }
      if (doc && Array.isArray(doc.headings)) doc.headings.slice(0, 4).forEach((hd) => rows.push({ label: `H${hd.level || 1}`, value: hd.text, detail: `L${hd.line || 1}` }));
      if (doc && Array.isArray(doc.staleFindings)) doc.staleFindings.slice(0, 2).forEach((sf) => rows.push({ label: `Drift L${sf.line || 1}`, value: sf.phrase || "stale claim" }));
      return renderSpec({ title: (doc && doc.title) || f.name, path: f.path, badges, kpis: kpisList, rows, note: hit.note || (activeAnn && state.showReviewLens ? `${activeAnn.title}: ${activeAnn.observation}` : f.lead || "") });
    }

    function renderHoverThumbnail(f) {
      if (!htThumbCol || !htThumbCanvas || !VZ || !VZ.renderFitStrip || !f) { if (htThumbCol) htThumbCol.classList.add("is-empty"); return; }
      htThumbCol.classList.remove("is-empty");
      const cached = contentLoader ? contentLoader.getCached(f.path) : (plateContentCache.get(f.path) || null), key = `${f.i}:${isDark()}:${cached !== null ? 1 : 0}`;
      if (key !== lastThumbKey) {
        lastThumbKey = key;
        const dl = vizRegistry ? vizRegistry.getDisplayList(makeDocDesc(f), cached) : VZ.buildDisplayList(makeDocDesc(f), cached);
        VZ.renderFitStrip(htThumbCanvas, dl, getPal(), activeLodPolicy, { width: 128, height: 200, accentColor: fileAccent(f), registry: vizRegistry, ftTag: String(f.family || "CODE").toUpperCase(), symCount: f.symbolCount || 0 });
        if (htThumbCap) htThumbCap.textContent = `${String(f.family || "FILE").toUpperCase()} · ${fmtNum(f.loc)}L`;
      }
      if (cached === null && contentLoader) contentLoader.getText(f.path).then((txt) => { if (txt != null) { plateContentCache.set(f.path, txt); if (hoverFilePath === f.path) { lastThumbKey = null; renderHoverThumbnail(f); } } });
    }

    function showHover(hit, stageEl, plateId, pointer, force, preferredSide) {
      if (!dockCtrl || readerOpen || ((dockCtrl.isPinned() || dockCtrl.isPanelHovered()) && !force)) return;
      if (!hit || !stageEl) return dockCtrl.scheduleHide(220);
      const rendered = buildTooltipPayload(hit), f = resolveHitFile(hit), line = hit.line || (hit.annotation && hit.annotation.lineRange ? hit.annotation.lineRange[0] : 1);
      dockCtrl.show({
        hitId: hitKey(hit) || rendered.title, plateId, stageEl, pointer, force: !!force, preferredSide: preferredSide || null,
        onRender: () => {
          if (htTitle) htTitle.textContent = rendered.title || "";
          if (htPath) htPath.textContent = rendered.path || "";
          if (htMeta) htMeta.innerHTML = rendered.html || "";
          hoverFilePath = f ? f.path : null; hoverFileLine = line || 1;
          if (htActions) htActions.classList.toggle("is-empty", !f);
          if (f) renderHoverThumbnail(f); else if (htThumbCol) htThumbCol.classList.add("is-empty");
        },
      });
    }

    if (htThumbCol) {
      htThumbCol.addEventListener("click", () => hoverFilePath && openReader(hoverFilePath, hoverFileLine));
      htThumbCol.addEventListener("keydown", (ev) => { if ((ev.key === "Enter" || ev.key === " ") && hoverFilePath) { ev.preventDefault(); openReader(hoverFilePath, hoverFileLine); } });
    }
    if (htZoomBtn) htZoomBtn.addEventListener("click", () => hoverFilePath && openReader(hoverFilePath, hoverFileLine));
    if (htUnpinBtn) htUnpinBtn.addEventListener("click", () => dockCtrl && dockCtrl.hide());

    // ── Level 3: Continuous Full-Height VizDoc Reader ───────────────────────
    const readerBg = $("reader-bg"), readerHead = $("reader-head"), readerRibbonMeta = $("reader-ribbon-meta");
    const readerRibbonHost = $("reader-ribbon-host"), readerMain = $("reader-main"), readerSide = $("reader-side");
    let tileRibbon = null, readerFile = null, readerTotalLines = 1;

    function syncRibbonWindow() {
      if (!tileRibbon || !readerMain || !readerTotalLines) return;
      const maxS = Math.max(1, readerMain.scrollHeight - readerMain.clientHeight);
      const topLine = Math.max(1, Math.round(1 + clamp(readerMain.scrollTop / maxS, 0, 1) * (readerTotalLines - 1)));
      const span = clamp(readerMain.clientHeight / Math.max(1, readerMain.scrollHeight), 0.05, 1);
      tileRibbon.setLineWindow({ topLine, bottomLine: Math.min(readerTotalLines, Math.max(topLine + 1, Math.round(topLine + span * readerTotalLines))), totalLines: readerTotalLines });
    }

    function scrollReaderToLine(line) {
      if (!readerMain || !line) return;
      const target = Math.max(1, Math.round(Number(line)));
      let el = readerMain.querySelector(`[data-line="${target}"]`);
      if (!el) for (const n of readerMain.querySelectorAll("[data-line]")) { if (Number(n.getAttribute("data-line")) <= target) el = n; else break; }
      if (!el) return;
      readerMain.querySelectorAll(".src-row-target, .md-sec-target").forEach((n) => n.classList.remove("src-row-target", "md-sec-target"));
      el.classList.add(el.tagName === "TR" ? "src-row-target" : "md-sec-target");
      el.scrollIntoView({ block: "center", behavior: "auto" });
      syncRibbonWindow();
    }

    const closeReader = () => { readerOpen = false; if (readerBg) readerBg.classList.remove("is-open"); };

    function renderReaderSidebar(f) {
      if (!readerSide || !f) return;
      const doc = docsByPath.get(f.path), isMd = f.family === "markdown" || /\.md$/i.test(f.path), anns = pathToAnns.get(f.path) || [];
      const annHtml = anns.length ? `<div class="reader-sec-block"><h4 class="reader-sec-hdr">Review Notes (${anns.length})</h4><div class="reader-dep-list">${anns.map(({ ann, num }) => `<button type="button" class="reader-dep-btn" data-jump-line="${(ann.lineRange && ann.lineRange[0]) || 1}" title="${esc(ann.observation)}"><span class="ro-lbl">#${num} ${esc(ann.title)}</span><span class="sem-chip tone-${postureMeta(ann.posture).tone} ro-meta">${esc(postureMeta(ann.posture).label)}</span></button>`).join("")}</div></div>` : "";
      const outline = isMd && doc && doc.headings && doc.headings.length
        ? doc.headings.map((h) => `<button type="button" class="reader-outline-btn" data-jump-line="${h.line}" style="padding-left:${5 + Math.max(0, (h.level - 1) * 9)}px" title="${esc(h.text)}"><span class="ro-lbl">${esc(h.text)}</span><span class="kbd-hint ro-meta">L${h.line}</span></button>`).join("")
        : (f.symbols && f.symbols.length ? f.symbols.map((s) => `<button type="button" class="reader-outline-btn is-mono" data-jump-line="${s.l || 1}" title="${esc(s.n)} (${esc(s.k)} · L${s.l || 1})"><span class="ro-lbl">${esc(s.n)}</span><span class="kbd-hint ro-meta">${esc(s.k)} · L${s.l || 1}</span></button>`).join("") : `<div style="font-size:12px;color:var(--text-muted)">No parsed outline entries.</div>`);
      const allEdges = [...((dossier.edges && dossier.edges.code) || []), ...((dossier.edges && dossier.edges.doc) || [])];
      const callers = allEdges.filter((e) => e.t === f.i), deps = allEdges.filter((e) => e.f === f.i);
      const edgeBtns = (list, pick) => list.length
        ? list.slice(0, 40).map((e) => { const peer = filesByIdx.get(pick(e)); if (!peer) return ""; const tag = e.privatePiercing ? "private-piercing" : (e.k || "edge"), tone = e.privatePiercing ? "tone-danger" : (e.k === "doc-link" ? "tone-muted" : "tone-accent"); return `<button type="button" class="reader-dep-btn" data-open-path="${esc(peer.path)}" title="${esc(peer.path)} (${esc(tag)})"><span class="ro-lbl">${esc(peer.name)}</span><span class="sem-chip ${tone} ro-meta">${esc(tag)}</span></button>`; }).join("")
        : `<div style="font-size:12px;color:var(--text-muted)">None in extracted graph.</div>`;
      readerSide.innerHTML = `${annHtml}<div class="reader-sec-block"><h4 class="reader-sec-hdr">${isMd ? "Document Outline" : "Symbol Outline"} (${isMd && doc ? doc.headings.length : (f.symbols || []).length})</h4><div class="reader-outline-list">${outline}</div></div><div class="reader-sec-block"><h4 class="reader-sec-hdr">Incoming Callers (${callers.length})</h4><div class="reader-dep-list">${edgeBtns(callers, (e) => e.f)}</div></div><div class="reader-sec-block"><h4 class="reader-sec-hdr">Outgoing Dependencies (${deps.length})</h4><div class="reader-dep-list">${edgeBtns(deps, (e) => e.t)}</div></div>`;
    }

    async function openReader(path, targetLine) {
      if (!readerBg || !readerMain || !path) return;
      const f = filesByPath.get(path) || { i: -1, path, name: path.split("/").pop() || path, family: /\.md$/i.test(path) ? "markdown" : "text", role: "file", loc: 0, symbolCount: 0, symbols: [], inCode: 0, outCode: 0 };
      readerFile = f; readerOpen = true;
      if (dockCtrl) dockCtrl.hide();
      readerBg.classList.add("is-open");
      const accent = fileAccent(f);
      if (readerHead) {
        readerHead.innerHTML = `<div><div class="reader-title-row"><span class="reader-fam-pill"><span class="dot" style="background:${accent}"></span>${esc(f.family || f.role || "file")}</span><span class="reader-title">${esc(f.name)}</span><span class="sem-chip tone-muted">${esc(f.role || "file")}</span></div><div class="reader-path">${esc(f.path)}</div></div><div class="reader-stats"><span class="reader-kpi"><strong>${fmtNum(f.loc)}</strong><span>LOC</span></span><span class="reader-kpi"><strong>${fmtNum(f.symbolCount || 0)}</strong><span>Syms</span></span><span class="reader-kpi"><strong>${f.inCode || 0}/${f.outCode || 0}</strong><span>In/Out</span></span><button type="button" class="btn reader-close" id="reader-close-btn">Close (ESC)</button></div>`;
        if ($("reader-close-btn")) $("reader-close-btn").addEventListener("click", closeReader);
      }
      renderReaderSidebar(f);
      readerMain.innerHTML = `<div style="padding:18px;font-size:12.5px;color:var(--text-muted)">Loading ${esc(f.path)}…</div>`;
      const rawText = contentLoader ? await contentLoader.getText(f.path) : (plateContentCache.get(f.path) || null);
      if (readerFile !== f) return;
      const text = rawText != null ? rawText : `// Content not embedded for ${f.path}\n`, isMd = f.family === "markdown" || /\.md$/i.test(f.path);
      readerTotalLines = Math.max(1, text.split("\n").length);
      readerMain.innerHTML = isMd ? renderMarkdownHtml(text) : renderSourceHtml(text, targetLine, f.family);
      if (VZ && VZ.mountTileRibbon && readerRibbonHost) {
        const dl = vizRegistry ? vizRegistry.getDisplayList(makeDocDesc(f), text) : VZ.buildDisplayList(makeDocDesc(f), text);
        readerTotalLines = Math.max(1, dl.totalLines || readerTotalLines);
        if (readerRibbonMeta) readerRibbonMeta.textContent = `${fmtNum(readerTotalLines)}L`;
        if (!tileRibbon) tileRibbon = VZ.mountTileRibbon(readerRibbonHost, { registry: vizRegistry, theme: getPal(), lodPolicy: activeLodPolicy, accentColor: accent, initialZoom: 0.34, onJumpLine: (ln) => scrollReaderToLine(ln) });
        if (tileRibbon) { tileRibbon.setDoc(dl, { theme: getPal(), lodPolicy: activeLodPolicy, accentColor: accent }); tileRibbon.resize(); }
      }
      if (targetLine && targetLine > 1) scrollReaderToLine(targetLine);
      else { readerMain.scrollTop = 0; syncRibbonWindow(); }
    }

    if (readerMain) {
      readerMain.addEventListener("scroll", syncRibbonWindow, { passive: true });
      readerMain.addEventListener("click", (ev) => {
        const link = ev.target.closest("a[data-md-link]");
        if (!link) return;
        ev.preventDefault();
        const rel = link.getAttribute("data-md-link").split("#")[0];
        if (!rel) return;
        const base = readerFile && readerFile.path.includes("/") ? readerFile.path.slice(0, readerFile.path.lastIndexOf("/")) : "";
        const joined = (base ? `${base}/${rel}` : rel).split("/").reduce((acc, s) => { if (s && s !== ".") s === ".." ? acc.pop() : acc.push(s); return acc; }, []).join("/");
        if (filesByPath.has(joined)) openReader(joined, 1); else if (filesByPath.has(rel)) openReader(rel, 1);
      });
    }
    if (readerBg) readerBg.addEventListener("click", (ev) => { if (ev.target === readerBg) closeReader(); });
    if (readerSide) readerSide.addEventListener("click", (ev) => {
      const j = ev.target.closest("[data-jump-line]"); if (j) return scrollReaderToLine(Number(j.getAttribute("data-jump-line")));
      const op = ev.target.closest("[data-open-path]"); if (op) openReader(op.getAttribute("data-open-path"), 1);
    });

    // ── Instant ⌘K / / Command Palette ──────────────────────────────────────
    const cmdkBg = $("cmdk-bg"), cmdkInput = $("cmdk-input"), cmdkStats = $("cmdk-stats"), cmdkResults = $("cmdk-results");
    let cmdkOpen = false, cmdkItems = [], cmdkSel = 0;
    function renderCmdk() {
      if (!cmdkResults || !cmdkInput) return;
      cmdkItems = searchDossier(searchIndex, cmdkInput.value, 45);
      cmdkSel = Math.min(cmdkSel, Math.max(0, cmdkItems.length - 1));
      if (cmdkStats) cmdkStats.innerHTML = `<span>${cmdkItems.length} match${cmdkItems.length === 1 ? "" : "es"} · ${fmtNum(files.length)} files · ${fmtNum(kpis.totalSymbols || 0)} symbols</span><span>↑↓ navigate · ↵ open</span>`;
      cmdkResults.innerHTML = cmdkItems.length
        ? cmdkItems.map((it, idx) => `<button type="button" class="cmdk-item${idx === cmdkSel ? " is-selected" : ""}" data-cmdk-idx="${idx}" role="option" aria-selected="${idx === cmdkSel}"><span class="cmdk-item-left"><span class="cmdk-kind-pill">${esc(it.type === "file" ? it.kind : `${it.type}:${it.kind}`)}</span><span class="cmdk-item-main"><span class="cmdk-item-title">${esc(it.name)}</span><span class="cmdk-item-sub">${esc(it.path)}</span></span></span><span class="cmdk-item-right">${it.type === "file" ? `${fmtNum(it.loc)} LOC` : `L${it.line}`}</span></button>`).join("")
        : `<div class="cmdk-empty">No matching files, symbols, or doc headings.</div>`;
    }
    const openCmdk = () => { if (!cmdkBg || !cmdkInput) return; cmdkOpen = true; cmdkSel = 0; cmdkBg.classList.add("is-open"); renderCmdk(); cmdkInput.focus(); cmdkInput.select(); };
    const closeCmdk = () => { cmdkOpen = false; if (cmdkBg) cmdkBg.classList.remove("is-open"); };
    if (cmdkInput) {
      cmdkInput.addEventListener("input", () => { cmdkSel = 0; renderCmdk(); });
      cmdkInput.addEventListener("keydown", (ev) => {
        if (ev.key === "ArrowDown") { ev.preventDefault(); cmdkSel = Math.min(cmdkItems.length - 1, cmdkSel + 1); renderCmdk(); }
        else if (ev.key === "ArrowUp") { ev.preventDefault(); cmdkSel = Math.max(0, cmdkSel - 1); renderCmdk(); }
        else if (ev.key === "Enter" && cmdkItems[cmdkSel]) { ev.preventDefault(); const c = cmdkItems[cmdkSel]; closeCmdk(); openReader(c.path, c.line || 1); }
      });
    }
    if (cmdkResults) cmdkResults.addEventListener("click", (ev) => { const b = ev.target.closest("[data-cmdk-idx]"), c = b && cmdkItems[Number(b.getAttribute("data-cmdk-idx"))]; if (c) { closeCmdk(); openReader(c.path, c.line || 1); } });
    if (cmdkBg) cmdkBg.addEventListener("click", (ev) => { if (ev.target === cmdkBg) closeCmdk(); });
    document.addEventListener("keydown", (ev) => {
      const tag = ev.target && ev.target.tagName, typing = tag === "INPUT" || tag === "TEXTAREA" || (ev.target && ev.target.isContentEditable);
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") { ev.preventDefault(); cmdkOpen ? closeCmdk() : openCmdk(); }
      else if (!typing && ev.key === "/" && !cmdkOpen && !readerOpen) { ev.preventDefault(); openCmdk(); }
      else if (ev.key === "Escape") { if (cmdkOpen) closeCmdk(); else if (readerOpen) closeReader(); else if (dockCtrl && dockCtrl.isVisible()) dockCtrl.hide(); }
    });

    // ── Sticky Top Rail (#dossier-deck) ─────────────────────────────────────
    const deckEl = $("dossier-deck");
    let lensToggleBtn = null, terrainLensPill = null, marginaliaCol = null, marginaliaHead = null, marginaliaList = null, marginaliaCount = null, postureRow = null;
    function setReviewLens(nextOn) {
      state.showReviewLens = !!nextOn;
      if (lensToggleBtn) { lensToggleBtn.classList.toggle("is-on", state.showReviewLens); lensToggleBtn.textContent = `Review Lens: ${state.showReviewLens ? "On" : "Off"}`; lensToggleBtn.setAttribute("aria-pressed", String(state.showReviewLens)); }
      if (terrainLensPill) { terrainLensPill.classList.toggle("is-active", state.showReviewLens); terrainLensPill.textContent = `Review Lens: ${state.showReviewLens ? "On" : "Off"}`; }
      if (marginaliaCol) marginaliaCol.style.opacity = state.showReviewLens ? "" : "0.52";
      if (!state.showReviewLens) { state.hoveredAnnotationId = null; highlightMarginNote(null, false); }
      renderMarginaliaCount();
      repaintAllCanvases("layout");
    }
    if (deckEl) {
      const mark = String(repo.name || "D").trim().charAt(0).toUpperCase() || "D";
      deckEl.innerHTML = `<div class="dossier-deck-inner"><div class="dossier-identity"><span class="dossier-mark" aria-hidden="true">${esc(mark)}</span><span class="dossier-repo-name">${esc(repo.fullName || repo.name || "Repository")}</span>${repo.headSha ? `<span class="dossier-sha-tag">${esc(repo.headSha)}</span>` : ""}</div><nav class="dossier-nav" aria-label="Dossier sections"><a class="dossier-nav-link" href="#band-overview">Overview</a><a class="dossier-nav-link" href="#band-architecture">Boundaries</a><a class="dossier-nav-link" href="#band-complexity">Complexity</a><a class="dossier-nav-link" href="#band-anatomy">Contact Sheet</a><a class="dossier-nav-link" href="#band-dependencies">Gravity Well</a><a class="dossier-nav-link" href="#band-evolution">Evolution &amp; Docs</a></nav><div class="dossier-deck-actions"><button type="button" class="lens-toggle is-on" id="lens-toggle-btn" aria-pressed="true">Review Lens: On</button><button type="button" class="cmdk-trigger" id="cmdk-open-btn">Search <span class="kbd-hint">⌘K</span></button><button type="button" class="btn" id="theme-toggle-btn">Dark</button></div></div>`;
      lensToggleBtn = $("lens-toggle-btn");
      if (lensToggleBtn) lensToggleBtn.addEventListener("click", () => setReviewLens(!state.showReviewLens));
      if ($("cmdk-open-btn")) $("cmdk-open-btn").addEventListener("click", openCmdk);
      if ($("theme-toggle-btn") && themeCtrl) themeCtrl.bindToggleButton($("theme-toggle-btn"), { lightLabel: "Dark", darkLabel: "Light" });
    }

    // ── Band 1: Editorial Masthead, Inline Hairline Telemetry & Reading Rail ─
    const overviewEl = $("band-overview");
    if (overviewEl) {
      const deliveryMap = new Map();
      packages.forEach((p) => (Array.isArray(p.deliveryModes) && p.deliveryModes.length ? p.deliveryModes : [p.ecosystem || "package"]).forEach((m) => { if (!deliveryMap.has(m)) deliveryMap.set(m, []); deliveryMap.get(m).push(p.name || p.id); }));
      const deliveryHtml = Array.from(deliveryMap.entries()).slice(0, 5).map(([m, ns]) => `<div><strong>${esc(m)}:</strong> ${esc(ns.join(", "))}</div>`).join("") || `<div><strong>Source:</strong> Standalone repository</div>`;
      const social = repo.social || {}, repoUrl = safeHref(repo.url), testRatio = kpis.authoredSourceLoc > 0 ? (kpis.testLoc / kpis.authoredSourceLoc).toFixed(2) : "0.00";
      const roles = Array.isArray(dossier.roles) ? dossier.roles : [], authoredLangs = (Array.isArray(dossier.languages) ? dossier.languages : []).filter((l) => Number(l.authoredLoc) > 0);
      const topFilesBy = (pred) => files.filter(pred).sort((a, b) => (Number(b.loc) || 0) - (Number(a.loc) || 0)).slice(0, 5);
      const telemItems = [
        { key: "telem:src", lbl: "Authored Source", val: fmtNum(kpis.authoredSourceLoc), sub: `${fmtNum(kpis.authoredSourceFiles)} files · fdu LOC`, cls: "", top: topFilesBy((f) => f.role === "authored-source"), note: "Hand-authored runtime source (tests, docs, fixtures, and harnesses excluded)." },
        { key: "telem:test", lbl: "Automated Tests", val: fmtNum(kpis.testLoc), sub: `${fmtNum(kpis.testFiles)} files · ${testRatio}× source`, cls: "", top: topFilesBy((f) => f.role === "test"), note: `Test-to-authored-source LOC ratio is ${testRatio}× across ${fmtNum(kpis.testFiles)} files.` },
        { key: "telem:doc", lbl: "Documentation", val: fmtNum(kpis.docLoc), sub: `${fmtNum(kpis.docFiles)} files · ${docsCatalog.length} cataloged`, cls: "", top: topFilesBy((f) => f.role === "doc"), note: `${docsCatalog.filter((d) => d.hasGuidelinesFooter).length}/${docsCatalog.length} durable Markdown docs include the editorial footer.` },
        { key: "telem:harness", lbl: "Generated Harness", val: fmtNum(kpis.harnessLoc), sub: `${fmtNum(kpis.harnessFiles)} harness · ${fmtNum(kpis.fixtureFiles)} fixture`, cls: kpis.harnessFiles > 0 ? "is-warn" : "", top: topFilesBy((f) => f.role === "generated-harness" || f.role === "fixture"), note: "Isolated from authored source metrics so dot-dir harnesses and fixtures never skew totals." },
        { key: "telem:syms", lbl: "Parsed Symbols", val: fmtNum(kpis.totalSymbols), sub: `${fmtNum(kpis.totalFiles)} files · ${fmtNum(kpis.totalLoc)} LOC`, cls: "", top: files.slice().sort((a, b) => (b.symbolCount || 0) - (a.symbolCount || 0)).slice(0, 5), note: "AST-extracted functions, classes, types, methods, and structs via fdu." },
        { key: "telem:cyc", lbl: "Code Cycles", val: fmtNum(kpis.codeCycles), sub: Number(kpis.codeCycles) === 0 ? `Pure DAG · ${fmtNum(kpis.docLinkCycles)} doc loop(s)` : `${fmtNum(kpis.codeEdges)} code edges`, cls: Number(kpis.codeCycles) === 0 ? "is-ok" : "is-danger", top: topFilesBy((f) => Number(f.tangleIndex) > 0), note: computeLiveSccSummary(dossier, false).label },
        { key: "telem:git", lbl: "Commits & PRs", val: fmtNum(kpis.commits), sub: `${fmtNum(kpis.prMerges)} PR merges · ${fmtNum(kpis.authors)} author(s)`, cls: "", top: [], rows: ((dossier.gitHistory && dossier.gitHistory.authors) || []).slice(0, 4).map((a) => ({ label: a.name, value: `${fmtNum(a.commits)} commits`, detail: `${a.sharePct}%` })), note: "Measured directly from local git log history." },
        { key: "telem:ci", lbl: "CI Jobs & Beads", val: fmtNum(kpis.ciJobs), sub: `${fmtNum(kpis.activeBeads)} active · ${fmtNum(kpis.closedBeads)} closed`, cls: "", top: topFilesBy((f) => f.role === "config-ci"), note: `${fmtNum(kpis.ciJobs)} GitHub Actions jobs · ${fmtNum(kpis.activeBeads)} active and ${fmtNum(kpis.closedBeads)} closed tbd beads.` },
      ];
      telemItems.forEach((t) => summaryPreviews.set(t.key, { spec: { title: t.lbl, path: `${t.val} · ${t.sub}`, rows: t.rows || t.top.map((f) => ({ label: f.path, value: `${fmtNum(f.loc)} LOC`, detail: `${f.symbolCount || 0} syms` })), note: t.note }, file: t.top[0] || null }));
      const renderTrack = (prefix, items, getV, getL, getCL, getCD, matchFn) => {
        const tot = items.reduce((a, x) => a + Math.max(0, Number(getV(x) || 0)), 0) || 1, bar = [], leg = [];
        items.forEach((x) => {
          const v = Math.max(0, Number(getV(x) || 0)); if (!v) return;
          const pct = ((v / tot) * 100).toFixed(1), key = `${prefix}:${x.id || x.family}`, top = topFilesBy((f) => matchFn(f, x)), cl = safeColor(getCL(x)), cd = safeColor(getCD(x) || getCL(x));
          summaryPreviews.set(key, { spec: { title: getL(x), path: `${fmtNum(v)} LOC (${pct}%)`, rows: top.map((f) => ({ label: f.path, value: `${fmtNum(f.loc)} LOC` })), note: `Top files in ${getL(x)} (largest file previewed).` }, file: top[0] || null });
          bar.push(`<span class="strat-seg" data-preview-summary="${esc(key)}" data-col-l="${cl}" data-col-d="${cd}" style="width:${((v / tot) * 100).toFixed(2)}%;background:${cl}"></span>`);
          leg.push(`<span class="strat-leg-item" data-preview-summary="${esc(key)}"><span class="dot" data-col-l="${cl}" data-col-d="${cd}" style="background:${cl}"></span>${esc(getL(x))} <span class="muted">${fmtNum(v)} (${pct}%)</span></span>`);
        });
        return { bar: bar.join(""), leg: leg.join("") };
      };
      const roleTrack = renderTrack("role", roles, (r) => r.loc, (r) => r.label || r.id, (r) => r.colorLight, (r) => r.colorDark, (f, r) => f.role === r.id);
      const langTrack = renderTrack("lang", authoredLangs, (l) => l.authoredLoc, (l) => l.label || l.family, (l) => l.colorLight, (l) => l.colorDark, (f, l) => f.role === "authored-source" && f.family === l.family);
      const metaParts = [
        `<span class="meta-pair">License <strong>${esc(repo.license || "Unknown")}</strong></span>`,
        `<span class="meta-pair">Branch <strong>${esc(repo.defaultBranch || "main")}</strong></span>`,
        `<span class="meta-pair">HEAD <strong>${esc(repo.headSha || "n/a")}</strong></span>`,
        `<span class="meta-pair"><strong>${fmtNum(kpis.commits)}</strong> commits · <strong>${fmtNum(kpis.authors)}</strong> author(s)</span>`,
        `<span class="meta-pair"><strong>${fmtNum(kpis.ciJobs)}</strong> CI jobs</span>`,
        `<span class="meta-pair">Beads <strong>${fmtNum(kpis.activeBeads)}</strong> active / ${fmtNum(kpis.closedBeads)} closed</span>`,
        social.available ? `<span class="meta-pair">GitHub <strong>★ ${fmtNum(social.stars)}</strong> · ${fmtNum(social.forks)} forks</span>` : `<span class="meta-pair">Social <strong>offline</strong> (${fmtNum(social.releases || 0)} tags)</span>`,
        ...(repoUrl ? [`<span class="meta-pair"><a href="${esc(repoUrl)}" target="_blank" rel="noopener noreferrer">Repository ↗</a></span>`] : []),
      ];
      const quickStartHtml = overlay && overlay.purpose && overlay.purpose.quickStart ? `<div style="font-size:12.5px;color:var(--text-sec)"><strong>Quick start:</strong> ${fmtInline(overlay.purpose.quickStart)}</div>` : "";
      const readingHtml = overlay && Array.isArray(overlay.readingPath) && overlay.readingPath.length
        ? `<div><div class="strat-head" style="margin-bottom:6px"><span>Architectural Reading Spine · Hover any step for Retina VizDoc preview, click to read</span><span class="prov-tag is-curated"><span class="prov-dot"></span>Curated</span></div><div class="reading-rail">${overlay.readingPath.map((rp, i) => `<button type="button" class="reading-step" data-preview-path="${esc(rp.path)}" data-open-path="${esc(rp.path)}" data-preview-note="${esc(rp.why || "")}" title="${esc(rp.path)}"><span class="reading-step-num">${String(i + 1).padStart(2, "0")}</span><span class="reading-step-name">${esc(rp.path.split("/").pop())}</span><span class="reading-step-why">${fmtInline(rp.why)}</span></button>`).join("")}</div></div>`
        : "";
      overviewEl.innerHTML = `<div class="masthead-top"><div class="masthead-main"><div class="band-head" style="align-items:center"><span class="band-kicker" id="h-overview">01 · Executive Orientation</span>${overlay ? `<span class="prov-tag is-curated"><span class="prov-dot"></span>Curated Overlay @ ${esc(overlay.commit || "HEAD")}${overlay.commitsBehind > 0 ? ` (${overlay.commitsBehind} behind)` : ""}</span>` : `<span class="prov-tag is-measured"><span class="prov-dot"></span>Measured + Heuristic Telemetry</span>`}</div><h1 class="masthead-title">${esc(repo.fullName || repo.name || "Repository Dossier")}</h1><p class="masthead-mission">${esc((overlay && overlay.purpose && overlay.purpose.summary) || repo.description || "Repository orientation telemetry extracted via fdu.")}</p>${quickStartHtml}<div class="masthead-meta-rule">${metaParts.join('<span class="meta-sep" aria-hidden="true">·</span>')}</div></div><aside class="masthead-aside-strip"><div class="aside-kicker">Delivery Modes</div>${deliveryHtml}<div class="aside-kicker" style="margin-top:4px">Signal Provenance</div><div><span class="prov-tag is-measured"><span class="prov-dot"></span>Measured</span> Deterministic fdu, Git &amp; CI</div><div><span class="prov-tag is-heuristic"><span class="prov-dot"></span>Heuristic</span> Automated seam &amp; debt audits</div><div><span class="prov-tag is-curated"><span class="prov-dot"></span>Curated</span> Commit-stamped review lens</div></aside></div><div class="telemetry-ribbon">${telemItems.map((t) => `<div class="telem-datum${t.cls ? ` ${t.cls}` : ""}" data-preview-summary="${esc(t.key)}"><span class="telem-lbl">${esc(t.lbl)}</span><span class="telem-val">${t.val}</span><span class="telem-sub">${esc(t.sub)}</span></div>`).join("")}</div><div class="stratigraphy-strip"><div class="strat-track"><div class="strat-head"><span>File Roles (100% of Repo)</span><span>${fmtNum(kpis.totalLoc)} LOC</span></div><div class="strat-bar">${roleTrack.bar}</div><div class="strat-legend">${roleTrack.leg}</div></div><div class="strat-track"><div class="strat-head"><span>Authored Languages (Harness &amp; Fixtures Excluded)</span><span>${fmtNum(kpis.authoredSourceLoc)} LOC</span></div><div class="strat-bar">${langTrack.bar}</div><div class="strat-legend">${langTrack.leg}</div></div></div>${readingHtml}`;
    }

    // ── Shared PlateRegistry + CanvasMotion Stage Host ──────────────────────
    const plateReg = PR && PR.createPlateRegistry ? PR.createPlateRegistry() : null;
    if (plateReg && DP && typeof DP.registerDossierPlates === "function") DP.registerDossierPlates(plateReg, { VizCanvas: VC, VizDoc: VZ });
    const mountedPlates = new Map();
    function bindPlateCanvas(plateId, canvasEl, getData, getState, handlers) {
      if (!canvasEl || !plateReg || !PR || !PR.createPlateRenderer) return null;
      const def = plateReg.get(plateId);
      if (!def) return null;
      const renderer = PR.createPlateRenderer(def), renderStage = createStagePainter(canvasEl), h = handlers || {};
      let hoverHit = null;
      const paint = (transition) => {
        const rect = canvasEl.getBoundingClientRect();
        renderStage(Math.max(240, Math.round(rect.width || canvasEl.clientWidth || 800)), Math.max(180, Math.round(rect.height || canvasEl.clientHeight || 420)), transition || "none", (ctx, cw, ch, dpr) => renderer.render(ctx, getData(), getState(), { w: cw, h: ch, dpr }, getPal(), hoverHit));
      };
      canvasEl.addEventListener("mousemove", (ev) => {
        if (h.isDragging && h.isDragging()) return;
        const rect = canvasEl.getBoundingClientRect(), ptr = { x: ev.clientX, y: ev.clientY };
        if (dockCtrl && dockCtrl.shouldFreeze(ptr, () => { hoverHit = null; if (h.onHoverChange) h.onHoverChange(null); paint("hover"); })) return;
        const hit = renderer.hitTest(ev.clientX - rect.left, ev.clientY - rect.top, getState()), changed = hitKey(hoverHit) !== hitKey(hit);
        hoverHit = hit;
        canvasEl.style.cursor = hit ? "pointer" : (h.defaultCursor || "default");
        if (changed) { if (h.onHoverChange) h.onHoverChange(hit); paint("hover"); }
        if (hit) showHover(hit, canvasEl, plateId, ptr, false); else if (dockCtrl) dockCtrl.scheduleHide(220);
      });
      canvasEl.addEventListener("mouseleave", () => { if (hoverHit) { hoverHit = null; if (h.onHoverChange) h.onHoverChange(null); paint("hover"); } if (dockCtrl) dockCtrl.scheduleHide(160); });
      canvasEl.addEventListener("click", (ev) => {
        if (h.suppressClick && h.suppressClick()) return;
        const rect = canvasEl.getBoundingClientRect(), hit = renderer.hitTest(ev.clientX - rect.left, ev.clientY - rect.top, getState());
        if (!hit) return;
        renderer.onClick(hit, getState());
        if (h.onClick) h.onClick(hit, { x: ev.clientX, y: ev.clientY });
      });
      const entry = { plateId, paint, renderer };
      mountedPlates.set(plateId, entry);
      return entry;
    }
    const paintPlate = (id, tr) => { const p = mountedPlates.get(id); if (p) p.paint(tr || "none"); };

    // ── Band 2: System-Boundary Blueprint + Flush Package Hover-Strip ───────
    const archEl = $("band-architecture");
    let archFilterSlot = null, pkgStripEl = null, wallFilterSlot = null;
    const syncPkgChipStates = () => { if (!pkgStripEl) return; pkgStripEl.querySelectorAll(".pkg-chip").forEach((c) => { const pid = c.getAttribute("data-pkg-id"); c.classList.toggle("is-selected", pid === state.selectedPackageId); c.classList.toggle("is-hovered", pid === state.hoveredPackageId); }); };
    function setSelectedPackage(pkgId) {
      state.selectedPackageId = state.selectedPackageId === pkgId ? null : pkgId;
      const chip = state.selectedPackageId ? `<span class="active-filter-chip">Filtered: ${esc(state.selectedPackageId)} <button type="button" data-clear-pkg aria-label="Clear package filter">&times;</button></span>` : "";
      if (archFilterSlot) archFilterSlot.innerHTML = chip;
      if (wallFilterSlot) wallFilterSlot.innerHTML = chip;
      syncPkgChipStates();
      repaintAllCanvases("layout");
    }
    if (archEl) {
      const pkgChipsHtml = packages.map((p) => { const ml = matHex(p.maturity, false), md = matHex(p.maturity, true); return `<button type="button" class="pkg-chip" data-pkg-id="${esc(p.id)}"><span class="dot" data-col-l="${ml}" data-col-d="${md}" style="background:${isDark() ? md : ml}"></span><span>${esc(p.name || p.id)}</span><span class="pkg-chip-loc">${fmtNum(p.sourceLoc)} LOC</span></button>`; }).join("");
      archEl.innerHTML = `<div class="band-head"><div><div class="band-kicker">02 · Runtime &amp; Packaging Topology</div><h2 class="band-title" id="h-architecture">System-Boundary &amp; Interface-Port Blueprint</h2><p class="band-sub">Proportional package boundaries, interface ports, internal export strata, and cross-boundary piercings. Hover any package or seam; click to cross-filter Bands 2–5.</p></div><div class="band-controls"><span id="arch-filter-slot"></span><span class="prov-tag is-measured"><span class="prov-dot"></span>${packages.length} packages · ${seams.length} seams</span></div></div><div class="dossier-plate"><div class="dossier-stage stage-arch"><canvas id="canvas-arch"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span class="legend-item"><span class="legend-line" style="color:var(--accent)"></span>Declared Seam</span><span class="legend-item"><span class="legend-line is-dashed" style="color:var(--ok)"></span>Clean Piercing</span><span class="legend-item"><span class="legend-line is-dashed" style="color:var(--danger)"></span>Private Piercing</span><span class="legend-item"><span class="legend-line" style="color:var(--text-muted)"></span>External Engine</span><span class="legend-item"><span class="note-num" style="width:15px;height:15px;font-size:9px">1</span>Review Pins</span></div><span>Hover packages, seams, or chips · Click package to filter</span></div><div class="pkg-hover-strip" id="pkg-hover-strip">${pkgChipsHtml}</div></div>`;
      archFilterSlot = $("arch-filter-slot"); pkgStripEl = $("pkg-hover-strip");
      archEl.addEventListener("click", (ev) => { if (ev.target.closest("[data-clear-pkg]")) return setSelectedPackage(null); const chip = ev.target.closest(".pkg-chip"); if (chip) setSelectedPackage(chip.getAttribute("data-pkg-id")); });
      bindPlateCanvas("arch_blueprint", $("canvas-arch"), () => dossier, () => ({ selectedPackageId: state.selectedPackageId, hoveredPackageId: state.hoveredPackageId, showReviewLens: state.showReviewLens, hoveredAnnotationId: state.hoveredAnnotationId }), {
        onHoverChange: (hit) => {
          const pid = hit && hit.type === "package" && hit.pkg ? hit.pkg.id : null;
          if (state.hoveredPackageId !== pid) { state.hoveredPackageId = pid; syncPkgChipStates(); }
          if (hit && hit.type === "annotation" && hit.annotation) highlightMarginNote(hit.annotation.id, false);
          else if (!state.hoveredAnnotationId) highlightMarginNote(null, false);
        },
        onClick: (hit) => { const pid = resolveHitPkgId(hit); if (pid) return setSelectedPackage(pid); const f = resolveHitFile(hit); if (f) openReader(f.path, hit.annotation && hit.annotation.lineRange ? hit.annotation.lineRange[0] : 1); },
      });
    }

    // ── Band 3: Complexity Contour Terrain + Tufte Right-Margin Sidenotes ───
    const complexityEl = $("band-complexity");
    let visibleNoteCount = annotations.length;
    const renderMarginaliaCount = () => { if (marginaliaCount) marginaliaCount.textContent = `Review Sidenotes (${visibleNoteCount}/${annotations.length})${state.showReviewLens ? "" : " · Lens Off"}`; };
    function highlightMarginNote(annId, shouldScroll) {
      if (!marginaliaCol) return;
      let linked = null;
      marginaliaCol.querySelectorAll(".margin-note").forEach((el) => { const m = !!annId && el.getAttribute("data-ann-id") === annId; el.classList.toggle("is-linked", m); if (m) linked = el; });
      if (shouldScroll && linked && typeof linked.offsetTop === "number") {
        const top = linked.offsetTop - ((marginaliaHead && marginaliaHead.offsetHeight) || 56) - 6, bot = linked.offsetTop + (linked.offsetHeight || 96), cur = marginaliaCol.scrollTop || 0, vh = marginaliaCol.clientHeight || 500;
        if (top < cur) marginaliaCol.scrollTop = Math.max(0, top); else if (bot > cur + vh) marginaliaCol.scrollTop = Math.max(0, bot - vh + 8);
      }
    }
    function renderMarginalia() {
      if (!marginaliaList || !postureRow) return;
      const present = [], counts = new Map();
      annotations.forEach((a) => { if (a && a.posture) { if (!present.includes(a.posture)) present.push(a.posture); counts.set(a.posture, (counts.get(a.posture) || 0) + 1); } });
      postureRow.innerHTML = `<button type="button" class="dossier-pill${state.postureFilter === "all" ? " is-active" : ""}" data-posture="all">All (${annotations.length})</button>` +
        present.map((p) => `<button type="button" class="dossier-pill${state.postureFilter === p ? " is-active" : ""}" data-posture="${esc(p)}">${esc(postureMeta(p).label)} (${counts.get(p) || 0})</button>`).join("");
      const entries = annotations.map((ann, idx) => ({ ann, num: idx + 1 })).filter(({ ann }) => ann && (state.postureFilter === "all" || ann.posture === state.postureFilter));
      visibleNoteCount = entries.length;
      renderMarginaliaCount();
      if (!entries.length) { marginaliaList.innerHTML = `<div class="marginalia-empty">${annotations.length ? "No notes match this posture filter." : "No spatial review annotations recorded for this snapshot."}</div>`; return; }
      marginaliaList.innerHTML = entries.map(({ ann, num }) => {
        const pm = postureMeta(ann.posture), tgts = Array.isArray(ann.targets) ? ann.targets : [], lineStart = ann.lineRange && Number(ann.lineRange[0]) > 0 ? Number(ann.lineRange[0]) : 1;
        const primary = tgts.find((p) => filesByPath.has(p)) || tgts[0] || "";
        const filesHtml = tgts.slice(0, 4).map((tp) => `<button type="button" class="file-link" data-preview-path="${esc(tp)}" data-open-path="${esc(tp)}" data-preview-line="${lineStart}" data-open-line="${lineStart}" data-ann-id="${esc(ann.id)}">${esc(tp)}${lineStart > 1 ? `:${lineStart}` : ""}</button>`).join("") + (tgts.length > 4 ? `<span style="font-size:11px;color:var(--text-muted);align-self:center">+${tgts.length - 4} more</span>` : "");
        return `<article class="margin-note${state.hoveredAnnotationId === ann.id ? " is-linked" : ""}" data-ann-id="${esc(ann.id)}" data-ann-num="${num}" data-primary-path="${esc(primary)}" data-primary-line="${lineStart}"><div class="margin-note-top"><span class="note-num">${num}</span><span class="note-title">${fmtInline(ann.title)}</span><span class="note-posture tone-${pm.tone}">${esc(pm.label)}</span><span class="prov-tag is-${esc(ann.provenance || "heuristic")}"><span class="prov-dot"></span>${esc(ann.provenance || "heuristic")}</span></div>${ann.observation ? `<p class="margin-note-body">${fmtInline(ann.observation)}</p>` : ""}${ann.whyItMatters ? `<p class="margin-note-why">${fmtInline(ann.whyItMatters)}</p>` : ""}${filesHtml ? `<div class="margin-note-files">${filesHtml}</div>` : ""}</article>`;
      }).join("");
    }
    if (complexityEl) {
      complexityEl.innerHTML = `<div class="band-head"><div><div class="band-kicker">03 · Structural Complexity &amp; Spatial Review Lens</div><h2 class="band-title" id="h-complexity">Complexity Contour Terrain &amp; Sidenotes</h2><p class="band-sub">Pure structural reality (coupling vs. mass over a 2D KDE contour field) paired with unevenly distributed review notes only where contours warrant attention.</p></div><div class="band-controls"><button type="button" class="dossier-pill is-active" data-terrain-roles="authored">Authored Only</button><button type="button" class="dossier-pill" data-terrain-roles="all">All Roles</button><button type="button" class="dossier-pill is-active" id="terrain-lens-pill">Review Lens: On</button></div></div><div class="terrain-split"><div><div class="dossier-stage stage-terrain"><canvas id="canvas-terrain"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>● Exported</span><span>□ Unexported</span><span>◇ Wrapper</span><span>△ Plugin</span><span>Color = File Family</span><span>Contours = Density</span><span>①–${Math.max(1, annotations.length)} = Review Lens</span></div><span>Hover any glyph or halo</span></div></div><aside class="marginalia-col" id="marginalia-col"><div class="marginalia-head" id="marginalia-head"><div class="marginalia-head-row"><span class="marginalia-count" id="marginalia-count"></span><span class="prov-tag ${overlay ? "is-curated" : "is-heuristic"}"><span class="prov-dot"></span>${overlay ? "Curated + Heuristic" : "Heuristic"}</span></div><div class="posture-filter-row" id="posture-filter-row"></div></div><div id="marginalia-list"></div></aside></div>`;
      marginaliaCol = $("marginalia-col"); marginaliaHead = $("marginalia-head"); marginaliaList = $("marginalia-list"); marginaliaCount = $("marginalia-count"); postureRow = $("posture-filter-row"); terrainLensPill = $("terrain-lens-pill");
      renderMarginalia();
      complexityEl.addEventListener("click", (ev) => {
        if (ev.target.closest("#terrain-lens-pill")) return setReviewLens(!state.showReviewLens);
        const rBtn = ev.target.closest("[data-terrain-roles]"); if (rBtn) { state.includeAllRoles = rBtn.getAttribute("data-terrain-roles") === "all"; complexityEl.querySelectorAll("[data-terrain-roles]").forEach((b) => b.classList.toggle("is-active", b === rBtn)); return paintPlate("complexity_terrain", "layout"); }
        const pBtn = ev.target.closest("[data-posture]"); if (pBtn) { state.postureFilter = pBtn.getAttribute("data-posture"); renderMarginalia(); }
      });
      bindPlateCanvas("complexity_terrain", $("canvas-terrain"), () => dossier, () => ({ showReviewLens: state.showReviewLens, includeAllRoles: state.includeAllRoles, hoveredAnnotationId: state.hoveredAnnotationId, selectedPackageId: state.selectedPackageId }), {
        onHoverChange: (hit) => { const aid = hit && hit.annotation && state.showReviewLens ? hit.annotation.id : null; highlightMarginNote(aid, !!aid); },
        onClick: (hit) => { const f = resolveHitFile(hit); if (f) openReader(f.path, hit.annotation && hit.annotation.lineRange ? hit.annotation.lineRange[0] : 1); },
      });
    }

    // ── Band 4: Whole-Repo Object-Mnemonic Contact Sheet & Symbol-DNA Wall ──
    const anatomyEl = $("band-anatomy");
    let wallZoomPct = null, wallStage = null, wallDragging = false, wallDragMoved = false;
    function applyWallZoom(nextZoom, transition) {
      state.viewZoom = clamp(Math.round(nextZoom * 100) / 100, 1, 3.5);
      if (state.viewZoom <= 1.01) { state.panX = 0; state.panY = 0; }
      else if (wallStage) { const w = wallStage.clientWidth || 800, h = wallStage.clientHeight || 560; state.panX = clamp(state.panX, -w * (state.viewZoom - 1) * 0.52, w * (state.viewZoom - 1) * 0.52); state.panY = clamp(state.panY, -h * (state.viewZoom - 1) * 0.52, h * (state.viewZoom - 1) * 0.52); }
      if (wallZoomPct) wallZoomPct.textContent = `${Math.round(state.viewZoom * 100)}%`;
      paintPlate("mnemonic_wall", transition || "layout");
    }
    if (anatomyEl) {
      anatomyEl.innerHTML = `<div class="band-head"><div><div class="band-kicker">04 · Whole-Repo Contact Sheet &amp; Symbol-DNA Wall</div><h2 class="band-title" id="h-anatomy">Object-Mnemonic Contact Sheet</h2><p class="band-sub">Every file grouped by subsystem bay as live VizDoc specimens (folded paper for docs, schema cards for configs, symbol-DNA bars for code) plus 100% micro-tile strips.</p></div><div class="band-controls"><span id="wall-filter-slot"></span></div></div><div class="dossier-plate"><div class="plate-toolbar"><div class="plate-toolbar-group"><div class="axis-pills">${WALL_AXES.map((a) => `<button type="button" class="dossier-pill${state.colorAxis === a.id ? " is-active" : ""}" data-wall-axis="${a.id}">${esc(a.label)}</button>`).join("")}</div><select class="lod-select" id="wall-lod-sel" aria-label="VizDoc detail level"><option value="retina" selected>Retina</option><option value="ultra">Ultra</option><option value="sketch">Sketch</option></select></div><div class="plate-toolbar-group"><div class="zoom-ctl-group"><button type="button" id="wall-zoom-out" aria-label="Zoom out">&minus;</button><span id="wall-zoom-pct">100%</span><button type="button" id="wall-zoom-in" aria-label="Zoom in">+</button><button type="button" id="wall-zoom-reset">Reset</button></div><button type="button" class="dossier-pill${state.includeHarness ? " is-warn-active" : " is-off"}" data-wall-toggle="includeHarness">Harness (${fmtNum(kpis.harnessFiles)})</button><button type="button" class="dossier-pill${state.includeFixtures ? " is-warn-active" : " is-off"}" data-wall-toggle="includeFixtures">Fixtures (${fmtNum(kpis.fixtureFiles)})</button></div></div><div class="dossier-stage stage-wall" id="stage-wall"><canvas id="canvas-wall"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>Folded page = Doc</span><span>Dashed header = Config/Schema</span><span>DNA bar = Code symbols</span><span>⌘/Ctrl+Scroll zoom · Drag to pan</span></div><span>${fmtNum(files.length)} indexed files</span></div></div>`;
      wallFilterSlot = $("wall-filter-slot"); wallZoomPct = $("wall-zoom-pct"); wallStage = $("stage-wall");
      const wallCanvas = $("canvas-wall"), lodSel = $("wall-lod-sel");
      if (lodSel) lodSel.addEventListener("change", () => { state.lodMode = lodSel.value; paintPlate("mnemonic_wall", "layout"); });
      anatomyEl.addEventListener("click", (ev) => {
        if (ev.target.closest("[data-clear-pkg]")) return setSelectedPackage(null);
        const aBtn = ev.target.closest("[data-wall-axis]"); if (aBtn) { state.colorAxis = aBtn.getAttribute("data-wall-axis"); anatomyEl.querySelectorAll("[data-wall-axis]").forEach((b) => b.classList.toggle("is-active", b === aBtn)); return paintPlate("mnemonic_wall", "layout"); }
        const tBtn = ev.target.closest("[data-wall-toggle]"); if (tBtn) { const k = tBtn.getAttribute("data-wall-toggle"); state[k] = !state[k]; tBtn.classList.toggle("is-warn-active", state[k]); tBtn.classList.toggle("is-off", !state[k]); return paintPlate("mnemonic_wall", "layout"); }
        if (ev.target.closest("#wall-zoom-in")) return applyWallZoom(state.viewZoom + 0.35, "layout");
        if (ev.target.closest("#wall-zoom-out")) return applyWallZoom(state.viewZoom - 0.35, "layout");
        if (ev.target.closest("#wall-zoom-reset")) return applyWallZoom(1, "layout");
      });
      if (wallCanvas) {
        wallCanvas.addEventListener("wheel", (ev) => { if (!ev.ctrlKey && !ev.metaKey) return; ev.preventDefault(); applyWallZoom(state.viewZoom * (ev.deltaY < 0 ? 1.16 : 0.86), "none"); }, { passive: false });
        let dragX = 0, dragY = 0, startPanX = 0, startPanY = 0;
        wallCanvas.addEventListener("mousedown", (ev) => { if (ev.button !== 0 || state.viewZoom <= 1.01) return; wallDragging = true; wallDragMoved = false; dragX = ev.clientX; dragY = ev.clientY; startPanX = state.panX; startPanY = state.panY; if (wallStage) wallStage.classList.add("is-panning"); });
        window.addEventListener("mousemove", (ev) => {
          if (!wallDragging) return;
          const dx = ev.clientX - dragX, dy = ev.clientY - dragY, w = (wallStage && wallStage.clientWidth) || 800, h = (wallStage && wallStage.clientHeight) || 560;
          if (Math.hypot(dx, dy) > 4) wallDragMoved = true;
          state.panX = clamp(startPanX + dx, -w * (state.viewZoom - 1) * 0.52, w * (state.viewZoom - 1) * 0.52);
          state.panY = clamp(startPanY + dy, -h * (state.viewZoom - 1) * 0.52, h * (state.viewZoom - 1) * 0.52);
          paintPlate("mnemonic_wall", "none");
        });
        window.addEventListener("mouseup", () => { if (!wallDragging) return; wallDragging = false; if (wallStage) wallStage.classList.remove("is-panning"); if (wallDragMoved) setTimeout(() => { wallDragMoved = false; }, 0); });
      }
      bindPlateCanvas("mnemonic_wall", wallCanvas, () => ({ dossier, contentCache: plateContentCache, vizDocBudget: vizRegistry ? vizRegistry.budget : null }), () => ({ colorAxis: state.colorAxis, lodMode: state.lodMode, viewZoom: state.viewZoom, panX: state.panX, panY: state.panY, includeHarness: state.includeHarness, includeFixtures: state.includeFixtures, packageFilter: state.selectedPackageId || "", showReviewLens: state.showReviewLens, hoveredAnnotationId: state.hoveredAnnotationId }), {
        defaultCursor: "grab", isDragging: () => wallDragging, suppressClick: () => wallDragMoved,
        onClick: (hit) => { const f = resolveHitFile(hit); if (f) openReader(f.path, 1); },
      });
    }

    // ── Band 5: Bow-Tie Core-Periphery Gravity Well & Blast-Radius Loom ─────
    const depsEl = $("band-dependencies");
    let sccPillEl = null, watershedEl = null;
    const updateSccPill = () => { if (!sccPillEl) return; const s = computeLiveSccSummary(dossier, !!state.edgeLayers["doc-link"]); sccPillEl.textContent = s.label; sccPillEl.className = `scc-pill ${s.isClean ? "is-clean" : "is-warn"}`; };
    const updateWatershedReadout = (hit) => {
      if (!watershedEl) return;
      watershedEl.innerHTML = hit && hit.file
        ? `<span><strong>${esc(hit.file.name)}</strong> <span style="color:var(--text-muted)">${esc(hit.file.path)}</span></span><span class="readout-metrics"><span>↑ <strong>${fmtNum(hit.upstreamCount || 0)}</strong> upstream callers</span><span>↓ <strong>${fmtNum(hit.downstreamCount || 0)}</strong> downstream dependents (<strong>${fmtNum(hit.downstreamLoc || 0)}</strong> LOC)</span></span>`
        : `<span class="readout-hint">Hover any node to trace live upstream callers &amp; downstream blast radius · Click to open in VizDoc Reader</span><span class="readout-metrics"><span><strong>${fmtNum(kpis.codeEdges)}</strong> code edges</span><span><strong>${fmtNum((dossier.edges && dossier.edges.doc ? dossier.edges.doc.length : 0))}</strong> doc links</span></span>`;
    };
    if (depsEl) {
      depsEl.innerHTML = `<div class="band-head"><div><div class="band-kicker">05 · Core-Periphery Gravity Well &amp; Blast-Radius Loom</div><h2 class="band-title" id="h-dependencies">Bow-Tie Dependency Topology</h2><p class="band-sub">West consumers feed the central spine and East bedrock leaves; South holds isolated satellites. Toggle Doc Links on to see Markdown loops bloom in the nucleus.</p></div><div class="band-controls"><span class="scc-pill" id="scc-status-pill"></span></div></div><div class="dossier-plate"><div class="plate-toolbar"><div class="layer-pill-row">${EDGE_LAYERS.map((l) => `<button type="button" class="dossier-pill${state.edgeLayers[l.id] ? (l.id === "doc-link" ? " is-warn-active" : " is-active") : " is-off"}" data-edge-layer="${l.id}">${esc(l.label)}</button>`).join("")}</div><span style="font-size:11.5px;color:var(--text-muted)">Hover for live transitive watershed · Click to inspect</span></div><div class="dossier-stage stage-bowtie"><canvas id="canvas-bowtie"></canvas></div><div class="watershed-readout" id="watershed-readout"></div></div>`;
      sccPillEl = $("scc-status-pill"); watershedEl = $("watershed-readout");
      updateSccPill(); updateWatershedReadout(null);
      depsEl.addEventListener("click", (ev) => {
        const lBtn = ev.target.closest("[data-edge-layer]"); if (!lBtn) return;
        const id = lBtn.getAttribute("data-edge-layer"); state.edgeLayers[id] = !state.edgeLayers[id];
        lBtn.classList.toggle(id === "doc-link" ? "is-warn-active" : "is-active", state.edgeLayers[id]); lBtn.classList.toggle("is-off", !state.edgeLayers[id]);
        updateSccPill(); paintPlate("bowtie_loom", "layout");
      });
      bindPlateCanvas("bowtie_loom", $("canvas-bowtie"), () => dossier, () => ({ layers: { ...state.edgeLayers }, packageFilter: state.selectedPackageId || "", focusedFileIdx: state.focusedFileIdx, showReviewLens: state.showReviewLens, hoveredAnnotationId: state.hoveredAnnotationId }), {
        onHoverChange: (hit) => updateWatershedReadout(hit), onClick: (hit) => { const f = resolveHitFile(hit); if (f) openReader(f.path, 1); },
      });
    }

    // ── Band 6: Evolution CodeRiver + Folded-Paper VizDoc Docs Contact Strip ─
    const evolutionEl = $("band-evolution");
    let riverCanvas = null, riverPainter = null, riverReadout = null, lastRiverRes = null, docsStripEl = null;
    function updateRiverReadout(hit) {
      if (!riverReadout) return;
      const gh = dossier.gitHistory || {}, authors = Array.isArray(gh.authors) ? gh.authors : [], ms = Array.isArray(gh.milestones) ? gh.milestones : [];
      riverReadout.innerHTML = hit && hit.structuredTip
        ? `<span><strong>${esc(hit.structuredTip.label)}</strong> · ${fmtNum(hit.structuredTip.total)} commits</span><span class="readout-metrics">${(hit.structuredTip.rows || []).slice(0, 4).map((r) => `<span><strong>${esc(r.label)}</strong> ${fmtNum(r.value)} (${r.pct}%)</span>`).join("") || '<span class="readout-hint">No commits in slice</span>'}</span>`
        : `<span>Authors: ${authors.slice(0, 3).map((a) => `<strong>${esc(a.name)}</strong> ${a.sharePct}%`).join(" · ") || "No author data"}</span><span class="readout-hint">${ms.length} milestone${ms.length === 1 ? "" : "s"} · Hover streamgraph for slice breakdown</span>`;
    }
    function paintRiver(transition) {
      const renderFn = CR && (CR.renderCodeRiver || CR.renderRiver);
      if (!riverCanvas || !riverPainter || typeof renderFn !== "function") return;
      const gh = dossier.gitHistory || {}, riv = gh.river || {}, labels = Array.isArray(riv.labels) ? riv.labels : [];
      const series = (Array.isArray(riv.series) ? riv.series : []).map((s) => ({ id: s.id, label: s.name || s.label || s.id, color: safeColor(s.colorLight || s.color), dark: safeColor(s.colorDark || s.dark || s.colorLight), values: Array.isArray(s.values) ? s.values : [] }));
      const rect = riverCanvas.getBoundingClientRect(), w = Math.max(260, Math.round(rect.width || riverCanvas.clientWidth || 720)), h = Math.max(200, Math.round(rect.height || riverCanvas.clientHeight || 280));
      const firstTs = Number(gh.firstCommitTs || 0), span = Math.max(1, Number(gh.lastCommitTs || firstTs + 1) - firstTs), maxIdx = Math.max(0, labels.length - 1);
      const milestones = (Array.isArray(gh.milestones) ? gh.milestones : []).slice(0, 10).map((m) => ({ idx: clamp(Math.round(((Number(m.ts || firstTs) - firstTs) / span) * maxIdx), 0, maxIdx), label: shortMilestone(m.title || m.sha), kind: m.kind === "pr-merge" ? "milestone" : "peak" }));
      lastRiverRes = riverPainter(w, h, transition || "none", (ctx, cw, ch) => renderFn(ctx, { x: 0, y: 0, w: cw, h: ch }, {
        labels, series, mode: state.riverMode, unit: "commits", pal: getPal(),
        padL: 56, padR: 24, padT: milestones.length ? 38 : 34, padB: 32, padding: { left: 56, right: 24, top: 34, bottom: 32 },
        hoverBucket: state.riverHoverBucket, hoverSeries: state.riverHoverSeries, labelValueMode: "sum", overlays: milestones.length ? { milestones } : null,
      }));
    }
    function paintDocThumbs() {
      if (!docsStripEl || !VZ || !VZ.renderFitStrip) return;
      const pal = getPal();
      docsStripEl.querySelectorAll("canvas.doc-thumb-canvas").forEach((cv) => {
        const p = cv.getAttribute("data-doc-path"), cw = Number(cv.getAttribute("data-cw")) || 110, ch = Number(cv.getAttribute("data-ch")) || 150;
        const f = filesByPath.get(p) || { i: -1, path: p, name: p.split("/").pop(), family: "markdown", role: "doc", loc: 0 }, d = docsByPath.get(p);
        const raw = (contentLoader && contentLoader.getCached(p)) || plateContentCache.get(p) || null;
        const text = raw != null ? raw : [`# ${(d && d.title) || f.name}`, ...((d && d.headings) || []).slice(0, 10).map((hd) => `${"#".repeat(clamp(hd.level || 2, 1, 3))} ${hd.text}`), f.lead || ""].filter(Boolean).join("\n");
        const dl = vizRegistry ? vizRegistry.getDisplayList(makeDocDesc(f), text) : VZ.buildDisplayList(makeDocDesc(f), text);
        VZ.renderFitStrip(cv, dl, pal, activeLodPolicy, { width: cw, height: ch, accentColor: fileAccent(f), registry: vizRegistry, ftTag: "MD", symCount: (d && d.headings ? d.headings.length : 0) });
      });
    }
    if (evolutionEl) {
      const gh = dossier.gitHistory || {}, footerOk = docsCatalog.filter((d) => d.hasGuidelinesFooter).length, staleCount = docsCatalog.reduce((a, d) => a + ((d.staleFindings && d.staleFindings.length) || 0), 0);
      const rankedDocs = docsCatalog.map((d) => ({ d, prom: (Number(d.inLinks) || 0) * 40 + (Number(d.loc) || 0) })).sort((a, b) => b.prom - a.prom || String(a.d.path).localeCompare(String(b.d.path)));
      const minP = rankedDocs.length ? rankedDocs[rankedDocs.length - 1].prom : 0, maxP = rankedDocs.length ? rankedDocs[0].prom : 1;
      const docCardsHtml = rankedDocs.map(({ d, prom }) => {
        const s = Math.sqrt(clamp(maxP > minP ? (prom - minP) / (maxP - minP) : 0.5, 0, 1)), cw = Math.round(96 + s * 52), ch = Math.round(132 + s * 72), isStale = !!(d.staleFindings && d.staleFindings.length);
        return `<button type="button" class="doc-thumb-card${isStale ? " is-stale" : ""}" data-preview-path="${esc(d.path)}" data-open-path="${esc(d.path)}"><canvas class="doc-thumb-canvas" data-doc-path="${esc(d.path)}" data-cw="${cw}" data-ch="${ch}" width="${cw}" height="${ch}" style="width:${cw}px;height:${ch}px"></canvas>${isStale ? `<span class="doc-drift-tick" title="${esc(`${d.staleFindings.length} stale claim(s)`)}"></span>` : ""}<span class="doc-thumb-meta" style="max-width:${Math.max(cw, 118)}px"><strong>${esc(d.title || d.path.split("/").pop())}</strong><span>${fmtNum(d.loc)}L · ${d.inLinks || 0} in</span></span></button>`;
      }).join("");
      evolutionEl.innerHTML = `<div class="band-head"><div><div class="band-kicker">06 · Temporal Evolution &amp; Living Documentation</div><h2 class="band-title" id="h-evolution">Commit Cadence &amp; Visual Docs Contact Strip</h2><p class="band-sub">Subsystem activity streamgraph across git history, paired with folded-paper VizDoc thumbnails scaled by incoming link prominence and length.</p></div><div class="band-controls"><span class="prov-tag is-measured"><span class="prov-dot"></span>${fmtNum(gh.totalCommits)} commits · ${docsCatalog.length} docs</span></div></div><div class="dossier-plate"><div class="plate-toolbar"><div class="river-mode-row">${RIVER_MODES.map((m) => `<button type="button" class="dossier-pill${state.riverMode === m ? " is-active" : ""}" data-river-mode="${m}">${esc(m[0].toUpperCase() + m.slice(1))}</button>`).join("")}</div><span style="font-size:11.5px;color:var(--text-muted)">${fmtNum(gh.totalCommits)} commits · ${esc(gh.bucketUnit || "bucket")} buckets</span></div><div class="dossier-stage stage-river"><canvas id="canvas-river"></canvas></div><div class="river-hover-readout" id="river-hover-readout"></div></div><div class="docs-contact-head"><h3>Folded-Paper Documentation Contact Strip (${docsCatalog.length})</h3><div class="band-controls"><span class="prov-tag is-measured"><span class="prov-dot"></span>${footerOk}/${docsCatalog.length} guidelines footer</span><span class="sem-chip ${staleCount > 0 ? "tone-warn" : "tone-ok"}">${staleCount > 0 ? `${staleCount} stale finding${staleCount === 1 ? "" : "s"}` : "0 stale findings"}</span></div></div><div class="docs-contact-strip" id="docs-contact-strip">${docCardsHtml || '<span style="font-size:12px;color:var(--text-muted)">No Markdown documentation cataloged.</span>'}</div>`;
      riverCanvas = $("canvas-river"); riverReadout = $("river-hover-readout"); docsStripEl = $("docs-contact-strip");
      riverPainter = riverCanvas ? createStagePainter(riverCanvas) : null;
      updateRiverReadout(null);
      evolutionEl.addEventListener("click", (ev) => { const b = ev.target.closest("[data-river-mode]"); if (!b) return; state.riverMode = b.getAttribute("data-river-mode"); evolutionEl.querySelectorAll("[data-river-mode]").forEach((x) => x.classList.toggle("is-active", x === b)); paintRiver("layout"); });
      if (riverCanvas) {
        riverCanvas.addEventListener("mousemove", (ev) => {
          if (!lastRiverRes) return;
          const rect = riverCanvas.getBoundingClientRect(), hit = lastRiverRes.hitTest(ev.clientX - rect.left, ev.clientY - rect.top), nb = hit ? hit.bucketIdx : null, ns = hit ? hit.seriesIdx : null;
          if (nb !== state.riverHoverBucket || ns !== state.riverHoverSeries) { state.riverHoverBucket = nb; state.riverHoverSeries = ns; updateRiverReadout(hit); paintRiver("hover"); }
          if (hit) showHover(hit, riverCanvas, "code_river", { x: ev.clientX, y: ev.clientY }, false); else if (dockCtrl) dockCtrl.scheduleHide(180);
        });
        riverCanvas.addEventListener("mouseleave", () => { state.riverHoverBucket = null; state.riverHoverSeries = null; updateRiverReadout(null); paintRiver("hover"); if (dockCtrl) dockCtrl.scheduleHide(160); });
      }
    }

    // ── Unified Hover-First DOM Preview Delegator & Click-to-Read ───────────
    const pageEl = $("dossier-page"), footerEl = $("dossier-footer");
    let activeDomTrigger = null;
    function bindDomHoverPreview() {
      if (!pageEl) return;
      function activateDomTrigger(trig, ptr) {
        activeDomTrigger = trig;
        const stage = trig.closest(".dossier-band") || pageEl, plateId = stage.id || "dossier-dom", prefSide = trig.closest(".marginalia-col") ? "left" : null;
        const pPath = trig.getAttribute("data-preview-path");
        if (pPath) {
          const f = filesByPath.get(pPath), aid = trig.getAttribute("data-ann-id") || (trig.closest(".margin-note") && trig.closest(".margin-note").getAttribute("data-ann-id"));
          if (aid && state.hoveredAnnotationId !== aid) { state.hoveredAnnotationId = aid; highlightMarginNote(aid, false); paintPlate("complexity_terrain", "hover"); paintPlate("arch_blueprint", "hover"); }
          if (f) { const ae = aid ? annById.get(aid) : null; showHover({ id: `dom:${pPath}`, type: "file", file: f, line: Number(trig.getAttribute("data-preview-line") || 1), note: trig.getAttribute("data-preview-note") || "", annotation: ae ? ae.ann : null, annIndex: ae ? ae.num : null }, stage, plateId, ptr, false, prefSide); }
          return;
        }
        if (trig.classList.contains("pkg-chip")) {
          const pid = trig.getAttribute("data-pkg-id"), pkg = pkgById.get(pid);
          if (pkg) { state.hoveredPackageId = pid; syncPkgChipStates(); paintPlate("arch_blueprint", "hover"); const ep = (pkg.entrypoints || []).find((p) => filesByPath.has(p)); showHover({ id: `chip:${pid}`, type: "package", pkg, file: ep ? filesByPath.get(ep) : null }, stage, "band-architecture", ptr, false); }
          return;
        }
        if (trig.classList.contains("margin-note")) {
          const aid = trig.getAttribute("data-ann-id"), ae = annById.get(aid);
          if (ae) { state.hoveredAnnotationId = aid; highlightMarginNote(aid, false); paintPlate("complexity_terrain", "hover"); paintPlate("arch_blueprint", "hover"); showHover({ id: `note:${aid}`, type: "annotation", annotation: ae.ann, annIndex: ae.num, file: filesByPath.get(trig.getAttribute("data-primary-path") || "") || null, line: Number(trig.getAttribute("data-primary-line") || 1) }, stage, "band-complexity", ptr, false, "left"); }
          return;
        }
        const sKey = trig.getAttribute("data-preview-summary"), sum = sKey && summaryPreviews.get(sKey);
        if (sum) showHover({ id: `sum:${sKey}`, tooltipSpec: sum.spec, file: sum.file || null }, stage, plateId, ptr, false);
      }
      pageEl.addEventListener("mouseover", (ev) => {
        if (!ev.target || typeof ev.target.closest !== "function") return;
        const trig = ev.target.closest("[data-preview-path], [data-preview-summary], .pkg-chip, .margin-note");
        if (!trig || trig === activeDomTrigger) return;
        const ptr = { x: ev.clientX, y: ev.clientY };
        if (dockCtrl && dockCtrl.shouldFreeze(ptr, () => activateDomTrigger(trig, ptr))) return;
        activateDomTrigger(trig, ptr);
      });
      pageEl.addEventListener("mouseout", (ev) => {
        if (!activeDomTrigger) return;
        const rel = ev.relatedTarget;
        if (rel && typeof activeDomTrigger.contains === "function" && activeDomTrigger.contains(rel)) return;
        const prev = activeDomTrigger; activeDomTrigger = null;
        if (prev.classList.contains("pkg-chip") && !(rel && rel.closest && rel.closest(".pkg-chip"))) { state.hoveredPackageId = null; syncPkgChipStates(); paintPlate("arch_blueprint", "hover"); }
        const prevNote = prev.closest && prev.closest(".margin-note");
        if (prevNote && !(rel && rel.closest && rel.closest(".margin-note") === prevNote)) { state.hoveredAnnotationId = null; highlightMarginNote(null, false); paintPlate("complexity_terrain", "hover"); paintPlate("arch_blueprint", "hover"); }
        if (dockCtrl) dockCtrl.scheduleHide(180);
      });
      pageEl.addEventListener("click", (ev) => {
        if (!ev.target || typeof ev.target.closest !== "function") return;
        const b = ev.target.closest("[data-open-path], [data-preview-path]");
        if (!b || b.classList.contains("pkg-chip")) return;
        const p = b.getAttribute("data-open-path") || b.getAttribute("data-preview-path");
        if (p) openReader(p, Number(b.getAttribute("data-open-line") || b.getAttribute("data-preview-line") || 1));
      });
    }
    bindDomHoverPreview();

    if (footerEl) {
      const prof = dossier.profile || {};
      footerEl.innerHTML = `<span>Schema <code>${esc(dossier.schema || "vizz.dossier/1")}</code> · Profile: <strong>${esc(prof.name || prof.id || "generic")}</strong> · Generated ${esc(dossier.generatedAt || "")}</span><span>Hover-first orientation powered by <code>@vizz/web-kit</code> · Press <span class="kbd-hint">⌘K</span> or <span class="kbd-hint">/</span> to jump to any symbol</span>`;
    }

    // ── Background Content Warming + Global Repaint & Resize Lifecycle ──────
    if (contentLoader && typeof contentLoader.warmEmbedded === "function") {
      const targets = [], add = (p) => { if (p && !targets.includes(p)) targets.push(p); };
      docsCatalog.forEach((d) => add(d.path));
      annotations.forEach((a) => (a.targets || []).slice(0, 2).forEach(add));
      files.slice().sort((a, b) => ((b.inCode || 0) * 8 + (b.loc || 0) * 0.1) - ((a.inCode || 0) * 8 + (a.loc || 0) * 0.1)).slice(0, 24).forEach((f) => add(f.path));
      contentLoader.warmEmbedded().then((arch) => {
        if (arch && typeof arch === "object") { for (const [k, v] of Object.entries(arch)) plateContentCache.set(k, v); paintPlate("mnemonic_wall", "none"); paintDocThumbs(); }
        else Promise.all(targets.slice(0, 24).map((p) => contentLoader.getText(p).then((t) => { if (t != null) plateContentCache.set(p, t); }))).then(() => { paintPlate("mnemonic_wall", "none"); paintDocThumbs(); });
      });
    }

    function repaintAllCanvases(transition) {
      const attr = isDark() ? "data-col-d" : "data-col-l";
      if (pageEl) pageEl.querySelectorAll("[data-col-l]").forEach((el) => { el.style.background = el.getAttribute(attr); });
      mountedPlates.forEach((p) => p.paint(transition || "none"));
      paintRiver(transition || "none");
      paintDocThumbs();
      if (readerOpen && tileRibbon && readerFile) tileRibbon.setTheme(getPal(), fileAccent(readerFile));
    }

    let resizeTimer = null;
    const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { repaintAllCanvases("none"); if (tileRibbon) tileRibbon.resize(); }, 80); };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", () => { if (dockCtrl && dockCtrl.isVisible() && !dockCtrl.isPinned()) dockCtrl.hide(); }, { passive: true });
    if (typeof ResizeObserver === "function" && pageEl) new ResizeObserver(onResize).observe(pageEl);
    repaintAllCanvases("none");

    return { state, openReader, closeReader, openCmdk, closeCmdk, repaintAllCanvases, setSelectedPackage, setReviewLens };
  }

  const VizzDossierApp = { esc, safeColor, safeHref, buildSearchIndex, searchDossier, renderMarkdownHtml, renderSourceHtml, computeLiveSccSummary, mount };
  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierApp;
  if (typeof window !== "undefined") window.VizzDossierApp = VizzDossierApp;
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
