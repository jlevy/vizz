---
type: is
id: is-01mamkg19nwqpe25y829pgztb6
title: "Phase 3.3: Consolidate python/src/vizz pipeline and verify sdist+wheel packaging"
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
created_at: 2026-12-24T18:02:30.579Z
updated_at: 2026-12-24T21:22:03.611Z
started_at: 2026-12-24T21:22:03.610Z
---
Consolidate shared Python helpers (io.py, git_history.py, graph_analysis.py, importlib.resources templates) and add full sdist + wheel verification matching xflock devtools/verify_package.py. Migrated from fdu-4zq8.
