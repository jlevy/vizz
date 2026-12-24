"""Pluggable repository taxonomy profiles for vizz codebase atlases.

Decouples architectural zone/subsystem classification from hardcoded repository layouts
by providing a strictly typed profile registry with four built-in profiles:

- ``rust_workspace``: Cargo workspaces under ``crates/`` (preserving ``fdu``'s rich
  zone/subsystem semantics and supporting arbitrary multi-crate Rust workspaces).
- ``multi_lang_monorepo``: Symmetric multi-language repositories with ecosystem
  directories (``python/``, ``typescript/``, ``plugins/``, ``rust/``, ``explorations/``,
  ``demos/``, ``docs/``, ``devtools/``).
- ``lean4_mathlib``: Lean 4 and Mathlib4 formalization trees grouped by mathematical
  continents and areas.
- ``generic_repo``: Deterministic fallback for any arbitrary local folder or repository,
  dynamically inferring the top 8 directories by file count alongside ``root``,
  ``docs``, ``tests``, and ``other`` with gamut-clamped OKLCH-compatible colors.
"""

from __future__ import annotations

import math
import re
import threading
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, NamedTuple, Protocol, runtime_checkable

# Strict profile identifier pattern (1-64 chars, ASCII alphanumeric + _ . : -, no whitespace/newline)
_PROFILE_ID_RE = re.compile(r"\A[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,63}\Z")

# Curated gamut-clamped Metabrowser OKLCH Light-theme band colors (hue-spaced around the wheel)
# matching python/src/vizz/metabrowser_palette.py for high-contrast architectural clarity.
OKLCH_GROUP_PALETTE: tuple[str, ...] = (
    "#db7837",  # Rust copper (hue 51.2)
    "#0285d5",  # Python blue (hue 246.5)
    "#00999c",  # JSON teal (hue 197.3)
    "#cda600",  # TypeScript gold (hue 92.0)
    "#8367f2",  # C# violet (hue 288.4)
    "#5ab000",  # Shell green (hue 135.3)
    "#cc5121",  # TOML sienna (hue 39.6)
    "#e0359c",  # GraphQL magenta (hue 348.9)
    "#00a1ca",  # Go cyan (hue 223.8)
    "#c54440",  # Ruby crimson (hue 25.8)
)

_DOC_DIR_NAMES: frozenset[str] = frozenset({"doc", "docs", "documentation", "guides", "notes"})
_TEST_DIR_NAMES: frozenset[str] = frozenset({"test", "tests", "__tests__", "spec", "specs", "e2e"})


def normalize_rel_path(rel_path: str) -> str:
    """Normalize a repository-relative path to clean POSIX form without leading slashes."""
    s = rel_path.strip().replace("\\", "/")
    while "//" in s:
        s = s.replace("//", "/")
    while s.startswith(("/", "./")):
        s = s[2:] if s.startswith("./") else s.lstrip("/")
    while "/./" in s:
        s = s.replace("/./", "/")
    if s == ".":
        return ""
    if s.endswith("/."):
        s = s[:-2]
    return s


def _top_dir(norm_path: str) -> str | None:
    if "/" not in norm_path:
        return None
    return norm_path.split("/", 1)[0]


@dataclass(frozen=True, slots=True)
class ZoneSpec:
    """Architectural macro-zone descriptor compatible with atlas ``ds.zones``."""

    id: str
    label: str
    color: str
    rank: int
    desc: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "label": self.label,
            "color": self.color,
            "rank": self.rank,
            "desc": self.desc,
        }


@dataclass(frozen=True, slots=True)
class GroupSpec:
    """Architectural subsystem/group descriptor compatible with atlas ``ds.groups``."""

    id: str
    label: str
    zone: str
    color: str
    tier: int
    desc: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "label": self.label,
            "color": self.color,
            "tier": self.tier,
            "zone": self.zone,
            "desc": self.desc,
        }


@runtime_checkable
class RepoProfile(Protocol):
    """Protocol implemented by every pluggable repository taxonomy profile."""

    @property
    def id(self) -> str: ...

    @property
    def name(self) -> str: ...

    @property
    def description(self) -> str: ...

    def detect_score(self, paths: Sequence[str]) -> float:
        """Return a confidence score in ``[0.0, 1.0]`` for how well this profile fits ``paths``."""
        ...

    def classify_path(self, rel_path: str) -> str:
        """Map a single repository-relative path to its architectural group ID."""
        ...

    def build_taxonomy(
        self,
        paths: Sequence[str],
    ) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
        """Build ``(zones, groups)`` dictionaries matching the atlas dataset schema."""
        ...


class ResolvedTaxonomy(NamedTuple):
    """Resolved profile plus its ``(zones, groups)`` taxonomy dictionaries."""

    profile: RepoProfile
    zones: dict[str, dict[str, Any]]
    groups: dict[str, dict[str, Any]]

    def classify_path(self, rel_path: str) -> str:
        """Classify ``rel_path`` using the resolved (and bound) profile."""
        return self.profile.classify_path(rel_path)


def _active_zones_dict(
    all_zones: Sequence[ZoneSpec],
    active_groups: dict[str, dict[str, Any]],
) -> dict[str, dict[str, Any]]:
    used_zone_ids = {str(meta["zone"]) for meta in active_groups.values()}
    ordered = sorted((z for z in all_zones if z.id in used_zone_ids), key=lambda z: (z.rank, z.id))
    return {z.id: z.to_dict() for z in ordered}


# ── 1. Rust Cargo Workspace Profile ──────────────────────────────────────────

_FDU_PIPELINE_PREFIXES: tuple[str, ...] = (
    "fdu-core/src/scan/",
    "fdu-core/src/classify/",
    "fdu-core/src/emit/",
    "fdu-core/src/counters/",
    "fdu-core/src/control/",
    "fdu-core/src/watch/",
    "fdu-core/src/report_format/",
)

