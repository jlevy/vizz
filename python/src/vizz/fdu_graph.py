"""Native `fdu` (>=0.8.0) multi-language AST and metrics adapter.

Combines `fdu.report(..., IgnoredEntries.EXCLUDE, analysis=AnalysisOptions(analyze=Analysis.CODE))`
with pairwise-disjoint `fdu.prepare_graph()` + streaming `write_graph(..., format="jsonl",
include_structure=True)` batches to extract `.gitignore`-filtered files, Rust-computed line
metrics, native AST entities, and written dependency relationships across Rust, Python,
JavaScript/JSX, TypeScript/TSX, and Lean 4.
"""

from __future__ import annotations

import ast
import contextlib
import json
import os
import posixpath
import shutil
import sys
import tempfile
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, cast

import fdu

DEFAULT_SKIP_DIRS: frozenset[str] = frozenset(
    {
        ".git",
        "target",
        "node_modules",
        ".venv",
        ".pytest_cache",
        ".ruff_cache",
        "__pycache__",
        ".tbd",
        ".mypy_cache",
        ".cargo",
        "dist",
        "build",
        "code-viz-atlas",
        "graph-viz",
    }
)

NATIVE_STRUCTURE_EXTENSIONS: frozenset[str] = frozenset(
    {
        ".py",
        ".pyi",
        ".js",
        ".mjs",
        ".cjs",
        ".jsx",
        ".ts",
        ".mts",
        ".cts",
        ".tsx",
        ".rs",
        ".lean",
        ".hlean",
    }
)

NATIVE_STRUCTURE_LANGUAGES: frozenset[str] = frozenset(
    {
        "python",
        "javascript",
        "jsx",
        "typescript",
        "tsx",
        "rust",
        "lean",
    }
)

LANGUAGE_TO_PRODUCER: Mapping[str, str] = {
    "python": "fdu-ruff-python",
    "javascript": "fdu-oxc-js-ts",
    "jsx": "fdu-oxc-js-ts",
    "typescript": "fdu-oxc-js-ts",
    "tsx": "fdu-oxc-js-ts",
    "rust": "fdu-syn-rust",
    "lean": "fdu-lean",
}

_NATIVE_KIND_ALIASES: Mapping[str, str] = {
    "struct": "struct",
    "enum": "enum",
    "union": "union",
    "trait": "trait",
    "class": "class",
    "interface": "interface",
    "type_alias": "type_alias",
    "type": "type_alias",
    "impl": "impl",
    "namespace": "namespace",
    "module": "namespace",
    "mod": "namespace",
    "function": "function",
    "method": "method",
    "constructor": "constructor",
    "constant": "constant",
    "const": "constant",
    "field": "field",
    "macro": "macro",
}

_LEAN_FUNCTION_MODIFIER_KINDS: tuple[tuple[str, str], ...] = (
    ("theorem", "theorem"),
    ("lemma", "lemma"),
    ("axiom", "axiom"),
    ("constant", "constant"),
    ("opaque", "opaque"),
    ("def", "def"),
)


def default_max_file_bytes() -> int:
    """Return `fdu.ExtractionLimits().max_file_bytes` without hardcoding the upstream limit."""
    return int(fdu.ExtractionLimits().max_file_bytes)


def warn_stderr(message: str) -> None:
    """Write a warning line to stderr without raising `UnicodeEncodeError` under `LC_ALL=C`."""
    line = f"{message}\n"
    try:
        sys.stderr.write(line)
    except UnicodeEncodeError:
        enc = getattr(sys.stderr, "encoding", None) or "ascii"
        safe = line.encode(enc, errors="backslashreplace").decode(enc, errors="replace")
        sys.stderr.write(safe)


def decode_fs_text(raw: str) -> str:
    """Recover valid UTF-8 text from POSIX ASCII-locale surrogateescape paths."""
    try:
        raw.encode("utf-8")
        return raw
    except UnicodeEncodeError:
        return raw.encode("utf-8", errors="surrogateescape").decode("utf-8", errors="replace")


def _to_os_path_str(raw: str) -> str:
    """Convert a UTF-8 or surrogate-escaped path string into one accepted by `os.fsencode()`."""
    if os.name != "posix":
        return raw
    try:
        os.fsencode(raw)
        return raw
    except UnicodeEncodeError:
        return os.fsdecode(raw.encode("utf-8", errors="surrogateescape"))


def _to_os_path(path: Path | str) -> Path:
    raw = str(path)
    converted = _to_os_path_str(raw)
    return Path(converted) if converted != raw or not isinstance(path, Path) else path


def _join_os_rel(root_resolved: Path, rel_path: str) -> Path:
    if not rel_path:
        return root_resolved
    return root_resolved / _to_os_path_str(rel_path)


def _normalize_rel_path(raw: str, *, os_sep: str | None = None) -> str:
    """Normalize a relative path to POSIX `/` separators without stripping dotfile prefixes."""
    rel = decode_fs_text(raw)
    sep = os.sep if os_sep is None else os_sep
    if sep != "/":
        rel = rel.replace(sep, "/")
    while rel.startswith("./"):
        rel = rel[2:]
    rel = rel.lstrip("/")
    return "" if rel == "." else rel


def normalize_producer_id(producer_id: str) -> str:
    """Normalize an `fdu` producer identifier to carry the `fdu-` prefix."""
    cleaned = producer_id.strip()
    if not cleaned:
        return "fdu-native"
    return cleaned if cleaned.startswith("fdu-") else f"fdu-{cleaned}"


def map_native_entity_kind(
    native_kind: str,
    *,
    language: str = "",
    modifiers: Sequence[str] = (),
) -> str:
    """Map an `fdu.graph/1` native entity kind + Lean modifiers to a vizz entity kind."""
    lang = language.lower()
    kind_lower = native_kind.lower()
    if lang == "lean" and kind_lower == "function":
        mod_set = {m.lower() for m in modifiers}
        for mod_token, mapped in _LEAN_FUNCTION_MODIFIER_KINDS:
            if mod_token in mod_set:
                return mapped
        return "def"
    return _NATIVE_KIND_ALIASES.get(kind_lower, kind_lower)


@dataclass(frozen=True, slots=True)
class NativeProducer:
    """One native AST/structure producer reported by `fdu.prepare_graph()`."""

    id: str
    version: int
    languages: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class NativeFileRecord:
    """One non-ignored regular file admitted by `fdu.report()`."""

    rel_path: str
    path: Path
    bytes: int
    file_type: str | None = None
    family: str | None = None


