---
type: is
id: is-01mb6gxkkqa1sa7mkzj7yp8ksj
title: "Phase 1: Core lockfile extractors, rate-limited thread pool, file cache, Tier-1 enrichment, and vizz deps CLI"
kind: feature
status: in_progress
priority: 2
version: 6
spec_path: docs/specs/plan-2026-12-31-cross-ecosystem-dependency-visualization.md
delegate: antigravity-c080debd@spud10
labels: []
dependencies:
  - type: blocks
    target: is-01mb6gxn1fmp01ehy266hzpn2m
parent_id: is-01mb6gxdqpbyz8054sxa7x60zk
hold: null
hold_until: null
created_at: 2026-12-31T17:03:49.298Z
updated_at: 2027-01-02T01:08:10.644Z
started_at: 2026-12-31T17:05:28.656Z
---

## Notes

Layer 3 of formal stack #55: PR #50 (https://github.com/jlevy/vizz/pull/50). Core lockfile extractors, zero-subprocess .gitignore-aware walk.py, atomic file cache, hardened rate-limited HTTP pool, Tier-1 deps.dev/OSV enrichment, SBOM exports, vizz deps extract|cache|audit CLI, and test_dossier rollover fix.
