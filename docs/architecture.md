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

## Dependency Extraction, Fallbacks, and Limitations

The dependency subsystem (`python/src/vizz/deps/`) inspects repositories with zero
subprocesses by default (`use_cargo_metadata=False`, `use_local_git=False`) and never
executes untrusted install or build scripts (`setup.py`, `postinstall`, `build.rs`, or
`lakefile.lean`).

### Extraction Pipeline

1. **Discovery:** `walk.py` walks non-symlinked directories up to `max_depth=4` with
   zero subprocesses, precompiling root and nested `.gitignore` files plus
   `.git/info/exclude` to prune ignored trees (such as `attic/`, `target/`,
   `node_modules/`, `.venv/`, and `.lake/`) before descending.
2. **Lockfile and manifest parsing:** Lockfiles provide the resolved graph topology,
   paired with sibling manifests for exact scope separation (`runtime`, `dev`, `build`,
   `optional`, `peer`).
   Supported lockfiles are `Cargo.lock` (parsed statically from `Cargo.lock` and
   `Cargo.toml` by default; pass opt-in `--cargo-metadata` on `vizz deps` for trusted
   repositories to invoke `cargo metadata --locked --offline`), `uv.lock`, `poetry.lock`,
   `pdm.lock`, `pnpm-lock.yaml` (v6, v9, and v10 multi-document YAML via stdlib
   `yaml_subset.py`), `package-lock.json` (v2 and v3), `bun.lock`, `yarn.lock` (v1
   Classic and Berry), and `lake-manifest.json` (v5–v7 and semver `1.0.0`–`1.3.0`,
   paired with `lakefile.toml`, `lakefile.lean`, and `lean-toolchain`; local
   `.lake/packages` Git timestamp reads require opt-in `--local-git` on `vizz deps` for
   trusted repositories).
   Nodes from multiple lockfiles merge by canonical PURL (`pkg:cargo/…`, `pkg:pypi/…`,
   `pkg:npm/…`, `pkg:github/<owner>/<repo>@<rev>[#<subDir>]`).
3. **Cache and two-tier enrichment:** Metadata and advisories cache atomically under
   `~/.cache/vizz/deps` (override with `VIZZ_DEPS_CACHE_DIR` or `--cache-dir`), with
   lazy directory initialization so offline reads never write to disk.
   Default Tier-1 enrichment queries batched `api.deps.dev` (`versionbatch` and
   `projectbatch`), `api.osv.dev` (`querybatch` by PURL, or by commit SHA for Lean 4),
   and Reservoir static `/index/` JSON through a per-host token-bucket TLS keep-alive
   pool that blocks `https` downgrades, blocks non-public redirect targets, and strips
   `Authorization` and `Cookie` headers on cross-origin redirects.
   Opt-in Tier-2 flags (`--sizes`, `--check-updates`, `--check-yanked`) use conditional
   `ETag` requests (`304 Not Modified`) against Cargo Sparse Index, npm, Reservoir, and
   PyPI wheel metadata (with a 4 MiB-capped HTTP `Range` ZIP fallback).
4. **Local graph analytics:** Computes five-scope reachability, BFS depth,
   dominator-based exclusive drop subtrees, duplicate versions, peer-dependency splits,
   Tarjan SCC cycles, license summaries, and 14-day release cool-off audits (including
   auto-discovered exemptions from `uv.toml`, `pyproject.toml`, `deny.toml`, and
   `pnpm-workspace.yaml`).

### Dependency Workbench and Band 08 Views

Both the standalone Dependency Workbench (`vizz deps build` and `vizz deps serve`) and
Dossier **Band 08 · Supply Chain** (`--deps`) mount `deps_app.js` against the seven
Canvas2D plates registered by `deps_plates.js` (`deps_flow` plus six secondary plates)
with at most two live canvases:

- **Left-to-Right Transitive Dependency Flow Graph (`deps_flow`, hero view):** Plots
  workspace roots (`Workspace`) through direct dependencies (`Direct`) to transitive
  leaves (`Depth 2..N`) across parallel ecosystem swimlanes with five-sweep barycenter
  column ordering and reachability-preserving transitive edge reduction (`Reduced` or
  `All Edges`). Nodes default to a six-stop perceptual OKLCH release-age temperature
  scale (`<14d` cool-off, `14d–3mo`, `3mo–2y`, `2y–5y`, `>5y`, and distinct `Unknown`),
  switchable to `Scope`, `Risk`, `License`, or `Eco`. Density toggles between `Fit`
  (strata micro-bars with non-overlapping priority callouts in dense columns) and
  `Expanded` (full labeled pills for every package). Hovering any node highlights its
  root-to-leaf hourglass cone (upstream ancestors, downstream descendants, and a ruler
  summary badge) without clicking; clicking pins the package into an integrated
  two-column reverse-path inspector showing drop savings, advisories, and shortest paths
  from workspace roots.
