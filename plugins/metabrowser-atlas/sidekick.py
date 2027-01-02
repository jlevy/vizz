"""Python sidekick adapter for the metabrowser-atlas plugin.

Exposes bounded, strictly typed helpers and stateful server-side route entrypoints for
metabrowser Python-sidekick hooks:
  - ``build_directory_atlas_state`` / ``build_directory_atlas_payload``: extracts
    ``fdu.graph/1`` slices inside an ephemeral ``TemporaryDirectory`` without writing
    to ``root_dir``, enforces fail-closed ``.gitignore`` and sensitive-secret filtering
    even when ``use_fdu=False`` or native ``fdu`` falls back, and retains server-side
    ``allowed_files`` and ``synthetic_files`` outside the client-facing JSON payload.
  - ``build_directory_deps_payload`` / ``handle_deps_request``: extracts a strictly
    offline ``vizz.deps/1`` dependency graph (``offline=True``,
    ``use_cargo_metadata=False``, ``use_local_git=False``) with zero network calls,
    zero subprocess invocations, and host-path sanitization on warnings and errors.
  - ``AtlasSidekickSession`` and module-level ``[[data_hook]]`` handlers
    (``handle_dataset_request``, ``handle_file_request``, ``handle_deps_request``): hold
    indexed allowlists and synthesized ``lean:`` file bodies strictly server-side per
    root directory.
  - ``read_plugin_file``: enforces ``vizz.serve`` path containment, server-side
    allowlist / ``lean:`` synthetic lookup, TOCTOU-free ``dir_fd`` + ``O_NOFOLLOW``
    opens (with symmetric ``max_bytes`` enforcement on non-POSIX fallbacks), binary
    NUL rejection, and UTF-8 byte ceilings without leaking host paths.
  - ``manifest_assets`` / ``verify_manifest_assets``: parses ``plugin.toml`` and
    validates flat, non-symlinked, contained asset filenames against ``typescript/src/``
    (``vizz._assets.web_dir()``).
"""

from __future__ import annotations

import errno
import json
import os
import posixpath
import re
import stat
import tempfile
import threading
import tomllib
from collections import OrderedDict
from collections.abc import Mapping
from dataclasses import dataclass
from http import HTTPStatus
from pathlib import Path
from types import MappingProxyType
from typing import Any, TypedDict, cast

import fdu

from vizz import __version__, atlas_data, deps, extract_fdu_graph, metabrowser_palette, serve
from vizz._assets import web_dir
from vizz.deps import DepsOptions

ATLAS_PAYLOAD_SCHEMA = "vizz.metabrowser-atlas/1"
DEFAULT_MAX_FILE_BYTES = 2 * 1024 * 1024  # 2 MiB ceiling matching vizz.serve
_MAX_GITIGNORE_BYTES = 1 * 1024 * 1024
_DEFAULT_SESSION_MAX_ROOTS = 16

_FLAT_ASSET_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
_ABS_POSIX_ROOTS = (
    "Users",
    "home",
    "Volumes",
    "private",
    "var",
    "tmp",
    "etc",
    "opt",
    "srv",
    "root",
    "mnt",
    "media",
    "proc",
    "sys",
    "run",
    "Library",
    "Applications",
    "System",
)
_ABS_POSIX_PATH_RE = re.compile(
    r"(?<![A-Za-z0-9_.:/-])/(?:" + "|".join(_ABS_POSIX_ROOTS) + r")(?:/[^\s'\"`,;:\])}>]*)*"
)
_ABS_WIN_PATH_RE = re.compile(r"(?<![A-Za-z0-9_])[A-Za-z]:[/\\][^\s'\"`,;:\])}>]*")

_SENSITIVE_DIR_NAMES = frozenset({".git", "secrets"})
_SENSITIVE_EXACT_NAMES = frozenset(
    {
        ".env",
        "id_rsa",
        "id_ed25519",
        "id_ecdsa",
        "id_dsa",
        ".npmrc",
        ".pypirc",
        ".netrc",
    }
)
_SENSITIVE_SUFFIXES = (".pem", ".key", ".p12", ".pfx", ".jks")


class AtlasDirectoryState(TypedDict):
    """Server-side atlas snapshot pairing client payload with private access tables."""

    root_dir: Path
    payload: dict[str, Any]
    allowed_files: frozenset[str]
    synthetic_files: Mapping[str, bytes]


class PluginAccessError(ValueError):
    """Structured access or validation error without exposing local absolute paths."""

    status: int
    message: str

    def __init__(self, message: str, *, status: int = HTTPStatus.FORBIDDEN) -> None:
        super().__init__(message)
        self.status = int(status)
        self.message = message


def _is_sensitive_secret_path(rel_path: str) -> bool:
    """Return True if a repo-relative POSIX path targets `.git` or sensitive secret material."""
    cleaned = rel_path.replace("\\", "/").strip("/")
    if not cleaned:
        return False
    parts = [seg for seg in cleaned.split("/") if seg and seg != "."]
    if not parts:
        return False
    for seg in parts:
        if seg.lower() in _SENSITIVE_DIR_NAMES:
            return True
    name_lower = parts[-1].lower()
    if name_lower in _SENSITIVE_EXACT_NAMES or name_lower.startswith(".env."):
        return True
    return name_lower.endswith(_SENSITIVE_SUFFIXES)


def _strip_unescaped_trailing_spaces(line: str) -> str:
    """Strip unescaped trailing spaces/tabs per gitignore syntax."""
    end = len(line)
    while end > 0 and line[end - 1] in (" ", "\t"):
        bs_count = 0
        idx = end - 2
        while idx >= 0 and line[idx] == "\\":
            bs_count += 1
            idx -= 1
        if bs_count % 2 == 1:
            break
        end -= 1
    return line[:end]


