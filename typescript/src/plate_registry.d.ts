// TypeScript definitions for PlateRegistry — Pluggable Plate Registry &
// Memoized 2-Stage Canvas2D Plate Renderer.

export type Canvas2DContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type PlateMaturity = "core" | "experimental";

export type InvalidateScope = "all" | "base" | "layout";

export interface PlateDimensions {
  w: number;
  h: number;
  dpr?: number;
}

export interface PlateSurfaceLike {
  width: number;
  height: number;
  getContext(contextId: "2d"): Canvas2DContext | null;
}

export interface PlateDefinition<
  TData = unknown,
  TState = unknown,
  TLayout = unknown,
  TPalette = unknown,
  THover = unknown,
  THit = unknown,
> {
  id: string;
  title: string;
  category: string;
  maturity: PlateMaturity;
  computeLayout(data: TData, state: TState, dims: Required<PlateDimensions>): TLayout;
  paintBase(baseCtx: Canvas2DContext, layout: TLayout, pal: TPalette): void;
  paintOverlay?:
    | ((ctx: Canvas2DContext, layout: TLayout, hoverState: THover | null, pal: TPalette) => void)
    | null;
  hitTest?: ((layout: TLayout, x: number, y: number, state?: TState) => THit | null) | null;
  onClick?: ((layout: TLayout, hit: THit, state?: TState) => unknown) | null;
  layoutKey?: ((data: TData, state: TState, dims: Required<PlateDimensions>) => string) | null;
  supportedProfiles?: readonly string[] | null;
  description?: string;
  badge?: string;
  kicker?: string;
  num?: string;
  surface?: string;
  order?: number | null;
}

export interface RegisteredPlateDescriptor<
  TData = unknown,
  TState = unknown,
  TLayout = unknown,
  TPalette = unknown,
  THover = unknown,
  THit = unknown,
> {
  readonly id: string;
  readonly title: string;
  readonly category: string;
  readonly maturity: PlateMaturity;
  readonly computeLayout: (data: TData, state: TState, dims: Required<PlateDimensions>) => TLayout;
  readonly paintBase: (baseCtx: Canvas2DContext, layout: TLayout, pal: TPalette) => void;
  readonly paintOverlay:
    | ((ctx: Canvas2DContext, layout: TLayout, hoverState: THover | null, pal: TPalette) => void)
    | null;
  readonly hitTest: ((layout: TLayout, x: number, y: number, state?: TState) => THit | null) | null;
  readonly onClick: ((layout: TLayout, hit: THit, state?: TState) => unknown) | null;
  readonly layoutKey: ((data: TData, state: TState, dims: Required<PlateDimensions>) => string) | null;
  readonly supportedProfiles: readonly string[];
  readonly description: string;
  readonly badge: string;
  readonly kicker: string;
  readonly num: string;
  readonly surface: string;
  readonly order: number | null;
}

export interface DefaultPlateCatalogEntry {
  readonly id: string;
  readonly num: string;
  readonly order: number;
  readonly surface: "atlas" | "mathlib4";
  readonly title: string;
  readonly category: string;
  readonly maturity: PlateMaturity;
  readonly badge: string;
  readonly description: string;
  readonly supportedProfiles: readonly string[];
}

export interface RegisterPlateOptions {
  replace?: boolean;
}

export interface PlateListFilter {
  maturity?: PlateMaturity | readonly PlateMaturity[];
  category?: string | readonly string[];
  /**
   * Profile ID or array of profile IDs to match against `supportedProfiles`.
   * Top-level `""` / `undefined` is unfiltered; inside an array, empty strings are ignored
   * so `{ profile: [""] }` matches no plates.
   */
  profile?: string | readonly string[];
  surface?: string | readonly string[];
}

/**
 * Optional implementation hooks merged onto built-in catalog descriptors by
 * `registerDefaultDescriptors()`. Uses method syntax so typed consumer callbacks
 * remain assignable under `--strictFunctionTypes` (method parameter bivariance).
 */
export interface PlateImplementationHooks<
  TData = unknown,
  TState = unknown,
  TLayout = unknown,
  TPalette = unknown,
  THover = unknown,
  THit = unknown,
> {
  computeLayout?(data: TData, state: TState, dims: Required<PlateDimensions>): TLayout;
  paintBase?(baseCtx: Canvas2DContext, layout: TLayout, pal: TPalette): void;
  paintOverlay?(
    ctx: Canvas2DContext,
    layout: TLayout,
    hoverState: THover | null,
    pal: TPalette
  ): void;
  hitTest?(layout: TLayout, x: number, y: number, state?: TState): THit | null;
  onClick?(layout: TLayout, hit: THit, state?: TState): unknown;
  layoutKey?(data: TData, state: TState, dims: Required<PlateDimensions>): string;
}

export interface RegisterDefaultDescriptorsOptions {
  replace?: boolean;
  implementations?: Record<string, PlateImplementationHooks>;
}

