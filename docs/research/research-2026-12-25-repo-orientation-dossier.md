# Research: Repository Orientation Dossier Architecture and Taxonomy

**Date:** 2026-12-25

**Author:** Joshua Levy with AI research assistance

**Status:** Complete

## Overview

A thoughtful engineer, reviewer, or potential adopter arriving at an unfamiliar software
repository rarely wants an abstract gallery of visual metaphors first.
They want one calm, high-density page that answers three paired questions rapidly and
honestly: *what does this repository actually do and ship*, *what parts are partial,
unwired, stale, or untested*, and *where is its complexity essential versus accidental*
(distinguishing inherent domain rigor and clean pragmatic boundary piercings from
overengineering, boilerplate ceremony, and accidental entanglements).
Once oriented at the executive level, they need to click any subsystem, file, warning,
or metric and zoom continuously down to individual symbols and exact source lines without
losing spatial context.

`vizz` already builds zero-dependency offline HTML visualization atlases and a local
live server powered by `fdu >= 0.8.0` and `@vizz/web-kit` (`VizDoc`, `VizCanvas`,
`CodeRiver`, `TooltipDock`, `CanvasMotion`, `AtlasShell`, and `PlateRegistry`).
Dogfooding `vizz` on itself (`jlevy/vizz` at commit `ee14756`) exposed a sharp gap
between what the current 13-plate abstract atlas displays and what a real newcomer needs
for rapid orientation.
Because `vizz` aims to serve any local folder or Git repository—including `vizz` itself,
`fdu`, `metabrowser`, `mathlib4`, and arbitrary third-party GitHub repositories—this
research establishes:

1. A general taxonomy of the orientation questions a one-page repository dossier must
   answer.
2. An empirical dogfood audit of running `vizz` on `jlevy/vizz` at commit `ee14756`.
3. A repo-agnostic three-tier extraction model and seven-band visual architecture that
   separates measured facts, automated structural heuristics, and curated judgment while
   reusing `vizz`’s existing zero-dependency rendering substrate.

## Questions to Answer

1. What complete set of orientation questions must a one-page repository dossier answer
   so a senior engineer understands delivered capability, honest debt, and complexity
   balance in a single pass?
2. What concrete structural errors, blind spots, and presentation failures emerge when
   `vizz` visualizes its own codebase (`jlevy/vizz` at `ee14756`)?
3. How can a repository dossier separate **essential complexity** and **justified
   pragmatic abstraction piercings** from **accidental complexity**, speculative
   overengineering, fuzzy package boundaries, and entangled god modules?
4. How should extraction, complexity and debt auditing, and optional curated commentary
   be layered so the dossier generalizes across arbitrary repositories without blurring
   measured facts and editorial interpretation?
5. What one-page visual grammar and continuous zoom contract best connect executive
   orientation to `VizDoc`’s five-scale document reader while upholding
   [docs/design-principles.md](../design-principles.md)?
6. How does an exploration prototype in `explorations/repo-dossier/` graduate cleanly
   into a first-class `vizz` CLI surface and `metabrowser` host view?

## Scope

**Included:**

- Complete orientation taxonomy spanning purpose, provenance, operational readiness,
  runtime boundaries, packaging, verification depth, documentation lifecycle, codebase
  anatomy, multi-layer coupling, implementation debt, and essential-versus-accidental
  complexity balance.
- Empirical measurement of `jlevy/vizz` at commit `ee14756` using `vizz`’s live
  `fdu 0.8.0` extraction pipeline (`extract_fdu_graph.extract_all`,
  `atlas_data.build_all`), Git history, CI workflows, test suites, and read-only GitHub
  metadata.
- Read-only cross-repository boundary checks against sibling projects `jlevy/fdu`
  (engine dependency) and `jlevy/metabrowser` (host plugin target).
- Comparative architectural evaluation and a phased graduation path from
  `explorations/repo-dossier/` to shipping `vizz` commands and plugins.

**Excluded:**

- Writing or modifying production code, schemas, or UI prototypes (handled separately).
- Runtime benchmarking inside a live `metabrowser` host or headless Chromium/WebKit
  visual capture suites (noted as open verification gaps).
- Proprietary or private external repositories; every concrete figure is grounded in
  public files inside `jlevy/vizz`.

## Findings

### 1. Definitive Taxonomy of Repository Orientation Questions (11 Dimensions, 50 Questions)

A complete orientation pass spans **11 dimensions** and **50 specific questions**,
moving from external context and runtime topology down to coupling mechanics,
line-level debt, and essential-versus-accidental complexity balance.
Each question maps to one of three signal tiers defined in Section 3: **T1 (Measured)**
for deterministic extraction from Git, `fdu`, manifests, CI, or registry APIs;
**T2 (Heuristic)** for automated structural, complexity, and debt audits; and
**T3 (Curated)** for optional human or LLM-synthesized architectural judgment carrying
explicit provenance tags.

#### D1. Purpose, Problem, and Value Proposition

| ID | Orientation Question | Tier | `jlevy/vizz` Empirical Grounding (`ee14756`) |
| --- | --- | --- | --- |
| Q1.1 | What core problem does the repository solve, and why does it exist alongside neighboring tools? | T3 | Multi-scale Retina document rendering (`VizDoc`) and whole-repo/Lean 4 visualization atlases decoupled from `fdu`’s Rust core and reusable inside `metabrowser`. |
| Q1.2 | Which delivery surfaces does it ship (CLI, library, local server, offline HTML, browser package, host plugin, compiled binary)? | T1 | Five surfaces: Python CLI (`vizz atlas`, `extract`, `mathlib`, `serve`), Python library, single-file offline HTML, dual CJS/ESM JS workspace (`@vizz/web-kit`), and two `metabrowser` plugins. |
| Q1.3 | Who is the primary audience, and what is the shortest path to a first real artifact? | T3 | Engineers and researchers inspecting large repositories or Lean 4 trees; `make demo` emits `dist/vizz-atlas.html` and `vizz serve .` opens a loopback viewer. |
| Q1.4 | What is explicitly out of scope or deferred to later phases? | T3 | Canvas2D text editing, Rust crates inside `fdu-core`, full CSS/LaTeX/Mermaid layout inside Canvas2D, and native `rust/` or `apps/` wrappers (deferred). |

#### D2. Provenance, Authorship, and Engineering Cadence

| ID | Orientation Question | Tier | `jlevy/vizz` Empirical Grounding (`ee14756`) |
| --- | --- | --- | --- |
| Q2.1 | When did the repository start, and did it start fresh or split from an upstream codebase? | T1 | Initial commit `049b185` on 2026-12-24 17:44 UTC; commit `828e80b` initialized the standalone repository from `fdu` PR `#513`. |
| Q2.2 | Who maintains the repository, and what is its effective bus factor? | T1 | 54 commits by 1 Git author (`Joshua Levy`); bus factor is 1. |
| Q2.3 | What is the commit velocity, active time span, and release tagging history? | T1 | 54 commits across 4.8 hours (`2026-12-24T20:44` to `2026-12-25T01:32 +0300`); 0 Git release tags. |
| Q2.4 | What branching, review, and PR-merging discipline is practiced? | T1 | Two four-layer stacked PR waves merged via GitHub (`#1–#4` at 21:20 UTC, `#6–#9` at 22:32 UTC), with dedicated review-fix commits before each merge. |
| Q2.5 | What human versus AI-agent contribution and issue-tracking trail exists? | T1 | 50 of 54 commits reference `tbd` bead IDs (`vz-*`); `AGENTS.md` records explicit policy grants (`pr-delivery: autonomous`, `github-stacked-prs: granted`, `subagents: granted`). |

#### D3. Adoption, Social Proof, and Operational Readiness

| ID | Orientation Question | Tier | `jlevy/vizz` Empirical Grounding (`ee14756`) |
| --- | --- | --- | --- |
| Q3.1 | What external adoption signals exist (visibility, stars, forks, issues, PRs, downstream consumers)? | T1 | Public GitHub repository (`jlevy/vizz`); 0 stars, 0 forks, 0 open issues, 0 open PRs (8 merged PRs); no external downstream consumers yet. |
| Q3.2 | What license governs the code, and what are its permissive or copyleft implications? | T1 | `AGPL-3.0-or-later` (`LICENSE`, `python/pyproject.toml`, `typescript/package.json`); strong network copyleft requires source disclosure for modified network services. |
| Q3.3 | Which packages are published to public registries versus unpublished or private? | T1 | Version `0.1.0` (`Development Status :: 3 - Alpha`), zero tags, unpublished on PyPI and npm; `typescript/package.json` explicitly sets `"private": true`. |
| Q3.4 | What supply-chain controls govern dependencies and CI? | T1 | 14-day release cool-off in `python/uv.toml` (exempting first-party `fdu`) and `typescript/pnpm-workspace.yaml` (`minimumReleaseAge: 20160`, `ignoreScripts: true`), committed lockfiles, SHA-pinned GitHub Actions with `require-checksums: true`. |
| Q3.5 | Which operating systems, runtimes, and verification environments does CI cover or omit? | T1 | CI (`.github/workflows/ci.yml`) runs Ubuntu (Python 3.12, 3.13; Node 24) and macOS (Python 3.12; Node 24); no Windows leg, no headless-browser visual test, and no live-host plugin job. |

#### D4. Core Architectural Topology and Runtime Boundaries

| ID | Orientation Question | Tier | `jlevy/vizz` Empirical Grounding (`ee14756`) |
| --- | --- | --- | --- |
| Q4.1 | Which languages exist in the repository, and why does each exist? | T1/T3 | Python (`python/src/vizz/`, `sidekick.py`) handles `fdu` extraction, graph analysis, HTTP serving, and HTML assembly; zero-dep ES2020 JS with strict `.d.ts`/`.d.mts` declarations (`typescript/src/`) handles browser and Node rendering. |
| Q4.2 | Which modules run at build time, in the CLI, in a local server, in the browser client, or inside a host plugin? | T1/T2 | Build hook (`hatch_build.py`), CLI (`cli.py`), loopback server (`serve.py`), browser UMD/global scripts (`vizdoc.js`, `atlas_*.js`, `mathlib4_*.js`), and host plugins (`plugins/metabrowser-{vizdoc,atlas}/`). |
| Q4.3 | How do packages and assets cross language boundaries? | T1/T2 | Hatchling `force_include` bundles `typescript/src/` into `vizz/web/`; `_assets.py` resolves packaged versus checkout assets; `build_atlas.py` embeds gzipped JSON; `serve.py` and `sidekick.py` serve `/api/file` and `[[data_hook]]` routes. |
| Q4.4 | Which external engines carry core computation, and what fallback paths exist? | T1 | Single runtime dependency `fdu >= 0.8.0` (installed `0.8.0`) provides `.gitignore`-aware discovery, line metrics, and native AST extraction; `--no-fdu` falls back to pure-Python scanners in `extract_fdu_graph.py`. |
| Q4.5 | What security and trust boundaries isolate untrusted repository content? | T2/T3 | Loopback-only default bind, allowlisted file indices, TOCTOU-safe `dir_fd` plus `O_NOFOLLOW` reads, `.git` and secret filtering in `serve.py` and `sidekick.py`, and XSS-safe `textContent` / `TooltipSpec` rendering in `viz_canvas.js`. |

