// Strict TypeScript compile-time contract suite for @vizz/web-kit.
// Exercises every exported constant, function, interface, and option across all seven
// standalone modules and the barrel index under `tsc --noEmit` (`strict: true`,
// `skipLibCheck: false`, `noUnusedLocals: true`, `noUnusedParameters: true`).

import WebKit, {
  VizDoc as BarrelVizDoc,
  VizCanvas as BarrelVizCanvas,
  AtlasShell as BarrelAtlasShell,
  PlateRegistry as BarrelPlateRegistry,
  CodeRiver as BarrelCodeRiver,
  TooltipDock as BarrelTooltipDock,
  CanvasMotion as BarrelCanvasMotion,
  type WebKitModule,
  type DisplayList as BarrelDisplayList,
  type TooltipSpec as BarrelTooltipSpec,
  type ShellPalette as BarrelShellPalette,
  type PlateSurfaceLike as BarrelPlateSurfaceLike,
  type RegisteredPlateDescriptor as BarrelRegisteredPlateDescriptor,
  type DefaultPlateCatalogEntry as BarrelDefaultPlateCatalogEntry,
  type RegisterPlateOptions as BarrelRegisterPlateOptions,
  type PlateListFilter as BarrelPlateListFilter,
  type PlateImplementationHooks as BarrelPlateImplementationHooks,
  type RegisterDefaultDescriptorsOptions as BarrelRegisterDefaultDescriptorsOptions,
  type PlateRegistryInstance as BarrelPlateRegistryInstance,
  type PlateRenderer as BarrelPlateRenderer,
  type RiverLayout as BarrelRiverLayout,
  type CorridorGuard as BarrelCorridorGuard,
  type StageCompositor as BarrelStageCompositor,
} from "@vizz/web-kit";

import VizDocDefault, {
  SCHEMA_VERSION,
  TEXT_NODE_MAX_LENGTH,
  SYNTAX_HIGHLIGHT_MAX_BYTES,
  MARKDOWN_SECTION_LINES,
  TILE_CSS_HEIGHT,
  MAX_CACHED_TILES,
  MAX_DISPLAY_LISTS,
  DEFAULT_BUDGET_LIMITS,
  MIP_STEPS,
  ZOOM_BUCKET_RATIO,
  ELEMENT_CLASSES,
  LOD_PRESETS,
  TINT,
  metrics,
  createLodPolicy,
  createTextMetricsCache,
  createDrawBatch,
  createSurfaceBudget,
  createCardAtlas,
  renderFitStrip,
  renderRetinaTile,
  createTileCache,
  mountTileRibbon,
  buildDisplayList,
  createRegistry,
  quantizeZoomBucket,
  zoomForBucket,
  selectMipStep,
  splitTextChunks,
  groupMarkdownSections,
  type DocKind,
  type ElementClass,
  type LodPresetKey,
  type RenderMode,
  type MetaTone,
  type BudgetPool,
  type Canvas2DContext,
  type DocSymbolEntry,
  type DocHeadingEntry,
  type DocLandmark,
  type DocDescriptor,
  type MetaField,
  type DocBlock,
  type DisplayList,
  type ElementRule,
  type LodResolution,
  type LodPolicyOptions,
  type LodPolicySnapshot,
  type LodPolicy,
  type TextMetricsCache,
  type DrawBatch,
  type SurfaceBudgetLimits,
  type SurfaceBudgetStats,
  type SurfaceBudget,
  type ThemePalette,
  type LineWindow,
  type FitStripGeom,
  type RenderedTileResult,
  type CachedTileResult,
  type TileRibbonOptions,
  type TileRibbonHandle,
  type DomSectionSpec,
  type CardAtlas,
  type VizDocRegistry,
  type VizDocModule,
} from "@vizz/web-kit/vizdoc";

import VizCanvasDefault, {
  parseHex,
  srgbToLinear,
  linearToSrgb,
  srgbToOklch,
  hexToOklch,
  oklchToHex,
  hexWithAlpha,
  hoverColor,
  relativeLuminance,
  contrastRatio,
  pickReadableInk,
  escHtml,
  safeCssColor as vizCanvasSafeCssColor,
  renderTooltipSpec,
  setupHiDpiCanvas,
  drawGracefulArc,
  drawPill,
  drawCrispRect,
  truncateLabel,
  type RgbColor,
  type OklchColor,
  type TooltipTone,
  type TooltipBadge,
  type TooltipKpi,
  type TooltipRow,
  type TooltipSpec,
  type RenderedTooltip,
  type HiDpiCanvasResult,
  type GracefulArcArrowOptions,
  type GracefulArcOptions,
  type GracefulArcResult,
  type PillOptions,
  type CrispRectOptions,
  type CrispRectResult,
  type VizCanvasModule,
} from "@vizz/web-kit/viz-canvas";

import AtlasShellDefault, {
  DEFAULT_THEME_STORAGE_KEY,
  DEFAULT_MAX_CACHE_ENTRIES,
  DEFAULT_PALETTES,
  createThemeController,
  createContentLoader,
  createDockController,
  createPlaybackController,
  type ThemeMode,
  type ShellPalette,
  type StorageLike,
  type ThemeControllerOptions,
  type SetThemeOptions,
  type ToggleButtonOptions,
  type ThemeController,
  type FetchResponseLike,
  type ContentLoaderOptions,
  type ContentLoaderStats,
  type ContentLoader,
  type Point2D,
  type RectLike,
  type DockSlot as ShellDockSlot,
  type TooltipDockModuleLike,
  type DockControllerOptions,
  type DockShowParams,
  type DockControllerState,
  type DockController,
  type PlaybackState,
  type PlaybackControllerOptions,
  type SeekOptions,
  type PlaybackController,
  type AtlasShellModule,
} from "@vizz/web-kit/atlas-shell";

