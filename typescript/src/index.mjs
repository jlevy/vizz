// Thin Node ES-Module barrel facade over standalone index.js.
// Re-exports all seven standalone zero-dependency visualization modules.
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const WebKit = require("./index.js");

export const {
  VizDoc,
  VizCanvas,
  AtlasShell,
  PlateRegistry,
  CodeRiver,
  TooltipDock,
  CanvasMotion,
} = WebKit;

export default WebKit;
