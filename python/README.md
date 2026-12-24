# `vizz` (Python Package and CLI)

Python CLI and offline HTML atlas builder for [`vizz`](https://github.com/jlevy/vizz),
powered by [`fdu`](https://github.com/jlevy/fdu) (`>= 0.8.0`).

## Usage

```shell
uv run --project python vizz atlas /path/to/any/repo --out dist/atlas.html
uv run --project python vizz mathlib /path/to/mathlib4 --out dist/mathlib4-atlas.html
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
