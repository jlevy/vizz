#!/usr/bin/env python3
"""Standalone fdu.graph/1 extractor over any local folder or repository.

Uses `fdu` (>=0.8.0) natively by default (`vizz.fdu_graph.extract_native_snapshot`) for
fast `.gitignore`-aware file discovery, Rust-computed line metrics, and native AST
entity/edge extraction across Rust, Python, JavaScript/TypeScript, and Lean 4 (with a
pure-Python `os.walk` + spike fallback via `--no-fdu`). Emits valid `fdu.graph/1`
standalone JSON documents for two slices:
  - Core slice (`crates/`, `src/`, or repository root): primary source declarations,
    internal/external dependencies, and cross-language links.
  - Full-repo slice: all non-ignored repository files combining Rust, Python,
    JavaScript/TypeScript, Lean 4, Markdown cross-links, and metadata coverage.
"""

from __future__ import annotations

import argparse
import ast
import bisect
import hashlib
import json
import os
import posixpath
import re
import sys
import tomllib
from collections import Counter, defaultdict
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any, cast

from vizz.atomic_write import write_text_atomic
from vizz.fdu_graph import (
    DEFAULT_SKIP_DIRS,
    LANGUAGE_TO_PRODUCER,
    FduNativeSnapshot,
    NativeEdge,
    NativeEntity,
    decode_fs_text,
    default_max_file_bytes,
    extract_native_snapshot,
    slice_snapshot,
    warn_stderr,
)

REPO_ROOT = Path.cwd()
OUT_DIR = Path.cwd() / "fixtures"

SKIP_DIRS: set[str] = set(DEFAULT_SKIP_DIRS)

EXT_CLASSIFICATION: dict[str, tuple[str, str]] = dict(
    sorted(
        {
            ".rs": ("rust", "code"),
            ".py": ("python", "code"),
            ".pyi": ("python", "code"),
            ".js": ("javascript", "code"),
            ".mjs": ("javascript", "code"),
            ".cjs": ("javascript", "code"),
            ".jsx": ("javascript", "code"),
            ".ts": ("typescript", "code"),
            ".mts": ("typescript", "code"),
            ".cts": ("typescript", "code"),
            ".tsx": ("typescript", "code"),
            ".lean": ("lean", "code"),
            ".hlean": ("lean", "code"),
            ".c": ("c", "code"),
            ".h": ("c", "code"),
            ".cpp": ("cpp", "code"),
            ".swift": ("swift", "code"),
            ".sh": ("shell", "code"),
            ".bash": ("shell", "code"),
            ".zsh": ("shell", "code"),
            ".md": ("markdown", "prose"),
            ".txt": ("text", "prose"),
            ".json": ("json", "data"),
            ".jsonl": ("jsonl", "data"),
            ".toml": ("toml", "config"),
            ".yaml": ("yaml", "config"),
            ".yml": ("yaml", "config"),
            ".html": ("html", "markup"),
            ".css": ("css", "code"),
            ".golden": ("golden", "data"),
            ".tryscript.md": ("markdown", "prose"),
        }.items(),
        key=lambda kv: (-len(kv[0]), kv[0]),
    )
)

_STDLIB_EXTERNALS: frozenset[str] = frozenset(sys.stdlib_module_names) | frozenset(
    {
        "std",
        "core",
        "alloc",
        "node:fs",
        "node:path",
        "node:child_process",
        "node:os",
        "node:url",
        "node:crypto",
        "node:process",
    }
)

# --- Rust lightweight spike scanner -------------------------------------------

RUST_DECL_RE = re.compile(
    r"^[ \t]*(?P<vis>pub(?:\([^)]*\))?[ \t]+)?"
    r"(?P<async>async[ \t]+)?"
    r"(?P<unsafe>unsafe[ \t]+)?"
    r"(?P<kind>struct|enum|trait|type|fn|const|static|mod|macro_rules!|impl)\b"
    r"(?P<rest>[^\n]*)",
    re.MULTILINE,
)
RUST_IDENT_RE = re.compile(r"\b([A-Za-z_][A-Za-z0-9_]*)\b")
RUST_USE_RE = re.compile(r"^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?use[ \t]+([^;]+);", re.MULTILINE)
RUST_MOD_DECL_RE = re.compile(
    r"^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?mod[ \t]+([A-Za-z_][A-Za-z0-9_]*)[ \t]*;", re.MULTILINE
)
RUST_IMPL_FOR_RE = re.compile(
    r"impl(?:<[^>]*>)?[ \t]+(?:(?P<trait>[A-Za-z_][A-Za-z0-9_:]*)(?:<[^>]*>)?[ \t]+for[ \t]+)?(?P<target>[A-Za-z_][A-Za-z0-9_:]*)"
)

JS_IMPORT_RE = re.compile(
    r"""(?:import\s+(?:[^'"]*?\s+from\s+)?|export\s+[^'"]*?\s+from\s+|require\s*\(\s*|import\s*\(\s*)['"]([^'"]+)['"]"""
)
JS_DECL_RE = re.compile(
    r"^[ \t]*(?:export[ \t]+(?:default[ \t]+)?)?(?:async[ \t]+)?(?P<kind>function|class|interface|type)\s+(?P<name>[A-Za-z_$][A-Za-z0-9_$]*)",
    re.MULTILINE,
)

MD_LINK_RE = re.compile(r"\[[^\]]+\]\(([^)#?\s]+)(?:#[^)]*)?\)")
_RUST_CHAR_LIT_RE = re.compile(r"'(?:\\(?:x[0-9A-Fa-f]{2}|u\{[0-9A-Fa-f_]+\}|.)|[^'\\\n])'")


def _extract_cargo_path_deps(text: str) -> list[tuple[str, str]]:
    """Extract (dep_name, path) entries from Cargo.toml using stdlib tomllib."""
    try:
        doc = tomllib.loads(text)
    except tomllib.TOMLDecodeError:
        return []
    deps: list[tuple[str, str]] = []
    tables: list[dict[str, Any]] = []
    for section in ("dependencies", "dev-dependencies", "build-dependencies"):
        tbl = doc.get(section)
        if isinstance(tbl, dict):
            tables.append(cast("dict[str, Any]", tbl))
    target_tbl = doc.get("target")
    if isinstance(target_tbl, dict):
        for cfg_tbl in cast("dict[str, Any]", target_tbl).values():
            if isinstance(cfg_tbl, dict):
                cfg_dict = cast("dict[str, Any]", cfg_tbl)
                for section in ("dependencies", "dev-dependencies", "build-dependencies"):
                    tbl = cfg_dict.get(section)
                    if isinstance(tbl, dict):
                        tables.append(cast("dict[str, Any]", tbl))
    for tbl in tables:
        for dep_name, spec in tbl.items():
            if isinstance(spec, dict):
                spec_dict = cast("dict[str, Any]", spec)
                dep_path = spec_dict.get("path")
                if isinstance(dep_path, str):
                    deps.append((dep_name, dep_path))
    return deps


def _strip_rust_comments_and_strings(text: str) -> str:
    """Replace Rust comments (// and nested /* ... */) and string/char literals with
    spaces while preserving exact length and newline positions."""
    out: list[str] = []
    n = len(text)
    i = 0

    def is_ident_char(ch: str) -> bool:
        return ch.isalnum() or ch == "_"

    while i < n:
        ch = text[i]
        nxt = text[i + 1] if i + 1 < n else ""

        # Line comment // ...
        if ch == "/" and nxt == "/":
            while i < n and text[i] != "\n":
                out.append(" ")
                i += 1
            continue

        # Nested block comment /* ... */
        if ch == "/" and nxt == "*":
            depth = 1
            out.append("  ")
            i += 2
            while i < n and depth > 0:
                c = text[i]
                nc = text[i + 1] if i + 1 < n else ""
                if c == "\n":
                    out.append("\n")
                    i += 1
                elif c == "/" and nc == "*":
                    depth += 1
                    out.append("  ")
                    i += 2
                elif c == "*" and nc == "/":
                    depth -= 1
                    out.append("  ")
                    i += 2
                else:
                    out.append(" ")
                    i += 1
            continue

        prev_ident = i > 0 and is_ident_char(text[i - 1])

        # Raw strings: r"...", r#"..."#, br#"..."#, cr#"..."#
        if not prev_ident and (ch == "r" or (ch in ("b", "c") and nxt == "r")):
            j = i + (2 if ch in ("b", "c") else 1)
            hashes = 0
            while j < n and text[j] == "#":
                hashes += 1
                j += 1
            if j < n and text[j] == '"':
                out.append(" " * (j - i + 1))
                i = j + 1
                closing = '"' + ("#" * hashes)
                while i < n:
                    if text.startswith(closing, i):
                        out.append(" " * len(closing))
                        i += len(closing)
                        break
                    out.append("\n" if text[i] == "\n" else " ")
                    i += 1
                continue

        # Byte char literal b'...' or char literal '...' (without matching lifetimes like 'a)
        if not prev_ident and ch == "b" and nxt == "'":
            m_bchr = _RUST_CHAR_LIT_RE.match(text, i + 1)
            if m_bchr is not None:
                out.append(" " * (m_bchr.end() - i))
                i = m_bchr.end()
                continue
        if ch == "'":
            m_chr = _RUST_CHAR_LIT_RE.match(text, i)
            if m_chr is not None:
                out.append(" " * (m_chr.end() - i))
                i = m_chr.end()
                continue

        # Normal string, byte string b"...", or C string c"..."
        if ch == '"' or (not prev_ident and ch in ("b", "c") and nxt == '"'):
            start_q = i if ch == '"' else i + 1
            out.append(" " * (start_q - i + 1))
            i = start_q + 1
            escaped = False
            while i < n:
                c = text[i]
                out.append("\n" if c == "\n" else " ")
                i += 1
                if escaped:
                    escaped = False
                elif c == "\\":
                    escaped = True
                elif c == '"':
                    break
            continue

        out.append(ch)
        i += 1

    return "".join(out)


