# Supply-Chain Security

This repository delays new executable third-party dependencies across every language
ecosystem for at least 14 days, installs from committed lockfiles, disables
package-manager lifecycle scripts where supported, and pins GitHub Actions to full
reviewed commit SHAs.

## Ecosystem Controls

| Ecosystem | Directory | Cool-Off Control | Lockfile and CI Rule |
| --- | --- | --- | --- |
| Python (`uv`) | `python/` | `exclude-newer = "14 days"` in [python/uv.toml](python/uv.toml) | Commit `python/uv.lock`; run `uv lock --project python --check` and `--locked` in CI; build wheels offline with `--no-build-isolation` from the locked `build` group |
| TypeScript / JS (`node`, `pnpm`) | `typescript/` | `minimumReleaseAge: 20160` (minutes) and `ignoreScripts: true` in [typescript/pnpm-workspace.yaml](typescript/pnpm-workspace.yaml) (plus `ignore-scripts=true` in [typescript/.npmrc](typescript/.npmrc)) | Zero third-party runtime dependencies; exact devDependency pins in [typescript/package.json](typescript/package.json); commit `typescript/pnpm-lock.yaml` and install with `--frozen-lockfile` in CI |
| Rust (`cargo`) *(planned)* | `rust/` | Manual 14-day review gate + `deny.toml` (`cargo-deny`) | Commit `rust/Cargo.lock`; run `--locked` in CI; pin toolchain in `rust-toolchain.toml` |
| GitHub Actions | `.github/workflows/` | 14-day review before updating pins | Pin every `uses:` to a full 40-char commit SHA; verify `setup-uv` SHA-256 checksums with `require-checksums: true`; read-only top-level permissions; `persist-credentials: false` |

## First-Party Exceptions

The 14-day cool-off protects against unreviewed third-party upstream compromises.
First-party packages published by this project’s own authors are explicitly listed by
package name so upgrading them does not require a version-specific waiver:

- `fdu` (`[exclude-newer-package]` in [python/uv.toml](python/uv.toml)): fast
  `.gitignore`-aware filesystem discovery and code-structure engine from
  [`jlevy/fdu`](https://github.com/jlevy/fdu).

## Adding or Upgrading Third-Party Dependencies

1. Confirm the dependency is necessary and verify its canonical repository and spelling.
2. Select a release published at least 14 full days ago.
3. Update only the relevant lockfile and review the manifest and lockfile diffs.
4. Run `make check` before committing.

For any approved, time-bounded fresh-release third-party exception (such as a CVE fix),
use a package-scoped cutoff (`package-name = "YYYY-MM-DDTHH:MM:SSZ"`) and remove it once
the release clears the 14-day window. Agents never self-approve exceptions.

The governing policy is `tbd guidelines supply-chain-hardening` and the
[Supply Chain Hardening guidebook](https://github.com/jlevy/supply-chain-hardening).

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
