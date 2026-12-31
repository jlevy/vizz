# Plan: MetaBrowser Fontsets, Public Default, and Offline Local Font Cache

**Date:** 2026-12-30

**Author:** vizz project

**Status:** Draft

**Tracking:** Epic `vz-9dkz` (Spec `vz-m2om`; Phases 1–4: `vz-b1ib`, `vz-mqb5`, `vz-h3ij`, `vz-9cnt`)

**Baseline:** Stack #19 Layer 6 (`feat/vz-u0d5-reader-infinite-scroll`) in `jlevy/vizz`,
aligned with `jlevy/metabrowser` (`metabrowser.fonts:Fontset/v1`,
`DEFAULT_FONTSET_ID = "public"`)

## Overview

`vizz` borrows its visual design system from sibling repository `jlevy/metabrowser`, yet
its typography stack lags behind in two visible ways: normal-weight text renders too
light, and fonts remain hardcoded to six `kpress` WOFF2 filenames (`Source Sans 3
Variable`, `PT Serif`, and `KPress Quotes`) read from an external `--fonts-dir` path.
Meanwhile, MetaBrowser has moved to a declarative, optically calibrated **Fontset**
architecture (`metabrowser.fonts:Fontset/v1`) backed by a content-addressed local cache
and has switched its default interface fontset from `KPress` to **`Public`** (`Public
Sans` with an `Arimo` `U+0030-0039` tabular numeral override, `Gelasio` serif, and
`Google Sans Code` monospace).

This specification defines how to adopt MetaBrowser’s design-system typography and
pluggable fontset model across every `vizz` surface—standalone HTML atlases, the God-View
orientation dossier, `vizz serve`, Canvas2D plates, `VizDoc` thumbnails, and MetaBrowser
plugins—while keeping `vizz`’s Python runtime dependency footprint minimal
(`fdu >= 0.8.0` only), supporting offline font selection via a local-cache downloader
script and CLI, and specifying concrete upstream changes in `jlevy/metabrowser` so both
repositories stay in sync without duplicating font plumbing.

## Goals

- **Fix overly light text rendering across DOM and Canvas2D:** Remove the uncalibrated
  `-webkit-font-smoothing: antialiased` override, adopt MetaBrowser’s calibrated
  nine-rung weight vocabulary (`--weight-normal`, `--weight-medium`, `--weight-bold`,
  and role-specific prose and monospace weights), and collapse `vizz`’s scattered numeric
  font weights into MetaBrowser’s sparse three-weight UI tier system.
- **Make MetaBrowser’s `Public` fontset the default across all `vizz` visuals:** Ship
  full parity with MetaBrowser’s seven curated fontsets (`public` as default, `kpress`,
  `hanken`, `hyperlegible`, `noto`, `plex`, and `system`), including per-role
  `size-adjust`, OpenType `font-feature-settings`, `font-stretch`, optical monospace
  scaling (`font-size-adjust`), and prepended `unicode-range` glyph overrides (`Arimo`
  numerals for `Public`, `Radio Canada` numerals for `Hyperlegible`).
- **Keep font selection offline and reusable without overengineering:** Add a
  stdlib-only downloader (`vizz fonts pull` and `devtools/fetch_fonts.py`) that populates
  a content-addressed local cache (`blobs/<sha256>.woff2` and `manifests/<id>.json`),
  reuses MetaBrowser’s local cache read-only when already populated, embeds selected
  faces cleanly into standalone HTML files, and never issues surprise network requests at
  build or serve time.
- **Achieve full Canvas2D, `VizDoc`, and MetaBrowser plugin parity:** Read live CSS font
  stacks, numeric weights, and optical metrics inside `AtlasShell`, repaint plates and
  invalidate `VizDoc` width caches on `document.fonts.ready` and fontset switches, and
  ensure MetaBrowser plugins inherit the host’s active sans, serif, and monospace faces.
- **Define clean upstream improvements to MetaBrowser:** Specify the minimal,
  non-breaking refactors in `jlevy/metabrowser` needed to turn `metabrowser.fonts` into a
  reusable shared contract (emitting `--font-serif`, splitting core CSS compilation from
  MetaBrowser shell selectors, supporting inline data-URI compilation, decoupling cache
  I/O from `metabrowser.home`, and exporting a machine-readable JSON catalog).

## Non-Goals

- Committing third-party `.woff2` font binaries to Git or shipping them inside PyPI
  wheels or source distributions.
- Adding `pydantic`, `pyyaml`, `softschema`, or `starlette` to `vizz`’s required runtime
  dependencies (`python/pyproject.toml` remains `fdu >= 0.8.0` only).
- Hotlinking `fonts.googleapis.com` or `cdn.jsdelivr.net` from generated standalone HTML
  files or `vizz serve` pages.
- Implementing KaTeX math-text composite fonts (`MB Math Text - <id>`) in `vizz` (those
  belong to KPress document math rendering in MetaBrowser).
- Building full color-scheme or layout theme files (`*.theme.yml`) now; preserving
  MetaBrowser’s `FontsetSpec` boundary keeps future theme composition open without
  migrations.

## Background

### Root Cause of Overly Light Text and Typography Drift

Auditing `jlevy/vizz` against `jlevy/metabrowser` reveals five concrete causes behind
the thin, washed-out regular weight and fontset incompatibility:

1. **Forced `-webkit-font-smoothing: antialiased` on `html, body`:**
   `typescript/src/styles/layout.css` (line 15) and `typescript/src/atlas.css` (line 203)
   declare `-webkit-font-smoothing: antialiased`. MetaBrowser never sets this property in
   `src/metabrowser/static/styles.css`. On macOS Chromium and WebKit, `antialiased`
   disables CoreText stem dilation and subpixel weight compensation, thinning regular
   `400` strokes by roughly 15–20 percent—especially on light backgrounds and narrow-stem
   variable faces.
2. **`Source Sans 3 Variable` at raw `400` instead of MetaBrowser’s calibrated `Public`
   default:** `Source Sans 3` has a short x-height (`0.486 em`) and slender stems at
   weight `400`. KPress itself compensates in `style-tokens.css` with
   `--kpress-font-weight-sans-regular: 410` (and `kpress.fontset.yml` carries
   `sans_light: 410`), whereas `vizz` renders `Source Sans 3 Variable` at raw `400` on
   top of `-webkit-font-smoothing: antialiased` and muted ink (`--text-muted`,
   `--text-sec`). MetaBrowser now defaults to **`Public`** (`public.fontset.yml`), which
   pairs sturdier `Public Sans` (`0.517 em` x-height, calibrated weights `350 / 400 /
   550 / 700`) with `Arimo` `0–9` numerals (`size-adjust: 105.1%`), `Gelasio` serif
   (`size-adjust: 103.4%`, `400 / 610`), and `Google Sans Code` monospace
   (`size-adjust: 98.8%`, `400 / 580`, native two-story `g`).
