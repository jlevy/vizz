"""Tests for pluggable repository profiles (vizz.profiles) and PlateRegistry parity."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import unittest
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from vizz import profiles
from vizz.profiles import (
    GenericRepoProfile,
    GroupSpec,
    Lean4MathlibProfile,
    MultiLangMonorepoProfile,
    ProfileRegistry,
    RepoProfile,
    RustWorkspaceProfile,
    ZoneSpec,
    detect_profile,
    list_profiles,
    register_profile,
    resolve_taxonomy,
    unregister_profile,
)

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parent.parent
TS_DIR = REPO_ROOT / "typescript"

_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def _assert_valid_taxonomy(
    case: unittest.TestCase,
    paths: Sequence[str],
    profile: RepoProfile,
    zones: dict[str, dict[str, Any]],
    groups: dict[str, dict[str, Any]],
) -> None:
    """Assert referential, schema, and color invariants on resolved (zones, groups)."""
    for zid, zmeta in zones.items():
        case.assertIsInstance(zmeta["label"], str)
        case.assertTrue(zmeta["label"], f"empty label for zone {zid}")
        case.assertRegex(zmeta["color"], _HEX_COLOR_RE, f"invalid hex color for zone {zid}")
        case.assertIsInstance(zmeta["rank"], int)
        case.assertIsInstance(zmeta["desc"], str)

    for gid, gmeta in groups.items():
        case.assertIsInstance(gmeta["label"], str)
        case.assertTrue(gmeta["label"], f"empty label for group {gid}")
        case.assertRegex(gmeta["color"], _HEX_COLOR_RE, f"invalid hex color for group {gid}")
        case.assertIsInstance(gmeta["tier"], int)
        case.assertIn(
            gmeta["zone"], zones, f"group {gid!r} references missing zone {gmeta['zone']}"
        )
        case.assertIsInstance(gmeta["desc"], str)

    for rel in paths:
        if not rel.strip():
            continue
        gid = profile.classify_path(rel)
        case.assertIn(gid, groups, f"path {rel!r} classified to {gid!r}, missing from groups")


class TestRepoProfiles(unittest.TestCase):
    def test_builtin_profiles_registered_and_sorted(self) -> None:
        listed = list_profiles()
        ids = [p.id for p in listed]
        self.assertEqual(
            ids,
            ["generic_repo", "lean4_mathlib", "multi_lang_monorepo", "rust_workspace"],
        )
        for prof in listed:
            self.assertIsInstance(prof, RepoProfile)
            self.assertTrue(prof.name)
            self.assertTrue(prof.description)

        z = ZoneSpec(id="z", label="Zone", color="#0285d5", rank=0, desc="desc")
        g = GroupSpec(id="g", label="Group", zone="z", color="#db7837", tier=1, desc="desc")
        self.assertEqual(
            z.to_dict(), {"label": "Zone", "color": "#0285d5", "rank": 0, "desc": "desc"}
        )
        self.assertEqual(
            g.to_dict(),
            {"label": "Group", "color": "#db7837", "tier": 1, "zone": "z", "desc": "desc"},
        )

    def test_autodetect_rust_workspace_and_preserve_fdu_semantics(self) -> None:
        fdu_paths = [
            "Cargo.toml",
            "Makefile",
            "crates/fdu-core/Cargo.toml",
            "crates/fdu-core/src/lib.rs",
            "crates/fdu-core/src/query/request.rs",
            "crates/fdu-core/src/content/markdown.rs",
            "crates/fdu-core/src/opened/journal.rs",
            "crates/fdu-core/src/scan/walker.rs",
            "crates/fdu-core/tests/parity.rs",
            "crates/fdu/src/main.rs",
            "crates/fdu-py/src/lib.rs",
            "tests/e2e.py",
            "scripts/check.py",
            "packages/anim/index.ts",
            "explorations/bench.py",
            "docs/architecture.md",
        ]
        resolved = resolve_taxonomy(fdu_paths)
        self.assertEqual(resolved.profile.id, "rust_workspace")
        self.assertIsInstance(resolved.profile, RustWorkspaceProfile)
        _assert_valid_taxonomy(self, fdu_paths, resolved.profile, resolved.zones, resolved.groups)

        # Verify exact fdu subsystem mappings preserved
        self.assertEqual(resolved.classify_path("crates/fdu-core/src/lib.rs"), "core/engine")
        self.assertEqual(
            resolved.classify_path("crates/fdu-core/src/query/request.rs"), "core/query"
        )
        self.assertEqual(
            resolved.classify_path("crates/fdu-core/src/content/markdown.rs"), "core/content"
        )
        self.assertEqual(
            resolved.classify_path("crates/fdu-core/src/opened/journal.rs"), "core/opened"
        )
        self.assertEqual(
            resolved.classify_path("crates/fdu-core/src/scan/walker.rs"), "core/pipeline"
        )
        self.assertEqual(resolved.classify_path("crates/fdu-core/tests/parity.rs"), "core/tests")
        self.assertEqual(resolved.classify_path("crates/fdu/src/main.rs"), "fdu-cli")
        self.assertEqual(resolved.classify_path("crates/fdu-py/src/lib.rs"), "fdu-py")
        self.assertEqual(resolved.classify_path("docs/architecture.md"), "docs")
        self.assertEqual(resolved.classify_path("Cargo.toml"), "root")
        self.assertEqual(
            list(resolved.zones.keys()),
            ["engine", "surfaces", "verify", "evidence", "docs"],
        )

        # Also generalizes cleanly to non-fdu Cargo workspaces
        other_rust = [
            "Cargo.toml",
            "crates/alpha-core/Cargo.toml",
            "crates/alpha-core/src/lib.rs",
            "crates/alpha-cli/src/main.rs",
            "crates/alpha-tests/src/lib.rs",
            "docs/README.md",
        ]
        other_res = resolve_taxonomy(other_rust)
        self.assertEqual(other_res.profile.id, "rust_workspace")
        _assert_valid_taxonomy(
            self, other_rust, other_res.profile, other_res.zones, other_res.groups
        )
        self.assertEqual(other_res.groups["crates/alpha-core"]["zone"], "engine")
        self.assertEqual(other_res.groups["crates/alpha-cli"]["zone"], "surfaces")
        self.assertEqual(other_res.groups["crates/alpha-tests"]["zone"], "verify")

    def test_autodetect_multi_lang_monorepo(self) -> None:
        vizz_paths = [
            "Makefile",
            "README.md",
            "python/pyproject.toml",
            "python/src/vizz/cli.py",
            "python/tests/test_cli.py",
            "typescript/src/vizdoc.js",
            "typescript/tests/test_vizdoc.mjs",
            "plugins/metabrowser-vizdoc/index.js",
            "rust/src/main.rs",
            "devtools/release.py",
            "explorations/spike.html",
            "demos/README.md",
            "docs/design-principles.md",
        ]
        resolved = resolve_taxonomy(vizz_paths)
        self.assertEqual(resolved.profile.id, "multi_lang_monorepo")
        self.assertIsInstance(resolved.profile, MultiLangMonorepoProfile)
        _assert_valid_taxonomy(self, vizz_paths, resolved.profile, resolved.zones, resolved.groups)

        self.assertEqual(resolved.classify_path("python/src/vizz/cli.py"), "python")
        self.assertEqual(resolved.classify_path("python/tests/test_cli.py"), "python/tests")
        self.assertEqual(resolved.classify_path("typescript/src/vizdoc.js"), "typescript")
        self.assertEqual(
            resolved.classify_path("typescript/tests/test_vizdoc.mjs"), "typescript/tests"
        )
        self.assertEqual(resolved.classify_path("plugins/metabrowser-vizdoc/index.js"), "plugins")
        self.assertEqual(resolved.classify_path("rust/src/main.rs"), "rust")
        self.assertEqual(resolved.classify_path("devtools/release.py"), "devtools")
        self.assertEqual(resolved.classify_path("demos/README.md"), "demos")
        self.assertEqual(resolved.classify_path("explorations/spike.html"), "explorations")
        self.assertEqual(resolved.classify_path("docs/design-principles.md"), "docs")
        self.assertEqual(resolved.classify_path("Makefile"), "root")

    def test_autodetect_lean4_mathlib(self) -> None:
        mathlib_paths = [
            "lakefile.lean",
            "lean-toolchain",
            "Mathlib.lean",
            "Mathlib/Logic/Basic.lean",
            "Mathlib/Algebra/Group/Basic.lean",
            "Mathlib/CategoryTheory/Functor/Basic.lean",
            "Mathlib/Topology/MetricSpace/Basic.lean",
            "Mathlib/NumberTheory/Prime.lean",
            "Mathlib/Tactic/Ring.lean",
            "MathlibTest/Ring.lean",
            "Archive/Imo/Imo2024Q1.lean",
            "Counterexamples/ZeroDivisors.lean",
        ]
        resolved = resolve_taxonomy(mathlib_paths)
        self.assertEqual(resolved.profile.id, "lean4_mathlib")
        self.assertIsInstance(resolved.profile, Lean4MathlibProfile)
        _assert_valid_taxonomy(
            self, mathlib_paths, resolved.profile, resolved.zones, resolved.groups
        )

        self.assertEqual(resolved.classify_path("Mathlib/Algebra/Group/Basic.lean"), "Algebra")
        self.assertEqual(resolved.groups["Algebra"]["zone"], "algebra")
        self.assertEqual(resolved.groups["Logic"]["zone"], "foundations")
        self.assertEqual(resolved.groups["CategoryTheory"]["zone"], "category")
        self.assertEqual(resolved.groups["Topology"]["zone"], "analysis")
        self.assertEqual(resolved.groups["NumberTheory"]["zone"], "geometry")
        self.assertEqual(resolved.groups["Tactic"]["zone"], "meta")
        self.assertEqual(resolved.groups["MathlibTest"]["zone"], "meta")
        self.assertEqual(
            list(resolved.zones.keys()),
            ["foundations", "algebra", "category", "analysis", "geometry", "meta"],
        )

    def test_autodetect_generic_repo_infers_top_8_dirs_plus_reserved(self) -> None:
        paths: list[str] = [
            "README.md",
            "config.yaml",
            "docs/guide.md",
            "docs/api.md",
            "tests/test_app.go",
            ".github/workflows/ci.yml",
        ]
        # 11 distinct directories with descending file counts -> top 8 kept, bottom 3 + .github -> other
        dir_counts = [
            ("server", 14),
            ("client", 12),
            ("storage", 10),
            ("models", 9),
            ("routes", 8),
            ("auth", 7),
            ("metrics", 6),
            ("workers", 5),
            ("migrations", 3),
            ("fixtures", 2),
            ("legacy", 1),
        ]
        for dirname, count in dir_counts:
            for idx in range(count):
                paths.append(f"{dirname}/file_{idx}.go")

        resolved = resolve_taxonomy(paths)
        self.assertEqual(resolved.profile.id, "generic_repo")
        self.assertIsInstance(resolved.profile, GenericRepoProfile)
        _assert_valid_taxonomy(self, paths, resolved.profile, resolved.zones, resolved.groups)

        expected_top8 = (
            "server",
            "client",
            "storage",
            "models",
            "routes",
            "auth",
            "metrics",
            "workers",
        )
        for d in expected_top8:
            self.assertIn(d, resolved.groups)
            self.assertEqual(resolved.classify_path(f"{d}/file_0.go"), d)

        # Directories outside top 8 and dot-dirs fold cleanly into "other"
        self.assertIn("other", resolved.groups)
        for overflow in ("migrations/file_0.go", "fixtures/file_0.go", "legacy/file_0.go"):
            self.assertEqual(resolved.classify_path(overflow), "other")
        self.assertEqual(resolved.classify_path(".github/workflows/ci.yml"), "other")
        self.assertEqual(resolved.classify_path("README.md"), "root")
        self.assertEqual(resolved.classify_path("docs/guide.md"), "docs")
        self.assertEqual(resolved.classify_path("tests/test_app.go"), "tests")

        # All 8 top directories receive distinct OKLCH colors
        top8_colors = [resolved.groups[d]["color"] for d in expected_top8]
        self.assertEqual(len(set(top8_colors)), 8)

    def test_generic_repo_is_order_independent_and_deterministic(self) -> None:
        paths = [
            "zebra/a.txt",
            "alpha/a.txt",
            "alpha/b.txt",
            "beta/a.txt",
            "beta/b.txt",
            "docs/intro.md",
            "README.md",
        ]
        res_fwd = resolve_taxonomy(paths)
        res_rev = resolve_taxonomy(list(reversed(paths)))
        self.assertEqual(res_fwd.profile.id, "generic_repo")
        self.assertEqual(res_fwd.zones, res_rev.zones)
        self.assertEqual(res_fwd.groups, res_rev.groups)
        # Tie between alpha (2) and beta (2) breaks deterministically by name: alpha before beta
        group_order = list(res_fwd.groups.keys())
        self.assertLess(group_order.index("alpha"), group_order.index("beta"))

    def test_flat_single_dir_repo_and_empty_paths(self) -> None:
        # Flat repo with only root files
        flat = ["main.py", "helper.py", "README.md", "pyproject.toml"]
        flat_res = resolve_taxonomy(flat)
        self.assertEqual(flat_res.profile.id, "generic_repo")
        _assert_valid_taxonomy(self, flat, flat_res.profile, flat_res.zones, flat_res.groups)
        self.assertEqual(list(flat_res.groups.keys()), ["root"])
        self.assertEqual(list(flat_res.zones.keys()), ["docs"])

        # Empty path sequence falls back cleanly to generic_repo with empty taxonomy
        empty_prof = detect_profile([])
        self.assertEqual(empty_prof.id, "generic_repo")
        empty_res = resolve_taxonomy([])
        self.assertEqual(empty_res.profile.id, "generic_repo")
        self.assertEqual(empty_res.zones, {})
        self.assertEqual(empty_res.groups, {})

    def test_explicit_profile_override_and_unknown_profile_value_error(self) -> None:
        # Force generic_repo even on a Rust Cargo workspace
        rust_paths = ["Cargo.toml", "crates/fdu-core/src/lib.rs", "docs/guide.md"]
        auto_prof = detect_profile(rust_paths)
        self.assertEqual(auto_prof.id, "rust_workspace")

        forced = resolve_taxonomy(rust_paths, profile_id="generic_repo")
        self.assertEqual(forced.profile.id, "generic_repo")
        _assert_valid_taxonomy(self, rust_paths, forced.profile, forced.zones, forced.groups)
        self.assertIn("crates", forced.groups)

        # Force multi_lang_monorepo explicitly
        forced_mono = detect_profile(rust_paths, preferred="multi_lang_monorepo")
        self.assertEqual(forced_mono.id, "multi_lang_monorepo")

        # Unknown profile raises ValueError listing known profiles
        with self.assertRaises(ValueError) as ctx:
            detect_profile(rust_paths, preferred="nonexistent_profile")
        self.assertIn("nonexistent_profile", str(ctx.exception))
        self.assertIn("generic_repo", str(ctx.exception))

        with self.assertRaises(ValueError):
            resolve_taxonomy(rust_paths, profile_id="does_not_exist")

    def test_windows_and_dot_slash_paths_normalize_consistently(self) -> None:
        prof = RustWorkspaceProfile()
        self.assertEqual(
            prof.classify_path(r".\crates\fdu-core\src\query\request.rs"),
            "core/query",
        )
        self.assertEqual(
            prof.classify_path("/crates//fdu-py/src/lib.rs"),
            "fdu-py",
        )
        self.assertEqual(profiles.normalize_rel_path(r"./a\\b//c.py"), "a/b/c.py")

    def test_custom_profile_registration_and_validation(self) -> None:
        @dataclass(frozen=True)
        class GoServiceProfile:
            id: str = "go_service"
            name: str = "Go Microservice"
            description: str = "Go services organized into cmd/, internal/, and pkg/."

            def detect_score(self, paths: Sequence[str]) -> float:
                norm = [profiles.normalize_rel_path(p) for p in paths]
                if "go.mod" in norm and any(p.endswith(".go") for p in norm):
                    return 0.92
                return 0.0

            def classify_path(self, rel_path: str) -> str:
                norm = profiles.normalize_rel_path(rel_path)
                if norm.startswith("cmd/"):
                    return "cmd"
                if norm.startswith("internal/"):
                    return "internal"
                return "root"

            def build_taxonomy(
                self,
                paths: Sequence[str],
            ) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
                zones = {
                    "service": ZoneSpec(
                        id="service",
                        label="Go Service",
                        color="#00a1ca",
                        rank=0,
                        desc="Go binaries and internal packages",
                    ).to_dict()
                }
                used = {self.classify_path(p) for p in paths}
                groups = {
                    gid: GroupSpec(
                        id=gid,
                        label=gid,
                        zone="service",
                        color="#00a1ca",
                        tier=0,
                        desc=f"Go {gid}",
                    ).to_dict()
                    for gid in sorted(used)
                }
                return (zones, groups)

        # Isolated ProfileRegistry tests
        reg = ProfileRegistry()
        custom = GoServiceProfile()
        reg.register(custom)
        self.assertTrue(reg.has("go_service"))

        # Duplicate registration rejected unless replace=True
        with self.assertRaises(ValueError):
            reg.register(custom)
        reg.register(custom, replace=True)

        go_paths = ["go.mod", "cmd/api/main.go", "internal/store/db.go"]
        res = reg.resolve_taxonomy(go_paths)
        self.assertEqual(res.profile.id, "go_service")
        _assert_valid_taxonomy(self, go_paths, res.profile, res.zones, res.groups)

        # Reserved 'auto' ID and invalid IDs rejected
        @dataclass(frozen=True)
        class BadAutoProfile(GoServiceProfile):
            id: str = "auto"

        with self.assertRaises(ValueError):
            reg.register(BadAutoProfile())

        with self.assertRaises(TypeError):
            reg.register("not-a-profile")  # type: ignore[arg-type]

        # Global register_profile / unregister_profile round-trip cleanly without leaking
        register_profile(custom)
        try:
            self.assertEqual(detect_profile(go_paths).id, "go_service")
        finally:
            self.assertTrue(unregister_profile("go_service"))
        self.assertEqual(detect_profile(go_paths).id, "generic_repo")

    def test_plate_registry_node_contract_suite_and_profile_id_parity(self) -> None:
        node = shutil.which("node")
        self.assertIsNotNone(node, "node must be installed to run test_plate_registry.mjs")
        assert node is not None

        suite = TS_DIR / "tests" / "test_plate_registry.mjs"
        res = subprocess.run(
            [node, "--test", str(suite)],
            capture_output=True,
            text=True,
            check=False,
            timeout=60,
        )
        self.assertEqual(
            res.returncode, 0, f"test_plate_registry.mjs failed:\n{res.stdout}\n{res.stderr}"
        )
        m = re.search(r"pass\s+(\d+)", res.stdout)
        self.assertIsNotNone(m, f"Expected pass count in node --test output:\n{res.stdout}")
        assert m is not None
        self.assertGreaterEqual(int(m.group(1)), 14)

        # Cross-layer contract: every non-wildcard supportedProfiles entry in plate_registry.js
        # must correspond to an actual registered profile ID in vizz.profiles!
        inspect_js = (
            f"const PR = require({json.dumps(str(TS_DIR / 'src' / 'plate_registry.js'))});"
            "const ids = new Set();"
            "for (const d of PR.DEFAULT_PLATE_DESCRIPTORS) {"
            "  for (const p of d.supportedProfiles) ids.add(p);"
            "}"
            "console.log(JSON.stringify([...ids].sort()));"
        )
        probe = subprocess.run(
            [node, "-e", inspect_js],
            capture_output=True,
            text=True,
            check=True,
            timeout=30,
        )
        js_profiles: list[str] = json.loads(probe.stdout)
        known_py_profiles = {p.id for p in list_profiles()}
        for pid in js_profiles:
            if pid == "*":
                continue
            self.assertIn(
                pid,
                known_py_profiles,
                f"plate_registry.js references unknown profile {pid!r} not in vizz.profiles",
            )


if __name__ == "__main__":
    unittest.main()