def classify_file(rel_path: str) -> tuple[str, str]:
    lower = rel_path.lower()
    if lower.endswith("makefile") or posixpath.basename(lower) == "makefile":
        return ("make", "config")
    for suffix, pair in EXT_CLASSIFICATION.items():
        if lower.endswith(suffix):
            return pair
    return ("other", "other")


def is_test_path(rel_path: str) -> bool:
    parts = rel_path.lower().split("/")
    name = parts[-1]
    return (
        "tests" in parts
        or "test" in parts
        or "fixtures" in parts
        or "testdata" in parts
        or "golden" in parts
        or name.startswith("test_")
        or name.endswith("_test.rs")
        or name.endswith("_tests.rs")
        or name.endswith(".test.js")
        or name.endswith(".test.ts")
        or name.endswith(".tryscript.md")
    )


def count_lines(text: str, file_type: str) -> tuple[int, int, int]:
    """Return (code_lines, comment_lines, blank_lines)."""
    code = comment = blank = 0
    in_block = False
    for raw in text.splitlines():
        s = raw.strip()
        if not s:
            blank += 1
            continue
        if file_type in {"rust", "javascript", "typescript", "c", "cpp", "swift", "css"}:
            if in_block:
                comment += 1
                if "*/" in s:
                    in_block = False
                continue
            if s.startswith("/*"):
                comment += 1
                if "*/" not in s[2:]:
                    in_block = True
                continue
            if s.startswith("//"):
                comment += 1
                continue
        elif file_type in {"python", "shell", "yaml", "toml", "make"}:
            if s.startswith("#"):
                comment += 1
                continue
        elif file_type == "lean":
            if in_block:
                comment += 1
                if "-/" in s:
                    in_block = False
                continue
            if s.startswith("/-"):
                comment += 1
                if "-/" not in s[2:]:
                    in_block = True
                continue
            if s.startswith("--"):
                comment += 1
                continue
        code += 1
    return code, comment, blank


def line_starts(text: str) -> list[int]:
    starts = [0]
    for idx, ch in enumerate(text):
        if ch == "\n":
            starts.append(idx + 1)
    return starts


def offset_to_line(starts: list[int], offset: int) -> int:
    return bisect.bisect_right(starts, offset)  # 1-based


def expand_rust_use_tree(expr: str) -> list[str]:
    """Expand a Rust `use` expression into flat path strings."""
    expr = re.sub(r"//[^\n]*", "", expr)
    expr = re.sub(r"\s+", " ", expr).strip()
    if not expr:
        return []

    def parse_group(prefix: str, body: str) -> list[str]:
        items: list[str] = []
        depth = 0
        start = 0
        for i, ch in enumerate(body):
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
            elif ch == "," and depth == 0:
                items.append(body[start:i].strip())
                start = i + 1
        tail = body[start:].strip()
        if tail:
            items.append(tail)
        out: list[str] = []
        for item in items:
            if not item:
                continue
            out.extend(expand_one(f"{prefix}{item}"))
        return out

    def expand_one(part: str) -> list[str]:
        part = part.strip()
        if not part:
            return []
        brace = part.find("{")
        if brace != -1 and part.endswith("}"):
            prefix = part[:brace].strip()
            inner = part[brace + 1 : -1]
            return parse_group(prefix, inner)
        # strip `as alias`
        clean = re.split(r"\s+as\s+", part, maxsplit=1)[0].strip()
        return [clean] if clean else []

    return expand_one(expr)


def extract_rust_file(
    file_key: str,
    rel_path: str,
    text: str,
    crate_root: str,
    *,
    stripped: str | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, str]]:
    """Extract Rust entities, raw imports/implements/uses, and exported type map."""
    scan_text = _strip_rust_comments_and_strings(text) if stripped is None else stripped
    starts = line_starts(scan_text)
    entities: list[dict[str, Any]] = []
    raw_edges: list[dict[str, Any]] = []
    exported_types: dict[str, str] = {}
    seen_entity_keys: Counter[str] = Counter()

    # Extract every declaration (top-level items, impl methods, nested module items, test fns)
    for m in RUST_DECL_RE.finditer(scan_text):
        line_start = scan_text.rfind("\n", 0, m.start()) + 1
        indent = m.start() - line_start
        kind_kw = m.group("kind")
        rest = m.group("rest").strip()
        if kind_kw == "mod" and rest.endswith(";"):
            continue  # external module declaration handled as import edge below
        if kind_kw == "impl":
            im = RUST_IMPL_FOR_RE.match("impl " + rest)
            if not im:
                continue
            trait_name = im.group("trait")
            target_name = im.group("target").split("::")[-1]
            if not target_name:
                continue
            if trait_name:
                short_trait = trait_name.split("::")[-1]
                name = f"{short_trait} for {target_name}"
                raw_edges.append(
                    {
                        "from": file_key,
                        "kind": "implements",
                        "text": f"{short_trait} -> {target_name}",
                        "trait": short_trait,
                        "target": target_name,
                        "crate_root": crate_root,
                        "producer": "spike-rust",
                    }
                )
            else:
                name = target_name
            ekind = "impl"
        else:
            id_m = RUST_IDENT_RE.search(rest)
            if not id_m:
                continue
            name = id_m.group(1)
            ekind = {
                "struct": "struct",
                "enum": "enum",
                "trait": "trait",
                "type": "type_alias",
                "fn": "method" if indent > 0 else "function",
                "const": "constant",
                "static": "constant",
                "mod": "namespace",
                "macro_rules!": "macro",
            }[kind_kw]

        line_no = offset_to_line(starts, m.start())
        base_key = f"{file_key}:{ekind}:{name}"
        seen_entity_keys[base_key] += 1
        ekey = (
            base_key
            if seen_entity_keys[base_key] == 1
            else f"{base_key}#{seen_entity_keys[base_key]}"
        )
        entity = {
            "key": ekey,
            "kind": "entity",
            "file": file_key,
            "parent": file_key,
            "entity_kind": ekind,
            "name": name,
            "producer": "spike-rust",
            "start": m.start(),
            "end": min(len(scan_text), m.end() + 40),
            "lines": [line_no, line_no],
            "async": bool(m.group("async")),
            "visibility": "pub" if m.group("vis") else "private",
        }
        entities.append(entity)
        if ekind in {"struct", "enum", "trait", "type_alias"} and m.group("vis"):
            exported_types[name] = ekey

    # `mod child;` declarations -> direct file import
    for m in RUST_MOD_DECL_RE.finditer(scan_text):
        mod_name = m.group(1)
        raw_edges.append(
            {
                "from": file_key,
                "kind": "imports",
                "text": f"mod {mod_name}",
                "rust_mod": mod_name,
                "crate_root": crate_root,
                "producer": "spike-rust",
            }
        )

    # `use ...;` statements
    for m in RUST_USE_RE.finditer(scan_text):
        for path_expr in expand_rust_use_tree(m.group(1)):
            raw_edges.append(
                {
                    "from": file_key,
                    "kind": "imports",
                    "text": path_expr,
                    "rust_use": path_expr,
                    "crate_root": crate_root,
                    "producer": "spike-rust",
                }
            )

    return entities, raw_edges, exported_types


