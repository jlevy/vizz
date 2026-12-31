# Repository Orientation Dossier Overlay and Reference

This directory holds the curated example overlay ([vizz_overlay.json](vizz_overlay.json))
used by `make demo` and `make serve` to dogfood `vizz` against its own repository.

The Dossier engine, builder, web assets, and CI-gated test suites live in core `vizz`:

- Extraction and HTML assembly:
  [python/src/vizz/extract_dossier.py](../../python/src/vizz/extract_dossier.py),
  [python/src/vizz/build_dossier.py](../../python/src/vizz/build_dossier.py),
  [python/src/vizz/serve.py](../../python/src/vizz/serve.py)
- Stylesheet, 17 Canvas2D plates, and application shell:
  [typescript/src/dossier.css](../../typescript/src/dossier.css),
  [typescript/src/dossier_app.js](../../typescript/src/dossier_app.js), and
  `typescript/src/dossier_plate*.js`
- Contract tests:
  [python/tests/test_dossier.py](../../python/tests/test_dossier.py) and
  [typescript/tests/test_dossier_ui.mjs](../../typescript/tests/test_dossier_ui.mjs)

See [the research brief](../../docs/research/research-2026-12-25-repo-orientation-dossier.md)
for the 11-dimension orientation taxonomy and three-tier signal model.

## Two-Layer Data Model

- **Deterministic base layer (`vizz.dossier/2`):** `extract_dossier.py` computes
  per-file, per-package, symbol, dependency, and Git-history telemetry from `fdu`, Git,
  AST, manifest, and documentation analysis. Per-file records remain strictly objective.
- **Uneven spatial review lens (`vizz.dossier.overlay/2`):** Heuristic annotations fire
  automatically on any repository where structural contours warrant attention (cycles,
  private cross-package piercings, unwired exports, monoliths, documentation drift). An
  optional overlay file such as `vizz_overlay.json` adds commit-stamped curated
  annotations and supersedes overlapping heuristic entries via `replaces`.

## Seven Analytical Bands

1. **Executive Orientation, Population, LOC, and Unified CodeRiver:** Tracked vs.
   ignored file overview, semantic `fdu` Lines of Code table, 6-axis CodeRiver with PR
   merge-line lineage and shockwaves, drillable folder treemap, and file-age freshness.
2. **System Boundaries:** Proportional package blueprint, directed `N×N` coupling
   matrix, and component signal backplane.
3. **Structural Complexity and Review Lens:** Density-contour scatter terrain (`Mass
   (LOC)`, `Churn`, `Depth`) with clickable review sidenotes, cycle inspector popover,
   geological tectonics cross-section, and subsystem small-multiples X-ray.
4. **Anatomy:** Codebase contact sheet with click-a-bay zoom and legible symbol maps,
   karyotype genome tracks, and five-ring radial tree-of-code.
5. **Gravity and Blast Radius:** Bow-tie gravity well, hydrological watershed basin,
   four-axis hive plot, and vertebral spine.
6. **Evolution Activity:** Recent commits with inline diffs, open PRs and stacks,
   subsystem mini-river multiples, and temporal evolution chronicle enclaves.
7. **Documentation and Source Reader:** Rendered `README.md` with TOC, folded-paper
   documentation strip, `⌘K` search, and continuous `VizDoc` Source Reader.

## Usage

```shell
# Serve the live God-View Dossier for this repo with vizz_overlay.json
make serve

# Build standalone dist/vizz-dossier.html
make demo

# Run on any local Git repository
vizz serve /path/to/repo
vizz build /path/to/repo --out dist/repo-dossier.html
```

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
