"""Python sidekick adapter for the metabrowser-atlas plugin.

Exposes three bounded, strictly typed helpers for metabrowser Python-sidekick routes:
  - ``build_directory_atlas_payload``: extracts ``fdu.graph/1`` slices and builds
    atlas datasets inside an ephemeral ``TemporaryDirectory`` without writing to
    ``root_dir``.
  - ``read_plugin_file``: enforces ``vizz.serve`` path containment, allowlist
    membership, TOCTOU-free ``dir_fd`` + ``O_NOFOLLOW`` opens, binary NUL rejection,
    and an explicit byte ceiling.
  - ``manifest_assets`` (and ``verify_manifest_assets``): parses ``plugin.toml`` and
    validates flat asset filenames against ``typescript/src/`` (``vizz._assets.web_dir()``).
"""

from __future__ import annotations

import os
import re
import stat
import tempfile
import tomllib
from http import HTTPStatus
from pathlib import Path
from typing import Any, cast

import fdu

from vizz import __version__, atlas_data, extract_fdu_graph, metabrowser_palette, serve
from vizz._assets import web_dir

ATLAS_PAYLOAD_SCHEMA = "vizz.metabrowser-atlas/1"
DEFAULT_MAX_FILE_BYTES = 2 * 1024 * 1024  # 2 MiB ceiling matching vizz.serve

_FLAT_ASSET_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")


class PluginAccessError(ValueError):
    """Structured access or validation error without exposing local absolute paths."""

    status: int
    message: str

    def __init__(self, message: str, *, status: int = HTTPStatus.FORBIDDEN) -> None:
        super().__init__(message)
        self.status = int(status)
        self.message = message


def _validate_flat_asset_name(raw: Any, field: str) -> str:
    """Validate that a manifest asset entry is a flat filename with no slashes or traversal."""
    if not isinstance(raw, str):
        raise TypeError(f"Manifest field '{field}' must contain strings")
    if (
        not raw
        or raw != raw.strip()
        or "/" in raw
        or "\\" in raw
        or "\x00" in raw
        or ".." in raw
        or raw.startswith(".")
        or _FLAT_ASSET_RE.fullmatch(raw) is None
    ):
        raise ValueError(f"Manifest field '{field}' contains invalid asset filename: {raw!r}")
    return raw


def _build_overview(fdu_full: dict[str, Any]) -> dict[str, Any]:
    """Construct a bounded overview summary from the full-repository atlas dataset."""
    raw_stats = fdu_full.get("stats")
    stats: dict[str, Any] = cast(dict[str, Any], raw_stats) if isinstance(raw_stats, dict) else {}
    raw_files = fdu_full.get("files")
    files_list: list[Any] = cast(list[Any], raw_files) if isinstance(raw_files, list) else []
    raw_palette = fdu_full.get("ftPalette")
    ft_palette: dict[str, Any] = (
        cast(dict[str, Any], raw_palette) if isinstance(raw_palette, dict) else {}
    )
    raw_top_types = fdu_full.get("topTypes")
    top_types_in: list[Any] = (
        cast(list[Any], raw_top_types) if isinstance(raw_top_types, list) else []
    )

    total_files = int(stats.get("files", len(files_list)))
    total_loc = int(stats.get("loc", 0))
    denom = total_loc if total_loc > 0 else max(1, total_files)

    top_types: list[dict[str, Any]] = []
    for raw_item in top_types_in[:12]:
        if not isinstance(raw_item, dict):
            continue
        item = cast(dict[str, Any], raw_item)
        fam = str(item.get("fam", "other"))
        count = int(item.get("count", 0))
        loc = int(item.get("loc", 0))
        raw_pal_entry = ft_palette.get(fam) or metabrowser_palette.MB_FAMILIES.get(
            fam, metabrowser_palette.MB_FAMILIES["other"]
        )
        pal_entry = cast(dict[str, Any], raw_pal_entry)
        weight = loc if total_loc > 0 else count
        top_types.append(
            {
                "fam": fam,
                "label": str(pal_entry.get("label", fam)),
                "count": count,
                "loc": loc,
                "share": round(max(0.0, min(1.0, weight / denom)), 6),
                "light": str(pal_entry.get("light", "#64748b")),
                "dark": str(pal_entry.get("dark", "#94a3b8")),
            }
        )

    raw_cats = stats.get("cats")
    categories: dict[str, int] = {}
    if isinstance(raw_cats, dict):
        for k, v in cast(dict[Any, Any], raw_cats).items():
            categories[str(k)] = int(v)

    return {
        "files": total_files,
        "symbols": int(stats.get("symbols", 0)),
        "edges": int(stats.get("edges", 0)),
        "loc": total_loc,
        "cycleEdges": int(stats.get("cycleEdges", 0)),
        "sorryFiles": int(stats.get("sorryFiles", 0)),
        "sorryDecls": int(stats.get("sorryDecls", 0)),
        "categories": categories,
        "topTypes": top_types,
    }