def extract_python_file(
    file_key: str,
    rel_path: str,
    text: str,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], str]:
    """Extract Python declarations & imports via stdlib ast."""
    try:
        tree = ast.parse(text, filename=rel_path)
    except SyntaxError:
        return [], [], "unreliable"

    entities: list[dict[str, Any]] = []
    raw_edges: list[dict[str, Any]] = []
    seen_keys: Counter[str] = Counter()

    def make_key(parent_k: str, kind: str, name: str) -> str:
        base = f"{parent_k}:{kind}:{name}"
        seen_keys[base] += 1
        return base if seen_keys[base] == 1 else f"{base}#{seen_keys[base]}"

    for node in tree.body:
        if isinstance(node, ast.ClassDef):
            ckey = make_key(file_key, "class", node.name)
            entities.append(
                {
                    "key": ckey,
                    "kind": "entity",
                    "file": file_key,
                    "parent": file_key,
                    "entity_kind": "class",
                    "name": node.name,
                    "producer": "spike-python",
                    "lines": [node.lineno, getattr(node, "end_lineno", node.lineno) or node.lineno],
                    "async": False,
                }
            )
            for base in node.bases:
                if isinstance(base, ast.Name):
                    raw_edges.append(
                        {
                            "from": ckey,
                            "from_file": file_key,
                            "kind": "extends",
                            "text": base.id,
                            "py_base": base.id,
                            "producer": "spike-python",
                        }
                    )
                elif isinstance(base, ast.Attribute):
                    raw_edges.append(
                        {
                            "from": ckey,
                            "from_file": file_key,
                            "kind": "extends",
                            "text": base.attr,
                            "py_base": base.attr,
                            "producer": "spike-python",
                        }
                    )
            for item in node.body:
                if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    ek = "constructor" if item.name == "__init__" else "method"
                    mkey = make_key(ckey, ek, item.name)
                    entities.append(
                        {
                            "key": mkey,
                            "kind": "entity",
                            "file": file_key,
                            "parent": ckey,
                            "entity_kind": ek,
                            "name": item.name,
                            "producer": "spike-python",
                            "lines": [
                                item.lineno,
                                getattr(item, "end_lineno", item.lineno) or item.lineno,
                            ],
                            "async": isinstance(item, ast.AsyncFunctionDef),
                        }
                    )
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            fkey = make_key(file_key, "function", node.name)
            entities.append(
                {
                    "key": fkey,
                    "kind": "entity",
                    "file": file_key,
                    "parent": file_key,
                    "entity_kind": "function",
                    "name": node.name,
                    "producer": "spike-python",
                    "lines": [node.lineno, getattr(node, "end_lineno", node.lineno) or node.lineno],
                    "async": isinstance(node, ast.AsyncFunctionDef),
                }
            )

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                raw_edges.append(
                    {
                        "from": file_key,
                        "kind": "imports",
                        "text": alias.name,
                        "py_module": alias.name,
                        "py_level": 0,
                        "producer": "spike-python",
                    }
                )
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            if mod:
                raw_edges.append(
                    {
                        "from": file_key,
                        "kind": "imports",
                        "text": ("." * node.level) + mod,
                        "py_module": mod,
                        "py_level": node.level,
                        "producer": "spike-python",
                    }
                )
            else:
                for alias in node.names:
                    raw_edges.append(
                        {
                            "from": file_key,
                            "kind": "imports",
                            "text": ("." * node.level) + alias.name,
                            "py_module": "",
                            "py_level": node.level,
                            "py_name": alias.name,
                            "producer": "spike-python",
                        }
                    )

    return entities, raw_edges, "complete"


