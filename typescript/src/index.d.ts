// Barrel TypeScript definitions for @vizz/web-kit.
// Re-exports all seven standalone zero-dependency visualization modules and key types.

import VizDoc from "./vizdoc.js";
import VizCanvas from "./viz_canvas.js";
import AtlasShell from "./atlas_shell.js";
import PlateRegistry from "./plate_registry.js";
import CodeRiver from "./code_river.js";
import TooltipDock from "./tooltip_dock.js";
import CanvasMotion from "./canvas_motion.js";

export {
  VizDoc,
  VizCanvas,
  AtlasShell,
  PlateRegistry,
  CodeRiver,
  TooltipDock,
  CanvasMotion,
};

export type {
  VizDocModule,
  DocKind,
  ElementClass,
  LodPresetKey,
  RenderMode,
  MetaTone,
  BudgetPool,
  Canvas2DContext,
  DocDescriptor,
  MetaField,
  DocBlock,
  DisplayList,
  ElementRule,
  LodResolution,
  LodPolicyOptions,
  LodPolicySnapshot,
  LodPolicy,
  TextMetricsCache,
  DrawBatch,
  SurfaceBudgetLimits,
  SurfaceBudgetStats,
  SurfaceBudget,
  ThemePalette,
  LineWindow,
  FitStripGeom,
  RenderedTileResult,
  CachedTileResult,
  TileRibbonHandle,
  DomSectionSpec,
  CardAtlas,
  VizDocRegistry,
} from "./vizdoc.js";

export type {
  VizCanvasModule,
  RgbColor,
  OklchColor,
  TooltipTone,
  TooltipBadge,
  TooltipKpi,
  TooltipRow,
  TooltipSpec,
  RenderedTooltip,
  HiDpiCanvasResult,
  GracefulArcArrowOptions,
  GracefulArcOptions,
  GracefulArcResult,
  PillOptions,
  CrispRectOptions,
  CrispRectResult,
} from "./viz_canvas.js";

export type {
  AtlasShellModule,
  ThemeMode,
  ShellPalette,
  StorageLike,
  ThemeControllerOptions,
  SetThemeOptions,
  ToggleButtonOptions,
  ThemeController,
  FetchResponseLike,
  ContentLoaderOptions,
  ContentLoaderStats,
  ContentLoader,
  Point2D,
  RectLike,
  TooltipDockModuleLike,
  DockControllerOptions,
  DockShowParams,
  DockControllerState,
  DockController,
  PlaybackState,
  PlaybackControllerOptions,
  SeekOptions,
  PlaybackController,
} from "./atlas_shell.js";

export type {
  CodeRiverModule,
  RiverMode,
  RiverLabelValueMode,
  RiverMilestoneKind,
  RiverRect,
  RiverSeries,
  RiverLayout,
  RiverPalette,
  RiverPrBarsOverlay,
  RiverMilestone,
  RiverShockwave,
  RiverCurrent,
  RiverOverlayOptions,
  RiverConfig,
  RiverTip,
  StructuredRiverTipRow,
  StructuredRiverShockwave,
  StructuredRiverTip,
  RiverHit,
  RiverRenderResult,
} from "./code_river.js";

export type {
  TooltipDockModule,
  Point,
  Rect,
  ViewportSize,
  DockSide,
  DockVert,
  SafeCorridorOptions,
  DockSlot,
  DockSlotParams,
  CorridorGuardOptions,
  CorridorGuard,
} from "./tooltip_dock.js";

export type {
  CanvasMotionModule,
  MotionTokens,
  EasingFn,
  StageTransition,
  StageCanvasLike,
  StageCanvas,
  StageCompositorOptions,
  StageRenderOptions,
  StageCompositor,
} from "./canvas_motion.js";

export type {
  PlateRegistryModule,
  PlateMaturity,
  InvalidateScope,
  PlateDimensions,
  PlateDefinition,
  PlateRegistryInstance,
  PlateRendererOptions,
  PlateRendererStats,
  PlateRenderResult,
  PlateRenderer,
} from "./plate_registry.js";

export interface WebKitModule {
  VizDoc: typeof VizDoc;
  VizCanvas: typeof VizCanvas;
  AtlasShell: typeof AtlasShell;
  PlateRegistry: typeof PlateRegistry;
  CodeRiver: typeof CodeRiver;
  TooltipDock: typeof TooltipDock;
  CanvasMotion: typeof CanvasMotion;
}

declare const WebKit: WebKitModule;
export default WebKit;