def _compile_gitignore_glob(pattern: str) -> re.Pattern[str]:
    """Translate a gitignore glob pattern into a full-match compiled regular expression."""
    out: list[str] = ["^"]
    i = 0
    n = len(pattern)
    while i < n:
        ch = pattern[i]
        if ch == "\\" and i + 1 < n:
            out.append(re.escape(pattern[i + 1]))
            i += 2
            continue
        if ch == "*":
            if i + 1 < n and pattern[i + 1] == "*":
                # Handle **/ , /** , and ** wildcards
                if i + 2 < n and pattern[i + 2] == "/":
                    out.append("(?:.*/)?")
                    i += 3
                    continue
                out.append(".*")
                i += 2
                continue
            out.append("[^/]*")
            i += 1
            continue
        if ch == "?":
            out.append("[^/]")
            i += 1
            continue
        if ch == "[":
            j = i + 1
            if j < n and pattern[j] in ("!", "^"):
                j += 1
            if j < n and pattern[j] == "]":
                j += 1
            while j < n and pattern[j] != "]":
                j += 1
            if j < n:
                body = pattern[i + 1 : j]
                if body.startswith("!"):
                    body = "^" + body[1:]
                elif body.startswith("^"):
                    body = "\\" + body
                body = body.replace("\\", "\\\\")
                out.append(f"[{body}]")
                i = j + 1
                continue
            out.append(re.escape(ch))
            i += 1
            continue
        if (
            ch == "/"
            and i + 2 < n
            and pattern[i + 1 : i + 3] == "**"
            and (i + 3 == n or pattern[i + 3] == "/")
        ):
            if i + 3 == n:
                out.append("(?:/.*)?")
                i += 3
                continue
            out.append("/(?:.*/)?")
            i += 4
            continue
        out.append(re.escape(ch))
        i += 1
    out.append("$")
    return re.compile("".join(out))


@dataclass(frozen=True)
class _GitignoreRule:
    base_prefix: str
    regex: re.Pattern[str]
    negated: bool
    dir_only: bool
    anchored: bool


class _GitignoreMatcher:
    """Fail-closed `.gitignore` evaluator for fallback / defense-in-depth filtering."""

    def __init__(self, rules: tuple[_GitignoreRule, ...]) -> None:
        self._rules = rules

    @classmethod
    def from_root(cls, resolved_root: Path) -> _GitignoreMatcher:
        rules: list[_GitignoreRule] = []
        skip_dirs = frozenset(extract_fdu_graph.SKIP_DIRS) | {".git"}

        def _parse_ignore_file(ignore_path: Path, base_prefix: str) -> None:
            if ignore_path.is_symlink():
                raise PluginAccessError(
                    "Symlinked ignore rules are not permitted",
                    status=HTTPStatus.FORBIDDEN,
                )
            try:
                resolved_ignore = ignore_path.resolve(strict=True)
            except OSError:
                raise PluginAccessError(
                    "Unable to read repository ignore rules",
                    status=HTTPStatus.FORBIDDEN,
                ) from None
            if not resolved_ignore.is_relative_to(resolved_root):
                raise PluginAccessError(
                    "Ignore rules must stay inside repository root",
                    status=HTTPStatus.FORBIDDEN,
                )
            if not resolved_ignore.is_file():
                return
            try:
                raw_bytes = resolved_ignore.read_bytes()
            except OSError:
                raise PluginAccessError(
                    "Unable to read repository ignore rules",
                    status=HTTPStatus.FORBIDDEN,
                ) from None
            if len(raw_bytes) > _MAX_GITIGNORE_BYTES:
                raise PluginAccessError(
                    "Repository ignore rules exceed size limit",
                    status=HTTPStatus.FORBIDDEN,
                )
            text = raw_bytes.decode("utf-8", errors="replace")
            for raw_line in text.splitlines():
                line = _strip_unescaped_trailing_spaces(raw_line)
                if not line or line.startswith("#"):
                    continue
                negated = False
                if line.startswith("!"):
                    negated = True
                    line = line[1:]
                elif line.startswith(("\\#", "\\!")):
                    line = line[1:]
                if not line:
                    continue
                dir_only = line.endswith("/")
                if dir_only:
                    line = line.rstrip("/")
                if not line:
                    continue
                anchored = line.startswith("/") or ("/" in line)
                if line.startswith("/"):
                    line = line.lstrip("/")
                if not line:
                    continue
                rules.append(
                    _GitignoreRule(
                        base_prefix=base_prefix,
                        regex=_compile_gitignore_glob(line),
                        negated=negated,
                        dir_only=dir_only,
                        anchored=anchored,
                    )
                )

        # Optional .git/info/exclude rules at repo root (if regular file inside root)
        git_dir = resolved_root / ".git"
        if git_dir.is_dir() and not git_dir.is_symlink():
            exclude_file = git_dir / "info" / "exclude"
            if exclude_file.exists() or exclude_file.is_symlink():
                _parse_ignore_file(exclude_file, "")

        # Walk directory tree shallowest-first without following symlinks
        def _on_walk_error(_err: OSError) -> None:
            raise PluginAccessError(
                "Unable to inspect repository directory",
                status=HTTPStatus.FORBIDDEN,
            )

        for cur_root, dirs, files in os.walk(
            resolved_root,
            topdown=True,
            followlinks=False,
            onerror=_on_walk_error,
        ):
            cur_p = Path(cur_root)
            dirs[:] = sorted(d for d in dirs if d not in skip_dirs and not (cur_p / d).is_symlink())
            if ".gitignore" in files:
                rel_dir = cur_p.relative_to(resolved_root)
                base_prefix = "" if str(rel_dir) == "." else rel_dir.as_posix()
                _parse_ignore_file(cur_p / ".gitignore", base_prefix)

        return cls(tuple(rules))

    def _matches_single(self, cand_path: str, *, is_dir: bool) -> bool:
        ignored = False
        for rule in self._rules:
            if rule.dir_only and not is_dir:
                continue
            if rule.base_prefix:
                prefix_slash = rule.base_prefix + "/"
                if not cand_path.startswith(prefix_slash):
                    continue
                sub_path = cand_path[len(prefix_slash) :]
            else:
                sub_path = cand_path
            if not sub_path:
                continue
            target = sub_path if rule.anchored else posixpath.basename(sub_path)
            if rule.regex.match(target) is not None:
                ignored = not rule.negated
        return ignored

    def is_ignored(self, rel_path: str, *, is_dir: bool = False) -> bool:
        cleaned = rel_path.replace("\\", "/").strip("/")
        if not cleaned:
            return False
        parts = [seg for seg in cleaned.split("/") if seg and seg != "."]
        if not parts:
            return False
        # Evaluate ancestor directories first: once a parent directory is ignored,
        # git does not descend into it.
        for idx in range(len(parts) - 1):
            ancestor = "/".join(parts[: idx + 1])
            if self._matches_single(ancestor, is_dir=True):
                return True
        return self._matches_single("/".join(parts), is_dir=is_dir)


