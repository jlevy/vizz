"""Contract tests for the layered CSS architecture and shared AtlasShell runtime."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from tests.test_atlas import run_node_contract_suite
from vizz import build_atlas
from vizz._assets import web_dir

WEB_DIR = web_dir()


class TestAtlasShellAndCssLayers(unittest.TestCase):
    def test_atlas_shell_contract_suite(self) -> None:
        run_node_contract_suite(self, "test_atlas_shell.mjs", min_passes=12)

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


if __name__ == "__main__":
    unittest.main()