_RUST_ZONES_FDU: tuple[ZoneSpec, ...] = (
    ZoneSpec(
        id="engine",
        label="Engine Core (fdu-core)",
        color="#db7837",
        rank=0,
        desc="Pure Rust scanning, indexing, query & content analysis",
    ),
    ZoneSpec(
        id="surfaces",
        label="Public Surfaces (CLI · Py · TS)",
        color="#0285d5",
        rank=1,
        desc="Thin presenters over the engine contract",
    ),
    ZoneSpec(
        id="verify",
        label="Verification & Release Gates",
        color="#9055ce",
        rank=2,
        desc="Golden parity tests, integration suites & CI checks",
    ),
    ZoneSpec(
        id="evidence",
        label="Benchmarks & Explorations",
        color="#7574ee",
        rank=3,
        desc="Paired perf harnesses, replay tools & viz prototypes",
    ),
    ZoneSpec(
        id="docs",
        label="Architecture Docs & Evidence",
        color="#0070b6",
        rank=4,
        desc="Design principles, runbooks, specs & experiment data",
    ),
)

_RUST_ZONES_GENERAL: tuple[ZoneSpec, ...] = (
    ZoneSpec(
        id="engine",
        label="Core Workspace Crates",
        color="#db7837",
        rank=0,
        desc="Core Rust library crates and engine modules",
    ),
    ZoneSpec(
        id="surfaces",
        label="Surfaces & Bindings",
        color="#0285d5",
        rank=1,
        desc="CLI binaries, FFI/Python/WASM bindings & packages",
    ),
    ZoneSpec(
        id="verify",
        label="Verification & Automation",
        color="#9055ce",
        rank=2,
        desc="Integration tests, golden suites & build scripts",
    ),
    ZoneSpec(
        id="evidence",
        label="Benchmarks & Explorations",
        color="#7574ee",
        rank=3,
        desc="Benchmarks, probes & experimental prototypes",
    ),
    ZoneSpec(
        id="docs",
        label="Docs & Workspace Manifests",
        color="#0070b6",
        rank=4,
        desc="Architecture guides, specs & top-level Cargo manifests",
    ),
)

_RUST_STATIC_GROUPS: dict[str, GroupSpec] = {
    "core/engine": GroupSpec(
        id="core/engine",
        label="fdu-core/engine",
        zone="engine",
        color="#db7837",
        tier=2,
        desc="Core scan, index, opened state & engine contract",
    ),
    "core/query": GroupSpec(
        id="core/query",
        label="fdu-core/query",
        zone="engine",
        color="#cc5121",
        tier=3,
        desc="Query request, selection, report & status",
    ),
    "core/content": GroupSpec(
        id="core/content",
        label="fdu-core/content",
        zone="engine",
        color="#00999c",
        tier=1,
        desc="SLOC/markdown analysis, admission & sidecar cache",
    ),
    "core/opened": GroupSpec(
        id="core/opened",
        label="fdu-core/opened",
        zone="engine",
        color="#00a1ca",
        tier=2,
        desc="Progressive opened-root journal & paging",
    ),
    "core/pipeline": GroupSpec(
        id="core/pipeline",
        label="fdu-core/pipeline",
        zone="engine",
        color="#8367f2",
        tier=0,
        desc="Platform scanners, classifier, emitters & counters",
    ),
    "core/tests": GroupSpec(
        id="core/tests",
        label="fdu-core/tests",
        zone="verify",
        color="#9b5bb7",
        tier=4,
        desc="Integration tests, goldens & perf probes",
    ),
    "fdu-cli": GroupSpec(
        id="fdu-cli",
        label="fdu-cli",
        zone="surfaces",
        color="#467ced",
        tier=4,
        desc="Rust CLI presenter, progress & HTML delivery",
    ),
    "fdu-py": GroupSpec(
        id="fdu-py",
        label="fdu-py",
        zone="surfaces",
        color="#0285d5",
        tier=4,
        desc="PyO3 Rust extension & typed Python package",
    ),
    "src": GroupSpec(
        id="src",
        label="src/",
        zone="engine",
        color="#db7837",
        tier=1,
        desc="Root crate Rust source modules",
    ),
    "tests": GroupSpec(
        id="tests",
        label="tests/",
        zone="verify",
        color="#9055ce",
        tier=5,
        desc="End-to-end parity, release & fixture test suites",
    ),
    "scripts": GroupSpec(
        id="scripts",
        label="scripts/",
        zone="verify",
        color="#5ab000",
        tier=4,
        desc="Supply-chain, build, QA & release automation",
    ),
    "packages": GroupSpec(
        id="packages",
        label="packages/",
        zone="surfaces",
        color="#cda600",
        tier=3,
        desc="Supporting TS/JS packages & companion tools",
    ),
    "benches": GroupSpec(
        id="benches",
        label="benches/",
        zone="evidence",
        color="#00999c",
        tier=3,
        desc="Criterion and throughput microbenchmarks",
    ),
    "explorations": GroupSpec(
        id="explorations",
        label="explorations/",
        zone="evidence",
        color="#7574ee",
        tier=3,
        desc="Benchmarks, replay probes & visualization prototypes",
    ),
    "docs": GroupSpec(
        id="docs",
        label="docs/",
        zone="docs",
        color="#0070b6",
        tier=5,
        desc="Architecture guides, specs, perf reports & evidence",
    ),
    "root": GroupSpec(
        id="root",
        label="(repo root)",
        zone="docs",
        color="#6d767e",
        tier=5,
        desc="Top-level workspace manifests, Makefile & policies",
    ),
}


def _classify_crate_zone(crate_name: str) -> tuple[str, int]:
    low = crate_name.lower()
    if any(tok in low for tok in ("test", "bench", "fuzz", "fixture", "xtask")):
        return ("verify", 4)
    if any(tok in low for tok in ("cli", "bin", "app", "py", "wasm", "ffi", "napi", "server")):
        return ("surfaces", 3)
    return ("engine", 1)


