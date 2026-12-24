---
type: is
id: is-01mamkfzq8menjdvhap57fptzz
title: "Phase 2.3: Integrate fdu (>=0.8.0) native prepare_graph (fdu.graph/1) adapter"
kind: task
status: open
priority: 1
version: 2
labels: []
dependencies:
  - type: blocks
    target: is-01mamkg19nwqpe25y829pgztb6
parent_id: is-01mamkfyp3w4wwyxx3bppm5swt
created_at: 2026-12-24T18:02:28.967Z
updated_at: 2026-12-24T18:02:32.497Z
---
Use fdu.prepare_graph() directly alongside fdu.report() so vizz consumes native Rust multi-language symbol and import graphs from fdu>=0.8.0 rather than relying solely on regex/AST spike extractors.