import PlateRegistryDefault, {
  VALID_MATURITIES,
  INVALIDATE_SCOPES,
  DEFAULT_PLATE_DESCRIPTORS,
  defaultLayoutKey,
  defaultPalKey,
  createPlateRegistry,
  registerDefaultDescriptors,
  createPlateRenderer,
  type PlateMaturity,
  type InvalidateScope,
  type PlateDimensions,
  type PlateSurfaceLike,
  type PlateDefinition,
  type RegisteredPlateDescriptor,
  type DefaultPlateCatalogEntry,
  type RegisterPlateOptions,
  type PlateListFilter,
  type PlateImplementationHooks,
  type RegisterDefaultDescriptorsOptions,
  type PlateRegistryInstance,
  type PlateRendererOptions,
  type PlateRenderResult,
  type PlateRendererStats,
  type PlateRenderer,
  type PlateRegistryModule,
} from "@vizz/web-kit/plate-registry";

import CodeRiverDefault, {
  safeCssColor as codeRiverSafeCssColor,
  computeRiverLayout,
  renderRiver,
  drawMiniRiver,
  type RiverMode,
  type RiverLabelValueMode,
  type RiverMilestoneKind,
  type RiverRect,
  type RiverSeries,
  type RiverLayout,
  type RiverPalette,
  type RiverPrBarsOverlay,
  type RiverMilestone,
  type RiverShockwave,
  type RiverCurrent,
  type RiverOverlayOptions,
  type RiverConfig,
  type RiverTip,
  type StructuredRiverTipRow,
  type StructuredRiverShockwave,
  type StructuredRiverTip,
  type RiverHit,
  type RiverRenderResult,
  type CodeRiverModule,
} from "@vizz/web-kit/code-river";

import TooltipDockDefault, {
  rectOverlapsPoint,
  distPointToRect,
  pointInSafeCorridor,
  computeDockSlot,
  createCorridorGuard,
  type Point,
  type Rect,
  type ViewportSize,
  type DockSide,
  type DockVert,
  type SafeCorridorOptions,
  type DockSlot,
  type DockSlotParams,
  type CorridorGuardOptions,
  type CorridorGuard,
  type TooltipDockModule,
} from "@vizz/web-kit/tooltip-dock";

import CanvasMotionDefault, {
  DEFAULT_HOVER_MS,
  DEFAULT_LAYOUT_MS,
  parseCssMs,
  readMotionTokens,
  prefersReducedMotion,
  createCubicBezier,
  easeCss,
  easeReveal,
  createStageCompositor,
  type MotionTokens,
  type EasingFn,
  type StageTransition,
  type StageCanvasLike,
  type StageCanvas,
  type StageCompositorOptions,
  type StageRenderOptions,
  type StageCompositor,
  type CanvasMotionModule,
} from "@vizz/web-kit/canvas-motion";

// Relative .js declaration resolution checks alongside package self-references.
import type { VizDocModule as RelVizDoc } from "../src/vizdoc.js";
import type { VizCanvasModule as RelVizCanvas } from "../src/viz_canvas.js";
import type { AtlasShellModule as RelAtlasShell } from "../src/atlas_shell.js";
import type { PlateRegistryModule as RelPlateRegistry } from "../src/plate_registry.js";
import type { CodeRiverModule as RelCodeRiver } from "../src/code_river.js";
import type { TooltipDockModule as RelTooltipDock } from "../src/tooltip_dock.js";
import type { CanvasMotionModule as RelCanvasMotion } from "../src/canvas_motion.js";
import type { WebKitModule as RelWebKit } from "../src/index.js";

function assertType<T>(_value: T): void {}

// ── 0. Barrel & Module Shapes ────────────────────────────────────────────────

export function checkBarrel(): void {
  assertType<WebKitModule>(WebKit);
  assertType<RelWebKit>(WebKit);
  assertType<VizDocModule>(BarrelVizDoc);
  assertType<RelVizDoc>(VizDocDefault);
  assertType<VizCanvasModule>(BarrelVizCanvas);
  assertType<RelVizCanvas>(VizCanvasDefault);
  assertType<AtlasShellModule>(BarrelAtlasShell);
  assertType<RelAtlasShell>(AtlasShellDefault);
  assertType<PlateRegistryModule>(BarrelPlateRegistry);
  assertType<RelPlateRegistry>(PlateRegistryDefault);
  assertType<CodeRiverModule>(BarrelCodeRiver);
  assertType<RelCodeRiver>(CodeRiverDefault);
  assertType<TooltipDockModule>(BarrelTooltipDock);
  assertType<RelTooltipDock>(TooltipDockDefault);
  assertType<CanvasMotionModule>(BarrelCanvasMotion);
  assertType<RelCanvasMotion>(CanvasMotionDefault);
}

// ── 1. VizDoc ────────────────────────────────────────────────────────────────

