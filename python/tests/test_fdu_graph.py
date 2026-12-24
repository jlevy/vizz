"""Tests for native `fdu` (>=0.8.0) `prepare_graph()` adapter (`vizz.fdu_graph`)."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest import mock

import fdu

from vizz import atlas_data, extract_fdu_graph, fdu_graph


class TestFduGraphAdapter(unittest.TestCase):
    def test_multi_language_native_extraction(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-multi-") as tmp:
            repo = Path(tmp) / "multi-repo"
            (repo / "crates" / "demo" / "src").mkdir(parents=True)
            (repo / "py" / "pkg").mkdir(parents=True)
            (repo / "web").mkdir(parents=True)
            (repo / "lean" / "MyProj").mkdir(parents=True)

            # Rust
            (repo / "crates" / "demo" / "Cargo.toml").write_text(
                '[package]\nname = "demo"\nversion = "0.1.0"\n',
                encoding="utf-8",
            )
            (repo / "crates" / "demo" / "src" / "helper.rs").write_text(
                "// Helper comment\npub struct Helper {\n    pub count: usize,\n}\n",
                encoding="utf-8",
            )
            (repo / "crates" / "demo" / "src" / "lib.rs").write_text(
                "// Root module\n"
                "pub mod helper;\n"
                "use crate::helper::Helper;\n\n"
                "pub trait Greeter {\n"
                "    fn greet(&self) -> String;\n"
                "}\n\n"
                "pub struct App {\n"
                "    pub inner: Helper,\n"
                "}\n\n"
                "pub enum Mode { Fast, Slow }\n"
                "pub type AppResult<T> = Result<T, String>;\n"
                'pub const VERSION: &str = "1.0";\n\n'
                "impl Greeter for App {\n"
                "    fn greet(&self) -> String { String::new() }\n"
                "}\n\n"
                "pub fn boot() {}\n",
                encoding="utf-8",
            )

            # Python
            (repo / "py" / "pkg" / "__init__.py").write_text("", encoding="utf-8")
            (repo / "py" / "pkg" / "base.py").write_text(
                "# Base module\nclass Base:\n    pass\n",
                encoding="utf-8",
            )
            (repo / "py" / "pkg" / "app.py").write_text(
                "# App module\n"
                "from .base import Base\n\n"
                "class Derived(Base):\n"
                "    def __init__(self) -> None:\n"
                "        pass\n\n"
                "    async def fetch(self) -> int:\n"
                "        return 1\n\n"
                "def standalone() -> int:\n"
                "    return 42\n",
                encoding="utf-8",
            )

            # TypeScript & JavaScript
            (repo / "web" / "types.ts").write_text(
                "export interface Config {\n    debug: boolean;\n}\nexport type Id = string;\n",
                encoding="utf-8",
            )
            (repo / "web" / "app.ts").write_text(
                'import { Config, Id } from "./types";\n\n'
                "export class Service implements Config {\n"
                "    debug = true;\n"
                "    start(): void {}\n"
                "}\n\n"
                'export function launch(_cfg: Config): Id { return "ok"; }\n',
                encoding="utf-8",
            )
            (repo / "web" / "util.mjs").write_text(
                "export class BaseUtil {}\nexport class ChildUtil extends BaseUtil {}\n",
                encoding="utf-8",
            )

            # Lean 4
            (repo / "lean" / "MyProj" / "Basic.lean").write_text(
                "-- Basic defs\n"
                "class Printable (a : Type) where\n"
                "  showVal : a -> String\n\n"
                "def baseVal : Nat := 1\n",
                encoding="utf-8",
            )
            (repo / "lean" / "MyProj" / "Main.lean").write_text(
                "import MyProj.Basic\n"
                "import Mathlib.Data.Nat.Basic\n\n"
                "structure Point where\n"
                "  x : Nat\n\n"
                "inductive Color | red | blue\n\n"
                "def addOne (n : Nat) : Nat := n + 1\n\n"
                "lemma add_zero_eq (n : Nat) : n + 0 = n := rfl\n\n"
                "theorem main_thm (n : Nat) : n = n := by\n"
                "  rfl\n\n"
                "axiom my_ax : Prop\n\n"
                "instance : Printable Nat where\n"
                '  showVal _ := "nat"\n',
                encoding="utf-8",
            )

            snap = fdu_graph.extract_native_snapshot(repo)
            self.assertIsNotNone(snap)
            assert snap is not None
            self.assertTrue(snap.complete)
            self.assertEqual(snap.parse_error_files, 0)

            producer_ids = {p.id for p in snap.producers}
            self.assertTrue(
                {"fdu-syn-rust", "fdu-ruff-python", "fdu-oxc-js-ts", "fdu-lean"}.issubset(
                    producer_ids
                )
            )

            # Rust entities + edges + metrics
            rs_ents = {
                (e.entity_kind, e.name) for e in snap.entities_by_path["crates/demo/src/lib.rs"]
            }
            self.assertIn(("trait", "Greeter"), rs_ents)
            self.assertIn(("struct", "App"), rs_ents)
            self.assertIn(("enum", "Mode"), rs_ents)
            self.assertIn(("type_alias", "AppResult"), rs_ents)
            self.assertIn(("constant", "VERSION"), rs_ents)
            self.assertIn(("impl", "Greeter for App"), rs_ents)
            self.assertIn(("function", "boot"), rs_ents)
            rs_edges = {(e.kind, e.target) for e in snap.edges_by_path["crates/demo/src/lib.rs"]}
            self.assertIn(("imports", "crate::helper::Helper"), rs_edges)
            self.assertIn(("implements", "Greeter"), rs_edges)
            rs_metrics = snap.metrics_by_path["crates/demo/src/lib.rs"]
            rs_code, rs_comment, rs_blank = rs_metrics.line_counts()
            self.assertGreater(rs_code, 10)
            self.assertGreaterEqual(rs_comment, 1)
            self.assertGreater(rs_blank, 0)

            # Python entities + edges
            py_ents = {(e.entity_kind, e.name) for e in snap.entities_by_path["py/pkg/app.py"]}
            self.assertIn(("class", "Derived"), py_ents)
            self.assertIn(("constructor", "__init__"), py_ents)
            self.assertIn(("method", "fetch"), py_ents)
            self.assertIn(("function", "standalone"), py_ents)
            fetch_ent = next(e for e in snap.entities_by_path["py/pkg/app.py"] if e.name == "fetch")
            self.assertTrue(fetch_ent.is_async)
            py_edges = {(e.kind, e.target) for e in snap.edges_by_path["py/pkg/app.py"]}
            self.assertIn(("imports", ".base.Base"), py_edges)
            self.assertIn(("inherits", "Base"), py_edges)

            # TypeScript / JS entities + edges
            ts_types = {(e.entity_kind, e.name) for e in snap.entities_by_path["web/types.ts"]}
            self.assertIn(("interface", "Config"), ts_types)
            self.assertIn(("type_alias", "Id"), ts_types)
            ts_app = {(e.entity_kind, e.name) for e in snap.entities_by_path["web/app.ts"]}
            self.assertIn(("class", "Service"), ts_app)
            self.assertIn(("function", "launch"), ts_app)
            ts_edges = {(e.kind, e.target) for e in snap.edges_by_path["web/app.ts"]}
            self.assertIn(("imports", "./types"), ts_edges)
            self.assertIn(("implements", "Config"), ts_edges)

            # Lean 4 entities + modifier mapping + edges
            lean_ents = {
                (e.entity_kind, e.name) for e in snap.entities_by_path["lean/MyProj/Main.lean"]
            }
            self.assertIn(("struct", "Point"), lean_ents)
            self.assertIn(("enum", "Color"), lean_ents)
            self.assertIn(("def", "addOne"), lean_ents)
            self.assertIn(("lemma", "add_zero_eq"), lean_ents)
            self.assertIn(("theorem", "main_thm"), lean_ents)
            self.assertIn(("axiom", "my_ax"), lean_ents)
            lean_edges = {(e.kind, e.target) for e in snap.edges_by_path["lean/MyProj/Main.lean"]}
            self.assertIn(("imports", "MyProj.Basic"), lean_edges)
            self.assertIn(("imports", "Mathlib.Data.Nat.Basic"), lean_edges)
            self.assertIn(("implements", "Printable"), lean_edges)

            # Full extract_slice integration check
            doc = extract_fdu_graph.extract_slice(repo, "multi", use_fdu=True)
            self.assertEqual(doc["inventory"]["scope"]["projection"], "fdu-native-code-graph")
            doc_producer_ids = {p["id"] for p in doc["inventory"]["producers"]}
            self.assertTrue(
                {
                    "fdu-syn-rust",
                    "fdu-ruff-python",
                    "fdu-oxc-js-ts",
                    "fdu-lean",
                    "spike-markdown",
                }.issubset(doc_producer_ids)
            )
            resolved = {
                (e["from"], e.get("to"), e["kind"])
                for e in doc["edges"]
                if e["resolution"] == "resolved"
            }
            self.assertIn(
                ("multi:crates/demo/src/lib.rs", "multi:crates/demo/src/helper.rs", "imports"),
                resolved,
            )
            self.assertIn(("multi:py/pkg/app.py", "multi:py/pkg/base.py", "imports"), resolved)
            self.assertIn(("multi:web/app.ts", "multi:web/types.ts", "imports"), resolved)
            self.assertIn(("multi:web/app.ts", "multi:web/types.ts", "implements"), resolved)
            self.assertIn(
                ("multi:lean/MyProj/Main.lean", "multi:lean/MyProj/Basic.lean", "imports"),
                resolved,
            )
            self.assertIn(
                ("multi:lean/MyProj/Main.lean", "multi:lean/MyProj/Basic.lean", "implements"),
                resolved,
            )

    def test_gitignore_and_skip_dirs_never_leak_entities_or_edges(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-gi-") as tmp:
            repo = Path(tmp) / "repo"
            (repo / "src" / "sub_kept").mkdir(parents=True)
            (repo / "src" / "sub_ignored").mkdir(parents=True)
            (repo / "ignored_dir").mkdir(parents=True)
            (repo / "node_modules" / "pkg").mkdir(parents=True)
            (repo / ".venv" / "lib").mkdir(parents=True)

            (repo / ".gitignore").write_text(
                "ignored_root.py\nignored_dir/\nsrc/sub_ignored/\n",
                encoding="utf-8",
            )
            (repo / "kept_root.py").write_text(
                "def kept_root_fn() -> int:\n    return 1\n", "utf-8"
            )
            (repo / "ignored_root.py").write_text(
                "import os\ndef ignored_root_fn() -> int:\n    return 2\n",
                encoding="utf-8",
            )
            (repo / "src" / "kept.py").write_text(
                "from .sub_kept.ok import ok_fn\ndef kept_fn() -> int:\n    return ok_fn()\n",
                encoding="utf-8",
            )
            (repo / "src" / "sub_kept" / "ok.py").write_text(
                "def ok_fn() -> int:\n    return 3\n",
                encoding="utf-8",
            )
            (repo / "src" / "sub_ignored" / "secret.py").write_text(
                "import sys\ndef secret_fn() -> None:\n    pass\n",
                encoding="utf-8",
            )
            (repo / "ignored_dir" / "leak.rs").write_text(
                "use std::fs;\npub struct LeakStruct;\n",
                encoding="utf-8",
            )
            (repo / "node_modules" / "pkg" / "index.js").write_text(
                'import x from "y";\nexport function nmFn() {}\n',
                encoding="utf-8",
            )
            (repo / ".venv" / "lib" / "site.py").write_text(
                "def venv_fn() -> None:\n    pass\n",
                encoding="utf-8",
            )

            snap = fdu_graph.extract_native_snapshot(repo)
            self.assertIsNotNone(snap)
            assert snap is not None

            file_paths = {f.rel_path for f in snap.files}
            self.assertIn(".gitignore", file_paths)
            self.assertIn("kept_root.py", file_paths)
            self.assertIn("src/kept.py", file_paths)
            self.assertIn("src/sub_kept/ok.py", file_paths)
            for forbidden in (
                "ignored_root.py",
                "src/sub_ignored/secret.py",
                "ignored_dir/leak.rs",
                "node_modules/pkg/index.js",
                ".venv/lib/site.py",
                "venv/lib/site.py",
            ):
                self.assertNotIn(forbidden, file_paths)
                self.assertNotIn(forbidden, snap.entities_by_path)
                self.assertNotIn(forbidden, snap.edges_by_path)
                self.assertNotIn(forbidden, snap.metrics_by_path)

            all_entity_names = {ent.name for ents in snap.entities_by_path.values() for ent in ents}
            self.assertTrue({"kept_root_fn", "kept_fn", "ok_fn"}.issubset(all_entity_names))
            for leaked in ("ignored_root_fn", "secret_fn", "LeakStruct", "nmFn", "venv_fn"):
                self.assertNotIn(leaked, all_entity_names)

            doc = extract_fdu_graph.extract_slice(repo, "gi", use_fdu=True)
            doc_paths = {n["path"] for n in doc["nodes"] if n["kind"] == "file"}
            self.assertIn("src/kept.py", doc_paths)
            self.assertNotIn("ignored_root.py", doc_paths)
            self.assertNotIn("ignored_dir/leak.rs", doc_paths)
            self.assertNotIn("src/sub_ignored/secret.py", doc_paths)

    def test_symlink_exclusion_and_root_escape_protection(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-sym-") as tmp:
            tmp_root = Path(tmp)
            outside_dir = tmp_root / "outside_dir"
            outside_dir.mkdir()
            outside_file = tmp_root / "outside_secret.py"
            outside_file.write_text("def outside_secret_fn() -> None:\n    pass\n", "utf-8")
            (outside_dir / "outside.rs").write_text("pub struct OutsideStruct;\n", "utf-8")

            repo = tmp_root / "repo"
            repo.mkdir()
            real_py = repo / "real.py"
            real_py.write_text("def safe_fn() -> int:\n    return 7\n", "utf-8")
            (repo / "escape_file.py").symlink_to(outside_file)
            (repo / "escape_dir").symlink_to(outside_dir)
            (repo / "internal_link.py").symlink_to(real_py)
            (repo / "broken_link.py").symlink_to(tmp_root / "does_not_exist.py")

            snap = fdu_graph.extract_native_snapshot(repo)
            self.assertIsNotNone(snap)
            assert snap is not None

            self.assertEqual([f.rel_path for f in snap.files], ["real.py"])
            self.assertEqual(list(snap.entities_by_path.keys()), ["real.py"])
            entity_names = {e.name for e in snap.entities_by_path["real.py"]}
            self.assertEqual(entity_names, {"safe_fn"})

            doc = extract_fdu_graph.extract_slice(repo, "sym", use_fdu=True)
            doc_files = [n["path"] for n in doc["nodes"] if n["kind"] == "file"]
            self.assertEqual(doc_files, ["real.py"])

    def test_empty_docs_only_binary_nonexistent_and_error_fallback(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-edge-") as tmp:
            tmp_root = Path(tmp)

            # Empty directory
            empty_dir = tmp_root / "empty"
            empty_dir.mkdir()
            snap_empty = fdu_graph.extract_native_snapshot(empty_dir)
            self.assertIsNotNone(snap_empty)
            assert snap_empty is not None
            self.assertEqual(snap_empty.files, ())
            self.assertEqual(snap_empty.entities_by_path, {})
            self.assertEqual(snap_empty.edges_by_path, {})
            self.assertEqual(snap_empty.metrics_by_path, {})
            self.assertEqual(snap_empty.producers, ())
            self.assertTrue(snap_empty.complete)

            empty_doc = extract_fdu_graph.extract_slice(empty_dir, "empty", use_fdu=True)
            self.assertEqual([n for n in empty_doc["nodes"] if n["kind"] == "file"], [])
            self.assertEqual(empty_doc["edges"], [])

            # Docs + binary only (no structured AST files)
            docs_only = tmp_root / "docs-only"
            docs_only.mkdir()
            (docs_only / "README.md").write_text("# Title\n\nLine one.\n", encoding="utf-8")
            (docs_only / "logo.png").write_bytes(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")
            snap_docs = fdu_graph.extract_native_snapshot(docs_only)
            self.assertIsNotNone(snap_docs)
            assert snap_docs is not None
            self.assertEqual({f.rel_path for f in snap_docs.files}, {"README.md", "logo.png"})
            self.assertEqual(snap_docs.entities_by_path, {})
            self.assertEqual(snap_docs.producers, ())
            self.assertEqual(snap_docs.metrics_by_path["logo.png"].line_counts(), (0, 0, 0))
            self.assertGreater(snap_docs.metrics_by_path["README.md"].line_counts()[0], 0)

            # Non-existent path returns None cleanly
            self.assertIsNone(fdu_graph.extract_native_snapshot(tmp_root / "missing-dir"))

            # fdu.FduError / OSError returns None and extract_slice falls back cleanly
            fallback_repo = tmp_root / "fallback"
            fallback_repo.mkdir()
            (fallback_repo / "app.py").write_text("def fallback_fn() -> int:\n    return 1\n")
            with mock.patch.object(fdu, "report", side_effect=fdu.FduError("simulated error")):
                self.assertIsNone(fdu_graph.extract_native_snapshot(fallback_repo))
                fallback_doc = extract_fdu_graph.extract_slice(fallback_repo, "fb", use_fdu=True)
            self.assertEqual(fallback_doc["inventory"]["scope"]["projection"], "spike-code-graph")
            fb_ents = {n["name"] for n in fallback_doc["nodes"] if n["kind"] == "entity"}
            self.assertIn("fallback_fn", fb_ents)

            with mock.patch.object(fdu, "prepare_graph", side_effect=OSError("no hardlinks")):
                self.assertIsNone(fdu_graph.extract_native_snapshot(fallback_repo))

    def test_decode_fs_text_kind_mapping_and_zero_temp_leaks(self) -> None:
        self.assertEqual(fdu_graph.decode_fs_text("src/main.rs"), "src/main.rs")
        self.assertEqual(fdu_graph.decode_fs_text("src/αβγ.py"), "src/αβγ.py")
        recovered = fdu_graph.decode_fs_text("bad_\udcff_file.py")
        recovered.encode("utf-8")  # Must be valid UTF-8 with no surrogates
        self.assertIn("\ufffd", recovered)

        self.assertEqual(fdu_graph.normalize_producer_id("ruff-python"), "fdu-ruff-python")
        self.assertEqual(fdu_graph.normalize_producer_id("fdu-lean"), "fdu-lean")
        self.assertEqual(
            fdu_graph.map_native_entity_kind("function", language="lean", modifiers=("theorem",)),
            "theorem",
        )
        self.assertEqual(
            fdu_graph.map_native_entity_kind("function", language="lean", modifiers=("lemma",)),
            "lemma",
        )
        self.assertEqual(
            fdu_graph.map_native_entity_kind("function", language="lean", modifiers=()),
            "def",
        )
        self.assertEqual(
            fdu_graph.map_native_entity_kind("function", language="rust", modifiers=("pub",)),
            "function",
        )

        # Verify TemporaryDirectory leaves zero leftover files
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-tmpchk-") as tmp:
            tmp_root = Path(tmp)
            repo = tmp_root / "repo"
            repo.mkdir()
            (repo / "sample.py").write_text("def hello() -> None:\n    pass\n", encoding="utf-8")
            custom_tmp = tmp_root / "scratch-tmp"
            custom_tmp.mkdir()
            with mock.patch.dict(os.environ, {"TMPDIR": str(custom_tmp)}, clear=False):
                old_tempdir = tempfile.tempdir
                tempfile.tempdir = str(custom_tmp)
                try:
                    snap = fdu_graph.extract_native_snapshot(repo)
                finally:
                    tempfile.tempdir = old_tempdir
            self.assertIsNotNone(snap)
            self.assertEqual(list(custom_tmp.iterdir()), [])

    def test_parse_error_file_reported_without_crashing(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-parseerr-") as tmp:
            repo = Path(tmp) / "repo"
            repo.mkdir()
            (repo / "ok.py").write_text("def healthy() -> int:\n    return 1\n", encoding="utf-8")
            (repo / "broken.py").write_text("def broken(:\n", encoding="utf-8")

            snap = fdu_graph.extract_native_snapshot(repo)
            self.assertIsNotNone(snap)
            assert snap is not None
            self.assertGreaterEqual(snap.parse_error_files, 1)
            self.assertFalse(snap.complete)
            self.assertIn("ok.py", snap.entities_by_path)
            self.assertEqual({e.name for e in snap.entities_by_path["ok.py"]}, {"healthy"})

            doc = extract_fdu_graph.extract_slice(repo, "perr", use_fdu=True)
            self.assertGreaterEqual(doc["summary"]["coverage"]["unreliable_files"], 1)

    def test_parity_with_atlas_data_build_all_end_to_end(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-parity-") as tmp:
            tmp_root = Path(tmp)
            repo = tmp_root / "polyglot-repo"
            (repo / "crates" / "core" / "src").mkdir(parents=True)
            (repo / "py").mkdir(parents=True)
            (repo / "web").mkdir(parents=True)
            (repo / "lean" / "Demo").mkdir(parents=True)
            (repo / "data").mkdir(parents=True)

            (repo / "README.md").write_text(
                "# Polyglot Demo\n\nSee [lib.rs](crates/core/src/lib.rs).\n",
                encoding="utf-8",
            )
            (repo / "data" / "config.json").write_text(
                '{"name": "demo", "items": [1, 2, 3]}\n',
                encoding="utf-8",
            )
            (repo / "crates" / "core" / "Cargo.toml").write_text(
                '[package]\nname = "core"\nversion = "0.1.0"\n',
                encoding="utf-8",
            )
            (repo / "crates" / "core" / "src" / "util.rs").write_text(
                "pub struct CoreWidget;\n",
                encoding="utf-8",
            )
            (repo / "crates" / "core" / "src" / "lib.rs").write_text(
                "pub mod util;\n"
                "use crate::util::CoreWidget;\n"
                "pub fn make_widget() -> CoreWidget { CoreWidget }\n",
                encoding="utf-8",
            )
            (repo / "py" / "model.py").write_text("class Item:\n    pass\n", encoding="utf-8")
            (repo / "py" / "service.py").write_text(
                "from .model import Item\nclass SpecialItem(Item):\n    pass\n",
                encoding="utf-8",
            )
            (repo / "web" / "types.ts").write_text(
                "export interface Spec { ok: boolean; }\n",
                encoding="utf-8",
            )
            (repo / "web" / "index.ts").write_text(
                'import { Spec } from "./types";\nexport function check(s: Spec): boolean { return s.ok; }\n',
                encoding="utf-8",
            )
            (repo / "lean" / "Demo" / "Base.lean").write_text(
                "def zeroVal : Nat := 0\n",
                encoding="utf-8",
            )
            (repo / "lean" / "Demo" / "Main.lean").write_text(
                "import Demo.Base\ntheorem triv : True := trivial\n",
                encoding="utf-8",
            )

            fixtures_fdu = tmp_root / "fixtures-fdu"
            fixtures_walk = tmp_root / "fixtures-walk"

            extract_fdu_graph.extract_all(repo_root=repo, out_dir=fixtures_fdu, use_fdu=True)
            extract_fdu_graph.extract_all(repo_root=repo, out_dir=fixtures_walk, use_fdu=False)

            ds_fdu: dict[str, Any] = atlas_data.build_all(fixtures_dir=fixtures_fdu, repo_root=repo)
            ds_walk: dict[str, Any] = atlas_data.build_all(
                fixtures_dir=fixtures_walk, repo_root=repo
            )

            self.assertEqual(set(ds_fdu.keys()), {"fdu_full", "fdu_crates", "lean_full"})
            self.assertEqual(set(ds_walk.keys()), {"fdu_full", "fdu_crates", "lean_full"})

            # File set parity between use_fdu=True and use_fdu=False (when no .gitignore)
            fdu_full_paths = {f["p"] for f in ds_fdu["fdu_full"]["files"]}
            walk_full_paths = {f["p"] for f in ds_walk["fdu_full"]["files"]}
            self.assertEqual(fdu_full_paths, walk_full_paths)

            fdu_crates_paths = {f["p"] for f in ds_fdu["fdu_crates"]["files"]}
            walk_crates_paths = {f["p"] for f in ds_walk["fdu_crates"]["files"]}
            self.assertEqual(fdu_crates_paths, walk_crates_paths)

            # Native fdu extracts equal or richer symbol + edge coverage (including Lean 4!)
            self.assertGreaterEqual(
                ds_fdu["fdu_full"]["stats"]["symbols"],
                ds_walk["fdu_full"]["stats"]["symbols"],
            )
            self.assertGreaterEqual(
                ds_fdu["fdu_full"]["stats"]["edges"],
                ds_walk["fdu_full"]["stats"]["edges"],
            )

            # Markdown doc skeleton, JSON data skeleton, and Lean 4 native symbols present
            by_path = {f["p"]: f for f in ds_fdu["fdu_full"]["files"]}
            self.assertIn("doc", by_path["README.md"])
            self.assertIn("dat", by_path["data/config.json"])
            self.assertGreaterEqual(by_path["lean/Demo/Main.lean"]["sc"], 1)
            self.assertGreaterEqual(by_path["crates/core/src/lib.rs"]["sc"], 1)
            self.assertGreaterEqual(by_path["py/service.py"]["sc"], 1)
            self.assertGreaterEqual(by_path["web/index.ts"]["sc"], 1)


if __name__ == "__main__":
    unittest.main()
