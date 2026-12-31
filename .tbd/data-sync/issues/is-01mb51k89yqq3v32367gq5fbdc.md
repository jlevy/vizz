---
type: is
id: is-01mb51k89yqq3v32367gq5fbdc
title: "MetaBrowser upstream: Consider --shadow-pinned elevation stop and safe-triangle corridor for interactive preview cards"
kind: feature
status: open
priority: 4
version: 1
labels:
  - upstream-metabrowser
  - design-system
dependencies: []
parent_id: is-01mb51jzxk291fjteew9gddm70
created_at: 2026-12-31T03:16:47.023Z
updated_at: 2026-12-31T03:16:47.023Z
---
Evidence: metabrowser origin/main styles.css:8067 makes .custom-tooltip strictly pointer-events: none. If MetaBrowser adds clickable actions or pinning to link-preview cards (docs/design-system.md:5268), vizz's --shadow-pinned 4th elevation stop and velocity-gated safePolygon corridor (tooltip_dock.js) provide a zero-jiggle pattern.