export function checkVizDoc(
  ctx: Canvas2DContext,
  canvas: HTMLCanvasElement,
  container: HTMLElement
): void {
  const schema: "vizdoc-ir/1" = SCHEMA_VERSION;
  const numericConsts: number[] = [
    TEXT_NODE_MAX_LENGTH,
    SYNTAX_HIGHLIGHT_MAX_BYTES,
    MARKDOWN_SECTION_LINES,
    TILE_CSS_HEIGHT,
    MAX_CACHED_TILES,
    MAX_DISPLAY_LISTS,
    DEFAULT_BUDGET_LIMITS.atlasBytes,
    DEFAULT_BUDGET_LIMITS.tileBytes,
    DEFAULT_BUDGET_LIMITS.fitBytes,
    ZOOM_BUCKET_RATIO,
    TINT.PLAIN ?? 0,
  ];
  assertType<string>(schema);
  assertType<number[]>(numericConsts);
  assertType<readonly number[]>(MIP_STEPS);
  assertType<readonly ElementClass[]>(ELEMENT_CLASSES);
  assertType<Readonly<Record<LodPresetKey, unknown>>>(LOD_PRESETS);
  assertType<TextMetricsCache>(metrics);

  const kind: DocKind = "doc";
  const tone: MetaTone = "ok";
  const metaField: MetaField = { key: "status", value: "active", tone };
  const symEntry: DocSymbolEntry = { n: "ProcessRunner", k: "class", l: 10 };
  const headingEntry: DocHeadingEntry = { level: 1, text: "Hello", line: 1 };
  const docDesc: DocDescriptor = {
    id: "doc-1",
    name: "README.md",
    path: "docs/README.md",
    kind,
    ft: "md",
    loc: 42,
    bytes: 1024,
    symbols: [symEntry],
    headings: [headingEntry],
    contentStamp: "abc",
  };
  const dl: DisplayList = buildDisplayList(docDesc, "# Hello\n\nWorld");
  assertType<BarrelDisplayList>(dl);
  const firstBlock: DocBlock | undefined = dl.blocks[0];
  const firstLandmark: DocLandmark | undefined = dl.landmarks[0];
  assertType<MetaField>(metaField);
  assertType<DocBlock | undefined>(firstBlock);
  assertType<DocLandmark | undefined>(firstLandmark);
  assertType<number>(dl.lineToY(1, 1.5));
  assertType<number>(dl.yToLine(100, 1.5));
  assertType<[number, number]>(dl.findBlockRangeForY(0, 512, 1.0));

  const rule: ElementRule = { sketchPhysPx: 1.5, textPhysPx: 4.0 };
  const lodOpts: LodPolicyOptions = {
    preset: "retina",
    dpr: 2,
    rampPhysPx: 1.5,
    minLinePitchPx: 2.8,
    rules: { heading: rule },
  };
  const lod: LodPolicy = createLodPolicy(lodOpts, 2);
  const res: LodResolution = lod.resolve("heading", 12, 1.0);
  const mode: RenderMode = res.mode;
  const snap: LodPolicySnapshot = lod.toJSON();
  assertType<RenderMode>(mode);
  assertType<LodPolicySnapshot>(snap);
  assertType<LodPolicy>(lod.setRule("prose", { textPhysPx: 5.0 }));
  assertType<LodPolicy>(lod.cloneWith({ preset: "ultra" }));
  assertType<string>(lod.hash());

  const tm: TextMetricsCache = createTextMetricsCache();
  tm.calibrate({ mono: "monospace", sans: "sans-serif", serif: "serif" });
  assertType<string>(tm.clipMicro("hello world", 48, 10, "mono"));

  const batch: DrawBatch = createDrawBatch();
  batch.push("10px monospace", "#111111", 0.9, "top", "left", "hi", 10, 20);
  const flushed = batch.flush(ctx);
  assertType<number>(flushed.opCount + flushed.stateSwitches + batch.size());

  const limits: SurfaceBudgetLimits = { atlasBytes: 1024, tileBytes: 1024, fitBytes: 512 };
  const budget: SurfaceBudget = createSurfaceBudget(limits);
  const pool: BudgetPool = "atlas";
  budget.put(pool, "k1", canvas, 128, (evictedKey: string) => assertType<string>(evictedKey));
  assertType<boolean>(budget.has(pool, "k1"));
  assertType<HTMLCanvasElement | null>(budget.get<HTMLCanvasElement>(pool, "k1"));
  const bStats: SurfaceBudgetStats = budget.stats();
  assertType<number>(bStats.totalBytes);
  assertType<boolean>(budget.delete(pool, "k1"));
  budget.clearPool(pool);
  budget.clearAll();
  budget.dispose();

  const reg: VizDocRegistry = createRegistry({ budgetLimits: limits, maxDisplayLists: 16 });
  assertType<DisplayList>(reg.getDisplayList(docDesc, "# Title"));
  const atlas: CardAtlas = createCardAtlas(reg.budget, reg.telemetry);
  atlas.beginFrame(1.5, "owner-1");
  atlas.drawCard(ctx, 0, 0, 120, 80, "doc-1", 1.5, "ck1", 2, (c, w, h, m) => {
    assertType<number>(w + h + m);
    c.clearRect(0, 0, w, h);
  });
  assertType<number>(atlas.stats().pages);
  atlas.cancelPending();
  atlas.invalidate();
  atlas.dispose();

  const theme: ThemePalette = { isDark: false, surface: "#ffffff", text: "#121212" };
  const fitGeom: FitStripGeom | null = renderFitStrip(canvas, dl, theme, lod);
  const tileRes: RenderedTileResult | null = renderRetinaTile(dl, 0, 320, 1.0, theme, lod);
  const tileCache = createTileCache(reg);
  const cachedTile: CachedTileResult | null = tileCache.getTile(dl, 0, 320, 0, theme, lod);
  assertType<FitStripGeom | null>(fitGeom);
  assertType<RenderedTileResult | null>(tileRes);
  assertType<CachedTileResult | null>(cachedTile);
  assertType<number>(tileCache.activeCount());
  tileCache.clear();

  const lineWin: LineWindow = { topLine: 1, bottomLine: 21, totalLines: 42 };
  const ribbonOpts: TileRibbonOptions = {
    theme,
    initialFitMode: false,
    onFitModeChange: (isFit: boolean) => assertType<boolean>(isFit),
  };
  const ribbon: TileRibbonHandle | null = mountTileRibbon(container, ribbonOpts);
  if (ribbon) {
    ribbon.setDoc(dl, { theme, lodPolicy: lod });
    ribbon.setFitMode(true);
    assertType<boolean>(ribbon.isFitMode());
    ribbon.setZoom(0.35, 10);
    assertType<number>(ribbon.getZoom());
    ribbon.setLodPolicy(lod);
    ribbon.setTheme(theme, "#1474b8");
    ribbon.setLineWindow(lineWin);
    ribbon.resize();
    assertType<number>(ribbon.getTelemetry().visibleTiles);
    assertType<boolean>(ribbon.getTelemetry().fitMode);
    ribbon.cancelPending();
    ribbon.dispose();
    ribbon.destroy();
  }

  const bucket: number = quantizeZoomBucket(1.4);
  assertType<number>(zoomForBucket(bucket));
  assertType<number>(selectMipStep(1.8));
  assertType<string[]>(splitTextChunks("hello", 64));
  const sections: DomSectionSpec[] = groupMarkdownSections(dl, 64);
  assertType<DomSectionSpec[]>(sections);
  assertType<Record<string, unknown>>(reg.getTelemetry());
  reg.clear();
  reg.dispose();
}

