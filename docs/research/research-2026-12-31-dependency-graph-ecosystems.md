# Research: Cross-Ecosystem Dependency Graph Extraction, Caching, and Visualization

**Date:** 2026-12-31

**Author:** Joshua Levy with AI research assistance

**Status:** Complete

## Overview

`vizz` maps internal repository structure—files, symbols, import cycles, commit churn,
and pull-request lineage—using `fdu >= 0.8.0`.
It does not yet inspect third-party package dependencies.
When an engineer opens an unfamiliar Rust, Python, or Node repository, internal code
structure is only half the picture: they also need to see the resolved transitive
dependency tree, which packages ship at runtime versus dev or build time, where
duplicate versions or massive transitive subtrees hide, which releases violate a
supply-chain cool-off window, and which pinned versions carry open vulnerabilities.

This research evaluates how to extract, cache, enrich, and visualize transitive
dependency graphs across **Rust (Cargo)**, **Python (`uv` and PyPI)**, and **Node
(`pnpm`, `npm`, Yarn, and Bun)** inside a small, fast, offline-capable CLI that feeds
`vizz`’s existing Canvas2D visualization plates alongside a dedicated dependency tree.

Live empirical spikes run against public repositories (`jlevy/fdu`, `jlevy/vizz`,
`jlevy/metabrowser`, plus public open-source lockfiles `get-tbd`, `tryscript`, and
`facebook/docusaurus`) establish a clear architectural winner:

1. **Parse lockfiles directly (and invoke native package-manager resolution APIs only
   where they add exact data or resolve unlocked targets).** Lockfile parsing recovers
   exact DAGs in `0.2–47 ms` with zero network calls and no package installation.
   On Rust, `cargo metadata --locked --offline` (~`480 ms` on a warm `$CARGO_HOME`)
   adds exact transitive `normal`/`build`/`dev` kinds, `cfg(...)` targets, `proc-macro`
   and `build.rs` flags, and active feature unification, falling back to `Cargo.lock`
   plus `Cargo.toml` (`25 ms`) when Cargo or its local cache is absent.
   On Python, `uv.lock` already carries the universal cross-platform DAG, exact runtime,
   extra, and dev-group scopes, and 100% of local wheel/sdist byte sizes and upload
   timestamps (`6.5–47 ms`), while `uv lock --no-config --no-build` safely resolves
   unlocked or remote PyPI specs without executing `setup.py`.
   On Node, stdlib parsers for `pnpm-lock.yaml` (v6/v9/v10), `package-lock.json`
   (v2/v3), `bun.lock`, and `yarn.lock` run `14×` to `4,895×` faster than `pnpm list`
   and `npm ls` without unrolling the DAG into a multi-megabyte tree.
2. **Enrich in two tiers over a per-host rate-limited thread pool and an idempotent
   file cache.** Default **Tier-1 Fast Batch** (`api.deps.dev/v3alpha/versionbatch`,
   `projectbatch`, and `api.osv.dev/v1/querybatch`) enriched **100.0%** of 482 external
   packages across all three ecosystems in **4.95 s cold** (`2.23 s` for 260 packages)
   using only **7–10 HTTP calls** (`96–156 KB` gzipped), **0.14–0.23 s warm offline**,
   and **0.77–1.06 s** for a fresh CVE-only pass (`870 B–1.5 KB` wire).
   Opt-in **Tier-2 Deep Registry Enrichment** (`index.crates.io`, PyPI PEP 658
   `<wheel_url>.metadata` or versioned JSON, and npm single-version `/<pkg>/<ver>`)
   adds exact latest versions, yank flags, and unpacked byte sizes with verified 100%
   HTTP `304 Not Modified` revalidation (`-99.8%` wire bandwidth on refresh).
3. **Require zero new runtime dependencies in `vizz`.** Every parser, per-host
   token-bucket rate limiter, keep-alive HTTPS client, atomic file cache, and graph
   metric in the prototype ran on Python 3.12+ stdlib alone, preserving `vizz`’s single
   runtime dependency (`fdu >= 0.8.0`) and 14-day supply-chain cool-off policy.

## Questions to Answer

1. How do the leading package managers for Rust (`Cargo`), Python (`uv`), and Node
   (`pnpm` and `npm`) represent and resolve transitive dependency graphs, and what
   programmatic or CLI APIs expose that data without installing dependencies or running
   untrusted build scripts?
2. What direct registry endpoints, headers, payload sizes, `ETag` behaviors, and rate
   limits govern `index.crates.io`, `crates.io/api/v1`, `pypi.org` (PEP 691, PEP 658,
   JSON API, and HTTP `Range` wheel reads), and `registry.npmjs.org` (full, abbreviated,
   and single-version endpoints)?
3. How reliable are cross-ecosystem aggregators (`api.deps.dev`) and vulnerability feeds
   (`api.osv.dev`) in live use across Cargo, PyPI, and npm, and where do existing tools
   (`osv-scanner`, `syft`, `trivy`, `cdxgen`, `guppy`, `npmgraph`) fall short for
   interactive visualization?
4. How should a fixed, small CLI design its per-registry rate-limited thread pool and
   idempotent file cache so cold extraction takes seconds, warm reloads take fractions
   of a second offline, and advisory or version refreshes stay polite and minimal?
5. What unified cross-ecosystem graph schema preserves exact version identity, runtime
   versus dev, build, optional, and peer grouping, duplicate versions, exclusive subtree
   weight, supply-chain cool-off age, and per-release CVEs?
6. How does that schema map onto `vizz`’s existing Canvas2D visualization plates, OKLCH
   design tokens, and a dedicated modern dependency tree view?

## Scope

**Included:**

- Live protocol measurements and resolution spikes across Rust (`Cargo`), Python (`uv`
  and PyPI), and Node (`pnpm`, `npm`, Yarn, and Bun) collected on 2026-12-31.
- Read-only local lockfile benchmarks against public repositories `jlevy/fdu`
  (`Cargo.lock`, `package-lock.json`), `jlevy/vizz` (`python/uv.lock`,
  `typescript/pnpm-lock.yaml`), `jlevy/metabrowser` (`uv.lock`, `package-lock.json`),
  and public open-source stress fixtures (`get-tbd`, `tryscript`, and
  `facebook/docusaurus` `pnpm-lock.yaml`).
- Live HTTPS probes against `index.crates.io`, `crates.io/api/v1`,
  `static.crates.io/db-dump.tar.gz`, `pypi.org`, `files.pythonhosted.org`,
  `registry.npmjs.org`, `api.npmjs.org`, `api.deps.dev`, and `api.osv.dev`.
- An end-to-end Python 3.12+ stdlib CLI prototype exercising multi-ecosystem parsing,
  per-host token-bucket rate limiting, keep-alive connection pooling, atomic disk
  caching, `ETag`/`304` conditional refresh, OSV advisory hydration, and remote
  single-package exploration (`cargo:clap`, `pypi:fastapi`, `npm:express`).
- Concrete schema (`vizz.deps/1`), CLI command design, and plate-by-plate mapping to
  `vizz`’s existing visualization architecture.

**Excluded:**

- Writing production `vizz deps` code or UI plates in this branch (tracked for follow-up
  implementation after review).
- Private/authenticated registries (Artifactory, GitHub Packages, AWS CodeArtifact,
  `.npmrc` / `.netrc` credential providers) beyond noting cache-key and auth hooks.
- Ecosystems outside Rust, Python, and Node (Go, Maven, NuGet, RubyGems, SwiftPM); the
  `purl`-keyed schema accommodates them without redesign.
- Modifying any benchmarked repository or executing any `npm install`, `cargo build`,
  or `setup.py` lifecycle code.

## Executive Summary of Empirical Findings

Live measurements across 482 external packages (`179` Cargo, `80` PyPI, `223` npm across
six lockfiles, plus remote single-package probes) exposed seven behaviors that diverge
sharply from documentation summaries and common assumptions:

1. **`deps.dev` batch endpoints silently paginate at 100 items per page.**
   `POST /v3alpha/versionbatch` and `POST /v3alpha/projectbatch` accept up to `5,000`
   queries in one request body, yet return **at most 100 responses per page** alongside
   a `nextPageToken`.
   The stable `/v3/versionbatch` path returns HTTP `404`; batch endpoints exist only
   under `/v3alpha/`.
   Clients that ignore `nextPageToken` silently drop every package past `#100` while
   receiving HTTP `200` and an empty error list.
   With pagination enabled, `versionbatch` achieved **100.0% hits** across all three
   ecosystems (`179/179` Cargo in `814 ms`, `70/70` single-repo PyPI in `222 ms`,
   `223/223` npm in `863 ms`) at `93.6%–93.8%` gzip compression.
2. **`deps.dev :dependencies` is not a reliable universal graph resolver.**
   - **Cargo:** `5` of `7` mainstream crates from `jlevy/fdu` (`clap`, `notify`,
     `thiserror`, `serde_json`, `pyo3`) returned HTTP `200` with **zero nodes** and an
     error string—three because `deps.dev` tried to resolve `dev-dependencies`
     (`trycmd`, `trybuild`) and failed, and two because of a hyphen/underscore
     normalization bug (`objc2_core_foundation`, `regex_automata`).
     The two crates that succeeded (`pulldown-cmark`, `tempfile`) drifted to newer patch
     versions and added 16 crates not present in `fdu`’s lockfile due to default features
     and dev dependencies.
   - **PyPI:** `:dependencies` lagged behind PyPI by **days to more than two weeks**—all
     five `fastapi` releases up to 14 days old (`0.168.4` through `0.170.9`) and
     `metabrowser==0.20.0` returned HTTP `404 dependencies not found`, even while
     `/versionbatch` and `:requirements` returned `200 OK` within an hour of release.
     When present, `:dependencies` resolves only default runtime packages for one target
     platform, omitting extras, dev groups, and cross-platform markers.
   - **npm:** `:dependencies` matched real resolution closely for default runtime graphs
     (`eslint@9.39.4`: `86` nodes and `105` edges in `257 ms` / `1.94 KB` versus `86`
     nodes and `106` edges in `get-tbd`’s `pnpm-lock.yaml`; `express@5.3.0`: `68` nodes
     and `127` edges in `290 ms`), making it useful for remote npm exploration, though
     edges carry no `optional` or `peer` kind tags unless paired with `:requirements`.
3. **npm abbreviated packuments (`install-v1+json`) are a bandwidth trap for pinned
   lockfiles.**
   On high-version packages, `Accept: application/vnd.npm.install-v1+json` trims wire
   size by only `15%–22%` (`typescript@5.8.3`, 3,918 versions: `1,709 KB` wire /
   `8.84 MB` decoded versus `2,037 KB` full) while stripping `license`, `time`,
   `repository`, `maintainers`, and `scripts`.
   In contrast, the **single-version endpoint** `GET /<pkg>/<ver>` returns `0.95–2.83 KB`
   gzipped (`typescript@5.8.3`: `1.84 KB`, a **`1,108×` reduction**; `react@19.1.0`:
   `0.95 KB`, a **`1,467×` reduction**), keeps `dist.unpackedSize`, `dist.fileCount`,
   `license`, `deprecated`, `repository`, `maintainers`, and `scripts`, and is immutable
   once published (only `deprecated` can change later, which `deps.dev` refreshes in
   batch).
4. **PyPI PEP 691 Simple API is also a bandwidth trap when you already have `uv.lock`.**
   Simple API JSON lists every historical wheel of every version (`pydantic-core` alone
   is `1.61 MB` gzipped / `9.94 MB` decoded; 15 `metabrowser` packages cost `2.91 MB`
   wire and `2,658 ms`).
   `uv.lock` already embeds 100% of sdist and per-platform wheel URLs, SHA-256 digests,
   byte sizes, and ISO-8601 `upload-time` locally.
   When full Core Metadata (`License-Expression`, `Requires-Dist`, `Project-URL`) is
   needed, fetching `<wheel_url>.metadata` directly from `files.pythonhosted.org` hit
   `15/15` (`100%`) in `341 ms` using `79.7 KB` wire (**`36.5×` smaller and `7.8×`
   faster** than Simple API), with `Cache-Control: max-age=365000000, immutable`.
   When `.metadata` is absent on private or legacy wheels, a two-request HTTP `Range`
   ZIP Central Directory read cut transfer by **`96.5%–97.6%`** (`pypdfium2` `3.71 MB`
   wheel read in `90.0 KB`).
