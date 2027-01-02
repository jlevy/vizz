# Plan: Cross-Ecosystem Dependency Graph Extraction, Caching, and Visualization

**Date:** 2026-12-31

**Author:** Joshua Levy with AI engineering assistance

**Status:** Draft

**Tracking:** Epic `vz-ng57` (Research `vz-kp6s`, Spec `vz-ursd`, Phases 1–5: `vz-rg4w`, `vz-q4us`, `vz-0nfw`, `vz-ygmb`, `vz-gauy`)

**Research Basis:** [research-2026-12-31-dependency-graph-ecosystems.md](../research/research-2026-12-31-dependency-graph-ecosystems.md) (PR #48, Layer 1)

## Overview

`vizz` currently extracts and visualizes internal repository structure via `fdu >= 0.8.0`
(files, symbols, import cycles, commit churn, and pull-request lineage), while
third-party package dependencies across Rust, Python, Node, and Lean 4 remain invisible.
This plan specifies an end-to-end dependency extraction, rate-limited enrichment,
idempotent file caching, and interactive visualization subsystem across **Rust (Cargo)**,
**Python (`uv` and PyPI)**, **Node (`pnpm`, `npm`, Yarn, and Bun)**, and **Lean 4 (Lake
and Reservoir)**.

The architecture pairs fast offline lockfile parsing and safe native resolver APIs with
a two-tier per-host rate-limited thread pool, an atomic local file cache
(`${XDG_CACHE_HOME:-~/.cache}/vizz/deps/v1/`), a unified `purl`-keyed schema
(`vizz.deps/1`), a standalone `vizz deps` CLI and HTML workbench, and opt-in integration
into the God-View Repository Orientation Dossier (**Band 08 · Supply Chain**) and
MetaBrowser plugin sidekick—all with **zero new Python or JavaScript runtime
dependencies**.

## Goals

- **Extract exact dependency DAGs across Rust, Python, Node, and Lean 4 without
  installing packages or executing untrusted scripts:** Parse committed lockfiles
  directly in milliseconds (`Cargo.lock`, `uv.lock`, `pnpm-lock.yaml` v6/v9/v10,
  `package-lock.json` v2/v3, `bun.lock`, `yarn.lock`, `poetry.lock`, `pdm.lock`, and
  `lake-manifest.json` v5–v7 and `"1.0.0"`–`"1.3.0"`), invoking
  `cargo metadata --locked --offline` when a warm `$CARGO_HOME` is present,
  `uv lock --no-config --no-build` for unlocked or remote Python targets, and local
  `.lake/packages/` or immutable pinned-`rev` GitHub manifest fetches to reconstruct
  Lean 4 transitive edges.
- **Separate runtime, dev, build, optional, and peer dependencies accurately:** Compute
  exact five-scope reachability (`runtime`, `dev`, `build`, `optional`, `peer`), minimum
  depth, exclusive subtree weights (`exclusiveSubtreeNodes`, `exclusiveSubtreeBytes`,
  `activePlatformBytes`), duplicate version clusters, peer-split counts, Tarjan SCC
  cycles, compile-time execution flags (`procMacro`, `customBuild`, `hasInstallScript`),
  and 14-day supply-chain cool-off violations with first-party exemptions.
- **Keep cold enrichment under five seconds and warm reloads under a quarter second:**
  Use a per-host token-bucket thread pool with keep-alive HTTPS pooling and an
  idempotent, crash-safe file cache (`CACHEDIR.TAG`, SHA-256 sharded keys, atomic
  `os.replace`) backing two tiers: default Tier-1 bulk enrichment (`api.deps.dev`
  paginated `versionbatch` and `projectbatch`, plus `api.osv.dev` `querybatch` with
  microsecond-normalized `modified` diffs) and opt-in Tier-2 targeted registry fetchers
  (`index.crates.io` `ETag` `304`, PyPI `<wheel_url>.metadata` with HTTP `Range` ZIP
  fallback, and immutable npm `/<enc_pkg>/<ver>`).
- **Deliver both a modern Dependency Tree and full `vizz` visual plate parity:** Ship a
  dedicated DAG-aware Interactive Dependency Tree with scope grouping, version and CVE
  badges, exclusive-weight bars, diamond-dedup navigation, and reverse root-path
  inspection, alongside six Canvas2D plates reusing `PlateRegistry`, `VizCanvas`,
  `AtlasShell`, `TooltipDock`, and `⌘K` search under
  [docs/design-system.md](../design-system.md).
- **Preserve strict offline-by-default and zero-new-dependency invariants:** Keep
  `python/pyproject.toml` at `fdu >= 0.8.0` only and `typescript/package.json` at zero
  runtime dependencies; keep `vizz build` and `vizz serve` strictly offline unless
  `--deps` is explicitly passed, and support `--offline` everywhere.

## Non-Goals

- Adding third-party HTTP, YAML, or SBOM runtime dependencies (`httpx`, `pyyaml`,
  `requests`, `packaging`, or external Go/Node binaries such as `syft`, `trivy`, or
  `osv-scanner`) to `vizz`.
- Running `cargo build`, `npm install`, `pnpm install`, or `setup.py` lifecycle scripts.
- Supporting authenticated private registries (Artifactory, CodeArtifact, `.npmrc` /
  `.netrc` credential helpers) in this stack; cache keys and transport headers leave a
  clean seam for future auth support.
- Covering ecosystems outside Rust, Python, Node, and Lean 4 (Go, Maven, NuGet,
  RubyGems); the `purl`-keyed `vizz.deps/1` schema extends cleanly later without
  migration.
- Polling `crates.io/api/v1` across full lockfiles (strict `<= 1 req/s` crawler policy)
  or using `deps.dev :dependencies` for Cargo or recent PyPI graphs (empirically broken
  or stale in [the research brief](../research/research-2026-12-31-dependency-graph-ecosystems.md)).

## Background

The empirical spikes in PR #48 (`vz-kp6s`) measured 482 external packages across six
real lockfiles (`jlevy/fdu`, `jlevy/vizz`, `jlevy/metabrowser`) plus large open-source
stress lockfiles (`get-tbd`, `tryscript`, `facebook/docusaurus`) and exposed several
implementation-critical constraints that govern this design:

1. **`deps.dev` batch endpoints require `/v3alpha/` and `nextPageToken` loops:** Both
   `POST /v3alpha/versionbatch` and `POST /v3alpha/projectbatch` accept up to `5,000`
   queries per POST yet silently paginate responses at `100` items per page.
2. **OSV timestamp precision differs between batch and detail endpoints:**
   `/v1/querybatch` truncates `modified` to microseconds while `/v1/vulns/<id>` returns
   nanoseconds; cache keys and diff comparisons must normalize timestamps to
   microseconds.
3. **PEP 751 `pylock.toml` drops dependency edges:** `uv.lock` (`version = 1`,
   `revision = 5`) is the authoritative local Python graph, already storing 100% of
   sdist and per-platform wheel byte sizes and upload timestamps (while dynamic-version
   roots omit `version`).
4. **Abbreviated npm packuments and PyPI Simple API waste megabytes on pinned locks:**
   Immutable npm `/<enc_pkg>/<ver>` (`~1.5 KB`, up to `1,467×` smaller than full
   packuments) and immutable PyPI `<wheel_url>.metadata` (`36.5×` smaller than Simple
   API, with a two-request HTTP `Range` ZIP fallback saving `96.5%–97.6%`) avoid
   multi-megabyte historical version lists.
5. **Cross-platform binary bloat and phantom crates distort raw sums:** Active-platform
   filtering (`os`/`cpu` on optional npm binaries; selected target wheel on `uv.lock`;
   optional `--target <triple>` on `cargo metadata`) must sit beside total lockfile
   footprint so views stay truthful.
6. **Design-system and Canvas2D contract tests are enforced in CI:** All new JS files in
   `typescript/src/*.js` must read font stacks and numeric weights dynamically from
   `AtlasShell` / `theme` (zero hardcoded numeric font weights), and all CSS in
   `typescript/src/deps.css` and `dossier.css` must contain zero raw `#hex` literals,
   zero numeric `font-weight` literals, and zero `-webkit-font-smoothing`.
7. **Lean 4 / Lake manifests are flat git-commit lockfiles with distinct Reservoir and
   OSV contracts:** Empirical probes across five public Lean 4 repos (`mathlib4`, `FLT`,
   `PrimeNumberTheoremAnd`, `verso`, `batteries`) established that `lake-manifest.json`
   (currently schema `"1.3.0"`) records direct (`inherited: false`) versus transitive
   (`inherited: true`) entries without per-package edges, and Lake has no
   `cargo metadata`-style JSON graph CLI. Transitive edges reconstruct with zero
   mismatches via local `.lake/packages/` or immutable pinned-`rev` GitHub raw fetches
   (with `configFile` fallback for repos such as `subverso` that omit
   `lake-manifest.json`). Reservoir’s `/api/v1/packages/<o>/<p>` strips `ETag`, whereas
   its static `/index/<owner_lo>/<pkg_lo>/{metadata,versions,builds}.json` supports 100%
   `304 Not Modified` (and `/index/manifest.json` is `52.1 MB` uncompressed—never fetch
   it on the hot path). For Lean git commits, `osv.dev` must be queried by
   `{"commit": "<rev>"}` rather than `pkg:github` PURL, and `deps.dev` `projectbatch`
   must be keyed by the GitHub repository URL (`quote4`, `mathlib4`) rather than the
   Lake package name (`Qq`, `mathlib`).

## Design

### Approach

The system uses a clean three-stage pipeline shared across standalone `vizz deps`,
remote `vizz deps explore`, and Dossier `--deps` integration:

```mermaid
flowchart LR
    Input["Repo Path or<br/>eco:pkg@ver"] --> Stage1["Stage 1: Local Extractors<br/>Cargo / uv / pnpm / npm /<br/>Bun / Yarn / Poetry / PDM / Lake"]
    Stage1 --> Analytics["Graph Analytics<br/>PURL DAG · 5 Scopes · Exclusive<br/>Subtree · Dups · Cool-Off · SCC"]
    Analytics --> Cache{"File Cache v1<br/>~/.cache/vizz/deps/v1"}
    Cache -->|"Tier-1 Default"| T1["Token-Bucket Thread Pool<br/>deps.dev versionbatch + projectbatch<br/>osv.dev querybatch (PURL + commit)"]
    Cache -->|"Tier-2 Opt-In"| T2["Direct Registry Fetchers<br/>index.crates.io / Reservoir (ETag 304)<br/>wheel.metadata / Range ZIP<br/>npm /enc_pkg/ver (immutable)"]
    T1 --> Cache
    T2 --> Cache
    Cache --> Output["vizz.deps/1 JSON<br/>CycloneDX 1.6 · SPDX 2.3<br/>Standalone HTML · Dossier Band 08"]
```

### Components

#### Python Core Package (`python/src/vizz/deps/`)

| Module | Responsibility |
| --- | --- |
| `models.py` | Strictly typed dataclasses for `DepNode`, `DepEdge`, `Advisory`, `DepsGraph`, `DepsOptions`; canonical `make_purl()`, `normalize_pypi_name()`, `normalize_iso_microseconds()`, and deterministic `vizz.deps/1` dict serialization. |
| `yaml_subset.py` | Zero-dependency YAML-subset parser supporting multi-document `---` streams (`pnpm` v10 `configDependencies`), quoted/unquoted keys, nested mappings, sequences, inline flow maps/lists, and literal/folded block scalars (`\|` / `>`), verified against real `pnpm-lock.yaml` v6/v9/v10 and `pnpm-workspace.yaml`. |
| `parsers_rust.py` | Primary extractor via `cargo metadata --format-version 1 --locked --offline` (with optional `--filter-platform <triple>`) capturing exact `normal`/`build`/`dev`, `cfg(...)`, renames, `procMacro`, `customBuild`, and local metadata; automatic fallback to stdlib `tomllib` over `Cargo.lock` v1–v4 and workspace `Cargo.toml`s when Cargo or `$CARGO_HOME` is cold; reads `deny.toml` cool-off exemptions. |
| `parsers_python.py` | Primary extractor via stdlib `tomllib` over `uv.lock` (`v1 rev 5`) and `pyproject.toml`, handling missing `version` on editable dynamic roots, PEP 503 normalization, PEP 508 markers, exact `runtime` / `optional[extra]` / `dev[group]` split, and target-platform wheel size selection; reads `uv.toml` (`[exclude-newer-package]`) and `pyproject.toml` (`[tool.uv.exclude-newer-package]`); Phase 3 adds `poetry.lock` and `pdm.lock`. |
| `parsers_node.py` | Primary extractors for `pnpm-lock.yaml` (v6/v9/v10, nested peer-paren parsing, workspace `link:` dereferencing, importer BFS scope classification, peer-variant counting) and `package-lock.json` (v2/v3 upward `node_modules/` hoisting walk, alias handling, `os`/`cpu` active-platform filtering, `hasInstallScript`); reads `pnpm-workspace.yaml` `minimumReleaseAgeExclude`; Phase 3 adds `bun.lock` JSONC and `yarn.lock` v1/Berry. |
| `parsers_lean.py` | Phase 4 extractor for Lean 4 / Lake (`lake-manifest.json` v5–v7 and `"1.0.0"`–`"1.3.0"`, `lakefile.toml`, `lakefile.lean`, `lean-toolchain`): emits standards-compliant `pkg:github/<owner>/<repo>@<rev>[#<subDir>]` PURLs, reconstructs exact transitive DAG edges via local `.lake/packages/` or immutable pinned-`rev` GitHub raw fetches (with `configFile` fallback), tags cross-package `lintDriver`/`testDriver` as `scope="dev"` and `meta if` conditionals as `scope="optional"`, and captures `leanToolchain`. |
| `analytics.py` | Computes BFS root reachability per scope (`runtime`, `dev`, `build`, `optional`, `peer`), minimum depth, **exclusive subtree weight** (`exclusiveSubtreeNodes`, `exclusiveSubtreeBytes`, `activePlatformBytes`), duplicate-version clusters, peer splits, Tarjan SCC cycles, license distribution, 14-day cool-off violations (respecting `firstPartyExceptions`), and CVE summary counts. |
| `cache.py` | Idempotent crash-safe file cache rooted at `${XDG_CACHE_HOME:-~/.cache}/vizz/deps/` (`CACHEDIR.TAG`, `v1/` namespaces: `immutable`, `versions`, `advisories`, `advisories/osv`, `packages`, `projects`), SHA-256 sharded path-safe keys, atomic `tmp + os.replace`, TTL and `ETag`/`Last-Modified` storage, and `status` / `prune` / `clear` operations. |
| `http_pool.py` | Per-host lock-free-sleep `TokenBucket` and `threading.Semaphore`, thread-local `http.client.HTTPSConnection` keep-alive pool, `Accept-Encoding: gzip`, descriptive `User-Agent`, `Retry-After` (integer seconds and RFC 9110 date) plus full-jitter exponential backoff on `429`/`502`/`503`/`504`, and a pluggable `Transport` protocol for deterministic offline unit tests. |
| `enrich.py` | Isolated Tier-1 `deps.dev` client (`v3alpha/versionbatch` and `v3alpha/projectbatch` with full `nextPageToken` pagination loops and `/v3/` fallback) and `osv.dev` batch client (`1,000`-item chunks, commit-SHA queries for Lean 4, and `/v1/vulns/<id>` hydration with microsecond `modified` normalization). |
| `tier2.py` | Phase 3/4 opt-in Tier-2 direct registry enrichers (`index.crates.io` `ETag` `304`, PyPI `<wheel_url>.metadata`, two-request HTTP `Range` ZIP reader, `/pypi/<pkg>/<ver>/json`, npm immutable `/<enc_pkg>/<ver>` and `/latest`, and Phase 4 Lean 4 Reservoir static `/index/<o_lo>/<p_lo>/{metadata,versions,builds}.json`). |
| `explore.py` | Phase 3/4 remote single-package resolver (`cargo:<pkg>[@ver]`, `pypi:<pkg>[@ver]`, `npm:<pkg>[@ver]`, `lean:<owner>/<pkg>[@rev\|tag]`): `uv lock --directory <tmp> --no-config --no-build` (with PyPI PEP 508 BFS fallback), `deps.dev` npm `:dependencies` and `:requirements`, feature-aware Cargo Sparse Index BFS (`features.default` expansion), and Lean Reservoir + pinned-`rev` GitHub raw manifests. |
| `export.py` | Standards-compliant CycloneDX 1.6 JSON (`bomFormat: "CycloneDX"`) and SPDX 2.3 JSON (`spdxVersion: "SPDX-2.3"`) exporters preserving PURLs, SPDX licenses, dependency adjacency, and OSV vulnerabilities. |
| `__init__.py` | Clean public API (`extract_deps`, `discover_lockfiles`, `export_cyclonedx`, `export_spdx`, `resolve_remote_package`, `DepsOptions`, `DepsCache`, `SCHEMA_VERSION = "vizz.deps/1"`). |

#### HTML Builder, Server, and Web Assets

| Module | Responsibility |
| --- | --- |
| `python/src/vizz/build_deps.py` | Builds standalone offline HTML (`vizz deps build`) and live loopback HTML (`vizz deps serve`), bundling `@vizz/web-kit`, `atlas.css` layers, `deps.css`, `deps_plates.js`, `deps_app.js`, offline `Fontset/v1` CSS via `html_assets`, and escaped `vizz.deps/1` JSON. |
| `typescript/src/deps.css` | Token-only OKLCH stylesheet for the Dependency Tree, KPI strip, risk/cool-off/scope chips, reverse-path inspector, and plate cards (zero raw `#hex`, zero numeric `font-weight`, zero `-webkit-font-smoothing`). |
| `typescript/src/deps_plates.js` | UMD/CJS module registering six `PlateRegistry` Canvas2D plates powered by `VizCanvas` and live `AtlasShell` theme tokens: `deps_treemap` (drillable squarified treemap with dev-only `paintIgnoredHatch`), `deps_bowtie` (Bow-Tie Gravity Well and Blast Radius), `deps_radial` (5-Ring Radial Dependency Tree), `deps_watershed` (Watershed Basin and 4-Axis Hive Plot toggle), `deps_matrix` (Direct-by-Shared Coupling Matrix), and `deps_terrain` (2D Supply-Chain Risk Contour Terrain). |
| `typescript/src/deps_app.js` | UMD/CJS Dependency Workbench runtime (`window.VizzDepsApp` / `module.exports`) providing both standalone shell boot and embeddable `mountDepsWorkbench(container, payload, opts)` for Dossier Band 08: executive KPI strip, Interactive Transitive Dependency Tree (scope bands, DAG-aware expansion, diamond-dedup pills, reverse root-path inspector), all six Canvas2D plates with fullscreen modal, `TooltipDock` Package Cards, Cycle Inspector popover, `⌘K` package/advisory search, and live `POST /api/deps/refresh-advisories` trigger. |
| `python/src/vizz/cli.py` | Adds `vizz deps <extract\|build\|serve\|explore\|cache\|audit>` subcommands and opt-in `--deps` flags on `vizz build`, `vizz serve`, and `vizz extract`. |
| `python/src/vizz/serve.py` | Adds `mode="deps"` support, `/api/deps` JSON endpoint, and loopback-guarded `POST /api/deps/refresh-advisories` (`~1 s` OSV refresh) for both `vizz deps serve` and `vizz serve --deps`. |
| `python/src/vizz/extract_dossier.py`, `build_dossier.py`, `typescript/src/dossier_app.js` | Phase 5: when `--deps` is enabled, embeds `dossier.externalDeps` (`vizz.deps/1`) and mounts **Band 08 · Supply Chain** (`band-supply-chain`) inside the God-View Dossier while keeping non-`--deps` dossiers 100% unchanged and offline. |
| `plugins/metabrowser-atlas/sidekick.py` | Phase 5: exposes offline-only `build_directory_deps_payload(root_dir)` helper for MetaBrowser host integration without making background network calls. |

### API Changes

#### CLI Surface (`vizz deps` and Dossier `--deps`)

```shell
# Phase 1: extraction, cache hygiene, and CI audit
vizz deps extract [PATH] [--out deps.json] [--export vizz|cyclonedx|spdx]
                         [--ecosystems cargo,pypi,npm,lean] [--target <triple>]
                         [--offline] [--refresh-advisories] [--refresh]
                         [--cool-off-days 14] [--exempt-pkg PURL_OR_NAME]
                         [--no-auto-exempt] [--cache-dir PATH]
vizz deps cache status [--cache-dir PATH] [--json]
vizz deps cache prune [--older-than 30d] [--cache-dir PATH]
vizz deps cache clear [--cache-dir PATH]
vizz deps audit [PATH] [--fail-on critical|high|moderate|low|any]
                       [--fail-on-cool-off] [--offline] [--json]

# Phase 2: standalone interactive HTML workbench and live loopback server
vizz deps build [PATH] [--out dist/<repo>-deps.html] [--deps-json deps.json]
                       [--fontset ID] [--font-cache PATH] [--offline] [...]
vizz deps serve [PATH] [--host 127.0.0.1] [--port 0] [--open/--no-open]
                       [--fontset ID] [--offline] [...]

# Phase 3 & 4: Tier-2 enrichment flags and remote single-package exploration (incl. Lean 4)
vizz deps extract|build|serve [PATH] [--sizes] [--check-updates] [--check-yanked]
vizz deps explore <cargo|pypi|npm|lean>:<pkg>[@ver|rev|tag] [--out PATH] [--json] [--serve]
                                                            [--offline] [--cache-dir PATH]

# Phase 5: opt-in God-View Dossier integration (default remains --no-deps / offline)
vizz extract [PATH] --deps [--deps-offline] [--deps-cache-dir PATH]
vizz build   [PATH] --deps [--deps-offline] [--deps-cache-dir PATH]
vizz serve   [PATH] --deps [--deps-offline] [--deps-cache-dir PATH]
```

#### HTTP Endpoints (`vizz deps serve` and `vizz serve --deps`)

- `GET /api/deps`: returns the active `vizz.deps/1` JSON payload (`Cache-Control: no-store`).
- `POST /api/deps/refresh-advisories`: validates loopback `Host`/`Origin` (same-origin
  guard), runs a single-flight OSV advisory refresh (`--refresh-advisories` semantics),
  updates the in-memory `vizz.deps/1` snapshot atomically, and returns the updated JSON.

#### Per-Host Rate-Limiter Configuration

| Host | Token Rate | Burst | Max Concurrency | Batch Size | Caching Strategy |
| --- | ---: | ---: | ---: | ---: | --- |
| `api.deps.dev` | `10 req/s` | `20` | `8` | `500` (`100`/page) | `30d` versions / `7d` projects TTL |
| `api.osv.dev` | `10 req/s` | `15` | `6` | `500` (`1,000` max) | `6h` snapshot and `µs`-normalized `modified` diff |
| `index.crates.io` | `15 req/s` | `30` | `12` | `1` | `1h` TTL and `ETag` `If-None-Match` (`304`) |
| `crates.io` | `1 req/s` | `1` | `1` | `1` | Permanent by `(name, ver)` (opt-in inspect only) |
| `pypi.org` | `10 req/s` | `20` | `10` | `1` | `1h` TTL and `ETag` `If-None-Match` (`304`) |
| `files.pythonhosted.org` | `15 req/s` | `30` | `12` | `1` | Permanent (`Cache-Control: immutable`) |
| `registry.npmjs.org` | `10 req/s` | `20` | `10` | `1` | Permanent for `/<enc_pkg>/<ver>`; `1h` and `ETag` for `/latest` |
| `reservoir.lean-lang.org` | `10 req/s` | `20` | `8` | `1` | `24h` TTL and `ETag` (`304`) on `/index/<o_lo>/<p_lo>/*.json` |
| `raw.githubusercontent.com` | `15 req/s` | `30` | `10` | `1` | Permanent in `immutable/lean` for 40-char pinned `rev` manifests |
| `api.github.com` | `2 req/s` | `5` | `2` | `1` | Permanent in `immutable/lean` (only on Reservoir `rev` date miss) |

## Implementation Plan

Work is decomposed into five cohesive implementation phases mapped directly onto layers
of the formal GitHub PR stack rooted at PR #48 (`research/vz-kp6s-dependency-graph-ecosystems`):

### Stack Alignment

| Stack Layer | Branch | Concern |
| --- | --- | --- |
| Layer 1 (PR #48, `vz-kp6s`) | `research/vz-kp6s-dependency-graph-ecosystems` | Empirical research brief (complete, CI green) |
| Layer 2 (`vz-ursd`) | `plan/vz-deps-plan-spec` | This plan specification |
| Layer 3 (`vz-rg4w`) | `feat/vz-rg4w-deps-core-extractors-cache` | Phase 1: Python core extractors, analytics, rate-limited thread pool, file cache, Tier-1 enrichment, SBOM export, and `vizz deps extract\|cache\|audit` |
| Layer 4 (`vz-q4us`) | `feat/vz-q4us-deps-tree-workbench` | Phase 2: Interactive Dependency Tree, six Canvas2D plates, `TooltipDock` Package Cards, `⌘K` search, and standalone `vizz deps build\|serve` |
| Layer 5 (`vz-0nfw`) | `feat/vz-0nfw-deps-tier2-explore-lockfiles` | Phase 3: Tier-2 direct registry enrichment (`--sizes`, `--check-updates`, `--check-yanked`), `vizz deps explore`, additional lockfiles (`bun.lock`, `yarn.lock`, `poetry.lock`, `pdm.lock`), and auto-exemptions |
| Layer 6 (`vz-ygmb`) | `feat/vz-ygmb-deps-lean4-lake-reservoir` | Phase 4: Lean 4 / Lake / Reservoir extraction (`lake-manifest.json`, `lakefile.{toml,lean}`, `lean-toolchain`), transitive `rev` DAG reconstruction, Reservoir static-index `ETag` and `osv.dev` commit enrichment, `vizz deps explore lean:...`, and UI ecosystem/SHA support |
| Layer 7 (`vz-gauy`) | `feat/vz-gauy-deps-dossier-plugin` | Phase 5: God-View Dossier Band 08 · Supply Chain (`--deps`), MetaBrowser sidekick integration, and top-level documentation updates |

### Phase 1 (`vz-rg4w`): Core Lockfile Extractors, Rate-Limited Thread Pool, File Cache, Tier-1 Enrichment, and CLI

- [ ] Implement `python/src/vizz/deps/models.py` (`vizz.deps/1` schema, PURL canonicalization, microsecond timestamp normalization).
- [ ] Implement `python/src/vizz/deps/yaml_subset.py` (multi-doc `---`, v6/v9/v10 `pnpm-lock.yaml`, block scalars, inline flow maps/lists).
- [ ] Implement `parsers_rust.py` (`cargo metadata --locked --offline` and `Cargo.lock` v1–v4 fallback), `parsers_python.py` (`uv.lock` and `pyproject.toml`), and `parsers_node.py` (`pnpm-lock.yaml` v6/v9/v10 and `package-lock.json` v2/v3).
- [ ] Implement `analytics.py` (five-scope BFS reachability, depth, exclusive subtree nodes/bytes, active-platform byte footprint, duplicate versions, peer splits, Tarjan SCC cycles, license distribution, cool-off audit, CVE summary).
- [ ] Implement `cache.py` (`~/.cache/vizz/deps/v1/`, `CACHEDIR.TAG`, SHA-256 sharded keys, atomic `tmp + os.replace`, `status`/`prune`/`clear`).
- [ ] Implement `http_pool.py` (per-host `TokenBucket`, `Semaphore`, thread-local `HTTPSConnection` keep-alive, gzip, `Retry-After` and jitter backoff, pluggable `Transport` seam).
- [ ] Implement `enrich.py` (paginated `deps.dev` `v3alpha/versionbatch` and `projectbatch`, `osv.dev` `querybatch` and `/v1/vulns/<id>` with microsecond diffing) and `export.py` (CycloneDX 1.6 and SPDX 2.3 JSON).
- [ ] Wire `vizz deps extract`, `vizz deps cache`, and `vizz deps audit` into `python/src/vizz/cli.py`.
- [ ] Add offline pytest suites (`python/tests/test_deps_parsers.py`, `test_deps_cache_http.py`, `test_deps_cli.py`) passing strict BasedPyright, Ruff, and `make check`.

### Phase 2 (`vz-q4us`): Interactive Dependency Tree, Canvas2D Plate Adapters, and Standalone `vizz deps build` / `serve`

- [ ] Implement `typescript/src/deps.css` adhering strictly to [docs/design-system.md](../design-system.md) (zero `#hex`, zero numeric `font-weight`, zero `-webkit-font-smoothing`, joined `.seg-group` choosers).
- [ ] Implement `typescript/src/deps_plates.js` registering `deps_treemap`, `deps_bowtie`, `deps_radial`, `deps_watershed`, `deps_matrix`, and `deps_terrain` via `PlateRegistry`, `VizCanvas`, and dynamic `AtlasShell` theme font weights.
- [ ] Implement `typescript/src/deps_app.js` with the Interactive Transitive Dependency Tree (scope grouping, DAG expansion, diamond-dedup pills, reverse root-path highlighting), executive KPI bar, `TooltipDock` Package Cards, Cycle Inspector, `⌘K` search, and live advisory refresh trigger.
- [ ] Implement `python/src/vizz/build_deps.py` (`build_deps_html`, `render_live_deps_html`) and extend `python/src/vizz/serve.py` with `mode="deps"`, `GET /api/deps`, and `POST /api/deps/refresh-advisories`.
- [ ] Wire `vizz deps build` and `vizz deps serve` into `python/src/vizz/cli.py`.
- [ ] Add browserless Node contract tests (`typescript/tests/test_deps_ui.mjs`, wired into both `Makefile` `ts-test` and `.github/workflows/ci.yml`) and Python build/serve tests (`python/tests/test_deps_build_serve.py`) passing `make check`.

### Phase 3 (`vz-0nfw`): Tier-2 Registry Enrichment, Remote `vizz deps explore`, Additional Lockfiles, and Auto-Exemptions

- [ ] Implement Tier-2 direct registry enrichers in `tier2.py`: Cargo Sparse Index (`index.crates.io` with `ETag`/`304`), PyPI direct `<wheel_url>.metadata` (`immutable`), two-request HTTP `Range` ZIP fallback, and `/pypi/<pkg>/<ver>/json`, plus npm immutable `/<enc_pkg>/<ver>` (`unpackedSize`, `fileCount`, `scripts`, `maintainers`) and `/latest`.
- [ ] Implement `explore.py` and `vizz deps explore <eco>:<pkg>[@ver]` (`uv lock --no-config --no-build` with PyPI BFS fallback, `deps.dev` npm `:dependencies` and `:requirements`, and feature-aware Cargo Sparse Index BFS).
- [ ] Add lockfile parsers for `bun.lock` (JSONC), `yarn.lock` (v1 Classic and v2–v4 Berry), `poetry.lock`, and `pdm.lock`.
- [ ] Auto-read first-party cool-off exemptions from `uv.toml` (`[exclude-newer-package]`), `pyproject.toml` (`[tool.uv.exclude-newer-package]`), `deny.toml`, and `pnpm-workspace.yaml` (`minimumReleaseAgeExclude`), merged with `--exempt-pkg`.
- [ ] Add deterministic mock-HTTP tests for `ETag`/`304`, HTTP `Range` ZIP Central Directory reads, remote explore fallbacks, all four new lockfiles, and auto-exemptions.

### Phase 4 (`vz-ygmb`): Lean 4 / Lake / Reservoir Extraction, Enrichment, and Visualization

- [ ] Extend `models.py` (`Ecosystem` with `"lean"`, `DepNode.lean_toolchain`, `make_lean_purl` emitting `pkg:github/<owner>/<repo>@<rev>[#<subDir>]` and `pkg:generic/...`, and `parse_purl` support) and `analytics.py` (`".lake"` in `SKIP_DISCOVERY_DIRS`, `"lake-manifest.json"` discovery, `leanToolchains` metric).
- [ ] Implement `python/src/vizz/deps/parsers_lean.py` supporting `lake-manifest.json` (v5–v7 and `"1.0.0"`–`"1.3.0"`), `lakefile.toml`, `lakefile.lean` (`require`, `meta if`, `testDriver`/`lintDriver`), `lean-toolchain`, local `.lake/packages/` Path A reconstruction, and immutable pinned-`rev` `raw.githubusercontent.com` Path C reconstruction (with `configFile` fallback).
- [ ] Add `reservoir.lean-lang.org`, `raw.githubusercontent.com`, and `api.github.com` host rate limits to `http_pool.py`; update `enrich.py` to query `osv.dev` by `{"commit": rev}` for Lean git nodes and include Lean GitHub repos in `deps.dev` `projectbatch`; add `_enrich_lean_tier2` in `tier2.py` reading Reservoir `/index/<o_lo>/<p_lo>/{metadata,versions,builds}.json` (`ETag`/`304`, exact `(rev, toolchain, built)` build selection, and `api.github.com` commit-date fallback).
- [ ] Extend `explore.py` and `cli.py` with `vizz deps explore lean:<owner>/<pkg>[@rev|tag]` (plus flagship aliases `mathlib`, `batteries`, `aesop`, `verso`) and default `--ecosystems cargo,pypi,npm,lean`.
- [ ] Add Lean 4 ecosystem palette (`light.lean`, `dark.lean`), `leanToolchain` metadata display, and short 12-char commit SHA formatting in `deps_plates.js` and `deps_app.js`, backed by offline Python (`test_deps_lean.py`) and Node (`test_deps_ui.mjs`) tests.

### Phase 5 (`vz-gauy`): God-View Dossier Band 08 · Supply Chain, MetaBrowser Plugin Hook, and Documentation

- [ ] Add opt-in `--deps`, `--deps-offline`, and `--deps-cache-dir` flags to `vizz extract`, `vizz build`, and `vizz serve`, embedding `dossier.externalDeps` only when requested (`--no-deps` default stays 100% offline).
- [ ] Mount **Band 08 · Supply Chain** (`band-supply-chain`) in `build_dossier.py` and `dossier_app.js` using `deps_app.js` and `deps_plates.js`, showing Band 08 in the Atlas Directory and `⌘K` search whenever `dossier.externalDeps` is present.
- [ ] Wire `GET /api/deps` and `POST /api/deps/refresh-advisories` into `vizz serve --deps` so Dossier users can refresh CVEs live without rebuilding.
- [ ] Add offline-only `build_directory_deps_payload()` hook in `plugins/metabrowser-atlas/sidekick.py` and test coverage in `python/tests/test_metabrowser_atlas_plugin.py`.
- [ ] Update `devtools/verify_package.py` (`REQUIRED_WHEEL_MODULES` and `REQUIRED_WEB_ASSETS`), `README.md`, `python/README.md`, and `docs/architecture.md`, and run full `make check` plus `make verify-package` wheel/sdist verification across all layers.

## Testing Strategy

All CI tests execute **100% offline and deterministically** (zero live registry calls in
pytest or Node suites) using realistic fixtures and an injectable `Transport` / loopback
`ThreadingHTTPServer`:

- **Python unit and parser golden tests:** Verify `Cargo.lock` v3/v4, mocked
  `cargo metadata` JSON (including `proc-macro`, `custom-build`, renames, and platform
  `cfg`), `uv.lock` v1 rev 5 (including dynamic roots without `version`, markers, and
  multi-wheel selection), `pnpm-lock.yaml` v6/v9/v10 multi-doc (including nested peer
  parentheses and workspace links), `package-lock.json` v2/v3 hoisting and `os`/`cpu`
  filtering, Phase 3 `bun.lock`, `yarn.lock`, `poetry.lock`, and `pdm.lock`, and Phase 4
  `test_deps_lean.py` (`lake-manifest.json` v5–v7 and `"1.0.0"`–`"1.3.0"`,
  `lakefile.{toml,lean}`, Path A `.lake/packages/` and Path C pinned-SHA DAG
  reconstruction, Reservoir static `/index/` `ETag` `304`, and `osv.dev` commit-SHA
  queries).
- **Rate-limiter, cache, and protocol tests:** Verify token-bucket rate pacing,
  concurrent thread safety, `429` `Retry-After` backoff, atomic `os.replace` crash
  resilience, SHA-256 sharded key safety (scoped npm names, APFS case collisions),
  `deps.dev` multi-page `nextPageToken` pagination (`>100` items), OSV microsecond
  `modified` normalization, `ETag` `304` hits, and two-request HTTP `Range` ZIP metadata
  extraction against a real generated `.whl` archive.
- **Browserless Node UI contract tests (`typescript/tests/test_deps_ui.mjs`):** Verify
  zero hardcoded numeric font weights in `deps_plates.js` and `deps_app.js`, zero raw
  `#hex` or numeric `font-weight` in `deps.css`, clean `PlateRegistry` lifecycle across
  all six dependency plates (`computeLayout`, `paintBase`, `paintOverlay`, `hitTest`,
  `onClick`), Dependency Tree scope filtering, diamond-dedup and reverse root-path
  computation, HTML escaping against XSS payloads in package names/advisories, and
  Dossier Band 08 mount/unmount parity.
- **CLI, standalone HTML, live server, and packaging smoke tests:** Verify
  `vizz deps extract|build|serve|cache|audit|explore`, `vizz build --deps`,
  `vizz serve --deps` (`GET /api/deps` and `POST /api/deps/refresh-advisories` with
  non-loopback/cross-origin rejection), CycloneDX/SPDX JSON schema invariants, and
  `make verify-package` wheel bundling of `deps.css`, `deps_plates.js`, and
  `deps_app.js`.
- **Manual dogfood smoke verification (local, non-CI):** Run `vizz deps extract` and
  `vizz deps build` against `jlevy/vizz`, `jlevy/fdu`, and `jlevy/metabrowser` to verify
  live end-to-end timings, cache reuse, and standalone HTML rendering.

## Rollout Plan

1. Submit all layers as one formal GitHub PR stack via `gh stack submit --auto`, verifying
   every layer passes the full 7-job GitHub Actions matrix (`lint`, `basedpyright`,
   `pytest` on Linux/macOS, `tsc`, Node contract tests, wheel/sdist build verification).
2. Perform two-level review (per-layer independent subagent review plus final whole-stack
   review) and apply any fixes to the owning layer followed by `gh stack rebase --upstack`.
3. Hold merge until explicit user confirmation (`github-merge: confirm-session`), then
   land atomically via `gh stack merge <top-pr> --yes --squash`.

## Open Questions

All four design choices from the research brief are resolved cleanly in this plan with
reversible defaults:

1. **Dossier placement:** Ship both standalone `vizz deps build|serve` (Phase 2) and
   opt-in Dossier **Band 08 · Supply Chain** via `--deps` (Phase 5), keeping default
   `vizz build|serve` strictly offline and unchanged.
2. **`deps.dev` `v3alpha` stability:** Isolated in `vizz/deps/enrich.py` behind one
   adapter with automatic fallback to single-item `/v3/` or direct registries.
3. **HTTP/2 extra:** Keep strictly stdlib Python 3.12+ (zero new runtime dependencies);
   an optional `vizz[http2]` extra can be added later without changing public APIs.
4. **Cool-off exemptions:** Auto-read `uv.toml`, `deny.toml`, and `pnpm-workspace.yaml`
   exemptions in Phase 3, overridable via `--exempt-pkg` and `--no-auto-exempt`.

## References

- [Cross-Ecosystem Dependency Graph Research Brief](../research/research-2026-12-31-dependency-graph-ecosystems.md)
- [Vizz Design System](../design-system.md) and
  [Visual Design Principles](../design-principles.md)
- [Repository Architecture](../architecture.md) and
  [Supply-Chain Security](../../SUPPLY-CHAIN-SECURITY.md)
- [Cargo Sparse Protocol](https://doc.rust-lang.org/cargo/reference/registry-index.html),
  [uv Documentation](https://docs.astral.sh/uv/),
  [pnpm Lockfiles](https://pnpm.io/git#lockfiles),
  [deps.dev API v3](https://docs.deps.dev/api/v3/), and
  [OSV API](https://google.github.io/osv.dev/api/)

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