def extract_js_file(
    file_key: str,
    text: str,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    starts = line_starts(text)
    entities: list[dict[str, Any]] = []
    raw_edges: list[dict[str, Any]] = []
    seen: Counter[str] = Counter()

    for m in JS_DECL_RE.finditer(text):
        kind_kw = m.group("kind")
        name = m.group("name")
        ekind = "type_alias" if kind_kw == "type" else kind_kw
        base = f"{file_key}:{ekind}:{name}"
        seen[base] += 1
        ekey = base if seen[base] == 1 else f"{base}#{seen[base]}"
        ln = offset_to_line(starts, m.start())
        entities.append(
            {
                "key": ekey,
                "kind": "entity",
                "file": file_key,
                "parent": file_key,
                "entity_kind": ekind,
                "name": name,
                "producer": "spike-js",
                "lines": [ln, ln],
            }
        )

    for m in JS_IMPORT_RE.finditer(text):
        spec = m.group(1)
        raw_edges.append(
            {
                "from": file_key,
                "kind": "imports",
                "text": spec,
                "js_spec": spec,
                "producer": "spike-js",
            }
        )

    return entities, raw_edges


def extract_markdown_links(file_key: str, text: str) -> list[dict[str, Any]]:
    raw_edges: list[dict[str, Any]] = []
    for m in MD_LINK_RE.finditer(text):
        target = m.group(1).strip()
        if not target or target.startswith(("http://", "https://", "mailto:", "file://", "#")):
            continue
        raw_edges.append(
            {
                "from": file_key,
                "kind": "imports",
                "text": target,
                "md_link": target,
                "producer": "spike-markdown",
            }
        )
    return raw_edges


_NATIVE_CODE_FILE_TYPES: frozenset[str] = frozenset(
    {"rust", "python", "javascript", "typescript", "lean"}
)

_SPIKE_PRODUCERS: tuple[dict[str, Any], ...] = (
    {"id": "spike-rust", "version": 1},
    {"id": "spike-python", "version": 1},
    {"id": "spike-js", "version": 1},
    {"id": "spike-markdown", "version": 1},
)

_JS_TO_TS_EXTS: Mapping[str, tuple[str, ...]] = {
    ".js": (".ts", ".tsx"),
    ".jsx": (".tsx",),
    ".mjs": (".mts",),
    ".cjs": (".cts",),
}

_JS_RESOLVE_EXTS: tuple[str, ...] = (
    ".js",
    ".mjs",
    ".cjs",
    ".jsx",
    ".ts",
    ".mts",
    ".cts",
    ".tsx",
)


def _strip_generic_args(raw: str, open_ch: str, close_ch: str) -> str:
    """Remove balanced generic/type-parameter groups such as `<...>` or `[...]`."""
    out: list[str] = []
    depth = 0
    for ch in raw:
        if ch == open_ch:
            depth += 1
        elif ch == close_ch:
            if depth > 0:
                depth -= 1
        elif depth == 0:
            out.append(ch)
    return "".join(out).strip()


def _clean_rust_type_target(raw: str) -> str:
    cleaned = _strip_generic_args(raw, "<", ">").strip()
    if cleaned.startswith("for "):
        cleaned = cleaned[4:].strip()
    cleaned = cleaned.lstrip(":").strip()
    if not cleaned:
        return ""
    return cleaned.split("::")[-1].strip()


def _clean_python_type_target(raw: str) -> str:
    cleaned = _strip_generic_args(raw, "[", "]").strip()
    if not cleaned:
        return ""
    return cleaned.split(".")[-1].strip()


def _clean_js_type_target(raw: str) -> str:
    cleaned = _strip_generic_args(raw, "<", ">").strip()
    if not cleaned:
        return ""
    return cleaned.split(".")[-1].strip()


def _clean_lean_type_target(raw: str) -> str:
    stripped = raw.strip()
    if not stripped:
        return ""
    head = stripped.split()[0]
    return head.split(".")[-1].strip()


def _pick_owner(
    owners: Sequence[str],
    *,
    src_key: str,
    src_file_key: str,
    src_file_rel: str,
    file_nodes: Mapping[str, dict[str, Any]],
    entity_to_file_rel: Mapping[str, str],
    crate_root: str = "",
) -> str:
    """Pick the best owner for a symbol reference.

    Priority:
      1. Same-file owner (prevents spurious cross-file edges when a file defines a local
         trait/interface/class sharing a name with an alphabetically earlier file).
      2. Same-crate owner (Rust).
      3. Same-directory owner.
      4. First registered owner.
    """
    same_file_other = [
        o
        for o in owners
        if (o == src_file_key or o.startswith(src_file_key + ":")) and o != src_key
    ]
    if same_file_other:
        return same_file_other[0]
    if src_key == src_file_key and src_file_key in owners:
        return src_file_key

    candidates = [o for o in owners if o != src_key] or list(owners)

    def _owner_rel(owner_key: str) -> str:
        if owner_key in file_nodes:
            return str(file_nodes[owner_key]["path"])
        return entity_to_file_rel.get(owner_key, "")

    if crate_root:
        same_crate = [
            o
            for o in candidates
            if _owner_rel(o).startswith(crate_root + "/") or _owner_rel(o) == crate_root
        ]
        if same_crate:
            return same_crate[0]

    src_dir = posixpath.dirname(src_file_rel)
    same_dir = [o for o in candidates if posixpath.dirname(_owner_rel(o)) == src_dir]
    if same_dir:
        return same_dir[0]

    return candidates[0]


def _convert_native_file_structure(
    file_key: str,
    rel_path: str,
    file_type: str,
    crate_root: str,
    native_entities: Sequence[NativeEntity],
    native_edges: Sequence[NativeEdge],
    *,
    include_entities: bool,
    rust_type_owners: dict[str, list[str]],
    rust_trait_owners: dict[str, list[str]],
    py_class_owners: dict[str, list[str]],
    js_type_owners: dict[str, list[str]],
    lean_class_owners: dict[str, list[str]],
    entity_to_file_rel: dict[str, str],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Convert native `fdu` AST entities and edges for one file into vizz graph records."""
    entities: list[dict[str, Any]] = []
    raw_edges: list[dict[str, Any]] = []
    native_to_vizz_key: dict[str, str] = {}
    seen_keys: Counter[str] = Counter()

    for ent in native_entities:
        parent_vizz = (
            native_to_vizz_key.get(ent.parent_native_key, file_key)
            if ent.parent_native_key is not None
            else file_key
        )
        base_key = f"{parent_vizz}:{ent.entity_kind}:{ent.name}"
        seen_keys[base_key] += 1
        ekey = base_key if seen_keys[base_key] == 1 else f"{base_key}#{seen_keys[base_key]}"
        native_to_vizz_key[ent.native_key] = ekey

        if ent.language == "rust":
            if ent.entity_kind == "trait":
                rust_trait_owners[ent.name].append(file_key)
            if (
                ent.entity_kind in {"struct", "enum", "union", "trait", "type_alias"}
                and ent.visibility == "pub"
            ):
                rust_type_owners[ent.name].append(file_key)
        elif ent.language == "python":
            if ent.entity_kind == "class":
                owner_key = ekey if include_entities else file_key
                py_class_owners[ent.name].append(owner_key)
                if include_entities:
                    entity_to_file_rel[ekey] = rel_path
        elif ent.language in {"javascript", "jsx", "typescript", "tsx"}:
            if ent.entity_kind in {"class", "interface"}:
                js_type_owners[ent.name].append(file_key)
        elif ent.language == "lean" and ent.entity_kind in {"class", "struct"}:
            lean_class_owners[ent.name].append(file_key)

        if include_entities:
            ent_rec: dict[str, Any] = {
                "key": ekey,
                "kind": "entity",
                "file": file_key,
                "parent": parent_vizz,
                "entity_kind": ent.entity_kind,
                "name": ent.name,
                "producer": ent.producer,
                "lines": [ent.line_start, ent.line_end],
                "async": ent.is_async,
            }
            if ent.byte_start is not None:
                ent_rec["start"] = ent.byte_start
            if ent.byte_end is not None:
                ent_rec["end"] = ent.byte_end
            if ent.visibility is not None:
                ent_rec["visibility"] = ent.visibility
            if ent.modifiers:
                ent_rec["modifiers"] = list(ent.modifiers)
            entities.append(ent_rec)

    for nedge in native_edges:
        lang = nedge.language or file_type
        if lang == "rust":
            if nedge.kind == "imports":
                raw_edges.append(
                    {
                        "from": file_key,
                        "kind": "imports",
                        "text": nedge.target,
                        "rust_use": nedge.target,
                        "crate_root": crate_root,
                        "producer": nedge.producer,
                    }
                )
            elif nedge.kind in {"implements", "inherits"}:
                short_trait = _clean_rust_type_target(nedge.target)
                if short_trait:
                    raw_edges.append(
                        {
                            "from": file_key,
                            "kind": "extends" if nedge.kind == "inherits" else "implements",
                            "text": short_trait,
                            "trait": short_trait,
                            "crate_root": crate_root,
                            "producer": nedge.producer,
                        }
                    )
        elif lang == "python":
            if nedge.kind == "imports":
                lvl = len(nedge.target) - len(nedge.target.lstrip("."))
                mod = nedge.target[lvl:]
                raw_edges.append(
                    {
                        "from": file_key,
                        "kind": "imports",
                        "text": nedge.target,
                        "py_module": mod,
                        "py_level": lvl,
                        "py_native_rel": True,
                        "producer": nedge.producer,
                    }
                )
            elif nedge.kind == "inherits":
                src_key = (
                    native_to_vizz_key.get(nedge.source_native_key, file_key)
                    if include_entities
                    else file_key
                )
                base_name = _clean_python_type_target(nedge.target)
                if base_name:
                    raw_edges.append(
                        {
                            "from": src_key,
                            "from_file": file_key,
                            "kind": "extends",
                            "text": base_name,
                            "py_base": base_name,
                            "producer": nedge.producer,
                        }
                    )
        elif lang in {"javascript", "jsx", "typescript", "tsx"}:
            if nedge.kind == "imports":
                raw_edges.append(
                    {
                        "from": file_key,
                        "kind": "imports",
                        "text": nedge.target,
                        "js_spec": nedge.target,
                        "producer": nedge.producer,
                    }
                )
            elif nedge.kind in {"inherits", "implements"}:
                base_name = _clean_js_type_target(nedge.target)
                if base_name:
                    raw_edges.append(
                        {
                            "from": file_key,
                            "kind": "extends" if nedge.kind == "inherits" else "implements",
                            "text": base_name,
                            "js_base": base_name,
                            "producer": nedge.producer,
                        }
                    )
        elif lang == "lean":
            if nedge.kind == "imports":
                raw_edges.append(
                    {
                        "from": file_key,
                        "kind": "imports",
                        "text": nedge.target,
                        "lean_import": nedge.target,
                        "producer": nedge.producer,
                    }
                )
            elif nedge.kind in {"implements", "inherits"}:
                cls_name = _clean_lean_type_target(nedge.target)
                if cls_name:
                    raw_edges.append(
                        {
                            "from": file_key,
                            "kind": "extends" if nedge.kind == "inherits" else "implements",
                            "text": cls_name,
                            "lean_class": cls_name,
                            "producer": nedge.producer,
                        }
                    )

    return entities, raw_edges


def extract_slice(
    root_dir: Path,
    root_label: str,
    include_entities: bool = True,
    *,
    use_fdu: bool = True,
    _snapshot: FduNativeSnapshot | None = None,
) -> dict[str, Any]:
    """Walk root_dir and build a complete fdu.graph/1 JSON document."""
    root_key = root_label
    dir_nodes: dict[str, dict[str, Any]] = {}
    file_nodes: dict[str, dict[str, Any]] = {}
    entity_nodes: list[dict[str, Any]] = []
    raw_edges: list[dict[str, Any]] = []

    # Map relative paths -> file keys
    path_to_file_key: dict[str, str] = {}
    # Language-specific symbol lookup tables
    rust_crates: dict[str, str] = {}  # crate_name -> src dir rel_path
    rust_type_owners: dict[str, list[str]] = defaultdict(list)  # TypeName -> [file_key]
    rust_trait_owners: dict[str, list[str]] = defaultdict(list)  # TraitName -> [file_key]
    py_class_owners: dict[str, list[str]] = defaultdict(list)  # ClassName -> [entity_or_file_key]
    js_type_owners: dict[str, list[str]] = defaultdict(list)  # Class/Interface -> [file_key]
    lean_class_owners: dict[str, list[str]] = defaultdict(list)  # Class/Struct -> [file_key]
    entity_to_file_rel: dict[str, str] = {}

    def ensure_dir(rel_dir: str) -> str:
        dkey = f"{root_key}:{rel_dir}"
        if dkey in dir_nodes:
            return dkey
        if rel_dir == "":
            parent_key = None
            name = root_label
        else:
            parent_rel = posixpath.dirname(rel_dir)
            parent_key = ensure_dir(parent_rel)
            name = posixpath.basename(rel_dir)
        dir_nodes[dkey] = {
            "key": dkey,
            "kind": "dir",
            "root": root_key,
            "name": name,
            "path": rel_dir,
            "parent": parent_key,
            "bytes": 0,
            "metrics": {
                "code_lines": 0,
                "comment_lines": 0,
                "blank_lines": 0,
                "files": 0,
                "entities": 0,
            },
        }
        return dkey

    ensure_dir("")

    # Pass 1: Discover all files & directories (prefer native fdu snapshot when enabled)
    discovered_files: list[tuple[str, Path]] = []
    walk_errors: list[str] = []

    def _on_walk_error(err: OSError) -> None:
        target = str(err.filename or err)
        walk_errors.append(target)
        warn_stderr(f"warning: skipping unreadable directory {target}: {err.strerror or err}")

    native_snapshot: FduNativeSnapshot | None = _snapshot
    if native_snapshot is None and use_fdu:
        native_snapshot = extract_native_snapshot(root_dir, skip_dirs=frozenset(SKIP_DIRS))

    use_native_structure = native_snapshot is not None and native_snapshot.structure_available
    native_files_by_path = (
        {rec.rel_path: rec for rec in native_snapshot.files} if native_snapshot is not None else {}
    )

    if native_snapshot is not None:
        unreadable_set = set(native_snapshot.unreadable_dirs)
        warned_dirs: set[str] = set()
        for msg in native_snapshot.walk_errors:
            head, sep, tail = msg.partition(": ")
            if sep and head in unreadable_set:
                warned_dirs.add(head)
                warn_stderr(f"warning: skipping unreadable directory {head}: {tail}")
            else:
                warn_stderr(f"warning: scan error: {msg}")
        for udir in native_snapshot.unreadable_dirs:
            if udir not in warned_dirs:
                warn_stderr(f"warning: skipping unreadable directory {udir}")

        for frec in native_snapshot.files:
            parent_dir = posixpath.dirname(frec.rel_path)
            if parent_dir:
                ensure_dir(parent_dir)
            discovered_files.append((frec.rel_path, frec.path))
    else:
        for cur_root, dirs, files in os.walk(root_dir, followlinks=False, onerror=_on_walk_error):
            cur_p = Path(cur_root)
            dirs[:] = sorted(
                d
                for d in dirs
                if d not in SKIP_DIRS and d != ".git" and not (cur_p / d).is_symlink()
            )
            files = sorted(
                f for f in files if f not in {".git", ".DS_Store"} and not f.endswith(".pyc")
            )
            cur_rel_path = cur_p.relative_to(root_dir)
            cur_rel = "" if str(cur_rel_path) == "." else decode_fs_text(cur_rel_path.as_posix())
            ensure_dir(cur_rel)
            for fname in files:
                fpath = cur_p / fname
                if fpath.is_symlink() or not fpath.is_file():
                    continue
                rel_path = posixpath.join(cur_rel, decode_fs_text(fname))
                discovered_files.append((rel_path, fpath))

    # Identify Rust crate roots from Cargo.toml via stdlib tomllib
    for rel_path, fpath in discovered_files:
        if posixpath.basename(rel_path) == "Cargo.toml":
            try:
                content = fpath.read_text(encoding="utf-8", errors="replace")
                cargo_doc = tomllib.loads(content)
            except (OSError, tomllib.TOMLDecodeError):
                continue
            pkg = cargo_doc.get("package")
            if isinstance(pkg, dict):
                pkg_name = cast("dict[str, Any]", pkg).get("name")
                if isinstance(pkg_name, str):
                    crate_name = pkg_name.replace("-", "_")
                    crate_dir = posixpath.dirname(rel_path)
                    src_dir = posixpath.join(crate_dir, "src")
                    rust_crates[crate_name] = src_dir

    def _find_rust_crate_root(rel_path: str) -> str:
        for _cname, sdir in sorted(rust_crates.items(), key=lambda kv: -len(kv[1])):
            if rel_path.startswith(sdir + "/") or rel_path == sdir:
                return sdir
            parent_crate = posixpath.dirname(sdir)
            if parent_crate and rel_path.startswith(parent_crate + "/"):
                return sdir
        return ""

    # Pass 2: Extract metrics, declarations, raw edges, and coverage
    coverage_counts: Counter[str] = Counter()
    native_struct_outcomes: Counter[str] = Counter()
    used_spike_producers: set[str] = set()
    rust_stripped_text: dict[str, str] = {}
    native_max_file_bytes = default_max_file_bytes() if use_native_structure else 4_194_304

    for rel_path, fpath in discovered_files:
        parent_rel = posixpath.dirname(rel_path)
        parent_key = ensure_dir(parent_rel)
        fkey = f"{root_key}:{rel_path}"
        path_to_file_key[rel_path] = fkey
        file_type, family = classify_file(rel_path)
        if file_type == "other" and rel_path in native_files_by_path:
            nrec = native_files_by_path[rel_path]
            if nrec.file_type:
                file_type = nrec.file_type
            if nrec.family:
                family = nrec.family
        test_flag = is_test_path(rel_path)

        file_entities: list[dict[str, Any]] = []
        file_coverage: list[dict[str, Any]] = []

        if use_native_structure:
            assert native_snapshot is not None
            n_metrics = native_snapshot.metrics_by_path.get(rel_path)
            if n_metrics is not None:
                fsize = n_metrics.bytes
                code_lines, comment_lines, blank_lines = n_metrics.line_counts()
            else:
                try:
                    fsize = fpath.stat().st_size
                except OSError:
                    fsize = 0
                code_lines = comment_lines = blank_lines = 0

            is_cargo_toml = posixpath.basename(rel_path) == "Cargo.toml"
            if file_type in _NATIVE_CODE_FILE_TYPES:
                crate_root = _find_rust_crate_root(rel_path) if file_type == "rust" else ""
                native_ents = native_snapshot.entities_by_path.get(rel_path) or ()
                native_edgs = native_snapshot.edges_by_path.get(rel_path) or ()
                ents, edges = _convert_native_file_structure(
                    fkey,
                    rel_path,
                    file_type,
                    crate_root,
                    native_ents,
                    native_edgs,
                    include_entities=include_entities,
                    rust_type_owners=rust_type_owners,
                    rust_trait_owners=rust_trait_owners,
                    py_class_owners=py_class_owners,
                    js_type_owners=js_type_owners,
                    lean_class_owners=lean_class_owners,
                    entity_to_file_rel=entity_to_file_rel,
                )
                file_entities = ents
                raw_edges.extend(edges)

                # For Rust, keep comment/string-stripped text for `uses_type` and `mod child;`
                # external module imports (syn-rust emits `mod child;` as a namespace node).
                if file_type == "rust" and fsize <= 2_000_000:
                    try:
                        rust_text = fpath.read_text(encoding="utf-8")
                    except (OSError, UnicodeDecodeError):
                        rust_text = ""
                    if rust_text:
                        stripped = _strip_rust_comments_and_strings(rust_text)
                        rust_stripped_text[fkey] = stripped
                        for m in RUST_MOD_DECL_RE.finditer(stripped):
                            mod_name = m.group(1)
                            raw_edges.append(
                                {
                                    "from": fkey,
                                    "kind": "imports",
                                    "text": f"mod {mod_name}",
                                    "rust_mod": mod_name,
                                    "crate_root": crate_root,
                                    "producer": "fdu-syn-rust",
                                }
                            )

                native_prod = LANGUAGE_TO_PRODUCER.get(file_type, "fdu-native")
                struct_outcome = native_snapshot.file_outcomes.get(rel_path)
                if struct_outcome is None:
                    struct_outcome = "capped" if fsize > native_max_file_bytes else "complete"
                file_coverage.append({"producer": native_prod, "outcome": struct_outcome})
                coverage_counts[struct_outcome] += 1
                native_struct_outcomes[struct_outcome] += 1
            elif file_type == "markdown":
                if fsize > 2_000_000:
                    file_coverage.append({"producer": None, "outcome": "capped"})
                    coverage_counts["capped"] += 1
                else:
                    try:
                        md_text = fpath.read_text(encoding="utf-8")
                    except (OSError, UnicodeDecodeError):
                        file_coverage.append({"producer": None, "outcome": "unread"})
                        coverage_counts["unread"] += 1
                    else:
                        raw_edges.extend(extract_markdown_links(fkey, md_text))
                        file_coverage.append({"producer": "spike-markdown", "outcome": "complete"})
                        coverage_counts["complete"] += 1
                        used_spike_producers.add("spike-markdown")
            elif is_cargo_toml:
                if fsize > 2_000_000:
                    file_coverage.append({"producer": None, "outcome": "capped"})
                    coverage_counts["capped"] += 1
                else:
                    try:
                        cargo_text = fpath.read_text(encoding="utf-8")
                    except (OSError, UnicodeDecodeError):
                        file_coverage.append({"producer": None, "outcome": "unread"})
                        coverage_counts["unread"] += 1
                    else:
                        for dep_name, dep_path in _extract_cargo_path_deps(cargo_text):
                            dep_rel = posixpath.normpath(
                                posixpath.join(parent_rel, dep_path, "Cargo.toml")
                            )
                            raw_edges.append(
                                {
                                    "from": fkey,
                                    "kind": "imports",
                                    "text": f"cargo:{dep_name}",
                                    "cargo_target": dep_rel,
                                    "producer": "spike-rust",
                                }
                            )
                        file_coverage.append({"producer": "spike-rust", "outcome": "complete"})
                        coverage_counts["complete"] += 1
                        used_spike_producers.add("spike-rust")
            elif family == "code":
                file_coverage.append({"producer": None, "outcome": "unsupported"})
                coverage_counts["unsupported"] += 1
            else:
                file_coverage.append({"producer": None, "outcome": "inapplicable"})
                coverage_counts["inapplicable"] += 1
        else:
            n_metrics = (
                native_snapshot.metrics_by_path.get(rel_path)
                if native_snapshot is not None
                else None
            )
            if n_metrics is not None:
                fsize = n_metrics.bytes
            else:
                try:
                    fsize = fpath.stat().st_size
                except OSError:
                    fsize = 0

            text = ""
            read_ok = True
            if fsize <= 2_000_000 and file_type not in {"other", "golden"}:
                try:
                    text = fpath.read_text(encoding="utf-8")
                except (OSError, UnicodeDecodeError):
                    read_ok = False
            elif fsize > 2_000_000:
                read_ok = False

            if n_metrics is not None:
                code_lines, comment_lines, blank_lines = n_metrics.line_counts()
            else:
                code_lines, comment_lines, blank_lines = (
                    count_lines(text, file_type) if (read_ok and text) else (0, 0, 0)
                )

            if not read_ok:
                outcome = "capped" if fsize > 2_000_000 else "unread"
                file_coverage.append({"producer": None, "outcome": outcome})
                coverage_counts[outcome] += 1
            elif file_type == "rust":
                crate_root = _find_rust_crate_root(rel_path)
                stripped = _strip_rust_comments_and_strings(text)
                rust_stripped_text[fkey] = stripped
                ents, edges, exp_types = extract_rust_file(
                    fkey, rel_path, text, crate_root, stripped=stripped
                )
                for e in ents:
                    if e["entity_kind"] == "trait":
                        rust_trait_owners[str(e["name"])].append(fkey)
                if include_entities:
                    file_entities = ents
                raw_edges.extend(edges)
                for tname in exp_types:
                    rust_type_owners[tname].append(fkey)
                file_coverage.append({"producer": "spike-rust", "outcome": "complete"})
                coverage_counts["complete"] += 1
            elif file_type == "python":
                ents, edges, outcome = extract_python_file(fkey, rel_path, text)
                if include_entities:
                    file_entities = ents
                    for e in ents:
                        if e["entity_kind"] == "class":
                            py_class_owners[e["name"]].append(e["key"])
                            entity_to_file_rel[str(e["key"])] = rel_path
                    raw_edges.extend(edges)
                else:
                    for e in ents:
                        if e["entity_kind"] == "class":
                            py_class_owners[e["name"]].append(fkey)
                    for edge in edges:
                        if edge.get("kind") == "extends" and "py_base" in edge:
                            raw_edges.append({**edge, "from": fkey})
                        else:
                            raw_edges.append(edge)
                file_coverage.append({"producer": "spike-python", "outcome": outcome})
                coverage_counts[outcome] += 1
            elif file_type in {"javascript", "typescript"}:
                ents, edges = extract_js_file(fkey, text)
                if include_entities:
                    file_entities = ents
                raw_edges.extend(edges)
                file_coverage.append({"producer": "spike-js", "outcome": "complete"})
                coverage_counts["complete"] += 1
            elif file_type == "markdown":
                edges = extract_markdown_links(fkey, text)
                raw_edges.extend(edges)
                file_coverage.append({"producer": "spike-markdown", "outcome": "complete"})
                coverage_counts["complete"] += 1
            elif posixpath.basename(rel_path) == "Cargo.toml":
                for dep_name, dep_path in _extract_cargo_path_deps(text):
                    dep_rel = posixpath.normpath(posixpath.join(parent_rel, dep_path, "Cargo.toml"))
                    raw_edges.append(
                        {
                            "from": fkey,
                            "kind": "imports",
                            "text": f"cargo:{dep_name}",
                            "cargo_target": dep_rel,
                            "producer": "spike-rust",
                        }
                    )
                file_coverage.append({"producer": "spike-rust", "outcome": "complete"})
                coverage_counts["complete"] += 1
            elif family == "code":
                # Shell, C, Swift, CSS, Lean (without native fdu): code files without a spike scanner
                file_coverage.append({"producer": None, "outcome": "unsupported"})
                coverage_counts["unsupported"] += 1
            else:
                file_coverage.append({"producer": None, "outcome": "inapplicable"})
                coverage_counts["inapplicable"] += 1

        file_nodes[fkey] = {
            "key": fkey,
            "kind": "file",
            "root": root_key,
            "name": posixpath.basename(rel_path),
            "path": rel_path,
            "parent": parent_key,
            "bytes": fsize,
            "classification": {"file_type": file_type, "family": family, "is_test": test_flag},
            "coverage": file_coverage,
            "metrics": {
                "code_lines": code_lines,
                "comment_lines": comment_lines,
                "blank_lines": blank_lines,
                "entities": len(file_entities),
            },
        }
        entity_nodes.extend(file_entities)

        # Roll up metrics to ancestor dirs
        cur = parent_key
        while cur is not None:
            d = dir_nodes[cur]
            d["bytes"] += fsize
            d["metrics"]["code_lines"] += code_lines
            d["metrics"]["comment_lines"] += comment_lines
            d["metrics"]["blank_lines"] += blank_lines
            d["metrics"]["files"] += 1
            d["metrics"]["entities"] += len(file_entities)
            cur = d["parent"]

    # Reconcile aggregate native `write_graph` coverage counters without double-counting
    # failed, capped, unsupported, or unreadable structured files in `complete_files`.
    if use_native_structure:
        assert native_snapshot is not None
        for outcome_key, snap_val in (
            ("unreliable", native_snapshot.parse_error_files),
            ("capped", native_snapshot.capped_files),
            ("unsupported", native_snapshot.unsupported_files),
            ("unread", native_snapshot.io_error_files),
        ):
            if snap_val > native_struct_outcomes[outcome_key]:
                delta = snap_val - native_struct_outcomes[outcome_key]
                coverage_counts[outcome_key] += delta
                coverage_counts["complete"] = max(0, coverage_counts["complete"] - delta)

    # Pass 3: Resolve edges cleanly into fdu.graph/1 format & aggregate occurrences
    def resolve_rust_module_path(
        crate_src: str, segments: list[str], cur_file_rel: str
    ) -> str | None:
        if not crate_src or not segments:
            return None
        # Handle super / self
        cur_dir = posixpath.dirname(cur_file_rel)
        base_dir = crate_src
        segs = list(segments)
        if segs[0] == "self":
            base_dir = cur_dir
            segs = segs[1:]
        elif segs[0] == "super":
            base_dir = cur_dir
            # If cur file is foo/bar.rs, super is foo/ (cur_dir); if mod.rs or lib.rs, parent
            if posixpath.basename(cur_file_rel) in {"mod.rs", "lib.rs", "main.rs"}:
                base_dir = posixpath.dirname(cur_dir)
            segs = segs[1:]
            while segs and segs[0] == "super":
                base_dir = posixpath.dirname(base_dir)
                segs = segs[1:]
        elif segs[0] == "crate":
            segs = segs[1:]

        # Try longest matching prefix as a .rs file or mod.rs
        for length in range(len(segs), 0, -1):
            sub = "/".join(segs[:length])
            for cand in (
                posixpath.join(base_dir, f"{sub}.rs"),
                posixpath.join(base_dir, sub, "mod.rs"),
            ):
                cand_norm = posixpath.normpath(cand)
                if cand_norm in path_to_file_key:
                    return path_to_file_key[cand_norm]
        # Fall back to lib.rs / main.rs of the crate
        for root_file in (
            posixpath.join(crate_src, "lib.rs"),
            posixpath.join(crate_src, "main.rs"),
        ):
            if root_file in path_to_file_key and root_file != cur_file_rel:
                return path_to_file_key[root_file]
        return None

    # Python module index: dotted name -> file_key
    py_module_index: dict[str, str] = {}
    for rel_path, fkey in path_to_file_key.items():
        if not rel_path.endswith((".py", ".pyi")):
            continue
        stem = re.sub(r"\.pyi?$", "", rel_path)
        parts = stem.split("/")
        # Register tails so `fdu._api`, `benchmarks.runner`, etc. resolve cleanly
        for i in range(len(parts)):
            tail = parts[i:]
            mod_name = ".".join(tail[:-1]) if tail[-1] == "__init__" else ".".join(tail)
            if mod_name and mod_name not in py_module_index:
                py_module_index[mod_name] = fkey
    # Map fdu._native -> crates/fdu-py/src/lib.rs (real Rust/PyO3 bridge!)
    for cand in ("crates/fdu-py/src/lib.rs", "fdu-py/src/lib.rs"):
        if cand in path_to_file_key:
            py_module_index["fdu._native"] = path_to_file_key[cand]
            py_module_index["_native"] = path_to_file_key[cand]

    # Lean 4 module index: dotted module name -> file_key (exact case first, lower fallback)
    lean_module_index: dict[str, str] = {}
    lean_module_index_ci: dict[str, str] = {}
    for rel_path, fkey in path_to_file_key.items():
        if not rel_path.endswith((".lean", ".hlean")):
            continue
        stem = re.sub(r"\.h?lean$", "", rel_path)
        parts = stem.split("/")
        for i in range(len(parts)):
            mod_name = ".".join(parts[i:])
            if mod_name and mod_name not in lean_module_index:
                lean_module_index[mod_name] = fkey
            mod_lower = mod_name.lower()
            if mod_lower and mod_lower not in lean_module_index_ci:
                lean_module_index_ci[mod_lower] = fkey

    # Aggregate resolved/external/unresolved edges
    edge_agg: dict[tuple[str, str, str, str, str, str], int] = Counter()

    for re_item in raw_edges:
        src = re_item["from"]
        ekind = re_item["kind"]
        text_ref = re_item["text"]
        producer = re_item["producer"]
        src_file_key = str(re_item.get("from_file", src))
        src_file_rel: str = (
            str(file_nodes[src]["path"])
            if src in file_nodes
            else (str(file_nodes[src_file_key]["path"]) if src_file_key in file_nodes else "")
        )

        target_key: str | None = None
        resolution = "unresolved"

        if "rust_mod" in re_item:
            mod_name = re_item["rust_mod"]
            cur_dir = posixpath.dirname(src_file_rel)
            stem = posixpath.splitext(posixpath.basename(src_file_rel))[0]
            cands = [
                posixpath.join(cur_dir, f"{mod_name}.rs"),
                posixpath.join(cur_dir, mod_name, "mod.rs"),
            ]
            if stem not in {"lib", "main", "mod"}:
                cands.extend(
                    [
                        posixpath.join(cur_dir, stem, f"{mod_name}.rs"),
                        posixpath.join(cur_dir, stem, mod_name, "mod.rs"),
                    ]
                )
            for c in cands:
                cn = posixpath.normpath(c)
                if cn in path_to_file_key:
                    target_key = path_to_file_key[cn]
                    resolution = "resolved"
                    break
        elif "rust_use" in re_item:
            expr = re_item["rust_use"]
            segs = [s for s in expr.split("::") if s and s != "*"]
            if not segs:
                continue
            head = segs[0]
            if head in {"crate", "self", "super"}:
                target_key = resolve_rust_module_path(re_item["crate_root"], segs, src_file_rel)
                resolution = "resolved" if target_key else "unresolved"
            elif head in rust_crates:
                target_key = resolve_rust_module_path(
                    rust_crates[head], segs[1:] or ["lib"], src_file_rel
                )
                resolution = "resolved" if target_key else "unresolved"
            else:
                resolution = "external"
        elif ekind in {"implements", "extends"} and "trait" in re_item:
            trait_name = str(re_item["trait"])
            owners = rust_trait_owners.get(trait_name) or rust_type_owners.get(trait_name, [])
            if owners:
                target_key = _pick_owner(
                    owners,
                    src_key=src,
                    src_file_key=src_file_key,
                    src_file_rel=src_file_rel,
                    file_nodes=file_nodes,
                    entity_to_file_rel=entity_to_file_rel,
                    crate_root=str(re_item.get("crate_root", "")),
                )
                resolution = "resolved"
            else:
                resolution = "external"
        elif "cargo_target" in re_item:
            ct = re_item["cargo_target"]
            if ct in path_to_file_key:
                target_key = path_to_file_key[ct]
                resolution = "resolved"
            else:
                resolution = "external"
        elif "py_module" in re_item:
            mod = str(re_item["py_module"])
            lvl = int(re_item["py_level"])
            if lvl > 0:
                py_dir: str = posixpath.dirname(src_file_rel)
                too_deep = False
                for _ in range(lvl - 1):
                    if not py_dir:
                        too_deep = True
                        break
                    py_dir = posixpath.dirname(py_dir)
                py_cands: list[str] = []
                if not too_deep:
                    if re_item.get("py_native_rel"):
                        if not mod or mod == "*":
                            py_cands.extend(
                                [
                                    posixpath.join(py_dir, "__init__.py"),
                                    posixpath.join(py_dir, "__init__.pyi"),
                                ]
                            )
                        else:
                            mod_parts = [p for p in mod.split(".") if p and p != "*"]
                            for length in range(len(mod_parts), 0, -1):
                                sub = "/".join(mod_parts[:length])
                                py_cands.extend(
                                    [
                                        posixpath.join(py_dir, f"{sub}.py"),
                                        posixpath.join(py_dir, f"{sub}.pyi"),
                                        posixpath.join(py_dir, sub, "__init__.py"),
                                    ]
                                )
                            if len(mod_parts) == 1:
                                py_cands.extend(
                                    [
                                        posixpath.join(py_dir, "__init__.py"),
                                        posixpath.join(py_dir, "__init__.pyi"),
                                    ]
                                )
                            if (
                                mod_parts
                                and mod_parts[0] == "_native"
                                and "_native" in py_module_index
                            ):
                                target_key = py_module_index["_native"]
                                resolution = "resolved"
                    else:
                        sub = mod.replace(".", "/")
                        if sub:
                            py_cands.extend(
                                [
                                    posixpath.join(py_dir, f"{sub}.py"),
                                    posixpath.join(py_dir, f"{sub}.pyi"),
                                    posixpath.join(py_dir, sub, "__init__.py"),
                                ]
                            )
                        else:
                            py_name = str(re_item.get("py_name", ""))
                            if py_name == "*":
                                py_cands.extend(
                                    [
                                        posixpath.join(py_dir, "__init__.py"),
                                        posixpath.join(py_dir, "__init__.pyi"),
                                    ]
                                )
                            elif py_name:
                                py_cands.extend(
                                    [
                                        posixpath.join(py_dir, f"{py_name}.py"),
                                        posixpath.join(py_dir, f"{py_name}.pyi"),
                                        posixpath.join(py_dir, py_name, "__init__.py"),
                                        posixpath.join(py_dir, "__init__.py"),
                                        posixpath.join(py_dir, "__init__.pyi"),
                                    ]
                                )
                                if py_name == "_native" and "_native" in py_module_index:
                                    target_key = py_module_index["_native"]
                                    resolution = "resolved"
                if target_key is None:
                    for c in py_cands:
                        cn = posixpath.normpath(c)
                        if cn in path_to_file_key:
                            target_key = path_to_file_key[cn]
                            resolution = "resolved"
                            break
                if target_key is None and mod == "_native" and "_native" in py_module_index:
                    target_key = py_module_index["_native"]
                    resolution = "resolved"
            else:
                if mod in py_module_index:
                    target_key = py_module_index[mod]
                    resolution = "resolved"
                else:
                    # Try matching parent package
                    parts = mod.split(".")
                    matched = False
                    for length in range(len(parts) - 1, 0, -1):
                        subm = ".".join(parts[:length])
                        if subm in py_module_index:
                            target_key = py_module_index[subm]
                            resolution = "resolved"
                            matched = True
                            break
                    if not matched:
                        resolution = "external"
        elif ekind == "extends" and "py_base" in re_item:
            owners = py_class_owners.get(re_item["py_base"], [])
            if owners:
                target_key = _pick_owner(
                    owners,
                    src_key=src,
                    src_file_key=src_file_key,
                    src_file_rel=src_file_rel,
                    file_nodes=file_nodes,
                    entity_to_file_rel=entity_to_file_rel,
                )
                resolution = "resolved"
            else:
                resolution = "external"
        elif "js_spec" in re_item:
            spec = str(re_item["js_spec"])
            if spec.startswith("."):
                cur_dir = posixpath.dirname(src_file_rel)
                base = posixpath.normpath(posixpath.join(cur_dir, spec))
                js_cands: list[str] = [base]
                stem, ext = posixpath.splitext(base)
                for ts_ext in _JS_TO_TS_EXTS.get(ext.lower(), ()):
                    js_cands.append(stem + ts_ext)
                for cand_ext in _JS_RESOLVE_EXTS:
                    js_cands.append(base + cand_ext)
                for cand_ext in _JS_RESOLVE_EXTS:
                    js_cands.append(posixpath.normpath(posixpath.join(base, f"index{cand_ext}")))
                for cand in js_cands:
                    cand_norm = posixpath.normpath(cand)
                    if cand_norm in path_to_file_key:
                        target_key = path_to_file_key[cand_norm]
                        resolution = "resolved"
                        break
            else:
                resolution = "external"
        elif "js_base" in re_item:
            owners = js_type_owners.get(re_item["js_base"], [])
            if owners:
                target_key = _pick_owner(
                    owners,
                    src_key=src,
                    src_file_key=src_file_key,
                    src_file_rel=src_file_rel,
                    file_nodes=file_nodes,
                    entity_to_file_rel=entity_to_file_rel,
                )
                resolution = "resolved"
            else:
                resolution = "external"
        elif "lean_import" in re_item:
            lmod = str(re_item["lean_import"])
            if lmod in lean_module_index:
                target_key = lean_module_index[lmod]
                resolution = "resolved"
            elif lmod.lower() in lean_module_index_ci:
                target_key = lean_module_index_ci[lmod.lower()]
                resolution = "resolved"
            else:
                resolution = "external"
        elif "lean_class" in re_item:
            owners = lean_class_owners.get(re_item["lean_class"], [])
            if owners:
                target_key = _pick_owner(
                    owners,
                    src_key=src,
                    src_file_key=src_file_key,
                    src_file_rel=src_file_rel,
                    file_nodes=file_nodes,
                    entity_to_file_rel=entity_to_file_rel,
                )
                resolution = "resolved"
            else:
                resolution = "external"
        elif "md_link" in re_item:
            cur_dir = posixpath.dirname(src_file_rel)
            cand = posixpath.normpath(posixpath.join(cur_dir, re_item["md_link"]))
            if cand in path_to_file_key:
                target_key = path_to_file_key[cand]
                resolution = "resolved"
            else:
                continue  # ignore broken/dir-only markdown links in spike

        if target_key == src:
            continue  # skip self-loops
        # Keep top external crate/package names concise
        display_text = text_ref
        if resolution == "external":
            if "rust_use" in re_item:
                display_text = text_ref.lstrip(":").split("::")[0]
            elif "py_module" in re_item or "lean_import" in re_item:
                display_text = text_ref.split(".")[0]
            elif "js_spec" in re_item and not text_ref.startswith("."):
                display_text = (
                    text_ref.split("/")[0]
                    if not text_ref.startswith("@")
                    else "/".join(text_ref.split("/")[:2])
                )
        edge_agg[(src, target_key or "", ekind, display_text, resolution, producer)] += 1

    # Add Rust `uses_type` edges reusing bounded, comment/string-stripped Pass-2 file text
    if rust_type_owners:
        unique_types = {
            t: owners[0]
            for t, owners in rust_type_owners.items()
            if len(owners) == 1
            and len(t) >= 5
            and t not in {"Error", "Result", "Config", "State", "Entry", "Value", "Index"}
        }
        if unique_types:
            type_re = re.compile(r"\b(" + "|".join(re.escape(t) for t in unique_types) + r")\b")
            for fkey, txt in rust_stripped_text.items():
                hits = Counter(type_re.findall(txt))
                for tname, cnt in hits.items():
                    owner_key = unique_types[tname]
                    if owner_key != fkey:
                        edge_agg[
                            (fkey, owner_key, "uses_type", tname, "resolved", "spike-rust")
                        ] += cnt
                        used_spike_producers.add("spike-rust")

    # Collapse multiple occurrences between the same (from, to, kind, resolution, producer)
    # into one aggregated edge carrying exact count and top sample symbol/import names.
    collapsed: dict[tuple[str, str, str, str, str], list[tuple[str, int]]] = defaultdict(list)
    for (src, tgt, ekind, text_ref, resolution, producer), count in sorted(edge_agg.items()):
        # Drop noisy stdlib externals; keep external third-party crates/packages
        if resolution == "external" and text_ref in _STDLIB_EXTERNALS:
            continue
        if resolution == "external":
            # Keep external target name as part of the key so distinct external crates stay distinct
            collapsed[(src, f"ext:{text_ref}", ekind, resolution, producer)].append(
                (text_ref, count)
            )
        else:
            collapsed[(src, tgt, ekind, resolution, producer)].append((text_ref, count))

    edges: list[dict[str, Any]] = []
    for (src, tgt, ekind, resolution, producer), items in sorted(collapsed.items()):
        total_count = sum(c for _, c in items)
        items.sort(key=lambda pair: (-pair[1], pair[0]))
        top_names = [name for name, _ in items[:4]]
        label = ", ".join(top_names)
        if len(items) > 4:
            label += f" (+{len(items) - 4})"
        rec: dict[str, Any] = {
            "from": src,
            "kind": ekind,
            "text": label,
            "resolution": resolution,
            "producer": producer,
            "count": total_count,
        }
        if resolution == "resolved" and tgt and not tgt.startswith("ext:"):
            rec["to"] = tgt
        edges.append(rec)

    nodes = list(dir_nodes.values()) + list(file_nodes.values()) + entity_nodes
    rev_hash = hashlib.sha256(f"{root_label}:{len(nodes)}:{len(edges)}".encode()).hexdigest()[:12]

    producers_out: list[dict[str, Any]] = []
    seen_producers: set[str] = set()
    if use_native_structure:
        assert native_snapshot is not None
        for prod in native_snapshot.producers:
            if prod.id in seen_producers:
                continue
            seen_producers.add(prod.id)
            p_rec: dict[str, Any] = {"id": prod.id, "version": prod.version}
            if prod.languages:
                p_rec["languages"] = list(prod.languages)
            producers_out.append(p_rec)
        # Include only spike producers that actually operate alongside native fdu structure.
        for aux_id in ("spike-markdown", "spike-rust"):
            if aux_id == "spike-markdown" or aux_id in used_spike_producers:
                seen_producers.add(aux_id)
                producers_out.append({"id": aux_id, "version": 1})
    else:
        for spike_prod in _SPIKE_PRODUCERS:
            if spike_prod["id"] not in seen_producers:
                seen_producers.add(str(spike_prod["id"]))
                producers_out.append(dict(spike_prod))

    unreadable_dirs_count = (
        len(native_snapshot.unreadable_dirs) if native_snapshot is not None else len(walk_errors)
    )

    return {
        "schema": "fdu.graph/1",
        "inventory": {
            "roots": [{"key": root_key, "label": root_label}],
            "revision": f"fdu-{rev_hash}" if use_native_structure else f"spike-{rev_hash}",
            "scope": {
                "projection": (
                    "fdu-native-code-graph" if use_native_structure else "spike-code-graph"
                ),
                "include_entities": include_entities,
            },
            "producers": producers_out,
        },
        "nodes": nodes,
        "edges": edges,
        "summary": {
            "complete": (
                coverage_counts["unread"] == 0
                and coverage_counts["capped"] == 0
                and coverage_counts["unsupported"] == 0
                and coverage_counts["unreliable"] == 0
                and unreadable_dirs_count == 0
                and (native_snapshot.complete if native_snapshot is not None else True)
            ),
            "nodes": len(nodes),
            "edges": len(edges),
            "unreadable_dirs": unreadable_dirs_count,
            "coverage": {
                "complete_files": coverage_counts["complete"],
                "inapplicable_files": coverage_counts["inapplicable"],
                "unread_files": coverage_counts["unread"],
                "unsupported_files": coverage_counts["unsupported"],
                "truncated_files": 0,
                "capped_files": coverage_counts["capped"],
                "unreliable_files": coverage_counts["unreliable"],
            },
        },
    }


def extract_all(
    repo_root: Path = REPO_ROOT,
    out_dir: Path = OUT_DIR,
    *,
    use_fdu: bool = True,
) -> tuple[tuple[dict[str, Any], Path], tuple[dict[str, Any], Path]]:
    """Extract both the focused core slice (crates/ or src/) and full-repo slice atomically."""
    out_dir.mkdir(parents=True, exist_ok=True)

    crates_dir = repo_root / "crates"
    src_dir = repo_root / "src"
    core_dir = crates_dir if crates_dir.is_dir() else src_dir if src_dir.is_dir() else repo_root

    full_snapshot: FduNativeSnapshot | None = None
    core_snapshot: FduNativeSnapshot | None = None
    slice_use_fdu = use_fdu
    if use_fdu:
        full_snapshot = extract_native_snapshot(repo_root, skip_dirs=frozenset(SKIP_DIRS))
        if full_snapshot is not None:
            core_rel = (
                ""
                if core_dir == repo_root
                else decode_fs_text(core_dir.relative_to(repo_root).as_posix())
            )
            core_snapshot = (
                full_snapshot if not core_rel else slice_snapshot(full_snapshot, core_rel)
            )
        else:
            # Avoid re-running a failed native scan twice inside extract_slice.
            slice_use_fdu = False

    slice_m = extract_slice(
        core_dir,
        "fdu-crates",
        include_entities=True,
        use_fdu=slice_use_fdu,
        _snapshot=core_snapshot,
    )
    m_path = out_dir / "fdu-crates.graph.json"
    write_text_atomic(m_path, json.dumps(slice_m, separators=(",", ":")) + "\n", encoding="utf-8")

    # Include primary declarations in Slice L so symbol outlines work on both slices.
    slice_l = extract_slice(
        repo_root,
        "fdu-repo",
        include_entities=True,
        use_fdu=slice_use_fdu,
        _snapshot=full_snapshot,
    )
    l_path = out_dir / "fdu-repo.graph.json"
    write_text_atomic(l_path, json.dumps(slice_l, separators=(",", ":")) + "\n", encoding="utf-8")
    return (slice_m, m_path), (slice_l, l_path)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Extract fdu.graph/1 JSON fixtures for Slice M (crates/) and Slice L (full repo)."
    )
    parser.add_argument(
        "--repo-root",
        type=Path,
        default=REPO_ROOT,
        help="Repository root to extract.",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=OUT_DIR,
        help="Output directory for extracted *.graph.json fixtures.",
    )
    parser.add_argument(
        "--no-fdu",
        action="store_true",
        help="Use pure Python os.walk and spike scanners instead of native fdu extraction.",
    )
    args = parser.parse_args(argv)
    (slice_m, m_path), (slice_l, l_path) = extract_all(
        repo_root=args.repo_root,
        out_dir=args.out,
        use_fdu=not args.no_fdu,
    )

    crates_sym_count = sum(1 for n in slice_m["nodes"] if n["kind"] == "entity")
    repo_sym_count = sum(1 for n in slice_l["nodes"] if n["kind"] == "entity")
    print(f"Symbols extracted: Slice M={crates_sym_count}, Slice L={repo_sym_count}")

    for label, doc, path in (
        ("Slice M (crates/)", slice_m, m_path),
        ("Slice L (full repo)", slice_l, l_path),
    ):
        kinds = Counter(n["kind"] for n in doc["nodes"])
        ekinds = Counter(e["kind"] for e in doc["edges"])
        res = Counter(e["resolution"] for e in doc["edges"])
        print(
            f"{label}: {path.name} ({path.stat().st_size / 1024:.1f} KiB) | "
            f"nodes={dict(kinds)} | edges={dict(ekinds)} | res={dict(res)} | "
            f"cov={doc['summary']['coverage']}"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
