---
type: is
id: is-01mb3tk9tm3a06edcstd1s6gg6
title: "Phase 2: Fix light font weight, adopt MetaBrowser weight/scale tokens, and switch default to Public"
kind: feature
status: closed
priority: 1
version: 4
spec_path: docs/specs/plan-2026-12-30-metabrowser-fontsets-and-public-default.md
delegate: antigravity-c080debd@spud10.local
labels: []
dependencies:
  - type: blocks
    target: is-01mb3tkap7tzzv16pngbw05rgw
parent_id: is-01mb3tk88fay243hnyxzkf6dak
hold: null
hold_until: null
review: null
created_at: 2026-12-30T15:55:14.131Z
updated_at: 2026-12-30T16:27:49.129Z
started_at: 2026-12-30T16:14:48.160Z
closed_at: 2026-12-30T16:27:49.129Z
close_reason: "Removed -webkit-font-smoothing: antialiased, added MetaBrowser 9-rung weight and optical scale tokens, migrated all 217 numeric font-weight literals across layout/components/dossier CSS, and switched standalone builders and CLI to Public fontset default; verified 205 Py + 138 TS/Node + 41 dossier UI tests and 7/7 CI green on Draft PR #26 (Layer 9 of Stack #19)."
resolution: null
duplicate_of: null
---
Remove -webkit-font-smoothing: antialiased, define 9-rung weight and optical tokens in tokens.css, migrate hardcoded font-weight literals in layout/components/dossier CSS to semantic tokens, and switch standalone builders to --fontset public default.