5. **PEP 751 `pylock.toml` cannot supply a dependency graph.**
   `uv export --format pylock.toml` produces a flat `[[packages]]` list with **zero
   dependency edges** (`pylock_has_dep_edges = False` on both `vizz/python` and
   `metabrowser`).
   PEP 751 makes `[[packages.dependencies]]` optional and forbids installers from
   relying on it, so `uv` omits it.
   `uv.lock` (`version = 1`, `revision = 5`) remains the authoritative Python graph
   artifact.
6. **Cargo’s Sparse Index (`index.crates.io`) serves uncompressed full history.**
   Even with `Accept-Encoding: gzip, deflate, br`, Fastly/S3 returns `text/plain` NDJSON
   uncompressed (`clap` = `919 KB`, `syn` = `669 KB`, `oxc_parser` = `555 KB`,
   `windows-sys` = `503 KB`; 15 crates = `4.22 MB`).
   Full lockfile polling transfers `~20–50 MB` cold, though `If-None-Match` returns
   `304 Not Modified` (`0 B` body) on 100% of warm revalidations and HTTP/2 multiplexing
   (`742 ms` for 15 crates) beats HTTP/1.1 multi-threaded cold TLS (`2,761 ms`) by
   `3.7×`.
7. **Live runs caught real security, cool-off, and platform-bloat signals—plus an OSV
   timestamp pitfall.**
   - `osv.dev` `/v1/querybatch` truncates `modified` timestamps to microseconds while
     `/v1/vulns/<id>` returns nanoseconds; naive string comparison causes spurious
     re-fetches on every advisory refresh unless normalized to microseconds.
   - Both `deps.dev` and `osv.dev` caught a live runtime vulnerability in `jlevy/fdu`:
     `RUSTSEC-2026-0486` (`GHSA-jh2m-fhpj-3vr7`) on `pkg:cargo/rustix@1.1.4` (fixed in
     `1.1.6`).
   - Release-age auditing caught `pkg:pypi/kpress@0.4.0` at `1.5` days old inside
     `jlevy/metabrowser`—a first-party package explicitly exempted in `uv.toml`, showing
     why cool-off audits need a configurable `firstPartyExceptions` allowlist.
   - In `jlevy/fdu`, `26` cross-platform optional `@esbuild/*` binaries (`openharmony`,
     `android`, `aix`, `mips64el`) accounted for `~290 MB` of the `313.3 MB` total npm
     lockfile `unpackedSize`, and `Cargo.lock` held `4` impossible-platform Apple
     Objective-C crates (`dispatch2`, `block2`, `objc2`, `objc2-encode`) reachable only
     through a Windows-gated `ctrlc` dependency.

### At-a-Glance Cross-Ecosystem Summary

| Dimension | Rust (Cargo) | Python (`uv` and PyPI) | Node (`pnpm`, `npm`, Yarn, Bun) |
| --- | --- | --- | --- |
| **Primary local graph source** | `cargo metadata --locked --offline` (`480 ms`) → fallback `Cargo.lock` and `Cargo.toml` (`25 ms`) | Direct `uv.lock` and `pyproject.toml` (`6.5–47 ms`); fallback `poetry.lock` / `pdm.lock` | Direct `pnpm-lock.yaml` (`0.2–45 ms`), `package-lock.json` (`0.8–2.0 ms`), `bun.lock`, `yarn.lock` |
| **Unlocked / remote graph solver** | Sparse Index (`index.crates.io`) feature-aware BFS (or `cargo generate-lockfile` in temp dir) | `uv lock --directory <tmp> --no-config --no-build` (`236 ms` warm / `1.3 s` cold) | `deps.dev :dependencies` and `:requirements` (`~260 ms` and `~200 ms`) or `pnpm install --lockfile-only --ignore-scripts` |
| **Exact scope separation** | `normal`, `build`, `dev`, `optional`, `cfg(...)` target (requires `cargo metadata` or Sparse Index for transitive `build`) | `runtime`, `optional[extra]`, `dev[group]`, PEP 508 markers (all local in `uv.lock`) | `runtime`, `dev`, `optional`, `peer`, `peer_optional`, `workspace` (BFS from importers) |
| **Local byte sizes and dates** | Neither in `Cargo.lock`; `cargo metadata` gives licenses/repos/MSRV locally when warm | **100% local in `uv.lock`** (`sdist` and per-platform `wheel` bytes and `upload-time`) | Licenses and `hasInstallScript` in `package-lock.json`; sizes via `/<pkg>/<ver>` (`~1.5 KB`/pkg) |
| **Tier-1 batch enrichment** | `deps.dev` `versionbatch` (`179/179`, `814 ms`) and `osv.dev` `querybatch` (`588 ms`) | `deps.dev` `versionbatch` (`70/70`, `222 ms`, 50% PEP 740 verified) and `osv.dev` (`566 ms`) | `deps.dev` `versionbatch` (`223/223`, `863 ms`, 56.5% SLSA v1) and `osv.dev` (`908 ms` median) |
| **Best direct registry call** | `index.crates.io/<hash>/<crate>` (HTTP/2 and `ETag` `304`; avoid `crates.io/api/v1` `<=1 req/s`) | `<wheel_url>.metadata` (`immutable`, `341 ms`/15) or `/pypi/<pkg>/<ver>/json` (`ETag` `304`) | `registry.npmjs.org/<enc_pkg>/<ver>` (`~1.5 KB`, immutable; avoid full/abbreviated packuments for metadata) |
| **Canonical PURL** | `pkg:cargo/<name>@<version>` | `pkg:pypi/<pep503-name>@<version>` | `pkg:npm/<%40scope/>?<name>@<version>` |

## Ecosystem Deep Dives and Empirical Benchmarks

### Rust (Cargo and crates.io)

#### Local Resolution Semantics and Manifest Formats

Rust workspaces center on `Cargo.toml` (manifest, workspace inheritance, feature tables,
optional dependencies, target-specific `cfg(...)` tables) and `Cargo.lock`.
`Cargo.lock` `version = 4` became Cargo’s default writer in Rust 1.83 (parser stabilized
in Rust 1.78) and keeps the same `[[package]]` structure as `version = 3`, changing
only canonical URL percent-encoding on `source` strings.
Modern Edition 2024 workspaces default to `resolver = "3"`, which adds MSRV-aware
resolution (`resolver.incompatible-rust-versions = "fallback"`) on top of Cargo’s v2
feature resolver (splitting host build/proc-macro features from target features).

Evaluating `jlevy/fdu` (a 3-crate workspace: `fdu-core`, `fdu`, `fdu-py`, `edition = "2024"`,
`resolver = "3"`, `Cargo.lock` v4 with `182` packages and `458` lock edges) exposed five
structural realities that raw `Cargo.lock` parsing misses:

- **Build-only and dev-only reachability:** Of `fdu`’s `179` third-party crates, `167`
  are normal-reachable, **`10` are build-only** (`autocfg`, `cfg_aliases`, `chacha20`,
  `cpufeatures`, `phf_codegen`, `pyo3-build-config`, `rand`, `rand_core`,
  `ruff_unicode_names2_generator`, `target-lexicon`), and **`2` are dev-only**
  (`serde_json@1.0.157`, `tempfile@3.27.0`).
  `rand` and `chacha20` never enter the compiled `fdu` binary—they run only inside
  `phf_codegen`’s build script.
  Because `Cargo.lock` stores a flat `dependencies = [...]` array per package without
  edge kinds, pure `Cargo.lock` parsing cannot distinguish those 10 build-only crates
  from runtime dependencies.
- **Compile-time code execution surface:** `cargo metadata`’s `packages[].targets[].kind`
  identifies **`17` `proc-macro` crates** and **`26` `custom-build` (`build.rs`) crates**
  in `fdu`.
  Neither `Cargo.lock` nor the Sparse Index records these flags, yet they govern what
  runs arbitrary native code during compilation.
- **Impossible-platform phantom crates:** In `fdu`, the `fdu` binary depends on `ctrlc`
  only under `cfg(windows)`, while `ctrlc` depends on `dispatch2`, `block2`, `objc2`,
  and `objc2-encode` under `cfg(target_vendor = "apple")`.
  Because `Cargo.lock` unions all target `cfg(...)` branches without intersecting nested
  predicates, **4 Apple Objective-C crates sit in `Cargo.lock` that can never compile on
  any target**.
  `cargo metadata --filter-platform aarch64-apple-darwin` drops 22 crates (`182 -> 160`)
  and `--filter-platform x86_64-pc-windows-msvc` drops 21 (`182 -> 161`), and both drop
  those 4 phantom crates.
- **Renamed dependencies and multiple versions:** `Cargo.lock` disambiguates multi-version
  crates (`syn 2.0.119` and `syn 3.0.3` coexist in `fdu`) via `"name version"` entries
  (19 entries in `fdu`), while `cargo metadata` preserves `4` renamed transitive edges
  (such as `rustix@1.1.4` importing `errno@0.3.14` as `libc_errno`).
  Modern Cargo (1.77+) emits URI-style opaque `PackageIdSpec` strings
  (`registry+https://github.com/rust-lang/crates.io-index#aho-corasick@1.1.5`) instead
  of legacy space-separated IDs; consumers should treat `id` strictly as an opaque join
  key to `packages[].id`.
- **Workspace feature unification:** Running `cargo metadata --no-default-features` at
  the workspace root kept `fdu-core`’s `watch` and `structure` build features enabled
  because sibling member `fdu-py` declared them unconditionally.
  Per-crate feature slicing requires `--manifest-path crates/<member>/Cargo.toml` or
  simulation via `guppy`.

#### Empirical Benchmark Results on `jlevy/fdu` (182 Packages, 458 Edges)