@dataclass(frozen=True, slots=True)
class RustWorkspaceProfile:
    """Cargo workspace profile preserving ``fdu`` semantics and generic ``crates/*`` layouts."""

    id: str = "rust_workspace"
    name: str = "Rust Cargo Workspace"
    description: str = (
        "Detects Cargo workspaces under crates/ (preserving fdu engine/query/content/opened/"
        "pipeline semantics and generalizing to arbitrary multi-crate Rust workspaces)."
    )
    crate_dirs: tuple[str, ...] = ()

    def bind(self, paths: Sequence[str]) -> RustWorkspaceProfile:
        """Bind stripped crate directories when ``crates/`` prefix is omitted (e.g. crates slice)."""
        norm = [normalize_rel_path(p) for p in paths if p and p.strip()]
        has_crates_prefix = any(p.startswith("crates/") for p in norm)
        has_root_cargo = any(p == "Cargo.toml" for p in norm)
        if has_crates_prefix or has_root_cargo:
            return self
        stripped = tuple(
            sorted(
                {
                    p.split("/", 1)[0]
                    for p in norm
                    if p.endswith("/Cargo.toml") and p.count("/") == 1
                }
            )
        )
        if not stripped:
            return self
        return RustWorkspaceProfile(
            id=self.id,
            name=self.name,
            description=self.description,
            crate_dirs=stripped,
        )

    def detect_score(self, paths: Sequence[str]) -> float:
        if not paths:
            return 0.0
        norm = [normalize_rel_path(p) for p in paths if p and p.strip()]
        if not norm:
            return 0.0
        total = len(norm)
        has_root_cargo = any(p == "Cargo.toml" for p in norm)
        crate_paths = [p for p in norm if p.startswith("crates/")]
        has_crate_cargo = any(p.startswith("crates/") and p.endswith("/Cargo.toml") for p in norm)
        rs_paths = [p for p in norm if p.endswith(".rs")]
        has_fdu_direct = any(
            p.startswith(("fdu-core/", "fdu/", "fdu-py/")) and p.endswith(".rs") for p in norm
        )

        if crate_paths and (has_root_cargo or has_crate_cargo or rs_paths):
            density = min(1.0, (len(crate_paths) + len(rs_paths)) / max(1, total))
            score = 0.60
            if has_root_cargo:
                score += 0.15
            if has_crate_cargo:
                score += 0.10
            score += 0.15 * density
            return min(1.0, round(score, 4))

        if has_fdu_direct:
            return min(1.0, round(0.75 + 0.25 * (len(rs_paths) / total), 4))

        # Single-crate Rust repo (Cargo.toml + Rust sources under src/)
        rs_ratio = len(rs_paths) / total
        if has_root_cargo and rs_paths and rs_ratio >= 0.25:
            return min(0.85, round(0.55 + 0.30 * rs_ratio, 4))

        # Stripped Cargo crates slice (<crate>/Cargo.toml + .rs without crates/ prefix)
        top_dirs = {d.lower() for p in norm if (d := _top_dir(p)) is not None}
        stripped_crates = {
            p.split("/", 1)[0] for p in norm if p.endswith("/Cargo.toml") and p.count("/") == 1
        }
        has_other_monorepo_ecosystems = bool(top_dirs & (_MONOREPO_PRIMARY_DIRS - {"rust"}))
        if (
            stripped_crates
            and rs_paths
            and not has_other_monorepo_ecosystems
            and (len(stripped_crates) >= 2 or rs_ratio >= 0.30)
        ):
            return min(0.95, round(0.70 + 0.25 * rs_ratio, 4))

        return 0.0

    def classify_path(self, rel_path: str) -> str:
        path = normalize_rel_path(rel_path)
        if not path:
            return "root"
        stripped = path[len("crates/") :] if path.startswith("crates/") else path

        if stripped.startswith("fdu-core/src/query/"):
            return "core/query"
        if stripped.startswith("fdu-core/src/content/"):
            return "core/content"
        if stripped.startswith("fdu-core/src/opened/"):
            return "core/opened"
        if stripped.startswith(_FDU_PIPELINE_PREFIXES):
            return "core/pipeline"
        if stripped.startswith("fdu-core/src/"):
            return "core/engine"
        if stripped.startswith("fdu-core/"):
            return "core/tests"
        if stripped.startswith("fdu/"):
            return "fdu-cli"
        if stripped.startswith("fdu-py/"):
            return "fdu-py"

        if path.startswith("crates/"):
            rest = path[len("crates/") :]
            if "/" in rest:
                crate_name = rest.split("/", 1)[0]
                if crate_name:
                    return f"crates/{crate_name}"
            # A file directly under crates/ (e.g. crates/README.md) is not a crate directory.
            low_name = rest.lower()
            if low_name.endswith((".md", ".rst", ".txt", ".adoc")) or low_name.startswith("readme"):
                return "docs"
            return "root"

        top = _top_dir(path)
        if top is None:
            return "root"
        if self.crate_dirs and top in self.crate_dirs:
            return f"crates/{top}"
        low_top = top.lower()
        if low_top in _TEST_DIR_NAMES:
            return "tests"
        if low_top == "scripts":
            return "scripts"
        if low_top == "packages":
            return "packages"
        if low_top == "benches":
            return "benches"
        if low_top == "explorations":
            return "explorations"
        if low_top in _DOC_DIR_NAMES:
            return "docs"
        if low_top == "src":
            return "src"
        return "root"

    def build_taxonomy(
        self,
        paths: Sequence[str],
    ) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
        if not paths:
            return ({}, {})

        used_groups = {self.classify_path(p) for p in paths}
        used_groups.add(self.classify_path(""))

        is_fdu = any(g.startswith(("core/", "fdu-")) for g in used_groups)
        groups_out: dict[str, dict[str, Any]] = {}

        # Preserve deterministic static order first
        for gid, spec in _RUST_STATIC_GROUPS.items():
            if gid in used_groups:
                groups_out[gid] = spec.to_dict()

        # Any additional workspace crates (crates/<name>) get deterministic OKLCH colors
        dynamic_crates = sorted(g for g in used_groups if g not in groups_out)
        for idx, gid in enumerate(dynamic_crates):
            crate_name = gid[len("crates/") :] if gid.startswith("crates/") else gid
            zone, tier = _classify_crate_zone(crate_name)
            color = OKLCH_GROUP_PALETTE[idx % len(OKLCH_GROUP_PALETTE)]
            spec = GroupSpec(
                id=gid,
                label=crate_name,
                zone=zone,
                color=color,
                tier=tier,
                desc=f"Workspace crate {crate_name}",
            )
            groups_out[gid] = spec.to_dict()

        zone_specs = _RUST_ZONES_FDU if is_fdu else _RUST_ZONES_GENERAL
        zones_out = _active_zones_dict(zone_specs, groups_out)
        return (zones_out, groups_out)