def _sanitize_graph_fixture(
    graph_doc: dict[str, Any],
    *,
    core_prefix: str,
    gitignore: _GitignoreMatcher,
) -> dict[str, Any]:
    """Prune gitignored and sensitive-secret nodes/edges from an extracted fdu.graph/1 slice."""
    raw_nodes = graph_doc.get("nodes")
    if not isinstance(raw_nodes, list):
        return graph_doc
    nodes: list[dict[str, Any]] = [
        cast(dict[str, Any], n) for n in cast(list[Any], raw_nodes) if isinstance(n, dict)
    ]

    def _to_repo_rel(node_path: str) -> str:
        clean = node_path.strip("/")
        if not core_prefix:
            return clean
        return f"{core_prefix}/{clean}" if clean else core_prefix

    dir_by_key: dict[str, dict[str, Any]] = {}
    removed_keys: set[str] = set()
    removed_file_nodes: list[dict[str, Any]] = []

    for node in nodes:
        kind = node.get("kind")
        key = str(node.get("key", ""))
        node_path = str(node.get("path", ""))
        if kind == "dir":
            dir_by_key[key] = node
            if node_path:
                repo_rel = _to_repo_rel(node_path)
                if _is_sensitive_secret_path(repo_rel) or gitignore.is_ignored(
                    repo_rel, is_dir=True
                ):
                    removed_keys.add(key)
        elif kind == "file":
            repo_rel = _to_repo_rel(node_path)
            if _is_sensitive_secret_path(repo_rel) or gitignore.is_ignored(repo_rel, is_dir=False):
                removed_keys.add(key)
                removed_file_nodes.append(node)

    if not removed_keys:
        return graph_doc

    # Fixed-point propagation to remove all entities / child nodes owned by removed files/dirs
    changed = True
    while changed:
        changed = False
        for node in nodes:
            key = str(node.get("key", ""))
            if key in removed_keys:
                continue
            parent = node.get("parent")
            if isinstance(parent, str) and parent in removed_keys:
                removed_keys.add(key)
                if node.get("kind") == "file":
                    removed_file_nodes.append(node)
                changed = True

    # Roll back metrics for removed file nodes from surviving ancestor directory nodes
    seen_removed_files: set[str] = set()
    for fnode in removed_file_nodes:
        fkey = str(fnode.get("key", ""))
        if fkey in seen_removed_files:
            continue
        seen_removed_files.add(fkey)
        fbytes = int(fnode.get("bytes", 0) or 0)
        raw_metrics = fnode.get("metrics")
        metrics: dict[str, Any] = (
            cast(dict[str, Any], raw_metrics) if isinstance(raw_metrics, dict) else {}
        )
        code_l = int(metrics.get("code_lines", 0) or 0)
        comm_l = int(metrics.get("comment_lines", 0) or 0)
        blank_l = int(metrics.get("blank_lines", 0) or 0)
        ent_c = int(metrics.get("entities", 0) or 0)

        cur_parent = fnode.get("parent")
        while isinstance(cur_parent, str) and cur_parent in dir_by_key:
            dnode = dir_by_key[cur_parent]
            dnode["bytes"] = max(0, int(dnode.get("bytes", 0) or 0) - fbytes)
            raw_dm = dnode.get("metrics")
            if isinstance(raw_dm, dict):
                dm = cast(dict[str, Any], raw_dm)
                dm["code_lines"] = max(0, int(dm.get("code_lines", 0) or 0) - code_l)
                dm["comment_lines"] = max(0, int(dm.get("comment_lines", 0) or 0) - comm_l)
                dm["blank_lines"] = max(0, int(dm.get("blank_lines", 0) or 0) - blank_l)
                dm["files"] = max(0, int(dm.get("files", 0) or 0) - 1)
                dm["entities"] = max(0, int(dm.get("entities", 0) or 0) - ent_c)
            cur_parent = dnode.get("parent")

    kept_nodes = [n for n in nodes if str(n.get("key", "")) not in removed_keys]

    raw_edges = graph_doc.get("edges")
    kept_edges: list[dict[str, Any]] = []
    if isinstance(raw_edges, list):
        for raw_edge in cast(list[Any], raw_edges):
            if not isinstance(raw_edge, dict):
                continue
            edge = cast(dict[str, Any], raw_edge)
            src = edge.get("from")
            tgt = edge.get("to")
            if (isinstance(src, str) and src in removed_keys) or (
                isinstance(tgt, str) and tgt in removed_keys
            ):
                continue
            kept_edges.append(edge)

    graph_doc["nodes"] = kept_nodes
    graph_doc["edges"] = kept_edges
    raw_summary = graph_doc.get("summary")
    if isinstance(raw_summary, dict):
        summary = cast(dict[str, Any], raw_summary)
        summary["nodes"] = len(kept_nodes)
        summary["edges"] = len(kept_edges)
    return graph_doc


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