| Approach | Scope Tested | Wall Time | Wire / Decoded Payload | Graph and Metadata Coverage | Requirements and Failure Mode |
| --- | --- | ---: | --- | --- | --- |
| **Pure-Python `tomllib`** (`Cargo.lock` and 4 `Cargo.toml`s) | Full workspace (`182` pkgs) | **25.0 ms** median (`45.6 ms` cold) | `44.2 KB` local | Exact locked versions and direct workspace kinds; no transitive `build` kinds, `cfg`, `proc-macro`/`build.rs`, licenses, or MSRV. | Zero external tools or network. |
| **`cargo metadata --format-version 1 --locked --offline`** | Full workspace (`182` pkgs, `476` `dep_kinds`) | **480.1 ms** median (`702.4 ms` online) | `811.9 KB` JSON | Exact `normal` (`466`), `build` (`6`), `dev` (`4`), `60` `cfg(...)` targets, `4` renames, `17` `proc-macro`, `26` `build.rs`; `100%` local `license`/`repository`/`description`/`edition`, `81%` `rust_version`. | Requires `cargo` and a **warm `$CARGO_HOME`**; **exits `101`** on empty `$CARGO_HOME` with `--offline` (`236 ms`). |
| **`cargo metadata --no-deps`** | Workspace members (`3` pkgs) | **148.4 ms** median (`94.9 ms` cold) | `15.8 KB` JSON | Inheritance-resolved workspace layout and targets; `resolve: null`. | Requires `cargo`; works offline on empty `$CARGO_HOME`. |
| **`cargo metadata --filter-platform <triple>`** | macOS arm64 / Windows x64 | **486.9 ms** / **462.1 ms** | `~720 KB` JSON | Exact target reachability (`160` macOS / `161` Windows pkgs); exposes 4 phantom crates. | Same as `cargo metadata`. |
| **`cargo tree --workspace --locked --offline`** | `-e normal,dev,build` / `-e normal` | **350.8 ms** / **476.0 ms** | `414` / `381` text lines | Human text format; poor machine schema compared to `cargo metadata`. | Same as `cargo metadata`. |
| **Sparse Index (`index.crates.io`)** | `15` diverse crates (`syn`, `clap`, `windows-sys`, `oxc_parser`, ...) | **742.1 ms** (`curl --http2 -Z` 8-way); `1,486 ms` HTTP/1.1 keep-alive; `2,761 ms` 8-thread cold TLS | **4.22 MB / 4.22 MB** *(uncompressed!)* | Full version history, `deps[].kind`, `target`, `optional`, `package` (renames), `features` and `features2`, `cksum`, `yanked`, `rust_version`, `pubtime` (`100%` backfilled). `304`: `15/15`, `0 B`. | No rate limit (Fastly CDN); needs HTTP/2 and `ETag` cache to avoid `30–50 MB` cold pulls. |
| **`deps.dev` `POST /v3alpha/versionbatch`** | All `179` external crates (2 pages: `100 + 79`) | **814.1 ms** | **12.7 KB** gzip (`168.5 KB` dec) | **`179/179` (`100%`)**: SPDX `licenses`, `publishedAt`, `links`, `relatedProjects` (`112` repos), `isDefault` (`90/179` latest), `cooldown`, `advisoryKeys` (`RUSTSEC-2026-0486`). | `v3alpha`-only (`/v3/` = `404`); paginates at `100`/page (`nextPageToken`). |
| **`deps.dev` `POST /v3alpha/projectbatch`** | `100` unique GitHub `SOURCE_REPO`s | **381.6 ms** (1 page) | **39.4 KB** gzip (`720.2 KB` dec) | `100/100` repos; `70/100` OpenSSF Scorecard (median `4.6`, range `2.3–7.3`), stars, forks, open issues. | Paginates at `100`/page. |
| **`deps.dev` `GET .../v3/...:dependencies`** | `7` crates (`clap`, `notify`, `pyo3`, ...) | `165–295 ms` each | `93–614 B` gzip | **Broken for Rust:** `5/7` returned `0` nodes (`no candidates found`); `2/7` drifted badly (`pulldown-cmark`: `20` remote vs `4` local). | Do not use for Cargo graphs. |
| **`osv.dev` `POST /v1/querybatch`** | All `179` external crates (1 POST) | **588.1 ms** (`+523 ms` for 1 detail) | **627 B** (`2.2 KB` detail) | Caught `RUSTSEC-2026-0486` (`GHSA-jh2m-fhpj-3vr7`) on `rustix@1.1.4`, matching `deps.dev`. | `1,000` queries/batch cap; batch returns `{id, modified}` stubs only. |
| **`crates.io` REST API (`/api/v1/crates/...`)** | `clap`, `thiserror`, `thiserror/2.0.19` | `409–778 ms` (`+1.1 s` sleep) | All vers: `104 KB` (`clap`), `20 KB` (`thiserror`); Single ver: **`934 B`** | Exclusive fields: `downloads`, `recent_downloads`, `crate_size`, `published_by`, `yank_message`, `linecounts`, `trustpub_data` (OIDC), `categories`, `keywords`. | **Strict `<= 1 req/s`** crawler limit and mandatory `User-Agent`; no `ETag`; `179` crates takes `>= 3 min`. |
| **Daily DB Dump (`static.crates.io/db-dump.tar.gz`)** | `HEAD` probe | `457.3 ms` | **2.68 GiB** (`2,879,363,323 B`) | Full daily PostgreSQL CSV export. | Bulk server indexing only; unsuitable for a local CLI. |

#### Direct Registry Protocol Notes and Existing Rust Tools

Cargo’s Sparse Index (`https://index.crates.io/`) hashes lowercase crate names while
preserving literal hyphens and underscores (`1/<name>`, `2/<name>`, `3/<c1>/<name>`,
`<c1><c2>/<c3><c4>/<name>`; `oxc_parser` maps to `/ox/c_/oxc_parser`).
When `v == 2` on an NDJSON line, parsers must merge `features` and `features2` (the
latter encodes `dep:` namespaced features and `foo?/bar` weak dependency features) and
use `dep.package` when present for renamed crates (`pyo3@0.29.0` declares
`name: "jiff-02", package: "jiff"`).
Cargo’s local cache under `$CARGO_HOME/registry/index/index.crates.io-*` stores the same
entries on disk; crates like Embark’s `tame-index` read that cache without HTTP.

Existing Rust graph libraries—`cargo_metadata`, `guppy` (Meta/Oxide, simulating exact
feature unification and target `cfg` filtering), `krates` (Embark, powering
`cargo-deny`), `cargo-audit` (RustSec advisory DB), `cargo-supply-chain` (publisher and
`build.rs`/`proc-macro` risk auditing), `cargo-cyclonedx`, and `cargo-bloat`—are strong
Rust-native references.
Inside a Python-hosted multi-ecosystem CLI, invoking `cargo metadata --locked --offline`
when warm and falling back to stdlib `tomllib` on `Cargo.lock` plus `Cargo.toml`
captures the exact same graph without compiling or shipping a second Rust binary.

---

### Python (`uv` and PyPI)

#### `uv` Resolution Mechanics and Lockfile Comparison

`uv` resolves Python graphs an order of magnitude faster than legacy pip resolvers by
combining four design choices: a Rust PubGrub solver that forks across PEP 508
environment markers and `requires-python` intervals for universal cross-platform lockfiles;
PEP 691 JSON Simple API plus PEP 658/714 `.metadata` sidecars so wheels never need to be
downloaded; an HTTP `Range` ZIP fallback when `.metadata` is missing; and a disk cache
keyed by `ETag` and content-addressed hashes.

Inspecting `jlevy/vizz/python/uv.lock` (`15` packages) and `jlevy/metabrowser/uv.lock`
(`71` packages, `111` edges, `541` wheels, `version = 1`, `revision = 5`) showed that
`uv.lock` is the richest local dependency artifact across all three ecosystems:

- Every third-party `[[package]]` already records `url`, `sha256`, `size` (bytes), and
  ISO-8601 `upload-time` for both `sdist` and **every platform wheel** (`14/14` in
  `vizz`, `70/70` in `metabrowser`).
- Workspace roots separate `[package].dependencies` (runtime),
  `[package.optional-dependencies].<extra>`, and `[package.dev-dependencies].<group>`
  explicitly, plus `[options].exclude-newer-span` (`"P14D"`) and per-package exemptions
  (`[options.exclude-newer-package]`).
- Multi-version universal forks store distinct `[[package]]` entries sharing `name` with
  different `version`, referenced on edges as `{ name = "...", version = "...", marker = "..." }`.

| Source Format | Format | Transitive Edges | Scope Separation (Runtime / Extra / Dev) | Local Wheel Sizes and Upload Times | Key Limitation |
| --- | --- | --- | --- | --- | --- |
| **`uv.lock`** (`v1 rev 5`) | TOML | Yes (universal DAG and markers) | Yes (`dependencies`, `optional-dependencies`, `dev-dependencies.<group>`) | Yes (`100%`) | Dynamic-version root packages (`uv-dynamic-versioning`, `hatch-vcs`) omit `version` on the editable root (`metabrowser`). |
| **`poetry.lock`** (v1 / v2) | TOML | Yes (`[package.dependencies]`) | Partial (`groups` in v2 / `category` in v1; `[package.extras]`) | No | Edges store version specifiers, not resolved node IDs. |
| **`pdm.lock`** | TOML | Yes (`dependencies` PEP 508 strings) | Yes (`groups` per package) | No | Requires parsing PEP 508 requirement strings to recover edges. |
| **`pylock.toml`** (PEP 751) | TOML | **No** (`uv` omits optional deps) | Markers and `dependency-groups` | Yes | Flat installer snapshot; cannot reconstruct graph topology. |
| **`Pipfile.lock`** | JSON | **No** (flat `default` and `develop`) | Runtime versus `develop` | No | Requires registry metadata or re-resolution to build edges. |
| **`requirements.txt`** | Text | Only if `# via ...` comments exist | None | No | Fragile; mixes `-r`, `-c`, VCS URLs, and unpinned ranges. |
| **`pyproject.toml`** | TOML | Direct specs only | Yes (`dependencies`, `optional-dependencies`, `dependency-groups`, `build-system`) | No | Unresolved; needs `uv lock` or remote resolution. |
| **`importlib.metadata`** (`.venv`) | `.dist-info` | Approximate (`Requires-Dist` re-parse) | **Lost** (flattened into `site-packages`) | Unpacked `RECORD` only | Host-platform-only (missed `colorama` and `httpx2-jsfetch` in `metabrowser`: `68` installed vs `71` locked); `294 ms` vs `35–47 ms` for `uv.lock`. |

#### Empirical Benchmark Results on `jlevy/vizz` and `jlevy/metabrowser`

Host: Python `3.13.7`, `uv 0.13.10`, `aarch64-apple-darwin`, measured 2026-12-31.

| Approach and Target | Scope | Wall Time | Wire / Decoded Payload | Nodes, Edges, and Coverage | Notes |
| --- | --- | ---: | --- | --- | --- |
| **`tomllib` on `uv.lock` and `pyproject.toml`** (`vizz/python`) | Full lock (`15` pkgs) | **6.5 ms** median (`21.6 ms` cold) | `19.8 KB` local | `15` pkgs (`1` runtime, `13` dev/build), `16` edges, `14/14` wheel sizes (`3.9 MB` rt / `85.9 MB` all macOS) and `upload-time`. | Zero subprocesses, zero HTTP. |
| **`tomllib` on `uv.lock` and `pyproject.toml`** (`metabrowser`) | Full lock (`71` pkgs) | **34.9 ms** first / **47.3 ms** median | `209.0 KB` local | `71` pkgs (`46` rt, `1` optional extra, `23` dev/build), `111` edges (`12` markers), `541` wheels (`13.5 MB` rt / `94.7 MB` all macOS). | Clean 3-way scope split (`runtime` vs `extra` vs `dev-group`). |
| **`importlib.metadata`** (`metabrowser/.venv`) | Installed venv | `293.7 ms` | Local `.dist-info` | `68` dists (misses `2` non-host marker pkgs); `40/68` (`58.8%`) PEP 639 `License-Expression`. | Loses scopes, markers, and wheel sizes. |
| **`uv tree --frozen --universal --all-groups --format json`** (`metabrowser`) | Full lock | **50.1–84.2 ms** | `300.7 KB` stdout | `71` pkg nodes (`+4` virtual group nodes), `112` edges. | Requires `--preview-features json-output`; `--no-dev` still includes optional extras (`48` pkgs). |
| **`uv export --format pylock.toml` / `cyclonedx1.5`** (`metabrowser`) | Full lock | `64–91 ms` / `55–70 ms` | Local stdout | `pylock`: `70` pkgs, **`0` edges**; `cyclonedx`: `69` components, `70` dep lists. | `pylock.toml` drops all edges; CycloneDX omits extras unless `--all-extras`. |
| **Remote `fastapi` via `uv pip compile - --no-config --universal`** | Latest PyPI (`0.170.9`) | **1,283 ms** cold / **44.0 ms** warm | PyPI Simple and `.metadata` | `11` pkgs with `# via` edges; zero venv or install. | `uv lock --directory <tmp> --no-config --no-build` ran in `236 ms` warm and emitted a full `uv.lock`. |
| **PEP 691 Simple and PEP 658 `.metadata`** (`15` `metabrowser` pkgs, 8 threads) | `15` PyPI pkgs | `2,657.9 ms` | **2,907.8 KB** (`16.92 MB` dec) | `15/15` (`100%`) `core-metadata`; `304` on Simple (`123 ms`, `0 B`). | Bandwidth trap: `pydantic-core` alone was `1.61 MB` wire / `9.94 MB` decoded. |
| **Direct `<wheel_url>.metadata` from `uv.lock`** (`15` pkgs, 8 threads) | `15` PyPI pkgs | **341.3 ms** | **79.7 KB** (`270.7 KB` dec) | **`15/15` (`100%`)** hits; `Cache-Control: max-age=365000000, immutable`. | **`36.5×` smaller and `7.8×` faster** than Simple API; `files.pythonhosted.org` ignores `If-None-Match` (cache permanently by URL/SHA-256). |
| **PyPI Versioned JSON `/pypi/<pkg>/<ver>/json`** (`15` pkgs, 8 threads) | `15` PyPI pkgs | **441.9 ms** | **153.1 KB** (`657.2 KB` dec) | `15/15` hits; `304` works (`138 ms`, `0 B`); adds `yanked` and `yanked_reason`. | Never call unversioned `/pypi/<pkg>/json` (`pydantic` = `341 KB` wire / `1.90 MB` dec vs `20.8 KB` versioned). |
| **HTTP `Range` ZIP wheel fallback** (`pypdfium2`, `pydantic-core`) | `2` native wheels | `426 ms` / `272 ms` | **`90.0 KB` / `68.5 KB`** | **`97.58%` / `96.49%` saved** vs `3.71 MB` / `1.95 MB` full wheels (2 requests each). | Clean fallback when a private index or legacy wheel lacks `.metadata`. |
| **`deps.dev` `POST /v3alpha/versionbatch`** (`metabrowser`) | All `70` PyPI pkgs (1 POST) | **221.5 ms** | **9.7 KB** (`97.6 KB` dec) | **`70/70` (`100%`)**: SPDX licenses, `publishedAt`, `67/70` repos, **`35/70` (`50%`) verified PEP 740 attestations**. | Fastest bulk enricher. |
| **`deps.dev` `POST /v3alpha/projectbatch`** (`metabrowser`) | `65` GitHub repos (1 POST) | **354.4 ms** | **25.4 KB** | `62/65` stars/forks; `44/65` (`67.7%`) OpenSSF Scorecard. | Single-call health signals. |
| **`osv.dev` `POST /v1/querybatch`** (`metabrowser`) | All `70` PyPI pkgs (1 POST) | **566.1 ms** | **223 B** | `70/70` checked (`0` vulns; control `requests==2.25.0` returned `8` vulns, `starlette==0.36.0` returned `14`). | `1,000` queries/batch cap. |
| **`deps.dev` `GET .../v3/...:dependencies`** | `15` locked and `6` recent `fastapi` | `181–324 ms` each | `1–2 KB` each | `15/15` on older locked pkgs; **`404`** on `fastapi` `<=14d` old (`0.168.4–0.170.9`) and `metabrowser==0.20.0`. | Multi-week freshness lag; collapses markers and drops extras/dev groups. |