# ── 2. Symmetric Multi-Language Monorepo Profile ─────────────────────────────

_MONOREPO_PRIMARY_DIRS: frozenset[str] = frozenset(
    {"python", "typescript", "plugins", "rust", "packages", "apps", "devtools"}
)
_MONOREPO_SUPPORT_DIRS: frozenset[str] = frozenset(
    {"explorations", "demos", "docs", "scripts", "tests", "fixtures", "benchmarks"}
)

_MONOREPO_ZONES: tuple[ZoneSpec, ...] = (
    ZoneSpec(
        id="runtime",
        label="Language Packages & Runtimes",
        color="#0285d5",
        rank=0,
        desc="Core multi-language libraries, CLIs, and runtime engines",
    ),
    ZoneSpec(
        id="integrations",
        label="Host Plugins & Apps",
        color="#8367f2",
        rank=1,
        desc="First-class host plugins and standalone viewer surfaces",
    ),
    ZoneSpec(
        id="tooling",
        label="DevTools, Tests & Automation",
        color="#5ab000",
        rank=2,
        desc="Cross-language tests, developer tooling & release scripts",
    ),
    ZoneSpec(
        id="showcase",
        label="Demos & Explorations",
        color="#7574ee",
        rank=3,
        desc="Runnable showcase recipes and sandbox visual prototypes",
    ),
    ZoneSpec(
        id="docs",
        label="Documentation & Manifests",
        color="#0070b6",
        rank=4,
        desc="Design principles, architecture specs & root manifests",
    ),
)

_MONOREPO_GROUPS: dict[str, GroupSpec] = {
    "rust": GroupSpec(
        id="rust",
        label="rust/",
        zone="runtime",
        color="#db7837",
        tier=0,
        desc="Native Rust crates and CLI runtime",
    ),
    "python": GroupSpec(
        id="python",
        label="python/",
        zone="runtime",
        color="#0285d5",
        tier=1,
        desc="Python package, CLI, and data pipelines",
    ),
    "typescript": GroupSpec(
        id="typescript",
        label="typescript/",
        zone="runtime",
        color="#cda600",
        tier=1,
        desc="Browser/Node TypeScript & JavaScript libraries and views",
    ),
    "packages": GroupSpec(
        id="packages",
        label="packages/",
        zone="runtime",
        color="#00999c",
        tier=2,
        desc="Shared workspace sub-packages",
    ),
    "plugins": GroupSpec(
        id="plugins",
        label="plugins/",
        zone="integrations",
        color="#8367f2",
        tier=2,
        desc="Host integrations and browser/editor plugins",
    ),
    "apps": GroupSpec(
        id="apps",
        label="apps/",
        zone="integrations",
        color="#00a1ca",
        tier=2,
        desc="Standalone desktop and web application shells",
    ),
    "devtools": GroupSpec(
        id="devtools",
        label="devtools/",
        zone="tooling",
        color="#5ab000",
        tier=3,
        desc="Repository developer tooling and maintenance scripts",
    ),
    "scripts": GroupSpec(
        id="scripts",
        label="scripts/",
        zone="tooling",
        color="#46b970",
        tier=3,
        desc="Build, QA, and release automation scripts",
    ),
    "python/tests": GroupSpec(
        id="python/tests",
        label="python/tests/",
        zone="tooling",
        color="#9055ce",
        tier=4,
        desc="Python pytest contract and integration test suite",
    ),
    "typescript/tests": GroupSpec(
        id="typescript/tests",
        label="typescript/tests/",
        zone="tooling",
        color="#9b5bb7",
        tier=4,
        desc="Browserless Node contract test suite",
    ),
    "tests": GroupSpec(
        id="tests",
        label="tests/",
        zone="tooling",
        color="#9055ce",
        tier=4,
        desc="Cross-ecosystem integration test suites",
    ),
    "fixtures": GroupSpec(
        id="fixtures",
        label="fixtures/",
        zone="tooling",
        color="#00999c",
        tier=4,
        desc="Shared test fixtures and golden corpus snapshots",
    ),
    "demos": GroupSpec(
        id="demos",
        label="demos/",
        zone="showcase",
        color="#cc5121",
        tier=3,
        desc="Runnable showcase recipes and generated examples",
    ),
    "explorations": GroupSpec(
        id="explorations",
        label="explorations/",
        zone="showcase",
        color="#7574ee",
        tier=3,
        desc="Low-friction sandbox for experimental prototypes",
    ),
    "benchmarks": GroupSpec(
        id="benchmarks",
        label="benchmarks/",
        zone="showcase",
        color="#e0359c",
        tier=3,
        desc="Performance benchmarks and profiling harnesses",
    ),
    "docs": GroupSpec(
        id="docs",
        label="docs/",
        zone="docs",
        color="#0070b6",
        tier=5,
        desc="Architecture docs, design principles & specs",
    ),
    "root": GroupSpec(
        id="root",
        label="(repo root)",
        zone="docs",
        color="#6d767e",
        tier=5,
        desc="Top-level Makefile, policies & repository metadata",
    ),
    "other": GroupSpec(
        id="other",
        label="other/",
        zone="docs",
        color="#64748b",
        tier=5,
        desc="Auxiliary configuration and supporting assets",
    ),
}