3. **No semantic weight, type-scale, or monospace-optical tokens:**
   `typescript/src/styles/tokens.css` defines only `--font-serif`, `--font-sans`, and
   `--font-mono`. Across `layout.css`, `components.css`, and
   `explorations/repo-dossier/dossier.css`, `vizz` scatters 217 hardcoded numeric
   `font-weight` declarations (`119` at `700`, `66` at `600`, `24` at `500`, `8` at `400`)
   and zero `var(--weight-*)` references, and Canvas2D plates hardcode `400`, `500`,
   `600`, `700`, and `800` inside `ctx.font` template strings. Without semantic tokens,
   switching to a fontset whose optical weights differ (such as `Public`’s
   `sans_medium: 550`, `prose_bold: 610`, `mono_bold: 580`, or `Plex`’s `sans_medium: 470`
   and `sans_bold: 600`) leaves stroke calibration broken.
4. **Hardcoded six-file KPress loader in `python/src/vizz/build_atlas.py`:**
   `discover_fonts_dir()` and `build_embedded_font_css()` look only for six fixed
   KPress filenames (`kpress-quotes.woff2`, `source-sans-3-latin-wght-*.woff2`,
   `pt-serif-latin-*.woff2`), emit legacy `format("woff2-variations")` instead of
   `format("woff2")`, cannot read `.fontset.yml` or `.fontset.json` definitions or
   MetaBrowser’s content-addressed blob cache, and embed no monospace webfont.
   All four Python entry points (`build_atlas.py`, `build_mathlib4_atlas.py`,
   `serve.py`, and `explorations/repo-dossier/build_dossier.py`) inherit this limitation.
5. **Missing Canvas2D font-load invalidation and MetaBrowser plugin serif gap:**
   `explorations/repo-dossier/dossier_app.js` has no `document.fonts.ready` listener, so
   its 17 Canvas2D plates paint before webfonts finish decoding and never invalidate
   `VizDoc` glyph-width caches on font changes. Furthermore, MetaBrowser’s
   `compile_fontset_css()` emits `--kpress-host-font-serif` but does not define
   `--font-serif`, causing `plugins/metabrowser-atlas/` and `plugins/metabrowser-vizdoc/`
   (which read `var(--font-serif)`) to fall back to `PT Serif` even when MetaBrowser runs
   `Public` (`Gelasio`).

### Why MetaBrowser’s Fontset Design Fits `vizz`

MetaBrowser’s `metabrowser.fonts:Fontset/v1` architecture (schema digest
`983781dc155deebe123b1af49251ed5aa9c7af812eac771e00a41ae31599c5e1`) already solves the
hard optical and operational problems:

- **One schema for all fontsets:** Every curated fontset (`kpress`, `public`, `hanken`,
  `hyperlegible`, `noto`, `plex`, `system`) and any custom user file declares the same
  structured fields: `delivery` (`cached` or `system`), `roles` (`sans`, `serif`, `mono`,
  each with `family`, `fallback`, `variable_weight`, optional `size_adjust`, `stretch`,
  `feature_settings`, `google_css` or `faces[]`, and `overrides[]`), `metrics`
  (`sans_ex_height`, `sans_char_advance`, `serif_char_advance`), `sizes`, nine-rung
  `weights`, `headings`, and `features`.
- **Zero manual hash ceremony, automatic content-addressed storage:** Fontset files list
  only HTTPS URLs and typography tokens. Pulling downloads each `.woff2` once, verifies
  its `wOF2` magic header and byte cap, hashes it to `blobs/<sha256>.woff2`, and writes
  a manifest with `sources_digest` for automatic staleness detection.
- **Compact standalone footprint:** All eight variable `.woff2` faces of the `Public`
  fontset (`Public Sans` normal and italic, `Arimo` `0–9` normal and italic, `Gelasio`
  normal and italic, `Google Sans Code` normal and italic) total **240.3 KiB raw**
  (roughly **320.4 KiB base64** when inlined into a standalone HTML dossier or atlas),
  which is comparable to embedding KPress’s `Source Sans 3` and `PT Serif` while adding
  a calibrated variable monospace face and crisp tabular numerals. All six curated
  webfont sets combined occupy **1.1 MiB** on disk in MetaBrowser’s shared blob store.

## Design

### Approach: Shared Contract, Zero Extra Runtime Dependencies, Offline by Default

Rather than re-inventing a competing font format or pulling MetaBrowser’s full
`pydantic`, `softschema`, `pyyaml`, and `starlette` stack into `vizz`, `vizz` adopts
MetaBrowser’s exact `metabrowser.fonts:Fontset/v1` data contract and content-addressed
cache layout using pure Python standard-library code:

1. **JSON-first built-in catalog (`metabrowser.fonts:Fontset/v1`):**
   MetaBrowser’s contract treats `.fontset.json` and `.fontset.yml` as interchangeable
   (JSON is a strict subset of YAML 1.2). `vizz` packages the seven curated fontset
   definitions as JSON files under `python/src/vizz/data/fontsets/<id>.fontset.json`
   (included automatically in wheels and sdists via `packages = ["src/vizz"]` in
   `python/pyproject.toml`, with zero `.woff2` binaries committed).
   A small developer script (`devtools/sync_fontsets_from_metabrowser.py`) converts
   MetaBrowser’s `builtin/*.fontset.yml` into `python/src/vizz/data/fontsets/*.fontset.json`
   and checks drift against the pinned upstream `schema_sha256` and per-file SHA-256
   digests.
   Custom user `.fontset.json` files work everywhere with zero third-party packages;
   custom `.fontset.yml` files are parsed automatically when `PyYAML` is installed in the
   environment (or via a strict stdlib reader for MetaBrowser’s flat manifest format).
