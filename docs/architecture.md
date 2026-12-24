# Repository Architecture

`vizz` is a multi-language visualization repository designed to work seamlessly in four
modes:

1. **CLI + static HTML export (`python/`):** `vizz atlas <path>` and
   `vizz mathlib <path>` emit zero-dependency offline HTML atlases powered by
   `fdu >= 0.8.0`.
2. **Quick local live server (`python/`, planned `vizz serve <path>`):** spin up a
   lightweight local HTTP server from the CLI and open interactive visualizations
   directly in the user’s browser with on-demand file loading.
3. **Reusable web/TS libraries (`typescript/`):** zero-runtime-dependency `VizDoc`,
   `CodeRiver`, `TooltipDock`, `CanvasMotion`, OKLCH tokens, and plate renderers for
   browsers, Node, and npm.
4. **Host plugins (`plugins/`):** first-class `metabrowser` plugins—both JavaScript-only
   views (`plugins/metabrowser-vizdoc/`) and future Python-sidekick atlas plugins
   (`plugins/metabrowser-atlas/`).

Alongside those shipping surfaces, `explorations/` gives rough visual prototypes a
low-friction sandbox, and `demos/` provides runnable showcase recipes (`make demo`).

As the project matures, `vizz` can publish independent artifacts across multiple
channels (**npm**, **PyPI**, `metabrowser` plugins, and potentially **crates.io** for a
native Rust CLI or **apps/** for a native wrapper) without manifest or lockfile
collisions.

## Multi-Language Directory Layout

```text
vizz/
├── python/                  # PyPI package, CLI (`vizz atlas`, planned `vizz serve`), & Python library
│   ├── pyproject.toml       # vizz CLI + wheel bundling of typescript/src assets, depends on fdu>=0.8.0
│   ├── uv.toml              # Single source of truth for uv required-version & 14-day cool-off
│   ├── uv.lock
│   ├── README.md            # Self-contained PyPI package README
│   ├── LICENSE
│   ├── src/vizz/
│   └── tests/
├── typescript/              # Browser / Node JS & TS libraries, 19 plates, OKLCH CSS tokens
│   ├── README.md
│   ├── src/                 # vizdoc.js/.mjs/.d.ts, code_river.js, tooltip_dock.js, canvas_motion.js,
│   │                        # atlas.css, plates, app shells
│   └── tests/               # Browserless Node --test contract suites (49+ tests) & fixtures
├── plugins/                 # First-class host plugins (metabrowser-vizdoc, planned metabrowser-atlas)
├── explorations/            # Low-friction sandbox for rough prototypes, spikes, and new visual paradigms
├── demos/                   # Showcase scripts & targets for building live demo atlases into dist/
├── docs/                    # Shared visual design principles, architecture specs, and delivery plans
│   ├── architecture.md
│   ├── design-principles.md
│   ├── architecture/vizdoc-architecture.md
│   └── specs/plan-2026-12-23-vizdoc-multiscale-document-rendering.md
├── .github/workflows/       # SHA-pinned CI (lint, Node contract tests, cross-OS Python tests, wheel build)
├── Makefile                 # Unified local quality & demo entry point (`python-*`, `ts-*`, `demo`)
├── SUPPLY-CHAIN-SECURITY.md
├── AGENTS.md
├── CLAUDE.md                # @AGENTS.md
└── README.md
```

## Design Choices

1. **One ecosystem per top-level directory (`python/`, `typescript/`, planned `rust/`):**
   Each toolchain owns its manifest, lockfile, and 14-day cool-off policy cleanly.
   When `typescript/` grows into multiple npm packages (for example `@vizz/vizdoc` and
   `@vizz/atlas`), a `pnpm-workspace.yaml` inside `typescript/` shares one lockfile and
   one supply-chain policy across all JS/TS packages; similarly, a future `rust/` Cargo
   workspace owns one `Cargo.lock` and `deny.toml` across crates.
2. **Single source of truth for web assets:**
   `typescript/src/` is the canonical location for `vizdoc.js`, `code_river.js`,
   `tooltip_dock.js`, `canvas_motion.js`, `atlas.css`, and the visualization plates.
   `python/src/vizz/_assets.py` loads `vizz/web/` when installed from a wheel (packaged
   via Hatchling `force-include`) and falls back to `typescript/src/` in editable
   repository checkouts—zero duplicated JS/CSS files in Git. Both offline HTML exports
   and the planned `vizz serve` local server serve from this same asset boundary.
3. **Browserless contract parity (borrowed from `metabrowser`):**
   Every interaction state machine and renderer (`VizDoc`, `CodeRiver`, `TooltipDock`,
   `CanvasMotion`) runs browserlessly in Node under `node --test` against the exact
   production JavaScript shipped in the HTML atlases.
4. **First-class `explorations/` and `demos/`:**
   Rough visual spikes live in `explorations/` without polluting published packages or
   forcing premature abstractions. Once a prototype proves its value, it graduates into
   `typescript/` or `python/` with contract tests and design-system compliance.

## Planned Evolution

- **Phase 2 (Modular JS & Native `fdu` Graph):** Shared Canvas2D primitives, OKLCH hover
  contrast, structured `TooltipSpec`, unified app shell (`atlas_app.js` +
  `mathlib4_app.js`), and native `fdu.prepare_graph()` (`fdu.graph/1`) integration.
- **Phase 3 (Publishable Multi-Channel Packages):** Strict TypeScript/ESM decomposition
  under `typescript/` with `esbuild` dual ESM/IIFE/Metabrowser outputs, pluggable plate
  registry + repo profiles, and consolidated Python pipeline + local live server.
- **Future Native CLI / Viewer (`rust/`, `apps/`):** Optional Rust CLI crate on
  crates.io and/or local live-viewer app wrapping the same `typescript/` visualization
  runtime.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
