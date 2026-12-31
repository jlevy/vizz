"""vizz: Multi-scale Retina document rendering (VizDoc) and codebase visualization atlases."""

from __future__ import annotations

from vizz._assets import __version__
from vizz.build_dossier import build_dossier, render_dossier_html
from vizz.extract_dossier import extract_dossier
from vizz.serve import serve_repository

__all__ = [
    "__version__",
    "build_dossier",
    "extract_dossier",
    "render_dossier_html",
    "serve_repository",
]
