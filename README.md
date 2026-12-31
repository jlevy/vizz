# vizz

Multi-scale Retina document rendering (**VizDoc**) and high-density Canvas2D
visualization workbenches for whole software repositories and Lean 4 formalization
trees, powered by [`fdu`](https://github.com/jlevy/fdu) (`>= 0.8.0`).

`vizz` inspects any local folder or Git repository—either live over loopback HTTP with
on-demand file loading (`vizz serve`) or as a zero-dependency standalone offline HTML
dossier (`vizz build`)—alongside reusable browser/Node libraries (`@vizz/web-kit`),
first-class `metabrowser` plugins, and a six-plate Lean 4 Mathlib4 atlas.

## Quick Start

Requires Python 3.12+ (`uv 0.13.10+`) and Node.js 24+ (for JS contract tests).

```shell
make install
vizz serve .                                              # live God-View Dossier in your browser
vizz build . --out report.html                            # standalone offline HTML dossier
```

From a repository checkout with `uv` or `make`:

```shell
make serve                                                # serve this repo's live God-View Dossier
make demo                                                 # build dist/vizz-dossier.html
uv run --project python vizz build /path/to/repo --out dist/report.html
```

To build or serve the six-plate `mathlib4` Code River and multi-granularity Lean 4 atlas
against a local `mathlib4` clone:

```shell
uv run --project python vizz mathlib /path/to/mathlib4 --out dist/mathlib4-atlas.html
uv run --project python vizz serve /path/to/mathlib4 --mode mathlib
```

Run the full verify-only local quality gate (matching CI: `uv lock --check`, Ruff format
and lint, strict BasedPyright, `tsc --noEmit`, Node contract suites, and pytest):

```shell
make check
```

## Multi-Language Repository Layout

See [docs/architecture.md](docs/architecture.md) for the full multi-channel package
layout and roadmap.

| Path | Role |
| --- | --- |
| `python/` | PyPI package, Python library, and `vizz` CLI (`serve`, `build`, `extract`, `mathlib`, `fonts`), depending on `fdu >= 0.8.0` |
| `typescript/` | Standalone browser/Node libraries (`@vizz/web-kit`), OKLCH `atlas.css` and `dossier.css`, 17 Dossier plates, 6 Mathlib4 plates, and Node contract tests |
| `plugins/` | First-class host plugins (`plugins/metabrowser-atlas/` and `plugins/metabrowser-vizdoc/`) |
| `explorations/` | Low-friction sandbox for visual prototypes and example dossier overlays |
| `demos/` | Showcase recipes and demo entry points (`make demo`, `make serve`) |
| `docs/` | Design system, visual principles, VizDoc architecture spec, repo architecture, and plans |

## Design Principles and Specifications

- [Vizz Design System](docs/design-system.md): normative token specification,
  MetaBrowser inheritance and alias map, plugin host token contract, typography,
  control families, and Canvas2D visualization extensions.
- [Visual Design Principles](docs/design-principles.md): twelve design, interaction,
  typography, and performance invariants shared across MetaBrowser, `vizz`, and `fdu`.
- [VizDoc Architecture Specification](docs/architecture/vizdoc-architecture.md):
  standalone five-scale Retina document rendering (`vizdoc-ir/1`, physical-pixel
  `LodPolicy`, `SurfaceBudget`, `L0`–`L4` renderers, and `metabrowser` plugin contract).
- [Repository Architecture](docs/architecture.md): multi-language layout, artifact
  channels, and graduation workflow from `explorations/` to packages.
- [Supply-Chain Security](SUPPLY-CHAIN-SECURITY.md): 14-day dependency cool-off,
  locked installs, and SHA-pinned GitHub Actions.

## License

GNU Affero General Public License v3.0 or later ([LICENSE](LICENSE)).

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