#### D5. Packaging, Distribution, and Folder-to-Module Layering

| ID | Orientation Question | Tier | `jlevy/vizz` Empirical Grounding (`ee14756`) |
| --- | --- | --- | --- |
| Q5.1 | How do top-level directories separate distributable packages from sandboxes and internal tooling? | T1 | Distributables in `python/`, `typescript/`, `plugins/`; packaging verification in `devtools/`; prototypes in `explorations/`; showcase recipes in `demos/`; durable prose in `docs/`. |
| Q5.2 | Exactly what enters built artifacts (`sdist`, `wheel`, npm tarball, plugin bundle) and what is excluded? | T1 | `hatch_build.py` packs `typescript/src/` into `src/vizz/web` (sdist) and `vizz/web` (wheel); `devtools/verify_package.py` enforces `FORBIDDEN_SDIST_ENTRIES` (blocking `.agents`, `.claude`, `.codex`, `.tbd`, `tests`, lockfiles) and verifies 16 Python module/marker entries and 19 web assets. |
| Q5.3 | How are shared assets kept single-source across editable checkouts, wheels, and host plugins? | T1/T2 | Python avoids Git duplication via `_assets.py` fallback, whereas `plugins/metabrowser-{vizdoc,atlas}/` require manual file copies of `extra_scripts` from `typescript/src/` at install time. |
| Q5.4 | Where do directory boundaries match package boundaries, and where do they blur? | T2 | `typescript/src/` mixes 7 exported `@vizz/web-kit` modules (`package.json` `exports`) with 8 unexported browser-global application scripts (`atlas_*.js`, `mathlib4_*.js`, 16,079 physical LOC) inside one directory. |

#### D6. Maturity, Testing Rigor, and Verification Depth

| ID | Orientation Question | Tier | `jlevy/vizz` Empirical Grounding (`ee14756`) |
| --- | --- | --- | --- |
| Q6.1 | What is the evidence-backed maturity rating of each subsystem? | T2/T3 | Core `VizDoc` and Python pipeline are verified alpha (`make check` plus `verify_package.py`); `metabrowser-atlas` is contract-tested only; `PlateRegistry` is unit-tested but unwired; `metabrowser-vizdoc` lacks a dedicated plugin test suite. |
| Q6.2 | How many automated tests exist per subsystem, and what are the test-to-source LOC ratios? | T1 | 333 executed tests total: **196 pytest tests** (6,059 `fdu` test LOC vs. 11,416 `python/src` LOC = `0.53×`) and **137 Node contract tests** (8,334 `fdu` test LOC vs. 9,347 exported JS/TS LOC = `0.89×`, or `0.36×` against all 23,313 `typescript/src` JS/TS LOC). |
| Q6.3 | Which verification layers are covered (unit, contract, HTTP integration, packaging smoke, browser visual, live host)? | T1/T2 | Unit, browserless Node contract, threaded HTTP loopback (`test_serve.py`), and isolated wheel CLI smoke (`verify_package.py`) all run in CI; automated headless-browser visual and live-Metabrowser host tests do not. |
| Q6.4 | What static analysis, type-checking, and lockfile gates run locally and in CI? | T1 | `uv lock --check`, `ruff format --check`, `ruff check`, strict `basedpyright`, `pnpm --frozen-lockfile --offline`, `tsc --noEmit` (`strict: true`, `skipLibCheck: false`), and `node --check`. |
| Q6.5 | What concrete verification gaps remain? | T2/T3 | Zero CI execution inside live `metabrowser`, zero Windows testing, zero CI browser rendering tests across the 19 plates, and zero tests invoking `PlateRegistry` inside `atlas_app.js` or `mathlib4_app.js`. |

#### D7. Documentation Ecosystem and Lifecycle

| ID | Orientation Question | Tier | `jlevy/vizz` Empirical Grounding (`ee14756`) |
| --- | --- | --- | --- |
| Q7.1 | What is the full inventory of human-authored docs versus generated agent docs? | T1 | 15 human-authored Markdown files (2,483 `fdu` LOC with `LICENSE` files; 3,006 physical lines) versus 6 generated `tbd` Markdown files under `.agents/` and `.claude/` (1,145 `fdu` LOC) plus ~50k ignored lines in `.tbd/docs/`. |
| Q7.2 | What structural role does each document play? | T2/T3 | Orientation (`README.md`, per-dir `README.md`), agent rules (`AGENTS.md`, `CLAUDE.md`), design invariants (`docs/design-principles.md`), architecture (`docs/architecture.md`, `vizdoc-architecture.md`), delivery plan (`docs/specs/plan-...md`), security policy (`SUPPLY-CHAIN-SECURITY.md`). |
| Q7.3 | Which documents have the highest incoming link centrality, and what is the best reading path? | T1/T3 | Most linked docs: `docs/design-principles.md` (6 incoming), `docs/architecture/vizdoc-architecture.md` (5), `SUPPLY-CHAIN-SECURITY.md` (3), `README.md` (2), `docs/architecture.md` (2). |
| Q7.4 | Where have documents drifted from shipped code, and do they meet editorial rules? | T2 | `README.md`, `AGENTS.md`, and `docs/architecture.md` still mark shipped `vizz serve` and `plugins/metabrowser-atlas/` as "planned"; `docs/architecture.md` still cites `49+ tests` instead of 137; 14 of 15 human Markdown files include the `common-doc-guidelines.md` footer (only the 1-line `CLAUDE.md` `@AGENTS.md` shim omits it). |

#### D8. Codebase Anatomy and File-Level Composition

| ID | Orientation Question | Tier | `jlevy/vizz` Empirical Grounding (`ee14756`) |
| --- | --- | --- | --- |
| Q8.1 | What is the honest breakdown across authored source, tests, fixtures, docs, config/CI, and generated harnesses? | T1/T2 | Of 141 files (64,564 `fdu` LOC): 66 source (42,567 LOC), 20 tests (14,393 LOC), 1 fixture (138 LOC), 17 docs/licenses (2,483 LOC), 14 config/CI (790 LOC), 23 generated harness files (4,193 LOC). |
| Q8.2 | How does language distribution change when fixtures and harnesses are excluded? | T2 | Removing harnesses eliminates 100% of Shell (`2,858` LOC across 9 `tbd` scripts); removing fixtures eliminates 100% of Rust (`138` LOC from `sample_large.rs`). Authored source is strictly JavaScript (56.2%), Python (30.3%), CSS (9.8%), and TypeScript `.d.ts`/`.d.mts` (3.7%). |
| Q8.3 | Where are the monolith hotspots (`>= 1,000` LOC)? | T1/T2 | 26 files exceed `1,000` `fdu` LOC (30 exceed `1,000` physical lines), led by `vizdoc.js` (3,359 `fdu` LOC), `atlas_views_c.js` (2,734), `atlas_views_d.js` (2,308), `atlas_app.js` (2,060), and `plugins/metabrowser-atlas/index.js` (2,008). |
| Q8.4 | How do code-line metrics (`fdu` LOC) compare with physical line counts (`wc -l`)? | T1 | `fdu` reports `64,564` code LOC (`64,563` root code lines, `2,850` comments, `6,692` blanks) versus `74,105` physical lines (`14.8%` overhead in comments and whitespace). |

#### D9. Multi-Layer Dependency Structure and Coupling Mechanics

| ID | Orientation Question | Tier | `jlevy/vizz` Empirical Grounding (`ee14756`) |
| --- | --- | --- | --- |
| Q9.1 | What does each coupling layer show when separated (`static-import`, `cjs-facade`, `browser-global`, `build-seam`, `doc-link`)? | T1/T2 | `fdu_full` sees 91 `code -> code` static imports, 23 `doc -> doc` links, and 6 mixed doc links, while missing 8 `cjs-facade` links, 27 `browser-global` references across 11 JS files, and build/manifest asset seams in 6 Python/TOML files. |
| Q9.2 | Do circular dependencies (Tarjan SCCs) exist in code once Markdown links are separated? | T1 | **Zero code cycles.** All 4 reported nucleus nodes and 7 cycle edges come from a 4-file Markdown link loop; the 91 code-only edges form a pure DAG. |
| Q9.3 | What is the repository’s true bowtie topology? | T1/T2 | On the mixed graph, 4 Markdown files sit as `nucleus`, pushing 44 code files into `tendril` and 81 files (33,554 LOC) into `satellite`. Separating layers restores a clean layered DAG from CLI/server/plugin consumers down to bedrock helpers. |
| Q9.4 | Which files are direct coupling hubs versus high transitive blast-radius watersheds (`wsi`/`wso`)? | T1 | Direct hubs: `atlas_data.py` (`in=8, out=4`), `serve.py` (`in=5, out=7`), `_assets.py` (`in=9, out=0`), `extract_fdu_graph.py` (`in=7, out=2`). Highest transitive blast radius (`wsi`): `git_history.py` (`wsi=15, wsl=12,882`), `graph_analysis.py` (`wsi=15, wsl=13,021`), `metabrowser_palette.py` (`wsi=14`), `profiles.py` (`wsi=14`). |
| Q9.5 | How much authored source looks disconnected under static-import extraction, and what actually binds it? | T2 | 32 authored source files (`20,578` `fdu` LOC; `48.3%` of authored source LOC) have `in=0, out=0`, bound instead by `window.AtlasViews`/`window.MathlibViews` script concatenation, `createRequire`, `plugin.toml` `extra_scripts`, and Hatchling hooks. |

#### D10. Granular Implementation Ergonomics and Honest Debt

