# Demos

`demos/` holds runnable demo recipes and showcase entry points for everything built in
`vizz`. Generated HTML files land in the gitignored `dist/` directory.

## Quick Demos

Build and open an interactive 13-plate atlas of the `vizz` repository itself:

```shell
make demo
open dist/vizz-atlas.html
```

Visualize any local repository or folder (`.gitignore`-aware via `fdu >= 0.8.0`):

```shell
uv run --project python vizz atlas /path/to/any/repo --out dist/repo-atlas.html
```

Build the 6-plate Mathlib4 Code River and Multi-Granularity Lean 4 atlas from a local
checkout (or pre-extracted JSON):

```shell
uv run --project python vizz mathlib /path/to/mathlib4 --out dist/mathlib4-atlas.html
```

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