def _validate_contained_regular_file(
    candidate: Path,
    base_dir: Path,
    *,
    label: str,
) -> Path:
    """Verify ``candidate`` is a non-symlink regular file strictly contained within ``base_dir``."""
    if candidate.is_symlink():
        raise ValueError(f"{label} must not be a symlink: {candidate.name}")
    if not candidate.exists() or not candidate.is_file():
        raise FileNotFoundError(f"{label} not found: {candidate.name}")
    resolved_base = base_dir.resolve(strict=True)
    resolved_file = candidate.resolve(strict=True)
    if not resolved_file.is_relative_to(resolved_base):
        raise ValueError(f"{label} resolves outside allowed directory: {candidate.name}")
    return resolved_file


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


def _canonicalize_indexed_path(raw: str) -> str | None:
    """Normalize an indexed dataset path; return None for any unsafe or .git path."""
    if not raw or "\x00" in raw or "\\" in raw or raw.startswith("/"):
        return None
    if len(raw) >= 2 and raw[1] == ":":
        return None
    cleaned = raw[2:] if raw.startswith("./") else raw
    try:
        canonical, _parts = serve._validate_and_split_rel_path(cleaned)
    except serve._HttpError:
        return None
    return canonical


def _collect_atlas_allowed_and_synthetic(
    dataset: dict[str, Any],
) -> tuple[frozenset[str], Mapping[str, bytes]]:
    """Extract allowed real repo paths and synthesized lean: file bodies from an atlas snapshot."""
    allowed: set[str] = set()
    for ds_key in ("fdu_full", "fdu_crates"):
        raw_ds = dataset.get(ds_key)
        if not isinstance(raw_ds, dict):
            continue
        ds = cast(dict[str, Any], raw_ds)
        raw_files = ds.get("files")
        if not isinstance(raw_files, list):
            continue
        for raw_entry in cast(list[Any], raw_files):
            if not isinstance(raw_entry, dict):
                continue
            entry = cast(dict[str, Any], raw_entry)
            raw_ck = entry.get("ck")
            raw_p = entry.get("p")
            candidate: Any = raw_ck if isinstance(raw_ck, str) and raw_ck else raw_p
            if isinstance(candidate, str):
                canonical = _canonicalize_indexed_path(candidate)
                if canonical is not None:
                    allowed.add(canonical)

    synthetic: dict[str, bytes] = {}
    raw_lean_ds = dataset.get("lean_full")
    if isinstance(raw_lean_ds, dict):
        lean_ds = cast(dict[str, Any], raw_lean_ds)
        raw_lean_files = lean_ds.get("files")
        if isinstance(raw_lean_files, list):
            for raw_entry in cast(list[Any], raw_lean_files):
                if not isinstance(raw_entry, dict):
                    continue
                entry = cast(dict[str, Any], raw_entry)
                ck = entry.get("ck")
                if not isinstance(ck, str) or not ck.startswith("lean:"):
                    raw_p = entry.get("p")
                    if isinstance(raw_p, str) and raw_p:
                        ck = f"lean:{raw_p}"
                    else:
                        continue
                if ck not in synthetic:
                    synthetic[ck] = atlas_data._synthesize_lean_full_text(entry).encode("utf-8")

    return frozenset(allowed), MappingProxyType(synthetic)


def _resolve_root_directory(root_dir: Path) -> Path:
    """Resolve ``root_dir`` strictly and raise path-redacted errors on failure."""
    try:
        resolved_root = root_dir.resolve(strict=True)
    except FileNotFoundError:
        raise FileNotFoundError("Target directory does not exist") from None
    except PermissionError:
        raise PluginAccessError("Permission denied", status=HTTPStatus.FORBIDDEN) from None
    except OSError:
        raise PluginAccessError(
            "Target directory is unavailable",
            status=HTTPStatus.FORBIDDEN,
        ) from None

    if not resolved_root.is_dir():
        raise NotADirectoryError("Target path is not a directory")
    return resolved_root


def build_directory_atlas_state(
    root_dir: Path,
    *,
    use_fdu: bool = True,
) -> AtlasDirectoryState:
    """Build both the client-facing atlas payload and server-side access tables.

    All intermediate ``fdu.graph/1`` JSON fixtures live inside an ephemeral
    ``TemporaryDirectory`` so ``root_dir`` is never modified. Before ``atlas_data.build_all``
    runs, both extracted slices are filtered fail-closed against ``.gitignore`` rules and
    sensitive secret patterns (``.env``, ``.env.*``, ``*.pem``, ``*.key``, ``secrets/``,
    ``.git``), preventing secrets from leaking into ``allowed_files``, ``datasets``, or
    extracted ``lead`` excerpts even when ``use_fdu=False`` or native ``fdu`` falls back.
    """
    resolved_root = _resolve_root_directory(root_dir)
    gitignore = _GitignoreMatcher.from_root(resolved_root)

    crates_dir = resolved_root / "crates"
    src_dir = resolved_root / "src"
    if crates_dir.is_dir() and not crates_dir.is_symlink():
        core_prefix = "crates"
    elif src_dir.is_dir() and not src_dir.is_symlink():
        core_prefix = "src"
    else:
        core_prefix = ""

    try:
        with tempfile.TemporaryDirectory(prefix="vizz-mb-atlas-") as tmp:
            fixtures_dir = Path(tmp)
            (slice_m, m_path), (slice_l, l_path) = extract_fdu_graph.extract_all(
                repo_root=resolved_root,
                out_dir=fixtures_dir,
                use_fdu=use_fdu,
            )
            clean_m = _sanitize_graph_fixture(
                slice_m,
                core_prefix=core_prefix,
                gitignore=gitignore,
            )
            clean_l = _sanitize_graph_fixture(
                slice_l,
                core_prefix="",
                gitignore=gitignore,
            )
            extract_fdu_graph.write_text_atomic(
                m_path,
                json.dumps(clean_m, separators=(",", ":")) + "\n",
                encoding="utf-8",
            )
            extract_fdu_graph.write_text_atomic(
                l_path,
                json.dumps(clean_l, separators=(",", ":")) + "\n",
                encoding="utf-8",
            )
            datasets = atlas_data.build_all(
                fixtures_dir=fixtures_dir,
                repo_root=resolved_root,
            )
    except PluginAccessError:
        raise
    except PermissionError:
        raise PluginAccessError(
            "Permission denied while indexing directory",
            status=HTTPStatus.FORBIDDEN,
        ) from None
    except OSError:
        raise PluginAccessError(
            "Unable to index target directory",
            status=HTTPStatus.FORBIDDEN,
        ) from None

    allowed_files, synthetic_files = _collect_atlas_allowed_and_synthetic(datasets)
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

    # Client-facing JSON intentionally omits server-side allowlist/synthetic tables.
    payload: dict[str, Any] = {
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
    }

    return {
        "root_dir": resolved_root,
        "payload": payload,
        "allowed_files": allowed_files,
        "synthetic_files": synthetic_files,
    }


