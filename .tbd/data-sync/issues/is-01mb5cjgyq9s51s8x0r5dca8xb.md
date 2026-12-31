---
type: is
id: is-01mb5cjgyq9s51s8x0r5dca8xb
title: Migrate plugins/metabrowser-atlas/sidekick.py onto vizz.dossier/2 and retire legacy atlas_data.py and extract_fdu_graph.py
kind: task
status: open
priority: 2
version: 1
labels:
  - architecture
dependencies: []
created_at: 2026-12-31T06:28:37.462Z
updated_at: 2026-12-31T06:28:37.462Z
---
After Stack #45 retires the legacy flat 14-plate Atlas, python/src/vizz/atlas_data.py and extract_fdu_graph.py remain solely for plugins/metabrowser-atlas/sidekick.py and vizz extract --format graph. Migrate the MetaBrowser plugin sidekick onto vizz.dossier/2 (plus a clean public safe_fs helper) so vizz has one unified extraction pipeline end to end.