@dataclass(frozen=True, slots=True)
class NativeFileMetrics:
    """Rust-computed line and byte metrics for one file from `fdu.report()`."""

    bytes: int
    physical_lines: int
    blank_lines: int
    nonblank_lines: int
    code_lines: int | None = None
    comment_lines: int | None = None
    code_blank_lines: int | None = None

    def line_counts(self) -> tuple[int, int, int]:
        """Return `(code_lines, comment_lines, blank_lines)` from Rust-computed totals."""
        if self.code_lines is not None:
            blank = self.code_blank_lines if self.code_blank_lines is not None else self.blank_lines
            return (self.code_lines, self.comment_lines or 0, blank)
        return (self.nonblank_lines, 0, self.blank_lines)


@dataclass(frozen=True, slots=True)
class NativeEntity:
    """One native AST declaration extracted by `fdu.prepare_graph()`."""

    native_key: str
    parent_native_key: str | None
    rel_path: str
    name: str
    native_kind: str
    entity_kind: str
    language: str
    producer: str
    line_start: int
    line_end: int
    byte_start: int | None = None
    byte_end: int | None = None
    modifiers: tuple[str, ...] = ()
    is_async: bool = False
    visibility: str | None = None


@dataclass(frozen=True, slots=True)
class NativeEdge:
    """One native written relationship (`imports`, `inherits`, `implements`) from `fdu`."""

    kind: str
    source_native_key: str
    source_rel_path: str
    target: str
    language: str
    producer: str
    byte_start: int | None = None
    byte_end: int | None = None


@dataclass(frozen=True, slots=True)
class FduNativeSnapshot:
    """Filtered, strictly `.gitignore`-respecting snapshot from `fdu` (>=0.8.0)."""

    root_dir: Path
    files: tuple[NativeFileRecord, ...]
    entities_by_path: dict[str, tuple[NativeEntity, ...]]
    edges_by_path: dict[str, tuple[NativeEdge, ...]]
    metrics_by_path: dict[str, NativeFileMetrics]
    producers: tuple[NativeProducer, ...]
    parse_error_files: int = 0
    capped_files: int = 0
    unsupported_files: int = 0
    io_error_files: int = 0
    admitted_files: int = 0
    file_outcomes: dict[str, str] = field(default_factory=dict)
    unreadable_dirs: tuple[str, ...] = ()
    walk_errors: tuple[str, ...] = ()
    complete: bool = True
    structure_available: bool = True
    report_errors_omitted: int = 0


@dataclass(frozen=True, slots=True)
class _BatchExportStats:
    admitted_files: int
    parse_error_files: int
    capped_files: int
    unsupported_files: int
    io_error_files: int
    complete: bool
    allowed_structured_seen: tuple[str, ...]
    disallowed_structured_seen: int


def _opt_int(value: object) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    return None


def _is_structured_filename(name: str) -> bool:
    suffix = posixpath.splitext(name.lower())[1]
    return suffix in NATIVE_STRUCTURE_EXTENSIONS


def _is_structure_candidate(rec: NativeFileRecord) -> bool:
    if rec.file_type in NATIVE_STRUCTURE_LANGUAGES:
        return True
    return _is_structured_filename(rec.rel_path)


def _resolve_non_symlink_file(root_resolved: Path, rel_path: Path) -> Path | None:
    """Verify `rel_path` stays strictly inside `root_resolved` with zero symlinks."""
    if rel_path.is_absolute():
        return None
    cur = root_resolved
    for part in rel_path.parts:
        if part in ("", "."):
            continue
        if part == ".." or "\x00" in part:
            return None
        cur = cur / _to_os_path_str(part)
        try:
            if cur.is_symlink():
                return None
        except (OSError, UnicodeEncodeError):
            return None
    try:
        resolved = cur.resolve(strict=True)
    except (OSError, UnicodeEncodeError):
        return None
    if not resolved.is_relative_to(root_resolved):
        return None
    try:
        if not resolved.is_file():
            return None
    except (OSError, UnicodeEncodeError):
        return None
    return resolved


def _is_real_dir_on_disk(root_resolved: Path, rel_path: str) -> bool:
    if not rel_path:
        return True
    target = _join_os_rel(root_resolved, rel_path)
    try:
        return not target.is_symlink() and target.is_dir()
    except (OSError, UnicodeEncodeError):
        return False


def _extract_row_metrics(row: fdu.FileRow) -> NativeFileMetrics:
    metrics = row.metrics
    measure = None
    if metrics is not None:
        measure = metrics.unignored if metrics.unignored is not None else metrics.all
    if measure is None:
        return NativeFileMetrics(
            bytes=row.bytes,
            physical_lines=0,
            blank_lines=0,
            nonblank_lines=0,
        )
    vals = measure.values
    return NativeFileMetrics(
        bytes=row.bytes,
        physical_lines=_opt_int(vals.get("physical_lines")) or 0,
        blank_lines=_opt_int(vals.get("blank_lines")) or 0,
        nonblank_lines=_opt_int(vals.get("nonblank_lines")) or 0,
        code_lines=_opt_int(vals.get("code_lines")),
        comment_lines=_opt_int(vals.get("comment_lines")),
        code_blank_lines=_opt_int(vals.get("code_blank_lines")),
    )


def _clean_classification(
    classification: fdu.FileClassification | None,
) -> tuple[str | None, str | None]:
    if classification is None:
        return None, None
    ft = classification.file_type
    fam = classification.family
    clean_ft = None if not ft or ft == "unknown" or ft.startswith("unknown:") else ft
    clean_fam = None if not fam or fam == "unknown" else fam
    return clean_ft, clean_fam


def _pack_disjoint_batches(rel_dirs: Sequence[str]) -> list[list[str]]:
    """Pack relative directory paths into the fewest pairwise-disjoint batches."""
    ordered = sorted(
        set(rel_dirs),
        key=lambda d: (0 if not d else d.count("/") + 1, d),
    )
    batches: list[list[str]] = []
    for cand in ordered:
        placed = False
        for batch in batches:
            if not any(existing == "" or cand.startswith(existing + "/") for existing in batch):
                batch.append(cand)
                placed = True
                break
        if not placed:
            batches.append([cand])
    return batches


