# `vizz` Web and TypeScript Libraries (`typescript/`)

Standalone, zero-runtime-dependency browser and Node.js modules for multi-scale Retina
document rendering (**VizDoc**), Canvas2D visualization primitives, 17 God-View Dossier
plates, 6 Lean 4 Mathlib4 plates, and reusable application shell controllers, packaged
as the dual CJS/ESM `@vizz/web-kit` workspace.

## Modules (`typescript/src/`)

| File | Responsibility |
| --- | --- |
| `index.{js,mjs,d.ts,d.mts}` | Dual CJS/ESM barrel entry for `@vizz/web-kit` re-exporting all seven standalone modules and shared TypeScript definitions |
| `vizdoc.{js,mjs,d.ts,d.mts}` | Standalone five-scale Retina document engine (`vizdoc-ir/1`, `LodPolicy`, `SurfaceBudget`, `CardAtlas`, `FitStrip`, `TileRibbon`, `L4` helpers) |
| `viz_canvas.{js,mjs,d.ts,d.mts}` | Shared perceptual OKLCH color math, WCAG 2.1 contrast helpers, Canvas2D drawing primitives, and XSS-safe `TooltipSpec` renderer |
| `atlas_shell.{js,mjs,d.ts,d.mts}` | Shared zero-dependency application shell runtime (`ThemeController`, `ContentLoader`, `DockController`, `PlaybackController`) |
| `plate_registry.{js,mjs,d.ts,d.mts}` | Pluggable plate metadata registry (`core` vs. `experimental` maturities) and memoized two-stage Canvas2D plate renderer |
| `code_river.{js,mjs,d.ts,d.mts}` | Standalone ThemeRiver and CodeRiver streamgraph layout, overlays, shockwave beacons, and hit-testing |
| `tooltip_dock.{js,mjs,d.ts,d.mts}` | Calm 2-slot stage docking and velocity-gated safe-triangle hover corridor |
| `canvas_motion.{js,mjs,d.ts,d.mts}` | Token-driven Canvas2D cross-dissolve stage compositor respecting `prefers-reduced-motion` |
| `styles/{tokens,layout,components}.css`, `atlas.css` | OKLCH UI and file-type design tokens, layout, components, motion curves, and concatenated CSS bundle |
| `dossier.css`, `dossier_plate*.js`, `dossier_app.js` | 22-view God-View Repository Orientation Dossier workbench (17 `PlateRegistry` Canvas2D plates, DOM bands, and shell) |
| `mathlib4_views_{a,b}.js`, `mathlib4_app.js` | 6-plate Mathlib4 Code River and Multi-Granularity Lean 4 plates and shell |

Host integrations (such as the JavaScript-only `metabrowser` plugin) live in
[plugins/](../plugins/README.md).

## Package Exports

`@vizz/web-kit` exposes dual ESM (`.mjs` with `.d.mts`) and CommonJS (`.js` with `.d.ts`)
entry points plus CSS layers:

- `@vizz/web-kit`: barrel exporting `VizDoc`, `VizCanvas`, `AtlasShell`, `PlateRegistry`, `CodeRiver`, `TooltipDock`, and `CanvasMotion`
- `@vizz/web-kit/vizdoc`, `@vizz/web-kit/viz-canvas`, `@vizz/web-kit/atlas-shell`, `@vizz/web-kit/plate-registry`, `@vizz/web-kit/code-river`, `@vizz/web-kit/tooltip-dock`, `@vizz/web-kit/canvas-motion`: individual module subpaths
- `@vizz/web-kit/styles/tokens.css`, `@vizz/web-kit/styles/layout.css`, `@vizz/web-kit/styles/components.css`, `@vizz/web-kit/atlas.css`: stylesheet layers

## Workspace, Typecheck, and Contract Tests

The `typescript/` workspace uses `pnpm` with zero runtime dependencies, a 14-day
release cool-off (`minimumReleaseAge: 20160` in `pnpm-workspace.yaml`), disabled
lifecycle scripts (`ignoreScripts: true` and `.npmrc`), and a committed
`pnpm-lock.yaml` per [SUPPLY-CHAIN-SECURITY.md](../SUPPLY-CHAIN-SECURITY.md).

Run all browserless Node runtime contract tests directly on Node.js 22+ without any
`npm` or `pnpm` install:

```shell
make ts-test
```

Install the locked TypeScript dev toolchain (`pnpm >= 10.16.0`) to run strict
`tsc --noEmit` typechecking (covering both CJS `.ts` and ESM `.mts` consumers) and the
full combined gate:

```shell
pnpm --dir typescript install --frozen-lockfile
make ts-typecheck   # pnpm --dir typescript run typecheck
make ts-check       # ts-typecheck and ts-test
```

## Packaging Boundary

All browser and Node modules stay zero-runtime-dependency ES2020 JavaScript under
`typescript/src/`, bundled directly into Python sdists and wheels via
[python/hatch_build.py](../python/hatch_build.py) and copied verbatim by `metabrowser`
plugins. Future npm publishing can split `@vizz/vizdoc` and `@vizz/atlas` subpackages
inside `pnpm-workspace.yaml` without changing these module contracts.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