def build_directory_atlas_payload(
    root_dir: Path,
    *,
    use_fdu: bool = True,
) -> dict[str, Any]:
    """Extract and build a JSON-serializable metabrowser atlas payload for ``root_dir``.

    Server-side allowlists and synthetic ``lean:`` content remain excluded from the
    returned client payload; use ``build_directory_atlas_state`` or
    ``AtlasSidekickSession`` to retain them server-side for file reads.
    """
    return build_directory_atlas_state(root_dir, use_fdu=use_fdu)["payload"]


def _resolve_deps_root_directory(root_dir: Path) -> Path:
    """Resolve ``root_dir`` strictly and raise path-redacted ``PluginAccessError`` on failure."""
    raw_root = cast(object, root_dir)
    if not isinstance(raw_root, Path):
        raise PluginAccessError(
            "Invalid target directory",
            status=HTTPStatus.BAD_REQUEST,
        )
    try:
        resolved_root = raw_root.resolve(strict=True)
    except FileNotFoundError:
        raise PluginAccessError(
            "Target directory does not exist",
            status=HTTPStatus.NOT_FOUND,
        ) from None
    except PermissionError:
        raise PluginAccessError(
            "Permission denied",
            status=HTTPStatus.FORBIDDEN,
        ) from None
    except OSError:
        raise PluginAccessError(
            "Target directory is unavailable",
            status=HTTPStatus.FORBIDDEN,
        ) from None

    if not resolved_root.is_dir():
        raise PluginAccessError(
            "Target path is not a directory",
            status=HTTPStatus.BAD_REQUEST,
        )
    return resolved_root


def _sanitize_deps_warning(
    message: str,
    *,
    root_dir: Path,
    resolved_root: Path,
    cache_dir: Path | None,
) -> str:
    """Strip host-specific absolute filesystem paths from a dependency warning string."""
    replacements: list[tuple[str, str]] = []
    for base in (resolved_root, root_dir):
        base_str = str(base)
        base_posix = base.as_posix().rstrip("/")
        if base_str and base_str != os.sep:
            replacements.append((base_str.rstrip(os.sep) + os.sep, ""))
            replacements.append((base_str, "<root>"))
        if base_posix and base_posix != "/":
            replacements.append((base_posix + "/", ""))
            replacements.append((base_posix, "<root>"))

    effective_cache: Path | None = cache_dir
    if effective_cache is None:
        try:
            effective_cache = deps.default_cache_dir(None)
        except (OSError, RuntimeError):
            effective_cache = None

    if effective_cache is not None:
        cache_candidates: list[Path] = [effective_cache]
        try:
            cache_candidates.insert(0, effective_cache.expanduser().resolve())
        except OSError:
            cache_candidates.insert(0, effective_cache.expanduser())
        for cbase in cache_candidates:
            c_str = str(cbase)
            c_posix = cbase.as_posix().rstrip("/")
            if c_str and c_str != os.sep:
                replacements.append((c_str.rstrip(os.sep) + os.sep, "<cache>/"))
                replacements.append((c_str, "<cache>"))
            if c_posix and c_posix != "/":
                replacements.append((c_posix + "/", "<cache>/"))
                replacements.append((c_posix, "<cache>"))

    seen_patterns: set[str] = set()
    ordered: list[tuple[str, str]] = []
    for needle, repl in sorted(replacements, key=lambda pair: len(pair[0]), reverse=True):
        if needle and needle not in seen_patterns:
            seen_patterns.add(needle)
            ordered.append((needle, repl))

    sanitized = message
    for needle, repl in ordered:
        sanitized = sanitized.replace(needle, repl)
    sanitized = _ABS_POSIX_PATH_RE.sub("<path>", sanitized)
    return _ABS_WIN_PATH_RE.sub("<path>", sanitized)


def _sanitize_deps_payload(
    payload: dict[str, Any],
    *,
    root_dir: Path,
    resolved_root: Path,
    cache_dir: Path | None,
) -> dict[str, Any]:
    """Sanitize all warning lists in a ``vizz.deps/1`` payload against host path leakage."""

    def _clean_list(raw: Any) -> list[str]:
        if not isinstance(raw, list):
            return []
        return [
            _sanitize_deps_warning(
                str(item),
                root_dir=root_dir,
                resolved_root=resolved_root,
                cache_dir=cache_dir,
            )
            for item in cast(list[Any], raw)
        ]

    if "warnings" in payload and isinstance(payload["warnings"], list):
        payload["warnings"] = _clean_list(payload["warnings"])

    raw_metrics = payload.get("metrics")
    if isinstance(raw_metrics, dict):
        metrics = cast(dict[str, Any], raw_metrics)
        raw_enrich = metrics.get("enrichmentStats")
        if isinstance(raw_enrich, dict):
            enrich = cast(dict[str, Any], raw_enrich)
            if isinstance(enrich.get("warnings"), list):
                enrich["warnings"] = _clean_list(enrich["warnings"])
            raw_t2 = enrich.get("tier2")
            if isinstance(raw_t2, dict):
                t2 = cast(dict[str, Any], raw_t2)
                if isinstance(t2.get("warnings"), list):
                    t2["warnings"] = _clean_list(t2["warnings"])
        raw_t2_top = metrics.get("tier2Stats")
        if isinstance(raw_t2_top, dict):
            t2_top = cast(dict[str, Any], raw_t2_top)
            if isinstance(t2_top.get("warnings"), list):
                t2_top["warnings"] = _clean_list(t2_top["warnings"])

    return payload


