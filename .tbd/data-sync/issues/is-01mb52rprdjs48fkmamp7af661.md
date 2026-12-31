---
type: is
id: is-01mb52rprdjs48fkmamp7af661
title: "Phase 2 de-hardcoding: Dynamic dataset switcher and repo-agnostic bundle keys in Atlas Python/JS"
kind: task
status: closed
priority: 2
version: 2
labels:
  - production-readiness
dependencies: []
review: null
created_at: 2026-12-31T03:37:14.252Z
updated_at: 2026-12-31T06:13:55.101Z
closed_at: 2026-12-31T06:13:55.100Z
close_reason: "Unified God-View Dossier promoted to default vizz serve/build workflow and duplicate legacy flat 14-plate Atlas retired (-14,512 lines) across Stack #45 (Draft PRs #43, #44, #46 — all 7/7 CI green)"
resolution: null
duplicate_of: null
---
Follow-up from vz-qayl. build_atlas.py HTML_TEMPLATE and backend endpoints (atlas_data.py, serve.py, sidekick.py) still assume fixed dataset keys fdu_full/fdu_crates/lean_full and fdu/Carleson hero switcher labels. Render dataset tabs dynamically from dataset metadata so single-repo and arbitrary multi-slice atlases carry zero leftover fdu or demo-Lean chrome.
