// TypeScript definitions for TooltipDock — Calm 2-Slot Stage Dock + Safe-Triangle Hover Corridor.
// Covers sticky-slot stage placement, pointer-exclusion geometry, and velocity-gated
// safe-triangle corridor locking shared across vizz atlas shells.

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width?: number;
  height?: number;
}

export interface ViewportSize {
  w: number;
  h: number;
}

export type DockSide = "left" | "right";
export type DockVert = "top" | "bottom";

export interface SafeCorridorOptions {
  panelPad?: number;
  originBuffer?: number;
}

export interface DockSlot {
  x: number;
  y: number;
  side: DockSide;
  vert: DockVert;
  slotKey: string;
  plateId: string;
  moved: boolean;
}

export interface DockSlotParams {
  stageRect?: Rect | null;
  panelW?: number;
  panelH?: number;
  pointer?: Point | null;
  viewport?: ViewportSize | null;
  vpMargin?: number;
  stageInset?: number;
  pointerClear?: number;
  collidePad?: number;
  plateId?: string | number | null;
  preferredSide?: DockSide | null;
  currentSlot?: Partial<DockSlot> | null;
}

export interface CorridorGuardOptions {
  panelPad?: number;
  originBuffer?: number;
  pullAwayPx?: number;
  dwellMs?: number;
  maxTravelMs?: number;
  minFlightSpeed?: number;
  nearHaloPx?: number;
  nowFn?: () => number;
}

export interface CorridorGuard {
  noteOnActiveItem(
    ptr: Point | null | undefined,
    panelRect: Rect | null | undefined,
    nowOverride?: number
  ): void;
  shouldFreeze(
    ptr: Point | null | undefined,
    panelRect: Rect | null | undefined,
    nowOverride?: number
  ): boolean;
  scheduleDwellBreak(onBreak: () => void, customMs?: number): void;
  cancelDwell(): void;
  reset(): void;
  dispose(): void;
}

export function rectOverlapsPoint(
  x: number,
  y: number,
  w: number,
  h: number,
  px: number,
  py: number,
  pad?: number
): boolean;

export function distPointToRect(
  px: number,
  py: number,
  rect: Rect | null | undefined
): number;

export function pointInSafeCorridor(
  pt: Point | null | undefined,
  origin: Point | null | undefined,
  rect: Rect | null | undefined,
  opts?: SafeCorridorOptions
): boolean;

export function computeDockSlot(params: DockSlotParams): DockSlot;

export function createCorridorGuard(opts?: CorridorGuardOptions): CorridorGuard;

export interface TooltipDockModule {
  rectOverlapsPoint: typeof rectOverlapsPoint;
  distPointToRect: typeof distPointToRect;
  pointInSafeCorridor: typeof pointInSafeCorridor;
  computeDockSlot: typeof computeDockSlot;
  createCorridorGuard: typeof createCorridorGuard;
}

declare global {
  interface Window {
    TooltipDock?: TooltipDockModule;
  }
}

declare const TooltipDock: TooltipDockModule;
export default TooltipDock;