def build_directory_deps_payload(
    root_dir: Path,
    *,
    cache_dir: Path | None = None,
    cool_off_days: int = 14,
) -> dict[str, Any]:
    """Extract a strictly offline ``vizz.deps/1`` dependency payload for ``root_dir``.

    Enforces ``offline=True``, ``use_cargo_metadata=False``, and ``use_local_git=False``
    so MetaBrowser's sidekick makes zero network requests and invokes zero subprocesses,
    and sanitizes all warning strings so host-specific absolute paths are never leaked.
    """
    resolved_root = _resolve_deps_root_directory(root_dir)

    raw_cool_off = cast(object, cool_off_days)
    if isinstance(raw_cool_off, bool) or not isinstance(raw_cool_off, int) or raw_cool_off < 0:
        raise PluginAccessError(
            "Invalid cool-off window",
            status=HTTPStatus.BAD_REQUEST,
        )

    if cache_dir is not None and not isinstance(cast(object, cache_dir), Path):
        raise PluginAccessError(
            "Invalid cache directory",
            status=HTTPStatus.BAD_REQUEST,
        )

    try:
        effective_cache_dir: Path | None = deps.default_cache_dir(cache_dir)
    except (OSError, RuntimeError):
        effective_cache_dir = cache_dir

    options = DepsOptions(
        offline=True,
        cache_dir=cache_dir,
        cool_off_days=raw_cool_off,
        use_cargo_metadata=False,
        use_local_git=False,
    )
    try:
        graph = deps.extract_deps(resolved_root, options=options)
    except PluginAccessError:
        raise
    except PermissionError:
        raise PluginAccessError(
            "Permission denied while extracting dependencies",
            status=HTTPStatus.FORBIDDEN,
        ) from None
    except FileNotFoundError:
        raise PluginAccessError(
            "Target directory does not exist",
            status=HTTPStatus.NOT_FOUND,
        ) from None
    except NotADirectoryError:
        raise PluginAccessError(
            "Target path is not a directory",
            status=HTTPStatus.BAD_REQUEST,
        ) from None
    except (RecursionError, NotImplementedError):
        raise PluginAccessError(
            "Unable to parse dependency graph",
            status=HTTPStatus.BAD_REQUEST,
        ) from None
    except (OSError, ValueError):
        raise PluginAccessError(
            "Unable to extract dependency graph",
            status=HTTPStatus.FORBIDDEN,
        ) from None

    payload = graph.to_dict()
    return _sanitize_deps_payload(
        payload,
        root_dir=root_dir,
        resolved_root=resolved_root,
        cache_dir=effective_cache_dir,
    )


def _open_repo_file_fallback(
    repo_root: Path,
    parts: tuple[str, ...],
    *,
    max_bytes: int,
) -> int:
    """Non-POSIX containment + O_NOFOLLOW open enforcing caller-specified ``max_bytes``."""
    try:
        root_resolved = repo_root.resolve(strict=True)
    except PermissionError:
        raise PluginAccessError("Permission denied", status=HTTPStatus.FORBIDDEN) from None
    except OSError:
        raise PluginAccessError(
            "Repository root unavailable", status=HTTPStatus.FORBIDDEN
        ) from None

    cur = root_resolved
    for part in parts:
        cur = cur / part
        try:
            if cur.is_symlink():
                raise PluginAccessError("Symlinks are not permitted", status=HTTPStatus.FORBIDDEN)
        except PluginAccessError:
            raise
        except PermissionError:
            raise PluginAccessError("Permission denied", status=HTTPStatus.FORBIDDEN) from None
        except OSError:
            raise PluginAccessError("File not found", status=HTTPStatus.NOT_FOUND) from None

    try:
        resolved = cur.resolve(strict=True)
    except FileNotFoundError:
        raise PluginAccessError("File not found", status=HTTPStatus.NOT_FOUND) from None
    except PermissionError:
        raise PluginAccessError("Permission denied", status=HTTPStatus.FORBIDDEN) from None
    except OSError:
        raise PluginAccessError("File not found", status=HTTPStatus.NOT_FOUND) from None

    if not resolved.is_relative_to(root_resolved):
        raise PluginAccessError("Path is outside repository root", status=HTTPStatus.FORBIDDEN)

    try:
        st = os.lstat(resolved)
    except FileNotFoundError:
        raise PluginAccessError("File not found", status=HTTPStatus.NOT_FOUND) from None
    except PermissionError:
        raise PluginAccessError("Permission denied", status=HTTPStatus.FORBIDDEN) from None
    except OSError:
        raise PluginAccessError("File not found", status=HTTPStatus.NOT_FOUND) from None

    if stat.S_ISLNK(st.st_mode):
        raise PluginAccessError("Symlinks are not permitted", status=HTTPStatus.FORBIDDEN)
    if not stat.S_ISREG(st.st_mode):
        raise PluginAccessError("Only regular files may be served", status=HTTPStatus.FORBIDDEN)
    if st.st_size > max_bytes:
        raise PluginAccessError(
            f"File exceeds maximum size of {max_bytes} bytes",
            status=HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
        )

    open_flags = (
        os.O_RDONLY
        | getattr(os, "O_NOFOLLOW", 0)
        | getattr(os, "O_NONBLOCK", 0)
        | getattr(os, "O_BINARY", 0)
    )
    try:
        return os.open(resolved, open_flags)
    except FileNotFoundError:
        raise PluginAccessError("File not found", status=HTTPStatus.NOT_FOUND) from None
    except PermissionError:
        raise PluginAccessError("Permission denied", status=HTTPStatus.FORBIDDEN) from None
    except OSError as exc:
        if exc.errno == errno.ELOOP:
            raise PluginAccessError(
                "Symlinks are not permitted", status=HTTPStatus.FORBIDDEN
            ) from None
        if exc.errno in (errno.EACCES, errno.EPERM):
            raise PluginAccessError("Permission denied", status=HTTPStatus.FORBIDDEN) from None
        raise PluginAccessError("Unable to open file", status=HTTPStatus.FORBIDDEN) from None


