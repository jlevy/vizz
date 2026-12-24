# Host Plugins (`plugins/`)

`plugins/` houses first-class integrations that embed `vizz` visualizations inside host
applications such as [`metabrowser`](https://github.com/jlevy/metabrowser).

Keeping plugins in their own top-level directory lets each plugin package both pure
JavaScript/CSS adapters (`typescript/src/`) and optional Python sidekick routes
(`python/src/vizz/`) without tying host-specific manifests to the standalone npm or PyPI
core libraries.

| Plugin | Host | Mode |
| --- | --- | --- |
| [metabrowser-vizdoc](metabrowser-vizdoc/README.md) | `metabrowser` | JavaScript-only `vizdoc-ribbon` view plugin for Markdown, source, and structured files |
| [metabrowser-atlas](metabrowser-atlas/README.md) | `metabrowser` | Full repository and Lean 4 visualization atlas plugin backed by `vizz` and `fdu` |

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
