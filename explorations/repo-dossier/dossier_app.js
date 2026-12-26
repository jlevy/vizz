// One-Page Repository Orientation Dossier — Application Shell Runtime (Layer 3, Module D)
// Zero-dependency ES2020 UMD (`window.VizzDossierApp` / `module.exports`) mounting all 6 editorial
// bands atop @vizz/web-kit (VizDoc, VizCanvas, TooltipDock, CanvasMotion, AtlasShell, CodeRiver,
// PlateRegistry) and VizzDossierPlates.
((global) => {
  "use strict";

  const RE_HEX_FALLBACK = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
  let _localVizCanvas = null;
  if (typeof require === "function") {
    try {
      const vc = require("../../typescript/src/viz_canvas.js");
      if (vc && typeof vc === "object") _localVizCanvas = vc;
    } catch (_err) {
      // Standalone or bundled browser runtime without sibling Node require
    }
  }
  const getVizCanvas = () =>
    (global && global.VizCanvas && typeof global.VizCanvas === "object" && global.VizCanvas) ||
    (typeof window !== "undefined" && window.VizCanvas && typeof window.VizCanvas === "object" && window.VizCanvas) ||
    _localVizCanvas;

  const KW_SETS = {
    python: new Set(["def", "class", "return", "import", "from", "as", "if", "elif", "else", "for", "while", "in", "not", "and", "or", "try", "except", "finally", "with", "yield", "async", "await", "pass", "break", "continue", "raise", "lambda", "None", "True", "False"]),
    javascript: new Set(["function", "const", "let", "var", "return", "if", "else", "for", "while", "switch", "case", "break", "continue", "class", "extends", "new", "try", "catch", "finally", "throw", "async", "await", "import", "export", "from", "default", "typeof", "in", "of", "null", "true", "false", "this"]),
    typescript: new Set(["function", "const", "let", "var", "return", "if", "else", "for", "while", "class", "interface", "type", "enum", "export", "import", "from", "readonly", "extends", "implements", "as", "async", "await", "null", "true", "false", "unknown", "never", "void"]),
    rust: new Set(["fn", "pub", "struct", "enum", "impl", "trait", "let", "mut", "const", "use", "mod", "match", "if", "else", "for", "while", "loop", "return", "where", "async", "await", "crate", "self", "Self", "true", "false"]),
    shell: new Set(["if", "then", "else", "elif", "fi", "for", "do", "done", "while", "case", "esac", "function", "local", "export", "return", "exit", "set"]),
  };
  const FAMILY_SHORT_TAG = Object.freeze({
    javascript: "JS", typescript: "TS", python: "PY", markdown: "MD", rust: "RS",
    json: "JSON", toml: "TOML", yaml: "YAML", shell: "SH", css: "CSS",
    html: "HTML", lean: "LEAN", sql: "SQL", text: "TXT",
  });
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
  const RIVER_METRICS = [
    { id: "cumulative", label: "Cumulative LOC" },
    { id: "churn", label: "Commit Churn (Δ LOC)" },
  ];
  const DOC_THUMB_INITIAL_CAP = 32;
  const LANG_LEGEND_MAX = 7;
  const DELIVERY_MODE_LABELS = Object.freeze({
    cli: "CLI", "cli-binary": "CLI Binary", library: "Library", "local-server": "Local Server",
    "wheel/sdist": "Wheel/sdist", cjs: "CJS", esm: "ESM", "browser-umd": "Browser UMD",
    "css-tokens": "CSS Tokens", "js-package": "JS Package", "rust-lib": "Rust Lib",
    "rust-crate": "Rust Crate", "pyo3-extension": "PyO3 Extension", "host-plugin": "Host Plugin",
    "python-sidekick": "Python Sidekick", docs: "Docs", tooling: "Tooling", sandbox: "Sandbox",
    python: "Python", typescript: "TypeScript", rust: "Rust", plugin: "Plugin", package: "Package",
  });
  const DELIVERY_MODE_ORDER = Object.freeze([
    "cli", "cli-binary", "library", "local-server", "wheel/sdist", "pyo3-extension",
    "rust-lib", "rust-crate", "esm", "cjs", "browser-umd", "css-tokens", "js-package",
    "host-plugin", "python-sidekick", "tooling", "docs", "sandbox",
  ]);
  const FALLBACK_MATURITY = {
    light: { "alpha-verified": "#0277bd", production: "#157a4c", beta: "#00898f", "contract-only": "#c46d12", prototype: "#7c54c7", sandbox: "#5e7180", drifting: "#c93b2b", unwired: "#a83a6d", unknown: "#77808a" },
    dark: { "alpha-verified": "#5caef3", production: "#4cd48d", beta: "#2ecad0", "contract-only": "#f3a74d", prototype: "#b493f5", sandbox: "#95a8b8", drifting: "#f27468", unwired: "#ec7db0", unknown: "#9ea8b3" },
  };

  // ── Pure, Browserless-Testable Helpers ────────────────────────────────────

  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const fmtInline = (s) => esc(s).replace(/`([^`\n]+)`/g, "<code>$1</code>").replace(/`/g, "");
  const safeColor = (col, fb) => {
    const vc = getVizCanvas();
    if (vc && typeof vc.safeCssColor === "function") return vc.safeCssColor(col, fb);
    const d = typeof fb === "string" && RE_HEX_FALLBACK.test(fb.trim()) ? fb.trim() : "#64748b";
    return typeof col === "string" && RE_HEX_FALLBACK.test(col.trim()) ? col.trim() : d;
  };
  const safeHref = (url) => (typeof url === "string" && /^https?:\/\/[^\s"'<>]+$/i.test(url.trim()) ? url.trim() : null);
  const fmtNum = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n)).toLocaleString("en-US") : "0");
  const fmtCompactLoc = (n) => {
    const v = Math.max(0, Number(n) || 0);
    return v >= 10000 ? `${(v / 1000).toFixed(0)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v));
  };
  const pl = (n) => (Number(n) === 1 ? "" : "s");
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const displayLines = (f) => Number((f && (f.physicalLoc || f.loc)) || 0);
  const shortFamilyTag = (fam) => {
    const key = String(fam || "").trim().toLowerCase();
    return FAMILY_SHORT_TAG[key] || (key ? key.slice(0, 4).toUpperCase() : "CODE");
  };
  const shortPkgChipName = (pkg) => {
    const id = String((pkg && pkg.id) || "").toLowerCase();
    if (id === "metabrowser-atlas") return "Vizz Atlas Plugin";
    if (id === "metabrowser-vizdoc") return "VizDoc Plugin";
    const raw = String((pkg && (pkg.name || pkg.id)) || "");
    if (/^vizz repository & lean 4 atlas$/i.test(raw)) return "Vizz Atlas Plugin";
    if (/^vizdoc multi-scale ribbon$/i.test(raw)) return "VizDoc Plugin";
    const amp = raw.indexOf(" & ");
    if (amp >= 4) return raw.slice(0, amp).trim();
    return raw;
  };
  const tipTone = (t) => (t === "ok" || t === "accent" || t === "warn" || t === "danger" ? t : "neutral");
  const postureMeta = (p) => POSTURE_META[p] || { label: p ? String(p).replace(/-/g, " ") : "Note", tone: "muted" };
  const shortMilestone = (title) => {
    const s = String(title || "");
    const m = /^Merge pull request #(\d+) from [^/]+\/(?:feat\/)?(.+)$/i.exec(s);
    return m ? `PR #${m[1]} · ${m[2]}` : (s.length > 42 ? `${s.slice(0, 39)}…` : s);
  };
  const formatDeliveryModeLabel = (raw) => {
    const s = String(raw || "").trim();
    if (!s) return "Package";
    const key = s.toLowerCase();
    if (DELIVERY_MODE_LABELS[key]) return DELIVERY_MODE_LABELS[key];
    if (/[A-Z]/.test(s) || /\s/.test(s)) return s;
    return s.split(/[-_]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  };
  function buildDeliveryEntries(pkgs) {
    const list = Array.isArray(pkgs) ? pkgs : [];
    const groupedPkgs = [], modeMap = new Map();
    const orderIdx = (m) => { const idx = DELIVERY_MODE_ORDER.indexOf(String(m || "").toLowerCase()); return idx >= 0 ? idx : 99; };
    for (const p of list) {
      if (!p) continue;
      const pkgName = String(p.name || p.id || "package");
      const rawModes = Array.isArray(p.deliveryModes) && p.deliveryModes.length ? p.deliveryModes : [p.ecosystem || "package"];
      const seenMode = new Set(), uniqModes = [];
      for (const rm of rawModes) {
        const s = String(rm || "").trim(), k = s.toLowerCase();
        if (!s || seenMode.has(k)) continue;
        seenMode.add(k); uniqModes.push(s);
      }
      if (uniqModes.length >= 3) {
        uniqModes.sort((a, b) => orderIdx(a) - orderIdx(b) || a.localeCompare(b));
        groupedPkgs.push({ label: pkgName, value: uniqModes.map(formatDeliveryModeLabel).join(" · ") });
      } else {
        for (const m of uniqModes) {
          const ml = formatDeliveryModeLabel(m);
          if (!modeMap.has(ml)) modeMap.set(ml, []);
          const arr = modeMap.get(ml);
          if (!arr.includes(pkgName)) arr.push(pkgName);
        }
      }
    }
    const modeRows = Array.from(modeMap.entries()).map(([ml, ns]) => ({
      label: ml,
      value: ns.length > 4 ? `${ns.slice(0, 3).join(", ")} +${ns.length - 3} more` : ns.join(", "),
    }));
    return groupedPkgs.concat(modeRows).slice(0, 6);
  }
  function formatAuthorsSummary(authors) {
    const list = Array.isArray(authors) ? authors.filter((a) => a && (a.name || a.sharePct != null)) : [];
    if (!list.length) return "No author data";
    const head = list.slice(0, 4).map((a) => `<strong>${esc(String(a.name || "Unknown").trim() || "Unknown")}</strong> ${esc(a.sharePct)}%`).join(" · ");
    const rem = list.length - 4;
    return rem > 0 ? `${head} · <span class="readout-hint">+${rem} other${pl(rem)}</span>` : head;
  }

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
        const sName = String(sym.n), sKind = String(sym.k || "symbol"), lineStart = Math.max(1, Number(sym.l) || 1);
        const lineEnd = typeof sym.e === "number" && Number.isFinite(sym.e) ? Math.max(lineStart, Math.round(sym.e)) : lineStart;
        items.push({ type: "symbol", name: sName, kind: sKind, path, line: lineStart, lineEnd, fileIdx: idx, packageId: f.packageId || "", nameLo: sName.toLowerCase(), pathLo: path.toLowerCase(), kindLo: sKind.toLowerCase() });
      }
    }
    for (const d of Array.isArray(dossier.docsCatalog) ? dossier.docsCatalog : []) {
      if (!d || !d.path) continue;
      const path = String(d.path), fileIdx = pathToIdx.has(path) ? pathToIdx.get(path) : null;
      for (const h of Array.isArray(d.headings) ? d.headings : []) {
        if (!h || !h.text) continue;
        const hName = String(h.text), hLv = Math.max(1, Number(h.level) || 1), hKind = `h${hLv}`;
        items.push({ type: "heading", name: hName, kind: hKind, level: hLv, path, line: Math.max(1, Number(h.line) || 1), fileIdx, nameLo: hName.toLowerCase(), pathLo: path.toLowerCase(), kindLo: hKind });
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
      if (it.type === "symbol" && !it.name.startsWith("_")) score += 6;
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
    const RE_LIST_ITEM = /^([ \t]*)(?:([-*+])|(\d+)\.)\s+(.*)$/;
    const RE_BLOCK_START = /^(?:```|~~~|#{1,6}\s|>\s?|(?:-{3,}|\*{3,}|_{3,})$)/;
    const indentWidth = (ws) => String(ws || "").replace(/\t/g, "  ").length;

    function parseList(startIdx, baseIndent) {
      const firstM = RE_LIST_ITEM.exec(lines[startIdx]);
      const ord = !!(firstM && firstM[3]), startLn = startIdx + 1, lis = [];
      let idx = startIdx;
      while (idx < lines.length) {
        const lm = RE_LIST_ITEM.exec(lines[idx]);
        if (!lm) break;
        const ind = indentWidth(lm[1]), isOrd = !!lm[3];
        if (ind !== baseIndent || isOrd !== ord) break;
        const itemLn = idx + 1;
        let textBuf = [lm[4].trim()];
        const chunks = [];
        const flushText = () => {
          if (textBuf.length) { chunks.push(formatInlineMd(textBuf.join(" "))); textBuf = []; }
        };
        idx++;
        while (idx < lines.length) {
          const cur = lines[idx], curTrim = cur.trim();
          if (!curTrim) break;
          const nextLm = RE_LIST_ITEM.exec(cur);
          if (nextLm) {
            const subInd = indentWidth(nextLm[1]);
            if (subInd > baseIndent) {
              flushText();
              const sub = parseList(idx, subInd);
              chunks.push(sub.html);
              idx = sub.nextIdx;
              continue;
            }
            break;
          }
          const leadWs = /^([ \t]*)/.exec(cur)[1];
          const contInd = indentWidth(leadWs);
          if (contInd >= baseIndent + 2 && !RE_BLOCK_START.test(curTrim)) {
            textBuf.push(curTrim);
            idx++;
            continue;
          }
          break;
        }
        flushText();
        lis.push(`<li data-line="${itemLn}">${chunks.join("")}</li>`);
      }
      const tag = ord ? "ol" : "ul";
      return { html: `<${tag} data-line="${startLn}">${lis.join("")}</${tag}>`, nextIdx: idx };
    }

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
      const lm = RE_LIST_ITEM.exec(line);
      if (lm) {
        const parsed = parseList(i, indentWidth(lm[1]));
        out.push(parsed.html);
        i = parsed.nextIdx;
        continue;
      }
      const plLines = [];
      while (i < lines.length && lines[i].trim() && !/^(?:```|~~~|#{1,6}\s|>\s?|(?:[-*+]|\d+\.)\s|(?:-{3,}|\*{3,}|_{3,})$)/.test(lines[i].trim())) { if (lines[i].includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) break; plLines.push(lines[i++].trim()); }
      out.push(`<p data-line="${ln}">${formatInlineMd(plLines.join(" "))}</p>`);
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
    const activeCycles = includeDocLinks ? codeCycles + docCycles : codeCycles, isClean = activeCycles === 0;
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
    const Shell = o.atlasShell || global.AtlasShell, VC = o.vizCanvas || getVizCanvas(), TD = o.tooltipDock || global.TooltipDock;
    const PR = o.plateRegistry || global.PlateRegistry, VZ = o.vizDoc || global.VizDoc, CR = o.codeRiver || global.CodeRiver;
    const DP = o.dossierPlates || global.VizzDossierPlates, CM = o.canvasMotion || global.CanvasMotion;
    const canMotion = !!(CM && typeof CM.createStageCompositor === "function" && typeof requestAnimationFrame === "function" && typeof cancelAnimationFrame === "function");

    const cleanups = [];
    const addListener = (target, ev, fn, opt) => {
      if (!target || typeof target.addEventListener !== "function") return;
      target.addEventListener(ev, fn, opt);
      cleanups.push(() => { if (typeof target.removeEventListener === "function") target.removeEventListener(ev, fn, opt); });
    };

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

    const searchIndex = buildSearchIndex(dossier);
    let contentWarmEpoch = 0;
    const state = {
      showReviewLens: true, selectedPackageId: null, hoveredPackageId: null, hoveredAnnotationId: null, hoveredNoteY: null,
      includeAllRoles: false, postureFilter: "all", colorAxis: "family", lodMode: "retina",
      viewZoom: 1, panX: 0, panY: 0, focusedBayId: null, focusedBayLabel: "", focusedBayCount: 0,
      includeHarness: false, includeFixtures: false,
      edgeLayers: Object.fromEntries(EDGE_LAYERS.map((l) => [l.id, l.defaultOn])),
      focusedFileIdx: null, riverMode: "silhouette", riverMetric: "cumulative", riverSoloId: null,
      riverHoverBucket: null, riverHoverSeries: null,
    };

    const contentLoader = Shell && Shell.createContentLoader ? Shell.createContentLoader({ embeddedGzBase64: () => dossier.fileContentsGzB64 || "" }) : null;
    const contentCacheView = {
      get: (p) => (contentLoader ? contentLoader.getCached(p) : null),
      get size() { return contentWarmEpoch; },
    };
    const vizRegistry = VZ && VZ.createRegistry ? VZ.createRegistry() : null;
    const activeLodPolicy = VZ && VZ.createLodPolicy ? VZ.createLodPolicy("retina") : null;
    const themeCtrl = Shell && Shell.createThemeController ? Shell.createThemeController({ doc: document, storageKey: "vizz-dossier-theme", defaultTheme: "light", onChange: () => repaintAllCanvases("layout") }) : null;
    if (themeCtrl && typeof themeCtrl.dispose === "function") cleanups.push(() => themeCtrl.dispose());
    if (vizRegistry && typeof vizRegistry.dispose === "function") cleanups.push(() => vizRegistry.dispose());

    const getPal = () => (themeCtrl ? themeCtrl.readPalette() : (Shell && Shell.DEFAULT_PALETTES && Shell.DEFAULT_PALETTES.light) || { isDark: false, text: "#1c1917", surface: "#ffffff", accent: "#2563eb", border: "#d6d3d1" });
    const isDark = () => (themeCtrl ? themeCtrl.isDark() : false);
    const fileAccent = (f) => safeColor(f && (isDark() ? (f.colorDark || f.colorLight) : (f.colorLight || f.colorDark)), getPal().accent);
    const matHex = (m, dark) => { const t = (DP && DP.MATURITY_COLORS) || FALLBACK_MATURITY, s = dark ? t.dark : t.light; return safeColor((s && s[m]) || (s && s.unknown), "#77808a"); };
    const makeDocDesc = (f) => {
      const kind = f.family === "markdown" || f.role === "doc" ? "doc" : (/^(?:json|yaml|toml)$/.test(f.family || "") ? "data" : "code");
      return { id: `dossier:${f.i}:${f.path}`, name: f.name, path: f.path, kind, cat: f.category || kind, ft: f.family, loc: displayLines(f), bytes: f.bytes, lead: f.lead || "" };
    };

    const stageCompositors = [];
    function createStagePainter(canvasEl) {
      const comp = canMotion && canvasEl ? CM.createStageCompositor(canvasEl) : null;
      if (comp) stageCompositors.push(comp);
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
    const deckEl = $("dossier-deck");
    const hoverPanel = $("hover-panel"), htThumbCol = $("ht-thumb-col"), htThumbCanvas = $("ht-thumb-canvas"), htThumbCap = $("ht-thumb-cap");
    const htTitle = $("ht-title"), htPath = $("ht-path"), htMeta = $("ht-meta"), htActions = $("ht-actions"), htZoomBtn = $("ht-zoom-btn"), htUnpinBtn = $("ht-unpin-btn");
    let hoverFilePath = null, hoverFileLine = 1, lastThumbKey = null, readerOpen = false, snapTimer = null;

    function clearExternalHoverHighlights() {
      const hadPkg = !!state.hoveredPackageId;
      const hadAnn = !!state.hoveredAnnotationId || state.hoveredNoteY != null;
      if (!hadPkg && !hadAnn) return;
      state.hoveredPackageId = null;
      state.hoveredAnnotationId = null;
      state.hoveredNoteY = null;
      if (hadPkg) { syncPkgChipStates(); paintPlate("arch_blueprint", "hover"); }
      if (hadAnn) { highlightMarginNote(null, false); paintPlate("complexity_terrain", "hover"); if (!hadPkg) paintPlate("arch_blueprint", "hover"); }
    }

    const dockCtrl = Shell && Shell.createDockController && hoverPanel
      ? Shell.createDockController({
          tooltipDock: TD, panelEl: hoverPanel, handleEscape: false, dwellMs: 55, hideDelayMs: 240, leaveHideDelayMs: 160,
          onVisibilityChange: (v) => {
            if (!v) {
              hoverFilePath = null; hoverFileLine = 1; lastThumbKey = null;
              clearExternalHoverHighlights();
            }
          },
        })
      : null;
    if (dockCtrl && typeof dockCtrl.dispose === "function") cleanups.push(() => dockCtrl.dispose());

    function snapHideHover() {
      if (hoverPanel) hoverPanel.classList.add("is-snap");
      if (dockCtrl) dockCtrl.hide();
      if (hoverPanel) hoverPanel.classList.remove("is-vis");
      clearExternalHoverHighlights();
      if (snapTimer != null) { clearTimeout(snapTimer); snapTimer = null; }
      const releaseSnap = () => { snapTimer = null; if (hoverPanel) hoverPanel.classList.remove("is-snap"); };
      if (typeof requestAnimationFrame === "function") {
        const rafId = requestAnimationFrame(releaseSnap);
        snapTimer = setTimeout(() => { if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId); releaseSnap(); }, 20);
      } else {
        snapTimer = setTimeout(releaseSnap, 0);
      }
    }
    cleanups.push(() => { if (snapTimer != null) { clearTimeout(snapTimer); snapTimer = null; } });

    function clampPanelBelowDeck(slot) {
      if (!hoverPanel || !hoverPanel.style) return;
      const dRect = deckEl && typeof deckEl.getBoundingClientRect === "function" ? deckEl.getBoundingClientRect() : null;
      const deckBottom = Math.ceil(((dRect && Number.isFinite(dRect.bottom) && dRect.bottom > 0) ? dRect.bottom : 48) + 10);
      const pRect = typeof hoverPanel.getBoundingClientRect === "function" ? hoverPanel.getBoundingClientRect() : null;
      const curY = slot && Number.isFinite(slot.y) ? slot.y : (pRect && Number.isFinite(pRect.top) ? pRect.top : deckBottom);
      const curX = slot && Number.isFinite(slot.x) ? slot.x : (pRect && Number.isFinite(pRect.left) ? pRect.left : 14);
      const effectiveTop = pRect && Number.isFinite(pRect.top) && (pRect.width > 0 || pRect.height > 0) ? Math.min(curY, pRect.top) : curY;
      if (effectiveTop < deckBottom) {
        const nextY = Math.round(curY + (deckBottom - effectiveTop));
        if (slot) slot.y = nextY;
        hoverPanel.style.transform = `translate3d(${Math.round(curX)}px, ${nextY}px, 0)`;
      }
    }

    const hitKey = (h) => (!h ? null : h.id != null ? String(h.id) : h.type === "bay" ? `bay:${h.bayId}` : h.type === "annotation" && h.annotation ? `ann:${h.annotation.id}` : h.type === "package" && h.pkg ? `pkg:${h.pkg.id}` : h.type === "seam" && h.seam ? `seam:${h.seam.id}` : h.type === "file" && h.file ? `file:${h.file.i}` : null);
    const resolveHitPkgId = (h) => { const id = (h && h.pkg && h.pkg.id) || (h && (h.pkgId || h.packageId)); return id && pkgById.has(id) ? id : null; };
    const resolveHitFile = (h) => {
      if (!h || h.type === "bay") return null;
      if (h.file && h.file.path) return h.file;
      if (h.type === "annotation" && h.annotation && Array.isArray(h.annotation.targets)) { for (const p of h.annotation.targets) if (filesByPath.has(p)) return filesByPath.get(p); }
      if (h.type === "seam" && h.seam && Array.isArray(h.seam.files)) { for (const p of h.seam.files) if (filesByPath.has(p)) return filesByPath.get(p); }
      const idx = h.fileIdx != null ? h.fileIdx : h.idx;
      return idx != null && filesByIdx.has(idx) ? filesByIdx.get(idx) : (h.path && filesByPath.has(h.path) ? filesByPath.get(h.path) : null);
    };

    const trimTrailingNl = (t) => (typeof t === "string" && t.endsWith("\n") ? t.slice(0, -1) : t);

    function renderSpecWithFormattedNote(spec) {
      if (!spec || typeof spec !== "object") return { title: "", path: "", html: "" };
      const noteText = spec.note != null && String(spec.note) !== "" ? String(spec.note) : "";
      const baseSpec = noteText ? Object.assign({}, spec, { note: undefined }) : spec;
      const rendered = VC && VC.renderTooltipSpec ? VC.renderTooltipSpec(baseSpec) : { title: spec.title || "", path: spec.path || "", html: "" };
      const bodyHtml = String(rendered.html || "").replace(/`([^`<\n]+)`/g, "<code>$1</code>");
      if (!noteText) return { title: rendered.title, path: rendered.path, html: bodyHtml };
      const sep = bodyHtml ? ' style="margin-top:5px;padding-top:4px;border-top:1px solid var(--border-subtle)"' : "";
      return {
        title: rendered.title,
        path: rendered.path,
        html: `${bodyHtml}<div class="ht-secondary ht-note"${sep}>${fmtInline(noteText)}</div>`,
      };
    }

    function buildTooltipPayload(hit) {
      if (hit.tooltipSpec || hit.spec) return renderSpecWithFormattedNote(hit.tooltipSpec || hit.spec);
      if (hit.tip && typeof hit.tip === "object") return hit.tip;
      if (hit.type === "bay") {
        const isFocused = state.focusedBayId === hit.bayId;
        const cnt = Number(hit.fileCount) || 0;
        return renderSpecWithFormattedNote({
          title: hit.bayLabel || hit.bayId || "Subsystem Bay",
          path: `${fmtNum(cnt)} file${pl(cnt)}`,
          badges: [{ label: isFocused ? "Focused Bay" : "Subsystem Bay", tone: "accent" }],
          note: isFocused ? "Click bay header to return to all subsystem bays." : "Click bay header to semantically zoom this bay across the full contact sheet.",
        });
      }
      if (hit.type === "annotation" && hit.annotation) {
        const a = hit.annotation, pm = postureMeta(a.posture);
        return renderSpecWithFormattedNote({
          title: `${hit.annIndex ? `#${hit.annIndex} · ` : ""}${a.title || a.id}`, path: (a.targets || []).slice(0, 2).join(", ") || (a.packages || []).join(", "),
          badges: [{ label: pm.label, tone: tipTone(pm.tone) }, { label: a.provenance || "heuristic", tone: a.provenance === "curated" ? "accent" : "neutral" }, { label: a.scope || "file", tone: "neutral" }],
          rows: a.evidence ? [{ label: "Evidence", value: a.evidence }] : [], note: [a.observation, a.whyItMatters].filter(Boolean).join(" — "),
        });
      }
      if (hit.type === "seam" && hit.seam) {
        const s = hit.seam;
        return renderSpecWithFormattedNote({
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
        const pDocLoc = (Number(p.docLoc) || 0) > 0 ? Number(p.docLoc) : files.filter((f) => f && f.packageId === p.id && (f.role === "doc" || f.category === "doc")).reduce((a, f) => a + (Number(f.loc) || 0), 0);
        const pDocFiles = (Number(p.docFiles) || 0) > 0 ? Number(p.docFiles) : files.filter((f) => f && f.packageId === p.id && (f.role === "doc" || f.category === "doc")).length;
        const isDocPkg = p.ecosystem === "docs" || pDocLoc > (Number(p.sourceLoc) || 0) || ((Number(p.sourceLoc) || 0) === 0 && pDocLoc > 0);
        const pkgKpis = isDocPkg
          ? [{ label: "Doc LOC", value: fmtNum(pDocLoc) }, { label: "Docs", value: pDocFiles || 0 }, { label: "Test LOC", value: fmtNum(p.testLoc) }, { label: "Ceremony", value: `${Number(p.ceremonyRatio || 0).toFixed(1)}×` }]
          : [{ label: "Src LOC", value: fmtNum(p.sourceLoc) }, { label: "Test LOC", value: fmtNum(p.testLoc) }, { label: "Files", value: p.sourceFiles || 0 }, { label: "Ceremony", value: `${Number(p.ceremonyRatio || 0).toFixed(1)}×` }];
        return renderSpecWithFormattedNote({
          title: p.name || p.id, path: `${p.dir || p.id}${p.version ? ` · v${p.version}` : ""}`,
          badges: [{ label: p.maturity || "unrated", tone: tipTone(MATURITY_TONE[p.maturity]) }, { label: p.ecosystem || "package", tone: "neutral" }, { label: p.provenance || "measured", tone: p.provenance === "curated" ? "accent" : "neutral" }],
          kpis: pkgKpis,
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
      const linesVal = displayLines(doc || f);
      const kpisList = doc
        ? [{ label: "Lines", value: fmtNum(linesVal) }, { label: "Headings", value: (doc.headings || []).length }, { label: "In Links", value: doc.inLinks || 0 }, { label: "Out Links", value: doc.outLinks || 0 }]
        : [{ label: "Lines", value: fmtNum(linesVal) }, { label: "Syms", value: fmtNum(f.symbolCount) }, { label: "In", value: f.inCode || 0 }, { label: "Out", value: f.outCode || 0 }];
      const rows = [];
      if (hit.upstreamCount != null || hit.downstreamCount != null) {
        const upCnt = Number(hit.upstreamCount) || 0, dnCnt = Number(hit.downstreamCount) || 0;
        rows.push(
          { label: "Blast Radius (Transitive Callers)", value: `${fmtNum(upCnt)} file${pl(upCnt)}`, detail: `${fmtNum(hit.upstreamLoc || 0)} LOC` },
          { label: "Transitive Dependencies", value: `${fmtNum(dnCnt)} file${pl(dnCnt)}`, detail: `${fmtNum(hit.downstreamLoc || 0)} LOC` }
        );
      }
      if (doc && Array.isArray(doc.headings)) doc.headings.slice(0, 4).forEach((hd) => rows.push({ label: `H${Math.max(1, Number(hd.level) || 1)}`, value: hd.text, detail: `L${Math.max(1, Number(hd.line) || 1)}` }));
      if (doc && Array.isArray(doc.staleFindings)) doc.staleFindings.slice(0, 2).forEach((sf) => rows.push({ label: `Drift L${Math.max(1, Number(sf.line) || 1)}`, value: sf.phrase || "stale claim" }));
      return renderSpecWithFormattedNote({ title: (doc && doc.title) || f.name, path: f.path, badges, kpis: kpisList, rows, note: hit.note || (activeAnn && state.showReviewLens ? `${activeAnn.title}: ${activeAnn.observation}` : f.lead || "") });
    }

    function renderHoverThumbnail(f) {
      if (!htThumbCol || !htThumbCanvas || !VZ || !VZ.renderFitStrip || !f) {
        if (htThumbCol) htThumbCol.classList.add("is-empty");
        return false;
      }
      htThumbCol.classList.remove("is-empty");
      const cached = contentLoader ? contentLoader.getCached(f.path) : null, key = `${f.i}:${isDark()}:${cached !== null ? 1 : 0}`;
      const tag = shortFamilyTag(f.family || f.role || "code");
      if (key !== lastThumbKey) {
        lastThumbKey = key;
        const normCached = trimTrailingNl(cached);
        const dl = vizRegistry ? vizRegistry.getDisplayList(makeDocDesc(f), normCached) : VZ.buildDisplayList(makeDocDesc(f), normCached);
        VZ.renderFitStrip(htThumbCanvas, dl, getPal(), activeLodPolicy, { width: 128, height: 200, accentColor: fileAccent(f), registry: vizRegistry, ftTag: tag, symCount: f.symbolCount || 0 });
        if (htThumbCap) htThumbCap.textContent = `${tag} · ${fmtNum(displayLines(f))}L`;
      }
      if (cached === null && contentLoader) {
        contentLoader.getText(f.path).then((txt) => {
          if (txt != null) {
            contentWarmEpoch += 1;
            if (hoverFilePath === f.path) { lastThumbKey = null; renderHoverThumbnail(f); }
          }
        });
      }
      return true;
    }

    function showHover(hit, stageEl, plateId, pointer, force, preferredSide) {
      if (!dockCtrl || readerOpen || ((dockCtrl.isPinned() || dockCtrl.isPanelHovered()) && !force)) return;
      if (!hit || !stageEl) return dockCtrl.scheduleHide(220);
      const rendered = buildTooltipPayload(hit), f = resolveHitFile(hit), line = Math.max(1, Number(hit.line || (hit.annotation && hit.annotation.lineRange ? hit.annotation.lineRange[0] : 1)) || 1);
      const slot = dockCtrl.show({
        hitId: hitKey(hit) || rendered.title, plateId, stageEl, pointer, force: !!force, preferredSide: preferredSide || null,
        onRender: () => {
          if (htTitle) htTitle.textContent = rendered.title || "";
          if (htPath) htPath.textContent = rendered.path || "";
          if (htMeta) htMeta.innerHTML = rendered.html || "";
          hoverFilePath = f ? f.path : null; hoverFileLine = line;
          const thumbShown = f ? renderHoverThumbnail(f) : false;
          if (!f && htThumbCol) htThumbCol.classList.add("is-empty");
          // Single clean Reader CTA: hide #ht-actions whenever #ht-thumb-col is visible
          if (htActions) htActions.classList.toggle("is-empty", !f || thumbShown);
        },
      });
      clampPanelBelowDeck(slot);
    }

    if (htThumbCol) {
      addListener(htThumbCol, "click", () => hoverFilePath && openReader(hoverFilePath, hoverFileLine));
      addListener(htThumbCol, "keydown", (ev) => { if ((ev.key === "Enter" || ev.key === " ") && hoverFilePath) { ev.preventDefault(); openReader(hoverFilePath, hoverFileLine); } });
    }
    if (htZoomBtn) addListener(htZoomBtn, "click", () => hoverFilePath && openReader(hoverFilePath, hoverFileLine));
    if (htUnpinBtn) addListener(htUnpinBtn, "click", () => dockCtrl && dockCtrl.hide());

    // ── Level 3: Continuous Full-Height VizDoc Reader ───────────────────────
    const readerBg = $("reader-bg"), readerHead = $("reader-head"), readerRibbonMeta = $("reader-ribbon-meta");
    const readerRibbonHost = $("reader-ribbon-host"), readerMain = $("reader-main"), readerSide = $("reader-side");
    let tileRibbon = null, readerFile = null, readerTotalLines = 1, readerZoom = 0.34, readerZoomPctEl = null;

    function syncReaderZoomUi() {
      if (readerZoomPctEl) readerZoomPctEl.textContent = `${Math.round(readerZoom * 100)}%`;
    }

    function applyReaderZoom(nextZ) {
      readerZoom = clamp(Math.round(nextZ * 100) / 100, 0.18, 0.80);
      if (tileRibbon && typeof tileRibbon.setZoom === "function") tileRibbon.setZoom(readerZoom);
      syncReaderZoomUi();
    }

    function ensureReaderZoomControls() {
      if (readerZoomPctEl || !readerBg) return;
      const bar = (typeof readerBg.querySelector === "function" && readerBg.querySelector(".reader-minimap-bar")) || (readerRibbonMeta && readerRibbonMeta.parentNode) || null;
      if (!bar || typeof document.createElement !== "function" || typeof bar.appendChild !== "function") return;
      const grp = document.createElement("div");
      grp.className = "rail-zoom-group";
      grp.innerHTML = `<button type="button" id="reader-zoom-out" aria-label="Zoom out minimap">&minus;</button><span id="reader-zoom-pct">${Math.round(readerZoom * 100)}%</span><button type="button" id="reader-zoom-in" aria-label="Zoom in minimap">+</button>`;
      bar.appendChild(grp);
      readerZoomPctEl = $("reader-zoom-pct") || (typeof grp.querySelector === "function" && grp.querySelector("#reader-zoom-pct")) || null;
      const btnOut = $("reader-zoom-out") || (typeof grp.querySelector === "function" && grp.querySelector("#reader-zoom-out"));
      const btnIn = $("reader-zoom-in") || (typeof grp.querySelector === "function" && grp.querySelector("#reader-zoom-in"));
      if (btnOut) addListener(btnOut, "click", () => applyReaderZoom(readerZoom - 0.08));
      if (btnIn) addListener(btnIn, "click", () => applyReaderZoom(readerZoom + 0.08));
    }

    function syncRibbonWindow() {
      if (!tileRibbon || !readerMain || !readerTotalLines) return;
      const maxS = Math.max(1, readerMain.scrollHeight - readerMain.clientHeight);
      const topLine = Math.max(1, Math.round(1 + clamp(readerMain.scrollTop / maxS, 0, 1) * (readerTotalLines - 1)));
      const span = clamp(readerMain.clientHeight / Math.max(1, readerMain.scrollHeight), 0.05, 1);
      tileRibbon.setLineWindow({ topLine, bottomLine: Math.min(readerTotalLines, Math.max(topLine + 1, Math.round(topLine + span * readerTotalLines))), totalLines: readerTotalLines });
    }

    function scrollReaderToLine(line) {
      if (!readerMain || !line) return;
      const target = Math.max(1, Math.round(Number(line) || 1));
      let el = readerMain.querySelector(`[data-line="${target}"]`);
      if (!el) for (const n of readerMain.querySelectorAll("[data-line]")) { if (Number(n.getAttribute("data-line")) <= target) el = n; else break; }
      if (!el) return;
      readerMain.querySelectorAll(".src-row-target, .md-sec-target").forEach((n) => n.classList.remove("src-row-target", "md-sec-target"));
      el.classList.add(el.tagName === "TR" ? "src-row-target" : "md-sec-target");
      el.scrollIntoView({ block: "center", behavior: "auto" });
      syncRibbonWindow();
    }

    const closeReader = () => { readerOpen = false; if (readerBg) readerBg.classList.remove("is-open"); };

    function getFileEdges(f) {
      const allEdges = [...((dossier.edges && dossier.edges.code) || []), ...((dossier.edges && dossier.edges.doc) || [])];
      return { callers: allEdges.filter((e) => e && e.t === f.i), deps: allEdges.filter((e) => e && e.f === f.i) };
    }

    function renderReaderReviewBanner(f) {
      const anns = pathToAnns.get(f.path) || [];
      if (!anns.length) return "";
      const primaryTone = postureMeta(anns[0].ann.posture).tone;
      const itemsHtml = anns.map(({ ann, num }) => {
        const pm = postureMeta(ann.posture);
        return `<div class="reader-review-banner-item"><div class="reader-review-banner-head"><span class="note-num">${num}</span><span class="reader-review-banner-title">${fmtInline(ann.title || ann.id)}</span><span class="sem-chip tone-${pm.tone}">${esc(pm.label)}</span><span class="prov-tag is-${esc(ann.provenance || "heuristic")}"><span class="prov-dot"></span>${esc(ann.provenance || "heuristic")}</span></div>${ann.observation ? `<p class="reader-review-banner-body">${fmtInline(ann.observation)}</p>` : ""}${ann.whyItMatters ? `<p class="reader-review-banner-why">${fmtInline(ann.whyItMatters)}</p>` : ""}</div>`;
      }).join("");
      return `<div class="reader-review-banner tone-${primaryTone}">${itemsHtml}</div>`;
    }

    function renderReaderSidebar(f, edgesPair) {
      if (!readerSide || !f) return;
      const doc = docsByPath.get(f.path), isMd = f.family === "markdown" || /\.md$/i.test(f.path), anns = pathToAnns.get(f.path) || [];
      const annHtml = anns.length ? `<div class="reader-sec-block"><h4 class="reader-sec-hdr">Review Notes (${anns.length})</h4><div class="reader-dep-list">${anns.map(({ ann, num }) => { const jl = Math.max(1, Number(ann.lineRange && ann.lineRange[0]) || 1); return `<button type="button" class="reader-dep-btn" data-jump-line="${jl}" title="${esc(ann.observation)}"><span class="ro-lbl">#${num} ${esc(ann.title)}</span><span class="sem-chip tone-${postureMeta(ann.posture).tone} ro-meta">${esc(postureMeta(ann.posture).label)}</span></button>`; }).join("")}</div></div>` : "";
      const outline = isMd && doc && doc.headings && doc.headings.length
        ? doc.headings.map((h) => {
            const hl = Math.max(1, Number(h.line) || 1), lv = Math.max(1, Number(h.level) || 1);
            return `<button type="button" class="reader-outline-btn" data-jump-line="${hl}" style="padding-left:${5 + Math.max(0, (lv - 1) * 9)}px" title="${esc(h.text)}"><span class="ro-lbl">${esc(h.text)}</span><span class="kbd-hint ro-meta">L${hl}</span></button>`;
          }).join("")
        : (f.symbols && f.symbols.length
            ? f.symbols.map((s) => { const sl = Math.max(1, Number(s.l) || 1); return `<button type="button" class="reader-outline-btn is-mono" data-jump-line="${sl}" title="${esc(s.n)} (${esc(s.k)} · L${sl})"><span class="ro-lbl">${esc(s.n)}</span><span class="kbd-hint ro-meta">${esc(s.k)} · L${sl}</span></button>`; }).join("")
            : `<div style="font-size:12px;color:var(--text-muted)">No parsed outline entries.</div>`);
      const { callers, deps } = edgesPair || getFileEdges(f);
      // Disambiguate duplicate basenames (e.g. README.md vs python/README.md vs plugins/README.md)
      const nameCounts = new Map();
      const countPeer = (peer) => { if (!peer) return; const nm = peer.name || peer.path; nameCounts.set(nm, (nameCounts.get(nm) || 0) + 1); };
      callers.slice(0, 40).forEach((e) => countPeer(filesByIdx.get(e.f)));
      deps.slice(0, 40).forEach((e) => countPeer(filesByIdx.get(e.t)));
      const peerDisplayName = (peer) => {
        const nm = peer.name || peer.path;
        if ((nameCounts.get(nm) || 0) <= 1 || !peer.path || peer.path === nm) return nm;
        const segs = peer.path.split("/");
        return segs.length > 2 ? segs.slice(-2).join("/") : peer.path;
      };
      const edgeBtns = (list, pick) => list.length
        ? list.slice(0, 40).map((e) => {
            const peer = filesByIdx.get(pick(e));
            if (!peer) return "";
            const tag = e.privatePiercing ? "private-piercing" : (e.k || "edge");
            const tone = e.privatePiercing ? "tone-danger" : (e.k === "doc-link" ? "tone-muted" : "tone-accent");
            return `<button type="button" class="reader-dep-btn" data-open-path="${esc(peer.path)}" title="${esc(peer.path)} (${esc(tag)})"><span class="ro-lbl">${esc(peerDisplayName(peer))}</span><span class="sem-chip ${tone} ro-meta">${esc(tag)}</span></button>`;
          }).join("")
        : `<div style="font-size:12px;color:var(--text-muted)">None in extracted graph.</div>`;
      readerSide.innerHTML = `${annHtml}<div class="reader-sec-block"><h4 class="reader-sec-hdr">${isMd ? "Document Outline" : "Symbol Outline"} (${isMd && doc ? (doc.headings || []).length : (f.symbols || []).length})</h4><div class="reader-outline-list">${outline}</div></div><div class="reader-sec-block"><h4 class="reader-sec-hdr">Incoming Callers (${callers.length})</h4><div class="reader-dep-list">${edgeBtns(callers, (e) => e.f)}</div></div><div class="reader-sec-block"><h4 class="reader-sec-hdr">Outgoing Dependencies (${deps.length})</h4><div class="reader-dep-list">${edgeBtns(deps, (e) => e.t)}</div></div>`;
    }

    async function openReader(path, targetLine) {
      if (!readerBg || !readerMain || !path) return;
      const f = filesByPath.get(path) || { i: -1, path, name: path.split("/").pop() || path, family: /\.md$/i.test(path) ? "markdown" : "text", role: "file", loc: 0, physicalLoc: 0, symbolCount: 0, symbols: [], inCode: 0, outCode: 0 };
      const doc = docsByPath.get(f.path), isMd = f.family === "markdown" || /\.md$/i.test(f.path);
      const edgesPair = getFileEdges(f);
      readerFile = f; readerOpen = true;
      if (dockCtrl) dockCtrl.hide();
      readerBg.classList.add("is-open");
      ensureReaderZoomControls();
      const accent = fileAccent(f);
      const linesCount = displayLines(doc || f);
      const midKpiVal = isMd ? fmtNum(doc && doc.headings ? doc.headings.length : 0) : fmtNum(f.symbolCount || 0);
      const midKpiLbl = isMd ? "Headings" : "Syms";
      const inOutVal = isMd ? `${edgesPair.callers.length}/${edgesPair.deps.length}` : `${f.inCode || 0}/${f.outCode || 0}`;
      if (readerHead) {
        readerHead.innerHTML = `<div><div class="reader-title-row"><span class="reader-fam-pill"><span class="dot" style="background:${accent}"></span>${esc(f.family || f.role || "file")}</span><span class="reader-title">${esc(f.name)}</span><span class="sem-chip tone-muted">${esc(f.role || "file")}</span></div><div class="reader-path">${esc(f.path)}</div></div><div class="reader-stats"><span class="reader-kpi"><strong>${fmtNum(linesCount)}</strong><span>Lines</span></span><span class="reader-kpi"><strong>${midKpiVal}</strong><span>${midKpiLbl}</span></span><span class="reader-kpi"><strong>${inOutVal}</strong><span>In/Out</span></span><button type="button" class="btn reader-close" id="reader-close-btn">Close (ESC)</button></div>`;
        if ($("reader-close-btn")) $("reader-close-btn").addEventListener("click", closeReader);
      }
      renderReaderSidebar(f, edgesPair);
      readerMain.innerHTML = `<div style="padding:18px;font-size:12.5px;color:var(--text-muted)">Loading ${esc(f.path)}…</div>`;
      const rawText = contentLoader ? await contentLoader.getText(f.path) : null;
      if (readerFile !== f) return;
      const text = rawText != null ? rawText : `// Content not embedded for ${f.path}\n`;
      const normText = trimTrailingNl(text);
      readerTotalLines = Math.max(1, normText.split("\n").length);
      const bannerHtml = renderReaderReviewBanner(f);
      readerMain.innerHTML = `${bannerHtml}${isMd ? renderMarkdownHtml(text) : renderSourceHtml(text, targetLine, f.family)}`;
      if (VZ && VZ.mountTileRibbon && readerRibbonHost) {
        const dl = vizRegistry ? vizRegistry.getDisplayList(makeDocDesc(f), normText) : VZ.buildDisplayList(makeDocDesc(f), normText);
        readerTotalLines = Math.max(1, dl.totalLines || readerTotalLines);
        if (readerRibbonMeta) readerRibbonMeta.textContent = `${fmtNum(readerTotalLines)}L`;
        if (!tileRibbon) {
          tileRibbon = VZ.mountTileRibbon(readerRibbonHost, { registry: vizRegistry, theme: getPal(), lodPolicy: activeLodPolicy, accentColor: accent, initialZoom: readerZoom, onJumpLine: (ln) => scrollReaderToLine(ln) });
          if (tileRibbon && typeof tileRibbon.dispose === "function") cleanups.push(() => { if (tileRibbon) { tileRibbon.dispose(); tileRibbon = null; } });
        }
        if (tileRibbon) {
          tileRibbon.setDoc(dl, { theme: getPal(), lodPolicy: activeLodPolicy, accentColor: accent });
          tileRibbon.resize();
          if (typeof tileRibbon.getZoom === "function") readerZoom = tileRibbon.getZoom();
          syncReaderZoomUi();
        }
      }
      const lineNum = Number(targetLine) || 1;
      if (lineNum > 1) scrollReaderToLine(lineNum);
      else { readerMain.scrollTop = 0; syncRibbonWindow(); }
    }

    if (readerMain) {
      addListener(readerMain, "scroll", syncRibbonWindow, { passive: true });
      addListener(readerMain, "click", (ev) => {
        const link = ev.target && ev.target.closest && ev.target.closest("a[data-md-link]");
        if (!link) return;
        ev.preventDefault();
        const rel = link.getAttribute("data-md-link").split("#")[0];
        if (!rel) return;
        const base = readerFile && readerFile.path.includes("/") ? readerFile.path.slice(0, readerFile.path.lastIndexOf("/")) : "";
        const joined = (base ? `${base}/${rel}` : rel).split("/").reduce((acc, s) => { if (s && s !== ".") s === ".." ? acc.pop() : acc.push(s); return acc; }, []).join("/");
        if (filesByPath.has(joined)) openReader(joined, 1); else if (filesByPath.has(rel)) openReader(rel, 1);
      });
    }
    if (readerBg) addListener(readerBg, "click", (ev) => { if (ev.target === readerBg) closeReader(); });
    if (readerSide) addListener(readerSide, "click", (ev) => {
      const j = ev.target && ev.target.closest && ev.target.closest("[data-jump-line]"); if (j) return scrollReaderToLine(Number(j.getAttribute("data-jump-line")) || 1);
      const op = ev.target && ev.target.closest && ev.target.closest("[data-open-path]"); if (op) openReader(op.getAttribute("data-open-path"), 1);
    });

    // ── Instant ⌘K / / Command Palette ──────────────────────────────────────
    const cmdkBg = $("cmdk-bg"), cmdkInput = $("cmdk-input"), cmdkStats = $("cmdk-stats"), cmdkResults = $("cmdk-results");
    let cmdkOpen = false, cmdkItems = [], cmdkSel = 0;
    function renderCmdk() {
      if (!cmdkResults || !cmdkInput) return;
      cmdkItems = searchDossier(searchIndex, cmdkInput.value, 45);
      cmdkSel = Math.min(cmdkSel, Math.max(0, cmdkItems.length - 1));
      if (cmdkStats) cmdkStats.innerHTML = `<span>${cmdkItems.length} match${cmdkItems.length === 1 ? "" : "es"} · ${fmtNum(files.length)} file${pl(files.length)} · ${fmtNum(kpis.totalSymbols || 0)} symbol${pl(kpis.totalSymbols || 0)}</span><span>↑↓ navigate · ↵ open</span>`;
      cmdkResults.innerHTML = cmdkItems.length
        ? cmdkItems.map((it, idx) => `<button type="button" class="cmdk-item${idx === cmdkSel ? " is-selected" : ""}" data-cmdk-idx="${idx}" role="option" aria-selected="${idx === cmdkSel}"><span class="cmdk-item-left"><span class="cmdk-kind-pill">${esc(it.type === "file" ? it.kind : `${it.type}:${it.kind}`)}</span><span class="cmdk-item-main"><span class="cmdk-item-title">${esc(it.name)}</span><span class="cmdk-item-sub">${esc(it.path)}</span></span></span><span class="cmdk-item-right">${it.type === "file" ? `${fmtNum(it.loc)} LOC` : `L${it.line}`}</span></button>`).join("")
        : `<div class="cmdk-empty">No matching files, symbols, or doc headings.</div>`;
    }
    const openCmdk = () => { if (!cmdkBg || !cmdkInput) return; cmdkOpen = true; cmdkSel = 0; cmdkBg.classList.add("is-open"); renderCmdk(); cmdkInput.focus(); cmdkInput.select(); };
    const closeCmdk = () => { cmdkOpen = false; if (cmdkBg) cmdkBg.classList.remove("is-open"); };
    if (cmdkInput) {
      addListener(cmdkInput, "input", () => { cmdkSel = 0; renderCmdk(); });
      addListener(cmdkInput, "keydown", (ev) => {
        if (ev.key === "ArrowDown") { ev.preventDefault(); cmdkSel = Math.min(cmdkItems.length - 1, cmdkSel + 1); renderCmdk(); }
        else if (ev.key === "ArrowUp") { ev.preventDefault(); cmdkSel = Math.max(0, cmdkSel - 1); renderCmdk(); }
        else if (ev.key === "Enter" && cmdkItems[cmdkSel]) { ev.preventDefault(); const c = cmdkItems[cmdkSel]; closeCmdk(); openReader(c.path, c.line || 1); }
      });
    }
    if (cmdkResults) addListener(cmdkResults, "click", (ev) => { const b = ev.target && ev.target.closest && ev.target.closest("[data-cmdk-idx]"), c = b && cmdkItems[Number(b.getAttribute("data-cmdk-idx"))]; if (c) { closeCmdk(); openReader(c.path, c.line || 1); } });
    if (cmdkBg) addListener(cmdkBg, "click", (ev) => { if (ev.target === cmdkBg) closeCmdk(); });
    addListener(document, "keydown", (ev) => {
      const tag = ev.target && ev.target.tagName, typing = tag === "INPUT" || tag === "TEXTAREA" || (ev.target && ev.target.isContentEditable);
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") { ev.preventDefault(); cmdkOpen ? closeCmdk() : openCmdk(); }
      else if (!typing && ev.key === "/" && !cmdkOpen && !readerOpen) { ev.preventDefault(); openCmdk(); }
      else if (ev.key === "Escape") { if (cmdkOpen) closeCmdk(); else if (readerOpen) closeReader(); else if (dockCtrl && dockCtrl.isVisible()) dockCtrl.hide(); }
    });

    // ── Sticky Top Rail (#dossier-deck) + Scrollspy ─────────────────────────
    let lensToggleBtn = null, terrainLensPill = null, marginaliaCol = null, marginaliaHead = null, marginaliaList = null, marginaliaCount = null, postureRow = null;
    function setReviewLens(nextOn) {
      state.showReviewLens = !!nextOn;
      if (lensToggleBtn) { lensToggleBtn.classList.toggle("is-on", state.showReviewLens); lensToggleBtn.textContent = `Review Lens: ${state.showReviewLens ? "On" : "Off"}`; lensToggleBtn.setAttribute("aria-pressed", String(state.showReviewLens)); }
      if (terrainLensPill) { terrainLensPill.classList.toggle("is-active", state.showReviewLens); terrainLensPill.textContent = `Review Lens: ${state.showReviewLens ? "On" : "Off"}`; }
      if (marginaliaCol) marginaliaCol.style.opacity = state.showReviewLens ? "" : "0.52";
      if (!state.showReviewLens) { state.hoveredAnnotationId = null; state.hoveredNoteY = null; highlightMarginNote(null, false); }
      renderMarginaliaCount();
      repaintAllCanvases("layout");
    }
    function setActiveNavBand(bandId) {
      if (!deckEl || typeof deckEl.querySelectorAll !== "function") return;
      deckEl.querySelectorAll(".dossier-nav-link").forEach((a) => {
        a.classList.toggle("is-active", a.getAttribute("href") === `#${bandId}`);
      });
    }
    if (deckEl) {
      const mark = String(repo.name || "D").trim().charAt(0).toUpperCase() || "D";
      deckEl.innerHTML = `<div class="dossier-deck-inner"><div class="dossier-identity"><span class="dossier-mark" aria-hidden="true">${esc(mark)}</span><span class="dossier-repo-name">${esc(repo.fullName || repo.name || "Repository")}</span>${repo.headSha ? `<span class="dossier-sha-tag">${esc(repo.headSha)}</span>` : ""}</div><nav class="dossier-nav" aria-label="Dossier sections"><a class="dossier-nav-link is-active" href="#band-overview">Overview</a><a class="dossier-nav-link" href="#band-architecture">Boundaries</a><a class="dossier-nav-link" href="#band-complexity">Complexity</a><a class="dossier-nav-link" href="#band-anatomy">Contact Sheet</a><a class="dossier-nav-link" href="#band-dependencies">Gravity Well</a><a class="dossier-nav-link" href="#band-evolution">Evolution &amp; Docs</a></nav><div class="dossier-deck-actions"><button type="button" class="lens-toggle is-on" id="lens-toggle-btn" aria-pressed="true">Review Lens: On</button><button type="button" class="cmdk-trigger" id="cmdk-open-btn">Search <span class="kbd-hint">⌘K</span></button><button type="button" class="btn" id="theme-toggle-btn">☾ Dark</button></div></div>`;
      lensToggleBtn = $("lens-toggle-btn");
      if (lensToggleBtn) addListener(lensToggleBtn, "click", () => setReviewLens(!state.showReviewLens));
      if ($("cmdk-open-btn")) addListener($("cmdk-open-btn"), "click", openCmdk);
      if ($("theme-toggle-btn") && themeCtrl) {
        const unbindTheme = themeCtrl.bindToggleButton($("theme-toggle-btn"), { lightLabel: "☀ Light", darkLabel: "☾ Dark" });
        if (typeof unbindTheme === "function") cleanups.push(unbindTheme);
      }
      addListener(deckEl, "click", (ev) => {
        const navLink = ev.target && ev.target.closest && ev.target.closest(".dossier-nav-link");
        if (!navLink) return;
        snapHideHover();
        const href = navLink.getAttribute("href") || "";
        if (href.startsWith("#")) setActiveNavBand(href.slice(1));
      });
    }

    // ── Band 1: Editorial Masthead, Inline Hairline Telemetry & Reading Rail ─
    const overviewEl = $("band-overview");
    if (overviewEl) {
      const deliveryEntries = buildDeliveryEntries(packages);
      const deliveryHtml = deliveryEntries.map((row) => `<div><strong>${esc(row.label)}:</strong> ${esc(row.value)}</div>`).join("") || `<div><strong>Source:</strong> Standalone repository</div>`;
      const social = repo.social || {}, repoUrl = safeHref(repo.url), testRatio = kpis.authoredSourceLoc > 0 ? (kpis.testLoc / kpis.authoredSourceLoc).toFixed(2) : "0.00";
      const roles = Array.isArray(dossier.roles) ? dossier.roles : [];
      const authoredLangs = (Array.isArray(dossier.languages) ? dossier.languages : [])
        .filter((l) => Number(l.authoredLoc) > 0)
        .slice()
        .sort((a, b) => (Number(b.authoredLoc) || 0) - (Number(a.authoredLoc) || 0));
      const topFilesBy = (pred) => files.filter(pred).sort((a, b) => (Number(b.loc) || 0) - (Number(a.loc) || 0)).slice(0, 5);
      const docLoopCnt = Number(kpis.docLinkCycles) || 0;
      const telemItems = [
        { key: "telem:src", lbl: "Authored Source", val: fmtNum(kpis.authoredSourceLoc), sub: `${fmtNum(kpis.authoredSourceFiles)} file${pl(kpis.authoredSourceFiles)} · fdu LOC`, cls: "", top: topFilesBy((f) => f.role === "authored-source"), note: "Hand-authored runtime source (tests, docs, fixtures, and harnesses excluded)." },
        { key: "telem:test", lbl: "Automated Tests", val: fmtNum(kpis.testLoc), sub: `${fmtNum(kpis.testFiles)} file${pl(kpis.testFiles)} · ${testRatio}× source`, cls: "", top: topFilesBy((f) => f.role === "test"), note: `Test-to-authored-source LOC ratio is ${testRatio}× across ${fmtNum(kpis.testFiles)} file${pl(kpis.testFiles)}.` },
        { key: "telem:doc", lbl: "Documentation", val: fmtNum(kpis.docLoc), sub: `${fmtNum(kpis.docFiles)} file${pl(kpis.docFiles)} · ${docsCatalog.length} cataloged`, cls: "", top: topFilesBy((f) => f.role === "doc"), note: `${docsCatalog.filter((d) => d.hasGuidelinesFooter).length}/${docsCatalog.length} durable Markdown docs include the editorial footer.` },
        { key: "telem:syms", lbl: "Parsed Symbols", val: fmtNum(kpis.totalSymbols), sub: `${fmtNum(kpis.totalFiles)} file${pl(kpis.totalFiles)} · ${fmtNum(kpis.totalLoc)} LOC`, cls: "", top: files.slice().sort((a, b) => (b.symbolCount || 0) - (a.symbolCount || 0)).slice(0, 5), note: "AST-extracted functions, classes, types, methods, and structs via fdu." },
        { key: "telem:cyc", lbl: "Code Cycles", val: fmtNum(kpis.codeCycles), sub: Number(kpis.codeCycles) === 0 ? `Pure DAG · ${fmtNum(docLoopCnt)} doc loop${pl(docLoopCnt)}` : `${fmtNum(kpis.codeEdges)} code edge${pl(kpis.codeEdges)}`, cls: Number(kpis.codeCycles) === 0 ? "is-ok" : "is-danger", top: topFilesBy((f) => Number(f.tangleIndex) > 0), note: computeLiveSccSummary(dossier, false).label },
        { key: "telem:harness", lbl: "Harness Isolated", val: fmtNum(kpis.harnessLoc), sub: `${fmtNum(kpis.harnessFiles)} harness · ${fmtNum(kpis.fixtureFiles)} fixture`, cls: "", top: topFilesBy((f) => f.role === "generated-harness" || f.role === "fixture"), note: "Isolated from authored source metrics so dot-dir harnesses and fixtures never skew totals." },
      ];
      telemItems.forEach((t) => summaryPreviews.set(t.key, { spec: { title: t.lbl, path: `${t.val} · ${t.sub}`, rows: t.rows || t.top.map((f) => ({ label: f.path, value: `${fmtNum(f.loc)} LOC`, detail: `${f.symbolCount || 0} syms` })), note: t.note }, file: t.top[0] || null }));
      const renderTrack = (prefix, items, getV, getL, getCL, getCD, matchFn, maxLegend) => {
        const nonZero = items.filter((x) => Math.max(0, Number(getV(x) || 0)) > 0);
        const tot = nonZero.reduce((a, x) => a + Math.max(0, Number(getV(x) || 0)), 0) || 1;
        const bar = [], leg = [], tail = [];
        const compactTail = Number(maxLegend) > 0 && nonZero.length > Number(maxLegend);
        nonZero.forEach((x, rank) => {
          const v = Math.max(0, Number(getV(x) || 0));
          const pctNum = (v / tot) * 100, pct = pctNum.toFixed(1), key = `${prefix}:${x.id || x.family}`;
          const top = topFilesBy((f) => matchFn(f, x)), cl = safeColor(getCL(x)), cd = safeColor(getCD(x) || getCL(x));
          summaryPreviews.set(key, { spec: { title: getL(x), path: `${fmtNum(v)} LOC (${pct}%)`, rows: top.map((f) => ({ label: f.path, value: `${fmtNum(f.loc)} LOC` })), note: `Top files in ${getL(x)} (largest file previewed).` }, file: top[0] || null });
          bar.push(`<span class="strat-seg" data-preview-summary="${esc(key)}" data-col-l="${cl}" data-col-d="${cd}" style="width:${pctNum.toFixed(2)}%;background:${cl}"></span>`);
          if (compactTail && (rank >= Number(maxLegend) || (rank >= 1 && pctNum < 1.0))) {
            tail.push({ x, v, pct, top });
          } else {
            leg.push(`<span class="strat-leg-item" data-preview-summary="${esc(key)}"><span class="dot" data-col-l="${cl}" data-col-d="${cd}" style="background:${cl}"></span>${esc(getL(x))} <span class="muted">${fmtNum(v)} (${pct}%)</span></span>`);
          }
        });
        if (tail.length) {
          const tailLoc = tail.reduce((a, t) => a + t.v, 0), tailPct = ((tailLoc / tot) * 100).toFixed(1);
          const oKey = `${prefix}:__other__`, tailFile = (tail[0] && tail[0].top && tail[0].top[0]) || null;
          const tailTitle = tail.map((t) => `${getL(t.x)}: ${fmtNum(t.v)} LOC (${t.pct}%)`).join(" · ");
          summaryPreviews.set(oKey, {
            spec: {
              title: `+${tail.length} Other Language${pl(tail.length)}`,
              path: `${fmtNum(tailLoc)} LOC (${tailPct}%)`,
              rows: tail.map((t) => ({ label: getL(t.x), value: `${fmtNum(t.v)} LOC`, detail: `${t.pct}%` })),
              note: `Collapsed long-tail authored languages (${tail.map((t) => getL(t.x)).join(", ")}).`,
            },
            file: tailFile,
          });
          leg.push(`<span class="strat-leg-item strat-leg-other" data-preview-summary="${esc(oKey)}" title="${esc(tailTitle)}"><span class="dot" data-col-l="#7b848e" data-col-d="#95a1ae" style="background:#7b848e"></span>+${tail.length} other <span class="muted">(${tailPct}%)</span></span>`);
        }
        return { bar: bar.join(""), leg: leg.join("") };
      };
      const roleTrack = renderTrack("role", roles, (r) => r.loc, (r) => r.label || r.id, (r) => r.colorLight, (r) => r.colorDark, (f, r) => f.role === r.id, 0);
      const langTrack = renderTrack("lang", authoredLangs, (l) => l.authoredLoc, (l) => l.label || l.family, (l) => l.colorLight, (l) => l.colorDark, (f, l) => f.role === "authored-source" && f.family === l.family, LANG_LEGEND_MAX);
      const commitsCnt = Number(kpis.commits) || 0, authorsCnt = Number(kpis.authors) || 0, ciCnt = Number(kpis.ciJobs) || 0;
      const metaParts = [
        `<span class="meta-pair">License <strong>${esc(repo.license || "Unknown")}</strong></span>`,
        `<span class="meta-pair">Branch <strong>${esc(repo.defaultBranch || "main")}</strong></span>`,
        `<span class="meta-pair">HEAD <strong>${esc(repo.headSha || "n/a")}</strong></span>`,
        `<span class="meta-pair"><strong>${fmtNum(commitsCnt)}</strong> commit${pl(commitsCnt)} · <strong>${fmtNum(authorsCnt)}</strong> author${pl(authorsCnt)}</span>`,
        `<span class="meta-pair"><strong>${fmtNum(ciCnt)}</strong> CI job${pl(ciCnt)}</span>`,
        `<span class="meta-pair">Beads <strong>${fmtNum(kpis.activeBeads)}</strong> active / ${fmtNum(kpis.closedBeads)} closed</span>`,
        social.available ? `<span class="meta-pair">GitHub <strong>★ ${fmtNum(social.stars)}</strong> · ${fmtNum(social.forks)} fork${pl(social.forks)}</span>` : `<span class="meta-pair">Social <strong>offline</strong> (${fmtNum(social.releases || 0)} tag${pl(social.releases || 0)})</span>`,
        ...(repoUrl ? [`<span class="meta-pair"><a href="${esc(repoUrl)}" target="_blank" rel="noopener noreferrer">Repository ↗</a></span>`] : []),
      ];
      const quickStartHtml = overlay && overlay.purpose && overlay.purpose.quickStart ? `<div style="font-size:12.5px;color:var(--text-sec)"><strong>Quick start:</strong> ${fmtInline(overlay.purpose.quickStart)}</div>` : "";
      const readingSteps = overlay && Array.isArray(overlay.readingPath) ? overlay.readingPath : [];
      const readingHtml = readingSteps.length
        ? `<div><div class="strat-head" style="margin-bottom:6px"><span>Architectural Reading Spine · Hover any step for Retina VizDoc preview, click to read</span><span class="prov-tag is-curated"><span class="prov-dot"></span>Curated</span></div><div class="reading-rail" style="--reading-steps:${readingSteps.length}">${readingSteps.map((rp, i) => `<button type="button" class="reading-step" data-preview-path="${esc(rp.path)}" data-open-path="${esc(rp.path)}" data-preview-note="${esc(rp.why || "")}" title="${esc(rp.path)}"><span class="reading-step-num">${String(i + 1).padStart(2, "0")}</span><span class="reading-step-name">${esc(rp.path.split("/").pop())}</span><span class="reading-step-why">${fmtInline(rp.why)}</span></button>`).join("")}</div></div>`
        : "";
      overviewEl.innerHTML = `<div class="masthead-top"><div class="masthead-main"><div class="band-head" style="align-items:center"><span class="band-kicker" id="h-overview">01 · Executive Orientation</span>${overlay ? `<span class="prov-tag is-curated"><span class="prov-dot"></span>Curated Overlay @ ${esc(overlay.commit || "HEAD")}${overlay.commitsBehind > 0 ? ` (${overlay.commitsBehind} behind)` : ""}</span>` : `<span class="prov-tag is-measured"><span class="prov-dot"></span>Measured + Heuristic Telemetry</span>`}</div><h1 class="masthead-title">${esc(repo.fullName || repo.name || "Repository Dossier")}</h1><p class="masthead-mission">${esc((overlay && overlay.purpose && overlay.purpose.summary) || repo.description || "Repository orientation telemetry extracted via fdu.")}</p>${quickStartHtml}<div class="masthead-meta-rule">${metaParts.join('<span class="meta-sep" aria-hidden="true">·</span>')}</div></div><aside class="masthead-aside-strip"><div class="aside-kicker">Delivery Modes</div>${deliveryHtml}<div class="aside-kicker" style="margin-top:4px">Signal Provenance</div><div><span class="prov-tag is-measured"><span class="prov-dot"></span>Measured</span> Deterministic fdu, Git &amp; CI</div><div><span class="prov-tag is-heuristic"><span class="prov-dot"></span>Heuristic</span> Automated seam &amp; debt audits</div><div><span class="prov-tag is-curated"><span class="prov-dot"></span>Curated</span> Commit-stamped review lens</div></aside></div><div class="telemetry-ribbon">${telemItems.map((t) => `<div class="telem-datum${t.cls ? ` ${t.cls}` : ""}" data-preview-summary="${esc(t.key)}"><span class="telem-lbl">${esc(t.lbl)}</span><span class="telem-val">${t.val}</span><span class="telem-sub">${esc(t.sub)}</span></div>`).join("")}</div><div class="stratigraphy-strip"><div class="strat-track"><div class="strat-head"><span>File Roles (100% of Repo)</span><span>${fmtNum(kpis.totalLoc)} LOC</span></div><div class="strat-bar">${roleTrack.bar}</div><div class="strat-legend">${roleTrack.leg}</div></div><div class="strat-track"><div class="strat-head"><span>Authored Languages (Harness &amp; Fixtures Excluded)</span><span>${fmtNum(kpis.authoredSourceLoc)} LOC</span></div><div class="strat-bar">${langTrack.bar}</div><div class="strat-legend">${langTrack.leg}</div></div></div>${readingHtml}`;
    }

    // ── Shared PlateRegistry + CanvasMotion Stage Host (Stage-2 Hover Split) ─
    const plateReg = PR && PR.createPlateRegistry ? PR.createPlateRegistry() : null;
    if (plateReg && DP && typeof DP.registerDossierPlates === "function") DP.registerDossierPlates(plateReg, { VizCanvas: VC, VizDoc: VZ });
    const mountedPlates = new Map();
    function bindPlateCanvas(plateId, canvasEl, getData, getState, handlers) {
      if (!canvasEl || !plateReg || !PR || !PR.createPlateRenderer) return null;
      const def = plateReg.get(plateId);
      if (!def) return null;
      const renderer = PR.createPlateRenderer(def), renderStage = createStagePainter(canvasEl), h = handlers || {};
      let hoverHit = null, lastPtr = { x: 0, y: 0 };
      const resolveDefaultCursor = () => (typeof h.defaultCursor === "function" ? h.defaultCursor() : (h.defaultCursor || "default"));
      const paint = (transition) => {
        const rect = canvasEl.getBoundingClientRect();
        const hasExtHover = state.hoveredPackageId != null || state.hoveredAnnotationId != null || state.hoveredNoteY != null;
        const stageHover = (hoverHit || hasExtHover)
          ? Object.assign({}, hoverHit || {}, {
              hoveredPackageId: state.hoveredPackageId,
              hoveredAnnotationId: state.hoveredAnnotationId,
              noteY: state.hoveredNoteY,
            })
          : null;
        renderStage(
          Math.max(240, Math.round(rect.width || canvasEl.clientWidth || 800)),
          Math.max(180, Math.round(rect.height || canvasEl.clientHeight || 420)),
          transition || "none",
          (ctx, cw, ch, dpr) => renderer.render(ctx, getData(), getState(), { w: cw, h: ch, dpr }, getPal(), stageHover)
        );
      };
      const applyPointer = (clientX, clientY) => {
        const rect = canvasEl.getBoundingClientRect(), ptr = { x: clientX, y: clientY };
        const hit = renderer.hitTest(clientX - rect.left, clientY - rect.top, getState()), changed = hitKey(hoverHit) !== hitKey(hit);
        hoverHit = hit;
        canvasEl.style.cursor = hit ? "pointer" : resolveDefaultCursor();
        if (changed) { if (h.onHoverChange) h.onHoverChange(hit); paint("hover"); }
        if (hit) showHover(hit, canvasEl, plateId, ptr, false); else if (dockCtrl) dockCtrl.scheduleHide(220);
      };
      addListener(canvasEl, "mousemove", (ev) => {
        if (h.isDragging && h.isDragging()) return;
        lastPtr = { x: ev.clientX, y: ev.clientY };
        if (dockCtrl && dockCtrl.shouldFreeze(lastPtr, () => applyPointer(lastPtr.x, lastPtr.y))) return;
        applyPointer(ev.clientX, ev.clientY);
      });
      addListener(canvasEl, "mouseleave", () => {
        canvasEl.style.cursor = resolveDefaultCursor();
        if (hoverHit) { hoverHit = null; if (h.onHoverChange) h.onHoverChange(null); paint("hover"); }
        if (dockCtrl) dockCtrl.scheduleHide(160);
      });
      addListener(canvasEl, "click", (ev) => {
        if (h.suppressClick && h.suppressClick()) return;
        const rect = canvasEl.getBoundingClientRect(), hit = renderer.hitTest(ev.clientX - rect.left, ev.clientY - rect.top, getState());
        if (!hit) return;
        renderer.onClick(hit, getState());
        if (h.onClick) h.onClick(hit, { x: ev.clientX, y: ev.clientY });
      });
      const entry = { plateId, paint, renderer };
      mountedPlates.set(plateId, entry);
      if (typeof renderer.dispose === "function") cleanups.push(() => renderer.dispose());
      return entry;
    }
    const paintPlate = (id, tr) => { const p = mountedPlates.get(id); if (p) p.paint(tr || "none"); };

    // ── Band 2: System-Boundary Blueprint + Flush Package Hover-Strip ───────
    const archEl = $("band-architecture");
    let archFilterSlot = null, pkgStripEl = null, wallFilterSlot = null, bayBreadcrumbEl = null;
    const syncPkgChipStates = () => { if (!pkgStripEl) return; pkgStripEl.querySelectorAll(".pkg-chip").forEach((c) => { const pid = c.getAttribute("data-pkg-id"); c.classList.toggle("is-selected", pid === state.selectedPackageId); c.classList.toggle("is-hovered", pid === state.hoveredPackageId); }); };
    function syncBayBreadcrumb() {
      if (!bayBreadcrumbEl) return;
      if (!state.focusedBayId) { bayBreadcrumbEl.innerHTML = ""; return; }
      const cnt = Number(state.focusedBayCount) || 0;
      bayBreadcrumbEl.innerHTML = `<button type="button" class="bay-back-btn" id="bay-back-btn">&larr; All Bays</button><span class="bay-crumb-sep" aria-hidden="true">/</span><span>${esc(state.focusedBayLabel || state.focusedBayId)}</span><span class="bay-crumb-meta">(${fmtNum(cnt)} file${pl(cnt)})</span>`;
    }
    function setFocusedBay(bayId, bayLabel, fileCount) {
      const nextId = bayId && state.focusedBayId !== bayId ? String(bayId) : null;
      state.focusedBayId = nextId;
      state.focusedBayLabel = nextId ? String(bayLabel || nextId) : "";
      state.focusedBayCount = nextId ? (Number(fileCount) || 0) : 0;
      state.viewZoom = 1; state.panX = 0; state.panY = 0;
      if (wallZoomPct) wallZoomPct.textContent = "100%";
      if (wallStage) wallStage.classList.remove("is-zoomed");
      syncBayBreadcrumb();
      paintPlate("mnemonic_wall", "layout");
    }
    function setSelectedPackage(pkgId) {
      state.selectedPackageId = state.selectedPackageId === pkgId ? null : pkgId;
      state.focusedBayId = null; state.focusedBayLabel = ""; state.focusedBayCount = 0;
      syncBayBreadcrumb();
      const chip = state.selectedPackageId ? `<span class="active-filter-chip">Filtered: ${esc(state.selectedPackageId)} <button type="button" data-clear-pkg aria-label="Clear package filter">&times;</button></span>` : "";
      if (archFilterSlot) archFilterSlot.innerHTML = chip;
      if (wallFilterSlot) wallFilterSlot.innerHTML = chip;
      syncPkgChipStates();
      repaintAllCanvases("layout");
    }
    if (archEl) {
      const pkgDocLocFallback = (p) => {
        if ((Number(p.docLoc) || 0) > 0) return Number(p.docLoc);
        return files.filter((f) => f && f.packageId === p.id && (f.role === "doc" || f.category === "doc")).reduce((a, f) => a + (Number(f.loc) || 0), 0);
      };
      const pkgDomColor = (pid, dark) => {
        const byCol = new Map();
        for (const f of files) {
          if (!f || f.packageId !== pid || f.role === "generated-harness" || f.role === "fixture") continue;
          const col = dark ? (f.colorDark || f.colorLight) : (f.colorLight || f.colorDark);
          if (col) byCol.set(col, (byCol.get(col) || 0) + Math.max(1, Number(f.loc) || 1));
        }
        let best = null, bestW = -1;
        for (const [col, w] of byCol.entries()) if (w > bestW) { bestW = w; best = col; }
        return best;
      };
      const pkgChipsHtml = packages.map((p) => {
        const hasMat = !!(p.maturity && p.maturity !== "unknown");
        const ml = safeColor(hasMat ? matHex(p.maturity, false) : (pkgDomColor(p.id, false) || matHex(p.maturity, false)));
        const md = safeColor(hasMat ? matHex(p.maturity, true) : (pkgDomColor(p.id, true) || matHex(p.maturity, true)));
        const srcLoc = Number(p.sourceLoc) || 0;
        const srcFiles = Number(p.sourceFiles) || 0;
        const docLoc = pkgDocLocFallback(p);
        const docFiles = (Number(p.docFiles) || 0) > 0 ? Number(p.docFiles) : files.filter((f) => f && f.packageId === p.id && (f.role === "doc" || f.category === "doc")).length;
        const isDocChip = p.ecosystem === "docs" || (srcFiles === 0 && (docFiles > 0 || docLoc > 0)) || (docFiles > srcFiles && docLoc > srcLoc * 2);
        const chipLoc = isDocChip && docLoc > 0 ? docLoc : srcLoc;
        return `<button type="button" class="pkg-chip" data-pkg-id="${esc(p.id)}" title="${esc(p.name || p.id)}"><span class="dot" data-col-l="${ml}" data-col-d="${md}" style="background:${isDark() ? md : ml}"></span><span>${esc(shortPkgChipName(p))}</span><span class="pkg-chip-loc">${fmtCompactLoc(chipLoc)} LOC</span></button>`;
      }).join("");
      archEl.innerHTML = `<div class="band-head"><div><div class="band-kicker">02 · Runtime &amp; Packaging Topology</div><h2 class="band-title" id="h-architecture">System-Boundary &amp; Interface-Port Blueprint</h2><p class="band-sub">Proportional package boundaries, interface ports, internal export strata, and cross-boundary piercings. Hover any package or seam; click to cross-filter Bands 2–5.</p></div><div class="band-controls"><span id="arch-filter-slot"></span><span class="prov-tag is-measured"><span class="prov-dot"></span>${packages.length} package${pl(packages.length)} · ${seams.length} seam${pl(seams.length)}</span></div></div><div class="dossier-plate"><div class="dossier-stage stage-arch"><canvas id="canvas-arch"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span class="legend-item"><span class="legend-line" style="color:var(--accent)"></span>Declared Seam</span><span class="legend-item"><span class="legend-line is-dashed" style="color:var(--ok)"></span>Clean Piercing</span><span class="legend-item"><span class="legend-line is-dashed" style="color:var(--danger)"></span>Private Piercing</span><span class="legend-item"><span class="legend-line" style="color:var(--text-muted)"></span>External Engine</span><span class="legend-item"><span class="note-num" style="width:15px;height:15px;font-size:9px">1</span>Review Pins</span></div><span>Hover packages, seams, or chips · Click package to filter</span></div><div class="pkg-hover-strip" id="pkg-hover-strip">${pkgChipsHtml}</div></div>`;
      archFilterSlot = $("arch-filter-slot"); pkgStripEl = $("pkg-hover-strip");
      addListener(archEl, "click", (ev) => {
        if (ev.target && ev.target.closest && ev.target.closest("[data-clear-pkg]")) return setSelectedPackage(null);
        const chip = ev.target && ev.target.closest && ev.target.closest(".pkg-chip");
        if (chip) setSelectedPackage(chip.getAttribute("data-pkg-id"));
      });
      bindPlateCanvas("arch_blueprint", $("canvas-arch"), () => dossier, () => ({ selectedPackageId: state.selectedPackageId, showReviewLens: state.showReviewLens }), {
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
        const pm = postureMeta(ann.posture), tgts = Array.isArray(ann.targets) ? ann.targets : [], lineStart = ann.lineRange && Number(ann.lineRange[0]) > 0 ? Math.round(Number(ann.lineRange[0])) : 1;
        const primary = tgts.find((p) => filesByPath.has(p)) || tgts[0] || "";
        // Append :lineStart ONLY to ann.targets[0] so secondary targets never get stamped with another file's line number
        const filesHtml = tgts.slice(0, 4).map((tp, idx) => {
          const targetLine = idx === 0 ? lineStart : 1;
          return `<button type="button" class="file-link" data-preview-path="${esc(tp)}" data-open-path="${esc(tp)}" data-preview-line="${targetLine}" data-open-line="${targetLine}" data-ann-id="${esc(ann.id)}">${esc(tp)}${targetLine > 1 ? `:${targetLine}` : ""}</button>`;
        }).join("") + (tgts.length > 4 ? `<span style="font-size:11px;color:var(--text-muted);align-self:center">+${tgts.length - 4} more</span>` : "");
        return `<article class="margin-note${state.hoveredAnnotationId === ann.id ? " is-linked" : ""}" data-ann-id="${esc(ann.id)}" data-ann-num="${num}" data-primary-path="${esc(primary)}" data-primary-line="${lineStart}"><div class="margin-note-top"><span class="note-num">${num}</span><span class="note-title">${fmtInline(ann.title)}</span><span class="note-posture tone-${pm.tone}">${esc(pm.label)}</span><span class="prov-tag is-${esc(ann.provenance || "heuristic")}"><span class="prov-dot"></span>${esc(ann.provenance || "heuristic")}</span></div>${ann.observation ? `<p class="margin-note-body">${fmtInline(ann.observation)}</p>` : ""}${ann.whyItMatters ? `<p class="margin-note-why">${fmtInline(ann.whyItMatters)}</p>` : ""}${filesHtml ? `<div class="margin-note-files">${filesHtml}</div>` : ""}</article>`;
      }).join("");
    }
    if (complexityEl) {
      complexityEl.innerHTML = `<div class="band-head"><div><div class="band-kicker">03 · Structural Complexity &amp; Spatial Review Lens</div><h2 class="band-title" id="h-complexity">Complexity Contour Terrain &amp; Sidenotes</h2><p class="band-sub">Pure structural reality (coupling vs. mass over a 2D KDE contour field) paired with unevenly distributed review notes only where contours warrant attention.</p></div><div class="band-controls"><button type="button" class="dossier-pill is-active" data-terrain-roles="authored">Authored Only</button><button type="button" class="dossier-pill" data-terrain-roles="all">All Roles</button><button type="button" class="dossier-pill is-active" id="terrain-lens-pill">Review Lens: On</button></div></div><div class="terrain-split"><div><div class="dossier-stage stage-terrain"><canvas id="canvas-terrain"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>● Exported</span><span>□ Unexported</span><span>◇ Wrapper</span><span>△ Plugin</span><span>Color = File Family</span><span>Contours = Density</span><span>①–${Math.max(1, annotations.length)} = Review Lens</span></div><span>Hover any glyph or halo</span></div></div><aside class="marginalia-col" id="marginalia-col"><div class="marginalia-head" id="marginalia-head"><div class="marginalia-head-row"><span class="marginalia-count" id="marginalia-count"></span><span class="prov-tag ${overlay ? "is-curated" : "is-heuristic"}"><span class="prov-dot"></span>${overlay ? "Curated + Heuristic" : "Heuristic"}</span></div><div class="posture-filter-row" id="posture-filter-row"></div></div><div id="marginalia-list"></div></aside></div>`;
      marginaliaCol = $("marginalia-col"); marginaliaHead = $("marginalia-head"); marginaliaList = $("marginalia-list"); marginaliaCount = $("marginalia-count"); postureRow = $("posture-filter-row"); terrainLensPill = $("terrain-lens-pill");
      renderMarginalia();
      addListener(complexityEl, "click", (ev) => {
        if (ev.target && ev.target.closest && ev.target.closest("#terrain-lens-pill")) return setReviewLens(!state.showReviewLens);
        const rBtn = ev.target && ev.target.closest && ev.target.closest("[data-terrain-roles]"); if (rBtn) { state.includeAllRoles = rBtn.getAttribute("data-terrain-roles") === "all"; complexityEl.querySelectorAll("[data-terrain-roles]").forEach((b) => b.classList.toggle("is-active", b === rBtn)); return paintPlate("complexity_terrain", "layout"); }
        const pBtn = ev.target && ev.target.closest && ev.target.closest("[data-posture]"); if (pBtn) { state.postureFilter = pBtn.getAttribute("data-posture"); renderMarginalia(); }
      });
      bindPlateCanvas("complexity_terrain", $("canvas-terrain"), () => dossier, () => ({ showReviewLens: state.showReviewLens, includeAllRoles: state.includeAllRoles, selectedPackageId: state.selectedPackageId }), {
        onHoverChange: (hit) => { const aid = hit && hit.annotation && state.showReviewLens ? hit.annotation.id : null; highlightMarginNote(aid, !!aid); },
        onClick: (hit) => { const f = resolveHitFile(hit); if (f) openReader(f.path, hit.annotation && hit.annotation.lineRange ? hit.annotation.lineRange[0] : 1); },
      });
    }

    // ── Band 4: Whole-Repo Object-Mnemonic Contact Sheet & Symbol-DNA Wall ──
    const anatomyEl = $("band-anatomy");
    let wallZoomPct = null, wallStage = null, wallDragging = false, wallDragMoved = false, wallDragResetTimer = null;
    function applyWallZoom(nextZoom, transition) {
      state.viewZoom = clamp(Math.round(nextZoom * 100) / 100, 1, 3.5);
      const isZoomed = state.viewZoom > 1.01;
      if (!isZoomed) { state.panX = 0; state.panY = 0; }
      else if (wallStage) { const w = wallStage.clientWidth || 800, h = wallStage.clientHeight || 560; state.panX = clamp(state.panX, -w * (state.viewZoom - 1) * 0.52, w * (state.viewZoom - 1) * 0.52); state.panY = clamp(state.panY, -h * (state.viewZoom - 1) * 0.52, h * (state.viewZoom - 1) * 0.52); }
      if (wallStage) wallStage.classList.toggle("is-zoomed", isZoomed);
      if (wallZoomPct) wallZoomPct.textContent = `${Math.round(state.viewZoom * 100)}%`;
      paintPlate("mnemonic_wall", transition || "layout");
    }
    if (anatomyEl) {
      anatomyEl.innerHTML = `<div class="band-head"><div><div class="band-kicker">04 · Whole-Repo Contact Sheet &amp; Symbol-DNA Wall</div><h2 class="band-title" id="h-anatomy">Object-Mnemonic Contact Sheet</h2><p class="band-sub">Every file grouped by subsystem bay as live VizDoc specimens (folded paper for docs, schema cards for configs, symbol-DNA bars for code) plus 100% micro-tile strips. Click any bay header to zoom in.</p></div><div class="band-controls"><span id="wall-filter-slot"></span></div></div><div class="dossier-plate"><div class="plate-toolbar"><div class="plate-toolbar-group"><div class="axis-pills">${WALL_AXES.map((a) => `<button type="button" class="dossier-pill${state.colorAxis === a.id ? " is-active" : ""}" data-wall-axis="${a.id}">${esc(a.label)}</button>`).join("")}</div><select class="lod-select" id="wall-lod-sel" aria-label="VizDoc detail level"><option value="retina" selected>Retina</option><option value="ultra">Ultra</option><option value="sketch">Sketch</option></select><div class="bay-breadcrumb" id="bay-breadcrumb"></div></div><div class="plate-toolbar-group"><div class="zoom-ctl-group"><button type="button" id="wall-zoom-out" aria-label="Zoom out">&minus;</button><span id="wall-zoom-pct">100%</span><button type="button" id="wall-zoom-in" aria-label="Zoom in">+</button><button type="button" id="wall-zoom-reset">Reset</button></div><button type="button" class="dossier-pill${state.includeHarness ? " is-warn-active" : " is-off"}" data-wall-toggle="includeHarness">Harness (${fmtNum(kpis.harnessFiles)})</button><button type="button" class="dossier-pill${state.includeFixtures ? " is-warn-active" : " is-off"}" data-wall-toggle="includeFixtures">Fixtures (${fmtNum(kpis.fixtureFiles)})</button></div></div><div class="dossier-stage stage-wall" id="stage-wall"><canvas id="canvas-wall"></canvas></div><div class="dossier-legend-bar"><div class="legend-items"><span>Folded page = Doc</span><span>Dashed header = Config/Schema</span><span>DNA bar = Code symbols</span><span>Click bay header to focus · ⌘/Ctrl+Scroll zoom</span></div><span>${fmtNum(files.length)} indexed file${pl(files.length)}</span></div></div>`;
      wallFilterSlot = $("wall-filter-slot"); wallZoomPct = $("wall-zoom-pct"); wallStage = $("stage-wall"); bayBreadcrumbEl = $("bay-breadcrumb");
      const wallCanvas = $("canvas-wall"), lodSel = $("wall-lod-sel");
      if (lodSel) addListener(lodSel, "change", () => { state.lodMode = lodSel.value; paintPlate("mnemonic_wall", "layout"); });
      addListener(anatomyEl, "click", (ev) => {
        if (ev.target && ev.target.closest && ev.target.closest("[data-clear-pkg]")) return setSelectedPackage(null);
        if (ev.target && ev.target.closest && ev.target.closest("#bay-back-btn")) return setFocusedBay(null);
        const aBtn = ev.target && ev.target.closest && ev.target.closest("[data-wall-axis]"); if (aBtn) { state.colorAxis = aBtn.getAttribute("data-wall-axis"); anatomyEl.querySelectorAll("[data-wall-axis]").forEach((b) => b.classList.toggle("is-active", b === aBtn)); return paintPlate("mnemonic_wall", "layout"); }
        const tBtn = ev.target && ev.target.closest && ev.target.closest("[data-wall-toggle]"); if (tBtn) { const k = tBtn.getAttribute("data-wall-toggle"); state[k] = !state[k]; tBtn.classList.toggle("is-warn-active", state[k]); tBtn.classList.toggle("is-off", !state[k]); return paintPlate("mnemonic_wall", "layout"); }
        if (ev.target && ev.target.closest && ev.target.closest("#wall-zoom-in")) return applyWallZoom(state.viewZoom + 0.35, "layout");
        if (ev.target && ev.target.closest && ev.target.closest("#wall-zoom-out")) return applyWallZoom(state.viewZoom - 0.35, "layout");
        if (ev.target && ev.target.closest && ev.target.closest("#wall-zoom-reset")) return applyWallZoom(1, "layout");
      });
      if (wallCanvas) {
        addListener(wallCanvas, "wheel", (ev) => { if (!ev.ctrlKey && !ev.metaKey) return; ev.preventDefault(); applyWallZoom(state.viewZoom * (ev.deltaY < 0 ? 1.16 : 0.86), "none"); }, { passive: false });
        let dragX = 0, dragY = 0, startPanX = 0, startPanY = 0;
        addListener(wallCanvas, "mousedown", (ev) => { if (ev.button !== 0 || state.viewZoom <= 1.01) return; wallDragging = true; wallDragMoved = false; dragX = ev.clientX; dragY = ev.clientY; startPanX = state.panX; startPanY = state.panY; if (wallStage) wallStage.classList.add("is-panning"); });
        addListener(window, "mousemove", (ev) => {
          if (!wallDragging) return;
          const dx = ev.clientX - dragX, dy = ev.clientY - dragY, w = (wallStage && wallStage.clientWidth) || 800, h = (wallStage && wallStage.clientHeight) || 560;
          if (Math.hypot(dx, dy) > 4) wallDragMoved = true;
          state.panX = clamp(startPanX + dx, -w * (state.viewZoom - 1) * 0.52, w * (state.viewZoom - 1) * 0.52);
          state.panY = clamp(startPanY + dy, -h * (state.viewZoom - 1) * 0.52, h * (state.viewZoom - 1) * 0.52);
          paintPlate("mnemonic_wall", "none");
        });
        addListener(window, "mouseup", () => {
          if (!wallDragging) return;
          wallDragging = false;
          if (wallStage) wallStage.classList.remove("is-panning");
          if (wallDragMoved) { wallDragResetTimer = setTimeout(() => { wallDragMoved = false; wallDragResetTimer = null; }, 0); }
        });
        cleanups.push(() => { if (wallDragResetTimer != null) { clearTimeout(wallDragResetTimer); wallDragResetTimer = null; } });
      }
      bindPlateCanvas("mnemonic_wall", wallCanvas, () => ({ dossier, contentCache: contentCacheView, vizDocBudget: vizRegistry ? vizRegistry.budget : null }), () => ({ colorAxis: state.colorAxis, lodMode: state.lodMode, viewZoom: state.viewZoom, panX: state.panX, panY: state.panY, focusedBayId: state.focusedBayId || "", includeHarness: state.includeHarness, includeFixtures: state.includeFixtures, packageFilter: state.selectedPackageId || "", showReviewLens: state.showReviewLens }), {
        defaultCursor: () => (state.viewZoom > 1.01 ? "grab" : "default"),
        isDragging: () => wallDragging,
        suppressClick: () => wallDragMoved,
        onClick: (hit) => {
          if (hit.type === "bay") return setFocusedBay(hit.bayId, hit.bayLabel, hit.fileCount);
          const f = resolveHitFile(hit); if (f) openReader(f.path, 1);
        },
      });
    }

    // ── Band 5: Bow-Tie Core-Periphery Gravity Well & Blast-Radius Loom ─────
    const depsEl = $("band-dependencies");
    let sccPillEl = null, watershedEl = null;
    const updateSccPill = () => {
      if (!sccPillEl) return;
      const s = computeLiveSccSummary(dossier, !!state.edgeLayers["doc-link"]);
      sccPillEl.textContent = s.label;
      const cls = s.codeCycles > 0 ? "is-warn" : (s.activeCycles > 0 ? "is-doc-loop" : "is-clean");
      sccPillEl.className = `scc-pill ${cls}`;
    };
    const updateWatershedReadout = (hit) => {
      if (!watershedEl) return;
      if (hit && hit.file) {
        const upCnt = Number(hit.upstreamCount) || 0, dnCnt = Number(hit.downstreamCount) || 0;
        watershedEl.innerHTML = `<span><strong>${esc(hit.file.name)}</strong> <span style="color:var(--text-muted)">${esc(hit.file.path)}</span></span><span class="readout-metrics"><span>Blast Radius (Transitive Callers): <strong>${fmtNum(upCnt)}</strong> file${pl(upCnt)} (<strong>${fmtNum(hit.upstreamLoc || 0)}</strong> LOC)</span><span>Transitive Dependencies: <strong>${fmtNum(dnCnt)}</strong> file${pl(dnCnt)} (<strong>${fmtNum(hit.downstreamLoc || 0)}</strong> LOC)</span></span>`;
      } else {
        const docEdgeCnt = (dossier.edges && dossier.edges.doc ? dossier.edges.doc.length : 0);
        watershedEl.innerHTML = `<span class="readout-hint">Hover any node to trace live blast radius &amp; transitive dependencies · Click to open in VizDoc Reader</span><span class="readout-metrics"><span><strong>${fmtNum(kpis.codeEdges)}</strong> code edge${pl(kpis.codeEdges)}</span><span><strong>${fmtNum(docEdgeCnt)}</strong> doc link${pl(docEdgeCnt)}</span></span>`;
      }
    };
    if (depsEl) {
      depsEl.innerHTML = `<div class="band-head"><div><div class="band-kicker">05 · Core-Periphery Gravity Well &amp; Blast-Radius Loom</div><h2 class="band-title" id="h-dependencies">Bow-Tie Dependency Topology</h2><p class="band-sub">West consumers feed the central spine and East bedrock leaves; South holds isolated satellites. Toggle Doc Links on to see Markdown loops bloom in the nucleus.</p></div><div class="band-controls"><span class="scc-pill" id="scc-status-pill"></span></div></div><div class="dossier-plate"><div class="plate-toolbar"><div class="layer-pill-row">${EDGE_LAYERS.map((l) => `<button type="button" class="dossier-pill${state.edgeLayers[l.id] ? (l.id === "doc-link" ? " is-warn-active" : " is-active") : " is-off"}" data-edge-layer="${l.id}">${esc(l.label)}</button>`).join("")}</div><span style="font-size:11.5px;color:var(--text-muted)">Hover for live transitive watershed · Click to inspect</span></div><div class="dossier-stage stage-bowtie"><canvas id="canvas-bowtie"></canvas></div><div class="watershed-readout" id="watershed-readout"></div></div>`;
      sccPillEl = $("scc-status-pill"); watershedEl = $("watershed-readout");
      updateSccPill(); updateWatershedReadout(null);
      addListener(depsEl, "click", (ev) => {
        const lBtn = ev.target && ev.target.closest && ev.target.closest("[data-edge-layer]"); if (!lBtn) return;
        const id = lBtn.getAttribute("data-edge-layer"); state.edgeLayers[id] = !state.edgeLayers[id];
        lBtn.classList.toggle(id === "doc-link" ? "is-warn-active" : "is-active", state.edgeLayers[id]); lBtn.classList.toggle("is-off", !state.edgeLayers[id]);
        updateSccPill(); paintPlate("bowtie_loom", "layout");
      });
      bindPlateCanvas("bowtie_loom", $("canvas-bowtie"), () => dossier, () => ({ layers: { ...state.edgeLayers }, packageFilter: state.selectedPackageId || "", focusedFileIdx: state.focusedFileIdx, showReviewLens: state.showReviewLens }), {
        onHoverChange: (hit) => updateWatershedReadout(hit), onClick: (hit) => { const f = resolveHitFile(hit); if (f) openReader(f.path, 1); },
      });
    }

    // ── Band 6: Evolution CodeRiver + Lazy Folded-Paper Docs Contact Strip ──
    const evolutionEl = $("band-evolution");
    let riverCanvas = null, riverPainter = null, riverReadout = null, lastRiverRes = null, lastRiverSeries = [], docsStripEl = null;
    let docsExpanded = false, docThumbObserver = null, lastRiverPtr = { x: 0, y: 0 };

    function activeRiverConfig() {
      const gh = dossier.gitHistory || {}, riv = gh.river || {};
      const hasDelta = Array.isArray(riv.deltaSeries) && riv.deltaSeries.length > 0;
      const isChurn = state.riverMetric === "churn" && hasDelta;
      const rawSeries = isChurn ? riv.deltaSeries : (Array.isArray(riv.series) ? riv.series : []);
      return {
        gh, riv, isChurn,
        labels: Array.isArray(riv.labels) ? riv.labels : [],
        bucketCommits: Array.isArray(riv.bucketCommits) ? riv.bucketCommits : [],
        unit: isChurn ? "Δ LOC" : "LOC",
        labelValueMode: isChurn ? "sum" : "last",
        series: rawSeries.map((s) => ({
          id: s.id,
          label: s.name || s.label || s.id,
          color: safeColor(s.colorLight || s.color),
          dark: safeColor(s.colorDark || s.dark || s.colorLight),
          values: Array.isArray(s.values) ? s.values : [],
        })),
      };
    }

    function updateRiverReadout(hit) {
      if (!riverReadout) return;
      const cfg = activeRiverConfig(), gh = cfg.gh, authors = Array.isArray(gh.authors) ? gh.authors : [], ms = Array.isArray(gh.milestones) ? gh.milestones : [];
      const soloNote = state.riverSoloId ? ` · Solo: <strong>${esc(state.riverSoloId)}</strong> (click to unsolo)` : "";
      if (hit && hit.structuredTip) {
        const bIdx = hit.bucketIdx != null ? hit.bucketIdx : hit.structuredTip.bucketIdx;
        const bCommits = bIdx != null && cfg.bucketCommits[bIdx] != null ? Number(cfg.bucketCommits[bIdx]) : null;
        const metricTxt = cfg.isChurn ? `${fmtNum(hit.structuredTip.total)} Δ LOC churn` : `${fmtNum(hit.structuredTip.total)} net LOC`;
        const commitsTxt = bCommits != null ? ` · ${fmtNum(bCommits)} commit${pl(bCommits)}` : "";
        riverReadout.innerHTML = `<span><strong>${esc(hit.structuredTip.label)}</strong> · ${metricTxt}${commitsTxt}${soloNote}</span><span class="readout-metrics">${(hit.structuredTip.rows || []).slice(0, 4).map((r) => `<span><strong>${esc(r.label)}</strong> ${fmtNum(r.value)} (${r.pct}%)</span>`).join("") || '<span class="readout-hint">No activity in slice</span>'}</span>`;
      } else {
        riverReadout.innerHTML = `<span>Authors: ${formatAuthorsSummary(authors)}${soloNote}</span><span class="readout-hint">${ms.length} milestone${pl(ms.length)} · Hover streamgraph for slice breakdown · Click stream to solo</span>`;
      }
    }

    function paintRiver(transition) {
      const renderFn = CR && (CR.renderCodeRiver || CR.renderRiver);
      if (!riverCanvas || !riverPainter || typeof renderFn !== "function") return;
      const cfg = activeRiverConfig(), { gh, labels, series } = cfg;
      lastRiverSeries = series;
      const rect = riverCanvas.getBoundingClientRect(), w = Math.max(260, Math.round(rect.width || riverCanvas.clientWidth || 720)), h = Math.max(200, Math.round(rect.height || riverCanvas.clientHeight || 280));
      const firstTs = Number(gh.firstCommitTs || 0), span = Math.max(1, Number(gh.lastCommitTs || firstTs + 1) - firstTs), maxIdx = Math.max(0, labels.length - 1);
      const rawMs = Array.isArray(gh.milestones) ? gh.milestones : [];
      const keptMs = rawMs.length > 12 ? [rawMs[0], ...rawMs.slice(1).slice(-11)] : rawMs;
      const milestones = keptMs.map((m) => {
        const idx = m && m.bucketIdx != null && Number.isFinite(Number(m.bucketIdx))
          ? clamp(Math.round(Number(m.bucketIdx)), 0, maxIdx)
          : clamp(Math.round(((Number((m && m.ts) || firstTs) - firstTs) / span) * maxIdx), 0, maxIdx);
        return { idx, label: shortMilestone((m && (m.title || m.sha)) || ""), kind: m && m.kind === "pr-merge" ? "milestone" : "peak" };
      });
      lastRiverRes = riverPainter(w, h, transition || "none", (ctx, cw, ch) => renderFn(ctx, { x: 0, y: 0, w: cw, h: ch }, {
        labels, series, mode: state.riverMode, unit: cfg.unit, pal: getPal(),
        soloId: state.riverSoloId,
        padL: 56, padR: 24, padT: milestones.length ? 38 : 34, padB: 32, padding: { left: 56, right: 24, top: 34, bottom: 32 },
        hoverBucket: state.riverHoverBucket, hoverSeries: state.riverHoverSeries, labelValueMode: cfg.labelValueMode,
        overlays: milestones.length ? { milestones } : null,
      }));
    }

    function buildFallbackDocDisplayList(f, d) {
      const realLines = Math.max(1, displayLines(f) || displayLines(d));
      const desc = Object.assign(makeDocDesc(f), { loc: realLines });
      const hds = (d && Array.isArray(d.headings) ? d.headings : []).slice(0, 24);
      const coarseBlocks = [];
      const hasTopHeading = hds.some((hd) => hd && Number(hd.line) > 0 && Number(hd.line) <= 2);
      if (!hasTopHeading && ((d && d.title) || f.name)) coarseBlocks.push([0, 1, 1, String((d && d.title) || f.name)]);
      for (let hi = 0; hi < hds.length; hi++) {
        const hd = hds[hi];
        if (!hd || !hd.text) continue;
        const rawLn = Number(hd.line);
        const ln = rawLn > 0
          ? clamp(Math.round(rawLn), 1, realLines)
          : clamp(Math.round(1 + ((hi + 1) / (hds.length + 1)) * Math.max(1, realLines - 1)), 1, realLines);
        coarseBlocks.push([clamp((Number(hd.level) || 2) - 1, 0, 2), ln, ln, String(hd.text)]);
      }
      if (coarseBlocks.length) desc.doc = coarseBlocks;
      const dl = VZ.buildDisplayList(desc, null);
      dl.totalLines = realLines;
      if (dl.meta) dl.meta.totalLines = realLines;
      return dl;
    }

    function paintOneDocThumb(cv, force) {
      if (!cv || !VZ || !VZ.renderFitStrip) return;
      const p = cv.getAttribute("data-doc-path");
      if (!p) return;
      const raw = contentLoader ? contentLoader.getCached(p) : null;
      const stamp = `${isDark() ? 1 : 0}:${raw !== null ? 1 : 0}`;
      if (!force && cv._paintedStamp === stamp) return;
      cv._paintedStamp = stamp;
      const cw = Number(cv.getAttribute("data-cw")) || 110, ch = Number(cv.getAttribute("data-ch")) || 150;
      const f = filesByPath.get(p) || { i: -1, path: p, name: p.split("/").pop(), family: "markdown", role: "doc", loc: 0, physicalLoc: 0 }, d = docsByPath.get(p);
      const symCnt = d && d.headings ? d.headings.length : 0;
      if (raw != null) {
        const text = trimTrailingNl(raw);
        const desc = Object.assign(makeDocDesc(f), { loc: Math.max(1, displayLines(f) || displayLines(d)) });
        const dl = vizRegistry ? vizRegistry.getDisplayList(desc, text) : VZ.buildDisplayList(desc, text);
        VZ.renderFitStrip(cv, dl, getPal(), activeLodPolicy, { width: cw, height: ch, accentColor: fileAccent(f), registry: vizRegistry, ftTag: "MD", symCount: symCnt });
      } else {
        const dl = buildFallbackDocDisplayList(f, d);
        VZ.renderFitStrip(cv, dl, getPal(), activeLodPolicy, { width: cw, height: ch, accentColor: fileAccent(f), registry: null, ftTag: "MD", symCount: symCnt });
      }
    }

    function observeOrPaintDocThumbs(forceRepaint) {
      if (!docsStripEl || !VZ || !VZ.renderFitStrip) return;
      const canvases = Array.from(docsStripEl.querySelectorAll("canvas.doc-thumb-canvas"));
      if (typeof IntersectionObserver !== "function") {
        canvases.forEach((cv) => paintOneDocThumb(cv, !!forceRepaint));
        return;
      }
      if (docThumbObserver) { docThumbObserver.disconnect(); docThumbObserver = null; }
      const toObserve = [];
      for (const cv of canvases) {
        const wasPainted = Boolean(cv._paintedStamp);
        if (forceRepaint) cv._paintedStamp = null;
        if (forceRepaint && wasPainted) paintOneDocThumb(cv, true);
        else toObserve.push(cv);
      }
      if (!toObserve.length) return;
      docThumbObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            paintOneDocThumb(entry.target, !!forceRepaint);
            if (docThumbObserver) docThumbObserver.unobserve(entry.target);
          }
        }
      }, { rootMargin: "160px 0px" });
      toObserve.forEach((cv) => docThumbObserver.observe(cv));
    }
    cleanups.push(() => { if (docThumbObserver) { docThumbObserver.disconnect(); docThumbObserver = null; } });

    if (evolutionEl) {
      const gh = dossier.gitHistory || {}, footerOk = docsCatalog.filter((d) => d.hasGuidelinesFooter).length, staleCount = docsCatalog.reduce((a, d) => a + ((d.staleFindings && d.staleFindings.length) || 0), 0);
      const rankedDocs = docsCatalog.map((d) => ({ d, prom: (Number(d.inLinks) || 0) * 40 + displayLines(d) })).sort((a, b) => b.prom - a.prom || String(a.d.path).localeCompare(String(b.d.path)));
      const minP = rankedDocs.length ? rankedDocs[rankedDocs.length - 1].prom : 0, maxP = rankedDocs.length ? rankedDocs[0].prom : 1;
      const renderDocCardsHtml = () => {
        if (!rankedDocs.length) return '<span style="font-size:12px;color:var(--text-muted)">No Markdown documentation cataloged.</span>';
        const slice = docsExpanded ? rankedDocs : rankedDocs.slice(0, DOC_THUMB_INITIAL_CAP);
        const cardsHtml = slice.map(({ d, prom }) => {
          const s = Math.sqrt(clamp(maxP > minP ? (prom - minP) / (maxP - minP) : 0.5, 0, 1)), cw = Math.round(96 + s * 52), ch = Math.round(132 + s * 72);
          const dStale = (d.staleFindings && d.staleFindings.length) || 0, isStale = dStale > 0;
          const driftHtml = isStale ? ` <span class="doc-drift-badge" title="${esc(`${dStale} stale claim${pl(dStale)}`)}">&middot; ${dStale} drift</span>` : "";
          return `<button type="button" class="doc-thumb-card${isStale ? " is-stale" : ""}" data-preview-path="${esc(d.path)}" data-open-path="${esc(d.path)}"><canvas class="doc-thumb-canvas" data-doc-path="${esc(d.path)}" data-cw="${cw}" data-ch="${ch}" width="${cw}" height="${ch}" style="width:${cw}px;height:${ch}px"></canvas><span class="doc-thumb-meta" style="max-width:${Math.max(cw, 118)}px"><strong>${esc(d.title || d.path.split("/").pop())}</strong><span>${fmtNum(displayLines(d))}L &middot; ${d.inLinks || 0} in${driftHtml}</span></span></button>`;
        }).join("");
        const moreBtn = !docsExpanded && rankedDocs.length > DOC_THUMB_INITIAL_CAP
          ? `<button type="button" class="docs-show-all-btn" id="docs-show-all-btn">Show all ${fmtNum(rankedDocs.length)} documents</button>`
          : "";
        return cardsHtml + moreBtn;
      };

      const hasDelta = !!(gh.river && Array.isArray(gh.river.deltaSeries) && gh.river.deltaSeries.length > 0);
      const metricRowHtml = `<div class="river-metric-row">${RIVER_METRICS.map((mt) => `<button type="button" class="dossier-pill${state.riverMetric === mt.id ? " is-active" : ""}${mt.id === "churn" && !hasDelta ? " is-off" : ""}" data-river-metric="${mt.id}"${mt.id === "churn" && !hasDelta ? " disabled" : ""}>${esc(mt.label)}</button>`).join("")}</div>`;
      const commitsTotal = Number(gh.totalCommits) || 0;
      evolutionEl.innerHTML = `<div class="band-head"><div><div class="band-kicker">06 · Temporal Evolution &amp; Living Documentation</div><h2 class="band-title" id="h-evolution">Commit Cadence &amp; Visual Docs Contact Strip</h2><p class="band-sub">Subsystem activity streamgraph across git history, paired with folded-paper VizDoc thumbnails scaled by incoming link prominence and length.</p></div><div class="band-controls"><span class="prov-tag is-measured"><span class="prov-dot"></span>${fmtNum(commitsTotal)} commit${pl(commitsTotal)} · ${docsCatalog.length} doc${pl(docsCatalog.length)}</span></div></div><div class="dossier-plate"><div class="plate-toolbar"><div class="plate-toolbar-group"><div class="river-mode-row">${RIVER_MODES.map((m) => `<button type="button" class="dossier-pill${state.riverMode === m ? " is-active" : ""}" data-river-mode="${m}">${esc(m[0].toUpperCase() + m.slice(1))}</button>`).join("")}</div>${metricRowHtml}</div><span style="font-size:11.5px;color:var(--text-muted)">${fmtNum(commitsTotal)} commit${pl(commitsTotal)} · ${esc(gh.bucketUnit || "bucket")} buckets</span></div><div class="dossier-stage stage-river"><canvas id="canvas-river"></canvas></div><div class="river-hover-readout" id="river-hover-readout"></div></div><div class="docs-contact-head"><h3>Folded-Paper Documentation Contact Strip (${docsCatalog.length})</h3><div class="band-controls"><span class="prov-tag is-measured"><span class="prov-dot"></span>${footerOk}/${docsCatalog.length} guidelines footer</span><span class="sem-chip ${staleCount > 0 ? "tone-warn" : "tone-ok"}">${staleCount > 0 ? `${staleCount} stale finding${pl(staleCount)}` : "0 stale findings"}</span></div></div><div class="docs-contact-strip" id="docs-contact-strip">${renderDocCardsHtml()}</div>`;
      riverCanvas = $("canvas-river"); riverReadout = $("river-hover-readout"); docsStripEl = $("docs-contact-strip");
      riverPainter = riverCanvas ? createStagePainter(riverCanvas) : null;
      updateRiverReadout(null);
      addListener(evolutionEl, "click", (ev) => {
        const modeBtn = ev.target && ev.target.closest && ev.target.closest("[data-river-mode]");
        if (modeBtn) {
          state.riverMode = modeBtn.getAttribute("data-river-mode");
          evolutionEl.querySelectorAll("[data-river-mode]").forEach((x) => x.classList.toggle("is-active", x === modeBtn));
          return paintRiver("layout");
        }
        const metricBtn = ev.target && ev.target.closest && ev.target.closest("[data-river-metric]");
        if (metricBtn && !metricBtn.disabled) {
          state.riverMetric = metricBtn.getAttribute("data-river-metric");
          evolutionEl.querySelectorAll("[data-river-metric]").forEach((x) => x.classList.toggle("is-active", x === metricBtn));
          updateRiverReadout(null);
          return paintRiver("layout");
        }
        if (ev.target && ev.target.closest && ev.target.closest("#docs-show-all-btn")) {
          docsExpanded = true;
          if (docsStripEl) {
            docsStripEl.innerHTML = renderDocCardsHtml();
            observeOrPaintDocThumbs(false);
          }
        }
      });
      if (riverCanvas) {
        const applyRiverPointer = (clientX, clientY) => {
          if (!lastRiverRes) return;
          const rect = riverCanvas.getBoundingClientRect(), hit = lastRiverRes.hitTest(clientX - rect.left, clientY - rect.top), nb = hit ? hit.bucketIdx : null, ns = hit ? hit.seriesIdx : null;
          riverCanvas.style.cursor = hit && hit.seriesIdx != null ? "pointer" : "default";
          if (nb !== state.riverHoverBucket || ns !== state.riverHoverSeries) { state.riverHoverBucket = nb; state.riverHoverSeries = ns; updateRiverReadout(hit); paintRiver("hover"); }
          if (hit) showHover(hit, riverCanvas, "code_river", { x: clientX, y: clientY }, false); else if (dockCtrl) dockCtrl.scheduleHide(180);
        };
        addListener(riverCanvas, "mousemove", (ev) => {
          if (!lastRiverRes) return;
          lastRiverPtr = { x: ev.clientX, y: ev.clientY };
          if (dockCtrl && dockCtrl.shouldFreeze(lastRiverPtr, () => applyRiverPointer(lastRiverPtr.x, lastRiverPtr.y))) return;
          applyRiverPointer(ev.clientX, ev.clientY);
        });
        addListener(riverCanvas, "click", (ev) => {
          if (!lastRiverRes) return;
          const rect = riverCanvas.getBoundingClientRect(), hit = lastRiverRes.hitTest(ev.clientX - rect.left, ev.clientY - rect.top);
          if (hit && hit.seriesIdx != null && lastRiverSeries[hit.seriesIdx]) {
            const sid = lastRiverSeries[hit.seriesIdx].id;
            state.riverSoloId = state.riverSoloId === sid ? null : sid;
            updateRiverReadout(hit);
            paintRiver("layout");
          } else if (state.riverSoloId != null) {
            state.riverSoloId = null;
            updateRiverReadout(hit);
            paintRiver("layout");
          }
        });
        addListener(riverCanvas, "mouseleave", () => {
          riverCanvas.style.cursor = "default";
          state.riverHoverBucket = null; state.riverHoverSeries = null; updateRiverReadout(null); paintRiver("hover");
          if (dockCtrl) dockCtrl.scheduleHide(160);
        });
      }
    }

    // ── Unified Hover-First DOM Preview Delegator & Click-to-Read ───────────
    const pageEl = $("dossier-page"), footerEl = $("dossier-footer");
    let activeDomTrigger = null, lastDomTarget = null, lastDomPtr = { x: 0, y: 0 };

    function computeNoteYFor(el) {
      const terrainCanvas = $("canvas-terrain");
      const noteEl = el && (el.classList && el.classList.contains("margin-note") ? el : (el.closest && el.closest(".margin-note")));
      if (!noteEl || !terrainCanvas || typeof terrainCanvas.getBoundingClientRect !== "function" || typeof noteEl.getBoundingClientRect !== "function") return null;
      const tRect = terrainCanvas.getBoundingClientRect(), nRect = noteEl.getBoundingClientRect();
      const th = tRect.height || terrainCanvas.clientHeight || 540;
      return Math.max(20, Math.min(Math.max(20, th - 20), (nRect.top + nRect.height * 0.5) - tRect.top));
    }

    function bindDomHoverPreview() {
      if (!pageEl) return;
      function activateDomTrigger(trig, ptr) {
        activeDomTrigger = trig;
        const stage = (trig.closest && trig.closest("#docs-contact-strip")) || (trig.closest && trig.closest(".dossier-band")) || pageEl;
        const plateId = stage.id || "dossier-dom", prefSide = trig.closest && trig.closest(".marginalia-col") ? "left" : null;
        const pPath = trig.getAttribute("data-preview-path");
        if (pPath) {
          const f = filesByPath.get(pPath), aid = trig.getAttribute("data-ann-id") || (trig.closest && trig.closest(".margin-note") && trig.closest(".margin-note").getAttribute("data-ann-id"));
          if (aid) {
            const nextNoteY = computeNoteYFor(trig);
            if (state.hoveredAnnotationId !== aid || state.hoveredNoteY !== nextNoteY) {
              state.hoveredAnnotationId = aid; state.hoveredNoteY = nextNoteY;
              highlightMarginNote(aid, false); paintPlate("complexity_terrain", "hover"); paintPlate("arch_blueprint", "hover");
            }
          }
          if (f) { const ae = aid ? annById.get(aid) : null; showHover({ id: `dom:${pPath}`, type: "file", file: f, line: Math.max(1, Number(trig.getAttribute("data-preview-line")) || 1), note: trig.getAttribute("data-preview-note") || "", annotation: ae ? ae.ann : null, annIndex: ae ? ae.num : null }, stage, plateId, ptr, false, prefSide); }
          return;
        }
        if (trig.classList.contains("pkg-chip")) {
          const pid = trig.getAttribute("data-pkg-id"), pkg = pkgById.get(pid);
          if (pkg) { state.hoveredPackageId = pid; syncPkgChipStates(); paintPlate("arch_blueprint", "hover"); const ep = (pkg.entrypoints || []).find((p) => filesByPath.has(p)); showHover({ id: `chip:${pid}`, type: "package", pkg, file: ep ? filesByPath.get(ep) : null }, stage, "band-architecture", ptr, false); }
          return;
        }
        if (trig.classList.contains("margin-note")) {
          const aid = trig.getAttribute("data-ann-id"), ae = annById.get(aid);
          if (ae) {
            state.hoveredAnnotationId = aid; state.hoveredNoteY = computeNoteYFor(trig);
            highlightMarginNote(aid, false); paintPlate("complexity_terrain", "hover"); paintPlate("arch_blueprint", "hover");
            showHover({ id: `note:${aid}`, type: "annotation", annotation: ae.ann, annIndex: ae.num, file: filesByPath.get(trig.getAttribute("data-primary-path") || "") || null, line: Math.max(1, Number(trig.getAttribute("data-primary-line")) || 1) }, stage, "band-complexity", ptr, false, "left");
          }
          return;
        }
        const sKey = trig.getAttribute("data-preview-summary"), sum = sKey && summaryPreviews.get(sKey);
        if (sum) showHover({ id: `sum:${sKey}`, tooltipSpec: sum.spec, file: sum.file || null }, stage, plateId, ptr, false);
      }
      addListener(pageEl, "mouseover", (ev) => {
        if (!ev.target || typeof ev.target.closest !== "function") return;
        lastDomTarget = ev.target;
        lastDomPtr = { x: ev.clientX, y: ev.clientY };
        const trig = ev.target.closest("[data-preview-path], [data-preview-summary], .pkg-chip, .margin-note");
        if (!trig || trig === activeDomTrigger) return;
        const ptr = { x: ev.clientX, y: ev.clientY };
        if (dockCtrl && dockCtrl.shouldFreeze(ptr, () => {
          if (lastDomTarget && typeof trig.contains === "function" && trig.contains(lastDomTarget)) {
            activateDomTrigger(trig, lastDomPtr);
          }
        })) return;
        activateDomTrigger(trig, ptr);
      });
      addListener(pageEl, "mouseout", (ev) => {
        const rel = ev.relatedTarget;
        if (!rel || (typeof pageEl.contains === "function" && !pageEl.contains(rel))) lastDomTarget = null;
        if (!activeDomTrigger) return;
        if (rel && typeof activeDomTrigger.contains === "function" && activeDomTrigger.contains(rel)) return;
        const prev = activeDomTrigger; activeDomTrigger = null;
        // Retain linked highlights while pointer crosses into the docked hover card
        if (rel && hoverPanel && typeof hoverPanel.contains === "function" && hoverPanel.contains(rel)) return;
        if (prev.classList.contains("pkg-chip") && !(rel && rel.closest && rel.closest(".pkg-chip"))) { state.hoveredPackageId = null; syncPkgChipStates(); paintPlate("arch_blueprint", "hover"); }
        const prevNote = prev.closest && prev.closest(".margin-note");
        if (prevNote && !(rel && rel.closest && rel.closest(".margin-note") === prevNote)) { state.hoveredAnnotationId = null; state.hoveredNoteY = null; highlightMarginNote(null, false); paintPlate("complexity_terrain", "hover"); paintPlate("arch_blueprint", "hover"); }
        if (dockCtrl) dockCtrl.scheduleHide(180);
      });
      addListener(pageEl, "click", (ev) => {
        if (!ev.target || typeof ev.target.closest !== "function") return;
        const b = ev.target.closest("[data-open-path], [data-preview-path]");
        if (!b || b.classList.contains("pkg-chip")) return;
        const p = b.getAttribute("data-open-path") || b.getAttribute("data-preview-path");
        if (p) openReader(p, Math.max(1, Number(b.getAttribute("data-open-line") || b.getAttribute("data-preview-line")) || 1));
      });
    }
    bindDomHoverPreview();

    // ── Lightweight Band Scrollspy for Sticky Top Nav ───────────────────────
    if (typeof IntersectionObserver === "function" && deckEl) {
      const bandIds = ["band-overview", "band-architecture", "band-complexity", "band-anatomy", "band-dependencies", "band-evolution"];
      const bandEls = bandIds.map((id) => $(id)).filter(Boolean);
      if (bandEls.length) {
        const navObserver = new IntersectionObserver((entries) => {
          let best = null;
          for (const en of entries) {
            if (en.isIntersecting && (!best || en.intersectionRatio > best.intersectionRatio)) best = en;
          }
          if (best && best.target && best.target.id) setActiveNavBand(best.target.id);
        }, { rootMargin: "-18% 0px -65% 0px", threshold: [0, 0.25, 0.6] });
        bandEls.forEach((el) => navObserver.observe(el));
        cleanups.push(() => navObserver.disconnect());
      }
    }

    if (footerEl) {
      const prof = dossier.profile || {};
      footerEl.innerHTML = `<span>Schema <code>${esc(dossier.schema || "vizz.dossier/1")}</code> · Profile: <strong>${esc(prof.name || prof.id || "generic")}</strong> · Generated ${esc(dossier.generatedAt || "")}</span><span>Hover-first orientation powered by <code>@vizz/web-kit</code> · Press <span class="kbd-hint">⌘K</span> or <span class="kbd-hint">/</span> to jump to any symbol</span>`;
    }

    // ── Background Content Warming + Global Repaint & Resize Lifecycle ──────
    let disposed = false;
    if (contentLoader && typeof contentLoader.warmEmbedded === "function") {
      contentLoader.warmEmbedded().then((arch) => {
        if (disposed) return;
        if (arch && typeof arch === "object") {
          contentWarmEpoch += 1;
          paintPlate("mnemonic_wall", "none");
          observeOrPaintDocThumbs(true);
        }
      });
    }

    function repaintAllCanvases(transition, optsRepaint) {
      const ro = optsRepaint || {};
      const attr = isDark() ? "data-col-d" : "data-col-l";
      if (pageEl) pageEl.querySelectorAll("[data-col-l]").forEach((el) => { el.style.background = el.getAttribute(attr); });
      mountedPlates.forEach((p) => p.paint(transition || "none"));
      paintRiver(transition || "none");
      if (!ro.skipDocThumbs) observeOrPaintDocThumbs(false);
      if (readerOpen && tileRibbon && readerFile) tileRibbon.setTheme(getPal(), fileAccent(readerFile));
    }

    let resizeTimer = null;
    let lastPageW = pageEl ? (pageEl.clientWidth || 0) : 0;
    const scheduleResizeRepaint = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resizeTimer = null;
        repaintAllCanvases("none", { skipDocThumbs: true });
        if (tileRibbon) tileRibbon.resize();
      }, 80);
    };
    cleanups.push(() => { if (resizeTimer != null) { clearTimeout(resizeTimer); resizeTimer = null; } });

    addListener(window, "resize", scheduleResizeRepaint);
    addListener(window, "scroll", () => {
      const pinned = !!(dockCtrl && dockCtrl.isPinned());
      if (!pinned && ((dockCtrl && dockCtrl.isVisible()) || state.hoveredPackageId || state.hoveredAnnotationId)) {
        snapHideHover();
      }
    }, { passive: true });

    if (typeof ResizeObserver === "function" && pageEl) {
      const ro = new ResizeObserver(() => {
        const curW = pageEl.clientWidth || 0;
        if (curW === lastPageW) return;
        lastPageW = curW;
        scheduleResizeRepaint();
      });
      ro.observe(pageEl);
      cleanups.push(() => ro.disconnect());
    }

    repaintAllCanvases("none");

    function dispose() {
      if (disposed) return;
      disposed = true;
      for (let i = cleanups.length - 1; i >= 0; i--) {
        try { cleanups[i](); } catch (_err) { /* ignore cleanup error */ }
      }
      cleanups.length = 0;
      for (const comp of stageCompositors) {
        if (comp && typeof comp.destroy === "function") comp.destroy();
      }
      stageCompositors.length = 0;
      mountedPlates.clear();
    }

    const getPlateStats = () => {
      const res = {};
      mountedPlates.forEach((entry, id) => {
        if (entry.renderer && typeof entry.renderer.getStats === "function") res[id] = entry.renderer.getStats();
      });
      return res;
    };

    return { state, openReader, closeReader, openCmdk, closeCmdk, repaintAllCanvases, setSelectedPackage, setFocusedBay, setReviewLens, getPlateStats, dispose };
  }

  const VizzDossierApp = { esc, safeColor, safeHref, buildSearchIndex, searchDossier, renderMarkdownHtml, renderSourceHtml, computeLiveSccSummary, mount };
  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierApp;
  if (typeof window !== "undefined") window.VizzDossierApp = VizzDossierApp;
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
