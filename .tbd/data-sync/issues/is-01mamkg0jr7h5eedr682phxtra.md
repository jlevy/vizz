---
type: is
id: is-01mamkg0jr7h5eedr682phxtra
title: "Phase 3.1: Decompose typescript/ into strict TypeScript/ESM pnpm workspace with esbuild outputs"
kind: task
status: closed
priority: 2
version: 4
delegate: antigravity-c080debd@spud10.local
labels: []
dependencies:
  - type: blocks
    target: is-01mamkg1nhk4ekkgkrpe51268y
parent_id: is-01mamkfyp3w4wwyxx3bppm5swt
hold: null
hold_until: null
review: null
created_at: 2026-12-24T18:02:29.847Z
updated_at: 2026-12-24T22:33:24.636Z
started_at: 2026-12-24T21:22:05.006Z
closed_at: 2026-12-24T22:33:24.636Z
close_reason: "Reviewed, addressed, 28/28 CI green, and merged to main via Stack #10 (PRs #6-#9, commit ee14756)."
resolution: null
duplicate_of: null
---
Decompose vizdoc.js, code_river.js, tooltip_dock.js, and canvas_motion.js into strict TypeScript/ESM packages under typescript/ using pnpm (minimumReleaseAge: 20160, ignoreScripts: true), Biome, tsc --noEmit, and esbuild dual ESM/IIFE/Metabrowser outputs. Migrated from fdu-870g.
