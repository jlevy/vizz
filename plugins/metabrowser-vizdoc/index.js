// Reference JavaScript-only metabrowser plugin adapter for VizDoc.
// Copy vizdoc.js beside plugin.toml when installing into a metabrowser plugins directory.
// Follows the metabrowser Plugin SDK staged-handoff contract: cancelPending() halts background
// work without tearing down DOM, and dispose() releases listeners and GPU backing stores idempotently.

function readHostTheme() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  const wt = (name, fallback) => {
    const n = Math.round(parseFloat(v(name, "")));
    return Number.isFinite(n) && n >= 100 && n <= 900 ? n : fallback;
  };
  const isDark = document.documentElement.dataset.theme === "dark";
  return {
    isDark,
    fontSans: v(
      "--font-sans",
      '"Public Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    ),
    fontSerif: v(
      "--font-serif",
      v("--kpress-host-font-serif", '"Gelasio", "PT Serif", Georgia, serif')
    ),
    fontMono: v("--font-mono", '"Google Sans Code", ui-monospace, "SF Mono", Menlo, monospace'),
    weightNormal: wt("--weight-normal", 400),
    weightMedium: wt("--weight-medium", 550),
    weightBold: wt("--weight-bold", 700),
    weightProseNormal: wt("--mb-prose-body-weight", 400),
    weightProseHeading: wt("--mb-prose-heading-weight", 400),
    weightProseBold: wt("--mb-prose-bold-weight", 610),
    weightMonoNormal: wt("--mb-mono-body-weight", 400),
    weightMonoBold: wt("--mb-mono-bold-weight", 580),
    fontEpoch: Number(globalThis.__metabrowserFontEpoch) || 0,
    surface: v("--surface", isDark ? "#1f232d" : "#ffffff"),
    bg: v("--bg", isDark ? "#15171e" : "#f8fafc"),
    border: v("--border", isDark ? "#373d48" : "#cbd5e1"),
    borderStrong: v("--border-strong", isDark ? "#49515f" : "#94a3b8"),
    text: v("--text", isDark ? "#e7ebef" : "#16161a"),
    textMeta: v("--text-sec", isDark ? "#b9c0cb" : "#3b3b42"),
    textMuted: v("--text-muted", isDark ? "#a4acb7" : "#64748b"),
    accent: v("--accent", isDark ? "#68b5f8" : "#1474b8"),
    codeBg: v("--code-bg", isDark ? "#262b36" : "#f1f4f8"),
  };
}

function inferFileType(pathStr, kind) {
  const lower = String(pathStr || "").toLowerCase();
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "markdown";
  if (lower.endsWith(".lean")) return "lean4";
  if (lower.endsWith(".rs")) return "rust";
  if (lower.endsWith(".py")) return "python";
  if (lower.endsWith(".ts") || lower.endsWith(".tsx")) return "typescript";
  if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "javascript";
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".jsonl")) return "jsonl";
  if (lower.endsWith(".toml")) return "toml";
  if (lower.endsWith(".yaml") || lower.endsWith(".yml")) return "yaml";
  if (kind === "markdown") return "markdown";
  if (kind === "structured") return "json";
  return "text";
}

function mapKind(mbKind) {
  if (mbKind === "markdown") return "doc";
  if (mbKind === "structured") return "data";
  return "code";
}

export function createVizDocRegistry(opts) {
  const VZ = globalThis.VizDoc;
  if (!VZ) throw new Error("VizDoc runtime (vizdoc.js) was not loaded via extra_scripts");
  return VZ.createRegistry(opts);
}

