---
type: is
id: is-01mamkfzq8menjdvhap57fptzz
title: "Phase 2.3: Integrate fdu (>=0.8.0) native prepare_graph (fdu.graph/1) adapter"
kind: task
status: closed
priority: 1
version: 5
delegate: antigravity-c080debd@spud10.local
labels: []
dependencies:
  - type: blocks
    target: is-01mamkg19nwqpe25y829pgztb6
parent_id: is-01mamkfyp3w4wwyxx3bppm5swt
hold: null
hold_until: null
review: null
created_at: 2026-12-24T18:02:28.967Z
updated_at: 2026-12-24T21:21:23.299Z
started_at: 2026-12-24T18:27:00.116Z
closed_at: 2026-12-24T21:21:23.299Z
close_reason: "Merged PR #1 into main (1110163)"
resolution: null
duplicate_of: null
---
Use fdu.prepare_graph() directly alongside fdu.report() so vizz consumes native Rust multi-language symbol and import graphs from fdu>=0.8.0 rather than relying solely on regex/AST spike extractors.

## Notes

Draft PR #1 (Stack #5, head 5f90d98): native fdu>=0.8.0 prepare_graph/report adapter, senior correctness review + addressing pass complete, 7/7 CI green, ready for merge confirmation.