def build_directory_atlas_payload(
    root_dir: Path,
    *,
    use_fdu: bool = True,
) -> dict[str, Any]:
    """Extract and build a JSON-serializable metabrowser atlas payload for ``root_dir``.

    All intermediate ``fdu.graph/1`` JSON fixtures live inside a temporary directory so
    ``root_dir`` is never modified.
    """
    try:
        resolved_root = root_dir.resolve(strict=True)
    except FileNotFoundError as exc:
        raise FileNotFoundError("Target directory does not exist") from exc
    except OSError as exc:
        raise PluginAccessError(
            "Target directory is unavailable",
            status=HTTPStatus.FORBIDDEN,
        ) from exc

    if not resolved_root.is_dir():
        raise NotADirectoryError("Target path is not a directory")

    with tempfile.TemporaryDirectory(prefix="vizz-mb-atlas-") as tmp:
        fixtures_dir = Path(tmp)
        _ = extract_fdu_graph.extract_all(
            repo_root=resolved_root,
            out_dir=fixtures_dir,
            use_fdu=use_fdu,
        )
        datasets = atlas_data.build_all(
            fixtures_dir=fixtures_dir,
            repo_root=resolved_root,
        )

    allowed_files, _synthetic_files = serve._collect_atlas_allowed_and_synthetic(datasets)
    raw_fdu_full = datasets.get("fdu_full")
    fdu_full: dict[str, Any] = (
        cast(dict[str, Any], raw_fdu_full) if isinstance(raw_fdu_full, dict) else {}
    )
    overview = _build_overview(fdu_full)
    raw_stats = fdu_full.get("stats")
    stats_out: dict[str, Any] = (
        dict(cast(dict[str, Any], raw_stats)) if isinstance(raw_stats, dict) else {}
    )
    root_name = resolved_root.name or "Repository"

    return {
        "schema": ATLAS_PAYLOAD_SCHEMA,
        "root": root_name,
        "meta": {
            "name": root_name,
            "schema": ATLAS_PAYLOAD_SCHEMA,
            "vizzVersion": __version__,
            "fduVersion": str(getattr(fdu, "__version__", "unknown")),
            "datasets": list(datasets.keys()),
            "fileCount": int(overview["files"]),
            "useFdu": bool(use_fdu),
        },
        "overview": overview,
        "stats": stats_out,
        "datasets": datasets,
        "allowedFiles": sorted(allowed_files),
    }


