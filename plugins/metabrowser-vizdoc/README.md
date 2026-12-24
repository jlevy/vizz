# VizDoc Metabrowser Plugin Example

Reference JavaScript-only `metabrowser` plugin adapter demonstrating how `vizdoc.js`
mounts inside `metabrowser`’s Plugin SDK without Python sidekicks, build steps, or
external dependencies.

## Layout

When installing into a `metabrowser` plugins directory, copy `../vizdoc.js` next to
`plugin.toml` so `extra_scripts = ["vizdoc.js"]` resolves cleanly:

```text
vizdoc/
├── plugin.toml   # Manifest declaring extra_scripts and markdown/source/structured Ribbon views
├── vizdoc.js     # Copied verbatim from typescript/src/vizdoc.js
├── index.js      # ES module registering mb.registerView(..., "vizdoc-ribbon") and exporting helpers
└── styles.css    # Scoped layout styles bound to metabrowser CSS custom properties
```

## Contract Highlights

- **Staged handoff:** `render()` returns `{ ready, cancelPending(), dispose() }` where
  `cancelPending()` stops prefetch animation frames without clearing DOM, and
  `dispose()` idempotently removes listeners, evicts cached tiles, and zeroes canvas
  backing stores.
- **Path and ceiling authority:** `ctx.path` passes unchanged as the `DisplayList` key,
  and `SYNTAX_HIGHLIGHT_MAX_BYTES` defers to `window.METABROWSER_SETTINGS`.
- **Shared library loading:** Other `metabrowser` plugins can declare
  `requires = ["vizdoc"]` and call
  `const { VizDoc, registry } = await mb.plugins.load("vizdoc")`.

See [vizdoc-architecture.md](../../docs/architecture/vizdoc-architecture.md)
for the complete specification.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
