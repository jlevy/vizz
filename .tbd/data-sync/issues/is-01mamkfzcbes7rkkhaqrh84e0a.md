---
type: is
id: is-01mamkfzcbes7rkkhaqrh84e0a
title: "Phase 2.2: Split atlas.css and unify atlas_app.js + mathlib4_app.js into shared app shell"
kind: task
status: in_progress
priority: 1
version: 4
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
created_at: 2026-12-24T18:02:28.619Z
updated_at: 2026-12-24T19:23:39.072Z
started_at: 2026-12-24T19:23:39.071Z
---
Split atlas.css into tokens/layout/components and unify duplicated modal, reader, playback, dock, and theme logic between atlas_app.js and mathlib4_app.js into a shared shell. Migrated from fdu-f04i.
