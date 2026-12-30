---
type: is
id: is-01mb3tkbk6fy0bssm7h9yr8z7f
title: "Phase 4: Upstream MetaBrowser fontset modularization (--font-serif, base CSS split, JSON export, storage protocol)"
kind: task
status: in_progress
priority: 2
version: 2
spec_path: docs/specs/plan-2026-12-30-metabrowser-fontsets-and-public-default.md
delegate: antigravity-c080debd@spud10.local
labels: []
dependencies: []
parent_id: is-01mb3tk88fay243hnyxzkf6dak
hold: null
hold_until: null
created_at: 2026-12-30T15:55:15.940Z
updated_at: 2026-12-30T16:33:39.074Z
started_at: 2026-12-30T16:33:39.071Z
---
Implement non-breaking upstream MetaBrowser changes: emit --font-serif, broadcast metabrowser:fontset-change, split compile_fontset_base_css with injectable face_src_fn, add metab font export --format json, and introduce FontCacheStorage protocol.
