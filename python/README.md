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