def _plan_graph_roots(
    root_resolved: Path,
    structured_rel_paths: Sequence[str],
    skip_dirs: frozenset[str],
    *,
    allowed_paths: frozenset[str] | None = None,
    os_dir_map: Mapping[str, Path] | None = None,
) -> tuple[list[str], list[list[str]], list[str]]:
    """Partition directories covering `structured_rel_paths` into disjoint `prepare_graph` units.

    Implemented iteratively (no Python call-stack recursion) so arbitrarily deep directory
    trees match `fdu-core`'s unbounded traversal.

    Returns `(full_roots, shallow_batches, staged_files)` where:
      - `full_roots` are clean subtrees with no skipped/ignored/symlinked/unneeded child
        directories AND no disallowed structured files beneath them (safe for recursive
        `prepare_graph` in a single batch).
      - `shallow_batches` are pairwise-disjoint batches of directories that contain direct
        structured files alongside excluded child directories, with zero disallowed sibling
        structured files (scanned with `ScanOptions(max_depth=1)`).
      - `staged_files` are allowed structured file paths residing directly in a directory
        that also contains one or more ignored/disallowed structured files (staged into a
        clean temporary directory so ignored files can never poison `prepare_graph` limits or
        `parse_error_files`).
    """
    direct_files_by_dir: dict[str, list[str]] = defaultdict(list)
    ancestor_dirs: set[str] = set()
    children_in_ancestors: dict[str, set[str]] = defaultdict(set)

    for rel in structured_rel_paths:
        cur: str = posixpath.dirname(rel)
        direct_files_by_dir[cur].append(rel)
        while True:
            ancestor_dirs.add(cur)
            if not cur:
                break
            parent: str = posixpath.dirname(cur)
            children_in_ancestors[parent].add(cur)
            cur = parent

    allowed_set = frozenset(structured_rel_paths) if allowed_paths is None else allowed_paths
    clean_memo: dict[str, bool] = {}
    dirty_structured_dirs: set[str] = set()

    # Bottom-up deepest-first pass: every child in `ancestor_dirs` is evaluated before its parent.
    deepest_first = sorted(
        ancestor_dirs,
        key=lambda d: (-(d.count("/") + 1) if d else 0, d),
    )
    for rel_dir in deepest_first:
        abs_dir = (
            os_dir_map[rel_dir]
            if os_dir_map is not None and rel_dir in os_dir_map
            else _join_os_rel(root_resolved, rel_dir)
        )
        is_clean = True
        has_disallowed_structured = False
        try:
            with os.scandir(abs_dir) as it:
                for entry in it:
                    try:
                        is_sym = entry.is_symlink()
                        is_dir = entry.is_dir(follow_symlinks=False)
                    except OSError:
                        is_clean = False
                        continue
                    if is_sym:
                        # Any symlinked directory prevents safe whole-subtree recursion.
                        try:
                            if entry.is_dir(follow_symlinks=True):
                                is_clean = False
                        except OSError:
                            is_clean = False
                        continue
                    child_name = decode_fs_text(entry.name)
                    child_rel = posixpath.join(rel_dir, child_name) if rel_dir else child_name
                    if is_dir:
                        if (
                            child_name in skip_dirs
                            or child_name == ".git"
                            or child_rel not in ancestor_dirs
                            or not clean_memo.get(child_rel, False)
                        ):
                            is_clean = False
                    elif _is_structured_filename(child_name) and child_rel not in allowed_set:
                        has_disallowed_structured = True
                        is_clean = False
        except (OSError, UnicodeEncodeError):
            is_clean = False
        clean_memo[rel_dir] = is_clean
        if has_disallowed_structured:
            dirty_structured_dirs.add(rel_dir)

    # Top-down iterative collection pass using an explicit stack.
    full_roots: list[str] = []
    shallow_roots: list[str] = []
    staged_files: list[str] = []

    if "" in ancestor_dirs:
        stack: list[str] = [""]
        while stack:
            rel_dir = stack.pop()
            if clean_memo.get(rel_dir, False):
                full_roots.append(rel_dir)
                continue
            if rel_dir in direct_files_by_dir:
                if rel_dir in dirty_structured_dirs:
                    staged_files.extend(sorted(direct_files_by_dir[rel_dir]))
                else:
                    shallow_roots.append(rel_dir)
            for child_rel in sorted(children_in_ancestors.get(rel_dir, ()), reverse=True):
                stack.append(child_rel)

    full_roots.sort()
    staged_files.sort()
    return full_roots, _pack_disjoint_batches(shallow_roots), staged_files


def _parse_int_pair(raw: object) -> tuple[int, int] | None:
    if not isinstance(raw, list):
        return None
    raw_list = cast("list[object]", raw)
    if len(raw_list) != 2:
        return None
    a = _opt_int(raw_list[0])
    b = _opt_int(raw_list[1])
    if a is None or b is None:
        return None
    return (a, b)


