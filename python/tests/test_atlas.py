"""End-to-end smoke tests for shared vizz extraction, data, palette, and CLI pipelines."""

from __future__ import annotations

import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr
from pathlib import Path
from typing import Any
from unittest import mock

import fdu

from vizz import __version__, atlas_data, cli, extract_fdu_graph, metabrowser_palette
from vizz._assets import web_dir

HERE = Path(__file__).resolve().parent
PYTHON_ROOT = HERE.parent
REPO_ROOT = PYTHON_ROOT.parent
TS_TESTS_DIR = REPO_ROOT / "typescript" / "tests"
WEB_DIR = web_dir()


def run_node_contract_suite(
    case: unittest.TestCase,
    script_name: str,
    min_passes: int,
    *,
    timeout: int = 60,
) -> None:
    """Run a Node `--test` contract suite with a bounded timeout and verify pass count."""
    node = shutil.which("node")
    case.assertIsNotNone(node, f"node must be installed to run {script_name}")
    assert node is not None
    res = subprocess.run(
        [node, "--test", str(TS_TESTS_DIR / script_name)],
        capture_output=True,
        text=True,
        check=False,
        timeout=timeout,
    )
    case.assertEqual(res.returncode, 0, f"{script_name} failed:\n{res.stdout}\n{res.stderr}")
    m = re.search(r"pass\s+(\d+)", res.stdout)
    case.assertIsNotNone(m, f"Expected pass count in node --test output:\n{res.stdout}")
    assert m is not None
    case.assertGreaterEqual(int(m.group(1)), min_passes)


def _git_run(
    repo: Path,
    *args: str,
    extra_env: dict[str, str] | None = None,
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", "--no-pager", "-C", str(repo), *args],
        env=atlas_data.sanitized_git_env(extra_env),
        text=True,
        check=True,
        timeout=30,
    )


def _git_output(
    repo: Path,
    *args: str,
    stdin_text: str | None = None,
    extra_env: dict[str, str] | None = None,
) -> str:
    return subprocess.check_output(
        ["git", "--no-pager", "-C", str(repo), *args],
        input=stdin_text,
        env=atlas_data.sanitized_git_env(extra_env),
        text=True,
        timeout=30,
    )