#### Python Gotchas and Safety Boundaries

1. **Dynamic `sdist` (`setup.py`) execution risk:** Sdist-only packages without static
   `Requires-Dist` require running PEP 517 `prepare_metadata_for_build_wheel`—arbitrary
   code execution.
   When invoking `uv lock` on an unlocked manifest or remote package, passing
   **`--no-build`** blocks arbitrary build-script execution completely, failing loudly on
   sdist-only packages unless the user opts in.
2. **`uv.toml` upward config inheritance:** `uv pip compile` and `uv lock` walk parent
   directories for `uv.toml`.
   Running inside a repo with `exclude-newer = "14 days"` silently pinned remote
   `fastapi` to `0.168.4` instead of `0.170.9`.
   Standalone remote inspection must pass `--no-config`.
3. **Three-way license fragmentation:** Across 15 sampled `metabrowser` packages,
   `10/15` (`66.7%`) provided PEP 639 `license_expression`, `4/15` (`26.7%`) had legacy
   `info.license` only (including free-form strings like `pypdfium2`), and `1/15`
   (`colorama==0.4.6`) had `null` in both fields with its license only in `classifiers`
   (`"License :: OSI Approved :: BSD License"`).
   Always check `deps.dev` normalized SPDX first, then fall back across
   `license_expression -> license -> classifiers`.
4. **Target-platform wheel size selection:** Native packages like `nh3` (`55` wheels)
   and `pydantic-core` (`48` wheels) embed dozens of platform wheels inside `uv.lock`.
   Size metrics must select one target wheel (host platform or canonical
   `manylinux_x86_64` / `macosx_arm64` fallback to `py3-none-any` / `sdist`), never sum
   all `541` wheels.
5. **PEP 503 normalization and dynamic roots:** Always normalize names via
   `re.sub(r"[-_.]+", "-", name).lower()` (`ruamel.yaml` -> `ruamel-yaml`), and allow
   editable local roots to have no `version` key.
6. **`pypistats.org` download counts:** Strictly rate-limited (`~5 req/s`, `~30 req/min`
   per IP), so keep it opt-in for single-package inspection with a 24-hour local cache.

---

### Node (`pnpm`, `npm`, Yarn, and Bun)

#### Lockfile Architectures and Zero-Dependency Parsing

Node projects split across four lockfile families:

- **`pnpm-lock.yaml` (v6, v9, and v10 multi-doc):**
  `lockfileVersion: '9.0'` (pnpm v9 and v10) separates deduplicated per-`name@ver`
  metadata in `packages:` (`resolution`, `peerDependencies`, `engines`, `os`, `cpu`,
  `hasBin`, `deprecated`) from peer-context transitive edges in `snapshots:`.
  Unlike v6, **v9 stores no `dev` flag anywhere in `packages:` or `snapshots:`**—runtime,
  optional, and dev-only membership must be computed by BFS reachability from
  `importers[*].dependencies`, `optionalDependencies`, and `devDependencies`, while
  cross-referencing `packages[name@ver].peerDependencies` distinguishes `peer` and
  `peer_optional` edges from `runtime` edges.
  Two real-world parsing traps surfaced empirically: (a) **pnpm v10 `configDependencies`
  writes a two-document YAML stream separated by `---`** (boot document plus lockfile
  document), so parsers must split on `---` and pick the document containing
  `importers`/`packages`; (b) **peer disambiguation keys nest parentheses arbitrarily**,
  such as `16.3.2(@testing-library/dom@10.4.1)(@types/react-dom@19.2.3(@types/react@19.2.14))`,
  so parsers must split at the *first* `(` rather than stripping `\([^)]*\)` by regex.
  Because `@pnpm/lockfile.fs` serializes via `js-yaml` with `noCompatMode: true` and no
  anchors, a ~220-line stdlib Python YAML-subset parser achieved **zero structural diffs
  (100% parity)** against Node’s reference `yaml` v2.9.0 across `33,610` lines of real
  v9 lockfiles (including `27,002`-line `facebook/docusaurus`).
- **`package-lock.json` (npm v2 and v3):**
  `lockfileVersion: 3` (npm v9–v11, used in `jlevy/fdu` and `jlevy/metabrowser`) stores
  a flat `packages` map keyed by disk-relative path (`""`, `"packages/foo"`,
  `"node_modules/a"`, `"node_modules/a/node_modules/b"`) with built-in `license`
  (`48/48` in `fdu`, `187/188` in `metabrowser`), `integrity`, `os`, `cpu`, `engines`,
  and `hasInstallScript`.
  Exact logical edges reconstruct in `<2 ms` by walking `cur` upward through parent
  `node_modules/` scopes (dereferencing `link: true` workspace entries and using
  `entry["name"]` for `npm:real@ver` aliases) followed by root-importer BFS.
- **`bun.lock` (Bun >= 1.2) and `yarn.lock` (v1 Classic and v2–v4 Berry):**
  `bun.lock` is human-readable JSONC (strip comments and trailing commas in ~20 lines of
  stdlib Python before `json.loads`), storing workspaces and 4-element positional package
  tuples.
  `yarn.lock` v1 omits importer scopes (requiring `package.json` cross-reference), while
  Yarn Berry uses strict YAML with `__metadata` and `@workspace:` locators.

#### Empirical Lockfile Parser vs. Package-Manager CLI Benchmarks

| Repo / Fixture | Format (Size) | Pure-Python Wall (med) | Unique `name@ver` (Edges) | Runtime / Opt-RT / Dev-Only | Dup-Ver Pkgs (Peer Splits) | Package-Manager CLI (`--lockfile-only` / `--package-lock-only`) | Speedup |
| --- | --- | ---: | --- | --- | --- | --- | ---: |
| `jlevy/vizz` (`typescript/`) | `pnpm-lock.yaml` v9 (`439 B`) | **0.19 ms** | `1` (`1`) | `0 / 0 / 1` | `0` (`0`) | `pnpm list`: `624 ms` (w/ `node_modules`), `930 ms` (without) | **`3,284×–4,895×`** |
| `jlevy/fdu` | `package-lock.json` v3 (`24.5 KB`) | **0.83 ms** | `48` (`53`) | `0 / 0 / 48` | `1` (`commander` ×2) | `npm ls --package-lock-only`: `575 ms` (no nm) / `827 ms` (w/ nm) | **`693×–996×`** |
| `jlevy/metabrowser` | `package-lock.json` v3 (`83.1 KB`) | **2.04 ms** | `188` (`251`) | `0 / 0 / 188` | `7` (`commander` ×3, `d3-*`) | `npm ls --package-lock-only`: `618 ms` (no nm) / `1,113 ms` (w/ nm); plain `npm ls` **exited `1`** (`12` stub visits!) | **`303×–546×`** |
| `get-tbd` (public OSS) | `pnpm-lock.yaml` v9 (`115.2 KB`) | **45.10 ms** | `397` (`607`) | `66 / 1 / 330` | `27` (`0`) | `pnpm list -r --lockfile-only`: `644 ms`, **`1.26 MB`**, **`3,288` tree visits** | **`14.3×`** |
| `tryscript` (public OSS) | `pnpm-lock.yaml` v9 (`97.4 KB`) | **33.15 ms** | `317` (`491`) | `14 / 27 / 276` | `10` (`0`) | n/a | n/a |
| `facebook/docusaurus` (public OSS) | `pnpm-lock.yaml` v9 (`906.7 KB`, `27k` L) | **680.0 ms** | `2,634` (`7,624`) | `1,700 / 148 / 789` | `305` (**`9` peer splits**) | n/a | n/a |

Both `pnpm list` and `npm ls` unroll shared DAG nodes into repeated trees (`397` unique
packages in `get-tbd` exploded into `3,288` JSON nodes and `1.26 MB`), `npm ls` without
`--package-lock-only` fails on stale or missing `node_modules`, and invoking
`@npmcli/arborist` or `@pnpm/lockfile.fs` would add a Node runtime requirement that
direct parsing avoids.

#### Live npm Registry Comparison (10 Real Packages)

All requests sent with `Accept-Encoding: gzip` and a descriptive `User-Agent`.
Scoped packages (`@types/node`, `@biomejs/biome`) returned HTTP `200` on both
`%2F`-encoded (`/@types%2Fnode/24.19.2`) and literal slash URLs; `%2F` is safer across
mirrors.