def read_plugin_file(
    root_dir: Path,
    rel_path: str,
    *,
    allowed_files: frozenset[str],
    max_bytes: int = DEFAULT_MAX_FILE_BYTES,
) -> str:
    """Safely read an indexed UTF-8 text file contained strictly inside ``root_dir``.

    Reuses ``vizz.serve`` path canonicalization and TOCTOU-free ``dir_fd`` + ``O_NOFOLLOW``
    opening semantics, rejecting ``.git``, traversal, absolutes, symlinks, unindexed
    files, non-regular files, binary NUL bytes, and files exceeding ``max_bytes``.
    """
    if isinstance(max_bytes, bool) or max_bytes <= 0:
        raise PluginAccessError(
            "Invalid maximum byte limit",
            status=HTTPStatus.BAD_REQUEST,
        )

    try:
        canonical_rel, parts = serve._validate_and_split_rel_path(rel_path)
    except serve._HttpError as exc:
        raise PluginAccessError(exc.message, status=exc.status) from exc

    if canonical_rel not in allowed_files:
        raise PluginAccessError(
            "File is not in the indexed allowlist",
            status=HTTPStatus.FORBIDDEN,
        )

    try:
        resolved_root = root_dir.resolve(strict=True)
    except PermissionError as exc:
        raise PluginAccessError("Permission denied", status=HTTPStatus.FORBIDDEN) from exc
    except OSError as exc:
        raise PluginAccessError("Repository root unavailable", status=HTTPStatus.FORBIDDEN) from exc

    if not resolved_root.is_dir():
        raise PluginAccessError("Repository root unavailable", status=HTTPStatus.FORBIDDEN)

    try:
        if serve._SUPPORTS_POSIX_DIR_FD:
            fd = serve._open_repo_file_posix(resolved_root, parts)
        else:
            fd = serve._open_repo_file_fallback(resolved_root, parts)
    except serve._HttpError as exc:
        raise PluginAccessError(exc.message, status=exc.status) from exc

    try:
        fst = os.fstat(fd)
    except OSError as exc:
        os.close(fd)
        raise PluginAccessError("Unable to inspect file", status=HTTPStatus.FORBIDDEN) from exc

    if not stat.S_ISREG(fst.st_mode):
        os.close(fd)
        raise PluginAccessError("Only regular files may be served", status=HTTPStatus.FORBIDDEN)
    if fst.st_size > max_bytes:
        os.close(fd)
        raise PluginAccessError(
            f"File exceeds maximum size of {max_bytes} bytes",
            status=HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
        )

    try:
        fh = os.fdopen(fd, "rb")
    except Exception:
        os.close(fd)
        raise

    with fh:
        try:
            raw = fh.read(max_bytes + 1)
        except PermissionError as exc:
            raise PluginAccessError("Permission denied", status=HTTPStatus.FORBIDDEN) from exc
        except OSError as exc:
            raise PluginAccessError("Unable to read file", status=HTTPStatus.FORBIDDEN) from exc

    if len(raw) > max_bytes:
        raise PluginAccessError(
            f"File exceeds maximum size of {max_bytes} bytes",
            status=HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
        )
    if b"\x00" in raw:
        raise PluginAccessError(
            "Binary files are not supported",
            status=HTTPStatus.UNSUPPORTED_MEDIA_TYPE,
        )

    text = raw.decode("utf-8", errors="replace")
    if len(text.encode("utf-8")) > max_bytes:
        raise PluginAccessError(
            f"File exceeds maximum size of {max_bytes} bytes",
            status=HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
        )
    return text


def manifest_assets(plugin_dir: Path) -> list[str]:
    """Parse ``plugin.toml`` and return validated flat external asset filenames.

    Validates that ``entry`` and ``styles`` exist inside ``plugin_dir`` and that all
    entries in ``extra_scripts`` (and optional ``extra_styles``) are unique flat
    filenames containing no slashes, traversal segments, or leading dots.
    """
    manifest_path = plugin_dir / "plugin.toml"
    if not manifest_path.is_file():
        raise FileNotFoundError("plugin.toml not found in plugin directory")

    parsed = tomllib.loads(manifest_path.read_text(encoding="utf-8"))
    raw_plugin = parsed.get("plugin")
    if not isinstance(raw_plugin, dict):
        raise TypeError("plugin.toml must contain a [plugin] table")
    plugin_tbl = cast(dict[str, Any], raw_plugin)

    for local_field in ("entry", "styles"):
        if local_field in plugin_tbl:
            local_name = _validate_flat_asset_name(plugin_tbl[local_field], local_field)
            if not (plugin_dir / local_name).is_file():
                raise FileNotFoundError(
                    f"Declared plugin {local_field} asset not found: {local_name}"
                )

    assets: list[str] = []
    seen: set[str] = set()
    for list_field in ("extra_scripts", "extra_styles"):
        if list_field not in plugin_tbl:
            continue
        raw_list = plugin_tbl[list_field]
        if not isinstance(raw_list, list):
            raise TypeError(f"Manifest field '{list_field}' must be a list of filenames")
        for item in cast(list[Any], raw_list):
            name = _validate_flat_asset_name(item, list_field)
            if name in seen:
                raise ValueError(f"Duplicate asset declared in plugin.toml: {name}")
            seen.add(name)
            assets.append(name)

    return assets


def verify_manifest_assets(
    plugin_dir: Path,
    assets_dir: Path | None = None,
) -> list[Path]:
    """Verify every external asset declared in ``plugin.toml`` exists under ``assets_dir``."""
    resolved_assets = assets_dir if assets_dir is not None else web_dir()
    found: list[Path] = []
    missing: list[str] = []
    for name in manifest_assets(plugin_dir):
        candidate = resolved_assets / name
        if candidate.is_file():
            found.append(candidate)
        else:
            missing.append(name)
    if missing:
        raise FileNotFoundError(
            f"Missing declared plugin assets in web assets directory: {', '.join(missing)}"
        )
    return found
