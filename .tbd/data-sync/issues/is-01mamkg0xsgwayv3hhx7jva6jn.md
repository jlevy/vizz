---
type: is
id: is-01mamkg0xsgwayv3hhx7jva6jn
title: "Phase 3.2: Split plate buckets into registry plugins with memoized layout/paint and repo profiles"
kind: task
status: in_progress
priority: 2
version: 2
delegate: antigravity-c080debd@spud10.local
labels: []
dependencies: []
parent_id: is-01mamkfyp3w4wwyxx3bppm5swt
hold: null
hold_until: null
created_at: 2026-12-24T18:02:30.200Z
updated_at: 2026-12-24T21:22:04.403Z
started_at: 2026-12-24T21:22:04.402Z
---
Refactor atlas_views_{a,b,c,d}.js and mathlib4_views_{a,b}.js into individual registered plate plugins with memoized computeLayout/paintBase/paintOverlay and pluggable repository/language profiles. Migrated from fdu-2mt3.