// ── 2. VizCanvas ─────────────────────────────────────────────────────────────

export function checkVizCanvas(ctx: Canvas2DContext, canvas: HTMLCanvasElement): void {
  const rgb: RgbColor | null = parseHex("#1474b8");
  const lin: number = srgbToLinear(0.5);
  const gam: number = linearToSrgb(lin);
  const oklchA: OklchColor = srgbToOklch(20, 116, 184);
  const oklchB: OklchColor | null = hexToOklch("#1474b8");
  const hex: string = oklchToHex(oklchA.L, oklchA.C, oklchA.h, 0.9);
  const rgba: string = hexWithAlpha(hex, 0.5);
  const hov: string = hoverColor("#1474b8", false);
  const lum: number = relativeLuminance("#1474b8");
  const cr: number = contrastRatio("#ffffff", "#1474b8");
  const ink: string = pickReadableInk("#1474b8", "#0f172a", "#ffffff");
  const esc: string = escHtml("<b>test</b>");
  const safeCol: string = vizCanvasSafeCssColor("oklch(0.65 0.18 240)", "#64748b");
  assertType<RgbColor | null>(rgb);
  assertType<OklchColor | null>(oklchB);
  assertType<number>(gam + lum + cr);
  assertType<string>(rgba + hov + ink + esc + safeCol);

  const tone: TooltipTone = "accent";
  const badge: TooltipBadge = { label: "Lean 4", tone, color: "#1474b8" };
  const kpi: TooltipKpi = { label: "LOC", value: 1200, tone: "ok" };
  const row: TooltipRow = { label: "Algebra", value: 500, color: "#2563eb", active: true, detail: "41.7%" };
  const spec: TooltipSpec = {
    title: "Mathlib/Algebra/Basic.lean",
    path: "Mathlib/Algebra/Basic.lean",
    subtitle: "Core definitions",
    badges: [badge],
    kpis: [kpi],
    rows: [row],
    note: "Verified",
  };
  assertType<BarrelTooltipSpec>(spec);
  const rendered: RenderedTooltip = renderTooltipSpec(spec);
  assertType<string>(rendered.cardHtml);

  const hiDpi: HiDpiCanvasResult | null = setupHiDpiCanvas(canvas, 640, 360, 2);
  assertType<HiDpiCanvasResult | null>(hiDpi);

  const arrowOpts: GracefulArcArrowOptions = { size: 6, fill: true };
  const arcOpts: GracefulArcOptions = {
    curvature: 0.25,
    maxOffset: 48,
    alpha: 0.8,
    strokeStyle: "#1474b8",
    lineWidth: 1.5,
    lineCap: "round",
    dash: [3, 3],
    arrow: arrowOpts,
  };
  const arcRes: GracefulArcResult | false = drawGracefulArc(ctx, 10, 20, 110, 120, arcOpts);
  assertType<GracefulArcResult | false>(arcRes);

  const pillOpts: PillOptions = {
    radius: 6,
    alpha: 1,
    active: true,
    fillStyle: "#1474b8",
    label: "Filter",
    textColor: "#ffffff",
    padX: 8,
  };
  assertType<boolean>(drawPill(ctx, 10, 10, 80, 24, pillOpts));

  const rectOpts: CrispRectOptions = {
    alpha: 0.9,
    fillStyle: "#ffffff",
    strokeStyle: "#cbd5e1",
    lineWidth: 1,
    dash: [2, 2],
  };
  const crispRes: CrispRectResult | false = drawCrispRect(ctx, 10, 10, 100, 60, rectOpts);
  assertType<CrispRectResult | false>(crispRes);
  assertType<string>(truncateLabel(ctx, "Long Label", 60));
}