2. **Offline cache lookup with zero-duplication MetaBrowser reuse:**
   During HTML generation (`vizz atlas`, `vizz mathlib`, `build_dossier.py`) and local
   serving (`vizz serve`), font resolution is **strictly read-only and offline**. It
   checks caches in deterministic order:
   1. Explicit `--font-cache <dir>` flag or `VIZZ_FONT_CACHE` environment variable.
   2. `vizz`’s user cache: `${XDG_CACHE_HOME:-~/.cache}/vizz/fonts`.
   3. MetaBrowser’s user cache (read-only reuse):
      `${METABROWSER_CACHE_DIR:-${XDG_CACHE_HOME:-~/.cache}/metabrowser}/fonts`.
      If a user has already run `metab font pull --all`, `vizz` resolves `public` and
      every other curated fontset straight from MetaBrowser’s `blobs/<sha256>.woff2` and
      `manifests/<id>.yml` with zero extra downloads.
   4. Legacy `--fonts-dir` / `ATLAS_FONTS_DIR` / installed `kpress` package (retained
      only as a deprecated fallback when `--fontset kpress` is requested or explicitly
      passed, preserving backward compatibility with existing scripts).
   5. Clean zero-network `system` optical fallback when the requested fontset is not
      cached locally, emitting one actionable stderr hint (`vizz fonts pull public` or
      `python devtools/fetch_fonts.py public`).
3. **Explicit offline download via CLI and standalone script:**
   Users and CI/dev setups populate the local cache explicitly via `vizz fonts pull` or
   `python devtools/fetch_fonts.py` (exposed as `make fonts-pull`). No build or serve
   command ever contacts Google Fonts or a CDN implicitly.

### Local Font Cache Layout and Manifest Interoperability

`vizz` uses the same directory layout as MetaBrowser under `<cache_root>/fonts/`:

```text
<cache_root>/fonts/
  blobs/
    <64-hex-sha256>.woff2         # immutable, content-addressed, deduplicated
  installed/
    <id>.fontset.json             # materialized custom or overridden definition (or .yml)
  manifests/
    <id>.json                     # resolved faces (role, override_index, weight, style,
                                  # unicode_range, stretch, sha256, size_bytes, source_url)
                                  # and sources_digest
```

Interoperability rules keep both caches compatible without fragile hacks:

- **Writing (`vizz fonts pull`):** Writes strictly into `vizz`’s own cache root
  (`${XDG_CACHE_HOME:-~/.cache}/vizz/fonts`, or `--font-cache <dir>`), never mutating
  MetaBrowser’s `~/.cache/metabrowser/fonts/` directory. Writes `manifests/<id>.json`
  and `blobs/<sha256>.woff2` atomically via `vizz.atomic_write` (adding a sibling
  `write_bytes_atomic` helper with owner-only `0o600` file permissions and `0o700`
  directories on POSIX).
- **Reading MetaBrowser’s cache:** `vizz.fonts.cache` reads `manifests/<id>.json` first,
  and when inspecting MetaBrowser’s read-only cache falls back to parsing
  `manifests/<id>.yml` using a strict, bounded stdlib reader tailored to MetaBrowser’s
  fixed `FontsetManifest` schema (`schema_version`, `fontset_id`, `sources_digest`,
  `packaged_sha256`, `pulled_at`, and the flat list of `faces[]` dictionaries—verified
  directly against real MetaBrowser manifests in unit tests).
- **Staleness and integrity:** Every lookup recomputes `sources_digest` (identical
  canonical JSON SHA-256 algorithm to `metabrowser.fonts.schema.FontsetSpec.sources_digest`)
  and verifies that every referenced `blobs/<sha256>.woff2` exists as a regular non-symlink
  file before compiling CSS.

### Offline Downloader Security and Supply-Chain Invariants

`python/src/vizz/fonts/downloader.py` mirrors MetaBrowser’s security boundary using
stdlib `urllib.request`:

- **Allowlisted HTTPS hosts only:** `fonts.googleapis.com` for `google_css`;
  `fonts.googleapis.com`, `fonts.gstatic.com`, and `cdn.jsdelivr.net` for `.woff2`
  binaries (loopback allowed only in unit tests via explicit flag).
- **Redirect guard:** Custom `HTTPRedirectHandler` rejects any redirect that leaves the
  host allowlist, downgrades off HTTPS, or embeds userinfo.
- **Variable `.woff2` negotiation and subset filtering:** Sends a modern Chromium
  `User-Agent` to Google Fonts CSS2 so variable `.woff2` files are returned, parses
  subset comments (`/* latin */`), validates `font-weight`, `unicode-range`, and
  `font-stretch` descriptors against strict regexes, and caps stylesheets at `256 KiB`
  and `.woff2` binaries at `5 MiB`.
- **Binary verification:** Checks the 4-byte `wOF2` magic header before hashing and
  atomically committing to `blobs/<sha256>.woff2`.
- **Orphan sweep:** `vizz fonts remove <id>` deletes the manifest (and custom installed
  file) and sweeps any `.woff2` blob no longer referenced by remaining manifests.

### Curated Fontsets and `Public` Default Specification

`vizz` adopts MetaBrowser’s exact menu order and default (`DEFAULT_FONTSET_ID = "public"`):

| ID | Label | Default | Delivery | Roles and Optical Calibration |
| --- | --- | --- | --- | --- |
| `public` | `Public` | **Yes** | `cached` | `Public Sans` (VF, `Arimo` `0–9` override at `105.1%`), `Gelasio` (VF, `103.4%`), `Google Sans Code` (VF, `98.8%`, native two-story `g`); weights `350 / 400 / 550 / 700`, prose `400 / 400 / 610`, mono `400 / 580`; `sans_ex_height: 0.517`, `label_caps_scale: 0.91`. |
| `kpress` | `KPress` | Menu option | `cached` | `Source Sans 3` (VF), `PT Serif`, platform mono; weights `410 / 400 / 500 / 700`, prose `400 / 400 / 650`, mono `400 / 600`; `sans_ex_height: 0.486`, `label_caps_scale: 1.0`. |
| `hanken` | `Hanken` | Menu option | `cached` | `Hanken Grotesk` (VF), `Charis SIL` (`101%`), `Google Sans Code` (VF, `94.4%`, two-story `g`); weights `360 / 400 / 540 / 770`, prose `400 / 400 / 700`, mono `380 / 600`; `sans_ex_height: 0.493`, `label_caps_scale: 0.95`. |
| `hyperlegible` | `Hyperlegible` | Menu option | `cached` | `Atkinson Hyperlegible Next` (VF, `Radio Canada` `0–9` override at `96.8%`), `Gelasio` (VF, `97.6%`), `Google Sans Code` (VF, `93.3%`, `ss01` single-story `g`); weights `360 / 400 / 500 / 700`, prose `400 / 400 / 630`, mono `390 / 580`. |
| `noto` | `Noto` | Menu option | `cached` | `Noto Sans` (VF), `Noto Serif` (VF), `Google Sans Code` (VF, `ss01` single-story `g`); weights `370 / 400 / 500 / 650`, prose `380 / 380 / 630`, mono `400 / 580`. |
| `plex` | `Plex` | Menu option | `cached` | `IBM Plex Sans` (VF), `IBM Plex Serif` (`400–700`), `IBM Plex Mono` (`400–700`); weights `370 / 400 / 470 / 600`, prose `400 / 400 / 600`, mono `400 / 600`. |
| `system` | `System` | Fallback | `system` | Platform `system-ui`, `ui-serif`, `ui-monospace` (zero network); weights `400 / 400 / 500 / 700`, prose `400 / 400 / 650`, mono `400 / 600`; `sans_ex_height: 0.526`. |

