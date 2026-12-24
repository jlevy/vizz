"""End-to-end and security unit tests for the Mathlib4 Code River & Multi-Granularity Atlas."""

from __future__ import annotations

import base64
import gzip
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr
from pathlib import Path
from unittest import mock

from tests.test_atlas import run_node_contract_suite
from vizz import atlas_data, build_mathlib4_atlas, extract_mathlib4
from vizz._assets import web_dir

HERE = Path(__file__).resolve().parent
WEB_DIR = web_dir()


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


class TestMathlib4Atlas(unittest.TestCase):
    def test_code_river_contract_suite(self) -> None:
        run_node_contract_suite(self, "test_code_river.mjs", min_passes=6)

    def test_tooltip_dock_contract_suite(self) -> None:
        run_node_contract_suite(self, "test_tooltip_dock.mjs", min_passes=5)

    def test_canvas_motion_contract_suite(self) -> None:
        run_node_contract_suite(self, "test_canvas_motion.mjs", min_passes=2)

    def test_motion_design_system_consistency(self) -> None:
        css = (WEB_DIR / "atlas.css").read_text(encoding="utf-8")
        # 1. Metabrowser motion tokens must be defined in atlas.css
        for tok in (
            "--transition-fast:",
            "--motion-reveal:",
            "--transition-theme:",
            "--viz-hover-duration:",
            "--viz-hover-ease:",
            "--viz-layout-duration:",
            "--viz-layout-ease:",
            "--viz-data-mark-hover-filter:",
        ):
            self.assertIn(tok, css, f"Missing Metabrowser motion token {tok} in atlas.css")

        # 2. Zero hardcoded transition millisecond literals outside :root and prefers-reduced-motion
        no_comments = re.sub(r"/\*[\s\S]*?\*/", "", css)
        no_root = re.sub(r":root\s*\{[^}]*\}", "", no_comments)
        no_reduce = re.sub(
            r"@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\}\s*\}", "", no_root
        )
        for m in re.finditer(r"transition\s*:([^;]+);", no_reduce):
            val = m.group(1)
            # Allow `0s` instant visibility flips on reveal; forbid hardcoded non-zero ms/s durations
            bad = re.findall(r"(?<![A-Za-z0-9_-])(?:[1-9]\d*(?:\.\d+)?|0\.\d+)(?:ms|s)\b", val)
            self.assertEqual(
                bad, [], f"Hardcoded transition duration in atlas.css: transition:{val}"
            )

        # 3. Every :hover rule's base selector must declare a transition in atlas.css
        blocks: dict[str, str] = {}
        for sel, body in re.findall(r"([^{}]+)\{([^{}]+)\}", no_comments):
            for part in sel.split(","):
                k = part.strip()
                blocks[k] = blocks.get(k, "") + "\n" + body
        for sel in blocks:
            if ":hover" not in sel:
                continue
            base = re.sub(r":hover\b", "", sel).strip()
            # Descendant hover animations (e.g. `.hover-thumb-col:hover .hover-thumb-frame`)
            # are checked against their target element's own base rule.
            target = base.split()[-1] if " " in base else base
            self.assertIn(
                "transition",
                blocks.get(target, ""),
                f"Hover selector `{sel}` target `{target}` has no transition declaration in atlas.css",
            )

        # 4. Both atlas shells must use shared CanvasMotion.createStageCompositor
        for js_name in ("atlas_app.js", "mathlib4_app.js"):
            js = (WEB_DIR / js_name).read_text(encoding="utf-8")
            self.assertIn("CanvasMotion", js, f"{js_name} must wire shared CanvasMotion")
            self.assertIn(
                "createStageCompositor",
                js,
                f"{js_name} must use CanvasMotion.createStageCompositor",
            )

    def test_extract_and_build_synthetic_mathlib4_repo_with_security_guards(self) -> None:
        with tempfile.TemporaryDirectory(prefix="fdu-mathlib4-test-") as tmp:
            tmp_root = Path(tmp)
            secret = tmp_root / "outside-secret.lean"
            secret.write_text(
                "-- TOP_SECRET_OUTSIDE_REPO\ntheorem leaked : True := trivial\n", encoding="utf-8"
            )

            repo = tmp_root / "mathlib4-mini"
            (repo / "Mathlib" / "Algebra" / "Group").mkdir(parents=True)
            (repo / "Mathlib" / "Analysis" / "Normed").mkdir(parents=True)
            (repo / "Mathlib" / "Tactic").mkdir(parents=True)

            # Symlink escape inside Mathlib/ must be skipped cleanly
            (repo / "Mathlib" / "Algebra" / "EscapeLink.lean").symlink_to(secret)

            (repo / "Mathlib" / "Init.lean").write_text(
                "module\n/-! # Mathlib Init -/\ndef baseConst : Nat := 1\n",
                encoding="utf-8",
            )
            (repo / "Mathlib" / "Tactic" / "Ring.lean").write_text(
                'module -- shake: keep-all\npublic import Mathlib.Init\nmacro "ring_demo" : tactic => `(tactic| rfl)\n',
                encoding="utf-8",
            )
            (repo / "Mathlib" / "Algebra" / "Group" / "Basic.lean").write_text(
                "module\npublic meta import Mathlib.Init\nimport Mathlib.Tactic.Ring\n"
                "/-! # Group Basics -/\n"
                "class DemoGroup (G : Type) where\n  mul : G -> G -> G\n"
                "instance : DemoGroup Nat := ⟨Nat.add⟩\n"
                "lemma mul_refl (n : Nat) : n = n := rfl\n"
                "theorem group_main' (n : Nat) : n = n := rfl\n",
                encoding="utf-8",
            )
            (repo / "Mathlib" / "Analysis" / "Normed" / "Basic.lean").write_text(
                "module\npublic import Mathlib.Algebra.Group.Basic\n"
                "/-- Normed space demo -/\n"
                "structure NormedDemo (X : Type) where\n  norm : X -> Nat\n"
                "theorem normed_gap : True := by\n  sorry\n",
                encoding="utf-8",
            )

            _git_run(repo, "init", "-q")
            _git_run(repo, "config", "user.name", "Tester")
            _git_run(repo, "config", "user.email", "t@example.com")

            env1 = {
                "GIT_AUTHOR_DATE": "2023-06-15T12:00:00Z",
                "GIT_COMMITTER_DATE": "2023-06-15T12:00:00Z",
            }
            _git_run(repo, "add", "Mathlib/Init.lean", "Mathlib/Tactic/Ring.lean")
            _git_run(
                repo,
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-q",
                "-m",
                "feat(Tactic): port Init and Ring (#101)",
                extra_env=env1,
            )

            env2 = {
                "GIT_AUTHOR_DATE": "2025-11-10T12:00:00Z",
                "GIT_COMMITTER_DATE": "2025-11-10T12:00:00Z",
            }
            _git_run(
                repo,
                "add",
                "Mathlib/Algebra/Group/Basic.lean",
                "Mathlib/Analysis/Normed/Basic.lean",
            )
            _git_run(
                repo,
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-q",
                "-m",
                "refactor(Algebra): add group & normed module system (#102)",
                extra_env=env2,
            )

            # Inject gpgsig header + malicious repository-local .git/config hook to prove C1 hardening
            sentinel = tmp_root / "pwned.txt"
            hook = tmp_root / "evil-gpg.sh"
            hook.write_text(f"#!/bin/sh\necho PWNED > '{sentinel}'\n", encoding="utf-8")
            hook.chmod(0o755)
            raw_commit = _git_output(repo, "cat-file", "-p", "HEAD")
            hdr, _, body = raw_commit.partition("\n\n")
            signed_oid = _git_output(
                repo,
                "hash-object",
                "-t",
                "commit",
                "-w",
                "--stdin",
                stdin_text=(
                    f"{hdr}\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n"
                    f" fake\n -----END PGP SIGNATURE-----\n\n{body}"
                ),
            ).strip()
            _git_run(repo, "update-ref", "HEAD", signed_oid)
            _git_run(repo, "config", "log.showSignature", "true")
            _git_run(repo, "config", "gpg.program", str(hook))
            _git_run(repo, "config", "diff.external", str(hook))

            out_json = tmp_root / "out" / "mathlib4-data.json"
            with mock.patch.dict(
                os.environ, {"GIT_DIR": str(tmp_root / "poisoned.git")}, clear=False
            ):
                data = extract_mathlib4.extract_mathlib4(repo, out_json, max_embed_files=10)
            self.assertFalse(
                sentinel.exists(), "Untrusted mathlib4 repo .git/config hook must never execute"
            )

            self.assertEqual(data["stats"]["files"], 4)
            self.assertEqual(data["stats"]["edges"], 4)
            self.assertEqual(data["stats"]["maxDepth"], 3)
            self.assertEqual(data["stats"]["totalPrs"], 2)
            self.assertNotIn("TOP_SECRET_OUTSIDE_REPO", json.dumps(data))

            # Verify Mathlib.Init reaches all 3 downstream files in the DAG
            ws_by_path: dict[str, int] = {row[1]: row[10] for row in data["files"]}
            self.assertEqual(ws_by_path["Mathlib/Init.lean"], 3)
            self.assertEqual(ws_by_path["Mathlib/Analysis/Normed/Basic.lean"], 0)

            out_html = tmp_root / "dist" / "mathlib4-atlas.html"
            built = build_mathlib4_atlas.build_mathlib4_atlas(
                out_path=out_html,
                data_json_path=out_json,
                fonts_dir=None,
            )
            self.assertEqual(built, out_html)
            html = out_html.read_text(encoding="utf-8")
            self.assertNotIn("__DATA_JSON__", html)
            self.assertNotIn("__JS_BUNDLE__", html)
            self.assertNotIn("__BASE_CSS__", html)
            self.assertIn("CodeRiver", html)
            self.assertIn("vizdoc-ir/1", html)
            self.assertIn(
                'id="reader-card" class="reader-card" role="dialog" aria-modal="true"', html
            )
            self.assertIn('id="modal-bg" class="modal-bg" role="dialog" aria-modal="true"', html)
            self.assertIn('<div class="reader-minimap-vp" id="reader-fit-vp"></div>', html)
            # Reuse shared atlas.css page, plate, tooltip, modal, and reader structure
            for shared_cls in (
                'class="deck"',
                'class="page"',
                'class="dist-box"',
                'class="plates-stack"',
                'class="hover-text-col"',
                'class="hover-thumb-col is-empty"',
                'class="modal-head"',
                'class="reader-head"',
                'class="reader-minimap-col"',
            ):
                self.assertIn(
                    shared_cls,
                    html,
                    f"mathlib4-atlas.html must reuse shared atlas.css {shared_cls}",
                )
            self.assertNotIn("TOP_SECRET_OUTSIDE_REPO", html)

            gz_m = re.search(
                r'<script id="mathlib4-content-gz" type="application/gzip\+base64">(.*?)</script>',
                html,
                re.DOTALL,
            )
            self.assertIsNotNone(gz_m)
            assert gz_m is not None
            raw_gz = base64.b64decode(gz_m.group(1).strip())
            self.assertEqual(
                raw_gz[4:8], b"\x00\x00\x00\x00", "gzip header mtime must be zeroed for determinism"
            )
            archive = json.loads(gzip.decompress(raw_gz).decode("utf-8"))
            self.assertIn("Mathlib/Init.lean", archive)
            self.assertNotIn("Mathlib/Algebra/EscapeLink.lean", archive)

    def test_typography_design_system_uses_sans_for_data_and_serif_for_docs(self) -> None:
        css = (WEB_DIR / "atlas.css").read_text(encoding="utf-8")
        hero_p = re.search(r"\.hero p\s*\{([^}]*)\}", css)
        reader_t = re.search(r"\.reader-title\s*\{([^}]*)\}", css)
        md_reader = re.search(r"\.md-reader\s*\{([^}]*)\}", css)
        self.assertIsNotNone(hero_p)
        self.assertIsNotNone(reader_t)
        self.assertIsNotNone(md_reader)
        assert hero_p is not None and reader_t is not None and md_reader is not None
        self.assertIn(
            "var(--font-sans)", hero_p.group(1), ".hero p data/chrome summary must use Source Sans"
        )
        self.assertNotIn("var(--font-serif)", hero_p.group(1))
        self.assertIn(
            "var(--font-sans)",
            reader_t.group(1),
            ".reader-title filename/module header must use Source Sans",
        )
        self.assertNotIn("var(--font-serif)", reader_t.group(1))
        self.assertIn(
            "var(--font-serif)", md_reader.group(1), ".md-reader document prose must use PT Serif"
        )

    def test_content_archive_script_breakout_rejected(self) -> None:
        with tempfile.TemporaryDirectory(prefix="fdu-mathlib4-sec-") as tmp:
            tmp_root = Path(tmp)
            data_path = tmp_root / "mathlib4-data.json"
            data_path.write_text('{"stats":{"files":0}}', encoding="utf-8")
            bad_arch = data_path.with_suffix(".content.gz.b64")
            bad_arch.write_text("</script><script>alert(1)</script>", encoding="ascii")
            with self.assertRaises(ValueError):
                build_mathlib4_atlas.build_mathlib4_atlas(
                    out_path=tmp_root / "dist" / "bad.html",
                    data_json_path=data_path,
                    fonts_dir=None,
                )

    def test_scan_lean_file_comment_traps_docstrings_and_crlf(self) -> None:
        with tempfile.TemporaryDirectory(prefix="fdu-mathlib4-scan-") as tmp:
            fp = Path(tmp) / "Trap.lean"
            content = (
                "-- line comment with /- should not open block comment\r\n"
                "public import Mathlib.Init\r\n"
                "/-!\r\n"
                "theorem fake_doc_theorem : True := sorry\r\n"
                "-/\r\n"
                "theorem real_theorem : True := by\r\n"
                "  sorry\r\n"
                "def quoteChar : Char := '\"'\r\n"
                "def f' := g' + '\\x22'\r\n"
                "theorem after_char_lit : True := by\r\n"
                "  sorry\r\n"
            )
            fp.write_bytes(content.encode("utf-8"))
            loc, _nb, ents, _ax, sorries, imports, syms = extract_mathlib4.scan_lean_file(fp)
            self.assertEqual(loc, 11)
            self.assertEqual(imports, ["Mathlib.Init"])
            self.assertEqual(
                ents[0], 2, "both real theorems must count and docstring theorem must not"
            )
            self.assertEqual(
                sorries, 2, "live sorries before and after '\"' char literal must count"
            )
            self.assertEqual(
                syms[0][1], 6, "CRLF line numbering for real_theorem must be exact (line 6)"
            )
            sym_names = [s[2] for s in syms]
            self.assertIn(
                "after_char_lit",
                sym_names,
                "declaration after '\"' char literal must not be blanked",
            )

    def test_non_ascii_paths_zero_commit_repo_and_import_cycles(self) -> None:
        with tempfile.TemporaryDirectory(prefix="fdu-mathlib4-edge-") as tmp:
            tmp_root = Path(tmp)
            # 1. Zero-commit directory with cyclic imports D <- A <-> B, C -> A
            cyc_repo = tmp_root / "cyc"
            (cyc_repo / "Mathlib" / "Algebra").mkdir(parents=True)
            (cyc_repo / "Mathlib" / "Algebra" / "D.lean").write_text(
                "def d := 1\n", encoding="utf-8"
            )
            (cyc_repo / "Mathlib" / "Algebra" / "A.lean").write_text(
                "import Mathlib.Algebra.D\nimport Mathlib.Algebra.B\ndef a := 1\n", encoding="utf-8"
            )
            (cyc_repo / "Mathlib" / "Algebra" / "B.lean").write_text(
                "import Mathlib.Algebra.A\ndef b := 1\n", encoding="utf-8"
            )
            (cyc_repo / "Mathlib" / "Algebra" / "C.lean").write_text(
                "import Mathlib.Algebra.A\ndef c := 1\n", encoding="utf-8"
            )
            out_cyc = tmp_root / "cyc.json"
            cyc_data = extract_mathlib4.extract_mathlib4(cyc_repo, out_cyc)
            self.assertEqual(cyc_data["headSha"], "uncommitted")
            self.assertEqual(cyc_data["stats"]["cycleFiles"], 2)
            ws_map = {r[1]: r[10] for r in cyc_data["files"]}
            depth_map = {r[1]: r[9] for r in cyc_data["files"]}
            self.assertEqual(
                ws_map["Mathlib/Algebra/D.lean"],
                3,
                "bedrock D must reach A, B, and C across SCC cycle",
            )
            self.assertEqual(depth_map["Mathlib/Algebra/C.lean"], 2)

            # 2. Non-ASCII filename tracked in git history (core.quotepath=false)
            u_repo = tmp_root / "unicode-repo"
            (u_repo / "Mathlib" / "Algebra").mkdir(parents=True)
            u_file = u_repo / "Mathlib" / "Algebra" / "αβγ.lean"
            u_file.write_text("theorem greek_thm : True := trivial\n", encoding="utf-8")
            _git_run(u_repo, "init", "-q")
            _git_run(u_repo, "config", "user.name", "Tester")
            _git_run(u_repo, "config", "user.email", "t@example.com")
            _git_run(u_repo, "add", "Mathlib/Algebra/αβγ.lean")
            _git_run(
                u_repo,
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-q",
                "-m",
                "feat(Algebra): add greek (#9)",
            )

            out_u = tmp_root / "unicode.json"
            u_data = extract_mathlib4.extract_mathlib4(u_repo, out_u)
            prs_by_path: dict[str, int] = {r[1]: r[11] for r in u_data["files"]}
            self.assertEqual(prs_by_path.get("Mathlib/Algebra/αβγ.lean"), 1)

    def test_extract_and_build_under_c_locale_with_non_ascii_utf8(self) -> None:
        with tempfile.TemporaryDirectory(prefix="fdu-mathlib4-clocale-") as tmp:
            tmp_root = Path(tmp)
            repo = tmp_root / "utf8-repo"
            (repo / "Mathlib" / "Algebra").mkdir(parents=True)
            (repo / "Mathlib" / "Algebra" / "αβγ.lean").write_text(
                "/-! # Unicode — ∀ x, x → x -/\ntheorem unicode_thm (x : Nat) : x = x := rfl\n",
                encoding="utf-8",
            )
            _git_run(repo, "init", "-q")
            _git_run(repo, "config", "user.name", "Tester")
            _git_run(repo, "config", "user.email", "t@example.com")
            _git_run(repo, "add", "Mathlib/Algebra/αβγ.lean")
            _git_run(
                repo,
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-q",
                "-m",
                "feat(Algebra): add αβγ (#1)",
            )

            out_json = tmp_root / "out" / "data.json"
            out_html = tmp_root / "dist" / "atlas.html"
            c_env = atlas_data.sanitized_git_env(
                {
                    "LC_ALL": "C",
                    "LANG": "C",
                    "PYTHONUTF8": "0",
                    "PYTHONCOERCECLOCALE": "0",
                }
            )
            res_ext = subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "vizz.extract_mathlib4",
                    "--repo",
                    str(repo),
                    "--out",
                    str(out_json),
                ],
                env=c_env,
                capture_output=True,
                text=True,
                check=False,
                timeout=30,
            )
            self.assertEqual(
                res_ext.returncode, 0, f"extract_mathlib4 failed under LC_ALL=C:\n{res_ext.stderr}"
            )
            res_bld = subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "vizz.build_mathlib4_atlas",
                    "--data-json",
                    str(out_json),
                    "--out",
                    str(out_html),
                ],
                env=c_env,
                capture_output=True,
                text=True,
                check=False,
                timeout=30,
            )
            self.assertEqual(
                res_bld.returncode,
                0,
                f"build_mathlib4_atlas failed under LC_ALL=C:\n{res_bld.stderr}",
            )
            self.assertIn("αβγ.lean", out_json.read_text(encoding="utf-8"))
            self.assertIn("Mathlib4 Code River", out_html.read_text(encoding="utf-8"))
            # Also verify surrogateescape UTF-8 path recovery directly on all platforms
            surrogate_rel = "Mathlib/Algebra/" + "αβγ.lean".encode().decode(
                "ascii", errors="surrogateescape"
            )
            self.assertEqual(
                extract_mathlib4.decode_fs_text(surrogate_rel),
                "Mathlib/Algebra/αβγ.lean",
            )

    def test_git_history_first_parent_and_monotonic_months(self) -> None:
        with tempfile.TemporaryDirectory(prefix="fdu-mathlib4-mono-") as tmp:
            tmp_root = Path(tmp)
            repo = tmp_root / "mono-repo"
            (repo / "Mathlib" / "Algebra").mkdir(parents=True)
            _git_run(repo, "init", "-q", "-b", "main")
            _git_run(repo, "config", "user.name", "Tester")
            _git_run(repo, "config", "user.email", "t@example.com")

            # Commit 1 in 2023-06: add A.lean
            (repo / "Mathlib" / "Algebra" / "A.lean").write_text("def a := 1\n", encoding="utf-8")
            _git_run(repo, "add", "Mathlib/Algebra/A.lean")
            _git_run(
                repo,
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-q",
                "-m",
                "feat(Algebra): add A (#1)",
                extra_env={
                    "GIT_AUTHOR_DATE": "2023-06-15T12:00:00Z",
                    "GIT_COMMITTER_DATE": "2023-06-15T12:00:00Z",
                },
            )

            # Side branch commit dated 2023-06-20, merged via --no-ff in 2023-08
            _git_run(repo, "checkout", "-q", "-b", "side")
            (repo / "Mathlib" / "Algebra" / "Side.lean").write_text(
                "def s := 1\n", encoding="utf-8"
            )
            _git_run(repo, "add", "Mathlib/Algebra/Side.lean")
            _git_run(
                repo,
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-q",
                "-m",
                "wip side",
                extra_env={
                    "GIT_AUTHOR_DATE": "2023-06-20T12:00:00Z",
                    "GIT_COMMITTER_DATE": "2023-06-20T12:00:00Z",
                },
            )
            _git_run(repo, "checkout", "-q", "main")
            _git_run(
                repo,
                "-c",
                "commit.gpgsign=false",
                "merge",
                "--no-ff",
                "--no-edit",
                "-q",
                "side",
                "-m",
                "feat(Algebra): merge side (#2)",
                extra_env={
                    "GIT_AUTHOR_DATE": "2023-08-10T12:00:00Z",
                    "GIT_COMMITTER_DATE": "2023-08-10T12:00:00Z",
                },
            )

            # Out-of-order committer date (2023-06-25 AFTER 2023-08-10!) must NOT overwrite 2023-06 snapshot
            (repo / "Mathlib" / "Algebra" / "LateClock.lean").write_text(
                "def l := 1\n", encoding="utf-8"
            )
            _git_run(repo, "add", "Mathlib/Algebra/LateClock.lean")
            _git_run(
                repo,
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-q",
                "-m",
                "feat(Algebra): late clock (#3)",
                extra_env={
                    "GIT_AUTHOR_DATE": "2023-06-25T12:00:00Z",
                    "GIT_COMMITTER_DATE": "2023-06-25T12:00:00Z",
                },
            )

            out_json = tmp_root / "mono.json"
            data = extract_mathlib4.extract_mathlib4(repo, out_json)
            tl = data["timeline"]
            self.assertEqual(tl["months"], ["2023-06", "2023-08"])
            # Algebra is continent index 1
            alg_series = tl["continentFiles"][1]
            self.assertEqual(
                alg_series,
                [1, 3],
                f"2023-06 must stay at 1 file (never overwritten by 2023-08 or late-clock files), got {alg_series}",
            )

    def test_build_mathlib4_cli_missing_source_exits_2(self) -> None:
        err_buf = io.StringIO()
        with redirect_stderr(err_buf), self.assertRaises(SystemExit) as ctx:
            build_mathlib4_atlas.main([])
        self.assertEqual(ctx.exception.code, 2)
        self.assertIn("--data-json", err_buf.getvalue())


if __name__ == "__main__":
    unittest.main()