| Package@Version | Total Versions | Full Packument Wire / Decoded (`ms`) | Abbreviated `install-v1+json` Wire / Decoded (`ms`) | Single-Version `/<pkg>/<ver>` Wire / Decoded (`ms`) | Full / Single Ratio |
| --- | ---: | --- | --- | --- | ---: |
| `typescript@5.8.3` | `3,918` | `2,037 KB / 16,081 KB` (`1,027 ms`) | `1,709 KB / 8,844 KB` (`378 ms`) | **`1.84 KB`** `/ 3.95 KB` (`208 ms`) | **`1,108×`** |
| `@types/node@24.19.2` | `2,398` | `1,421 KB / 11,241 KB` (`801 ms`) | `1,108 KB / 2,346 KB` (`1,145 ms`) | **`1.47 KB`** `/ 3.53 KB` (`207 ms`) | **`964×`** |
| `react@19.1.0` | `3,053` | `1,396 KB / 7,238 KB` (`736 ms`) | `1,192 KB / 3,015 KB` (`698 ms`) | **`0.95 KB`** `/ 1.74 KB` (`112 ms`) | **`1,467×`** |
| `eslint@9.39.4` *(deprecated)* | `436` | `224 KB / 2,130 KB` (`213 ms`) | `173 KB / 1,217 KB` (`241 ms`) | **`2.83 KB`** `/ 7.03 KB` (`183 ms`) | **`79×`** |
| `mermaid@12.3.0` | `277` | `164 KB / 1,302 KB` (`228 ms`) | `130 KB / 612 KB` (`338 ms`) | **`2.54 KB`** `/ 5.80 KB` (`180 ms`) | **`65×`** |
| `express@5.1.0` | `290` | `105 KB / 824 KB` (`245 ms`) | `67 KB / 343 KB` (`271 ms`) | **`1.67 KB`** `/ 3.41 KB` (`200 ms`) | **`63×`** |
| `commander@14.0.3` | `126` | `74 KB / 314 KB` (`256 ms`) | `56 KB / 139 KB` (`217 ms`) | **`1.33 KB`** `/ 2.62 KB` (`172 ms`) | **`56×`** |
| `request@2.88.2` *(deprecated)* | `126` | `59 KB / 307 KB` (`228 ms`) | `28 KB / 130 KB` (`199 ms`) | **`2.18 KB`** `/ 3.71 KB` (`263 ms`) | **`27×`** |
| `@biomejs/biome@2.5.2` | `167` | `59 KB / 413 KB` (`204 ms`) | `40 KB / 202 KB` (`272 ms`) | **`1.25 KB`** `/ 2.35 KB` (`248 ms`) | **`47×`** |
| `tryscript@0.3.1` | `14` | `8.7 KB / 53 KB` (`156 ms`) | `3.9 KB / 18.5 KB` (`201 ms`) | **`1.69 KB`** `/ 3.63 KB` (`264 ms`) | **`5.2×`** |

Fetching `/<pkg>/<ver>` concurrently across all `48` npm packages in `jlevy/fdu`
(`8` workers) returned `48/48` `200 OK` in **`1,585 ms` (`33 ms`/pkg)** using just
**`57.3 KB` total wire**, delivering `dist.unpackedSize`, `dist.fileCount`, `license`,
`maintainers`, and `scripts`.
Meanwhile, `deps.dev` `versionbatch` across the union of `223` unique npm packages from
`vizz`, `fdu`, and `metabrowser` returned **`223/223` (`100.0%`) in `863 ms`** (`21.85 KB`
wire across 3 pages), including `223/223` `publishedAt`, `222/223` SPDX `licenses`,
`isDeprecated` plus exact `deprecatedReason`, `advisoryKeys`, and **`126/223` (`56.5%`)
verified SLSA v1 provenances**.

#### Node Gotchas and Existing Tools

- **Cross-platform optional binary bloat:** Filtering optional packages by `os`/`cpu` is
  mandatory for honest size views; without it, 26 non-host `@esbuild/*` binaries inflate
  `fdu`’s npm footprint to `313.3 MB`.
- **Duplicate versions versus peer-split instances:** Keep `node_id` equal to canonical
  `(name, version)` (`purl`) so the graph stays legible, while surfacing both duplicate
  version clusters (`commander` ×3 in `metabrowser`, `305` packages in `docusaurus`) and
  `peer_variants` counts (`9` in `docusaurus`).
- **npm Downloads API bulk scoped ban:** `api.npmjs.org/downloads/point/last-month/`
  accepts up to 128 comma-separated **unscoped** packages (`HTTP 200`), but returns
  **`HTTP 400`** (`"scoped packages are not currently supported in bulk lookups"`) if
  any `@scope/pkg` appears in a bulk path. Partition unscoped names into 128-item chunks
  and query scoped packages individually when `--enrich-downloads` is requested.
- **Install scripts as a risk signal, never executed:** Lockfiles already expose
  `hasInstallScript: true` (`2` in `fdu`, `3` in `metabrowser`). Surface it as a badge
  and never invoke package-manager install commands without `--ignore-scripts`.
- **Existing Node tools:** `npmgraph.js.org` (client-side npm SPA), `pkg-size.dev`
  (sandboxed install sizing), `bundlephobia` (browser webpack sizing), `socket.dev`
  (behavioral supply-chain heuristics), and `dependency-cruiser` / `madge` (internal
  source imports, already handled by `fdu` in `vizz`). None combine lockfile-exact
  cross-ecosystem graphs with local offline caching.

## Cross-Ecosystem Aggregators, Security Feeds, and Existing Tools

### Standards Matrix

| Standard | Role in `vizz.deps/1` | Strengths | Gaps for Interactive Visualization |
| --- | --- | --- | --- |
| **Package URL (`purl`)** | Primary node key (`pkg:cargo/...`, `pkg:pypi/...`, `pkg:npm/...`) | Ecosystem-neutral; accepted natively by `osv.dev`, `deps.dev`, CycloneDX, and SPDX. | Identifies packages only; no edges, scopes, or weights. |
| **CycloneDX 1.5 / 1.6** | Primary SBOM export (`--export cyclonedx`) | Clean JSON separation of `components`, `dependencies`, `vulnerabilities`, hashes, and SPDX licenses. | Flat adjacency list; lacks per-edge `scope`, exclusive subtree weights, and cool-off age metrics. |
| **SPDX 2.3 / 3.0** | Compliance export (`--export spdx`) | Legal standard and canonical SPDX license expression grammar (`Apache-2.0 OR MIT`). | Verbose linked-data serialization; heavy as a browser UI payload. |
| **OSV Schema (`osv.dev`)** | Authoritative advisory feed | Unifies CVE, GHSA, RUSTSEC, and PYSEC; `1,000`-item `/v1/querybatch` POST with PURLs. | Batch returns `{id, modified}` stubs only; `modified` precision differs (`µs` in batch vs `ns` in `/v1/vulns/<id>`). |
| **OpenSSF Scorecard** | Upstream repo health overlay | 0–10 maintainer security score exposed inside `deps.dev` `projectbatch` with zero GitHub auth. | Repo-level, not version-level; highest coverage on GitHub (`67.7%–70%` across tested repos). |
| **SLSA Provenance and PEP 740** | Build attestation badge | Exposed inside `deps.dev` `versionbatch` (`56.5%` on npm, `50%` on PyPI, `0%` on Cargo in tested repos). | Uneven ecosystem adoption; surface as a trust badge, not a gate. |

### Existing Multi-Ecosystem Tools vs. `vizz` Needs

| Tool | Runtime | Strengths | Gaps for `vizz` |
| --- | --- | --- | --- |
| **`osv-scanner`** (Google) | Go binary | Multi-ecosystem lockfile parsers, OSV batching, and selective call-graph reachability. | Security CLI only; no subtree weights, cool-off timeline, byte footprint, or visual graph payload; adds a Go binary dependency. |
| **`syft`** (Anchore) | Go binary | Fast filesystem/container SBOM generation (CycloneDX/SPDX and PURLs). | Inventory-oriented; loses `runtime` vs `dev`/`build`/`optional`/`peer` edge kinds on several lockfiles; no Scorecard or remote single-package resolution. |
| **`trivy`** (Aqua) | Go binary | Broad vulnerability/SBOM/IaC scanner with offline DB. | Large external binary and `50–100 MB` vulnerability DB; built for CI tables rather than interactive topology. |
| **`cdxgen`** (OWASP) | Node.js | Deep CycloneDX 1.6 SBOMs and OWASP Atom reachability. | Heavy Node/JVM footprint; incompatible with `vizz`’s lean Python packaging. |
| **`socket.dev`** | SaaS | Behavioral risk analysis (install scripts, network/shell/eval heuristics, maintainer churn). | API-key gated commercial service; optional future provider, not a zero-config default. |
| **Renovate extractors** | TypeScript/Node | Broadest manifest/lockfile coverage. | Tightly coupled to Renovate’s Node runtime and PR automation; no graph analytics or security enrichment. |

### Runtime Dependency Trade-Off (`vizz` Packaging Policy)

`vizz`’s `python/pyproject.toml` declares a single runtime dependency (`fdu >= 0.8.0`)
and enforces `exclude-newer = "14 days"`.
The end-to-end prototype confirmed that **zero new runtime dependencies** are needed:
Python 3.12+ stdlib (`http.client.HTTPSConnection` with thread-local keep-alive, `ssl`,
`gzip`, `concurrent.futures.ThreadPoolExecutor`, `threading`, `tomllib`, `json`,
`hashlib`, `email.parser`, `zlib`) handled **1,397+ live HTTPS calls** across five hosts
with zero errors and `93.6%` gzip compression on `deps.dev`, while parsing `Cargo.lock`,
`uv.lock`, `package-lock.json`, and `pnpm-lock.yaml` v6/v9/v10 natively.
An optional extra (`vizz[http2]` using `httpx[http2]`) is worth considering only if
users frequently run cold Tier-2 Cargo sparse-index scans across hundreds of crates
(where HTTP/2 multiplexing cut 15-crate latency from `1,486 ms` to `742 ms`).
For default Tier-1 batch enrichment (7–10 HTTP calls total), HTTP/2 adds no meaningful
speedup over stdlib keep-alive.

## Architecture Options Considered

| Criterion | Option A (Recommended): Lockfile-First, Native Resolver APIs, and Two-Tier Hybrid Enrichment | Option B: Pure Direct Registry Recursive Resolution | Option C: Pure `deps.dev` / External SBOM Tool Delegation | Option D: Native Package-Manager Install-Based Resolution |
| --- | --- | --- | --- | --- |
| **Graph fidelity to actual build** | **Exact** (locked versions, workspace members, `cfg`/markers, all 5 edge scopes) | Drifts from lockfiles; must re-implement Cargo features, PubGrub, and npm hoisting | **Broken on Cargo** (`5/7` fail), stale `>14d` on PyPI, loses edge scopes | Exact for host platform only; misses cross-platform branches |
| **Cold latency (260–482 pkgs)** | **2.2–4.9 s** (Tier-1 default); `17.7–33.5 s` (Tier-2 deep) | `20–60+ s` (hundreds of serial/BFS HTTP calls, `30–75 MB` wire) | `1–4 s` when indexed; fails on fresh/Cargo crates | `15–180+ s` (tarball/wheel downloads, venvs, `node_modules`) |
| **Warm / offline latency** | **0.14–0.23 s** (`0` HTTP calls) | `0.3–1.0 s` (still misses local lockfile changes without re-solving) | Requires network or `50–100 MB` local DB | Requires persistent build caches / installed trees |
| **Security and hygiene** | Zero arbitrary code execution (`--offline`, `--no-build`, no install scripts) | Safe (HTTP only) | Safe, or adds external Go/Node binary | High risk unless strictly sandboxed (`setup.py`, `postinstall`, `build.rs`) |
| **Runtime dependencies** | **Zero new deps** (Python 3.12+ stdlib; optional `cargo`/`uv` auto-detected) | Needs semver/PEP 440/PubGrub solvers to stay accurate | External Go/Node binary (`osv-scanner`/`syft`/`cdxgen`) | Requires Cargo, `uv`, `pnpm`, `npm`, `yarn`, `bun` installed on host |
| **Remote single-package mode** | Supported (`uv lock --no-config --no-build`, `deps.dev` npm, Sparse Index Cargo) | Supported | Broken on Cargo and fresh PyPI | Requires temporary project installs per ecosystem |

- **Option B (Pure Direct Registry Resolution)** fails on complexity and fidelity:
  re-implementing Cargo’s v3 feature/MSRV resolver, Python’s PEP 508 PubGrub marker
  forking, and npm’s peer/hoisting resolver in custom code is high-maintenance and still
  disagrees with a repository’s committed lockfile.
