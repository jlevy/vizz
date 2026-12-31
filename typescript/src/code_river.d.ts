// TypeScript definitions for CodeRiver — Standalone Reusable ThemeRiver / Streamgraph Storyline Engine.
// Covers multi-mode river layouts, composable analytical overlays (PR velocity bars,
// milestones, shockwave beacons, cross-stream currents), hit-testing, and mini sparklines.

export type Canvas2DContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type RiverMode = "silhouette" | "wiggle" | "stacked" | "normalized";
export type RiverLabelValueMode = "last" | "sum";
export type RiverMilestoneKind = "highlight" | "port" | "peak" | "milestone" | (string & {});

export interface RiverRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RiverSeries {
  id: string;
  label: string;
  short?: string;
  color: string;
  dark?: string;
  values: readonly number[];
}

export interface RiverLayout {
  S: number;
  N: number;
  y0: Float64Array[];
  y1: Float64Array[];
  totals: Float64Array | number[];
  minY: number;
  maxY: number;
  mode: RiverMode;
}

export interface RiverPalette {
  isDark?: boolean;
  fontSans?: string;
  fontSerif?: string;
  fontMono?: string;
  text?: string;
  textMeta?: string;
  textMuted?: string;
  border?: string;
  borderSubtle?: string;
  surface?: string;
  bg?: string;
  accent?: string;
}

export interface RiverPrBarsOverlay {
  values: readonly number[];
  label?: string;
  unit?: string;
  title?: string;
  color?: string;
}

export interface RiverMilestone {
  idx: number;
  label: string;
  kind?: RiverMilestoneKind;
  color?: string;
}

export interface RiverShockwave {
  idx: number;
  files?: number;
  mag?: number;
  title?: string;
  detail?: string;
  label?: string;
  kindLabel?: string;
  badge?: string;
  month?: string;
  color?: string;
  unit?: string;
  event?: string;
  subtitle?: string;
}

export interface RiverCurrent {
  fromIdx: number;
  toIdx: number;
  weight: number;
  label?: string;
}

export interface RiverPullRequestFile {
  path: string;
  seriesId?: string | null;
  prevT?: readonly number[];
}

export interface RiverPullRequestItem {
  id: string;
  num?: number | null;
  shortId?: string;
  title?: string;
  mergeTs?: number;
  mergeT: number;
  commitT?: readonly number[];
  commitCount?: number;
  filesCount?: number;
  ins?: number;
  del?: number;
  fileIds?: readonly number[];
  files?: readonly RiverPullRequestFile[];
}

export interface RiverPullRequestsOverlay {
  prs: readonly RiverPullRequestItem[];
  paths?: readonly string[];
  fileSeriesIds?: readonly (string | null | undefined)[];
  fileModT?: readonly (readonly number[] | null | undefined)[];
  maxVisible?: number | null;
  activePrId?: string | null;
  pinnedPrId?: string | null;
  activeFilePath?: string | null;
  color?: string;
}

export interface RiverOverlayOptions {
  prBars?: RiverPrBarsOverlay | null;
  milestones?: readonly RiverMilestone[] | null;
  shockwaves?: readonly RiverShockwave[] | null;
  shockwaveTitle?: string;
  shockwaveBadge?: string;
  currents?: readonly RiverCurrent[] | null;
  pullRequests?: RiverPullRequestsOverlay | null;
}

export interface RiverConfig {
  labels?: readonly string[];
  series: readonly (RiverSeries | null | undefined)[];
  mode?: RiverMode;
  unit?: string;
  pal?: RiverPalette;
  soloId?: string | null;
  hoverBucket?: number | null;
  hoverSeries?: number | null;
  playheadT?: number | null;
  labelValueMode?: RiverLabelValueMode;
  overlays?: RiverOverlayOptions | null;
  title?: string;
  subtitle?: string;
  enclosingId?: string;
  padL?: number;
  padR?: number;
  padT?: number;
  padB?: number;
}

export interface RiverTip {
  title: string;
  path: string;
  html: string;
}

export interface StructuredRiverTipRow {
  id: string;
  label: string;
  color: string;
  value: number;
  pct: number;
  isHovered: boolean;
}

export interface StructuredRiverShockwave {
  idx: number;
  month: string;
  files: number;
  title: string;
}

export interface StructuredRiverPullRequest {
  id: string;
  num: number | null;
  shortId: string;
  title: string;
  mergeDate: string;
  commitCount?: number;
  filesCount?: number;
  ins?: number;
  del?: number;
  filePath?: string;
  prevCount?: number;
}

export interface StructuredRiverTip {
  bucketIdx: number;
  label: string;
  total: number;
  rows: StructuredRiverTipRow[];
  prValue: number | null;
  shockwave: StructuredRiverShockwave | null;
  pullRequest?: StructuredRiverPullRequest | null;
}

export interface RiverHit {
  id: string;
  bucketIdx: number;
  seriesIdx: number | null;
  seriesId?: string | null;
  isPullRequest?: boolean;
  isPrFileDot?: boolean;
  pr?: RiverPullRequestItem;
  prId?: string;
  filePath?: string;
  path?: string;
  scrubT: number;
  anchor: RiverRect;
  structuredTip: StructuredRiverTip;
  tip: RiverTip;
}

export interface RiverRenderResult {
  layout: RiverLayout;
  plotRect: RiverRect;
  prRailRect?: RiverRect | null;
  visiblePrCount?: number;
  visiblePrIds?: string[];
  scrubRect?: RiverRect;
  hitTest(mx: number, my: number): RiverHit | null;
}

export function safeCssColor(col: unknown, fallback?: string): string;
export function computeRiverLayout(
  series: readonly (RiverSeries | null | undefined)[] | null | undefined,
  mode?: RiverMode
): RiverLayout;
export function renderRiver(
  ctx: Canvas2DContext,
  rect: RiverRect,
  config: RiverConfig
): RiverRenderResult;
export function drawMiniRiver(
  ctx: Canvas2DContext | null | undefined,
  rect: RiverRect | null | undefined,
  values: readonly number[] | null | undefined,
  color: string,
  isDark?: boolean
): void;

export interface CodeRiverModule {
  safeCssColor: typeof safeCssColor;
  computeRiverLayout: typeof computeRiverLayout;
  renderRiver: typeof renderRiver;
  drawMiniRiver: typeof drawMiniRiver;
}

declare global {
  interface Window {
    CodeRiver?: CodeRiverModule;
  }
}

declare const CodeRiver: CodeRiverModule;
export default CodeRiver;