### Deterministic CSS Compilation (`python/src/vizz/fonts/css.py`)

One compiler emits CSS for both delivery modes via an injectable `face_src_fn` callback:

- **Standalone HTML mode (`embed_data_uris=True`):**
  Reads each manifest blob from disk and emits
  `src: url("data:font/woff2;base64,<b64>") format("woff2");` with `font-display: block`
  and provenance-tagged family names (`"Public Sans (vizz embedded)"`,
  `"Arimo (vizz embedded, sans override)"`, `"Gelasio (vizz embedded)"`,
  `"Google Sans Code (vizz embedded)"`). Using scoped names prevents local Font Book
  installations from shadowing optically calibrated `size-adjust` or `unicode-range`
  declarations.
- **Live server mode (`vizz serve`, `base_url=""`):**
  Emits `src: url("/api/fonts/blobs/<sha256>.woff2") format("woff2");` with
  `font-display: swap` and provenance-tagged family names (`"<Family> (vizz cache)"`).
- **Emitted CSS custom properties on `:root` (standalone) or `html[data-app-font="<id>"]`
  (`vizz serve`):**
  - Stacks: `--font-sans`, `--font-serif`, `--font-mono`, plus `--kpress-host-font-sans`,
    `--kpress-host-font-serif`, `--kpress-host-font-prose`, and `--kpress-host-font-mono`
    so embedded KPress HTML (Band 7 README) inherits the active fontset automatically.
  - Metrics and features: `--font-sans-ex-height`, `--sans-char-advance`,
    `--doc-char-advance`, `--tabular-numerals`, `--font-mono-stretch`,
    `--font-mono-features`.
  - Nine-rung weights: `--weight-normal`, `--weight-medium`, `--weight-bold`,
    `--mb-sans-light-weight`, `--mb-prose-body-weight`, `--mb-prose-heading-weight`,
    `--mb-prose-bold-weight`, `--mb-mono-body-weight`, and `--mb-mono-bold-weight`.
  - Type scale and monospace optical normalization: `--body-font-size`,
    `--nav-font-size`, `--ui-small-font-size`, `--label-caps-scale`,
    `--label-font-size` (`calc(var(--ui-small-font-size) * var(--label-caps-scale))`),
    `--document-body-font-size`, `--prose-line-height`, `--mono-block-font-size`,
    `--mono-block-font-size-adjust`
    (`calc(var(--font-sans-ex-height) * 0.92 * (14 / 12))`), `--inline-code-scale`,
    `--code-block-scale`.
  - Monospace rules: binds `code`, `pre`, `.src-code`, `.code-line`, and inline code
    elements to `font-weight: var(--mb-mono-body-weight)`, `font-stretch`,
    `font-variant-ligatures`, `font-feature-settings: var(--font-mono-features)`, and
    `font-size-adjust` normalization, with bold syntax tokens (`.tok-keyword`,
    `.tok-title`, `.tok-key`) using `var(--mb-mono-bold-weight)`.

### Design-System Typography Alignment and Light-Weight Fix Across CSS

To eliminate wispy regular text and align `vizz` with MetaBrowser’s Design System
(`docs/design-system.md` Principle 10 and Typography sections):

1. **Remove `-webkit-font-smoothing: antialiased`:** Delete it from
   `typescript/src/styles/layout.css` and `typescript/src/atlas.css` so browsers use
   native macOS/Windows font stem rendering, matching MetaBrowser identically.
2. **Adopt MetaBrowser’s three-weight UI system in `tokens.css`, `layout.css`,
   `components.css`, and `explorations/repo-dossier/dossier.css`:**
   - Replace hardcoded `font-weight: 400` with `var(--weight-normal)` on UI chrome,
     `var(--mb-prose-body-weight)` on `.md-reader` prose, and
     `var(--mb-mono-body-weight)` on code blocks.
   - Never drop body text, table cells, captions, or secondary metadata below
     `var(--weight-normal)` (`400`); secondary metadata recedes by ink (`--text-muted`),
     never by ultra-light weight or smaller step-down sizes.
   - Replace hardcoded `font-weight: 500` and UI-control `font-weight: 600` (tabs, pills,
     chips, active links, file names, interactive controls, legend labels) with
     `var(--weight-medium)` (`550` in `Public`, `500` in `KPress`, `470` in `Plex`).
   - Replace hardcoded `font-weight: 700` (titles, KPI values, uppercase labels, table
     headers, badges, counts) with `var(--weight-bold)` (`700` in `Public`, `600` in
     `Plex`).
   - Bind `.md-reader` document headings and strong text to
     `var(--mb-prose-heading-weight)` and `var(--mb-prose-bold-weight)` (`610` in
     `Public`), and syntax bold tokens to `var(--mb-mono-bold-weight)` (`580` in
     `Public`).
   - Bind all uppercase section/kicker/table-header labels (`.band-kicker`, `.plate-kicker`,
     `.telem-lbl`, `.loc-table th`, `.aside-kicker`) to `var(--label-font-size)` and
     `var(--label-font-weight)` so taller-cap faces like `Public Sans`
     (`label_caps_scale: 0.91`) hold the same visual cap height as `Source Sans 3`.
