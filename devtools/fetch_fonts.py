#!/usr/bin/env python3
"""Offline local font-cache downloader for MetaBrowser-compatible vizz fontsets.

Downloads curated `.woff2` font faces into vizz's content-addressed local cache
(`${XDG_CACHE_HOME:-~/.cache}/vizz/fonts`, or `--font-cache DIR`) so standalone HTML
builds and `vizz serve` run completely offline with zero runtime network calls.

Usage:
  python devtools/fetch_fonts.py [public|kpress|hanken|hyperlegible|noto|plex|<file>]
  python devtools/fetch_fonts.py --all
  python devtools/fetch_fonts.py --list
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

from vizz.fonts import (
    BUILTIN_FONTSET_IDS,
    DEFAULT_FONTSET_ID,
    FontDownloadError,
    list_fontset_entries,
    load_builtin_fontset,
    pull_fontset,
    resolve_fontset,
)


def _fmt_bytes(n: int) -> str:
    if n <= 0:
        return "-"
    if n < 1024:
        return f"{n} B"
    if n < 1024 * 1024:
        return f"{n / 1024:.1f} KiB"
    return f"{n / (1024 * 1024):.2f} MiB"


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Download MetaBrowser-compatible Fontset/v1 WOFF2 blobs into local vizz cache."
    )
    parser.add_argument(
        "target",
        nargs="?",
        default=None,
        help=f"Fontset ID or local .fontset.json/.yml path (defaults to {DEFAULT_FONTSET_ID!r}).",
    )
    parser.add_argument(
        "--all",
        dest="pull_all",
        action="store_true",
        help="Download all six curated webfont fontsets.",
    )
    parser.add_argument(
        "--list",
        dest="list_only",
        action="store_true",
        help="List curated fontsets and their local cache status without downloading.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Re-download blobs even when already cached.",
    )
    parser.add_argument(
        "--font-cache",
        type=Path,
        default=None,
        help="Override destination font cache directory (defaults to ~/.cache/vizz/fonts).",
    )
    args = parser.parse_args(argv)

    if args.list_only:
        for entry in list_fontset_entries(cache_dir=args.font_cache):
            default_mark = "*" if entry.id == DEFAULT_FONTSET_ID else " "
            src = f" ({entry.cache_source})" if entry.cache_source != "none" else ""
            print(
                f"{default_mark} {entry.id:14s} {entry.status:10s}{src:14s} "
                f"{_fmt_bytes(entry.cached_bytes):>10s}  {entry.label}"
            )
        return 0

    targets: list[str] = (
        [fid for fid in BUILTIN_FONTSET_IDS if load_builtin_fontset(fid).delivery == "cached"]
        if args.pull_all
        else [args.target or DEFAULT_FONTSET_ID]
    )

    errors = 0
    for target in targets:
        try:
            entry = resolve_fontset(target, cache_dir=args.font_cache)
            res = pull_fontset(
                entry.fontset,
                cache_dir=args.font_cache,
                materialize_installed=not entry.builtin,
                force=args.force,
            )
            if res.status == "system":
                print(f"{res.fontset_id:14s} system (zero download)")
            elif res.downloaded_bytes > 0:
                print(
                    f"{res.fontset_id:14s} pulled  {res.face_count} faces, "
                    f"{_fmt_bytes(res.downloaded_bytes)} downloaded "
                    f"({_fmt_bytes(res.total_bytes)} cached)"
                )
            else:
                print(
                    f"{res.fontset_id:14s} cached  {res.face_count} faces, "
                    f"{_fmt_bytes(res.total_bytes)} up to date"
                )
        except (FontDownloadError, FileNotFoundError, ValueError, OSError) as exc:
            print(f"error: {target}: {exc}", file=sys.stderr)
            errors += 1

    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
