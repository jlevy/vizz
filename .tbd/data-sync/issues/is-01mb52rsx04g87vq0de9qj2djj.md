---
type: is
id: is-01mb52rsx04g87vq0de9qj2djj
title: "Phase 2 portability: Browser-portable @vizz/web-kit ESM exports without node:module createRequire and mountAtlas/dispose lifecycle"
kind: task
status: open
priority: 2
version: 1
labels:
  - production-readiness
dependencies: []
created_at: 2026-12-31T03:37:17.468Z
updated_at: 2026-12-31T03:37:17.468Z
---
Follow-up from vz-qayl. Replace node:module createRequire wrappers in typescript/src/*.mjs with browser-portable ESM modules, expose mountAtlas()/dispose() lifecycle APIs in atlas_app.js, centralize duplicated utility fallbacks (safeCssColor, maxNum, hexA, isLeanDataset, buildAdjacency), and deduplicate shared Atlas/Dossier plates.