def _decode_bounded_utf8(raw: bytes, *, max_bytes: int) -> str:
    """Reject binary NUL bytes and enforce ``max_bytes`` before and after UTF-8 decoding."""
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


def read_plugin_file(
    root_dir: Path,
    rel_path: str,
    *,
    allowed_files: frozenset[str],
    synthetic_files: Mapping[str, bytes] | None = None,
    max_bytes: int = DEFAULT_MAX_FILE_BYTES,
) -> str:
    """Safely read an indexed UTF-8 text file or synthesized ``lean:`` content entry.

    Reuses ``vizz.serve`` path canonicalization and TOCTOU-free ``dir_fd`` + ``O_NOFOLLOW``
    opening semantics (with symmetric ``max_bytes`` enforcement on non-POSIX hosts),
    rejecting ``.git``, traversal, absolutes, symlinks, unindexed files, non-regular
    files, binary NUL bytes, and files exceeding ``max_bytes``.
    """
    raw_limit = cast(object, max_bytes)
    if isinstance(raw_limit, bool) or not isinstance(raw_limit, int) or raw_limit <= 0:
        raise PluginAccessError(
            "Invalid maximum byte limit",
            status=HTTPStatus.BAD_REQUEST,
        )
    limit = raw_limit

    raw_rel = cast(object, rel_path)
    if not isinstance(raw_rel, str):
        raise PluginAccessError(
            "Invalid or empty file path",
            status=HTTPStatus.BAD_REQUEST,
        )
    req_path = raw_rel

    try:
        resolved_root = root_dir.resolve(strict=True)
    except PermissionError:
        raise PluginAccessError("Permission denied", status=HTTPStatus.FORBIDDEN) from None
    except OSError:
        raise PluginAccessError(
            "Repository root unavailable", status=HTTPStatus.FORBIDDEN
        ) from None

    if not resolved_root.is_dir():
        raise PluginAccessError("Repository root unavailable", status=HTTPStatus.FORBIDDEN)

    if req_path.startswith("lean:"):
        if "\x00" in req_path or len(req_path) <= len("lean:"):
            raise PluginAccessError("Invalid or empty file path", status=HTTPStatus.BAD_REQUEST)
        synth_bytes = synthetic_files.get(req_path) if synthetic_files is not None else None
        if synth_bytes is None:
            raise PluginAccessError(
                "File is not in the indexed allowlist",
                status=HTTPStatus.FORBIDDEN,
            )
        return _decode_bounded_utf8(synth_bytes, max_bytes=limit)

    try:
        canonical_rel, parts = serve._validate_and_split_rel_path(req_path)
    except serve._HttpError as exc:
        raise PluginAccessError(exc.message, status=exc.status) from None

    if canonical_rel not in allowed_files:
        raise PluginAccessError(
            "File is not in the indexed allowlist",
            status=HTTPStatus.FORBIDDEN,
        )

    if serve._SUPPORTS_POSIX_DIR_FD:
        try:
            fd = serve._open_repo_file_posix(resolved_root, parts)
        except serve._HttpError as exc:
            raise PluginAccessError(exc.message, status=exc.status) from None
    else:
        fd = _open_repo_file_fallback(resolved_root, parts, max_bytes=limit)

    try:
        fst = os.fstat(fd)
    except OSError:
        os.close(fd)
        raise PluginAccessError("Unable to inspect file", status=HTTPStatus.FORBIDDEN) from None

    if not stat.S_ISREG(fst.st_mode):
        os.close(fd)
        raise PluginAccessError("Only regular files may be served", status=HTTPStatus.FORBIDDEN)
    if fst.st_size > limit:
        os.close(fd)
        raise PluginAccessError(
            f"File exceeds maximum size of {limit} bytes",
            status=HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
        )

    try:
        fh = os.fdopen(fd, "rb")
    except Exception:
        os.close(fd)
        raise

    with fh:
        try:
            raw = fh.read(limit + 1)
        except PermissionError:
            raise PluginAccessError("Permission denied", status=HTTPStatus.FORBIDDEN) from None
        except OSError:
            raise PluginAccessError("Unable to read file", status=HTTPStatus.FORBIDDEN) from None

    return _decode_bounded_utf8(raw, max_bytes=limit)


