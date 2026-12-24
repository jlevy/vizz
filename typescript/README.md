# `vizz` Web and TypeScript Libraries (`typescript/`)

Standalone, zero-runtime-dependency browser and Node.js modules for multi-scale Retina
document rendering (**VizDoc**), Canvas2D visualization primitives, 19 full-scale
codebase and Lean 4 plates, and reusable application shell controllers, packaged as the
dual CJS/ESM `@vizz/web-kit` workspace.

## Modules (`typescript/src/`)

| File | Responsibility |
| --- | --- |
| `index.mjs`, `index.d.ts` | Barrel entry for `@vizz/web-kit` re-exporting all six standalone modules and shared TypeScript definitions |
| `vizdoc.js`, `vizdoc.mjs`, `vizdoc.d.ts` | Standalone five-scale Retina document engine (`vizdoc-ir/1`, `LodPolicy`, `SurfaceBudget`, `CardAtlas`, `FitStrip`, `TileRibbon`, `L4` helpers) |
| `viz_canvas.js`, `viz_canvas.mjs`, `viz_canvas.d.ts` | Shared perceptual OKLCH color math, WCAG 2.1 contrast helpers, Canvas2D drawing primitives, and XSS-safe `TooltipSpec` renderer |
| `atlas_shell.js`, `atlas_shell.mjs`, `atlas_shell.d.ts` | Shared zero-dependency application shell runtime (`ThemeController`, `ContentLoader`, `DockController`, `PlaybackController`) |
| `code_river.js`, `code_river.mjs`, `code_river.d.ts` | Standalone ThemeRiver and CodeRiver streamgraph layout, overlays, shockwave beacons, and hit-testing |
| `tooltip_dock.js`, `tooltip_dock.mjs`, `tooltip_dock.d.ts` | Calm 2-slot stage docking and velocity-gated safe-triangle hover corridor |
| `canvas_motion.js`, `canvas_motion.mjs`, `canvas_motion.d.ts` | Token-driven Canvas2D cross-dissolve stage compositor respecting `prefers-reduced-motion` |
| `styles/{tokens,layout,components}.css`, `atlas.css` | OKLCH UI and file-type design tokens, layout, components, motion curves, and concatenated CSS bundle |
| `atlas_views_{a,b,c,d}.js`, `atlas_app.js` | 13-plate Deep Code and Lean Visualization Atlas renderers and shell |
| `mathlib4_views_{a,b}.js`, `mathlib4_app.js` | 6-plate Mathlib4 Code River and Multi-Granularity Lean 4 plates and shell |

Host integrations (such as the JavaScript-only `metabrowser` plugin) live in
[plugins/](../plugins/README.md).

## Package Exports

`@vizz/web-kit` exposes dual ESM (`.mjs`) and CommonJS (`.js`) entry points with full
TypeScript declarations (`.d.ts`) and CSS layers:

- `@vizz/web-kit`: barrel exporting `VizDoc`, `VizCanvas`, `AtlasShell`, `CodeRiver`, `TooltipDock`, and `CanvasMotion`
- `@vizz/web-kit/vizdoc`, `@vizz/web-kit/viz-canvas`, `@vizz/web-kit/atlas-shell`, `@vizz/web-kit/code-river`, `@vizz/web-kit/tooltip-dock`, `@vizz/web-kit/canvas-motion`: individual module subpaths
- `@vizz/web-kit/styles/tokens.css`, `@vizz/web-kit/styles/layout.css`, `@vizz/web-kit/styles/components.css`, `@vizz/web-kit/atlas.css`: stylesheet layers

## Workspace, Typecheck, and Contract Tests

The `typescript/` workspace uses `pnpm` with zero runtime dependencies, a 14-day
release cool-off (`minimumReleaseAge: 20160` in `pnpm-workspace.yaml`), disabled
lifecycle scripts (`ignoreScripts: true` and `.npmrc`), and a committed
`pnpm-lock.yaml` per [SUPPLY-CHAIN-SECURITY.md](../SUPPLY-CHAIN-SECURITY.md).

Install the locked TypeScript dev toolchain and run strict type-checking and Node
contract tests:

```shell
pnpm --dir typescript install --frozen-lockfile
pnpm --dir typescript run typecheck
pnpm --dir typescript run test
```

All runtime contract tests also run directly on Node.js 24+ without any npm install:

```shell
make ts-check
```

## Planned Package Split

Subsequent Phase 3 steps will expand `pnpm-workspace.yaml` into standalone subpackages
(such as `@vizz/vizdoc` and `@vizz/atlas`) with `biome` linting and `esbuild` browser
bundles consumed by `python/` and `metabrowser`.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
