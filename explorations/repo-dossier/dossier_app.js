// One-Page Repository Orientation Dossier — Application Shell Runtime
//
// Zero-dependency UMD/CJS + browser module (`window.VizzDossierApp`) mounting all
// 7 orientation bands atop @vizz/web-kit (VizDoc, VizCanvas, TooltipDock,
// AtlasShell, CodeRiver, PlateRegistry) and VizzDossierPlates.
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
  const VERDICT_META = {
    essential: { label: "Essential", tone: "ok" }, "clean-piercing": { label: "Clean Piercing", tone: "accent" },
    mixed: { label: "Mixed", tone: "warn" }, transitional: { label: "Transitional", tone: "warn" }, accidental: { label: "Accidental", tone: "danger" },
  };
  const MATURITY_TONE = {
    "alpha-verified": "ok", production: "ok", beta: "ok", stable: "ok",
    "contract-only": "warn", prototype: "warn", drifting: "danger", unwired: "danger", sandbox: "muted",
  };
  const SEAM_TONE = { "declared-seam": "ok", "clean-piercing": "accent", "fuzzy-piercing": "warn", "private-piercing": "danger", external: "neutral" };
  const EDGE_LAYERS = [
    { id: "static-import", label: "Static Imports", defaultOn: true }, { id: "cjs-facade", label: "CJS Facades", defaultOn: true },
    { id: "browser-global", label: "Browser Globals", defaultOn: true }, { id: "build-seam", label: "Build Seams", defaultOn: true },
    { id: "doc-link", label: "Doc Links", defaultOn: false },
  ];
  const COLOR_LENSES = [
    { id: "family", label: "File Type" }, { id: "complexity", label: "Complexity" }, { id: "maturity", label: "Maturity" },
    { id: "role", label: "Role" }, { id: "coupling", label: "Coupling" }, { id: "recency", label: "Recency" },
  ];

  // ── Pure, Browserless-Testable Helpers ────────────────────────────────────

  const esc = (str) => String(str == null ? "" : str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const fmtInline = (str) => esc(str).replace(/`([^`\n]+)`/g, "<code>$1</code>").replace(/`/g, "");
  const shortMilestone = (title) => {
    const s = String(title || "");
    const m = /^Merge pull request #(\d+) from [^/]+\/(?:feat\/)?(.+)$/i.exec(s);
    if (m) return `PR #${m[1]} · ${m[2]}`;
    return s.length > 44 ? `${s.slice(0, 41)}…` : s;
  };
  const safeColor = (col, fallback) => {
    const fb = typeof fallback === "string" && RE_SAFE_COLOR.test(fallback.trim()) ? fallback.trim() : "#64748b";
    return typeof col === "string" && RE_SAFE_COLOR.test(col.trim()) ? col.trim() : fb;
  };
  const safeHref = (url) => (typeof url === "string" && /^https?:\/\/[^\s"'<>]+$/i.test(url.trim()) ? url.trim() : null);
  const fmtNum = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n)).toLocaleString("en-US") : "0");
  const verdictTone = (v) => (VERDICT_META[v] && VERDICT_META[v].tone) || "muted";
  const verdictLabel = (v) => (VERDICT_META[v] && VERDICT_META[v].label) || (v ? String(v) : "Unrated");
  const tipTone = (t) => (t === "ok" || t === "accent" || t === "warn" || t === "danger" ? t : "neutral");

  function buildSearchIndex(dossier) {
    const items = [];
    if (!dossier || typeof dossier !== "object") return items;
    const files = Array.isArray(dossier.files) ? dossier.files : [];
    const pathToIdx = new Map();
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
    if (!q) {
      return index.filter((it) => it.type === "file").sort((a, b) => (b.inCode || 0) - (a.inCode || 0) || (b.loc || 0) - (a.loc || 0) || a.path.localeCompare(b.path)).slice(0, cap);
    }
    const tokens = q.split(/\s+/).filter(Boolean), typeBonus = { file: 22, symbol: 16, heading: 8 }, scored = [];
    for (let i = 0; i < index.length; i++) {
      const it = index[i], hay = `${it.nameLo} ${it.pathLo} ${it.kindLo}`;
      if (!tokens.every((tk) => hay.includes(tk))) continue;
      let score = typeBonus[it.type] || 0;
      if (it.nameLo === q) score += 1000;
      else if (it.pathLo === q) score += 950;
      else if (it.nameLo.startsWith(q)) score += 620;
      else if (it.pathLo.endsWith("/" + q)) score += 560;
      else if (it.nameLo.includes(q)) {
        const pos = it.nameLo.indexOf(q);
        score += pos > 0 && /[_.\-/\s]/.test(it.nameLo[pos - 1]) ? 340 : 210;
      } else score += it.pathLo.includes(q) ? 140 : 90;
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
      if (/^>\s?/.test(trim)) {
        const ql = [];
        while (i < lines.length && /^>\s?/.test(lines[i].trim())) ql.push(lines[i++].trim().replace(/^>\s?/, ""));
        out.push(`<blockquote data-line="${ln}"><p>${formatInlineMd(ql.join(" "))}</p></blockquote>`); continue;
      }
      if (/^(?:[-*+]|\d+\.)\s+/.test(trim)) {
        const ord = /^\d+\.\s+/.test(trim), reIt = ord ? /^\d+\.\s+(.+)$/ : /^[-*+]\s+(.+)$/, lis = [];
        for (; i < lines.length; i++) { const m = reIt.exec(lines[i].trim()); if (!m) break; lis.push(`<li data-line="${i + 1}">${formatInlineMd(m[1])}</li>`); }
        out.push(`<${ord ? "ol" : "ul"} data-line="${ln}">${lis.join("")}</${ord ? "ol" : "ul"}>`); continue;
      }
      const pl = [];
      while (i < lines.length && lines[i].trim() && !/^(?:```|~~~|#{1,6}\s|>\s?|(?:[-*+]|\d+\.)\s|(?:-{3,}|\*{3,}|_{3,})$)/.test(lines[i].trim())) {
        if (lines[i].includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) break;
        pl.push(lines[i++].trim());
      }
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
    const raw = String(text == null ? "" : text).replace(/\r\n?/g, "\n"), lines = raw.split("\n");
    const target = Number(targetLine) > 0 ? Math.round(Number(targetLine)) : 0, doHi = raw.length <= 262144 && lines.length <= 5000;
    const rows = lines.map((line, i) => `<tr data-line="${i + 1}"${i + 1 === target ? ' class="src-row-target"' : ""}><td class="src-ln">${i + 1}</td><td class="src-code">${doHi ? highlightCodeLine(line, family) : (esc(line) || " ")}</td></tr>`);
    return `<div class="src-table-wrap"><table class="src-table"><tbody>${rows.join("")}</tbody></table></div>`;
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
    const PR = o.plateRegistry || global.PlateRegistry, VZ = o.vizDoc || global.VizDoc, CR = o.codeRiver || global.CodeRiver, DP = o.dossierPlates || global.VizzDossierPlates;

    const files = Array.isArray(dossier.files) ? dossier.files : [], packages = Array.isArray(dossier.packages) ? dossier.packages : [];
    const seams = Array.isArray(dossier.seams) ? dossier.seams : [], docsCatalog = Array.isArray(dossier.docsCatalog) ? dossier.docsCatalog : [];
    const overlay = dossier.overlay || null, repo = dossier.repo || {}, kpis = dossier.kpis || {};
    const filesByIdx = new Map(), filesByPath = new Map(), docsByPath = new Map(), pkgById = new Map();
    files.forEach((f, idx) => { filesByIdx.set(f.i != null ? f.i : idx, f); filesByPath.set(f.path, f); });
    docsCatalog.forEach((d) => docsByPath.set(d.path, d));
    packages.forEach((p) => pkgById.set(p.id, p));

    const searchIndex = buildSearchIndex(dossier), plateContentCache = new Map();
    const state = {
      selectedPackageId: null, complexityFilter: "all", colorLens: "family", includeHarness: false, includeFixtures: false,
      edgeLayers: Object.fromEntries(EDGE_LAYERS.map((l) => [l.id, l.defaultOn])),
      focusedFileIdx: null, riverMode: "silhouette", riverHoverBucket: null, riverHoverSeries: null,
    };

    const contentLoader = Shell && Shell.createContentLoader ? Shell.createContentLoader({ embeddedGzBase64: () => dossier.fileContentsGzB64 || "" }) : null;
    const vizRegistry = VZ && VZ.createRegistry ? VZ.createRegistry() : null;
    const activeLodPolicy = VZ && VZ.createLodPolicy ? VZ.createLodPolicy("retina") : null;
    const themeCtrl = Shell && Shell.createThemeController
      ? Shell.createThemeController({ doc: document, storageKey: "vizz-dossier-theme", defaultTheme: "light", onChange: () => repaintAllCanvases() })
      : null;
    const getPal = () => (themeCtrl ? themeCtrl.readPalette() : (Shell && Shell.DEFAULT_PALETTES && Shell.DEFAULT_PALETTES.light) || { isDark: false, text: "#1c1917", surface: "#ffffff", accent: "#2563eb", border: "#d6d3d1" });
    const isDark = () => (themeCtrl ? themeCtrl.isDark() : false);
    const fileAccent = (f) => safeColor(f && (isDark() ? (f.colorDark || f.colorLight) : (f.colorLight || f.colorDark)), getPal().accent);
    const makeDocDesc = (f) => {
      const kind = f.family === "markdown" || f.role === "doc" ? "doc" : (/^(?:json|yaml|toml)$/.test(f.family || "") ? "data" : "code");
      return { id: `dossier:${f.i}:${f.path}`, name: f.name, path: f.path, kind, cat: f.category || kind, ft: f.family, loc: f.loc, bytes: f.bytes, lead: f.lead || "" };
    };

    // ── Anchored Hover Panel (Level 2) ──────────────────────────────────────
    const hoverPanel = $("hover-panel"), htThumbCol = $("ht-thumb-col"), htThumbCanvas = $("ht-thumb-canvas"), htThumbCap = $("ht-thumb-cap");
    const htTitle = $("ht-title"), htPath = $("ht-path"), htMeta = $("ht-meta"), htActions = $("ht-actions"), htZoomBtn = $("ht-zoom-btn"), htUnpinBtn = $("ht-unpin-btn");
    let hoverFilePath = null, lastThumbKey = null, readerOpen = false;
    const dockCtrl = Shell && Shell.createDockController && hoverPanel
      ? Shell.createDockController({ tooltipDock: TD, panelEl: hoverPanel, handleEscape: false, dwellMs: 55, hideDelayMs: 240, leaveHideDelayMs: 160, onVisibilityChange: (v) => { if (!v) { hoverFilePath = null; lastThumbKey = null; } } })
      : null;

    const hitKey = (h) => (!h ? null : h.id != null ? String(h.id) : h.type === "package" && h.pkg ? `pkg:${h.pkg.id}` : h.type === "seam" && h.seam ? `seam:${h.seam.id}` : h.type === "file" && h.file ? `file:${h.file.i}` : null);
    const resolveHitPkgId = (h) => {
      const id = (h && h.pkg && h.pkg.id) || (h && (h.pkgId || h.packageId));
      return id && pkgById.has(id) ? id : null;
    };
    const resolveHitFile = (h) => {
      if (!h) return null;
      if (h.file && h.file.path) return h.file;
      if (h.type === "seam" && h.seam && Array.isArray(h.seam.files)) { for (const p of h.seam.files) if (filesByPath.has(p)) return filesByPath.get(p); }
      const idx = h.fileIdx != null ? h.fileIdx : h.idx;
      if (idx != null && filesByIdx.has(idx)) return filesByIdx.get(idx);
      return h.path && filesByPath.has(h.path) ? filesByPath.get(h.path) : null;
    };

    function buildTooltipPayload(hit) {
      if (hit.tooltipSpec || hit.spec) return VC && VC.renderTooltipSpec ? VC.renderTooltipSpec(hit.tooltipSpec || hit.spec) : { title: "", path: "", html: "" };
      if (hit.tip && typeof hit.tip === "object") return hit.tip;
      if (hit.type === "seam" && hit.seam && VC && VC.renderTooltipSpec) {
        const s = hit.seam;
        return VC.renderTooltipSpec({
          title: s.label || s.kind || "Cross-Boundary Seam", path: `${s.from} → ${s.to}`,
          badges: [{ label: s.classification || "seam", tone: tipTone(SEAM_TONE[s.classification]) }, { label: s.kind || "seam", tone: "neutral" }],
          rows: (s.files || []).slice(0, 4).map((p) => ({ label: "File", value: p })), note: s.detail || "",
        });
      }
      if (hit.type === "package" && hit.pkg && VC && VC.renderTooltipSpec) {
        const p = hit.pkg;
        return VC.renderTooltipSpec({
          title: p.name || p.id, path: p.dir || p.id,
          badges: [{ label: p.maturity || "unrated", tone: tipTone(MATURITY_TONE[p.maturity]) }, { label: verdictLabel(p.complexityBalance), tone: tipTone(verdictTone(p.complexityBalance)) }],
          kpis: [{ label: "Src LOC", value: fmtNum(p.sourceLoc) }, { label: "Test LOC", value: fmtNum(p.testLoc) }, { label: "Files", value: p.sourceFiles || 0 }, { label: "Ceremony", value: `${Number(p.ceremonyRatio || 0).toFixed(1)}×` }],
          note: p.summary || "",
        });
      }
      const f = resolveHitFile(hit);
      if (f && VC && VC.renderTooltipSpec) {
        return VC.renderTooltipSpec({
          title: f.name, path: f.path,
          badges: [{ label: f.family || f.role || "file", tone: "neutral" }, { label: verdictLabel(f.complexityBalance), tone: tipTone(verdictTone(f.complexityBalance)) }],
          kpis: [{ label: "LOC", value: fmtNum(f.loc) }, { label: "Syms", value: fmtNum(f.symbolCount) }, { label: "In", value: f.inCode || 0 }, { label: "Out", value: f.outCode || 0 }],
          note: f.lead || "",
        });
      }
      return { title: String(hit.label || hit.title || hit.id || ""), path: String(hit.path || ""), html: "" };
    }

    function renderHoverThumbnail(f) {
      if (!htThumbCol || !htThumbCanvas || !VZ || !VZ.renderFitStrip || !f) { if (htThumbCol) htThumbCol.classList.add("is-empty"); return; }
      htThumbCol.classList.remove("is-empty");
      const cached = contentLoader ? contentLoader.getCached(f.path) : null, key = `${f.i}:${isDark()}:${cached !== null ? 1 : 0}`;
      if (key !== lastThumbKey) {
        lastThumbKey = key;
        const dl = vizRegistry ? vizRegistry.getDisplayList(makeDocDesc(f), cached) : VZ.buildDisplayList(makeDocDesc(f), cached);
        VZ.renderFitStrip(htThumbCanvas, dl, getPal(), activeLodPolicy, { width: 128, height: 200, accentColor: fileAccent(f), registry: vizRegistry, ftTag: String(f.family || "CODE").toUpperCase(), symCount: f.symbolCount || 0 });
        if (htThumbCap) htThumbCap.textContent = `${String(f.family || "FILE").toUpperCase()} · ${fmtNum(f.loc)}L`;
      }
      if (cached === null && contentLoader) contentLoader.getText(f.path).then((txt) => { if (txt != null && hoverFilePath === f.path) { lastThumbKey = null; renderHoverThumbnail(f); } });
    }

    function showHover(hit, canvas, plateId, pointer, force) {
      if (!dockCtrl || readerOpen || ((dockCtrl.isPinned() || dockCtrl.isPanelHovered()) && !force)) return;
      if (!hit || !canvas) return dockCtrl.scheduleHide(220);
      const rendered = buildTooltipPayload(hit), f = resolveHitFile(hit);
      dockCtrl.show({
        hitId: hitKey(hit) || rendered.title, plateId, stageEl: canvas, pointer, force: !!force,
        onRender: () => {
          if (htTitle) htTitle.textContent = rendered.title || "";
          if (htPath) htPath.textContent = rendered.path || "";
          if (htMeta) htMeta.innerHTML = rendered.html || "";
          hoverFilePath = f ? f.path : null;
          if (htActions) htActions.classList.toggle("is-empty", !f);
          if (f) renderHoverThumbnail(f); else if (htThumbCol) htThumbCol.classList.add("is-empty");
        },
      });
    }

    if (htThumbCol) {
      htThumbCol.addEventListener("click", () => hoverFilePath && openReader(hoverFilePath, 1));
      htThumbCol.addEventListener("keydown", (ev) => { if ((ev.key === "Enter" || ev.key === " ") && hoverFilePath) { ev.preventDefault(); openReader(hoverFilePath, 1); } });
    }
    if (htZoomBtn) htZoomBtn.addEventListener("click", () => hoverFilePath && openReader(hoverFilePath, 1));
    if (htUnpinBtn) htUnpinBtn.addEventListener("click", () => dockCtrl && dockCtrl.hide());
    window.addEventListener("scroll", () => dockCtrl && !dockCtrl.isPinned() && dockCtrl.hide(), { passive: true });

    // ── Level 3: Full-Height VizDoc Reader ──────────────────────────────────
    const readerBg = $("reader-bg"), readerHead = $("reader-head"), readerRibbonMeta = $("reader-ribbon-meta");
    const readerRibbonHost = $("reader-ribbon-host"), readerMain = $("reader-main"), readerSide = $("reader-side");
    let tileRibbon = null, readerFile = null, readerTotalLines = 1;

    function syncRibbonWindow() {
      if (!tileRibbon || !readerMain || !readerTotalLines) return;
      const maxS = Math.max(1, readerMain.scrollHeight - readerMain.clientHeight);
      const fracTop = Math.max(0, Math.min(1, readerMain.scrollTop / maxS)), fracSpan = Math.max(0.05, Math.min(1, readerMain.clientHeight / Math.max(1, readerMain.scrollHeight)));
      const topLine = Math.max(1, Math.round(1 + fracTop * (readerTotalLines - 1)));
      tileRibbon.setLineWindow({ topLine, bottomLine: Math.min(readerTotalLines, Math.max(topLine + 1, Math.round(topLine + fracSpan * readerTotalLines))), totalLines: readerTotalLines });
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
      const doc = docsByPath.get(f.path), isMd = f.family === "markdown" || /\.md$/i.test(f.path);
      const outline = isMd && doc && doc.headings && doc.headings.length
        ? doc.headings.map((h) => `<button type="button" class="reader-outline-btn" data-jump-line="${h.line}" style="padding-left:${5 + Math.max(0, (h.level - 1) * 9)}px" title="${esc(h.text)}"><span class="ro-lbl">${esc(h.text)}</span><span class="kbd-hint ro-meta">L${h.line}</span></button>`).join("")
        : (f.symbols && f.symbols.length
            ? f.symbols.map((s) => `<button type="button" class="reader-outline-btn is-mono" data-jump-line="${s.l || 1}" title="${esc(s.n)} (${esc(s.k)} · L${s.l || 1})"><span class="ro-lbl">${esc(s.n)}</span><span class="kbd-hint ro-meta">${esc(s.k)} · L${s.l || 1}</span></button>`).join("")
            : `<div class="diag-detail">No parsed outline entries.</div>`);
      const allEdges = [...((dossier.edges && dossier.edges.code) || []), ...((dossier.edges && dossier.edges.doc) || [])];
      const callers = allEdges.filter((e) => e.t === f.i), deps = allEdges.filter((e) => e.f === f.i);
      const edgeBtns = (list, pick) => list.length
        ? list.slice(0, 40).map((e) => {
            const peer = filesByIdx.get(pick(e));
            if (!peer) return "";
            const tag = e.privatePiercing ? "private-piercing" : (e.k || "edge"), tone = e.privatePiercing ? "tone-danger" : (e.k === "doc-link" ? "tone-muted" : "tone-accent");
            return `<button type="button" class="reader-dep-btn" data-open-path="${esc(peer.path)}" title="${esc(peer.path)} (${esc(tag)})"><span class="ro-lbl">${esc(peer.name)}</span><span class="sem-chip ${tone} ro-meta">${esc(tag)}</span></button>`;
          }).join("")
        : `<div class="diag-detail">None in extracted graph.</div>`;
      readerSide.innerHTML = `<div class="reader-sec-block"><h4 class="reader-sec-hdr">${isMd ? "Document Outline" : "Symbol Outline"} (${isMd && doc ? doc.headings.length : (f.symbols || []).length})</h4><div class="reader-outline-list">${outline}</div></div><div class="reader-sec-block"><h4 class="reader-sec-hdr">Incoming Callers (${callers.length})</h4><div class="reader-dep-list">${edgeBtns(callers, (e) => e.f)}</div></div><div class="reader-sec-block"><h4 class="reader-sec-hdr">Outgoing Dependencies (${deps.length})</h4><div class="reader-dep-list">${edgeBtns(deps, (e) => e.t)}</div></div>`;
    }

    async function openReader(path, targetLine) {
      if (!readerBg || !readerMain || !path) return;
      const f = filesByPath.get(path) || { i: -1, path, name: path.split("/").pop() || path, family: /\.md$/i.test(path) ? "markdown" : "text", loc: 0, symbolCount: 0, symbols: [], inCode: 0, outCode: 0 };
      readerFile = f; readerOpen = true;
      if (dockCtrl) dockCtrl.hide();
      readerBg.classList.add("is-open");
      const accent = fileAccent(f);
      if (readerHead) {
        readerHead.innerHTML = `<div><div class="reader-title-row"><span class="reader-fam-pill"><span class="dot" style="background:${accent}"></span>${esc(f.family || f.role || "file")}</span><span class="reader-title">${esc(f.name)}</span>${f.complexityBalance ? `<span class="sem-chip tone-${verdictTone(f.complexityBalance)}">${esc(verdictLabel(f.complexityBalance))}</span>` : ""}</div><div class="reader-path">${esc(f.path)}</div></div><div class="reader-stats"><span class="reader-kpi"><strong>${fmtNum(f.loc)}</strong><span>LOC</span></span><span class="reader-kpi"><strong>${fmtNum(f.symbolCount || 0)}</strong><span>Syms</span></span><span class="reader-kpi"><strong>${f.inCode || 0}/${f.outCode || 0}</strong><span>In/Out</span></span><button type="button" class="btn reader-close" id="reader-close-btn">Close (ESC)</button></div>`;
        if ($("reader-close-btn")) $("reader-close-btn").addEventListener("click", closeReader);
      }
      renderReaderSidebar(f);
      readerMain.innerHTML = `<div class="diag-detail">Loading ${esc(f.path)}…</div>`;
      const rawText = contentLoader ? await contentLoader.getText(f.path) : null;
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
    if (readerSide) {
      readerSide.addEventListener("click", (ev) => {
        const jBtn = ev.target.closest("[data-jump-line]");
        if (jBtn) return scrollReaderToLine(Number(jBtn.getAttribute("data-jump-line")));
        const oBtn = ev.target.closest("[data-open-path]");
        if (oBtn) openReader(oBtn.getAttribute("data-open-path"), 1);
      });
    }

    // ── Command Palette (⌘K / /) ────────────────────────────────────────────
    const cmdkBg = $("cmdk-bg"), cmdkInput = $("cmdk-input"), cmdkStats = $("cmdk-stats"), cmdkResults = $("cmdk-results");
    let cmdkOpen = false, cmdkItems = [], cmdkSel = 0;

    function renderCmdk() {
      if (!cmdkResults || !cmdkInput) return;
      cmdkItems = searchDossier(searchIndex, cmdkInput.value, 45);
      cmdkSel = Math.min(cmdkSel, Math.max(0, cmdkItems.length - 1));
      if (cmdkStats) cmdkStats.innerHTML = `<span>${cmdkItems.length} match${cmdkItems.length === 1 ? "" : "es"} · ${fmtNum(files.length)} files · ${fmtNum(kpis.totalSymbols || 0)} symbols</span><span>↑↓ navigate · ↵ open</span>`;
      cmdkResults.innerHTML = cmdkItems.length
        ? cmdkItems.map((it, idx) => `<button type="button" class="cmdk-item${idx === cmdkSel ? " is-selected" : ""}" data-cmdk-idx="${idx}" role="option" aria-selected="${idx === cmdkSel}"><span class="cmdk-item-left"><span class="cmdk-kind-pill">${esc(it.type === "file" ? it.kind : `${it.type}:${it.kind}`)}</span><span class="cmdk-item-main"><span class="cmdk-item-title">${esc(it.name)}</span><span class="cmdk-item-sub">${esc(it.path)}</span></span></span><span class="cmdk-item-right">${it.type === "file" ? `${fmtNum(it.loc)} LOC` : `L${it.line}`}</span></button>`).join("")
        : `<div class="cmdk-stats">No matching files, symbols, or doc headings.</div>`;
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
    if (cmdkResults) cmdkResults.addEventListener("click", (ev) => { const b = ev.target.closest("[data-cmdk-idx]"); const c = b && cmdkItems[Number(b.getAttribute("data-cmdk-idx"))]; if (c) { closeCmdk(); openReader(c.path, c.line || 1); } });
    if (cmdkBg) cmdkBg.addEventListener("click", (ev) => { if (ev.target === cmdkBg) closeCmdk(); });
    document.addEventListener("keydown", (ev) => {
      const tag = ev.target && ev.target.tagName, typing = tag === "INPUT" || tag === "TEXTAREA" || (ev.target && ev.target.isContentEditable);
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") { ev.preventDefault(); cmdkOpen ? closeCmdk() : openCmdk(); }
      else if (!typing && ev.key === "/" && !cmdkOpen && !readerOpen) { ev.preventDefault(); openCmdk(); }
      else if (ev.key === "Escape") { if (cmdkOpen) closeCmdk(); else if (readerOpen) closeReader(); else if (dockCtrl && dockCtrl.isVisible()) dockCtrl.hide(); }
    });

    // ── Sticky Top Deck & Band 1: Executive Orientation Masthead ────────────
    const deckEl = $("dossier-deck");
    if (deckEl) {
      const mark = String(repo.name || "D").trim().charAt(0).toUpperCase() || "D";
      deckEl.innerHTML = `<div class="dossier-deck-inner"><div class="dossier-identity"><span class="dossier-mark" aria-hidden="true">${esc(mark)}</span><span class="dossier-repo-name">${esc(repo.fullName || repo.name || "Repository")}</span>${repo.headSha ? `<span class="dossier-sha-tag">${esc(repo.headSha)}</span>` : ""}</div><nav class="dossier-nav" aria-label="Dossier sections"><a class="dossier-nav-link" href="#band-overview">Overview</a><a class="dossier-nav-link" href="#band-architecture">Architecture</a><a class="dossier-nav-link" href="#band-complexity">Complexity</a><a class="dossier-nav-link" href="#band-anatomy">Anatomy</a><a class="dossier-nav-link" href="#band-dependencies">Dependencies</a><a class="dossier-nav-link" href="#band-evolution">Evolution</a></nav><div class="dossier-deck-actions"><button type="button" class="cmdk-trigger" id="cmdk-open-btn">Search <span class="kbd-hint">⌘K</span></button><button type="button" class="btn" id="theme-toggle-btn">Dark</button></div></div>`;
      if ($("cmdk-open-btn")) $("cmdk-open-btn").addEventListener("click", openCmdk);
      if ($("theme-toggle-btn") && themeCtrl) themeCtrl.bindToggleButton($("theme-toggle-btn"), { lightLabel: "Dark", darkLabel: "Light" });
    }

    const overviewEl = $("band-overview");
    if (overviewEl) {
      const deliveryMap = new Map();
      packages.forEach((p) => (Array.isArray(p.deliveryModes) && p.deliveryModes.length ? p.deliveryModes : [p.ecosystem || "package"]).forEach((m) => { if (!deliveryMap.has(m)) deliveryMap.set(m, []); deliveryMap.get(m).push(p.name || p.id); }));
      const deliveryHtml = Array.from(deliveryMap.entries()).slice(0, 6).map(([m, ns]) => `<div class="delivery-item"><span class="delivery-mode-name">${esc(m)}</span><span class="delivery-mode-detail">${esc(ns.join(", "))}</span></div>`).join("") || `<div class="delivery-item"><span class="delivery-mode-name">Source</span><span class="delivery-mode-detail">Standalone repository</span></div>`;
      const social = repo.social || {}, repoLink = safeHref(repo.url) ? `<span class="meta-datum"><a href="${esc(safeHref(repo.url))}" target="_blank" rel="noopener noreferrer">Repository ↗</a></span>` : "";
      const socialDatum = social.available ? `<span class="meta-datum">GitHub <strong>★ ${fmtNum(social.stars)}</strong> · ${fmtNum(social.forks)} forks · ${fmtNum(social.releases)} releases</span>` : `<span class="meta-datum">Social <strong>offline</strong> (${fmtNum(social.releases || 0)} tags)</span>`;
      const testRatio = kpis.authoredSourceLoc > 0 ? (kpis.testLoc / kpis.authoredSourceLoc).toFixed(2) : "0.00";
      const roles = Array.isArray(dossier.roles) ? dossier.roles : [], langs = Array.isArray(dossier.languages) ? dossier.languages : [];
      const authoredLangs = langs.filter((l) => Number(l.authoredLoc) > 0), excluded = langs.filter((l) => Number(l.authoredLoc) === 0 && (Number(l.harnessLoc) > 0 || Number(l.fixtureLoc) > 0));
      const excludedNote = excluded.length ? `Excluded from authored source: ${excluded.map((l) => `${l.label} (${l.harnessLoc > 0 ? `${fmtNum(l.harnessLoc)} harness` : `${fmtNum(l.fixtureLoc)} fixture`})`).join(", ")}` : "Authored source separated from tests, docs, fixtures, and harnesses.";

      const renderTrack = (items, getV, getL, getCL, getCD) => {
        const tot = items.reduce((a, x) => a + Math.max(0, Number(getV(x) || 0)), 0) || 1;
        const bar = items.map((x) => { const v = Math.max(0, Number(getV(x) || 0)); return v ? `<span class="comp-seg" data-col-l="${safeColor(getCL(x))}" data-col-d="${safeColor(getCD(x) || getCL(x))}" style="width:${((v / tot) * 100).toFixed(2)}%;background:${safeColor(getCL(x))}" title="${esc(getL(x))}: ${fmtNum(v)} LOC (${((v / tot) * 100).toFixed(1)}%)"></span>` : ""; }).join("");
        const leg = items.filter((x) => Number(getV(x) || 0) > 0).map((x) => `<span class="comp-legend-item"><span class="dot" data-col-l="${safeColor(getCL(x))}" data-col-d="${safeColor(getCD(x) || getCL(x))}" style="background:${safeColor(getCL(x))}"></span>${esc(getL(x))} <span class="muted">${fmtNum(getV(x))} (${((Number(getV(x)) / tot) * 100).toFixed(1)}%)</span></span>`).join("");
        return { bar, leg };
      };
      const roleTrack = renderTrack(roles, (r) => r.loc, (r) => r.label || r.id, (r) => r.colorLight, (r) => r.colorDark);
      const langTrack = renderTrack(authoredLangs, (l) => l.authoredLoc, (l) => l.label || l.family, (l) => l.colorLight, (l) => l.colorDark);
      const quickStartHtml = overlay && overlay.purpose && overlay.purpose.quickStart ? `<div class="matrix-note"><strong>Quick start:</strong> ${fmtInline(overlay.purpose.quickStart)}</div>` : "";
      const readingHtml = overlay && Array.isArray(overlay.readingPath) && overlay.readingPath.length
        ? `<div class="reading-strip"><div class="reading-strip-head"><span class="comp-title">Recommended Reading Order</span><span class="prov-tag is-curated"><span class="prov-dot"></span>Curated</span></div><div class="reading-grid">${overlay.readingPath.map((rp, i) => `<button type="button" class="reading-card" data-open-path="${esc(rp.path)}"><span class="reading-step-row"><span class="reading-step-num">${String(i + 1).padStart(2, "0")}</span><span class="reading-card-path">${esc(rp.path)}</span></span><span class="reading-card-title">${esc(rp.path.split("/").pop())}</span><span class="reading-card-why">${fmtInline(rp.why)}</span></button>`).join("")}</div></div>`
        : "";
      const highlightsHtml = overlay && Array.isArray(overlay.highlights) && overlay.highlights.length
        ? `<div class="highlights-grid">${overlay.highlights.map((h, i) => `<div class="highlight-card"><div class="highlight-top"><span class="highlight-dim">Key Finding ${i + 1}</span><span class="prov-tag is-curated"><span class="prov-dot"></span>Curated</span></div><div class="highlight-a">${fmtInline(h)}</div></div>`).join("")}</div>`
        : "";

      overviewEl.innerHTML = `<div class="masthead-grid"><div class="masthead-hero"><div><div class="masthead-eyebrow-row"><span class="band-kicker" id="h-overview">01 · Executive Orientation</span><span class="band-header-meta">${overlay ? `<span class="prov-tag is-curated"><span class="prov-dot"></span>Overlay @ ${esc(overlay.commit || "HEAD")}${overlay.commitsBehind > 0 ? ` (${overlay.commitsBehind} behind)` : ""}</span>` : `<span class="prov-tag is-measured"><span class="prov-dot"></span>Telemetry Only</span>`}</span></div><h1 class="masthead-title">${esc(repo.fullName || repo.name || "Repository Dossier")}</h1><p class="masthead-mission">${esc((overlay && overlay.purpose && overlay.purpose.summary) || repo.description || "Repository orientation telemetry extracted via fdu.")}</p>${quickStartHtml}</div><div class="masthead-meta-row"><span class="meta-datum">License <strong>${esc(repo.license || "Unknown")}</strong></span><span class="meta-datum">Branch <strong>${esc(repo.defaultBranch || "main")}</strong></span><span class="meta-datum">HEAD <strong>${esc(repo.headSha || "n/a")}</strong></span><span class="meta-datum"><strong>${fmtNum(kpis.commits)}</strong> commits · <strong>${fmtNum(kpis.authors)}</strong> author(s)</span><span class="meta-datum"><strong>${fmtNum(kpis.ciJobs)}</strong> CI jobs</span>${socialDatum}<span class="meta-datum">Beads <strong>${fmtNum(kpis.activeBeads)}</strong> active / ${fmtNum(kpis.closedBeads)} closed</span>${repoLink}</div></div><div class="masthead-aside"><div class="aside-panel"><h2 class="aside-panel-hdr">Delivery Modes</h2><div class="delivery-list">${deliveryHtml}</div></div><div class="aside-panel"><h2 class="aside-panel-hdr">Signal Provenance</h2><div class="provenance-legend"><div class="prov-legend-item"><span class="prov-tag is-measured"><span class="prov-dot"></span>Measured</span>Deterministic fdu, Git &amp; CI</div><div class="prov-legend-item"><span class="prov-tag is-heuristic"><span class="prov-dot"></span>Heuristic</span>Automated debt &amp; seam audits</div><div class="prov-legend-item"><span class="prov-tag is-curated"><span class="prov-dot"></span>Curated</span>Commit-stamped review overlay</div></div></div></div></div><div class="kpi-strip"><div class="kpi-cell"><span class="kpi-lbl">Authored Source</span><span class="kpi-val">${fmtNum(kpis.authoredSourceLoc)}</span><span class="kpi-sub">${fmtNum(kpis.authoredSourceFiles)} files · fdu LOC</span></div><div class="kpi-cell"><span class="kpi-lbl">Automated Tests</span><span class="kpi-val">${fmtNum(kpis.testLoc)}</span><span class="kpi-sub">${fmtNum(kpis.testFiles)} files · ${testRatio}× source</span></div><div class="kpi-cell"><span class="kpi-lbl">Documentation</span><span class="kpi-val">${fmtNum(kpis.docLoc)}</span><span class="kpi-sub">${fmtNum(kpis.docFiles)} files · ${docsCatalog.length} cataloged</span></div><div class="kpi-cell${kpis.harnessFiles > 0 ? " is-warn" : ""}"><span class="kpi-lbl">Generated Harness</span><span class="kpi-val">${fmtNum(kpis.harnessLoc)}</span><span class="kpi-sub">${fmtNum(kpis.harnessFiles)} harness · ${fmtNum(kpis.fixtureFiles)} fixture</span></div><div class="kpi-cell"><span class="kpi-lbl">Parsed Symbols</span><span class="kpi-val">${fmtNum(kpis.totalSymbols)}</span><span class="kpi-sub">${fmtNum(kpis.totalFiles)} files · ${fmtNum(kpis.totalLoc)} LOC</span></div><div class="kpi-cell ${Number(kpis.codeCycles) === 0 ? "is-ok" : "is-danger"}"><span class="kpi-lbl">Code Cycles</span><span class="kpi-val">${fmtNum(kpis.codeCycles)}</span><span class="kpi-sub">${Number(kpis.codeCycles) === 0 ? `Pure DAG · ${fmtNum(kpis.docLinkCycles)} doc loop(s)` : `${fmtNum(kpis.codeEdges)} code edges`}</span></div><div class="kpi-cell"><span class="kpi-lbl">Commits &amp; PRs</span><span class="kpi-val">${fmtNum(kpis.commits)}</span><span class="kpi-sub">${fmtNum(kpis.prMerges)} PR merges · ${fmtNum(kpis.authors)} author(s)</span></div><div class="kpi-cell"><span class="kpi-lbl">CI Jobs &amp; Beads</span><span class="kpi-val">${fmtNum(kpis.ciJobs)}</span><span class="kpi-sub">${fmtNum(kpis.activeBeads)} active · ${fmtNum(kpis.closedBeads)} closed</span></div></div><div class="comp-panel"><div class="comp-head"><span class="comp-title">Honest Whole-Repo Role &amp; Authored Language Composition</span><span class="prov-tag is-measured"><span class="prov-dot"></span>${esc(excludedNote)}</span></div><div class="comp-bars-grid"><div><div class="comp-track-label"><span>File Roles (100% of Repo)</span><span>${fmtNum(kpis.totalLoc)} LOC</span></div><div class="comp-bar">${roleTrack.bar}</div><div class="comp-legend">${roleTrack.leg}</div></div><div><div class="comp-track-label"><span>Authored Languages (Harness &amp; Fixtures Excluded)</span><span>${fmtNum(kpis.authoredSourceLoc)} LOC</span></div><div class="comp-bar">${langTrack.bar}</div><div class="comp-legend">${langTrack.leg}</div></div></div></div>${readingHtml}${highlightsHtml}`;
    }

    // ── Plate Registration & Shared Interactive Plate Host ──────────────────
    const plateReg = PR && PR.createPlateRegistry ? PR.createPlateRegistry() : null;
    if (plateReg && DP && typeof DP.registerDossierPlates === "function") DP.registerDossierPlates(plateReg, { VizCanvas: VC, VizDoc: VZ });
    const mountedPlates = [];

    function bindPlateCanvas(plateId, canvasEl, getData, getState, onClickHit) {
      if (!canvasEl || !plateReg || !PR || !PR.createPlateRenderer) return null;
      const def = plateReg.get(plateId);
      if (!def) return null;
      const renderer = PR.createPlateRenderer(def);
      let hoverHit = null;
      function paint() {
        const rect = canvasEl.getBoundingClientRect();
        const w = Math.max(240, Math.round(rect.width || canvasEl.clientWidth || 800)), h = Math.max(180, Math.round(rect.height || canvasEl.clientHeight || 420));
        const setup = VC && VC.setupHiDpiCanvas ? VC.setupHiDpiCanvas(canvasEl, w, h) : { ctx: canvasEl.getContext("2d"), w, h, dpr: 1 };
        if (setup && setup.ctx) renderer.render(setup.ctx, getData(), getState(), { w: setup.w, h: setup.h, dpr: setup.dpr }, getPal(), hoverHit);
      }
      canvasEl.addEventListener("mousemove", (ev) => {
        const rect = canvasEl.getBoundingClientRect(), ptr = { x: ev.clientX, y: ev.clientY };
        if (dockCtrl && dockCtrl.shouldFreeze(ptr, () => { hoverHit = null; paint(); })) return;
        const hit = renderer.hitTest(ev.clientX - rect.left, ev.clientY - rect.top, getState());
        const changed = hitKey(hoverHit) !== hitKey(hit);
        hoverHit = hit;
        canvasEl.style.cursor = hit ? "pointer" : "default";
        if (changed) paint();
        if (hit) showHover(hit, canvasEl, plateId, ptr, false); else if (dockCtrl) dockCtrl.scheduleHide(220);
      });
      canvasEl.addEventListener("mouseleave", () => { if (hoverHit) { hoverHit = null; paint(); } if (dockCtrl) dockCtrl.scheduleHide(160); });
      canvasEl.addEventListener("click", (ev) => {
        const rect = canvasEl.getBoundingClientRect(), hit = renderer.hitTest(ev.clientX - rect.left, ev.clientY - rect.top, getState());
        if (!hit) return;
        renderer.onClick(hit, getState());
        if (onClickHit) onClickHit(hit, { x: ev.clientX, y: ev.clientY });
      });
      const entry = { plateId, paint, renderer };
      mountedPlates.push(entry);
      return entry;
    }

    function setSelectedPackage(pkgId) {
      state.selectedPackageId = state.selectedPackageId === pkgId ? null : pkgId;
      renderArchChrome(); renderAnatomyFilterChip(); repaintAllCanvases();
    }

    // ── Band 2: Architecture Blueprint ──────────────────────────────────────
    const archEl = $("band-architecture");
    let archFilterSlot = null, pkgGridEl = null;
    function renderArchChrome() {
      if (archFilterSlot) archFilterSlot.innerHTML = state.selectedPackageId ? `<span class="active-filter-chip">Filtered: ${esc(state.selectedPackageId)} <button type="button" data-clear-pkg aria-label="Clear package filter">&times;</button></span>` : "";
      if (pkgGridEl) pkgGridEl.querySelectorAll(".pkg-card").forEach((c) => c.classList.toggle("is-selected", c.getAttribute("data-pkg-id") === state.selectedPackageId));
    }

    if (archEl) {
      const pkgCardsHtml = packages.map((p) => {
        const exp = Array.isArray(p.exportedFiles) ? p.exportedFiles.length : 0, unexp = Array.isArray(p.unexportedFiles) ? p.unexportedFiles.length : 0;
        const tot = Math.max(1, exp + unexp + (p.testFiles || 0)), sc = p.supplyChain || {};
        return `<button type="button" class="pkg-card" data-pkg-id="${esc(p.id)}"><div class="pkg-card-head"><span class="pkg-card-name">${esc(p.name)}</span><span class="pkg-card-dir">${esc(p.dir || ".")}${p.version ? ` · v${esc(p.version)}` : ""}${p.private ? " · private" : ""}</span></div><div class="pkg-card-metrics"><span><strong>${fmtNum(p.sourceFiles)}</strong> src (${fmtNum(p.sourceLoc)} LOC)</span><span><strong>${fmtNum(p.testFiles)}</strong> test (${fmtNum(p.testLoc)} LOC)</span>${p.ceremonyRatio > 0 ? `<span>ceremony <strong>${Number(p.ceremonyRatio).toFixed(1)}×</strong></span>` : ""}${sc.coolOff ? `<span>cool-off <strong>${esc(sc.coolOff)}</strong></span>` : ""}</div><div class="pkg-stratum-bar" title="Exported (${exp}), Unexported (${unexp}), Tests (${p.testFiles || 0})"><span style="width:${((exp / tot) * 100).toFixed(1)}%;background:var(--ok)"></span><span style="width:${((unexp / tot) * 100).toFixed(1)}%;background:var(--warn)"></span><span style="width:${(((p.testFiles || 0) / tot) * 100).toFixed(1)}%;background:var(--accent)"></span></div>${p.summary ? `<div class="pkg-card-summary">${esc(p.summary)}</div>` : ""}<div class="pkg-card-tags"><span class="sem-chip tone-${MATURITY_TONE[p.maturity] || "muted"}">${esc(p.maturity || "unrated")}</span><span class="sem-chip tone-${verdictTone(p.complexityBalance)}">${esc(verdictLabel(p.complexityBalance))}</span><span class="prov-tag is-${esc(p.provenance || "measured")}"><span class="prov-dot"></span>${esc(p.provenance || "measured")}</span></div></button>`;
      }).join("");
      archEl.innerHTML = `<div class="band-header"><div><div class="band-kicker">02 · Runtime &amp; Packaging Topology</div><h2 class="band-title" id="h-architecture">Package &amp; Boundary Architecture</h2><p class="band-sub">Packages, external engines, build hooks, and cross-boundary seams. Click any package node or card to filter Band 4 and Band 5.</p></div><div class="band-header-meta"><span id="arch-filter-slot"></span><span class="prov-tag is-measured"><span class="prov-dot"></span>${packages.length} packages · ${seams.length} seams</span></div></div><div class="dossier-plate"><div class="dossier-stage stage-arch"><canvas id="canvas-arch"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span class="legend-item"><span class="legend-line" style="background:var(--accent)"></span>Declared Seam</span><span class="legend-item"><span class="legend-line is-dashed" style="color:var(--ok)"></span>Clean Piercing</span><span class="legend-item"><span class="legend-line is-dashed" style="color:var(--danger)"></span>Private Piercing</span><span class="legend-item"><span class="legend-line" style="background:var(--text-muted)"></span>External Engine</span></div><span>Hover packages or seams · Click package to cross-filter</span></div></div><div class="pkg-summary-grid" id="pkg-summary-grid">${pkgCardsHtml}</div>`;
      archFilterSlot = $("arch-filter-slot"); pkgGridEl = $("pkg-summary-grid");
      archEl.addEventListener("click", (ev) => {
        if (ev.target.closest("[data-clear-pkg]")) return setSelectedPackage(null);
        const card = ev.target.closest(".pkg-card");
        if (card) setSelectedPackage(card.getAttribute("data-pkg-id"));
      });
      bindPlateCanvas("arch_blueprint", $("canvas-arch"), () => dossier, () => ({ selectedPackageId: state.selectedPackageId }), (hit) => {
        const pid = resolveHitPkgId(hit);
        if (pid) setSelectedPackage(pid); else { const f = resolveHitFile(hit); if (f) openReader(f.path, 1); }
      });
    }

    // ── Band 3: Complexity Balance, Maturity & Honest Debt ──────────────────
    const complexityEl = $("band-complexity"), matrixRows = [];
    const pickPaths = (pkg, id) => [...(Array.isArray(pkg.entrypoints) ? pkg.entrypoints : []), ...files.filter((f) => f.packageId === id && f.role === "authored-source").slice(0, 2).map((f) => f.path)].filter((v, i, a) => v && filesByPath.has(v) && a.indexOf(v) === i).slice(0, 3);
    if (overlay && Array.isArray(overlay.componentMaturity) && overlay.componentMaturity.length) {
      overlay.componentMaturity.forEach((cm) => {
        const pkg = pkgById.get(cm.id) || {};
        matrixRows.push({ name: pkg.name || cm.id, scope: cm.path || pkg.dir || cm.id, maturity: cm.rating || pkg.maturity || "unrated", verdict: cm.complexityBalance || pkg.complexityBalance || "mixed", sourceLoc: pkg.sourceLoc || 0, testLoc: pkg.testLoc || 0, summary: cm.summary || pkg.summary || "", evidence: cm.evidence || "", gaps: Array.isArray(cm.gaps) ? cm.gaps : [], paths: pickPaths(pkg, cm.id) });
      });
      (overlay.complexityAssessments || []).forEach((ca) => {
        if (!ca || !ca.path) return;
        const f = filesByPath.get(ca.path);
        matrixRows.push({ name: ca.path.split("/").pop(), scope: ca.path, maturity: (f && f.maturity) || "assessed", verdict: ca.verdict || "mixed", sourceLoc: f ? f.loc : 0, testLoc: 0, summary: ca.rationale || "", evidence: f ? `${fmtNum(f.loc)} LOC · in=${f.inCode} out=${f.outCode} · fi×fo=${f.tangleIndex}` : "", gaps: [], paths: [ca.path] });
      });
    } else {
      packages.forEach((pkg) => matrixRows.push({ name: pkg.name || pkg.id, scope: pkg.dir || pkg.id, maturity: pkg.maturity || "unrated", verdict: pkg.complexityBalance || "mixed", sourceLoc: pkg.sourceLoc || 0, testLoc: pkg.testLoc || 0, summary: pkg.summary || `${pkg.sourceFiles || 0} source files across ${pkg.ecosystem || "repo"} package.`, evidence: `${fmtNum(pkg.testFiles || 0)} test files (${fmtNum(pkg.testLoc || 0)} LOC)`, gaps: Array.isArray(pkg.gaps) ? pkg.gaps : [], paths: pickPaths(pkg, pkg.id) }));
    }

    const allDiagnostics = [
      ...(Array.isArray(dossier.diagnostics) ? dossier.diagnostics : []).map((d) => ({ severity: d.severity || "info", category: d.category || "audit", title: d.title || d.id, detail: d.detail || "", files: (Array.isArray(d.files) ? d.files : []).map((p) => ({ path: p, line: 1 })), provenance: d.provenance || "heuristic" })),
      ...((overlay && Array.isArray(overlay.caveats)) ? overlay.caveats : []).map((c) => ({ severity: c.severity || "warn", category: "curated-caveat", title: c.claim || "Curated Caveat", detail: "Curated architecture review caveat — click below to inspect exact line.", files: c.file ? [{ path: c.file, line: Number(c.line || 1) }] : [], provenance: "curated" })),
    ];
    const diagMatchesFilter = (d, flt) => {
      if (flt === "all") return true;
      for (const fp of d.files) { const f = filesByPath.get(fp.path); if (f && f.complexityBalance === flt) return true; }
      return (flt === "accidental" && ["overengineering", "ceremony", "boundary-integrity", "curated-caveat"].includes(d.category)) || (flt === "essential" && d.severity === "info");
    };

    function renderBand3() {
      if (!complexityEl) return;
      const filters = [{ id: "all", label: "All" }, { id: "essential", label: "Essential" }, { id: "clean-piercing", label: "Clean Piercing" }, { id: "mixed", label: "Mixed" }, { id: "transitional", label: "Transitional" }, { id: "accidental", label: "Accidental" }];
      const fRows = state.complexityFilter === "all" ? matrixRows : matrixRows.filter((r) => r.verdict === state.complexityFilter);
      const fDiags = allDiagnostics.filter((d) => diagMatchesFilter(d, state.complexityFilter));
      const sevCls = (s) => (s === "high" || s === "danger" ? "sev-danger" : s === "warn" ? "sev-warn" : s === "ok" ? "sev-ok" : "sev-info");
      const sevTone = (s) => (s === "high" || s === "danger" ? "danger" : s === "warn" ? "warn" : s === "ok" ? "ok" : "accent");
      complexityEl.innerHTML = `<div class="band-header"><div><div class="band-kicker">03 · Maturity, Complexity Balance &amp; Honest Debt</div><h2 class="band-title" id="h-complexity">Essential vs. Accidental Complexity &amp; Diagnostics</h2><p class="band-sub">Separates hard domain complexity and clean pragmatic piercings from unwired abstractions, ceremony ratios, private-helper imports, and doc drift.</p></div><div class="band-header-meta"><span class="prov-tag is-heuristic"><span class="prov-dot"></span>Heuristic Audit</span>${overlay ? `<span class="prov-tag is-curated"><span class="prov-dot"></span>Curated Verdicts</span>` : ""}</div></div><div class="filter-pill-bar">${filters.map((fl) => { const cnt = fl.id === "all" ? matrixRows.length : matrixRows.filter((r) => r.verdict === fl.id).length; return `<button type="button" class="dossier-pill${state.complexityFilter === fl.id ? " is-active" : ""}" data-complexity-filter="${fl.id}">${esc(fl.label)} (${cnt})</button>`; }).join("")}</div><div class="maturity-table-wrap"><table class="maturity-table"><thead><tr><th>Component / Module</th><th>Maturity</th><th>Complexity</th><th>Size &amp; Tests</th><th>Assessment, Evidence &amp; Gaps</th></tr></thead><tbody>${fRows.length ? fRows.map((r) => { const tot = Math.max(1, r.sourceLoc + r.testLoc); return `<tr><td class="comp-name-cell"><div class="comp-name-title">${esc(r.name)}</div><div class="path-chips-row">${r.paths.map((p) => `<button type="button" class="path-chip" data-open-path="${esc(p)}">${esc(p)}</button>`).join("") || `<span class="doc-row-path">${esc(r.scope)}</span>`}</div></td><td><span class="sem-chip tone-${MATURITY_TONE[r.maturity] || "muted"}">${esc(r.maturity)}</span></td><td><span class="sem-chip tone-${verdictTone(r.verdict)}">${esc(verdictLabel(r.verdict))}</span></td><td><div><strong>${fmtNum(r.sourceLoc)}</strong> src${r.testLoc > 0 ? ` · ${fmtNum(r.testLoc)} test` : ""}</div><div class="loc-micro-bar"><span style="width:${((r.sourceLoc / tot) * 100).toFixed(1)}%;background:var(--accent)"></span><span style="width:${((r.testLoc / tot) * 100).toFixed(1)}%;background:var(--ok)"></span></div></td><td><div>${fmtInline(r.summary)}</div>${r.evidence ? `<div class="matrix-note"><strong>Evidence:</strong> ${fmtInline(r.evidence)}</div>` : ""}${r.gaps.length ? `<div class="matrix-note"><strong>Gaps:</strong> ${fmtInline(r.gaps.join(" · "))}</div>` : ""}</td></tr>`; }).join("") : `<tr><td colspan="5">No components match this complexity filter.</td></tr>`}</tbody></table></div><div class="diagnostics-subhead"><h3>Automated Structural &amp; Honest Debt Diagnostics (${fDiags.length})</h3><span class="prov-tag is-heuristic"><span class="prov-dot"></span>Click any file pill to inspect exact lines</span></div><div class="diagnostics-grid">${fDiags.map((d) => `<article class="diag-card ${sevCls(d.severity)}"><div class="diag-card-top"><span class="diag-cat">${esc(d.category)}</span><span class="sem-chip tone-${sevTone(d.severity)}">${esc(d.severity)}</span></div><div class="diag-title">${fmtInline(d.title)}</div><div class="diag-detail">${fmtInline(d.detail)}</div><div class="diag-files-row">${d.files.slice(0, 6).map((fp) => `<button type="button" class="diag-file-btn" data-open-path="${esc(fp.path)}" data-open-line="${fp.line || 1}">${esc(fp.path)}${fp.line > 1 ? `:${fp.line}` : ""}</button>`).join("")}</div><div class="diag-card-foot"><span class="prov-tag is-${esc(d.provenance)}"><span class="prov-dot"></span>${esc(d.provenance)}</span></div></article>`).join("")}</div>`;
    }
    if (complexityEl) {
      renderBand3();
      complexityEl.addEventListener("click", (ev) => { const f = ev.target.closest("[data-complexity-filter]"); if (f) { state.complexityFilter = f.getAttribute("data-complexity-filter"); renderBand3(); } });
    }

    // ── Band 4: Codebase Anatomy Treemap ────────────────────────────────────
    const anatomyEl = $("band-anatomy");
    let anatomyFilterSlot = null;
    const renderAnatomyFilterChip = () => { if (anatomyFilterSlot) anatomyFilterSlot.innerHTML = state.selectedPackageId ? `<span class="active-filter-chip">Package: ${esc(state.selectedPackageId)} <button type="button" data-clear-pkg>&times;</button></span>` : ""; };
    if (anatomyEl) {
      anatomyEl.innerHTML = `<div class="band-header"><div><div class="band-kicker">04 · Codebase Anatomy &amp; Live VizDoc Thumbnails</div><h2 class="band-title" id="h-anatomy">Proportional Treemap Explorer</h2><p class="band-sub">Every repository file sized by LOC. Switch color lenses, toggle generated harnesses or fixtures, hover for a live VizDoc FitStrip, or click to read.</p></div><div class="band-header-meta"><span id="anatomy-filter-slot"></span></div></div><div class="dossier-plate"><div class="dossier-toolbar" id="anatomy-toolbar"><div class="dossier-toolbar-group">${COLOR_LENSES.map((l) => `<button type="button" class="dossier-pill${state.colorLens === l.id ? " is-active" : ""}" data-lens="${l.id}">${esc(l.label)}</button>`).join("")}</div><div class="dossier-toolbar-group"><button type="button" class="dossier-pill${state.includeHarness ? " is-warn-active" : " is-off"}" data-toggle="includeHarness">Harness (${fmtNum(kpis.harnessFiles)})</button><button type="button" class="dossier-pill${state.includeFixtures ? " is-warn-active" : " is-off"}" data-toggle="includeFixtures">Fixtures (${fmtNum(kpis.fixtureFiles)})</button></div></div><div class="dossier-stage stage-anatomy"><canvas id="canvas-anatomy"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>Hover any tile for Retina VizDoc FitStrip</span><span>·</span><span>Click tile or thumbnail for Level-3 Reader</span></div><span>${fmtNum(files.length)} indexed files</span></div></div>`;
      anatomyFilterSlot = $("anatomy-filter-slot");
      anatomyEl.addEventListener("click", (ev) => {
        if (ev.target.closest("[data-clear-pkg]")) return setSelectedPackage(null);
        const lBtn = ev.target.closest("[data-lens]");
        if (lBtn) { state.colorLens = lBtn.getAttribute("data-lens"); anatomyEl.querySelectorAll("[data-lens]").forEach((b) => b.classList.toggle("is-active", b === lBtn)); return repaintAllCanvases(); }
        const tBtn = ev.target.closest("[data-toggle]");
        if (tBtn) { const k = tBtn.getAttribute("data-toggle"); state[k] = !state[k]; tBtn.classList.toggle("is-warn-active", state[k]); tBtn.classList.toggle("is-off", !state[k]); repaintAllCanvases(); }
      });
      const anatPlate = bindPlateCanvas("anatomy_treemap", $("canvas-anatomy"), () => ({ dossier, contentCache: plateContentCache, vizDocBudget: vizRegistry ? vizRegistry.budget : null }), () => ({ lens: state.colorLens, includeHarness: state.includeHarness, includeFixtures: state.includeFixtures, packageFilter: state.selectedPackageId || "" }), (hit) => { const f = resolveHitFile(hit); if (f) openReader(f.path, 1); });
      if (contentLoader && contentLoader.warmEmbedded) contentLoader.warmEmbedded().then((arch) => { if (!arch || typeof arch !== "object") return; for (const [k, v] of Object.entries(arch)) plateContentCache.set(k, v); if (anatPlate) anatPlate.paint(); });
    }

    // ── Band 5: Multi-Layer Dependency Explorer ─────────────────────────────
    const depsEl = $("band-dependencies");
    let sccReadoutEl = null, depFocusSlot = null;
    const updateSccReadout = () => { if (!sccReadoutEl) return; const s = computeLiveSccSummary(dossier, !!state.edgeLayers["doc-link"]); sccReadoutEl.textContent = s.label; sccReadoutEl.className = `scc-readout ${s.isClean ? "is-clean" : "is-cyclic"}`; };
    const updateDepFocusUI = () => {
      if (depFocusSlot) { const f = state.focusedFileIdx != null ? filesByIdx.get(state.focusedFileIdx) : null; depFocusSlot.innerHTML = f ? `<span class="active-filter-chip">Focus: ${esc(f.name)} <button type="button" data-open-path="${esc(f.path)}">Read ↗</button><button type="button" data-clear-focus aria-label="Clear focus">&times;</button></span>` : ""; }
      if (depsEl) depsEl.querySelectorAll(".hub-chip").forEach((c) => c.classList.toggle("is-focused", Number(c.getAttribute("data-focus-idx")) === state.focusedFileIdx));
    };
    if (depsEl) {
      const topHubs = [], seenHub = new Set();
      ((dossier.complexityAudit && dossier.complexityAudit.tangleHotspots) || []).forEach((h) => { const f = filesByPath.get(h.path); if (f && !seenHub.has(f.i)) { seenHub.add(f.i); topHubs.push(f); } });
      files.slice().sort((a, b) => (b.tangleIndex - a.tangleIndex) || (b.inCode - a.inCode)).forEach((f) => { if (topHubs.length < 12 && (f.inCode + f.outCode) > 0 && !seenHub.has(f.i)) { seenHub.add(f.i); topHubs.push(f); } });
      depsEl.innerHTML = `<div class="band-header"><div><div class="band-kicker">05 · Multi-Layer Coupling &amp; DAG Topology</div><h2 class="band-title" id="h-dependencies">Multi-Layer Dependency Explorer</h2><p class="band-sub">Toggle static imports, ESM facades, browser globals, build seams, and doc links independently to verify code-only acyclicity.</p></div><div class="band-header-meta"><span class="scc-readout" id="scc-readout"></span></div></div><div class="dossier-plate"><div class="dossier-toolbar"><div class="dossier-toolbar-group">${EDGE_LAYERS.map((l) => `<button type="button" class="dossier-pill${state.edgeLayers[l.id] ? (l.id === "doc-link" ? " is-warn-active" : " is-active") : " is-off"}" data-edge-layer="${l.id}">${esc(l.label)}</button>`).join("")}</div><div class="dossier-toolbar-group" id="dep-focus-slot"></div></div><div class="dossier-stage stage-deps"><canvas id="canvas-deps"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>${fmtNum(kpis.codeEdges)} code edges</span><span>·</span><span>${fmtNum(dossier.edges && dossier.edges.doc ? dossier.edges.doc.length : 0)} doc links</span></div><span>Hover for callers &amp; deps · Click node to pin ego network</span></div></div><div class="hubs-strip"><div class="hubs-strip-head"><span class="comp-title">Top Coupling Hubs &amp; Tangle Hotspots</span><span class="prov-tag is-measured"><span class="prov-dot"></span>Click to focus ego network</span></div><div class="hubs-list">${topHubs.map((f) => `<button type="button" class="hub-chip" data-focus-idx="${f.i}"><span class="hub-name">${esc(f.name)}</span><span class="hub-metric">in=${f.inCode} out=${f.outCode} fi×fo=${f.tangleIndex}</span></button>`).join("")}</div></div>`;
      sccReadoutEl = $("scc-readout"); depFocusSlot = $("dep-focus-slot"); updateSccReadout();
      depsEl.addEventListener("click", (ev) => {
        if (ev.target.closest("[data-clear-focus]")) { state.focusedFileIdx = null; updateDepFocusUI(); return repaintAllCanvases(); }
        const lBtn = ev.target.closest("[data-edge-layer]");
        if (lBtn) { const id = lBtn.getAttribute("data-edge-layer"); state.edgeLayers[id] = !state.edgeLayers[id]; lBtn.classList.toggle(id === "doc-link" ? "is-warn-active" : "is-active", state.edgeLayers[id]); lBtn.classList.toggle("is-off", !state.edgeLayers[id]); updateSccReadout(); return repaintAllCanvases(); }
        const hub = ev.target.closest("[data-focus-idx]");
        if (hub) { const idx = Number(hub.getAttribute("data-focus-idx")); state.focusedFileIdx = state.focusedFileIdx === idx ? null : idx; updateDepFocusUI(); repaintAllCanvases(); }
      });
      bindPlateCanvas("dep_explorer", $("canvas-deps"), () => dossier, () => ({ layers: { ...state.edgeLayers }, packageFilter: state.selectedPackageId || "", focusedFileIdx: state.focusedFileIdx }), (hit, ptr) => {
        const f = resolveHitFile(hit);
        if (!f) return;
        state.focusedFileIdx = state.focusedFileIdx === f.i ? null : f.i;
        updateDepFocusUI();
        if (dockCtrl) { showHover(hit, $("canvas-deps"), "dep_explorer", ptr, true); dockCtrl.setPinned(state.focusedFileIdx != null); }
        repaintAllCanvases();
      });
    }

    // ── Band 6: Evolution CodeRiver & Documentation Atlas ───────────────────
    const evolutionEl = $("band-evolution");
    let riverCanvas = null, lastRiverRes = null;
    function paintRiver() {
      const renderFn = CR && (CR.renderRiver || CR.renderCodeRiver);
      if (!riverCanvas || typeof renderFn !== "function") return;
      const gh = dossier.gitHistory || {}, riv = gh.river || {}, labels = Array.isArray(riv.labels) ? riv.labels : [];
      const series = (Array.isArray(riv.series) ? riv.series : []).map((s) => ({ id: s.id, label: s.name || s.label || s.id, color: safeColor(s.colorLight || s.color), dark: safeColor(s.colorDark || s.dark || s.colorLight), values: Array.isArray(s.values) ? s.values : [] }));
      const rect = riverCanvas.getBoundingClientRect(), w = Math.max(260, Math.round(rect.width || riverCanvas.clientWidth || 640)), h = Math.max(200, Math.round(rect.height || riverCanvas.clientHeight || 320));
      const setup = VC && VC.setupHiDpiCanvas ? VC.setupHiDpiCanvas(riverCanvas, w, h) : { ctx: riverCanvas.getContext("2d"), w, h };
      if (!setup || !setup.ctx) return;
      const firstTs = Number(gh.firstCommitTs || 0), span = Math.max(1, Number(gh.lastCommitTs || firstTs + 1) - firstTs), maxIdx = Math.max(0, labels.length - 1);
      const milestones = (Array.isArray(gh.milestones) ? gh.milestones : []).slice(0, 10).map((m) => ({ idx: Math.max(0, Math.min(maxIdx, Math.round(((Number(m.ts || firstTs) - firstTs) / span) * maxIdx))), label: shortMilestone(m.title || m.sha), kind: m.kind === "pr-merge" ? "milestone" : "peak" }));
      lastRiverRes = renderFn(setup.ctx, { x: 34, y: 0, w: Math.max(200, setup.w - 56), h: setup.h }, { labels, series, mode: state.riverMode, unit: "commits", pal: getPal(), hoverBucket: state.riverHoverBucket, hoverSeries: state.riverHoverSeries, labelValueMode: "sum", overlays: milestones.length ? { milestones } : null });
    }
    if (evolutionEl) {
      const gh = dossier.gitHistory || {}, authors = Array.isArray(gh.authors) ? gh.authors : [], aCols = ["#2563eb", "#0d9488", "#d97706", "#7c3aed", "#dc2626"], footerOk = docsCatalog.filter((d) => d.hasGuidelinesFooter).length;
      evolutionEl.innerHTML = `<div class="band-header"><div><div class="band-kicker">06 · Temporal Evolution &amp; Documentation Lifecycle</div><h2 class="band-title" id="h-evolution">Commit Cadence &amp; Documentation Atlas</h2><p class="band-sub">Subsystem activity streamgraph, contributor concentration, PR milestones, and clickable Markdown catalog with staleness detection.</p></div></div><div class="evolution-grid"><div class="dossier-plate"><div class="dossier-toolbar"><div class="dossier-toolbar-group">${["silhouette", "stacked", "normalized"].map((m) => `<button type="button" class="dossier-pill${state.riverMode === m ? " is-active" : ""}" data-river-mode="${m}">${esc(m[0].toUpperCase() + m.slice(1))}</button>`).join("")}</div><span>${fmtNum(gh.totalCommits)} commits · ${esc(gh.bucketUnit || "bucket")} buckets</span></div><div class="dossier-stage stage-river"><canvas id="canvas-river"></canvas></div><div class="contrib-panel"><div class="contrib-bar">${authors.map((a, i) => `<span style="width:${Number(a.sharePct || 0).toFixed(1)}%;background:${aCols[i % aCols.length]}" title="${esc(a.name)}: ${fmtNum(a.commits)} commits (${a.sharePct}%)"></span>`).join("")}</div><div class="contrib-legend">${authors.slice(0, 6).map((a, i) => `<span class="comp-legend-item"><span class="dot" style="background:${aCols[i % aCols.length]}"></span>${esc(a.name)} <span class="muted">${fmtNum(a.commits)} (${a.sharePct}%)</span></span>`).join("")}</div><div class="milestone-strip">${(gh.milestones || []).slice(0, 8).map((m) => `<span class="milestone-pill" title="${esc(m.title)}"><strong>${esc(m.sha)}</strong>${esc(m.date || "")} · ${esc(shortMilestone(m.title))}</span>`).join("")}</div></div></div><div class="docs-atlas-card"><div class="docs-atlas-head"><h3>Documentation Atlas (${docsCatalog.length})</h3><span class="prov-tag is-measured"><span class="prov-dot"></span>${footerOk}/${docsCatalog.length} guidelines footer</span></div><div class="docs-table-wrap"><table class="docs-table"><thead><tr><th>Document</th><th>LOC</th><th>H#</th><th>In→Out</th><th>Lifecycle</th></tr></thead><tbody>${docsCatalog.map((d) => `<tr><td><button type="button" class="doc-row-btn" data-open-path="${esc(d.path)}"><span class="doc-row-title">${esc(d.title || d.path)}</span><span class="doc-row-path">${esc(d.path)}</span></button>${(d.staleFindings || []).map((sf) => `<button type="button" class="stale-flag" data-open-path="${esc(d.path)}" data-open-line="${sf.line || 1}">⚠ L${sf.line || 1}: ${fmtInline(sf.phrase || "stale claim")}</button>`).join("")}</td><td>${fmtNum(d.loc)}</td><td>${(d.headings || []).length}</td><td>${d.inLinks || 0}→${d.outLinks || 0}</td><td>${d.hasGuidelinesFooter ? `<span class="sem-chip tone-ok">✓ footer</span>` : `<span class="sem-chip tone-muted">no footer</span>`}</td></tr>`).join("")}</tbody></table></div></div></div>`;
      riverCanvas = $("canvas-river");
      evolutionEl.addEventListener("click", (ev) => { const b = ev.target.closest("[data-river-mode]"); if (b) { state.riverMode = b.getAttribute("data-river-mode"); evolutionEl.querySelectorAll("[data-river-mode]").forEach((x) => x.classList.toggle("is-active", x === b)); paintRiver(); } });
      if (riverCanvas) {
        riverCanvas.addEventListener("mousemove", (ev) => {
          if (!lastRiverRes) return;
          const rect = riverCanvas.getBoundingClientRect(), hit = lastRiverRes.hitTest(ev.clientX - rect.left, ev.clientY - rect.top);
          const nb = hit ? hit.bucketIdx : null, ns = hit ? hit.seriesIdx : null;
          if (nb !== state.riverHoverBucket || ns !== state.riverHoverSeries) { state.riverHoverBucket = nb; state.riverHoverSeries = ns; paintRiver(); }
          if (hit) showHover(hit, riverCanvas, "code_river", { x: ev.clientX, y: ev.clientY }, false); else if (dockCtrl) dockCtrl.scheduleHide(180);
        });
        riverCanvas.addEventListener("mouseleave", () => { state.riverHoverBucket = null; state.riverHoverSeries = null; paintRiver(); if (dockCtrl) dockCtrl.scheduleHide(160); });
      }
    }

    // ── Delegated Reader Open, Footer & Resize Lifecycle ────────────────────
    const pageEl = $("dossier-page"), footerEl = $("dossier-footer");
    if (pageEl) pageEl.addEventListener("click", (ev) => { const b = ev.target.closest("[data-open-path]"); if (b) openReader(b.getAttribute("data-open-path"), Number(b.getAttribute("data-open-line") || 1)); });
    if (footerEl) {
      const prof = dossier.profile || {};
      footerEl.innerHTML = `<span>Schema <code>${esc(dossier.schema || "vizz.dossier/1")}</code> · Profile: <strong>${esc(prof.name || prof.id || "generic")}</strong> · Generated ${esc(dossier.generatedAt || "")}</span><span>Zero-dependency offline bundle powered by <code>@vizz/web-kit</code> · Press <span class="kbd-hint">⌘K</span> or <span class="kbd-hint">/</span> to jump to any symbol</span>`;
    }

    function repaintAllCanvases() {
      if (overviewEl) {
        const attr = isDark() ? "data-col-d" : "data-col-l";
        overviewEl.querySelectorAll("[data-col-l]").forEach((el) => { el.style.background = el.getAttribute(attr); });
      }
      mountedPlates.forEach((p) => p.paint());
      paintRiver();
      if (readerOpen && tileRibbon && readerFile) tileRibbon.setTheme(getPal(), fileAccent(readerFile));
    }

    let resizeTimer = null;
    const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { repaintAllCanvases(); if (tileRibbon) tileRibbon.resize(); }, 80); };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", () => { if (dockCtrl && dockCtrl.isVisible() && !dockCtrl.isPinned()) dockCtrl.hide(); }, { passive: true });
    if (typeof ResizeObserver === "function" && pageEl) new ResizeObserver(onResize).observe(pageEl);
    repaintAllCanvases();

    return { state, openReader, closeReader, openCmdk, closeCmdk, repaintAllCanvases, setSelectedPackage };
  }

  const VizzDossierApp = { esc, buildSearchIndex, searchDossier, renderMarkdownHtml, renderSourceHtml, computeLiveSccSummary, mount };
  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierApp;
  if (typeof window !== "undefined") window.VizzDossierApp = VizzDossierApp;
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
