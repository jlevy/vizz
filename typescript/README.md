# `vizz` Web & TypeScript Libraries (`typescript/`)

Standalone, zero-runtime-dependency browser and Node.js modules for multi-scale Retina
document rendering (**VizDoc**), Canvas2D visualization primitives, 19 full-scale
codebase and Lean 4 plates, and a JavaScript-only `metabrowser` plugin example.

## Modules (`typescript/src/`)

| File | Responsibility |
| --- | --- |
| `vizdoc.js`, `vizdoc.mjs`, `vizdoc.d.ts` | Standalone five-scale Retina document engine (`vizdoc-ir/1`, `LodPolicy`, `SurfaceBudget`, `CardAtlas`, `FitStrip`, `TileRibbon`, `L4` helpers) |
| `viz_canvas.js`, `viz_canvas.d.ts` | Shared perceptual OKLCH color math, WCAG 2.1 contrast helpers, Canvas2D drawing primitives, and XSS-safe `TooltipSpec` renderer |
| `code_river.js` | Standalone ThemeRiver / CodeRiver streamgraph layout, overlays, shockwave beacons, and hit-testing |
| `tooltip_dock.js` | Calm 2-slot stage docking and velocity-gated safe-triangle hover corridor |
| `canvas_motion.js` | Token-driven Canvas2D cross-dissolve stage compositor respecting `prefers-reduced-motion` |
| `atlas.css` | OKLCH UI/file-type design tokens, typography, motion curves, and colocated CSS design-system docs |
| `atlas_views_{a,b,c,d}.js`, `atlas_app.js` | 13-plate Deep Code & Lean Visualization Atlas renderers and shell |
| `mathlib4_views_{a,b}.js`, `mathlib4_app.js` | 6-plate Mathlib4 Code River & Multi-Granularity Lean 4 plates and shell |

Host integrations (such as the JavaScript-only `metabrowser` plugin) live in
[plugins/](../plugins/README.md).

## Running Contract Tests

Zero npm install is required today; all contract suites run directly on Node.js 24+:

```shell
make ts-check
```

## Planned TypeScript / npm Evolution

In Phase 3, `typescript/` will introduce a `pnpm` workspace (`minimumReleaseAge: 20160`,
`ignoreScripts: true`, strict `tsc --noEmit`, `biome`, and `esbuild`) to publish
standalone npm packages (`@vizz/vizdoc`, `@vizz/atlas`) and compiled browser bundles
consumed by `python/` and `metabrowser`.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
