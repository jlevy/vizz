"""Unified CLI entry point for vizz."""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

import fdu

from vizz import __version__, build_atlas, build_mathlib4_atlas, extract_fdu_graph, serve


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="vizz",
        description="Build standalone multi-scale codebase and Lean 4 visualization atlases.",
    )
    parser.add_argument(
        "--version",
        action="version",
        version=f"vizz {__version__} (fdu {getattr(fdu, '__version__', 'unknown')})",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_atlas = sub.add_parser(
        "atlas",
        help="Build the 13-plate Deep Code & Lean Visualization Atlas for any folder or repo.",
    )
    p_atlas.add_argument(
        "path",
        nargs="?",
        type=Path,
        default=Path.cwd(),
        help="Folder or Git repository root to visualize (defaults to current directory).",
    )
    p_atlas.add_argument(
        "--out",
        type=Path,
        default=Path.cwd() / "dist" / "vizz-atlas.html",
        help="Output standalone HTML path.",
    )
    p_atlas.add_argument(
        "--fixtures-dir",
        type=Path,
        default=None,
        help="Directory for extracted graph JSON fixtures (defaults to <out-dir>/fixtures).",
    )
    p_atlas.add_argument(
        "--fonts-dir",
        type=Path,
        default=None,
        help="Optional directory containing Source Sans 3 / PT Serif WOFF2 files.",
    )
    p_atlas.add_argument(
        "--refresh-fixtures",
        action="store_true",
        help="Re-extract graph fixtures even if already present.",
    )
    p_atlas.add_argument(
        "--content-mode",
        choices=("full", "none"),
        default="full",
        help="Embed gzipped full text of repository files ('full', default) or skip ('none').",
    )
    p_atlas.add_argument(
        "--no-fdu",
        action="store_true",
        help="Use pure Python os.walk discovery instead of fdu .gitignore-aware scanning.",
    )

    p_ext = sub.add_parser(
        "extract",
        help="Extract fdu.graph/1 JSON fixtures for any folder or repository.",
    )
    p_ext.add_argument(
        "path",
        nargs="?",
        type=Path,
        default=Path.cwd(),
        help="Folder or Git repository root to extract (defaults to current directory).",
    )
    p_ext.add_argument(
        "--out",
        type=Path,
        default=Path.cwd() / "fixtures",
        help="Output directory for extracted *.graph.json fixtures.",
    )
    p_ext.add_argument(
        "--no-fdu",
        action="store_true",
        help="Use pure Python os.walk discovery instead of fdu .gitignore-aware scanning.",
    )

    p_math = sub.add_parser(
        "mathlib",
        help="Build the 6-plate Mathlib4 Code River & Multi-Granularity Lean 4 atlas.",
    )
    p_math.add_argument(
        "repo",
        nargs="?",
        type=Path,
        default=None,
        help="Optional path to local mathlib4 checkout (alternative to --data-json).",
    )
    p_math.add_argument(
        "--data-json",
        type=Path,
        default=None,
        help="Pre-extracted mathlib4-data.json path.",
    )
    p_math.add_argument(
        "--out",
        type=Path,
        default=Path.cwd() / "dist" / "mathlib4-atlas.html",
        help="Output standalone HTML path.",
    )
    p_math.add_argument(
        "--fonts-dir",
        type=Path,
        default=None,
        help="Optional directory containing Source Sans 3 & PT Serif WOFF2 files.",
    )
    p_math.add_argument(
        "--max-embed",
        type=int,
        default=180,
        help="Maximum flagship .lean source files to embed gzipped.",
    )

    p_serve = sub.add_parser(
        "serve",
        help="Launch a local HTTP server with on-demand file loading and open in the browser.",
    )
    p_serve.add_argument(
        "path",
        nargs="?",
        type=Path,
        default=Path.cwd(),
        help="Folder or Git repository root to visualize (defaults to current directory).",
    )
    p_serve.add_argument(
        "--host",
        type=str,
        default=serve.DEFAULT_HOST,
        help="Bind host address (defaults to loopback 127.0.0.1).",
    )
    p_serve.add_argument(
        "--port",
        type=int,
        default=serve.DEFAULT_PORT,
        help="Bind port (defaults to 0 for an ephemeral free port).",
    )
    p_serve.add_argument(
        "--mode",
        choices=("atlas", "mathlib"),
        default="atlas",
        help="Visualization mode: 'atlas' (13-plate repo atlas, default) or 'mathlib' (6-plate Lean 4 atlas).",
    )
    p_serve.add_argument(
        "--data-json",
        type=Path,
        default=None,
        help="Optional pre-extracted mathlib4-data.json path (for --mode mathlib).",
    )
    p_serve.add_argument(
        "--fonts-dir",
        type=Path,
        default=None,
        help="Optional directory containing Source Sans 3 / PT Serif WOFF2 files.",
    )
    p_serve.add_argument(
        "--no-fdu",
        action="store_true",
        help="Use pure Python os.walk discovery instead of fdu .gitignore-aware scanning.",
    )
    p_serve.add_argument(
        "--open",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Open the local server URL in your default browser (pass --no-open to disable).",
    )

    args = parser.parse_args(argv)
    if args.command == "atlas":
        repo_root = args.path.resolve()
        out_path = args.out.resolve()
        fixtures_dir = (
            args.fixtures_dir.resolve()
            if args.fixtures_dir is not None
            else out_path.parent / "fixtures"
        )
        build_atlas.build_atlas(
            out_path=out_path,
            fixtures_dir=fixtures_dir,
            repo_root=repo_root,
            fonts_dir=args.fonts_dir,
            refresh_fixtures=args.refresh_fixtures or args.fixtures_dir is None,
            content_mode=args.content_mode,
            use_fdu=not args.no_fdu,
        )
        return 0

    if args.command == "extract":
        extract_fdu_graph.extract_all(
            repo_root=args.path.resolve(),
            out_dir=args.out.resolve(),
            use_fdu=not args.no_fdu,
        )
        return 0

    if args.command == "mathlib":
        if args.data_json is None and args.repo is None:
            p_math.error("Provide either a local repo path or --data-json")
        build_mathlib4_atlas.build_mathlib4_atlas(
            out_path=args.out.resolve(),
            data_json_path=args.data_json.resolve() if args.data_json else None,
            mathlib_repo=args.repo.resolve() if args.repo else None,
            fonts_dir=args.fonts_dir,
            max_embed_files=args.max_embed,
        )
        return 0

    if args.command == "serve":
        if args.data_json is not None and args.mode != "mathlib":
            p_serve.error("--data-json is only supported with --mode mathlib")
        try:
            return serve.serve_forever(
                repo_root=args.path.resolve(),
                host=args.host,
                port=args.port,
                mode=args.mode,
                data_json=args.data_json.resolve() if args.data_json is not None else None,
                use_fdu=not args.no_fdu,
                fonts_dir=args.fonts_dir,
                open_browser=bool(args.open),
            )
        except (ValueError, FileNotFoundError, OSError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2

    return 2


if __name__ == "__main__":
    raise SystemExit(main())