@dataclass(frozen=True, slots=True)
class MultiLangMonorepoProfile:
    """Symmetric multi-language monorepo profile (e.g. ``vizz``, ``xflock``)."""

    id: str = "multi_lang_monorepo"
    name: str = "Multi-Language Monorepo"
    description: str = (
        "Detects symmetric multi-language repositories organized by ecosystem directory "
        "(python/, typescript/, plugins/, rust/, explorations/, demos/, docs/, devtools/)."
    )

    def detect_score(self, paths: Sequence[str]) -> float:
        if not paths:
            return 0.0
        norm = [normalize_rel_path(p) for p in paths if p and p.strip()]
        if not norm:
            return 0.0

        dir_tops = [d.lower() for p in norm if (d := _top_dir(p)) is not None]
        if not dir_tops:
            return 0.0
        top_dirs = set(dir_tops)

        # Avoid stealing Cargo workspaces rooted at crates/ + Cargo.toml
        has_cargo_crates = "crates" in top_dirs and any(p == "Cargo.toml" for p in norm)

        primary_hits = top_dirs & _MONOREPO_PRIMARY_DIRS
        support_hits = top_dirs & _MONOREPO_SUPPORT_DIRS

        if has_cargo_crates and len(primary_hits) < 2:
            return 0.0

        recognized_dirs = (
            _MONOREPO_PRIMARY_DIRS | _MONOREPO_SUPPORT_DIRS | _DOC_DIR_NAMES | _TEST_DIR_NAMES
        )
        dir_covered = sum(1 for d in dir_tops if d in recognized_dirs)
        dir_coverage = dir_covered / len(dir_tops)

        if len(primary_hits) >= 2:
            if dir_coverage < 0.50:
                return 0.0
            score = (
                0.55
                + 0.09 * min(3, len(primary_hits))
                + 0.04 * min(3, len(support_hits))
                + 0.08 * dir_coverage
            )
            if has_cargo_crates:
                score -= 0.15
            return max(0.0, min(1.0, round(score, 4)))

        if (
            len(primary_hits) == 1
            and len(support_hits) >= 2
            and not has_cargo_crates
            and dir_coverage >= 0.65
        ):
            return min(
                0.75,
                round(0.45 + 0.05 * min(4, len(support_hits)) + 0.10 * dir_coverage, 4),
            )

        return 0.0

    def classify_path(self, rel_path: str) -> str:
        path = normalize_rel_path(rel_path)
        top = _top_dir(path)
        if top is None:
            return "root"
        low_path = path.lower()
        low_top = top.lower()
        if low_path.startswith("python/tests/"):
            return "python/tests"
        if low_path.startswith("typescript/tests/"):
            return "typescript/tests"
        if low_top in _MONOREPO_GROUPS:
            return low_top
        if low_top in _DOC_DIR_NAMES:
            return "docs"
        if low_top in _TEST_DIR_NAMES:
            return "tests"
        return "other"

    def build_taxonomy(
        self,
        paths: Sequence[str],
    ) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
        if not paths:
            return ({}, {})
        used_groups = {self.classify_path(p) for p in paths}
        used_groups.add(self.classify_path(""))
        groups_out = {
            gid: spec.to_dict() for gid, spec in _MONOREPO_GROUPS.items() if gid in used_groups
        }
        zones_out = _active_zones_dict(_MONOREPO_ZONES, groups_out)
        return (zones_out, groups_out)


# ── 3. Lean 4 / Mathlib4 Profile ─────────────────────────────────────────────

_LEAN4_ZONES: tuple[ZoneSpec, ...] = (
    ZoneSpec(
        id="foundations",
        label="Foundations & Order",
        color="#245d8f",
        rank=0,
        desc="Logic, Order, Data, SetTheory, ModelTheory & Computability",
    ),
    ZoneSpec(
        id="algebra",
        label="Algebra & Rings",
        color="#b45309",
        rank=1,
        desc="Algebra, GroupTheory, RingTheory, LinearAlgebra & FieldTheory",
    ),
    ZoneSpec(
        id="category",
        label="Category & Homology",
        color="#6b35b6",
        rank=2,
        desc="CategoryTheory, AlgebraicTopology, AlgebraicGeometry & Condensed",
    ),
    ZoneSpec(
        id="analysis",
        label="Topology & Analysis",
        color="#0d7c66",
        rank=3,
        desc="Topology, Analysis, MeasureTheory, Probability & Dynamics",
    ),
    ZoneSpec(
        id="geometry",
        label="Geometry, Number & Discrete",
        color="#be185d",
        rank=4,
        desc="Geometry, NumberTheory & Combinatorics",
    ),
    ZoneSpec(
        id="meta",
        label="Tactics, Lean Meta & Tests",
        color="#475569",
        rank=5,
        desc="Tactic elaborators, Lean meta, MathlibTest, Archive & blueprints",
    ),
)

_LEAN4_ZONE_BY_ID: dict[str, ZoneSpec] = {z.id: z for z in _LEAN4_ZONES}

_LEAN4_CONTINENT_AREAS: dict[str, tuple[str, ...]] = {
    "foundations": (
        "Logic",
        "Basic",
        "Init",
        "Order",
        "Data",
        "SetTheory",
        "ModelTheory",
        "Computability",
    ),
    "algebra": (
        "Algebra",
        "GroupTheory",
        "RingTheory",
        "LinearAlgebra",
        "FieldTheory",
        "RepresentationTheory",
    ),
    "category": (
        "CategoryTheory",
        "AlgebraicTopology",
        "AlgebraicGeometry",
        "Condensed",
    ),
    "analysis": (
        "Topology",
        "Analysis",
        "MeasureTheory",
        "Probability",
        "Dynamics",
        "InformationTheory",
    ),
    "geometry": (
        "Geometry",
        "NumberTheory",
        "Combinatorics",
    ),
    "meta": (
        "Tactic",
        "Lean",
        "Util",
        "Control",
        "MathlibTest",
        "Archive",
        "Counterexamples",
        "Testing",
        "Deprecated",
        "Blueprint",
        "Other",
        "root",
    ),
}

_LEAN4_AREA_TO_ZONE: dict[str, str] = {
    area: zid for zid, areas in _LEAN4_CONTINENT_AREAS.items() for area in areas
}


