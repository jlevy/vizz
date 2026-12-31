# vizz

Multi-scale Retina document rendering (**VizDoc**) and high-density Canvas2D
visualization atlases for whole software repositories and Lean 4 formalization trees,
powered by [`fdu`](https://github.com/jlevy/fdu) (`>= 0.8.0`).

`vizz` operates standalone on any local folder or Git repository and produces
zero-runtime-dependency offline HTML atlases alongside reusable browser/Node libraries
(`vizdoc.js`, `code_river.js`, `tooltip_dock.js`, `canvas_motion.js`), a runnable
`metabrowser` JavaScript plugin example, and a sandbox for new visual explorations and
demos.

## Quick Start

Requires Python 3.12+ (`uv 0.13.10+`) and Node.js 24+ (for JS contract tests).

```shell
make install
make demo                                                 # build dist/vizz-atlas.html
uv run --project python vizz atlas /path/to/any/repo --out dist/atlas.html
```

To build the six-plate `mathlib4` Code River and multi-granularity Lean 4 atlas against
any local `mathlib4` clone:

```shell
uv run --project python vizz mathlib /path/to/mathlib4 --out dist/mathlib4-atlas.html
```

Run the full verify-only local quality gate (matching CI: `uv lock --check`, Ruff format
and lint, strict BasedPyright, Node contract suites, and pytest):

```shell
make check
```

## Multi-Language Repository Layout

See [docs/architecture.md](docs/architecture.md) for the full multi-channel package
layout and roadmap.

| Path | Role |
| --- | --- |
| `python/` | PyPI package, Python library, and `vizz` CLI (`vizz atlas`, `vizz mathlib`, planned `vizz serve`), depending on `fdu >= 0.8.0` |
| `typescript/` | Standalone browser/Node libraries (`vizdoc`, `code_river`, `tooltip_dock`, `canvas_motion`), OKLCH `atlas.css`, 19 plates, and Node contract tests |
| `plugins/` | First-class host plugins (`plugins/metabrowser-vizdoc/`, planned `plugins/metabrowser-atlas/`) |
| `explorations/` | Low-friction sandbox for rough visual prototypes and new paradigms |
| `demos/` | Showcase recipes and demo entry points (`make demo`) |
| `docs/` | Design principles, VizDoc architecture spec, repo architecture, and plans |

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