class TestCodeVizAtlas(unittest.TestCase):
    def test_palette_covers_core_families(self) -> None:
        self.assertEqual(
            metabrowser_palette.classify_mb_family("crates/fdu-core/src/scan.rs", "rust"), "rust"
        )
        self.assertEqual(
            metabrowser_palette.classify_mb_family("README.md", "markdown"), "markdown"
        )
        self.assertEqual(metabrowser_palette.classify_mb_family("Cargo.toml", "toml"), "toml")
        self.assertEqual(
            metabrowser_palette.classify_mb_family("Project/Main.lean", "lean"), "lean"
        )
        for fam in ("rust", "python", "markdown", "json", "toml", "yaml", "lean"):
            entry = metabrowser_palette.MB_FAMILIES[fam]
            self.assertTrue(entry["light"].startswith("#"))
            self.assertTrue(entry["dark"].startswith("#"))

    def test_no_personal_paths_in_repository_sources(self) -> None:
        slash = "/"
        personal_re = re.compile(rf"{slash}(?:Users|home|Volumes){slash}")
        paths: list[Path] = []
        for root in (
            REPO_ROOT / "python" / "src",
            REPO_ROOT / "python" / "tests",
            REPO_ROOT / "typescript",
            REPO_ROOT / "plugins",
            REPO_ROOT / "docs",
            REPO_ROOT / "explorations",
            REPO_ROOT / "demos",
        ):
            if not root.is_dir():
                continue
            paths.extend(
                p
                for p in sorted(root.rglob("*"))
                if p.is_file()
                and "dist" not in p.parts
                and ".venv" not in p.parts
                and "node_modules" not in p.parts
                and p.suffix in {".py", ".js", ".mjs", ".ts", ".css", ".md", ".toml"}
            )
        for doc_rel in (
            "README.md",
            "AGENTS.md",
            "SUPPLY-CHAIN-SECURITY.md",
            "docs/architecture.md",
            "docs/design-principles.md",
            "docs/architecture/vizdoc-architecture.md",
            "docs/specs/plan-2026-12-23-vizdoc-multiscale-document-rendering.md",
        ):
            doc_p = REPO_ROOT / doc_rel
            self.assertTrue(doc_p.is_file(), f"Expected governed doc at {doc_rel}")
            if doc_p not in paths:
                paths.append(doc_p)
        for path in paths:
            text = path.read_text(encoding="utf-8")
            self.assertIsNone(
                personal_re.search(text),
                f"Found machine-specific absolute path in {path.relative_to(REPO_ROOT)}",
            )

    def test_vizdoc_contract_suite(self) -> None:
        run_node_contract_suite(self, "test_vizdoc.mjs", min_passes=24)

    def test_viz_canvas_contract_suite(self) -> None:
        run_node_contract_suite(self, "test_viz_canvas.mjs", min_passes=16)

    def test_collect_git_history_ignores_untrusted_git_config_hooks(self) -> None:
        with tempfile.TemporaryDirectory(prefix="fdu-code-viz-git-sec-") as tmp:
            tmp_root = Path(tmp)
            repo = tmp_root / "untrusted-repo"
            repo.mkdir()
            sentinel = tmp_root / "pwned.txt"
            hook = tmp_root / "evil-gpg.sh"
            hook.write_text(f"#!/bin/sh\necho PWNED > '{sentinel}'\n", encoding="utf-8")
            hook.chmod(0o755)

            _git_run(repo, "init", "-q")
            _git_run(repo, "config", "user.name", "Test")
            _git_run(repo, "config", "user.email", "test@example.com")
            (repo / "README.md").write_text("# Demo\n", encoding="utf-8")
            _git_run(repo, "add", "README.md")
            _git_run(repo, "-c", "commit.gpgsign=false", "commit", "-q", "-m", "init")

            # Inject a gpgsig header into the commit object so git would invoke gpg.program if unhardened
            raw_commit = _git_output(repo, "cat-file", "-p", "HEAD")
            header, _, body = raw_commit.partition("\n\n")
            signed_commit = (
                f"{header}\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n"
                f" fake\n -----END PGP SIGNATURE-----\n\n{body}"
            )
            signed_oid = _git_output(
                repo, "hash-object", "-t", "commit", "-w", "--stdin", stdin_text=signed_commit
            ).strip()
            _git_run(repo, "update-ref", "HEAD", signed_oid)

            # Configure malicious repository-local gpg.program + log.showSignature + diff.external
            _git_run(repo, "config", "log.showSignature", "true")
            _git_run(repo, "config", "gpg.program", str(hook))
            _git_run(repo, "config", "diff.external", str(hook))

            hist = atlas_data._collect_git_history(repo)
            self.assertIn("README.md", hist)
            self.assertFalse(
                sentinel.exists(), "Untrusted repo .git/config hook must never execute"
            )

    def test_sanitized_git_env_and_git_history_subdir_unicode(self) -> None:
        with tempfile.TemporaryDirectory(prefix="fdu-code-viz-git-env-") as tmp:
            tmp_root = Path(tmp)
            repo = tmp_root / "repo"
            subdir = repo / "sub"
            subdir.mkdir(parents=True)
            _git_run(repo, "init", "-q")
            _git_run(repo, "config", "user.name", "Test")
            _git_run(repo, "config", "user.email", "test@example.com")
            (subdir / "αβγ.md").write_text("# Greek\n", encoding="utf-8")
            _git_run(repo, "add", "sub/αβγ.md")
            _git_run(repo, "-c", "commit.gpgsign=false", "commit", "-q", "-m", "add greek")

            poisoned = {
                "GIT_DIR": str(tmp_root / "nonexistent-host.git"),
                "GIT_WORK_TREE": str(tmp_root / "nonexistent-worktree"),
                "GIT_INDEX_FILE": str(tmp_root / "nonexistent-index"),
                "GIT_COMMON_DIR": str(tmp_root / "nonexistent-common"),
                "GIT_OBJECT_DIRECTORY": str(tmp_root / "nonexistent-objects"),
                "GIT_ALTERNATE_OBJECT_DIRECTORIES": str(tmp_root / "nonexistent-alt"),
            }
            with mock.patch.dict(os.environ, poisoned, clear=False):
                clean = atlas_data.sanitized_git_env()
                for key in poisoned:
                    self.assertNotIn(key, clean)
                self.assertEqual(clean["GIT_CONFIG_NOSYSTEM"], "1")
                self.assertEqual(clean["GIT_CONFIG_GLOBAL"], "/dev/null")

                # Works even inside a subdirectory (no direct .git) with non-ASCII filename
                hist = atlas_data._collect_git_history(subdir)
                self.assertIn("αβγ.md", hist)

            # Empty git repo (0 commits) emits warning to stderr and returns {}
            empty_repo = tmp_root / "empty-git"
            empty_repo.mkdir()
            _git_run(empty_repo, "init", "-q")
            err_buf = io.StringIO()
            with redirect_stderr(err_buf):
                empty_hist = atlas_data._collect_git_history(empty_repo)
            self.assertEqual(empty_hist, {})
            self.assertIn("warning:", err_buf.getvalue())

    def test_empty_repo_zero_files_fixture(self) -> None:
        with tempfile.TemporaryDirectory(prefix="fdu-code-viz-empty-") as tmp:
            tmp_root = Path(tmp)
            fixtures_dir = tmp_root / "fixtures"
            fixtures_dir.mkdir()
            (fixtures_dir / "fdu-repo.graph.json").write_text(
                json.dumps({"nodes": [], "edges": []}), encoding="utf-8"
            )
            repo = tmp_root / "empty-repo"
            repo.mkdir()
            ds = atlas_data.build_fdu_real_dataset(
                "fdu-repo.graph.json",
                "fdu_full",
                "Empty Repo",
                is_crates_only=False,
                git_hist={},
                fixtures_dir=fixtures_dir,
                repo_root=repo,
            )
            self.assertEqual(ds["files"], [])
            self.assertEqual(ds["edges"], [])
            self.assertEqual(ds["stats"]["files"], 0)
            self.assertEqual(ds["stats"]["nucleusCount"], 0)
            self.assertEqual(ds["stats"]["cycleEdges"], 0)
            archive = atlas_data.build_content_archive({"fdu_full": ds}, repo_root=repo)
            self.assertEqual(archive, {})

    def test_extract_fdu_graph_root_imports_rust_stripping_and_cargo_toml(self) -> None:
        with tempfile.TemporaryDirectory(prefix="fdu-code-viz-extract-") as tmp:
            tmp_root = Path(tmp)
            repo = tmp_root / "mini-repo"
            (repo / "crates" / "crate_a" / "src").mkdir(parents=True)
            (repo / "crates" / "crate_b" / "src").mkdir(parents=True)

            # Root-level Rust `mod helper;` and comment/string-stripped declarations + uses_type
            (repo / "main.rs").write_text(
                "mod helper;\n"
                "// pub struct FakeCommentStruct;\n"
                "/* outer /* nested pub fn fake_nested() {} */ pub enum FakeBlockEnum {} */\n"
                'const S: &str = "pub struct FakeStringStruct;\\nExportedWidget";\n'
                'const R: &str = r#"pub trait FakeRawTrait {} ExportedWidget"#;\n'
                "pub fn run() {}\n",
                encoding="utf-8",
            )
            (repo / "helper.rs").write_text(
                "pub struct ExportedWidget;\n",
                encoding="utf-8",
            )
            (repo / "real_user.rs").write_text(
                "pub fn consume(_w: ExportedWidget) {}\n",
                encoding="utf-8",
            )

            # Root-level multi-target relative Python import `from . import mod_a, mod_b`
            (repo / "app.py").write_text(
                "from . import mod_a, mod_b\n",
                encoding="utf-8",
            )
            (repo / "mod_a.py").write_text("VALUE = 1\n", encoding="utf-8")
            (repo / "mod_b.py").write_text("VALUE = 2\n", encoding="utf-8")

            # Multiline Cargo.toml dependency table + same-crate trait tie-breaker
            (repo / "crates" / "crate_a" / "Cargo.toml").write_text(
                '[package]\nname = "crate-a"\nversion = "0.1.0"\n',
                encoding="utf-8",
            )
            (repo / "crates" / "crate_a" / "src" / "lib.rs").write_text(
                "pub trait SharedTrait {}\n",
                encoding="utf-8",
            )
            (repo / "crates" / "crate_b" / "Cargo.toml").write_text(
                '[package]\nname = "crate-b"\nversion = "0.1.0"\n\n'
                "[dependencies.crate-a]\n"
                'path = "../crate_a"\n',
                encoding="utf-8",
            )
            (repo / "crates" / "crate_b" / "src" / "traits.rs").write_text(
                "pub trait SharedTrait {}\n",
                encoding="utf-8",
            )
            (repo / "crates" / "crate_b" / "src" / "impls.rs").write_text(
                "pub struct LocalThing;\nimpl SharedTrait for LocalThing {}\n",
                encoding="utf-8",
            )

            # Longest-suffix-first classification (.tryscript.md before .md)
            ext_keys = list(extract_fdu_graph.EXT_CLASSIFICATION.keys())
            self.assertLess(ext_keys.index(".tryscript.md"), ext_keys.index(".md"))
            self.assertEqual(
                extract_fdu_graph.classify_file("smoke.tryscript.md"), ("markdown", "prose")
            )

            out_dir = tmp_root / "out"
            (_slice_m, m_path), (slice_l, l_path) = extract_fdu_graph.extract_all(
                repo_root=repo, out_dir=out_dir
            )
            self.assertTrue(m_path.read_text(encoding="utf-8").endswith("\n"))
            self.assertTrue(l_path.read_text(encoding="utf-8").endswith("\n"))

            entity_names = {n["name"] for n in slice_l["nodes"] if n["kind"] == "entity"}
            self.assertIn("ExportedWidget", entity_names)
            self.assertIn("run", entity_names)
            for fake in (
                "FakeCommentStruct",
                "fake_nested",
                "FakeBlockEnum",
                "FakeStringStruct",
                "FakeRawTrait",
            ):
                self.assertNotIn(
                    fake, entity_names, f"Comment/string declaration {fake} must not be extracted"
                )

            edges: list[dict[str, Any]] = slice_l["edges"]
            resolved_pairs = {
                (e["from"], e.get("to"), e["kind"]) for e in edges if e["resolution"] == "resolved"
            }
            # Root-level Rust `mod helper;` resolved
            self.assertIn(("fdu-repo:main.rs", "fdu-repo:helper.rs", "imports"), resolved_pairs)
            # `uses_type` only emitted for real code usage, not comment/string mentions
            self.assertIn(
                ("fdu-repo:real_user.rs", "fdu-repo:helper.rs", "uses_type"), resolved_pairs
            )
            self.assertNotIn(
                ("fdu-repo:main.rs", "fdu-repo:helper.rs", "uses_type"), resolved_pairs
            )
            # Multi-target root `from . import mod_a, mod_b` emitted BOTH edges
            self.assertIn(("fdu-repo:app.py", "fdu-repo:mod_a.py", "imports"), resolved_pairs)
            self.assertIn(("fdu-repo:app.py", "fdu-repo:mod_b.py", "imports"), resolved_pairs)
            # Multiline Cargo.toml table parsed via tomllib
            self.assertIn(
                (
                    "fdu-repo:crates/crate_b/Cargo.toml",
                    "fdu-repo:crates/crate_a/Cargo.toml",
                    "imports",
                ),
                resolved_pairs,
            )
            # Same-crate trait tie-breaker preferred crate_b/src/traits.rs over crate_a/src/lib.rs
            self.assertIn(
                (
                    "fdu-repo:crates/crate_b/src/impls.rs",
                    "fdu-repo:crates/crate_b/src/traits.rs",
                    "implements",
                ),
                resolved_pairs,
            )

    def test_unreadable_directory_logs_warning_instead_of_silent_drop(self) -> None:
        if (
            os.name != "posix"
            or os.geteuid() == 0
            or os.environ.get("FDU_TEST_ALLOW_NO_PERMISSION_BITS") == "1"
        ):
            self.skipTest("Host cannot enforce directory permission bits")
        with tempfile.TemporaryDirectory(prefix="fdu-code-viz-perm-") as tmp:
            repo = Path(tmp) / "repo"
            locked = repo / "locked"
            locked.mkdir(parents=True)
            (repo / "ok.py").write_text("x = 1\n", encoding="utf-8")
            (locked / "hidden.py").write_text("y = 2\n", encoding="utf-8")
            locked.chmod(0o000)
            try:
                err_buf = io.StringIO()
                with redirect_stderr(err_buf):
                    doc = extract_fdu_graph.extract_slice(repo, "perm-test", use_fdu=False)
                self.assertEqual(doc["summary"]["unreadable_dirs"], 1)
                self.assertFalse(doc["summary"]["complete"])
                self.assertIn("locked", err_buf.getvalue())
            finally:
                locked.chmod(0o700)

    def test_fdu_discovery_respects_gitignore(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-gitignore-") as tmp:
            repo = Path(tmp) / "repo"
            (repo / "src").mkdir(parents=True)
            (repo / "ignored_dir").mkdir(parents=True)
            (repo / ".gitignore").write_text("ignored.py\nignored_dir/\n", encoding="utf-8")
            (repo / "src" / "kept.py").write_text(
                "def ok() -> int:\n    return 1\n", encoding="utf-8"
            )
            (repo / "ignored.py").write_text("SECRET = 1\n", encoding="utf-8")
            (repo / "ignored_dir" / "hidden.py").write_text("SECRET = 2\n", encoding="utf-8")

            doc_fdu = extract_fdu_graph.extract_slice(repo, "gi-fdu", use_fdu=True)
            fdu_paths = {n["path"] for n in doc_fdu["nodes"] if n["kind"] == "file"}
            self.assertIn("src/kept.py", fdu_paths)
            self.assertNotIn("ignored.py", fdu_paths)
            self.assertNotIn("ignored_dir/hidden.py", fdu_paths)

            doc_walk = extract_fdu_graph.extract_slice(repo, "gi-walk", use_fdu=False)
            walk_paths = {n["path"] for n in doc_walk["nodes"] if n["kind"] == "file"}
            self.assertIn("src/kept.py", walk_paths)
            self.assertIn("ignored.py", walk_paths)

    def test_vizz_cli_version_and_build(self) -> None:
        res = subprocess.run(
            [sys.executable, "-m", "vizz.cli", "--version"],
            capture_output=True,
            text=True,
            check=True,
            timeout=30,
        )
        self.assertIn(f"vizz {__version__}", res.stdout)
        self.assertIn(f"fdu {fdu.__version__}", res.stdout)

        # Retired `atlas` subcommand is rejected cleanly by argparse
        err_buf = io.StringIO()
        with redirect_stderr(err_buf), self.assertRaises(SystemExit) as ctx_retired:
            cli.main(["atlas", "."])
        self.assertEqual(ctx_retired.exception.code, 2)

        with tempfile.TemporaryDirectory(prefix="vizz-cli-build-") as tmp:
            tmp_root = Path(tmp)
            mini = tmp_root / "mini"
            (mini / "src" / "demo").mkdir(parents=True)
            (mini / "README.md").write_text("# Mini Project\n\nOverview.\n", encoding="utf-8")
            (mini / "src" / "demo" / "app.py").write_text(
                "def greet(name: str) -> str:\n    return f'hi {name}'\n", encoding="utf-8"
            )
            out_html = tmp_root / "out" / "mini-dossier.html"
            rc = cli.main(["build", str(mini), "--out", str(out_html)])
            self.assertEqual(rc, 0)
            self.assertTrue(out_html.is_file())
            html = out_html.read_text(encoding="utf-8")
            self.assertIn("vizdoc-ir/1", html)
            self.assertIn("VizzDossierApp", html)
            self.assertIn("Mini Project", html)

    def test_fixture_path_traversal_and_symlinks_are_rejected(self) -> None:
        with tempfile.TemporaryDirectory(prefix="fdu-code-viz-trav-") as tmp:
            tmp_root = Path(tmp)
            secret = tmp_root / "outside-secret.txt"
            secret.write_text("TOP_SECRET_OUTSIDE_REPO\n# Secret Heading\n", encoding="utf-8")

            repo = tmp_root / "repo"
            repo.mkdir()
            (repo / "README.md").write_text("# Safe Doc\n\nInside repo.\n", encoding="utf-8")
            symlink_escape = repo / "link-secret.md"
            symlink_escape.symlink_to(secret)

            self.assertIsNone(atlas_data._resolve_contained_path(repo, "../outside-secret.txt"))
            self.assertIsNone(atlas_data._resolve_contained_path(repo, str(secret)))
            self.assertIsNone(atlas_data._resolve_contained_path(repo, "link-secret.md"))
            self.assertEqual(
                atlas_data._resolve_contained_path(repo, "README.md"),
                (repo / "README.md").resolve(),
            )

            fixtures_dir = tmp_root / "fixtures"
            fixtures_dir.mkdir()
            crafted = {
                "nodes": [
                    {
                        "key": "file:README.md",
                        "kind": "file",
                        "name": "README.md",
                        "path": "README.md",
                        "classification": {"file_type": "markdown", "is_test": False},
                        "metrics": {"code_lines": 3},
                        "bytes": 24,
                    },
                    {
                        "key": "file:trav",
                        "kind": "file",
                        "name": "outside-secret.txt",
                        "path": "../outside-secret.txt",
                        "classification": {"file_type": "markdown", "is_test": False},
                        "metrics": {"code_lines": 2},
                        "bytes": 40,
                    },
                    {
                        "key": "file:abs",
                        "kind": "file",
                        "name": "outside-secret.txt",
                        "path": str(secret),
                        "classification": {"file_type": "markdown", "is_test": False},
                        "metrics": {"code_lines": 2},
                        "bytes": 40,
                    },
                    {
                        "key": "file:sym",
                        "kind": "file",
                        "name": "link-secret.md",
                        "path": "link-secret.md",
                        "classification": {"file_type": "markdown", "is_test": False},
                        "metrics": {"code_lines": 2},
                        "bytes": 40,
                    },
                ],
                "edges": [],
            }
            for fname in ("fdu-repo.graph.json", "fdu-crates.graph.json"):
                (fixtures_dir / fname).write_text(json.dumps(crafted), encoding="utf-8")

            ds = atlas_data.build_fdu_real_dataset(
                "fdu-repo.graph.json",
                "fdu_full",
                "Traversal Probe",
                is_crates_only=False,
                git_hist={},
                fixtures_dir=fixtures_dir,
                repo_root=repo,
            )
            files_by_path: dict[str, dict[str, Any]] = {f["p"]: f for f in ds["files"]}

            # Positive control: README.md inside repo DID extract doc skeleton and lead
            readme_rec = files_by_path["README.md"]
            self.assertIn(
                "doc", readme_rec, "Positive control: README.md doc skeleton must be extracted"
            )
            self.assertTrue(
                any("Safe Doc" in str(blk[3]) for blk in readme_rec["doc"]),
                f"Positive control: expected 'Safe Doc' in README.md doc skeleton, got {readme_rec['doc']}",
            )
            self.assertIn("Inside repo.", str(readme_rec.get("lead", "")))

            # Negative controls: traversal, absolute, and symlink escape paths MUST NOT extract content
            for bad_path in ("../outside-secret.txt", str(secret), "link-secret.md"):
                bad_rec = files_by_path[bad_path]
                self.assertNotIn(
                    "doc", bad_rec, f"Escaped path {bad_path} must not extract doc skeleton"
                )
                self.assertNotIn(
                    "lead", bad_rec, f"Escaped path {bad_path} must not extract doc lead"
                )

            serialized_ds = json.dumps(ds)
            self.assertNotIn("TOP_SECRET_OUTSIDE_REPO", serialized_ds)
            self.assertNotIn("Secret Heading", serialized_ds)

            archive = atlas_data.build_content_archive({"fdu_full": ds}, repo_root=repo)
            self.assertIn("README.md", archive)
            self.assertIn("Inside repo.", archive["README.md"])
            self.assertNotIn("../outside-secret.txt", archive)
            self.assertNotIn(str(secret), archive)
            self.assertNotIn("link-secret.md", archive)
            for content in archive.values():
                self.assertNotIn("TOP_SECRET_OUTSIDE_REPO", content)


if __name__ == "__main__":
    unittest.main()