export interface PlateRegistryInstance {
  register<
    TData = unknown,
    TState = unknown,
    TLayout = unknown,
    TPalette = unknown,
    THover = unknown,
    THit = unknown,
  >(
    def: PlateDefinition<TData, TState, TLayout, TPalette, THover, THit>,
    opts?: RegisterPlateOptions
  ): RegisteredPlateDescriptor<TData, TState, TLayout, TPalette, THover, THit>;
  get(id: string): RegisteredPlateDescriptor | null;
  has(id: string): boolean;
  unregister(id: string): boolean;
  clear(): void;
  count(): number;
  list(filter?: PlateListFilter): RegisteredPlateDescriptor[];
  registerDefaultDescriptors(opts?: RegisterDefaultDescriptorsOptions): RegisteredPlateDescriptor[];
}

export interface PlateRendererOptions<TData = unknown, TState = unknown, TPalette = unknown> {
  surfaceFactory?: (
    physW: number,
    physH: number,
    cssW: number,
    cssH: number,
    dpr: number
  ) => PlateSurfaceLike | null;
  layoutKey?: (data: TData, state: TState, dims: Required<PlateDimensions>) => string;
  palKey?: (pal: TPalette) => string;
  clearOnRender?: boolean;
}

export interface PlateRenderResult<TLayout = unknown> {
  layout: TLayout;
  layoutHit: boolean;
  baseHit: boolean;
  usedFallback: boolean;
}

export interface PlateRendererStats {
  layoutHits: number;
  layoutMisses: number;
  baseHits: number;
  baseMisses: number;
  overlayPaints: number;
  directFallbacks: number;
  disposed: boolean;
}

export interface PlateRenderer<
  TData = unknown,
  TState = unknown,
  TLayout = unknown,
  TPalette = unknown,
  THover = unknown,
  THit = unknown,
> {
  render(
    ctx: Canvas2DContext | null | undefined,
    data: TData,
    state: TState,
    dims: PlateDimensions,
    pal: TPalette,
    hoverState?: THover | null
  ): PlateRenderResult<TLayout> | null;
  invalidate(scope?: InvalidateScope): void;
  getLayout(): TLayout | null;
  hitTest(x: number, y: number, state?: TState): THit | null;
  onClick(hit: THit, state?: TState): unknown;
  getStats(): PlateRendererStats;
  resetStats(): void;
  isDisposed(): boolean;
  dispose(): void;
}

export const VALID_MATURITIES: readonly ["core", "experimental"];
export const INVALIDATE_SCOPES: readonly ["all", "base", "layout"];
export const DEFAULT_PLATE_DESCRIPTORS: readonly DefaultPlateCatalogEntry[];

/**
 * Default deterministic layout cache key derived from `data.id`, `data.revision`
 * (or WeakMap object identity for id-less objects), `dims.w`, `dims.h`, and `state.layoutKey`.
 */
export function defaultLayoutKey(data: unknown, state: unknown, dims: PlateDimensions): string;
/**
 * Default deterministic palette cache key honoring explicit `pal.palKey`/`pal.key` overrides
 * and otherwise serializing all own enumerable primitive and flat primitive-array theme tokens
 * in sorted key order.
 */
export function defaultPalKey(pal: unknown): string;
export function createPlateRegistry(): PlateRegistryInstance;
export function registerDefaultDescriptors(
  opts?: RegisterDefaultDescriptorsOptions
): PlateRegistryInstance;
export function registerDefaultDescriptors(
  registry?: PlateRegistryInstance | null,
  opts?: RegisterDefaultDescriptorsOptions
): PlateRegistryInstance;
export function createPlateRenderer<
  TData = unknown,
  TState = unknown,
  TLayout = unknown,
  TPalette = unknown,
  THover = unknown,
  THit = unknown,
>(
  plateDef: Pick<
    PlateDefinition<TData, TState, TLayout, TPalette, THover, THit>,
    "computeLayout" | "paintBase" | "paintOverlay" | "hitTest" | "onClick" | "layoutKey"
  >,
  opts?: PlateRendererOptions<TData, TState, TPalette>
): PlateRenderer<TData, TState, TLayout, TPalette, THover, THit>;

export interface PlateRegistryModule {
  VALID_MATURITIES: typeof VALID_MATURITIES;
  INVALIDATE_SCOPES: typeof INVALIDATE_SCOPES;
  DEFAULT_PLATE_DESCRIPTORS: typeof DEFAULT_PLATE_DESCRIPTORS;
  defaultLayoutKey: typeof defaultLayoutKey;
  defaultPalKey: typeof defaultPalKey;
  createPlateRegistry: typeof createPlateRegistry;
  registerDefaultDescriptors: typeof registerDefaultDescriptors;
  createPlateRenderer: typeof createPlateRenderer;
}

declare global {
  interface Window {
    PlateRegistry?: PlateRegistryModule;
  }
}

declare const PlateRegistry: PlateRegistryModule;
export default PlateRegistry;
