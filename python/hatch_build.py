"""Hatchling build hook to bundle TypeScript/CSS web assets into sdist and wheel builds.

When building from a repository checkout, bundles ``../typescript/src`` into:
- ``src/vizz/web`` inside source distributions so wheels built from the sdist stay self-contained
- ``vizz/web`` inside wheels built directly from the checkout

When building a wheel from an unpacked sdist, ``src/vizz/web`` is already present and
included automatically via ``packages = ["src/vizz"]``.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from hatchling.builders.config import BuilderConfig
from hatchling.builders.hooks.plugin.interface import BuildHookInterface


class WebAssetsBuildHook(BuildHookInterface[BuilderConfig]):
    """Bundle ``typescript/src`` web assets into non-editable sdist and wheel builds."""

    def initialize(self, version: str, build_data: dict[str, Any]) -> None:
        if version == "editable":
            return

        root = Path(self.root).resolve()
        packaged_web = root / "src" / "vizz" / "web"
        if packaged_web.is_dir():
            return

        repo_web = root.parent / "typescript" / "src"
        if not repo_web.is_dir():
            raise FileNotFoundError(
                f"Cannot bundle vizz web assets: neither {packaged_web} nor {repo_web} exists."
            )

        target = "src/vizz/web" if self.target_name == "sdist" else "vizz/web"
        build_data["force_include"][str(repo_web)] = target
