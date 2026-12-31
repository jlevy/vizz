---
type: is
id: is-01mb51k2081rpxjqas05sg7m1r
title: "MetaBrowser upstream: Prevent stray left interior divider when first .chip in .chip-group is [hidden]"
kind: bug
status: open
priority: 2
version: 1
labels:
  - upstream-metabrowser
  - design-system
dependencies: []
parent_id: is-01mb51jzxk291fjteew9gddm70
created_at: 2026-12-31T03:16:40.582Z
updated_at: 2026-12-31T03:16:40.582Z
---
Evidence: metabrowser origin/main src/metabrowser/static/styles.css:1915, 5024-5026. .chip-group > .chip + .chip still matches the second chip when the first carries [hidden], drawing an orphan 1px vertical bar against the left pill cap. Proposed fix: use .chip-group > .chip:not([hidden]) ~ .chip:not([hidden]) { border-left: 1px solid var(--viz-border-subtle); }.
