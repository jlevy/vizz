---
type: is
id: is-01mb3tkbk6fy0bssm7h9yr8z7f
title: "Phase 4: Upstream MetaBrowser fontset modularization (--font-serif, base CSS split, JSON export, storage protocol)"
kind: task
status: closed
priority: 2
version: 3
spec_path: docs/specs/plan-2026-12-30-metabrowser-fontsets-and-public-default.md
delegate: antigravity-c080debd@spud10.local
labels: []
dependencies: []
parent_id: is-01mb3tk88fay243hnyxzkf6dak
hold: null
hold_until: null
review: null
created_at: 2026-12-30T15:55:15.940Z
updated_at: 2026-12-30T17:42:35.640Z
started_at: 2026-12-30T16:33:39.071Z
closed_at: 2026-12-30T17:42:35.640Z
close_reason: "All 4 phases of MetaBrowser fontset adoption and upstream modularization delivered as Draft PRs with 100% green CI: vizz Stack #19 PRs #25 (Phase 1), #26 (Phase 2), #27 (Phase 3), and upstream jlevy/metabrowser PR #1322 (Phase 4, 25/25 CI green)."
resolution: null
duplicate_of: null
---
Implement non-breaking upstream MetaBrowser changes: emit --font-serif, broadcast metabrowser:fontset-change, split compile_fontset_base_css with injectable face_src_fn, add metab font export --format json, and introduce FontCacheStorage protocol.