- **Option C (Pure `deps.dev` or SBOM Binary)** fails empirically: `deps.dev :dependencies`
  broke on 5 of 7 Rust crates and 404’d on two-week-old PyPI releases, while delegating
  to `syft`/`trivy`/`osv-scanner` ships an external binary that still omits edge scopes
  and exclusive subtree weights.
- **Option D (Install-Based Resolution)** is slow, host-platform-bound, brittle across
  machine setups, and dangerous when repositories contain `setup.py`, `build.rs`, or
  `postinstall` scripts.
- **Option A** combines exact local lockfiles and safe native resolver APIs with
  sub-five-second batched remote enrichment and a clean, idempotent cache.

## Recommended Architecture: Fixed CLI, Rate-Limited Thread Pool, and Idempotent File Cache

### Two-Tier Extraction and Enrichment Pipeline

```mermaid
flowchart LR
    Target["Local Repo or Remote Spec"] --> Detect["Ecosystem Detector"]
    Detect -->|"Rust"| R1["cargo metadata --locked --offline<br/>or Cargo.lock + Cargo.toml"]
    Detect -->|"Python"| P1["uv.lock + pyproject.toml<br/>or uv lock --no-config --no-build"]
    Detect -->|"Node"| N1["pnpm-lock / package-lock /<br/>bun.lock / yarn.lock"]
    R1 --> Norm["Unified PURL DAG<br/>+ Scope BFS + Subtree Metrics"]
    P1 --> Norm
    N1 --> Norm
    Norm --> Cache{"Idempotent File Cache<br/>~/.cache/vizz/deps/v1"}
    Cache -->|"Tier-1 Miss (Default)"| Pool1["Rate-Limited Thread Pool<br/>deps.dev versionbatch + projectbatch<br/>osv.dev querybatch + vulns"]
    Cache -->|"Tier-2 Opt-In (--sizes / --check-updates)"| Pool2["Targeted Registry Fetchers<br/>index.crates.io (ETag)<br/>wheel.metadata / PyPI ver JSON<br/>npm /pkg/ver (immutable)"]
    Pool1 --> Cache
    Pool2 --> Cache
    Cache --> Out["vizz.deps/1 JSON<br/>CycloneDX / SPDX / Standalone HTML / Dossier"]
```

- **Stage 1 (Graph Extraction, offline, `0.2–480 ms`):** Auto-discover all lockfiles in a
  repository (supporting polyglot monorepos such as `jlevy/fdu` and `jlevy/vizz`
  simultaneously).
  Normalize every package to a canonical `purl` and compute exact edge scopes
  (`runtime`, `dev`, `build`, `optional`, `peer`), minimum depth from workspace roots,
  duplicate version clusters, peer-split counts, Tarjan strongly connected components
  (cycles), and **exclusive subtree weight** (nodes and bytes removable if a direct
  dependency were dropped, computed via reachability-set dominance from each direct
  root edge).
- **Stage 2 (Tier-1 Fast Batch Enrichment, default, `2–5 s` cold / `0 s` warm):**
  Query `api.deps.dev/v3alpha/versionbatch` (looping on `nextPageToken`),
  `api.deps.dev/v3alpha/projectbatch` (for deduplicated GitHub/GitLab `SOURCE_REPO` IDs),
  and `api.osv.dev/v1/querybatch` (hydrating only matched advisory IDs via
  `/v1/vulns/<id>`).
  Isolate `v3alpha` behind an adapter so graduation to `/v3/` or fallback to single-item
  `/v3/` plus direct registries requires changing one module.
- **Stage 3 (Tier-2 Targeted Direct Registry Enrichment, opt-in):**
  - `--sizes`: already `100%` local for `uv.lock`; for npm, fetch immutable
    `GET /<enc_pkg>/<ver>` (`~1.5 KB`/pkg, cached forever); for Cargo, only if
    `--crate-sizes` is explicitly requested (strict `1 req/s` on `crates.io/api/v1`).
  - `--check-updates` / `--check-yanked`: `deps.dev` `isDefault` already flags outdated
    packages in Tier-1 for zero extra requests; when exact latest version strings or
    Cargo/PyPI yank flags are requested, poll `index.crates.io/<hash>/<crate>` (`ETag`
    `304`), PyPI `/pypi/<pkg>/<ver>/json` or `/simple/<pkg>/` (`ETag` `304`), and npm
    `/<enc_pkg>/latest` (small single-version JSON rather than `1.7 MB` abbreviated
    packuments, or abbreviated packument with `ETag` `304`).

### Per-Host Token-Bucket Rate Limiter and Thread Pool

A lock-free-sleep `TokenBucket` computes any required wait under a short
`threading.Lock` and sleeps *outside* the lock so one slow or throttled registry never
stalls another host.
Each host pairs its bucket with a `threading.Semaphore`, thread-local
`http.client.HTTPSConnection` keep-alive sockets, `Accept-Encoding: gzip`, a descriptive
`User-Agent` (`vizz/<version> (+https://github.com/jlevy/vizz)`), and `Retry-After`
(seconds and RFC 9110 HTTP-date) plus full-jitter exponential backoff on HTTP `429`,
`502`, `503`, and `504`.

| Host | Role | Token Rate | Burst | Max Concurrency | Batch Size | Conditional `ETag` / `304` |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| `api.deps.dev` | `versionbatch`, `projectbatch`, remote npm `:dependencies` | `10 req/s` | `20` | `8` | `500` (API max `5,000`; `100`/page) | No (`Cache-Control: max-age=3600` TTL) |
| `api.osv.dev` | `/v1/querybatch` and `/v1/vulns/<id>` | `10 req/s` | `15` | `6` | `500` (API max `1,000`) | Incremental diff on `µs`-normalized `{id, modified}` |
| `index.crates.io` | Cargo Sparse Index NDJSON (`yanked`, `latest`, `pubtime`, `deps`) | `15 req/s` | `30` | `12` | `1` (Fastly CDN) | **Yes (100% `304` verified)** |
| `crates.io` | Opt-in single-crate inspect (`/api/v1/crates/<name>/<ver>`) | **`1 req/s`** | **`1`** | **`1`** | `1` (strict crawler policy) | No (cache permanently by `(name, ver)`) |
| `pypi.org` | Versioned JSON (`/pypi/<pkg>/<ver>/json`) and Simple API | `10 req/s` | `20` | `10` | `1` (Fastly CDN) | **Yes (100% `304` verified)** |
| `files.pythonhosted.org` | Direct `<wheel_url>.metadata` and HTTP `Range` ZIP fallback | `15 req/s` | `30` | `12` | `1` (Fastly CDN) | No (`immutable`; cache permanently by URL/SHA-256) |
| `registry.npmjs.org` | Single-version `/<enc_pkg>/<ver>` (size/meta) and `/latest` | `10 req/s` | `20` | `10` | `1` (Cloudflare CDN) | Single-ver immutable; packument **100% `304` verified** |

### Idempotent, Crash-Safe File Cache Layout

Root path defaults to `${XDG_CACHE_HOME:-~/.cache}/vizz/deps/` (matching
`vizz fonts` at `~/.cache/vizz/fonts/`, never touching the inspected repository):

```text
<cache-root>/
├── CACHEDIR.TAG                                             # Backup-exclusion marker (bford.info/cachedir)
└── v1/                                                      # Bumpable cache schema version
    ├── immutable/<eco>/<sha256[:2]>/<safe>__<hash16>.json   # Permanent: npm /<pkg>/<ver>, PyPI wheel .metadata
    ├── versions/<eco>/<sha256[:2]>/<safe>__<hash16>.json    # 30d TTL: deps.dev version metadata (publishedAt, SPDX, SLSA)
    ├── advisories/<eco>/<sha256[:2]>/<safe>__<hash16>.json  # 6h TTL: PURL -> [{id, modified_us}] snapshot
    ├── advisories/osv/<sha256[:2]>/<id>__<hash16>.json      # Canonical OSV vuln doc, refreshed when modified_us advances
    ├── packages/<eco>/<sha256[:2]>/<safe>__<hash16>.json    # 1h TTL + ETag/Last-Modified: latest, yanked
    └── projects/<sha256[:2]>/<safe>__<hash16>.json          # 7d TTL: OpenSSF Scorecard + GitHub stars/forks/issues
```

Every key is sanitized (`[^A-Za-z0-9._-]+ -> _`) and suffixed with a 16-hex SHA-256
digest inside a 2-hex shard directory, eliminating scoped npm slash issues
(`@biomejs/biome`), case-insensitive APFS/NTFS collisions (`Foo` vs `foo`), and large
flat directories.
Writes target `.<name>.tmp.<pid>.<tid>.<nonce>` and commit atomically with
`os.replace()`, treating any corrupt or truncated JSON as a transparent cache miss.
Regenerable cache entries omit `os.fsync()` to avoid APFS `F_FULLFSYNC` stalls across
hundreds of tiny files, while user-facing exports (`vizz.deps/1` JSON and HTML) use
`vizz.atomic_write.write_text_atomic()` with full durability.

### Live End-to-End Prototype Benchmarks

Measured with the zero-dependency Python 3.12+ stdlib CLI prototype against two live
polyglot corpora:

- **`prompt4` (`4` lockfiles, `266` nodes / `260` external / `585` edges):**
  `jlevy/fdu:Cargo.lock` (`182`), `jlevy/vizz:python/uv.lock` (`15`),
  `jlevy/vizz:typescript/pnpm-lock.yaml` (`1`), and `jlevy/metabrowser:uv.lock` (`71`).
- **`polyglot6` (`6` lockfiles, `490` nodes / `482` external / `884` edges):**
  `prompt4` plus `jlevy/fdu:package-lock.json` (`49`) and
  `jlevy/metabrowser:package-lock.json` (`189`).

| Scenario | Corpus | Wall Time | Parse | Enrichment Breakdown | HTTP Reqs | Wire RX -> Decoded | `304` Rate | Cache Disk | Enriched |
| --- | --- | ---: | ---: | --- | ---: | --- | ---: | --- | ---: |
| **Tier-1 Cold** *(default batch)* | `prompt4` (`260` ext) | **2,234 ms** | `99 ms` | ver `635 ms`, sc `685 ms`, osv `770 ms`, graph `45 ms` | **7** (`5` deps, `2` osv) | `96.2 KB -> 1.49 MB` (`93.6%` gzip) | n/a | `703` files / `199 KB` | **100.0%** |
| **Tier-1 Cold** *(default batch)* | `polyglot6` (`482` ext) | **4,952 ms** | `105 ms` | ver `1,991 ms`, sc `957 ms`, osv `1,831 ms`, graph `70 ms` | **10** (`8` deps, `2` osv) | `156.2 KB -> 2.53 MB` (`93.8%` gzip) | n/a | `1,248` files / `401 KB` | **100.0%** |
| **Tier-1 Warm (`--offline`)** | `prompt4` (`260` ext) | **136–164 ms** | `~45 ms` | cache reads and graph analytics `~100 ms` | **0** | `0 B` | n/a | `199 KB` | **100.0%** |
| **Tier-1 Warm (`--offline`)** | `polyglot6` (`482` ext) | **224–230 ms** | `~45 ms` | cache reads and graph analytics `~180 ms` | **0** | `0 B` | n/a | `401 KB` | **100.0%** |
| **CVE Refresh (`--refresh-advisories`)** | `prompt4` (`260` ext) | **766 ms** | `~40 ms` | OSV batch `655 ms`, cache and graph | **1** (`api.osv.dev`) | **`870 B`** (`13.2 KB` TX) | n/a | `199 KB` | **100.0%** |
| **CVE Refresh (`--refresh-advisories`)** | `polyglot6` (`482` ext) | **1,062 ms** | `~40 ms` | OSV batch `873 ms`, cache and graph | **1** (`api.osv.dev`) | **`1,536 B`** (`25.2 KB` TX) | n/a | `401 KB` | **100.0%** |
| **Tier-2 Deep Cold** *(with per-pkg index)* | `prompt4` (`260` ext) | `17,718 ms` | `53 ms` | ver `821 ms`, reg `14.6 s`, sc `694 ms`, osv `1.3 s` | `257` | `19.42 MB -> 52.44 MB` | `0 / 250` | `953` files / `769 KB` | **100.0%** |
| **Tier-2 Deep Cold** *(with per-pkg index)* | `polyglot6` (`482` ext) | `33,491 ms` | `51 ms` | ver `1.49 s`, reg `29.8 s`, sc `760 ms`, osv `1.25 s` | `444` | `26.31 MB -> 75.11 MB` | `0 / 434` | `1,682` files / `1.87 MB` | **100.0%** |
| **Tier-2 Warm (`--offline`)** | `polyglot6` (`482` ext) | **474 ms** | `41 ms` | cache reads `290 ms`, analytics `64 ms` | **0** | `0 B` | n/a | `1.87 MB` | **100.0%** |
| **Conditional Refresh (`--refresh`)** | `prompt4` (`260` ext) | `17,069 ms` | `48 ms` | polite rate-capped `If-None-Match` across `250` pkgs | `255` | **`27.4 KB`** *(`-99.86%` RX!)* | **`250 / 250` (`100%`)** | `769 KB` | **100.0%** |
| **Conditional Refresh (`--refresh`)** | `polyglot6` (`482` ext) | `33,015 ms` | `38 ms` | polite rate-capped `If-None-Match` across `434` pkgs | `441` | **`49.9 KB`** *(`-99.81%` RX!)* | **`434 / 434` (`100%`)** | `1.87 MB` | **100.0%** |