def _extract_graph_batch(
    root_resolved: Path,
    rel_dirs: Sequence[str],
    *,
    max_depth: int | None,
    allowed_paths: frozenset[str],
    entities_acc: dict[str, list[NativeEntity]],
    edges_acc: dict[str, list[NativeEdge]],
    producers_acc: dict[str, NativeProducer],
    os_dir_map: Mapping[str, Path] | None = None,
) -> _BatchExportStats:
    """Run one `fdu.prepare_graph()` + streaming JSONL `write_graph()` batch."""
    target_paths: list[Path] = [
        (
            os_dir_map[d]
            if os_dir_map is not None and d in os_dir_map
            else _join_os_rel(root_resolved, d)
        )
        for d in rel_dirs
    ]
    target_arg: Path | Sequence[Path] = target_paths[0] if len(target_paths) == 1 else target_paths
    scan_opts = fdu.ScanOptions(max_depth=max_depth) if max_depth is not None else None

    pg = fdu.prepare_graph(
        target_arg,
        cache=fdu.CachePolicy.OFF,
        scan=scan_opts,
    )

    root_key_to_prefix: dict[str, str] = {}
    producer_by_lang: dict[str, str] = dict(LANGUAGE_TO_PRODUCER)
    allowed_file_key_to_rel: dict[str, str] = {}
    allowed_entity_key_to_rel: dict[str, str] = {}
    allowed_structured_seen: list[str] = []
    disallowed_structured_seen = 0

    with tempfile.TemporaryDirectory(prefix="vizz-fdu-graph-") as tmp_dir:
        out_path = Path(tmp_dir) / "graph.jsonl"
        export_report = pg.write_graph(
            out_path,
            format="jsonl",
            include_structure=True,
        )

        with out_path.open("r", encoding="utf-8") as fh:
            for raw_line in fh:
                line = raw_line.strip()
                if not line:
                    continue
                raw_rec: Any = json.loads(line)
                if not isinstance(raw_rec, dict):
                    continue
                rec = cast("dict[str, Any]", raw_rec)
                rec_type = rec.get("record")

                if rec_type == "header":
                    inventory = rec.get("inventory")
                    if isinstance(inventory, dict):
                        inv_dict = cast("dict[str, Any]", inventory)
                        raw_roots = inv_dict.get("roots")
                        if isinstance(raw_roots, list):
                            for idx, r_item in enumerate(cast("list[object]", raw_roots)):
                                if not isinstance(r_item, dict):
                                    continue
                                r_dict = cast("dict[str, Any]", r_item)
                                r_key = str(r_dict.get("key", f"r{idx}"))
                                pos = _opt_int(r_dict.get("report_position"))
                                pos_idx = (
                                    pos if pos is not None and 0 <= pos < len(rel_dirs) else idx
                                )
                                if 0 <= pos_idx < len(rel_dirs):
                                    root_key_to_prefix[r_key] = rel_dirs[pos_idx]

                        raw_producers = inv_dict.get("producers")
                        if isinstance(raw_producers, list):
                            for p_item in cast("list[object]", raw_producers):
                                if not isinstance(p_item, dict):
                                    continue
                                p_dict = cast("dict[str, Any]", p_item)
                                raw_pid = str(p_dict.get("id", "")).strip()
                                if not raw_pid:
                                    continue
                                norm_pid = normalize_producer_id(raw_pid)
                                version = _opt_int(p_dict.get("version")) or 1
                                raw_langs = p_dict.get("languages")
                                langs: tuple[str, ...] = ()
                                if isinstance(raw_langs, list):
                                    langs = tuple(
                                        str(lang).lower()
                                        for lang in cast("list[object]", raw_langs)
                                        if isinstance(lang, str) and lang
                                    )
                                if norm_pid not in producers_acc:
                                    producers_acc[norm_pid] = NativeProducer(
                                        id=norm_pid,
                                        version=version,
                                        languages=langs,
                                    )
                                for lang in langs:
                                    producer_by_lang[lang] = norm_pid

                    if not root_key_to_prefix and len(rel_dirs) == 1:
                        root_key_to_prefix["r0"] = rel_dirs[0]

                elif rec_type == "node":
                    raw_node = rec.get("node")
                    if not isinstance(raw_node, dict):
                        continue
                    node = cast("dict[str, Any]", raw_node)
                    raw_kind = node.get("kind")
                    if not isinstance(raw_kind, str) or raw_kind == "dir":
                        continue

                    if raw_kind == "file":
                        n_key = node.get("key")
                        n_path = node.get("path")
                        if not isinstance(n_key, str) or not isinstance(n_path, str):
                            continue
                        if not root_key_to_prefix and len(rel_dirs) == 1:
                            root_key_to_prefix["r0"] = rel_dirs[0]
                        r_key = str(node.get("root", "r0"))
                        prefix = root_key_to_prefix.get(r_key, "")
                        clean_node_path = _normalize_rel_path(n_path)
                        full_rel = (
                            posixpath.join(prefix, clean_node_path)
                            if prefix and clean_node_path
                            else (clean_node_path or prefix)
                        )
                        full_rel = posixpath.normpath(full_rel)
                        if full_rel in allowed_paths:
                            allowed_file_key_to_rel[n_key] = full_rel
                            if _is_structured_filename(full_rel):
                                allowed_structured_seen.append(full_rel)
                        elif _is_structured_filename(full_rel):
                            disallowed_structured_seen += 1
                        continue

                    owner_file_key = node.get("file")
                    if (
                        not isinstance(owner_file_key, str)
                        or owner_file_key not in allowed_file_key_to_rel
                    ):
                        continue
                    rel_path = allowed_file_key_to_rel[owner_file_key]
                    n_key = node.get("key")
                    name = node.get("name")
                    if not isinstance(n_key, str) or not isinstance(name, str) or not name:
                        continue

                    language = str(node.get("language", "")).lower()
                    raw_mods = node.get("modifiers")
                    modifiers: tuple[str, ...] = ()
                    if isinstance(raw_mods, list):
                        modifiers = tuple(
                            str(m)
                            for m in cast("list[object]", raw_mods)
                            if isinstance(m, str) and m
                        )

                    entity_kind = map_native_entity_kind(
                        raw_kind, language=language, modifiers=modifiers
                    )
                    line_pair = _parse_int_pair(node.get("line_span"))
                    line_start, line_end = line_pair if line_pair is not None else (1, 1)
                    byte_pair = _parse_int_pair(node.get("byte_span"))
                    byte_start, byte_end = byte_pair if byte_pair is not None else (None, None)

                    raw_parent = node.get("parent")
                    parent_native_key = (
                        raw_parent
                        if isinstance(raw_parent, str) and raw_parent != owner_file_key
                        else None
                    )

                    is_async = "async" in modifiers
                    visibility: str | None = None
                    if language == "rust":
                        visibility = (
                            "pub"
                            if any(m == "pub" or m.startswith("pub(") for m in modifiers)
                            else "private"
                        )
                    elif any(m == "export" for m in modifiers):
                        visibility = "pub"
                    elif any(m == "private" for m in modifiers):
                        visibility = "private"

                    producer = producer_by_lang.get(language, "fdu-native")
                    allowed_entity_key_to_rel[n_key] = rel_path
                    entities_acc[rel_path].append(
                        NativeEntity(
                            native_key=n_key,
                            parent_native_key=parent_native_key,
                            rel_path=rel_path,
                            name=name,
                            native_kind=raw_kind,
                            entity_kind=entity_kind,
                            language=language,
                            producer=producer,
                            line_start=line_start,
                            line_end=line_end,
                            byte_start=byte_start,
                            byte_end=byte_end,
                            modifiers=modifiers,
                            is_async=is_async,
                            visibility=visibility,
                        )
                    )

                elif rec_type == "edge":
                    raw_edge = rec.get("edge")
                    if not isinstance(raw_edge, dict):
                        continue
                    edge = cast("dict[str, Any]", raw_edge)
                    src = edge.get("source")
                    kind = edge.get("kind")
                    target = edge.get("target")
                    if (
                        not isinstance(src, str)
                        or not isinstance(kind, str)
                        or not isinstance(target, str)
                        or not target
                    ):
                        continue
                    src_rel = allowed_file_key_to_rel.get(src) or allowed_entity_key_to_rel.get(src)
                    if src_rel is None:
                        continue
                    language = str(edge.get("language", "")).lower()
                    producer = producer_by_lang.get(language, "fdu-native")
                    byte_pair = _parse_int_pair(edge.get("byte_span"))
                    byte_start, byte_end = byte_pair if byte_pair is not None else (None, None)
                    edges_acc[src_rel].append(
                        NativeEdge(
                            kind=kind,
                            source_native_key=src,
                            source_rel_path=src_rel,
                            target=target,
                            language=language,
                            producer=producer,
                            byte_start=byte_start,
                            byte_end=byte_end,
                        )
                    )

    return _BatchExportStats(
        admitted_files=export_report.admitted_files,
        parse_error_files=export_report.parse_error_files,
        capped_files=export_report.capped_files,
        unsupported_files=export_report.unsupported_files,
        io_error_files=export_report.io_error_files,
        complete=export_report.complete,
        allowed_structured_seen=tuple(allowed_structured_seen),
        disallowed_structured_seen=disallowed_structured_seen,
    )


