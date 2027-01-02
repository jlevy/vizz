# vizz

Multi-scale Retina document rendering (**VizDoc**) and a unified 22-view Canvas2D
orientation workbench for inspecting any software repository or Lean 4 formalization
tree, powered by [`fdu`](https://github.com/jlevy/fdu) (`>= 0.8.0`).

`vizz` inspects any local folder or Git repository with one workflow—live over loopback
HTTP with on-demand `/api/file` loading and live fontset switching (`vizz serve`), or as
a zero-dependency standalone offline HTML file (`vizz build`)—alongside reusable
browser/Node libraries (`@vizz/web-kit`), first-class `metabrowser` host plugins, and a
six-plate Lean 4 Mathlib4 atlas.

## Quick Start

Requires Python 3.12+ (`uv 0.13.10+`) and Node.js 24+ (for JS contract tests).

```shell
make install
vizz serve .                                              # live God-View Dossier in your browser
vizz build . --out report.html                            # standalone offline HTML dossier
```

From a repository checkout with `make` or `uv`:

```shell
make serve                                                # serve this repo's live God-View Dossier
make demo                                                 # build dist/vizz-dossier.html
uv run --project python vizz serve /path/to/repo          # inspect any local repo live
uv run --project python vizz build /path/to/repo --out dist/report.html
```

CLI commands:

| Command | Purpose |
| --- | --- |
| `vizz serve [path]` | Launch loopback HTTP server for the live God-View Dossier (`--overlay`, `--github`, `--deps`, `--fontset`, `--mode mathlib`) |
| `vizz build [path]` | Build a self-contained offline HTML dossier (alias: `vizz dossier`; `--out`, `--overlay`, `--github`, `--deps`, `--content-mode`) |
| `vizz extract [path]` | Emit `vizz.dossier/2` JSON (`--format dossier`, default, with optional `--deps`) or `fdu.graph/1` fixtures (`--format graph`) |
| `vizz deps <subcmd>` | Extract, build, serve, explore, cache, or audit cross-ecosystem dependency graphs (`extract`, `build`, `serve`, `explore`, `cache`, `audit`) across Rust (Cargo), Python (`uv`, Poetry, PDM), Node (`pnpm`, `npm`, Yarn, Bun), and Lean 4 (Lake, Reservoir) |
| `vizz mathlib [repo]` | Build the six-plate Lean 4 Mathlib4 Code River and multi-granularity atlas |
| `vizz fonts <subcmd>` | List, inspect, or pull offline `Fontset/v1` caches (`vizz fonts pull public`) |

Run the full verify-only local quality gate (matching CI: `uv lock --check`, Ruff format
and lint, strict BasedPyright, `tsc --noEmit`, Node contract suites, and pytest):

```shell
make check
```

## What the God-View Workbench Covers

Opening `vizz serve .` or a standalone HTML report built by `vizz build .` presents a
left **Atlas Directory** (`Default`, `All`, `Min` presets; 9 views open by default, 22
total) organized into seven analytical bands:

1. **Population and Evolution:** Tracked vs. ignored population overview, semantic `fdu`
   Lines of Code breakdown, unified flagship **CodeRiver** (`Categories`, `Languages`,
   `Modules`, `Churn Δ`, `PR Kinds`, `Import Depth` with pull-request merge lines and
   file-lineage trails), drillable folder treemap, and file-age freshness strip.
2. **System Boundaries:** Proportional package blueprint with cross-package seams,
   directed `N×N` coupling matrix, and component signal backplane.
3. **Complexity and Review Lens:** Density-contour scatter terrain (`Mass (LOC)`,
   `Churn`, `Depth` against coupling) paired with unevenly distributed review sidenotes,
   interactive cycle inspector, geological tectonics cross-section, and subsystem
   small-multiples X-ray.
4. **Anatomy:** Codebase contact sheet with click-a-bay zoom and legible symbol maps,
   karyotype genome tracks, and five-ring radial tree-of-code.
5. **Gravity and Blast Radius:** Bow-tie core-periphery topology with transitive impact
   highlighting, watershed dependency basin, four-axis hive plot, and vertebral spine.
6. **Evolution Activity:** Recent commits with inline diffs, open PRs and stacks,
   synchronized subsystem mini-rivers, and temporal evolution chronicle enclaves.
7. **Documentation and Source Reader:** Rendered `README.md` with table of contents,
   folded-paper documentation contact strip, `⌘K` instant search across files, symbols,
   headings, commits, and PRs, and a full-height synchronized **Source Reader** backed
   by `VizDoc`.

Passing opt-in `--deps` to `vizz serve`, `vizz build`, or `vizz extract` adds
**Band 08 · Supply Chain**, sharing the same workbench as `vizz deps build` and
`vizz deps serve`.
The hero view is a **Left-to-Right Transitive Dependency Flow Graph** with topological
depth columns (`Workspace`, `Direct`, `Depth 2..N`), parallel ecosystem swimlanes,
five-sweep barycenter ordering, reachability-preserving transitive edge reduction,
`Fit | Expanded` density, a six-stop perceptual OKLCH release-age color scale by
default, zero-click hover root-to-leaf cones, and a click-to-pin reverse-path
inspector.
Beneath the hero graph, a single secondary lens switcher mounts one analytical view at
a time (`Mass Treemap`, `Coupling Matrix`, `Age & Risk Terrain`, `Radial Rings`, or
`Tree & Paths`), alongside license summaries, cool-off tracking, and OSV advisory
inspection.
Pass `--deps-offline` or `--deps-cache-dir` alongside `--deps` to read only lockfiles
and a chosen local cache without network calls—both flags require `--deps`.
Dependency extraction is lockfile-first and zero-subprocess by default (`vizz` executes
no untrusted install or build scripts and invokes neither `cargo metadata` nor
`git show` unless you explicitly opt in on trusted repositories via `--cargo-metadata`
or `--local-git` on `vizz deps`).
If supported lockfiles exist, `vizz` parses them and enriches cached metadata from
`deps.dev`, `osv.dev`, and Reservoir; if no lockfiles exist, `vizz` falls back to an
empty graph with a non-fatal warning naming any unlocked manifests found.
`vizz deps audit` fails closed (exiting `1`) when lockfile parsing fails or required
OSV or release-age checks are incomplete unless `--allow-incomplete` is passed, while
still exiting `0` when no lockfiles exist.
See [Dependency Extraction, Fallbacks, and Limitations](docs/architecture.md#dependency-extraction-fallbacks-and-limitations)
for parser coverage, offline fallbacks, and ecosystem constraints.

## Multi-Language Repository Layout

See [docs/architecture.md](docs/architecture.md) for the full multi-channel package
layout and roadmap.

| Path | Role |
| --- | --- |
| `python/` | PyPI package, Python library, and `vizz` CLI (`serve`, `build`, `extract`, `deps`, `mathlib`, `fonts`), depending on `fdu >= 0.8.0` |
| `typescript/` | Standalone browser/Node libraries (`@vizz/web-kit`), OKLCH stylesheets (`atlas.css`, `dossier.css`, `deps.css`), 17 Dossier plates, 7 dependency plates, 6 Mathlib4 plates, and Node contract tests |
| `plugins/` | First-class host plugins (`plugins/metabrowser-atlas/` and `plugins/metabrowser-vizdoc/`) |
| `explorations/` | Low-friction sandbox for visual prototypes and example dossier overlays |
| `demos/` | Showcase recipes and demo entry points (`make demo`, `make serve`) |
| `docs/` | Design system, visual principles, VizDoc architecture spec, repo architecture, research briefs, and plans |

## Design Principles and Specifications

- [Vizz Design System](docs/design-system.md): normative token specification,
  MetaBrowser inheritance and alias map, plugin host token contract, typography,
  control families, and Canvas2D visualization extensions.
- [Visual Design Principles](docs/design-principles.md): twelve design, interaction,
  typography, and performance invariants shared across MetaBrowser, `vizz`, and `fdu`.
- [VizDoc Architecture Specification](docs/architecture/vizdoc-architecture.md):
  standalone five-scale Retina document rendering (`vizdoc-ir/1`, physical-pixel
  `LodPolicy`, `SurfaceBudget`, `L0`–`L4` renderers, and `metabrowser` plugin contract).
- [Cross-Ecosystem Dependency Plan](docs/specs/plan-2026-12-31-cross-ecosystem-dependency-visualization.md):
  `vizz.deps/1` schema, lockfile extractors, rate-limited cache and enrichment pipeline,
  CycloneDX and SPDX export, and interactive workbench design.
- [Cross-Ecosystem Dependency Research](docs/research/research-2026-12-31-dependency-graph-ecosystems.md):
  empirical lockfile, registry API, pagination, and Lean 4 Reservoir measurements
  backing the dependency subsystem.
- [Repository Architecture](docs/architecture.md): multi-language layout, artifact
  channels, and graduation workflow from `explorations/` to packages.
- [Supply-Chain Security](SUPPLY-CHAIN-SECURITY.md): 14-day dependency cool-off,
  locked installs, and SHA-pinned GitHub Actions.

## License

GNU Affero General Public License v3.0 or later ([LICENSE](LICENSE)).

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
