---
type: is
id: is-01mb3tk9a676zkxd88e6gtn1yk
title: "Phase 1: Core Fontset/v1 catalog, offline downloader/cache, and vizz fonts CLI"
kind: feature
status: closed
priority: 1
version: 4
spec_path: docs/specs/plan-2026-12-30-metabrowser-fontsets-and-public-default.md
delegate: antigravity-c080debd@spud10.local
labels: []
dependencies:
  - type: blocks
    target: is-01mb3tk9tm3a06edcstd1s6gg6
parent_id: is-01mb3tk88fay243hnyxzkf6dak
hold: null
hold_until: null
review: null
created_at: 2026-12-30T15:55:13.605Z
updated_at: 2026-12-30T16:16:24.616Z
started_at: 2026-12-30T16:04:44.009Z
closed_at: 2026-12-30T16:16:24.616Z
close_reason: "Implemented MetaBrowser Fontset/v1 JSON catalog, stdlib downloader/cache with read-only MetaBrowser cache reuse, dual-mode CSS compiler, vizz fonts CLI, devtools/fetch_fonts.py, and verify_package wheel checks; verified 204 Py + 138 TS/Node tests and 7/7 CI green on Draft PR #25 (Layer 8 of Stack #19)."
resolution: null
duplicate_of: null
---
Package MetaBrowser's 7 curated fontsets as JSON, add stdlib downloader/cache/CSS compiler with read-only MetaBrowser cache reuse, vizz fonts CLI, devtools/fetch_fonts.py, and sync drift check.
