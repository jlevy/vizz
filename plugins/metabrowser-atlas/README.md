# Vizz Repository and Lean 4 Atlas Plugin for Metabrowser

First-class `metabrowser` plugin embedding `vizz` repository and Lean 4 visualizations
on `directory`, `repository`, and `folder` views.
It pairs a zero-dependency ES2020 browser adapter (`index.js` and `styles.css`) with a
strictly typed Python sidekick (`sidekick.py`) backed by `vizz` and `fdu`.

## Layout and Installation

Copy the six flat runtime scripts declared in `plugin.toml` (`extra_scripts`) from
`typescript/src/` beside `plugin.toml` when installing into a `metabrowser` plugins
directory:

```text
metabrowser-atlas/
├── plugin.toml        # Manifest declaring extra_scripts, requires = ["vizdoc"], views, and data hooks
├── index.js           # ES module registering mb.registerView(..., "vizz-atlas") and exporting view helpers
├── styles.css         # Scoped .mb-vizz-atlas-* styles bound to metabrowser CSS custom properties
├── sidekick.py        # Strictly typed Python sidekick for dataset generation and safe file reads
├── vizdoc.js          # Copied verbatim from typescript/src/vizdoc.js
├── viz_canvas.js      # Copied verbatim from typescript/src/viz_canvas.js
├── tooltip_dock.js    # Copied verbatim from typescript/src/tooltip_dock.js
├── canvas_motion.js   # Copied verbatim from typescript/src/canvas_motion.js
├── atlas_shell.js     # Copied verbatim from typescript/src/atlas_shell.js
└── code_river.js      # Copied verbatim from typescript/src/code_river.js
```

Use `sidekick.verify_manifest_assets(plugin_dir)` to confirm that every declared script
in `plugin.toml` resolves inside `typescript/src/` (or a wheel’s `vizz/web/` directory).

## Staged-Handoff Lifecycle Contract

`registerVizzAtlasPlugin(mb)` registers `"vizz-atlas"` on `"directory"`, `"repository"`,
and `"folder"` kinds and returns a handle `{ ready, cancelPending(), dispose() }` from
`render(container, ctx)`:

- **Non-destructive cancellation (`cancelPending()`):** Aborts in-flight dataset or file
  requests, cancels pending animation frames and timers, halts `CanvasMotion`
  cross-dissolves, and stops `VizDoc` tile prefetch without removing or clearing DOM.
- **Sibling-safe disposal (`dispose()`):** Idempotently runs `cancelPending()`, removes
  all DOM listeners, disposes owned `VizDoc`, `AtlasShell`, and `CanvasMotion`
  resources (zeroing GPU backing stores), and removes only its own root element so
  incoming replacement views mounted during staged handoff stay intact.
- **Verbatim path identity:** Preserves `ctx.path` and file content keys unchanged
  (including `%25` and `%5C` escaped identities).
- **Safe rendering:** Sets untrusted names, paths, and status messages through
  `textContent`, validates all CSS colors against a strict allowlist, and delegates
  hover tooltips to `VizCanvas.renderTooltipSpec`.

## Python Sidekick API

`sidekick.py` exposes three functions for installed `metabrowser` entry-point routes:

- **`build_directory_atlas_payload(root_dir, *, use_fdu=True)`:** Runs
  `vizz.extract_fdu_graph.extract_all` and `vizz.atlas_data.build_all` inside an
  ephemeral `TemporaryDirectory` (leaving `root_dir` untouched) and returns a bounded,
  JSON-serializable payload containing `overview`, `stats`, `datasets`, and
  `allowedFiles`.
- **`read_plugin_file(root_dir, rel_path, *, allowed_files, max_bytes=2097152)`:**
  Reuses `vizz.serve` path validation and TOCTOU-free `dir_fd` + `O_NOFOLLOW` opens to
  reject `.git` paths, traversal, symlinks, non-indexed files, binary NUL bytes, and
  files exceeding `max_bytes` without exposing local absolute paths in error messages.
- **`manifest_assets(plugin_dir)`:** Parses `plugin.toml` with `tomllib` and validates
  flat asset names before returning the ordered external asset list.

See [design-principles.md](../../docs/design-principles.md) and
[vizdoc-architecture.md](../../docs/architecture/vizdoc-architecture.md) for the visual
and multi-scale rendering specifications.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
