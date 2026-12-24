// Thin Node ES-Module facade over standalone viz_canvas.js.
// Browser hosts load viz_canvas.js directly (via <script>).
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const VizCanvas = require("./viz_canvas.js");

export const {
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
  safeCssColor,
  renderTooltipSpec,
  setupHiDpiCanvas,
  drawGracefulArc,
  drawPill,
  drawCrispRect,
  truncateLabel,
} = VizCanvas;

export default VizCanvas;
