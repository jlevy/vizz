// AtlasShell — Shared Zero-Dependency Application Shell Runtime
// Unifies the four reusable shell engines shared across the Repository Orientation Dossier
// (dossier_app.js), Mathlib4 Atlas (mathlib4_app.js), and live `vizz serve` hosts:
//   1. createThemeController    — OKLCH light/dark theme toggle, safe localStorage
//                                 persistence, live CSS token palette reads, subscriptions
//   2. createContentLoader      — Single-flight offline gzip archive decompression +
//                                 live API `/file?path=...` with bounded LRU & dedup
//   3. createDockController     — Calm 2-slot stage docking + safe-triangle corridor,
//                                 panel-hover preservation, pin/unpin, Escape, grace hide
//   4. createPlaybackController — Delta-clamped rAF timeline transport with clean teardown
//
// Pure ES2020 JavaScript with zero runtime dependencies.
// Browser hosts receive `window.AtlasShell`; Node CJS `require()` exports the API
// cleanly without polluting `globalThis`.
(function (global) {
  "use strict";

  const DEFAULT_THEME_STORAGE_KEY = "vizz-atlas-theme";
  const DEFAULT_MAX_CACHE_ENTRIES = 128;
  const DEFAULT_PLAYBACK_DURATION_MS = 7000;
  const DEFAULT_MAX_STEP_MS = 100;
  const DEFAULT_HIDE_DELAY_MS = 260;
  const DEFAULT_LEAVE_HIDE_DELAY_MS = 180;
  const DEFAULT_DWELL_MS = 55;
  const DEFAULT_VP_MARGIN = 12;
  const DEFAULT_POINTER_CLEAR = 14;

  // Exact MetaBrowser Light & Dark Canvas2D fallback tokens (Public default, synced with styles/tokens.css)
  const DEFAULT_PALETTES = Object.freeze({
    light: Object.freeze({
      isDark: false,
      fontSans:
        '"Public Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      fontSerif: '"Gelasio", ui-serif, Georgia, "Times New Roman", serif',
      fontMono:
        '"Google Sans Code", ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
      weightNormal: 400,
      weightMedium: 550,
      weightBold: 700,
      weightProseNormal: 400,
      weightProseHeading: 400,
      weightProseBold: 610,
      weightMonoNormal: 400,
      weightMonoBold: 580,
      fontSansExHeight: 0.517,
      labelCapsScale: 0.91,
      fontEpoch: 0,
      surface: "#ffffff",
      surfaceRaised: "#f9fafb",
      bg: "#fafafa",
      bandA: "rgba(18,18,18,0.028)",
      bandB: "rgba(18,18,18,0.008)",
      border: "#e3e3e3",
      borderStrong: "#d1d5db",
      borderSubtle: "#e5e7eb",
      text: "#121212",
      textMeta: "#384252",
      textMuted: "#6b7280",
      accent: "#1474b8",
      accentSoft: "#dcebfe",
      codeBg: "#f5f7fa",
      edgeDefault: "#96a0b6",
      statusError: "#dc2828",
      statusWarn: "#db7706",
      statusSuccess: "#16a249",
      statusOk: "#15803d",
      statusInfo: "#4686ec",
      ftMd: "#0070b6",
      ftMdRunbook: "#46b970",
      ftMdBg: "#edf2f8",
      ftMdBorder: "#c3d1df",
      ftYaml: "#d58239",
      ftYamlBg: "#faefe6",
      ftYamlBorder: "#e3cab5",
      ftCode: "#3a8870",
      ftCodeBg: "#eaf5f2",
      ftCodeBorder: "#c0d8d1",
      age: Object.freeze(["#5e5e56", "#676635", "#7f7900", "#a28e00", "#cda000", "#da8f0b"]),
    }),
    dark: Object.freeze({
      isDark: true,
      fontSans:
        '"Public Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      fontSerif: '"Gelasio", ui-serif, Georgia, "Times New Roman", serif',
      fontMono:
        '"Google Sans Code", ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
      weightNormal: 400,
      weightMedium: 550,
      weightBold: 700,
      weightProseNormal: 400,
      weightProseHeading: 400,
      weightProseBold: 610,
      weightMonoNormal: 400,
      weightMonoBold: 580,
      fontSansExHeight: 0.517,
      labelCapsScale: 0.91,
      fontEpoch: 0,
      surface: "#1f232d",
      surfaceRaised: "#1b1e27",
      bg: "#15171e",
      bandA: "rgba(255,255,255,0.03)",
      bandB: "rgba(255,255,255,0.01)",
      border: "#373d48",
      borderStrong: "#49515f",
      borderSubtle: "#353b45",
      text: "#e7ebef",
      textMeta: "#b9c0cb",
      textMuted: "#a4acb7",
      accent: "#68b5f8",
      accentSoft: "#183356",
      codeBg: "#1d222a",
      edgeDefault: "#798291",
      statusError: "#ff7064",
      statusWarn: "#ff9858",
      statusSuccess: "#4dbf6b",
      statusOk: "#4ade80",
      statusInfo: "#90b5ff",
      ftMd: "#2c98eb",
      ftMdRunbook: "#40c072",
      ftMdBg: "#202e3c",
      ftMdBorder: "#3f5263",
      ftYaml: "#ee9b57",
      ftYamlBg: "#3b2a1c",
      ftYamlBorder: "#634e3a",
      ftCode: "#5bb99c",
      ftCodeBg: "#1f332d",
      ftCodeBorder: "#3e5a53",
      age: Object.freeze(["#9e9e9a", "#adae8f", "#c6c481", "#ded573", "#f3db6a", "#fab558"]),
    }),
  });

  const RE_HEX_6 = /^#[0-9a-f]{6}$/i;
  const RE_HEX_ANY = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
  const RE_OKLCH =
    /^oklch\(\s*(none|[-+]?(?:\d+\.?\d*|\.\d+)%?)\s+(none|[-+]?(?:\d+\.?\d*|\.\d+)%?)\s+(none|[-+]?(?:\d+\.?\d*|\.\d+)(?:deg|rad|grad|turn)?)(?:\s*\/\s*(?:none|[-+]?(?:\d+\.?\d*|\.\d+)%?))?\s*\)$/i;
  const RE_RGB_COMMA =
    /^rgba?\(\s*([-+]?(?:\d+\.?\d*|\.\d+)%?)\s*,\s*([-+]?(?:\d+\.?\d*|\.\d+)%?)\s*,\s*([-+]?(?:\d+\.?\d*|\.\d+)%?)(?:\s*,\s*[-+]?(?:\d+\.?\d*|\.\d+)%?)?\s*\)$/i;
  const RE_RGB_SPACE =
    /^rgba?\(\s*([-+]?(?:\d+\.?\d*|\.\d+)%?)\s+([-+]?(?:\d+\.?\d*|\.\d+)%?)\s+([-+]?(?:\d+\.?\d*|\.\d+)%?)(?:\s*\/\s*[-+]?(?:\d+\.?\d*|\.\d+)%?)?\s*\)$/i;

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

  function inLinearGamut(rgb) {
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
    const safeC = Number.isFinite(C) && C > 0 ? C : 0;
    const safeH = Number.isFinite(hDeg) ? ((hDeg % 360) + 360) % 360 : 0;
    if (safeL <= 0) return "#000000";
    if (safeL >= 1) return "#ffffff";
    let rgb = oklchToLinearSrgb(safeL, safeC, safeH);
    if (safeC > 0 && !inLinearGamut(rgb)) {
      let lo = 0;
      let hi = safeC;
      let best = oklchToLinearSrgb(safeL, 0, safeH);
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) * 0.5;
        const cand = oklchToLinearSrgb(safeL, mid, safeH);
        if (inLinearGamut(cand)) {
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

  /**
   * Normalize any CSS color token (`oklch(...)`, `#rgb`, `#rrggbb`, `rgb(...)`)
   * into a strict 6-digit `#rrggbb` hex string safe for Canvas2D helpers (`hexA`,
   * `hoverFill`, VizDoc, CodeRiver), falling back to `fallbackHex`.
   */
  function normalizeCssColorToHex(raw, fallbackHex) {
    const fb =
      typeof fallbackHex === "string" && RE_HEX_6.test(fallbackHex)
        ? fallbackHex.toLowerCase()
        : "#64748b";
    if (typeof raw !== "string") return fb;
    const s = raw.trim();
    if (!s) return fb;

    const hexM = RE_HEX_ANY.exec(s);
    if (hexM) {
      const body = hexM[1].toLowerCase();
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
        const vc = global && global.VizCanvas;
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

  function hasOwn(obj, key) {
    return obj !== null && typeof obj === "object" && Object.prototype.hasOwnProperty.call(obj, key);
  }

  function normalizeTheme(val) {
    if (val === true || val === "dark") return "dark";
    if (val === false || val === "light") return "light";
    return null;
  }

  function safeGetStorage(explicitStorage, doc) {
    if (explicitStorage !== undefined) return explicitStorage;
    try {
      if (doc && doc.defaultView && doc.defaultView.localStorage) {
        return doc.defaultView.localStorage;
      }
    } catch (_) {
      // Sandboxed iframe or disabled storage throws SecurityError on property access
    }
    try {
      if (typeof localStorage !== "undefined") return localStorage;
    } catch (_) {
      // Ignore SecurityError
    }
    return null;
  }

  function readDocTheme(doc) {
    const root = doc && doc.documentElement;
    if (!root) return null;
    if (root.dataset && (root.dataset.theme === "dark" || root.dataset.theme === "light")) {
      return root.dataset.theme;
    }
    if (typeof root.getAttribute === "function") {
      const attr = root.getAttribute("data-theme");
      if (attr === "dark" || attr === "light") return attr;
    }
    return null;
  }

  function writeDocTheme(doc, theme) {
    const root = doc && doc.documentElement;
    if (!root) return;
    if (root.dataset && typeof root.dataset === "object") {
      root.dataset.theme = theme;
    }
    if (typeof root.setAttribute === "function") {
      const cur = typeof root.getAttribute === "function" ? root.getAttribute("data-theme") : null;
      if (cur !== theme) {
        root.setAttribute("data-theme", theme);
      }
    }
  }

  /**
   * Create a theme controller managing light/dark state on `doc.documentElement.dataset.theme`,
   * safe `localStorage` persistence, live CSS custom-property palette reads, and subscriptions.
   */
  function createThemeController(opts) {
    const o = opts || {};
    const doc = o.doc !== undefined ? o.doc : typeof document !== "undefined" ? document : null;
    const storageKey =
      o.storageKey !== undefined ? (o.storageKey ? String(o.storageKey) : null) : DEFAULT_THEME_STORAGE_KEY;
    const getComputedStyleFn =
      typeof o.getComputedStyleFn === "function"
        ? o.getComputedStyleFn
        : doc && doc.defaultView && typeof doc.defaultView.getComputedStyle === "function"
          ? (el) => doc.defaultView.getComputedStyle(el)
          : typeof getComputedStyle === "function"
            ? getComputedStyle
            : null;

    function resolveStorage() {
      return safeGetStorage(o.storage, doc);
    }

    function readPersistedTheme() {
      if (!storageKey) return null;
      try {
        const st = resolveStorage();
        if (!st || typeof st.getItem !== "function") return null;
        return normalizeTheme(st.getItem(storageKey));
      } catch (_) {
        return null;
      }
    }

    function writePersistedTheme(theme) {
      if (!storageKey) return;
      try {
        const st = resolveStorage();
        if (st && typeof st.setItem === "function") {
          st.setItem(storageKey, theme);
        }
      } catch (_) {
        // Ignore QuotaExceededError / SecurityError in sandboxed contexts
      }
    }

    const initialTheme =
      readPersistedTheme() ||
      normalizeTheme(o.defaultTheme) ||
      readDocTheme(doc) ||
      "light";

    const win = doc && doc.defaultView;
    const initialHostEpoch =
      win && Number.isFinite(win.__metabrowserFontEpoch) && win.__metabrowserFontEpoch > 0
        ? Math.trunc(win.__metabrowserFontEpoch)
        : 0;

    let currentTheme = initialTheme;
    let fontEpoch = initialHostEpoch;
    let lastFontsetEventEpoch = 0;
    let disposed = false;
    const subscribers = new Set();
    const cleanups = new Set();

    if (typeof o.onChange === "function") {
      subscribers.add(o.onChange);
    }

    writeDocTheme(doc, currentTheme);

    function readPalette() {
      const dark = currentTheme === "dark";
      const fb = dark ? DEFAULT_PALETTES.dark : DEFAULT_PALETTES.light;
      let cs = null;
      const root = doc && doc.documentElement;
      if (root && getComputedStyleFn) {
        try {
          cs = getComputedStyleFn(root);
        } catch (_) {
          cs = null;
        }
      }
      const v = (prop, fallback) => {
        if (!cs || typeof cs.getPropertyValue !== "function") return fallback;
        const raw = cs.getPropertyValue(prop);
        const trimmed = raw ? String(raw).trim() : "";
        return trimmed || fallback;
      };
      const c = (prop, fallback) => normalizeCssColorToHex(v(prop, ""), fallback);
      const num = (prop, fallback) => {
        const parsed = parseFloat(v(prop, ""));
        return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
      };
      const wt = (prop, fallback) => {
        const parsed = Math.round(num(prop, fallback));
        return parsed >= 100 && parsed <= 900 ? parsed : fallback;
      };

      return {
        isDark: dark,
        surface: c("--surface", fb.surface),
        surfaceRaised: c("--surface-raised", fb.surfaceRaised),
        bg: c("--bg", fb.bg),
        bandA: fb.bandA,
        bandB: fb.bandB,
        border: c("--border", fb.border),
        borderStrong: c("--border-strong", fb.borderStrong),
        borderSubtle: c("--border-subtle", fb.borderSubtle),
        text: c("--text", fb.text),
        textMeta: c("--text-sec", fb.textMeta),
        textMuted: c("--text-muted", fb.textMuted),
        accent: c("--accent", fb.accent),
        accentSoft: c("--accent-soft", fb.accentSoft),
        codeBg: c("--code-bg", fb.codeBg),
        edgeDefault: fb.edgeDefault,
        statusError: c("--danger", fb.statusError),
        statusWarn: c("--warn", fb.statusWarn),
        statusSuccess: c("--ok", fb.statusSuccess),
        statusOk: c("--ok", fb.statusOk),
        statusInfo: fb.statusInfo,
        ftMd: c("--ft-md", fb.ftMd),
        ftMdRunbook: fb.ftMdRunbook,
        ftMdBg: fb.ftMdBg,
        ftMdBorder: fb.ftMdBorder,
        ftYaml: c("--ft-yaml", fb.ftYaml),
        ftYamlBg: fb.ftYamlBg,
        ftYamlBorder: fb.ftYamlBorder,
        ftCode: c("--ft-code", fb.ftCode),
        ftCodeBg: fb.ftCodeBg,
        ftCodeBorder: fb.ftCodeBorder,
        age: fb.age.slice(),
        fontSans: v("--font-sans", fb.fontSans),
        fontSerif: v("--font-serif", v("--kpress-host-font-serif", fb.fontSerif)),
        fontMono: v("--font-mono", fb.fontMono),
        weightNormal: wt("--weight-normal", fb.weightNormal),
        weightMedium: wt("--weight-medium", fb.weightMedium),
        weightBold: wt("--weight-bold", fb.weightBold),
        weightProseNormal: wt("--mb-prose-body-weight", fb.weightProseNormal),
        weightProseHeading: wt("--mb-prose-heading-weight", fb.weightProseHeading),
        weightProseBold: wt("--mb-prose-bold-weight", fb.weightProseBold),
        weightMonoNormal: wt("--mb-mono-body-weight", fb.weightMonoNormal),
        weightMonoBold: wt("--mb-mono-bold-weight", fb.weightMonoBold),
        fontSansExHeight: num("--font-sans-ex-height", fb.fontSansExHeight),
        labelCapsScale: num("--label-caps-scale", fb.labelCapsScale),
        fontEpoch,
      };
    }

    function bumpFontEpoch() {
      if (disposed) return fontEpoch;
      fontEpoch += 1;
      notifySubscribers();
      return fontEpoch;
    }

    function onFontsReady(fn) {
      if (disposed || typeof fn !== "function") return () => {};
      let active = true;
      const fire = () => {
        if (disposed || !active) return;
        fontEpoch += 1;
        fn(readPalette());
      };
      const fontSet = doc && doc.fonts;
      if (fontSet) {
        if (fontSet.ready && typeof fontSet.ready.then === "function") {
          fontSet.ready.then(fire, () => {});
        }
        if (typeof fontSet.addEventListener === "function") {
          fontSet.addEventListener("loadingdone", fire);
        }
      }
      const teardown = () => {
        active = false;
        cleanups.delete(teardown);
        if (fontSet && typeof fontSet.removeEventListener === "function") {
          fontSet.removeEventListener("loadingdone", fire);
        }
      };
      cleanups.add(teardown);
      return teardown;
    }

    function notifySubscribers() {
      if (disposed || subscribers.size === 0) return;
      const pal = readPalette();
      for (const fn of Array.from(subscribers)) {
        fn(currentTheme, pal);
      }
    }

    function setTheme(nextVal, setOpts) {
      if (disposed) return currentTheme;
      const next = normalizeTheme(nextVal);
      if (!next) return currentTheme;
      const so = setOpts || {};
      const changed = next !== currentTheme;
      currentTheme = next;
      writeDocTheme(doc, currentTheme);
      if (so.persist !== false) {
        writePersistedTheme(currentTheme);
      }
      if (changed && !so.silent) {
        notifySubscribers();
      }
      return currentTheme;
    }

    function toggle() {
      return setTheme(currentTheme === "dark" ? "light" : "dark");
    }

    function subscribe(fn) {
      if (disposed || typeof fn !== "function") return () => {};
      subscribers.add(fn);
      return () => {
        subscribers.delete(fn);
      };
    }

    function bindToggleButton(buttonEl, btnOpts) {
      if (disposed || !buttonEl) return () => {};
      const bo = btnOpts || {};
      const lightLabel = bo.lightLabel != null ? bo.lightLabel : "☀ Light";
      const darkLabel = bo.darkLabel != null ? bo.darkLabel : "☾ Dark";

      const syncLabel = () => {
        buttonEl.textContent = currentTheme === "dark" ? lightLabel : darkLabel;
      };
      const onClick = () => {
        toggle();
      };
      syncLabel();
      if (typeof buttonEl.addEventListener === "function") {
        buttonEl.addEventListener("click", onClick);
      }
      const unsub = subscribe(syncLabel);
      const cleanup = () => {
        cleanups.delete(cleanup);
        unsub();
        if (typeof buttonEl.removeEventListener === "function") {
          buttonEl.removeEventListener("click", onClick);
        }
      };
      cleanups.add(cleanup);
      return cleanup;
    }

    // Sync theme changes across browser tabs if defaultView emits storage events
    if (storageKey && win && typeof win.addEventListener === "function") {
      const onStorage = (ev) => {
        if (disposed || !ev || ev.key !== storageKey) return;
        const next = normalizeTheme(ev.newValue);
        if (next && next !== currentTheme) {
          setTheme(next, { persist: false });
        }
      };
      win.addEventListener("storage", onStorage);
      const removeStorageListener = () => {
        cleanups.delete(removeStorageListener);
        if (typeof win.removeEventListener === "function") {
          win.removeEventListener("storage", onStorage);
        }
      };
      cleanups.add(removeStorageListener);
    }

    if (win && typeof win.addEventListener === "function") {
      const onFontsetChange = (ev) => {
        if (disposed) return;
        const rawEpoch = ev && ev.detail ? ev.detail.epoch : undefined;
        const eventEpoch = Number.isFinite(rawEpoch) ? Math.trunc(rawEpoch) : 0;
        if (eventEpoch > 0) {
          if (eventEpoch <= lastFontsetEventEpoch) return;
          lastFontsetEventEpoch = eventEpoch;
          fontEpoch = Math.max(fontEpoch + 1, eventEpoch);
          notifySubscribers();
          return;
        }
        bumpFontEpoch();
      };
      win.addEventListener("vizz:fontset-change", onFontsetChange);
      win.addEventListener("metabrowser:fontset-change", onFontsetChange);
      const removeFontListeners = () => {
        cleanups.delete(removeFontListeners);
        if (typeof win.removeEventListener === "function") {
          win.removeEventListener("vizz:fontset-change", onFontsetChange);
          win.removeEventListener("metabrowser:fontset-change", onFontsetChange);
        }
      };
      cleanups.add(removeFontListeners);
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      subscribers.clear();
      for (const fn of Array.from(cleanups)) {
        try {
          fn();
        } catch (_) {
          // Ignore listener teardown errors
        }
      }
      cleanups.clear();
    }

    return {
      getTheme: () => currentTheme,
      isDark: () => currentTheme === "dark",
      setTheme,
      toggle,
      readPalette,
      bumpFontEpoch,
      onFontsReady,
      subscribe,
      bindToggleButton,
      dispose,
    };
  }

  // Decode base64 gzip payload using standard Web Streams `DecompressionStream("gzip")`
  async function decodeEmbeddedGzipJson(rawBase64) {
    const cleaned = String(rawBase64 || "").replace(/\s+/g, "");
    if (!cleaned) return {};
    if (typeof DecompressionStream !== "function") {
      throw new Error("Environment does not support DecompressionStream('gzip')");
    }
    const bin = atob(cleaned);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    const text = await new Response(stream).text();
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  }

  /**
   * Unified content loader for both offline single-file HTML atlases (lazy gzipped
   * base64 archive with single-flight decompression) and live `vizz serve` hosts
   * (`GET ${liveApiBase}/file?path=${encodeURIComponent(relPath)}` with bounded LRU
   * cache and in-flight request deduplication).
   */
  function createContentLoader(opts) {
    const o = opts || {};
    const maxCacheEntries =
      o.maxCacheEntries != null && Number.isFinite(Number(o.maxCacheEntries))
        ? Math.max(0, Math.floor(Number(o.maxCacheEntries)))
        : DEFAULT_MAX_CACHE_ENTRIES;
    const rawBase =
      typeof o.liveApiBase === "string" && o.liveApiBase.trim().length > 0
        ? o.liveApiBase.trim()
        : null;
    const livePrefix = rawBase === null ? null : rawBase === "/" ? "" : rawBase.replace(/\/+$/, "");
    const fetchFn =
      typeof o.fetchFn === "function"
        ? o.fetchFn
        : typeof fetch === "function"
          ? (url) => fetch(url)
          : null;
    const customProvider = typeof o.customProvider === "function" ? o.customProvider : null;
    const hasLiveBackend = livePrefix !== null || customProvider !== null;
    const hasEmbeddedSource =
      typeof o.embeddedGzBase64 === "function" ||
      (typeof o.embeddedGzBase64 === "string" && o.embeddedGzBase64.trim().length > 0);

    const cache = new Map();
    const inFlight = new Map();
    let embeddedData = null;
    let embeddedPromise = null;
    let lastError = null;
    let generation = 0;

    const counters = {
      hits: 0,
      misses: 0,
      fetches: 0,
      deduped: 0,
      evictions: 0,
      errors: 0,
    };

    function cacheGet(key) {
      if (!cache.has(key)) return null;
      const val = cache.get(key);
      // Promote to most-recently-used position
      cache.delete(key);
      cache.set(key, val);
      return val;
    }

    function cachePut(key, val, expectedGen) {
      if (maxCacheEntries <= 0 || expectedGen !== generation) return;
      if (cache.has(key)) {
        cache.delete(key);
      } else {
        while (cache.size >= maxCacheEntries) {
          const oldestKey = cache.keys().next().value;
          cache.delete(oldestKey);
          counters.evictions++;
        }
      }
      cache.set(key, val);
    }

    async function loadEmbeddedArchive() {
      if (embeddedData !== null) return embeddedData;
      if (embeddedPromise !== null) return embeddedPromise;
      const gen = generation;
      let raw = "";
      try {
        raw =
          typeof o.embeddedGzBase64 === "function"
            ? o.embeddedGzBase64()
            : o.embeddedGzBase64 || "";
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        if (gen === generation) {
          lastError = `Embedded content archive could not be read (${msg})`;
          counters.errors++;
        }
        return {};
      }
      if (!raw || !String(raw).trim()) {
        if (gen === generation) {
          embeddedData = {};
          if (!hasLiveBackend) lastError = null;
        }
        return {};
      }
      const p = (async () => {
        try {
          const parsed = await decodeEmbeddedGzipJson(raw);
          if (gen === generation) {
            embeddedData = parsed;
            if (!hasLiveBackend) lastError = null;
          }
          return parsed;
        } catch (err) {
          const msg = err && err.message ? err.message : String(err);
          if (gen === generation) {
            lastError = `Embedded content archive could not be decompressed (${msg})`;
            counters.errors++;
            embeddedPromise = null;
          }
          return {};
        }
      })();
      embeddedPromise = p;
      return p;
    }

    function getCached(relPath) {
      if (!relPath || typeof relPath !== "string") return null;
      const fromLru = cacheGet(relPath);
      if (fromLru !== null) return fromLru;
      if (
        !hasLiveBackend &&
        embeddedData !== null &&
        hasOwn(embeddedData, relPath) &&
        typeof embeddedData[relPath] === "string"
      ) {
        return embeddedData[relPath];
      }
      return null;
    }

    function has(relPath) {
      if (!relPath || typeof relPath !== "string") return false;
      if (cache.has(relPath)) return true;
      return (
        !hasLiveBackend &&
        embeddedData !== null &&
        hasOwn(embeddedData, relPath) &&
        typeof embeddedData[relPath] === "string"
      );
    }

    async function getText(relPath) {
      if (!relPath || typeof relPath !== "string") return null;

      // 1. Synchronous LRU cache hit
      const cached = cacheGet(relPath);
      if (cached !== null) {
        counters.hits++;
        return cached;
      }

      // 2. Synchronous already-decompressed embedded archive hit (when live API isn't primary)
      if (
        !hasLiveBackend &&
        embeddedData !== null &&
        hasOwn(embeddedData, relPath) &&
        typeof embeddedData[relPath] === "string"
      ) {
        counters.hits++;
        return embeddedData[relPath];
      }

      // 3. In-flight deduplication (rapid hovers over the same file share one request)
      if (inFlight.has(relPath)) {
        counters.deduped++;
        return inFlight.get(relPath);
      }

      counters.misses++;
      const gen = generation;

      const reqPromise = (async () => {
        // Optional host custom provider hook (e.g. window.AtlasContentProvider)
        if (customProvider) {
          try {
            const customRes = await customProvider(relPath);
            if (typeof customRes === "string") {
              if (gen === generation) lastError = null;
              cachePut(relPath, customRes, gen);
              return customRes;
            }
          } catch (err) {
            if (gen === generation) {
              lastError = err && err.message ? err.message : String(err);
              counters.errors++;
            }
          }
        }

        // Live API fetch (`GET ${livePrefix}/file?path=${encodeURIComponent(relPath)}`)
        if (livePrefix !== null && fetchFn) {
          counters.fetches++;
          const url = `${livePrefix}/file?path=${encodeURIComponent(relPath)}`;
          try {
            const res = await fetchFn(url);
            if (res && res.ok) {
              const txt = await res.text();
              if (typeof txt === "string") {
                if (gen === generation) lastError = null;
                cachePut(relPath, txt, gen);
                return txt;
              }
            } else if (res) {
              const st = typeof res.status === "number" ? res.status : 0;
              if (st >= 400 && st !== 404) {
                if (gen === generation) {
                  lastError = `Live file request failed with HTTP ${st} for ${relPath}`;
                  counters.errors++;
                }
              }
            }
          } catch (err) {
            if (gen === generation) {
              lastError = err && err.message ? err.message : String(err);
              counters.errors++;
            }
          }
        }

        // Offline embedded gzip archive fallback / primary
        if (hasEmbeddedSource) {
          const arch = await loadEmbeddedArchive();
          if (hasOwn(arch, relPath) && typeof arch[relPath] === "string") {
            if (gen === generation) lastError = null;
            if (hasLiveBackend) {
              cachePut(relPath, arch[relPath], gen);
            }
            return arch[relPath];
          }
        }

        return null;
      })();

      inFlight.set(relPath, reqPromise);
      const cleanup = () => {
        if (inFlight.get(relPath) === reqPromise) {
          inFlight.delete(relPath);
        }
      };
      reqPromise.then(cleanup, cleanup);
      return reqPromise;
    }

    function clear() {
      generation++;
      cache.clear();
      inFlight.clear();
      embeddedData = null;
      embeddedPromise = null;
      lastError = null;
    }

    function stats() {
      const mode =
        hasLiveBackend && hasEmbeddedSource
          ? "hybrid"
          : hasLiveBackend
            ? "live"
            : hasEmbeddedSource
              ? "embedded"
              : "none";
      return {
        cacheSize: cache.size,
        maxCacheEntries,
        embeddedLoaded: embeddedData !== null,
        embeddedCount: embeddedData ? Object.keys(embeddedData).length : 0,
        inFlightCount: inFlight.size,
        hits: counters.hits,
        misses: counters.misses,
        fetches: counters.fetches,
        deduped: counters.deduped,
        evictions: counters.evictions,
        errors: counters.errors,
        mode,
      };
    }

    return {
      getText,
      getCached,
      has,
      warmEmbedded: loadEmbeddedArchive,
      getLastError: () => lastError,
      clear,
      stats,
    };
  }

  function resolveTooltipDock(explicitDock) {
    if (explicitDock) return explicitDock;
    if (global && global.TooltipDock) return global.TooltipDock;
    if (typeof require === "function") {
      try {
        return require("./tooltip_dock.js");
      } catch (_) {
        return null;
      }
    }
    return null;
  }

  /**
   * Calm 2-slot stage dock controller wrapping TooltipDock.computeDockSlot and
   * TooltipDock.createCorridorGuard with panel hover preservation, pin/unpin
   * toggling, Escape dismissal, pointer-leave grace handling, and clean disposal.
   */
  function createDockController(opts) {
    const o = opts || {};
    const td = resolveTooltipDock(o.tooltipDock);
    const panelEl = o.panelEl || null;
    const defaultStageEl = o.stageEl || null;
    const defaultPlateId = o.plateId != null ? String(o.plateId) : "";
    const onPinChange = typeof o.onPinChange === "function" ? o.onPinChange : null;
    const onVisibilityChange = typeof o.onVisibilityChange === "function" ? o.onVisibilityChange : null;
    const nowFn = typeof o.nowFn === "function" ? o.nowFn : () => Date.now();
    const hideDelayMs = o.hideDelayMs != null ? o.hideDelayMs : DEFAULT_HIDE_DELAY_MS;
    const leaveHideDelayMs = o.leaveHideDelayMs != null ? o.leaveHideDelayMs : DEFAULT_LEAVE_HIDE_DELAY_MS;
    const vpMargin = o.vpMargin != null ? o.vpMargin : DEFAULT_VP_MARGIN;
    const stageInset = o.stageInset != null ? o.stageInset : 14;
    const pointerClear = o.pointerClear != null ? o.pointerClear : DEFAULT_POINTER_CLEAR;
    const collidePad = o.collidePad != null ? o.collidePad : 6;
    const handleEscape = o.handleEscape !== false;
    const shouldHandleEscape = typeof o.shouldHandleEscape === "function" ? o.shouldHandleEscape : null;
    const setTimer = typeof o.setTimeoutFn === "function" ? o.setTimeoutFn : (fn, ms) => setTimeout(fn, ms);
    const clearTimer = typeof o.clearTimeoutFn === "function" ? o.clearTimeoutFn : (id) => clearTimeout(id);
    const getViewportFn =
      typeof o.getViewportFn === "function"
        ? o.getViewportFn
        : () => {
            const win =
              (panelEl && panelEl.ownerDocument && panelEl.ownerDocument.defaultView) ||
              (typeof window !== "undefined" ? window : null);
            return {
              w: (win && win.innerWidth) || 1280,
              h: (win && win.innerHeight) || 800,
            };
          };

    const corridorGuard =
      td && typeof td.createCorridorGuard === "function"
        ? td.createCorridorGuard({
            dwellMs: o.dwellMs != null ? o.dwellMs : DEFAULT_DWELL_MS,
            panelPad: o.panelPad,
            originBuffer: o.originBuffer,
            pullAwayPx: o.pullAwayPx,
            maxTravelMs: o.maxTravelMs,
            minFlightSpeed: o.minFlightSpeed,
            nearHaloPx: o.nearHaloPx,
            nowFn,
          })
        : null;

    let visible = false;
    let pinned = false;
    let panelHovered = false;
    let activeHitKey = null;
    let currentSlot = null;
    let lastPos = null;
    let lastPanelSize = { w: 380, h: 200 };
    let hideTimer = null;
    let hideDeadline = Infinity;
    let disposed = false;

    function cancelHide() {
      if (hideTimer != null) {
        clearTimer(hideTimer);
        hideTimer = null;
      }
      hideDeadline = Infinity;
    }

    function toggleClass(cls, on) {
      if (!panelEl || !panelEl.classList) return;
      if (typeof panelEl.classList.toggle === "function") {
        panelEl.classList.toggle(cls, !!on);
      } else if (on && typeof panelEl.classList.add === "function") {
        panelEl.classList.add(cls);
      } else if (!on && typeof panelEl.classList.remove === "function") {
        panelEl.classList.remove(cls);
      }
    }

    function getPanelRect() {
      if (!visible) return null;
      if (panelEl && typeof panelEl.getBoundingClientRect === "function") {
        const r = panelEl.getBoundingClientRect();
        if (r && Number.isFinite(r.width) && Number.isFinite(r.height) && (r.width > 0 || r.height > 0)) {
          return r;
        }
      }
      if (!currentSlot) return null;
      return {
        left: currentSlot.x,
        top: currentSlot.y,
        right: currentSlot.x + lastPanelSize.w,
        bottom: currentSlot.y + lastPanelSize.h,
        width: lastPanelSize.w,
        height: lastPanelSize.h,
      };
    }

    function setPinned(val) {
      if (disposed) return false;
      const next = !!val;
      const changed = next !== pinned;
      pinned = next;
      toggleClass("is-pinned", pinned);
      if (pinned) {
        cancelHide();
        if (corridorGuard) corridorGuard.reset();
      }
      if (changed && onPinChange) {
        onPinChange(pinned);
      }
      return pinned;
    }

    function pin() {
      return setPinned(true);
    }

    function unpin() {
      return setPinned(false);
    }

    function togglePin() {
      return setPinned(!pinned);
    }

    function hide() {
      cancelHide();
      if (corridorGuard) corridorGuard.reset();
      panelHovered = false;
      const wasVisible = visible;
      if (pinned) {
        setPinned(false);
      } else {
        toggleClass("is-pinned", false);
      }
      visible = false;
      activeHitKey = null;
      currentSlot = null;
      lastPos = null;
      toggleClass("is-vis", false);
      if (panelEl && panelEl.dataset) {
        delete panelEl.dataset.hitId;
        delete panelEl.dataset.anchorKey;
      }
      if (wasVisible && onVisibilityChange) {
        onVisibilityChange(false);
      }
    }

    function scheduleHide(delayMs) {
      if (disposed || panelHovered || pinned || !visible) return;
      const wait = delayMs != null ? delayMs : hideDelayMs;
      const dueAt = nowFn() + wait;
      // Do not extend an already-armed hide timer on repeated empty-canvas moves;
      // only reschedule if the newly requested hide deadline is earlier.
      if (hideTimer != null && dueAt >= hideDeadline) return;
      cancelHide();
      hideDeadline = dueAt;
      hideTimer = setTimer(() => {
        hideTimer = null;
        hideDeadline = Infinity;
        if (!disposed && !panelHovered && !pinned) {
          hide();
        }
      }, wait);
    }

    function shouldFreeze(pointer, onDwellBreak, nowOverride) {
      if (disposed || !visible || pinned || panelHovered || !corridorGuard) return false;
      const rect = getPanelRect();
      if (!rect) return false;
      if (corridorGuard.shouldFreeze(pointer, rect, nowOverride)) {
        cancelHide();
        if (typeof onDwellBreak === "function") {
          corridorGuard.scheduleDwellBreak(() => {
            if (!disposed && !panelHovered && !pinned) {
              onDwellBreak();
            }
          });
        }
        return true;
      }
      return false;
    }

    function show(params) {
      if (disposed) return null;
      const p = params || {};
      const force = !!p.force;
      if ((pinned || panelHovered) && !force) {
        return currentSlot;
      }
      cancelHide();

      const pid = p.plateId != null ? String(p.plateId) : defaultPlateId;
      const hitId = p.hitId != null ? String(p.hitId) : "";
      const hitKey = `${pid}:${hitId}`;
      const pointer = p.pointer || null;

      if (corridorGuard) {
        if (pointer) corridorGuard.cancelDwell();
        else corridorGuard.reset();
      }

      // Staying on the active item: refresh safe-corridor origin and hold 100% still!
      if (hitKey === activeHitKey && visible && !force) {
        if (corridorGuard && pointer) {
          corridorGuard.noteOnActiveItem(pointer, getPanelRect(), p.nowOverride);
        }
        return currentSlot ? { ...currentSlot, moved: false } : null;
      }

      if (typeof p.onRender === "function") {
        p.onRender();
      }

      const panelW =
        p.panelW != null
          ? p.panelW
          : (panelEl && panelEl.offsetWidth) || lastPanelSize.w || 380;
      const panelH =
        p.panelH != null
          ? p.panelH
          : (panelEl && panelEl.offsetHeight) || lastPanelSize.h || 200;

      const stageTarget = p.stageEl || defaultStageEl;
      const stageRect =
        p.stageRect ||
        (stageTarget && typeof stageTarget.getBoundingClientRect === "function"
          ? stageTarget.getBoundingClientRect()
          : null);
      const viewport = p.viewport || getViewportFn();

      const slot =
        td && typeof td.computeDockSlot === "function"
          ? td.computeDockSlot({
              stageRect,
              panelW,
              panelH,
              pointer,
              viewport,
              preferredSide: p.preferredSide || null,
              currentSlot: visible ? currentSlot : null,
              plateId: pid,
              vpMargin,
              stageInset,
              pointerClear,
              collidePad,
            })
          : {
              x: vpMargin,
              y: vpMargin,
              side: "right",
              vert: "top",
              slotKey: `${pid}:right:top`,
              plateId: pid,
              moved: true,
            };

      const wasVisible = visible;
      const posChanged = !lastPos || lastPos.x !== slot.x || lastPos.y !== slot.y;

      visible = true;
      activeHitKey = hitKey;
      currentSlot = slot;
      lastPos = { x: slot.x, y: slot.y };
      lastPanelSize = { w: panelW, h: panelH };

      if (panelEl) {
        if (panelEl.dataset) {
          panelEl.dataset.hitId = hitKey;
          panelEl.dataset.anchorKey = slot.slotKey;
        }
        if (!wasVisible) {
          toggleClass("is-snap", true);
          if (panelEl.style) {
            panelEl.style.transform = `translate3d(${slot.x}px, ${slot.y}px, 0)`;
          }
          // Force layout flush so the initial snap never animates from (0, 0)
          void panelEl.offsetWidth;
          toggleClass("is-snap", false);
          toggleClass("is-vis", true);
        } else if (posChanged && panelEl.style) {
          panelEl.style.transform = `translate3d(${slot.x}px, ${slot.y}px, 0)`;
        }
      }

      if (corridorGuard && pointer) {
        corridorGuard.noteOnActiveItem(
          pointer,
          {
            left: slot.x,
            top: slot.y,
            right: slot.x + panelW,
            bottom: slot.y + panelH,
          },
          p.nowOverride
        );
      }

      if (!wasVisible && onVisibilityChange) {
        onVisibilityChange(true);
      }
      return slot;
    }

    // Panel hover preservation listeners
    const onPanelEnter = () => {
      if (disposed) return;
      panelHovered = true;
      if (corridorGuard) corridorGuard.cancelDwell();
      cancelHide();
    };
    const onPanelLeave = () => {
      if (disposed) return;
      panelHovered = false;
      if (!pinned) {
        scheduleHide(leaveHideDelayMs);
      }
    };
    if (panelEl && typeof panelEl.addEventListener === "function") {
      panelEl.addEventListener("mouseenter", onPanelEnter);
      panelEl.addEventListener("mouseleave", onPanelLeave);
    }

    // Escape dismissal listener
    const keyTarget =
      o.keyTarget !== undefined
        ? o.keyTarget
        : (panelEl && panelEl.ownerDocument) ||
          (typeof window !== "undefined" ? window : null);
    const onKeyDown = (ev) => {
      if (disposed || !handleEscape || !ev || ev.key !== "Escape") return;
      if (!visible && !pinned) return;
      if (shouldHandleEscape && !shouldHandleEscape(ev)) return;
      hide();
    };
    if (handleEscape && keyTarget && typeof keyTarget.addEventListener === "function") {
      keyTarget.addEventListener("keydown", onKeyDown);
    }

    function dispose() {
      if (disposed) return;
      cancelHide();
      if (corridorGuard) {
        if (typeof corridorGuard.dispose === "function") corridorGuard.dispose();
        else corridorGuard.reset();
      }
      if (panelEl && typeof panelEl.removeEventListener === "function") {
        panelEl.removeEventListener("mouseenter", onPanelEnter);
        panelEl.removeEventListener("mouseleave", onPanelLeave);
      }
      if (handleEscape && keyTarget && typeof keyTarget.removeEventListener === "function") {
        keyTarget.removeEventListener("keydown", onKeyDown);
      }
      panelHovered = false;
      pinned = false;
      visible = false;
      activeHitKey = null;
      currentSlot = null;
      lastPos = null;
      toggleClass("is-vis", false);
      toggleClass("is-pinned", false);
      disposed = true;
    }

    return {
      show,
      hide,
      scheduleHide,
      cancelHide,
      shouldFreeze,
      pin,
      unpin,
      togglePin,
      setPinned,
      isVisible: () => visible,
      isPinned: () => pinned,
      isPanelHovered: () => panelHovered,
      getSlot: () => currentSlot,
      getPanelRect,
      getState: () => ({
        visible,
        pinned,
        panelHovered,
        activeHitKey,
        currentSlot,
        disposed,
      }),
      dispose,
    };
  }

  /**
   * Clean rAF timeline / CodeRiver transport controller with delta-clamped frame
   * stepping, `[minT, maxT]` clamping, auto-stop or looping at end, and zero leaked rAFs.
   */
  function createPlaybackController(opts) {
    const o = opts || {};
    const durationMs =
      o.durationMs != null && Number.isFinite(Number(o.durationMs)) && Number(o.durationMs) > 0
        ? Number(o.durationMs)
        : DEFAULT_PLAYBACK_DURATION_MS;
    const minT = o.minT != null && Number.isFinite(Number(o.minT)) ? Number(o.minT) : 0;
    const maxT =
      o.maxT != null && Number.isFinite(Number(o.maxT)) && Number(o.maxT) > minT
        ? Number(o.maxT)
        : Math.max(minT + 1, 1);
    const clampT = (val) => Math.max(minT, Math.min(maxT, val));
    const restartT =
      o.restartT != null && Number.isFinite(Number(o.restartT)) ? clampT(Number(o.restartT)) : minT;
    const maxStepMs =
      o.maxStepMs != null && Number.isFinite(Number(o.maxStepMs)) && Number(o.maxStepMs) > 0
        ? Number(o.maxStepMs)
        : DEFAULT_MAX_STEP_MS;
    const loop = !!o.loop;
    const onFrame = typeof o.onFrame === "function" ? o.onFrame : null;
    const onStateChange = typeof o.onStateChange === "function" ? o.onStateChange : null;

    const hasExplicitNowFn = typeof o.nowFn === "function";
    const hasExplicitRaf = typeof o.raf === "function";
    const nowFn = hasExplicitNowFn
      ? o.nowFn
      : () => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now());
    const raf = hasExplicitRaf
      ? o.raf
      : typeof requestAnimationFrame === "function"
        ? (cb) => requestAnimationFrame(cb)
        : (cb) => setTimeout(() => cb(nowFn()), 16);
    const cancelRaf =
      typeof o.cancelRaf === "function"
        ? o.cancelRaf
        : hasExplicitRaf
          ? () => {}
          : typeof cancelAnimationFrame === "function"
            ? (id) => cancelAnimationFrame(id)
            : (id) => clearTimeout(id);

    let t =
      o.initialT != null && Number.isFinite(Number(o.initialT)) ? clampT(Number(o.initialT)) : minT;
    let speed =
      o.speed != null && Number.isFinite(Number(o.speed)) && Number(o.speed) > 0 ? Number(o.speed) : 1;
    let playing = false;
    let rafId = null;
    let lastTs = null;
    let disposed = false;

    function getState() {
      return {
        playing,
        t,
        speed,
        durationMs,
        loop,
        disposed,
      };
    }

    function notifyState() {
      if (!disposed && onStateChange) {
        onStateChange(getState());
      }
    }

    function cancelFrame() {
      if (rafId !== null) {
        cancelRaf(rafId);
        rafId = null;
      }
    }

    function invokeOnFrame(val, dtMs) {
      if (!onFrame) return;
      try {
        onFrame(val, dtMs);
      } catch (err) {
        if (playing && !disposed) {
          cancelFrame();
          playing = false;
          lastTs = null;
          try {
            notifyState();
          } catch (_) {
            // Preserve the original onFrame exception
          }
        }
        throw err;
      }
    }

    function tick(frameNow) {
      rafId = null;
      if (disposed || !playing) return;

      const now =
        typeof frameNow === "number" && Number.isFinite(frameNow) ? frameNow : nowFn();
      if (lastTs === null) {
        lastTs = now;
      }
      const rawDt = Math.max(0, now - lastTs);
      const dtMs = Math.min(maxStepMs, rawDt);
      lastTs = now;

      const span = maxT - minT;
      const nextT = t + (dtMs / durationMs) * speed * span;

      if (nextT >= maxT) {
        if (loop && span > 0) {
          t = minT + ((nextT - minT) % span);
          invokeOnFrame(t, dtMs);
          if (playing && !disposed) {
            rafId = raf(tick);
          }
          return;
        }
        t = maxT;
        invokeOnFrame(t, dtMs);
        if (playing && !disposed) {
          playing = false;
          lastTs = null;
          notifyState();
        }
        return;
      }

      t = clampT(nextT);
      invokeOnFrame(t, dtMs);
      if (playing && !disposed) {
        rafId = raf(tick);
      }
    }

    function play() {
      if (disposed || playing) return getState();
      if (t >= maxT - 1e-6) {
        t = restartT;
        invokeOnFrame(t, 0);
        if (disposed) return getState();
      }
      playing = true;
      // Anchor immediately when clock matches rAF (real browser or injected nowFn);
      // defer anchor to frame 1 when test injects custom rAF timestamps without nowFn.
      lastTs = hasExplicitNowFn || !hasExplicitRaf ? nowFn() : null;
      notifyState();
      if (playing && !disposed && rafId === null) {
        rafId = raf(tick);
      }
      return getState();
    }

    function pause() {
      if (disposed) return getState();
      cancelFrame();
      lastTs = null;
      if (playing) {
        playing = false;
        notifyState();
      }
      return getState();
    }

    function toggle() {
      return playing ? pause() : play();
    }

    function seek(nextT, seekOpts) {
      if (disposed) return t;
      const so = seekOpts || {};
      if (so.pause && playing) {
        pause();
      }
      const num = Number(nextT);
      if (!Number.isFinite(num)) return t;
      t = clampT(num);
      if (playing) {
        lastTs = hasExplicitNowFn || !hasExplicitRaf ? nowFn() : null;
      }
      invokeOnFrame(t, 0);
      return t;
    }

    function setSpeed(mult) {
      if (disposed) return speed;
      const num = Number(mult);
      if (!Number.isFinite(num) || num <= 0) return speed;
      const changed = num !== speed;
      speed = num;
      if (changed) {
        notifyState();
      }
      return speed;
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      cancelFrame();
      playing = false;
      lastTs = null;
    }

    return {
      play,
      pause,
      toggle,
      seek,
      setSpeed,
      getState,
      dispose,
    };
  }

  const API = {
    DEFAULT_THEME_STORAGE_KEY,
    DEFAULT_MAX_CACHE_ENTRIES,
    DEFAULT_PALETTES,
    createThemeController,
    createContentLoader,
    createDockController,
    createPlaybackController,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = API;
  }
  if (typeof window !== "undefined") {
    window.AtlasShell = API;
  }
})(typeof window !== "undefined" ? window : globalThis);
