// Thin Node ES-Module facade over standalone canvas_motion.js.
// Browser hosts load canvas_motion.js directly (via <script>).
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const CanvasMotion = require("./canvas_motion.js");

export const {
  DEFAULT_HOVER_MS,
  DEFAULT_LAYOUT_MS,
  parseCssMs,
  readMotionTokens,
  prefersReducedMotion,
  createCubicBezier,
  easeCss,
  easeReveal,
  createStageCompositor,
} = CanvasMotion;

export default CanvasMotion;