3. **Update `docs/design-principles.md`:** Revise Section 6 (“Typography and Architectural
   Geometry”) so it states the role-based fontset contract (with `Public` as the default
   fontset) rather than hardcoding `Source Sans 3 Variable` and `PT Serif`.

### Canvas2D, `VizDoc`, Live Server, and MetaBrowser Plugin Integration

- **`AtlasShell.createThemeController().readPalette()` (`typescript/src/atlas_shell.js`):**
  Extend the returned palette object with parsed live numeric weights and metrics from
  `getComputedStyle(document.documentElement)`:
  - `weightNormal` (`--weight-normal`, default `400`)
  - `weightMedium` (`--weight-medium`, default `550`)
  - `weightBold` (`--weight-bold`, default `700`)
  - `weightProseNormal` (`--mb-prose-body-weight`, default `400`)
  - `weightProseBold` (`--mb-prose-bold-weight`, default `610`)
  - `weightMonoNormal` (`--mb-mono-body-weight`, default `400`)
  - `weightMonoBold` (`--mb-mono-bold-weight`, default `580`)
  - `fontSansExHeight` (`--font-sans-ex-height`, default `0.517`)
  - `labelCapsScale` (`--label-caps-scale`, default `0.91`)
  - `fontEpoch` (incremented whenever `document.fonts` completes loading or a fontset
    changes, included in `VizDoc` cache keys so `DisplayList`, `CardAtlas`, `FitStrip`,
    and `TileCache` automatically re-measure glyphs with the new face).
- **Unified `document.fonts` readiness hook:** Add `theme.onFontsReady(callback)` inside
  `AtlasShell` wiring both `document.fonts.ready` and `loadingdone`, consumed by
  `atlas_app.js`, `mathlib4_app.js`, and `explorations/repo-dossier/dossier_app.js` so
  Canvas2D plates always paint with decoded webfonts (including `Arimo` numeral overrides
  via `unicode-range` inside `ctx.font`).
- **Live fontset switching in `vizz serve` (`python/src/vizz/serve.py`):**
  - Mount three read-only HTTP routes matching MetaBrowser’s exact path contract:
    - `GET /api/fonts/fontsets` — JSON inventory of curated and installed fontsets with
      status (`system`, `cached`, `stale`, `not_cached`), `cssUrl`, `etag`, and compact
      `roleSummary` (sans, serif, mono).
    - `GET /api/fonts/fontsets/<id>.css` — Compiled CSS with `ETag` and
      `X-Content-Type-Options: nosniff`.
    - `GET /api/fonts/blobs/<sha256>.woff2` — Content-addressed `.woff2` served only when
      `<sha256>` matches a valid manifest in the active font cache (`font/woff2`,
      `Cache-Control: public, max-age=31536000, immutable`, `X-Content-Type-Options:
      nosniff`, `O_NOFOLLOW` bounded read).
  - Add a compact Fontset `<select>` in the deck when `vizz serve` detects at least one
    cached fontset alongside `system`. Selecting a cached fontset swaps
    `<link id="vizz-fontset-css">`, updates `html[data-app-font]`, persists to
    `localStorage["vizz-fontset"]`, bumps `fontEpoch`, and repaints all canvases on
    `document.fonts.ready`. Uncached fontsets appear disabled with a tooltip naming
    `vizz fonts pull <id>`—preserving strict offline serving.
- **MetaBrowser plugins (`plugins/metabrowser-atlas/`, `plugins/metabrowser-vizdoc/`):**
  Read `var(--font-serif, var(--kpress-host-font-serif, "PT Serif", ui-serif, Georgia, serif))`
  so plugins immediately pick up MetaBrowser’s active `Public` (`Gelasio`) serif even
  before the upstream `--font-serif` change lands, replace hardcoded `600`/`700` CSS
  weights with `var(--weight-medium)` / `var(--weight-bold)`, and subscribe to
  `metabrowser:fontset-change` (plus a fallback `MutationObserver` on
  `html[data-app-font]`) to repaint embedded Canvas2D plates cleanly.

### Components

| Path | Responsibility |
| --- | --- |
| `python/src/vizz/data/fontsets/*.fontset.json` | Packaged JSON definitions for the seven curated MetaBrowser fontsets (`public`, `kpress`, `hanken`, `hyperlegible`, `noto`, `plex`, `system`) plus `catalog_meta.json` recording pinned upstream `schema_sha256` and per-file digests. |
| `python/src/vizz/fonts/__init__.py` | Public Python API (`DEFAULT_FONTSET_ID = "public"`, `load_fontset`, `resolve_fontset`, `pull_fontset`, `compile_fontset_css`). |
| `python/src/vizz/fonts/schema.py` | Zero-dependency stdlib dataclasses, strict validation matching `metabrowser.fonts:Fontset/v1`, `sources_digest()`, JSON/optional-YAML loader, and bounded MetaBrowser manifest reader. |
| `python/src/vizz/fonts/downloader.py` | Allowlisted HTTPS Google Fonts CSS2 and direct `.woff2` fetcher with redirect guard, Chromium UA, subset filter, `wOF2` magic verification, and byte caps. |
| `python/src/vizz/fonts/cache.py` | Content-addressed blob store (`blobs/<sha256>.woff2`, `manifests/<id>.json`), atomic writes, multi-root read-only discovery (including MetaBrowser’s cache), pull, and remove with orphan sweep. |
| `python/src/vizz/fonts/css.py` | Deterministic `@font-face` and design-system token CSS compiler supporting both inline base64 data URIs and same-origin `/api/fonts/blobs/*` URLs. |
| `python/src/vizz/cli.py` | Adds `vizz fonts {list,show,pull,remove}` and `--fontset` / `--font-cache` options on `atlas`, `mathlib`, and `serve` (retaining `--fonts-dir` as a deprecated fallback). |
| `devtools/fetch_fonts.py` | Thin standalone CLI script invoking `vizz.fonts` for offline cache provisioning (`make fonts-pull`). |
| `devtools/sync_fontsets_from_metabrowser.py` | Converts sibling `../metabrowser/src/metabrowser/data/fontsets/builtin/*.fontset.yml` into `python/src/vizz/data/fontsets/*.fontset.json` and verifies schema/digest parity with `--check`. |
| `typescript/src/styles/{tokens,layout,components}.css` and `explorations/repo-dossier/dossier.css` | Removes `-webkit-font-smoothing: antialiased`, defines the nine-rung weight and optical-scale tokens, and migrates all hardcoded `font-weight` literals to semantic tokens. |
| `typescript/src/{atlas_shell,vizdoc,code_river}.js` and `explorations/repo-dossier/dossier_*.js` | Exposes live font weights, optical metrics, `fontEpoch`, and `onFontsReady` repaint hooks to all Canvas2D plates and `VizDoc` caches. |

