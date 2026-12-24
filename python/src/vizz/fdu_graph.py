"""Native `fdu` (>=0.8.0) multi-language AST and metrics adapter.

Combines `fdu.report(..., IgnoredEntries.EXCLUDE, analysis=AnalysisOptions(analyze=Analysis.ALL))`
with `fdu.prepare_graph()` + `write_graph(..., format="json", include_structure=True)` to
extract `.gitignore`-filtered files, Rust-computed line metrics, native AST entities, and
written dependency relationships across Rust, Python, JavaScript/JSX, TypeScript/TSX, and
Lean 4.
"""

from __future__ import annotations

import json
import os
import posixpath
import tempfile
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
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
    ("opaque", "opaque"),
    ("def", "def"),
)


def decode_fs_text(raw: str) -> str:
    """Recover valid UTF-8 text from POSIX ASCII-locale surrogateescape paths."""
    try:
        raw.encode("utf-8")
        return raw
    except UnicodeEncodeError:
        return raw.encode("utf-8", errors="surrogateescape").decode("utf-8", errors="replace")


def _normalize_rel_path(raw: str) -> str:
    """Normalize a POSIX relative path without stripping leading dots from dotfiles."""
    rel = decode_fs_text(raw)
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
    complete: bool = True


def _opt_int(value: object) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    return None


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
        cur = cur / part
        try:
            if cur.is_symlink():
                return None
        except OSError:
            return None
    try:
        resolved = cur.resolve(strict=True)
    except OSError:
        return None
    if not resolved.is_relative_to(root_resolved):
        return None
    if not resolved.is_file():
        return None
    return resolved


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


