"""Tests for pluggable repository profiles (vizz.profiles) and PlateRegistry parity."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
import threading
import unittest
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from vizz import atlas_data, profiles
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
    get_profile,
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
        self.assertGreaterEqual(int(m.group(1)), 21)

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

    def test_normalize_rel_path_and_case_insensitive_docs_tests_and_crates_root_files(self) -> None:
        # /./ and Windows backslash normalization
        self.assertEqual(
            profiles.normalize_rel_path("/./crates/fdu-core/src/lib.rs"),
            "crates/fdu-core/src/lib.rs",
        )
        self.assertEqual(
            profiles.normalize_rel_path(r"\.\crates\fdu-core\src\lib.rs"),
            "crates/fdu-core/src/lib.rs",
        )
        self.assertEqual(
            profiles.normalize_rel_path("///./crates/./alpha/src/lib.rs"),
            "crates/alpha/src/lib.rs",
        )
        self.assertEqual(profiles.normalize_rel_path("."), "")
        self.assertEqual(profiles.normalize_rel_path("./"), "")
        self.assertEqual(profiles.normalize_rel_path("///"), "")

        # crates/README.md must NOT create a fake crate group "crates/README.md"
        rust = RustWorkspaceProfile()
        self.assertEqual(rust.classify_path("crates/README.md"), "docs")
        self.assertEqual(rust.classify_path("crates/NOTES.txt"), "docs")
        self.assertEqual(rust.classify_path("crates/workspace.toml"), "root")
        self.assertEqual(rust.classify_path("crates/alpha-core/src/lib.rs"), "crates/alpha-core")

        # Case-insensitive Docs/ and Tests/ across all built-in profiles
        self.assertEqual(rust.classify_path("Docs/guide.md"), "docs")
        self.assertEqual(rust.classify_path("Tests/integration.rs"), "tests")

        mono = MultiLangMonorepoProfile()
        self.assertEqual(mono.classify_path("Docs/guide.md"), "docs")
        self.assertEqual(mono.classify_path("Tests/smoke.py"), "tests")
        self.assertEqual(mono.classify_path("fixtures/sample.json"), "fixtures")
        self.assertEqual(mono.classify_path("benchmarks/run.py"), "benchmarks")

        lean = Lean4MathlibProfile()
        self.assertEqual(lean.classify_path("Docs/overview.md"), "Blueprint")
        self.assertEqual(lean.classify_path("Tests/check.lean"), "Testing")

        generic = GenericRepoProfile()
        self.assertEqual(generic.classify_path("Docs/guide.md"), "docs")
        self.assertEqual(generic.classify_path("Tests/unit.py"), "tests")

        # Every built-in profile's build_taxonomy always includes classify_path("") fallback
        for prof in list_profiles():
            for sample in (["src/only_file.txt"], [""], ["   "]):
                zones, groups = prof.build_taxonomy(sample)
                fallback = prof.classify_path("")
                self.assertIn(fallback, groups, f"{prof.id} missing fallback group {fallback!r}")
                self.assertIn(groups[fallback]["zone"], zones)

    def test_multi_lang_monorepo_coverage_gating_prevents_generic_hijack(self) -> None:
        # Generic repo with packages/ + docs/ + tests/ + 10 unrelated service dirs (50/53 outside)
        ambiguous_single_primary = [
            "README.md",
            "packages/shared.ts",
            "docs/guide.md",
            "tests/e2e.ts",
        ] + [f"service_{i}/handler_{j}.go" for i in range(10) for j in range(5)]

        mono = MultiLangMonorepoProfile()
        self.assertEqual(mono.detect_score(ambiguous_single_primary), 0.0)
        res = resolve_taxonomy(ambiguous_single_primary)
        self.assertEqual(res.profile.id, "generic_repo")
        self.assertIn("service_0", res.groups)

        # Even 2 primary dirs with tiny coverage (< 50%) must not hijack generic repos
        ambiguous_two_primary = [
            "python/helper.py",
            "typescript/helper.ts",
        ] + [f"module_{i}/f_{j}.go" for i in range(10) for j in range(5)]
        self.assertEqual(mono.detect_score(ambiguous_two_primary), 0.0)
        self.assertEqual(detect_profile(ambiguous_two_primary).id, "generic_repo")

        # Real monorepo with fixtures/ and benchmarks/ still detects and maps them cleanly
        real_mono = [
            "Makefile",
            "python/src/app.py",
            "typescript/src/app.ts",
            "fixtures/sample.json",
            "benchmarks/bench.py",
            "docs/README.md",
        ]
        mono_res = resolve_taxonomy(real_mono)
        self.assertEqual(mono_res.profile.id, "multi_lang_monorepo")
        self.assertIn("fixtures", mono_res.groups)
        self.assertIn("benchmarks", mono_res.groups)
        self.assertEqual(mono_res.classify_path("fixtures/sample.json"), "fixtures")
        self.assertEqual(mono_res.classify_path("benchmarks/bench.py"), "benchmarks")
        _assert_valid_taxonomy(self, real_mono, mono_res.profile, mono_res.zones, mono_res.groups)

    def test_generic_repo_unbound_consistency_bound_empty_hidden_dirs_and_reserved_collisions(
        self,
    ) -> None:
        # 1. Unbound get_profile("generic_repo") has top_dirs=None and stays consistent on >8 dirs
        unbound = get_profile("generic_repo")
        self.assertIsInstance(unbound, GenericRepoProfile)
        assert isinstance(unbound, GenericRepoProfile)
        self.assertIsNone(unbound.top_dirs)

        many_dirs = ["README.md", ".github/workflows/ci.yml"] + [
            f"dir_{i:02d}/file_{j}.py" for i in range(12) for j in range(12 - i)
        ]
        u_zones, u_groups = unbound.build_taxonomy(many_dirs)
        _assert_valid_taxonomy(self, many_dirs, unbound, u_zones, u_groups)
        # Every dir_00..dir_11 returned by unbound.classify_path() is present in u_groups
        for i in range(12):
            self.assertIn(f"dir_{i:02d}", u_groups)
        self.assertEqual(unbound.classify_path(".github/workflows/ci.yml"), "other")

        # 2. Bound-empty (top_dirs == ()) is distinct from unbound (top_dirs is None)
        bound_zero = GenericRepoProfile(max_top_dirs=0).bind(many_dirs)
        self.assertEqual(bound_zero.top_dirs, ())
        self.assertIsNotNone(bound_zero.top_dirs)
        bz_zones, bz_groups = bound_zero.build_taxonomy(many_dirs)
        _assert_valid_taxonomy(self, many_dirs, bound_zero, bz_zones, bz_groups)
        self.assertEqual(bound_zero.classify_path("dir_00/file_0.py"), "other")
        self.assertEqual(set(bz_groups.keys()), {"other", "root"})

        # 3. Repo with <8 visible dirs + hidden dot-dirs does NOT promote .github/.vscode
        small_with_dots = [
            "README.md",
            "server/main.go",
            "server/api.go",
            "client/ui.ts",
            ".github/workflows/ci.yml",
            ".vscode/settings.json",
        ]
        small_res = resolve_taxonomy(small_with_dots)
        self.assertEqual(small_res.profile.id, "generic_repo")
        self.assertNotIn(".github", small_res.groups)
        self.assertNotIn(".vscode", small_res.groups)
        self.assertEqual(small_res.classify_path(".github/workflows/ci.yml"), "other")
        self.assertEqual(small_res.classify_path(".vscode/settings.json"), "other")
        _assert_valid_taxonomy(
            self, small_with_dots, small_res.profile, small_res.zones, small_res.groups
        )

        # If ALL non-reserved directories are hidden, fall back cleanly to hidden dirs
        only_dots = [".github/workflows/ci.yml", ".config/app.toml", "README.md"]
        dots_res = resolve_taxonomy(only_dots)
        self.assertIn(".github", dots_res.groups)
        self.assertIn(".config", dots_res.groups)
        _assert_valid_taxonomy(self, only_dots, dots_res.profile, dots_res.zones, dots_res.groups)

        # 4. Literal root/ and other/ directories NEVER overwrite reserved "root" / "other" groups
        colliding = (
            ["README.md"]
            + [f"root/r_{i}.py" for i in range(10)]
            + [f"other/o_{i}.py" for i in range(9)]
            + [f"svc_{k}/f_{j}.py" for k in range(9) for j in range(8 - min(k, 7))]
        )
        col_res = resolve_taxonomy(colliding)
        self.assertEqual(col_res.profile.id, "generic_repo")
        _assert_valid_taxonomy(self, colliding, col_res.profile, col_res.zones, col_res.groups)
        self.assertEqual(col_res.classify_path("README.md"), "root")
        self.assertEqual(col_res.classify_path("root/r_0.py"), "dir:root")
        self.assertEqual(col_res.classify_path("other/o_0.py"), "dir:other")
        self.assertEqual(col_res.groups["root"]["label"], "(repo root)")
        self.assertEqual(col_res.groups["root"]["zone"], "docs")
        self.assertEqual(col_res.groups["dir:root"]["label"], "root/")
        self.assertEqual(col_res.groups["dir:root"]["zone"], "primary")
        self.assertEqual(col_res.groups["dir:other"]["label"], "other/")
        self.assertEqual(col_res.groups["dir:other"]["zone"], "primary")
        self.assertIn("other", col_res.groups)
        self.assertEqual(col_res.groups["other"]["zone"], "secondary")

    def test_rust_workspace_stripped_crates_slice_detection_and_classification(self) -> None:
        stripped_non_fdu = [
            "alpha-core/Cargo.toml",
            "alpha-core/src/lib.rs",
            "alpha-cli/Cargo.toml",
            "alpha-cli/src/main.rs",
            "alpha-tests/Cargo.toml",
            "alpha-tests/src/lib.rs",
        ]
        res = resolve_taxonomy(stripped_non_fdu)
        self.assertEqual(res.profile.id, "rust_workspace")
        _assert_valid_taxonomy(self, stripped_non_fdu, res.profile, res.zones, res.groups)
        self.assertEqual(res.classify_path("alpha-core/src/lib.rs"), "crates/alpha-core")
        self.assertEqual(res.classify_path("alpha-cli/src/main.rs"), "crates/alpha-cli")
        self.assertEqual(res.groups["crates/alpha-core"]["zone"], "engine")
        self.assertEqual(res.groups["crates/alpha-cli"]["zone"], "surfaces")
        self.assertEqual(res.groups["crates/alpha-tests"]["zone"], "verify")

        forced = resolve_taxonomy(stripped_non_fdu, profile_id="rust_workspace")
        self.assertEqual(forced.classify_path("alpha-core/src/lib.rs"), "crates/alpha-core")
        self.assertNotEqual(forced.classify_path("alpha-core/src/lib.rs"), "root")

    def test_registry_empty_whitespace_rejection_and_thread_safety(self) -> None:
        empty_reg = ProfileRegistry(register_builtins=False)
        with self.assertRaises(ValueError):
            empty_reg.detect(["a.py"])

        @dataclass(frozen=True)
        class PaddedProfile:
            id: str
            name: str = "Padded"
            description: str = "Padded ID test"

            def detect_score(self, paths: Sequence[str]) -> float:
                _ = paths
                return 0.0

            def classify_path(self, rel_path: str) -> str:
                _ = rel_path
                return "root"

            def build_taxonomy(
                self,
                paths: Sequence[str],
            ) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
                _ = paths
                return (
                    {
                        "docs": ZoneSpec(
                            id="docs", label="Docs", color="#0070b6", rank=0, desc="Docs"
                        ).to_dict()
                    },
                    {
                        "root": GroupSpec(
                            id="root",
                            label="(repo root)",
                            zone="docs",
                            color="#6d767e",
                            tier=0,
                            desc="Root",
                        ).to_dict()
                    },
                )

        reg = ProfileRegistry()
        for bad_id in (" padded", "padded ", " padded ", "padded\n", ""):
            with self.assertRaises(ValueError):
                reg.register(PaddedProfile(id=bad_id))

        # Concurrent register / unregister / detect / resolve_taxonomy must not race
        errors: list[BaseException] = []
        sample_paths = ["Cargo.toml", "crates/demo/src/lib.rs", "docs/guide.md"]

        def writer(worker_idx: int) -> None:
            pid = f"worker_{worker_idx}"
            prof = PaddedProfile(id=pid)
            try:
                for _ in range(40):
                    reg.register(prof, replace=True)
                    reg.unregister(pid)
            except BaseException as exc:  # pragma: no cover - asserted empty below
                errors.append(exc)

        def reader() -> None:
            try:
                for _ in range(80):
                    _ = reg.list_profiles()
                    res = reg.resolve_taxonomy(sample_paths)
                    self.assertEqual(res.profile.id, "rust_workspace")
            except BaseException as exc:  # pragma: no cover - asserted empty below
                errors.append(exc)

        threads = [threading.Thread(target=writer, args=(i,)) for i in range(4)] + [
            threading.Thread(target=reader) for _ in range(4)
        ]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=15)
        self.assertEqual(errors, [], f"Concurrent ProfileRegistry errors: {errors!r}")

    def test_atlas_data_integration_build_all_crates_only_and_missing_paths(self) -> None:
        def _file_node(key: str, name: str, path: str | None, ft: str = "rust") -> dict[str, Any]:
            node: dict[str, Any] = {
                "key": key,
                "kind": "file",
                "name": name,
                "classification": {"file_type": ft, "is_test": False},
                "metrics": {"code_lines": 10},
                "bytes": 120,
            }
            if path is not None:
                node["path"] = path
            return node

        with tempfile.TemporaryDirectory(prefix="vizz-profiles-int-") as tmp:
            tmp_root = Path(tmp)

            # 1. Non-fdu Rust workspace with crates/ dir: both fdu_full & fdu_crates + build_all profile_id
            rust_repo = tmp_root / "alpha-rs"
            (rust_repo / "crates" / "alpha-core" / "src").mkdir(parents=True)
            (rust_repo / "crates" / "alpha-cli" / "src").mkdir(parents=True)
            rust_fixtures = tmp_root / "rust-fixtures"
            rust_fixtures.mkdir()

            full_doc = {
                "nodes": [
                    _file_node("f:cargo", "Cargo.toml", "Cargo.toml", "toml"),
                    _file_node(
                        "f:core_cargo", "Cargo.toml", "crates/alpha-core/Cargo.toml", "toml"
                    ),
                    _file_node("f:core_lib", "lib.rs", "crates/alpha-core/src/lib.rs", "rust"),
                    _file_node("f:cli_main", "main.rs", "crates/alpha-cli/src/main.rs", "rust"),
                    _file_node("f:crates_readme", "README.md", "crates/README.md", "markdown"),
                ],
                "edges": [],
            }
            crates_doc = {
                "nodes": [
                    _file_node("c:core_cargo", "Cargo.toml", "alpha-core/Cargo.toml", "toml"),
                    _file_node("c:core_lib", "lib.rs", "alpha-core/src/lib.rs", "rust"),
                    _file_node("c:cli_cargo", "Cargo.toml", "alpha-cli/Cargo.toml", "toml"),
                    _file_node("c:cli_main", "main.rs", "alpha-cli/src/main.rs", "rust"),
                ],
                "edges": [],
            }
            (rust_fixtures / "fdu-repo.graph.json").write_text(
                json.dumps(full_doc), encoding="utf-8"
            )
            (rust_fixtures / "fdu-crates.graph.json").write_text(
                json.dumps(crates_doc), encoding="utf-8"
            )

            all_auto = atlas_data.build_all(fixtures_dir=rust_fixtures, repo_root=rust_repo)
            self.assertEqual(all_auto["fdu_full"]["profile"], "rust_workspace")
            self.assertEqual(all_auto["fdu_crates"]["profile"], "rust_workspace")
            self.assertEqual(all_auto["lean_full"]["profile"], "lean4_mathlib")
            # Non-fdu crates slice preserves per-crate grouping instead of collapsing to "root"
            crates_by_p = {f["p"]: f for f in all_auto["fdu_crates"]["files"]}
            self.assertEqual(crates_by_p["alpha-core/src/lib.rs"]["g"], "crates/alpha-core")
            self.assertEqual(crates_by_p["alpha-core/src/lib.rs"]["z"], "engine")
            self.assertEqual(crates_by_p["alpha-cli/src/main.rs"]["g"], "crates/alpha-cli")
            self.assertEqual(crates_by_p["alpha-cli/src/main.rs"]["z"], "surfaces")
            # crates/README.md classified as docs, not fake crate
            full_by_p = {f["p"]: f for f in all_auto["fdu_full"]["files"]}
            self.assertEqual(full_by_p["crates/README.md"]["g"], "docs")
            self.assertNotIn("crates/README.md", all_auto["fdu_full"]["groups"])

            # Explicit profile_id override propagates to BOTH fdu_full and fdu_crates
            all_forced = atlas_data.build_all(
                fixtures_dir=rust_fixtures, repo_root=rust_repo, profile_id="generic_repo"
            )
            self.assertEqual(all_forced["fdu_full"]["profile"], "generic_repo")
            self.assertEqual(all_forced["fdu_crates"]["profile"], "generic_repo")

            # Unknown profile_id raises ValueError in build_all
            with self.assertRaises(ValueError):
                atlas_data.build_all(
                    fixtures_dir=rust_fixtures, repo_root=rust_repo, profile_id="no_such_profile"
                )

            # 2. Missing / empty / whitespace "path" nodes must never raise KeyError
            orphan_repo = tmp_root / "orphan-repo"
            orphan_repo.mkdir()
            orphan_fixtures = tmp_root / "orphan-fixtures"
            orphan_fixtures.mkdir()
            orphan_doc = {
                "nodes": [
                    _file_node("o:1", "a.py", "src/a.py", "python"),
                    _file_node("o:2", "orphan.py", None, "python"),
                    _file_node("o:3", "empty_path.py", "", "python"),
                    _file_node("o:4", "ws_path.py", "   ", "python"),
                    _file_node("o:5", "", "", "other"),
                ],
                "edges": [],
            }
            (orphan_fixtures / "fdu-repo.graph.json").write_text(
                json.dumps(orphan_doc), encoding="utf-8"
            )
            orphan_ds = atlas_data.build_fdu_real_dataset(
                "fdu-repo.graph.json",
                "fdu_full",
                "Orphan Fixture",
                is_crates_only=False,
                git_hist={},
                fixtures_dir=orphan_fixtures,
                repo_root=orphan_repo,
            )
            self.assertEqual(len(orphan_ds["files"]), 5)
            for rec in orphan_ds["files"]:
                self.assertIn(rec["g"], orphan_ds["groups"])
                self.assertIn(rec["z"], orphan_ds["zones"])

            # 3. Multi-lang monorepo, Lean 4, and Windows-backslash fdu fixtures
            for fixture_id, expected_profile, sample_nodes in (
                (
                    "mono",
                    "multi_lang_monorepo",
                    [
                        _file_node("m:1", "cli.py", "python/src/cli.py", "python"),
                        _file_node("m:2", "view.js", "typescript/src/view.js", "javascript"),
                        _file_node("m:3", "README.md", "docs/README.md", "markdown"),
                    ],
                ),
                (
                    "lean",
                    "lean4_mathlib",
                    [
                        _file_node("l:1", "lakefile.lean", "lakefile.lean", "lean"),
                        _file_node("l:2", "Basic.lean", "Mathlib/Algebra/Basic.lean", "lean"),
                        _file_node("l:3", "Ring.lean", "Mathlib/Tactic/Ring.lean", "lean"),
                    ],
                ),
                (
                    "win_fdu",
                    "rust_workspace",
                    [
                        _file_node(
                            "w:1", "request.rs", r".\crates\fdu-core\src\query\request.rs", "rust"
                        ),
                        _file_node("w:2", "lib.rs", r"crates\fdu-py\src\lib.rs", "rust"),
                        _file_node("w:3", "guide.md", r"Docs\guide.md", "markdown"),
                    ],
                ),
            ):
                fx_name = f"{fixture_id}.graph.json"
                (orphan_fixtures / fx_name).write_text(
                    json.dumps({"nodes": sample_nodes, "edges": []}), encoding="utf-8"
                )
                ds = atlas_data.build_fdu_real_dataset(
                    fx_name,
                    fixture_id,
                    fixture_id,
                    is_crates_only=False,
                    git_hist={},
                    fixtures_dir=orphan_fixtures,
                    repo_root=orphan_repo,
                )
                self.assertEqual(ds["profile"], expected_profile)
                self.assertTrue(ds["zones"])
                self.assertTrue(ds["groups"])
                for rec in ds["files"]:
                    self.assertIn(rec["g"], ds["groups"])
                    self.assertIn(rec["z"], ds["zones"])
                if fixture_id == "win_fdu":
                    by_p = {f["p"]: f for f in ds["files"]}
                    self.assertEqual(
                        by_p[r".\crates\fdu-core\src\query\request.rs"]["g"], "core/query"
                    )
                    self.assertEqual(by_p[r"crates\fdu-py\src\lib.rs"]["g"], "fdu-py")
                    self.assertEqual(by_p[r"Docs\guide.md"]["g"], "docs")


if __name__ == "__main__":
    unittest.main()
