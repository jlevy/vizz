"""Tests for the plugins/metabrowser-atlas manifest, Python sidekick, and JS runtime."""

from __future__ import annotations

import importlib.util
import json
import os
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
from unittest import mock

from tests.test_atlas import run_node_contract_suite
from vizz import deps, extract_fdu_graph, serve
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
    (repo / ".gitignore").write_text(".env\nsecrets/\nignored_notes/\n*.secret\n", encoding="utf-8")
    (repo / ".env").write_text("API_KEY=supersecret\n", encoding="utf-8")
    (repo / ".env.local").write_text("LOCAL_SECRET=local_env_secret_val\n", encoding="utf-8")
    (repo / "secrets").mkdir(parents=True)
    (repo / "secrets" / "token.txt").write_text("PRIVATE_TOKEN_VALUE\n", encoding="utf-8")
    (repo / "ignored_notes").mkdir(parents=True)
    (repo / "ignored_notes" / "draft.txt").write_text(
        "IGNORED_DRAFT_SECRET_TEXT\n", encoding="utf-8"
    )
    (repo / "private.pem").write_text("PEM_PRIVATE_KEY_MATERIAL\n", encoding="utf-8")
    (repo / "tls.key").write_text("TLS_KEY_MATERIAL\n", encoding="utf-8")
    (repo / "custom.secret").write_text("CUSTOM_GITIGNORED_SECRET\n", encoding="utf-8")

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

    def test_manifest_valid_toml_views_hooks_and_assets_exist(self) -> None:
        manifest_path = PLUGIN_DIR / "plugin.toml"
        self.assertTrue(manifest_path.is_file())
        parsed = tomllib.loads(manifest_path.read_text(encoding="utf-8"))

        plugin_tbl = parsed["plugin"]
        self.assertEqual(plugin_tbl["id"], "vizz-atlas")
        self.assertEqual(plugin_tbl["entry"], "index.js")
        self.assertEqual(plugin_tbl["styles"], "styles.css")
        # Standalone extra_scripts model: must not declare conflicting requires = ["vizdoc"]
        self.assertNotIn("requires", plugin_tbl)
        self.assertEqual(plugin_tbl["extra_scripts"], EXPECTED_EXTRA_SCRIPTS)

        for local_name in ("index.js", "styles.css", "sidekick.py", "README.md"):
            self.assertTrue((PLUGIN_DIR / local_name).is_file(), f"missing {local_name}")

        views = parsed["view"]
        view_pairs = {(v["kind"], v["id"]) for v in views}
        self.assertIn(("directory", "vizz-atlas"), view_pairs)
        self.assertIn(("repository", "vizz-atlas"), view_pairs)
        self.assertIn(("folder", "vizz-atlas"), view_pairs)

        hooks = {h["route"]: h["sidekick"] for h in parsed["data_hook"]}
        hook_methods = {h["route"]: h.get("methods", []) for h in parsed["data_hook"]}
        self.assertEqual(hooks["dataset"], "sidekick:handle_dataset_request")
        self.assertEqual(hooks["file"], "sidekick:handle_file_request")
        self.assertEqual(hooks["deps"], "sidekick:handle_deps_request")
        self.assertEqual(hook_methods["deps"], ["GET"])
        self.assertTrue(callable(getattr(self.sidekick, "handle_dataset_request", None)))
        self.assertTrue(callable(getattr(self.sidekick, "handle_file_request", None)))
        self.assertTrue(callable(getattr(self.sidekick, "handle_deps_request", None)))

        declared = self.sidekick.manifest_assets(PLUGIN_DIR)
        self.assertEqual(declared, EXPECTED_EXTRA_SCRIPTS)

        resolved_paths = self.sidekick.verify_manifest_assets(PLUGIN_DIR, WEB_DIR)
        self.assertEqual([p.name for p in resolved_paths], EXPECTED_EXTRA_SCRIPTS)
        for path in resolved_paths:
            self.assertTrue(path.is_file(), f"missing asset in typescript/src: {path.name}")

    def test_manifest_assets_rejects_traversal_slashes_dotfiles_symlinks_and_missing_entry(
        self,
    ) -> None:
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

        # Missing required 'entry' field must be rejected
        with tempfile.TemporaryDirectory(prefix="vizz-missing-entry-") as tmp:
            pdir = Path(tmp)
            (pdir / "styles.css").write_text("/* empty */\n", encoding="utf-8")
            (pdir / "plugin.toml").write_text(
                '[plugin]\nid = "no-entry"\nstyles = "styles.css"\n',
                encoding="utf-8",
            )
            with self.assertRaises(ValueError):
                self.sidekick.manifest_assets(pdir)

        # Symlinked entry / styles / plugin.toml / external extra_scripts must be rejected
        with tempfile.TemporaryDirectory(prefix="vizz-symlink-manifest-") as tmp:
            base = Path(tmp)
            outside = base / "outside.js"
            outside.write_text("console.log('outside');\n", encoding="utf-8")

            pdir = base / "plugin"
            pdir.mkdir()
            (pdir / "styles.css").write_text("/* ok */\n", encoding="utf-8")
            (pdir / "index.js").symlink_to(outside)
            (pdir / "plugin.toml").write_text(
                '[plugin]\nid = "sym"\nentry = "index.js"\nstyles = "styles.css"\n'
                'extra_scripts = ["vizdoc.js"]\n',
                encoding="utf-8",
            )
            with self.assertRaises(ValueError):
                self.sidekick.manifest_assets(pdir)

            # Replace entry with regular file, symlink styles -> outside
            (pdir / "index.js").unlink()
            (pdir / "index.js").write_text("export default function() {}\n", encoding="utf-8")
            (pdir / "styles.css").unlink()
            (pdir / "styles.css").symlink_to(outside)
            with self.assertRaises(ValueError):
                self.sidekick.manifest_assets(pdir)

            # Replace styles with regular file, symlink external asset in assets_dir -> outside
            (pdir / "styles.css").unlink()
            (pdir / "styles.css").write_text("/* ok */\n", encoding="utf-8")
            assets_dir = base / "assets"
            assets_dir.mkdir()
            (assets_dir / "vizdoc.js").symlink_to(outside)
            with self.assertRaises(ValueError):
                self.sidekick.verify_manifest_assets(pdir, assets_dir)

            # Symlinked plugin.toml -> outside
            outside_toml = base / "outside.toml"
            outside_toml.write_text(
                (pdir / "plugin.toml").read_text(encoding="utf-8"), encoding="utf-8"
            )
            (pdir / "plugin.toml").unlink()
            (pdir / "plugin.toml").symlink_to(outside_toml)
            with self.assertRaises(ValueError):
                self.sidekick.manifest_assets(pdir)

    def _assert_no_secrets_leaked(
        self,
        state: dict[str, Any],
        repo: Path,
    ) -> None:
        payload = state["payload"]
        allowed: frozenset[str] = state["allowed_files"]
        serialized = json.dumps(payload)

        # Client payload must NOT include server-side allowedFiles trust table
        self.assertNotIn("allowedFiles", payload)

        # Required legitimate files are indexed
        self.assertIn("README.md", allowed)
        self.assertIn("src/lib.rs", allowed)
        self.assertIn("src/app.py", allowed)
        self.assertIn("lean/Main.lean", allowed)

        # .gitignore, .git, and sensitive secret patterns must NEVER appear in allowed_files or JSON
        forbidden_entries = (
            ".env",
            ".env.local",
            "secrets/token.txt",
            "ignored_notes/draft.txt",
            "private.pem",
            "tls.key",
            "custom.secret",
            ".git/config",
        )
        for forbidden in forbidden_entries:
            self.assertNotIn(forbidden, allowed, f"secret/ignored path leaked: {forbidden}")

        for secret_val in (
            "supersecret",
            "local_env_secret_val",
            "PRIVATE_TOKEN_VALUE",
            "IGNORED_DRAFT_SECRET_TEXT",
            "PEM_PRIVATE_KEY_MATERIAL",
            "TLS_KEY_MATERIAL",
            "CUSTOM_GITIGNORED_SECRET",
            "ghp_secret",
        ):
            self.assertNotIn(secret_val, serialized, f"secret value leaked into JSON: {secret_val}")

        # Never leak host-specific absolute root paths
        self.assertNotIn(str(repo.resolve()), serialized)

    def test_build_directory_atlas_state_end_to_end_and_leaves_root_clean(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-mb-atlas-e2e-") as tmp:
            repo, _outside = _create_test_repo(Path(tmp))
            before_tree = sorted(str(p.relative_to(repo)) for p in repo.rglob("*"))

            state = self.sidekick.build_directory_atlas_state(repo, use_fdu=True)
            payload = state["payload"]

            # Root directory must never be polluted by temporary fixtures
            after_tree = sorted(str(p.relative_to(repo)) for p in repo.rglob("*"))
            self.assertEqual(after_tree, before_tree)

            self.assertEqual(payload["schema"], "vizz.metabrowser-atlas/1")
            self.assertEqual(payload["root"], repo.name)
            self.assertEqual(
                set(payload["datasets"].keys()), {"fdu_full", "fdu_crates", "lean_full"}
            )
            self.assertGreaterEqual(payload["overview"]["files"], 4)
            self.assertGreater(payload["overview"]["loc"], 0)
            self.assertTrue(len(payload["overview"]["topTypes"]) >= 3)
            self.assertGreater(len(state["synthetic_files"]), 0)

            self._assert_no_secrets_leaked(state, repo)

    def test_fallback_without_fdu_and_silent_native_fallback_exclude_gitignore_and_secrets(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-mb-atlas-nofdu-") as tmp:
            repo, _outside = _create_test_repo(Path(tmp))
            before_entries = sorted(p.name for p in repo.iterdir())

            # 1. Explicit use_fdu=False must still filter .gitignore AND sensitive secrets
            state_nofdu = self.sidekick.build_directory_atlas_state(repo, use_fdu=False)
            self.assertEqual(sorted(p.name for p in repo.iterdir()), before_entries)
            self.assertEqual(state_nofdu["payload"]["meta"]["useFdu"], False)
            self._assert_no_secrets_leaked(state_nofdu, repo)

            # 2. Silent fallback inside extract_all when extract_native_snapshot returns None
            with mock.patch.object(extract_fdu_graph, "extract_native_snapshot", return_value=None):
                state_fallback = self.sidekick.build_directory_atlas_state(repo, use_fdu=True)
            self._assert_no_secrets_leaked(state_fallback, repo)

            # 3. Symlinked .gitignore must fail closed with 403
            (repo / ".gitignore").unlink()
            outside_ignore = Path(tmp) / "outside.gitignore"
            outside_ignore.write_text("*.tmp\n", encoding="utf-8")
            (repo / ".gitignore").symlink_to(outside_ignore)
            with self.assertRaises(self.sidekick.PluginAccessError) as ctx_sym_gi:
                self.sidekick.build_directory_atlas_state(repo, use_fdu=False)
            self.assertEqual(ctx_sym_gi.exception.status, 403)
            self.assertNotIn(str(repo), str(ctx_sym_gi.exception))

    def test_build_directory_atlas_state_redacts_oserror_paths_and_cause(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-mb-atlas-oserr-") as tmp:
            repo, _outside = _create_test_repo(Path(tmp))
            leaked_msg = f"boom reading {repo / 'src' / 'secret_path'}"
            with (
                mock.patch.object(
                    extract_fdu_graph,
                    "extract_all",
                    side_effect=PermissionError(13, leaked_msg, str(repo)),
                ),
                self.assertRaises(self.sidekick.PluginAccessError) as ctx_err,
            ):
                self.sidekick.build_directory_atlas_state(repo, use_fdu=True)
            self.assertEqual(ctx_err.exception.status, 403)
            self.assertNotIn(str(repo), str(ctx_err.exception))
            self.assertIsNone(ctx_err.exception.__cause__)

    def test_sidekick_session_and_data_hooks_serve_repo_and_lean_synthetic_files(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-mb-atlas-session-") as tmp:
            repo, _outside = _create_test_repo(Path(tmp))
            session = self.sidekick.AtlasSidekickSession()

            payload = self.sidekick.handle_dataset_request(repo, use_fdu=True, session=session)
            self.assertNotIn("allowedFiles", payload)
            lean_files = payload["datasets"]["lean_full"]["files"]
            self.assertGreater(len(lean_files), 0)
            first_lean_ck = str(lean_files[0]["ck"])
            self.assertTrue(first_lean_ck.startswith("lean:"))

            # Real repository file served via server-side allowlist
            readme_text = self.sidekick.handle_file_request(repo, "README.md", session=session)
            self.assertIn("Atlas Sample Repo", readme_text)

            # Synthetic lean: file served cleanly via server-side synthetic_files
            lean_text = self.sidekick.handle_file_request(repo, first_lean_ck, session=session)
            self.assertGreater(len(lean_text), 0)

            # Unknown lean: key rejected with 403; NUL-bearing lean: key rejected with 400
            with self.assertRaises(self.sidekick.PluginAccessError) as ctx_lean_403:
                self.sidekick.handle_file_request(
                    repo, "lean:Nonexistent/Module.lean", session=session
                )
            self.assertEqual(ctx_lean_403.exception.status, 403)

            with self.assertRaises(self.sidekick.PluginAccessError) as ctx_lean_400:
                self.sidekick.handle_file_request(repo, "lean:bad\x00path.lean", session=session)
            self.assertEqual(ctx_lean_400.exception.status, 400)

            # max_bytes ceiling enforced on lean: synthetic files too
            with self.assertRaises(self.sidekick.PluginAccessError) as ctx_lean_413:
                self.sidekick.handle_file_request(repo, first_lean_ck, max_bytes=4, session=session)
            self.assertEqual(ctx_lean_413.exception.status, 413)

            # Gitignored secrets remain blocked through handle_file_request
            for secret_path in (
                ".env",
                "secrets/token.txt",
                "ignored_notes/draft.txt",
                ".git/config",
            ):
                with self.assertRaises(self.sidekick.PluginAccessError) as ctx_sec:
                    self.sidekick.handle_file_request(repo, secret_path, session=session)
                self.assertIn(ctx_sec.exception.status, (400, 403))

    def test_read_plugin_file_security_containment_limits_fifo_and_fallback_parity(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-mb-atlas-sec-") as tmp:
            base = Path(tmp)
            repo, outside = _create_test_repo(base)

            # Create boundary-sized files: exact ceiling, ceiling + 1, UTF-8 expansion, >2 MiB
            custom_limit = 1024
            (repo / "exact_1k.txt").write_bytes(b"a" * custom_limit)
            (repo / "over_1k.txt").write_bytes(b"b" * (custom_limit + 1))
            # 4 invalid bytes expand to 4 * 3 = 12 UTF-8 bytes of U+FFFD (> max_bytes=8)
            (repo / "utf8_expand.txt").write_bytes(b"\xff\xff\xff\xff")

            state = self.sidekick.build_directory_atlas_state(repo, use_fdu=True)
            allowed = state["allowed_files"]
            synthetic = state["synthetic_files"]

            # 1. Invalid max_bytes (<= 0, bool, float, str, None) and non-str rel_path -> 400
            for bad_limit in (0, -1, True, False, 10.5, "1024", None):
                with self.assertRaises(self.sidekick.PluginAccessError) as ctx_lim:
                    self.sidekick.read_plugin_file(
                        repo,
                        "README.md",
                        allowed_files=allowed,
                        max_bytes=bad_limit,
                    )
                self.assertEqual(ctx_lim.exception.status, 400)

            for bad_rel in (None, 123, ["README.md"]):
                with self.assertRaises(self.sidekick.PluginAccessError) as ctx_rel:
                    self.sidekick.read_plugin_file(repo, bad_rel, allowed_files=allowed)
                self.assertEqual(ctx_rel.exception.status, 400)

            # 2. Legitimate reads succeed (ASCII, nested, Unicode, invalid UTF-8 replacement, lean:)
            readme = self.sidekick.read_plugin_file(repo, "README.md", allowed_files=allowed)
            self.assertIn("Atlas Sample Repo", readme)

            unicode_doc = self.sidekick.read_plugin_file(repo, "docs/αβγ.md", allowed_files=allowed)
            self.assertIn("Ελληνικά · αβγ", unicode_doc)

            invalid_utf8 = self.sidekick.read_plugin_file(
                repo, "docs/invalid_utf8.txt", allowed_files=allowed
            )
            self.assertIn("\ufffd", invalid_utf8)

            first_lean_key = next(iter(synthetic))
            lean_body = self.sidekick.read_plugin_file(
                repo,
                first_lean_key,
                allowed_files=allowed,
                synthetic_files=synthetic,
            )
            self.assertGreater(len(lean_body), 0)

            # 3. UTF-8 replacement expansion exceeding max_bytes -> 413
            with self.assertRaises(self.sidekick.PluginAccessError) as ctx_exp:
                self.sidekick.read_plugin_file(
                    repo,
                    "utf8_expand.txt",
                    allowed_files=allowed | {"utf8_expand.txt"},
                    max_bytes=8,
                )
            self.assertEqual(ctx_exp.exception.status, 413)

            # 4. Exact byte ceiling succeeds; ceiling + 1 raises 413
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

            # 5. Non-POSIX fallback honors custom max_bytes BOTH smaller and larger than 2 MiB
            with mock.patch.object(serve, "_SUPPORTS_POSIX_DIR_FD", False):
                fb_exact = self.sidekick.read_plugin_file(
                    repo, "exact_1k.txt", allowed_files=allowed, max_bytes=custom_limit
                )
                self.assertEqual(len(fb_exact), custom_limit)
                with self.assertRaises(self.sidekick.PluginAccessError) as ctx_fb_small:
                    self.sidekick.read_plugin_file(
                        repo, "over_1k.txt", allowed_files=allowed, max_bytes=custom_limit
                    )
                self.assertEqual(ctx_fb_small.exception.status, 413)
                # Larger than serve.MAX_FILE_BYTES (2 MiB) succeeds when caller raises max_bytes
                fb_large = self.sidekick.read_plugin_file(
                    repo,
                    "over_2m.txt",
                    allowed_files=allowed | {"over_2m.txt"},
                    max_bytes=self.sidekick.DEFAULT_MAX_FILE_BYTES + 64,
                )
                self.assertEqual(len(fb_large), self.sidekick.DEFAULT_MAX_FILE_BYTES + 1)
                with self.assertRaises(self.sidekick.PluginAccessError) as ctx_fb_link:
                    self.sidekick.read_plugin_file(
                        repo, "escape_link.txt", allowed_files=allowed | {"escape_link.txt"}
                    )
                self.assertEqual(ctx_fb_link.exception.status, 403)

            # 6. Binary file containing NUL bytes -> 415
            with self.assertRaises(self.sidekick.PluginAccessError) as ctx_bin:
                self.sidekick.read_plugin_file(
                    repo, "binary.dat", allowed_files=allowed | {"binary.dat"}
                )
            self.assertEqual(ctx_bin.exception.status, 415)

            # 7. Non-regular file (FIFO) rejected immediately without blocking -> 403
            if hasattr(os, "mkfifo"):
                fifo_path = repo / "named_pipe.fifo"
                os.mkfifo(fifo_path)
                with self.assertRaises(self.sidekick.PluginAccessError) as ctx_fifo:
                    self.sidekick.read_plugin_file(
                        repo, "named_pipe.fifo", allowed_files=allowed | {"named_pipe.fifo"}
                    )
                self.assertEqual(ctx_fifo.exception.status, 403)

            # 8. .git, traversal, absolutes, unindexed, gitignored, symlinks, directories -> blocked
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

            # 9. Post-index deletion -> 404
            (repo / "sub" / "nested.txt").unlink()
            with self.assertRaises(self.sidekick.PluginAccessError) as ctx_del:
                self.sidekick.read_plugin_file(repo, "sub/nested.txt", allowed_files=allowed)
            self.assertEqual(ctx_del.exception.status, 404)

            # 10. Post-index intermediate directory symlink swap (TOCTOU defense) -> 403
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

        run_node_contract_suite(self, "test_metabrowser_atlas_plugin.mjs", min_passes=19)

    def test_build_directory_deps_payload_and_handle_deps_request_multi_ecosystem_offline(
        self,
    ) -> None:
        rev_batteries = "22e7ff97d04609a39a33522f3057e47acc38d8c7"
        rev_cli = "176e4337311004b244d9b1ff6574406153a40960"

        with tempfile.TemporaryDirectory(prefix="vizz-mb-deps-") as tmp:
            base = Path(tmp)
            repo = base / "polyglot-fixture"
            repo.mkdir()
            cache_dir = base / "deps-cache"

            # 1. Python lockfile (uv.lock + pyproject.toml)
            (repo / "pyproject.toml").write_text(
                '[project]\nname = "demo-py"\nversion = "0.1.0"\ndependencies = ["click>=8.1"]\n',
                encoding="utf-8",
            )
            (repo / "uv.lock").write_text(
                """\
version = 1
revision = 5
requires-python = ">=3.12"

[[package]]
name = "demo-py"
version = "0.1.0"
source = { editable = "." }
dependencies = [
    { name = "click" },
]

[[package]]
name = "click"
version = "8.1.8"
source = { registry = "https://pypi.org/simple" }
wheels = [
    { url = "https://files.pythonhosted.org/click-8.1.8-py3-none-any.whl", size = 98188, upload-time = "2024-12-19T14:21:00Z" },
]
""",
                encoding="utf-8",
            )

            # 2. Node lockfile (package.json + package-lock.json v3)
            (repo / "package.json").write_text(
                json.dumps(
                    {
                        "name": "demo-js",
                        "version": "1.0.0",
                        "dependencies": {"picocolors": "^1.1.1"},
                    }
                ),
                encoding="utf-8",
            )
            (repo / "package-lock.json").write_text(
                json.dumps(
                    {
                        "name": "demo-js",
                        "version": "1.0.0",
                        "lockfileVersion": 3,
                        "packages": {
                            "": {
                                "name": "demo-js",
                                "version": "1.0.0",
                                "dependencies": {"picocolors": "^1.1.1"},
                            },
                            "node_modules/picocolors": {
                                "version": "1.1.1",
                                "license": "ISC",
                            },
                        },
                    }
                ),
                encoding="utf-8",
            )

            # 3. Lean 4 lockfile (lake-manifest.json v1.3.0)
            (repo / "lake-manifest.json").write_text(
                json.dumps(
                    {
                        "version": "1.3.0",
                        "packagesDir": ".lake/packages",
                        "name": "demo_lean",
                        "lakeDir": ".lake",
                        "packages": [
                            {
                                "url": "https://github.com/leanprover-community/batteries",
                                "type": "git",
                                "subDir": None,
                                "scope": "leanprover-community",
                                "rev": rev_batteries,
                                "name": "batteries",
                                "manifestFile": "lake-manifest.json",
                                "inputRev": "main",
                                "inherited": False,
                                "configFile": "lakefile.toml",
                            },
                            {
                                "url": "https://github.com/leanprover/lean4-cli",
                                "type": "git",
                                "subDir": None,
                                "scope": "leanprover",
                                "rev": rev_cli,
                                "name": "Cli",
                                "manifestFile": "lake-manifest.json",
                                "inputRev": "main",
                                "inherited": True,
                                "configFile": "lakefile.toml",
                            },
                        ],
                    }
                ),
                encoding="utf-8",
            )

            # Verify both build_directory_deps_payload and handle_deps_request stay strictly offline
            real_extract = deps.extract_deps
            captured_opts: list[deps.DepsOptions] = []

            def _spy_extract(
                repo_root: Path,
                *,
                options: deps.DepsOptions | None = None,
                **kwargs: Any,
            ) -> deps.DepsGraph:
                if options is not None:
                    captured_opts.append(options)
                return real_extract(repo_root, options=options, **kwargs)

            with mock.patch.object(deps, "extract_deps", side_effect=_spy_extract):
                payload = self.sidekick.build_directory_deps_payload(repo, cache_dir=cache_dir)
                hook_payload = self.sidekick.handle_deps_request(repo, cache_dir=cache_dir)

            self.assertEqual(len(captured_opts), 2)
            for opt in captured_opts:
                self.assertTrue(opt.offline)
                self.assertFalse(opt.use_cargo_metadata)
                self.assertFalse(opt.use_local_git)
                self.assertEqual(opt.cool_off_days, 14)

            for result in (payload, hook_payload):
                self.assertEqual(result["schema"], "vizz.deps/1")
                self.assertEqual(result["repoName"], repo.name)
                self.assertEqual(set(result["ecosystems"]), {"lean", "npm", "pypi"})
                self.assertEqual(
                    set(result["lockfiles"]),
                    {"lake-manifest.json", "package-lock.json", "uv.lock"},
                )
                enrich_stats = result["metrics"]["enrichmentStats"]
                self.assertEqual(enrich_stats["httpRequests"], 0)
                self.assertTrue(enrich_stats["offline"])

                nodes = result["nodes"]
                self.assertIn("pkg:pypi/click@8.1.8", nodes)
                self.assertIn("pkg:npm/picocolors@1.1.1", nodes)
                self.assertIn(f"pkg:github/leanprover-community/batteries@{rev_batteries}", nodes)
                self.assertIn(f"pkg:github/leanprover/lean4-cli@{rev_cli}", nodes)
                self.assertGreaterEqual(len(result["edges"]), 3)

                serialized = json.dumps(result)
                self.assertNotIn(str(repo), serialized)
                self.assertNotIn(str(repo.resolve()), serialized)
                self.assertNotIn(str(cache_dir), serialized)
                self.assertNotIn(str(cache_dir.resolve()), serialized)

            # Verify warning sanitization strips host absolute paths without mangling URLs/rel paths
            slash = "/"
            fake_host_home = f"{slash}Users{slash}alice{slash}private{slash}Cargo.lock"
            fake_graph = deps.DepsGraph(
                generated_at="2026-12-31T00:00:00Z",
                repo_name=repo.name,
                warnings=[
                    f"Failed to parse {repo.resolve() / 'sub' / 'uv.lock'}: permission denied",
                    f"Cache write skipped at {cache_dir / 'v1' / 'entry.json'}",
                    f"External error at {fake_host_home} (see https://example.com/var/docs)",
                ],
                metrics={
                    "enrichmentStats": {
                        "httpRequests": 0,
                        "offline": True,
                        "warnings": [f"Offline warning in {repo.resolve()}"],
                    }
                },
            )
            with mock.patch.object(deps, "extract_deps", return_value=fake_graph):
                sanitized = self.sidekick.build_directory_deps_payload(repo, cache_dir=cache_dir)

            sanitized_json = json.dumps(sanitized)
            self.assertNotIn(str(repo), sanitized_json)
            self.assertNotIn(str(repo.resolve()), sanitized_json)
            self.assertNotIn(str(cache_dir), sanitized_json)
            self.assertNotIn(fake_host_home, sanitized_json)
            self.assertIn("sub/uv.lock", sanitized["warnings"][0])
            self.assertIn("<cache>/v1/entry.json", sanitized["warnings"][1])
            self.assertIn("https://example.com/var/docs", sanitized["warnings"][2])
            self.assertIn("<root>", sanitized["metrics"]["enrichmentStats"]["warnings"][0])

    def test_build_directory_deps_payload_empty_directory(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-mb-deps-empty-") as tmp:
            base = Path(tmp)
            empty_dir = base / "empty-project"
            empty_dir.mkdir()
            cache_dir = base / "deps-cache"

            for result in (
                self.sidekick.build_directory_deps_payload(empty_dir, cache_dir=cache_dir),
                self.sidekick.handle_deps_request(empty_dir, cache_dir=cache_dir),
            ):
                self.assertEqual(result["schema"], "vizz.deps/1")
                self.assertEqual(result["nodes"], {})
                self.assertEqual(result["edges"], [])
                self.assertEqual(result["lockfiles"], [])
                self.assertEqual(result["ecosystems"], [])
                self.assertEqual(result["metrics"]["enrichmentStats"]["httpRequests"], 0)
                self.assertTrue(result["metrics"]["enrichmentStats"]["offline"])

    def test_build_directory_deps_payload_invalid_paths_and_errors_redact_host_paths(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-mb-deps-invalid-") as tmp:
            base = Path(tmp)
            missing = base / "does-not-exist-secret-dir"
            not_a_dir = base / "plain-file.txt"
            not_a_dir.write_text("hello\n", encoding="utf-8")
            valid_dir = base / "valid-dir"
            valid_dir.mkdir()

            # Non-existent path -> PluginAccessError (404), no host paths leaked
            for fn in (
                self.sidekick.build_directory_deps_payload,
                self.sidekick.handle_deps_request,
            ):
                with self.assertRaises(self.sidekick.PluginAccessError) as ctx_missing:
                    fn(missing)
                self.assertEqual(ctx_missing.exception.status, 404)
                self.assertNotIn(str(base), str(ctx_missing.exception))
                self.assertNotIn(missing.name, str(ctx_missing.exception))
                self.assertIsNone(ctx_missing.exception.__cause__)

                # Non-directory path -> PluginAccessError (400), no host paths leaked
                with self.assertRaises(self.sidekick.PluginAccessError) as ctx_file:
                    fn(not_a_dir)
                self.assertEqual(ctx_file.exception.status, 400)
                self.assertNotIn(str(base), str(ctx_file.exception))
                self.assertNotIn(not_a_dir.name, str(ctx_file.exception))

            # Invalid cool_off_days -> PluginAccessError (400)
            for bad_days in (-1, True):
                with self.assertRaises(self.sidekick.PluginAccessError) as ctx_days:
                    self.sidekick.build_directory_deps_payload(valid_dir, cool_off_days=bad_days)
                self.assertEqual(ctx_days.exception.status, 400)

            # PermissionError inside deps.extract_deps -> PluginAccessError (403) without host path
            leaked_msg = f"cannot read {valid_dir / 'uv.lock'}"
            with (
                mock.patch.object(
                    deps,
                    "extract_deps",
                    side_effect=PermissionError(13, leaked_msg, str(valid_dir)),
                ),
                self.assertRaises(self.sidekick.PluginAccessError) as ctx_perm,
            ):
                self.sidekick.build_directory_deps_payload(valid_dir)
            self.assertEqual(ctx_perm.exception.status, 403)
            self.assertNotIn(str(valid_dir), str(ctx_perm.exception))
            self.assertIsNone(ctx_perm.exception.__cause__)

            # RecursionError / NotImplementedError -> path-free PluginAccessError (400)
            for exc_obj in (
                RecursionError(
                    f"maximum recursion depth exceeded in {valid_dir / 'pnpm-lock.yaml'}"
                ),
                NotImplementedError(f"Non-relative patterns are unsupported: {valid_dir}"),
            ):
                with (
                    mock.patch.object(deps, "extract_deps", side_effect=exc_obj),
                    self.assertRaises(self.sidekick.PluginAccessError) as ctx_parse,
                ):
                    self.sidekick.build_directory_deps_payload(valid_dir)
                self.assertEqual(ctx_parse.exception.status, 400)
                self.assertNotIn(str(valid_dir), str(ctx_parse.exception))
                self.assertIsNone(ctx_parse.exception.__cause__)

    def test_build_directory_deps_payload_redacts_env_cache_dir_and_windows_slash_paths(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-mb-deps-redact-") as tmp:
            base = Path(tmp)
            repo = base / "redact-repo"
            repo.mkdir()
            custom_cache = "/custom_mount/secret_cache/vizz_deps"
            win_fwd = "C:/secret/dir/file.lock"
            win_back = r"D:\secret\dir\Cargo.lock"

            fake_graph = deps.DepsGraph(
                generated_at="2026-12-31T00:00:00Z",
                repo_name=repo.name,
                warnings=[
                    f"Cache entry missing at {custom_cache}/v1/entry.json",
                    f"Failed reading {win_fwd} and {win_back} (docs: https://example.com/var/docs)",
                ],
                metrics={
                    "enrichmentStats": {
                        "httpRequests": 0,
                        "offline": True,
                        "warnings": [f"Stale cache root {custom_cache}"],
                    }
                },
            )
            with (
                mock.patch.dict(os.environ, {"VIZZ_DEPS_CACHE_DIR": custom_cache}, clear=False),
                mock.patch.object(deps, "extract_deps", return_value=fake_graph),
            ):
                sanitized = self.sidekick.build_directory_deps_payload(repo, cache_dir=None)

            serialized = json.dumps(sanitized)
            self.assertNotIn(custom_cache, serialized)
            self.assertNotIn(win_fwd, serialized)
            self.assertNotIn(win_back, serialized)
            self.assertIn("<cache>/v1/entry.json", sanitized["warnings"][0])
            self.assertIn("<path>", sanitized["warnings"][1])
            self.assertIn("https://example.com/var/docs", sanitized["warnings"][1])
            self.assertEqual(
                sanitized["metrics"]["enrichmentStats"]["warnings"],
                ["Stale cache root <cache>"],
            )

    def test_build_directory_deps_payload_succeeds_under_readonly_cache_parent(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-mb-deps-ro-cache-") as tmp:
            base = Path(tmp)
            repo = base / "ro-repo"
            repo.mkdir()
            (repo / "package.json").write_text(
                json.dumps(
                    {"name": "ro-demo", "version": "1.0.0", "dependencies": {"ms": "^2.1.3"}}
                ),
                encoding="utf-8",
            )
            (repo / "package-lock.json").write_text(
                json.dumps(
                    {
                        "name": "ro-demo",
                        "version": "1.0.0",
                        "lockfileVersion": 3,
                        "packages": {
                            "": {
                                "name": "ro-demo",
                                "version": "1.0.0",
                                "dependencies": {"ms": "^2.1.3"},
                            },
                            "node_modules/ms": {"version": "2.1.3", "license": "MIT"},
                        },
                    }
                ),
                encoding="utf-8",
            )
            ro_parent = base / "readonly-parent"
            ro_parent.mkdir()
            ro_cache = ro_parent / "vizz_deps"
            ro_parent.chmod(0o555)
            try:
                payload = self.sidekick.handle_deps_request(repo, cache_dir=ro_cache)
            finally:
                ro_parent.chmod(0o755)

            self.assertEqual(payload["schema"], "vizz.deps/1")
            self.assertIn("pkg:npm/ms@2.1.3", payload["nodes"])
            self.assertEqual(payload["metrics"]["enrichmentStats"]["httpRequests"], 0)
            self.assertTrue(payload["metrics"]["enrichmentStats"]["offline"])
            self.assertFalse(
                ro_cache.exists(), "offline sidekick must not create cache dirs on disk"
            )


if __name__ == "__main__":
    unittest.main()