def _extract_staged_files_batch(
    staged_rel_paths: Sequence[str],
    records_by_rel: Mapping[str, NativeFileRecord],
    *,
    max_file_bytes: int,
    entities_acc: dict[str, list[NativeEntity]],
    edges_acc: dict[str, list[NativeEdge]],
    producers_acc: dict[str, NativeProducer],
) -> _BatchExportStats:
    """Stage ONLY allowed structured files into a clean temporary tree and run `prepare_graph`."""
    pre_capped: list[str] = []
    pre_io_err: list[str] = []
    staged_allowed: list[str] = []

    with tempfile.TemporaryDirectory(prefix="vizz-fdu-stage-") as stage_tmp:
        stage_root = Path(stage_tmp)
        for rel in staged_rel_paths:
            rec = records_by_rel.get(rel)
            if rec is None:
                continue
            if rec.bytes > max_file_bytes:
                pre_capped.append(rel)
                continue
            dst = stage_root / _to_os_path_str(rel)
            dst.parent.mkdir(parents=True, exist_ok=True)
            try:
                os.link(rec.path, dst)
            except OSError:
                try:
                    shutil.copyfile(rec.path, dst)
                except OSError:
                    pre_io_err.append(rel)
                    continue
            staged_allowed.append(rel)

        if staged_allowed:
            stats = _extract_graph_batch(
                stage_root,
                [""],
                max_depth=None,
                allowed_paths=frozenset(staged_allowed),
                entities_acc=entities_acc,
                edges_acc=edges_acc,
                producers_acc=producers_acc,
            )
            return _BatchExportStats(
                admitted_files=stats.admitted_files,
                parse_error_files=stats.parse_error_files,
                capped_files=stats.capped_files + len(pre_capped),
                unsupported_files=stats.unsupported_files,
                io_error_files=stats.io_error_files + len(pre_io_err),
                complete=stats.complete and not pre_capped and not pre_io_err,
                allowed_structured_seen=tuple(
                    list(stats.allowed_structured_seen) + pre_capped + pre_io_err
                ),
                disallowed_structured_seen=0,
            )

    return _BatchExportStats(
        admitted_files=0,
        parse_error_files=0,
        capped_files=len(pre_capped),
        unsupported_files=0,
        io_error_files=len(pre_io_err),
        complete=not pre_capped and not pre_io_err,
        allowed_structured_seen=tuple(pre_capped + pre_io_err),
        disallowed_structured_seen=0,
    )


def _attribute_batch_outcomes(
    stats: _BatchExportStats,
    records_by_rel: Mapping[str, NativeFileRecord],
    entities_acc: Mapping[str, list[NativeEntity]],
    edges_acc: Mapping[str, list[NativeEdge]],
    *,
    max_file_bytes: int,
    file_outcomes: dict[str, str],
) -> None:
    """Attribute per-file coverage outcomes for every allowed structured file in one batch."""
    seen = stats.allowed_structured_seen
    if not seen:
        return

    total_non_complete = (
        stats.parse_error_files
        + stats.capped_files
        + stats.unsupported_files
        + stats.io_error_files
    )
    if total_non_complete == 0 and stats.complete:
        for rel in seen:
            file_outcomes[rel] = "complete"
        return

    rem_io = stats.io_error_files
    rem_unsup = stats.unsupported_files
    rem_capped = stats.capped_files
    rem_parse = stats.parse_error_files

    ambiguous: list[str] = []

    for rel in seen:
        if entities_acc.get(rel) or edges_acc.get(rel):
            file_outcomes[rel] = "complete"
            continue
        rec = records_by_rel.get(rel)
        if rec is None:
            file_outcomes[rel] = "complete"
            continue
        if rec.bytes > max_file_bytes and rem_capped > 0:
            file_outcomes[rel] = "capped"
            rem_capped -= 1
            continue
        if rem_io == 0 and rem_unsup == 0 and rem_parse == 0 and rem_capped == 0:
            file_outcomes[rel] = "complete"
            continue

        # Inspect only zero-entity/zero-edge files inside a failing batch.
        try:
            raw_bytes = rec.path.read_bytes()
        except OSError:
            if rem_io > 0:
                file_outcomes[rel] = "unread"
                rem_io -= 1
            else:
                file_outcomes[rel] = "unread"
            continue

        try:
            text = raw_bytes.decode("utf-8")
        except UnicodeDecodeError:
            if rem_unsup > 0:
                file_outcomes[rel] = "unsupported"
                rem_unsup -= 1
            else:
                file_outcomes[rel] = "unsupported"
            continue

        if rem_parse > 0 and rel.lower().endswith((".py", ".pyi")):
            try:
                ast.parse(text, filename=rel)
            except SyntaxError:
                file_outcomes[rel] = "unreliable"
                rem_parse -= 1
                continue

        if rec.bytes == 0:
            file_outcomes[rel] = "complete"
        else:
            ambiguous.append(rel)

    # Deterministically assign any remaining non-Python parse errors / entity-cap failures.
    for rel in ambiguous:
        if rem_parse > 0:
            file_outcomes[rel] = "unreliable"
            rem_parse -= 1
        elif rem_capped > 0:
            file_outcomes[rel] = "capped"
            rem_capped -= 1
        elif rem_unsup > 0:
            file_outcomes[rel] = "unsupported"
            rem_unsup -= 1
        elif rem_io > 0:
            file_outcomes[rel] = "unread"
            rem_io -= 1
        else:
            file_outcomes[rel] = "complete"


