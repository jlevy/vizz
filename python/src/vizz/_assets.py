"""Locate bundled or in-repository TypeScript/JavaScript web assets for vizz."""

from __future__ import annotations

from pathlib import Path

__version__ = "0.1.0"


def web_dir() -> Path:
    """Return the directory containing atlas.css, vizdoc.js, and plate renderers.

    Checks packaged wheel assets (`vizz/web/`) first, then falls back to the
    sibling `typescript/src/` directory in an editable repository checkout.
    """
    here = Path(__file__).resolve().parent
    packaged = here / "web"
    if packaged.is_dir():
        return packaged

    repo_web = here.parents[2] / "typescript" / "src"
    if repo_web.is_dir():
        return repo_web

    raise FileNotFoundError(
        f"vizz web assets not found at {packaged} or {repo_web}; "
        "ensure typescript/src exists or reinstall the vizz wheel."
    )