| ID | Orientation Question | Tier | `jlevy/vizz` Empirical Grounding (`ee14756`) |
| --- | --- | --- | --- |
| Q10.1 | How are declared symbols distributed across files and subsystems? | T1 | 2,358 total symbols (2,017 in source, 297 in tests, 44 in the Rust fixture); highest symbol density sits in `.d.ts` API surfaces (`vizdoc.d.ts`: 265, `atlas_shell.d.ts`: 225) and core controllers (`serve.py`: 89, `profiles.py`: 77, `metabrowser-atlas/index.js`: 74, `vizdoc.js`: 72). |
| Q10.2 | Which exported modules or classes have zero live application callers? | T2 | `PlateRegistry` (`typescript/src/plate_registry.js`, 916 `fdu` LOC, 39 symbols, 21 tests) has **0 live application callers** across `atlas_app.js`, `mathlib4_app.js`, `build_atlas.py`, and both plugins. |
| Q10.3 | What unexported scripts, hardcoded upstream copy, or legacy fallback debt reside inside package directories? | T2 | Eight unexported browser-global scripts in `typescript/src/` (`13,966` `fdu` LOC / `16,079` physical LOC); hardcoded `"fdu Full Repo"` and `"fdu"` hero copy in `build_atlas.py`; 54 `"spike"` fallback references inside `extract_fdu_graph.py` (1,875 `fdu` LOC). |
| Q10.4 | Can a reader jump from any high-level metric or debt flag straight to the exact symbol and line span? | T1 | `fdu.graph/1` already records line-accurate entity spans (`2,358` symbols) and `VizDoc` renders monotonic `[lineStart, lineEnd]` `DisplayList`s, enabling direct jump-to-line expansion when wired to a single-page dossier. |

#### D11. Complexity Balance, Overengineering, and Architectural Boundary Integrity

| ID | Orientation Question | Tier | `jlevy/vizz` Empirical Grounding (`ee14756`) |
| --- | --- | --- | --- |
| Q11.1 | Where is complexity **essential** (inherent to domain math, rendering invariants, or security models) versus **accidental** (speculative abstractions, boilerplate ceremony, transitional duplication, or copy-pasted sprawl)? | T2/T3 | Essential: `vizdoc.js` multi-scale Retina LOD and VRAM caps, `serve.py` TOCTOU-free `dir_fd` reads. Accidental: 2,670-LOC unused `PlateRegistry` stack, 24-file JS/TS wrapper ceremony, and 996 LOC of synthetic Lean generation embedded inside `atlas_data.py`. |
| Q11.2 | Where is there **overengineering**—unused extension points or registries with zero live callers, high facade/ceremony-to-logic ratios, or heavyweight synthetic mock suites masking missing live-host integration? | T2/T3 | `PlateRegistry` carries 2,670 physical LOC for 0 live callers; `typescript/src/` maintains 24 facade/declaration files (1,973 LOC) around 8 JS files; `metabrowser-atlas` maintains 2,388 physical LOC of mock tests with 0 live-host boot runs. |
| Q11.3 | Where are architectural boundaries crisp versus fuzzy, and which **cross-boundary piercings** are the cleanest pragmatic solution versus accidental entanglements? | T2/T3 | Justified piercing: `hatch_build.py` reaching into `../typescript/src` plus `_assets.py` editable fallback to keep a single asset copy in Git. Accidental entanglement: `sidekick.py` importing `vizz._assets` and five private `serve._*` internals; `typescript/src/` mixing formal exports with 16,079 LOC of unexported views. |
| Q11.4 | Which high-coupling nodes are **clean intentional orchestrators or bedrock leaves** versus **entangled god modules** (high fan-in and fan-out combined with large LOC and mixed responsibilities)? | T1/T2 | Clean leaves: `_assets.py` (`in=9, out=0`, `fi × fo = 0`, 20 LOC), `atomic_write.py` (`in=4, out=0`, `fi × fo = 0`). Intentional orchestrator: `serve.py` (`in=5, out=7`, `fi × fo = 35`). Entangled god module: `atlas_data.py` (`in=8, out=4`, `fi × fo = 32`, 2,017 physical LOC mixing generic profiles, `fdu_crates`, and 996 LOC of synthetic Lean generation). |
| Q11.5 | Where do **parallel duplicate capabilities** or **upstream-specific vestigial paths** coexist inside one runtime? | T2/T3 | `extract_fdu_graph.py` (2,061 physical LOC) keeps 603 LOC of legacy regex/AST spike scanners, dual `use_fdu` / `--no-fdu` paths, and hardcoded `fdu._native -> crates/fdu-py/src/lib.rs` resolution alongside the mandatory `fdu >= 0.8.0` runtime dependency and `fdu_graph.py` (1,504 LOC). |

---

### 2. Empirical Dogfood Audit of `vizz` on `jlevy/vizz` (Commit `ee14756`)

Running `extract_fdu_graph.extract_all()` and `atlas_data.build_all()` directly against
`jlevy/vizz` at commit `ee14756` (with `fdu 0.8.0`) yields an exact baseline of **141
files**, **2,358 symbols**, **120 resolved internal edges** (out of 188 raw
`fdu.graph/1` edges, which also include 67 external and 1 unresolved Rust fixture edge),
**64,564 `fdu` LOC** (`2,910,827` bytes; `74,105` physical lines via `wc -l`).

#### Honest Composition by File Role

Raw repository totals conceal a `34.1%` non-source footprint across tests, generated
agent harnesses, documentation, configuration, and fixtures:

| Role | Files | Share of Files | `fdu` LOC | Share of LOC | Physical Lines | Symbols | Zero-Edge Files (LOC) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Authored source | 66 | 46.8% | 42,567 | 65.9% | 48,348 | 2,017 | 32 (20,578) |
| Automated tests | 20 | 14.2% | 14,393 | 22.3% | 16,701 | 297 | 11 (7,398) |
| Generated agent harness | 23 | 16.3% | 4,193 | 6.5% | 4,977 | 0 | 23 (4,193) |
| Documentation and license | 17 | 12.1% | 2,483 | 3.8% | 3,006 | 0 | 4 (584) |
| Config and CI | 14 | 9.9% | 790 | 1.2% | 901 | 0 | 10 (663) |
| Test fixtures | 1 | 0.7% | 138 | 0.2% | 172 | 44 | 1 (138) |
| **Total (`fdu_full`)** | **141** | **100.0%** | **64,564** | **100.0%** | **74,105** | **2,358** | **81 (33,554)** |

Removing tests leaves **121 files (50,171 `fdu` LOC)**; removing tests and generated
agent harnesses leaves **98 files (45,978 `fdu` LOC)**; removing the single Rust fixture
leaves **97 files (45,840 `fdu` LOC)** of genuine authored source, documentation, and
configuration.

#### Seven Concrete Dogfood Findings

##### Finding 1: False SCC Nucleus Caused by Mixing Markdown Cross-Links Into Code Topology

In `fdu_full`, `stats.nucleusCount` is **4** and `stats.cycleEdges` is **7**.
Inspecting the exact nodes flagged as `sh: "nucleus"` (`cyc: 1`) reveals that every
single one is a Markdown document:

- `README.md` (55 `fdu` LOC)
- `docs/architecture/vizdoc-architecture.md` (303 `fdu` LOC)
- `docs/specs/plan-2026-12-23-vizdoc-multiscale-document-rendering.md` (442 `fdu` LOC)
- `plugins/metabrowser-vizdoc/README.md` (29 `fdu` LOC)

All seven cycle edges are mutual navigation links among those four prose documents
(for example, `README.md <-> docs/architecture/vizdoc-architecture.md`).
Running Tarjan’s strongly connected components algorithm on the **91 `code -> code`
edges alone** produces **0 non-trivial SCCs**: the codebase is a pure DAG.
Because `atlas_data.py` computes bowtie shells across the combined code-and-doc graph,
Plate 04 (`Bow-Tie Gravity Well`) presents four Markdown files as the repository’s
"tangled cyclic nucleus," assigns 4 docs to `west` (254 LOC) and 8 docs/configs to
`east` (928 LOC), and banishes the actual Python and TypeScript engine into `tendril`
(44 files, 28,999 LOC) and `satellite` (81 files, 33,554 LOC).
A reader trusting Plate 04 walks away with an inverted mental model of the codebase.

##### Finding 2: 16.3k `fdu` LOC (18.8k Physical LOC) of Browser-Global and Cross-Language "Dark Matter"

Static import analysis (`fdu-ruff-python` and `fdu-oxc-js-ts`) leaves **81 of 141 files
(57.4% of files; 33,554 `fdu` LOC, or 52.0% of the repository)** with `in=0, out=0`.
Within authored source alone, **19 core files totaling 16,327 `fdu` LOC (18,754 physical
lines)** form invisible architectural seams:

| Dark-Matter Cluster | Files | `fdu` LOC | Physical LOC | Actual Runtime Binding Missed by Static Imports |
| --- | ---: | ---: | ---: | --- |
| Unexported browser-global plates and shells (`typescript/src/atlas_views_{a..d}.js`, `atlas_app.js`, `mathlib4_views_{a,b}.js`, `mathlib4_app.js`) | 8 | 13,966 | 16,079 | Script concatenation in `build_atlas.py`, `build_mathlib4_atlas.py`, and `serve.py`; shared `window.AtlasViews`, `window.MathlibViews`, `window.VizDoc`, `window.AtlasShell`, `window.CodeRiver`, `window.TooltipDock`, and `window.CanvasMotion` globals (27 cross-file global references across 11 JS files) |
| Host plugin browser entry points (`plugins/metabrowser-atlas/index.js`, `plugins/metabrowser-vizdoc/index.js`) | 2 | 2,166 | 2,423 | Flat `extra_scripts` declared in `plugin.toml` plus HTTP `[[data_hook]]` routes to `sidekick.py` |
| Node ESM facades (`typescript/src/*.mjs`) | 8 | 137 | 177 | Dynamic `createRequire(import.meta.url)("./<mod>.js")` wrappers around CommonJS siblings |
| Python build hook (`python/hatch_build.py`) | 1 | 58 | 75 | Declarative `[tool.hatch.build.hooks.custom]` binding in `python/pyproject.toml` bundling `typescript/src/` into `vizz/web/` |
| **Combined Dark-Matter Cluster** | **19** | **16,327** | **18,754** | **0 static edges reported in `fdu_full`** |