### API and CLI Changes

#### CLI Surface

```shell
# Inspect curated and cached fontsets (showing MetaBrowser cache reuse when present)
vizz fonts list [--json] [--font-cache DIR]
vizz fonts show <id> [--json] [--font-cache DIR]

# Offline local-cache download (explicit opt-in network call; never run during build/serve)
vizz fonts pull [id-or-path] [--all] [--force] [--font-cache DIR]
python devtools/fetch_fonts.py [id-or-path | --all] [--font-cache DIR]
make fonts-pull   # runs: vizz fonts pull public (or FONTSET=all)

# Reclaim cached blobs
vizz fonts remove <id> [--font-cache DIR]

# Select fontset offline during standalone builds or live serving (default: public)
vizz atlas <path> [--fontset public|kpress|hanken|hyperlegible|noto|plex|system|<file>] [--font-cache DIR]
vizz mathlib <repo> [--fontset ...] [--font-cache DIR]
vizz serve <path> [--fontset ...] [--font-cache DIR]
python explorations/repo-dossier/build_dossier.py <repo> [--fontset ...] [--font-cache DIR]
```

Environment variables:

- `VIZZ_FONTSET`: Overrides default fontset ID (`public`) when `--fontset` is omitted.
- `VIZZ_FONT_CACHE`: Overrides default cache root (`${XDG_CACHE_HOME:-~/.cache}/vizz/fonts`).
- `ATLAS_FONTS_DIR` / `--fonts-dir`: Deprecated KPress-only fallback preserved for
  backward compatibility (prints a one-line deprecation notice to stderr when used
  alongside `--fontset public`, and remains silent when `--fontset kpress` is selected).

#### HTTP Routes (`vizz serve`)

| Route | Method | Response |
| --- | --- | --- |
| `/api/fonts/fontsets` | `GET` | `{"default": "public", "active": "<id>", "fontsets": [...]}` (`Cache-Control: no-cache`) |
| `/api/fonts/fontsets/<id>.css` | `GET` | Compiled `text/css; charset=utf-8` with `ETag` and `X-Content-Type-Options: nosniff` |
| `/api/fonts/blobs/<sha256>.woff2` | `GET` | Verified `font/woff2` blob from manifest allowlist (`Cache-Control: public, max-age=31536000, immutable`) |

## Upstream Changes to MetaBrowser

Auditing `jlevy/metabrowser/src/metabrowser/fonts/` shows that MetaBrowser’s fontset
subsystem is already remarkably well factored: `schema.py`, `downloader.py`, and
`css.py` have **zero imports** from the rest of `metabrowser`. Only `cache.py` and
`registry.py` depend on seven private-storage helpers from `metabrowser.home`, and
`routes.py` belongs to MetaBrowser’s Starlette web layer.

Six small, non-breaking upstream changes in `jlevy/metabrowser` will make this font
system cleanly reusable across `metabrowser`, `vizz`, KPress hosts, and future tools
without overengineering or premature monorepo churn:

1. **Emit `--font-serif` alongside `--kpress-host-font-serif` (`src/metabrowser/fonts/css.py`
   and `src/metabrowser/static/styles.css`):**
   Add `--font-serif: {serif_stack};` in `compile_fontset_css()` and a matching `:root`
   fallback in `static/styles.css`. Today MetaBrowser emits `--font-sans` and
   `--font-mono` but omits `--font-serif`, forcing embedded plugins (`metabrowser-atlas`,
   `metabrowser-vizdoc`) to know internal KPress hook names or fall back to stale
   `PT Serif` when the user runs `Public` (`Gelasio`).
2. **Broadcast `metabrowser:fontset-change` after CSS reload
   (`src/metabrowser/static/fontset-switch.js`):**
   Dispatch `window.dispatchEvent(new CustomEvent("metabrowser:fontset-change", { detail: { id: font, epoch: host.__metabrowserFontEpoch } }))`
   once `cssReady` resolves in `applyInterfaceFont()` and `pullFontset()`. Canvas2D
   plugins can repaint at the exact frame the new fontset CSS finishes loading instead of
   watching DOM attributes or polling `__metabrowserFontEpoch`.
3. **Split `compile_fontset_css()` into host-neutral core and MetaBrowser shell layers
   (`src/metabrowser/fonts/css.py`):**
   Factor out:
   - `compile_fontset_base_css(fontset, manifest, *, face_src_fn, family_tag, root_selector, font_display)`
     emitting `@font-face` rules (supporting both HTTP `/api/fonts/blobs/<sha256>.woff2`
     and standalone inline `data:font/woff2;base64,...` via `face_src_fn`), `--font-sans`,
     `--font-serif`, `--font-mono`, metrics, nine-rung weights, type scale, and monospace
     optical rules.
   - `compile_fontset_css(...)` calling `compile_fontset_base_css(...)` and appending
     MetaBrowser’s `.tree-pane` sidebar aliases, `.kpress` heading/bridge selectors,
     KaTeX math composites, and plugin selectors.
   This lets any downstream app reuse MetaBrowser’s exact optical calibration and
   `unicode-range` override compilation for both live servers and single-file HTML
   exports.
4. **Add `metab font export --format json` and document the shared cache layout:**
   Expose a stable JSON export of curated built-ins and resolved manifests
   (`metab font export --format json`, including `schema_sha256` and per-fontset
   `sources_digest`) and document `<application_cache()>/fonts/{blobs,manifests,installed}`
   as a versioned read-only cross-tool cache contract. Lightweight Python, Node, or Rust
   consumers can then read MetaBrowser’s catalog and reuse its downloaded `.woff2` blobs
   without adding `pyyaml` or `pydantic`.
5. **Abstract `metabrowser.home` I/O behind a minimal `FontCacheStorage` protocol
   (`src/metabrowser/fonts/cache.py` and `registry.py`):**
   Replace the seven direct `metabrowser.home` imports (`ensure_private_directory`,
   `open_private_file`, `private_directory`, `read_private_file_bounded`,
   `write_private_file_atomic`, `application_cache`, `CACHEDIR_TAG_*`) with a tiny
   protocol object defaulting to MetaBrowser’s hardened `PrivateDirectory` backend inside
   MetaBrowser and a stdlib atomic-file backend for external callers.