@dataclass(frozen=True, slots=True)
class Lean4MathlibProfile:
    """Lean 4 and Mathlib4 formalization profile grouped by mathematical continents and areas."""

    id: str = "lean4_mathlib"
    name: str = "Lean 4 / Mathlib4"
    description: str = (
        "Detects Lean 4 and Mathlib4 formalization trees (Mathlib/, MathlibTest/, Archive/, "
        "lakefile) grouped by mathematical continents and top-level areas."
    )

    def detect_score(self, paths: Sequence[str]) -> float:
        if not paths:
            return 0.0
        norm = [normalize_rel_path(p) for p in paths if p and p.strip()]
        if not norm:
            return 0.0
        total = len(norm)
        mathlib_paths = [p for p in norm if p.startswith("Mathlib/") or p == "Mathlib.lean"]
        lean_paths = [p for p in norm if p.endswith(".lean")]
        has_lake = any(p in ("lakefile.lean", "lakefile.toml", "lean-toolchain") for p in norm)
        has_companion = any(
            p.startswith(("MathlibTest/", "Archive/", "Counterexamples/")) for p in norm
        )

        lean_ratio = len(lean_paths) / total
        if mathlib_paths:
            score = 0.65 + 0.25 * lean_ratio + (0.06 if has_lake else 0.0)
            if has_companion:
                score += 0.04
            return min(1.0, round(score, 4))

        if lean_ratio >= 0.30:
            score = 0.55 + 0.35 * lean_ratio + (0.08 if has_lake else 0.0)
            return min(0.98, round(score, 4))

        if has_lake and lean_paths:
            return min(0.80, round(0.50 + 0.25 * lean_ratio, 4))

        return 0.0

    def classify_path(self, rel_path: str) -> str:
        path = normalize_rel_path(rel_path)
        if not path or "/" not in path:
            if path == "Mathlib.lean":
                return "Basic"
            return "root"

        parts = path.split("/")
        top = parts[0]
        if top == "Mathlib":
            if len(parts) == 2:
                stem = parts[1][:-5] if parts[1].endswith(".lean") else parts[1]
                return stem if stem in _LEAN4_AREA_TO_ZONE else "Basic"
            return parts[1]
        if top in ("MathlibTest", "Archive", "Counterexamples"):
            return top
        low_top = top.lower()
        if low_top in ("blueprint", *_DOC_DIR_NAMES):
            return "Blueprint"
        if low_top in _TEST_DIR_NAMES:
            return "Testing"
        if top in _LEAN4_AREA_TO_ZONE:
            return top
        return top

    def build_taxonomy(
        self,
        paths: Sequence[str],
    ) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
        if not paths:
            return ({}, {})
        used_areas = {self.classify_path(p) for p in paths}
        used_areas.add(self.classify_path(""))

        # Sort areas deterministically by (zone.rank, area_name)
        def _area_sort_key(area: str) -> tuple[int, str]:
            zid = _LEAN4_AREA_TO_ZONE.get(area, "meta")
            return (_LEAN4_ZONE_BY_ID[zid].rank, area)

        groups_out: dict[str, dict[str, Any]] = {}
        for area in sorted(used_areas, key=_area_sort_key):
            zid = _LEAN4_AREA_TO_ZONE.get(area, "meta")
            zspec = _LEAN4_ZONE_BY_ID[zid]
            label = "(repo root)" if area == "root" else area
            desc = (
                "Top-level Lean toolchain & Lake manifests"
                if area == "root"
                else f"{zspec.label} · {area}"
            )
            groups_out[area] = GroupSpec(
                id=area,
                label=label,
                zone=zid,
                color=zspec.color,
                tier=zspec.rank,
                desc=desc,
            ).to_dict()

        zones_out = _active_zones_dict(_LEAN4_ZONES, groups_out)
        return (zones_out, groups_out)


# ── 4. Generic Universal Fallback Profile ────────────────────────────────────

_GENERIC_ZONES: tuple[ZoneSpec, ...] = (
    ZoneSpec(
        id="primary",
        label="Primary Modules",
        color="#0285d5",
        rank=0,
        desc="Largest top-level code and content directories",
    ),
    ZoneSpec(
        id="secondary",
        label="Secondary Modules & Other",
        color="#00999c",
        rank=1,
        desc="Additional inferred directories and supporting modules",
    ),
    ZoneSpec(
        id="tests",
        label="Tests & Verification",
        color="#9055ce",
        rank=2,
        desc="Automated test and specification suites",
    ),
    ZoneSpec(
        id="docs",
        label="Documentation & Root",
        color="#0070b6",
        rank=3,
        desc="Documentation folders and top-level repository files",
    ),
)


_GENERIC_RESERVED_GROUP_IDS: frozenset[str] = frozenset({"root", "other", "docs", "tests"})


def _generic_dir_group_id(dirname: str) -> str:
    """Return an injective group ID for an inferred directory, never colliding with reserved IDs."""
    if dirname in _GENERIC_RESERVED_GROUP_IDS or dirname.startswith("dir:"):
        return f"dir:{dirname}"
    return dirname


def _generic_dir_label(gid: str) -> str:
    """Return the display directory name for an inferred group ID."""
    return gid[len("dir:") :] if gid.startswith("dir:") else gid


def _infer_generic_top_dirs(paths: Sequence[str], max_top_dirs: int) -> tuple[str, ...]:
    """Deterministically pick up to ``max_top_dirs`` non-reserved top-level directories.

    Hidden dot-directories (e.g. ``.github/``, ``.vscode/``) are excluded so they fold
    cleanly into ``"other"`` rather than consuming top-level architectural group slots,
    unless every non-reserved directory in ``paths`` is hidden.
    """
    if max_top_dirs <= 0:
        return ()
    visible_counts: Counter[str] = Counter()
    hidden_counts: Counter[str] = Counter()
    for raw in paths:
        if not raw or not raw.strip():
            continue
        norm = normalize_rel_path(raw)
        top = _top_dir(norm)
        if top is None:
            continue
        low = top.lower()
        if low in _DOC_DIR_NAMES or low in _TEST_DIR_NAMES:
            continue
        if top.startswith("."):
            hidden_counts[top] += 1
        else:
            visible_counts[top] += 1

    target = visible_counts if visible_counts else hidden_counts
    ranked = sorted(target.items(), key=lambda kv: (-kv[1], kv[0]))
    return tuple(name for name, _cnt in ranked[:max_top_dirs])