Layered CSS (`styles/{tokens,layout,components}.css`, `plugins/*/styles.css`, 2,431
`fdu` LOC) and 7 standalone `.d.ts` files account for the remaining zero-edge authored
source files (`devtools/verify_package.py` at 464 `fdu` LOC is likewise invoked from
`Makefile` and CI rather than Python imports).

##### Finding 3: Dot-Directory Harness and Test-Fixture Distortion

`DEFAULT_SKIP_DIRS` in `fdu_graph.py` excludes `.tbd/`, avoiding ~50,000 lines of
vendored guidelines, yet leaves `.agents/`, `.claude/`, and `.codex/` in scope.
Those three dot-directories inject **23 generated `tbd` harness files (4,193 `fdu` LOC;
4,977 physical lines; 16.3% of all repository files)** directly into the `other` group,
making `other` (24 files) the second-largest subsystem by file count behind
`typescript` (50 files).
Even worse, those harness files distort language accounting:

- **100% of reported Shell code** (`9` files, `2,858` `fdu` LOC, `4.4%` of raw repo LOC)
  consists of generated `tbd` hook scripts, including byte-identical duplicates across
  `.claude/` and `.codex/` (`tbd-closing-reminder.sh` at 392 `fdu` LOC each;
  `tbd-session.sh` at 238 `fdu` LOC each) and parallel copies of `ensure-gh-cli.sh`
  (547 `fdu` LOC each).
- **31.6% of reported Markdown LOC** (`6` files, `1,145` `fdu` LOC, including two
  ~533-LOC copies of `tbd/SKILL.md`) belongs to generated agent skills rather than
  project documentation.
- **100% of reported Rust code** (`1` file, `138` `fdu` LOC, `44` symbols) comes from a
  single test fixture (`typescript/tests/fixtures/sample_large.rs`), which also emits the
  repository’s only unresolved import edge (`fdu-syn-rust`).

##### Finding 4: Vestigial Dataset Tabs and Hardcoded `fdu` Copy

Running `vizz atlas .` on `jlevy/vizz` emits a three-tab dataset switcher whose tabs do
not match the target repository:

- **`fdu_crates` duplicates `fdu_full`:** Because `vizz` has no `crates/` directory,
  `extract_fdu_graph.extract_all()` falls back to the repository root for the core slice,
  producing a second identical 141-file, 120-edge dataset labeled `fdu Core crates/`.
- **`lean_full` injects synthetic Lean 4 data:** `atlas_data.build_all()` always
  appends a 210-file, 1,115-edge synthetic Lean 4 dataset (`Init.Core`,
  `Mathlib.Algebra`, `Project.Main`) even though `jlevy/vizz` contains zero `.lean`
  files.
- **Hardcoded upstream narrative:** `python/src/vizz/build_atlas.py` (`HTML_TEMPLATE`,
  lines 176–236) prints `"fdu Full Repo"`, `"fdu Core crates/"`, and `"all 141 real files
  and 2,358 real symbols of fdu"` regardless of which repository is being visualized.

##### Finding 5: Invisibility of Unwired, Untested-in-Host, Legacy, and Stale States

Nothing in the current atlas alerts a reader to four concrete forms of honest
engineering debt verified directly in the repository:

1. **Zero-consumer exported module (`PlateRegistry`):** `typescript/src/plate_registry.js`
   (`916` `fdu` LOC, `1,062` physical lines, `39` symbols) passes **21 unit tests** in
   `test_plate_registry.mjs`, ships dual CJS/ESM entry points and strict `.d.ts`/`.d.mts`
   types, and is asserted in `devtools/verify_package.py`.
   Yet grep across `python/`, `typescript/src/`, and `plugins/` confirms **0 live
   application call sites**—neither `atlas_app.js`, `mathlib4_app.js`, `build_atlas.py`,
   nor `plugins/metabrowser-atlas/index.js` invokes it.
2. **Contract-tested but unbooted host plugins:** `plugins/metabrowser-atlas/` (3,606
   `fdu` LOC across `index.js`, `sidekick.py`, `styles.css`; 19 Node contract tests and
   Python sidekick unit tests) and `plugins/metabrowser-vizdoc/` (224 `fdu` LOC; no
   dedicated plugin test suite) verify their contracts against mock `mb` shims, never
   inside a live `metabrowser` process in CI.
3. **Legacy fallback debt (`extract_fdu_graph.py`):** Even after integrating native
   `fdu.prepare_graph()` in `fdu_graph.py` (`1,336` `fdu` LOC), `extract_fdu_graph.py`
   (`1,875` `fdu` LOC, `49` symbols) retains 54 regex/AST `"spike"` references for
   `--no-fdu` mode, and every caller (`cli.py`, `build_atlas.py`, `serve.py`,
   `sidekick.py`) still routes through `extract_fdu_graph.py`.
4. **Documentation drift and monolith concentration:** `README.md`, `AGENTS.md`, and
   `docs/architecture.md` still describe `vizz serve` (shipped in PR `#2`, `1,562` `fdu`
   LOC) and `plugins/metabrowser-atlas/` (shipped in PR `#9`, `3,606` `fdu` LOC) as
   `"planned"` or `"future"`; `docs/architecture.md` still states `49+ tests` when
   `typescript/tests/` executes **137 tests**; `python/README.md` omits `vizz serve` and
   `vizz extract`; and **26 files reach `>= 1,000` `fdu` LOC** (`30` reach `>= 1,000`
   physical lines), concentrating `41,477` `fdu` LOC (`64.2%` of total LOC) in large
   files.

##### Finding 6: Multi-Plate Paradigm Catalog Versus Single-Page Narrative Orientation

The 13 atlas plates (`01 Genome` through `13 iTOL Mandala`) were designed as a survey of
scientific visualization metaphors for codebase graphs.
They excel at visual exploration once a reader already knows what a repository is, but
they fail as a first-contact orientation page: a newcomer scrolls past 13 dense canvases
before learning the license (`AGPL-3.0-or-later`), publication status (unpublished
`0.1.0`), single-author cadence, runtime boundaries, package exports, test rigor, or
which documentation file to read first.

##### Finding 7: Strong Reusable Substrate Already Exists Inside `vizz`

Almost every mechanical building block needed for a repo-agnostic orientation dossier is
already implemented, strictly typed, and tested inside `vizz`:

- **Python extraction and serving (`python/src/vizz/`):** `fdu_graph.py` (`fdu >= 0.8.0`
  native AST, entities, metrics), `git_history.py` (birth, recency, churn),
  `graph_analysis.py` (Tarjan SCC, bowtie, transitive watersheds `wsi`/`wso`),
  `profiles.py` (4 pluggable `RepoProfile`s), `atomic_write.py`, and `serve.py` (safe
  on-demand `/api/file` serving).
- **Zero-dependency rendering kit (`@vizz/web-kit`):** `VizDoc` (`L0`–`L4` scales,
  `vizdoc-ir/1`, physical-pixel `LodPolicy`, `SurfaceBudget`, `CardAtlas`, `FitStrip`,
  `TileRibbon`, `DomReader` helpers), `VizCanvas` (OKLCH color math, WCAG contrast,
  XSS-safe `TooltipSpec`), `CodeRiver` (temporal streamgraph), `TooltipDock` (calm
  2-slot docking and velocity-gated safe-triangle corridor), `CanvasMotion`
  (token-driven cross-dissolves), `AtlasShell` (theme, content loading, dock, playback),
  `PlateRegistry` (memoized two-stage Canvas2D paint, ready for its first live consumer),
  and layered OKLCH CSS tokens (`styles/{tokens,layout,components}.css`).

#### Essential Versus Accidental Complexity Ledger for `jlevy/vizz`

A core failure of naive metrics dashboards is treating all large files, all high-fan-in
modules, and all cross-boundary imports as equally bad.
A senior engineer auditing `jlevy/vizz` needs four distinct classifications—protecting
essential complexity and clean pragmatic piercings while spotlighting genuine
overengineering and boundary blur:

| Verdict | Component or Pattern | Measured Footprint (Physical LOC) | Senior-Engineer Assessment |
| --- | --- | ---: | --- |
| **`essential`** | `typescript/src/vizdoc.js` | 3,791 (`3,359` `fdu`) | Inherently hard problem: five-scale `vizdoc-ir/1` parsing, physical-pixel `LodPolicy`, bounded GPU `SurfaceBudget`, virtualized 512 px `TileRibbon`, and two-level `content-visibility: auto` sync across Chromium and WebKit. Large, not overengineered. |
| **`essential`** | `python/src/vizz/serve.py` | 1,758 (`1,562` `fdu`) | Security-critical local HTTP serving: TOCTOU-free `dir_fd` and `O_NOFOLLOW` opens, fail-closed `.gitignore` and secret filtering, loopback validation, bounded concurrency, and single-flight refresh coalescing. Highest code tangle index (`fi × fo = 35`, `in=5, out=7`), justified as an HTTP orchestrator except for five private helpers shared by `sidekick.py`. |
| **`essential`** | `fdu_graph.py`, `git_history.py`, `graph_analysis.py` | 2,071 combined | Focused engine adapters and graph algorithms (`1,504`, `209`, and `358` physical LOC) with crisp single responsibilities and zero circular imports. |
| **`clean-piercing`** | `python/hatch_build.py` and `python/src/vizz/_assets.py` | 101 combined (`75` and `26`) | Deliberately reaches across the top-level `python/` to `../typescript/src` boundary at build time and editable runtime. Rejects symlinks cleanly and eliminates duplicated JS/CSS copies in Git. Fixing this "violation" by copying files would make the repository worse. |
| **`clean-piercing`** | Zero-dep UMD runtime exports (`window.*` and `module.exports`) | 7 core `.js` modules | Keeps offline HTML exports and flat `metabrowser` `extra_scripts` plugins free of runtime bundlers or transitive npm packages. |
| **`accidental`** | `PlateRegistry` stack (`plate_registry.{js,mjs,d.ts,d.mts}` and `test_plate_registry.mjs`) | 2,670 (`1,062` JS, `273` `.d.ts`, `1,308` tests) | Speculative abstraction built ahead of **0 live application consumers**. Neither `atlas_app.js`, `mathlib4_app.js`, `build_atlas.py`, nor either plugin invokes it. Earns its footprint only once real plates or dossier bands migrate onto it. |
| **`accidental`** | Four-file quad ceremony in `typescript/src/` (`8` modules × `.js`/`.mjs`/`.d.ts`/`.d.mts`) | 1,973 across 24 wrapper/decl files (`8,942` `.js` logic) | **75% of `@vizz/web-kit` module files (24 of 32; `3:1` file ratio, `0.22×` LOC ratio)** are hand-maintained `createRequire` `.mjs` shims (`177` LOC) and mirrored `.d.ts`/`.d.mts` declarations (`1,796` LOC) preserving simultaneous zero-bundler NodeNext, ESM, CJS, and `<script>` compatibility. Real maintenance tax worth weighing against a thin dev-only declaration/facade emitter. |
| **`transitional`** | `python/src/vizz/extract_fdu_graph.py` | 2,061 (`1,875` `fdu`) | Carries `603` LOC of pure-Python regex/AST spike scanners (`L105–L707`), dual `use_fdu` / `--no-fdu` resolution branches (~1.5k LOC of transitional/fallback machinery), and hardcoded `fdu._native -> crates/fdu-py/src/lib.rs` paths even though `fdu >= 0.8.0` is a mandatory dependency in `pyproject.toml`. |
| **`accidental`** | Package boundary fuzziness in `typescript/src/` | 16,079 (`13,966` `fdu`) across 8 unexported files | `typescript/package.json` declares `"files": ["src/"]` while co-locating 7 formal `@vizz/web-kit` exports alongside 8 unexported browser-global application scripts (`atlas_*`, `mathlib4_*`). Consumers and static analyzers cannot tell from directory structure which files are public library API versus app scripts. |
| **`accidental`** | Plugin internal entanglement and mock-heavy verification (`plugins/metabrowser-atlas/`) | 4,050 code (`2,242` JS, `1,098` Py, `710` CSS) and 2,388 mock tests | `sidekick.py` imports private `vizz._assets.web_dir` and accesses **five private `serve._*` internals** (`_HttpError`, `_SUPPORTS_POSIX_DIR_FD`, `_collect_atlas_allowed_and_synthetic`, `_open_repo_file_posix`, `_validate_and_split_rel_path`). Reusing TOCTOU-safe file access is right, but leaving those helpers private inside `serve.py` entangles the plugin with HTTP server internals instead of a small public `safe_fs` seam. Meanwhile, `2,388` physical LOC of synthetic mock tests (`1,768` JS, `620` Python) mask the absence of any live-Metabrowser boot check, and `index.js` duplicates large parts of `atlas_app.js` wiring. |
| **`accidental`** | Mixed-responsibility god module (`python/src/vizz/atlas_data.py`) | 2,017 (`1,909` `fdu`) | Second-highest code tangle index (`fi × fo = 32`, `in=8, out=4`), coupling generic pluggable `profiles.py` classification with vestigial `fdu_crates` keys and **996 physical LOC (`49.4%` of the file)** of synthetic Lean 4 fixture generation (`_synthesize_lean_full_text` `L426–L544` and `build_lean_full_scale_dataset` `L1103–L1979`). |

Comparing the code-only **tangle index (`fi × fo`)** across `python/src/vizz/` makes the
distinction between clean leaves, intentional orchestrators, and entangled god modules
visually obvious:

- **Clean bedrock leaves (`fi > 0, fo = 0`, `fi × fo = 0`):** `_assets.py` (`in=9,
  out=0`, `20` `fdu` LOC) and `atomic_write.py` (`in=4, out=0`, `229` `fdu` LOC) absorb
  high fan-in without pulling outward dependencies.
- **Intentional orchestrators:** `cli.py` (`in=2, out=5`, `fi × fo = 10`, `230` `fdu`
  LOC) and `serve.py` (`in=5, out=7`, `fi × fo = 35`) sit near the top of the DAG to
  coordinate lower modules (`serve.py` only blurs its boundary where `sidekick.py` reaches
  into its five private `_` helpers).
- **Entangled god module:** `atlas_data.py` (`in=8, out=4`, `fi × fo = 32`, `1,909` `fdu`
  LOC) combines high inbound dependency pressure with broad outbound coupling and nearly
  a thousand lines of unrelated synthetic fixture generation.

---

### 3. Repo-Agnostic Architecture: Three-Tier Signal Model and Seven-Band One-Page Dossier

To work cleanly on any repository—whether `vizz`, `fdu` (Rust workspace with Python
bindings), `metabrowser` (Python/JS/macOS app with plugin SDK), `mathlib4` (thousands
of Lean 4 modules), or an arbitrary third-party GitHub checkout—a dossier engine must
separate **what is deterministically true**, **what is structurally inferred**, and
**what is editorial judgment**.

#### Three-Tier Signal Model With Explicit Provenance Tagging

Every field in the dossier JSON payload (`vizz.dossier/1`) carries a provenance tag
rendered visually as a quiet micro-badge or legend cue so facts and interpretations
never blur:

| Signal Tier | Provenance Tag | Extraction Sources (Repo-Agnostic) | Failure Mode if Missing |
| --- | --- | --- | --- |
| **Tier 1: Deterministic Extraction** | `"measured"` | `fdu >= 0.8.0` files/lines/symbols/imports; `git log` history/authors/tags/PR merges; manifest parsers (`pyproject.toml`, `package.json`, `Cargo.toml`, `plugin.toml`, `lakefile.toml`/`lakefile.lean`, `go.mod`, `Makefile`, `.github/workflows/*.yml`, lockfiles, `LICENSE`); optional read-only GitHub/registry API social proof (`--with-remote`); typed multi-layer edges (`static-import`, `cjs-facade`, `browser-global`, `build-seam`, `doc-link`) with strict **code-only** Tarjan SCC computation | None; runs 100% offline on any folder (non-Git folders gracefully omit history metrics) |
| **Tier 2: Automated Structural, Complexity, and Debt Audits** | `"heuristic"` | Deterministic role classifier (`source`, `test`, `fixture`, `doc`, `config_ci`, `harness`); six complexity and entanglement detectors (zero-consumer exports, wrapper/ceremony-to-logic ratio, private-symbol cross-boundary imports, code-only `fi × fo` tangle index, parallel duplicate capabilities, and mock-test-LOC vs. live-integration ratio); unexported-in-package-dir detector; monolith threshold (`>= 1,000` LOC); per-subsystem test-to-source LOC ratios; doc staleness scanner | Clear rule explanation shown on hover so false positives and clean pragmatic piercings are inspectable and overridable |
| **Tier 3: Optional Curated or LLM-Synthesized Overlay** | `"curated"` | Small, strictly validated `dossier.overlay.json` (or YAML frontmatter) supplying concise "why" narrative, out-of-scope boundaries, calibrated component maturity ratings, explicit **`complexityAssessments`** verdicts (`essential`, `clean-piercing`, `accidental`, `transitional`) with rationale, caveats, and recommended reading path | Completely optional; without an overlay, Tiers 1 and 2 still surface all structural anomalies truthfully without guessing architectural intent |

##### Tier 2 Complexity, Overengineering, and Entanglement Heuristics

Six deterministic structural heuristics make accidental complexity and boundary erosion
visible automatically across any repository—without waiting for a human overlay:

1. **Zero-consumer exports:** Publicly exported modules or classes in `package.json`
   `exports`, `__all__`, or `pub` crate roots that have `0` non-test inbound edges across
   all code layers (catches `PlateRegistry`’s 2,670-LOC footprint immediately).
2. **Wrapper and ceremony-to-logic ratio:** Ratio of thin re-export shims, facades, and
   mirrored declaration files to executable logic files and LOC within a package
   (catches `typescript/src/`’s 24-of-32 quad ceremony files and `0.22×` wrapper LOC
   overhead).
3. **Private-symbol and private-module cross-boundary imports:** AST-level detection of
   imports referencing `_private` modules or `mod._helper` attributes across top-level
   package directories (catches `plugins/metabrowser-atlas/sidekick.py` importing
   `vizz._assets` and five `serve._*` internals, while leaving same-package internal
   imports quiet).
4. **Code-only tangle index (`fi × fo`) and responsibility concentration:** Multiplying
   code-only fan-in and fan-out alongside file LOC and symbol count cleanly separates
   bedrock leaves (`fi > 0, fo = 0`), thin entrypoints (`fi = 0, fo > 0`), orchestrators,
   and entangled god modules (`atlas_data.py` at `fi × fo = 32` and 2,017 physical LOC).
5. **Parallel duplicate capabilities and vestigial fallbacks:** Detecting fallback
   scanners or alternative implementations coexisting with a mandatory dependency in the
   same manifest (`extract_fdu_graph.py`’s `--no-fdu` spike scanners alongside required
   `fdu >= 0.8.0`), or large synthetic fixture generators inside production `src/` trees
   (`atlas_data.py`’s 996 LOC of synthetic Lean data).
6. **Mock-test LOC versus live-integration ratio:** Flagging subsystems with large
   contract/mock test suites (`>= 1,000` test LOC) and zero live-host, browser, or
   end-to-end verification jobs in `.github/workflows/` (catches `metabrowser-atlas`’s
   2,388 LOC of mocks with zero live-host CI runs).

Heuristics identify *structural anomalies*, not moral verdicts.
A cross-directory reach such as `hatch_build.py -> ../typescript/src` triggers a
cross-boundary piercing observation in Tier 2, and Tier 3’s `complexityAssessments`
records whether a senior engineer judges that piercing to be a **`clean-piercing`** to
preserve or an **`accidental`** entanglement to refactor.

##### Multi-Layer Edge Typing Contract

Instead of flattening all relationships into one untyped `imports` array, Tier 1
classifies every edge into one of five explicit layers and computes graph algorithms per
layer:

1. **`static-import` (code-only):** Native `fdu` AST imports, `use`, `extends`, and
   `implements` edges between non-documentation files. **Tarjan SCC, cycle counts,
   bowtie shells, and transitive blast-radius watersheds (`wsi`/`wso`) run strictly on
   the union of active code layers (`1–4`), never on `doc-link`.**
2. **`cjs-facade`:** Dynamic `createRequire(...)` and thin ESM-over-CJS re-export shims
   (resolving all 8 `typescript/src/*.mjs` files in `vizz`).
3. **`browser-global`:** IIFE/UMD global producers (`window.X = ...`, `global.X = ...`)
   matched against consumer reads across scripts concatenated into the same HTML bundle
   or `plugin.toml` `extra_scripts` scope (resolving all 8 `atlas_*`/`mathlib4_*` files
   and both plugin `index.js` files in `vizz`).
