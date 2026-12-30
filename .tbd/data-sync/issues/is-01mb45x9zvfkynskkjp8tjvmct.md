---
type: is
id: is-01mb45x9zvfkynskkjp8tjvmct
title: Fix large-file Reader syntax highlighting, constant-height minimap window, and unified symbol-prominent minimap
kind: bug
status: closed
priority: 1
version: 3
delegate: antigravity-c080debd@spud10.local
labels: []
dependencies: []
hold: null
hold_until: null
review: null
created_at: 2026-12-30T19:12:56.314Z
updated_at: 2026-12-30T19:42:14.413Z
started_at: 2026-12-30T19:13:40.890Z
closed_at: 2026-12-30T19:42:14.413Z
close_reason: "Delivered in Draft PR #29 (Stack #19 Layer 12, 7/7 CI green): large-file syntax highlighting (up to 2 MiB with multi-line Python docstrings), exact constant-height minimap viewport window with proportional scroll tracking, unified 228px continuous-zoom Minimap with prominent extracted symbols in both zoomed and Fit modes, Symbol Outline flex-shrink fix, and Chrome Visual QA verified on 8,282-line run_process.py."
resolution: null
duplicate_of: null
---
Fix three Reader UX/correctness issues reported on 8,282-line Python files: (1) restore syntax highlighting and line numbers for large source files rendered via incremental scroll windows; (2) remove the 0.04 line-space floor and measure fixed line height so the blue minimap viewport window stays a constant height and never overflows the vertical strip; (3) merge TileRibbon and FitStrip into one unified continuous-zoom Minimap (Fit toggle + zoom stepper + proportional scroll tracking) with prominent extracted symbol landmark bands and labels.
