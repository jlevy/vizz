# Demos

`demos/` holds runnable demo recipes and showcase entry points for everything built in
`vizz`. Generated HTML files land in the gitignored `dist/` directory.

## Quick Demos

Serve the live 22-view God-View Repository Orientation Dossier for `vizz` itself, or
build it into a standalone offline HTML file:

```shell
make serve
make demo
open dist/vizz-dossier.html
```

Inspect any local repository or folder (`.gitignore`-aware via `fdu >= 0.8.0`):

```shell
uv run --project python vizz serve /path/to/any/repo
uv run --project python vizz build /path/to/any/repo --out dist/report.html
```

Build or serve the 6-plate Mathlib4 Code River and Multi-Granularity Lean 4 atlas from
a local checkout (or pre-extracted JSON):

```shell
uv run --project python vizz mathlib /path/to/mathlib4 --out dist/mathlib4-atlas.html
uv run --project python vizz serve /path/to/mathlib4 --mode mathlib
```

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