4. **`build-seam`:** Cross-language packaging and serving links parsed from
   `pyproject.toml` build hooks (`hatch_build.py`), `plugin.toml` manifests
   (`extra_scripts`, `[[data_hook]]` sidekick bindings), `build_*.py` asset tuples, and
   `Cargo.toml`/`maturin` workspaces.
5. **`doc-link`:** Markdown relative links (`spike-markdown`), displayed in the
   Documentation Lifecycle Map and toggled separately in the Dependency Explorer so
   healthy mutual doc navigation never registers as a code cycle.

##### Strict Tier 3 Overlay Schema (`dossier.overlay.json`)

```json
{
  "schema": "vizz.dossier.overlay/1",
  "commit": "ee14756",
  "reviewedAt": "2026-12-25",
  "purpose": {
    "summary": "One-sentence problem statement and value proposition.",
    "nonGoals": ["Explicit boundary 1", "Explicit boundary 2"]
  },
  "componentMaturity": [
    {
      "id": "metabrowser-atlas",
      "path": "plugins/metabrowser-atlas/",
      "rating": "contract-only",
      "evidence": "19 Node contract tests and Python sidekick tests pass; not yet booted in live metabrowser."
    }
  ],
  "complexityAssessments": [
    {
      "path": "typescript/src/vizdoc.js",
      "verdict": "essential",
      "rationale": "Five-scale Retina LOD, VRAM surface budgets, and Chromium/WebKit sync are inherent to the rendering domain."
    },
    {
      "path": "python/hatch_build.py",
      "verdict": "clean-piercing",
      "rationale": "Intentionally reaches into ../typescript/src at build time to preserve a single asset source of truth without Git duplication."
    },
    {
      "path": "plugins/metabrowser-atlas/sidekick.py",
      "verdict": "accidental",
      "rationale": "Reaches into five private serve._* helpers; extract a small public vizz.safe_fs seam instead of coupling to HTTP server internals."
    },
    {
      "path": "python/src/vizz/extract_fdu_graph.py",
      "verdict": "transitional",
      "rationale": "Retains legacy regex/AST spike scanners alongside mandatory fdu>=0.8.0; retire or isolate behind an explicit legacy module."
    }
  ],
  "readingPath": [
    { "path": "README.md", "why": "Top-level orientation and quick start" },
    { "path": "docs/design-principles.md", "why": "Seven visual and interaction invariants" }
  ],
  "caveats": [
    { "severity": "warn", "claim": "PlateRegistry has 0 live app call sites", "file": "typescript/src/plate_registry.js", "line": 1 }
  ]
}
```

Storing `commit` inside the overlay allows the dossier to flag automatically when a
curated overlay lags behind `HEAD` by N commits.

#### The Seven-Band One-Page Visual Grammar and Four-Level Zoom Contract

The dossier replaces 13 disconnected vertical plates with **seven ordered narrative
bands** on one page, moving cleanly from executive summary to line-level code:

| Band | Title and Core Questions Answered | Primary Components Reused | Alignment With `docs/design-principles.md` |
| --- | --- | --- | --- |
| **Band 1** | **Executive Masthead:** Repo identity, Tier 3 purpose pitch (if present), license and copyleft badge, registry status, bus factor, CI OS/runtime matrix, and honest KPI strip (Authored LOC vs. Tests vs. Harness, Symbols, Code Cycles = 0, Test Count). Answers D1–D3 in 10 seconds. | `styles/tokens.css`, `AtlasShell` theme toggle, live file-type distribution bar (with Harness/Fixture toggle) | **P2 (Prominence Is Proportional)**, **P3 (Visibility)**, **P6 (Typography)**, **P7 (OKLCH)** |
| **Band 2** | **Package and Runtime Architecture Blueprint:** Interactive layered topology diagram mapping build-time, CLI, local HTTP server, browser runtime, host plugins, external engines (`fdu >= 0.8.0`), and exact packaging boundaries (`sdist`/`wheel`/`npm`/plugin). Answers D4–D5. | `VizCanvas` Canvas2D primitives, `PlateRegistry` (memoized 2-stage paint!), `TooltipDock` | **P2 (Chroma Discipline)**, **P4 (Calm 2-Slot Docking)**, **P5 (Identity-Preserving Hover)** |
| **Band 3** | **Complexity Contour Terrain and Uneven Spatial Review Lens:** Rather than stamping every file with a blunt `essential`/`accidental` table column, plots every authored file in pure structural space (`log(Coupling)` × `log(LOC)`, shaped by role, sized by symbols, colored by Metabrowser OKLCH file type) and layers an **unevenly distributed, toggleable Review & Annotation Overlay** (organic cluster lassos, focal halos, and hover-linked Tufte marginalia) strictly where nuanced complexity assessments genuinely apply. Answers D6, D10, D11. | `scatter_terrain` Canvas2D plate, `TooltipDock`, uneven `annotations[]` spatial overlay (`essential-core`, `clean-piercing`, `possible-accidental`, `boundary-friction`, `transitional-overlap`, `verification-gap`), Tufte sidenote marginalia | **P2 (Chroma Reserved for Real Contours, Not Blanket Stamps)**, **P3 (Honest Whole-Repo Shape)**, **P4 (Hover-First Sidenote Sync)** |
| **Band 4** | **Whole-Repo Object-Mnemonic Contact Sheet and Symbol-DNA Wall:** Proportional subsystem bays packing every file as its true visual mnemonic—folded Retina `VizDoc` paper thumbnails for Markdown docs, micro-stratified symbol-DNA outlines for code, and schema-key ledgers for config/data—with live vector zoom (`1×–3.5×`), LOD preset toggle, and hover-swept graceful dependency arcs. Answers D8. | `blueprint_wall` + `genome` Canvas2D plate, `VizDoc` (`L1/L2 FitStrip`), `VizCanvas`, `CanvasMotion`, `TooltipDock` | **P1 (Vector Zoom + Multi-Level Expansion)**, **P3 (Customizable Physical-Pixel LOD)**, **P4 (Safe-Triangle Corridor)**, **P5 (120/180 ms Motion)** |
| **Band 5** | **Bow-Tie Core-Periphery Gravity Well and Blast-Radius Loom:** Arranges West consumers, Center core spine (pure 0-cycle DAG by default; toggling `Doc Links` visibly blooms the isolated Markdown cycle in place), East bedrock leaves sized by transitive blast radius (`wsiCode`), and a South satellite lagoon for unwired exports—with hover-first transitive watershed tracing across five independent edge layers. Answers D9. | `bowtie` + `watershed` Canvas2D plate, `graph_analysis.py`, `PlateRegistry`, `CanvasMotion`, `TooltipDock` | **P1 (System -> Module -> File Drill)**, **P2 (Neutral Zero-Edge Periphery)**, **P3 (Honest Satellite Accounting)** |
| **Band 6** | **Evolution `CodeRiver` and Visual `VizDoc` Docs Contact Strip:** Full-width `CodeRiver` streamgraph of commit cadence and subsystem growth paired with a miniature Retina `VizDoc` contact strip of durable Markdown documents scaled by incoming-link prominence, with quiet drift ticks where stale prose lags shipped code. Answers D2, D7. | `CodeRiver`, `git_history.py`, `VizDoc` (`PT Serif` Markdown thumbnails) | **P6 (Serif Is for Documents)**, **P7 (File-Age Recency Ramp)** |
| **Band 7** | **Instant File and Symbol Search (`/` or `⌘K`):** Fuzzy search across all files and all `fdu`-extracted symbols (`2,358` in `vizz`), filterable by role, symbol kind, and debt status, opening straight into the full-height `VizDoc` Reader scrolled to the exact `[lineStart, lineEnd]` declaration. Answers D10. | `fdu.graph/1` symbol index, `VizDoc` (`L2: FitStrip`, `L3: TileRibbon`, `L4: DomReader`), `AtlasShell` `ContentLoader` | **P1 (Continuous FLIP Zoom to Lines)**, **P3 (Bidirectional `LineWindow` Sync)** |

##### Two-Layer Complexity Model: Pure Structural Base Plus Uneven Spatial Annotations

Early prototyping revealed that stamping every file with a binary `essential` or
`accidental` column is too blunt and distorts the reader’s eye.
The dossier therefore separates **pure structural telemetry** from **nuanced review
annotations**:

- **Base layer (100% of files):** Every file renders solely by its measurable structure
  (file-type family, mass, symbols, coupling, git recency, role, and package boundary),
  with zero forced complexity verdicts inherited across directories.
- **Uneven spatial annotation layer (`annotations[]`):** Review observations sit
  unevenly over the structural terrain—targeting individual anchor files, multi-file
  clusters (for example, a 24-file wrapper quad), cross-package seams, or verification
  gaps—and can be toggled on or off globally without altering the underlying geometry.
- **Hover-first report browser:** Because this surface is a reading and orientation
  browser rather than a form app, hovering any mark, file mention, reading step, doc
  miniature, or sidenote glides up the calm 2-slot `VizDoc` preview immediately; clicks
  are reserved for expanding into Level-3 full content or deliberately pinning a filter.

##### Four-Level Continuous Zoom Contract

Every file or symbol reference across all seven bands obeys one uniform zoom grammar:

1. **Level 0 (Band Mark or Table Row):** Compact visual brick, architecture port, debt
   row, or search hit showing file-type OKLCH identity and key counters.
2. **Level 1 (Anchored Peek and Pin: `VizDoc` `L2: FitStrip`):** Hovering parks a
   calm 2-slot `TooltipDock` card with a tall Retina `FitStrip` preview (`PT Serif`
   Markdown skeleton or landmark-highlighted code) and structured KPI strip; clicking
   pins the card cleanly via the velocity-gated safe-triangle corridor.
3. **Level 2 (Lossless Scrollable Overview: `VizDoc` `L3: TileRibbon`):** Inside the
   expanded Reader’s left rail, toggling `Ribbon` reveals virtualized `512 CSS px`
   Retina tiles (`15%–85%` zoom) with zero line-sampling loss across files exceeding
   10,000 lines.
4. **Level 3 (Native Full-Height Reader: `VizDoc` `L4: DomReader`):** Clicking the
   thumbnail or any debt/symbol citation FLIP-expands into the `94 vh` native HTML
   reader with syntax highlighting, rendered Markdown, clickable symbol outline,
   multi-layer inbound/outbound links, and immediate scroll-to-line highlight—keeping
   browser find-in-page (`⌘F`), text selection, copy, and print intact.

