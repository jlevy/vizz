# Vizz Repository and Lean 4 Atlas Plugin for Metabrowser

First-class `metabrowser` plugin embedding `vizz` repository and Lean 4 visualizations
on `directory`, `repository`, and `folder` views.
It pairs a zero-dependency ES2020 browser adapter (`index.js` and `styles.css`) with a
strictly typed Python sidekick (`sidekick.py`) backed by `vizz` and `fdu`.

## Layout and Installation

This plugin uses the **standalone `extra_scripts` bundling model** (it does not declare
`requires = ["vizdoc"]`), so it installs cleanly on its own without requiring a separate
`vizdoc` plugin and avoids executing `vizdoc.js` twice when both plugins are installed.

Copy the six flat runtime scripts declared in `plugin.toml` (`extra_scripts`) from
`typescript/src/` beside `plugin.toml` when installing into a `metabrowser` plugins
directory:

```text
metabrowser-atlas/
├── plugin.toml        # Manifest declaring standalone extra_scripts, views, and data hooks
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
in `plugin.toml` is a regular, non-symlinked file contained inside `typescript/src/` (or
a wheel’s `vizz/web/` directory).

## Staged-Handoff Lifecycle Contract

`registerVizzAtlasPlugin(mb)` registers `"vizz-atlas"` on `"directory"`, `"repository"`,
and `"folder"` kinds and returns a handle `{ ready, cancelPending(), dispose() }` from
`render(container, ctx)`:

- **Sibling-safe mounting before `ready`:** Appends its own root element into
  `container` without calling `replaceChildren` on the host container, keeping any
  outgoing sibling view intact and visible until the async dataset load completes.
- **Non-destructive cancellation (`cancelPending()`):** Aborts all in-flight dataset and
  file requests (including `fileApiBase` live fetches), clears in-flight loader caches,
  cancels pending animation frames and timers, halts `CanvasMotion` cross-dissolves,
  blocks post-cancel timers/interactions, and stops `VizDoc` tile prefetch without
  removing or clearing DOM.
- **Sibling-safe disposal (`dispose()`):** Idempotently runs `cancelPending()`, removes
  all DOM listeners, disposes owned `VizDoc`, `AtlasShell`, and `CanvasMotion`
  resources (zeroing GPU backing stores), and removes only its own root element so
  incoming replacement views mounted during staged handoff stay intact.
- **Live host theme tracking (`refreshTheme()`):** Reads live theme tokens from
  `doc.documentElement` without mutating host attributes, normalizes OKLCH CSS tokens to
  Canvas2D hex via `VizCanvas.oklchToHex`, repaints swatches and `CodeRiver`, and updates
  any open `VizDoc` `TileRibbon` via `setTheme()`.
- **Verbatim path identity:** Preserves `ctx.path` and file content keys unchanged
  (including `%25` and `%5C` escaped identities).
- **Safe rendering:** Sets untrusted names, paths, and status messages through
  `textContent`, validates all CSS colors against a strict allowlist, guards accumulators
  with `Object.create(null)`, and delegates hover tooltips to
  `VizCanvas.renderTooltipSpec` inside `dockController.show({ onRender })`.

## Python Sidekick API

`sidekick.py` exposes server-side route hooks and verification helpers for installed
`metabrowser` entry-point routes:

- **`AtlasSidekickSession` / `handle_dataset_request` / `handle_file_request`:** Bound
  directly by `plugin.toml`’s `[[data_hook]]` entries (`dataset` and `file`). Holds
  indexed `allowed_files` and synthesized `lean:` file bodies strictly server-side per
  resolved directory root so client JSON never carries or supplies allowlists.
- **`handle_deps_request(root_dir, *, cache_dir=None, cool_off_days=14)`** and
  **`build_directory_deps_payload(root_dir, *, cache_dir=None, cool_off_days=14)`:**
  Bound by `plugin.toml`’s `[[data_hook]]` entry (`route = "deps"`, `methods = ["GET"]`).
  Extracts a strictly offline `vizz.deps/1` dependency payload with `offline=True`,
  `use_cargo_metadata=False`, and `use_local_git=False`—making zero network calls and
  zero subprocess invocations, leaving read-only cache parents untouched, and redacting
  host filesystem paths (including resolved default/env cache roots and Windows paths)
  from warnings and `PluginAccessError` responses.
- **`build_directory_atlas_state(root_dir, *, use_fdu=True)`** and
  **`build_directory_atlas_payload(root_dir, *, use_fdu=True)`:** Runs
  `vizz.extract_fdu_graph.extract_all` and `vizz.atlas_data.build_all` inside an
  ephemeral `TemporaryDirectory` (leaving `root_dir` untouched), enforces fail-closed
  `.gitignore` and sensitive-secret filtering (`.env`, `.env.*`, `*.pem`, `*.key`,
  `secrets/`, `.git`) before lead extraction, and returns a bounded, JSON-serializable
  client payload (`overview`, `stats`, `datasets`).
- **`read_plugin_file(root_dir, rel_path, *, allowed_files, synthetic_files=None, max_bytes=2097152)`:**
  Reuses `vizz.serve` path validation and TOCTOU-free `dir_fd` + `O_NOFOLLOW` opens
  (with symmetric `max_bytes` checks on non-POSIX fallbacks), serves allowlisted
  `lean:` synthetic files, and rejects `.git`, traversal, symlinks, non-indexed files,
  non-regular files, binary NUL bytes, invalid `max_bytes`, and files exceeding
  `max_bytes` without exposing local absolute paths in error messages or exception
  chains.
- **`manifest_assets(plugin_dir)`** and **`verify_manifest_assets(plugin_dir, assets_dir=None)`:**
  Parses `plugin.toml` with `tomllib`, requires `entry`, rejects symlinks and escaping
  paths, and validates flat asset filenames before returning the ordered external asset
  list.

See [design-principles.md](../../docs/design-principles.md) and
[vizdoc-architecture.md](../../docs/architecture/vizdoc-architecture.md) for the visual
and multi-scale rendering specifications.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
