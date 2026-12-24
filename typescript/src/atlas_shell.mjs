// Thin Node ES-Module facade over standalone atlas_shell.js.
// Browser hosts load atlas_shell.js directly (via <script>).
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const AtlasShell = require("./atlas_shell.js");

export const {
  DEFAULT_THEME_STORAGE_KEY,
  DEFAULT_MAX_CACHE_ENTRIES,
  DEFAULT_PALETTES,
  createThemeController,
  createContentLoader,
  createDockController,
  createPlaybackController,
} = AtlasShell;

export default AtlasShell;
