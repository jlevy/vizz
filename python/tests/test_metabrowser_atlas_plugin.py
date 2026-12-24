"""Tests for the plugins/metabrowser-atlas manifest, Python sidekick, and JS runtime."""

from __future__ import annotations

import importlib.util
import json
import re
import shutil
import subprocess
import sys
import tempfile
import tomllib
import unittest
from pathlib import Path
from types import ModuleType
from typing import Any

from tests.test_atlas import run_node_contract_suite
from vizz._assets import web_dir

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[1]
PLUGIN_DIR = REPO_ROOT / "plugins" / "metabrowser-atlas"
WEB_DIR = web_dir()

EXPECTED_EXTRA_SCRIPTS = [
    "vizdoc.js",
    "viz_canvas.js",
    "tooltip_dock.js",
    "canvas_motion.js",
    "atlas_shell.js",
    "code_river.js",
]

REQUIRED_DOC_FOOTER = (
    "<!-- This document follows common-doc-guidelines.md.\n"
    "See github.com/jlevy/practical-prose and review guidelines before editing.\n"
    "-->"
)


def _load_sidekick_module() -> ModuleType:
    """Import plugins/metabrowser-atlas/sidekick.py directly by file path."""
    sidekick_path = PLUGIN_DIR / "sidekick.py"
    spec = importlib.util.spec_from_file_location("metabrowser_atlas_sidekick", sidekick_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load sidekick spec from {sidekick_path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def _create_test_repo(base: Path) -> tuple[Path, Path]:
    """Create a multi-language temporary repository alongside an outside secret file."""
    outside = base / "outside-secret.txt"
    outside.write_text("TOP_SECRET_OUTSIDE_REPO\n", encoding="utf-8")

    repo = base / "atlas-sample-repo"
    (repo / "src").mkdir(parents=True)
    (repo / "docs").mkdir(parents=True)
    (repo / "lean").mkdir(parents=True)
    (repo / "sub").mkdir(parents=True)
    (repo / ".git").mkdir(parents=True)
    (repo / ".git" / "config").write_text(
        '[remote "origin"]\n\turl = https://token:ghp_secret@example.com/repo.git\n',
        encoding="utf-8",
    )
    (repo / ".gitignore").write_text(".env\nsecrets/\n", encoding="utf-8")
    (repo / ".env").write_text("API_KEY=supersecret\n", encoding="utf-8")
    (repo / "secrets").mkdir(parents=True)
    (repo / "secrets" / "token.txt").write_text("PRIVATE_TOKEN_VALUE\n", encoding="utf-8")

    (repo / "README.md").write_text(
        "# Atlas Sample Repo\n\nOverview of Rust, Python, and Lean 4 modules.\n",
        encoding="utf-8",
    )
    (repo / "src" / "lib.rs").write_text(
        "pub struct Engine {\n    pub count: usize,\n}\n\n"
        "pub fn compute(n: usize) -> usize {\n    n + 1\n}\n",
        encoding="utf-8",
    )
    (repo / "src" / "app.py").write_text(
        '"""Sample Python module."""\n\ndef run_check(value: int) -> int:\n    return value * 2\n',
        encoding="utf-8",
    )
    (repo / "lean" / "Main.lean").write_text(
        "theorem demo_truth : True := by\n  trivial\n",
        encoding="utf-8",
    )
    (repo / "docs" / "αβγ.md").write_text(
        "# Ελληνικά · αβγ\n\nUTF-8 documentation fixture.\n",
        encoding="utf-8",
    )
    (repo / "docs" / "invalid_utf8.txt").write_bytes(b"prefix \xff\xfe suffix\n")
    (repo / "sub" / "nested.txt").write_text("nested fixture content\n", encoding="utf-8")
    (repo / "binary.dat").write_bytes(b"\x89PNG\r\n\x1a\n\x00\x01\x02payload")
    (repo / "escape_link.txt").symlink_to(outside)
    (repo / "internal_link.md").symlink_to(repo / "README.md")
    return repo, outside


class TestMetabrowserAtlasPlugin(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.sidekick = _load_sidekick_module()

    def test_manifest_valid_toml_views_and_assets_exist(self) -> None:
        manifest_path = PLUGIN_DIR / "plugin.toml"
        self.assertTrue(manifest_path.is_file())
        parsed = tomllib.loads(manifest_path.read_text(encoding="utf-8"))

        plugin_tbl = parsed["plugin"]
        self.assertEqual(plugin_tbl["id"], "vizz-atlas")
        self.assertEqual(plugin_tbl["entry"], "index.js")
        self.assertEqual(plugin_tbl["styles"], "styles.css")
        self.assertEqual(plugin_tbl["requires"], ["vizdoc"])
        self.assertEqual(plugin_tbl["extra_scripts"], EXPECTED_EXTRA_SCRIPTS)

        for local_name in ("index.js", "styles.css", "sidekick.py", "README.md"):
            self.assertTrue((PLUGIN_DIR / local_name).is_file(), f"missing {local_name}")

        views = parsed["view"]
        view_pairs = {(v["kind"], v["id"]) for v in views}
        self.assertIn(("directory", "vizz-atlas"), view_pairs)
        self.assertIn(("repository", "vizz-atlas"), view_pairs)
        self.assertIn(("folder", "vizz-atlas"), view_pairs)

        declared = self.sidekick.manifest_assets(PLUGIN_DIR)
        self.assertEqual(declared, EXPECTED_EXTRA_SCRIPTS)

        resolved_paths = self.sidekick.verify_manifest_assets(PLUGIN_DIR, WEB_DIR)
        self.assertEqual([p.name for p in resolved_paths], EXPECTED_EXTRA_SCRIPTS)
        for path in resolved_paths:
            self.assertTrue(path.is_file(), f"missing asset in typescript/src: {path.name}")

    def test_manifest_assets_rejects_traversal_slashes_dotfiles_and_duplicates(self) -> None:
        bad_lists: list[list[str]] = [
            ["../vizdoc.js"],
            ["sub/vizdoc.js"],
            ["sub\\vizdoc.js"],
            [".hidden.js"],
            ["vizdoc.js", "vizdoc.js"],
        ]
        for bad_scripts in bad_lists:
            with tempfile.TemporaryDirectory(prefix="vizz-bad-manifest-") as tmp:
                pdir = Path(tmp)
                (pdir / "index.js").write_text("export default function() {}\n", encoding="utf-8")
                (pdir / "styles.css").write_text("/* empty */\n", encoding="utf-8")
                scripts_toml = json.dumps(bad_scripts)
                (pdir / "plugin.toml").write_text(
                    '[plugin]\nid = "bad"\nentry = "index.js"\nstyles = "styles.css"\n'
                    f"extra_scripts = {scripts_toml}\n",
                    encoding="utf-8",
                )
                with self.assertRaises(ValueError):
                    self.sidekick.manifest_assets(pdir)

        with tempfile.TemporaryDirectory(prefix="vizz-bad-manifest-type-") as tmp:
            pdir = Path(tmp)
            (pdir / "index.js").write_text("export default function() {}\n", encoding="utf-8")
            (pdir / "styles.css").write_text("/* empty */\n", encoding="utf-8")
            (pdir / "plugin.toml").write_text(
                '[plugin]\nid = "bad"\nentry = "index.js"\nstyles = "styles.css"\n'
                "extra_scripts = [123]\n",
                encoding="utf-8",
            )
            with self.assertRaises(TypeError):
                self.sidekick.manifest_assets(pdir)

    def test_build_directory_atlas_payload_end_to_end_and_leaves_root_clean(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-mb-atlas-e2e-") as tmp:
            repo, _outside = _create_test_repo(Path(tmp))
            before_tree = sorted(str(p.relative_to(repo)) for p in repo.rglob("*"))

            payload: dict[str, Any] = self.sidekick.build_directory_atlas_payload(
                repo, use_fdu=True
            )

            # Root directory must never be polluted by temporary fixtures
            after_tree = sorted(str(p.relative_to(repo)) for p in repo.rglob("*"))
            self.assertEqual(after_tree, before_tree)

            serialized = json.dumps(payload)
            self.assertEqual(payload["schema"], "vizz.metabrowser-atlas/1")
            self.assertEqual(payload["root"], repo.name)
            self.assertEqual(
                set(payload["datasets"].keys()), {"fdu_full", "fdu_crates", "lean_full"}
            )
            self.assertGreaterEqual(payload["overview"]["files"], 4)
            self.assertGreater(payload["overview"]["loc"], 0)
            self.assertTrue(len(payload["overview"]["topTypes"]) >= 3)

            allowed = frozenset(payload["allowedFiles"])
            self.assertIn("README.md", allowed)
            self.assertIn("src/lib.rs", allowed)
            self.assertIn("src/app.py", allowed)
            self.assertIn("lean/Main.lean", allowed)

            # .gitignore and .git secrets must never enter allowedFiles or serialized payload
            self.assertNotIn(".env", allowed)
            self.assertNotIn("secrets/token.txt", allowed)
            self.assertNotIn(".git/config", allowed)
            self.assertNotIn("supersecret", serialized)
            self.assertNotIn("PRIVATE_TOKEN_VALUE", serialized)
            self.assertNotIn("ghp_secret", serialized)

            # Never leak host-specific absolute root paths
            self.assertNotIn(str(repo.resolve()), serialized)

    def test_build_directory_atlas_payload_fallback_without_fdu(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-mb-atlas-nofdu-") as tmp:
            repo, _outside = _create_test_repo(Path(tmp))
            before_entries = sorted(p.name for p in repo.iterdir())
            payload = self.sidekick.build_directory_atlas_payload(repo, use_fdu=False)
            self.assertEqual(sorted(p.name for p in repo.iterdir()), before_entries)
            self.assertEqual(payload["meta"]["useFdu"], False)
            self.assertIn("src/lib.rs", payload["allowedFiles"])
            self.assertIn("src/app.py", payload["allowedFiles"])

    def test_read_plugin_file_security_containment_and_limits(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-mb-atlas-sec-") as tmp:
            base = Path(tmp)
            repo, outside = _create_test_repo(base)

            # Create boundary-sized files: exact 2 MiB limit + custom smaller ceiling test
            custom_limit = 1024
            (repo / "exact_1k.txt").write_bytes(b"a" * custom_limit)
            (repo / "over_1k.txt").write_bytes(b"b" * (custom_limit + 1))

            payload = self.sidekick.build_directory_atlas_payload(repo, use_fdu=True)
            allowed = frozenset(payload["allowedFiles"])

            # 1. Legitimate reads succeed (ASCII, nested, Unicode, invalid UTF-8 replacement)
            readme = self.sidekick.read_plugin_file(repo, "README.md", allowed_files=allowed)
            self.assertIn("Atlas Sample Repo", readme)

            unicode_doc = self.sidekick.read_plugin_file(repo, "docs/αβγ.md", allowed_files=allowed)
            self.assertIn("Ελληνικά · αβγ", unicode_doc)

            invalid_utf8 = self.sidekick.read_plugin_file(
                repo, "docs/invalid_utf8.txt", allowed_files=allowed
            )
            self.assertIn("\ufffd", invalid_utf8)

            # Exact byte ceiling succeeds; ceiling + 1 raises 413
            exact_body = self.sidekick.read_plugin_file(
                repo, "exact_1k.txt", allowed_files=allowed, max_bytes=custom_limit
            )
            self.assertEqual(len(exact_body), custom_limit)

            with self.assertRaises(self.sidekick.PluginAccessError) as ctx_big:
                self.sidekick.read_plugin_file(
                    repo, "over_1k.txt", allowed_files=allowed, max_bytes=custom_limit
                )
            self.assertEqual(ctx_big.exception.status, 413)

            # Default 2 MiB ceiling rejects > 2 MiB file
            over_2m = repo / "over_2m.txt"
            over_2m.write_bytes(b"z" * (self.sidekick.DEFAULT_MAX_FILE_BYTES + 1))
            with self.assertRaises(self.sidekick.PluginAccessError) as ctx_2m:
                self.sidekick.read_plugin_file(
                    repo,
                    "over_2m.txt",
                    allowed_files=allowed | {"over_2m.txt"},
                )
            self.assertEqual(ctx_2m.exception.status, 413)

            # 2. Binary file containing NUL bytes -> 415
            with self.assertRaises(self.sidekick.PluginAccessError) as ctx_bin:
                self.sidekick.read_plugin_file(
                    repo, "binary.dat", allowed_files=allowed | {"binary.dat"}
                )
            self.assertEqual(ctx_bin.exception.status, 415)

            # 3. .git, traversal, absolutes, unindexed, gitignored, symlinks, directories -> blocked
            forbidden_paths = [
                "",
                "README.md\x00.txt",
                ".git/config",
                ".GIT/config",
                "sub/.git/HEAD",
                "../outside-secret.txt",
                "src/../../outside-secret.txt",
                "/etc/passwd",
                str(outside),
                "src\\app.py",
                "./README.md",
                "sub//nested.txt",
                ".env",
                "secrets/token.txt",
                "unindexed_new.txt",
                "src",
            ]
            for bad in forbidden_paths:
                with self.assertRaises(self.sidekick.PluginAccessError) as ctx_err:
                    self.sidekick.read_plugin_file(repo, bad, allowed_files=allowed)
                self.assertIn(ctx_err.exception.status, (400, 403))
                self.assertNotIn(str(repo), str(ctx_err.exception))
                self.assertNotIn("TOP_SECRET_OUTSIDE_REPO", str(ctx_err.exception))

            # Even if a symlink name were explicitly in allowed_files, O_NOFOLLOW blocks it
            for link_name in ("escape_link.txt", "internal_link.md"):
                with self.assertRaises(self.sidekick.PluginAccessError) as ctx_link:
                    self.sidekick.read_plugin_file(
                        repo, link_name, allowed_files=allowed | {link_name}
                    )
                self.assertEqual(ctx_link.exception.status, 403)

            # 4. Post-index deletion -> 404
            (repo / "sub" / "nested.txt").unlink()
            with self.assertRaises(self.sidekick.PluginAccessError) as ctx_del:
                self.sidekick.read_plugin_file(repo, "sub/nested.txt", allowed_files=allowed)
            self.assertEqual(ctx_del.exception.status, 404)

            # 5. Post-index intermediate directory symlink swap (TOCTOU defense) -> 403
            outside_dir = base / "outside-dir"
            outside_dir.mkdir()
            (outside_dir / "nested.txt").write_text("TOP_SECRET_OUTSIDE_REPO\n", encoding="utf-8")
            (repo / "sub").rmdir()
            (repo / "sub").symlink_to(outside_dir)
            with self.assertRaises(self.sidekick.PluginAccessError) as ctx_toctou:
                self.sidekick.read_plugin_file(repo, "sub/nested.txt", allowed_files=allowed)
            self.assertEqual(ctx_toctou.exception.status, 403)
            self.assertNotIn("TOP_SECRET_OUTSIDE_REPO", str(ctx_toctou.exception))

    def test_plugin_docs_and_registry_readme(self) -> None:
        plugins_readme = (REPO_ROOT / "plugins" / "README.md").read_text(encoding="utf-8")
        self.assertIn("[metabrowser-atlas](metabrowser-atlas/README.md)", plugins_readme)
        self.assertNotIn("*(planned)*", plugins_readme)
        self.assertTrue(plugins_readme.rstrip().endswith(REQUIRED_DOC_FOOTER))

        atlas_readme = (PLUGIN_DIR / "README.md").read_text(encoding="utf-8")
        self.assertTrue(atlas_readme.rstrip().endswith(REQUIRED_DOC_FOOTER))
        self.assertIsNone(re.search(r"/(?:Users|home|Volumes)/", atlas_readme))

    def test_node_syntax_check_and_contract_suite(self) -> None:
        node = shutil.which("node")
        self.assertIsNotNone(node, "node must be installed to validate plugin JavaScript")
        assert node is not None
        for js_path in (
            PLUGIN_DIR / "index.js",
            REPO_ROOT / "typescript" / "tests" / "test_metabrowser_atlas_plugin.mjs",
        ):
            chk = subprocess.run(
                [node, "--check", str(js_path)],
                capture_output=True,
                text=True,
                check=False,
                timeout=30,
            )
            self.assertEqual(chk.returncode, 0, f"node --check failed on {js_path}:\n{chk.stderr}")

        run_node_contract_suite(self, "test_metabrowser_atlas_plugin.mjs", min_passes=13)


if __name__ == "__main__":
    unittest.main()
