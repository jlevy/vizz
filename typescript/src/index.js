// CommonJS barrel entry for @vizz/web-kit.
// Re-exports all seven standalone zero-dependency visualization modules without
// polluting globalThis.
"use strict";

const VizDoc = require("./vizdoc.js");
const VizCanvas = require("./viz_canvas.js");
const AtlasShell = require("./atlas_shell.js");
const PlateRegistry = require("./plate_registry.js");
const CodeRiver = require("./code_river.js");
const TooltipDock = require("./tooltip_dock.js");
const CanvasMotion = require("./canvas_motion.js");

module.exports = {
  VizDoc,
  VizCanvas,
  AtlasShell,
  PlateRegistry,
  CodeRiver,
  TooltipDock,
  CanvasMotion,
};
