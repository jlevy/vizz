---
type: is
id: is-01mb51k6523y3tkc5vm5n8zn1d
title: "MetaBrowser upstream: Add token-level :root overrides under prefers-reduced-motion and tighten --theme-transition"
kind: task
status: open
priority: 3
version: 1
labels:
  - upstream-metabrowser
  - design-system
dependencies: []
parent_id: is-01mb51jzxk291fjteew9gddm70
created_at: 2026-12-31T03:16:44.833Z
updated_at: 2026-12-31T03:16:44.833Z
---
Evidence: metabrowser origin/main styles.css:771-839, 2146, 3012, 3232-3246, 9115-9128 scatters reduced-motion across ~15 selector blocks, leaving .chip/.btn/.icon-btn/.menu-seg/.tab-btn/.custom-tooltip still transitioning over 150ms; --theme-transition runs 0.4s across 13 hardcoded selectors (vizz uses 180ms ease). Proposed fix: override --transition-* and --viz-*-duration directly on :root inside @media (prefers-reduced-motion: reduce) while preserving static hover states.
