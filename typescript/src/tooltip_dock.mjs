// Thin Node ES-Module facade over standalone tooltip_dock.js.
// Browser hosts load tooltip_dock.js directly (via <script>).
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const TooltipDock = require("./tooltip_dock.js");

export const {
  rectOverlapsPoint,
  distPointToRect,
  pointInSafeCorridor,
  computeDockSlot,
  createCorridorGuard,
} = TooltipDock;

export default TooltipDock;
