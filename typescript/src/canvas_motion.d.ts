// TypeScript definitions for CanvasMotion — Unified Metabrowser-Aligned Canvas2D Transition Engine.
// Covers CSS motion token parsing, analytical cubic-bezier easing curves, reduced-motion
// detection, and the 60fps dual-buffer cross-dissolve stage compositor.

export type Canvas2DContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface MotionTokens {
  hoverMs: number;
  layoutMs: number;
}

export type EasingFn = (x: number) => number;
export type StageTransition = "hover" | "layout" | "none";

export interface StageCanvasLike {
  width: number;
  height: number;
  getContext(contextId: "2d"): Canvas2DContext | null;
}

export type StageCanvas = HTMLCanvasElement | OffscreenCanvas | StageCanvasLike;

export interface StageCompositorOptions {
  createCanvas?: () => StageCanvas | null;
  raf?: (cb: (now: number) => void) => number;
  cancelRaf?: (id: number) => void;
  reducedMotionFn?: () => boolean;
  tokensFn?: () => MotionTokens;
}

export interface StageRenderOptions<T = unknown> {
  tw: number;
  th: number;
  resized?: boolean;
  transition?: StageTransition;
  duration?: number;
  paint: (targetCtx: Canvas2DContext) => T;
}

export interface StageCompositor {
  render<T = unknown>(cfg: StageRenderOptions<T>): T | null;
  cancel(): void;
  destroy(): void;
  isAnimating(): boolean;
}

export const DEFAULT_HOVER_MS: number;
export const DEFAULT_LAYOUT_MS: number;

export function parseCssMs(raw: string | number | null | undefined, fallbackMs: number): number;
export function readMotionTokens(rootEl?: Element | null): MotionTokens;
export function prefersReducedMotion(): boolean;
export function createCubicBezier(x1: number, y1: number, x2: number, y2: number): EasingFn;
export const easeCss: EasingFn;
export const easeReveal: EasingFn;
export function createStageCompositor(
  canvas: StageCanvas | null | undefined,
  opts?: StageCompositorOptions
): StageCompositor;

export interface CanvasMotionModule {
  DEFAULT_HOVER_MS: typeof DEFAULT_HOVER_MS;
  DEFAULT_LAYOUT_MS: typeof DEFAULT_LAYOUT_MS;
  parseCssMs: typeof parseCssMs;
  readMotionTokens: typeof readMotionTokens;
  prefersReducedMotion: typeof prefersReducedMotion;
  createCubicBezier: typeof createCubicBezier;
  easeCss: typeof easeCss;
  easeReveal: typeof easeReveal;
  createStageCompositor: typeof createStageCompositor;
}

declare global {
  interface Window {
    CanvasMotion?: CanvasMotionModule;
  }
}

declare const CanvasMotion: CanvasMotionModule;
export default CanvasMotion;
