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
Add `--deps-offline` alongside `--deps` to read only lockfiles and the local dependency
cache with zero network requests.

## Dependency Graph Commands

`vizz deps` extracts, enriches, caches, audits, exports, and visualizes dependency
graphs across Rust (Cargo), Python (`uv`, Poetry, PDM), Node (`pnpm`, `npm`, Yarn, Bun),
and Lean 4 (Lake, Reservoir) without executing untrusted install or build scripts:

```shell
vizz deps extract . --out deps.json --export vizz         # vizz.deps/1, cyclonedx, or spdx JSON
vizz deps build . --out dist/deps.html                    # standalone offline HTML workbench
vizz deps serve .                                         # live loopback workbench with OSV refresh
vizz deps explore cargo:clap                              # inspect remote cargo, pypi, npm, or lean pkg
vizz deps audit . --fail-on high --fail-on-cool-off       # advisory and release cool-off policy gate
vizz deps cache status                                    # inspect, prune, or clear local deps cache
```

Local extraction reads committed lockfiles (`Cargo.lock`, `uv.lock`, `poetry.lock`,
`pdm.lock`, `pnpm-lock.yaml`, `package-lock.json`, `bun.lock`, `yarn.lock`,
`lake-manifest.json`) while pruning `.gitignore`-excluded directories up to depth 4.
If a directory has no supported lockfiles, `vizz` falls back cleanly to an empty graph
with a non-fatal warning (listing any unlocked manifests such as `pyproject.toml`,
`requirements.txt`, or `package.json`) and makes zero network requests.
When `cargo` or a warm `$CARGO_HOME` is unavailable, Rust falls back to static
`Cargo.lock` parsing; private registries remain unauthenticated topology-only nodes.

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
