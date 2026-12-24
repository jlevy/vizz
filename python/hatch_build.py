"""Hatchling build hook to bundle TypeScript/CSS web assets into sdist and wheel builds.

When building from a repository checkout, bundles ``../typescript/src`` into:
- ``src/vizz/web`` inside source distributions so wheels built from the sdist stay self-contained
- ``vizz/web`` inside wheels built directly from the checkout

When building a wheel from an unpacked sdist, ``src/vizz/web`` is already present and
included automatically via ``packages = ["src/vizz"]``.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from hatchling.builders.config import BuilderConfig
from hatchling.builders.hooks.plugin.interface import BuildHookInterface


def _reject_symlinks(directory: Path) -> None:
    """Raise ``RuntimeError`` if ``directory`` or any entry beneath it is a symlink."""
    if directory.is_symlink():
        raise RuntimeError(f"Refusing to bundle symlinked web asset directory: {directory}")

    def _on_walk_error(err: OSError) -> None:
        raise RuntimeError(f"Cannot inspect web assets under {directory}: {err}") from err

    for cur_root, dirs, files in os.walk(directory, followlinks=False, onerror=_on_walk_error):
        cur_path = Path(cur_root)
        for name in (*dirs, *files):
            entry = cur_path / name
            if entry.is_symlink():
                raise RuntimeError(f"Refusing to bundle symlinked web asset: {entry}")


class WebAssetsBuildHook(BuildHookInterface[BuilderConfig]):
    """Bundle ``typescript/src`` web assets into non-editable sdist and wheel builds."""

    def initialize(self, version: str, build_data: dict[str, Any]) -> None:
        if version == "editable":
            return

        if self.target_name not in ("sdist", "wheel"):
            raise ValueError(f"Unsupported hatch build target: {self.target_name!r}")

        if self.target_name == "sdist":
            # Hatchling's SdistBuilder unconditionally seeds force_include with the
            # enclosing repository's .gitignore, bypassing pyproject.toml exclude rules.
            force_include: dict[str, str] = build_data["force_include"]
            for src_path in [k for k, dst in force_include.items() if dst == ".gitignore"]:
                del force_include[src_path]

        root = Path(self.root).resolve()
        packaged_web = root / "src" / "vizz" / "web"
        if packaged_web.is_symlink():
            raise RuntimeError(
                f"Refusing to use symlinked packaged web asset directory: {packaged_web}"
            )
        if packaged_web.is_dir():
            _reject_symlinks(packaged_web)
            return

        repo_ts = root.parent / "typescript"
        repo_web = repo_ts / "src"
        if repo_ts.is_symlink() or repo_web.is_symlink():
            raise RuntimeError(f"Refusing to bundle symlinked web asset directory: {repo_web}")
        if not repo_web.is_dir():
            raise FileNotFoundError(
                f"Cannot bundle vizz web assets: neither {packaged_web} nor {repo_web} exists."
            )
        _reject_symlinks(repo_web)

        target = "src/vizz/web" if self.target_name == "sdist" else "vizz/web"
        build_data["force_include"][str(repo_web)] = target
