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
    build_mathlib4_atlas,
    deps,
    extract_fdu_graph,
    fonts,
    serve,
)
from vizz.build_deps import build_deps_html, render_deps_html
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
    _add_dossier_deps_flags(p_build)

    p_ext = sub.add_parser(
        "extract",
        help="Extract a vizz.dossier/2 JSON payload (default) or fdu.graph/1 JSON fixtures.",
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
    _add_dossier_deps_flags(p_ext, context_note="for --format dossier")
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
        choices=("dossier", "mathlib"),
        default="dossier",
        help="Visualization mode: 'dossier' (22-view God-View Repository Dossier, default) or 'mathlib' (6-plate Lean 4 atlas).",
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
    _add_dossier_deps_flags(p_serve, context_note="for --mode dossier")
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

    _add_deps_subparser(sub)

    args = parser.parse_args(argv)
    if args.command in ("build", "dossier"):
        try:
            repo_root = args.path.resolve()
            out_path = (
                args.out.resolve()
                if args.out is not None
                else (Path.cwd() / "dist" / f"{repo_root.name}-dossier.html").resolve()
            )
            deps_opts = _dossier_deps_options_from_args(args, parser=p_build)
            dossier = build_dossier_html(
                repo_root,
                out_path,
                overlay_path=args.overlay.resolve() if args.overlay is not None else None,
                dossier_json_path=(
                    args.dossier_json.resolve() if args.dossier_json is not None else None
                ),
                include_github=bool(args.github),
                content_mode=cast("ContentMode", args.content_mode),
                include_deps=bool(args.deps),
                deps_options=deps_opts,
                fontset=args.fontset,
                font_cache=args.font_cache.resolve() if args.font_cache is not None else None,
                fonts_dir=args.fonts_dir.resolve() if args.fonts_dir is not None else None,
            )
        except (ValueError, FileNotFoundError, OSError, RuntimeError) as exc:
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

    if args.command == "extract":
        if args.format == "graph":
            if args.overlay is not None:
                p_ext.error("--overlay is only supported with --format dossier")
            if args.deps or args.deps_offline or args.deps_cache_dir is not None:
                p_ext.error("--deps options are only supported with --format dossier")
            out_dir = (args.out if args.out is not None else Path.cwd() / "fixtures").resolve()
            extract_fdu_graph.extract_all(
                repo_root=args.path.resolve(),
                out_dir=out_dir,
                use_fdu=not args.no_fdu,
            )
            return 0
        try:
            out_json = (args.out if args.out is not None else Path.cwd() / "dossier.json").resolve()
            deps_opts = _dossier_deps_options_from_args(args, parser=p_ext)
            dossier = extract_dossier(
                args.path.resolve(),
                overlay_path=args.overlay.resolve() if args.overlay is not None else None,
                include_github=bool(args.github),
                content_mode=cast("ContentMode", args.content_mode),
                include_deps=bool(args.deps),
                deps_options=deps_opts,
            )
            out_json.parent.mkdir(parents=True, exist_ok=True)
            atomic_write.write_text_atomic(
                out_json,
                json.dumps(dossier, separators=(",", ":"), ensure_ascii=False) + "\n",
                encoding="utf-8",
            )
        except (ValueError, FileNotFoundError, OSError, RuntimeError) as exc:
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
        if (
            args.deps or args.deps_offline or args.deps_cache_dir is not None
        ) and args.mode != "dossier":
            p_serve.error("--deps options are only supported with --mode dossier")
        try:
            deps_opts = _dossier_deps_options_from_args(args, parser=p_serve)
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
                include_deps=bool(args.deps),
                deps_options=deps_opts,
                open_browser=bool(args.open),
            )
        except (ValueError, FileNotFoundError, OSError, RuntimeError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2

    if args.command == "fonts":
        return _run_fonts_command(args)

    if args.command == "deps":
        return _run_deps_command(args)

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


def _add_dossier_deps_flags(p: argparse.ArgumentParser, *, context_note: str = "") -> None:
    suffix = f" ({context_note}, default: --no-deps)." if context_note else " (default: --no-deps)."
    p.add_argument(
        "--deps",
        action=argparse.BooleanOptionalAction,
        default=False,
        help=(f"Embed cross-ecosystem external dependency graph as Band 08 · Supply Chain{suffix}"),
    )
    p.add_argument(
        "--deps-offline",
        action="store_true",
        help="Read lockfiles and local cache only for --deps; make zero network calls.",
    )
    p.add_argument(
        "--deps-cache-dir",
        type=Path,
        default=None,
        help="Override local dependency cache directory when --deps is enabled.",
    )


def _dossier_deps_options_from_args(
    args: argparse.Namespace,
    *,
    parser: argparse.ArgumentParser | None = None,
) -> deps.DepsOptions | None:
    if not bool(args.deps):
        if bool(args.deps_offline) or args.deps_cache_dir is not None:
            msg = "--deps-offline and --deps-cache-dir require --deps"
            if parser is not None:
                parser.error(msg)
            raise ValueError(msg)
        return None
    cache_dir: Path | None = (
        args.deps_cache_dir.resolve() if args.deps_cache_dir is not None else None
    )
    return deps.DepsOptions(
        offline=bool(args.deps_offline),
        cache_dir=cache_dir,
        use_cargo_metadata=False,
        use_local_git=False,
    )


def _add_common_deps_flags(p: argparse.ArgumentParser) -> None:
    p.add_argument(
        "--ecosystems",
        type=str,
        default="cargo,pypi,npm,lean",
        help="Comma-separated ecosystems to inspect (cargo,pypi,npm,lean).",
    )
    p.add_argument(
        "--target",
        type=str,
        default=None,
        help="Optional target triple or platform hint (e.g., aarch64-apple-darwin).",
    )
    p.add_argument(
        "--offline",
        action="store_true",
        help="Read lockfiles and local cache only; make zero network calls.",
    )
    p.add_argument(
        "--refresh-advisories",
        action="store_true",
        help="Force a fresh OSV vulnerability batch check while keeping cached package metadata.",
    )
    p.add_argument(
        "--refresh",
        action="store_true",
        help="Bypass cache TTLs and re-fetch metadata and advisories.",
    )
    p.add_argument(
        "--no-scorecard",
        action="store_true",
        help="Skip optional deps.dev OpenSSF Scorecard projectbatch lookups.",
    )
    p.add_argument(
        "--cargo-metadata",
        action=argparse.BooleanOptionalAction,
        default=False,
        help=(
            "Invoke `cargo metadata --locked --offline` for Rust workspaces "
            "(default: --no-cargo-metadata; opt in only for trusted repositories)."
        ),
    )
    p.add_argument(
        "--local-git",
        action=argparse.BooleanOptionalAction,
        default=False,
        help=(
            "Invoke `git show` on materialized local Lean .lake/packages checkouts to read "
            "commit timestamps (default: --no-local-git; opt in only for trusted repositories)."
        ),
    )
    p.add_argument(
        "--cool-off-days",
        type=int,
        default=14,
        help="Supply-chain release cool-off window in days (default: 14).",
    )
    p.add_argument(
        "--exempt-pkg",
        action="append",
        default=[],
        help="Exempt a first-party package name or PURL from cool-off checks (repeatable).",
    )
    p.add_argument(
        "--sizes",
        action="store_true",
        help=(
            "Enable Tier-2 package byte-size enrichment "
            "(npm /<pkg>/<ver>, PyPI wheel metadata, Lean Reservoir builds.json)."
        ),
    )
    p.add_argument(
        "--check-updates",
        action="store_true",
        help="Enable Tier-2 ETag-cached registry latest-version checks.",
    )
    p.add_argument(
        "--check-yanked",
        action="store_true",
        help="Enable Tier-2 registry yank checks (Cargo Sparse Index and PyPI versioned JSON).",
    )
    p.add_argument(
        "--no-auto-exempt",
        action="store_true",
        help="Disable automatic cool-off exemption discovery from uv.toml, deny.toml, and pnpm-workspace.yaml.",
    )
    p.add_argument(
        "--cache-dir",
        type=Path,
        default=None,
        help="Override local dependency cache directory (default: ~/.cache/vizz/deps).",
    )


def _add_deps_subparser(sub: argparse._SubParsersAction[argparse.ArgumentParser]) -> None:
    p_deps = sub.add_parser(
        "deps",
        help=(
            "Extract, build, serve, cache, audit, and export cross-ecosystem dependency graphs "
            "(Rust, Python, Node, Lean 4)."
        ),
    )
    deps_sub = p_deps.add_subparsers(dest="deps_command", required=True)

    p_dext = deps_sub.add_parser(
        "extract",
        help="Extract a normalized vizz.deps/1, CycloneDX 1.6, or SPDX 2.3 JSON graph.",
    )
    p_dext.add_argument(
        "path",
        nargs="?",
        type=Path,
        default=Path.cwd(),
        help="Repository or folder root to scan for lockfiles (defaults to current directory).",
    )
    p_dext.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Output JSON file path (omit or pass '-' to write to stdout).",
    )
    p_dext.add_argument(
        "--export",
        dest="export_format",
        choices=("vizz", "cyclonedx", "spdx"),
        default="vizz",
        help="Output format: 'vizz' (vizz.deps/1, default), 'cyclonedx' (1.6), or 'spdx' (2.3).",
    )
    _add_common_deps_flags(p_dext)

    p_dbuild = deps_sub.add_parser(
        "build",
        help="Build a standalone offline interactive Dependency Graph Workbench HTML file.",
    )
    p_dbuild.add_argument(
        "path",
        nargs="?",
        type=Path,
        default=Path.cwd(),
        help="Repository or folder root to scan for lockfiles (defaults to current directory).",
    )
    p_dbuild.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Output standalone HTML path (defaults to dist/<repo>-deps.html).",
    )
    p_dbuild.add_argument(
        "--deps-json",
        type=Path,
        default=None,
        help="Optional pre-extracted vizz.deps/1 JSON file to render without re-extracting.",
    )
    p_dbuild.add_argument(
        "--fontset",
        type=str,
        default=None,
        help="Fontset ID or .fontset.json/.yml path (defaults to VIZZ_FONTSET or 'public').",
    )
    p_dbuild.add_argument(
        "--font-cache",
        type=Path,
        default=None,
        help="Optional local font cache directory.",
    )
    p_dbuild.add_argument(
        "--fonts-dir",
        type=Path,
        default=None,
        help="Deprecated KPress-only WOFF2 fallback directory.",
    )
    _add_common_deps_flags(p_dbuild)

    p_dserve = deps_sub.add_parser(
        "serve",
        help="Launch a live local HTTP server for the Dependency Graph Workbench.",
    )
    p_dserve.add_argument(
        "path",
        nargs="?",
        type=Path,
        default=Path.cwd(),
        help="Repository or folder root to visualize (defaults to current directory).",
    )
    p_dserve.add_argument(
        "--host",
        type=str,
        default=serve.DEFAULT_HOST,
        help="Bind host address (defaults to loopback 127.0.0.1).",
    )
    p_dserve.add_argument(
        "--port",
        type=int,
        default=serve.DEFAULT_PORT,
        help="Bind port (defaults to 0 for an ephemeral free port).",
    )
    p_dserve.add_argument(
        "--deps-json",
        type=Path,
        default=None,
        help="Optional pre-extracted vizz.deps/1 JSON file to serve without re-extracting.",
    )
    p_dserve.add_argument(
        "--fontset",
        type=str,
        default=None,
        help="Initial fontset ID or .fontset.json/.yml path (defaults to VIZZ_FONTSET or 'public').",
    )
    p_dserve.add_argument(
        "--font-cache",
        type=Path,
        default=None,
        help="Optional local font cache directory.",
    )
    p_dserve.add_argument(
        "--fonts-dir",
        type=Path,
        default=None,
        help="Deprecated KPress-only WOFF2 fallback directory.",
    )
    p_dserve.add_argument(
        "--open",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Open the local server URL in your default browser (pass --no-open to disable).",
    )
    _add_common_deps_flags(p_dserve)

    p_daudit = deps_sub.add_parser(
        "audit",
        help="Audit dependencies for open OSV advisories and supply-chain cool-off violations.",
    )
    p_daudit.add_argument(
        "path",
        nargs="?",
        type=Path,
        default=Path.cwd(),
        help="Repository or folder root to audit (defaults to current directory).",
    )
    p_daudit.add_argument(
        "--fail-on",
        choices=("critical", "high", "moderate", "low", "any"),
        default=None,
        help="Exit with code 1 if any advisory meets or exceeds this severity.",
    )
    p_daudit.add_argument(
        "--fail-on-cool-off",
        action="store_true",
        help="Exit with code 1 if any non-exempt package is newer than --cool-off-days.",
    )
    p_daudit.add_argument(
        "--allow-incomplete",
        action="store_true",
        help="Allow audit to pass even when lockfile parsing or enrichment checks are incomplete.",
    )
    p_daudit.add_argument(
        "--json",
        dest="as_json",
        action="store_true",
        help="Emit structured JSON audit report.",
    )
    _add_common_deps_flags(p_daudit)

    p_dcache = deps_sub.add_parser(
        "cache",
        help="Inspect, prune, or clear vizz's local dependency cache.",
    )
    dcache_sub = p_dcache.add_subparsers(dest="cache_command", required=True)

    p_dc_status = dcache_sub.add_parser(
        "status", help="Show cache directory size and entry counts."
    )
    p_dc_status.add_argument(
        "--cache-dir", type=Path, default=None, help="Override cache directory."
    )
    p_dc_status.add_argument(
        "--json", dest="as_json", action="store_true", help="Emit JSON output."
    )

    p_dc_prune = dcache_sub.add_parser("prune", help="Remove cached entries older than a duration.")
    p_dc_prune.add_argument(
        "--older-than",
        type=str,
        default="30d",
        help="Remove entries older than this duration (e.g. '30d', '12h', '7d'; default: 30d).",
    )
    p_dc_prune.add_argument(
        "--cache-dir", type=Path, default=None, help="Override cache directory."
    )
    p_dc_prune.add_argument("--json", dest="as_json", action="store_true", help="Emit JSON output.")

    p_dc_clear = dcache_sub.add_parser("clear", help="Remove all cached dependency entries.")
    p_dc_clear.add_argument(
        "--cache-dir", type=Path, default=None, help="Override cache directory."
    )
    p_dc_clear.add_argument("--json", dest="as_json", action="store_true", help="Emit JSON output.")

    p_dexp = deps_sub.add_parser(
        "explore",
        help=(
            "Resolve and visualize a remote package without a local repository "
            "(e.g., cargo:clap, pypi:fastapi, npm:express, lean:mathlib, lean:<owner>/<pkg>)."
        ),
    )
    p_dexp.add_argument(
        "spec",
        type=str,
        help="Remote package spec: <cargo|pypi|npm|lean>:<name>[@<version>].",
    )
    p_dexp.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Output standalone HTML path (or JSON path when paired with --json).",
    )
    p_dexp_mode = p_dexp.add_mutually_exclusive_group()
    p_dexp_mode.add_argument(
        "--json",
        dest="as_json",
        action="store_true",
        help="Emit vizz.deps/1 JSON instead of building an HTML workbench.",
    )
    p_dexp_mode.add_argument(
        "--serve",
        dest="launch_serve",
        action="store_true",
        help="Launch a live local HTTP server for the resolved remote package.",
    )
    p_dexp.add_argument(
        "--host",
        type=str,
        default=serve.DEFAULT_HOST,
        help="Bind host address when --serve is set (default: 127.0.0.1).",
    )
    p_dexp.add_argument(
        "--port",
        type=int,
        default=serve.DEFAULT_PORT,
        help="Bind port when --serve is set (default: 0 for ephemeral).",
    )
    p_dexp.add_argument(
        "--open",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Open browser when --serve is set (pass --no-open to disable).",
    )
    p_dexp.add_argument(
        "--no-uv",
        action="store_true",
        help="Skip invoking `uv lock` for PyPI specs and use direct PyPI PEP 508 BFS.",
    )
    p_dexp.add_argument(
        "--fontset",
        type=str,
        default=None,
        help="Fontset ID or .fontset.json/.yml path (defaults to VIZZ_FONTSET or 'public').",
    )
    p_dexp.add_argument(
        "--font-cache",
        type=Path,
        default=None,
        help="Optional local font cache directory.",
    )
    p_dexp.add_argument(
        "--fonts-dir",
        type=Path,
        default=None,
        help="Deprecated KPress-only WOFF2 fallback directory.",
    )
    _add_common_deps_flags(p_dexp)


