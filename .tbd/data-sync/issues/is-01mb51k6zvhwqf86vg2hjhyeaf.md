---
type: is
id: is-01mb51k6zvhwqf86vg2hjhyeaf
title: "MetaBrowser upstream: Emit monotonic fontEpoch and metabrowser:fontsetchange event from fontset-switch.js for Canvas2D plugins"
kind: feature
status: open
priority: 3
version: 1
labels:
  - upstream-metabrowser
  - design-system
dependencies: []
parent_id: is-01mb51jzxk291fjteew9gddm70
created_at: 2026-12-31T03:16:45.686Z
updated_at: 2026-12-31T03:16:45.686Z
---
Evidence: metabrowser origin/main static/fontset-switch.js vs vizz atlas_shell.js:494-525 and plugins/metabrowser-{atlas,vizdoc}/index.js. Canvas2D views need to re-measure text and repaint once document.fonts.ready settles after a live fontset switch. Proposed fix: expose monotonic metabrowser.fontEpoch + metabrowser:fontsetchange event in the Plugin SDK.
