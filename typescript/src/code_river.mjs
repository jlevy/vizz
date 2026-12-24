// Thin Node ES-Module facade over standalone code_river.js.
// Browser hosts load code_river.js directly (via <script>).
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const CodeRiver = require("./code_river.js");

export const {
  safeCssColor,
  computeRiverLayout,
  renderRiver,
  drawMiniRiver,
} = CodeRiver;

export default CodeRiver;