6. **Optional future extraction (`metabrowser-fonts` PyPI package):**
   Once Steps 3–5 settle and at least two consumers (`metabrowser` and `vizz`, or a third
   project such as KPress) actively share the contract, move `schema.py`,
   `downloader.py`, `cache.py`, `registry.py`, `css.py` (core layer), and
   `data/fontsets/builtin/*.fontset.{yml,json}` into a small standalone package
   (`metabrowser-fonts`, or a workspace member in `jlevy/metabrowser`) with zero
   Starlette, Typer, or Pygments dependencies. Until that extraction is warranted,
   `devtools/sync_fontsets_from_metabrowser.py --check` keeps `vizz`’s packaged JSON
   definitions bit-for-bit aligned with MetaBrowser’s built-ins at minimal maintenance
   cost.

### Sync Strategy Between MetaBrowser and `vizz`

| Artifact | Source of Truth | Sync Mechanism |
| --- | --- | --- |
| `Fontset/v1` schema and built-in definitions (`public`, `kpress`, `hanken`, `hyperlegible`, `noto`, `plex`, `system`) | `jlevy/metabrowser` (`src/metabrowser/data/fontsets/`) | `devtools/sync_fontsets_from_metabrowser.py` regenerates `python/src/vizz/data/fontsets/*.fontset.json` and pins `schema_sha256` and per-file hashes in `catalog_meta.json`; `--check` flags any drift whenever `../metabrowser` updates a fontset. |
| Downloaded `.woff2` blobs | Local user cache (`~/.cache/metabrowser/fonts/blobs/` or `~/.cache/vizz/fonts/blobs/`) | Identical content-addressed SHA-256 filenames and `sources_digest` hashing; `vizz` reads MetaBrowser’s cache read-only first, falling back to its own cache populated via `vizz fonts pull`. |
| CSS design tokens (`--font-*`, `--weight-*`, `--mb-*-weight`, type scale, `--font-sans-ex-height`) | `jlevy/metabrowser` (`docs/design-system.md`, `fonts/css.py`, `static/styles.css`) | Token names and calibrated values match 1-to-1; contract tests assert that every token emitted by `vizz.fonts.css` matches the MetaBrowser token vocabulary. |

## Implementation Plan

### Phase 1: Core Fontset Catalog, Offline Downloader and Cache, and `vizz fonts` CLI

- [ ] Add `devtools/sync_fontsets_from_metabrowser.py` and generate packaged JSON
  definitions for all seven curated fontsets (`public`, `kpress`, `hanken`,
  `hyperlegible`, `noto`, `plex`, `system`) plus `catalog_meta.json` under
  `python/src/vizz/data/fontsets/`.
- [ ] Implement `python/src/vizz/fonts/{__init__,schema,downloader,cache,css}.py` with
  zero new runtime dependencies, strict `Fontset/v1` validation, allowlisted HTTPS
  downloading (`wOF2` magic and byte-cap checks), atomic content-addressed storage,
  read-only MetaBrowser cache reuse (including bounded `manifests/<id>.yml` parsing),
  and dual data-URI / HTTP CSS compilation.
- [ ] Add `vizz fonts {list,show,pull,remove}` to `python/src/vizz/cli.py`, add
  `devtools/fetch_fonts.py`, and add a `fonts-pull` target to `Makefile`.
- [ ] Add comprehensive pytest unit tests (loopback HTTP test server, redirect rejection,
  bad `wOF2` rejection, `sources_digest` parity with MetaBrowser, MetaBrowser cache
  interop, orphan blob sweep, deterministic CSS output).

### Phase 2: Light-Weight Fix, Design-System Token Parity, and `Public` Default Across CSS and Builders

- [ ] Remove `-webkit-font-smoothing: antialiased` from `typescript/src/styles/layout.css`
  and `typescript/src/atlas.css`.
- [ ] Add MetaBrowser’s nine-rung weight tokens, optical metrics, type-scale tokens, and
  monospace `font-size-adjust` normalization to `typescript/src/styles/tokens.css` (and
  regenerated `atlas.css`).
- [ ] Migrate all hardcoded numeric `font-weight` literals in
  `typescript/src/styles/{layout,components}.css` and
  `explorations/repo-dossier/dossier.css` onto `--weight-normal`, `--weight-medium`,
  `--weight-bold`, `--mb-prose-*`, and `--mb-mono-*`, and wire uppercase kickers and
  headers to `--label-font-size`.
- [ ] Wire `--fontset` (default `public`, env `VIZZ_FONTSET`) and `--font-cache` into
  `build_atlas.py`, `build_mathlib4_atlas.py`, `cli.py`, and
  `explorations/repo-dossier/build_dossier.py`, keeping `--fonts-dir` / `ATLAS_FONTS_DIR`
  as a deprecated KPress offline fallback.
- [ ] Update `docs/design-principles.md` and `explorations/repo-dossier/README.md` to
  document the fontset model and `Public` default.

### Phase 3: Canvas2D Font Readiness, Live `vizz serve` Switching, and MetaBrowser Plugin Parity

- [ ] Extend `AtlasShell.createThemeController().readPalette()` (`typescript/src/atlas_shell.js`)
  with live parsed weights, metrics, `fontEpoch`, and `onFontsReady(callback)`; wire
  repaint and `VizDoc` metric-cache invalidation across `atlas_app.js`,
  `mathlib4_app.js`, and `explorations/repo-dossier/dossier_app.js`.
- [ ] Replace hardcoded Canvas2D `ctx.font` weights in `vizdoc.js`, `code_river.js`, and
  `dossier_plates*.js` with palette weight tokens (`pal.weightNormal`, `pal.weightMedium`,
  `pal.weightBold`, `pal.weightMonoNormal`, `pal.weightMonoBold`).
- [ ] Mount read-only `/api/fonts/fontsets`, `/api/fonts/fontsets/<id>.css`, and
  `/api/fonts/blobs/<sha256>.woff2` routes in `python/src/vizz/serve.py` and add a live
  Fontset chooser in the deck when cached fontsets are available.
- [ ] Update `plugins/metabrowser-atlas/` and `plugins/metabrowser-vizdoc/` to consume
  `var(--font-serif, var(--kpress-host-font-serif, ...))` and semantic weight tokens, and
  repaint on `metabrowser:fontset-change` / `html[data-app-font]` changes.
