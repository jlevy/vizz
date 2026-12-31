---
type: is
id: is-01mb51k4rzb7m29g569rmrt9wk
title: "MetaBrowser upstream: Publish canonical non-viz-prefixed Plugin Host Token Contract in docs/design-system.md and styles.css"
kind: task
status: open
priority: 2
version: 1
labels:
  - upstream-metabrowser
  - design-system
dependencies: []
parent_id: is-01mb51jzxk291fjteew9gddm70
created_at: 2026-12-31T03:16:43.395Z
updated_at: 2026-12-31T03:16:43.395Z
---
Evidence: metabrowser origin/main styles.css:930-955, 1073-1088 splits host tokens between --bg/--sidebar-bg/--header-bg/--border/--muted/--link and --viz-surface*/--viz-border-*/--viz-text-*. External plugins naturally reach for --surface/--surface-raised/--border-subtle/--text-muted/--accent and silently hit light hex fallbacks in dark mode. Proposed fix: document the canonical plugin host token contract and optionally alias clean semantic surface/border/text tokens on :root.