## Key Insights

1. **Mixing documentation links into code dependency graphs silently destroys
   topological trust.** A single mutual link between `README.md` and an architecture doc
   turned a cycle-free Python/TypeScript codebase into a "4-file cyclic nucleus" and
   displaced 100% of authored source files (`34` in `tendril`, `32` in `satellite`) out
   of the core bowtie shells. Separating edge
   layers is not a cosmetic polish—it is a correctness prerequisite for any repo-agnostic
   graph analyzer.
2. **Static-import-only extraction blinds itself to half of a modern polyglot web
   repository.** In `vizz`, 16.3k `fdu` LOC (18.8k physical lines) of working browser
   renderers, plugin entry points, Node ESM facades, and Hatchling build hooks appeared
   as disconnected zero-edge satellites. Lightweight, deterministic detectors for
   `cjs-facade`, `browser-global`, and `build-seam` edges recover real architecture
   without requiring a heavyweight bundler or type-directed compiler host.
3. **Honest role separation changes the headline story of a repository.** Without
   separating generated dot-directory harnesses and test fixtures from authored source,
   `vizz` looked like a repository containing 4.4% Shell and 0.2% Rust with `other/` as
   its second-largest subsystem. Automated role classification (`source`, `test`,
   `fixture`, `doc`, `config_ci`, `harness`) is essential across modern AI-assisted
   repositories that commit `.agents/`, `.claude/`, or `.codex/` directories.
4. **Separating essential complexity and justified boundary piercings from accidental
   overengineering is the highest-value signal for a senior engineer.** Raw line
   counts cannot tell a reader that `vizdoc.js` (3,791 lines) is hard essential
   complexity while `atlas_data.py` (2,017 lines) buries 996 lines of synthetic fixtures
   inside a god module, or that `hatch_build.py` reaching into `../typescript/src` is a
   clean pragmatic piercing while `sidekick.py` importing five `serve._*` privates
   exposes a missing public file-access seam. Pairing deterministic Tier 2 anomalies
   (zero-caller exports, `3:1` quad ceremony ratios, private cross-boundary imports,
   `fi × fo` tangle indices, and mock-to-live verification gaps) with optional Tier 3
   `essential` / `clean-piercing` / `accidental` / `transitional` verdicts prevents both
   blind acceptance of overengineering and destructive "cleanup" of intentional shortcuts.
5. **Surfacing partial, unwired, and stale states builds far more reader trust than a
   polished overview.** Learning within 30 seconds that `PlateRegistry` carries 2,670
   physical LOC ahead of zero live callers, that `metabrowser-atlas` has 2,388 LOC of
   mocks without a live-host CI run, and that `docs/architecture.md` lags behind PRs `#2`
   and `#9` saves hours of confusion for both human reviewers and coding agents.
6. **Explicit provenance tagging resolves the tension between deterministic telemetry
   and narrative clarity.** Pure raw metrics cannot explain *why* a repository exists or
   why a boundary piercing is intentional; pure LLM-generated wikis confidently
   hallucinate maturity and miss structural ceremony. Rendering Tier 1 (`measured`),
   Tier 2 (`heuristic`), and Tier 3 (`curated`) side by side with distinct provenance
   badges delivers executive clarity while keeping every claim auditable down to exact
   source lines.
7. **The orientation dossier is the natural first production consumer of
   `PlateRegistry`.** Wiring Bands 2, 4, and 5 through `PlateRegistry`’s memoized
   two-stage renderer simultaneously converts `PlateRegistry` from speculative
   overengineering into essential infrastructure and gives the one-page dossier crisp
   hover performance across dense interactive stages.

## Comparison Matrix

| Criterion | Option A: Extend 13-Plate Abstract Atlas | Option B: Pure Prose or LLM Markdown Report | Option C: Hybrid Telemetry and Overlay One-Page Dossier |
| --- | --- | --- | --- |
| **First-contact orientation speed (D1–D3, D6)** | Low: reader must parse 13 abstract canvases before learning purpose, license, or maturity | High for narrative summary, weak for structural scale and coupling | **High:** executive masthead, blueprint, and maturity board sit above the fold |
| **Factual verifiability and hallucination risk** | High factual grounding, but distorted by mixed doc/code SCCs and dark matter | Low: prose drifts rapidly and LLMs fabricate maturity or omit unseen files | **High:** Tiers 1 and 2 are 100% deterministic; Tier 3 is explicitly tagged and commit-stamped |
| **Essential vs. accidental complexity and boundary integrity (D11)** | Poor: large essential files and entangled god modules look identical; ceremony and private-helper piercings are invisible | Subjective and ungrounded: easily mislabels clean pragmatic piercings as flaws or misses zero-caller bloat | **High:** Tier 2 quantifies tangle index, ceremony ratio, private-helper imports, and zero-caller exports; Tier 3 records calibrated `essential` / `clean-piercing` / `accidental` / `transitional` verdicts |
| **Honest coverage of partial, unwired, and stale debt** | Poor: zero-caller exports, doc drift, and verification gaps are invisible | Moderate if hand-audited; decays immediately after subsequent PRs | **High:** automated Tier 2 audits detect unwired exports, monoliths, harness bloat, and doc drift on every run |
| **Zoomability to exact functions and source lines** | Strong (`VizDoc` `L0`–`L4` already integrated) | Poor: static links break offline and offer no spatial context or multi-scale preview | **Strong:** every KPI, treemap brick, dependency edge, debt row, and search hit zooms via `VizDoc` `L0`–`L4` |
| **Repo-agnostic generalization** | Weak today (hardcoded `fdu` copy, duplicate `fdu_crates`, synthetic `lean_full`) | High on prose, weak on polyglot build/packaging topology | **High:** driven by `fdu`, manifest parsers, `RepoProfile`, and optional overlay |
| **Zero-runtime-dep offline HTML and `metabrowser` plugin portability** | Native (`@vizz/web-kit`, 0 runtime deps) | Portable as plain text, not interactive | **Native:** reuses `@vizz/web-kit` and `serve.py`/`sidekick.py` with zero new runtime dependencies |
| **Ongoing maintenance burden** | Moderate: 13 bespoke plates in 4 monolithic view files | High: requires manual or LLM regeneration to stay current | **Low:** Tiers 1 and 2 regenerate deterministically in seconds; Tier 3 overlay is tiny and drift-checked |

## Options Considered

### Option A: Extend the Current 13-Plate Abstract Visualization Atlas

**Description:** Keep `build_atlas.py`’s 13-plate catalog as the primary entry point,
fixing the hardcoded `fdu` labels, removing synthetic `lean_full` on non-Lean repos, and
adding extra KPI cards or a 14th plate for debt.

**Pros:**

- Minimal structural change to `atlas_app.js` and `build_atlas.py`.
- Preserves all 13 experimental visual metaphors in one document.

**Cons:**

- Does not fix the fundamental narrative mismatch: 13 scientific-metaphor plates remain a
  visual research gallery rather than a structured first-contact orientation briefing.
- Keeps the 13,966-LOC unexported `atlas_views_{a..d}.js` monoliths coupled to the
  default user experience.
- Leaves maturity evidence, packaging contents, supply-chain posture, and doc staleness
  buried below dense canvases.

### Option B: Pure Prose or LLM-Generated Markdown Report (DeepWiki Style)

**Description:** Generate a static Markdown or HTML narrative report (manually or via an
LLM pass over the repository) summarizing architecture, modules, and caveats without
interactive Canvas2D visualizations or `VizDoc`.

**Pros:**

- Easy to read linearly, commit in Git, and diff in pull requests.
- Strong at capturing qualitative "why" context and design rationale.

**Cons:**

- Loses whole-repository visual proportion (size, role distortion, coupling heat,
  temporal evolution) and breaks continuous zoom down to syntax-highlighted lines.
- High staleness and hallucination risk: as `vizz`’s own `docs/architecture.md`
  demonstrates, even carefully authored Markdown drifts within hours of stacked PRs.
- Wastes `vizz`’s strongest differentiator (`VizDoc`, `CodeRiver`, `TooltipDock`, OKLCH
  file-type visual language).

### Option C: Hybrid Deterministic-Telemetry and Schema-Overlay One-Page Interactive Dossier

**Description:** Build a single-page, seven-band interactive dossier powered by Tier 1
deterministic extraction (`fdu`, Git, manifests, typed multi-layer edges), Tier 2
automated structural and debt audits, and an optional Tier 3 commit-stamped
`dossier.overlay.json`, rendered via `@vizz/web-kit` (`VizDoc`, `VizCanvas`,
`PlateRegistry`, `CodeRiver`, `TooltipDock`, `CanvasMotion`, `AtlasShell`).
Keep the 13-plate atlas available as a deep-exploration mode (`vizz atlas`) while making
the dossier the dedicated orientation view (`vizz dossier` / `vizz serve --mode dossier`).

**Pros:**

- Answers all 11 orientation dimensions (50 questions) on one scannable page while
  retaining full four-level zoom into exact symbols and source lines.
- Makes essential versus accidental complexity, overengineering, and boundary integrity
  explicit through paired Tier 2 structural heuristics and Tier 3 `essential` /
  `clean-piercing` / `accidental` / `transitional` verdicts.
- Works offline on any repository with zero LLM calls required; improves further when a
  small curated overlay is supplied.
- Turns `PlateRegistry` into a real production dependency and fixes every dogfood defect
  (code-only SCCs, multi-layer edges, role separation, dynamic dataset tabs).
- Ships identically as a zero-dependency offline HTML artifact, a `vizz serve` live
  route, and a `metabrowser` repository view tab.

**Cons:**

- Requires designing and testing a new Python extraction module (manifests, multi-layer
  edge detectors, Tier 2 complexity and debt audits) and a clean seven-band browser
  shell.
- Heuristic complexity and debt detectors (such as cross-boundary piercings, ceremony
  ratios, and zero-consumer exports) require transparent rule explanations and explicit
  `clean-piercing` overrides so intentional pragmatic solutions never read as false
  accusations.

### Eliminated Options

