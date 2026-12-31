// First-class metabrowser plugin adapter for the Vizz Repository & Lean 4 Atlas.
// Uses the standalone extra_scripts bundling model: copy the six flat scripts declared
// in plugin.toml extra_scripts from typescript/src/ beside plugin.toml when installing
// into a metabrowser plugins directory.
// Follows the metabrowser Plugin SDK staged-handoff contract: mounts via appendChild
// without destroying outgoing siblings before ready, cancelPending() halts in-flight
// fetches, rAF loops, timers, and animations without clearing DOM, and dispose()
// releases all owned resources and removes ONLY its own root node idempotently.

const DEFAULT_FALLBACK_COLOR = "#64748b";
const REGISTERED_KINDS = Object.freeze(["directory", "repository", "folder"]);

const RE_HEX_6 = /^#[0-9a-f]{6}$/i;
const RE_HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const NUM_TOK = "[-+]?(?:\\d+\\.?\\d*|\\.\\d+)%?";
const HUE_TOK = "[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:deg|rad|grad|turn)?";
const RE_RGB_COMMA = new RegExp(
  `^rgba?\\(\\s*(${NUM_TOK})\\s*,\\s*(${NUM_TOK})\\s*,\\s*(${NUM_TOK})(?:\\s*,\\s*${NUM_TOK})?\\s*\\)$`,
  "i"
);
const RE_RGB_SPACE = new RegExp(
  `^rgba?\\(\\s*(${NUM_TOK})\\s+(${NUM_TOK})\\s+(${NUM_TOK})(?:\\s*\\/\\s*${NUM_TOK})?\\s*\\)$`,
  "i"
);
const RE_HSL_COMMA = new RegExp(
  `^hsla?\\(\\s*${HUE_TOK}\\s*,\\s*${NUM_TOK}\\s*,\\s*${NUM_TOK}(?:\\s*,\\s*${NUM_TOK})?\\s*\\)$`,
  "i"
);
const RE_HSL_SPACE = new RegExp(
  `^hsla?\\(\\s*${HUE_TOK}\\s+${NUM_TOK}\\s+${NUM_TOK}(?:\\s*\\/\\s*${NUM_TOK})?\\s*\\)$`,
  "i"
);
const RE_OKLCH = new RegExp(
  `^oklch\\(\\s*(none|${NUM_TOK})\\s+(none|${NUM_TOK})\\s+(none|${HUE_TOK})(?:\\s*\\/\\s*(?:none|${NUM_TOK}))?\\s*\\)$`,
  "i"
);

function hasOwn(obj, key) {
  return obj != null && typeof obj === "object" && Object.prototype.hasOwnProperty.call(obj, key);
}

function getVizCanvas() {
  const vc = globalThis.VizCanvas;
  return vc && typeof vc === "object" ? vc : null;
}

function getAtlasShell() {
  const sh = globalThis.AtlasShell;
  return sh && typeof sh === "object" ? sh : null;
}

function getVizDoc() {
  const vz = globalThis.VizDoc;
  return vz && typeof vz === "object" ? vz : null;
}

function getTooltipDock() {
  const td = globalThis.TooltipDock;
  return td && typeof td === "object" ? td : null;
}

function getCanvasMotion() {
  const cm = globalThis.CanvasMotion;
  return cm && typeof cm === "object" ? cm : null;
}

function getCodeRiver() {
  const cr = globalThis.CodeRiver;
  return cr && typeof cr === "object" ? cr : null;
}

