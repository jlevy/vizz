---
type: is
id: is-01mb45x9zvfkynskkjp8tjvmct
title: Fix large-file Reader syntax highlighting, constant-height minimap window, and unified symbol-prominent minimap
kind: bug
status: in_progress
priority: 1
version: 2
delegate: antigravity-c080debd@spud10.local
labels: []
dependencies: []
hold: null
hold_until: null
created_at: 2026-12-30T19:12:56.314Z
updated_at: 2026-12-30T19:13:40.892Z
started_at: 2026-12-30T19:13:40.890Z
---
Fix three Reader UX/correctness issues reported on 8,282-line Python files: (1) restore syntax highlighting and line numbers for large source files rendered via incremental scroll windows; (2) remove the 0.04 line-space floor and measure fixed line height so the blue minimap viewport window stays a constant height and never overflows the vertical strip; (3) merge TileRibbon and FitStrip into one unified continuous-zoom Minimap (Fit toggle + zoom stepper + proportional scroll tracking) with prominent extracted symbol landmark bands and labels.