export default function registerVizDocPlugin(mb) {
  const VZ = globalThis.VizDoc;
  if (!VZ || !mb || typeof mb.registerView !== "function") return null;

  const sharedRegistry = VZ.createRegistry();
  const hostSettings = globalThis.METABROWSER_SETTINGS || {};
  const maxHighlightBytes =
    typeof hostSettings.SYNTAX_HIGHLIGHT_MAX_BYTES === "number"
      ? hostSettings.SYNTAX_HIGHLIGHT_MAX_BYTES
      : VZ.SYNTAX_HIGHLIGHT_MAX_BYTES;

  function renderRibbonView(kind, container, ctx) {
    let cancelled = false;
    let disposed = false;
    let ribbonHandle = null;

    const root = document.createElement("div");
    root.className = "mb-vizdoc-shell";

    const bar = document.createElement("div");
    bar.className = "mb-vizdoc-toolbar";
    const zoomLabel = document.createElement("span");
    zoomLabel.className = "mb-vizdoc-zoom-label";
    zoomLabel.textContent = "Zoom 38%";
    const zoomInput = document.createElement("input");
    zoomInput.type = "range";
    zoomInput.min = "18";
    zoomInput.max = "80";
    zoomInput.value = "38";
    zoomInput.setAttribute("aria-label", "Document preview zoom");
    bar.appendChild(zoomLabel);
    bar.appendChild(zoomInput);

    const host = document.createElement("div");
    host.className = "mb-vizdoc-ribbon-host";

    root.appendChild(bar);
    root.appendChild(host);
    container.replaceChildren(root);

    const onZoomInput = () => {
      const z = Number(zoomInput.value) / 100;
      zoomLabel.textContent = `Zoom ${zoomInput.value}%`;
      if (ribbonHandle) ribbonHandle.setZoom(z);
    };
    zoomInput.addEventListener("input", onZoomInput);

    const ready = (async () => {
      // Preserve ctx.path verbatim for escaped path identities (%25, %5C)
      const loaded =
        typeof ctx.text === "string"
          ? ctx.text
          : typeof ctx.loadText === "function"
            ? await ctx.loadText(ctx.path)
            : "";
      const rawText = typeof loaded === "string" ? loaded : "";
      if (cancelled || disposed) return;

      const theme = readHostTheme();
      const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
      const lodPolicy = VZ.createLodPolicy("retina", dpr);
      const dl = sharedRegistry.getDisplayList(
        {
          id: ctx.path,
          path: ctx.path,
          name: String(ctx.path || "").split("/").pop() || "document",
          kind: mapKind(kind),
          ft: inferFileType(ctx.path, kind),
          bytes: rawText.length,
        },
        rawText
      );

      const currentZoom = Number(zoomInput.value) / 100 || 0.38;
      ribbonHandle = VZ.mountTileRibbon(host, {
        registry: sharedRegistry,
        theme,
        lodPolicy,
        initialZoom: currentZoom,
        onJumpLine: (ln) => {
          if (typeof ctx.jumpToLine === "function") ctx.jumpToLine(ln);
        },
        onZoomChange: (z) => {
          const pct = Math.round(z * 100);
          zoomInput.value = String(pct);
          zoomLabel.textContent = `Zoom ${pct}%`;
        },
      });
      if (ribbonHandle) ribbonHandle.setDoc(dl, { theme, lodPolicy });
    })();

    const onFontsetChange = () => {
      if (cancelled || disposed || !ribbonHandle || typeof ribbonHandle.setTheme !== "function") {
        return;
      }
      ribbonHandle.setTheme(readHostTheme());
    };
    if (typeof globalThis.addEventListener === "function") {
      globalThis.addEventListener("metabrowser:fontset-change", onFontsetChange);
    }
    let fontObserver = null;
    if (typeof MutationObserver === "function" && document && document.documentElement) {
      fontObserver = new MutationObserver(onFontsetChange);
      fontObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-app-font", "data-theme"],
      });
    }

    return {
      ready,
      maxHighlightBytes,
      cancelPending() {
        cancelled = true;
        if (ribbonHandle) ribbonHandle.cancelPending();
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        cancelled = true;
        zoomInput.removeEventListener("input", onZoomInput);
        if (typeof globalThis.removeEventListener === "function") {
          globalThis.removeEventListener("metabrowser:fontset-change", onFontsetChange);
        }
        if (fontObserver) {
          fontObserver.disconnect();
          fontObserver = null;
        }
        if (ribbonHandle) {
          ribbonHandle.dispose();
          ribbonHandle = null;
        }
        if (root.parentNode) root.parentNode.removeChild(root);
      },
    };
  }

  for (const kind of ["markdown", "source", "structured"]) {
    mb.registerView(kind, "vizdoc-ribbon", {
      render(container, ctx) {
        return renderRibbonView(kind, container, ctx);
      },
    });
  }

  return {
    VizDoc: VZ,
    registry: sharedRegistry,
    createRegistry: createVizDocRegistry,
  };
}
