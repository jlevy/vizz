# Explorations

`explorations/` is the low-friction sandbox for rough visual prototypes, novel layout
experiments, survey HTML pages, and data-extraction spikes before graduating them into
`typescript/`, `python/`, or a future `rust/` package.

## Guidelines

- Keep each exploration self-contained in its own subdirectory (`explorations/<name>/`).
- Generated HTML artifacts, large temporary datasets, and screenshots stay out of Git
  (write them to `dist/` or an external temp directory).
- Never commit credentials, private repository names, or personal absolute paths.
- Once an exploration proves durable, graduate its reusable primitives into `typescript/`
  or `python/` with browserless contract tests and design-system compliance
  ([docs/design-principles.md](../docs/design-principles.md)).

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
