# Repository Architecture

`vizz` is a multi-language visualization repository designed to work in four modes:

1. **Local live server (`python/`):** `vizz serve [path]` serves the 22-view God-View
   Repository Orientation Dossier by default (adding **Band 08 · Supply Chain** and
   `/api/deps` routes when `--deps` is passed, or `--mode mathlib` for the six-plate
   Lean 4 atlas) over loopback HTTP with on-demand `/api/file` loading and live
   `Fontset/v1` switching; `vizz deps serve [path]` serves the standalone Dependency
   Graph Workbench with live OSV advisory refreshes.
2. **CLI and static HTML export (`python/`):** `vizz build [path] --out report.html`
   (alias `vizz dossier`, with optional `--deps`), `vizz deps build [path]`,
   `vizz deps explore <eco>:<pkg>`, and `vizz mathlib <path>` emit zero-dependency
   standalone offline HTML reports powered by `fdu >= 0.8.0`; `vizz extract` emits
   `vizz.dossier/2` (default) or `fdu.graph/1` (`--format graph`) JSON payloads;
   `vizz deps extract|audit|cache` extracts and audits cross-ecosystem `vizz.deps/1`,
   CycloneDX 1.6, and SPDX 2.3 graphs across Rust, Python, Node, and Lean 4;
   `vizz fonts` manages offline local font caches.
3. **Reusable web and TypeScript libraries (`typescript/`):** zero-runtime-dependency
   `@vizz/web-kit` (`VizDoc`, `VizCanvas`, `AtlasShell`, `PlateRegistry`, `CodeRiver`,
   `TooltipDock`, `CanvasMotion`), OKLCH CSS layers (`atlas.css`, `dossier.css`,
   `deps.css`), and Canvas2D plate renderers (`dossier_plate*.js`, `deps_plates.js`,
   `mathlib4_views_*.js`) for browsers and Node.
4. **Host plugins (`plugins/`):** first-class `metabrowser` plugins—both JavaScript-only
   views (`plugins/metabrowser-vizdoc/`) and Python-sidekick directory atlas and
   offline dependency hooks (`plugins/metabrowser-atlas/`).

Alongside those shipping surfaces, `explorations/` gives visual prototypes and curated
overlays a low-friction sandbox, and `demos/` provides runnable showcase recipes
(`make demo`, `make serve`).

## Multi-Language Directory Layout

```text
vizz/
├── python/                  # PyPI package, CLI (`serve`, `build`, `extract`, `deps`, `mathlib`, `fonts`), and Python library
│   ├── pyproject.toml       # vizz CLI and wheel bundling of typescript/src assets, depends on fdu>=0.8.0
│   ├── uv.toml              # Single source of truth for uv required-version and 14-day cool-off
│   ├── uv.lock
│   ├── README.md            # Self-contained PyPI package README
│   ├── LICENSE
│   ├── src/vizz/
│   │   ├── build_deps.py    # Standalone and live Cross-Ecosystem Dependency Workbench HTML builder
│   │   └── deps/            # Lockfile extractors, analytics, rate-limited HTTP pool, cache, enrichment, SBOM export
│   └── tests/
├── typescript/              # Dual CJS/ESM @vizz/web-kit libraries, Dossier, Dependency, and Mathlib4 plates, OKLCH CSS
│   ├── README.md
│   ├── src/                 # 7 core modules (.js/.mjs/.d.ts/.d.mts), atlas.css, dossier.css, deps.css,
│   │                        # dossier_app.js, dossier_plate*.js, deps_app.js, deps_plates.js,
│   │                        # mathlib4_app.js, mathlib4_views_*.js
│   └── tests/               # Browserless Node --test contract suites and strict TypeScript checks
├── plugins/                 # First-class host plugins (metabrowser-atlas, metabrowser-vizdoc)
├── explorations/            # Low-friction sandbox for rough prototypes and example dossier overlays
├── demos/                   # Showcase recipes for building and serving live demos into dist/
├── docs/                    # Design system, visual principles, architecture specs, research briefs, and plans
│   ├── architecture.md
│   ├── design-principles.md
│   ├── design-system.md
│   ├── architecture/vizdoc-architecture.md
│   ├── research/
│   └── specs/
├── .github/workflows/       # SHA-pinned CI (lint, tsc, Node contract tests, cross-OS Python tests, wheel build)
├── Makefile                 # Unified local quality and demo entry point (`check`, `demo`, `serve`)
├── SUPPLY-CHAIN-SECURITY.md
├── AGENTS.md
├── CLAUDE.md                # @AGENTS.md
└── README.md
```

## Design Choices

1. **One ecosystem per top-level directory (`python/`, `typescript/`, planned `rust/`):**
   Each toolchain owns its manifest, lockfile, and 14-day cool-off policy cleanly.
   `typescript/` uses `pnpm-workspace.yaml` with one lockfile and one supply-chain
   policy across all JS/TS packages; a future `rust/` Cargo workspace will own its own
   `Cargo.lock` and `deny.toml`.
2. **Single source of truth for web assets:**
   `typescript/src/` holds `@vizz/web-kit`, `atlas.css`, `dossier.css`, `deps.css`, the
   Dossier plates and shell, the Dependency Workbench plates and shell (`deps_plates.js`,
   `deps_app.js`), and the Mathlib4 plates and shell.
   `python/src/vizz/_assets.py` loads `vizz/web/` when installed from a wheel (packaged
   via Hatchling `force-include`) and falls back to `typescript/src/` in editable
   repository checkouts—zero duplicated JS/CSS files in Git. Both offline HTML builds
   and `vizz serve` serve from this same asset boundary.
3. **Browserless contract parity:**
   Every interaction state machine, `PlateRegistry` lifecycle, and renderer (`VizDoc`,
   `VizCanvas`, `AtlasShell`, `PlateRegistry`, `CodeRiver`, `TooltipDock`,
   `CanvasMotion`, Dossier plates and app shell, Dependency Workbench plates and app
   shell, and `metabrowser-atlas`) runs browserlessly in Node under `node --test`
   against the exact production JavaScript shipped in HTML builds and wheels.
4. **First-class `explorations/` and `demos/`:**
   Rough visual spikes live in `explorations/` without polluting published packages or
   forcing premature abstractions. Once a prototype proves its value, it graduates into
   `typescript/` or `python/` with contract tests and design-system compliance.

## Architecture Highlights

- **Modular JS and native `fdu` graph:** Shared Canvas2D primitives (`VizCanvas`), OKLCH
  hover contrast, structured `TooltipSpec`, unified `AtlasShell` controllers
  (`dossier_app.js`, `deps_app.js`, and `mathlib4_app.js`), `PlateRegistry` 2-stage
  memoized rendering, and native `fdu` (`>= 0.8.0`) extraction.
- **Future native CLI / viewer (`rust/`, `apps/`):** Optional Rust CLI crate on
  crates.io and/or local live-viewer app wrapping the same `typescript/` visualization
  runtime.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
