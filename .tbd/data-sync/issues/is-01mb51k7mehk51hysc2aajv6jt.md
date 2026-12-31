---
type: is
id: is-01mb51k7mehk51hysc2aajv6jt
title: "MetaBrowser upstream: Reconcile legacy --ft-md hue in styles.css:1528 (263.3deg) with file-type-registry-v5 (246.71deg)"
kind: bug
status: open
priority: 3
version: 1
labels:
  - upstream-metabrowser
  - design-system
dependencies: []
parent_id: is-01mb51jzxk291fjteew9gddm70
created_at: 2026-12-31T03:16:46.345Z
updated_at: 2026-12-31T03:16:46.345Z
---
Evidence: metabrowser origin/main styles.css:1528 sets legacy sidebar --ft-md to hue 263.3deg while file-type-registry-v5 assigns Markdown to 246.71deg. Reconciling them keeps tree icons and distribution bars on one consistent Markdown hue.