*(Note: The Tier-2 prototype benchmark fetched npm abbreviated packuments for
`unpackedSize` and `latest` simultaneously. Switching pinned npm size lookups to
immutable single-version `GET /<enc_pkg>/<ver>` cuts npm cold wire traffic from
`~7 MB` to `~250 KB` and eliminates repeated `304` checks for sizes.)*

**Remote Single-Package Exploration (No Local Repo, Cold Cache):**

| Target Spec | Resolved Version | Wall Time | Resolution Path | Nodes / Edges | HTTP Reqs | Wire RX | Enriched | Notes |
| --- | --- | ---: | --- | --- | ---: | ---: | ---: | --- |
| `npm:express` | `5.3.0` | **1,145 ms** | `deps.dev :dependencies` (`290 ms`) | `68 / 127` | `5` | `34.1 KB` | `100%` | Fast path: `:dependencies` and batch enrichment. |
| `cargo:clap` | `4.6.10` | **1,988 ms** | Sparse Index fallback (`1,551 ms`) | `4 / 3` *(non-optional base)* | `12` | `1.49 MB` | `100%` | `deps.dev` failed (`trycmd/^1.2.1`); production Rust remote solver must expand `features.default` or run `cargo generate-lockfile` in `/tmp`. |
| `pypi:fastapi` | `0.170.9` | **2,485 ms** | PyPI PEP 508 BFS (`1,961 ms`) | `11 / 18` | `30` | `2.92 MB` | `100%` | `deps.dev` returned `404` on brand-new `0.170.9`; using `uv lock --no-config --no-build` drops this to `~1.3 s` cold / `236 ms` warm. |

**Real Highlights Surfaced Across `polyglot6`:**

- **Exclusive subtree weight leaders (direct dependencies):**
  `pkg:npm/mermaid@12.3.0` (`114` exclusive transitive nodes, `177.2 MB` unpacked),
  `pkg:npm/%40biomejs/biome@2.5.2` (`9` nodes, `502.3 MB` across platform binaries),
  `pkg:npm/lefthook@2.1.9` (`11` nodes, `134.7 MB`), `pkg:cargo/notify@8.2.2` (`14`
  exclusive crates), `pkg:cargo/clap@4.6.4` (`12` exclusive crates), and
  `pkg:pypi/pydantic@2.13.4` (`4` exclusive packages, `2.62 MB`).
- **Duplicate versions:** `10` duplicates in `prompt4` (`cargo:syn` `2.0.119` and
  `3.0.3`); `46` across `polyglot6` (including four simultaneous versions of
  `npm:commander`: `7.2.0`, `14.0.3`, `15.0.0`, `15.1.0`, plus split `d3-array` and
  `d3-shape` v1 and v3).

### Proposed CLI Surface and Offline-by-Default Invariant

Fitting cleanly into `python/src/vizz/cli.py` alongside `serve`, `build`, `extract`,
`mathlib`, and `fonts`:

```shell
# Local repository dependency extraction, standalone HTML atlas, and live server
vizz deps extract [PATH] [--out deps.json] [--export vizz|cyclonedx|spdx]
                         [--ecosystems cargo,pypi,npm] [--target <triple>]
                         [--offline] [--refresh-advisories]
                         [--sizes] [--check-updates] [--refresh]
                         [--cool-off-days 14] [--cache-dir PATH]
vizz deps build   [PATH] [--out dist/<repo>-deps.html] [--deps-json deps.json] [...]
vizz deps serve   [PATH] [--host 127.0.0.1] [--port 0] [--open/--no-open] [...]

# Remote single-package exploration (no local repository required)
vizz deps explore cargo:clap
vizz deps explore pypi:fastapi@0.170.9 --out fastapi-deps.html
vizz deps explore npm:express --json

# Cache management (mirrors `vizz fonts`) and CI security gating
vizz deps cache status | prune [--older-than 30d] | clear
vizz deps audit [PATH] [--fail-on high|critical] [--fail-on-cool-off]

# God-View Dossier integration (strictly opt-in so `vizz build`/`serve` stay offline by default)
vizz build [PATH] --deps          # embeds vizz.deps/1 under dossier.externalDeps
vizz serve [PATH] --deps          # adds /api/deps and POST /api/deps/refresh-advisories (~1 s)
```

Passing `--deps --offline` runs local lockfile extraction plus any warm cached
enrichment with zero network traffic in `<250 ms`, honoring
[docs/design-system.md](../design-system.md)’s offline-by-default invariant.

## Unified Graph Schema (`vizz.deps/1`) and Visualization Mapping

### Normalized `vizz.deps/1` Schema

Every node is keyed by its canonical **Package URL (`purl`)** so multi-version crates
(`syn@2.0.119` vs `syn@3.0.3`), multi-version universal Python forks, and hoisted or
nested npm duplicates (`commander` ×4) never collide.
Edge `scope` uses a closed five-value vocabulary across all three ecosystems:
`runtime`, `dev`, `build`, `optional`, and `peer`.

```json
{
  "schema": "vizz.deps/1",
  "generatedAt": "2026-12-31T16:25:00Z",
  "ecosystems": ["cargo", "npm", "pypi"],
  "lockfiles": ["Cargo.lock", "python/uv.lock", "typescript/pnpm-lock.yaml"],
  "roots": ["pkg:cargo/fdu@0.8.1", "pkg:pypi/vizz@0.1.0", "pkg:npm/%40vizz/web-kit@0.1.0"],
  "nodes": {
    "pkg:cargo/rustix@1.1.4": {
      "purl": "pkg:cargo/rustix@1.1.4",
      "ecosystem": "cargo",
      "name": "rustix",
      "version": "1.1.4",
      "latestVersion": "1.1.6",
      "isDefault": false,
      "isRoot": false,
      "isWorkspace": false,
      "depth": 2,
      "runtimeReachable": true,
      "scopes": ["runtime"],
      "inDegree": 3,
      "outDegree": 2,
      "exclusiveSubtreeNodes": 2,
      "exclusiveSubtreeBytes": 0,
      "artifactBytes": null,
      "activePlatformBytes": null,
      "peerVariants": 1,
      "publishedAt": "2026-01-19T14:22:00Z",
      "releaseAgeDays": 346.1,
      "licenses": ["Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT"],
      "yanked": false,
      "deprecated": false,
      "procMacro": false,
      "customBuild": true,
      "hasInstallScript": false,
      "advisoryIds": ["RUSTSEC-2026-0486"],
      "scorecardScore": 6.4,
      "stars": 1820,
      "attestationsVerified": 0,
      "sourceRepo": "https://github.com/bytecodealliance/rustix"
    }
  },
  "edges": [
    {
      "source": "pkg:cargo/fdu-core@0.8.1",
      "target": "pkg:cargo/rustix@1.1.4",
      "scope": "runtime",
      "requirement": "^1.0",
      "condition": "cfg(unix)",
      "renamedAs": null
    }
  ],
  "advisories": {
    "RUSTSEC-2026-0486": {
      "id": "RUSTSEC-2026-0486",
      "aliases": ["GHSA-jh2m-fhpj-3vr7"],
      "summary": "xattr functions mark unwritten bytes as initialized when given a zero-length buffer",
      "severity": "HIGH",
      "cvssScore": null,
      "published": "2026-10-27T12:00:00Z",
      "modifiedUs": "2026-11-11T08:45:02.466292Z",
      "fixedVersions": ["1.1.6"],
      "references": ["https://rustsec.org/advisories/RUSTSEC-2026-0486.html"]
    }
  },
  "metrics": {
    "totalNodes": 490,
    "externalNodes": 482,
    "workspaceNodes": 8,
    "totalEdges": 884,
    "enrichedPct": 100.0,
    "runtimeNodes": 225,
    "devOnlyNodes": 257,
    "buildOnlyNodes": 10,
    "duplicateVersionsCount": 46,
    "coolOffWindowDays": 14,
    "firstPartyExceptions": ["pkg:pypi/kpress"],
    "coolOffViolations": [],
    "cyclesCount": 0,
    "licenseDistribution": { "MIT": 259, "Apache-2.0 OR MIT": 100, "ISC": 38 },
    "cveSummary": {
      "uniqueAdvisories": 1,
      "affectedPackagesTotal": 1,
      "affectedPackagesRuntime": 1,
      "affectedPackagesDevOnly": 0
    },
    "topExclusiveSubtrees": [
      { "purl": "pkg:npm/mermaid@12.3.0", "depth": 1, "exclusiveSubtreeNodes": 114, "exclusiveSubtreeBytes": 177203538 }
    ]
  }
}
```

### Dedicated Plate: Interactive Dependency Tree

Alongside reusing `vizz`’s macro plates, dependency exploration needs one new primary
plate tailored to versioned transitive trees:

- **Scope-grouped top bands:** Workspace importers grouped cleanly into **Runtime**,
  **Optional / Peer**, **Build / Proc-Macro**, and **Dev-Only** sections using
  `vizz`’s `.seg-group` and `.dossier-pill` filter controls from
  [docs/design-system.md](../design-system.md).
- **DAG-aware expandable rows:** Each row shows `name`, pinned `version` (with `-> latest`
  muted chip when outdated), inline proportional bar of `exclusiveSubtreeNodes` or
  `activePlatformBytes`, license tag, release-age pill (amber `--warn` when `<14d`
  outside `firstPartyExceptions`), risk badges (`CVE`, `yanked`, `deprecated`,
  `build.rs`, `proc-macro`, `install-script`), and a diamond-dedup jump pill (`×3 shared`
  or `2 versions: 2.0.119, 3.0.3`) so shared transitive hubs stay navigable without
  unrolling the tree exponentially.
- **Reverse "Why is this here?" path focus:** Hovering or clicking any transitive or
  vulnerable leaf (such as `rustix@1.1.4`) highlights every shortest path back to the
  workspace root and shows whether fixing or dropping a single direct dependency resolves
  the issue.

### Direct Reuse of Existing `vizz` Plates and Design Tokens

All existing plates register via `PlateRegistry` (`computeLayout`, `paintBase`,
`paintOverlay`, `hitTest`, `onClick`) and pull OKLCH theme tokens from `tokens.css` and
`AtlasShell.createThemeController()`, requiring zero new browser runtime dependencies:

| Existing `vizz` Plate | Module | How `vizz.deps/1` Maps onto It | Token and Interaction Reuse |
| --- | --- | --- | --- |
| **Drillable Treemap** (`treemap_compact`, `treemap_full`) | `dossier_plate_treemap.js` | Hierarchy `ecosystem -> direct-dep owner -> exclusive transitive nodes` (plus a `shared hubs` bucket). Measure chooser switches `Exclusive Nodes`, `Active Bytes`, and `Lockfile Bytes`. Dev-only tiles use `paintIgnoredHatch()`. | Ecosystem (`--ft-*`), CVE (`--danger` `27.2°`), Cool-off/Warn (`--warn` `50°`), Clean (`--ok` `149.18°`), Age (`--file-age-*`). |
| **Bow-Tie Gravity Well** (`bowtie_loom`) | `dossier_plates_code.js` | Left wing = workspace roots and direct deps; central gravity spine = high-fan-in shared transitive hubs (`serde`, `syn`, `idna`, `typing-extensions`); right wing = leaves and platform binaries. Clicking any node lights up its exclusive drop-savings versus shared blast radius. | `EDGE_LAYERS` pills map directly to `runtime`, `dev`, `build`, `optional`, `peer`. |
| **5-Ring Radial Tree-of-Code** (`itol_radial_tree`) | `dossier_plates_lenses_b.js` | Spanning dependency tree with five outer trait rings: (1) Ecosystem, (2) Scope, (3) License family (permissive / weak-copyleft / strong-copyleft / unknown), (4) Release age and `<14d` cool-off, (5) CVE and Scorecard health; inner chords draw duplicate-version links. | `TooltipDock` hover inspection and OKLCH ring ramps. |
| **Watershed Basin and 4-Axis Hive Plot** (`watershed_basin`, `radial_hive_plot`) | `dossier_plates_lenses_c.js` | Watershed highlights chokepoint direct dependencies whose removal drains large transitive basins. Hive Plot puts Roots on Axis 0, Direct Deps on Axis 1, Shared Hubs (`inDegree >= 2`) on Axis 2, and Leaves / Duplicates / Vulnerable nodes on Axis 3. | `CanvasMotion` 120 ms dual-buffer hover cross-dissolve. |
| **Coupling Matrix and PCB Backplane** (`coupling_matrix`, `pcb_backplane`) | `dossier_plates_lenses_a1.js` | Direct-dep by Shared-Hub matrix exposing hidden transitive coupling and multi-version splits (`syn` ×2, `commander` ×4). | Log-intensity OKLCH cells; vulnerable cells shift to `--danger`. |
| **Complexity Contour Terrain** (`complexity_terrain`) | `dossier_plates_arch.js` | 2D supply-chain risk terrain: X = fan-in or depth, Y = `exclusiveSubtreeBytes`, `releaseAgeDays`, or inverted Scorecard, with KDE contours isolating stale, unverified, or `<14d` risky clusters. | `POSTURE_COLORS` and optional spatial review overlay (`vizz.dossier.overlay/2`). |
| **Cycle Inspector, `TooltipDock`, and `⌘K` Search** | `dossier_app.js`, `tooltip_dock.js` | Tarjan SCC cycles feed `#cycle-inspector-popover`; `TooltipDock` pins Package Cards (PURL, version, SPDX license, age, SLSA/PEP 740 badge, Scorecard bar, CVE chips, drop-savings, repo link); `⌘K` indexes `type: "package"` and `type: "advisory"`. | Reuses `.badge`, `.readiness-chip`, `.seg-group`, `tabular-nums`, and `--shadow-pinned`. |

## Open Questions, Risks, and Phased Implementation Roadmap

### Open Decisions Requiring Input Before Implementation

1. **Dossier placement:** Should `vizz build --deps` add a new **Band 08 · Supply Chain**
   to the God-View Dossier (closed or open by default when `--deps` is passed), or start
   strictly as a standalone `vizz deps serve` / `vizz deps build` workbench before
   embedding?
2. **`deps.dev` `v3alpha` stability guard:** Batch endpoints (`versionbatch`,
   `projectbatch`) currently exist only on `/v3alpha/`.
   Keeping them behind one isolated adapter with automatic fallback to `/v3/` or direct
   registries mitigates breakage; we should also monitor graduation to `/v3/`.
3. **Optional HTTP/2 extra for Cargo Sparse Index:** Should `vizz` stay strictly stdlib
   (`1.5 s` per 15 crates on HTTP/1.1 keep-alive for opt-in `--check-updates`) or offer
   an optional `vizz[http2]` extra (`httpx[http2]`, `0.74 s` per 15 crates)?
4. **Cool-off exemption sourcing:** Should `vizz deps` automatically read first-party
   exemptions from existing repository configs (`uv.toml` `[exclude-newer-package]`,
   `pyproject.toml` `[tool.uv.exclude-newer-package]`, `uv.lock`
   `[options.exclude-newer-package]`, `deny.toml`, or `pnpm-workspace.yaml`
   `minimumReleaseAgeExclude`) alongside CLI flags?

### Phased Implementation Plan

1. **Phase 1: Core Extractors, Cache, and `vizz deps extract` CLI.**
   Implement stdlib lockfile parsers (`Cargo.lock` and `cargo metadata`, `uv.lock`,
   `pnpm-lock.yaml` v6/v9/v10, `package-lock.json` v2/v3), the per-host token-bucket
   thread pool, the `v1/` atomic file cache with `CACHEDIR.TAG`, Tier-1 `deps.dev`
   (paginated!) plus `osv.dev` (`µs`-normalized!) enrichment, `vizz.deps/1` JSON output,
   CycloneDX 1.6 export, and golden fixture tests.
2. **Phase 2: Interactive Dependency Tree and Standalone `vizz deps serve` / `build`.**
   Build the dedicated DAG-aware Dependency Tree plate, wire `vizz.deps/1` adapters into
   the existing Treemap, Bow-Tie Gravity Well, 5-Ring Radial Tree, Watershed/Hive, and
   Risk Terrain plates, add `TooltipDock` Package Cards and `⌘K` package/advisory search,
   and expose `POST /api/deps/refresh-advisories` in `vizz deps serve`.
3. **Phase 3: Tier-2 Enrichment, Remote `vizz deps explore`, and Additional Lockfiles.**
   Add opt-in `--sizes` (immutable npm `/<enc_pkg>/<ver>`, PEP 658 `<wheel_url>.metadata`
   plus HTTP `Range` ZIP fallback), `--check-updates` / `--check-yanked` (with `ETag`
   `304`), `vizz deps explore <eco>:<pkg>[@ver]` (`uv lock --no-config --no-build`,
   `deps.dev` npm, feature-aware Cargo Sparse Index), `bun.lock`, `yarn.lock`,
   `poetry.lock`, and `pdm.lock`.
4. **Phase 4: God-View Dossier and MetaBrowser Plugin Integration.**
   Embed `dossier.externalDeps` under `vizz build --deps` and `vizz serve --deps`, add
   `vizz deps audit` CI exit codes (`--fail-on`, `--fail-on-cool-off`), and expose
   dependency views inside `plugins/metabrowser-atlas/`.

## Methodology

All empirical measurements were collected read-only on 2026-12-31 on macOS
(`aarch64-apple-darwin`, Python `3.13.7`, `uv 0.13.10`, Cargo `1.100`, npm `11.17.0`,
pnpm v10) using four dedicated spike scripts run against ephemeral temporary caches:

- **Rust spike (`jlevy/fdu`):** Measured `tomllib` parsing, `cargo metadata` (warm,
  cold empty `$CARGO_HOME`, `--no-deps`, `--no-default-features`, `--filter-platform`),
  `cargo tree`, live `index.crates.io` over HTTP/2 (`curl --http2 -Z`) versus HTTP/1.1
  keep-alive and multi-threaded cold TLS plus `If-None-Match` `304`, `deps.dev`
  `/v3alpha/versionbatch`, `/v3alpha/projectbatch`, and `/v3/...:dependencies`,
  `osv.dev` `/v1/querybatch` and `/v1/vulns/`, `crates.io/api/v1` (spaced at `1.15 s`,
  3 requests total), and `HEAD static.crates.io/db-dump.tar.gz`.
- **Python spike (`jlevy/vizz`, `jlevy/metabrowser`):** Measured `tomllib` on `uv.lock`,
  `importlib.metadata`, `uv tree --format json`, `uv export` (`pylock.toml` and
  `cyclonedx1.5`), remote `uv pip compile --no-config --universal` and `uv lock`, PEP
  691 Simple API versus direct `<wheel_url>.metadata` versus versioned/unversioned PyPI
  JSON, live 2-request HTTP `Range` ZIP extraction on `pypdfium2` and `pydantic-core`,
  and `deps.dev` / `osv.dev` batch plus `:dependencies` freshness probes on recent
  `fastapi` releases.
- **Node spike (`jlevy/vizz`, `jlevy/fdu`, `jlevy/metabrowser`, plus public OSS
  `get-tbd`, `tryscript`, `facebook/docusaurus`):** Cross-validated the stdlib Python
  YAML-subset parser against Node `yaml` v2.9.0 (`0` structural diffs across `33,610`
  lines), benchmarked direct parsing against `pnpm list --lockfile-only` and
  `npm ls --package-lock-only`, measured full vs abbreviated vs single-version
  `registry.npmjs.org` endpoints across `10` packages and `48`-package concurrent
  enrichment, verified `api.npmjs.org` bulk-scoped HTTP `400`, and measured paginated
  `deps.dev` `versionbatch` (`223/223`), `:dependencies`, and `osv.dev` `querybatch`.
- **Unified CLI prototype:** Executed end-to-end Tier-1 cold, Tier-1 warm offline,
  `--refresh-advisories`, Tier-2 deep cold, Tier-2 warm offline, conditional `--refresh`
  (`434/434` HTTP `304`), and cold remote single-package resolution (`npm:express`,
  `cargo:clap`, `pypi:fastapi`) across `prompt4` (`260` external pkgs) and `polyglot6`
  (`482` external pkgs).
- **Explicit verification gaps:** Windows execution paths, private authenticated
  registries, real-world `yarn.lock` Berry and `bun.lock` stress fixtures, and
  browser-rendered visual performance on `>2,000`-node dependency trees were not
  exercised in this spike and remain implementation-phase verification items.

## References

- [Vizz Design System](../design-system.md) and
  [Visual Design Principles](../design-principles.md) (internal specifications)
- [Repository Architecture](../architecture.md) and
  [Repository Orientation Dossier Research](research-2026-12-25-repo-orientation-dossier.md)
  (internal docs)
- [Supply-Chain Security](../../SUPPLY-CHAIN-SECURITY.md) (14-day cool-off policy)
- [Cargo Sparse Protocol](https://doc.rust-lang.org/cargo/reference/registry-index.html)
  and [crates.io Data Access Policy](https://crates.io/data-access)
- [uv Documentation](https://docs.astral.sh/uv/) (lockfile, universal resolution, and
  `uv tree`)
- [PEP 691](https://peps.python.org/pep-0691/) (JSON Simple API),
  [PEP 658](https://peps.python.org/pep-0658/) / [PEP 714](https://peps.python.org/pep-0714/)
  (Wheel Core Metadata), [PEP 639](https://peps.python.org/pep-0639/) (SPDX License
  Expressions), [PEP 740](https://peps.python.org/pep-0740/) (Index Attestations), and
  [PEP 751](https://peps.python.org/pep-0751/) (`pylock.toml`)
- [npm Registry API](https://github.com/npm/registry/blob/main/docs/responses/package-metadata.md)
  and [pnpm Lockfile Architecture](https://pnpm.io/git#lockfiles)
- [Open Source Insights API (`deps.dev`)](https://docs.deps.dev/api/v3/) and
  [OSV API (`osv.dev`)](https://google.github.io/osv.dev/api/)
- [Package URL (`purl`) Specification](https://github.com/package-url/purl-spec),
  [CycloneDX](https://cyclonedx.org/), [SPDX](https://spdx.dev/),
  [OpenSSF Scorecard](https://scorecard.dev/), and [SLSA](https://slsa.dev/)
- [Practical Prose Common Documentation Guidelines](https://github.com/jlevy/practical-prose)

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