// ── 3. AtlasShell ────────────────────────────────────────────────────────────

export async function checkAtlasShell(
  doc: Document,
  button: HTMLElement,
  panel: HTMLElement,
  stage: Element,
  storage: StorageLike
): Promise<void> {
  assertType<string>(DEFAULT_THEME_STORAGE_KEY);
  assertType<number>(DEFAULT_MAX_CACHE_ENTRIES);
  assertType<Readonly<ShellPalette>>(DEFAULT_PALETTES.light);
  assertType<Readonly<ShellPalette>>(DEFAULT_PALETTES.dark);

  const mode: ThemeMode = "light";
  const themeOpts: ThemeControllerOptions = {
    doc,
    storageKey: DEFAULT_THEME_STORAGE_KEY,
    storage,
    defaultTheme: mode,
    onChange: (nextMode: ThemeMode, pal: ShellPalette) => {
      assertType<ThemeMode>(nextMode);
      assertType<BarrelShellPalette>(pal);
    },
  };
  const themeCtrl: ThemeController = createThemeController(themeOpts);
  const setOpts: SetThemeOptions = { persist: true, silent: false };
  const btnOpts: ToggleButtonOptions = { lightLabel: "Light", darkLabel: "Dark" };
  assertType<ThemeMode>(themeCtrl.getTheme());
  assertType<boolean>(themeCtrl.isDark());
  assertType<ThemeMode>(themeCtrl.setTheme("dark", setOpts));
  assertType<ThemeMode>(themeCtrl.toggle());
  const palette: ShellPalette = themeCtrl.readPalette();
  assertType<ShellPalette>(palette);
  const unsub = themeCtrl.subscribe((t, p) => {
    assertType<ThemeMode>(t);
    assertType<ShellPalette>(p);
  });
  const unbind = themeCtrl.bindToggleButton(button, btnOpts);
  unsub();
  unbind();
  themeCtrl.dispose();

  const loaderOpts: ContentLoaderOptions = {
    embeddedGzBase64: null,
    liveApiBase: "/api",
    maxCacheEntries: DEFAULT_MAX_CACHE_ENTRIES,
    fetchFn: async (_url: string): Promise<FetchResponseLike> => ({
      ok: true,
      status: 200,
      text: async () => "hello",
    }),
    customProvider: async (_relPath: string) => "fallback",
  };
  const loader: ContentLoader = createContentLoader(loaderOpts);
  assertType<string | null>(await loader.getText("README.md"));
  assertType<string | null>(loader.getCached("README.md"));
  assertType<boolean>(loader.has("README.md"));
  assertType<Record<string, string>>(await loader.warmEmbedded());
  assertType<string | null>(loader.getLastError());
  const loaderStats: ContentLoaderStats = loader.stats();
  assertType<number>(loaderStats.hits);
  loader.clear();

  const pt2d: Point2D = { x: 100, y: 120 };
  const rectLike: RectLike = { left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 };
  const dockAdapter: TooltipDockModuleLike = TooltipDockDefault;
  const dockOpts: DockControllerOptions = {
    tooltipDock: dockAdapter,
    panelEl: panel,
    stageEl: stage,
    plateId: "plate-1",
    dwellMs: 55,
    onPinChange: (pinned: boolean) => assertType<boolean>(pinned),
    onVisibilityChange: (visible: boolean) => assertType<boolean>(visible),
  };
  const dockCtrl: DockController = createDockController(dockOpts);
  const showParams: DockShowParams = {
    hitId: "node-1",
    pointer: pt2d,
    stageRect: rectLike,
    plateId: "plate-1",
    preferredSide: "right",
    panelW: 360,
    panelH: 220,
    viewport: { w: 1280, h: 800 },
  };
  const dockSlot: ShellDockSlot | null = dockCtrl.show(showParams);
  assertType<ShellDockSlot | null>(dockSlot);
  assertType<boolean>(dockCtrl.shouldFreeze(pt2d));
  assertType<boolean>(dockCtrl.pin());
  assertType<boolean>(dockCtrl.unpin());
  assertType<boolean>(dockCtrl.togglePin());
  assertType<boolean>(dockCtrl.setPinned(false));
  assertType<boolean>(dockCtrl.isVisible() || dockCtrl.isPinned() || dockCtrl.isPanelHovered());
  assertType<ShellDockSlot | null>(dockCtrl.getSlot());
  assertType<RectLike | null>(dockCtrl.getPanelRect());
  const dockState: DockControllerState = dockCtrl.getState();
  assertType<boolean>(dockState.disposed);
  dockCtrl.scheduleHide(150);
  dockCtrl.cancelHide();
  dockCtrl.hide();
  dockCtrl.dispose();

  const pbOpts: PlaybackControllerOptions = {
    durationMs: 7000,
    initialT: 0,
    minT: 0,
    maxT: 1,
    speed: 1,
    loop: false,
    onFrame: (t: number, dtMs: number) => assertType<number>(t + dtMs),
    onStateChange: (s: PlaybackState) => assertType<boolean>(s.playing),
  };
  const playback: PlaybackController = createPlaybackController(pbOpts);
  const seekOpts: SeekOptions = { pause: true };
  assertType<PlaybackState>(playback.play());
  assertType<PlaybackState>(playback.pause());
  assertType<PlaybackState>(playback.toggle());
  assertType<number>(playback.seek(0.5, seekOpts));
  assertType<number>(playback.setSpeed(2));
  assertType<PlaybackState>(playback.getState());
  playback.dispose();
}