- [ ] Verify Light and Dark rendering in Chrome across `Public`, `KPress`, `Plex`, and
  `System` (DOM typography weight legibility, `Arimo` tabular numerals on DOM and
  Canvas2D, monospace x-height alignment, and zero fallback warnings).

### Phase 4: Upstream Modularization in `jlevy/metabrowser`

- [ ] Emit `--font-serif` in `metabrowser.fonts.css.compile_fontset_css()` and `:root`
  in `src/metabrowser/static/styles.css`.
- [ ] Dispatch `metabrowser:fontset-change` from `src/metabrowser/static/fontset-switch.js`
  after CSS reload completes.
- [ ] Factor `compile_fontset_base_css()` (with injectable `face_src_fn` for HTTP versus
  inline data-URI delivery) out of `compile_fontset_css()`.
- [ ] Add `metab font export --format json` and document the read-only cross-tool cache
  layout contract.
- [ ] Abstract `metabrowser.home` calls in `fonts/cache.py` and `fonts/registry.py`
  behind a `FontCacheStorage` protocol to keep future `metabrowser-fonts` extraction
  clean.

## Testing Strategy

- **Python unit and security tests (`python/tests/test_fonts.py`):**
  - Schema validation across all seven packaged `.fontset.json` files and malformed
    rejection cases (disallowed hosts, invalid weight ranges, CSS injection in family
    names, oversized files, invalid `unicode-range`).
  - Downloader tests against a local loopback HTTP test server covering Google Fonts
    CSS2 parsing, subset filtering, Chromium UA header, off-allowlist redirect rejection,
    non-`wOF2` magic rejection, and byte-cap enforcement.
  - Cache tests covering atomic blob publication, `sources_digest` exact parity with
    MetaBrowser’s algorithm, read-only MetaBrowser YAML manifest interoperability,
    idempotent re-pulls, orphan blob sweep on `remove`, and zero-network offline builds.
  - Compiler tests asserting exact `@font-face` order (overrides prepended before primary
    role), `size-adjust`, `font-feature-settings`, `format("woff2")`, inline base64
    embedding, and HTTP blob URLs.
  - `vizz serve` tests for `/api/fonts/fontsets`, `/api/fonts/fontsets/<id>.css` `ETag` /
    `304` handling, `/api/fonts/blobs/<sha256>.woff2` manifest allowlist, path-traversal
    and symlink rejection, and CSP compliance.
- **TypeScript and Node contract tests (`typescript/tests/`, `explorations/repo-dossier/test_dossier_ui.mjs`):**
  - CSS contract test rejecting `-webkit-font-smoothing: antialiased`, rejecting raw
    hardcoded `font-weight` literals outside `:root` / token definitions, and verifying
    all nine weight tokens and optical tokens exist in `tokens.css`.
  - `AtlasShell` palette tests confirming live `--font-sans`, `--font-serif`,
    `--font-mono`, weight tokens, `fontEpoch` increments, and `onFontsReady` repaint
    triggering.
  - MetaBrowser plugin contract tests confirming `--kpress-host-font-serif` fallback and
    `metabrowser:fontset-change` repaint handling.
- **Browser Visual QA (Light and Dark):**
  - Render standalone `vizz` dossier and atlas under `Public` (default), `KPress`,
    `Plex`, and `System` in headless Chrome; inspect computed `fontFamily`,
    `fontWeight`, `document.fonts` load status, tabular numeral alignment (`0–9` via
    `Arimo`), and visual legibility of regular body text, muted metadata, LOC tables,
    Canvas2D labels, and Band 7 Markdown prose.

## Rollout Plan

1. Deliver Phases 1–3 as separate stacked layers in `jlevy/vizz` so each boundary
   (offline downloader/cache, CSS weight fix and `Public` default, Canvas2D and live
   server switching) is reviewed independently and gated by `make check` and
   `make verify-package`.
2. Preserve `--fonts-dir` and `ATLAS_FONTS_DIR` as deprecated fallbacks for `kpress`
   throughout the rollout so existing local build invocations and scripts continue to
   work without sudden breakage.
3. Land Phase 4 as a focused, non-breaking PR in `jlevy/metabrowser`, then verify
   end-to-end parity with `devtools/sync_fontsets_from_metabrowser.py --check`.

## Open Questions

- **Should standalone HTML files ever bundle more than one fontset?**
  *Tentative recommendation:* No. Embedding one selected fontset (`public` by default,
  ~320 KiB base64) keeps single-file dossiers and atlases lean and fast to open; live
  multi-fontset switching belongs in `vizz serve` and MetaBrowser, where `.woff2` blobs
  are served on demand over loopback HTTP.
- **Should `vizz fonts pull` ever offer an opt-in `--shared-metabrowser-cache` write mode?**
  *Tentative recommendation:* No. Reading MetaBrowser’s cache read-only gives instant
  zero-download reuse for users who already run MetaBrowser, while writing exclusively to
  `~/.cache/vizz/fonts` avoids cross-process lock coupling with MetaBrowser’s hardened
  private-storage verifier (`metabrowser.home`).
- **Should `vizz` bundle `public` or keep zero `.woff2` files in wheels?**
  *Tentative recommendation:* Keep zero `.woff2` binaries in Git and PyPI wheels,
  matching MetaBrowser’s own decision (`plan-2026-12-28-font-themes-and-cache.md`). A
  single `vizz fonts pull public` (or reusing MetaBrowser’s cache) populates offline
  builds cleanly without licensing or wheel-bloat concerns.

## References

- MetaBrowser Fontset Plan Spec: `jlevy/metabrowser`
  `docs/project/specs/active/plan-2026-12-28-font-themes-and-cache.md`
- MetaBrowser Design System (Typography and Optical Fontset Calibration):
  `jlevy/metabrowser` `docs/design-system.md`
- MetaBrowser Fontset Schema: `jlevy/metabrowser`
  `src/metabrowser/data/fontsets/schemas/fontset-v1.schema.yaml`
- MetaBrowser Default `Public` Fontset: `jlevy/metabrowser`
  `src/metabrowser/data/fontsets/builtin/public.fontset.yml`
- `vizz` Design Principles: [design-principles.md](../design-principles.md)
- Unified God-View Dossier Plan:
  [plan-2026-12-27-unified-god-view-dossier.md](plan-2026-12-27-unified-god-view-dossier.md)

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