function escHtml(raw) {
  const vc = getVizCanvas();
  if (vc && typeof vc.escHtml === "function") return vc.escHtml(raw);
  return String(raw == null ? "" : raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function byteToHex(b) {
  const n = Math.round(Math.max(0, Math.min(255, Number.isFinite(b) ? b : 0)));
  return n < 16 ? "0" + n.toString(16) : n.toString(16);
}

function linearToSrgbChannel(x) {
  const c = Math.max(0, Math.min(1, x));
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

function oklchToLinearSrgb(L, C, hDeg) {
  const hRad = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const bv = C * Math.sin(hRad);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * bv;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * bv;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * bv;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return {
    r: +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  };
}

function inLinearSrgbGamut(rgb) {
  const eps = 1e-6;
  return (
    rgb.r >= -eps &&
    rgb.r <= 1 + eps &&
    rgb.g >= -eps &&
    rgb.g <= 1 + eps &&
    rgb.b >= -eps &&
    rgb.b <= 1 + eps
  );
}

function oklchToHexFallback(L, C, hDeg) {
  const safeL = Number.isFinite(L) ? Math.max(0, Math.min(1, L)) : 0.5;
  const safeC = Number.isFinite(C) && C > 0 ? Math.min(C, 0.5) : 0;
  const safeH = Number.isFinite(hDeg) ? ((hDeg % 360) + 360) % 360 : 0;
  if (safeL <= 0) return "#000000";
  if (safeL >= 1) return "#ffffff";
  let rgb = oklchToLinearSrgb(safeL, safeC, safeH);
  if (safeC > 0 && !inLinearSrgbGamut(rgb)) {
    let lo = 0;
    let hi = safeC;
    let best = oklchToLinearSrgb(safeL, 0, safeH);
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) * 0.5;
      const cand = oklchToLinearSrgb(safeL, mid, safeH);
      if (inLinearSrgbGamut(cand)) {
        lo = mid;
        best = cand;
      } else {
        hi = mid;
      }
    }
    rgb = best;
  }
  return (
    "#" +
    byteToHex(Math.round(linearToSrgbChannel(rgb.r) * 255)) +
    byteToHex(Math.round(linearToSrgbChannel(rgb.g) * 255)) +
    byteToHex(Math.round(linearToSrgbChannel(rgb.b) * 255))
  );
}

function parseOklchL(tok) {
  if (tok.toLowerCase() === "none") return 0;
  const v = parseFloat(tok);
  return tok.endsWith("%") ? v / 100 : v;
}

function parseOklchC(tok) {
  if (tok.toLowerCase() === "none") return 0;
  const v = parseFloat(tok);
  return tok.endsWith("%") ? v * 0.004 : v;
}

function parseOklchH(tok) {
  const lower = tok.toLowerCase();
  if (lower === "none") return 0;
  const v = parseFloat(lower);
  if (lower.endsWith("rad")) return v * (180 / Math.PI);
  if (lower.endsWith("grad")) return v * 0.9;
  if (lower.endsWith("turn")) return v * 360;
  return v;
}

function parseRgbChan(tok) {
  const v = parseFloat(tok);
  if (!Number.isFinite(v)) return 0;
  return tok.endsWith("%") ? (v / 100) * 255 : v;
}

function normalizeCssColorToHex(raw, fallbackHex) {
  const fb =
    typeof fallbackHex === "string" && RE_HEX_6.test(fallbackHex.trim())
      ? fallbackHex.trim().toLowerCase()
      : DEFAULT_FALLBACK_COLOR;
  if (typeof raw !== "string") return fb;
  const s = raw.trim();
  if (!s || s.length > 64 || /[\x00-\x1f\x7f;{}'"`\\<>]/.test(s)) return fb;

  if (RE_HEX_COLOR.test(s)) {
    const body = s.slice(1).toLowerCase();
    if (body.length === 3 || body.length === 4) {
      return "#" + body[0] + body[0] + body[1] + body[1] + body[2] + body[2];
    }
    return "#" + body.slice(0, 6);
  }

  const okM = RE_OKLCH.exec(s);
  if (okM) {
    const L = parseOklchL(okM[1]);
    const C = parseOklchC(okM[2]);
    const H = parseOklchH(okM[3]);
    if (Number.isFinite(L) && Number.isFinite(C) && Number.isFinite(H)) {
      const vc = getVizCanvas();
      const hex =
        vc && typeof vc.oklchToHex === "function"
          ? vc.oklchToHex(L, C, H)
          : oklchToHexFallback(L, C, H);
      if (typeof hex === "string" && RE_HEX_6.test(hex)) {
        return hex.toLowerCase();
      }
    }
    return fb;
  }

  const rgbM = RE_RGB_COMMA.exec(s) || RE_RGB_SPACE.exec(s);
  if (rgbM) {
    return (
      "#" +
      byteToHex(parseRgbChan(rgbM[1])) +
      byteToHex(parseRgbChan(rgbM[2])) +
      byteToHex(parseRgbChan(rgbM[3]))
    );
  }

  return fb;
}

function isAllowedCssColor(s) {
  if (typeof s !== "string") return false;
  if (!s || s.length > 64 || /[\x00-\x1f\x7f;{}'"`\\<>]/.test(s)) return false;
  return (
    RE_HEX_COLOR.test(s) ||
    RE_RGB_COMMA.test(s) ||
    RE_RGB_SPACE.test(s) ||
    RE_HSL_COMMA.test(s) ||
    RE_HSL_SPACE.test(s) ||
    RE_OKLCH.test(s)
  );
}

function safeCssColor(raw, fallback = DEFAULT_FALLBACK_COLOR) {
  const vc = getVizCanvas();
  if (vc && typeof vc.safeCssColor === "function") return vc.safeCssColor(raw, fallback);
  const fbCand = typeof fallback === "string" ? fallback.trim() : "";
  const fb = isAllowedCssColor(fbCand) ? fbCand : DEFAULT_FALLBACK_COLOR;
  if (typeof raw !== "string") return fb;
  const s = raw.trim();
  return isAllowedCssColor(s) ? s : fb;
}

function computeHoverColor(hex, isDark) {
  const safe = safeCssColor(hex, DEFAULT_FALLBACK_COLOR);
  const vc = getVizCanvas();
  if (vc && typeof vc.hoverColor === "function" && RE_HEX_COLOR.test(safe)) {
    return vc.hoverColor(safe, !!isDark);
  }
  return safe;
}

function deriveDarkSeriesColor(lightHex, fallbackDarkHex) {
  const safeLight = safeCssColor(lightHex, DEFAULT_FALLBACK_COLOR);
  if (typeof fallbackDarkHex === "string" && fallbackDarkHex.trim()) {
    const cand = safeCssColor(fallbackDarkHex, "");
    if (cand && cand.toLowerCase() !== safeLight.toLowerCase()) return cand;
  }
  const vc = getVizCanvas();
  if (
    vc &&
    typeof vc.hexToOklch === "function" &&
    typeof vc.oklchToHex === "function" &&
    RE_HEX_COLOR.test(safeLight)
  ) {
    const ok = vc.hexToOklch(safeLight);
    if (ok) {
      const liftedL = Math.min(0.8, Math.max(ok.L + 0.16, 0.68));
      const liftedC = Math.min(0.22, ok.C * 1.05);
      return vc.oklchToHex(liftedL, liftedC, ok.h);
    }
  }
  return safeLight;
}

function formatCount(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return "0";
  return Math.round(num).toLocaleString("en-US");
}

function safeNonNegInt(n) {
  const num = Number(n);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
}

function inferVizDocFileType(pathStr, ft) {
  const explicit = typeof ft === "string" ? ft.trim().toLowerCase() : "";
  if (explicit === "lean" || explicit === "lean4") return "lean4";
  if (
    explicit === "markdown" ||
    explicit === "rust" ||
    explicit === "python" ||
    explicit === "typescript" ||
    explicit === "javascript" ||
    explicit === "json" ||
    explicit === "jsonl" ||
    explicit === "toml" ||
    explicit === "yaml"
  ) {
    return explicit;
  }
  const lower = String(pathStr || "").toLowerCase();
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "markdown";
  if (lower.endsWith(".lean")) return "lean4";
  if (lower.endsWith(".rs")) return "rust";
  if (lower.endsWith(".py") || lower.endsWith(".pyi")) return "python";
  if (lower.endsWith(".ts") || lower.endsWith(".tsx")) return "typescript";
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) return "javascript";
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".jsonl")) return "jsonl";
  if (lower.endsWith(".toml")) return "toml";
  if (lower.endsWith(".yaml") || lower.endsWith(".yml")) return "yaml";
  return "text";
}

function inferVizDocKind(cat, ft) {
  if (cat === "doc" || ft === "markdown") return "doc";
  if (cat === "data" || ft === "json" || ft === "jsonl" || ft === "toml" || ft === "yaml") {
    return "data";
  }
  return "code";
}

function clearElementChildren(container) {
  if (!container) return;
  if (typeof container.replaceChildren === "function") {
    container.replaceChildren();
    return;
  }
  if (Array.isArray(container.children)) {
    for (const child of container.children.slice()) {
      if (typeof container.removeChild === "function") container.removeChild(child);
    }
  }
}

function mountChildOnly(container, node) {
  if (!container || !node) return;
  if (typeof container.replaceChildren === "function") {
    container.replaceChildren(node);
    return;
  }
  clearElementChildren(container);
  if (typeof container.appendChild === "function") {
    container.appendChild(node);
  }
}

function renderSafeTooltip(spec) {
  const vc = getVizCanvas();
  if (vc && typeof vc.renderTooltipSpec === "function") {
    return vc.renderTooltipSpec(spec);
  }
  const s = spec && typeof spec === "object" ? spec : {};
  const title = s.title == null ? "" : String(s.title);
  const path = s.path == null ? "" : String(s.path);
  const parts = [];
  if (Array.isArray(s.badges) && s.badges.length > 0) {
    const chips = s.badges
      .filter((b) => b && b.label != null && String(b.label) !== "")
      .map((b) => {
        const tone =
          b.tone === "danger" || b.tone === "warn" || b.tone === "ok" || b.tone === "accent"
            ? ` is-${b.tone}`
            : "";
        const col = b.color ? safeCssColor(b.color) : "";
        const styleAttr = col ? ` style="color:${col}"` : "";
        const dot = col
          ? `<span style="width:var(--swatch-size,8px);height:var(--swatch-size,8px);border-radius:var(--swatch-radius,0);background:${col};display:inline-block;margin-right:4px;vertical-align:middle"></span>`
          : "";
        return `<span class="ht-status-chip${tone}"${styleAttr}>${dot}${escHtml(b.label)}</span>`;
      })
      .join("");
    if (chips) parts.push(`<div class="ht-fam-row">${chips}</div>`);
  }
  if (Array.isArray(s.kpis) && s.kpis.length > 0) {
    const validKpis = s.kpis.filter((k) => k && k.label != null);
    const kpiHtml = validKpis
      .map(
        (k) =>
          `<div class="ht-kpi"><strong>${escHtml(k.value == null ? "" : k.value)}</strong>` +
          `<span>${escHtml(k.label)}</span></div>`
      )
      .join("");
    if (kpiHtml) {
      const gridStyle =
        validKpis.length < 4
          ? ` style="grid-template-columns:repeat(${validKpis.length},minmax(0,1fr))"`
          : "";
      parts.push(`<div class="ht-kpis"${gridStyle}>${kpiHtml}</div>`);
    }
  }
  if (s.note != null && String(s.note).trim() !== "") {
    parts.push(`<div class="ht-secondary">${escHtml(s.note)}</div>`);
  }
  const html = parts.join("");
  const titleHtml = escHtml(title);
  const pathHtml = escHtml(path);
  return {
    title,
    path,
    html,
    titleHtml,
    pathHtml,
    cardHtml:
      `<div class="ht-title">${titleHtml}</div>` +
      (path ? `<div class="ht-path">${pathHtml}</div>` : "") +
      `<div class="ht-meta">${html}</div>`,
  };
}

/**
 * Read live host theme tokens from `metabrowser` CSS custom properties without mutating `doc`.
 * Normalizes OKLCH/RGB/hex color tokens to Canvas2D-safe `#rrggbb` hex strings via
 * `VizCanvas.oklchToHex` when available, and falls back cleanly in browserless environments.
 */
export function readHostTheme(doc) {
  const targetDoc =
    doc !== undefined ? doc : typeof document !== "undefined" ? document : null;
  const rootEl = targetDoc && targetDoc.documentElement ? targetDoc.documentElement : null;

  let isDark = false;
  if (rootEl) {
    if (rootEl.dataset && rootEl.dataset.theme === "dark") {
      isDark = true;
    } else if (
      typeof rootEl.getAttribute === "function" &&
      rootEl.getAttribute("data-theme") === "dark"
    ) {
      isDark = true;
    }
  }

  const getCsFn =
    targetDoc &&
    targetDoc.defaultView &&
    typeof targetDoc.defaultView.getComputedStyle === "function"
      ? (el) => targetDoc.defaultView.getComputedStyle(el)
      : typeof getComputedStyle === "function"
        ? getComputedStyle
        : null;

  let cs = null;
  if (rootEl && getCsFn) {
    try {
      cs = getCsFn(rootEl);
    } catch (_) {
      cs = null;
    }
  }

  const v = (prop, fallback) => {
    if (!cs || typeof cs.getPropertyValue !== "function") return fallback;
    const raw = cs.getPropertyValue(prop);
    const trimmed = raw == null ? "" : String(raw).trim();
    return trimmed || fallback;
  };
  const vAny = (props, fallback) => {
    for (const prop of props) {
      const val = v(prop, "");
      if (val) return val;
    }
    return fallback;
  };
  const cAny = (props, fallbackHex) => normalizeCssColorToHex(vAny(props, ""), fallbackHex);
  const wt = (prop, fallback) => {
    const n = Math.round(parseFloat(v(prop, "")));
    return Number.isFinite(n) && n >= 100 && n <= 900 ? n : fallback;
  };

  return {
    isDark,
    fontSans: v(
      "--font-sans",
      '"Public Sans", "Source Sans 3 Variable", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    ),
    fontSerif: v(
      "--font-serif",
      v("--kpress-host-font-serif", '"Gelasio", "KPress Quotes", "PT Serif", Georgia, serif')
    ),
    fontMono: v("--font-mono", '"Google Sans Code", ui-monospace, "SF Mono", Menlo, Consolas, monospace'),
    weightNormal: wt("--weight-normal", 400),
    weightMedium: wt("--weight-medium", 550),
    weightBold: wt("--weight-bold", 700),
    weightProseNormal: wt("--mb-prose-body-weight", 400),
    weightProseHeading: wt("--mb-prose-heading-weight", 400),
    weightProseBold: wt("--mb-prose-bold-weight", 610),
    weightMonoNormal: wt("--mb-mono-body-weight", 400),
    weightMonoBold: wt("--mb-mono-bold-weight", 580),
    fontEpoch: Number(globalThis.__metabrowserFontEpoch) || 0,
    surface: cAny(["--viz-surface", "--surface", "--bg"], isDark ? "#1f232d" : "#ffffff"),
    surfaceRaised: cAny(
      ["--viz-surface-raised", "--surface-raised", "--sidebar-bg", "--header-bg"],
      isDark ? "#1b1e27" : "#f8fafc"
    ),
    bg: cAny(["--bg", "--viz-surface"], isDark ? "#15171e" : "#fafafa"),
    bgSubtle: cAny(["--viz-surface-sunken", "--bg-subtle", "--header-bg"], isDark ? "#1d2029" : "#f3f4f6"),
    hoverBg: cAny(["--hover-bg", "--viz-surface-hover"], isDark ? "#2d3340" : "#f1f5f9"),
    border: cAny(["--viz-border", "--border"], isDark ? "#373d48" : "#cbd5e1"),
    borderStrong: cAny(["--viz-border-strong", "--border-strong", "--border"], isDark ? "#49515f" : "#94a3b8"),
    borderSubtle: cAny(["--viz-border-subtle", "--border-subtle", "--border"], isDark ? "#353b45" : "#e2e8f0"),
    text: cAny(["--viz-text", "--text"], isDark ? "#e7ebef" : "#121212"),
    textMeta: cAny(["--viz-text-meta", "--text-sec", "--text"], isDark ? "#b9c0cb" : "#384252"),
    textMuted: cAny(["--muted", "--viz-text-muted", "--text-muted"], isDark ? "#a4acb7" : "#64748b"),
    accent: cAny(["--link", "--accent"], isDark ? "#68b5f8" : "#1474b8"),
    accentSoft: cAny(["--highlight-bg", "--status-info-bg", "--accent-soft"], isDark ? "#183356" : "#dcebfe"),
    codeBg: cAny(["--code-bg", "--viz-surface-sunken"], isDark ? "#262b36" : "#f5f7fa"),
    statusError: cAny(["--status-error-text", "--danger"], isDark ? "#ff7064" : "#cc2929"),
    statusWarn: cAny(["--status-warning-text", "--warn"], isDark ? "#ff9858" : "#b35507"),
    statusOk: cAny(["--status-success-text", "--ok"], isDark ? "#67d28a" : "#15803d"),
  };
}

function extractDatasetsMap(rawPayload) {
  const emptyMap = Object.create(null);
  if (!rawPayload || typeof rawPayload !== "object") {
    return { datasets: emptyMap, rootName: "Repository", error: null };
  }
  if (rawPayload.type === "plugin_error") {
    const detail =
      typeof rawPayload.detail === "string" && rawPayload.detail.trim()
        ? rawPayload.detail.trim()
        : "Atlas sidekick returned an error";
    return { datasets: emptyMap, rootName: "Repository", error: detail };
  }
  if (
    typeof rawPayload.error === "string" &&
    rawPayload.error.trim() &&
    !rawPayload.datasets &&
    !rawPayload.files
  ) {
    return { datasets: emptyMap, rootName: "Repository", error: rawPayload.error.trim() };
  }

  const rootName =
    typeof rawPayload.root === "string" && rawPayload.root.trim()
      ? rawPayload.root.trim()
      : rawPayload.meta &&
          typeof rawPayload.meta.name === "string" &&
          rawPayload.meta.name.trim()
        ? rawPayload.meta.name.trim()
        : "Repository";

  // 1. Sidekick envelope: { datasets: { fdu_full, fdu_crates, lean_full }, overview, meta }
  if (
    rawPayload.datasets &&
    typeof rawPayload.datasets === "object" &&
    !Array.isArray(rawPayload.datasets)
  ) {
    const dsMap = Object.create(null);
    for (const [k, val] of Object.entries(rawPayload.datasets)) {
      if (val && typeof val === "object" && Array.isArray(val.files)) {
        dsMap[k] = val;
      }
    }
    return { datasets: dsMap, rootName, error: null };
  }

  // 2. Single dataset object: { id, files: [...], stats: {...} }
  if (Array.isArray(rawPayload.files)) {
    const dsId =
      typeof rawPayload.id === "string" && rawPayload.id ? rawPayload.id : "fdu_full";
    const dsMap = Object.create(null);
    dsMap[dsId] = rawPayload;
    return { datasets: dsMap, rootName, error: null };
  }

  // 3. Raw build_all() dict: { fdu_full: {...}, fdu_crates: {...}, lean_full: {...} }
  const dsMap = Object.create(null);
  for (const [k, val] of Object.entries(rawPayload)) {
    if (val && typeof val === "object" && Array.isArray(val.files)) {
      dsMap[k] = val;
    }
  }
  return { datasets: dsMap, rootName, error: null };
}

function datasetDisplayLabel(id, ds) {
  if (id === "fdu_full") return "Full Repo";
  if (id === "fdu_crates") return "Core";
  if (id === "lean_full") return "Lean 4";
  if (ds && typeof ds.title === "string" && ds.title.trim()) {
    return ds.title.split("(")[0].trim() || id;
  }
  return id;
}

/**
 * Normalize a sidekick payload, raw `atlas_data.build_all()` bundle, single dataset,
 * or empty/error response into a deterministic, prototype-safe, XSS-neutral view model.
 * Never throws.
 */
export function createAtlasViewModel(rawPayload, activeDatasetId) {
  const { datasets, rootName, error } = extractDatasetsMap(rawPayload);
  const dsIds = Object.keys(datasets);

  const availableDatasets = dsIds.map((id) => {
    const ds = datasets[id];
    const files = Array.isArray(ds.files) ? ds.files : [];
    const st = ds.stats && typeof ds.stats === "object" ? ds.stats : {};
    return {
      id,
      label: datasetDisplayLabel(id, ds),
      fileCount: safeNonNegInt(st.files != null ? st.files : files.length),
      symbolCount: safeNonNegInt(st.symbols),
      isLean: id === "lean_full" || Boolean(ds.isDag),
    };
  });

  if (error || dsIds.length === 0) {
    return {
      ok: false,
      error: error || null,
      rootName,
      activeDatasetId: "",
      availableDatasets,
      dataset: null,
      stats: {
        files: 0,
        symbols: 0,
        edges: 0,
        loc: 0,
        cycleEdges: 0,
        sorryFiles: 0,
        sorryDecls: 0,
        cats: Object.create(null),
      },
      topTypes: [],
      groups: [],
      files: [],
      isLean: false,
    };
  }

  const chosenId =
    typeof activeDatasetId === "string" && hasOwn(datasets, activeDatasetId)
      ? activeDatasetId
      : hasOwn(datasets, "fdu_full")
        ? "fdu_full"
        : dsIds[0];

  const ds = datasets[chosenId];
  const rawFiles = Array.isArray(ds.files) ? ds.files : [];
  const palette = ds.ftPalette && typeof ds.ftPalette === "object" ? ds.ftPalette : {};
  const rawGroups = ds.groups && typeof ds.groups === "object" ? ds.groups : {};
  const rawStats = ds.stats && typeof ds.stats === "object" ? ds.stats : {};
  const isLean = chosenId === "lean_full" || Boolean(ds.isDag);

  const files = [];
  const groupBuckets = Object.create(null);
  const groupIds = [];
  const famCounts = Object.create(null);
  const famLocs = Object.create(null);
  const famKeys = [];
  const catCounts = Object.create(null);
  let totalLoc = 0;
  let totalSyms = 0;

  for (let idx = 0; idx < rawFiles.length; idx++) {
    const f = rawFiles[idx];
    if (!f || typeof f !== "object") continue;
    // Preserve path and content key strictly verbatim (never decode %25 or %5C).
    const filePath = typeof f.p === "string" ? f.p : typeof f.path === "string" ? f.path : "";
    const contentKey = typeof f.ck === "string" && f.ck.length > 0 ? f.ck : filePath;
    const name =
      typeof f.n === "string" && f.n.length > 0
        ? f.n
        : filePath.split("/").pop() || `file-${idx}`;
    const family = typeof f.fam === "string" && f.fam ? f.fam : "other";
    const palEntry =
      hasOwn(palette, family) && palette[family] && typeof palette[family] === "object"
        ? palette[family]
        : null;
    const colorLight = safeCssColor(palEntry && palEntry.light, DEFAULT_FALLBACK_COLOR);
    const colorDark = safeCssColor(palEntry && palEntry.dark, deriveDarkSeriesColor(colorLight));
    const groupId = typeof f.g === "string" && f.g ? f.g : "root";
    const zone = typeof f.z === "string" && f.z ? f.z : "core";
    const category = typeof f.cat === "string" && f.cat ? f.cat : "other";
    const fileType = typeof f.ft === "string" && f.ft ? f.ft : "other";
    const loc = safeNonNegInt(f.loc);
    const bytes = safeNonNegInt(f.b);
    const symbols = safeNonNegInt(f.sc);
    const inDeg = safeNonNegInt(f.in);
    const outDeg = safeNonNegInt(f.out);
    const layer = safeNonNegInt(f.l);
    const inCycle = Boolean(f.cyc);
    const status = typeof f.st === "string" && f.st ? f.st : "normal";
    const lead = typeof f.lead === "string" ? f.lead : "";

    totalLoc += loc;
    totalSyms += symbols;
    if (!hasOwn(famCounts, family)) {
      famKeys.push(family);
      famCounts[family] = 0;
      famLocs[family] = 0;
    }
    famCounts[family] += 1;
    famLocs[family] += loc;
    catCounts[category] = (catCounts[category] || 0) + 1;

    const entry = {
      index: typeof f.i === "number" ? f.i : idx,
      name,
      path: filePath,
      contentKey,
      group: groupId,
      zone,
      category,
      fileType,
      family,
      familyLabel:
        palEntry && typeof palEntry.label === "string" && palEntry.label
          ? palEntry.label
          : family,
      loc,
      bytes,
      symbols,
      inDeg,
      outDeg,
      layer,
      inCycle,
      status,
      colorLight,
      colorDark,
      lead,
      raw: f,
    };
    files.push(entry);

    if (!hasOwn(groupBuckets, groupId)) {
      const gMeta =
        hasOwn(rawGroups, groupId) &&
        rawGroups[groupId] &&
        typeof rawGroups[groupId] === "object"
          ? rawGroups[groupId]
          : null;
      const gLight = safeCssColor(gMeta && gMeta.color, colorLight);
      const explicitDark =
        gMeta && typeof gMeta.dark === "string" && gMeta.dark.trim()
          ? gMeta.dark
          : gLight.toLowerCase() === colorLight.toLowerCase()
            ? colorDark
            : "";
      const gDark = deriveDarkSeriesColor(gLight, explicitDark);
      groupIds.push(groupId);
      groupBuckets[groupId] = {
        id: groupId,
        label: gMeta && typeof gMeta.label === "string" && gMeta.label ? gMeta.label : groupId,
        zone: gMeta && typeof gMeta.zone === "string" && gMeta.zone ? gMeta.zone : zone,
        color: gLight,
        colorLight: gLight,
        colorDark: gDark,
        fileCount: 0,
        loc: 0,
        symbols: 0,
        files: [],
      };
    }
    const bucket = groupBuckets[groupId];
    bucket.fileCount += 1;
    bucket.loc += loc;
    bucket.symbols += symbols;
    bucket.files.push(entry);
  }

  const groups = groupIds
    .map((gid) => groupBuckets[gid])
    .sort((a, b) => b.loc - a.loc || b.fileCount - a.fileCount || a.label.localeCompare(b.label));
  for (const g of groups) {
    g.files.sort((a, b) => b.loc - a.loc || b.symbols - a.symbols || a.path.localeCompare(b.path));
  }

  // Build proportional top-types distribution (preferring LOC weight, falling back to file count).
  const denom = totalLoc > 0 ? totalLoc : Math.max(1, files.length);
  const rawTop =
    Array.isArray(ds.topTypes) && ds.topTypes.length > 0
      ? ds.topTypes
      : famKeys
          .slice()
          .sort((a, b) => (famLocs[b] || 0) - (famLocs[a] || 0) || (famCounts[b] || 0) - (famCounts[a] || 0))
          .slice(0, 12)
          .map((fam) => ({ fam, count: famCounts[fam] || 0, loc: famLocs[fam] || 0 }));

  const topTypes = [];
  for (const item of rawTop) {
    if (!item || typeof item !== "object") continue;
    const fam = typeof item.fam === "string" && item.fam ? item.fam : "other";
    const palEntry =
      hasOwn(palette, fam) && palette[fam] && typeof palette[fam] === "object"
        ? palette[fam]
        : null;
    const count = safeNonNegInt(
      item.count != null ? item.count : hasOwn(famCounts, fam) ? famCounts[fam] : 0
    );
    const loc = safeNonNegInt(
      item.loc != null ? item.loc : hasOwn(famLocs, fam) ? famLocs[fam] : 0
    );
    const weight = totalLoc > 0 ? loc : count;
    const light = safeCssColor(item.light || (palEntry && palEntry.light), DEFAULT_FALLBACK_COLOR);
    const dark = safeCssColor(
      item.dark || (palEntry && palEntry.dark),
      deriveDarkSeriesColor(light)
    );
    topTypes.push({
      fam,
      label:
        typeof item.label === "string" && item.label
          ? item.label
          : palEntry && typeof palEntry.label === "string" && palEntry.label
            ? palEntry.label
            : fam,
      count,
      loc,
      share: Math.max(0, Math.min(1, weight / denom)),
      light,
      dark,
    });
  }

  let finalCats = catCounts;
  if (rawStats.cats && typeof rawStats.cats === "object" && !Array.isArray(rawStats.cats)) {
    const safeCats = Object.create(null);
    for (const [ck, cv] of Object.entries(rawStats.cats)) {
      safeCats[ck] = safeNonNegInt(cv);
    }
    finalCats = safeCats;
  }

  const stats = {
    files: safeNonNegInt(rawStats.files != null ? rawStats.files : files.length),
    symbols: safeNonNegInt(rawStats.symbols != null ? rawStats.symbols : totalSyms),
    edges: safeNonNegInt(
      rawStats.edges != null ? rawStats.edges : Array.isArray(ds.edges) ? ds.edges.length : 0
    ),
    loc: safeNonNegInt(rawStats.loc != null ? rawStats.loc : totalLoc),
    cycleEdges: safeNonNegInt(rawStats.cycleEdges),
    sorryFiles: safeNonNegInt(rawStats.sorryFiles),
    sorryDecls: safeNonNegInt(rawStats.sorryDecls),
    cats: finalCats,
  };

  return {
    ok: files.length > 0,
    error: null,
    rootName,
    activeDatasetId: chosenId,
    availableDatasets,
    dataset: ds,
    stats,
    topTypes,
    groups,
    files,
    isLean,
  };
}

/**
 * Render the self-explaining overview bar (KPI strip, live file-type distribution bar,
 * and interactive family legend pills). Uses textContent exclusively for all text labels.
 */
export function renderOverviewBar(container, viewModel, theme, opts = {}) {
  const doc = opts.doc || (typeof document !== "undefined" ? document : null);
  if (!container || !doc) {
    return {
      root: null,
      activeFamily: null,
      setActiveFamily() {},
      cancelPending() {},
      dispose() {},
    };
  }
  const pal = theme || readHostTheme(doc);
  const vm = viewModel || createAtlasViewModel(null);
  let activeFamily =
    typeof opts.activeFamily === "string" && opts.activeFamily ? opts.activeFamily : null;
  let cancelled = false;
  let disposed = false;
  const cleanups = [];

  const root = doc.createElement("section");
  root.className = "mb-vizz-atlas-overview";
  root.setAttribute("aria-label", "Repository atlas overview");

  // 1. KPI strip (tabular-nums)
  const kpiRow = doc.createElement("div");
  kpiRow.className = "mb-vizz-atlas-kpis";
  const kpis = [
    { label: "Files", value: formatCount(vm.stats.files), tone: "neutral" },
    { label: "Lines", value: formatCount(vm.stats.loc), tone: "neutral" },
    { label: vm.isLean ? "Decls" : "Symbols", value: formatCount(vm.stats.symbols), tone: "neutral" },
    { label: "Edges", value: formatCount(vm.stats.edges), tone: "neutral" },
  ];
  if (vm.stats.cycleEdges > 0) {
    kpis.push({ label: "Cycle Edges", value: formatCount(vm.stats.cycleEdges), tone: "warn" });
  }
  if (vm.stats.sorryFiles > 0) {
    kpis.push({ label: "Sorry Files", value: formatCount(vm.stats.sorryFiles), tone: "danger" });
  }

  for (const item of kpis) {
    const chip = doc.createElement("div");
    chip.className = `mb-vizz-atlas-kpi mb-vizz-atlas-kpi--${item.tone}`;
    const valEl = doc.createElement("span");
    valEl.className = "mb-vizz-atlas-kpi-val";
    valEl.textContent = item.value;
    const lblEl = doc.createElement("span");
    lblEl.className = "mb-vizz-atlas-kpi-lbl";
    lblEl.textContent = item.label;
    chip.appendChild(valEl);
    chip.appendChild(lblEl);
    kpiRow.appendChild(chip);
  }
  root.appendChild(kpiRow);

  // 2. Proportional file-type distribution bar
  const distBar = doc.createElement("div");
  distBar.className = "mb-vizz-atlas-dist-bar";
  distBar.setAttribute("role", "group");
  distBar.setAttribute("aria-label", "File-type distribution");

  const segNodes = [];
  const pillNodes = [];

  function syncActiveState() {
    for (const entry of segNodes) {
      const isActive = activeFamily === entry.fam;
      if (entry.el.classList && typeof entry.el.classList.toggle === "function") {
        entry.el.classList.toggle("is-active", isActive);
        entry.el.classList.toggle("is-dim", Boolean(activeFamily && !isActive));
      }
      entry.el.setAttribute("aria-pressed", String(isActive));
    }
    for (const entry of pillNodes) {
      const isActive = activeFamily === entry.fam;
      if (entry.el.classList && typeof entry.el.classList.toggle === "function") {
        entry.el.classList.toggle("is-active", isActive);
      }
      entry.el.setAttribute("aria-pressed", String(isActive));
    }
  }

  function toggleFamily(fam) {
    if (disposed || cancelled) return;
    activeFamily = activeFamily === fam ? null : fam;
    syncActiveState();
    if (typeof opts.onSelectFamily === "function") {
      opts.onSelectFamily(activeFamily);
    }
  }

  for (const t of vm.topTypes) {
    const baseColor = safeCssColor(pal.isDark ? t.dark : t.light, DEFAULT_FALLBACK_COLOR);
    const hoverCol = computeHoverColor(baseColor, pal.isDark);
    const pct = Math.max(0.5, Number((t.share * 100).toFixed(2)));

    const seg = doc.createElement("button");
    seg.type = "button";
    seg.className = "mb-vizz-atlas-dist-seg";
    seg.setAttribute("data-family", t.fam);
    seg.setAttribute("aria-label", `${t.label}: ${t.count} files`);
    seg.setAttribute("aria-pressed", String(activeFamily === t.fam));
    seg.style.flexGrow = String(pct);
    seg.style.backgroundColor = baseColor;

    const onEnter = () => {
      if (!disposed && !cancelled) seg.style.backgroundColor = hoverCol;
    };
    const onLeave = () => {
      if (!disposed && !cancelled) seg.style.backgroundColor = baseColor;
    };
    const onClick = () => toggleFamily(t.fam);
    seg.addEventListener("pointerenter", onEnter);
    seg.addEventListener("pointerleave", onLeave);
    seg.addEventListener("click", onClick);
    cleanups.push(() => {
      seg.removeEventListener("pointerenter", onEnter);
      seg.removeEventListener("pointerleave", onLeave);
      seg.removeEventListener("click", onClick);
    });
    distBar.appendChild(seg);
    segNodes.push({ fam: t.fam, el: seg });
  }
  if (vm.topTypes.length > 0) {
    root.appendChild(distBar);
  }

  // 3. Top family legend pills
  const legend = doc.createElement("div");
  legend.className = "mb-vizz-atlas-legend";
  for (const t of vm.topTypes) {
    const baseColor = safeCssColor(pal.isDark ? t.dark : t.light, DEFAULT_FALLBACK_COLOR);
    const pill = doc.createElement("button");
    pill.type = "button";
    pill.className = "mb-vizz-atlas-pill";
    pill.setAttribute("data-family", t.fam);
    pill.setAttribute("aria-pressed", String(activeFamily === t.fam));

    const swatch = doc.createElement("span");
    swatch.className = "mb-vizz-atlas-swatch";
    swatch.style.backgroundColor = baseColor;

    const lbl = doc.createElement("span");
    lbl.className = "mb-vizz-atlas-pill-label";
    lbl.textContent = t.label;

    const countEl = doc.createElement("span");
    countEl.className = "mb-vizz-atlas-pill-count";
    countEl.textContent = formatCount(t.count);

    pill.appendChild(swatch);
    pill.appendChild(lbl);
    pill.appendChild(countEl);

    const onClick = () => toggleFamily(t.fam);
    pill.addEventListener("click", onClick);
    cleanups.push(() => pill.removeEventListener("click", onClick));

    legend.appendChild(pill);
    pillNodes.push({ fam: t.fam, el: pill });
  }
  if (vm.topTypes.length > 0) {
    root.appendChild(legend);
  }

  syncActiveState();
  mountChildOnly(container, root);

  return {
    root,
    get activeFamily() {
      return activeFamily;
    },
    setActiveFamily(nextFam) {
      if (disposed || cancelled) return;
      activeFamily = typeof nextFam === "string" && nextFam ? nextFam : null;
      syncActiveState();
    },
    cancelPending() {
      cancelled = true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelled = true;
      for (const fn of cleanups.splice(0)) fn();
      if (root.parentNode) root.parentNode.removeChild(root);
    },
  };
}

function matchesFileFilter(fileEntry, groupLabel, familyFilter, searchQuery) {
  if (familyFilter && fileEntry.family !== familyFilter) return false;
  if (searchQuery) {
    const hay = `${fileEntry.name} ${fileEntry.path} ${groupLabel} ${fileEntry.familyLabel}`.toLowerCase();
    if (!hay.includes(searchQuery)) return false;
  }
  return true;
}

function buildLayerRiverConfig(vm, pal, filterOpts = {}) {
  const familyFilter =
    typeof filterOpts.familyFilter === "string" && filterOpts.familyFilter
      ? filterOpts.familyFilter
      : null;
  const searchQuery =
    typeof filterOpts.searchQuery === "string" ? filterOpts.searchQuery.trim().toLowerCase() : "";

  const maxLayer = vm.files.reduce((acc, f) => Math.max(acc, f.layer), 0);
  const bucketCount = Math.max(2, Math.min(12, maxLayer + 1));
  const labels = [];
  for (let i = 0; i < bucketCount; i++) labels.push(`L${i}`);

  const series = [];
  for (const g of vm.groups) {
    if (series.length >= 6) break;
    const matched = g.files.filter((f) =>
      matchesFileFilter(f, g.label, familyFilter, searchQuery)
    );
    if (matched.length === 0) continue;
    const values = new Array(bucketCount).fill(0);
    for (const f of matched) {
      const bi = Math.min(bucketCount - 1, Math.max(0, f.layer));
      values[bi] += Math.max(1, f.loc || 1);
    }
    const lightCol = safeCssColor(g.colorLight || g.color, DEFAULT_FALLBACK_COLOR);
    const darkCol = safeCssColor(g.colorDark, deriveDarkSeriesColor(lightCol));
    series.push({
      id: g.id,
      label: g.label,
      color: lightCol,
      dark: darkCol,
      values,
    });
  }

  return {
    labels,
    series,
    mode: "silhouette",
    unit: "LOC",
    pal,
    enclosingId: vm.activeDatasetId || "vizz-atlas",
  };
}

/**
 * Render the interactive directory/subsystem atlas map with proportional LOC bars,
 * identity-preserving hover feedback, optional Retina CodeRiver + CanvasMotion
 * storyline canvas, and click-to-open VizDoc file previews.
 */
export function renderDirectoryMap(container, viewModel, theme, opts = {}) {
  const doc = opts.doc || (typeof document !== "undefined" ? document : null);
  if (!container || !doc) {
    return { root: null, updateFilter() {}, cancelPending() {}, dispose() {} };
  }
  const pal = theme || readHostTheme(doc);
  const vm = viewModel || createAtlasViewModel(null);
  let familyFilter =
    typeof opts.familyFilter === "string" && opts.familyFilter ? opts.familyFilter : null;
  let searchQuery =
    typeof opts.searchQuery === "string" ? opts.searchQuery.trim().toLowerCase() : "";
  let cancelled = false;
  let disposed = false;
  let compositor = null;
  let riverCanvas = null;
  let riverCssW = 640;
  let riverCssH = 120;
  let riverDpr = 1;
  const rowCleanups = [];

  const root = doc.createElement("div");
  root.className = "mb-vizz-atlas-map";

  function resolveRiverDpr() {
    const view = doc && doc.defaultView ? doc.defaultView : null;
    const rawDpr =
      view && Number.isFinite(view.devicePixelRatio)
        ? view.devicePixelRatio
        : Number.isFinite(globalThis.devicePixelRatio)
          ? globalThis.devicePixelRatio
          : 1;
    return Math.max(1, Math.min(3, rawDpr));
  }

  function renderRiverFrame(transitionMode) {
    if (disposed || cancelled || !riverCanvas || !CR) return;
    riverDpr = resolveRiverDpr();
    const measuredW =
      container && Number.isFinite(container.clientWidth) && container.clientWidth > 640
        ? Math.round(container.clientWidth)
        : 640;
    riverCssW = measuredW;
    riverCssH = 120;
    const physW = Math.max(1, Math.round(riverCssW * riverDpr));
    const physH = Math.max(1, Math.round(riverCssH * riverDpr));
    const riverCfg = buildLayerRiverConfig(vm, pal, { familyFilter, searchQuery });

    const paintRiver = (targetCtx) => {
      if (!targetCtx) return null;
      if (typeof targetCtx.setTransform === "function") {
        targetCtx.setTransform(riverDpr, 0, 0, riverDpr, 0, 0);
      }
      return CR.renderRiver(
        targetCtx,
        { x: 0, y: 0, w: riverCssW, h: riverCssH },
        riverCfg
      );
    };

    if (compositor) {
      compositor.render({
        tw: physW,
        th: physH,
        transition: transitionMode,
        paint: paintRiver,
      });
    } else if (typeof riverCanvas.getContext === "function") {
      if (riverCanvas.width !== physW) riverCanvas.width = physW;
      if (riverCanvas.height !== physH) riverCanvas.height = physH;
      const ctx2d = riverCanvas.getContext("2d");
      if (ctx2d) {
        if (typeof ctx2d.setTransform === "function") ctx2d.setTransform(1, 0, 0, 1, 0, 0);
        if (typeof ctx2d.clearRect === "function") ctx2d.clearRect(0, 0, physW, physH);
        paintRiver(ctx2d);
      }
    }
  }

  // Optional CodeRiver storyline strip when CodeRiver is loaded and groups exist
  const CR = getCodeRiver();
  const CM = getCanvasMotion();
  if (CR && typeof CR.renderRiver === "function" && vm.groups.length > 0) {
    const riverWrap = doc.createElement("div");
    riverWrap.className = "mb-vizz-atlas-river-wrap";
    const riverHead = doc.createElement("div");
    riverHead.className = "mb-vizz-atlas-river-head";
    riverHead.textContent = vm.isLean
      ? "Dependency River (Layer Depth)"
      : "Subsystem Strata River (Dependency Depth)";
    riverCanvas = doc.createElement("canvas");
    riverCanvas.className = "mb-vizz-atlas-river-canvas";
    riverDpr = resolveRiverDpr();
    riverCssW =
      container && Number.isFinite(container.clientWidth) && container.clientWidth > 640
        ? Math.round(container.clientWidth)
        : 640;
    riverCssH = 120;
    riverCanvas.width = Math.round(riverCssW * riverDpr);
    riverCanvas.height = Math.round(riverCssH * riverDpr);
    riverCanvas.setAttribute("aria-label", "Repository visualization");
    riverWrap.appendChild(riverHead);
    riverWrap.appendChild(riverCanvas);
    root.appendChild(riverWrap);

    if (CM && typeof CM.createStageCompositor === "function") {
      compositor = CM.createStageCompositor(riverCanvas);
    }
    renderRiverFrame("none");
  }

  const groupsHost = doc.createElement("div");
  groupsHost.className = "mb-vizz-atlas-groups";
  root.appendChild(groupsHost);

  function clearRowListeners() {
    for (const fn of rowCleanups.splice(0)) fn();
  }

  function renderGroups() {
    if (disposed || cancelled) return;
    clearRowListeners();
    const frag = [];
    const maxFileLoc = Math.max(
      1,
      vm.files.reduce((acc, f) => Math.max(acc, f.loc), 1)
    );

    let visibleCount = 0;
    for (const g of vm.groups) {
      const matched = g.files.filter((f) =>
        matchesFileFilter(f, g.label, familyFilter, searchQuery)
      );
      if (matched.length === 0) continue;
      visibleCount += matched.length;

      const card = doc.createElement("section");
      card.className = "mb-vizz-atlas-group";
      card.setAttribute("data-group-id", g.id);

      const header = doc.createElement("header");
      header.className = "mb-vizz-atlas-group-head";

      const title = doc.createElement("h3");
      title.className = "mb-vizz-atlas-group-title";
      title.textContent = g.label;

      const meta = doc.createElement("span");
      meta.className = "mb-vizz-atlas-group-meta";
      meta.textContent = `${formatCount(matched.length)} files · ${formatCount(
        matched.reduce((s, f) => s + f.loc, 0)
      )} LOC`;

      header.appendChild(title);
      header.appendChild(meta);
      card.appendChild(header);

      const list = doc.createElement("div");
      list.className = "mb-vizz-atlas-file-list";

      for (const f of matched) {
        const baseColor = safeCssColor(
          pal.isDark ? f.colorDark : f.colorLight,
          DEFAULT_FALLBACK_COLOR
        );
        const hoverCol = computeHoverColor(baseColor, pal.isDark);

        const row = doc.createElement("button");
        row.type = "button";
        row.className = "mb-vizz-atlas-file-row";
        row.setAttribute("data-file-path", f.path);
        row.setAttribute("data-content-key", f.contentKey);
        row.setAttribute("data-family", f.family);

        const swatch = doc.createElement("span");
        swatch.className = "mb-vizz-atlas-file-swatch";
        swatch.style.backgroundColor = baseColor;

        const nameCol = doc.createElement("span");
        nameCol.className = "mb-vizz-atlas-file-name";
        nameCol.textContent = f.path || f.name;

        const barTrack = doc.createElement("span");
        barTrack.className = "mb-vizz-atlas-loc-track";
        const barFill = doc.createElement("span");
        barFill.className = "mb-vizz-atlas-loc-fill";
        const pct = Math.max(4, Math.min(100, Math.round((f.loc / maxFileLoc) * 100)));
        barFill.style.width = `${pct}%`;
        barFill.style.backgroundColor = baseColor;
        barTrack.appendChild(barFill);

        const metrics = doc.createElement("span");
        metrics.className = "mb-vizz-atlas-file-metrics";
        const metricParts = [`${formatCount(f.loc)}L`];
        if (f.symbols > 0) metricParts.push(`${formatCount(f.symbols)} sym`);
        if (f.inDeg > 0 || f.outDeg > 0) metricParts.push(`${f.inDeg}↙ ${f.outDeg}↗`);
        if (f.inCycle) metricParts.push("cycle");
        if (f.status === "sorry") metricParts.push("sorry");
        metrics.textContent = metricParts.join(" · ");

        row.appendChild(swatch);
        row.appendChild(nameCol);
        row.appendChild(barTrack);
        row.appendChild(metrics);

        const onEnter = (ev) => {
          if (disposed || cancelled) return;
          swatch.style.backgroundColor = hoverCol;
          barFill.style.backgroundColor = hoverCol;
          const ptr =
            ev && Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY)
              ? { x: ev.clientX, y: ev.clientY }
              : { x: 40, y: 40 };
          if (typeof opts.onHoverFile === "function") {
            opts.onHoverFile(f, ptr, row);
          }
        };
        const onLeave = () => {
          if (disposed || cancelled) return;
          swatch.style.backgroundColor = baseColor;
          barFill.style.backgroundColor = baseColor;
          if (typeof opts.onLeaveFile === "function") {
            opts.onLeaveFile(f, row);
          }
        };
        const onClick = () => {
          if (disposed || cancelled) return;
          if (typeof opts.onSelectFile === "function") {
            opts.onSelectFile(f, row);
          }
        };

        row.addEventListener("pointerenter", onEnter);
        row.addEventListener("pointerleave", onLeave);
        row.addEventListener("click", onClick);
        rowCleanups.push(() => {
          row.removeEventListener("pointerenter", onEnter);
          row.removeEventListener("pointerleave", onLeave);
          row.removeEventListener("click", onClick);
        });

        list.appendChild(row);
      }

      card.appendChild(list);
      frag.push(card);
    }

    if (visibleCount === 0) {
      const empty = doc.createElement("div");
      empty.className = "mb-vizz-atlas-empty";
      empty.textContent = "No files match the active filter.";
      frag.push(empty);
    }

    if (typeof groupsHost.replaceChildren === "function") {
      groupsHost.replaceChildren(...frag);
    } else {
      clearElementChildren(groupsHost);
      for (const n of frag) groupsHost.appendChild(n);
    }
  }

  renderGroups();
  mountChildOnly(container, root);

  return {
    root,
    updateFilter(next = {}) {
      if (disposed || cancelled) return;
      if (hasOwn(next, "family")) {
        familyFilter = typeof next.family === "string" && next.family ? next.family : null;
      }
      if (hasOwn(next, "query")) {
        searchQuery = typeof next.query === "string" ? next.query.trim().toLowerCase() : "";
      }
      renderGroups();
      renderRiverFrame("layout");
    },
    cancelPending() {
      cancelled = true;
      if (compositor && typeof compositor.cancel === "function") {
        compositor.cancel();
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelled = true;
      clearRowListeners();
      if (compositor && typeof compositor.destroy === "function") {
        compositor.destroy();
        compositor = null;
      }
      if (riverCanvas) {
        riverCanvas.width = 0;
        riverCanvas.height = 0;
        riverCanvas = null;
      }
      if (root.parentNode) root.parentNode.removeChild(root);
    },
  };
}

function buildFileTooltipSpec(fileEntry, vm, isDark = false) {
  const famColor = safeCssColor(
    isDark ? fileEntry.colorDark : fileEntry.colorLight,
    DEFAULT_FALLBACK_COLOR
  );
  const badges = [{ label: fileEntry.familyLabel, color: famColor }];
  if (fileEntry.inCycle) badges.push({ label: "SCC Cycle", tone: "warn" });
  if (fileEntry.status === "sorry") badges.push({ label: "Open Sorry", tone: "danger" });
  if (fileEntry.status === "hotspot") badges.push({ label: "Hotspot", tone: "accent" });

  const kpis = [
    { label: "Lines", value: formatCount(fileEntry.loc) },
    { label: vm.isLean ? "Decls" : "Symbols", value: formatCount(fileEntry.symbols) },
    { label: "In / Out", value: `${fileEntry.inDeg} / ${fileEntry.outDeg}` },
  ];

  return {
    title: fileEntry.name,
    path: fileEntry.path,
    badges,
    kpis,
    note: fileEntry.lead || `${fileEntry.group} · layer L${fileEntry.layer}`,
  };
}

/**
 * Register the Vizz Repository & Lean 4 Atlas view plugin on `metabrowser`.
 */
export default function registerVizzAtlasPlugin(mb) {
  if (!mb || typeof mb.registerView !== "function") return null;

  function renderAtlasView(kind, container, ctx) {
    const safeCtx = ctx && typeof ctx === "object" ? ctx : {};
    // Preserve ctx.path strictly verbatim (including %25 and %5C path identities).
    const rawPath = typeof safeCtx.path === "string" ? safeCtx.path : "";
    const doc = safeCtx.doc || (typeof document !== "undefined" ? document : null);
    if (!container || !doc) {
      return {
        ready: Promise.resolve(),
        path: rawPath,
        root: null,
        cancelPending() {},
        dispose() {},
      };
    }

    let cancelled = false;
    let disposed = false;
    let rawPayload = null;
    let viewModel = createAtlasViewModel(null);
    let activeDatasetId =
      typeof safeCtx.initialDataset === "string" ? safeCtx.initialDataset : "fdu_full";
    let activeFamily = null;
    let searchQuery = "";
    let previewToken = 0;
    let previewOpen = false;
    let activePreviewDoc = null;
    let previewScopedAbort = null;

    const abortController = typeof AbortController === "function" ? new AbortController() : null;
    const activeSignalsByPath = new Map();
    const pendingRafs = new Set();
    const pendingTimers = new Set();
    const cleanups = [];

    const Shell = getAtlasShell();
    const VZ = getVizDoc();
    const TD = getTooltipDock();

    let contentLoader = null;
    let dockController = null;
    let vzRegistry = null;
    let activeRibbon = null;
    let overviewHandle = null;
    let mapHandle = null;

    function createScopedAbort() {
      if (typeof AbortController !== "function") {
        return { controller: null, signal: undefined, cleanup() {} };
      }
      const child = new AbortController();
      const parentSig = abortController ? abortController.signal : null;
      if (!parentSig) {
        return { controller: child, signal: child.signal, cleanup() {} };
      }
      if (parentSig.aborted) {
        child.abort();
        return { controller: child, signal: child.signal, cleanup() {} };
      }
      const onParentAbort = () => child.abort();
      parentSig.addEventListener("abort", onParentAbort, { once: true });
      return {
        controller: child,
        signal: child.signal,
        cleanup() {
          parentSig.removeEventListener("abort", onParentAbort);
        },
      };
    }

    function abortPreviewFetch() {
      if (previewScopedAbort) {
        if (
          previewScopedAbort.controller &&
          !previewScopedAbort.controller.signal.aborted
        ) {
          previewScopedAbort.controller.abort();
        }
        previewScopedAbort.cleanup();
        previewScopedAbort = null;
      }
    }

    function resolveFetchImpl() {
      if (typeof safeCtx.fetch === "function") return safeCtx.fetch;
      if (typeof fetch === "function") return fetch;
      return null;
    }

    const liveApiBase =
      typeof safeCtx.fileApiBase === "string" && safeCtx.fileApiBase.trim().length > 0
        ? safeCtx.fileApiBase.trim()
        : null;

    const hasCustomFileLoader =
      typeof safeCtx.loadText === "function" || typeof safeCtx.fetchText === "function";

    if (Shell && typeof Shell.createContentLoader === "function") {
      contentLoader = Shell.createContentLoader({
        liveApiBase,
        fetchFn: (url) => {
          if (disposed || cancelled || (abortController && abortController.signal.aborted)) {
            return null;
          }
          let sig = abortController ? abortController.signal : undefined;
          try {
            const parsedUrl = new URL(url, "http://127.0.0.1");
            const reqPath = parsedUrl.searchParams.get("path");
            if (reqPath && activeSignalsByPath.has(reqPath)) {
              sig = activeSignalsByPath.get(reqPath);
            }
          } catch (_) {
            // Keep view-level signal
          }
          if (sig && sig.aborted) return null;
          const fetchImpl = resolveFetchImpl();
          if (!fetchImpl) return null;
          return fetchImpl(url, { signal: sig, credentials: "same-origin" });
        },
        customProvider: hasCustomFileLoader
          ? async (filePath) => {
              const sig = activeSignalsByPath.get(filePath) || abortController?.signal;
              if (disposed || cancelled || (sig && sig.aborted)) return null;
              if (typeof safeCtx.loadText === "function") {
                const loaded = await safeCtx.loadText(filePath, { signal: sig });
                return typeof loaded === "string" ? loaded : null;
              }
              if (typeof safeCtx.fetchText === "function") {
                const url = `/api/plugin/vizz-atlas/file?path=${encodeURIComponent(filePath)}`;
                const loaded = await safeCtx.fetchText(url, { signal: sig });
                return typeof loaded === "string" ? loaded : null;
              }
              return null;
            }
          : undefined,
      });
    }

    if (VZ && typeof VZ.createRegistry === "function") {
      vzRegistry = VZ.createRegistry();
    }

    function readCurrentTheme() {
      // Always read live host theme without mutating doc.documentElement.
      return readHostTheme(doc);
    }

    function scheduleRaf(cb) {
      if (disposed || cancelled || typeof requestAnimationFrame !== "function") return null;
      const id = requestAnimationFrame((ts) => {
        pendingRafs.delete(id);
        if (!disposed && !cancelled) cb(ts);
      });
      pendingRafs.add(id);
      return id;
    }

    function scheduleTimer(cb, ms) {
      if (disposed || cancelled || typeof setTimeout !== "function") return null;
      const id = setTimeout(() => {
        pendingTimers.delete(id);
        if (!disposed && !cancelled) cb();
      }, ms);
      pendingTimers.add(id);
      return id;
    }

    function clearTrackedTimer(id) {
      if (id == null) return;
      pendingTimers.delete(id);
      if (typeof clearTimeout === "function") clearTimeout(id);
    }

    // Build owned root DOM shell
    const root = doc.createElement("div");
    root.className = "mb-vizz-atlas-shell";
    root.setAttribute("data-vizz-kind", String(kind));
    root.setAttribute("data-vizz-path", rawPath);

    const header = doc.createElement("header");
    header.className = "mb-vizz-atlas-header";

    const headingWrap = doc.createElement("div");
    headingWrap.className = "mb-vizz-atlas-heading";
    const titleEl = doc.createElement("h2");
    titleEl.className = "mb-vizz-atlas-title";
    titleEl.textContent = "Repository Atlas";
    const pathEl = doc.createElement("span");
    pathEl.className = "mb-vizz-atlas-path";
    pathEl.textContent = rawPath || ".";
    headingWrap.appendChild(titleEl);
    headingWrap.appendChild(pathEl);

    const controls = doc.createElement("div");
    controls.className = "mb-vizz-atlas-controls";

    const dsSwitcher = doc.createElement("div");
    dsSwitcher.className = "mb-vizz-atlas-switcher";
    dsSwitcher.setAttribute("role", "tablist");
    dsSwitcher.setAttribute("aria-label", "Atlas datasets");

    const searchInput = doc.createElement("input");
    searchInput.type = "search";
    searchInput.className = "mb-vizz-atlas-search";
    searchInput.setAttribute("aria-label", "Filter files in atlas");
    searchInput.setAttribute("placeholder", "Filter files...");

    controls.appendChild(dsSwitcher);
    controls.appendChild(searchInput);
    header.appendChild(headingWrap);
    header.appendChild(controls);

    const overviewSlot = doc.createElement("div");
    overviewSlot.className = "mb-vizz-atlas-overview-slot";

    const stage = doc.createElement("div");
    stage.className = "mb-vizz-atlas-stage";

    const mapSlot = doc.createElement("div");
    mapSlot.className = "mb-vizz-atlas-map-slot";

    const previewPane = doc.createElement("aside");
    previewPane.className = "mb-vizz-atlas-preview";
    previewPane.setAttribute("aria-label", "Document preview");
    const previewHeader = doc.createElement("div");
    previewHeader.className = "mb-vizz-atlas-preview-head";
    const previewTitle = doc.createElement("span");
    previewTitle.className = "mb-vizz-atlas-preview-title";
    previewTitle.textContent = "Select a file to preview";
    const previewClose = doc.createElement("button");
    previewClose.type = "button";
    previewClose.className = "mb-vizz-atlas-preview-close";
    previewClose.textContent = "Close";
    previewHeader.appendChild(previewTitle);
    previewHeader.appendChild(previewClose);
    const previewBody = doc.createElement("div");
    previewBody.className = "mb-vizz-atlas-preview-ribbon";
    previewPane.appendChild(previewHeader);
    previewPane.appendChild(previewBody);

    const tooltipPanel = doc.createElement("div");
    tooltipPanel.className = "mb-vizz-atlas-tooltip";
    tooltipPanel.setAttribute("role", "status");
    const ttTitle = doc.createElement("div");
    ttTitle.className = "ht-title";
    const ttPath = doc.createElement("div");
    ttPath.className = "ht-path";
    const ttMeta = doc.createElement("div");
    ttMeta.className = "ht-meta";
    tooltipPanel.appendChild(ttTitle);
    tooltipPanel.appendChild(ttPath);
    tooltipPanel.appendChild(ttMeta);

    stage.appendChild(mapSlot);
    stage.appendChild(previewPane);
    root.appendChild(header);
    root.appendChild(overviewSlot);
    root.appendChild(stage);
    root.appendChild(tooltipPanel);

    // Preserve any outgoing sibling view in a shared staged-handoff container by
    // appending our root hidden until ready rather than calling replaceChildren().
    const hasOutgoingSibling = Array.isArray(container.children) && container.children.length > 0;
    if (hasOutgoingSibling) {
      root.style.display = "none";
      root.setAttribute("data-vizz-staged", "pending");
    }
    if (typeof container.appendChild === "function") {
      container.appendChild(root);
    }

    const hostKeyTarget =
      (doc && doc.defaultView) || (typeof window !== "undefined" ? window : null);

    if (Shell && typeof Shell.createDockController === "function" && TD) {
      dockController = Shell.createDockController({
        tooltipDock: TD,
        panelEl: tooltipPanel,
        stageEl: stage,
        plateId: "vizz-atlas",
        handleEscape: true,
        keyTarget: hostKeyTarget,
        setTimeoutFn: (fn, ms) => scheduleTimer(fn, ms),
        clearTimeoutFn: (id) => clearTrackedTimer(id),
      });
    }

    function hideTooltip() {
      if (dockController && typeof dockController.hide === "function") {
        dockController.hide();
      } else if (tooltipPanel.classList && typeof tooltipPanel.classList.remove === "function") {
        tooltipPanel.classList.remove("is-vis");
      }
    }

    function renderStatusState(heading, detail, isError) {
      if (disposed || cancelled) return;
      const box = doc.createElement("div");
      box.className = isError ? "mb-vizz-atlas-state is-error" : "mb-vizz-atlas-state";
      const h = doc.createElement("p");
      h.className = "mb-vizz-atlas-state-title";
      h.textContent = heading;
      const p = doc.createElement("p");
      p.className = "mb-vizz-atlas-state-detail";
      p.textContent = detail;
      box.appendChild(h);
      box.appendChild(p);
      mountChildOnly(mapSlot, box);
    }

    function renderPreviewUnavailable(fileEntry) {
      const box = doc.createElement("div");
      box.className = "mb-vizz-atlas-state is-error";
      const h = doc.createElement("p");
      h.className = "mb-vizz-atlas-state-title";
      h.textContent = "File preview unavailable";
      const p = doc.createElement("p");
      p.className = "mb-vizz-atlas-state-detail";
      p.textContent = `Could not load ${fileEntry.path || fileEntry.name} (unsupported, oversized, forbidden, or offline).`;
      box.appendChild(h);
      box.appendChild(p);
      mountChildOnly(previewBody, box);
    }

    function closePreview() {
      previewToken += 1;
      previewOpen = false;
      abortPreviewFetch();
      if (activeRibbon && typeof activeRibbon.dispose === "function") {
        activeRibbon.dispose();
        activeRibbon = null;
      }
      activePreviewDoc = null;
      clearElementChildren(previewBody);
      if (previewPane.classList && typeof previewPane.classList.remove === "function") {
        previewPane.classList.remove("is-open");
      }
      previewTitle.textContent = "Select a file to preview";
    }

    async function loadFileTextVerbatim(filePath, signal) {
      const sig = signal || abortController?.signal;
      if (disposed || cancelled || (sig && sig.aborted)) return null;
      if (contentLoader && typeof contentLoader.getText === "function") {
        const hadPrev = activeSignalsByPath.has(filePath);
        const prevSig = activeSignalsByPath.get(filePath);
        if (sig) activeSignalsByPath.set(filePath, sig);
        try {
          return await contentLoader.getText(filePath);
        } finally {
          if (sig) {
            if (hadPrev) activeSignalsByPath.set(filePath, prevSig);
            else activeSignalsByPath.delete(filePath);
          }
        }
      }
      if (typeof safeCtx.loadText === "function") {
        const res = await safeCtx.loadText(filePath, { signal: sig });
        return typeof res === "string" ? res : null;
      }
      if (typeof safeCtx.fetchText === "function") {
        const res = await safeCtx.fetchText(
          `/api/plugin/vizz-atlas/file?path=${encodeURIComponent(filePath)}`,
          { signal: sig }
        );
        return typeof res === "string" ? res : null;
      }
      if (liveApiBase !== null) {
        const fetchImpl = resolveFetchImpl();
        if (!fetchImpl || (sig && sig.aborted)) return null;
        const prefix = liveApiBase === "/" ? "" : liveApiBase.replace(/\/+$/, "");
        const res = await fetchImpl(
          `${prefix}/file?path=${encodeURIComponent(filePath)}`,
          { signal: sig, credentials: "same-origin" }
        );
        if (res && res.ok) {
          const txt = await res.text();
          return typeof txt === "string" ? txt : null;
        }
      }
      return null;
    }

    async function openFilePreview(fileEntry) {
      if (disposed || cancelled || !fileEntry) return;
      const myToken = ++previewToken;
      previewOpen = true;
      abortPreviewFetch();
      const scopedAbort = createScopedAbort();
      previewScopedAbort = scopedAbort;
      const datasetAtStart = activeDatasetId;

      previewTitle.textContent = fileEntry.path || fileEntry.name;
      if (previewPane.classList && typeof previewPane.classList.add === "function") {
        previewPane.classList.add("is-open");
      }

      let rawText = null;
      try {
        rawText = await loadFileTextVerbatim(
          fileEntry.contentKey || fileEntry.path,
          scopedAbort.signal
        );
      } catch (_) {
        rawText = null;
      } finally {
        scopedAbort.cleanup();
        if (previewScopedAbort === scopedAbort) {
          previewScopedAbort = null;
        }
      }

      if (
        disposed ||
        cancelled ||
        !previewOpen ||
        myToken !== previewToken ||
        activeDatasetId !== datasetAtStart ||
        (scopedAbort.signal && scopedAbort.signal.aborted)
      ) {
        return;
      }

      if (activeRibbon && typeof activeRibbon.dispose === "function") {
        activeRibbon.dispose();
        activeRibbon = null;
      }
      activePreviewDoc = null;
      clearElementChildren(previewBody);

      if (typeof rawText !== "string") {
        renderPreviewUnavailable(fileEntry);
        return;
      }

      if (VZ && vzRegistry && typeof VZ.mountTileRibbon === "function") {
        const theme = readCurrentTheme();
        const view = doc && doc.defaultView ? doc.defaultView : null;
        const rawDpr =
          view && Number.isFinite(view.devicePixelRatio)
            ? view.devicePixelRatio
            : globalThis.devicePixelRatio || 1;
        const dpr = Math.min(3, Math.max(1, rawDpr));
        const lodPolicy = VZ.createLodPolicy("retina", dpr);
        const ft = inferVizDocFileType(fileEntry.path, fileEntry.fileType);
        const dl = vzRegistry.getDisplayList(
          {
            id: fileEntry.contentKey,
            path: fileEntry.path,
            name: fileEntry.name,
            kind: inferVizDocKind(fileEntry.category, ft),
            ft,
            bytes: rawText.length,
          },
          rawText
        );
        activePreviewDoc = dl;
        activeRibbon = VZ.mountTileRibbon(previewBody, {
          registry: vzRegistry,
          theme,
          lodPolicy,
          initialZoom: 0.42,
          onJumpLine: (ln) => {
            if (!disposed && !cancelled && typeof safeCtx.jumpToLine === "function") {
              safeCtx.jumpToLine(ln, fileEntry.path);
            }
          },
        });
        if (activeRibbon) activeRibbon.setDoc(dl, { theme, lodPolicy });
      } else {
        const pre = doc.createElement("pre");
        pre.className = "mb-vizz-atlas-fallback-pre";
        pre.textContent = rawText;
        mountChildOnly(previewBody, pre);
      }
    }

    const switcherCleanups = [];
    function clearSwitcherListeners() {
      for (const fn of switcherCleanups.splice(0)) fn();
    }

    function renderDatasetView() {
      if (disposed || cancelled) return;
      viewModel = createAtlasViewModel(rawPayload, activeDatasetId);
      activeDatasetId = viewModel.activeDatasetId || activeDatasetId;
      titleEl.textContent = `${viewModel.rootName} Atlas`;

      clearSwitcherListeners();
      const tabNodes = [];
      for (const dsInfo of viewModel.availableDatasets) {
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.className =
          dsInfo.id === viewModel.activeDatasetId
            ? "mb-vizz-atlas-tab is-active"
            : "mb-vizz-atlas-tab";
        btn.setAttribute("role", "tab");
        btn.setAttribute("aria-selected", String(dsInfo.id === viewModel.activeDatasetId));
        btn.setAttribute("data-dataset-id", dsInfo.id);
        btn.textContent = `${dsInfo.label} (${formatCount(dsInfo.fileCount)})`;
        const onTabClick = () => {
          if (disposed || cancelled || dsInfo.id === activeDatasetId) return;
          activeDatasetId = dsInfo.id;
          activeFamily = null;
          hideTooltip();
          closePreview();
          renderDatasetView();
        };
        btn.addEventListener("click", onTabClick);
        switcherCleanups.push(() => btn.removeEventListener("click", onTabClick));
        tabNodes.push(btn);
      }
      if (typeof dsSwitcher.replaceChildren === "function") {
        dsSwitcher.replaceChildren(...tabNodes);
      } else {
        clearElementChildren(dsSwitcher);
        for (const n of tabNodes) dsSwitcher.appendChild(n);
      }

      if (overviewHandle) {
        overviewHandle.dispose();
        overviewHandle = null;
      }
      if (mapHandle) {
        mapHandle.dispose();
        mapHandle = null;
      }

      if (!viewModel.ok) {
        if (viewModel.error) {
          renderStatusState("Unable to load repository atlas", viewModel.error, true);
        } else {
          renderStatusState(
            "No indexed files available",
            "This directory has no active indexed files to visualize.",
            false
          );
        }
        return;
      }

      const theme = readCurrentTheme();
      overviewHandle = renderOverviewBar(overviewSlot, viewModel, theme, {
        doc,
        activeFamily,
        onSelectFamily: (fam) => {
          if (disposed || cancelled) return;
          activeFamily = fam;
          if (mapHandle) mapHandle.updateFilter({ family: activeFamily, query: searchQuery });
        },
      });

      mapHandle = renderDirectoryMap(mapSlot, viewModel, theme, {
        doc,
        familyFilter: activeFamily,
        searchQuery,
        onHoverFile: (fileEntry, pointer) => {
          if (disposed || cancelled) return;
          const renderTooltipBody = () => {
            const liveTheme = readCurrentTheme();
            const rendered = renderSafeTooltip(
              buildFileTooltipSpec(fileEntry, viewModel, liveTheme.isDark)
            );
            ttTitle.textContent = rendered.title;
            ttPath.textContent = rendered.path;
            ttMeta.innerHTML = rendered.html;
          };
          if (dockController) {
            dockController.show({
              hitId: fileEntry.contentKey,
              pointer,
              stageEl: stage,
              plateId: "vizz-atlas",
              onRender: renderTooltipBody,
            });
          } else {
            renderTooltipBody();
            if (tooltipPanel.classList && typeof tooltipPanel.classList.add === "function") {
              tooltipPanel.classList.add("is-vis");
            }
          }
        },
        onLeaveFile: () => {
          if (disposed || cancelled) return;
          if (dockController) {
            dockController.scheduleHide();
          } else if (
            tooltipPanel.classList &&
            typeof tooltipPanel.classList.remove === "function"
          ) {
            tooltipPanel.classList.remove("is-vis");
          }
        },
        onSelectFile: (fileEntry) => {
          if (disposed || cancelled) return;
          void openFilePreview(fileEntry);
        },
      });
    }

    const onSearchInput = () => {
      if (disposed || cancelled) return;
      searchQuery = String(searchInput.value || "").trim().toLowerCase();
      if (mapHandle) mapHandle.updateFilter({ family: activeFamily, query: searchQuery });
    };
    searchInput.addEventListener("input", onSearchInput);
    cleanups.push(() => searchInput.removeEventListener("input", onSearchInput));

    const onPreviewCloseClick = () => {
      if (disposed || cancelled) return;
      closePreview();
    };
    previewClose.addEventListener("click", onPreviewCloseClick);
    cleanups.push(() => previewClose.removeEventListener("click", onPreviewCloseClick));

    const winHost = doc && doc.defaultView ? doc.defaultView : globalThis;
    const onHostFontsetChange = () => {
      if (disposed || cancelled || !rawPayload) return;
      renderDatasetView();
      if (activeRibbon && typeof activeRibbon.setTheme === "function") {
        activeRibbon.setTheme(readHostTheme(doc));
      }
    };
    if (winHost && typeof winHost.addEventListener === "function") {
      winHost.addEventListener("metabrowser:fontset-change", onHostFontsetChange);
      cleanups.push(() => {
        if (typeof winHost.removeEventListener === "function") {
          winHost.removeEventListener("metabrowser:fontset-change", onHostFontsetChange);
        }
      });
    }
    if (typeof MutationObserver === "function" && doc && doc.documentElement) {
      const fontMo = new MutationObserver(onHostFontsetChange);
      fontMo.observe(doc.documentElement, {
        attributes: true,
        attributeFilter: ["data-app-font", "data-theme"],
      });
      cleanups.push(() => fontMo.disconnect());
    }

    const ready = (async () => {
      try {
        if (safeCtx.dataset && typeof safeCtx.dataset === "object") {
          rawPayload = safeCtx.dataset;
        } else if (typeof safeCtx.loadDataset === "function") {
          rawPayload = await safeCtx.loadDataset(rawPath, { signal: abortController?.signal });
        } else if (typeof safeCtx.fetchJson === "function") {
          const endpoint =
            typeof safeCtx.datasetUrl === "string" && safeCtx.datasetUrl
              ? safeCtx.datasetUrl
              : `/api/plugin/vizz-atlas/dataset?path=${encodeURIComponent(rawPath)}`;
          rawPayload = await safeCtx.fetchJson(endpoint, { signal: abortController?.signal });
        } else {
          rawPayload = null;
        }
      } catch (err) {
        if (cancelled || disposed) return;
        const msg =
          err && typeof err.message === "string" && err.message.trim()
            ? err.message.trim()
            : "Network error while loading atlas dataset";
        rawPayload = { type: "plugin_error", detail: msg };
      }

      if (cancelled || disposed) return;
      renderDatasetView();
      if (hasOutgoingSibling) {
        root.style.display = "";
        if (typeof root.removeAttribute === "function") {
          root.removeAttribute("data-vizz-staged");
        } else {
          root.setAttribute("data-vizz-staged", "ready");
        }
      }

      // Schedule one post-paint verification tick (cancellable via cancelPending)
      scheduleRaf(() => {
        if (!disposed && !cancelled) {
          root.setAttribute("data-vizz-ready", "true");
        }
      });
    })();

    function cancelPending() {
      cancelled = true;
      previewToken += 1;
      abortPreviewFetch();
      if (abortController && !abortController.signal.aborted) {
        abortController.abort();
      }
      activeSignalsByPath.clear();
      if (contentLoader && typeof contentLoader.clear === "function") {
        contentLoader.clear();
      }
      if (typeof cancelAnimationFrame === "function") {
        for (const id of pendingRafs) cancelAnimationFrame(id);
      }
      pendingRafs.clear();
      if (typeof clearTimeout === "function") {
        for (const id of pendingTimers) clearTimeout(id);
      }
      pendingTimers.clear();
      if (dockController && typeof dockController.cancelHide === "function") {
        dockController.cancelHide();
      }
      if (activeRibbon && typeof activeRibbon.cancelPending === "function") {
        activeRibbon.cancelPending();
      }
      if (mapHandle && typeof mapHandle.cancelPending === "function") {
        mapHandle.cancelPending();
      }
      if (overviewHandle && typeof overviewHandle.cancelPending === "function") {
        overviewHandle.cancelPending();
      }
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      previewOpen = false;
      cancelPending();
      clearSwitcherListeners();
      for (const fn of cleanups.splice(0)) fn();
      if (activeRibbon && typeof activeRibbon.dispose === "function") {
        activeRibbon.dispose();
        activeRibbon = null;
      }
      activePreviewDoc = null;
      if (overviewHandle) {
        overviewHandle.dispose();
        overviewHandle = null;
      }
      if (mapHandle) {
        mapHandle.dispose();
        mapHandle = null;
      }
      if (dockController && typeof dockController.dispose === "function") {
        dockController.dispose();
        dockController = null;
      }
      if (contentLoader && typeof contentLoader.clear === "function") {
        contentLoader.clear();
        contentLoader = null;
      }
      if (vzRegistry && typeof vzRegistry.dispose === "function") {
        vzRegistry.dispose();
        vzRegistry = null;
      }
      // Remove ONLY our own root element so sibling replacement nodes mounted
      // during staged handoff remain untouched.
      if (root.parentNode) root.parentNode.removeChild(root);
    }

    return {
      ready,
      path: rawPath,
      root,
      setDataset(nextId) {
        if (disposed || cancelled || typeof nextId !== "string" || !nextId) return;
        activeDatasetId = nextId;
        activeFamily = null;
        hideTooltip();
        closePreview();
        renderDatasetView();
      },
      setFilter(next = {}) {
        if (disposed || cancelled) return;
        if (hasOwn(next, "family")) {
          activeFamily = typeof next.family === "string" && next.family ? next.family : null;
          if (overviewHandle) overviewHandle.setActiveFamily(activeFamily);
        }
        if (hasOwn(next, "query")) {
          searchQuery = typeof next.query === "string" ? next.query.trim().toLowerCase() : "";
          searchInput.value = searchQuery;
        }
        if (mapHandle) mapHandle.updateFilter({ family: activeFamily, query: searchQuery });
      },
      openFile(filePathOrEntry) {
        if (disposed || cancelled) return Promise.resolve();
        const entry =
          filePathOrEntry && typeof filePathOrEntry === "object"
            ? filePathOrEntry
            : viewModel.files.find(
                (f) => f.path === filePathOrEntry || f.contentKey === filePathOrEntry
              ) || null;
        if (!entry) return Promise.resolve();
        return openFilePreview(entry);
      },
      refreshTheme() {
        if (disposed || cancelled) return;
        hideTooltip();
        const theme = readCurrentTheme();
        renderDatasetView();
        if (activeRibbon) {
          if (typeof activeRibbon.setTheme === "function") {
            activeRibbon.setTheme(theme);
          } else if (activePreviewDoc && typeof activeRibbon.setDoc === "function") {
            activeRibbon.setDoc(activePreviewDoc, { theme });
          }
        }
      },
      scheduleIdleCheck(cb, ms = 16) {
        return scheduleTimer(cb, ms);
      },
      getState() {
        return {
          path: rawPath,
          activeDatasetId,
          activeFamily,
          searchQuery,
          cancelled,
          disposed,
          previewOpen,
          fileCount: viewModel.files.length,
          hasVizDocRegistry: Boolean(vzRegistry),
          vizDocBudgetBytes: vzRegistry ? vzRegistry.budget.stats().totalBytes : 0,
        };
      },
      cancelPending,
      dispose,
    };
  }

  for (const kind of REGISTERED_KINDS) {
    mb.registerView(kind, "vizz-atlas", {
      render(container, ctx) {
        return renderAtlasView(kind, container, ctx);
      },
    });
  }

  return {
    id: "vizz-atlas",
    kinds: REGISTERED_KINDS,
    readHostTheme,
    createAtlasViewModel,
    renderOverviewBar,
    renderDirectoryMap,
  };
}