// ── 4. CodeRiver ─────────────────────────────────────────────────────────────

export function checkCodeRiver(ctx: Canvas2DContext, pal: ShellPalette): void {
  assertType<string>(codeRiverSafeCssColor("oklch(0.65 0.18 240)", "#64748b"));

  const mode: RiverMode = "silhouette";
  const labelValMode: RiverLabelValueMode = "sum";
  const msKind: RiverMilestoneKind = "port";
  const series: RiverSeries[] = [
    { id: "thm", label: "Theorems", short: "Thm", color: "#2563eb", dark: "#60a5fa", values: [10, 40, 120] },
    { id: "def", label: "Defs", color: "#7c3aed", values: [5, 20, 60] },
  ];
  const layout: RiverLayout = computeRiverLayout(series, mode);
  assertType<BarrelRiverLayout>(layout);
  assertType<number>(layout.S + layout.N + layout.minY + layout.maxY);

  const riverPal: RiverPalette = pal;
  const prBars: RiverPrBarsOverlay = { values: [10, 25, 40], label: "PRs/mo", color: "#1474b8" };
  const milestone: RiverMilestone = { idx: 1, label: "Port", kind: msKind };
  const shockwave: RiverShockwave = { idx: 2, files: 400, title: "Module migration", month: "2025-11" };
  const current: RiverCurrent = { fromIdx: 0, toIdx: 1, weight: 30, label: "imports" };
  const overlays: RiverOverlayOptions = {
    prBars,
    milestones: [milestone],
    shockwaves: [shockwave],
    currents: [current],
  };
  const rect: RiverRect = { x: 10, y: 10, w: 800, h: 320 };
  const cfg: RiverConfig = {
    labels: ["2023", "2024", "2025"],
    series,
    mode,
    unit: "files",
    pal: riverPal,
    soloId: null,
    hoverBucket: 1,
    hoverSeries: 0,
    playheadT: 0.5,
    labelValueMode: labelValMode,
    overlays,
    enclosingId: "river-1",
    padL: 14,
    padR: 14,
    padT: 24,
    padB: 24,
  };
  const res: RiverRenderResult = renderRiver(ctx, rect, cfg);
  const hit: RiverHit | null = res.hitTest(200, 140);
  if (hit) {
    const tip: RiverTip = hit.tip;
    const sTip: StructuredRiverTip = hit.structuredTip;
    const firstRow: StructuredRiverTipRow | undefined = sTip.rows[0];
    const sw: StructuredRiverShockwave | null = sTip.shockwave;
    assertType<string>(tip.title + tip.path + tip.html);
    assertType<StructuredRiverTipRow | undefined>(firstRow);
    assertType<StructuredRiverShockwave | null>(sw);
  }
  drawMiniRiver(ctx, { x: 0, y: 0, w: 120, h: 40 }, [2, 10, 30], "#2563eb", false);
}

// ── 5. TooltipDock ───────────────────────────────────────────────────────────

export function checkTooltipDock(): void {
  const pt: Point = { x: 220, y: 300 };
  const rect: Rect = { left: 700, top: 180, right: 1180, bottom: 440, width: 480, height: 260 };
  const vp: ViewportSize = { w: 1440, h: 900 };
  const side: DockSide = "right";
  const vert: DockVert = "top";
  const corridorOpts: SafeCorridorOptions = { panelPad: 16, originBuffer: 14 };

  assertType<boolean>(rectOverlapsPoint(700, 180, 480, 260, pt.x, pt.y, 12));
  assertType<number>(distPointToRect(pt.x, pt.y, rect));
  assertType<boolean>(pointInSafeCorridor({ x: 360, y: 290 }, pt, rect, corridorOpts));

  const params: DockSlotParams = {
    stageRect: rect,
    panelW: 480,
    panelH: 250,
    pointer: pt,
    viewport: vp,
    vpMargin: 12,
    stageInset: 14,
    pointerClear: 14,
    collidePad: 6,
    plateId: "plate-a",
    preferredSide: side,
    currentSlot: { side, vert },
  };
  const slot: DockSlot = computeDockSlot(params);
  assertType<string>(slot.slotKey + slot.plateId);

  const guardOpts: CorridorGuardOptions = {
    panelPad: 16,
    originBuffer: 14,
    pullAwayPx: 18,
    dwellMs: 55,
    maxTravelMs: 900,
    minFlightSpeed: 0.2,
    nearHaloPx: 44,
    nowFn: () => 1000,
  };
  const guard: CorridorGuard = createCorridorGuard(guardOpts);
  assertType<BarrelCorridorGuard>(guard);
  guard.noteOnActiveItem(pt, rect, 1000);
  assertType<boolean>(guard.shouldFreeze({ x: 360, y: 290 }, rect, 1016));
  guard.scheduleDwellBreak(() => {}, 60);
  guard.cancelDwell();
  guard.reset();
  guard.dispose();
}

