---
type: is
id: is-01mb51k3yy2mbeqtdv2qnj81bz
title: "MetaBrowser upstream: Add --on-link foreground ink token for solid --link fills"
kind: feature
status: open
priority: 2
version: 1
labels:
  - upstream-metabrowser
  - design-system
dependencies: []
parent_id: is-01mb51jzxk291fjteew9gddm70
created_at: 2026-12-31T03:16:42.588Z
updated_at: 2026-12-31T03:16:42.588Z
---
Evidence: metabrowser origin/main src/metabrowser/static/styles.css:952, 1708 defines --link (54.14% L light, 75% L dark) but lacks an ink token for text/badges on solid --link fills (where white fails WCAG AA at ~2.1:1 in dark mode). Proposed fix: add --on-link: oklch(100% 0 89.9) (light) and oklch(18.2% 0 89.9) (dark) with WCAG AA/AAA test coverage.
