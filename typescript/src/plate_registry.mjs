// Thin Node ES-Module facade over standalone plate_registry.js.
// Browser hosts load plate_registry.js directly (via <script>).
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const PlateRegistry = require("./plate_registry.js");

export const {
  VALID_MATURITIES,
  INVALIDATE_SCOPES,
  DEFAULT_PLATE_DESCRIPTORS,
  defaultLayoutKey,
  defaultPalKey,
  createPlateRegistry,
  registerDefaultDescriptors,
  createPlateRenderer,
} = PlateRegistry;

export default PlateRegistry;