// ── 6. CanvasMotion ──────────────────────────────────────────────────────────

export function checkCanvasMotion(canvas: HTMLCanvasElement, rootEl: Element): void {
  const hoverDefault: number = DEFAULT_HOVER_MS;
  const layoutDefault: number = DEFAULT_LAYOUT_MS;
  assertType<number>(parseCssMs("120ms", hoverDefault) + parseCssMs("0.18s", layoutDefault));

  const tokens: MotionTokens = readMotionTokens(rootEl);
  assertType<number>(tokens.hoverMs + tokens.layoutMs);
  assertType<boolean>(prefersReducedMotion());

  const customCurve: EasingFn = createCubicBezier(0.25, 0.1, 0.25, 1.0);
  assertType<number>(customCurve(0.5) + easeCss(0.5) + easeReveal(0.5));

  const canvasLike: StageCanvasLike = {
    width: 400,
    height: 240,
    getContext: (_id: "2d") => canvas.getContext("2d"),
  };
  const stageCanvas: StageCanvas = canvasLike;
  const compOpts: StageCompositorOptions = {
    createCanvas: () => stageCanvas,
    raf: (cb) => {
      cb(16);
      return 1;
    },
    cancelRaf: (_id: number) => {},
    reducedMotionFn: () => false,
    tokensFn: () => tokens,
  };
  const comp: StageCompositor = createStageCompositor(canvas, compOpts);
  assertType<BarrelStageCompositor>(comp);

  const transition: StageTransition = "hover";
  const renderOpts: StageRenderOptions<{ tag: string }> = {
    tw: 400,
    th: 240,
    resized: false,
    transition,
    duration: 120,
    paint: (targetCtx: Canvas2DContext) => {
      targetCtx.clearRect(0, 0, 400, 240);
      return { tag: "painted" };
    },
  };
  const painted: { tag: string } | null = comp.render(renderOpts);
  assertType<{ tag: string } | null>(painted);
  assertType<boolean>(comp.isAnimating());
  comp.cancel();
  comp.destroy();
}

// ── 7. PlateRegistry ─────────────────────────────────────────────────────────

interface SamplePlateData {
  id: string;
  revision?: number;
  items: number[];
}

interface SamplePlateState {
  layoutKey?: string;
  filter: string;
}

interface SamplePlateLayout {
  w: number;
  h: number;
  count: number;
}

interface SamplePlateHover {
  hoverIdx: number | null;
}

interface SamplePlateHit {
  itemIdx: number;
}

