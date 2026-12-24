"""Contract tests for the layered CSS architecture and shared AtlasShell runtime."""

from __future__ import annotations

import json
import tempfile
import unittest
import urllib.request
from pathlib import Path
from typing import Any

from tests.test_atlas import run_node_contract_suite
from vizz import build_atlas, build_mathlib4_atlas, serve
from vizz._assets import web_dir

WEB_DIR = web_dir()


def _synthetic_mathlib_data() -> dict[str, Any]:
    return {
        "meta": {"repo": "mathlib4-mini", "headSha": "deadbeef", "headDate": "2026-12-24"},
        "stats": {
            "files": 1,
            "edges": 0,
            "loc": 2,
            "decls": 1,
            "maxDepth": 0,
            "totalPrs": 1,
        },
        "continents": [
            {"id": "found", "label": "Foundations", "color": "#4f6d7a", "dark": "#7fa3b2"}
        ],
        "areas": [{"id": "Init", "label": "Init", "cont": 0}],
        "packages": [{"id": "Mathlib.Init"}],
        "subpackages": [{"id": "Mathlib.Init"}],
        "entityMeta": [{"id": "def", "label": "def", "color": "#2f6f4e", "dark": "#65b88a"}],
        "files": [
            [
                0,
                "Mathlib/Init.lean",
                0,
                0,
                0,
                2,
                1,
                0,
                0,
                0,
                0,
                1,
                1700000000,
                1700000000,
                [1],
                0,
                [],
            ]
        ],
        "edges": [],
        "timeline": [],
        "topHubs": [],
    }


class TestAtlasShellAndCssLayers(unittest.TestCase):
    def test_atlas_shell_contract_suite(self) -> None:
        run_node_contract_suite(self, "test_atlas_shell.mjs", min_passes=24)

    def test_css_layers_concatenation_matches_atlas_css(self) -> None:
        layer_texts = [
            (WEB_DIR / rel).read_text(encoding="utf-8") for rel in build_atlas.CSS_LAYERS
        ]
        concatenated = "".join(layer_texts)
        bundled = (WEB_DIR / "atlas.css").read_text(encoding="utf-8")
        self.assertEqual(
            concatenated,
            bundled,
            "atlas.css must match byte-for-byte concatenation of styles/tokens.css + layout.css + components.css",
        )
        self.assertEqual(build_atlas.load_atlas_css(WEB_DIR), bundled)

    def test_built_atlas_includes_atlas_shell_runtime(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-shell-build-") as tmp:
            tmp_root = Path(tmp)
            repo = tmp_root / "repo"
            (repo / "src").mkdir(parents=True)
            (repo / "README.md").write_text("# Shell Check\n", encoding="utf-8")
            (repo / "src" / "app.py").write_text(
                "def run() -> int:\n    return 1\n", encoding="utf-8"
            )
            out_html = tmp_root / "dist" / "atlas.html"

            build_atlas.build_atlas(
                out_path=out_html,
                fixtures_dir=tmp_root / "fixtures",
                repo_root=repo,
                fonts_dir=None,
                refresh_fixtures=True,
            )
            html = out_html.read_text(encoding="utf-8")
            self.assertIn("AtlasShell", html)
            self.assertIn("createThemeController", html)
            self.assertIn("createContentLoader", html)
            self.assertIn("createDockController", html)
            self.assertIn("createPlaybackController", html)

    def test_built_mathlib4_atlas_includes_atlas_shell_runtime(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-shell-mathlib-") as tmp:
            tmp_root = Path(tmp)
            data_json = tmp_root / "mathlib4-data.json"
            data_json.write_text(json.dumps(_synthetic_mathlib_data()), encoding="utf-8")
            out_html = tmp_root / "dist" / "mathlib4-atlas.html"

            build_mathlib4_atlas.build_mathlib4_atlas(
                out_path=out_html,
                data_json_path=data_json,
                fonts_dir=None,
            )
            html = out_html.read_text(encoding="utf-8")
            self.assertIn("AtlasShell", html)
            self.assertIn("createThemeController", html)
            self.assertIn("createContentLoader", html)
            self.assertIn("createDockController", html)
            self.assertIn("createPlaybackController", html)

    def test_vizz_serve_wires_atlas_shell_in_atlas_and_mathlib_modes(self) -> None:
        with tempfile.TemporaryDirectory(prefix="vizz-shell-serve-") as tmp:
            tmp_root = Path(tmp)
            repo = tmp_root / "repo"
            (repo / "Mathlib").mkdir(parents=True)
            (repo / "README.md").write_text("# Live Shell\n", encoding="utf-8")
            (repo / "Mathlib" / "Init.lean").write_text(
                "module\ndef demoConst : Nat := 7\n", encoding="utf-8"
            )
            data_json = tmp_root / "mathlib4-data.json"
            data_json.write_text(json.dumps(_synthetic_mathlib_data()), encoding="utf-8")

            with serve.create_server(repo, port=0, mode="atlas", use_fdu=True) as atlas_srv:
                with urllib.request.urlopen(atlas_srv.url, timeout=10) as resp:
                    self.assertEqual(resp.status, 200)
                    atlas_html = resp.read().decode("utf-8")
                self.assertIn('<script src="/assets/atlas_shell.js"></script>', atlas_html)
                with urllib.request.urlopen(
                    f"{atlas_srv.url}assets/atlas_shell.js", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    js_body = resp.read().decode("utf-8")
                self.assertIn("createThemeController", js_body)
                self.assertIn("normalizeCssColorToHex", js_body)

            with serve.create_server(
                repo, port=0, mode="mathlib", data_json=data_json
            ) as mathlib_srv:
                with urllib.request.urlopen(mathlib_srv.url, timeout=10) as resp:
                    self.assertEqual(resp.status, 200)
                    mathlib_html = resp.read().decode("utf-8")
                self.assertIn('<script src="/assets/atlas_shell.js"></script>', mathlib_html)
                with urllib.request.urlopen(
                    f"{mathlib_srv.url}assets/atlas_shell.js", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertIn("createContentLoader", resp.read().decode("utf-8"))


if __name__ == "__main__":
    unittest.main()