def _parse_ecosystems_arg(raw: str) -> tuple[deps.Ecosystem, ...]:
    parts = [p.strip().lower() for p in raw.split(",") if p.strip()]
    if not parts:
        return deps.VALID_ECOSYSTEMS
    result: list[deps.Ecosystem] = []
    for part in parts:
        if part not in deps.VALID_ECOSYSTEMS:
            raise ValueError(
                f"Unknown ecosystem {part!r}; "
                "expected a comma-separated subset of cargo,pypi,npm,lean."
            )
        eco: deps.Ecosystem = part
        if eco not in result:
            result.append(eco)
    return tuple(result)


def _deps_options_from_args(args: argparse.Namespace) -> deps.DepsOptions:
    ecosystems = _parse_ecosystems_arg(str(args.ecosystems))
    exempt_raw = getattr(args, "exempt_pkg", []) or []
    return deps.DepsOptions(
        ecosystems=ecosystems,
        target_platform=args.target,
        offline=bool(args.offline),
        refresh=bool(args.refresh),
        refresh_advisories=bool(args.refresh_advisories),
        check_updates=bool(getattr(args, "check_updates", False)),
        check_yanked=bool(getattr(args, "check_yanked", False)),
        enrich_sizes=bool(getattr(args, "sizes", False)),
        include_scorecard=not bool(args.no_scorecard),
        cool_off_days=int(args.cool_off_days),
        first_party_exceptions=tuple(str(x) for x in exempt_raw if str(x).strip()),
        auto_exempt=not bool(getattr(args, "no_auto_exempt", False)),
        cache_dir=args.cache_dir.resolve() if args.cache_dir is not None else None,
        use_cargo_metadata=bool(args.cargo_metadata),
        use_local_git=bool(args.local_git),
    )


