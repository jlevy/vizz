// Thin Node ES-Module facade over standalone vizdoc.js.
// Browser hosts and metabrowser plugins load vizdoc.js directly (via <script> or extra_scripts).
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const VizDoc = require("./vizdoc.js");

export const {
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
} = VizDoc;

export default VizDoc;