- **External SPA bundler stack (React, D3, Vite, Tailwind):** Eliminated because it
  violates `vizz`’s zero-runtime-dependency contract (`typescript/package.json`), bloats
  the supply-chain surface under the 14-day cool-off policy, breaks direct single-file
  HTML inlining in `build_atlas.py`, and conflicts with `metabrowser`’s flat
  `extra_scripts` operator-plugin loading model.
- **Static-import-only graph analysis without multi-layer seams:** Eliminated because
  dogfooding proved it hides 52% of `vizz`’s LOC as false zero-edge satellites and
  fabricates a 4-Markdown-file cyclic nucleus on a cycle-free codebase.
- **Unverified LLM-only maturity grading without provenance tags:** Eliminated because
  blurring measured facts (`196` pytest tests, `0` live `PlateRegistry` callers) with
  ungrounded prose destroys reader trust during code review and adoption evaluation.

## Recommendations

1. **Adopt Option C (Three-Tier Signal Model plus Seven-Band One-Page Dossier)** as the
   target architecture for `vizz`’s repository orientation experience, keeping the
   13-plate atlas (`vizz atlas`) as an opt-in visual deep dive rather than forcing
   first-time readers through 13 abstract paradigms.
2. **Fix the four foundational extraction defects inside `python/src/vizz/` first**, so
   both the dossier and existing atlases benefit immediately:
   - Separate edge layers (`static-import`, `cjs-facade`, `browser-global`,
     `build-seam`, `doc-link`) and restrict Tarjan SCC, bowtie, and watershed metrics to
     code layers.
   - Add deterministic file-role classification (`source`, `test`, `fixture`, `doc`,
     `config_ci`, `harness`) so dot-directory harnesses and fixtures never distort
     authored language shares or subsystem counts.
   - Remove hardcoded `"fdu"` hero copy, omit duplicate `fdu_crates` tabs when no
     distinct core slice exists, and only include Lean 4 views when `.lean` files or a
     `lakefile` are present.
   - Consolidate callers off `extract_fdu_graph.py`’s legacy regex spikes toward
     `fdu_graph.py` plus modular manifest and seam extractors.
3. **Make essential-versus-accidental complexity and boundary integrity a first-class
   dossier pillar** by implementing all six Tier 2 complexity heuristics (zero-consumer
   exports, ceremony-to-logic ratio, private cross-boundary imports, code-only `fi × fo`
   tangle index, parallel duplicate capability detection, and mock-to-live verification
   ratio) paired with Tier 3 `complexityAssessments` verdicts (`essential`,
   `clean-piercing`, `accidental`, `transitional`) in Band 3.
4. **Address `vizz`’s own highest-signal accidental complexity during graduation** so
   the repository practices what the dossier preaches:
   - Wire `PlateRegistry` into the dossier’s interactive Canvas2D bands (Architecture
     Blueprint, Treemap, and Multi-Layer Dependency Explorer) so its 2,670-LOC investment
     earns real production use.
   - Extract the five private `serve._*` file-access helpers used by `sidekick.py` into a
     small public `vizz.safe_fs` seam, while preserving `hatch_build.py`’s clean
     cross-directory asset piercing.
   - Split the 996-LOC synthetic Lean 4 fixture generator out of `atlas_data.py` into a
     dedicated optional fixture module, and separate unexported browser-global app
     scripts (`atlas_*`, `mathlib4_*`) from `@vizz/web-kit`’s exported library root.
   - Evaluate retiring or isolating `extract_fdu_graph.py`’s legacy `--no-fdu` regex
     spikes and generating the 24 `.mjs`/`.d.mts` quad wrappers mechanically in dev
     tooling rather than hand-editing four files per module.
5. **Ship provenance badges (`measured`, `heuristic`, `curated`) from day one** and
   validate optional `dossier.overlay.json` files against a strict schema that records
   the reviewed commit SHA and warns automatically on commit drift.
6. **Prove the design inside `explorations/repo-dossier/` before graduating** to
   `python/src/vizz/` and `typescript/src/`, dogfooding it against at least three
   structurally distinct real repositories (`jlevy/vizz`, `jlevy/fdu`, and
   `jlevy/metabrowser`) to ensure zero repository-specific assumptions leak into the
   engine.

## Next Steps

- [ ] **Phase 1 (Exploration Proof of Concept in `explorations/repo-dossier/`):** Build
  a self-contained Python extractor (Tier 1 manifests, multi-layer edges, code-only SCC,
  role classification, Tier 2 complexity and debt heuristics including tangle index,
  ceremony ratio, and private cross-boundary imports, plus optional
  `dossier.overlay.json` with `complexityAssessments`) and a seven-band single-file HTML
  prototype reusing `@vizz/web-kit` (`VizDoc`, `VizCanvas`, `PlateRegistry`, `CodeRiver`,
  `TooltipDock`, `CanvasMotion`, `AtlasShell`).
- [ ] **Phase 2 (Cross-Repo Dogfood Validation):** Run the prototype on `jlevy/vizz`,
  `jlevy/fdu` (Rust workspace with Python bindings), and `jlevy/metabrowser` (Python/JS
  app with plugins), verifying visual clarity in Chromium and macOS WebKit against all
  seven invariants in [docs/design-principles.md](../design-principles.md).
- [ ] **Phase 3 (Core Graduation into `python/` and `typescript/`):** Promote the
  multi-layer edge extractor, role classifier, manifest parsers, and Tier 2 debt auditor
  into strictly typed `python/src/vizz/` modules with pytest suites, and promote the
  dossier band renderers into `@vizz/web-kit` with browserless `node --test` contract
  suites and strict `tsc --noEmit` declarations.
- [ ] **Phase 4 (First-Class CLI and Local Server Surface):** Add `vizz dossier <path>`
  (offline single-file HTML with optional `--overlay` and `--with-remote`) and
  `vizz serve --mode dossier <path>` (on-demand `/api/file` `VizDoc` loading), and
  update `README.md`, `AGENTS.md`, `docs/architecture.md`, and `python/README.md` to
  eliminate current documentation drift.
- [ ] **Phase 5 (`metabrowser` Host View Graduation):** Expose the seven-band dossier as
  the default orientation tab inside `plugins/metabrowser-atlas/` alongside the existing
  deep-exploration views, and add a live-host integration verification pass against
  `metabrowser`.

## Methodology

All empirical measurements were collected read-only against `jlevy/vizz` at commit
`ee14756` on 2026-12-25 using the repository’s locked environment (`fdu 0.8.0`,
Python `3.14` via `uv --project python --no-sync`, `pytest 9.1.1`, and Node.js `24`):

- **Graph and metrics extraction:** Executed `extract_fdu_graph.extract_all()` and
  `atlas_data.build_all()` into an ephemeral temporary directory, inspecting
  `fdu-repo.graph.json`, `fdu-crates.graph.json`, and `built["fdu_full"]`,
  `built["fdu_crates"]`, and `built["lean_full"]`.
- **Code-only SCC verification:** Partitioned the 120 resolved `fdu_full` edges into
  `code -> code` (91), `doc -> doc` (23), and mixed `doc -> code/config` (6), then ran
  Tarjan’s SCC algorithm independently over the 91 code edges.
- **Dark-matter and debt audits:** Cross-checked zero-edge files against `createRequire`
  patterns in `typescript/src/*.mjs`, `global.*`/`window.*` bindings across
  `atlas_*.js`/`mathlib4_*.js` and `plugins/*/index.js`, asset lists in `build_*.py`,
  `serve.py`, `hatch_build.py`, and `plugin.toml`, grep call-site counts for
  `PlateRegistry`, and staleness string checks across all 15 human-authored Markdown
  files.
- **Complexity, ceremony, and boundary audits:** Parsed `plugins/metabrowser-atlas/sidekick.py`
  with Python’s `ast` module and regex checks to verify private cross-package imports
  (`vizz._assets.web_dir` and five `serve._*` internals); measured exact physical LOC
  for the `PlateRegistry` stack (`2,670` LOC), the 32-file TypeScript quad (`24` wrapper
  and declaration files totaling `1,973` LOC around `8,942` LOC of `.js`),
  `extract_fdu_graph.py` spike scanner spans (`L105–L707`, `603` LOC) and dual-path
  branches, `atlas_data.py` synthetic Lean generation (`L426–L544` and `L1103–L1979`,
  `996` LOC), and `plugins/metabrowser-atlas/` code (`4,050` LOC) versus synthetic mock
  tests (`2,388` LOC); and computed code-only fan-in by fan-out tangle indices
  (`fi × fo`) across all non-test modules.
- **Test and provenance verification:** Ran `pytest python/tests --collect-only -q`
  (196 tests), executed all 9 `typescript/tests/test_*.mjs` suites directly via
  `node --test` (137 executed tests, 0 failures), inspected `git log` / `git shortlog` /
  `git tag`, and ran read-only `gh repo view` and `gh pr list` queries against
  `jlevy/vizz`.
- **Cross-repository grounding:** Checked read-only checkouts of sibling repositories
  `jlevy/fdu` (at `bd7de58de`) and `jlevy/metabrowser` (at `9be96cd39`) to confirm
  dependency and host-plugin boundaries.
- **Uncertainties and non-verified items:** Windows execution paths, headless-browser
  visual pixel diffs across all 19 plates, and booting `plugins/metabrowser-{vizdoc,atlas}`
  inside a live `metabrowser` server were not exercised and are recorded explicitly as
  open verification gaps.

## References

- [Visual Design Principles](../design-principles.md) (internal specification)
- [Repository Architecture](../architecture.md) (internal specification)
- [VizDoc Multi-Scale Retina Document Rendering](../architecture/vizdoc-architecture.md)
  (internal architecture specification)
- [VizDoc Delivery Plan](../specs/plan-2026-12-23-vizdoc-multiscale-document-rendering.md)
  (internal plan spec)
- [vizz README](../../README.md) and [Supply-Chain Security](../../SUPPLY-CHAIN-SECURITY.md)
  (internal repository docs)
- [TypeScript Web-Kit README](../../typescript/README.md) and
  [Metabrowser Atlas Plugin README](../../plugins/metabrowser-atlas/README.md) (internal
  package and plugin docs)
- [`jlevy/fdu`](https://github.com/jlevy/fdu) (first-party Rust/Python filesystem and
  code-structure engine)
- [`jlevy/metabrowser`](https://github.com/jlevy/metabrowser) (host file browser and
  Plugin SDK target)
- [Practical Prose Common Documentation Guidelines](https://github.com/jlevy/practical-prose)
  (documentation standard)

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
