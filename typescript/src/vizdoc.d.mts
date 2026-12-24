// ES-Module TypeScript declarations for VizDoc (@vizz/web-kit/vizdoc).
// Re-exports all named values and types from vizdoc.d.ts with genuine ESM semantics.

export * from "./vizdoc.js";
import type { VizDocModule } from "./vizdoc.js";

declare const VizDoc: VizDocModule;
export default VizDoc;
