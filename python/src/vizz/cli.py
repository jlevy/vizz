"""Unified CLI entry point for vizz."""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Any, cast

import fdu

from vizz import (
    __version__,
    atomic_write,
    build_atlas,
    build_mathlib4_atlas,
    extract_fdu_graph,
    fonts,
    serve,
)
from vizz.build_dossier import build_dossier_html
from vizz.extract_dossier import ContentMode, extract_dossier


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="vizz",
        description="Build and serve interactive 22-view God-View repository dossiers and Lean 4 visualization atlases.",
    )
    parser.add_argument(
        "--version",
        action="version",
        version=f"vizz {__version__} (fdu {getattr(fdu, '__version__', 'unknown')})",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_build = sub.add_parser(
        "build",
        aliases=["dossier"],
        help="Build a standalone offline 22-view God-View Repository Orientation Dossier HTML file.",
    )
    p_build.add_argument(
        "path",
        nargs="?",
        type=Path,
        default=Path.cwd(),
        help="Folder or Git repository root to visualize (defaults to current directory).",
    )
    p_build.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Output standalone HTML path (defaults to dist/<repo>-dossier.html).",
    )
    p_build.add_argument(
        "--overlay",
        type=Path,
        default=None,
        help="Optional path to a curated vizz.dossier.overlay/2 JSON file.",
    )
    p_build.add_argument(
        "--dossier-json",
        type=Path,
        default=None,
        help="Optional pre-extracted vizz.dossier/2 JSON file to render without re-extracting.",
    )
    p_build.add_argument(
        "--fontset",
        type=str,
        default=None,
        help="Fontset ID or .fontset.json/.yml path (defaults to VIZZ_FONTSET or 'public').",
    )
    p_build.add_argument(
        "--font-cache",
        type=Path,
        default=None,
        help="Optional local font cache directory.",
    )
    p_build.add_argument(
        "--fonts-dir",
        type=Path,
        default=None,
        help="Deprecated KPress-only WOFF2 fallback directory.",
    )
    p_build.add_argument(
        "--content-mode",
        choices=("full", "none"),
        default="full",
        help="Embed gzipped full text of repository files ('full', default) or skip archive ('none').",
    )
    p_build.add_argument(
        "--github",
        action=argparse.BooleanOptionalAction,
        default=False,
        help="Query optional GitHub metadata and open PR readiness via `gh` (default: --no-github).",
    )

    p_atlas = sub.add_parser(
        "atlas",
        help="Build the legacy 14-plate Repository Visualization Atlas for any folder or repository.",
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
        "--fontset",
        type=str,
        default=None,
        help="Fontset ID or .fontset.json/.yml path (defaults to VIZZ_FONTSET or 'public').",
    )
    p_atlas.add_argument(
        "--font-cache",
        type=Path,
        default=None,
        help="Optional local font cache directory.",
    )
    p_atlas.add_argument(
        "--fonts-dir",
        type=Path,
        default=None,
        help="Deprecated KPress-only WOFF2 fallback directory.",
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
        help="Extract a vizz.dossier/2 JSON payload (default) or legacy fdu.graph/1 JSON fixtures.",
    )
    p_ext.add_argument(
        "path",
        nargs="?",
        type=Path,
        default=Path.cwd(),
        help="Folder or Git repository root to extract (defaults to current directory).",
    )
    p_ext.add_argument(
        "--format",
        choices=("dossier", "graph"),
        default="dossier",
        help="Output format: 'dossier' (vizz.dossier/2 JSON, default) or 'graph' (fdu.graph/1 fixture directory).",
    )
    p_ext.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Output JSON file path for --format dossier (default: dossier.json) or directory for --format graph (default: fixtures).",
    )
    p_ext.add_argument(
        "--overlay",
        type=Path,
        default=None,
        help="Optional path to a curated vizz.dossier.overlay/2 JSON file (for --format dossier).",
    )
    p_ext.add_argument(
        "--content-mode",
        choices=("full", "none"),
        default="full",
        help="Embed gzipped full text of repository files ('full', default) or skip archive ('none', for --format dossier).",
    )
    p_ext.add_argument(
        "--github",
        action=argparse.BooleanOptionalAction,
        default=False,
        help="Query optional GitHub metadata and open PR readiness via `gh` (for --format dossier, default: --no-github).",
    )
    p_ext.add_argument(
        "--no-fdu",
        action="store_true",
        help="Use pure Python os.walk discovery instead of fdu .gitignore-aware scanning (for --format graph).",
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
        "--fontset",
        type=str,
        default=None,
        help="Fontset ID or .fontset.json/.yml path (defaults to VIZZ_FONTSET or 'public').",
    )
    p_math.add_argument(
        "--font-cache",
        type=Path,
        default=None,
        help="Optional local font cache directory.",
    )
    p_math.add_argument(
        "--fonts-dir",
        type=Path,
        default=None,
        help="Deprecated KPress-only WOFF2 fallback directory.",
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
        choices=("dossier", "atlas", "mathlib"),
        default="dossier",
        help="Visualization mode: 'dossier' (22-view God-View Repository Dossier, default), 'atlas' (legacy 14-plate repo atlas), or 'mathlib' (6-plate Lean 4 atlas).",
    )
    p_serve.add_argument(
        "--overlay",
        type=Path,
        default=None,
        help="Optional path to a curated vizz.dossier.overlay/2 JSON file (for --mode dossier).",
    )
    p_serve.add_argument(
        "--github",
        action=argparse.BooleanOptionalAction,
        default=False,
        help="Query optional GitHub metadata and open PR readiness via `gh` (for --mode dossier, default: --no-github).",
    )
    p_serve.add_argument(
        "--data-json",
        type=Path,
        default=None,
        help="Optional pre-extracted mathlib4-data.json path (for --mode mathlib).",
    )
    p_serve.add_argument(
        "--fontset",
        type=str,
        default=None,
        help="Initial fontset ID or .fontset.json/.yml path (defaults to VIZZ_FONTSET or 'public').",
    )
    p_serve.add_argument(
        "--font-cache",
        type=Path,
        default=None,
        help="Optional local font cache directory.",
    )
    p_serve.add_argument(
        "--fonts-dir",
        type=Path,
        default=None,
        help="Deprecated KPress-only WOFF2 fallback directory.",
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

    p_fonts = sub.add_parser(
        "fonts",
        help="Manage MetaBrowser-compatible Fontset/v1 offline local font cache.",
    )
    fonts_sub = p_fonts.add_subparsers(dest="fonts_command", required=True)

    p_flist = fonts_sub.add_parser(
        "list",
        help="List curated and custom installed fontsets with cache status.",
    )
    p_flist.add_argument("--json", dest="as_json", action="store_true", help="Emit JSON output.")
    p_flist.add_argument(
        "--font-cache",
        type=Path,
        default=None,
        help="Override local font cache directory.",
    )

    p_fshow = fonts_sub.add_parser(
        "show",
        help="Show roles, weights, metrics, and cache status for one fontset.",
    )
    p_fshow.add_argument("target", help="Fontset ID or local .fontset.json/.yml path.")
    p_fshow.add_argument("--json", dest="as_json", action="store_true", help="Emit JSON output.")
    p_fshow.add_argument(
        "--font-cache",
        type=Path,
        default=None,
        help="Override local font cache directory.",
    )

    p_fpull = fonts_sub.add_parser(
        "pull",
        help="Download .woff2 font faces into vizz's content-addressed local cache.",
    )
    p_fpull.add_argument(
        "target",
        nargs="?",
        default=None,
        help=f"Fontset ID or local .fontset.json/.yml path (defaults to {fonts.DEFAULT_FONTSET_ID!r} unless --all).",
    )
    p_fpull.add_argument(
        "--all",
        dest="pull_all",
        action="store_true",
        help="Download all curated webfont fontsets.",
    )
    p_fpull.add_argument(
        "--force",
        action="store_true",
        help="Re-download blobs even when already cached.",
    )
    p_fpull.add_argument(
        "--font-cache",
        type=Path,
        default=None,
        help="Override destination font cache directory.",
    )

    p_fremove = fonts_sub.add_parser(
        "remove",
        help="Remove a cached fontset manifest from vizz's cache and sweep orphan blobs.",
    )
    p_fremove.add_argument("fontset_id", help="Fontset ID to remove from vizz's local cache.")
    p_fremove.add_argument(
        "--font-cache",
        type=Path,
        default=None,
        help="Override local font cache directory.",
    )

    args = parser.parse_args(argv)
    if args.command in ("build", "dossier"):
        try:
            repo_root = args.path.resolve()
            out_path = (
                args.out.resolve()
                if args.out is not None
                else (Path.cwd() / "dist" / f"{repo_root.name}-dossier.html").resolve()
            )
            dossier = build_dossier_html(
                repo_root,
                out_path,
                overlay_path=args.overlay.resolve() if args.overlay is not None else None,
                dossier_json_path=(
                    args.dossier_json.resolve() if args.dossier_json is not None else None
                ),
                include_github=bool(args.github),
                content_mode=cast("ContentMode", args.content_mode),
                fontset=args.fontset,
                font_cache=args.font_cache.resolve() if args.font_cache is not None else None,
                fonts_dir=args.fonts_dir.resolve() if args.fonts_dir is not None else None,
            )
        except (ValueError, FileNotFoundError, OSError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2
        size_kib = out_path.stat().st_size / 1024.0
        kpis_raw = dossier.get("kpis")
        kpis: dict[str, Any] = (
            cast("dict[str, Any]", kpis_raw) if isinstance(kpis_raw, dict) else {}
        )
        print(
            f"Built {out_path} ({size_kib:.1f} KiB, "
            f"{kpis.get('totalFiles', 0)} files, {kpis.get('totalSymbols', 0)} symbols)"
        )
        return 0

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
            fontset=args.fontset,
            font_cache=args.font_cache.resolve() if args.font_cache is not None else None,
            fonts_dir=args.fonts_dir,
            refresh_fixtures=args.refresh_fixtures or args.fixtures_dir is None,
            content_mode=args.content_mode,
            use_fdu=not args.no_fdu,
        )
        return 0

    if args.command == "extract":
        if args.format == "graph":
            if args.overlay is not None:
                p_ext.error("--overlay is only supported with --format dossier")
            out_dir = (args.out if args.out is not None else Path.cwd() / "fixtures").resolve()
            extract_fdu_graph.extract_all(
                repo_root=args.path.resolve(),
                out_dir=out_dir,
                use_fdu=not args.no_fdu,
            )
            return 0
        try:
            out_json = (args.out if args.out is not None else Path.cwd() / "dossier.json").resolve()
            dossier = extract_dossier(
                args.path.resolve(),
                overlay_path=args.overlay.resolve() if args.overlay is not None else None,
                include_github=bool(args.github),
                content_mode=cast("ContentMode", args.content_mode),
            )
            out_json.parent.mkdir(parents=True, exist_ok=True)
            atomic_write.write_text_atomic(
                out_json,
                json.dumps(dossier, separators=(",", ":"), ensure_ascii=False) + "\n",
                encoding="utf-8",
            )
        except (ValueError, FileNotFoundError, OSError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2
        kpis_raw = dossier.get("kpis")
        kpis_d: dict[str, Any] = (
            cast("dict[str, Any]", kpis_raw) if isinstance(kpis_raw, dict) else {}
        )
        print(
            f"Wrote {out_json} ({dossier.get('schema', 'vizz.dossier/2')}, "
            f"{kpis_d.get('totalFiles', 0)} files, {kpis_d.get('totalSymbols', 0)} symbols)"
        )
        return 0

    if args.command == "mathlib":
        if args.data_json is None and args.repo is None:
            p_math.error("Provide either a local repo path or --data-json")
        build_mathlib4_atlas.build_mathlib4_atlas(
            out_path=args.out.resolve(),
            data_json_path=args.data_json.resolve() if args.data_json else None,
            mathlib_repo=args.repo.resolve() if args.repo else None,
            fontset=args.fontset,
            font_cache=args.font_cache.resolve() if args.font_cache is not None else None,
            fonts_dir=args.fonts_dir,
            max_embed_files=args.max_embed,
        )
        return 0

    if args.command == "serve":
        if args.data_json is not None and args.mode != "mathlib":
            p_serve.error("--data-json is only supported with --mode mathlib")
        if args.overlay is not None and args.mode != "dossier":
            p_serve.error("--overlay is only supported with --mode dossier")
        try:
            return serve.serve_repository(
                repo_root=args.path.resolve(),
                host=args.host,
                port=args.port,
                mode=args.mode,
                data_json=args.data_json.resolve() if args.data_json is not None else None,
                overlay_path=args.overlay.resolve() if args.overlay is not None else None,
                query_github=bool(args.github),
                use_fdu=not args.no_fdu,
                fontset=args.fontset,
                font_cache=args.font_cache.resolve() if args.font_cache is not None else None,
                fonts_dir=args.fonts_dir,
                open_browser=bool(args.open),
            )
        except (ValueError, FileNotFoundError, OSError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2

    if args.command == "fonts":
        return _run_fonts_command(args)

    return 2


def _fmt_font_bytes(size: int) -> str:
    if size <= 0:
        return "-"
    if size < 1024:
        return f"{size} B"
    if size < 1024 * 1024:
        return f"{size / 1024:.1f} KiB"
    return f"{size / (1024 * 1024):.2f} MiB"


def _run_fonts_command(args: argparse.Namespace) -> int:
    cmd = str(args.fonts_command)
    cache_dir: Path | None = args.font_cache.resolve() if args.font_cache is not None else None

    if cmd == "list":
        entries = fonts.list_fontset_entries(cache_dir=cache_dir)
        payload = {
            "default": fonts.DEFAULT_FONTSET_ID,
            "cache_dir": str(fonts.resolve_write_cache_dir(cache_dir)),
            "fontsets": [entry.to_api_dict() for entry in entries],
        }
        if args.as_json:
            print(json.dumps(payload, indent=2, ensure_ascii=False))
            return 0
        print(f"{'ID':15s} {'LABEL':13s} {'STATUS':11s} {'SOURCE':12s} {'SIZE':>10s}")
        for entry in entries:
            fid = f"{entry.id}*" if entry.id == fonts.DEFAULT_FONTSET_ID else entry.id
            src = entry.cache_source if entry.cache_source != "none" else "-"
            print(
                f"{fid:15s} {entry.label:13s} {entry.status:11s} "
                f"{src:12s} {_fmt_font_bytes(entry.cached_bytes):>10s}"
            )
        print(f"\nDefault: {fonts.DEFAULT_FONTSET_ID} (*)")
        print(f"Cache:   {fonts.resolve_write_cache_dir(cache_dir)}")
        return 0

    if cmd == "show":
        try:
            entry = fonts.resolve_fontset(args.target, cache_dir=cache_dir)
        except (FileNotFoundError, ValueError, OSError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2
        if args.as_json:
            print(json.dumps(entry.to_api_dict(), indent=2, ensure_ascii=False))
            return 0
        summary = entry.role_summary
        w = entry.fontset.weights
        print(f"id:          {entry.id}")
        print(f"label:       {entry.label}")
        if entry.description:
            print(f"description: {entry.description}")
        print(f"status:      {entry.status} (source: {entry.cache_source})")
        print(f"cached:      {_fmt_font_bytes(entry.cached_bytes)}")
        print(f"etag:        {entry.etag}")
        print("roles:")
        for role_name in ("sans", "serif", "mono"):
            print(f"  {role_name}: {summary[role_name]}")
        print(
            f"weights:\n"
            f"  sans:  light={w.sans_light} regular={w.sans_regular} "
            f"medium={w.sans_medium} bold={w.sans_bold}\n"
            f"  prose: regular={w.prose_regular} headings={w.prose_headings} bold={w.prose_bold}\n"
            f"  mono:  regular={w.mono_regular} bold={w.mono_bold}"
        )
        return 0

    if cmd == "pull":
        if args.target is not None and args.pull_all:
            print("error: provide either a target fontset or --all (not both)", file=sys.stderr)
            return 2
        targets = (
            [
                fid
                for fid in fonts.BUILTIN_FONTSET_IDS
                if fonts.load_builtin_fontset(fid).delivery == "cached"
            ]
            if args.pull_all
            else [args.target or fonts.DEFAULT_FONTSET_ID]
        )
        errors = 0
        for target in targets:
            try:
                entry = fonts.resolve_fontset(target, cache_dir=cache_dir)
                res = fonts.pull_fontset(
                    entry.fontset,
                    cache_dir=cache_dir,
                    materialize_installed=not entry.builtin,
                    force=bool(args.force),
                )
            except (fonts.FontDownloadError, FileNotFoundError, ValueError, OSError) as exc:
                print(f"error: {target}: {exc}", file=sys.stderr)
                errors += 1
                continue
            if res.status == "system":
                print(f"{res.fontset_id:14s} system (no download required)")
            elif res.downloaded_bytes > 0:
                print(
                    f"{res.fontset_id:14s} pulled  {res.face_count} faces, "
                    f"{_fmt_font_bytes(res.downloaded_bytes)} downloaded "
                    f"({_fmt_font_bytes(res.total_bytes)} cached)"
                )
            else:
                print(
                    f"{res.fontset_id:14s} up to date  {res.face_count} faces, "
                    f"{_fmt_font_bytes(res.total_bytes)} cached"
                )
        return 1 if errors else 0

    if cmd == "remove":
        try:
            res = fonts.remove_fontset(args.fontset_id, cache_dir=cache_dir)
        except ValueError as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2
        if res.removed_manifest or res.removed_installed:
            swept = (
                f" ({len(res.swept_blobs)} unreferenced blob(s) swept)" if res.swept_blobs else ""
            )
            print(f"removed {res.fontset_id}{swept}")
        else:
            print(f"already uncached: {res.fontset_id}")
        return 0

    return 2


if __name__ == "__main__":
    raise SystemExit(main())
