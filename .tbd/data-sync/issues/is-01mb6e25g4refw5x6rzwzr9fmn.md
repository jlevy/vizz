---
type: is
id: is-01mb6e25g4refw5x6rzwzr9fmn
title: Research cross-ecosystem dependency graph extraction, rate-limited caching CLI, and visualization for Rust, Python, and Node
kind: task
status: in_progress
priority: 2
version: 3
delegate: antigravity-c080debd@spud10
labels:
  - research
  - dependencies
dependencies: []
hold: null
hold_until: null
created_at: 2026-12-31T16:13:53.024Z
updated_at: 2026-12-31T16:42:42.449Z
started_at: 2026-12-31T16:13:53.741Z
---
Research and spike approaches for extracting, caching, enriching (metadata + CVEs), and visualizing transitive runtime and dev dependency graphs across Cargo (Rust), uv/PyPI (Python), and pnpm/npm (Node) using package-manager resolution APIs, direct registry protocols, deps.dev, and OSV.dev.

## Notes

Opened PR #48 (https://github.com/jlevy/vizz/pull/48) with empirical cross-ecosystem dependency research brief docs/research/research-2026-12-31-dependency-graph-ecosystems.md.
