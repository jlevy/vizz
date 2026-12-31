"""End-to-end smoke tests for the standalone Repository Visualization Atlas."""

from __future__ import annotations

import base64
import gzip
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

from vizz import __version__, atlas_data, build_atlas, cli, extract_fdu_graph, metabrowser_palette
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

    def test_build_atlas_external_repo_with_placeholder_and_xss_filename(self) -> None:
        with tempfile.TemporaryDirectory(prefix="fdu-code-viz-ext-") as tmp:
            ext_repo = Path(tmp) / "ext-repo"
            (ext_repo / "crates" / "demo" / "src").mkdir(parents=True)
            (ext_repo / "crates" / "demo" / "Cargo.toml").write_text(
                '[package]\nname = "demo"\nversion = "0.1.0"\n',
                encoding="utf-8",
            )
            # Reproduces A3 (__JS__ token inside repo source) and A1 (HTML metacharacter filename)
            (ext_repo / "crates" / "demo" / "src" / "lib.rs").write_text(
                'pub fn __JS__() -> &\'static str { "__DATA_JSON__" }\n',
                encoding="utf-8",
            )
            (ext_repo / "crates" / "demo" / "src" / "<img src=x onerror=alert(1)>.rs").write_text(
                "pub fn tricky() {}\n",
                encoding="utf-8",
            )
            fixtures_dir = Path(tmp) / "fixtures"
            out_path = Path(tmp) / "dist" / "atlas.html"

            built = build_atlas.build_atlas(
                out_path=out_path,
                fixtures_dir=fixtures_dir,
                repo_root=ext_repo,
                fonts_dir=None,
                refresh_fixtures=True,
            )
            self.assertEqual(built, out_path)
            html = out_path.read_text(encoding="utf-8")
            self.assertIn("vizdoc-ir/1", html)
            self.assertIn('"__JS__"', html)
            gz_match = re.search(
                r'<script id="atlas-content-gz" type="application/gzip\+base64">(.*?)</script>',
                html,
                re.DOTALL,
            )
            self.assertIsNotNone(gz_match)
            assert gz_match is not None
            ext_archive = json.loads(
                gzip.decompress(base64.b64decode(gz_match.group(1).strip())).decode("utf-8")
            )
            self.assertIn("pub fn __JS__()", ext_archive.get("crates/demo/src/lib.rs", ""))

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

    def test_vizz_cli_version_and_atlas(self) -> None:
        res = subprocess.run(
            [sys.executable, "-m", "vizz.cli", "--version"],
            capture_output=True,
            text=True,
            check=True,
            timeout=30,
        )
        self.assertIn(f"vizz {__version__}", res.stdout)
        self.assertIn(f"fdu {fdu.__version__}", res.stdout)

        with tempfile.TemporaryDirectory(prefix="vizz-cli-atlas-") as tmp:
            tmp_root = Path(tmp)
            mini = tmp_root / "mini"
            (mini / "src" / "demo").mkdir(parents=True)
            (mini / "README.md").write_text("# Mini Project\n\nOverview.\n", encoding="utf-8")
            (mini / "src" / "demo" / "app.py").write_text(
                "def greet(name: str) -> str:\n    return f'hi {name}'\n", encoding="utf-8"
            )
            out_html = tmp_root / "out" / "mini-atlas.html"
            rc = cli.main(["atlas", str(mini), "--out", str(out_html)])
            self.assertEqual(rc, 0)
            self.assertTrue(out_html.is_file())
            html = out_html.read_text(encoding="utf-8")
            self.assertIn("vizdoc-ir/1", html)
            self.assertIn("Mini Project", html)

    def test_deterministic_gzip_and_content_mode_validation(self) -> None:
        with tempfile.TemporaryDirectory(prefix="fdu-code-viz-det-") as tmp:
            tmp_root = Path(tmp)
            repo = tmp_root / "det-repo"
            (repo / "crates" / "demo" / "src").mkdir(parents=True)
            (repo / "crates" / "demo" / "Cargo.toml").write_text(
                '[package]\nname = "demo"\nversion = "0.1.0"\n', encoding="utf-8"
            )
            (repo / "crates" / "demo" / "src" / "lib.rs").write_text(
                "pub fn stable() -> u32 { 42 }\n", encoding="utf-8"
            )
            fixtures_dir = tmp_root / "fixtures"
            out1 = tmp_root / "dist1" / "atlas.html"
            out2 = tmp_root / "dist2" / "atlas.html"

            with self.assertRaises(ValueError):
                build_atlas.build_atlas(
                    out_path=out1,
                    fixtures_dir=fixtures_dir,
                    repo_root=repo,
                    content_mode="invalid",
                )

            build_atlas.build_atlas(
                out_path=out1,
                fixtures_dir=fixtures_dir,
                repo_root=repo,
                refresh_fixtures=True,
            )
            build_atlas.build_atlas(
                out_path=out2,
                fixtures_dir=fixtures_dir,
                repo_root=repo,
                refresh_fixtures=False,
            )
            html1 = out1.read_text(encoding="utf-8")
            html2 = out2.read_text(encoding="utf-8")
            self.assertEqual(html1, html2, "Repeated atlas builds must be byte-identical")
            self.assertIn('id="reader-card" role="dialog" aria-modal="true"', html1)
            self.assertIn('id="modal-bg" role="dialog" aria-modal="true"', html1)

            gz_match = re.search(
                r'<script id="atlas-content-gz" type="application/gzip\+base64">(.*?)</script>',
                html1,
                re.DOTALL,
            )
            self.assertIsNotNone(gz_match)
            assert gz_match is not None
            raw_gz = base64.b64decode(gz_match.group(1).strip())
            self.assertEqual(
                raw_gz[4:8], b"\x00\x00\x00\x00", "gzip header mtime must be zeroed for determinism"
            )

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

    def test_build_atlas_end_to_end(self) -> None:
        with tempfile.TemporaryDirectory(prefix="fdu-code-viz-atlas-") as tmp:
            tmp_root = Path(tmp)
            fixtures_dir = tmp_root / "fixtures"
            out_path = tmp_root / "dist" / "deep-code-viz-atlas.html"

            built = build_atlas.build_atlas(
                out_path=out_path,
                fixtures_dir=fixtures_dir,
                repo_root=REPO_ROOT,
                fonts_dir=None,
                refresh_fixtures=True,
            )
            self.assertEqual(built, out_path)
            self.assertTrue(out_path.is_file())
            self.assertTrue((fixtures_dir / "fdu-repo.graph.json").is_file())
            self.assertTrue((fixtures_dir / "fdu-crates.graph.json").is_file())

            html = out_path.read_text(encoding="utf-8")
            self.assertNotIn("__CSS__", html)
            self.assertNotIn("__JS__", html)
            self.assertNotIn("__DATA_JSON__", html)
            self.assertNotIn("__FDU_FULL_BADGE__", html)
            self.assertIn("hoverFill", html)
            self.assertIn("openFileReader", html)
            self.assertIn("renderDistBar", html)
            self.assertIn("renderRiver", html)
            self.assertIn("vizdoc-ir/1", html)
            self.assertIn("<title>An Atlas of High-Density Repository Visualizations</title>", html)
            self.assertIn("<h1>An Atlas of High-Density Repository Visualizations</h1>", html)
            self.assertIn('<option value="filetype">File Type</option>', html)
            self.assertNotIn("File Type (OKLCH)", html)
            self.assertIn('<span class="ctl-lbl">Preview Detail</span>', html)
            self.assertNotIn("Text LOD", html)
            self.assertIn('id="btn-vizdoc-lod" hidden', html)
            self.assertIn('id="reader-lod-drawer-btn" hidden', html)
            self.assertIn('id="vizdoc-drawer" hidden', html)

            match = re.search(
                r'<script id="atlas-data" type="application/json">(.*?)</script>',
                html,
                re.DOTALL,
            )
            self.assertIsNotNone(match, "Missing embedded atlas-data script")
            assert match is not None
            datasets = json.loads(match.group(1))
            self.assertEqual(set(datasets.keys()), {"fdu_full", "fdu_crates", "lean_full"})

            for key in ("fdu_full", "fdu_crates", "lean_full"):
                ds = datasets[key]
                self.assertGreaterEqual(len(ds["files"]), 15)
                self.assertGreaterEqual(len(ds["edges"]), 10)
                self.assertGreaterEqual(len(ds["topTypes"]), 4)

            gz_match = re.search(
                r'<script id="atlas-content-gz" type="application/gzip\+base64">(.*?)</script>',
                html,
                re.DOTALL,
            )
            self.assertIsNotNone(gz_match, "Missing embedded gzipped full-content archive")
            assert gz_match is not None
            archive = json.loads(
                gzip.decompress(base64.b64decode(gz_match.group(1).strip())).decode("utf-8")
            )
            self.assertGreaterEqual(len(archive), 20)
            self.assertIn("README.md", archive)
            self.assertEqual(
                archive["README.md"], (REPO_ROOT / "README.md").read_text(encoding="utf-8")
            )
            self.assertIn("python/src/vizz/cli.py", archive)
            self.assertEqual(
                archive["python/src/vizz/cli.py"],
                (REPO_ROOT / "python" / "src" / "vizz" / "cli.py").read_text(encoding="utf-8"),
            )


if __name__ == "__main__":
    unittest.main()
