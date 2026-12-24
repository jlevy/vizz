"""Tests for native `fdu` (>=0.8.0) `prepare_graph()` adapter (`vizz.fdu_graph`)."""

from __future__ import annotations

import io
import json
import os
import posixpath
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr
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
            # Spike scanners that never ran under native mode must not be advertised.
            self.assertNotIn("spike-python", doc_producer_ids)
            self.assertNotIn("spike-js", doc_producer_ids)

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

    def test_extract_all_root_gitignore_propagates_to_slice_m_without_double_scan(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-slicem-") as tmp:
            tmp_root = Path(tmp)
            repo = tmp_root / "repo"
            (repo / "crates" / "c" / "src").mkdir(parents=True)
            (repo / "py").mkdir(parents=True)

            (repo / ".gitignore").write_text("crates/c/src/ignored.rs\n", encoding="utf-8")
            (repo / "crates" / "c" / "Cargo.toml").write_text(
                '[package]\nname = "c"\nversion = "0.1.0"\n',
                encoding="utf-8",
            )
            (repo / "crates" / "c" / "src" / "lib.rs").write_text(
                "pub fn kept_crate_fn() -> u32 { 1 }\n",
                encoding="utf-8",
            )
            (repo / "crates" / "c" / "src" / "ignored.rs").write_text(
                "pub fn leaked_crate_fn() -> u32 { 2 }\n",
                encoding="utf-8",
            )
            (repo / "py" / "root_tool.py").write_text(
                "def root_tool() -> int:\n    return 3\n",
                encoding="utf-8",
            )

            out_dir = tmp_root / "out"
            with mock.patch.object(
                extract_fdu_graph,
                "extract_native_snapshot",
                wraps=fdu_graph.extract_native_snapshot,
            ) as spy_extract:
                (slice_m, _m_path), (slice_l, _l_path) = extract_fdu_graph.extract_all(
                    repo_root=repo, out_dir=out_dir, use_fdu=True
                )
            # Single repo-root scan sliced down for Slice M — no double scan!
            self.assertEqual(spy_extract.call_count, 1)

            l_paths = {n["path"] for n in slice_l["nodes"] if n["kind"] == "file"}
            m_paths = {n["path"] for n in slice_m["nodes"] if n["kind"] == "file"}
            self.assertIn("crates/c/src/lib.rs", l_paths)
            self.assertNotIn("crates/c/src/ignored.rs", l_paths)
            self.assertIn("c/src/lib.rs", m_paths)
            self.assertNotIn("c/src/ignored.rs", m_paths)

            m_entities = {n["name"] for n in slice_m["nodes"] if n["kind"] == "entity"}
            self.assertIn("kept_crate_fn", m_entities)
            self.assertNotIn("leaked_crate_fn", m_entities)

            # Direct slice_snapshot check: strips prefix across files, entities, edges, metrics.
            full_snap = fdu_graph.extract_native_snapshot(repo)
            assert full_snap is not None
            sliced = fdu_graph.slice_snapshot(full_snap, "crates")
            self.assertEqual({f.rel_path for f in sliced.files}, {"c/Cargo.toml", "c/src/lib.rs"})
            self.assertIn("c/src/lib.rs", sliced.entities_by_path)
            self.assertEqual(sliced.entities_by_path["c/src/lib.rs"][0].rel_path, "c/src/lib.rs")
            self.assertIn("c/src/lib.rs", sliced.metrics_by_path)
            self.assertTrue(sliced.complete)

    def test_windows_backslash_node_path_normalization(self) -> None:
        self.assertEqual(
            fdu_graph._normalize_rel_path(r"sub\nested\file.py", os_sep="\\"),
            "sub/nested/file.py",
        )
        self.assertEqual(
            fdu_graph._normalize_rel_path(r".\sub\file.py", os_sep="\\"),
            "sub/file.py",
        )
        # POSIX preserves literal backslashes inside filenames.
        self.assertEqual(
            fdu_graph._normalize_rel_path(r"sub/foo\bar.py", os_sep="/"),
            r"sub/foo\bar.py",
        )

        # Feed Windows-style backslash node["path"] through _extract_graph_batch JSONL stream.
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-win-") as tmp:
            root = Path(tmp)
            records = [
                {
                    "record": "header",
                    "schema": "fdu.graph/1",
                    "inventory": {
                        "roots": [{"key": "r0", "report_position": 0}],
                        "producers": [
                            {"id": "ruff-python", "version": 1, "languages": ["python"]},
                        ],
                    },
                },
                {
                    "record": "node",
                    "node": {
                        "key": "f:r0:sub",
                        "kind": "file",
                        "root": "r0",
                        "path": r"sub\file.py",
                    },
                },
                {
                    "record": "node",
                    "node": {
                        "key": "e:f:r0:sub:0",
                        "kind": "function",
                        "name": "win_fn",
                        "parent": "f:r0:sub",
                        "file": "f:r0:sub",
                        "language": "python",
                        "line_span": [1, 2],
                        "byte_span": [0, 20],
                        "modifiers": [],
                    },
                },
                {
                    "record": "edge",
                    "edge": {
                        "kind": "imports",
                        "source": "f:r0:sub",
                        "target": ".other",
                        "language": "python",
                        "byte_span": [0, 12],
                    },
                },
            ]

            class _FakePreparedGraph:
                def write_graph(
                    self,
                    destination: Path,
                    *,
                    format: str = "jsonl",
                    include_structure: bool = True,
                ) -> fdu.GraphExportReport:
                    assert format == "jsonl" and include_structure
                    destination.write_text(
                        "\n".join(json.dumps(r) for r in records) + "\n",
                        encoding="utf-8",
                    )
                    return fdu.GraphExportReport(
                        snapshot="fake",
                        complete=True,
                        admitted_files=1,
                        inapplicable_files=0,
                        unsupported_files=0,
                        capped_files=0,
                        parse_error_files=0,
                        io_error_files=0,
                        entities=1,
                        relations=1,
                    )

            entities_acc: dict[str, list[fdu_graph.NativeEntity]] = {"crates/sub/file.py": []}
            edges_acc: dict[str, list[fdu_graph.NativeEdge]] = {"crates/sub/file.py": []}
            producers_acc: dict[str, fdu_graph.NativeProducer] = {}

            with (
                mock.patch.object(os, "sep", "\\"),
                mock.patch.object(fdu, "prepare_graph", return_value=_FakePreparedGraph()),
            ):
                stats = fdu_graph._extract_graph_batch(
                    root,
                    ["crates"],
                    max_depth=None,
                    allowed_paths=frozenset({"crates/sub/file.py"}),
                    entities_acc=entities_acc,
                    edges_acc=edges_acc,
                    producers_acc=producers_acc,
                )

            self.assertTrue(stats.complete)
            self.assertEqual([e.name for e in entities_acc["crates/sub/file.py"]], ["win_fn"])
            self.assertEqual([e.target for e in edges_acc["crates/sub/file.py"]], [".other"])

    def test_lc_all_c_non_ascii_utf8_paths_subprocess_and_os_path_conversion(self) -> None:
        # Unit-verify ASCII-locale OS path conversion even on macOS (where fsenc stays utf-8).
        def _fake_ascii_fsencode(val: str | bytes) -> bytes:
            if isinstance(val, bytes):
                return val
            return val.encode("ascii", errors="surrogateescape")

        def _fake_ascii_fsdecode(val: str | bytes) -> str:
            if isinstance(val, str):
                return val
            return val.decode("ascii", errors="surrogateescape")

        with (
            mock.patch.object(os, "name", "posix"),
            mock.patch.object(os, "fsencode", side_effect=_fake_ascii_fsencode),
            mock.patch.object(os, "fsdecode", side_effect=_fake_ascii_fsdecode),
        ):
            converted = fdu_graph._to_os_path_str("src_αβγ/héllo.py")
            raw_bytes = _fake_ascii_fsencode(converted)
            self.assertEqual(raw_bytes, "src_αβγ/héllo.py".encode())

        # Subprocess integration test under LC_ALL=C LANG=C PYTHONUTF8=0 PYTHONCOERCECLOCALE=0.
        # Include an ignored directory at repo root so `src_αβγ` itself is passed directly as a
        # full_root to both `os.scandir` and `fdu.prepare_graph`.
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-lcc-") as tmp:
            repo = Path(tmp) / "repo"
            non_ascii_dir = repo / "src_αβγ"
            non_ascii_dir.mkdir(parents=True)
            (repo / "ignored_dir").mkdir()
            (repo / ".gitignore").write_text("ignored_dir/\n", encoding="utf-8")
            (repo / "ignored_dir" / "skip.py").write_text("x = 1\n", encoding="utf-8")
            (non_ascii_dir / "héllo.py").write_text(
                "def gréét() -> int:\n    return 7\n",
                encoding="utf-8",
            )

            script = (
                "import json, sys\n"
                "from pathlib import Path\n"
                "from vizz import extract_fdu_graph, fdu_graph\n"
                "repo = Path(sys.argv[1])\n"
                "snap = fdu_graph.extract_native_snapshot(repo)\n"
                "assert snap is not None, 'snapshot returned None'\n"
                "files = [f.rel_path for f in snap.files]\n"
                "ents = {k: [e.name for e in v] for k, v in snap.entities_by_path.items()}\n"
                "doc = extract_fdu_graph.extract_slice(repo, 'lcc', use_fdu=True)\n"
                "doc_files = [n['path'] for n in doc['nodes'] if n['kind'] == 'file']\n"
                "sys.stdout.buffer.write(json.dumps({"
                "'files': files, 'ents': ents, 'doc_files': doc_files, "
                "'complete': snap.complete, 'doc_complete': doc['summary']['complete']}"
                ").encode('utf-8'))\n"
            )
            env = dict(os.environ)
            env["LC_ALL"] = "C"
            env["LANG"] = "C"
            env["PYTHONUTF8"] = "0"
            env["PYTHONCOERCECLOCALE"] = "0"
            res = subprocess.run(
                [sys.executable, "-c", script, str(repo)],
                env=env,
                capture_output=True,
                check=False,
                timeout=30,
            )
            self.assertEqual(
                res.returncode,
                0,
                f"LC_ALL=C subprocess failed:\nstderr={res.stderr.decode('utf-8', 'replace')}",
            )
            self.assertEqual(res.stderr, b"")
            payload = json.loads(res.stdout.decode("utf-8"))
            self.assertEqual(payload["files"], [".gitignore", "src_αβγ/héllo.py"])
            self.assertEqual(payload["ents"], {"src_αβγ/héllo.py": ["gréét"]})
            self.assertEqual(payload["doc_files"], [".gitignore", "src_αβγ/héllo.py"])
            self.assertTrue(payload["complete"])
            self.assertTrue(payload["doc_complete"])

    def test_unreadable_directory_and_partial_status_propagated_under_use_fdu(self) -> None:
        if (
            os.name != "posix"
            or os.geteuid() == 0
            or os.environ.get("FDU_TEST_ALLOW_NO_PERMISSION_BITS") == "1"
        ):
            self.skipTest("Host cannot enforce directory permission bits")

        with tempfile.TemporaryDirectory(prefix="vizz-fdu-perm-") as tmp:
            repo = Path(tmp) / "repo"
            locked = repo / "locked"
            locked.mkdir(parents=True)
            (repo / "ok.py").write_text("def ok() -> int:\n    return 1\n", encoding="utf-8")
            (locked / "hidden.py").write_text("x = 2\n", encoding="utf-8")
            locked.chmod(0o000)
            try:
                snap = fdu_graph.extract_native_snapshot(repo)
                self.assertIsNotNone(snap)
                assert snap is not None
                self.assertFalse(snap.complete)
                self.assertEqual(snap.unreadable_dirs, ("locked",))
                self.assertGreaterEqual(len(snap.walk_errors), 1)
                self.assertIn("ok.py", snap.entities_by_path)

                err_buf = io.StringIO()
                with redirect_stderr(err_buf):
                    doc = extract_fdu_graph.extract_slice(repo, "perm-fdu", use_fdu=True)
                self.assertEqual(doc["summary"]["unreadable_dirs"], 1)
                self.assertFalse(doc["summary"]["complete"])
                self.assertIn("warning:", err_buf.getvalue())
                self.assertIn("locked", err_buf.getvalue())
            finally:
                locked.chmod(0o700)

        # Also verify docs-only repo (empty structured_paths fast path) propagates locked dir.
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-perm-docs-") as tmp:
            repo = Path(tmp) / "docs-repo"
            locked = repo / "locked"
            locked.mkdir(parents=True)
            (repo / "README.md").write_text("# Docs\n", encoding="utf-8")
            locked.chmod(0o000)
            try:
                snap = fdu_graph.extract_native_snapshot(repo)
                self.assertIsNotNone(snap)
                assert snap is not None
                self.assertFalse(snap.complete)
                self.assertEqual(snap.unreadable_dirs, ("locked",))
            finally:
                locked.chmod(0o700)

    def test_generics_leading_colons_supertraits_lean_extends_constant_and_rust_union(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-lang-") as tmp:
            repo = Path(tmp) / "repo"
            (repo / "crates" / "demo" / "src").mkdir(parents=True)
            (repo / "py" / "pkg").mkdir(parents=True)
            (repo / "web").mkdir(parents=True)
            (repo / "lean" / "Demo").mkdir(parents=True)

            # Rust: ::serde, union, supertrait inherits, generic impl target
            (repo / "crates" / "demo" / "Cargo.toml").write_text(
                '[package]\nname = "demo"\nversion = "0.1.0"\n',
                encoding="utf-8",
            )
            (repo / "crates" / "demo" / "src" / "traits.rs").write_text(
                "pub union MyUnion {\n    pub a: u32,\n    pub b: f32,\n}\n"
                "pub trait SuperTrait {}\n"
                "pub trait GenTrait<T> {}\n",
                encoding="utf-8",
            )
            (repo / "crates" / "demo" / "src" / "lib.rs").write_text(
                "pub mod traits;\n"
                "use ::serde::Serialize;\n"
                "pub struct Thing;\n"
                "pub trait SubTrait: SuperTrait {}\n"
                "impl crate::traits::GenTrait<crate::traits::MyUnion> for Thing {}\n",
                encoding="utf-8",
            )

            # Python: generic base class Base[pkg.Item]
            (repo / "py" / "pkg" / "__init__.py").write_text("", encoding="utf-8")
            (repo / "py" / "pkg" / "base.py").write_text(
                "class Base:\n    pass\n",
                encoding="utf-8",
            )
            (repo / "py" / "pkg" / "child.py").write_text(
                "from .base import Base\n\nclass Child(Base[pkg.Item]):\n    pass\n",
                encoding="utf-8",
            )

            # TypeScript: generic extends & implements
            (repo / "web" / "types.ts").write_text(
                "export class BaseBox<T> { val!: T; }\nexport interface Box<T> { val: T; }\n",
                encoding="utf-8",
            )
            (repo / "web" / "impl.ts").write_text(
                'import { BaseBox, Box } from "./types";\n'
                "export class Impl extends BaseBox<string> implements Box<number> {}\n",
                encoding="utf-8",
            )

            # Lean 4 + .hlean: structure extends, class extends, constant
            (repo / "lean" / "Demo" / "Base.lean").write_text(
                "structure BaseStruct where\n  x : Nat\n\n"
                "class BaseClass (a : Type) where\n  f : a\n",
                encoding="utf-8",
            )
            (repo / "lean" / "Demo" / "Ext.lean").write_text(
                "import Demo.Base\n\n"
                "structure SubStruct extends BaseStruct where\n  y : Nat\n\n"
                "class SubClass (a : Type) extends BaseClass a where\n  g : a\n\n"
                "constant myConst : Nat\n",
                encoding="utf-8",
            )
            (repo / "lean" / "Demo" / "Extra.hlean").write_text(
                "def extraDef : Nat := 1\n",
                encoding="utf-8",
            )

            doc = extract_fdu_graph.extract_slice(repo, "lang", use_fdu=True)
            edges: list[dict[str, Any]] = doc["edges"]

            # Rust ::serde::Serialize -> external text "serde" (not "")
            serde_edges = [
                e
                for e in edges
                if e["from"] == "lang:crates/demo/src/lib.rs"
                and e["resolution"] == "external"
                and e["kind"] == "imports"
            ]
            self.assertEqual([e["text"] for e in serde_edges], ["serde"])

            # Rust union entity_kind + atlas_data CODE_KIND_MAP == 0 (Type)
            self.assertEqual(atlas_data.CODE_KIND_MAP["union"], 0)
            union_nodes = [
                n for n in doc["nodes"] if n["kind"] == "entity" and n["name"] == "MyUnion"
            ]
            self.assertEqual(len(union_nodes), 1)
            self.assertEqual(union_nodes[0]["entity_kind"], "union")

            # Rust supertrait extends + generic GenTrait<MyUnion> implements
            resolved_details = {
                (e["from"], e.get("to"), e["kind"], e["text"])
                for e in edges
                if e["resolution"] == "resolved"
            }
            self.assertIn(
                (
                    "lang:crates/demo/src/lib.rs",
                    "lang:crates/demo/src/traits.rs",
                    "extends",
                    "SuperTrait",
                ),
                resolved_details,
            )
            self.assertIn(
                (
                    "lang:crates/demo/src/lib.rs",
                    "lang:crates/demo/src/traits.rs",
                    "implements",
                    "GenTrait",
                ),
                resolved_details,
            )

            # Python Base[pkg.Item] resolves cleanly to Base
            self.assertIn(
                (
                    "lang:py/pkg/child.py:class:Child",
                    "lang:py/pkg/base.py:class:Base",
                    "extends",
                    "Base",
                ),
                resolved_details,
            )

            # TypeScript BaseBox<string> and Box<number> resolve cleanly
            self.assertIn(
                ("lang:web/impl.ts", "lang:web/types.ts", "extends", "BaseBox"),
                resolved_details,
            )
            self.assertIn(
                ("lang:web/impl.ts", "lang:web/types.ts", "implements", "Box"),
                resolved_details,
            )

            # Lean structure/class extends + constant kind + .hlean support
            lean_ext_edges = [
                e
                for e in edges
                if e["from"] == "lang:lean/Demo/Ext.lean"
                and e.get("to") == "lang:lean/Demo/Base.lean"
                and e["kind"] == "extends"
                and e["resolution"] == "resolved"
            ]
            self.assertEqual(len(lean_ext_edges), 1)
            self.assertIn("BaseStruct", lean_ext_edges[0]["text"])
            self.assertIn("BaseClass", lean_ext_edges[0]["text"])

            const_nodes = [
                n for n in doc["nodes"] if n["kind"] == "entity" and n["name"] == "myConst"
            ]
            self.assertEqual(len(const_nodes), 1)
            self.assertEqual(const_nodes[0]["entity_kind"], "constant")

            hlean_ents = [
                n for n in doc["nodes"] if n["kind"] == "entity" and n["name"] == "extraDef"
            ]
            self.assertEqual(len(hlean_ents), 1)

    def test_ignored_broken_file_isolated_and_coverage_accounting_exact(self) -> None:
        # 1. Ignored broken file inside an admitted dir must never poison parse_error_files or complete.
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-igbroken-") as tmp:
            repo = Path(tmp) / "repo"
            (repo / "src").mkdir(parents=True)
            (repo / ".gitignore").write_text("src/ignored_broken.py\n", encoding="utf-8")
            (repo / "src" / "ok.py").write_text(
                "def healthy() -> int:\n    return 1\n", encoding="utf-8"
            )
            (repo / "src" / "ignored_broken.py").write_text("def broken(:\n", encoding="utf-8")

            snap = fdu_graph.extract_native_snapshot(repo)
            self.assertIsNotNone(snap)
            assert snap is not None
            self.assertTrue(snap.complete)
            self.assertEqual(snap.parse_error_files, 0)
            self.assertNotIn("src/ignored_broken.py", {f.rel_path for f in snap.files})
            self.assertEqual({e.name for e in snap.entities_by_path["src/ok.py"]}, {"healthy"})

            doc = extract_fdu_graph.extract_slice(repo, "igb", use_fdu=True)
            self.assertTrue(doc["summary"]["complete"])
            self.assertEqual(doc["summary"]["coverage"]["unreliable_files"], 0)
            self.assertEqual(doc["summary"]["coverage"]["complete_files"], 1)

        # 2. Coverage accounting on {ok.py, broken.py, latin1.py}: no double counting!
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-cov-") as tmp:
            repo = Path(tmp) / "repo"
            repo.mkdir()
            (repo / "ok.py").write_text("def ok() -> int:\n    return 1\n", encoding="utf-8")
            (repo / "broken.py").write_text("def broken(:\n", encoding="utf-8")
            (repo / "latin1.py").write_bytes(b"x = \xe9\n")

            snap = fdu_graph.extract_native_snapshot(repo)
            self.assertIsNotNone(snap)
            assert snap is not None
            self.assertFalse(snap.complete)
            self.assertEqual(snap.admitted_files, 1)
            self.assertEqual(snap.parse_error_files, 1)
            self.assertEqual(snap.unsupported_files, 1)
            self.assertEqual(snap.capped_files, 0)
            self.assertEqual(snap.io_error_files, 0)

            doc = extract_fdu_graph.extract_slice(repo, "cov", use_fdu=True)
            cov = doc["summary"]["coverage"]
            self.assertFalse(doc["summary"]["complete"])
            self.assertEqual(cov["complete_files"], 1)
            self.assertEqual(cov["unreliable_files"], 1)
            self.assertEqual(cov["unsupported_files"], 1)
            self.assertEqual(cov["capped_files"], 0)
            self.assertEqual(cov["unread_files"], 0)
            total_outcomes = (
                cov["complete_files"]
                + cov["inapplicable_files"]
                + cov["unread_files"]
                + cov["unsupported_files"]
                + cov["capped_files"]
                + cov["unreliable_files"]
            )
            self.assertEqual(total_outcomes, 3)

    def test_git_worktree_file_excluded_and_github_dir_included(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-gitwt-") as tmp:
            repo = Path(tmp) / "worktree"
            (repo / ".github" / "workflows").mkdir(parents=True)
            (repo / ".github" / "scripts").mkdir(parents=True)
            (repo / "submod").mkdir(parents=True)
            (repo / "src").mkdir(parents=True)

            (repo / ".git").write_text("gitdir: /secret/local/path/.git/worktrees/wt\n", "utf-8")
            (repo / "submod" / ".git").write_text("gitdir: ../../.git/modules/submod\n", "utf-8")
            (repo / ".github" / "workflows" / "ci.yml").write_text("name: CI\n", "utf-8")
            (repo / ".github" / "scripts" / "check.py").write_text(
                "def ci_check() -> bool:\n    return True\n", "utf-8"
            )
            (repo / "src" / "app.py").write_text("def run() -> None:\n    pass\n", "utf-8")

            for use_fdu in (True, False):
                doc = extract_fdu_graph.extract_slice(repo, "wt", use_fdu=use_fdu)
                paths = {n["path"] for n in doc["nodes"] if n["kind"] == "file"}
                self.assertNotIn(".git", paths)
                self.assertNotIn("submod/.git", paths)
                self.assertIn(".github/workflows/ci.yml", paths)
                self.assertIn(".github/scripts/check.py", paths)
                self.assertIn("src/app.py", paths)
                ents = {n["name"] for n in doc["nodes"] if n["kind"] == "entity"}
                self.assertIn("ci_check", ents)

    def test_resolution_nodenext_root_dot_python_init_and_local_shadowing(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-res-") as tmp:
            repo = Path(tmp) / "repo"
            (repo / "web" / "dir_cts").mkdir(parents=True)
            (repo / "pkg").mkdir(parents=True)
            (repo / "crates" / "demo" / "src").mkdir(parents=True)
            (repo / "shadow_ts").mkdir(parents=True)
            (repo / "shadow_py").mkdir(parents=True)

            # Root-level JS `import "."` -> index.ts
            (repo / "index.ts").write_text("export const ROOT = 1;\n", encoding="utf-8")
            (repo / "root_app.ts").write_text('import { ROOT } from ".";\n', encoding="utf-8")

            # NodeNext ESM TS remapping (.js->.ts, .mjs->.mts, .cjs->.cts, .jsx->.tsx, index.cts)
            (repo / "web" / "types.ts").write_text("export interface Box {}\n", encoding="utf-8")
            (repo / "web" / "mod.mts").write_text("export const M = 1;\n", encoding="utf-8")
            (repo / "web" / "cjs_mod.cts").write_text("export const C = 2;\n", encoding="utf-8")
            (repo / "web" / "view.tsx").write_text("export function View() {}\n", encoding="utf-8")
            (repo / "web" / "dir_cts" / "index.cts").write_text(
                "export const IDX = 3;\n", encoding="utf-8"
            )
            (repo / "web" / "app.ts").write_text(
                'import { Box } from "./types.js";\n'
                'import { M } from "./mod.mjs";\n'
                'import { C } from "./cjs_mod.cjs";\n'
                'import { View } from "./view.jsx";\n'
                'import { IDX } from "./dir_cts";\n'
                "export const ALL = [M, C, IDX, View];\n",
                encoding="utf-8",
            )

            # Python `from . import PKG_VERSION` -> pkg/__init__.py
            (repo / "pkg" / "__init__.py").write_text('PKG_VERSION = "1.0"\n', encoding="utf-8")
            (repo / "pkg" / "app.py").write_text(
                "from . import PKG_VERSION\n",
                encoding="utf-8",
            )

            # Local shadowing: Rust, TS, Python
            (repo / "crates" / "demo" / "Cargo.toml").write_text(
                '[package]\nname = "demo"\nversion = "0.1.0"\n', encoding="utf-8"
            )
            (repo / "crates" / "demo" / "src" / "a.rs").write_text(
                "pub trait LocalTrait {}\n", encoding="utf-8"
            )
            (repo / "crates" / "demo" / "src" / "b.rs").write_text(
                "trait LocalTrait {}\npub struct Thing;\nimpl LocalTrait for Thing {}\n",
                encoding="utf-8",
            )
            (repo / "shadow_ts" / "a.ts").write_text(
                "export interface LocalIface {}\n", encoding="utf-8"
            )
            (repo / "shadow_ts" / "b.ts").write_text(
                "interface LocalIface {}\nexport class Impl implements LocalIface {}\n",
                encoding="utf-8",
            )
            (repo / "shadow_py" / "a.py").write_text("class Base:\n    pass\n", encoding="utf-8")
            (repo / "shadow_py" / "b.py").write_text(
                "class Base:\n    pass\n\nclass Sub(Base):\n    pass\n",
                encoding="utf-8",
            )

            doc = extract_fdu_graph.extract_slice(repo, "res", use_fdu=True)
            resolved = {
                (e["from"], e.get("to"), e["kind"])
                for e in doc["edges"]
                if e["resolution"] == "resolved"
            }

            # Root JS import "."
            self.assertIn(("res:root_app.ts", "res:index.ts", "imports"), resolved)
            # NodeNext ESM TS remappings
            self.assertIn(("res:web/app.ts", "res:web/types.ts", "imports"), resolved)
            self.assertIn(("res:web/app.ts", "res:web/mod.mts", "imports"), resolved)
            self.assertIn(("res:web/app.ts", "res:web/cjs_mod.cts", "imports"), resolved)
            self.assertIn(("res:web/app.ts", "res:web/view.tsx", "imports"), resolved)
            self.assertIn(("res:web/app.ts", "res:web/dir_cts/index.cts", "imports"), resolved)
            # Python `from . import PKG_VERSION` -> __init__.py
            self.assertIn(("res:pkg/app.py", "res:pkg/__init__.py", "imports"), resolved)
            # Local shadowing must NOT emit spurious cross-file edges to `a.*`
            self.assertNotIn(
                (
                    "res:crates/demo/src/b.rs",
                    "res:crates/demo/src/a.rs",
                    "implements",
                ),
                resolved,
            )
            self.assertNotIn(("res:shadow_ts/b.ts", "res:shadow_ts/a.ts", "implements"), resolved)
            self.assertNotIn(
                ("res:shadow_py/b.py:class:Sub", "res:shadow_py/a.py:class:Base", "extends"),
                resolved,
            )
            self.assertIn(
                ("res:shadow_py/b.py:class:Sub", "res:shadow_py/b.py:class:Base", "extends"),
                resolved,
            )

    def test_include_entities_false_no_dangling_keys_and_topological_entity_order(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-noent-") as tmp:
            repo = Path(tmp) / "repo"
            repo.mkdir()
            (repo / "base.py").write_text("class Base:\n    pass\n", encoding="utf-8")
            (repo / "sub.py").write_text(
                "from .base import Base\n\nclass Sub(Base):\n    pass\n",
                encoding="utf-8",
            )

            for use_fdu in (True, False):
                doc = extract_fdu_graph.extract_slice(
                    repo, "noent", include_entities=False, use_fdu=use_fdu
                )
                entity_nodes = [n for n in doc["nodes"] if n["kind"] == "entity"]
                self.assertEqual(entity_nodes, [])
                node_keys = {n["key"] for n in doc["nodes"]}
                for edge in doc["edges"]:
                    self.assertIn(edge["from"], node_keys, f"Dangling edge from: {edge}")
                    if edge["resolution"] == "resolved" and "to" in edge:
                        self.assertIn(edge["to"], node_keys, f"Dangling edge to: {edge}")
                resolved = {
                    (e["from"], e.get("to"), e["kind"])
                    for e in doc["edges"]
                    if e["resolution"] == "resolved"
                }
                self.assertIn(("noent:sub.py", "noent:base.py", "extends"), resolved)

        # Verify topological parent-before-child ordering is preserved even when byte_start=None
        # and child.name < parent.name.
        parent_ent = fdu_graph.NativeEntity(
            native_key="e:0",
            parent_native_key=None,
            rel_path="mod.py",
            name="ZParent",
            native_kind="class",
            entity_kind="class",
            language="python",
            producer="fdu-ruff-python",
            line_start=1,
            line_end=10,
            byte_start=None,
            byte_end=None,
        )
        child_ent = fdu_graph.NativeEntity(
            native_key="e:1",
            parent_native_key="e:0",
            rel_path="mod.py",
            name="AChild",
            native_kind="method",
            entity_kind="method",
            language="python",
            producer="fdu-ruff-python",
            line_start=1,
            line_end=5,
            byte_start=None,
            byte_end=None,
        )
        vizz_ents, _ = extract_fdu_graph._convert_native_file_structure(
            "r:mod.py",
            "mod.py",
            "python",
            "",
            (parent_ent, child_ent),
            (),
            include_entities=True,
            rust_type_owners={},
            rust_trait_owners={},
            py_class_owners={"ZParent": []},
            js_type_owners={},
            lean_class_owners={},
            entity_to_file_rel={},
        )
        self.assertEqual([e["name"] for e in vizz_ents], ["ZParent", "AChild"])
        self.assertEqual(vizz_ents[0]["parent"], "r:mod.py")
        self.assertEqual(vizz_ents[1]["parent"], vizz_ents[0]["key"])

    def test_plan_graph_roots_and_pack_disjoint_batches_iterative(self) -> None:
        # 1. _pack_disjoint_batches packs nested dirs into minimal pairwise-disjoint batches.
        batches = fdu_graph._pack_disjoint_batches(["", "a", "a/b", "c", "c/d"])
        self.assertEqual(len(batches), 3)
        for batch in batches:
            for i, d1 in enumerate(batch):
                for j, d2 in enumerate(batch):
                    if i == j:
                        continue
                    self.assertFalse(d1 == "" or d2.startswith(d1 + "/"))

        # 2. Mixed clean/dirty tree, root dotfile, ignored dir, ignored sibling file, single-visit.
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-plan-") as tmp:
            root = Path(tmp) / "repo"
            (root / "clean_sub" / "nested").mkdir(parents=True)
            (root / "mixed" / "ignored_sub").mkdir(parents=True)
            (root / "mixed" / "clean_leaf").mkdir(parents=True)
            (root / "dirty_files").mkdir(parents=True)
            (root / ".github" / "scripts").mkdir(parents=True)

            (root / ".root_tool.py").write_text("x = 1\n", encoding="utf-8")
            (root / "clean_sub" / "a.py").write_text("x = 1\n", encoding="utf-8")
            (root / "clean_sub" / "nested" / "b.py").write_text("x = 1\n", encoding="utf-8")
            (root / "mixed" / "direct.py").write_text("x = 1\n", encoding="utf-8")
            (root / "mixed" / "ignored_sub" / "skip.py").write_text("x = 1\n", encoding="utf-8")
            (root / "mixed" / "clean_leaf" / "leaf.py").write_text("x = 1\n", encoding="utf-8")
            (root / "dirty_files" / "kept.py").write_text("x = 1\n", encoding="utf-8")
            (root / "dirty_files" / "ignored_sib.py").write_text("def bad(:\n", encoding="utf-8")
            (root / ".github" / "scripts" / "ci.py").write_text("x = 1\n", encoding="utf-8")

            structured = [
                ".root_tool.py",
                "clean_sub/a.py",
                "clean_sub/nested/b.py",
                "mixed/direct.py",
                "mixed/clean_leaf/leaf.py",
                "dirty_files/kept.py",
                ".github/scripts/ci.py",
            ]
            full_roots, shallow_batches, staged_files = fdu_graph._plan_graph_roots(
                root.resolve(),
                structured,
                fdu_graph.DEFAULT_SKIP_DIRS,
                allowed_paths=frozenset(structured),
            )
            self.assertIn("clean_sub", full_roots)
            self.assertIn("mixed/clean_leaf", full_roots)
            self.assertIn(".github", full_roots)
            self.assertEqual(staged_files, ["dirty_files/kept.py"])
            shallow_flat = {d for batch in shallow_batches for d in batch}
            self.assertIn("", shallow_flat)
            self.assertIn("mixed", shallow_flat)

            # Exact single-visit coverage invariant across all 3 partitions.
            for rel in structured:
                parent = posixpath.dirname(rel)
                hits = 0
                for fr in full_roots:
                    if fr == "" or rel.startswith(fr + "/"):
                        hits += 1
                if parent in shallow_flat:
                    hits += 1
                if rel in staged_files:
                    hits += 1
                self.assertEqual(hits, 1, f"Expected single-visit coverage for {rel}, got {hits}")

        # 3. Iterative traversal handles depth exceeding Python's recursion limit.
        with tempfile.TemporaryDirectory(prefix="vizz-fdu-deep-") as tmp:
            root = Path(tmp) / "r"
            depth = 180
            cur = root
            parts: list[str] = []
            for _ in range(depth):
                cur = cur / "d"
                parts.append("d")
            cur.mkdir(parents=True)
            (cur / "leaf.py").write_text("x = 1\n", encoding="utf-8")
            deep_rel = "/".join([*parts, "leaf.py"])

            old_limit = sys.getrecursionlimit()
            sys.setrecursionlimit(150)
            try:
                full_roots, shallow_batches, staged_files = fdu_graph._plan_graph_roots(
                    root.resolve(),
                    [deep_rel],
                    fdu_graph.DEFAULT_SKIP_DIRS,
                    allowed_paths=frozenset({deep_rel}),
                )
            finally:
                sys.setrecursionlimit(old_limit)
            self.assertEqual(full_roots, [""])
            self.assertEqual(shallow_batches, [])
            self.assertEqual(staged_files, [])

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

            # fdu.report FduError logs warning, returns None, and extract_slice falls back cleanly.
            fallback_repo = tmp_root / "fallback"
            fallback_repo.mkdir()
            (fallback_repo / ".gitignore").write_text("ignored_secret.py\n", encoding="utf-8")
            (fallback_repo / "app.py").write_text("def fallback_fn() -> int:\n    return 1\n")
            (fallback_repo / "ignored_secret.py").write_text("SECRET = 1\n")
            err_buf = io.StringIO()
            with (
                redirect_stderr(err_buf),
                mock.patch.object(fdu, "report", side_effect=fdu.FduError("simulated error")),
            ):
                self.assertIsNone(fdu_graph.extract_native_snapshot(fallback_repo))
                fallback_doc = extract_fdu_graph.extract_slice(fallback_repo, "fb", use_fdu=True)
            self.assertIn("warning:", err_buf.getvalue())
            self.assertEqual(fallback_doc["inventory"]["scope"]["projection"], "spike-code-graph")
            fb_ents = {n["name"] for n in fallback_doc["nodes"] if n["kind"] == "entity"}
            self.assertIn("fallback_fn", fb_ents)

            # If fdu.report succeeds and prepare_graph fails, warn AND retain .gitignore-filtered
            # file list (never falling back to unfiltered os.walk!).
            pg_err_buf = io.StringIO()
            with (
                redirect_stderr(pg_err_buf),
                mock.patch.object(fdu, "prepare_graph", side_effect=OSError("no hardlinks")),
            ):
                partial_snap = fdu_graph.extract_native_snapshot(fallback_repo)
                self.assertIsNotNone(partial_snap)
                assert partial_snap is not None
                self.assertFalse(partial_snap.structure_available)
                self.assertNotIn("ignored_secret.py", {f.rel_path for f in partial_snap.files})
                pg_doc = extract_fdu_graph.extract_slice(
                    fallback_repo, "pgfb", use_fdu=True, _snapshot=partial_snap
                )
            self.assertIn("warning:", pg_err_buf.getvalue())
            self.assertIn("prepare_graph", pg_err_buf.getvalue())
            self.assertEqual(pg_doc["inventory"]["scope"]["projection"], "spike-code-graph")
            pg_paths = {n["path"] for n in pg_doc["nodes"] if n["kind"] == "file"}
            self.assertIn("app.py", pg_paths)
            self.assertNotIn("ignored_secret.py", pg_paths)
            pg_ents = {n["name"] for n in pg_doc["nodes"] if n["kind"] == "entity"}
            self.assertIn("fallback_fn", pg_ents)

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
            fdu_graph.map_native_entity_kind("function", language="lean", modifiers=("constant",)),
            "constant",
        )
        self.assertEqual(
            fdu_graph.map_native_entity_kind("function", language="lean", modifiers=()),
            "def",
        )
        self.assertEqual(
            fdu_graph.map_native_entity_kind("union", language="rust", modifiers=("pub",)),
            "union",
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
            self.assertEqual(doc["summary"]["coverage"]["unreliable_files"], 1)
            self.assertEqual(doc["summary"]["coverage"]["complete_files"], 1)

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