class AtlasSidekickSession:
    """Thread-safe server-side session holding indexed allowlists and ``lean:`` bodies.

    Host ``[[data_hook]]`` routes call ``handle_dataset_request`` and
    ``handle_file_request`` against a session so client JSON never carries or supplies
    trust-boundary allowlists.
    """

    def __init__(self, *, max_roots: int = _DEFAULT_SESSION_MAX_ROOTS) -> None:
        raw_max_roots = cast(object, max_roots)
        if (
            isinstance(raw_max_roots, bool)
            or not isinstance(raw_max_roots, int)
            or raw_max_roots <= 0
        ):
            raise ValueError("max_roots must be a positive integer")
        self._max_roots = raw_max_roots
        self._lock = threading.Lock()
        self._states: OrderedDict[tuple[Path, bool], AtlasDirectoryState] = OrderedDict()

    def get_state(
        self,
        root_dir: Path,
        *,
        use_fdu: bool = True,
        refresh: bool = False,
    ) -> AtlasDirectoryState:
        """Return cached or freshly indexed server-side state for ``root_dir``."""
        resolved_root = _resolve_root_directory(root_dir)
        key = (resolved_root, bool(use_fdu))
        if not refresh:
            with self._lock:
                cached = self._states.get(key)
                if cached is not None:
                    self._states.move_to_end(key)
                    return cached

        state = build_directory_atlas_state(resolved_root, use_fdu=bool(use_fdu))
        with self._lock:
            self._states[key] = state
            self._states.move_to_end(key)
            while len(self._states) > self._max_roots:
                self._states.popitem(last=False)
        return state

    def handle_dataset_request(
        self,
        root_dir: Path,
        *,
        use_fdu: bool = True,
        refresh: bool = False,
    ) -> dict[str, Any]:
        """Handle ``GET dataset`` and cache server-side allowlists/synthetic files."""
        return self.get_state(root_dir, use_fdu=use_fdu, refresh=refresh)["payload"]

    def handle_file_request(
        self,
        root_dir: Path,
        rel_path: str,
        *,
        use_fdu: bool = True,
        max_bytes: int = DEFAULT_MAX_FILE_BYTES,
    ) -> str:
        """Handle ``GET file`` using only server-side indexed allowlists and ``lean:`` data."""
        state = self.get_state(root_dir, use_fdu=use_fdu, refresh=False)
        return read_plugin_file(
            state["root_dir"],
            rel_path,
            allowed_files=state["allowed_files"],
            synthetic_files=state["synthetic_files"],
            max_bytes=max_bytes,
        )

    def clear(self) -> None:
        """Drop all cached server-side directory snapshots."""
        with self._lock:
            self._states.clear()


_DEFAULT_SESSION = AtlasSidekickSession()


def handle_dataset_request(
    root_dir: Path,
    *,
    use_fdu: bool = True,
    refresh: bool = False,
    session: AtlasSidekickSession | None = None,
) -> dict[str, Any]:
    """``[[data_hook]]`` entrypoint for ``route = "dataset"``."""
    active_session = session if session is not None else _DEFAULT_SESSION
    return active_session.handle_dataset_request(
        root_dir,
        use_fdu=use_fdu,
        refresh=refresh,
    )


def handle_file_request(
    root_dir: Path,
    rel_path: str,
    *,
    use_fdu: bool = True,
    max_bytes: int = DEFAULT_MAX_FILE_BYTES,
    session: AtlasSidekickSession | None = None,
) -> str:
    """``[[data_hook]]`` entrypoint for ``route = "file"``."""
    active_session = session if session is not None else _DEFAULT_SESSION
    return active_session.handle_file_request(
        root_dir,
        rel_path,
        use_fdu=use_fdu,
        max_bytes=max_bytes,
    )


def handle_deps_request(
    root_dir: Path,
    *,
    cache_dir: Path | None = None,
    cool_off_days: int = 14,
) -> dict[str, Any]:
    """``[[data_hook]]`` entrypoint for ``route = "deps"``."""
    return build_directory_deps_payload(
        root_dir,
        cache_dir=cache_dir,
        cool_off_days=cool_off_days,
    )


def manifest_assets(plugin_dir: Path) -> list[str]:
    """Parse ``plugin.toml`` and return validated flat external asset filenames.

    Validates that ``plugin.toml``, required ``entry``, and optional ``styles`` are
    regular, non-symlinked files contained inside ``plugin_dir``, and that all entries
    in ``extra_scripts`` (and optional ``extra_styles``) are unique flat filenames
    containing no slashes, traversal segments, or leading dots.
    """
    resolved_plugin_dir = plugin_dir.resolve(strict=True)
    manifest_path = plugin_dir / "plugin.toml"
    validated_manifest = _validate_contained_regular_file(
        manifest_path,
        resolved_plugin_dir,
        label="Plugin manifest",
    )

    parsed = tomllib.loads(validated_manifest.read_text(encoding="utf-8"))
    raw_plugin = parsed.get("plugin")
    if not isinstance(raw_plugin, dict):
        raise TypeError("plugin.toml must contain a [plugin] table")
    plugin_tbl = cast(dict[str, Any], raw_plugin)

    if "entry" not in plugin_tbl:
        raise ValueError("plugin.toml [plugin] table must declare 'entry'")

    for local_field in ("entry", "styles"):
        if local_field in plugin_tbl:
            local_name = _validate_flat_asset_name(plugin_tbl[local_field], local_field)
            _validate_contained_regular_file(
                plugin_dir / local_name,
                resolved_plugin_dir,
                label=f"Declared plugin {local_field} asset",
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
    """Verify every external asset declared in ``plugin.toml`` is a non-symlink file inside ``assets_dir``."""
    base_assets_dir = assets_dir if assets_dir is not None else web_dir()
    resolved_assets = base_assets_dir.resolve(strict=True)
    found: list[Path] = []
    missing: list[str] = []
    for name in manifest_assets(plugin_dir):
        candidate = base_assets_dir / name
        if candidate.is_symlink():
            raise ValueError(f"Declared plugin asset must not be a symlink: {name}")
        if not candidate.exists() or not candidate.is_file():
            missing.append(name)
            continue
        resolved_candidate = candidate.resolve(strict=True)
        if not resolved_candidate.is_relative_to(resolved_assets):
            raise ValueError(f"Declared plugin asset resolves outside web assets directory: {name}")
        found.append(resolved_candidate)
    if missing:
        raise FileNotFoundError(
            f"Missing declared plugin assets in web assets directory: {', '.join(missing)}"
        )
    return found
