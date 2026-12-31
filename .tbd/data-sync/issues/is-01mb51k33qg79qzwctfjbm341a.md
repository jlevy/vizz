---
type: is
id: is-01mb51k33qg79qzwctfjbm341a
title: "MetaBrowser upstream: Sync static :root defaults in styles.css with DEFAULT_FONTSET_ID=public and declare 9-rung weight fallbacks"
kind: task
status: open
priority: 2
version: 1
labels:
  - upstream-metabrowser
  - design-system
dependencies: []
parent_id: is-01mb51jzxk291fjteew9gddm70
created_at: 2026-12-31T03:16:41.715Z
updated_at: 2026-12-31T03:16:41.715Z
---
Evidence: metabrowser origin/main fonts/registry.py:60 defaults to public, yet static styles.css:149-170, 487-489, 513 still defaults to KPress and omits fallback values for the 6 --mb-*-weight tokens emitted dynamically by fonts/css.py:803-811. Plugins and standalone pages reading those tokens before app-fontset-css loads get empty values. Proposed fix: declare fallback values for all 6 --mb-*-weight tokens on :root and align :root base fontset defaults with DEFAULT_FONTSET_ID.