def _is_structure_candidate(rec: NativeFileRecord) -> bool:
    if rec.file_type in NATIVE_STRUCTURE_LANGUAGES:
        return True
    suffix = posixpath.splitext(rec.rel_path.lower())[1]
    return suffix in NATIVE_STRUCTURE_EXTENSIONS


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
) -> tuple[list[str], list[list[str]]]:
    """Partition directories covering `structured_rel_paths` into disjoint `prepare_graph` roots.

    Returns `(full_roots, shallow_batches)` where:
      - `full_roots` are clean subtrees with no skipped/ignored/symlinked/unneeded child
        directories beneath them (safe for recursive `prepare_graph` in a single batch).
      - `shallow_batches` are pairwise-disjoint batches of directories that contain
        direct structured files alongside excluded child directories (scanned with
        `ScanOptions(max_depth=1)` so ignored/skipped subtrees like `.venv` or
        `node_modules` are never entered).
    """
    direct_dirs: set[str] = set()
    ancestor_dirs: set[str] = set()
    children_in_ancestors: dict[str, set[str]] = defaultdict(set)

    for rel in structured_rel_paths:
        cur: str = posixpath.dirname(rel)
        direct_dirs.add(cur)
        while True:
            ancestor_dirs.add(cur)
            if not cur:
                break
            parent: str = posixpath.dirname(cur)
            children_in_ancestors[parent].add(cur)
            cur = parent

    clean_memo: dict[str, bool] = {}

    def is_clean_subtree(rel_dir: str) -> bool:
        cached = clean_memo.get(rel_dir)
        if cached is not None:
            return cached
        abs_dir = root_resolved / rel_dir if rel_dir else root_resolved
        try:
            with os.scandir(abs_dir) as it:
                for entry in it:
                    try:
                        is_sym = entry.is_symlink()
                        is_dir = entry.is_dir(follow_symlinks=False)
                    except OSError:
                        clean_memo[rel_dir] = False
                        return False
                    if is_sym:
                        # Any symlinked directory (or symlinked entry that might point to a dir)
                        # prevents safe whole-subtree recursion.
                        try:
                            if entry.is_dir(follow_symlinks=True):
                                clean_memo[rel_dir] = False
                                return False
                        except OSError:
                            pass
                        continue
                    if not is_dir:
                        continue
                    child_name = decode_fs_text(entry.name)
                    if child_name in skip_dirs or child_name.startswith(".git"):
                        clean_memo[rel_dir] = False
                        return False
                    child_rel = posixpath.join(rel_dir, child_name) if rel_dir else child_name
                    if child_rel not in ancestor_dirs or not is_clean_subtree(child_rel):
                        clean_memo[rel_dir] = False
                        return False
        except OSError:
            clean_memo[rel_dir] = False
            return False
        clean_memo[rel_dir] = True
        return True

    full_roots: list[str] = []
    shallow_roots: list[str] = []

    def collect(rel_dir: str) -> None:
        if is_clean_subtree(rel_dir):
            full_roots.append(rel_dir)
            return
        if rel_dir in direct_dirs:
            shallow_roots.append(rel_dir)
        for child_rel in sorted(children_in_ancestors.get(rel_dir, ())):
            collect(child_rel)

    if "" in ancestor_dirs:
        collect("")

    full_roots.sort()
    return full_roots, _pack_disjoint_batches(shallow_roots)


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
) -> tuple[int, bool]:
    """Run one `fdu.prepare_graph()` + `write_graph()` batch and accumulate filtered items."""
    target_paths: list[Path] = [root_resolved / d if d else root_resolved for d in rel_dirs]
    target_arg: Path | Sequence[Path] = target_paths[0] if len(target_paths) == 1 else target_paths
    scan_opts = fdu.ScanOptions(max_depth=max_depth) if max_depth is not None else None

    pg = fdu.prepare_graph(
        target_arg,
        cache=fdu.CachePolicy.OFF,
        scan=scan_opts,
    )
    with tempfile.TemporaryDirectory(prefix="vizz-fdu-graph-") as tmp_dir:
        out_path = Path(tmp_dir) / "graph.json"
        export_report = pg.write_graph(
            out_path,
            format="json",
            include_structure=True,
        )
        raw_doc: Any = json.loads(out_path.read_text(encoding="utf-8"))

    if not isinstance(raw_doc, dict):
        return (export_report.parse_error_files, export_report.complete)
    doc = cast("dict[str, Any]", raw_doc)

    # Map native root keys ("r0", "r1", ...) back to root_dir-relative prefixes.
    root_key_to_prefix: dict[str, str] = {}
    inventory = doc.get("inventory")
    producer_by_lang: dict[str, str] = dict(LANGUAGE_TO_PRODUCER)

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
                pos_idx = pos if pos is not None and 0 <= pos < len(rel_dirs) else idx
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

    raw_nodes = doc.get("nodes")
    if not isinstance(raw_nodes, list):
        return (export_report.parse_error_files, export_report.complete)
    node_list = cast("list[object]", raw_nodes)

    # First pass over nodes: map ONLY strictly allowed file keys -> normalized rel_path.
    allowed_file_key_to_rel: dict[str, str] = {}
    for item in node_list:
        if not isinstance(item, dict):
            continue
        node = cast("dict[str, Any]", item)
        if node.get("kind") != "file":
            continue
        n_key = node.get("key")
        n_path = node.get("path")
        if not isinstance(n_key, str) or not isinstance(n_path, str):
            continue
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

    # Second pass over nodes: collect entities belonging strictly to allowed files.
    allowed_entity_key_to_rel: dict[str, str] = {}
    for item in node_list:
        if not isinstance(item, dict):
            continue
        node = cast("dict[str, Any]", item)
        raw_kind = node.get("kind")
        if not isinstance(raw_kind, str) or raw_kind in ("dir", "file"):
            continue
        owner_file_key = node.get("file")
        if not isinstance(owner_file_key, str) or owner_file_key not in allowed_file_key_to_rel:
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
                str(m) for m in cast("list[object]", raw_mods) if isinstance(m, str) and m
            )

        entity_kind = map_native_entity_kind(raw_kind, language=language, modifiers=modifiers)
        line_pair = _parse_int_pair(node.get("line_span"))
        line_start, line_end = line_pair if line_pair is not None else (1, 1)
        byte_pair = _parse_int_pair(node.get("byte_span"))
        byte_start, byte_end = byte_pair if byte_pair is not None else (None, None)

        raw_parent = node.get("parent")
        parent_native_key = (
            raw_parent if isinstance(raw_parent, str) and raw_parent != owner_file_key else None
        )

        is_async = "async" in modifiers
        visibility: str | None = None
        if language == "rust":
            visibility = (
                "pub" if any(m == "pub" or m.startswith("pub(") for m in modifiers) else "private"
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

    # Collect edges belonging strictly to allowed files or allowed entities.
    raw_edges = doc.get("edges")
    if isinstance(raw_edges, list):
        for e_item in cast("list[object]", raw_edges):
            if not isinstance(e_item, dict):
                continue
            edge = cast("dict[str, Any]", e_item)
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

    return (export_report.parse_error_files, export_report.complete)


def extract_native_snapshot(
    root_dir: Path,
    *,
    skip_dirs: frozenset[str] = DEFAULT_SKIP_DIRS,
) -> FduNativeSnapshot | None:
    """Extract a `.gitignore`-respecting native snapshot of `root_dir` via `fdu` (>=0.8.0).

    Returns `None` when `root_dir` cannot be scanned or `fdu` raises `FduError` / `OSError`,
    allowing callers to fall back gracefully.
    """
    try:
        root_resolved = root_dir.resolve(strict=True)
    except OSError:
        return None
    if not root_resolved.is_dir():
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
            analysis=fdu.AnalysisOptions(analyze=fdu.Analysis.ALL),
            cache=fdu.CachePolicy.OFF,
        )
    except (fdu.FduError, OSError):
        return None

    files_sec = next((s for s in rep.sections if isinstance(s, fdu.FilesSection)), None)
    if files_sec is None:
        return None

    file_records: list[NativeFileRecord] = []
    metrics_by_path: dict[str, NativeFileMetrics] = {}

    for row in files_sec.files:
        if row.ignored or row.kind != fdu.EntryKind.FILE:
            continue
        rel = _normalize_rel_path(row.path.as_posix())
        if not rel:
            continue
        parts = rel.split("/")
        if any(p in skip_dirs or p.startswith(".git") for p in parts[:-1]):
            continue
        if parts[-1] == ".DS_Store" or parts[-1].endswith(".pyc"):
            continue
        resolved_file = _resolve_non_symlink_file(root_resolved, row.path)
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

    file_records.sort(key=lambda rec: rec.rel_path)
    allowed_paths = frozenset(rec.rel_path for rec in file_records)
    structured_paths = [rec.rel_path for rec in file_records if _is_structure_candidate(rec)]

    if not structured_paths:
        return FduNativeSnapshot(
            root_dir=root_resolved,
            files=tuple(file_records),
            entities_by_path={},
            edges_by_path={},
            metrics_by_path=metrics_by_path,
            producers=(),
            parse_error_files=0,
            complete=True,
        )

    full_roots, shallow_batches = _plan_graph_roots(root_resolved, structured_paths, skip_dirs)
    entities_acc: dict[str, list[NativeEntity]] = defaultdict(list)
    edges_acc: dict[str, list[NativeEdge]] = defaultdict(list)
    producers_acc: dict[str, NativeProducer] = {}
    total_parse_errors = 0
    all_complete = True

    try:
        if full_roots:
            errs, ok = _extract_graph_batch(
                root_resolved,
                full_roots,
                max_depth=None,
                allowed_paths=allowed_paths,
                entities_acc=entities_acc,
                edges_acc=edges_acc,
                producers_acc=producers_acc,
            )
            total_parse_errors += errs
            all_complete = all_complete and ok

        for batch_dirs in shallow_batches:
            if not batch_dirs:
                continue
            errs, ok = _extract_graph_batch(
                root_resolved,
                batch_dirs,
                max_depth=1,
                allowed_paths=allowed_paths,
                entities_acc=entities_acc,
                edges_acc=edges_acc,
                producers_acc=producers_acc,
            )
            total_parse_errors += errs
            all_complete = all_complete and ok
    except (fdu.FduError, OSError, json.JSONDecodeError):
        return None

    entities_by_path: dict[str, tuple[NativeEntity, ...]] = {}
    for rel_path in sorted(entities_acc):
        items = sorted(
            entities_acc[rel_path],
            key=lambda e: (
                e.line_start,
                e.byte_start or 0,
                0 if e.parent_native_key is None else 1,
                e.name,
                e.entity_kind,
            ),
        )
        if items:
            entities_by_path[rel_path] = tuple(items)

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
        complete=all_complete,
    )
