// Barrel ES-Module entry for @vizz/web-kit.
// Re-exports all six standalone zero-dependency visualization modules.
import VizDoc from "./vizdoc.mjs";
import VizCanvas from "./viz_canvas.mjs";
import AtlasShell from "./atlas_shell.mjs";
import CodeRiver from "./code_river.mjs";
import TooltipDock from "./tooltip_dock.mjs";
import CanvasMotion from "./canvas_motion.mjs";

export {
  VizDoc,
  VizCanvas,
  AtlasShell,
  CodeRiver,
  TooltipDock,
  CanvasMotion,
};

const WebKit = {
  VizDoc,
  VizCanvas,
  AtlasShell,
  CodeRiver,
  TooltipDock,
  CanvasMotion,
};

export default WebKit;