- **Single secondary lens switcher:** Below the hero graph and unified filter bar
  (ecosystem, `All Scopes | Runtime Only` presets, individual scopes, risk filters, and
  text search), a single segmented switcher mounts one secondary lens at a time:
  `Mass Treemap`, `Coupling Matrix`, `Age & Risk Terrain`, `Radial Rings`, or
  `Tree & Paths`. Switching lenses disposes the prior secondary renderer so at most two
  canvases (`deps_flow` plus one active plate lens, or `deps_flow` alone when
  `Tree & Paths` is active) stay live.

### Graceful Fallbacks

- **No lockfiles present:** When no supported lockfiles exist, `extract_deps` skips
  network calls, emits a non-fatal warning (listing any unlocked manifests such as
  `pyproject.toml`, `requirements.txt`, `package.json`, `Cargo.toml`, or `lakefile.*`),
  and returns an empty `vizz.deps/1` graph.
  `vizz deps audit` exits `0` cleanly when no lockfiles exist, and the standalone
  workbench and Dossier Band 08 render that fallback message instead of failing.
- **Fail-closed audits:** When lockfiles are present, `vizz deps audit` fails closed
  (exiting `1`) if any lockfile fails to parse or if required OSV advisory or
  release-age cool-off checks are incomplete (for instance, in `--offline` mode with a
  cold cache or after a network failure), unless `--allow-incomplete` is passed.
- **Offline, Dossier flags, and opt-in toolchains:** Passing `--offline` on `vizz deps`
  (or `--deps-offline` on `vizz serve`, `vizz build`, and `vizz extract`) reads
  lockfiles and the local cache with zero network requests and zero cache writes.
  On `vizz build`, `vizz extract`, and `vizz serve`, `--deps-offline` and
  `--deps-cache-dir` require `--deps`, and Dossier `--deps` always keeps
  `use_cargo_metadata=False` and `use_local_git=False`.
  When opt-in `--cargo-metadata` is enabled on `vizz deps` and `cargo` is missing or
  `$CARGO_HOME` is cold, Rust falls back to static `Cargo.lock` and `Cargo.toml`
  parsing with a non-fatal warning.
  When `.lake/packages/` is absent, Lean 4 falls back to pinned 40-hex-SHA
  `raw.githubusercontent.com` manifest fetches (or flat manifest nodes offline).
- **Parse or lookup errors:** A malformed lockfile records a warning and skips that
  file without aborting sibling ecosystems; unindexed or private packages stay in the
  graph topology without public metadata.

### Scope and Limitations

- **Lockfiles required for local repos:** Unlocked manifests (`requirements.txt`, bare
  `pyproject.toml`, or bare `package.json` without a lockfile) are intentionally not
  auto-resolved locally.
  Use `vizz deps explore <cargo|pypi|npm|lean>:<pkg>` to inspect a single remote
  package without a local lockfile.
- **Rust static parsing precision:** By default (`--no-cargo-metadata`), static
  `Cargo.lock` and `Cargo.toml` parsing preserves the crate graph and direct scopes
  with zero subprocesses, without recovering transitive `build`, `proc-macro`, or
  `cfg(...)` edge metadata for external crates; pass `--cargo-metadata` on trusted
  repositories with a warm `$CARGO_HOME` when those transitive fields are needed.
- **Lean 4 private repositories:** Without a local `.lake/packages/` checkout,
  transitive manifest fetches only reach public GitHub repositories.
- **Private registries:** Requests are intentionally unauthenticated; private packages
  appear in dependency trees and topology plates without public `deps.dev` or OSV
  enrichment.
- **Discovery depth and submodules:** Lockfile discovery stops at `max_depth=4` and
  includes tracked Git submodules unless excluded by `.gitignore`.
- **Upstream metadata lag:** `deps.dev` can lag brand-new PyPI or Cargo releases by
  hours to days; release cool-off checks use lockfile upload timestamps when present
  (as in `uv.lock`) and otherwise rely on `deps.dev` timestamps once indexed.
- **Parser maturity:** `Cargo.lock`, `uv.lock`, `pnpm-lock.yaml`, `package-lock.json`,
  and `lake-manifest.json` are verified against live multi-package repositories;
  `bun.lock`, `yarn.lock`, `poetry.lock`, `pdm.lock`, Tier-2 registry flags, and
  `vizz deps explore` are verified by unit and contract fixtures with narrower field
  exposure so far.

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