def _extract_report_status(
    rep: fdu.Report,
    root_resolved: Path,
    dir_row_paths: frozenset[str],
    skip_dirs: frozenset[str],
) -> tuple[bool, tuple[str, ...], tuple[str, ...], int]:
    """Inspect `rep.status` for partial scans, unreadable directories, and refused controls."""
    status = rep.status
    report_complete = bool(status.complete)
    errors_omitted = int(getattr(status, "errors_omitted", 0) or 0)
    if errors_omitted > 0:
        report_complete = False

    unreadable_dirs: list[str] = []
    unreadable_dir_set: set[str] = set()
    walk_errors: list[str] = []

    raw_errors = status.errors or ()

    # First pass: collect unreadable directories so child `.gitignore` probes can be deduplicated.
    for err in raw_errors:
        if err.path is None:
            continue
        err_rel = _normalize_rel_path(err.path.as_posix())
        if not err_rel:
            continue
        parts = err_rel.split("/")
        if any(p in skip_dirs or p == ".git" for p in parts):
            continue
        is_dir = err_rel in dir_row_paths or _is_real_dir_on_disk(root_resolved, err_rel)
        if (
            is_dir
            and (
                err.kind in {"permission", "io"}
                or err.os_error is not None
                or err_rel in dir_row_paths
            )
            and err_rel not in unreadable_dir_set
        ):
            unreadable_dir_set.add(err_rel)
            unreadable_dirs.append(err_rel)
            walk_errors.append(f"{err_rel}: {err.message}")

    # Second pass: record non-directory errors (skipping child `.gitignore` probes inside locked dirs).
    for err in raw_errors:
        if err.path is None:
            # Skip stale-analysis provider side effect when concrete unreadable dirs already explain it.
            if err.kind == "provider_failure" and unreadable_dir_set:
                continue
            walk_errors.append(str(err.message))
            continue
        err_rel = _normalize_rel_path(err.path.as_posix())
        if err_rel in unreadable_dir_set:
            continue
        parent_dir = posixpath.dirname(err_rel)
        if parent_dir in unreadable_dir_set:
            continue
        parts = err_rel.split("/")
        if any(p in skip_dirs or p == ".git" for p in parts[:-1]):
            continue
        walk_errors.append(f"{err_rel}: {err.message}")

    ignore_rules = status.ignore_rules
    if ignore_rules is not None and ignore_rules.refused > 0:
        report_complete = False
        seen_refusal_paths: set[str] = set()
        for refusal in ignore_rules.refusals:
            ref_rel = _normalize_rel_path(refusal.path.as_posix())
            if ref_rel in seen_refusal_paths:
                continue
            seen_refusal_paths.add(ref_rel)
            msg = f"{ref_rel or '.gitignore'}: ignore rules refused ({refusal.reason})"
            if not any(w.startswith(f"{ref_rel or '.gitignore'}:") for w in walk_errors):
                walk_errors.append(msg)
        if not seen_refusal_paths:
            walk_errors.append(f".gitignore: {ignore_rules.refused} control file(s) refused")

    if errors_omitted > 0:
        walk_errors.append(f"{errors_omitted} additional scan error(s) omitted by fdu")

    unreadable_dirs.sort()
    return report_complete, tuple(unreadable_dirs), tuple(walk_errors), errors_omitted


