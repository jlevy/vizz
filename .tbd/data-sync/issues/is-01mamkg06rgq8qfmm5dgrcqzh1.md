---
type: is
id: is-01mamkg06rgq8qfmm5dgrcqzh1
title: "Phase 2.4: Add vizz serve local HTTP server with on-demand file loading and browser launcher"
kind: feature
status: in_progress
priority: 2
version: 3
delegate: antigravity-c080debd@spud10.local
labels: []
dependencies: []
parent_id: is-01mamkfyp3w4wwyxx3bppm5swt
hold: null
hold_until: null
created_at: 2026-12-24T18:02:29.463Z
updated_at: 2026-12-24T20:33:28.966Z
started_at: 2026-12-24T19:23:38.503Z
---
Implement vizz serve <path> so users can launch interactive visualizations directly in a local web browser from the CLI with on-demand file content/archive streaming rather than embedding everything upfront into a static HTML blob.

## Notes

Draft PR #2 (Stack #5, head cff237a): vizz serve loopback HTTP server + on-demand /api/file, senior security review + addressing pass complete, 7/7 CI green, ready for merge confirmation.
