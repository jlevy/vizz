---
type: is
id: is-01mb3tk9tm3a06edcstd1s6gg6
title: "Phase 2: Fix light font weight, adopt MetaBrowser weight/scale tokens, and switch default to Public"
kind: feature
status: open
priority: 1
version: 2
spec_path: docs/specs/plan-2026-12-30-metabrowser-fontsets-and-public-default.md
labels: []
dependencies:
  - type: blocks
    target: is-01mb3tkap7tzzv16pngbw05rgw
parent_id: is-01mb3tk88fay243hnyxzkf6dak
created_at: 2026-12-30T15:55:14.131Z
updated_at: 2026-12-30T15:55:15.011Z
---
Remove -webkit-font-smoothing: antialiased, define 9-rung weight and optical tokens in tokens.css, migrate hardcoded font-weight literals in layout/components/dossier CSS to semantic tokens, and switch standalone builders to --fontset public default.
