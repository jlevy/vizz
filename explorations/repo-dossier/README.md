# Repository Orientation Dossier (Exploration PoC)

Proof-of-concept one-page repository orientation dossier dogfooding `vizz`, `fdu >= 0.8.0`,
and all seven `@vizz/web-kit` modules (`VizDoc`, `VizCanvas`, `TooltipDock`, `CanvasMotion`,
`AtlasShell`, `CodeRiver`, and `PlateRegistry`).

See [the research brief](../../docs/research/research-2026-12-25-repo-orientation-dossier.md)
for the 11-dimension orientation taxonomy, empirical dogfood audit, and three-tier signal
architecture.

## Usage (Any Repository)

```shell
# Build a zero-overlay dossier for any local Git repository
UV_CONFIG_FILE=$(pwd)/python/uv.toml uv run --project python --locked \
  python explorations/repo-dossier/build_dossier.py /path/to/repo --out dist/repo-dossier.html

# Build the jlevy/vizz dogfood dossier with curated overlay + GitHub social proof
UV_CONFIG_FILE=$(pwd)/python/uv.toml uv run --project python --locked \
  python explorations/repo-dossier/build_dossier.py . \
    --overlay explorations/repo-dossier/vizz_overlay.json \
    --out dist/vizz-dossier.html --github
```

## Tests

```shell
UV_CONFIG_FILE=$(pwd)/python/uv.toml uv run --project python --locked \
  pytest -v explorations/repo-dossier/test_extract_dossier.py
node --test explorations/repo-dossier/test_dossier_ui.mjs
```

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
