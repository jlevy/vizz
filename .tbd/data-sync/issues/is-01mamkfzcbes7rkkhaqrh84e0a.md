---
type: is
id: is-01mamkfzcbes7rkkhaqrh84e0a
title: "Phase 2.2: Split atlas.css and unify atlas_app.js + mathlib4_app.js into shared app shell"
kind: task
status: closed
priority: 1
version: 6
delegate: antigravity-c080debd@spud10.local
labels: []
dependencies:
  - type: blocks
    target: is-01mamkg0xsgwayv3hhx7jva6jn
  - type: blocks
    target: is-01mamkg1nhk4ekkgkrpe51268y
parent_id: is-01mamkfyp3w4wwyxx3bppm5swt
hold: null
hold_until: null
review: null
created_at: 2026-12-24T18:02:28.619Z
updated_at: 2026-12-24T21:21:25.751Z
started_at: 2026-12-24T19:23:39.071Z
closed_at: 2026-12-24T21:21:25.751Z
close_reason: "Merged PR #4 into main (1110163)"
resolution: null
duplicate_of: null
---
Split atlas.css into tokens/layout/components and unify duplicated modal, reader, playback, dock, and theme logic between atlas_app.js and mathlib4_app.js into a shared shell. Migrated from fdu-f04i.

## Notes

Draft PR #4 (Stack #5, head a4c035c): layered CSS (tokens/layout/components) + unified AtlasShell across atlas_app & mathlib4_app, senior review + addressing pass complete, 7/7 CI green, ready for merge confirmation.
