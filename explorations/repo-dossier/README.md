# Repository Orientation Dossier

> **Promoted to core `vizz`:** The Dossier Python engine and builder now live in
> [`python/src/vizz/extract_dossier.py`](../../python/src/vizz/extract_dossier.py) and
> [`python/src/vizz/build_dossier.py`](../../python/src/vizz/build_dossier.py), the
> stylesheet and interactive plates live in [`typescript/src/`](../../typescript/src/)
> (`dossier.css`, `dossier_app.js`, `dossier_plate*.js`), and the CI-gated test suites
> live in [`python/tests/test_dossier.py`](../../python/tests/test_dossier.py) and
> [`typescript/tests/test_dossier_ui.mjs`](../../typescript/tests/test_dossier_ui.mjs).
> This directory retains the example `vizz_overlay.json` overlay for `make dossier`.

Standalone one-page repository orientation dossier dogfooding `vizz`, `fdu >= 0.8.0`,
and all seven `@vizz/web-kit` modules (`VizDoc`, `VizCanvas`, `TooltipDock`,
`CanvasMotion`, `AtlasShell`, `CodeRiver`, and `PlateRegistry`).

See [the research brief](../../docs/research/research-2026-12-25-repo-orientation-dossier.md)
for the 11-dimension orientation taxonomy, empirical dogfood audit, and three-tier signal
model.

## Architecture

- **Pure structural base layer:** `extract_dossier.py` emits a `vizz.dossier/1` JSON
  payload from deterministic `fdu`, Git, AST, manifest, and documentation analysis.
  Per-file records carry strictly objective telemetry rather than directory-wide
  verdicts.
- **Uneven spatial review lens:** `annotations[]` attaches nuanced assessments only
  where structural contours warrant attention (private cross-package piercings, unwired
  exports, high-tangle hubs, wrapper ceremony, documentation drift, or code cycles).
  Tier 2 heuristic annotations fire automatically with zero overlay on any repository,
  verified against `jlevy/vizz`, `jlevy/fdu`, and `jlevy/metabrowser`.
  An optional `vizz.dossier.overlay/2` JSON file layers commit-stamped Tier 3 curated
  annotations and supersedes overlapping heuristic entries via `replaces`.
- **Self-contained offline bundle:** `build_dossier.py` packages `@vizz/web-kit`, the
  dossier plates, and a gzipped offline file archive (bounded at 10 MiB, prioritizing
  root manifests and the top 40 prominent prose documents) into a single HTML file.
  By default, MetaBrowser’s **`Public`** fontset (`Public Sans`, `Arimo` `0–9` numerals,
  `Gelasio`, `Google Sans Code`) is embedded as base64 `@font-face` rules from
  `~/.cache/vizz/fonts` or `~/.cache/metabrowser/fonts` (select any fontset via
  `--fontset <id>` or `VIZZ_FONTSET`, and populate offline with `vizz fonts pull public`).
  Legacy `--fonts-dir` and `ATLAS_FONTS_DIR` remain supported as a deprecated KPress
  fallback.

## Six Visual Bands and Interactive Surfaces

1. **Editorial Masthead and Reading Spine:** Mission summary, signal provenance badges,
   delivery modes, KPI telemetry ribbon, role and language stratigraphy, and jump spine.
2. **System-Boundary Blueprint:** Package cards, delivery modes, supply-chain metadata,
   and cross-package seams distinguishing declared seams, clean build hooks, and private
   internal piercings.
3. **Complexity Contour Terrain and Tufte Sidenotes:** Structural complexity landscape
   paired with unevenly distributed margin sidenotes anchored to `annotations[]`.
4. **Object-Mnemonic Contact Sheet with Click-a-Bay Zoom:** Scaled visual thumbnails
   grouped by subsystem bay with click-a-bay zoom and calm Level-2 hover previews.
5. **Sweeping Elliptical Bow-Tie Gravity Well:** Code-layer dependency topology
   isolating code DAGs and SCC cycles from Markdown navigation loops.
6. **Evolution CodeRiver and Folded-Paper Docs Contact Strip:** Subsystem commit
   streamgraph across Git history paired with prominence-ranked prose documentation
   thumbnails (excluding data dumps and legal license boilerplate).
7. **Instant Search and Level-3 `VizDoc` Reader:** Press `⌘K` (or `/`) to search every
   file, parsed symbol, and documentation heading, then open any item in the continuous
   full-height `VizDoc` reader with synchronized minimap ribbon and dependency outline.

## Usage

```shell
# Build the jlevy/vizz dogfood dossier with curated overlay into dist/vizz-dossier.html
make dossier

# Build a zero-overlay dossier for any local Git repository
UV_CONFIG_FILE=$(pwd)/python/uv.toml uv run --project python --locked \
  python -m vizz.build_dossier /path/to/repo --out dist/repo-dossier.html

# Optional: add a curated vizz.dossier.overlay/2 file, select a fontset, or fetch GitHub metadata
UV_CONFIG_FILE=$(pwd)/python/uv.toml uv run --project python --locked \
  python -m vizz.build_dossier /path/to/repo \
    --overlay /path/to/overlay.json \
    --fontset public \
    --out dist/repo-dossier.html --github
```

Run `vizz fonts pull public` (or `make fonts-pull`) once if `~/.cache/metabrowser/fonts`
is not already populated. Set `VIZZ_FONTSET` or `VIZZ_FONT_CACHE` in the environment to
override defaults without passing flags every time.

## Tests

```shell
UV_CONFIG_FILE=$(pwd)/python/uv.toml uv run --project python --locked \
  pytest -v python/tests/test_dossier.py
node --test typescript/tests/test_dossier_ui.mjs
```

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
