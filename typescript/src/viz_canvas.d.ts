// TypeScript definitions for VizCanvas — Shared Canvas2D Primitives,
// Perceptual OKLCH Color Math, WCAG 2.1 Contrast Helpers, and Structured TooltipSpec.

export type Canvas2DContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Parsed sRGB hex color with integer RGB channels in [0, 255] and alpha in [0, 1]. */
export interface RgbColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Perceptual OKLCH color (`L` in [0, 1], `C` >= 0, `h` in [0, 360)). */
export interface OklchColor {
  L: number;
  C: number;
  h: number;
}

export type TooltipTone = "neutral" | "accent" | "ok" | "warn" | "danger";

export interface TooltipBadge {
  label: string;
  tone?: TooltipTone;
  color?: string;
}

export interface TooltipKpi {
  label: string;
  value: string | number;
  tone?: TooltipTone;
}

export interface TooltipRow {
  label: string;
  value: string | number;
  color?: string;
  active?: boolean;
  detail?: string;
}

/** Data-only tooltip specification rendered safely via `renderTooltipSpec`. */
export interface TooltipSpec {
  title: string;
  path?: string;
  subtitle?: string;
  badges?: TooltipBadge[];
  kpis?: TooltipKpi[];
  rows?: TooltipRow[];
  note?: string;
}

/** Output of `renderTooltipSpec` matching `atlas.css` `.ht-*` classes. */
export interface RenderedTooltip {
  /** Plain-text title for `#ht-title.textContent`. */
  title: string;
  /** Plain-text path for `#ht-path.textContent`. */
  path: string;
  /** Escaped semantic HTML body for `#ht-meta.innerHTML`. */
  html: string;
  /** HTML-escaped title fragment for `innerHTML` callers. */
  titleHtml: string;
  /** HTML-escaped path fragment for `innerHTML` callers. */
  pathHtml: string;
  /** Complete HTML-escaped card (`.ht-title`, `.ht-path`, `.ht-meta`). */
  cardHtml: string;
}

export interface HiDpiCanvasResult {
  ctx: Canvas2DContext;
  dpr: number;
  w: number;
  h: number;
  physW: number;
  physH: number;
}

export interface GracefulArcArrowOptions {
  size?: number;
  fill?: boolean;
}

export interface GracefulArcOptions {
  curvature?: number;
  maxOffset?: number;
  alpha?: number;
  strokeStyle?: string;
  color?: string;
  lineWidth?: number;
  lineCap?: CanvasLineCap;
  dash?: number[];
  arrow?: boolean | GracefulArcArrowOptions;
}

export interface GracefulArcResult {
  cpx: number;
  cpy: number;
}

export interface PillOptions {
  radius?: number;
  alpha?: number;
  active?: boolean;
  fillStyle?: string;
  fill?: string;
  activeFillStyle?: string;
  strokeStyle?: string;
  stroke?: string;
  activeStrokeStyle?: string;
  lineWidth?: number;
  label?: string;
  text?: string;
  font?: string;
  textColor?: string;
  color?: string;
  padX?: number;
}

export interface CrispRectOptions {
  alpha?: number;
  fillStyle?: string;
  fill?: string;
  strokeStyle?: string;
  stroke?: string;
  lineWidth?: number;
  dash?: number[];
}

export interface CrispRectResult {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function parseHex(hex: string): RgbColor | null;
export function srgbToLinear(c01: number): number;
export function linearToSrgb(x: number): number;
export function srgbToOklch(r: number, g: number, b: number): OklchColor;
export function hexToOklch(hex: string): OklchColor | null;
export function oklchToHex(L: number, C: number, h: number, a?: number): string;
export function hexWithAlpha(hex: string, alpha: number): string;
export function hoverColor(hex: string, isDark: boolean): string;
export function relativeLuminance(hex: string): number;
export function contrastRatio(hexA: string, hexB: string): number;
export function pickReadableInk(bgHex: string, darkInk?: string, lightInk?: string): string;
export function escHtml(raw: unknown): string;
export function safeCssColor(raw: unknown, fallback?: string): string;
export function renderTooltipSpec(spec: TooltipSpec | null | undefined): RenderedTooltip;
export function setupHiDpiCanvas(
  canvas: HTMLCanvasElement | OffscreenCanvas | null | undefined,
  cssW: number,
  cssH: number,
  dpr?: number
): HiDpiCanvasResult | null;
export function drawGracefulArc(
  ctx: Canvas2DContext | null | undefined,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts?: GracefulArcOptions
): GracefulArcResult | false;
export function drawPill(
  ctx: Canvas2DContext | null | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
  opts?: PillOptions
): boolean;
export function drawCrispRect(
  ctx: Canvas2DContext | null | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
  opts?: CrispRectOptions
): CrispRectResult | false;
export function truncateLabel(
  ctx: Canvas2DContext | null | undefined,
  text: string | null | undefined,
  maxWidth: number
): string;

export interface VizCanvasModule {
  parseHex: typeof parseHex;
  srgbToLinear: typeof srgbToLinear;
  linearToSrgb: typeof linearToSrgb;
  srgbToOklch: typeof srgbToOklch;
  hexToOklch: typeof hexToOklch;
  oklchToHex: typeof oklchToHex;
  hexWithAlpha: typeof hexWithAlpha;
  hoverColor: typeof hoverColor;
  relativeLuminance: typeof relativeLuminance;
  contrastRatio: typeof contrastRatio;
  pickReadableInk: typeof pickReadableInk;
  escHtml: typeof escHtml;
  safeCssColor: typeof safeCssColor;
  renderTooltipSpec: typeof renderTooltipSpec;
  setupHiDpiCanvas: typeof setupHiDpiCanvas;
  drawGracefulArc: typeof drawGracefulArc;
  drawPill: typeof drawPill;
  drawCrispRect: typeof drawCrispRect;
  truncateLabel: typeof truncateLabel;
}

declare global {
  interface Window {
    VizCanvas?: VizCanvasModule;
  }
}

declare const VizCanvas: VizCanvasModule;
export default VizCanvas;
