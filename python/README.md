# `vizz` (Python Package and CLI)

Python CLI, live loopback HTTP server, and standalone offline HTML dossier builder for
[`vizz`](https://github.com/jlevy/vizz), powered by [`fdu`](https://github.com/jlevy/fdu)
(`>= 0.8.0`).

## Usage

```shell
vizz serve .                                              # live God-View Dossier in your browser
vizz build . --out report.html                            # standalone offline HTML dossier
vizz extract . --out dossier.json                         # vizz.dossier/2 JSON payload
vizz mathlib /path/to/mathlib4 --out dist/mathlib4.html   # 6-plate Lean 4 atlas
vizz fonts list                                           # manage offline Fontset/v1 cache
```

Pass `--deps` to `vizz serve`, `vizz build`, or `vizz extract` to embed `externalDeps`
(`vizz.deps/1`) and mount **Band 08 · Supply Chain** inside the God-View Dossier.
Without `--deps`, dossier extraction and builds stay offline.
Add `--deps-offline` or `--deps-cache-dir` alongside `--deps` to read only lockfiles
and a chosen local dependency cache with zero network requests (both flags require
`--deps`).
Dossier `--deps` always runs with zero subprocesses (`use_cargo_metadata=False`,
`use_local_git=False`).

## Dependency Graph Commands

`vizz deps` extracts, enriches, caches, audits, exports, and visualizes dependency
graphs across Rust (Cargo), Python (`uv`, Poetry, PDM), Node (`pnpm`, `npm`, Yarn, Bun),
and Lean 4 (Lake, Reservoir) with zero subprocesses by default (no untrusted install or
build scripts, and no `cargo metadata` or `git show` calls unless you opt in on trusted
repositories via `--cargo-metadata` or `--local-git`):

```shell
vizz deps extract . --out deps.json --export vizz         # vizz.deps/1, cyclonedx, or spdx JSON
vizz deps build . --out dist/deps.html                    # standalone offline HTML workbench
vizz deps serve .                                         # live loopback workbench with OSV refresh
vizz deps explore cargo:clap                              # inspect remote cargo, pypi, npm, or lean pkg
vizz deps audit . --fail-on high --fail-on-cool-off       # fail-closed advisory and cool-off policy gate
vizz deps cache status                                    # inspect, prune, or clear local deps cache
```

`vizz deps build`, `vizz deps serve`, and Dossier **Band 08 · Supply Chain** render a
**Left-to-Right Transitive Dependency Flow Graph** hero view (depth columns from
workspace roots to transitive leaves, ecosystem swimlanes, five-sweep barycenter
ordering, transitive edge reduction, `Fit | Expanded` density, six-stop perceptual
OKLCH release-age coloring by default, zero-click hover root-to-leaf cones, and a
click-to-pin reverse-path inspector) paired with a single secondary lens switcher
(`Mass Treemap`, `Coupling Matrix`, `Age & Risk Terrain`, `Radial Rings`, and
`Tree & Paths`).

Local extraction reads committed lockfiles (`Cargo.lock`, `uv.lock`, `poetry.lock`,
`pdm.lock`, `pnpm-lock.yaml`, `package-lock.json`, `bun.lock`, `yarn.lock`,
`lake-manifest.json`) while pruning `.gitignore`-excluded directories up to depth 4.
Rust parses `Cargo.lock` and `Cargo.toml` statically by default; if opt-in
`--cargo-metadata` is passed on a host without `cargo` or a warm `$CARGO_HOME`, it
falls back to static parsing with a warning.
If a directory has no supported lockfiles, `vizz` falls back cleanly to an empty graph
with a non-fatal warning (listing any unlocked manifests such as `pyproject.toml`,
`requirements.txt`, or `package.json`), makes zero network requests, and exits `0` on
`vizz deps audit`.
When lockfiles are present, `vizz deps audit` fails closed (exiting `1`) if lockfile
parsing fails or required OSV or release-age enrichment is incomplete, unless
`--allow-incomplete` is passed.
Private registries remain unauthenticated topology-only nodes.

## Local Development

Run from the repository root:

```shell
make install        # sync python/.venv from python/uv.lock
make python-check   # uv lock --check, ruff format/lint, basedpyright, pytest
make check          # run both Python and TypeScript/Node checks
```

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