@dataclass(frozen=True, slots=True)
class GenericRepoProfile:
    """Universal fallback profile dynamically inferring up to 8 top-level directories."""

    id: str = "generic_repo"
    name: str = "Generic Repository"
    description: str = (
        "Universal fallback for any local folder or repository: dynamically infers the top 8 "
        "directories by file count plus root, docs, tests, and other with deterministic OKLCH "
        "palette colors."
    )
    top_dirs: tuple[str, ...] | None = None
    max_top_dirs: int = 8

    def bind(self, paths: Sequence[str]) -> GenericRepoProfile:
        """Return a bound copy with ``top_dirs`` inferred deterministically from ``paths``."""
        inferred = _infer_generic_top_dirs(paths, self.max_top_dirs)
        return GenericRepoProfile(
            id=self.id,
            name=self.name,
            description=self.description,
            top_dirs=inferred,
            max_top_dirs=self.max_top_dirs,
        )

    def detect_score(self, paths: Sequence[str]) -> float:
        # Small positive fallback baseline so any matching specialized profile wins cleanly,
        # while empty or arbitrary folders always fall back deterministically to generic_repo.
        _ = paths
        return 0.05

    def classify_path(self, rel_path: str) -> str:
        norm = normalize_rel_path(rel_path)
        top = _top_dir(norm)
        if top is None:
            return "root"
        low = top.lower()
        if low in _DOC_DIR_NAMES:
            return "docs"
        if low in _TEST_DIR_NAMES:
            return "tests"
        if self.top_dirs is not None:
            return _generic_dir_group_id(top) if top in self.top_dirs else "other"
        if top.startswith("."):
            return "other"
        return _generic_dir_group_id(top)

    def build_taxonomy(
        self,
        paths: Sequence[str],
    ) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
        if not paths:
            return ({}, {})

        counts: Counter[str] = Counter()
        for raw in paths:
            counts[self.classify_path(raw)] += 1
        fallback_gid = self.classify_path("")
        if fallback_gid not in counts:
            counts[fallback_gid] = 0

        groups_out: dict[str, dict[str, Any]] = {}

        # Dynamic directory groups in deterministic rank order.
        # Bound instances emit their bound top_dirs (up to max_top_dirs);
        # unbound instances emit every non-reserved directory produced by self.classify_path()
        # so build_taxonomy() and classify_path() always maintain referential integrity.
        if self.top_dirs is not None:
            ordered_dir_gids = [
                gid
                for dirname in self.top_dirs
                if (gid := _generic_dir_group_id(dirname)) in counts
            ]
        else:
            dynamic_items = [
                (gid, cnt) for gid, cnt in counts.items() if gid not in _GENERIC_RESERVED_GROUP_IDS
            ]
            dynamic_items.sort(key=lambda kv: (-kv[1], kv[0]))
            ordered_dir_gids = [gid for gid, _cnt in dynamic_items]

        for idx, gid in enumerate(ordered_dir_gids):
            n = counts[gid]
            dirname = _generic_dir_label(gid)
            noun = "file" if n == 1 else "files"
            zone = "primary" if idx < 4 else "secondary"
            tier = min(3, idx // 2)
            color = OKLCH_GROUP_PALETTE[idx % len(OKLCH_GROUP_PALETTE)]
            groups_out[gid] = GroupSpec(
                id=gid,
                label=f"{dirname}/",
                zone=zone,
                color=color,
                tier=tier,
                desc=f"Top-level directory {dirname}/ ({n} {noun})",
            ).to_dict()

        if "other" in counts:
            n = counts["other"]
            noun = "file" if n == 1 else "files"
            groups_out["other"] = GroupSpec(
                id="other",
                label="other/",
                zone="secondary",
                color="#64748b",
                tier=3,
                desc=f"Remaining top-level directories ({n} {noun})",
            ).to_dict()

        if "tests" in counts:
            groups_out["tests"] = GroupSpec(
                id="tests",
                label="tests/",
                zone="tests",
                color="#9055ce",
                tier=4,
                desc="Test and specification suites",
            ).to_dict()

        if "docs" in counts:
            groups_out["docs"] = GroupSpec(
                id="docs",
                label="docs/",
                zone="docs",
                color="#0070b6",
                tier=5,
                desc="Documentation, guides, and notes",
            ).to_dict()

        if "root" in counts:
            groups_out["root"] = GroupSpec(
                id="root",
                label="(repo root)",
                zone="docs",
                color="#6d767e",
                tier=5,
                desc="Top-level repository files and manifests",
            ).to_dict()

        zones_out = _active_zones_dict(_GENERIC_ZONES, groups_out)
        return (zones_out, groups_out)


# ── Profile Registry & Module-Level Helpers ──────────────────────────────────

BUILTIN_PROFILES: tuple[RepoProfile, ...] = (
    RustWorkspaceProfile(),
    MultiLangMonorepoProfile(),
    Lean4MathlibProfile(),
    GenericRepoProfile(),
)


def _clamp_score(raw: float) -> float:
    if not math.isfinite(raw):
        return 0.0
    if raw < 0.0:
        return 0.0
    if raw > 1.0:
        return 1.0
    return float(raw)


def _bind_profile_if_supported(profile: RepoProfile, paths: Sequence[str]) -> RepoProfile:
    if isinstance(profile, (GenericRepoProfile, RustWorkspaceProfile)):
        return profile.bind(paths)
    return profile


def _validate_profile_runtime(obj: object) -> tuple[str, RepoProfile]:
    """Validate runtime conformance to ``RepoProfile`` and verify its identifier."""
    if not isinstance(obj, RepoProfile):
        raise TypeError(f"Expected a RepoProfile implementation, got {type(obj).__name__!r}.")
    raw_id: object = getattr(obj, "id", None)
    if (
        not isinstance(raw_id, str)
        or raw_id != raw_id.strip()
        or not raw_id
        or raw_id == "auto"
        or not _PROFILE_ID_RE.match(raw_id)
    ):
        raise ValueError(
            f"Invalid profile id {raw_id!r}: must match {_PROFILE_ID_RE.pattern!r}, "
            "must not contain leading/trailing whitespace, and must not be the reserved selector 'auto'."
        )
    return (raw_id, obj)


class ProfileRegistry:
    """Thread-safe registry managing built-in and custom ``RepoProfile`` implementations."""

    def __init__(self, *, register_builtins: bool = True) -> None:
        self._lock = threading.RLock()
        self._profiles: dict[str, RepoProfile] = {}
        if register_builtins:
            for profile in BUILTIN_PROFILES:
                self.register(profile)

    def register(self, profile: RepoProfile, *, replace: bool = False) -> RepoProfile:
        """Validate and register a repository profile."""
        pid, validated = _validate_profile_runtime(profile)
        with self._lock:
            if pid in self._profiles and not replace:
                raise ValueError(
                    f"Profile {pid!r} is already registered; pass replace=True to overwrite."
                )
            self._profiles[pid] = validated
        return validated

    def unregister(self, profile_id: str) -> bool:
        """Remove a profile by ID; return ``True`` if it existed."""
        with self._lock:
            return self._profiles.pop(profile_id, None) is not None

    def has(self, profile_id: str) -> bool:
        """Return whether ``profile_id`` is registered."""
        with self._lock:
            return profile_id in self._profiles

    def get(self, profile_id: str) -> RepoProfile:
        """Look up a registered profile by ID or raise ``ValueError`` with valid IDs."""
        with self._lock:
            if profile_id not in self._profiles:
                known = ", ".join(sorted(self._profiles))
                raise ValueError(
                    f"Unknown repository profile {profile_id!r}. Available profiles: {known}."
                )
            return self._profiles[profile_id]

    def list_profiles(self) -> tuple[RepoProfile, ...]:
        """Return all registered profiles in deterministic lexicographical ID order."""
        with self._lock:
            return tuple(self._profiles[pid] for pid in sorted(self._profiles))

    def detect(self, paths: Sequence[str], *, preferred: str = "auto") -> RepoProfile:
        """Detect the best-fitting profile for ``paths``, or select ``preferred`` explicitly.

        When a bindable profile (``generic_repo`` or ``rust_workspace``) is selected
        (automatically or explicitly), the returned instance is bound to ``paths`` so
        ``classify_path(p)`` stays 100% consistent with ``build_taxonomy(paths)``.
        """
        with self._lock:
            if not self._profiles:
                raise ValueError("ProfileRegistry contains no registered profiles.")
            if preferred != "auto":
                if preferred not in self._profiles:
                    known = ", ".join(sorted(self._profiles))
                    raise ValueError(
                        f"Unknown repository profile {preferred!r}. Available profiles: {known}."
                    )
                selected: RepoProfile | None = self._profiles[preferred]
                snapshot: list[tuple[str, RepoProfile]] = []
            else:
                selected = None
                snapshot = sorted(self._profiles.items(), key=lambda kv: kv[0])

        if selected is not None:
            return _bind_profile_if_supported(selected, paths)

        scored: list[tuple[float, int, str, RepoProfile]] = []
        for pid, prof in snapshot:
            score = _clamp_score(prof.detect_score(paths))
            # Prefer specialized profiles over generic_repo on exact tie, then sort by id ascending
            is_generic_penalty = 1 if pid == "generic_repo" else 0
            scored.append((-score, is_generic_penalty, pid, prof))

        scored.sort(key=lambda item: (item[0], item[1], item[2]))
        winner = scored[0][3]
        return _bind_profile_if_supported(winner, paths)

    def resolve_taxonomy(
        self,
        paths: Sequence[str],
        *,
        profile_id: str = "auto",
    ) -> ResolvedTaxonomy:
        """Detect or select a profile and return ``ResolvedTaxonomy(profile, zones, groups)``."""
        profile = self.detect(paths, preferred=profile_id)
        zones, groups = profile.build_taxonomy(paths)
        if paths:
            for p in paths:
                gid = profile.classify_path(p)
                if gid not in groups:
                    raise ValueError(
                        f"Profile {profile.id!r} classified {p!r} to group {gid!r}, "
                        "which is missing from build_taxonomy() groups."
                    )
                zid = str(groups[gid].get("zone", ""))
                if zid not in zones:
                    raise ValueError(
                        f"Profile {profile.id!r} group {gid!r} references zone {zid!r}, "
                        "which is missing from build_taxonomy() zones."
                    )
        return ResolvedTaxonomy(profile=profile, zones=zones, groups=groups)


DEFAULT_REGISTRY = ProfileRegistry(register_builtins=True)


def register_profile(
    profile: RepoProfile,
    *,
    replace: bool = False,
    registry: ProfileRegistry | None = None,
) -> RepoProfile:
    """Register a custom ``RepoProfile`` in the default (or provided) registry."""
    target = DEFAULT_REGISTRY if registry is None else registry
    return target.register(profile, replace=replace)


def unregister_profile(
    profile_id: str,
    *,
    registry: ProfileRegistry | None = None,
) -> bool:
    """Unregister a profile by ID from the default (or provided) registry."""
    target = DEFAULT_REGISTRY if registry is None else registry
    return target.unregister(profile_id)


def list_profiles(*, registry: ProfileRegistry | None = None) -> tuple[RepoProfile, ...]:
    """List all registered profiles in deterministic order."""
    target = DEFAULT_REGISTRY if registry is None else registry
    return target.list_profiles()


def get_profile(
    profile_id: str,
    *,
    registry: ProfileRegistry | None = None,
) -> RepoProfile:
    """Look up a profile by ID in the default (or provided) registry."""
    target = DEFAULT_REGISTRY if registry is None else registry
    return target.get(profile_id)


def detect_profile(
    paths: Sequence[str],
    *,
    preferred: str = "auto",
    registry: ProfileRegistry | None = None,
) -> RepoProfile:
    """Auto-detect or explicitly select the best ``RepoProfile`` for ``paths``."""
    target = DEFAULT_REGISTRY if registry is None else registry
    return target.detect(paths, preferred=preferred)


def resolve_taxonomy(
    paths: Sequence[str],
    *,
    profile_id: str = "auto",
    registry: ProfileRegistry | None = None,
) -> ResolvedTaxonomy:
    """Resolve ``(profile, zones, groups)`` for ``paths`` using auto-detection or ``profile_id``."""
    target = DEFAULT_REGISTRY if registry is None else registry
    return target.resolve_taxonomy(paths, profile_id=profile_id)


__all__ = [
    "BUILTIN_PROFILES",
    "DEFAULT_REGISTRY",
    "OKLCH_GROUP_PALETTE",
    "GenericRepoProfile",
    "GroupSpec",
    "Lean4MathlibProfile",
    "MultiLangMonorepoProfile",
    "ProfileRegistry",
    "RepoProfile",
    "ResolvedTaxonomy",
    "RustWorkspaceProfile",
    "ZoneSpec",
    "detect_profile",
    "get_profile",
    "list_profiles",
    "normalize_rel_path",
    "register_profile",
    "resolve_taxonomy",
    "unregister_profile",
]
