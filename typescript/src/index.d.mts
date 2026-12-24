// ES-Module TypeScript declarations for @vizz/web-kit barrel.
// Re-exports all seven standalone modules and shared types with genuine ESM semantics.

export * from "./index.js";
import type { WebKitModule } from "./index.js";

declare const WebKit: WebKitModule;
export default WebKit;
