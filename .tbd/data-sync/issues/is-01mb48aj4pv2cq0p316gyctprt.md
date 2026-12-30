---
type: is
id: is-01mb48aj4pv2cq0p316gyctprt
title: Match MetaBrowser serif and heading typographic weights across CSS, fontset compiler, and VizDoc Canvas2D
kind: bug
status: in_progress
priority: 1
version: 2
delegate: antigravity-c080debd@spud10.local
labels: []
dependencies: []
hold: null
hold_until: null
created_at: 2026-12-30T19:55:07.798Z
updated_at: 2026-12-30T19:55:19.631Z
started_at: 2026-12-30T19:55:19.629Z
---
Align all serif display titles (.hero h1, .plate-title, .masthead-title, .band-title, .mb-vizz-atlas-title) and Markdown document headings (.md-reader, .readme-body h1..h6, plus VizDoc Canvas2D h1/h2) with MetaBrowser + KPress typography: regular --mb-prose-heading-weight (400; 380 on Noto) on serif headings, italic serif h2, medium sans h3/h4 (italic h4), calibrated --mb-prose-bold-weight (610) on prose strong/b and h5, and emit per-fontset headings rules in vizz/fonts/css.py.
