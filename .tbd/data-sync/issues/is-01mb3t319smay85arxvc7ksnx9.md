---
type: is
id: is-01mb3t319smay85arxvc7ksnx9
title: Eager loading and bidirectional infinite scroll for VizDoc Reader
kind: feature
status: closed
priority: 1
version: 3
spec_path: docs/specs/plan-2026-12-27-unified-god-view-dossier.md
delegate: antigravity-c080debd@spud10.local
labels: []
dependencies: []
parent_id: is-01maxaefk2zw61gr8vtdpm36xb
hold: null
hold_until: null
review: null
created_at: 2026-12-30T15:46:21.110Z
updated_at: 2026-12-30T15:51:38.121Z
started_at: 2026-12-30T15:46:30.561Z
closed_at: 2026-12-30T15:51:38.121Z
close_reason: "Implemented eager loading (<=2,000 lines) and bidirectional infinite scroll (>2,000 lines) in VizDoc Reader, fixed TileRibbon/FitStrip visible window mapping and live /api/file truncation upgrade; verified 40/40 UI tests, make check, and 7/7 CI green on Draft PR #23 (Layer 6 of Stack #19)."
resolution: null
duplicate_of: null
---
Eliminate manual 'Show next 500 lines' pagination buttons in the VizDoc Reader: render files up to 2,000 lines eagerly in full, auto-append and auto-prepend 800-line chunks on scroll for longer files while preserving scroll position, fix TileRibbon/FitStrip visible window mapping, and transparently upgrade truncated offline archive excerpts via live /api/file when available.
