// Barrel TypeScript definitions for @vizz/web-kit.
// Re-exports all seven standalone zero-dependency visualization modules and key types.

import type { VizDocModule } from "./vizdoc.js";
import type { VizCanvasModule } from "./viz_canvas.js";
import type { AtlasShellModule } from "./atlas_shell.js";
import type { PlateRegistryModule } from "./plate_registry.js";
import type { CodeRiverModule } from "./code_river.js";
import type { TooltipDockModule } from "./tooltip_dock.js";
import type { CanvasMotionModule } from "./canvas_motion.js";

export declare const VizDoc: VizDocModule;
export declare const VizCanvas: VizCanvasModule;
export declare const AtlasShell: AtlasShellModule;
export declare const PlateRegistry: PlateRegistryModule;
export declare const CodeRiver: CodeRiverModule;
export declare const TooltipDock: TooltipDockModule;
export declare const CanvasMotion: CanvasMotionModule;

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
  PlateSurfaceLike,
  PlateDefinition,
  RegisteredPlateDescriptor,
  DefaultPlateCatalogEntry,
  RegisterPlateOptions,
  PlateListFilter,
  PlateImplementationHooks,
  RegisterDefaultDescriptorsOptions,
  PlateRegistryInstance,
  PlateRendererOptions,
  PlateRendererStats,
  PlateRenderResult,
  PlateRenderer,
} from "./plate_registry.js";

export interface WebKitModule {
  VizDoc: VizDocModule;
  VizCanvas: VizCanvasModule;
  AtlasShell: AtlasShellModule;
  PlateRegistry: PlateRegistryModule;
  CodeRiver: CodeRiverModule;
  TooltipDock: TooltipDockModule;
  CanvasMotion: CanvasMotionModule;
}

declare const WebKit: WebKitModule;
export default WebKit;
