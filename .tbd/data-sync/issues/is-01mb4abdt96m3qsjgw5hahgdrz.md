---
type: is
id: is-01mb4abdt96m3qsjgw5hahgdrz
title: "Sync vizz font hardening and sync script with merged MetaBrowser PR #1322 best practices"
kind: task
status: open
priority: 1
version: 1
labels: []
dependencies: []
created_at: 2026-12-30T20:30:33.286Z
updated_at: 2026-12-30T20:30:33.286Z
---
Port all Review A and round-2 font hardening best practices from merged MetaBrowser PR #1322 (976bf8f20) into vizz: strict CSS URL/selector/family_tag control-char and HTML breakout validators + base_url normalization + offline serif_extras gating in vizz/fonts/css.py; env path validation, CACHEDIR.TAG parity, and dir_fd/S_ISREG hardening in vizz/fonts/cache.py; fresh-<link> revision swap and private switchSequence event gating in serve.py; and --from-export support for metab font export --format json in devtools/sync_fontsets_from_metabrowser.py.