export function checkPlateRegistry(
  ctx: Canvas2DContext,
  canvas: HTMLCanvasElement,
  pal: ShellPalette
): void {
  const maturities: readonly ["core", "experimental"] = VALID_MATURITIES;
  const scopes: readonly ["all", "base", "layout"] = INVALIDATE_SCOPES;
  const catalog: readonly DefaultPlateCatalogEntry[] = DEFAULT_PLATE_DESCRIPTORS;
  const firstCatalog: BarrelDefaultPlateCatalogEntry | undefined = catalog[0];
  assertType<readonly PlateMaturity[]>(maturities);
  assertType<readonly InvalidateScope[]>(scopes);
  assertType<BarrelDefaultPlateCatalogEntry | undefined>(firstCatalog);

  const dims: PlateDimensions = { w: 800, h: 480, dpr: 2 };
  const sampleData: SamplePlateData = { id: "repo-1", revision: 3, items: [1, 2, 3] };
  const sampleState: SamplePlateState = { layoutKey: "v1", filter: "all" };
  assertType<string>(defaultLayoutKey(sampleData, sampleState, dims));
  assertType<string>(defaultPalKey(pal));

  const registry: PlateRegistryInstance = createPlateRegistry();
  assertType<BarrelPlateRegistryInstance>(registry);

  const plateDef: PlateDefinition<
    SamplePlateData,
    SamplePlateState,
    SamplePlateLayout,
    ShellPalette,
    SamplePlateHover,
    SamplePlateHit
  > = {
    id: "custom_plate",
    title: "Custom Plate",
    category: "architecture",
    maturity: "core",
    supportedProfiles: ["generic", "python"],
    description: "Strict contract test plate",
    badge: "Core",
    kicker: "01",
    num: "01",
    surface: "atlas",
    order: 1,
    computeLayout(data, _state, reqDims) {
      return { w: reqDims.w, h: reqDims.h, count: data.items.length };
    },
    paintBase(baseCtx, layout, palette) {
      baseCtx.fillStyle = palette.surface;
      baseCtx.fillRect(0, 0, layout.w, layout.h);
    },
    paintOverlay: (overlayCtx, layout, hover, palette) => {
      if (hover && hover.hoverIdx !== null) {
        overlayCtx.strokeStyle = palette.accent;
        overlayCtx.strokeRect(0, 0, layout.w, layout.h);
      }
    },
    hitTest: (layout, x, y, _state) => (x >= 0 && y >= 0 && x <= layout.w ? { itemIdx: 0 } : null),
    onClick: (_layout, hit, _state) => hit.itemIdx,
    layoutKey: (data, state, reqDims) => `${data.id}:${state.filter}:${reqDims.w}x${reqDims.h}`,
  };

  const regOpts: RegisterPlateOptions = { replace: true };
  assertType<BarrelRegisterPlateOptions>(regOpts);
  const registered: RegisteredPlateDescriptor<
    SamplePlateData,
    SamplePlateState,
    SamplePlateLayout,
    ShellPalette,
    SamplePlateHover,
    SamplePlateHit
  > = registry.register(plateDef, regOpts);
  assertType<string>(registered.id + registered.title + registered.badge);

  const lookedUp: BarrelRegisteredPlateDescriptor | null = registry.get("custom_plate");
  assertType<BarrelRegisteredPlateDescriptor | null>(lookedUp);
  assertType<boolean>(registry.has("custom_plate"));
  assertType<number>(registry.count());

  const filter: PlateListFilter = {
    maturity: ["core", "experimental"],
    category: "architecture",
    profile: ["generic", "python"],
    surface: "atlas",
  };
  assertType<BarrelPlateListFilter>(filter);
  assertType<RegisteredPlateDescriptor[]>(registry.list(filter));
  assertType<boolean>(registry.unregister("custom_plate"));
  registry.clear();

  const implHooks: PlateImplementationHooks = {
    computeLayout: (_data: unknown, _state: unknown, reqDims: Required<PlateDimensions>) => ({
      w: reqDims.w,
      h: reqDims.h,
    }),
    paintBase: (baseCtx: Canvas2DContext, _layout: unknown, _palette: unknown) => {
      baseCtx.clearRect(0, 0, 10, 10);
    },
    paintOverlay: (
      overlayCtx: Canvas2DContext,
      _layout: unknown,
      _hover: unknown,
      _palette: unknown
    ) => {
      overlayCtx.clearRect(0, 0, 10, 10);
    },
    hitTest: (_layout: unknown, _x: number, _y: number, _state?: unknown) => null,
    onClick: (_layout: unknown, _hit: unknown, _state?: unknown) => undefined,
    layoutKey: (_data: unknown, _state: unknown, reqDims: Required<PlateDimensions>) =>
      `${reqDims.w}x${reqDims.h}`,
  };
  assertType<BarrelPlateImplementationHooks>(implHooks);

  const defaultOpts: RegisterDefaultDescriptorsOptions = {
    replace: true,
    implementations: {
      treemap: implHooks,
    },
  };
  assertType<BarrelRegisterDefaultDescriptorsOptions>(defaultOpts);
  assertType<RegisteredPlateDescriptor[]>(registry.registerDefaultDescriptors(defaultOpts));
  assertType<PlateRegistryInstance>(registerDefaultDescriptors(registry, defaultOpts));
  assertType<PlateRegistryInstance>(registerDefaultDescriptors(undefined, defaultOpts));
  assertType<PlateRegistryInstance>(BarrelPlateRegistry.registerDefaultDescriptors());

  const surfaceLike: PlateSurfaceLike = {
    width: 1600,
    height: 960,
    getContext: (_id: "2d") => canvas.getContext("2d"),
  };
  assertType<BarrelPlateSurfaceLike>(surfaceLike);

  const rendererOpts: PlateRendererOptions<SamplePlateData, SamplePlateState, ShellPalette> = {
    surfaceFactory: (physW, physH, _cssW, _cssH, _dpr) => ({
      width: physW,
      height: physH,
      getContext: (_id: "2d") => surfaceLike.getContext("2d"),
    }),
    layoutKey: (data, state, reqDims) => `${data.id}:${state.filter}:${reqDims.w}x${reqDims.h}`,
    palKey: (palette) => `${palette.isDark ? "dark" : "light"}:${palette.surface}`,
    clearOnRender: true,
  };

  const renderer: PlateRenderer<
    SamplePlateData,
    SamplePlateState,
    SamplePlateLayout,
    ShellPalette,
    SamplePlateHover,
    SamplePlateHit
  > = createPlateRenderer(plateDef, rendererOpts);
  assertType<
    BarrelPlateRenderer<
      SamplePlateData,
      SamplePlateState,
      SamplePlateLayout,
      ShellPalette,
      SamplePlateHover,
      SamplePlateHit
    >
  >(renderer);

  const renderRes: PlateRenderResult<SamplePlateLayout> | null = renderer.render(
    ctx,
    sampleData,
    sampleState,
    dims,
    pal,
    { hoverIdx: 0 }
  );
  if (renderRes) {
    assertType<number>(renderRes.layout.count);
    assertType<boolean>(renderRes.layoutHit || renderRes.baseHit || renderRes.usedFallback);
  }
  const invalidateScope: InvalidateScope = "base";
  renderer.invalidate(invalidateScope);
  assertType<SamplePlateLayout | null>(renderer.getLayout());
  const hit: SamplePlateHit | null = renderer.hitTest(20, 20, sampleState);
  if (hit) {
    assertType<unknown>(renderer.onClick(hit, sampleState));
  }
  const stats: PlateRendererStats = renderer.getStats();
  assertType<number>(
    stats.layoutHits +
      stats.layoutMisses +
      stats.baseHits +
      stats.baseMisses +
      stats.overlayPaints +
      stats.directFallbacks
  );
  assertType<boolean>(stats.disposed || renderer.isDisposed());
  renderer.resetStats();
  renderer.dispose();
}
