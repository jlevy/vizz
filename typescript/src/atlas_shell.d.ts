// TypeScript definitions for AtlasShell — Shared Zero-Dependency Application Shell Runtime.
// Covers ThemeController, ContentLoader, DockController, and PlaybackController shared
// across Deep Code & Lean Viz Atlas, Mathlib4 Atlas, and live `vizz serve` hosts.

export type ThemeMode = "light" | "dark";

export interface ShellPalette {
  isDark: boolean;
  surface: string;
  surfaceRaised: string;
  bg: string;
  bandA: string;
  bandB: string;
  border: string;
  borderStrong: string;
  borderSubtle: string;
  text: string;
  textMeta: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
  codeBg: string;
  edgeDefault: string;
  statusError: string;
  statusWarn: string;
  statusSuccess: string;
  statusOk: string;
  statusInfo: string;
  ftMd: string;
  ftMdRunbook: string;
  ftMdBg: string;
  ftMdBorder: string;
  ftYaml: string;
  ftYamlBg: string;
  ftYamlBorder: string;
  ftCode: string;
  ftCodeBg: string;
  ftCodeBorder: string;
  age: readonly string[];
  fontSans: string;
  fontSerif: string;
  fontMono: string;
  weightNormal: number;
  weightMedium: number;
  weightBold: number;
  weightProseNormal: number;
  weightProseHeading: number;
  weightProseBold: number;
  weightMonoNormal: number;
  weightMonoBold: number;
  fontSansExHeight: number;
  labelCapsScale: number;
  fontEpoch: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ThemeControllerOptions {
  doc?: Document | null;
  storageKey?: string | null;
  storage?: StorageLike | null;
  defaultTheme?: ThemeMode;
  onChange?: (theme: ThemeMode, palette: ShellPalette) => void;
  getComputedStyleFn?: (el: Element) => CSSStyleDeclaration | { getPropertyValue(prop: string): string };
}

export interface SetThemeOptions {
  persist?: boolean;
  silent?: boolean;
}

export interface ToggleButtonOptions {
  lightLabel?: string;
  darkLabel?: string;
}

export interface ThemeController {
  getTheme(): ThemeMode;
  isDark(): boolean;
  setTheme(nextTheme: ThemeMode | boolean, opts?: SetThemeOptions): ThemeMode;
  toggle(): ThemeMode;
  readPalette(): ShellPalette;
  bumpFontEpoch(): number;
  onFontsReady(fn: (palette: ShellPalette) => void): () => void;
  subscribe(fn: (theme: ThemeMode, palette: ShellPalette) => void): () => void;
  bindToggleButton(buttonEl: HTMLElement | null, opts?: ToggleButtonOptions): () => void;
  dispose(): void;
}

export interface FetchResponseLike {
  ok: boolean;
  status?: number;
  text(): Promise<string>;
}

export interface ContentLoaderOptions {
  embeddedGzBase64?: string | (() => string) | null;
  liveApiBase?: string | null;
  fetchFn?: (url: string) => Promise<FetchResponseLike>;
  maxCacheEntries?: number;
  customProvider?: (relPath: string) => Promise<string | null | undefined> | string | null | undefined;
}

export interface ContentLoaderStats {
  cacheSize: number;
  maxCacheEntries: number;
  embeddedLoaded: boolean;
  embeddedCount: number;
  inFlightCount: number;
  hits: number;
  misses: number;
  fetches: number;
  deduped: number;
  evictions: number;
  errors: number;
  mode: "live" | "embedded" | "hybrid" | "none";
}

export interface ContentLoader {
  getText(relPath: string): Promise<string | null>;
  getCached(relPath: string): string | null;
  has(relPath: string): boolean;
  warmEmbedded(): Promise<Record<string, string>>;
  getLastError(): string | null;
  clear(): void;
  stats(): ContentLoaderStats;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width?: number;
  height?: number;
}

export interface DockSlot {
  x: number;
  y: number;
  side: "left" | "right";
  vert: "top" | "bottom";
  slotKey: string;
  plateId: string;
  moved: boolean;
}

export interface TooltipDockModuleLike {
  computeDockSlot(params: Record<string, unknown>): DockSlot;
  createCorridorGuard(opts?: Record<string, unknown>): {
    noteOnActiveItem(ptr: Point2D | null, panelRect: RectLike | null, nowOverride?: number): void;
    shouldFreeze(ptr: Point2D | null, panelRect: RectLike | null, nowOverride?: number): boolean;
    scheduleDwellBreak(onBreak: () => void, customMs?: number): void;
    cancelDwell(): void;
    reset(): void;
    dispose?: () => void;
  };
}

export interface DockControllerOptions {
  tooltipDock?: TooltipDockModuleLike | null;
  panelEl?: HTMLElement | null;
  stageEl?: Element | null;
  plateId?: string;
  onPinChange?: (pinned: boolean) => void;
  onVisibilityChange?: (visible: boolean) => void;
  nowFn?: () => number;
  keyTarget?: EventTarget | null;
  handleEscape?: boolean;
  shouldHandleEscape?: (ev: KeyboardEvent) => boolean;
  hideDelayMs?: number;
  leaveHideDelayMs?: number;
  dwellMs?: number;
  panelPad?: number;
  originBuffer?: number;
  pullAwayPx?: number;
  maxTravelMs?: number;
  minFlightSpeed?: number;
  nearHaloPx?: number;
  vpMargin?: number;
  stageInset?: number;
  pointerClear?: number;
  collidePad?: number;
  setTimeoutFn?: (fn: () => void, ms: number) => unknown;
  clearTimeoutFn?: (id: unknown) => void;
  getViewportFn?: () => { w: number; h: number };
}

export interface DockShowParams {
  hitId: string | number;
  pointer?: Point2D | null;
  stageEl?: Element | null;
  stageRect?: RectLike | null;
  plateId?: string;
  preferredSide?: "left" | "right" | null;
  panelW?: number;
  panelH?: number;
  viewport?: { w: number; h: number };
  force?: boolean;
  nowOverride?: number;
  onRender?: () => void;
}

export interface DockControllerState {
  visible: boolean;
  pinned: boolean;
  panelHovered: boolean;
  activeHitKey: string | null;
  currentSlot: DockSlot | null;
  disposed: boolean;
}

export interface DockController {
  show(params: DockShowParams): DockSlot | null;
  hide(): void;
  scheduleHide(delayMs?: number): void;
  cancelHide(): void;
  shouldFreeze(pointer: Point2D | null, onDwellBreak?: () => void, nowOverride?: number): boolean;
  pin(): boolean;
  unpin(): boolean;
  togglePin(): boolean;
  setPinned(val: boolean): boolean;
  isVisible(): boolean;
  isPinned(): boolean;
  isPanelHovered(): boolean;
  getSlot(): DockSlot | null;
  getPanelRect(): RectLike | null;
  getState(): DockControllerState;
  dispose(): void;
}

export interface PlaybackState {
  playing: boolean;
  t: number;
  speed: number;
  durationMs: number;
  loop: boolean;
  disposed: boolean;
}

export interface PlaybackControllerOptions {
  durationMs?: number;
  initialT?: number;
  minT?: number;
  maxT?: number;
  restartT?: number;
  speed?: number;
  loop?: boolean;
  maxStepMs?: number;
  onFrame?: (t: number, dtMs: number) => void;
  onStateChange?: (state: PlaybackState) => void;
  raf?: (cb: (now: number) => void) => unknown;
  cancelRaf?: (id: unknown) => void;
  nowFn?: () => number;
}

export interface SeekOptions {
  pause?: boolean;
}

export interface PlaybackController {
  play(): PlaybackState;
  pause(): PlaybackState;
  toggle(): PlaybackState;
  seek(nextT: number, opts?: SeekOptions): number;
  setSpeed(mult: number): number;
  getState(): PlaybackState;
  dispose(): void;
}

export const DEFAULT_THEME_STORAGE_KEY: string;
export const DEFAULT_MAX_CACHE_ENTRIES: number;
export const DEFAULT_PALETTES: Readonly<{ light: Readonly<ShellPalette>; dark: Readonly<ShellPalette> }>;

export function createThemeController(opts?: ThemeControllerOptions): ThemeController;
export function createContentLoader(opts?: ContentLoaderOptions): ContentLoader;
export function createDockController(opts?: DockControllerOptions): DockController;
export function createPlaybackController(opts?: PlaybackControllerOptions): PlaybackController;

export interface AtlasShellModule {
  DEFAULT_THEME_STORAGE_KEY: typeof DEFAULT_THEME_STORAGE_KEY;
  DEFAULT_MAX_CACHE_ENTRIES: typeof DEFAULT_MAX_CACHE_ENTRIES;
  DEFAULT_PALETTES: typeof DEFAULT_PALETTES;
  createThemeController: typeof createThemeController;
  createContentLoader: typeof createContentLoader;
  createDockController: typeof createDockController;
  createPlaybackController: typeof createPlaybackController;
}

declare const AtlasShell: AtlasShellModule;
export default AtlasShell;
