---
type: is
id: is-01mb3tk88fay243hnyxzkf6dak
title: Adopt MetaBrowser Fontsets, Public default, and offline font cache
kind: epic
status: closed
priority: 1
version: 7
spec_path: docs/specs/plan-2026-12-30-metabrowser-fontsets-and-public-default.md
labels: []
dependencies: []
child_order_hints:
  - is-01mb3tk8v4md54760k2svpe0t9
  - is-01mb3tk9a676zkxd88e6gtn1yk
  - is-01mb3tk9tm3a06edcstd1s6gg6
  - is-01mb3tkap7tzzv16pngbw05rgw
  - is-01mb3tkbk6fy0bssm7h9yr8z7f
review: null
created_at: 2026-12-30T15:55:12.524Z
updated_at: 2026-12-30T17:42:35.649Z
closed_at: 2026-12-30T17:42:35.649Z
close_reason: "All 4 phases of MetaBrowser fontset adoption and upstream modularization delivered as Draft PRs with 100% green CI: vizz Stack #19 PRs #25 (Phase 1), #26 (Phase 2), #27 (Phase 3), and upstream jlevy/metabrowser PR #1322 (Phase 4, 25/25 CI green)."
resolution: null
duplicate_of: null
---
Fix overly light font rendering, adopt MetaBrowser's pluggable Fontset/v1 design system with Public as the default fontset across all vizz surfaces (DOM, Canvas2D, VizDoc, standalone HTML, vizz serve, and MetaBrowser plugins), add an offline font-cache downloader script and CLI, and specify upstream MetaBrowser changes for clean cross-repo reuse.