def slice_snapshot(snapshot: FduNativeSnapshot, subdir_rel: str) -> FduNativeSnapshot:
    """Slice a repo-rooted `FduNativeSnapshot` down to a subdirectory prefix cleanly.

    Preserves root `.gitignore` exclusions from the parent snapshot without re-scanning or
    re-parsing the subdirectory.
    """
    norm_sub = _normalize_rel_path(subdir_rel).rstrip("/")
    if not norm_sub:
        return snapshot

    prefix = f"{norm_sub}/"
    prefix_len = len(prefix)

    sub_root = _join_os_rel(snapshot.root_dir, norm_sub)
    with contextlib.suppress(OSError, UnicodeEncodeError):
        sub_root = sub_root.resolve(strict=True)

    sliced_files = tuple(
        NativeFileRecord(
            rel_path=rec.rel_path[prefix_len:],
            path=rec.path,
            bytes=rec.bytes,
            file_type=rec.file_type,
            family=rec.family,
        )
        for rec in snapshot.files
        if rec.rel_path.startswith(prefix)
    )

    sliced_entities: dict[str, tuple[NativeEntity, ...]] = {}
    for rel, ents in snapshot.entities_by_path.items():
        if not rel.startswith(prefix):
            continue
        new_rel = rel[prefix_len:]
        sliced_entities[new_rel] = tuple(
            NativeEntity(
                native_key=e.native_key,
                parent_native_key=e.parent_native_key,
                rel_path=new_rel,
                name=e.name,
                native_kind=e.native_kind,
                entity_kind=e.entity_kind,
                language=e.language,
                producer=e.producer,
                line_start=e.line_start,
                line_end=e.line_end,
                byte_start=e.byte_start,
                byte_end=e.byte_end,
                modifiers=e.modifiers,
                is_async=e.is_async,
                visibility=e.visibility,
            )
            for e in ents
        )

    sliced_edges: dict[str, tuple[NativeEdge, ...]] = {}
    for rel, edgs in snapshot.edges_by_path.items():
        if not rel.startswith(prefix):
            continue
        new_rel = rel[prefix_len:]
        sliced_edges[new_rel] = tuple(
            NativeEdge(
                kind=edge.kind,
                source_native_key=edge.source_native_key,
                source_rel_path=new_rel,
                target=edge.target,
                language=edge.language,
                producer=edge.producer,
                byte_start=edge.byte_start,
                byte_end=edge.byte_end,
            )
            for edge in edgs
        )

    sliced_metrics = {
        rel[prefix_len:]: metrics
        for rel, metrics in snapshot.metrics_by_path.items()
        if rel.startswith(prefix)
    }

    sliced_outcomes = {
        rel[prefix_len:]: outcome
        for rel, outcome in snapshot.file_outcomes.items()
        if rel.startswith(prefix)
    }

    sliced_unreadable: list[str] = []
    for d in snapshot.unreadable_dirs:
        if d == norm_sub:
            sliced_unreadable.append("")
        elif d.startswith(prefix):
            sliced_unreadable.append(d[prefix_len:])

    sliced_walk_errors: list[str] = []
    for msg in snapshot.walk_errors:
        head, sep, tail = msg.partition(": ")
        if sep:
            if head == norm_sub:
                sliced_walk_errors.append(tail)
            elif head.startswith(prefix):
                sliced_walk_errors.append(f"{head[prefix_len:]}: {tail}")
            elif head == ".gitignore" and "ignore rules refused" in tail:
                # Root .gitignore governs subdirectories too.
                sliced_walk_errors.append(msg)
        elif snapshot.report_errors_omitted > 0:
            sliced_walk_errors.append(msg)

    has_structured = any(_is_structure_candidate(rec) for rec in sliced_files)
    sliced_producers = (
        snapshot.producers if (has_structured and snapshot.structure_available) else ()
    )

    if sliced_outcomes:
        admitted = sum(1 for v in sliced_outcomes.values() if v == "complete")
        parse_errs = sum(1 for v in sliced_outcomes.values() if v == "unreliable")
        capped = sum(1 for v in sliced_outcomes.values() if v == "capped")
        unsupported = sum(1 for v in sliced_outcomes.values() if v == "unsupported")
        io_errs = sum(1 for v in sliced_outcomes.values() if v == "unread")
    elif not has_structured or not snapshot.structure_available:
        admitted = parse_errs = capped = unsupported = io_errs = 0
    else:
        admitted = 0
        parse_errs = snapshot.parse_error_files
        capped = snapshot.capped_files
        unsupported = snapshot.unsupported_files
        io_errs = snapshot.io_error_files

    sliced_complete = (
        not sliced_unreadable
        and not sliced_walk_errors
        and parse_errs == 0
        and capped == 0
        and unsupported == 0
        and io_errs == 0
        and snapshot.report_errors_omitted == 0
    )

    return FduNativeSnapshot(
        root_dir=sub_root,
        files=sliced_files,
        entities_by_path=sliced_entities,
        edges_by_path=sliced_edges,
        metrics_by_path=sliced_metrics,
        producers=sliced_producers,
        parse_error_files=parse_errs,
        capped_files=capped,
        unsupported_files=unsupported,
        io_error_files=io_errs,
        admitted_files=admitted,
        file_outcomes=sliced_outcomes,
        unreadable_dirs=tuple(sliced_unreadable),
        walk_errors=tuple(sliced_walk_errors),
        complete=sliced_complete,
        structure_available=snapshot.structure_available,
        report_errors_omitted=snapshot.report_errors_omitted,
    )