def _run_deps_command(args: argparse.Namespace) -> int:
    cmd = str(args.deps_command)

    if cmd == "cache":
        try:
            cache_cmd = str(args.cache_command)
            cache_dir = args.cache_dir.resolve() if args.cache_dir is not None else None
            cache = deps.DepsCache(cache_dir)
            if cache_cmd == "status":
                st = cache.status()
                if args.as_json:
                    print(json.dumps(st, indent=2, ensure_ascii=False))
                    return 0
                print(f"Cache: {st['root']}")
                print(f"Files: {st['totalFiles']} ({_fmt_font_bytes(int(st['totalBytes']))})")
                ns_map_raw = st.get("namespaces")
                if isinstance(ns_map_raw, dict):
                    ns_map = cast("dict[str, Any]", ns_map_raw)
                    for ns, info_raw in sorted(ns_map.items()):
                        if isinstance(info_raw, dict):
                            info = cast("dict[str, Any]", info_raw)
                            print(
                                f"  {ns:16s} {int(info.get('files', 0)):5d} files  "
                                f"{_fmt_font_bytes(int(info.get('bytes', 0))):>10s}"
                            )
                return 0
            if cache_cmd == "prune":
                secs = deps.parse_duration_seconds(str(args.older_than))
                res = cache.prune(secs)
                if args.as_json:
                    print(json.dumps(res, indent=2, ensure_ascii=False))
                    return 0
                print(
                    f"Pruned {res['removedFiles']} file(s) "
                    f"({_fmt_font_bytes(int(res['removedBytes']))}) older than {args.older_than}"
                )
                return 0
            if cache_cmd == "clear":
                res = cache.clear()
                if args.as_json:
                    print(json.dumps(res, indent=2, ensure_ascii=False))
                    return 0
                print(
                    f"Cleared {res['removedFiles']} file(s) "
                    f"({_fmt_font_bytes(int(res['removedBytes']))}) from {cache.root}"
                )
                return 0
            return 2
        except (ValueError, OSError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2

    if cmd == "extract":
        try:
            opts = _deps_options_from_args(args)
            graph = deps.extract_deps(args.path.resolve(), options=opts)
            if args.export_format == "cyclonedx":
                payload: dict[str, Any] = deps.export_cyclonedx(graph)
            elif args.export_format == "spdx":
                payload = deps.export_spdx(graph)
            else:
                payload = graph.to_dict()
            serialized = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
            if args.out is None or str(args.out) == "-":
                sys.stdout.write(serialized)
            else:
                out_path = args.out.resolve()
                out_path.parent.mkdir(parents=True, exist_ok=True)
                atomic_write.write_text_atomic(out_path, serialized, encoding="utf-8")
                for w in graph.warnings:
                    print(f"warning: {w}", file=sys.stderr)
                m = graph.metrics
                print(
                    f"Wrote {out_path} ({args.export_format}, "
                    f"{m.get('externalNodes', 0)} external pkgs, "
                    f"{m.get('totalEdges', 0)} edges, "
                    f"{len(graph.lockfiles)} lockfile(s))"
                )
        except (ValueError, FileNotFoundError, OSError, RuntimeError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2
        return 0

    if cmd == "build":
        try:
            repo_root = args.path.resolve()
            out_path = (
                args.out.resolve()
                if args.out is not None
                else (Path.cwd() / "dist" / f"{repo_root.name}-deps.html").resolve()
            )
            opts = _deps_options_from_args(args)
            built_payload = build_deps_html(
                repo_root,
                out_path,
                deps_json_path=(args.deps_json.resolve() if args.deps_json is not None else None),
                options=opts,
                fontset=args.fontset,
                font_cache=args.font_cache.resolve() if args.font_cache is not None else None,
                fonts_dir=args.fonts_dir.resolve() if args.fonts_dir is not None else None,
            )
        except (ValueError, FileNotFoundError, OSError, RuntimeError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2
        size_kib = out_path.stat().st_size / 1024.0
        metrics_raw = built_payload.get("metrics")
        metrics_d: dict[str, Any] = (
            cast("dict[str, Any]", metrics_raw) if isinstance(metrics_raw, dict) else {}
        )
        lockfiles_raw = built_payload.get("lockfiles")
        lockfile_cnt = (
            len(cast("list[Any]", lockfiles_raw)) if isinstance(lockfiles_raw, list) else 0
        )
        print(
            f"Built {out_path} ({size_kib:.1f} KiB, "
            f"{metrics_d.get('externalNodes', 0)} external pkgs, "
            f"{metrics_d.get('totalEdges', 0)} edges, "
            f"{lockfile_cnt} lockfile(s))"
        )
        return 0

    if cmd == "serve":
        try:
            opts = _deps_options_from_args(args)
            return serve.serve_repository(
                repo_root=args.path.resolve(),
                host=args.host,
                port=args.port,
                mode="deps",
                deps_options=opts,
                deps_json=args.deps_json.resolve() if args.deps_json is not None else None,
                fontset=args.fontset,
                font_cache=args.font_cache.resolve() if args.font_cache is not None else None,
                fonts_dir=args.fonts_dir.resolve() if args.fonts_dir is not None else None,
                open_browser=bool(args.open),
            )
        except (ValueError, FileNotFoundError, OSError, RuntimeError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2

    if cmd == "audit":
        try:
            opts = _deps_options_from_args(args)
            graph = deps.extract_deps(args.path.resolve(), options=opts)
            passed, report = deps.evaluate_audit(
                graph,
                fail_on=args.fail_on,
                fail_on_cool_off=bool(args.fail_on_cool_off),
                allow_incomplete=bool(args.allow_incomplete),
            )
        except (ValueError, FileNotFoundError, OSError, RuntimeError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2
        for w in graph.warnings:
            print(f"warning: {w}", file=sys.stderr)
        if args.as_json:
            print(json.dumps(report, indent=2, ensure_ascii=False))
        else:
            status_lbl = "PASS" if passed else "FAIL"
            print(
                f"Dependency Audit: {status_lbl} "
                f"({report['totalExternalNodes']} external pkgs, "
                f"{report['matchingVulnerabilitiesCount']} matching advisories, "
                f"{report['coolOffViolationsCount']} cool-off violation(s))"
            )
            for reason in report["incompleteReasons"]:
                print(f"  [INCOMPLETE] {reason}")
            for item in report["matchingVulnerabilities"]:
                scope_lbl = "runtime" if item["runtimeReachable"] else "dev-only"
                print(
                    f"  [{item['severity']:8s}] {item['advisoryId']}  "
                    f"{item['purl']} ({scope_lbl})  {item['summary']}"
                )
            for item in report["coolOffViolations"]:
                print(
                    f"  [COOL-OFF] {item['purl']}  age={item['releaseAgeDays']}d  "
                    f"published={item['publishedAt']}"
                )
        return 0 if passed else 1

    if cmd == "explore":
        import re
        import tempfile

        try:
            opts = _deps_options_from_args(args)
            graph = deps.resolve_remote_package(
                str(args.spec),
                options=opts,
                use_uv_cli=not bool(args.no_uv),
            )
            payload_dict = graph.to_dict()
            if args.as_json:
                serialized = json.dumps(payload_dict, indent=2, ensure_ascii=False) + "\n"
                if args.out is None or str(args.out) == "-":
                    sys.stdout.write(serialized)
                else:
                    out_path = args.out.resolve()
                    out_path.parent.mkdir(parents=True, exist_ok=True)
                    atomic_write.write_text_atomic(out_path, serialized, encoding="utf-8")
                    print(
                        f"Wrote {out_path} ({payload_dict['schema']}, "
                        f"{payload_dict['metrics'].get('totalNodes', 0)} nodes, "
                        f"{payload_dict['metrics'].get('totalEdges', 0)} edges)"
                    )
                return 0
            if args.launch_serve:
                with tempfile.TemporaryDirectory(prefix="vizz-deps-explore-") as tmp_dir:
                    tmp_json = Path(tmp_dir) / "deps.json"
                    atomic_write.write_text_atomic(
                        tmp_json,
                        json.dumps(payload_dict, separators=(",", ":"), ensure_ascii=False) + "\n",
                        encoding="utf-8",
                    )
                    explore_spec = str(args.spec)
                    explore_use_uv = not bool(args.no_uv)

                    def _refresh_explore(
                        _root: Path, refresh_opts: deps.DepsOptions
                    ) -> deps.DepsGraph:
                        return deps.resolve_remote_package(
                            explore_spec,
                            options=refresh_opts,
                            use_uv_cli=explore_use_uv,
                        )

                    return serve.serve_repository(
                        repo_root=Path(tmp_dir),
                        host=args.host,
                        port=args.port,
                        mode="deps",
                        deps_options=opts,
                        deps_json=tmp_json,
                        deps_refresher=_refresh_explore,
                        fontset=args.fontset,
                        font_cache=(
                            args.font_cache.resolve() if args.font_cache is not None else None
                        ),
                        fonts_dir=(
                            args.fonts_dir.resolve() if args.fonts_dir is not None else None
                        ),
                        open_browser=bool(args.open),
                    )
            safe_slug = re.sub(r"[^A-Za-z0-9._-]+", "-", str(args.spec)).strip("-") or "remote"
            out_html = (
                args.out.resolve()
                if args.out is not None
                else (Path.cwd() / "dist" / f"{safe_slug}-deps.html").resolve()
            )
            html_text = render_deps_html(
                payload_dict,
                fontset=args.fontset,
                font_cache=args.font_cache.resolve() if args.font_cache is not None else None,
                fonts_dir=args.fonts_dir.resolve() if args.fonts_dir is not None else None,
            )
            out_html.parent.mkdir(parents=True, exist_ok=True)
            atomic_write.write_text_atomic(out_html, html_text, encoding="utf-8")
            size_kib = out_html.stat().st_size / 1024.0
            print(
                f"Built {out_html} ({size_kib:.1f} KiB, "
                f"{payload_dict['metrics'].get('totalNodes', 0)} nodes, "
                f"{payload_dict['metrics'].get('totalEdges', 0)} edges)"
            )
            return 0
        except (ValueError, FileNotFoundError, OSError, RuntimeError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2

    return 2


if __name__ == "__main__":
    raise SystemExit(main())
