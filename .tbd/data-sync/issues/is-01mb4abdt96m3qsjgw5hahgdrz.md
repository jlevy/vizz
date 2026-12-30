---
type: is
id: is-01mb4abdt96m3qsjgw5hahgdrz
title: "Sync vizz font hardening and sync script with merged MetaBrowser PR #1322 best practices"
kind: task
status: closed
priority: 1
version: 3
delegate: antigravity-c080debd@spud10.local
labels: []
dependencies: []
hold: null
hold_until: null
review: null
created_at: 2026-12-30T20:30:33.286Z
updated_at: 2026-12-30T20:56:01.492Z
started_at: 2026-12-30T20:38:41.801Z
closed_at: 2026-12-30T20:56:01.492Z
close_reason: "Merged into Stack #19 as PR #32 (7/7 CI green)"
resolution: null
duplicate_of: null
---
Port all Review A and round-2 font hardening best practices from merged MetaBrowser PR #1322 (976bf8f20) into vizz: strict CSS URL/selector/family_tag control-char and HTML breakout validators + base_url normalization + offline serif_extras gating in vizz/fonts/css.py; env path validation, CACHEDIR.TAG parity, and dir_fd/S_ISREG hardening in vizz/fonts/cache.py; fresh-<link> revision swap and private switchSequence event gating in serve.py; and --from-export support for metab font export --format json in devtools/sync_fontsets_from_metabrowser.py.