def extract_native_snapshot(
    root_dir: Path,
    *,
    skip_dirs: frozenset[str] = DEFAULT_SKIP_DIRS,
) -> FduNativeSnapshot | None:
    """Extract a `.gitignore`-respecting native snapshot of `root_dir` via `fdu` (>=0.8.0).

    Returns `None` when `root_dir` does not exist or `fdu.report` fails (logging a warning to
    stderr on report errors). If `fdu.report` succeeds and `fdu.prepare_graph` subsequently
    fails, logs a warning to stderr and returns a snapshot with `structure_available=False`
    that preserves the `.gitignore`-filtered file list and Rust-computed metrics.
    """
    try:
        root_resolved = _to_os_path(root_dir).resolve(strict=True)
    except (OSError, UnicodeEncodeError):
        return None
    try:
        if not root_resolved.is_dir():
            return None
    except (OSError, UnicodeEncodeError):
        return None

    try:
        rep = fdu.report(
            root_resolved,
            fdu.Query(
                views=(fdu.View.FILES,),
                selection=fdu.Selection(
                    limit=fdu.Bound.ALL,
                    ignored=fdu.IgnoredEntries.EXCLUDE,
                ),
            ),
            analysis=fdu.AnalysisOptions(analyze=fdu.Analysis.CODE),
            cache=fdu.CachePolicy.OFF,
        )
    except (fdu.FduError, OSError, UnicodeEncodeError) as exc:
        warn_stderr(
            f"warning: fdu.report failed for {decode_fs_text(str(root_dir))}; "
            f"falling back to filesystem walk: {exc}"
        )
        return None

    files_sec = next((s for s in rep.sections if isinstance(s, fdu.FilesSection)), None)
    if files_sec is None:
        return None

    dir_row_paths: set[str] = set()
    file_records: list[NativeFileRecord] = []
    metrics_by_path: dict[str, NativeFileMetrics] = {}

    for row in files_sec.files:
        if row.ignored:
            continue
        if row.kind == fdu.EntryKind.DIR:
            drel = _normalize_rel_path(row.path.as_posix())
            if drel:
                dir_row_paths.add(drel)
            continue
        if row.kind != fdu.EntryKind.FILE:
            continue
        rel = _normalize_rel_path(row.path.as_posix())
        if not rel:
            continue
        parts = rel.split("/")
        if any(p in skip_dirs or p == ".git" for p in parts[:-1]):
            continue
        if parts[-1] in {".git", ".DS_Store"} or parts[-1].endswith(".pyc"):
            continue
        resolved_file = _resolve_non_symlink_file(root_resolved, _to_os_path(row.path))
        if resolved_file is None:
            continue
        clean_ft, clean_fam = _clean_classification(row.classification)
        file_records.append(
            NativeFileRecord(
                rel_path=rel,
                path=resolved_file,
                bytes=row.bytes,
                file_type=clean_ft,
                family=clean_fam,
            )
        )
        metrics_by_path[rel] = _extract_row_metrics(row)

    report_complete, unreadable_dirs, walk_errors, errors_omitted = _extract_report_status(
        rep,
        root_resolved,
        frozenset(dir_row_paths),
        skip_dirs,
    )

    file_records.sort(key=lambda rec: rec.rel_path)
    records_by_rel = {rec.rel_path: rec for rec in file_records}
    allowed_paths = frozenset(records_by_rel)
    structured_paths = [rec.rel_path for rec in file_records if _is_structure_candidate(rec)]

    if not structured_paths:
        return FduNativeSnapshot(
            root_dir=root_resolved,
            files=tuple(file_records),
            entities_by_path={},
            edges_by_path={},
            metrics_by_path=metrics_by_path,
            producers=(),
            unreadable_dirs=unreadable_dirs,
            walk_errors=walk_errors,
            complete=report_complete,
            structure_available=True,
            report_errors_omitted=errors_omitted,
        )

    # Map every display rel_dir to its exact resolved OS directory Path (safe under LC_ALL=C
    # and even for directories containing non-UTF-8 raw bytes).
    os_dir_map: dict[str, Path] = {"": root_resolved}
    for rec in file_records:
        cur_rel = posixpath.dirname(rec.rel_path)
        cur_abs = rec.path.parent
        while cur_rel and cur_rel not in os_dir_map:
            os_dir_map[cur_rel] = cur_abs
            cur_rel = posixpath.dirname(cur_rel)
            cur_abs = cur_abs.parent

    full_roots, shallow_batches, staged_files = _plan_graph_roots(
        root_resolved,
        structured_paths,
        skip_dirs,
        allowed_paths=allowed_paths,
        os_dir_map=os_dir_map,
    )

    entities_acc: dict[str, list[NativeEntity]] = defaultdict(list)
    edges_acc: dict[str, list[NativeEdge]] = defaultdict(list)
    producers_acc: dict[str, NativeProducer] = {}
    file_outcomes: dict[str, str] = {}
    total_admitted = 0
    total_parse_errors = 0
    total_capped = 0
    total_unsupported = 0
    total_io_errors = 0
    all_export_complete = True
    max_file_bytes = default_max_file_bytes()

    def _consume_batch_stats(stats: _BatchExportStats) -> None:
        nonlocal total_admitted, total_parse_errors, total_capped
        nonlocal total_unsupported, total_io_errors, all_export_complete
        # Defense in depth: if an ignored structured file appeared concurrently inside a
        # scanned batch and the batch reported errors, re-extract ONLY the allowed subset
        # in an isolated staging directory so ignored files never poison counters.
        if stats.disallowed_structured_seen > 0 and (
            not stats.complete
            or stats.parse_error_files > 0
            or stats.capped_files > 0
            or stats.unsupported_files > 0
            or stats.io_error_files > 0
        ):
            for rel in stats.allowed_structured_seen:
                entities_acc.pop(rel, None)
                edges_acc.pop(rel, None)
            stats = _extract_staged_files_batch(
                stats.allowed_structured_seen,
                records_by_rel,
                max_file_bytes=max_file_bytes,
                entities_acc=entities_acc,
                edges_acc=edges_acc,
                producers_acc=producers_acc,
            )

        total_admitted += stats.admitted_files
        total_parse_errors += stats.parse_error_files
        total_capped += stats.capped_files
        total_unsupported += stats.unsupported_files
        total_io_errors += stats.io_error_files
        all_export_complete = all_export_complete and stats.complete
        _attribute_batch_outcomes(
            stats,
            records_by_rel,
            entities_acc,
            edges_acc,
            max_file_bytes=max_file_bytes,
            file_outcomes=file_outcomes,
        )

    try:
        if full_roots:
            _consume_batch_stats(
                _extract_graph_batch(
                    root_resolved,
                    full_roots,
                    max_depth=None,
                    allowed_paths=allowed_paths,
                    entities_acc=entities_acc,
                    edges_acc=edges_acc,
                    producers_acc=producers_acc,
                    os_dir_map=os_dir_map,
                )
            )

        for batch_dirs in shallow_batches:
            if not batch_dirs:
                continue
            _consume_batch_stats(
                _extract_graph_batch(
                    root_resolved,
                    batch_dirs,
                    max_depth=1,
                    allowed_paths=allowed_paths,
                    entities_acc=entities_acc,
                    edges_acc=edges_acc,
                    producers_acc=producers_acc,
                    os_dir_map=os_dir_map,
                )
            )

        if staged_files:
            _consume_batch_stats(
                _extract_staged_files_batch(
                    staged_files,
                    records_by_rel,
                    max_file_bytes=max_file_bytes,
                    entities_acc=entities_acc,
                    edges_acc=edges_acc,
                    producers_acc=producers_acc,
                )
            )
    except (fdu.FduError, OSError, UnicodeEncodeError, json.JSONDecodeError) as exc:
        warn_stderr(
            f"warning: fdu.prepare_graph failed for {decode_fs_text(str(root_dir))}; "
            f"retaining .gitignore-filtered fdu.report file list with spike parsers: {exc}"
        )
        return FduNativeSnapshot(
            root_dir=root_resolved,
            files=tuple(file_records),
            entities_by_path={},
            edges_by_path={},
            metrics_by_path=metrics_by_path,
            producers=(),
            unreadable_dirs=unreadable_dirs,
            walk_errors=walk_errors,
            complete=report_complete,
            structure_available=False,
            report_errors_omitted=errors_omitted,
        )

    # Preserve `fdu-core`'s guaranteed topological pre-order (parent before child) per file.
    entities_by_path: dict[str, tuple[NativeEntity, ...]] = {
        rel_path: tuple(entities_acc[rel_path])
        for rel_path in sorted(entities_acc)
        if entities_acc[rel_path]
    }

    edges_by_path: dict[str, tuple[NativeEdge, ...]] = {}
    for rel_path in sorted(edges_acc):
        edge_items = sorted(
            edges_acc[rel_path],
            key=lambda e: (e.byte_start or 0, e.kind, e.target, e.source_native_key),
        )
        if edge_items:
            edges_by_path[rel_path] = tuple(edge_items)

    return FduNativeSnapshot(
        root_dir=root_resolved,
        files=tuple(file_records),
        entities_by_path=entities_by_path,
        edges_by_path=edges_by_path,
        metrics_by_path=metrics_by_path,
        producers=tuple(producers_acc.values()),
        parse_error_files=total_parse_errors,
        capped_files=total_capped,
        unsupported_files=total_unsupported,
        io_error_files=total_io_errors,
        admitted_files=total_admitted,
        file_outcomes=file_outcomes,
        unreadable_dirs=unreadable_dirs,
        walk_errors=walk_errors,
        complete=report_complete and all_export_complete,
        structure_available=True,
        report_errors_omitted=errors_omitted,
    )
