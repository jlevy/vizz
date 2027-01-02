#!/usr/bin/env python3
"""Repo-agnostic three-tier repository orientation dossier extractor (vizz.dossier/2)."""

from __future__ import annotations

import argparse
import ast
import base64
import contextlib
import fnmatch
import gzip
import hashlib
import heapq
import json
import os
import posixpath
import re
import shutil
import subprocess
import time
import tomllib
from collections import Counter, defaultdict, deque
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any, Literal, cast
from urllib.parse import urlsplit

from vizz import (
    atomic_write,
    fdu_graph,
    git_history,
    graph_analysis,
    metabrowser_palette,
    profiles,
)

if TYPE_CHECKING:
    from vizz.deps.models import DepsOptions

ContentMode = Literal["full", "none"]

SCHEMA_VERSION = "vizz.dossier/2"
MAX_EMBED_BYTES = 512 * 1024
MAX_LOCKFILE_EMBED_BYTES = 256 * 1024
MAX_EMBED_TOTAL_BYTES = 10 * 1024 * 1024
MAX_LARGE_REPO_FILE_BYTES = 48 * 1024
MAX_LARGE_REPO_DOC_BYTES = 40 * 1024
MAX_SYMBOLS_PER_FILE = 120
MAX_BARCODE_SYMBOLS = 200
MAX_PRIORITY_DOCS = 40
MAX_IGNORED_SCAN_ENTRIES = 50_000
IGNORED_SCAN_BUDGET_SEC = 2.5
MAX_DIR_TREE_NODES = 1_100
MAX_DIR_TREE_DIRS = 450
MAX_DIR_TREE_IGNORED_CHILDREN = 8
MAX_BREAKDOWN_TAIL_ITEMS = 20
LEGEND_LIMIT = 9
LEGEND_MIN_SHARE_PCT = 1.0
MAX_RECENT_FILES = 30
MAX_RECENT_COMMITS = 40
MAX_COMMIT_TOP_FILES = 25
MAX_SHOCKWAVES = 8
SHOCKWAVE_MIN_FILES = 25
MAX_PR_LINEAGE = 2_000
MAX_PR_FILES = 32
MAX_PR_COMMIT_POINTS = 24
MAX_PR_WALK_COMMITS = 64
MAX_FILE_MOD_POINTS = 48
MAX_DEPTH_BINS = 24
MAX_RIVER_MODULES = 8
MAX_RIVER_LANGUAGES = 8
_MANIFEST_NAMES = frozenset({"Cargo.toml", "pyproject.toml", "package.json", "plugin.toml"})
_PREFERRED_README_NAMES: tuple[str, ...] = ("README.md", "readme.md", "Readme.md")
_AGENT_COLLECTION_DIRS: frozenset[str] = frozenset(
    {".agents", ".claude", ".codex", ".tbd", "skills"}
)

POPULATION_GROUP_SPECS: tuple[tuple[str, str], ...] = (
    ("docs", "Documentation"),
    ("code", "Code"),
    ("data", "Data"),
    ("archives", "Archives"),
    ("media", "Media"),
    ("other", "Other"),
)
_POPULATION_EXT_TO_FAM: dict[str, str] = {
    **metabrowser_palette.MB_EXT_TO_FAM,
    "markdown": "markdown",
    "mdx": "markdown",
    "whl": "archives",
    "jar": "archives",
    "war": "archives",
    "ear": "archives",
    "dmg": "archives",
    "deb": "archives",
    "rpm": "archives",
    "iso": "archives",
    "icns": "images",
    "cur": "images",
    "eot": "fonts",
    "aiff": "audio",
    "mid": "audio",
    "midi": "audio",
    "ogv": "videos",
    "pyw": "python",
    "hxx": "c-cpp",
    "cxx": "c-cpp",
    "hh": "c-cpp",
}
RECENCY_TIERS: tuple[tuple[str, str, int | None], ...] = (
    ("live", "Live (≤90s)", 90),
    ("hour", "Last hour", 3600),
    ("day", "Last 24h", 86400),
    ("week", "Last 7d", 604800),
    ("month", "Last 30d", 2592000),
    ("older", "Older (>30d)", None),
    ("undated", "Undated", None),
)
COMMIT_KIND_SPECS: tuple[tuple[str, str, str, str], ...] = (
    ("feat", "Features", "#0285d5", "#5caef3"),
    ("fix", "Fixes", "#e13935", "#ff796e"),
    ("refactor", "Refactors", "#9055ce", "#b386ec"),
    ("docs", "Docs", "#0070b6", "#2c98eb"),
    ("test", "Tests", "#00999c", "#00c6ca"),
    ("perf", "Performance", "#5ab000", "#8fd764"),
    ("chore", "Chore / CI", "#cc5121", "#ed845f"),
    ("style", "Style", "#bb7600", "#e79e41"),
    ("port", "Ports", "#00a1ca", "#2bcdfc"),
    ("other", "Other", "#6d767e", "#a4acb7"),
)
_COMMIT_PREFIX_TO_KIND: dict[str, str] = {
    "feat": "feat",
    "feature": "feat",
    "fix": "fix",
    "bugfix": "fix",
    "hotfix": "fix",
    "refactor": "refactor",
    "refact": "refactor",
    "doc": "docs",
    "docs": "docs",
    "test": "test",
    "tests": "test",
    "chore": "chore",
    "build": "chore",
    "ci": "chore",
    "deps": "chore",
    "release": "chore",
    "revert": "chore",
    "perf": "perf",
    "style": "style",
    "fmt": "style",
    "lint": "style",
    "port": "port",
}
_COMMIT_PREFIX_RE = re.compile(r"^([A-Za-z][A-Za-z0-9_-]*)(?:\([^)]*\))?!?\s*:\s*")
_LEAN_BLOCK_COMMENT_RE = re.compile(r"/-[\s\S]*?-/")
_LEAN_LINE_COMMENT_RE = re.compile(r"--[^\n]*")
_LEAN_SORRY_RE = re.compile(r"\bsorry\b")
_LEAN_AXIOM_RE = re.compile(r"(?m)^\s*(?:(?:private|protected|local)\s+)*axiom\b")
_LEAN_DECL_RE = re.compile(
    r"(?m)^\s*(?:(?:private|protected|noncomputable|partial|unsafe|local|scoped)\s+)*"
    r"(?:theorem|lemma|def|structure|inductive|class|instance|abbrev|axiom|opaque)\b"
)
_EMBED_ROLE_PRIORITY: dict[str, int] = {
    "authored-source": 1,
    "doc": 2,
    "config-ci": 3,
    "test": 3,
    "fixture": 4,
    "generated-harness": 4,
}

ROLE_SPECS: tuple[tuple[str, str, str, str], ...] = (
    ("authored-source", "Authored Source", "#0285d5", "#5caef3"),
    ("test", "Automated Tests", "#9055ce", "#b386ec"),
    ("doc", "Documentation", "#0070b6", "#2c98eb"),
    ("config-ci", "Config & CI", "#cc5121", "#ed845f"),
    ("fixture", "Test Fixtures", "#00999c", "#00c6ca"),
    ("generated-harness", "Generated Harness", "#6d767e", "#a4acb7"),
)
RIVER_CATEGORY_SPECS: tuple[tuple[str, str, str, str], ...] = (
    ("code", "Authored Code", "#0285d5", "#5caef3"),
    ("test", "Tests", "#9055ce", "#b386ec"),
    ("doc", "Docs", "#0070b6", "#2c98eb"),
    ("data", "Data", "#00999c", "#00c6ca"),
    ("config", "Config & CI", "#cc5121", "#ed845f"),
    ("other", "Other", "#6d767e", "#a4acb7"),
)
HARNESS_DIRS = frozenset({".agents", ".claude", ".codex"})
FIXTURE_DIRS = frozenset({"fixtures", "testdata"})
TEST_DIRS = frozenset({"tests", "__tests__", "test"})
LOCKFILE_NAMES = frozenset(
    {"uv.lock", "pnpm-lock.yaml", "Cargo.lock", "package-lock.json", "yarn.lock"}
)
CONFIG_NAMES = LOCKFILE_NAMES | frozenset(
    {
        "Makefile",
        "makefile",
        "GNUmakefile",
        "pyproject.toml",
        "package.json",
        "Cargo.toml",
        "tsconfig.json",
        "uv.toml",
        "pnpm-workspace.yaml",
        ".npmrc",
        ".gitignore",
        ".gitattributes",
        ".editorconfig",
        "plugin.toml",
        "LICENSE",
        "LICENSE-MIT",
        "LICENSE-APACHE",
        "deny.toml",
        "justfile",
        "Dockerfile",
        "supply-chain-policy.json",
    }
)
DATA_ARTIFACT_EXTS = frozenset({".json", ".jsonl", ".ndjson", ".csv", ".tsv", ".svg"})
DATA_ARTIFACT_DIRS = frozenset({"docs", "doc", "evidence", "results", "reports"})
PROSE_DOC_EXTS = frozenset({".md", ".markdown", ".mdx", ".rst", ".adoc", ".org"})
DOC_EXTS = PROSE_DOC_EXTS | frozenset({".txt"})
_DATA_TEXT_DUMP_SUFFIXES = (
    ".json.txt",
    ".log.txt",
    ".csv.txt",
    ".tsv.txt",
    ".jsonl.txt",
    ".ndjson.txt",
)
_MINIFIED_BUNDLE_SUFFIXES = (
    ".min.js",
    ".min.mjs",
    ".min.cjs",
    ".min.css",
    ".bundle.js",
    ".bundle.mjs",
    ".bundle.cjs",
    ".bundle.css",
)
_LOCKFILE_DATA_EXTS = (
    DOC_EXTS
    | DATA_ARTIFACT_EXTS
    | frozenset({".yaml", ".yml", ".toml", ".lock", ".xml", ".ini", ".cfg", ".conf"})
)
_LICENSE_DOC_OR_PLAIN_EXTS = DOC_EXTS | frozenset({""})
BINARY_EXTS = frozenset(
    {
        ".png",
        ".jpg",
        ".jpeg",
        ".gif",
        ".webp",
        ".ico",
        ".avif",
        ".bmp",
        ".tiff",
        ".woff",
        ".woff2",
        ".ttf",
        ".otf",
        ".pdf",
        ".zip",
        ".gz",
        ".bz2",
        ".xz",
        ".zst",
        ".tar",
        ".tgz",
        ".7z",
        ".mp3",
        ".mp4",
        ".wav",
        ".mov",
        ".sqlite",
        ".db",
        ".pyc",
        ".so",
        ".dylib",
        ".dll",
        ".exe",
        ".wasm",
    }
)
SECRET_DIRS = frozenset({".git", "secrets", ".ssh", ".aws"})
SECRET_NAMES = frozenset(
    {
        ".env",
        ".envrc",
        ".htpasswd",
        "id_rsa",
        "id_ed25519",
        "id_ecdsa",
        "id_dsa",
        ".npmrc",
        ".pypirc",
        ".netrc",
    }
)
SECRET_SUFFIXES = (".pem", ".key", ".p12", ".pfx", ".jks", ".kdbx", ".keystore", ".ppk")
SAFE_ENV_EXAMPLES = frozenset({".env.example", ".env.sample", ".env.template"})
JS_EXTS = (".js", ".mjs", ".cjs", ".ts", ".mts", ".cts", ".tsx", ".jsx", ".d.ts", ".d.mts")
JS_TO_TS = {
    ".js": (".ts", ".tsx", ".d.ts"),
    ".mjs": (".mts", ".d.mts"),
    ".cjs": (".cts", ".d.cts"),
    ".jsx": (".tsx",),
}
SYNTHETIC_SECTIONS = {
    "devtools": ("DevTools & Verification", "tooling"),
    "explorations": ("Explorations & Prototypes", "sandbox"),
    "docs": ("Documentation", "docs"),
}
DARK_FALLBACK = (
    "#fda774",
    "#5caef3",
    "#00c6ca",
    "#fecf00",
    "#a89bff",
    "#8fd764",
    "#ed845f",
    "#ff78c1",
)

_JS_COMMENT_RE = re.compile(r"//[^\n]*|/\*[\s\S]*?\*/")
_CJS_REQ_RE = re.compile(r"""\brequire\(\s*["'](\.[^"'\n]+)["']\s*\)""")
_GLOBAL_ASSIGN_RE = re.compile(
    r"\b(?:window|globalThis|global|root)\.([A-Z][A-Za-z0-9_]*[a-z][A-Za-z0-9_]*)\s*(?<![=!<>])=(?!=)"
)
_RUST_MOD_RE = re.compile(r"(?m)^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+([A-Za-z_][A-Za-z0-9_]*)\s*;")
_MD_LINK_RE = re.compile(r"!?\[[^\]]*\]\(([^)#\s]+)")
_MD_HEADING_RE = re.compile(r"^(#{1,3})\s+(.+?)\s*#*$")
_ASSET_STR_RE = re.compile(r"""["']([A-Za-z0-9_./-]+\.(?:js|mjs|css))["']""")
_CLI_SUBCMD_RE = re.compile(r"""\badd_parser\(\s*["']([a-z][a-z0-9_-]{1,30})["']""")
_PLANNED_RE = re.compile(
    r"""(?<!["'])\b(?:planned|future|upcoming)\s+`?([A-Za-z0-9_./-]+(?:\s+[a-z][a-z0-9_-]+)?)`?""",
    re.IGNORECASE,
)
_PR_MERGE_RE = re.compile(r"^Merge pull request #(\d+)\b", re.IGNORECASE)
_PR_MERGE_FROM_RE = re.compile(r"^Merge pull request #\d+\s+from\s+[^/\s]+/(.+)$", re.IGNORECASE)
_PR_PARENS_NUM_RE = re.compile(r"\(#(\d+)\)")
_PR_TRAILING_NUM_RE = re.compile(r"\s*\(#\d+\)\s*$")
_HASHED_CHUNK_RE = re.compile(
    r"(?:^|/)chunk-[A-Za-z0-9_-]{6,}\.(?:m?js|cjs|css)$",
    re.IGNORECASE,
)
_LICENSE_FILE_RE = re.compile(
    r"^(?:(?:license|copying|notice)(?:$|[._-])|(?:third[-_]party|epl-|gpl-))",
    re.IGNORECASE,
)
_MD_HTML_TAG_LINE_RE = re.compile(r"^<(?:!|/?[A-Za-z][A-Za-z0-9-]*(?:\s|>|/|$))")
_MD_HTML_BLOCK_OPEN_RE = re.compile(
    r"^<(p|div|picture|figure|table|center|details|header|nav)\b",
    re.IGNORECASE,
)
_MD_BADGE_OR_IMG_RE = re.compile(
    r"\[!\[[^\]]*\](?:\([^)]*\)|\[[^\]]*\])\](?:\([^)]*\)|\[[^\]]*\])"
    r"|!\[[^\]]*\](?:\([^)]*\)|\[[^\]]*\])"
)
_MD_INLINE_LINK_RE = re.compile(r"\[([^\]]+)\]\([^)\s]+(?:\s+\"[^\"]*\")?\)")
_MD_REF_LINK_RE = re.compile(r"\[([^\]]+)\]\[[^\]]*\]")
_MD_HR_RE = re.compile(r"^(?:[-*_]\s*){3,}$")
_MD_SETEXT_RE = re.compile(r"^(?:={3,}|-{3,})$")
_MD_REF_DEF_RE = re.compile(r"^\[[^\]]+\]:\s+\S+")


def _as_dict(val: Any) -> dict[str, Any] | None:
    return cast("dict[str, Any]", val) if isinstance(val, dict) else None


def _as_list(val: Any) -> list[Any] | None:
    return cast("list[Any]", val) if isinstance(val, list) else None


def _is_secret_path(rel: str) -> bool:
    parts = [s.lower() for s in rel.replace("\\", "/").split("/") if s]
    if not parts:
        return False
    if any(s in SECRET_DIRS for s in parts):
        return True
    name = parts[-1]
    if name in SAFE_ENV_EXAMPLES or name.endswith((".env.example", ".env.sample", ".env.template")):
        return False
    return (
        name in SECRET_NAMES
        or name.startswith(".env.")
        or name.endswith(".env")
        or name.endswith(SECRET_SUFFIXES)
        or ("credentials" in name and name.endswith(".json"))
    )


def _read_text_safe(path: Path, max_bytes: int = 2_000_000) -> str | None:
    try:
        if path.stat().st_size > max_bytes:
            return None
        raw = path.read_bytes()
    except OSError:
        return None
    if b"\x00" in raw:
        return None
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return None


def _is_license_boilerplate(rel: str) -> bool:
    parts = [p.lower() for p in rel.replace("\\", "/").split("/") if p]
    if not parts:
        return False
    base = parts[-1]
    ext = posixpath.splitext(base)[1]
    if ext not in _LICENSE_DOC_OR_PLAIN_EXTS:
        return False
    if any(p == "licenses" for p in parts[:-1]):
        return True
    return bool(_LICENSE_FILE_RE.match(base) or ".license." in base or base.endswith(".license"))


def _classify_role(rel: str, head_text: str) -> str:
    parts = rel.split("/")
    dirs_low, name, low = [p.lower() for p in parts[:-1]], parts[-1], parts[-1].lower()
    ext = posixpath.splitext(low)[1]
    if (
        any(p in HARNESS_DIRS for p in dirs_low)
        or any(
            ln.strip().upper().startswith(("<!-- DO NOT EDIT", "# DO NOT EDIT"))
            for ln in head_text.splitlines()[:4]
        )
        or _HASHED_CHUNK_RE.search(rel) is not None
        or low.endswith(_MINIFIED_BUNDLE_SUFFIXES)
    ):
        return "generated-harness"
    if (
        any(p in FIXTURE_DIRS for p in dirs_low)
        or (ext in DATA_ARTIFACT_EXTS and any(p in DATA_ARTIFACT_DIRS for p in dirs_low))
        or low.endswith(_DATA_TEXT_DUMP_SUFFIXES)
    ):
        return "fixture"
    if (
        any(p in TEST_DIRS for p in dirs_low)
        or low.startswith("test_")
        or "_test." in low
        or ".test." in low
        or (low.startswith("typecheck") and ext in {".ts", ".mts"})
    ):
        return "test"
    if (
        (parts and parts[0] == ".github")
        or name in CONFIG_NAMES
        or (low.startswith("tsconfig") and ext == ".json")
        or ("-lock." in low and ext in _LOCKFILE_DATA_EXTS)
        or _is_license_boilerplate(rel)
    ):
        return "config-ci"
    return "doc" if ext in DOC_EXTS else "authored-source"


def _clean_md_inline(text: str) -> str:
    cleaned = _MD_BADGE_OR_IMG_RE.sub("", text)
    cleaned = _MD_INLINE_LINK_RE.sub(r"\1", cleaned)
    cleaned = _MD_REF_LINK_RE.sub(r"\1", cleaned)
    cleaned = re.sub(r"<[^>]+>", "", cleaned)
    cleaned = re.sub(r"`([^`]*)`", r"\1", cleaned)
    cleaned = re.sub(r"\*\*([^*]+)\*\*", r"\1", cleaned)
    cleaned = re.sub(r"(?<!\w)\*([^*]+)\*(?!\w)", r"\1", cleaned)
    return " ".join(cleaned.split())


def _extract_lead(text: str, rel: str) -> str:
    if not text:
        return ""
    ext = posixpath.splitext(rel.lower())[1]
    if ext in {".md", ".markdown", ".mdx"}:
        md_lines = text.splitlines()[:80]
        in_fm = bool(md_lines and md_lines[0].strip() == "---")
        in_fence = False
        in_html_comment = False
        in_html_tag = False
        in_html_block: str | None = None
        first_heading = ""
        para_lines: list[str] = []

        def _is_badge_only(line_s: str) -> bool:
            stripped = _MD_BADGE_OR_IMG_RE.sub("", line_s)
            stripped = re.sub(r"<[^>]+>", "", stripped)
            return not re.sub(r"[\s|·•/\\,;:()-]+", "", stripped)

        for idx, line in enumerate(md_lines):
            s = line.strip()
            if in_fm:
                if idx > 0 and s in {"---", "..."}:
                    in_fm = False
                continue
            if in_html_comment:
                if "-->" in s:
                    in_html_comment = False
                continue
            if in_html_tag:
                if ">" in s:
                    in_html_tag = False
                continue
            if in_html_block is not None:
                if f"</{in_html_block}" in s.lower() or (in_html_block == "p" and not s):
                    in_html_block = None
                continue
            if s.startswith(("```", "~~~")):
                if para_lines:
                    break
                in_fence = not in_fence
                continue
            if in_fence:
                continue
            if not s:
                if para_lines:
                    break
                continue
            if s.startswith("<!--"):
                if para_lines:
                    break
                if "-->" not in s:
                    in_html_comment = True
                continue
            if s.startswith("#"):
                if para_lines:
                    break
                if not first_heading:
                    first_heading = _clean_md_inline(s.lstrip("#").rstrip("#").strip())
                continue
            if (
                not para_lines
                and idx + 1 < len(md_lines)
                and _MD_SETEXT_RE.match(md_lines[idx + 1].strip())
            ):
                if not first_heading:
                    first_heading = _clean_md_inline(s)
                continue
            if _MD_HR_RE.match(s) or _MD_SETEXT_RE.match(s) or _MD_REF_DEF_RE.match(s):
                if para_lines:
                    break
                continue
            if _MD_HTML_TAG_LINE_RE.match(s):
                if para_lines:
                    break
                if not first_heading and (
                    hm := re.match(r"^<h[1-6]\b[^>]*>(.*?)</h[1-6]>$", s, re.IGNORECASE)
                ):
                    first_heading = _clean_md_inline(hm.group(1))
                if ">" not in s:
                    in_html_tag = True
                elif (bm := _MD_HTML_BLOCK_OPEN_RE.match(s)) is not None:
                    tag = bm.group(1).lower()
                    close_tok = f"</{tag}"
                    if close_tok not in s.lower() and any(
                        close_tok in nxt.lower() for nxt in md_lines[idx + 1 :]
                    ):
                        in_html_block = tag
                continue
            if s.startswith(">"):
                inner = s.lstrip(">").strip()
                if not inner or re.match(r"^\[![A-Za-z]+\]", inner):
                    if para_lines:
                        break
                    continue
                s = inner
            if _is_badge_only(s) or (s.startswith("|") and s.endswith("|")):
                if para_lines:
                    break
                continue
            para_lines.append(s)
            joined_so_far = " ".join(para_lines)
            if len(joined_so_far) >= 200 or re.search(r"[.!?](?:\s|$)", joined_so_far):
                break

        if para_lines:
            cleaned = _clean_md_inline(" ".join(para_lines))
            if m_sent := re.match(r"^(.+?[.!?])(?:\s|$)", cleaned):
                first_sent = m_sent.group(1).strip()
                if len(first_sent) >= 18:
                    cleaned = first_sent
            if cleaned:
                if len(cleaned) > 200:
                    cleaned = cleaned[:199].rsplit(" ", 1)[0].rstrip(" ,;:-") + "…"
                return cleaned
        return first_heading[:140]
    lines = text.splitlines()[:40]
    if ext in {".py", ".pyi"}:
        with contextlib.suppress(SyntaxError):
            if doc := ast.get_docstring(ast.parse(text)):
                return doc.strip().splitlines()[0].strip()[:140]
    for line in lines:
        s = line.strip()
        if not s or s.startswith(("#!", "from __future__", '"use strict"', "'use strict'")):
            continue
        if s.startswith(("//", "#", "/*", "*", "<!--", "--")):
            cleaned = re.sub(r"^(?://+|#+|/\*+|\*+|<!--+|--+)\s*", "", s).rstrip("*/-> ").strip()
            if cleaned and not cleaned.startswith(("SPDX", "eslint", "ruff", "pyright", "ts-")):
                return cleaned[:140]
        else:
            break
    return ""


def _count_ci_jobs(repo_root: Path) -> int:
    wf_dir = repo_root / ".github" / "workflows"
    if wf_dir.is_symlink() or not wf_dir.is_dir():
        return 0
    total = 0
    for wf in sorted(wf_dir.iterdir()):
        if wf.is_symlink() or not wf.is_file() or wf.suffix.lower() not in {".yml", ".yaml"}:
            continue
        in_jobs, job_indent = False, None
        for raw_line in (_read_text_safe(wf, 512_000) or "").splitlines():
            s = raw_line.strip()
            if not s or s.startswith("#"):
                continue
            indent = len(raw_line) - len(raw_line.lstrip(" "))
            if indent == 0:
                in_jobs, job_indent = s == "jobs:" or s.startswith("jobs: "), None
            elif in_jobs:
                job_indent = indent if job_indent is None else job_indent
                if indent == job_indent and re.match(r"^[A-Za-z0-9_.-]+\s*:", s):
                    total += 1
    return total


def _read_tbd_stats(repo_root: Path) -> tuple[int, int]:
    if not (repo_root / ".tbd").is_dir() or not shutil.which("tbd"):
        return (0, 0)
    with contextlib.suppress(OSError, subprocess.SubprocessError, ValueError, TypeError):
        proc = subprocess.run(
            ["tbd", "stats", "--json"],
            cwd=repo_root,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=5.0,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            data = _as_dict(json.loads(proc.stdout))
            if data is not None:
                return (int(data.get("active") or 0), int(data.get("closed") or 0))
    return (0, 0)


def _detect_license(repo_root: Path, manifest_lic: str | None) -> str:
    if manifest_lic:
        return manifest_lic
    for cand in ("LICENSE", "LICENSE.md", "LICENSE.txt", "LICENSE-MIT", "LICENSE-APACHE"):
        if (p := repo_root / cand).is_file() and not p.is_symlink():
            head = (_read_text_safe(p, 8192) or "").upper()
            for needle, spdx in (
                ("GNU AFFERO GENERAL PUBLIC LICENSE", "AGPL-3.0-or-later"),
                ("GNU GENERAL PUBLIC LICENSE", "GPL-3.0-or-later"),
                ("APACHE LICENSE", "Apache-2.0"),
                ("MIT LICENSE", "MIT"),
                ("PERMISSION IS HEREBY GRANTED, FREE OF CHARGE", "MIT"),
                ("BSD 3-CLAUSE", "BSD-3-Clause"),
            ):
                if needle in head:
                    return spdx
            return "Custom"
    return "Unknown"


_REMOTE_HOST_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$")
_REMOTE_SLUG_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
_SSH_SCP_REMOTE_RE = re.compile(r"^[^/\s@]+@([^:/\s@]+):(.+)$")


def _validate_remote_parts(hostname: str | None, raw_path: str) -> tuple[str, str]:
    host = (hostname or "").strip().lower()
    if not host or ".." in host or not _REMOTE_HOST_RE.fullmatch(host):
        return ("", "")
    slug = raw_path.strip("/")
    if slug.endswith(".git"):
        slug = slug[:-4]
    if not _REMOTE_SLUG_RE.fullmatch(slug):
        return ("", "")
    owner, repo = slug.split("/", 1)
    if owner in {".", ".."} or repo in {".", ".."}:
        return ("", "")
    return (slug, f"https://{host}/{slug}")


def _parse_remote_url(raw_url: str) -> tuple[str, str]:
    """Parse HTTP(S)/SSH git remote into `(slug, clean_https_url)`, stripping credentials/paths."""
    url = raw_url.strip()
    if not url:
        return ("", "")
    if "://" in url:
        try:
            parsed = urlsplit(url)
            _ = parsed.port
        except ValueError:
            return ("", "")
        if parsed.scheme.lower() not in {"http", "https", "ssh"}:
            return ("", "")
        return _validate_remote_parts(parsed.hostname, parsed.path)
    if m := _SSH_SCP_REMOTE_RE.match(url):
        return _validate_remote_parts(m.group(1), m.group(2))
    return ("", "")


def _is_github_target(full_name: str, remote_url: str) -> bool:
    """Return True only when `full_name` is a valid slug hosted on `github.com`."""
    if not _REMOTE_SLUG_RE.fullmatch(full_name):
        return False
    owner, repo = full_name.split("/", 1)
    if owner in {".", ".."} or repo in {".", ".."}:
        return False
    parsed_slug, clean_url = _parse_remote_url(remote_url)
    if not clean_url or parsed_slug != full_name:
        return False
    return (urlsplit(clean_url).hostname or "").lower() == "github.com"


def _fetch_github_meta(
    repo_root: Path, full_name: str, remote_url: str = ""
) -> dict[str, Any] | None:
    if not shutil.which("gh") or not _is_github_target(full_name, remote_url):
        return None
    fields = "stargazerCount,forkCount,issues,pullRequests,visibility,description,url,createdAt,pushedAt,defaultBranchRef"
    with contextlib.suppress(OSError, subprocess.SubprocessError, ValueError):
        proc = subprocess.run(
            ["gh", "repo", "view", "--json", fields, "--", full_name],
            cwd=repo_root,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=6.0,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return _as_dict(json.loads(proc.stdout))
    return None


def _run_git(repo_root: Path, args: Sequence[str], timeout: float = 12.0) -> str | None:
    with contextlib.suppress(OSError, subprocess.SubprocessError):
        proc = subprocess.run(
            [*git_history.safe_git_prefix(repo_root), *args],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            env=git_history.sanitized_git_env(),
            check=False,
        )
        return proc.stdout if proc.returncode == 0 else None
    return None


def _iso_utc(ts: int | None) -> str | None:
    return (
        None
        if ts is None
        else datetime.fromtimestamp(ts, tz=UTC).isoformat().replace("+00:00", "Z")
    )


def _dark_color(light_hex: str, idx: int) -> str:
    low = light_hex.lower()
    return next(
        (
            info["dark"]
            for info in metabrowser_palette.MB_FAMILIES.values()
            if info["light"].lower() == low
        ),
        DARK_FALLBACK[idx % len(DARK_FALLBACK)],
    )


def _classify_commit_kind(subject: str) -> tuple[str, str]:
    """Extract conventional commit prefix and canonical kind."""
    if m := _COMMIT_PREFIX_RE.match(subject.strip()):
        prefix = m.group(1).lower()
        return (prefix, _COMMIT_PREFIX_TO_KIND.get(prefix, "other"))
    return ("", "other")


def _parse_git_refs(raw_decorate: str) -> list[dict[str, str]]:
    """Parse `git log --decorate=full` %D refs into structured `{name, kind}` items."""
    refs: list[dict[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for raw_tok in raw_decorate.split(","):
        tok = raw_tok.strip()
        if not tok:
            continue
        if " -> " in tok:
            lhs, rhs = tok.split(" -> ", 1)
            lhs, rhs = lhs.strip(), rhs.strip()
            if lhs == "HEAD":
                name = rhs.removeprefix("refs/heads/").removeprefix("refs/remotes/")
                item = (name or "HEAD", "head")
            else:
                continue
        elif tok == "HEAD":
            item = ("HEAD", "head")
        elif tok.startswith("tag: "):
            name = tok[5:].strip().removeprefix("refs/tags/")
            item = (name, "tag")
        elif tok.startswith("refs/remotes/"):
            name = tok.removeprefix("refs/remotes/")
            if name.endswith("/HEAD"):
                continue
            item = (name, "remote")
        elif tok.startswith("refs/heads/"):
            name = tok.removeprefix("refs/heads/")
            item = (name, "branch")
        elif tok.startswith("refs/tags/"):
            name = tok.removeprefix("refs/tags/")
            item = (name, "tag")
        else:
            item = (tok, "branch")
        if item[0] and item not in seen:
            seen.add(item)
            refs.append({"name": item[0], "kind": item[1]})
    return refs


def _collect_recent_commits(repo_root: Path, prefix: str) -> list[dict[str, Any]]:
    """Fetch up to 40 latest commits with refs and per-file diff stats in one git call."""
    args = [
        "log",
        f"-n{MAX_RECENT_COMMITS}",
        "-m",
        "-z",
        "--no-renames",
        "--no-show-signature",
        "--no-textconv",
        "--no-ext-diff",
        "--decorate=full",
        "--raw",
        "--numstat",
        "--format=%x00COMMIT%x1f%H%x1f%h%x1f%ct%x1f%aN%x1f%D%x1f%s",
    ]
    if prefix:
        args.extend(["--", "."])
    out = _run_git(repo_root, args, timeout=15.0)
    if not out:
        return []

    results: list[dict[str, Any]] = []
    seen_shas: set[str] = set()
    cur_hdr: tuple[str, str, int, str, str, str] | None = None
    skip_cur = False
    raw_status: dict[str, str] = {}
    numstat: dict[str, tuple[int, int]] = {}

    def _flush() -> None:
        if cur_hdr is None or skip_cur:
            return
        full_id, short_id, ts, author, raw_refs, subject = cur_hdr
        c_prefix, c_kind = _classify_commit_kind(subject)
        all_paths = list(dict.fromkeys([*raw_status.keys(), *numstat.keys()]))
        added = modified = deleted = insertions = deletions = 0
        file_rows: list[dict[str, Any]] = []
        for rel in all_paths:
            st = raw_status.get(rel, "M")
            add_n, del_n = numstat.get(rel, (0, 0))
            if st == "A":
                added += 1
            elif st == "D":
                deleted += 1
            else:
                st = "M"
                modified += 1
            insertions += add_n
            deletions += del_n
            file_rows.append({"path": rel, "status": st, "add": add_n, "del": del_n})
        file_rows.sort(key=lambda r: (-(int(r["add"]) + int(r["del"])), str(r["path"])))
        results.append(
            {
                "id": full_id,
                "shortId": short_id,
                "subject": subject[:200],
                "prefix": c_prefix,
                "kind": c_kind,
                "author": author,
                "ts": ts,
                "refs": _parse_git_refs(raw_refs),
                "filesChanged": len(all_paths),
                "added": added,
                "modified": modified,
                "deleted": deleted,
                "insertions": insertions,
                "deletions": deletions,
                "topFiles": file_rows[:MAX_COMMIT_TOP_FILES],
            }
        )

    tokens = out.split("\x00")
    i, n_tok = 0, len(tokens)
    while i < n_tok:
        tok = tokens[i]
        if tok == "" and i + 1 < n_tok and tokens[i + 1].startswith("COMMIT\x1f"):
            _flush()
            raw_status, numstat = {}, {}
            parts = tokens[i + 1].split("\x1f", 6)
            if len(parts) == 7:
                full_sha = parts[1]
                if full_sha in seen_shas:
                    cur_hdr = None
                    skip_cur = True
                else:
                    seen_shas.add(full_sha)
                    ts = int(parts[3]) if parts[3].isdigit() else 0
                    cur_hdr = (
                        full_sha,
                        parts[2],
                        ts,
                        parts[4] or "Unknown",
                        parts[5],
                        parts[6].strip(),
                    )
                    skip_cur = False
            else:
                cur_hdr = None
                skip_cur = True
            i += 2
            continue
        if cur_hdr is not None and not skip_cur and tok:
            entry = tok.lstrip("\r\n").rstrip("\r\n")
            if entry.startswith(":") and i + 1 < n_tok:
                meta_parts = entry.rsplit(None, 1)
                raw_code = meta_parts[-1][:1].upper() if meta_parts else "M"
                st_code = raw_code if raw_code in {"A", "D"} else "M"
                rel = tokens[i + 1].strip("\r\n")
                rel = rel[len(prefix) :] if (prefix and rel.startswith(prefix)) else rel
                if rel:
                    raw_status[rel] = st_code
                i += 2
                continue
            if "\t" in entry and len(fields := entry.split("\t", 2)) == 3:
                add_s, del_s, rel = fields
                rel = rel[len(prefix) :] if (prefix and rel.startswith(prefix)) else rel
                if rel:
                    add_n = int(add_s) if add_s.isdigit() else 0
                    del_n = int(del_s) if del_s.isdigit() else 0
                    numstat[rel] = (add_n, del_n)
        i += 1
    _flush()
    return results[:MAX_RECENT_COMMITS]


_RIVER_MODULE_CONTAINERS: frozenset[str] = frozenset(
    {
        "src",
        "packages",
        "crates",
        "apps",
        "plugins",
        "lib",
        "services",
        "explorations",
        "cmd",
        "internal",
        "pkg",
        "modules",
    }
)
_RIVER_ECOSYSTEM_DIRS: frozenset[str] = frozenset(
    {"python", "typescript", "javascript", "rust", "go", "java", "ruby", "swift", "kotlin"}
)
_RIVER_MODULE_TEST_DIRS: frozenset[str] = frozenset(
    {"tests", "test", "__tests__", "spec", "specs", "e2e"}
)
_RIVER_MODULE_DOC_DIRS: frozenset[str] = frozenset({"docs", "doc", "documentation", "guides"})


def _classify_river_module(rel: str) -> str:
    """Resolve a git-log path into its compilation-unit / module bucket."""
    norm = profiles.normalize_rel_path(rel)
    parts = [p for p in norm.split("/") if p]
    if len(parts) <= 1:
        return "root"
    p0, p0_lo = parts[0], parts[0].lower()
    if p0.startswith("."):
        return "other"
    if p0_lo in _RIVER_MODULE_DOC_DIRS:
        return "docs"
    if p0_lo in _RIVER_MODULE_TEST_DIRS:
        return "tests"
    if p0_lo in _RIVER_MODULE_CONTAINERS:
        if len(parts) >= 3 and not parts[1].startswith("."):
            return f"{p0}/{parts[1]}"
        return p0
    if p0_lo in _RIVER_ECOSYSTEM_DIRS:
        p1, p1_lo = parts[1], parts[1].lower()
        if p1_lo == "src":
            if p0_lo == "python" and len(parts) >= 4 and not parts[2].startswith("."):
                return f"{p0}/{p1}/{parts[2]}"
            return f"{p0}/{p1}"
        if p1_lo in _RIVER_MODULE_TEST_DIRS:
            return f"{p0}/{p1}"
        if p1_lo in {"crates", "packages"} and len(parts) >= 4 and not parts[2].startswith("."):
            return f"{p0}/{p1}/{parts[2]}"
        return p0
    if p0 == "Mathlib" and len(parts) >= 3 and not parts[1].startswith("."):
        return f"{p0}/{parts[1]}"
    return p0


def _format_river_module_label(mod_id: str) -> str:
    if mod_id == "root":
        return "(repo root)"
    if mod_id == "other":
        return "Other"
    if mod_id in {"docs", "tests"} or mod_id.endswith("/tests"):
        return f"{mod_id}/"
    return mod_id


def _classify_river_category(rel: str) -> str:
    """Classify a git-log path deterministically into a semantic CodeRiver category."""
    role = _classify_role(rel, "")
    fam = _classify_file_family(rel)
    mb_grp = metabrowser_palette.MB_FAMILIES.get(fam, metabrowser_palette.MB_FAMILIES["other"])[
        "grp"
    ]
    if role == "test":
        return "test"
    if role == "doc":
        return "doc"
    if role == "config-ci":
        return "config"
    if role == "fixture":
        low = rel.lower()
        ext = posixpath.splitext(low)[1]
        if mb_grp == "data" or ext in DATA_ARTIFACT_EXTS or low.endswith(_DATA_TEXT_DUMP_SUFFIXES):
            return "data"
        return "test"
    if role == "generated-harness":
        return "other"
    if mb_grp == "code":
        return "code"
    if mb_grp == "docs":
        return "doc"
    if mb_grp == "data":
        return "data"
    return "other"


def _empty_pr_lineage() -> dict[str, Any]:
    return {
        "paths": [],
        "categories": [],
        "languages": [],
        "subsystems": [],
        "fileModT": [],
        "prs": [],
    }


def _downsample_sorted_ints(vals: list[int], max_len: int) -> list[int]:
    n = len(vals)
    if n <= max_len:
        return vals
    if max_len <= 1:
        return [vals[-1]]
    step = (n - 1) / (max_len - 1)
    return [vals[round(i * step)] for i in range(max_len)]


def _clean_pr_title(subject: str) -> str:
    s = subject.strip()
    if m := _PR_MERGE_FROM_RE.match(s):
        cleaned = m.group(1).strip()
        if cleaned:
            return cleaned[:120]
    cleaned = _PR_TRAILING_NUM_RE.sub("", s).strip()
    return (cleaned or s)[:120]


def _collect_git_topology(
    repo_root: Path,
) -> tuple[dict[str, tuple[list[str], int]], set[str]]:
    """Run one fast topology-only git log scan to recover merge commit DAG parents."""
    topo_out = _run_git(
        repo_root,
        ["log", "--no-show-signature", "--format=%H%x1f%P%x1f%ct"],
        timeout=10.0,
    )
    if not topo_out:
        return ({}, set())
    parent_map: dict[str, tuple[list[str], int]] = {}
    head_sha: str | None = None
    for line in topo_out.splitlines():
        if not line:
            continue
        parts = line.split("\x1f", 2)
        if len(parts) != 3:
            continue
        full_sha, parents_s, ct_s = parts
        if not full_sha:
            continue
        if head_sha is None:
            head_sha = full_sha
        parent_map[full_sha] = (
            [p for p in parents_s.split() if p],
            int(ct_s) if ct_s.isdigit() else 0,
        )
    mainline: set[str] = set()
    cur = head_sha
    while cur and cur in parent_map and cur not in mainline:
        mainline.add(cur)
        ps = parent_map[cur][0]
        cur = ps[0] if ps else None
    return (parent_map, mainline)


def _build_pr_lineage(
    repo_root: Path,
    commits: Sequence[
        tuple[str, int, str, list[str], str, dict[str, int], dict[str, int], int, int, int]
    ],
    commit_full_shas: Sequence[str],
    commit_files: Sequence[dict[str, int]],
    file_mod_ts: Mapping[str, list[int]],
    first_ts: int,
    last_ts: int,
    *,
    used_first_parent: bool,
    chosen_modules: set[str] | None = None,
    chosen_languages: set[str] | None = None,
) -> dict[str, Any]:
    if not commits:
        return _empty_pr_lineage()

    parent_map, mainline_shas = _collect_git_topology(repo_root)
    if not mainline_shas:
        if used_first_parent:
            mainline_shas = set(commit_full_shas)
        else:
            local_parents = {
                commit_full_shas[i]: commits[i][3]
                for i in range(len(commits))
                if commit_full_shas[i]
            }
            cur: str | None = commit_full_shas[-1] if commit_full_shas else None
            while cur and cur in local_parents and cur not in mainline_shas:
                mainline_shas.add(cur)
                ps = local_parents[cur]
                cur = ps[0] if ps else None

    sha_to_idx = {sha: i for i, sha in enumerate(commit_full_shas) if sha}
    merged_ancestors: set[str] = set(mainline_shas)
    span_f = float(max(1, last_ts - first_ts))

    def _norm_t(ts_val: int) -> float:
        return round(max(0.0, min(1.0, (ts_val - first_ts) / span_f)), 5)

    raw_prs: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    extra_file_ts: defaultdict[str, list[int]] = defaultdict(list)

    for idx, (sha, ts, _author, parents, subj, _d, _ch, fc, ins, dels) in enumerate(commits):
        full_sha = commit_full_shas[idx]
        if mainline_shas and full_sha and full_sha not in mainline_shas:
            continue

        is_merge = len(parents) >= 2
        pr_num: int | None = None
        if m_merge := _PR_MERGE_RE.match(subj):
            pr_num = int(m_merge.group(1))
        elif parens_matches := _PR_PARENS_NUM_RE.findall(subj):
            pr_num = int(parens_matches[-1])

        if not is_merge and pr_num is None:
            continue

        branch_shas: list[str] = []
        if is_merge and parent_map:
            q: deque[str] = deque(parents[1:])
            visited: set[str] = set()
            while q and len(branch_shas) < MAX_PR_WALK_COMMITS:
                cand = q.popleft()
                if cand in merged_ancestors or cand in visited or cand not in parent_map:
                    continue
                visited.add(cand)
                branch_shas.append(cand)
                for p_sha in parent_map[cand][0]:
                    if p_sha not in merged_ancestors and p_sha not in visited:
                        q.append(p_sha)
            merged_ancestors.update(branch_shas)
            branch_ts = sorted({parent_map[x][1] for x in branch_shas if x in parent_map})
            commit_count = max(1, len(branch_shas))
            raw_commit_ts = branch_ts if branch_ts else [ts]
        else:
            commit_count = 1
            raw_commit_ts = [ts]

        pr_file_churn: dict[str, int] = dict(commit_files[idx])
        pr_ins = ins
        pr_del = dels
        if not pr_file_churn and is_merge and branch_shas:
            for b_sha in branch_shas:
                b_idx = sha_to_idx.get(b_sha)
                if b_idx is None:
                    continue
                for rel_p, ch_v in commit_files[b_idx].items():
                    pr_file_churn[rel_p] = pr_file_churn.get(rel_p, 0) + ch_v
                pr_ins += commits[b_idx][8]
                pr_del += commits[b_idx][9]

        for rel_p in pr_file_churn:
            extra_file_ts[rel_p].append(ts)

        ranked_files = sorted(pr_file_churn.items(), key=lambda kv: (-kv[1], kv[0]))
        top_paths = [p for p, _ in ranked_files[:MAX_PR_FILES]]
        files_count = max(fc, len(pr_file_churn))

        sampled_cts = _downsample_sorted_ints(raw_commit_ts, MAX_PR_COMMIT_POINTS)
        commit_t = [_norm_t(ct) for ct in sampled_cts]

        base_id = f"pr-{pr_num}" if pr_num is not None else f"merge-{sha}"
        pr_id = base_id if base_id not in seen_ids else f"{base_id}-{sha}"
        seen_ids.add(pr_id)

        raw_prs.append(
            {
                "id": pr_id,
                "num": pr_num,
                "shortId": sha,
                "title": _clean_pr_title(subj),
                "mergeTs": ts,
                "mergeT": _norm_t(ts),
                "commitT": commit_t,
                "commitCount": commit_count,
                "filesCount": files_count,
                "ins": pr_ins,
                "del": pr_del,
                "_topPaths": top_paths,
            }
        )

    if not raw_prs:
        return _empty_pr_lineage()

    raw_prs.sort(key=lambda item: (int(item["mergeTs"]), str(item["id"])))
    if len(raw_prs) > MAX_PR_LINEAGE:
        raw_prs = raw_prs[-MAX_PR_LINEAGE:]

    path_to_id: dict[str, int] = {}
    pr_paths: list[str] = []
    pr_categories: list[str] = []
    pr_languages: list[str] = []
    pr_subsystems: list[str] = []
    pr_file_mod_t: list[list[float]] = []

    def _intern_path(rel_p: str) -> int:
        existing = path_to_id.get(rel_p)
        if existing is not None:
            return existing
        fid = len(pr_paths)
        path_to_id[rel_p] = fid
        pr_paths.append(rel_p)
        pr_categories.append(_classify_river_category(rel_p))
        lang_id = _classify_file_family(rel_p)
        if (
            chosen_languages is not None
            and lang_id not in chosen_languages
            and "other" in chosen_languages
        ):
            lang_id = "other"
        pr_languages.append(lang_id)
        mod_id = _classify_river_module(rel_p)
        if (
            chosen_modules is not None
            and mod_id not in chosen_modules
            and "other" in chosen_modules
        ):
            mod_id = "other"
        pr_subsystems.append(mod_id)
        combined_ts = sorted(set(file_mod_ts.get(rel_p, ())) | set(extra_file_ts.get(rel_p, ())))
        sampled = _downsample_sorted_ints(combined_ts, MAX_FILE_MOD_POINTS)
        pr_file_mod_t.append([_norm_t(t_val) for t_val in sampled])
        return fid

    prs_out: list[dict[str, Any]] = []
    for rec in raw_prs:
        top_paths_list = cast("list[str]", rec.pop("_topPaths"))
        rec["fileIds"] = [_intern_path(p) for p in top_paths_list]
        prs_out.append(rec)

    return {
        "paths": pr_paths,
        "categories": pr_categories,
        "languages": pr_languages,
        "subsystems": pr_subsystems,
        "fileModT": pr_file_mod_t,
        "prs": prs_out,
    }


def _collect_git_data(
    repo_root: Path, taxonomy: profiles.ResolvedTaxonomy
) -> tuple[
    dict[str, Any],
    dict[str, tuple[int, int, int]],
    dict[str, Any],
    list[dict[str, Any]],
    list[dict[str, Any]],
]:
    empty: dict[str, Any] = {
        "totalCommits": 0,
        "firstCommitTs": None,
        "lastCommitTs": None,
        "bucketUnit": "none",
        "authors": [],
        "milestones": [],
        "river": {
            "labels": [],
            "series": [],
            "moduleSeries": [],
            "deltaSeries": [],
            "categorySeries": [],
            "languageSeries": [],
            "bucketCommits": [],
            "prKindSeries": [],
        },
        "prLineage": _empty_pr_lineage(),
    }
    meta: dict[str, Any] = {
        "headSha": "",
        "defaultBranch": "main",
        "remoteUrl": "",
        "tagCount": 0,
        "prMerges": 0,
    }
    probe = _run_git(repo_root, ["rev-parse", "--is-inside-work-tree", "--show-prefix"])
    if not probe or probe.partition("\n")[0].strip() != "true":
        return (empty, {}, meta, [], [])
    prefix = probe.partition("\n")[2].rstrip("\r\n")

    meta["headSha"] = (_run_git(repo_root, ["rev-parse", "--short=7", "HEAD"]) or "").strip()
    if sym := (
        _run_git(repo_root, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]) or ""
    ).strip():
        meta["defaultBranch"] = sym.removeprefix("origin/")
    elif (
        br := (_run_git(repo_root, ["rev-parse", "--abbrev-ref", "HEAD"]) or "").strip()
    ) and br != "HEAD":
        meta["defaultBranch"] = br
    meta["remoteUrl"] = (_run_git(repo_root, ["remote", "get-url", "origin"]) or "").strip()
    meta["tagCount"] = len(
        [t for t in (_run_git(repo_root, ["tag", "--list"]) or "").splitlines() if t.strip()]
    )

    commit_count_str = (
        _run_git(repo_root, ["rev-list", "--count", "HEAD"], timeout=5.0) or ""
    ).strip()
    total_head_commits = int(commit_count_str) if commit_count_str.isdigit() else 0

    def _build_log_args(*, first_parent: bool) -> list[str]:
        args = ["log"]
        if first_parent:
            args.append("--first-parent")
        args.extend(
            [
                "--reverse",
                "-z",
                "--no-renames",
                "--no-show-signature",
                "--no-textconv",
                "--no-ext-diff",
                "--format=%x00COMMIT%x1f%H%x1f%h%x1f%ct%x1f%aN%x1f%P%x1f%s",
                "--numstat",
            ]
        )
        if prefix:
            args.extend(["--full-history", "--", "."])
        return args

    # On large repos (>1,500 commits), walk mainline (--first-parent) directly to avoid
    # blowing past the numstat timeout on intermediate branch diffs; otherwise try full
    # history first and fall back to --first-parent if it times out.
    used_first_parent = False
    if total_head_commits > 1500:
        used_first_parent = True
        log_out = _run_git(repo_root, _build_log_args(first_parent=True), timeout=45.0)
    else:
        log_out = _run_git(repo_root, _build_log_args(first_parent=False), timeout=25.0)
        if not log_out:
            used_first_parent = True
            log_out = _run_git(repo_root, _build_log_args(first_parent=True), timeout=45.0)
    if not log_out:
        return (empty, {}, meta, [], [])

    commits: list[
        tuple[str, int, str, list[str], str, dict[str, int], dict[str, int], int, int, int]
    ] = []
    commit_full_shas: list[str] = []
    commit_files: list[dict[str, int]] = []
    commit_cat_deltas: list[dict[str, int]] = []
    commit_lang_deltas: list[dict[str, int]] = []
    file_mod_ts: defaultdict[str, list[int]] = defaultdict(list)
    author_counts: Counter[str] = Counter()
    born: dict[str, int] = {}
    mod: dict[str, int] = {}
    f_cnt: Counter[str] = Counter()
    pr_merges = 0
    cur_hdr: tuple[str, int, str, list[str], str] | None = None
    cur_full_sha = ""
    cur_deltas: defaultdict[str, int] = defaultdict(int)
    cur_churn: defaultdict[str, int] = defaultdict(int)
    cur_cat_deltas: defaultdict[str, int] = defaultdict(int)
    cur_lang_deltas: defaultdict[str, int] = defaultdict(int)
    cur_file_churn: dict[str, int] = {}
    cur_files = 0
    cur_ins = 0
    cur_del = 0
    expect_first = False

    tokens = log_out.split("\x00")
    i, n_tok = 0, len(tokens)
    while i < n_tok:
        tok = tokens[i]
        if tok == "" and i + 1 < n_tok and tokens[i + 1].startswith("COMMIT\x1f"):
            if cur_hdr is not None:
                commits.append(
                    (*cur_hdr, dict(cur_deltas), dict(cur_churn), cur_files, cur_ins, cur_del)
                )
                commit_full_shas.append(cur_full_sha)
                commit_files.append(cur_file_churn)
                commit_cat_deltas.append(dict(cur_cat_deltas))
                commit_lang_deltas.append(dict(cur_lang_deltas))
            cur_deltas, cur_churn, cur_cat_deltas, cur_lang_deltas = (
                defaultdict(int),
                defaultdict(int),
                defaultdict(int),
                defaultdict(int),
            )
            cur_file_churn = {}
            cur_full_sha = ""
            cur_files = cur_ins = cur_del = 0
            parts = tokens[i + 1].split("\x1f", 6)
            if len(parts) == 7:
                cur_full_sha = parts[1].strip()
                ts = int(parts[3]) if parts[3].isdigit() else 0
                author, subject = parts[4] or "Unknown", parts[6].strip()
                cur_hdr = (parts[2], ts, author, [p for p in parts[5].split() if p], subject)
                author_counts[author] += 1
                pr_merges += int(bool(_PR_MERGE_RE.match(subject)))
                expect_first = True
            else:
                cur_hdr = None
            i += 2
            continue
        if cur_hdr is not None and tok:
            entry = (tok[1:] if (expect_first and tok.startswith("\n")) else tok).strip("\r\n")
            expect_first = False
            if "\t" in entry and len(fields := entry.split("\t", 2)) == 3:
                add_s, del_s, rel = fields
                rel = rel[len(prefix) :] if (prefix and rel.startswith(prefix)) else rel
                if rel:
                    ts = cur_hdr[1]
                    f_cnt[rel] += 1
                    cur_files += 1
                    born[rel] = ts if rel not in born else min(born[rel], ts)
                    mod[rel] = ts if rel not in mod else max(mod[rel], ts)
                    mod_list = file_mod_ts[rel]
                    if not mod_list or mod_list[-1] != ts:
                        mod_list.append(ts)
                    add_n, del_n = (
                        (int(add_s) if add_s.isdigit() else 0),
                        (int(del_s) if del_s.isdigit() else 0),
                    )
                    cur_ins += add_n
                    cur_del += del_n
                    cur_file_churn[rel] = cur_file_churn.get(rel, 0) + add_n + del_n
                    if add_n or del_n:
                        mod_id = _classify_river_module(rel)
                        cur_deltas[mod_id] += add_n - del_n
                        cur_churn[mod_id] += add_n + del_n
                        cat = _classify_river_category(rel)
                        cur_cat_deltas[cat] += add_n - del_n
                        lang = _classify_file_family(rel)
                        cur_lang_deltas[lang] += add_n - del_n
        i += 1
    if cur_hdr is not None:
        commits.append((*cur_hdr, dict(cur_deltas), dict(cur_churn), cur_files, cur_ins, cur_del))
        commit_full_shas.append(cur_full_sha)
        commit_files.append(cur_file_churn)
        commit_cat_deltas.append(dict(cur_cat_deltas))
        commit_lang_deltas.append(dict(cur_lang_deltas))
    if not (total := len(commits)):
        return (empty, {}, meta, [], [])

    meta["prMerges"] = pr_merges
    first_ts, last_ts = min(c[1] for c in commits), max(c[1] for c in commits)
    span = max(0, last_ts - first_ts)
    authors = [
        {"name": n, "commits": c, "sharePct": round(100.0 * c / total, 1)}
        for n, c in author_counts.most_common()
    ]

    def _time_buckets(unit: str, step: int = 0) -> tuple[list[str], list[list[int]]]:
        buckets: dict[str, list[int]] = {}
        for idx, c in enumerate(commits):
            dt = datetime.fromtimestamp(c[1], tz=UTC)
            if unit == "month":
                key = dt.strftime("%Y-%m")
            elif unit == "week":
                iso = dt.isocalendar()
                key = f"{iso.year}-W{iso.week:02d}"
            elif unit == "day":
                key = dt.strftime("%Y-%m-%d") if span >= 270 * 86400 else dt.strftime("%m-%d")
            else:
                key = datetime.fromtimestamp((c[1] // step) * step, tz=UTC).strftime("%m-%d %H:00")
            buckets.setdefault(key, []).append(idx)
        return (list(buckets), list(buckets.values()))

    def _fallback_fine_buckets() -> tuple[str, list[str], list[list[int]]]:
        l4, i4 = _time_buckets("4h", 4 * 3600)
        l2, i2 = _time_buckets("2h", 2 * 3600)
        if 8 <= len(l4) <= 20:
            return ("4h", l4, i4)
        if 8 <= len(l2) <= 20:
            return ("2h", l2, i2)
        target = min(14, max(8, total)) if total >= 8 else max(1, total)
        bsz = max(1, (total + target - 1) // target)
        f_unit = "batch" if bsz > 1 else "commit"
        f_labels: list[str] = []
        f_idxs: list[list[int]] = []
        for st in range(0, total, bsz):
            en = min(total, st + bsz)
            tm = datetime.fromtimestamp(commits[en - 1][1], tz=UTC).strftime("%H:%M")
            f_labels.append(f"#{st + 1}-{en} · {tm}" if bsz > 1 else f"#{st + 1} · {tm}")
            f_idxs.append(list(range(st, en)))
        return (f_unit, f_labels, f_idxs)

    if span >= 270 * 86400:
        lm, im = _time_buckets("month")
        if len(lm) >= 8:
            unit, labels, b_idxs = "month", lm, im
        else:
            unit, labels, b_idxs = "week", *_time_buckets("week")
    elif span >= 28 * 86400:
        lw, iw = _time_buckets("week")
        if len(lw) >= 7:
            unit, labels, b_idxs = "week", lw, iw
        else:
            ld, idxs_d = _time_buckets("day")
            if len(ld) > len(lw) and len(ld) <= 42:
                unit, labels, b_idxs = "day", ld, idxs_d
            else:
                unit, labels, b_idxs = "week", lw, iw
    elif span >= 5 * 86400:
        ld, idxs_d = _time_buckets("day")
        if len(ld) >= 7:
            unit, labels, b_idxs = "day", ld, idxs_d
        else:
            unit, labels, b_idxs = _fallback_fine_buckets()
    else:
        unit, labels, b_idxs = _fallback_fine_buckets()

    commit_to_bucket: dict[int, int] = {}
    for bi, idxs in enumerate(b_idxs):
        for ci in idxs:
            commit_to_bucket[ci] = bi
    bucket_commits = [len(idxs) for idxs in b_idxs]

    milestones = [
        {
            "sha": sha,
            "ts": ts,
            "date": datetime.fromtimestamp(ts, tz=UTC).strftime("%Y-%m-%d"),
            "title": subj[:120],
            "kind": "init" if idx == 0 else ("pr-merge" if _PR_MERGE_RE.match(subj) else "merge"),
            "bucketIdx": commit_to_bucket.get(idx, 0),
        }
        for idx, (sha, ts, _a, parents, subj, _d, _ch, _fc, _ins, _del) in enumerate(commits)
        if idx == 0 or _PR_MERGE_RE.match(subj) or (pr_merges == 0 and len(parents) >= 2)
    ]
    if len(milestones) > 24:
        milestones = [milestones[0], *milestones[-23:]]

    running: Counter[str] = Counter()
    peak: Counter[str] = Counter()
    churn_totals: Counter[str] = Counter()
    snaps: list[dict[str, int]] = []
    churn_snaps: list[dict[str, int]] = []
    cat_running: Counter[str] = Counter()
    cat_peak: Counter[str] = Counter()
    cat_snaps: list[dict[str, int]] = []
    lang_running: Counter[str] = Counter()
    lang_peak: Counter[str] = Counter()
    lang_snaps: list[dict[str, int]] = []
    kind_snaps: list[Counter[str]] = []
    kind_totals: Counter[str] = Counter()
    for idxs in b_idxs:
        b_churn: Counter[str] = Counter()
        b_kinds: Counter[str] = Counter()
        for ci in idxs:
            for mod_id, delta in commits[ci][5].items():
                running[mod_id] = max(0, running[mod_id] + delta)
                peak[mod_id] = max(peak[mod_id], running[mod_id])
            for mod_id, churn in commits[ci][6].items():
                b_churn[mod_id] += churn
                churn_totals[mod_id] += churn
            for cat, c_delta in commit_cat_deltas[ci].items():
                cat_running[cat] = max(0, cat_running[cat] + c_delta)
                cat_peak[cat] = max(cat_peak[cat], cat_running[cat])
            for lang, l_delta in commit_lang_deltas[ci].items():
                lang_running[lang] = max(0, lang_running[lang] + l_delta)
                lang_peak[lang] = max(lang_peak[lang], lang_running[lang])
            _, c_kind = _classify_commit_kind(commits[ci][4])
            b_kinds[c_kind] += 1
            kind_totals[c_kind] += 1
        snaps.append(dict(running))
        churn_snaps.append(dict(b_churn))
        cat_snaps.append(dict(cat_running))
        lang_snaps.append(dict(lang_running))
        kind_snaps.append(b_kinds)

    all_mod_ids = set(peak) | set(churn_totals)
    ranked_mods = sorted(
        (
            (mid, peak.get(mid, 0), churn_totals.get(mid, 0))
            for mid in all_mod_ids
            if mid != "other" and (peak.get(mid, 0) > 0 or churn_totals.get(mid, 0) > 0)
        ),
        key=lambda item: (-item[1], -item[2], item[0]),
    )
    top_mods = [mid for mid, _pk, _ch in ranked_mods[:MAX_RIVER_MODULES]]
    top_mod_set = set(top_mods)
    tail_mods = [mid for mid in sorted(all_mod_ids) if mid not in top_mod_set]

    series: list[dict[str, Any]] = []
    delta_series: list[dict[str, Any]] = []
    used_mod_colors: set[str] = set()
    palette_cursor = 0
    for si, mid in enumerate(top_mods):
        name = _format_river_module_label(mid)
        if mid == "root":
            cl, cd = "#6d767e", "#a4acb7"
        elif mid == "docs":
            cl, cd = "#0070b6", "#2c98eb"
        elif mid == "tests" or mid.endswith("/tests"):
            cl, cd = "#9055ce", "#b386ec"
        else:
            gm = taxonomy.groups.get(mid, {})
            cand_cl = str(gm.get("color", "")) if gm else ""
            if cand_cl and cand_cl not in used_mod_colors:
                cl = cand_cl
            else:
                pal = profiles.OKLCH_GROUP_PALETTE
                picked = pal[palette_cursor % len(pal)]
                for offset in range(len(pal)):
                    probe_col = pal[(palette_cursor + offset) % len(pal)]
                    if probe_col not in used_mod_colors:
                        picked = probe_col
                        palette_cursor = (palette_cursor + offset + 1) % len(pal)
                        break
                else:
                    palette_cursor = (palette_cursor + 1) % len(pal)
                cl = picked
            cd = _dark_color(cl, si)
        used_mod_colors.add(cl)
        series.append(
            {
                "id": mid,
                "name": name,
                "colorLight": cl,
                "colorDark": cd,
                "values": [s.get(mid, 0) for s in snaps],
            }
        )
        delta_series.append(
            {
                "id": mid,
                "name": name,
                "colorLight": cl,
                "colorDark": cd,
                "values": [cs.get(mid, 0) for cs in churn_snaps],
            }
        )
    if tail_mods:
        other_vals = [sum(s.get(tid, 0) for tid in tail_mods) for s in snaps]
        other_churn = [sum(cs.get(tid, 0) for tid in tail_mods) for cs in churn_snaps]
        if any(v > 0 for v in other_vals) or any(v > 0 for v in other_churn):
            series.append(
                {
                    "id": "other",
                    "name": "Other",
                    "colorLight": "#6d767e",
                    "colorDark": "#a4acb7",
                    "values": other_vals,
                }
            )
            delta_series.append(
                {
                    "id": "other",
                    "name": "Other",
                    "colorLight": "#6d767e",
                    "colorDark": "#a4acb7",
                    "values": other_churn,
                }
            )

    category_series: list[dict[str, Any]] = [
        {
            "id": cid,
            "name": cname,
            "colorLight": ccl,
            "colorDark": ccd,
            "values": [cs.get(cid, 0) for cs in cat_snaps],
        }
        for cid, cname, ccl, ccd in RIVER_CATEGORY_SPECS
        if cat_peak.get(cid, 0) > 0
    ]

    ranked_langs = sorted(
        ((lid, pk) for lid, pk in lang_peak.items() if lid != "other" and pk > 0),
        key=lambda item: (-item[1], item[0]),
    )
    top_langs = [lid for lid, _pk in ranked_langs[:MAX_RIVER_LANGUAGES]]
    top_lang_set = set(top_langs)
    tail_langs = [
        lid for lid in sorted(lang_peak) if lid not in top_lang_set and lang_peak.get(lid, 0) > 0
    ]
    language_series: list[dict[str, Any]] = []
    for lid in top_langs:
        fi = metabrowser_palette.MB_FAMILIES.get(lid, metabrowser_palette.MB_FAMILIES["other"])
        language_series.append(
            {
                "id": lid,
                "name": fi["label"],
                "colorLight": fi["light"],
                "colorDark": fi["dark"],
                "values": [ls.get(lid, 0) for ls in lang_snaps],
            }
        )
    if tail_langs:
        other_lang_vals = [sum(ls.get(tid, 0) for tid in tail_langs) for ls in lang_snaps]
        if any(v > 0 for v in other_lang_vals):
            fi_other = metabrowser_palette.MB_FAMILIES["other"]
            language_series.append(
                {
                    "id": "other",
                    "name": "Other",
                    "colorLight": fi_other["light"],
                    "colorDark": fi_other["dark"],
                    "values": other_lang_vals,
                }
            )

    pr_kind_series: list[dict[str, Any]] = [
        {
            "id": kid,
            "label": klbl,
            "name": klbl,
            "colorLight": kcl,
            "colorDark": kcd,
            "values": [ks.get(kid, 0) for ks in kind_snaps],
        }
        for kid, klbl, kcl, kcd in COMMIT_KIND_SPECS
        if kind_totals.get(kid, 0) > 0
    ]

    shockwave_cands = [
        (fc, ins + dels, ts, sha, idx, ins, dels, subj)
        for idx, (sha, ts, _a, _p, subj, _d, _ch, fc, ins, dels) in enumerate(commits)
        if fc >= SHOCKWAVE_MIN_FILES
    ]
    shockwave_cands.sort(key=lambda x: (-x[0], -x[1], -x[2], x[3]))
    shockwaves = [
        {
            "idx": commit_to_bucket.get(ci, 0),
            "shortId": sha,
            "ts": ts,
            "files": fc,
            "insertions": ins,
            "deletions": dels,
            "subject": subj[:140],
        }
        for fc, _churn, ts, sha, ci, ins, dels, subj in shockwave_cands[:MAX_SHOCKWAVES]
    ]

    pr_lineage = _build_pr_lineage(
        repo_root,
        commits,
        commit_full_shas,
        commit_files,
        file_mod_ts,
        first_ts,
        last_ts,
        used_first_parent=used_first_parent,
        chosen_modules={str(s["id"]) for s in series},
        chosen_languages={str(s["id"]) for s in language_series},
    )

    recent_commits = _collect_recent_commits(repo_root, prefix)
    return (
        {
            "totalCommits": total,
            "firstCommitTs": first_ts,
            "lastCommitTs": last_ts,
            "bucketUnit": unit,
            "authors": authors,
            "milestones": milestones,
            "river": {
                "labels": labels,
                "series": series,
                "moduleSeries": series,
                "deltaSeries": delta_series,
                "categorySeries": category_series,
                "languageSeries": language_series,
                "bucketCommits": bucket_commits,
                "prKindSeries": pr_kind_series,
            },
            "prLineage": pr_lineage,
        },
        {p: (born[p], mod[p], f_cnt[p]) for p in f_cnt},
        meta,
        recent_commits,
        shockwaves,
    )


def _collect_export_paths(obj: Any, pkg_dir: str) -> set[str]:
    if isinstance(obj, str) and obj.startswith(".") and "*" not in obj:
        return {posixpath.normpath(posixpath.join(pkg_dir, obj))}
    if (d_obj := _as_dict(obj)) is not None:
        return {p for v in d_obj.values() for p in _collect_export_paths(v, pkg_dir)}
    if (l_obj := _as_list(obj)) is not None:
        return {p for item in l_obj for p in _collect_export_paths(item, pkg_dir)}
    return set()


def _is_wrapper_file(rel: str, text: str, ploc: int, all_paths: set[str]) -> bool:
    low = rel.lower()
    if low.endswith((".d.ts", ".d.mts", ".d.cts")):
        return True
    if (
        low.endswith(".mjs")
        and (rel[:-4] + ".js") in all_paths
        and ("createRequire" in text or ploc <= 50)
    ):
        return True
    return posixpath.basename(low) == "index.js" and ploc <= 35 and "module.exports" in text


def _make_pkg(name: str, pdir: str, ecosystem: str, **kw: Any) -> dict[str, Any]:
    return {
        "name": name,
        "dir": pdir,
        "ecosystem": ecosystem,
        "version": kw.get("version"),
        "private": bool(kw.get("private", False)),
        "license": kw.get("license"),
        "deliveryModes": list(kw.get("deliveryModes", [])),
        "entrypoints": list(kw.get("entrypoints", [])),
        "dependencies": list(kw.get("dependencies", [])),
        "devDependencies": list(kw.get("devDependencies", [])),
        "supplyChain": kw.get(
            "supplyChain", {"lockfile": None, "coolOff": None, "ignoreScripts": None}
        ),
        "exportedSet": set(kw.get("exportedSet", ())),
        "summary": str(kw.get("summary") or ""),
    }


def _discover_packages(
    repo_root: Path,
    records: Sequence[fdu_graph.NativeFileRecord],
    roles: Mapping[str, str],
    texts: Mapping[str, str],
    metrics: Mapping[str, fdu_graph.NativeFileMetrics],
) -> tuple[list[dict[str, Any]], dict[str, str], set[str], dict[str, str]]:
    all_paths = {r.rel_path for r in records}
    raw_by_dir: dict[str, dict[str, Any]] = {}
    maturin_bridges: dict[str, str] = {}
    exported_all: set[str] = set()

    def _find_lock(pdir: str, cands: Sequence[str]) -> str | None:
        for c in cands:
            for cand in (posixpath.join(pdir, c) if pdir else c, c):
                if cand in all_paths:
                    return cand
        return None

    for rec in records:
        if roles[rec.rel_path] in {"fixture", "generated-harness", "test"}:
            continue
        base, pdir = posixpath.basename(rec.rel_path), posixpath.dirname(rec.rel_path)
        if base not in {"pyproject.toml", "package.json", "Cargo.toml", "plugin.toml"}:
            continue
        txt = texts.get(rec.rel_path) or _read_text_safe(rec.path)
        if not txt:
            continue
        parsed: dict[str, Any] | None = None

        if base == "pyproject.toml":
            try:
                doc = tomllib.loads(txt)
            except tomllib.TOMLDecodeError:
                continue
            if (proj := _as_dict(doc.get("project"))) is None:
                continue
            lic_r = proj.get("license")
            lic_d = _as_dict(lic_r)
            lic = (
                lic_r
                if isinstance(lic_r, str)
                else (str(lic_d.get("text") or lic_d.get("file") or "") if lic_d else None)
            )
            scripts = _as_dict(proj.get("scripts")) or {}
            modes = [
                "library",
                *(["cli"] if scripts else []),
                *(["wheel/sdist"] if _as_dict(doc.get("build-system")) is not None else []),
            ]
            if any(
                p.startswith(f"{pdir}/" if pdir else "") and p.endswith("/serve.py")
                for p in all_paths
            ):
                modes.append("local-server")
            cool_off: Any = None
            uv_rel = posixpath.join(pdir, "uv.toml") if pdir else "uv.toml"
            if uv_rel in all_paths:
                with contextlib.suppress(tomllib.TOMLDecodeError):
                    cool_off = tomllib.loads(texts.get(uv_rel, "")).get("exclude-newer")
            tool_tbl = _as_dict(doc.get("tool"))
            mat = _as_dict(tool_tbl.get("maturin")) if tool_tbl is not None else None
            if mat is not None and isinstance(mat.get("module-name"), str):
                mod_name = str(mat["module-name"])
                lib_rs = posixpath.join(pdir, "src", "lib.rs") if pdir else "src/lib.rs"
                if lib_rs in all_paths:
                    maturin_bridges[mod_name] = maturin_bridges[mod_name.split(".")[-1]] = lib_rs
                modes.append("pyo3-extension")
            dep_groups = _as_dict(doc.get("dependency-groups")) or {}
            dev_deps = [
                str(x)
                for g in dep_groups.values()
                if (g_list := _as_list(g)) is not None
                for x in g_list
                if isinstance(x, str)
            ]
            raw_py_deps = _as_list(proj.get("dependencies")) or []
            parsed = _make_pkg(
                str(proj.get("name") or posixpath.basename(pdir) or repo_root.name),
                pdir,
                "python",
                version=proj.get("version") if isinstance(proj.get("version"), str) else None,
                license=lic or None,
                deliveryModes=modes,
                entrypoints=[f"{k} -> {v}" for k, v in scripts.items()],
                dependencies=[str(d) for d in raw_py_deps if isinstance(d, str)],
                devDependencies=dev_deps,
                summary=proj["description"] if isinstance(proj.get("description"), str) else "",
                supplyChain={
                    "lockfile": _find_lock(pdir, ("uv.lock",)),
                    "coolOff": cool_off if isinstance(cool_off, str) else None,
                    "ignoreScripts": None,
                },
            )
        elif base == "package.json":
            try:
                raw_json = json.loads(txt)
            except ValueError:
                continue
            if (doc := _as_dict(raw_json)) is None:
                continue
            exp_set = _collect_export_paths(doc.get("exports"), pdir)
            if not exp_set:
                exp_set = {
                    posixpath.normpath(posixpath.join(pdir, str(doc[k])))
                    for k in ("main", "module", "types")
                    if isinstance(doc.get(k), str) and str(doc[k]).startswith(".")
                }
            exp_set &= all_paths
            exported_all.update(exp_set)
            modes = [
                m
                for m, cond in (
                    (
                        "esm",
                        doc.get("type") == "module" or any(p.endswith(".mjs") for p in exp_set),
                    ),
                    (
                        "cjs",
                        doc.get("type", "commonjs") == "commonjs"
                        or any(p.endswith(".js") for p in exp_set),
                    ),
                    ("browser-umd", any(p.endswith(".js") for p in exp_set)),
                    ("css-tokens", any(p.endswith(".css") for p in exp_set)),
                )
                if cond
            ]
            cool_off, ign_scripts = None, None
            ws_rel = posixpath.join(pdir, "pnpm-workspace.yaml") if pdir else "pnpm-workspace.yaml"
            if ws_rel in all_paths:
                ws_t = texts.get(ws_rel, "")
                if m_age := re.search(r"minimumReleaseAge\s*:\s*(\d+)", ws_t):
                    mins = int(m_age.group(1))
                    cool_off = (
                        f"{mins // 1440} days"
                        if mins >= 1440 and mins % 1440 == 0
                        else f"{mins} min"
                    )
                if m_ign := re.search(r"ignoreScripts\s*:\s*(true|false)", ws_t, re.IGNORECASE):
                    ign_scripts = m_ign.group(1).lower() == "true"
            exports_dict = _as_dict(doc.get("exports"))
            pkg_deps = _as_dict(doc.get("dependencies")) or {}
            pkg_dev_deps = _as_dict(doc.get("devDependencies")) or {}
            parsed = _make_pkg(
                str(doc.get("name") or posixpath.basename(pdir) or repo_root.name),
                pdir,
                "typescript",
                version=doc.get("version") if isinstance(doc.get("version"), str) else None,
                private=bool(doc.get("private", False)),
                license=doc.get("license") if isinstance(doc.get("license"), str) else None,
                deliveryModes=modes or ["js-package"],
                entrypoints=[str(k) for k in exports_dict]
                if exports_dict is not None
                else ([str(doc["main"])] if isinstance(doc.get("main"), str) else []),
                dependencies=[f"{k}@{v}" for k, v in pkg_deps.items()],
                devDependencies=[f"{k}@{v}" for k, v in pkg_dev_deps.items()],
                supplyChain={
                    "lockfile": _find_lock(
                        pdir, ("pnpm-lock.yaml", "package-lock.json", "yarn.lock")
                    ),
                    "coolOff": cool_off,
                    "ignoreScripts": ign_scripts,
                },
                exportedSet=exp_set,
                summary=doc["description"] if isinstance(doc.get("description"), str) else "",
            )
        elif base == "Cargo.toml":
            try:
                doc = tomllib.loads(txt)
            except tomllib.TOMLDecodeError:
                continue
            if (ptbl := _as_dict(doc.get("package"))) is None:
                continue
            lib_rs = posixpath.join(pdir, "src", "lib.rs") if pdir else "src/lib.rs"
            main_rs = posixpath.join(pdir, "src", "main.rs") if pdir else "src/main.rs"
            cool_off = None
            if "supply-chain-policy.json" in all_paths:
                with contextlib.suppress(ValueError):
                    if (
                        sc := _as_dict(json.loads(texts.get("supply-chain-policy.json", "")))
                    ) is not None and sc.get("coolOffDays"):
                        cool_off = f"{sc['coolOffDays']} days"
            eps = [p for p in (lib_rs, main_rs) if p in all_paths]
            cargo_deps = _as_dict(doc.get("dependencies")) or {}
            cargo_dev_deps = _as_dict(doc.get("dev-dependencies")) or {}
            parsed = _make_pkg(
                str(ptbl.get("name") or posixpath.basename(pdir) or repo_root.name),
                pdir,
                "rust",
                version=ptbl.get("version") if isinstance(ptbl.get("version"), str) else None,
                private=bool(ptbl.get("publish") is False),
                license=ptbl.get("license") if isinstance(ptbl.get("license"), str) else None,
                deliveryModes=(["rust-lib"] if lib_rs in all_paths else [])
                + (["cli-binary"] if (main_rs in all_paths or doc.get("bin")) else [])
                or ["rust-crate"],
                entrypoints=eps,
                dependencies=[str(k) for k in cargo_deps],
                devDependencies=[str(k) for k in cargo_dev_deps],
                supplyChain={
                    "lockfile": _find_lock(pdir, ("Cargo.lock",)),
                    "coolOff": cool_off,
                    "ignoreScripts": None,
                },
                exportedSet=eps,
                summary=ptbl["description"] if isinstance(ptbl.get("description"), str) else "",
            )
        elif base == "plugin.toml":
            try:
                doc = tomllib.loads(txt)
            except tomllib.TOMLDecodeError:
                continue
            if (ptbl := _as_dict(doc.get("plugin"))) is None:
                continue
            hooks = _as_list(doc.get("data_hook")) or []
            eps = ([str(ptbl["entry"])] if isinstance(ptbl.get("entry"), str) else []) + [
                str(hd["sidekick"])
                for h in hooks
                if (hd := _as_dict(h)) is not None and isinstance(hd.get("sidekick"), str)
            ]
            raw_extra = _as_list(ptbl.get("extra_scripts")) or []
            parsed = _make_pkg(
                str(ptbl.get("name") or ptbl.get("id") or posixpath.basename(pdir)),
                pdir,
                "plugin",
                version=ptbl.get("version") if isinstance(ptbl.get("version"), str) else None,
                private=True,
                deliveryModes=["host-plugin", *(["python-sidekick"] if hooks else [])],
                entrypoints=eps,
                dependencies=[str(x) for x in raw_extra if isinstance(x, str)],
                summary=ptbl["description"] if isinstance(ptbl.get("description"), str) else "",
            )

        if parsed is not None:
            if pdir in raw_by_dir:
                dst = raw_by_dir[pdir]
                dst["ecosystem"] = f"{dst['ecosystem']}+{parsed['ecosystem']}"
                for k in ("deliveryModes", "entrypoints", "dependencies", "devDependencies"):
                    dst[k] = list(dict.fromkeys([*dst[k], *parsed[k]]))
                dst["exportedSet"].update(parsed["exportedSet"])
                for k in ("version", "license", "summary"):
                    dst[k] = dst[k] or parsed[k]
                for k in ("lockfile", "coolOff", "ignoreScripts"):
                    if dst["supplyChain"][k] is None:
                        dst["supplyChain"][k] = parsed["supplyChain"][k]
            else:
                raw_by_dir[pdir] = parsed

    top_dirs = {r.rel_path.split("/", 1)[0] for r in records if "/" in r.rel_path}
    for sdir, (sname, eco) in SYNTHETIC_SECTIONS.items():
        if sdir in top_dirs and sdir not in raw_by_dir:
            raw_by_dir[sdir] = _make_pkg(
                sname,
                sdir,
                eco,
                private=True,
                deliveryModes=[eco],
                summary=f"Repository {sdir}/ section.",
            )

    used_ids: set[str] = set()
    id_by_dir: dict[str, str] = {}
    for pdir in sorted(raw_by_dir):
        cand = (
            str(raw_by_dir[pdir]["name"]).lower().replace(" ", "-")
            if not pdir
            else (
                pdir
                if "/" not in pdir
                else (
                    posixpath.basename(pdir)
                    if posixpath.basename(pdir) not in used_ids
                    else pdir.replace("/", "-")
                )
            )
        )
        while cand in used_ids:
            cand += "-pkg"
        used_ids.add(cand)
        id_by_dir[pdir] = cand

    sorted_dirs = sorted(raw_by_dir, key=lambda d: (-len(d), d))
    file_to_pkg: dict[str, str] = {}
    for r in records:
        if roles[r.rel_path] == "generated-harness":
            continue
        for d in sorted_dirs:
            if not d or r.rel_path.startswith(d + "/") or r.rel_path == d:
                file_to_pkg[r.rel_path] = id_by_dir[d]
                break

    packages: list[dict[str, Any]] = []
    for pdir in sorted(raw_by_dir, key=lambda d: (0 if d in {"python", "typescript"} else 1, d)):
        m, pid = raw_by_dir[pdir], id_by_dir[pdir]
        pfiles = [r for r in records if file_to_pkg.get(r.rel_path) == pid]
        sfiles = [r for r in pfiles if roles[r.rel_path] == "authored-source"]
        tfiles = [r for r in pfiles if roles[r.rel_path] == "test"]
        dfiles = [r for r in pfiles if roles[r.rel_path] == "doc"]
        exp_set: set[str] = m["exportedSet"]
        unexp = sorted(
            r.rel_path
            for r in sfiles
            if m["ecosystem"] == "typescript"
            and exp_set
            and r.rel_path.startswith((posixpath.join(pdir, "src") if pdir else "src") + "/")
            and r.rel_path not in exp_set
            and r.rel_path.lower().endswith((".js", ".mjs", ".cjs", ".ts", ".mts", ".tsx"))
        )
        code_sfiles = [
            r
            for r in sfiles
            if posixpath.splitext(r.rel_path.lower())[1]
            not in {".css", ".scss", ".html", ".svg", ".json"}
        ]
        w_cnt = sum(
            1
            for r in code_sfiles
            if _is_wrapper_file(
                r.rel_path, texts.get(r.rel_path, ""), metrics[r.rel_path].physical_lines, all_paths
            )
        )
        r_cnt = len(code_sfiles) - w_cnt
        gaps = [
            g
            for g, cond in (
                (
                    "No dedicated test files inside package directory",
                    bool(sfiles and not tfiles and m["ecosystem"] not in {"docs", "sandbox"}),
                ),
                (f"{len(unexp)} unexported script(s) co-located in package src/", bool(unexp)),
                (
                    "Marked private / unpublished",
                    bool(m["private"] and m["ecosystem"] in {"python", "typescript", "rust"}),
                ),
            )
            if cond
        ]
        packages.append(
            {
                "id": pid,
                "name": m["name"],
                "dir": pdir,
                "ecosystem": m["ecosystem"],
                "version": m["version"],
                "private": m["private"],
                "license": m["license"],
                "deliveryModes": m["deliveryModes"],
                "entrypoints": m["entrypoints"],
                "dependencies": m["dependencies"],
                "devDependencies": m["devDependencies"],
                "supplyChain": m["supplyChain"],
                "sourceFiles": len(sfiles),
                "sourceLoc": sum(metrics[r.rel_path].line_counts()[0] for r in sfiles),
                "testFiles": len(tfiles),
                "testLoc": sum(metrics[r.rel_path].line_counts()[0] for r in tfiles),
                "docFiles": len(dfiles),
                "docLoc": sum(metrics[r.rel_path].line_counts()[0] for r in dfiles),
                "exportedFiles": sorted(exp_set),
                "unexportedFiles": unexp,
                "wrapperFiles": w_cnt,
                "runtimeFiles": r_cnt,
                "ceremonyRatio": round(w_cnt / r_cnt, 2) if r_cnt else 0.0,
                "maturity": None,
                "complexityBalance": None,
                "summary": m["summary"],
                "gaps": gaps,
                "provenance": "measured",
            }
        )
    return (packages, file_to_pkg, exported_all, maturin_bridges)


def _resolve_all_edges(
    snapshot: fdu_graph.FduNativeSnapshot,
    path_to_idx: Mapping[str, int],
    roles: Mapping[str, str],
    texts: Mapping[str, str],
    file_to_pkg: Mapping[str, str],
    maturin_bridges: Mapping[str, str],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    code_seen: set[tuple[int, int, str]] = set()
    doc_seen: set[tuple[int, int]] = set()
    code_edges: list[dict[str, Any]] = []
    doc_edges: list[dict[str, Any]] = []
    idx_to_path = {fi: rel for rel, fi in path_to_idx.items()}

    def _add_code(u: int, v: int, kind: str) -> None:
        if u != v and (u, v, kind) not in code_seen:
            code_seen.add((u, v, kind))
            code_edges.append({"f": u, "t": v, "k": kind, "cyc": 0, "privatePiercing": False})

    def _add_doc(u: int, v: int) -> None:
        if u != v and (u, v) not in doc_seen:
            doc_seen.add((u, v))
            doc_edges.append({"f": u, "t": v, "k": "doc-link", "cyc": 0})

    py_idx: dict[str, int] = {}
    lean_idx: dict[str, int] = {}
    for rel, fi in path_to_idx.items():
        if rel.endswith((".py", ".pyi")):
            parts = re.sub(r"\.pyi?$", "", rel).split("/")
            for s in range(len(parts)):
                tail = parts[s:]
                mod = ".".join(tail[:-1]) if tail[-1] == "__init__" else ".".join(tail)
                if mod:
                    py_idx.setdefault(mod, fi)
        elif rel.endswith((".lean", ".hlean")):
            parts = re.sub(r"\.h?lean$", "", rel).split("/")
            for s in range(len(parts)):
                if mod := ".".join(parts[s:]):
                    lean_idx.setdefault(mod, fi)
    for mod, tgt in maturin_bridges.items():
        if tgt in path_to_idx:
            py_idx[mod] = path_to_idx[tgt]

    rust_crates: dict[str, str] = {}
    for rel, txt in texts.items():
        if posixpath.basename(rel) != "Cargo.toml":
            continue
        with contextlib.suppress(tomllib.TOMLDecodeError):
            cdoc = tomllib.loads(txt)
            if (ptbl := _as_dict(cdoc.get("package"))) is not None and isinstance(
                ptbl.get("name"), str
            ):
                cdir = posixpath.dirname(rel)
                rust_crates[str(ptbl["name"]).replace("-", "_")] = (
                    posixpath.join(cdir, "src") if cdir else "src"
                )
            for sec in ("dependencies", "dev-dependencies", "build-dependencies"):
                sec_tbl = _as_dict(cdoc.get(sec)) or {}
                for val in sec_tbl.values():
                    if (vd := _as_dict(val)) is not None and isinstance(vd.get("path"), str):
                        dep = posixpath.normpath(
                            posixpath.join(posixpath.dirname(rel), str(vd["path"]), "Cargo.toml")
                        )
                        if dep in path_to_idx:
                            _add_code(path_to_idx[rel], path_to_idx[dep], "static-import")

    # Scan Rust `mod child;` declarations up front so `_resolve_rust` knows which
    # files are already owned via `mod` by a crate root (`lib.rs`) or parent (`mod.rs`).
    rust_mod_parents: dict[int, set[int]] = defaultdict(set)
    for rel, txt in texts.items():
        if not rel.endswith(".rs"):
            continue
        src_i, cur_dir, stem = (
            path_to_idx[rel],
            posixpath.dirname(rel),
            posixpath.splitext(posixpath.basename(rel))[0],
        )
        for m in _RUST_MOD_RE.finditer(txt):
            mn = m.group(1)
            cands = [posixpath.join(cur_dir, f"{mn}.rs"), posixpath.join(cur_dir, mn, "mod.rs")]
            if stem not in {"lib", "main", "mod"}:
                cands += [
                    posixpath.join(cur_dir, stem, f"{mn}.rs"),
                    posixpath.join(cur_dir, stem, mn, "mod.rs"),
                ]
            if (
                ti := next(
                    (
                        path_to_idx[cn]
                        for c in cands
                        if (cn := posixpath.normpath(c)) in path_to_idx
                    ),
                    None,
                )
            ) is not None:
                _add_code(src_i, ti, "static-import")
                rust_mod_parents[ti].add(src_i)

    rust_anc_cache: dict[int, frozenset[int]] = {}

    def _rust_mod_ancestors(fi: int) -> frozenset[int]:
        if fi in rust_anc_cache:
            return rust_anc_cache[fi]
        vis: set[int] = set()
        stack = list(rust_mod_parents.get(fi, ()))
        while stack:
            cur = stack.pop()
            if cur not in vis:
                vis.add(cur)
                stack.extend(rust_mod_parents.get(cur, ()))
        res = frozenset(vis)
        rust_anc_cache[fi] = res
        return res

    def _resolve_rust(crate_src: str, segs: list[str], cur_rel: str) -> int | None:
        if not crate_src or not segs:
            return None
        cur_dir, base_dir, rest = posixpath.dirname(cur_rel), crate_src, list(segs)
        is_internal = rest[0] in {"crate", "self", "super"}
        src_i = path_to_idx.get(cur_rel)
        ancestors: frozenset[int] = _rust_mod_ancestors(src_i) if src_i is not None else frozenset()
        if rest[0] == "self":
            base_dir, rest = cur_dir, rest[1:]
        elif rest[0] == "super":
            base_dir = (
                posixpath.dirname(cur_dir)
                if posixpath.basename(cur_rel) in {"mod.rs", "lib.rs", "main.rs"}
                else cur_dir
            )
            rest = rest[1:]
            while rest and rest[0] == "super":
                base_dir, rest = posixpath.dirname(base_dir), rest[1:]
        elif rest[0] == "crate":
            rest = rest[1:]
        for ln in range(len(rest), 0, -1):
            sub = "/".join(rest[:ln])
            for c in (
                posixpath.join(base_dir, f"{sub}.rs"),
                posixpath.join(base_dir, sub, "mod.rs"),
            ):
                if (cn := posixpath.normpath(c)) in path_to_idx:
                    ti = path_to_idx[cn]
                    # Do not add back-edges from a submodule to an ancestor that already
                    # owns it via `mod child;` (avoids synthetic parent/child 2-cycles).
                    if is_internal and ti in ancestors:
                        return None
                    return ti
        # Do not fall back unresolved `use crate::{Item};` references to `lib.rs` / `main.rs`
        # when the caller is already inside that crate root or owned via `mod`.
        if is_internal and cur_rel.startswith(crate_src + "/"):
            return None
        return next(
            (
                ti
                for r in (posixpath.join(crate_src, "lib.rs"), posixpath.join(crate_src, "main.rs"))
                if r in path_to_idx and r != cur_rel and (ti := path_to_idx[r]) not in ancestors
            ),
            None,
        )

    def _resolve_js(src_rel: str, spec: str) -> int | None:
        if not spec.startswith("."):
            return None
        base = posixpath.normpath(posixpath.join(posixpath.dirname(src_rel), spec))
        stem, ext = posixpath.splitext(base)
        cands = [
            base,
            *(stem + te for te in JS_TO_TS.get(ext.lower(), ())),
            *(base + e for e in JS_EXTS),
            *(posixpath.join(base, f"index{e}") for e in JS_EXTS),
        ]
        return next(
            (path_to_idx[cn] for c in cands if (cn := posixpath.normpath(c)) in path_to_idx), None
        )

    def _resolve_py(mod: str) -> int | None:
        parts = mod.split(".")
        return next(
            (py_idx[s] for ln in range(len(parts), 0, -1) if (s := ".".join(parts[:ln])) in py_idx),
            None,
        )

    # 1. Native static-import edges + Rust `mod child;`
    sorted_rsrcs = sorted(rust_crates.values(), key=len, reverse=True)
    for src_rel, nedges in snapshot.edges_by_path.items():
        if src_rel not in path_to_idx:
            continue
        src_i, is_doc = path_to_idx[src_rel], roles[src_rel] == "doc"
        crate_src = next(
            (
                sd
                for sd in sorted_rsrcs
                if src_rel.startswith(sd + "/")
                or (posixpath.dirname(sd) and src_rel.startswith(posixpath.dirname(sd) + "/"))
            ),
            "",
        )
        for ne in nedges:
            if ne.kind != "imports":
                continue
            tgt_i: int | None = None
            if ne.language == "python":
                lvl = len(ne.target) - len(ne.target.lstrip("."))
                mod = ne.target[lvl:]
                if lvl > 0:
                    pdir = posixpath.dirname(src_rel)
                    for _ in range(lvl - 1):
                        pdir = posixpath.dirname(pdir)
                    parts = [p for p in mod.split(".") if p and p != "*"]
                    for ln in range(len(parts), 0, -1):
                        sub = "/".join(parts[:ln])
                        tgt_i = next(
                            (
                                path_to_idx[cn]
                                for c in (
                                    posixpath.join(pdir, f"{sub}.py"),
                                    posixpath.join(pdir, f"{sub}.pyi"),
                                    posixpath.join(pdir, sub, "__init__.py"),
                                )
                                if (cn := posixpath.normpath(c)) in path_to_idx
                            ),
                            None,
                        )
                        if tgt_i is not None:
                            break
                    if tgt_i is None and parts and parts[0] in py_idx:
                        tgt_i = py_idx[parts[0]]
                    if tgt_i is None:
                        tgt_i = path_to_idx.get(
                            posixpath.normpath(posixpath.join(pdir, "__init__.py"))
                        )
                else:
                    tgt_i = _resolve_py(mod)
            elif ne.language in {"javascript", "jsx", "typescript", "tsx"}:
                tgt_i = _resolve_js(src_rel, ne.target)
            elif ne.language == "rust" and (
                segs := [s for s in ne.target.split("::") if s and s != "*"]
            ):
                if segs[0] in {"crate", "self", "super"}:
                    tgt_i = _resolve_rust(crate_src, segs, src_rel)
                elif segs[0] in rust_crates:
                    tgt_i = _resolve_rust(rust_crates[segs[0]], segs[1:] or ["lib"], src_rel)
            elif ne.language == "lean":
                tgt_i = lean_idx.get(ne.target)
            if tgt_i is not None:
                _add_doc(src_i, tgt_i) if is_doc else _add_code(src_i, tgt_i, "static-import")

    # 2. CJS facade + 3. Browser-global UMD (skipping co-producers of same global namespace)
    js_stripped: dict[str, str] = {}
    global_producers: dict[str, set[int]] = defaultdict(set)
    for rel, txt in texts.items():
        if not rel.lower().endswith((".js", ".mjs", ".cjs")):
            continue
        stripped, src_i = _JS_COMMENT_RE.sub(" ", txt), path_to_idx[rel]
        js_stripped[rel] = stripped
        for m in _CJS_REQ_RE.finditer(stripped):
            if (ti := _resolve_js(rel, m.group(1))) is not None:
                _add_code(src_i, ti, "cjs-facade")
        if roles[rel] == "authored-source":
            for m in _GLOBAL_ASSIGN_RE.finditer(stripped):
                global_producers[m.group(1)].add(src_i)

    if global_producers:
        g_pat = "|".join(re.escape(g) for g in sorted(global_producers, key=len, reverse=True))
        dot_re, obj_re = (
            re.compile(rf"\b({g_pat})\."),
            re.compile(rf"\b(?:window|globalThis|global|root|self)\.({g_pat})\b"),
        )
        for rel, stripped in js_stripped.items():
            src_i, clean = path_to_idx[rel], _GLOBAL_ASSIGN_RE.sub(" ", stripped)
            for gname in set(dot_re.findall(clean)) | set(obj_re.findall(clean)):
                if src_i not in (prods := global_producers[gname]):
                    for prod_i in sorted(prods):
                        _add_code(src_i, prod_i, "browser-global")

    # 4. Build-seam edges
    web_exts = (".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".css")
    entry_names = (
        "index.ts",
        "index.tsx",
        "index.js",
        "index.mjs",
        "main.ts",
        "main.js",
        "app.ts",
        "app.js",
    )
    quoted_token_re = re.compile(r"""["']([A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*)["']""")
    web_map: dict[str, list[int]] = defaultdict(list)
    authored_web_paths: list[str] = []
    for rel, fi in path_to_idx.items():
        if roles[rel] == "authored-source" and rel.lower().endswith(web_exts):
            authored_web_paths.append(rel)
            web_map[posixpath.basename(rel)].append(fi)
            if len(parts := rel.split("/")) >= 2:
                web_map["/".join(parts[-2:])].append(fi)
    authored_web_paths.sort()

    def _resolve_web(ref: str) -> int | None:
        cleaned = ref.lstrip("/").removeprefix("assets/")
        cands = web_map.get(cleaned) or web_map.get(posixpath.basename(cleaned)) or []
        return next((ci for ci in cands if "/src/" in idx_to_path[ci]), cands[0]) if cands else None

    def _resolve_dynamic_build_seam(src_rel: str, src_txt: str, src_pkg: str) -> int | None:
        src_idx = path_to_idx[src_rel]
        is_hatch = posixpath.basename(src_rel) == "hatch_build.py"
        for ref in sorted(set(_ASSET_STR_RE.findall(src_txt))):
            if (ti := _resolve_web(ref)) is not None and ti != src_idx:
                return ti
        quoted = {tok.strip("/") for tok in quoted_token_re.findall(src_txt) if tok.strip("/")}
        if not quoted:
            return None
        pool = [
            p
            for p in authored_web_paths
            if path_to_idx[p] != src_idx and file_to_pkg.get(p, "") != src_pkg
        ] or [p for p in authored_web_paths if path_to_idx[p] != src_idx]
        matched: list[str] = []
        for cand in pool:
            dname = posixpath.dirname(cand)
            dparts = [seg for seg in dname.split("/") if seg]
            if not dparts:
                continue
            direct_prefix = any(dname == q or dname.startswith(f"{q}/") for q in quoted if "/" in q)
            segmented_match = len(dparts) >= 2 and dparts[0] in quoted and dparts[1] in quoted
            hatch_top_match = is_hatch and dparts[0] in quoted
            if direct_prefix or segmented_match or hatch_top_match:
                matched.append(cand)
        if not matched:
            return None

        def _entry_rank(p: str) -> tuple[int, int, str]:
            bname = posixpath.basename(p).lower()
            in_src = 0 if ("/src/" in f"/{p}") else 1
            is_css = 1 if bname.endswith(".css") else 0
            try:
                ep_prio = entry_names.index(bname)
            except ValueError:
                ep_prio = len(entry_names) + (1 if is_css else 0)
            return (in_src, ep_prio, p)

        matched.sort(key=_entry_rank)
        return path_to_idx[matched[0]]

    for rel, txt in texts.items():
        base, src_i, pkg_id = posixpath.basename(rel), path_to_idx[rel], file_to_pkg.get(rel, "")
        if base == "hatch_build.py" or rel.endswith("_assets.py"):
            if (ti := _resolve_dynamic_build_seam(rel, txt, pkg_id)) is not None:
                _add_code(src_i, ti, "build-seam")
        elif (
            rel.endswith(".py")
            and roles[rel] == "authored-source"
            and pkg_id not in {"devtools", "explorations"}
            and not base.startswith(("verify_", "check_"))
        ):
            if len(refs := set(_ASSET_STR_RE.findall(txt))) >= 3:
                for ref in sorted(refs):
                    if (ti := _resolve_web(ref)) is not None:
                        _add_code(src_i, ti, "build-seam")
        elif base == "plugin.toml":
            with contextlib.suppress(tomllib.TOMLDecodeError):
                pdoc = tomllib.loads(txt)
                ptbl = _as_dict(pdoc.get("plugin")) or {}
                pdir = posixpath.dirname(rel)
                for key in ("entry", "styles"):
                    if (
                        isinstance(val := ptbl.get(key), str)
                        and (lr := posixpath.normpath(posixpath.join(pdir, val))) in path_to_idx
                    ):
                        _add_code(src_i, path_to_idx[lr], "build-seam")
                for h in _as_list(pdoc.get("data_hook")) or []:
                    if (hd := _as_dict(h)) is not None and isinstance(hd.get("sidekick"), str):
                        sk = posixpath.normpath(
                            posixpath.join(pdir, f"{str(hd['sidekick']).split(':', 1)[0]}.py")
                        )
                        if sk in path_to_idx:
                            _add_code(src_i, path_to_idx[sk], "build-seam")
                for scr in _as_list(ptbl.get("extra_scripts")) or []:
                    if isinstance(scr, str) and (ti := _resolve_web(scr)) is not None:
                        _add_code(src_i, ti, "build-seam")

    # 5. Doc links
    for rel, txt in texts.items():
        if roles[rel] != "doc":
            continue
        src_i, cur_dir = path_to_idx[rel], posixpath.dirname(rel)
        for m in _MD_LINK_RE.finditer(txt):
            rt = m.group(1).strip().split("?", 1)[0]
            if (
                rt
                and not rt.startswith(("http://", "https://", "mailto:", "data:"))
                and (cn := posixpath.normpath(posixpath.join(cur_dir, rt))) in path_to_idx
            ):
                _add_doc(src_i, path_to_idx[cn])

    # 6. Cross-package Python private-piercing AST scan
    def _is_priv(n: str) -> bool:
        return n.startswith("_") and not (n.startswith("__") and n.endswith("__"))

    private_piercings: list[dict[str, Any]] = []
    piercing_pairs: set[tuple[int, int]] = set()
    for rel, txt in texts.items():
        if not rel.endswith(".py") or roles[rel] != "authored-source":
            continue
        src_pkg, src_i = file_to_pkg.get(rel, ""), path_to_idx[rel]
        try:
            tree = ast.parse(txt, filename=rel)
        except SyntaxError:
            continue
        aliases: dict[str, tuple[str, int, str]] = {}
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for a in node.names:
                    if (
                        (ti := _resolve_py(a.name)) is not None
                        and (tp := file_to_pkg.get(idx_to_path[ti], ""))
                        and tp != src_pkg
                    ):
                        aliases[a.asname or a.name.split(".")[0]] = (a.name, ti, tp)
                        if any(_is_priv(s) for s in a.name.split(".")):
                            piercing_pairs.add((src_i, ti))
                            private_piercings.append(
                                {
                                    "fromPath": rel,
                                    "fromPackage": src_pkg,
                                    "toPath": idx_to_path[ti],
                                    "toPackage": tp,
                                    "module": a.name,
                                    "symbols": [],
                                    "line": node.lineno,
                                    "kind": "private-module",
                                }
                            )
            elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                if (
                    (ti := _resolve_py(node.module)) is None
                    or not (tp := file_to_pkg.get(idx_to_path[ti], ""))
                    or tp == src_pkg
                ):
                    continue
                mod_priv = any(_is_priv(s) for s in node.module.split("."))
                priv_syms: list[str] = []
                for a in node.names:
                    if (
                        si := _resolve_py(f"{node.module}.{a.name}")
                    ) is not None and file_to_pkg.get(idx_to_path[si], "") != src_pkg:
                        aliases[a.asname or a.name] = (f"{node.module}.{a.name}", si, tp)
                    if _is_priv(a.name):
                        priv_syms.append(a.name)
                if mod_priv or priv_syms:
                    piercing_pairs.add((src_i, ti))
                    private_piercings.append(
                        {
                            "fromPath": rel,
                            "fromPackage": src_pkg,
                            "toPath": idx_to_path[ti],
                            "toPackage": tp,
                            "module": node.module,
                            "symbols": [a.name for a in node.names]
                            if mod_priv
                            else sorted(priv_syms),
                            "line": node.lineno,
                            "kind": "private-module" if mod_priv else "private-symbol",
                        }
                    )
        attr_hits: dict[tuple[str, int, str], tuple[set[str], int]] = {}
        for node in ast.walk(tree):
            if (
                isinstance(node, ast.Attribute)
                and isinstance(node.value, ast.Name)
                and node.value.id in aliases
                and _is_priv(node.attr)
            ):
                k = aliases[node.value.id]
                syms, fl = attr_hits.get(k, (set(), node.lineno))
                syms.add(node.attr)
                attr_hits[k] = (syms, min(fl, node.lineno))
        for (mname, ti, tp), (syms, fl) in sorted(attr_hits.items()):
            piercing_pairs.add((src_i, ti))
            private_piercings.append(
                {
                    "fromPath": rel,
                    "fromPackage": src_pkg,
                    "toPath": idx_to_path[ti],
                    "toPackage": tp,
                    "module": mname,
                    "symbols": sorted(syms),
                    "line": fl,
                    "kind": "private-attribute",
                }
            )

    for e in code_edges:
        if (e["f"], e["t"]) in piercing_pairs:
            e["privatePiercing"] = True
    return (code_edges, doc_edges, private_piercings)


def _build_docs_catalog(
    records: Sequence[fdu_graph.NativeFileRecord],
    roles: Mapping[str, str],
    texts: Mapping[str, str],
    metrics: Mapping[str, fdu_graph.NativeFileMetrics],
    doc_edges: Sequence[Mapping[str, Any]],
    packages: Sequence[Mapping[str, Any]],
) -> list[dict[str, Any]]:
    idx_to_path = [r.rel_path for r in records]
    in_map: dict[str, list[str]] = defaultdict(list)
    out_map: dict[str, list[str]] = defaultdict(list)
    for e in doc_edges:
        out_map[idx_to_path[int(e["f"])]].append(idx_to_path[int(e["t"])])
        in_map[idx_to_path[int(e["t"])]].append(idx_to_path[int(e["f"])])

    shipped_pkg_ids = {str(p["id"]).lower() for p in packages}
    shipped_dirs = (
        set(shipped_pkg_ids)
        | {
            seg
            for p in packages
            if (pdir_low := str(p["dir"]).strip("/").lower())
            for seg in (pdir_low, posixpath.basename(pdir_low))
        }
        | {
            seg
            for r in records
            for parts in (r.rel_path.lower().split("/"),)
            for seg in ([parts[0]] if len(parts) >= 2 else [])
            + ([f"{parts[0]}/{parts[1]}"] if len(parts) >= 3 else [])
        }
    )
    cli_progs = {
        ep.split(" -> ", 1)[0].strip().lower()
        for p in packages
        for ep in p["entrypoints"]
        if " -> " in ep
    }
    cli_cmds = {
        m.group(1).lower()
        for rel, txt in texts.items()
        if rel.endswith(".py") and roles[rel] == "authored-source"
        for m in _CLI_SUBCMD_RE.finditer(txt)
    }

    catalog: list[dict[str, Any]] = []
    for rec in records:
        if roles[rel := rec.rel_path] != "doc":
            continue
        if posixpath.splitext(rel.lower())[1] not in PROSE_DOC_EXTS or _is_license_boilerplate(rel):
            continue
        txt, met = texts.get(rel, ""), metrics[rel]
        lines = txt.splitlines()
        fm: dict[str, str] = {}
        body_start = 0
        if lines and lines[0].strip() == "---":
            for li in range(1, min(len(lines), 40)):
                if lines[li].strip() == "---":
                    fm = {
                        k.strip(): v.strip().strip("\"'")
                        for fl in lines[1:li]
                        if ":" in fl
                        for k, v in (fl.split(":", 1),)
                    }
                    body_start = li + 1
                    break
        headings: list[dict[str, Any]] = []
        stale: list[dict[str, Any]] = []
        seen_stale: set[tuple[int, str]] = set()
        in_fence = False
        for li in range(body_start, len(lines)):
            s = lines[li].strip()
            if s.startswith(("```", "~~~")):
                in_fence = not in_fence
                continue
            if in_fence:
                continue
            if hm := _MD_HEADING_RE.match(s):
                headings.append({"level": len(hm.group(1)), "text": hm.group(2), "line": li + 1})
            for pm in _PLANNED_RE.finditer(lines[li]):
                phrase = pm.group(1).strip().rstrip(")/.,;:")
                low, toks = phrase.lower(), phrase.lower().split()
                ev = (
                    f"CLI subcommand `{phrase}` is already implemented"
                    if len(toks) == 2 and toks[0] in cli_progs and toks[1] in cli_cmds
                    else (
                        f"Path/package `{phrase}` already exists in repository"
                        if low in shipped_dirs and ("/" in low or low in shipped_pkg_ids)
                        else None
                    )
                )
                if ev and (li + 1, low) not in seen_stale:
                    seen_stale.add((li + 1, low))
                    stale.append({"line": li + 1, "phrase": pm.group(0).strip(), "evidence": ev})
        raw_title = fm.get("title") or (
            str(headings[0]["text"]) if headings else posixpath.basename(rel)
        )
        clean_title = re.sub(r"`([^`]*)`", r"\1", raw_title).strip()
        catalog.append(
            {
                "path": rel,
                "title": clean_title,
                "loc": met.line_counts()[0],
                "physicalLoc": met.physical_lines,
                "words": len(txt.split()),
                "frontmatter": fm,
                "headings": headings[:80],
                "hasGuidelinesFooter": "common-doc-guidelines.md" in txt,
                "inLinks": len(in_map[rel]),
                "outLinks": len(out_map[rel]),
                "inLinkPaths": sorted(in_map[rel]),
                "outLinkPaths": sorted(out_map[rel]),
                "staleFindings": stale,
            }
        )
    return sorted(catalog, key=lambda d: (-d["inLinks"], d["path"]))


def _build_seams(
    packages: Sequence[Mapping[str, Any]],
    files: Sequence[Mapping[str, Any]],
    code_edges: Sequence[Mapping[str, Any]],
    private_piercings: Sequence[Mapping[str, Any]],
    texts: Mapping[str, str],
) -> list[dict[str, Any]]:
    seams: list[dict[str, Any]] = []
    seen: set[str] = set()

    def _add(
        sid: str,
        src: str,
        tgt: str,
        kind: str,
        cls: str,
        lbl: str,
        detail: str,
        sfiles: Sequence[str],
    ) -> None:
        if sid not in seen and src != tgt:
            seen.add(sid)
            seams.append(
                {
                    "id": sid,
                    "from": src,
                    "to": tgt,
                    "kind": kind,
                    "classification": cls,
                    "label": lbl,
                    "detail": detail,
                    "files": sorted(set(sfiles)),
                }
            )

    by_pair: dict[tuple[str, str, str], list[str]] = defaultdict(list)
    for e in code_edges:
        u, v = files[int(e["f"])], files[int(e["t"])]
        if u["packageId"] and v["packageId"] and u["packageId"] != v["packageId"]:
            by_pair[(str(u["packageId"]), str(v["packageId"]), str(e["k"]))].append(
                f"{u['path']} -> {v['path']}"
            )
    for (pu, pv, kind), pairs in sorted(by_pair.items()):
        sfiles = [p.split(" -> ", 1)[0] for p in pairs][:12]
        if kind == "build-seam":
            has_hook = any("hatch_build.py" in p or "_assets.py" in p for p in pairs)
            _add(
                f"seam:{pu}->{pv}:build",
                pu,
                pv,
                "build-seam",
                "clean-piercing" if has_hook else "declared-seam",
                "Build hook & editable asset bridge"
                if has_hook
                else (
                    "plugin.toml extra_scripts"
                    if any("plugin.toml" in p for p in pairs)
                    else "Asset bundle seam"
                ),
                f"{len(pairs)} build/asset link(s)",
                sfiles,
            )
        elif kind == "static-import":
            _add(
                f"seam:{pu}->{pv}:import",
                pu,
                pv,
                "package-import",
                "declared-seam",
                "Cross-package import",
                f"{len(pairs)} import link(s)",
                sfiles,
            )
        elif kind == "browser-global":
            _add(
                f"seam:{pu}->{pv}:global",
                pu,
                pv,
                "browser-global",
                "declared-seam",
                "Browser global binding",
                f"{len(pairs)} global ref(s)",
                sfiles,
            )

    priv_pair: dict[tuple[str, str], list[Mapping[str, Any]]] = defaultdict(list)
    for pp in private_piercings:
        priv_pair[(str(pp["fromPackage"]), str(pp["toPackage"]))].append(pp)
    for (pu, pv), items in sorted(priv_pair.items()):
        mods, syms = (
            sorted({str(it["module"]) for it in items}),
            sorted({s for it in items for s in it["symbols"]}),
        )
        pfiles = [str(it["fromPath"]) for it in items] + [
            str(it["toPath"]) for it in items if it.get("toPath")
        ]
        _add(
            f"seam:{pu}->{pv}:private",
            pu,
            pv,
            "private-import",
            "private-piercing",
            f"Private internal imports ({len(syms) or len(mods)})",
            f"Modules: {', '.join(mods)}; symbols: {', '.join(syms) if syms else 'private module'}",
            pfiles,
        )

    pkg_names = {str(p["name"]) for p in packages}
    for pkg in packages:
        if pkg["ecosystem"] not in {"python", "typescript", "rust", "rust+python", "python+rust"}:
            continue
        pid, pdir = str(pkg["id"]), str(pkg["dir"])
        man = next(
            (
                posixpath.join(pdir, m) if pdir else m
                for m in ("pyproject.toml", "package.json", "Cargo.toml")
                if (posixpath.join(pdir, m) if pdir else m) in texts
            ),
            "",
        )
        for dep in list(pkg["dependencies"])[:6]:
            if (
                dname := re.split(r"[<>=!~@\s\[]", str(dep), maxsplit=1)[0].strip()
            ) and dname not in pkg_names:
                _add(
                    f"seam:{pid}->ext:{dname}",
                    pid,
                    f"ext:{dname}",
                    "external-engine",
                    "external",
                    str(dep),
                    f"Runtime dependency `{dep}`",
                    [man] if man else [],
                )
    return seams


def _extract_schema_keys(text: str, rel_path: str) -> list[str]:
    """Extract up to 8 top-level keys or targets from structured config/data files."""
    if not text:
        return []
    ext = posixpath.splitext(rel_path.lower())[1]
    base = posixpath.basename(rel_path)
    keys: list[str] = []
    if ext == ".json":
        try:
            if (obj := _as_dict(json.loads(text))) is not None:
                keys = [str(k) for k in list(obj.keys())[:8]]
        except ValueError:
            pass
    elif ext == ".toml":
        try:
            toml_obj = tomllib.loads(text)
            keys = [str(k) for k in list(toml_obj.keys())[:8]]
        except tomllib.TOMLDecodeError:
            pass
    elif ext in {".yml", ".yaml"}:
        for line in text.splitlines():
            if line and not line[0].isspace() and not line.startswith("#") and ":" in line:
                k = line.split(":", 1)[0].strip().strip("'\"")
                if k and k not in keys:
                    keys.append(k)
                    if len(keys) >= 8:
                        break
    elif base == "Makefile" or ext == ".mk":
        for line in text.splitlines():
            m = re.match(r"^([A-Za-z0-9_.-]+)\s*:(?!=)", line)
            if m and not m.group(1).startswith(".") and m.group(1) not in keys:
                keys.append(m.group(1))
                if len(keys) >= 8:
                    break
    return keys


def _apply_overlay(
    overlay_path: Path | None,
    repo_root: Path,
    head_sha: str,
    packages: list[dict[str, Any]],
    files: list[dict[str, Any]],
) -> dict[str, Any] | None:
    if overlay_path is None:
        return None
    raw = _as_dict(json.loads(overlay_path.read_text(encoding="utf-8")))
    if raw is None:
        raise TypeError(f"Overlay must be a JSON object: {overlay_path}")
    overlay: dict[str, Any] = dict(raw)
    ov_c, behind = str(overlay.get("commit") or ""), None
    if ov_c and head_sha:
        behind = (
            0
            if (head_sha.startswith(ov_c) or ov_c.startswith(head_sha))
            else (
                int(cnt)
                if (
                    cnt := (
                        _run_git(repo_root, ["rev-list", "--count", f"{ov_c}..HEAD"]) or ""
                    ).strip()
                ).isdigit()
                else None
            )
        )
    overlay["commitsBehind"] = behind

    pkg_by_id = {str(p["id"]): p for p in packages}
    for raw_comp in _as_list(overlay.get("componentMaturity")) or []:
        if (comp := _as_dict(raw_comp)) is None:
            continue
        cpath = str(comp.get("path") or comp.get("dir") or "").strip("/")
        rating = comp.get("rating") or comp.get("maturity")
        balance = comp.get("complexityBalance")
        tp = pkg_by_id.get(str(comp.get("id") or "")) or next(
            (p for p in packages if cpath and str(p["dir"]).strip("/") == cpath), None
        )
        if tp is not None:
            if isinstance(rating, str):
                tp["maturity"], tp["provenance"] = rating, "curated"
            if isinstance(balance, str):
                tp["complexityBalance"], tp["provenance"] = balance, "curated"
            if isinstance(comp.get("summary"), str) and comp["summary"]:
                tp["summary"] = comp["summary"]
            if isinstance(comp.get("evidence"), str) and comp["evidence"]:
                tp["evidence"] = comp["evidence"]
            if (comp_gaps := _as_list(comp.get("gaps"))) is not None:
                tp["gaps"] = list(dict.fromkeys([*tp["gaps"], *(str(g) for g in comp_gaps)]))

    # Keep `files[]` strictly pure structural telemetry: do NOT stamp blunt
    # directory-wide complexityBalance verdicts across random files. Nuanced
    # assessments live in the unevenly distributed `annotations` layer instead.
    _ = files
    return overlay


_POSTURE_RANK: dict[str, int] = {
    "boundary-friction": 0,
    "possible-accidental": 1,
    "essential-core": 2,
    "clean-piercing": 3,
    "transitional-overlap": 4,
    "verification-gap": 5,
    "structural-note": 6,
}


def _build_annotations(
    packages: Sequence[Mapping[str, Any]],
    files: Sequence[Mapping[str, Any]],
    docs: Sequence[Mapping[str, Any]],
    audit: Mapping[str, Any],
    kpis: Mapping[str, Any],
    overlay: Mapping[str, Any] | None,
) -> list[dict[str, Any]]:
    """Build unevenly distributed spatial review annotations over pure code structure.

    Tier 2 heuristic annotations fire automatically on any repository (zero overlay
    required) strictly where structural contours warrant attention. Tier 3 curated
    annotations from an optional overlay enrich or supersede generic heuristic entries
    via `replaces`, leaving ordinary files un-stamped.
    """
    file_by_path = {str(f["path"]): f for f in files}
    all_paths = sorted(file_by_path.keys())
    heuristics: dict[str, dict[str, Any]] = {}

    def _pkgs_for(targets: Sequence[str], fallback: Sequence[str] = ()) -> list[str]:
        found: list[str] = []
        for tp in targets:
            f = file_by_path.get(tp)
            pid = str(f["packageId"]) if f and f.get("packageId") else ""
            if pid and pid not in found:
                found.append(pid)
        for pid in fallback:
            if pid and pid not in found:
                found.append(pid)
        return found

    def _disambig_id(prefix: str, rel_path: str, base_counts: Counter[str]) -> str:
        base = posixpath.basename(rel_path)
        if base_counts[base] <= 1:
            return f"{prefix}-{base}"
        slug = re.sub(r"[^A-Za-z0-9._-]+", "-", rel_path).strip("-")
        return f"{prefix}-{slug}"

    # 1. Private-helper piercings (grouped by fromPackage -> toPackage without overwrite)
    pierce_groups: dict[tuple[str, str], list[Mapping[str, Any]]] = defaultdict(list)
    for pp in audit.get("privatePiercings", []):
        from_pkg = str(pp.get("fromPackage") or "repo")
        to_pkg = str(pp.get("toPackage") or "")
        pierce_groups[(from_pkg, to_pkg)].append(pp)
    for (from_pkg, to_pkg), items in sorted(pierce_groups.items()):
        aid = f"h-pierce-{from_pkg}-{to_pkg}"
        from_paths: list[str] = []
        targets: list[str] = []
        syms_desc: list[str] = []
        lines: list[int] = []
        for it in items:
            fp = it.get("fromPath")
            if isinstance(fp, str) and fp:
                if fp not in from_paths:
                    from_paths.append(fp)
                if fp not in targets:
                    targets.append(fp)
            tp = it.get("toPath")
            if isinstance(tp, str) and tp and tp not in targets:
                targets.append(tp)
            if isinstance(it.get("line"), int):
                lines.append(int(it["line"]))
            s = ", ".join(it.get("symbols") or []) or str(it.get("module") or "")
            desc = f"{it.get('module')} ({s})" if s != it.get("module") else s
            if desc not in syms_desc:
                syms_desc.append(desc)
        callers_str = ", ".join(from_paths[:3]) + (
            f" (+{len(from_paths) - 3} more)" if len(from_paths) > 3 else ""
        )
        heuristics[aid] = {
            "id": aid,
            "scope": "seam",
            "targets": targets,
            "packages": _pkgs_for(targets, (from_pkg, to_pkg)),
            "lineRange": [min(lines), max(lines)] if lines and len(from_paths) == 1 else None,
            "posture": "boundary-friction",
            "provenance": "measured",
            "title": f"Private cross-package access: {from_pkg} → {to_pkg}",
            "observation": f"{callers_str} reaches across package boundaries into private internals of `{to_pkg}`.",
            "whyItMatters": "Internal refactors inside the target package can silently break callers; a small public seam avoids the coupling.",
            "evidence": "; ".join(syms_desc),
        }

    # 2. Unwired exported modules (0 shipping runtime callers)
    unwired_items = list(audit.get("unwiredExports", []))
    unwired_base_counts = Counter(posixpath.basename(str(uw["path"])) for uw in unwired_items)
    for uw in unwired_items:
        up = str(uw["path"])
        base = posixpath.basename(up)
        aid = _disambig_id("h-unwired", up, unwired_base_counts)
        exp_c = int(uw.get("explorationCallers", 0))
        exp_note = f", {exp_c} exploration" if exp_c > 0 else ""
        heuristics[aid] = {
            "id": aid,
            "scope": "file",
            "targets": [up],
            "packages": _pkgs_for([up]),
            "lineRange": [1, min(60, int(uw.get("physicalLoc") or 1))],
            "posture": "possible-accidental",
            "provenance": "heuristic",
            "title": f"Unwired exported module: {base}",
            "observation": f"Exported module ({int(uw['physicalLoc']):,} physical LOC, {uw['symbolCount']} symbols) has 0 shipping runtime consumers.",
            "whyItMatters": "Abstractions built ahead of live call sites carry maintenance and cognitive cost until real callers adopt them.",
            "evidence": f"0 shipping callers · {uw['testCallers']} test · {uw['wrapperCallers']} wrapper{exp_note}",
        }

    # 3. High wrapper/declaration ceremony clusters
    for cp in audit.get("ceremonyPackages", []):
        if int(cp["wrapperFiles"]) >= 4 and float(cp["ratio"]) >= 1.0:
            pid = str(cp["packageId"])
            aid = f"h-ceremony-{pid}"
            wpaths = [
                str(f["path"]) for f in files if f["packageId"] == pid and bool(f.get("isWrapper"))
            ]
            heuristics[aid] = {
                "id": aid,
                "scope": "cluster",
                "targets": wpaths,
                "packages": [pid],
                "lineRange": None,
                "posture": "possible-accidental",
                "provenance": "heuristic",
                "title": f"Wrapper & declaration ceremony in `{cp['name']}` ({cp['wrapperFiles']}:{cp['runtimeFiles']})",
                "observation": f"{cp['wrapperFiles']} thin facade/type files ({cp['wrapperLoc']:,} LOC) wrap {cp['runtimeFiles']} runtime modules.",
                "whyItMatters": "Hand-maintained shim layers inflate directory scanning noise and can drift from runtime exports.",
                "evidence": f"{cp['ratio']}x overall ratio · {cp['exportedRatio']}x exported ratio",
            }

    # 4. Mixed exported & unexported scripts inside one package src/
    for pkg in packages:
        if pkg.get("exportedFiles") and len(pkg.get("unexportedFiles") or []) >= 2:
            pid = str(pkg["id"])
            aid = f"h-mixed-src-{pid}"
            unexp = list(pkg["unexportedFiles"])
            heuristics[aid] = {
                "id": aid,
                "scope": "cluster",
                "targets": unexp,
                "packages": [pid],
                "lineRange": None,
                "posture": "boundary-friction",
                "provenance": "measured",
                "title": f"Unexported scripts co-located in `{pkg['dir']}/src/`",
                "observation": f"{len(unexp)} unexported application script(s) sit beside {len(pkg['exportedFiles'])} exported package entries.",
                "whyItMatters": "Co-locating library exports and app globals under one source tree makes package boundaries harder to infer by inspection.",
                "evidence": f"{len(unexp)} unexported file(s) in {pkg['dir']}/src/",
            }

    # 5. High-tangle hubs (neutral observational note unless curated overrides)
    tangle_items = list(audit.get("tangleHotspots", []))[:4]
    tangle_base_counts = Counter(posixpath.basename(str(th["path"])) for th in tangle_items)
    for th in tangle_items:
        tp = str(th["path"])
        base = posixpath.basename(tp)
        aid = _disambig_id("h-tangle", tp, tangle_base_counts)
        heuristics[aid] = {
            "id": aid,
            "scope": "file",
            "targets": [tp],
            "packages": _pkgs_for([tp]),
            "lineRange": None,
            "posture": "structural-note",
            "provenance": "heuristic",
            "title": f"High-centrality hub: {base} (fi*fo = {th['tangleIndex']})",
            "observation": f"Bridges {th['inCode']} incoming callers and {th['outCode']} outgoing dependencies across {th['physicalLoc']:,} physical LOC.",
            "whyItMatters": "High tangle can indicate either an essential top-level orchestrator or mixed concerns worth splitting.",
            "evidence": f"in={th['inCode']} · out={th['outCode']} · fi*fo={th['tangleIndex']} · {th['loc']:,} LOC",
        }

    # 6. Stale docs drift
    stale_docs = [d for d in docs if d.get("staleFindings")]
    if stale_docs:
        aid = "h-doc-drift"
        heuristics[aid] = {
            "id": aid,
            "scope": "cluster",
            "targets": [str(d["path"]) for d in stale_docs],
            "packages": _pkgs_for([str(d["path"]) for d in stale_docs], ("docs",)),
            "lineRange": [
                int(stale_docs[0]["staleFindings"][0]["line"]),
                int(stale_docs[0]["staleFindings"][0]["line"]),
            ],
            "posture": "verification-gap",
            "provenance": "heuristic",
            "title": f"Documentation status drift across {len(stale_docs)} doc(s)",
            "observation": "Top-level docs contain 'planned/future' phrases referring to capabilities already present in the working tree.",
            "whyItMatters": "Stale architecture descriptions mislead new readers on first orientation.",
            "evidence": "; ".join(
                f"{d['path']}:{d['staleFindings'][0]['line']} ({d['staleFindings'][0]['phrase']})"
                for d in stale_docs[:4]
            ),
        }

    # 7. Circular code dependency SCCs vs pure code DAG with isolated doc-link loop
    code_cycle_count = int(kpis.get("codeCycles", 0))
    if code_cycle_count > 0:
        cyc_paths = [str(f["path"]) for f in files if int(f.get("cycCode", 0)) > 0]
        cyc_targets = cyc_paths[:15]
        heuristics["h-code-cycles"] = {
            "id": "h-code-cycles",
            "scope": "cluster",
            "targets": cyc_targets,
            "packages": _pkgs_for(cyc_targets),
            "lineRange": None,
            "posture": "boundary-friction",
            "provenance": "measured",
            "title": f"{code_cycle_count} circular code dependency SCC(s) across {len(cyc_paths)} file(s)",
            "observation": f"{len(cyc_paths)} source file(s) participate in {code_cycle_count} strongly connected cycle(s) in the code import graph.",
            "whyItMatters": "Circular code dependencies blur layering boundaries, complicate isolated testing, and increase change blast radius.",
            "evidence": f"{code_cycle_count} code SCC(s) · {len(cyc_paths)} cyclic file(s)",
        }
    elif int(kpis.get("docLinkCycles", 0)) > 0:
        loop_docs = [str(d["path"]) for d in docs if int(d.get("inLinks", 0)) > 0][:6]
        aid = "h-doc-loop"
        heuristics[aid] = {
            "id": aid,
            "scope": "cluster",
            "targets": loop_docs,
            "packages": _pkgs_for(loop_docs, ("docs",)),
            "lineRange": None,
            "posture": "structural-note",
            "provenance": "measured",
            "title": f"Pure code DAG (0 cycles); {kpis['docLinkCycles']} Markdown link loop(s) isolated",
            "observation": "Mutual navigation links between docs form a harmless prose ring that is separated from code-layer SCC analysis.",
            "whyItMatters": "Naive whole-repo link graphs falsely flag documentation cross-links as architectural dependency cycles.",
            "evidence": f"0 code cycles · {kpis['docLinkCycles']} doc-link SCC(s) across {len(loop_docs)} linked docs",
        }

    # Merge curated Tier 3 spatial annotations (if overlay provides them)
    curated_out: list[dict[str, Any]] = []
    replaced_ids: set[str] = set()
    raw_overlay_anns = _as_list(overlay.get("annotations")) if overlay is not None else None
    if raw_overlay_anns is not None:
        for raw_item in raw_overlay_anns:
            if (raw_ann := _as_dict(raw_item)) is None or not raw_ann.get("id"):
                continue
            for rep in _as_list(raw_ann.get("replaces")) or []:
                if isinstance(rep, str):
                    replaced_ids.add(rep)
            targets = []
            for tp in _as_list(raw_ann.get("targets")) or []:
                if isinstance(tp, str) and tp in file_by_path and tp not in targets:
                    targets.append(tp)
            for pat in _as_list(raw_ann.get("targetGlobs")) or []:
                if isinstance(pat, str):
                    for ap in all_paths:
                        if fnmatch.fnmatch(ap, pat) and ap not in targets:
                            targets.append(ap)
            lr = _as_list(raw_ann.get("lineRange"))
            line_range = (
                [int(lr[0]), int(lr[1])]
                if lr is not None and len(lr) == 2 and all(isinstance(x, int) for x in lr)
                else None
            )
            fallback_pkgs = [
                str(p) for p in (_as_list(raw_ann.get("packages")) or []) if isinstance(p, str)
            ]
            curated_out.append(
                {
                    "id": str(raw_ann["id"]),
                    "scope": str(
                        raw_ann.get("scope") or ("cluster" if len(targets) > 1 else "file")
                    ),
                    "targets": targets,
                    "packages": _pkgs_for(targets, fallback_pkgs),
                    "lineRange": line_range,
                    "posture": str(raw_ann.get("posture") or "structural-note"),
                    "provenance": str(raw_ann.get("provenance") or "curated"),
                    "title": str(raw_ann.get("title") or raw_ann["id"]),
                    "observation": str(raw_ann.get("observation") or ""),
                    "whyItMatters": str(raw_ann.get("whyItMatters") or ""),
                    "evidence": str(raw_ann.get("evidence") or ""),
                }
            )

    remaining_heuristics = [ann for aid, ann in heuristics.items() if aid not in replaced_ids]
    combined = [*curated_out, *remaining_heuristics]
    combined.sort(
        key=lambda a: (
            0 if a["provenance"] == "curated" else 1,
            _POSTURE_RANK.get(str(a["posture"]), 9),
            str(a["id"]),
        )
    )
    return combined


def _build_complexity_audit(
    packages: Sequence[Mapping[str, Any]],
    files: Sequence[Mapping[str, Any]],
    code_edges: Sequence[Mapping[str, Any]],
    private_piercings: Sequence[Mapping[str, Any]],
    texts: Mapping[str, str],
) -> dict[str, Any]:
    all_paths = {str(f["path"]) for f in files}
    is_wrap = {
        int(f["i"]): _is_wrapper_file(
            str(f["path"]), texts.get(str(f["path"]), ""), int(f["physicalLoc"]), all_paths
        )
        for f in files
    }
    ceremony: list[dict[str, Any]] = []
    for pkg in packages:
        if (wc := int(pkg["wrapperFiles"])) <= 0:
            continue
        pfiles = [
            f for f in files if f["packageId"] == pkg["id"] and f["role"] == "authored-source"
        ]
        code_pf = [
            f
            for f in pfiles
            if posixpath.splitext(str(f["path"]).lower())[1] not in {".css", ".scss", ".html"}
        ]
        exp_rt = sum(1 for f in code_pf if f["exported"] and not is_wrap[int(f["i"])])
        rc = int(pkg["runtimeFiles"])
        ceremony.append(
            {
                "packageId": pkg["id"],
                "name": pkg["name"],
                "dir": pkg["dir"],
                "runtimeFiles": rc,
                "wrapperFiles": wc,
                "wrapperLoc": sum(int(f["physicalLoc"]) for f in pfiles if is_wrap[int(f["i"])]),
                "runtimeLoc": sum(
                    int(f["physicalLoc"]) for f in code_pf if not is_wrap[int(f["i"])]
                ),
                "ratio": round(wc / max(1, rc), 2),
                "exportedRuntimeFiles": exp_rt,
                "exportedRatio": round(wc / max(1, exp_rt), 2) if exp_rt else 0.0,
            }
        )

    callers: dict[int, set[int]] = defaultdict(set)
    for e in code_edges:
        callers[int(e["t"])].add(int(e["f"]))
    unwired: list[dict[str, Any]] = []
    for f in files:
        fi, fp = int(f["i"]), str(f["path"])
        low = fp.lower()
        if (
            not f["exported"]
            or f["role"] != "authored-source"
            or is_wrap[fi]
            or posixpath.basename(low).startswith("index.")
            or low.endswith((".css", ".scss", ".html", ".json", "lib.rs", "main.rs", "__init__.py"))
        ):
            continue
        rt_c = tst_c = wrp_c = exp_c = 0
        for ci in callers.get(fi, ()):
            cf, cp = files[ci], str(files[ci]["path"]).lower()
            if cf["role"] == "test" or cf["packageId"] == "devtools":
                tst_c += 1
            elif cf["packageId"] in ("explorations", "demos") or cp.startswith(
                ("explorations/", "demos/", "examples/")
            ):
                exp_c += 1
            elif (
                is_wrap[ci]
                or cp.endswith((".d.ts", ".d.mts", ".d.cts"))
                or posixpath.basename(cp).startswith("index.")
            ):
                wrp_c += 1
            else:
                rt_c += 1
        if rt_c == 0:
            unwired.append(
                {
                    "path": fp,
                    "packageId": f["packageId"],
                    "loc": f["loc"],
                    "physicalLoc": f["physicalLoc"],
                    "symbolCount": f["symbolCount"],
                    "runtimeCallers": 0,
                    "explorationCallers": exp_c,
                    "testCallers": tst_c,
                    "wrapperCallers": wrp_c,
                }
            )

    tangles = sorted(
        (
            {
                "path": f["path"],
                "packageId": f["packageId"],
                "inCode": f["inCode"],
                "outCode": f["outCode"],
                "tangleIndex": f["tangleIndex"],
                "loc": f["loc"],
                "physicalLoc": f["physicalLoc"],
                "complexityBalance": f["complexityBalance"],
            }
            for f in files
            if f["role"] == "authored-source"
            and int(f["inCode"]) >= 3
            and int(f["outCode"]) >= 3
            and int(f["physicalLoc"]) >= 800
        ),
        key=lambda x: (-int(x["tangleIndex"]), -int(x["physicalLoc"]), str(x["path"])),
    )
    monoliths = sorted(
        (
            {
                "path": f["path"],
                "packageId": f["packageId"],
                "loc": f["loc"],
                "physicalLoc": f["physicalLoc"],
                "symbolCount": f["symbolCount"],
                "role": f["role"],
                "complexityBalance": f["complexityBalance"],
            }
            for f in files
            if f["isMonolith"]
        ),
        key=lambda x: (-int(x["physicalLoc"]), str(x["path"])),
    )
    counts = dict.fromkeys(
        ("essential", "clean-piercing", "mixed", "accidental", "transitional", "unclassified"), 0
    )
    for f in files:
        if f["role"] == "authored-source":
            v = str(f["complexityBalance"] or "unclassified")
            counts[v if v in counts else "unclassified"] += 1
    return {
        "ceremonyPackages": ceremony,
        "unwiredExports": unwired,
        "privatePiercings": list(private_piercings),
        "tangleHotspots": tangles,
        "monoliths": monoliths,
        "summaryCounts": counts,
    }


def _build_diagnostics(
    kpis: Mapping[str, Any],
    packages: Sequence[Mapping[str, Any]],
    files: Sequence[Mapping[str, Any]],
    docs: Sequence[Mapping[str, Any]],
    audit: Mapping[str, Any],
    overlay: Mapping[str, Any] | None,
    texts: Mapping[str, str],
) -> list[dict[str, Any]]:
    diags: list[dict[str, Any]] = []

    def _add(
        did: str, sev: str, cat: str, title: str, detail: str, dfiles: Sequence[str], prov: str
    ) -> None:
        diags.append(
            {
                "id": did,
                "severity": sev,
                "category": cat,
                "title": title,
                "detail": detail,
                "files": list(dfiles),
                "provenance": prov,
            }
        )

    for idx, pp in enumerate(audit["privatePiercings"], 1):
        syms = ", ".join(pp["symbols"]) if pp["symbols"] else pp["module"]
        _add(
            f"private-piercing-{idx}",
            "high",
            "boundary-integrity",
            f"Cross-package private access: {pp['fromPackage']} -> {pp['module']}",
            f"{pp['fromPath']}:{pp['line']} accesses {pp['kind']} ({syms}) in `{pp['toPackage']}`.",
            [p for p in (pp["fromPath"], pp.get("toPath")) if p],
            "measured",
        )
    if int(kpis["codeCycles"]) > 0:
        cfiles = [str(f["path"]) for f in files if int(f["cycCode"]) > 0]
        _add(
            "code-cycles",
            "high",
            "coupling",
            f"{kpis['codeCycles']} circular code dependency SCC(s) detected",
            f"{len(cfiles)} file(s) participate in code-layer dependency cycles.",
            cfiles[:15],
            "measured",
        )
    elif int(kpis["docLinkCycles"]) > 0:
        _add(
            "doc-link-cycles-isolated",
            "info",
            "coupling",
            f"Code graph is a pure DAG (0 cycles); {kpis['docLinkCycles']} doc-link loop(s) isolated",
            "Mutual Markdown navigation links are isolated from code SCC/bowtie topology.",
            [str(d["path"]) for d in docs if int(d["inLinks"]) > 0][:8],
            "measured",
        )
    for uw in audit["unwiredExports"]:
        exp_note = (
            f", {uw['explorationCallers']} exploration"
            if int(uw.get("explorationCallers", 0)) > 0
            else ""
        )
        _add(
            f"unwired-export-{posixpath.basename(str(uw['path']))}",
            "warn",
            "overengineering",
            f"Exported module has 0 shipping runtime callers: {uw['path']}",
            f"{uw['physicalLoc']:,} physical LOC ({uw['symbolCount']} symbols), {uw['testCallers']} test, {uw['wrapperCallers']} wrapper{exp_note} caller(s), 0 shipping runtime consumers.",
            [str(uw["path"])],
            "heuristic",
        )
    for cp in audit["ceremonyPackages"]:
        if int(cp["wrapperFiles"]) >= 4 and float(cp["ratio"]) >= 1.0:
            _add(
                f"ceremony-ratio-{cp['packageId']}",
                "warn",
                "ceremony",
                f"High wrapper/declaration ceremony in `{cp['name']}` ({cp['wrapperFiles']}:{cp['runtimeFiles']})",
                f"{cp['wrapperFiles']} facade/decl files ({cp['wrapperLoc']:,} LOC) around {cp['runtimeFiles']} runtime files ({cp['ratio']}x overall, {cp['exportedRatio']}x exported).",
                [f"{cp['dir']}/package.json" if cp["dir"] else "package.json"],
                "heuristic",
            )
    for pkg in packages:
        if pkg["exportedFiles"] and len(pkg["unexportedFiles"]) >= 2:
            _add(
                f"mixed-package-dir-{pkg['id']}",
                "warn",
                "boundary-integrity",
                f"Mixed exported & unexported files in `{pkg['dir']}/src/` ({len(pkg['unexportedFiles'])} unexported)",
                f"Package `{pkg['name']}` co-locates {len(pkg['exportedFiles'])} exported assets with {len(pkg['unexportedFiles'])} unexported scripts.",
                pkg["unexportedFiles"][:10],
                "measured",
            )
    if stale_docs := [d for d in docs if d["staleFindings"]]:
        cnt = sum(len(d["staleFindings"]) for d in stale_docs)
        _add(
            "stale-docs",
            "warn",
            "doc-drift",
            f"{cnt} potentially stale 'planned/future' claim(s) across {len(stale_docs)} doc(s)",
            "; ".join(
                f"{d['path']}:{d['staleFindings'][0]['line']} ({d['staleFindings'][0]['phrase']})"
                for d in stale_docs[:5]
            ),
            [str(d["path"]) for d in stale_docs],
            "heuristic",
        )
    if top_t := audit["tangleHotspots"][:5]:
        _add(
            "tangle-hotspots",
            "warn",
            "coupling",
            f"{len(audit['tangleHotspots'])} high-tangle authored file(s) (fi*fo, >=800 LOC)",
            "; ".join(
                f"{t['path']} (in={t['inCode']}, out={t['outCode']}, fi*fo={t['tangleIndex']})"
                for t in top_t
            ),
            [str(t["path"]) for t in top_t],
            "heuristic",
        )
    if top_m := audit["monoliths"][:6]:
        _add(
            "monolith-concentration",
            "warn" if len(audit["monoliths"]) >= 5 else "info",
            "size",
            f"{len(audit['monoliths'])} authored code monolith(s) >= 1,000 physical LOC",
            "Largest: " + ", ".join(f"{m['path']} ({m['physicalLoc']:,} LOC)" for m in top_m[:4]),
            [str(m["path"]) for m in top_m],
            "measured",
        )
    if hfiles := [f for f in files if f["role"] == "generated-harness"]:
        hashes: dict[str, list[str]] = defaultdict(list)
        for hf in hfiles:
            if t := texts.get(str(hf["path"]), ""):
                hashes[hashlib.sha256(t.encode("utf-8")).hexdigest()[:16]].append(str(hf["path"]))
        dups = sum(1 for ps in hashes.values() if len(ps) > 1)
        _add(
            "harness-footprint",
            "warn" if dups else "info",
            "hygiene",
            f"{len(hfiles)} generated harness file(s) ({kpis['harnessLoc']:,} LOC) isolated from source",
            "Dot-directory/generated agent files separated from authored metrics"
            + (f" ({dups} byte-identical duplicate group(s))." if dups else "."),
            [str(hf["path"]) for hf in hfiles[:8]],
            "measured",
        )
    if priv_pkgs := [
        p
        for p in packages
        if p["private"] and p["ecosystem"] in {"python", "typescript", "rust", "plugin"}
    ]:
        _add(
            "unpublished-packages",
            "info",
            "readiness",
            f"{len(priv_pkgs)} private/unpublished package(s) or plugin(s)",
            ", ".join(f"{p['name']} ({p['dir'] or '.'})" for p in priv_pkgs),
            [str(p["dir"]) for p in priv_pkgs if p["dir"]],
            "measured",
        )
    if overlay and isinstance(overlay.get("commitsBehind"), int) and overlay["commitsBehind"] > 0:
        _add(
            "overlay-commit-drift",
            "warn",
            "overlay",
            f"Curated overlay lags HEAD by {overlay['commitsBehind']} commit(s)",
            f"Overlay reviewed at `{overlay.get('commit')}`; re-verify curated claims.",
            [],
            "measured",
        )
    return sorted(
        diags,
        key=lambda d: ({"high": 0, "warn": 1, "info": 2}.get(str(d["severity"]), 9), str(d["id"])),
    )


def _read_text_prefix_safe(path: Path, max_bytes: int) -> str | None:
    try:
        with path.open("rb") as fh:
            raw = fh.read(max_bytes)
    except OSError:
        return None
    if b"\x00" in raw:
        return None
    prefix = raw.decode("utf-8", errors="ignore")
    if "\n" in prefix:
        prefix = prefix.rsplit("\n", 1)[0]
    return prefix + "\n\n<!-- Truncated for offline dossier archive -->\n"


def _truncate_text_at_newline(raw_txt: str, cap_bytes: int, rel_path: str) -> str:
    """Truncate text cleanly at a UTF-8 newline boundary with an honest archive notice."""
    enc = raw_txt.encode("utf-8")
    if len(enc) <= cap_bytes:
        return raw_txt
    prefix = enc[:cap_bytes].decode("utf-8", errors="ignore")
    if "\n" in prefix:
        prefix = prefix.rsplit("\n", 1)[0]
    ext = posixpath.splitext(rel_path.lower())[1]
    if ext in PROSE_DOC_EXTS or ext in {".html", ".xml", ".svg"}:
        notice = "\n\n<!-- Truncated for offline dossier archive -->\n"
    elif ext in {".py", ".pyi", ".sh", ".bash", ".zsh", ".rb", ".yaml", ".yml", ".toml", ".r"}:
        notice = "\n\n# ... truncated for offline dossier archive ...\n"
    else:
        notice = "\n\n// ... truncated for offline dossier archive ...\n"
    return prefix + notice


def _build_contents_gz_b64(
    records: Sequence[fdu_graph.NativeFileRecord],
    texts: Mapping[str, str],
    roles: Mapping[str, str] | None = None,
    docs_catalog: Sequence[Mapping[str, Any]] | None = None,
    readme_path: str | None = None,
    *,
    files: Sequence[Mapping[str, Any]] | None = None,
    packages: Sequence[Mapping[str, Any]] | None = None,
    annotations: Sequence[Mapping[str, Any]] | None = None,
    recent_commits: Sequence[Mapping[str, Any]] | None = None,
    recency: Mapping[str, Any] | None = None,
) -> str:
    role_map = roles or {}
    top_doc_rank: dict[str, int] = {}
    if docs_catalog:
        ranked_docs = sorted(
            docs_catalog,
            key=lambda d: (
                -(int(d.get("inLinks") or 0) * 40 + int(d.get("loc") or 0)),
                str(d.get("path") or ""),
            ),
        )
        for rank, doc in enumerate(ranked_docs[:MAX_PRIORITY_DOCS]):
            if isinstance(doc_path := doc.get("path"), str) and doc_path:
                top_doc_rank[doc_path] = rank

    # Identify visually prominent "chart hero" files so large repos NEVER starve
    # hubs, complexity outliers, Contact Sheet specimens, or Review Lens targets.
    hero_rank: dict[str, int] = {}
    next_hero = 0

    def _mark_hero(path: str) -> None:
        nonlocal next_hero
        if path and path not in hero_rank:
            hero_rank[path] = next_hero
            next_hero += 1

    # Primary Review Lens targets (first 6 visible chips per note) + package entrypoints first
    tail_ann_targets: list[str] = []
    for ann in annotations or ():
        tgts = [t for t in (ann.get("targets") or ()) if isinstance(t, str)]
        for tgt in tgts[:6]:
            _mark_hero(tgt)
        tail_ann_targets.extend(tgts[6:])
    for pkg in packages or ():
        for ep in pkg.get("entrypoints") or ():
            if isinstance(ep, str):
                ep_path = ep.split("->", 1)[0].strip()
                _mark_hero(ep_path)

    file_prominence: dict[str, tuple[int, int, int]] = {}
    if files:
        by_group: dict[str, list[Mapping[str, Any]]] = defaultdict(list)
        for f in files:
            p = str(f.get("path") or "")
            coup = int(f.get("inCode") or 0) + int(f.get("outCode") or 0)
            syms = int(f.get("symbolCount") or 0)
            loc = int(f.get("loc") or 0)
            file_prominence[p] = (coup, syms, loc)
            if str(f.get("role") or "") == "authored-source":
                by_group[str(f.get("group") or "root")].append(f)

        # Interleave top hubs, tangles, LOC, symbols, commits, and bay specimens round-robin
        hero_candidates = [
            f for f in files if str(f.get("role") or "") in {"authored-source", "test"}
        ]
        ranked_queues: list[list[str]] = []
        for rank_mode, cap in (
            ("coupling", 220),
            ("loc", 220),
            ("tangle", 180),
            ("symbols", 180),
            ("commits", 140),
        ):
            ranked = sorted(
                hero_candidates,
                key=lambda x, rm=rank_mode: (
                    -(int(x.get("inCode") or 0) + int(x.get("outCode") or 0))
                    if rm == "coupling"
                    else -int(x.get("tangleIndex") or 0)
                    if rm == "tangle"
                    else -int(x.get("loc") or 0)
                    if rm == "loc"
                    else -int(x.get("symbolCount") or 0)
                    if rm == "symbols"
                    else -int(x.get("commits") or 0),
                    str(x.get("path") or ""),
                ),
            )
            ranked_queues.append([str(f.get("path") or "") for f in ranked[:cap]])

        group_queues = [
            sorted(
                gfiles,
                key=lambda x: (
                    -(int(x.get("inCode") or 0) + int(x.get("outCode") or 0)),
                    -int(x.get("symbolCount") or 0),
                    -int(x.get("loc") or 0),
                    str(x.get("path") or ""),
                ),
            )[:12]
            for _, gfiles in sorted(by_group.items())
        ]
        bay_interleaved: list[str] = []
        for slot in range(12):
            for q in group_queues:
                if slot < len(q):
                    bay_interleaved.append(str(q[slot].get("path") or ""))
        ranked_queues.append(bay_interleaved)

        max_q = max((len(q) for q in ranked_queues), default=0)
        for idx in range(max_q):
            for q in ranked_queues:
                if idx < len(q):
                    _mark_hero(q[idx])

    for tgt in tail_ann_targets:
        _mark_hero(tgt)

    for commit in recent_commits or ():
        top_commit_files = _as_list(commit.get("topFiles")) or []
        for tf_raw in top_commit_files[:6]:
            if (tf := _as_dict(tf_raw)) is not None and isinstance(tf.get("path"), str):
                _mark_hero(str(tf["path"]))
    if isinstance(recency, Mapping):
        recent_items = _as_list(recency.get("recentFiles")) or []
        for rf_raw in recent_items[:30]:
            if (rf := _as_dict(rf_raw)) is not None and isinstance(rf.get("path"), str):
                _mark_hero(str(rf["path"]))

    eligible_total_bytes = sum(
        rec.bytes
        for rec in records
        if posixpath.splitext(rec.rel_path.lower())[1] not in BINARY_EXTS
        and not _is_secret_path(rec.rel_path)
    )
    large_repo = eligible_total_bytes > MAX_EMBED_TOTAL_BYTES

    def _embed_sort_key(rec: fdu_graph.NativeFileRecord) -> tuple[int, int, int, int, str]:
        rel = rec.rel_path
        base = posixpath.basename(rel)
        role = role_map.get(rel, "authored-source")
        if readme_path is not None and rel == readme_path:
            return (-2, 0, 0, 0, rel)
        if ("/" not in rel and base not in LOCKFILE_NAMES) or (
            base in _MANIFEST_NAMES and role not in {"fixture", "generated-harness", "test"}
        ):
            return (-1, 0, rel.count("/"), rec.bytes, rel)
        # Priority docs run in tier 0 with a strict 25% doc-budget cap so top docs
        # (e.g. docs/architecture.md) always render AND giant doc dumps never starve code.
        if rel in top_doc_rank:
            return (0, top_doc_rank[rel], rel.count("/"), rec.bytes, rel)
        if rel in hero_rank:
            return (1, hero_rank[rel], rel.count("/"), rec.bytes, rel)
        prio = 1 + _EMBED_ROLE_PRIORITY.get(role, 4)
        coup, syms, loc = file_prominence.get(rel, (0, 0, 0))
        return (prio, -(coup * 100 + syms * 10 + min(loc, 5000)), rel.count("/"), rec.bytes, rel)

    ordered = sorted(records, key=_embed_sort_key)
    payload: dict[str, str] = {}
    used_bytes = 2  # JSON object braces "{}"
    priority_docs_bytes = 0
    priority_docs_budget = max(MAX_EMBED_BYTES, int(MAX_EMBED_TOTAL_BYTES * 0.40))
    for rec in ordered:
        rel, base = rec.rel_path, posixpath.basename(rec.rel_path)
        is_readme = readme_path is not None and rel == readme_path
        if posixpath.splitext(base.lower())[1] in BINARY_EXTS or _is_secret_path(rel):
            continue
        is_priority_doc = rel in top_doc_rank and not is_readme
        if is_priority_doc and large_repo and priority_docs_bytes >= priority_docs_budget:
            continue
        if is_readme:
            limit = max(MAX_EMBED_BYTES, min(2_000_000, MAX_EMBED_TOTAL_BYTES))
        elif base in LOCKFILE_NAMES:
            limit = min(MAX_LOCKFILE_EMBED_BYTES, MAX_EMBED_BYTES)
        elif large_repo and is_priority_doc:
            limit = min(MAX_LARGE_REPO_DOC_BYTES, MAX_EMBED_BYTES)
        elif large_repo:
            limit = min(MAX_LARGE_REPO_FILE_BYTES, MAX_EMBED_BYTES)
        else:
            limit = MAX_EMBED_BYTES

        raw_txt = texts.get(rel) if rel in texts else _read_text_safe(rec.path, max_bytes=limit)
        if raw_txt is None and (is_priority_doc or rel in hero_rank or is_readme):
            raw_txt = _read_text_prefix_safe(rec.path, max_bytes=max(1024, limit - 96))
        if raw_txt is None:
            continue
        if len(raw_txt.encode("utf-8")) > limit:
            if not (is_priority_doc or rel in hero_rank or is_readme or large_repo):
                continue
            txt = _truncate_text_at_newline(raw_txt, max(1024, limit - 96), rel)
        else:
            txt = raw_txt

        entry_bytes = (
            len(json.dumps(rel, ensure_ascii=False).encode("utf-8"))
            + 1
            + len(json.dumps(txt, ensure_ascii=False).encode("utf-8"))
            + (1 if payload else 0)
        )
        if (
            is_priority_doc
            and large_repo
            and priority_docs_bytes > 0
            and priority_docs_bytes + entry_bytes > priority_docs_budget
        ):
            continue
        if used_bytes + entry_bytes > MAX_EMBED_TOTAL_BYTES:
            continue
        payload[rel] = txt
        used_bytes += entry_bytes
        if is_priority_doc:
            priority_docs_bytes += entry_bytes
    raw = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return base64.b64encode(gzip.compress(raw, compresslevel=6, mtime=0)).decode("ascii")


_BAR_TYPE_KINDS = frozenset(
    {
        "struct",
        "enum",
        "union",
        "trait",
        "class",
        "interface",
        "type_alias",
        "type",
        "impl",
        "inductive",
        "structure",
    }
)
_BAR_FN_KINDS = frozenset({"function", "fn", "method", "constructor", "def", "macro", "opaque"})
_BAR_CONST_KINDS = frozenset({"constant", "const", "field", "variable", "var", "static", "axiom"})
_BAR_MOD_KINDS = frozenset({"namespace", "module", "mod", "import", "use"})
_BAR_TEST_DOC_KINDS = frozenset({"theorem", "lemma"})


def _symbol_bar_code(entity: fdu_graph.NativeEntity, role: str) -> int:
    """Map one parsed symbol to its 1..5 barcode class (`0` is reserved for empty bins)."""
    kind = entity.entity_kind.lower()
    if role == "doc" or kind in _BAR_TEST_DOC_KINDS:
        return 5
    if role == "test" and entity.name.lower().startswith("test"):
        return 5
    if kind in _BAR_TYPE_KINDS:
        return 1
    if kind in _BAR_FN_KINDS:
        return 2
    if kind in _BAR_CONST_KINDS:
        return 3
    if kind in _BAR_MOD_KINDS:
        return 4
    return 2


def _compute_symbol_barcode(
    entities: Sequence[fdu_graph.NativeEntity], physical_loc: int, role: str
) -> list[int]:
    """Compute a 20-bin dominant symbol-DNA barcode across equal line slices `0..19`."""
    if not entities or physical_loc <= 0:
        return [0] * 20
    votes: list[Counter[int]] = [Counter() for _ in range(20)]
    ordered = sorted(entities, key=lambda e: (e.line_start, e.line_end, e.name))[
        :MAX_BARCODE_SYMBOLS
    ]
    for ent in ordered:
        line = max(1, min(physical_loc, int(ent.line_start)))
        b_idx = min(19, ((line - 1) * 20) // physical_loc)
        votes[b_idx][_symbol_bar_code(ent, role)] += 1
    return [max(v.items(), key=lambda kv: (kv[1], -kv[0]))[0] if v else 0 for v in votes]


def _scan_ignored_files(
    repo_root: Path,
    tracked_paths: frozenset[str],
    *,
    max_entries: int = MAX_IGNORED_SCAN_ENTRIES,
    budget_sec: float = IGNORED_SCAN_BUDGET_SEC,
) -> tuple[list[tuple[str, int, int | None]], bool, int]:
    """Bounded, symlink-safe BFS walk capturing ignored/excluded files without reading content."""
    t0 = time.monotonic()
    queue: deque[tuple[str, str]] = deque([(os.fspath(repo_root), "")])
    ignored: list[tuple[str, int, int | None]] = []
    scanned = 0
    truncated = False

    while queue:
        if scanned >= max_entries or (time.monotonic() - t0) >= budget_sec:
            truncated = True
            break
        abs_dir, rel_dir = queue.popleft()
        remaining = max_entries - scanned
        entries: list[os.DirEntry[str]] = []
        try:
            with os.scandir(abs_dir) as it:
                for entry in it:
                    if len(entries) >= remaining or (time.monotonic() - t0) >= budget_sec:
                        truncated = True
                        break
                    entries.append(entry)
        except OSError:
            continue
        entries.sort(key=lambda e: e.name)
        for entry in entries:
            if scanned >= max_entries or (time.monotonic() - t0) >= budget_sec:
                truncated = True
                break
            scanned += 1
            raw_name = fdu_graph.decode_fs_text(entry.name)
            if raw_name == ".git":
                continue
            try:
                if entry.is_symlink():
                    continue
                is_dir = entry.is_dir(follow_symlinks=False)
            except OSError:
                continue
            rel = f"{rel_dir}/{raw_name}" if rel_dir else raw_name
            if is_dir:
                queue.append((entry.path, rel))
            elif rel not in tracked_paths:
                try:
                    if not entry.is_file(follow_symlinks=False):
                        continue
                    st = entry.stat(follow_symlinks=False)
                except OSError:
                    continue
                mtime = int(st.st_mtime) if st.st_mtime > 0 else None
                ignored.append((rel, int(st.st_size), mtime))
        if truncated:
            break

    return (ignored, truncated, scanned)


def _split_population_ext(basename: str) -> str:
    """Return lowercase leading-dot extension (or empty string when file has no extension)."""
    if "." not in basename or basename.endswith("."):
        return ""
    if basename.startswith(".") and "." not in basename[1:]:
        return ""
    stem = basename[1:] if basename.startswith(".") else basename
    parts = stem.lower().split(".")
    if len(parts) >= 3:
        pair = f"{parts[-2]}.{parts[-1]}"
        if pair in _POPULATION_EXT_TO_FAM:
            return f".{pair}"
    return f".{parts[-1]}"


def _classify_population_file(rel_path: str) -> tuple[str | None, str | None, str, str]:
    """Partition a file into `(group_id, family_id, ext_with_dot, basename)`."""
    basename = posixpath.basename(rel_path)
    ext = _split_population_ext(basename)
    if not ext:
        return (None, None, "", basename)
    fam = _POPULATION_EXT_TO_FAM.get(ext[1:])
    if fam and fam != "other" and fam in metabrowser_palette.MB_FAMILIES:
        return (metabrowser_palette.MB_FAMILIES[fam]["grp"], fam, ext, basename)
    return (None, None, ext, basename)


def _classify_file_family(rel_path: str, ft_hint: str = "") -> str:
    """Resolve MetaBrowser family ID consistently across population, files, and dirTree."""
    _, fam, _, _ = _classify_population_file(rel_path)
    if fam is not None:
        return fam
    return metabrowser_palette.classify_mb_family(rel_path, ft_hint)


_classify_tree_family = _classify_file_family


_POP_ACC_LEN = 11


def _pop_acc_zero() -> list[int]:
    return [0] * _POP_ACC_LEN


def _pop_acc_add(
    acc: list[int],
    is_tracked: bool,
    size: int,
    loc: int,
    *,
    analyzed: int = 0,
    code_lines: int = 0,
    comment_lines: int = 0,
    blank_lines: int = 0,
    physical_lines: int = 0,
) -> None:
    if is_tracked:
        acc[0] += 1
        acc[1] += size
        acc[2] += loc
        acc[6] += analyzed
        acc[7] += code_lines
        acc[8] += comment_lines
        acc[9] += blank_lines
        acc[10] += physical_lines
    else:
        acc[3] += 1
        acc[4] += size
        acc[5] += loc


def _pop_acc_merge(dst: list[int], src: Sequence[int]) -> None:
    for idx in range(_POP_ACC_LEN):
        dst[idx] += src[idx]


def _pop_metric_dict(acc: Sequence[int]) -> dict[str, dict[str, int]]:
    tf, tb, tl, igf, igb, igl, af, cl, cm, bl, pl = acc
    return {
        "tracked": {
            "files": tf,
            "bytes": tb,
            "loc": tl,
            "analyzedFiles": af,
            "codeLines": cl,
            "commentLines": cm,
            "blankLines": bl,
            "physicalLines": pl,
        },
        "ignored": {"files": igf, "bytes": igb, "loc": igl},
        "total": {
            "files": tf + igf,
            "bytes": tb + igb,
            "loc": tl + igl,
            "analyzedFiles": af,
            "codeLines": cl,
            "commentLines": cm,
            "blankLines": bl,
            "physicalLines": pl,
        },
    }


def _file_semantic_line_tuple(
    met: fdu_graph.NativeFileMetrics | None,
) -> tuple[int, int, int, int, int, int]:
    """Return `(analyzed, code_lines, comment_lines, blank_lines, nonblank_lines, physical_lines)`.

    Uses `fdu`'s Rust `code-sloc-v1` counters verbatim: when `met.code_lines` is not None,
    `code + comment + code_blank == physical`; otherwise `code = comment = 0` and
    `nonblank + blank == physical`.
    """
    if met is None:
        return (0, 0, 0, 0, 0, 0)
    if met.code_lines is not None:
        cblk = met.code_blank_lines if met.code_blank_lines is not None else met.blank_lines
        return (
            1,
            int(met.code_lines),
            int(met.comment_lines or 0),
            int(cblk),
            int(met.nonblank_lines),
            int(met.physical_lines),
        )
    return (
        0,
        0,
        0,
        int(met.blank_lines),
        int(met.nonblank_lines),
        int(met.physical_lines),
    )


def _build_population(
    files: Sequence[Mapping[str, Any]],
    ignored_files: Sequence[tuple[str, int, int | None]],
    *,
    truncated: bool,
    scanned_entries: int,
    metrics_by_path: Mapping[str, fdu_graph.NativeFileMetrics] | None = None,
) -> dict[str, Any]:
    """Build MetaBrowser-parity conserved File Overview population, breakdown, and legend."""
    root_acc = _pop_acc_zero()
    fam_acc: dict[str, list[int]] = {}
    fam_ext_acc: dict[str, dict[str, list[int]]] = defaultdict(dict)
    no_ext_acc = _pop_acc_zero()
    no_ext_names: dict[str, list[int]] = {}
    rem_acc = _pop_acc_zero()
    rem_exts: dict[str, list[int]] = {}

    def _record(
        rel: str,
        size: int,
        loc: int,
        is_tracked: bool,
        sem: tuple[int, int, int, int, int, int] = (0, 0, 0, 0, 0, 0),
    ) -> None:
        af, cl, cm, bl, _nb, pl = sem
        kw = {
            "analyzed": af,
            "code_lines": cl,
            "comment_lines": cm,
            "blank_lines": bl,
            "physical_lines": pl,
        }
        _pop_acc_add(root_acc, is_tracked, size, loc, **kw)
        grp, fam, ext, base = _classify_population_file(rel)
        if not ext:
            _pop_acc_add(no_ext_acc, is_tracked, size, loc, **kw)
            slot = no_ext_names.setdefault(base, _pop_acc_zero())
            _pop_acc_add(slot, is_tracked, size, loc, **kw)
        elif fam is not None and grp is not None:
            fslot = fam_acc.setdefault(fam, _pop_acc_zero())
            _pop_acc_add(fslot, is_tracked, size, loc, **kw)
            eslot = fam_ext_acc[fam].setdefault(ext, _pop_acc_zero())
            _pop_acc_add(eslot, is_tracked, size, loc, **kw)
        else:
            _pop_acc_add(rem_acc, is_tracked, size, loc, **kw)
            rslot = rem_exts.setdefault(ext, _pop_acc_zero())
            _pop_acc_add(rslot, is_tracked, size, loc, **kw)

    for f in files:
        rel = str(f["path"])
        met = metrics_by_path.get(rel) if metrics_by_path is not None else None
        sem = _file_semantic_line_tuple(met)
        _record(rel, int(f["bytes"]), int(f["loc"]), True, sem)
    for rel, size, _mtime in ignored_files:
        _record(rel, size, 0, False)

    def _sort_acc_key(item: tuple[str, list[int]]) -> tuple[int, int, str]:
        k, a = item
        return (-(a[1] + a[4]), -(a[0] + a[3]), k)

    groups_out: list[dict[str, Any]] = []
    all_family_entries: list[dict[str, Any]] = []
    for gid, glabel in POPULATION_GROUP_SPECS:
        grp_fams = [
            (fid, acc)
            for fid, acc in fam_acc.items()
            if metabrowser_palette.MB_FAMILIES[fid]["grp"] == gid
        ]
        if not grp_fams:
            continue
        grp_fams.sort(key=_sort_acc_key)
        grp_acc = _pop_acc_zero()
        fam_list: list[dict[str, Any]] = []
        for fid, facc in grp_fams:
            _pop_acc_merge(grp_acc, facc)
            fi = metabrowser_palette.MB_FAMILIES[fid]
            exts_sorted = sorted(fam_ext_acc[fid].items(), key=_sort_acc_key)
            f_entry = {
                "id": fid,
                "label": fi["label"],
                "colorLight": fi["light"],
                "colorDark": fi["dark"],
                "metrics": _pop_metric_dict(facc),
                "extensions": [
                    {"ext": ext, "metrics": _pop_metric_dict(ea)} for ext, ea in exts_sorted
                ],
            }
            fam_list.append(f_entry)
            all_family_entries.append(f_entry)
        groups_out.append(
            {
                "id": gid,
                "label": glabel,
                "metrics": _pop_metric_dict(grp_acc),
                "families": fam_list,
            }
        )

    no_ext_sorted = sorted(no_ext_names.items(), key=_sort_acc_key)
    no_ext_head = no_ext_sorted[:MAX_BREAKDOWN_TAIL_ITEMS]
    no_ext_tail = no_ext_sorted[MAX_BREAKDOWN_TAIL_ITEMS:]
    no_ext_others: dict[str, Any] | None = None
    if no_ext_tail:
        tail_acc = _pop_acc_zero()
        for _, a in no_ext_tail:
            _pop_acc_merge(tail_acc, a)
        no_ext_others = {"metrics": _pop_metric_dict(tail_acc), "omittedCount": len(no_ext_tail)}

    rem_sorted = sorted(rem_exts.items(), key=_sort_acc_key)
    rem_head = rem_sorted[:MAX_BREAKDOWN_TAIL_ITEMS]
    rem_tail = rem_sorted[MAX_BREAKDOWN_TAIL_ITEMS:]
    rem_others: dict[str, Any] | None = None
    if rem_tail:
        tail_acc = _pop_acc_zero()
        for _, a in rem_tail:
            _pop_acc_merge(tail_acc, a)
        rem_others = {"metrics": _pop_metric_dict(tail_acc), "omittedCount": len(rem_tail)}

    root_metrics = _pop_metric_dict(root_acc)

    def _legend_view(measure: str, pop: str) -> dict[str, Any]:
        total_val = int(root_metrics[pop][measure])
        sec_measure = "bytes" if measure == "files" else "files"
        ranked = sorted(
            all_family_entries,
            key=lambda fe: (
                -int(fe["metrics"][pop][measure]),
                -int(fe["metrics"][pop][sec_measure]),
                str(fe["id"]),
            ),
        )
        named: list[dict[str, Any]] = []
        for fe in ranked:
            val = int(fe["metrics"][pop][measure])
            if val <= 0 or total_val <= 0:
                continue
            if val * 100 < int(LEGEND_MIN_SHARE_PCT) * total_val:
                continue
            named.append(
                {
                    "id": fe["id"],
                    "label": fe["label"],
                    "colorLight": fe["colorLight"],
                    "colorDark": fe["colorDark"],
                    "value": val,
                    "pct": round(100.0 * val / total_val, 1),
                }
            )
            if len(named) >= LEGEND_LIMIT:
                break
        other_val = total_val - sum(int(item["value"]) for item in named)
        other_pct = round(100.0 * other_val / total_val, 1) if total_val > 0 else 0.0
        return {
            "total": total_val,
            "named": named,
            "other": {"value": other_val, "pct": other_pct},
        }

    legend = {
        "limit": LEGEND_LIMIT,
        "minSharePct": LEGEND_MIN_SHARE_PCT,
        "files": {
            "total": _legend_view("files", "total"),
            "tracked": _legend_view("files", "tracked"),
        },
        "bytes": {
            "total": _legend_view("bytes", "total"),
            "tracked": _legend_view("bytes", "tracked"),
        },
        "loc": {"total": _legend_view("loc", "total"), "tracked": _legend_view("loc", "tracked")},
    }

    return {
        "metrics": {
            "tracked": root_metrics["tracked"],
            "ignored": root_metrics["ignored"],
            "total": root_metrics["total"],
            "truncated": truncated,
            "scannedEntries": scanned_entries,
        },
        "breakdown": {
            "groups": groups_out,
            "noExtension": {
                "metrics": _pop_metric_dict(no_ext_acc),
                "filenames": [
                    {"name": nm, "metrics": _pop_metric_dict(a)} for nm, a in no_ext_head
                ],
                "others": no_ext_others,
            },
            "remainingTypes": {
                "metrics": _pop_metric_dict(rem_acc),
                "extensions": [{"ext": ext, "metrics": _pop_metric_dict(a)} for ext, a in rem_head],
                "others": rem_others,
            },
        },
        "legend": legend,
    }


_FDU_LANG_LABELS: dict[str, str] = {
    "asciidoc": "AsciiDoc",
    "c": "C",
    "clojure": "Clojure",
    "cpp": "C++",
    "csharp": "C#",
    "css": "CSS",
    "csv": "CSV",
    "dart": "Dart",
    "dockerfile": "Dockerfile",
    "elixir": "Elixir",
    "erlang": "Erlang",
    "go": "Go",
    "graphql": "GraphQL",
    "haskell": "Haskell",
    "html": "HTML",
    "ini": "INI",
    "java": "Java",
    "javascript": "JavaScript",
    "json": "JSON",
    "jsonl": "JSONL",
    "julia": "Julia",
    "kotlin": "Kotlin",
    "lean": "Lean 4",
    "lua": "Lua",
    "make": "Make",
    "markdown": "Markdown",
    "org": "Org",
    "perl": "Perl",
    "php": "PHP",
    "powershell": "PowerShell",
    "proto": "Protocol Buffers",
    "python": "Python",
    "rst": "reStructuredText",
    "ruby": "Ruby",
    "rust": "Rust",
    "scala": "Scala",
    "shell": "Shell",
    "sql": "SQL",
    "svelte": "Svelte",
    "swift": "Swift",
    "text": "Plain text",
    "toml": "TOML",
    "tsv": "TSV",
    "typescript": "TypeScript",
    "vue": "Vue",
    "xml": "XML",
    "yaml": "YAML",
}

_FDU_LANG_TO_MB_FAM: dict[str, str] = {
    "c": "c-cpp",
    "cpp": "c-cpp",
    "csv": "delimited-text",
    "dockerfile": "shell",
    "jsonl": "log-files",
    "make": "shell",
    "perl": "ruby",
    "proto": "protocol-buffers",
    "rst": "restructured-text",
    "text": "plain-text",
    "tsv": "delimited-text",
}

_LOC_GROUP_SPECS: tuple[tuple[str, str], ...] = (
    ("code", "Code"),
    ("docs", "Documentation"),
    ("data", "Data"),
    ("other", "Other"),
)

_ROLE_LABELS: dict[str, str] = {rid: lbl for rid, lbl, *_ in ROLE_SPECS}
_ROLE_ORDER: dict[str, int] = {rid: idx for idx, (rid, *_) in enumerate(ROLE_SPECS)}

# Accumulator slots:
# [0:files, 1:analyzedFiles, 2:bytes, 3:codeLines, 4:commentLines,
#  5:codeBlankLines, 6:blankLines, 7:nonblankLines, 8:physicalLines]
_LOC_ACC_LEN = 9


def _loc_acc_zero() -> list[int]:
    return [0] * _LOC_ACC_LEN


def _loc_acc_add(
    acc: list[int],
    *,
    size: int,
    analyzed: int,
    code: int,
    comments: int,
    blank: int,
    nonblank: int,
    physical: int,
) -> None:
    acc[0] += 1
    acc[1] += analyzed
    acc[2] += size
    acc[3] += code
    acc[4] += comments
    acc[5] += blank if analyzed else 0
    acc[6] += blank
    acc[7] += nonblank
    acc[8] += physical


def _loc_acc_merge(dst: list[int], src: Sequence[int]) -> None:
    for idx in range(_LOC_ACC_LEN):
        dst[idx] += src[idx]


def _loc_acc_to_dict(acc: Sequence[int]) -> dict[str, Any]:
    files, analyzed, size, code, comments, code_blank, blank, nonblank, physical = acc
    denom = code + comments
    return {
        "files": files,
        "analyzedFiles": analyzed,
        "bytes": size,
        "codeLines": code,
        "commentLines": comments,
        "codeBlankLines": code_blank,
        "blankLines": blank,
        "nonblankLines": nonblank,
        "physicalLines": physical,
        "commentRatioPct": round(100.0 * comments / denom, 1) if denom > 0 else 0.0,
    }


def _resolve_loc_language(
    rec: fdu_graph.NativeFileRecord,
    mb_family: str,
    analyzed: int,
) -> tuple[str, str, str, str]:
    """Return `(lang_id, label, loc_group, color_family)` from `fdu` + MetaBrowser palette."""
    raw_ft = (rec.file_type or "").strip().lower()
    if raw_ft and raw_ft != "unknown" and not raw_ft.startswith("unknown:"):
        lang_id = raw_ft
    elif mb_family and mb_family != "other":
        lang_id = mb_family
    else:
        lang_id = "other"

    color_fam = _FDU_LANG_TO_MB_FAM.get(lang_id)
    if color_fam not in metabrowser_palette.MB_FAMILIES:
        color_fam = (
            lang_id
            if lang_id in metabrowser_palette.MB_FAMILIES
            else (mb_family if mb_family in metabrowser_palette.MB_FAMILIES else "other")
        )
    mb_info = metabrowser_palette.MB_FAMILIES[color_fam]
    label = _FDU_LANG_LABELS.get(lang_id) or (
        mb_info["label"]
        if lang_id == color_fam
        else lang_id.replace("-", " ").replace("_", " ").title()
    )

    fdu_fam = (rec.family or "").strip().lower()
    mb_grp = str(mb_info["grp"])
    if analyzed or fdu_fam == "code" or mb_grp == "code":
        loc_grp = "code"
    elif fdu_fam == "prose" or mb_grp == "docs":
        loc_grp = "docs"
    elif fdu_fam == "data" or mb_grp == "data":
        loc_grp = "data"
    else:
        loc_grp = "other"

    return (lang_id, label, loc_grp, color_fam)


def _build_loc_summary(
    records: Sequence[fdu_graph.NativeFileRecord],
    files: Sequence[Mapping[str, Any]],
    metrics_by_path: Mapping[str, fdu_graph.NativeFileMetrics],
) -> dict[str, Any]:
    """Build semantic `fdu/code-sloc-v1` + MetaBrowser-grouped Lines of Code rollup."""
    root_acc = _loc_acc_zero()
    source_files = 0
    text_files = 0
    code_physical_lines = 0
    role_totals: dict[str, list[int]] = {rid: _loc_acc_zero() for rid, *_ in ROLE_SPECS}

    # Keyed by `(loc_grp, lang_id)` so a language never splits or collides across groups
    lang_meta: dict[tuple[str, str], tuple[str, str]] = {}
    lang_acc: dict[tuple[str, str], list[int]] = {}
    lang_roles: dict[tuple[str, str], dict[str, list[int]]] = defaultdict(dict)
    lang_exts: dict[tuple[str, str], dict[str, list[int]]] = defaultdict(dict)

    for rec, f in zip(records, files, strict=True):
        rel = rec.rel_path
        met = metrics_by_path.get(rel)
        analyzed, code, comments, blank, nonblank, physical = _file_semantic_line_tuple(met)
        size = int(rec.bytes)
        role = str(f["role"])
        mb_fam = str(f["family"])
        lang_id, label, loc_grp, color_fam = _resolve_loc_language(rec, mb_fam, analyzed)

        if loc_grp == "code":
            source_files += 1
            code_physical_lines += physical
        if physical > 0:
            text_files += 1

        add_kw = {
            "size": size,
            "analyzed": analyzed,
            "code": code,
            "comments": comments,
            "blank": blank,
            "nonblank": nonblank,
            "physical": physical,
        }
        _loc_acc_add(root_acc, **add_kw)
        rslot = role_totals.setdefault(role, _loc_acc_zero())
        _loc_acc_add(rslot, **add_kw)

        lkey = (loc_grp, lang_id)
        lang_meta.setdefault(lkey, (label, color_fam))
        lslot = lang_acc.setdefault(lkey, _loc_acc_zero())
        _loc_acc_add(lslot, **add_kw)

        lrslot = lang_roles[lkey].setdefault(role, _loc_acc_zero())
        _loc_acc_add(lrslot, **add_kw)

        ext = _split_population_ext(posixpath.basename(rel)) or "(no ext)"
        leslot = lang_exts[lkey].setdefault(ext, _loc_acc_zero())
        _loc_acc_add(leslot, **add_kw)

    total_code = root_acc[3]
    total_physical = root_acc[8]

    def _row_sort_key(item: tuple[tuple[str, str], list[int]]) -> tuple[int, int, int, str]:
        lkey, acc = item
        return (-acc[3], -acc[8], -acc[0], lang_meta[lkey][0].lower())

    groups_out: list[dict[str, Any]] = []
    code_rows_out: list[dict[str, Any]] = []

    for gid, glabel in _LOC_GROUP_SPECS:
        grp_items = [(lk, acc) for lk, acc in lang_acc.items() if lk[0] == gid]
        if not grp_items:
            continue
        grp_items.sort(key=_row_sort_key)
        grp_acc = _loc_acc_zero()
        rows_out: list[dict[str, Any]] = []
        for lkey, acc in grp_items:
            _loc_acc_merge(grp_acc, acc)
            label, color_fam = lang_meta[lkey]
            fi = metabrowser_palette.MB_FAMILIES.get(
                color_fam, metabrowser_palette.MB_FAMILIES["other"]
            )
            d = _loc_acc_to_dict(acc)
            roles_list = [
                {"id": rid, "label": _ROLE_LABELS.get(rid, rid), **_loc_acc_to_dict(racc)}
                for rid, racc in sorted(
                    lang_roles[lkey].items(),
                    key=lambda kv: (-kv[1][3], -kv[1][8], _ROLE_ORDER.get(kv[0], 99)),
                )
            ]
            exts_list = [
                {"ext": ext, **_loc_acc_to_dict(eacc)}
                for ext, eacc in sorted(
                    lang_exts[lkey].items(),
                    key=lambda kv: (-kv[1][3], -kv[1][8], -kv[1][0], kv[0]),
                )
            ]
            row_obj = {
                "id": lkey[1],
                "label": label,
                "family": color_fam,
                "group": gid,
                "isCodeFamily": gid == "code",
                "slocSupported": acc[1] > 0,
                "colorLight": fi["light"],
                "colorDark": fi["dark"],
                **d,
                "shareCodePct": (
                    round(100.0 * acc[3] / total_code, 1) if total_code > 0 and acc[3] > 0 else 0.0
                ),
                "shareAllPct": (
                    round(100.0 * acc[8] / total_physical, 1) if total_physical > 0 else 0.0
                ),
                "roles": roles_list,
                "extensions": exts_list,
            }
            rows_out.append(row_obj)
            if gid == "code":
                code_rows_out.append(row_obj)
        groups_out.append(
            {
                "id": gid,
                "label": glabel,
                "totals": _loc_acc_to_dict(grp_acc),
                "rows": rows_out,
            }
        )

    totals_dict = {
        **_loc_acc_to_dict(root_acc),
        "sourceFiles": source_files,
        "textFiles": text_files,
        "codePhysicalLines": code_physical_lines,
    }
    return {
        "analyzer": "fdu/code-sloc-v1",
        "totals": totals_dict,
        "byRole": {rid: _loc_acc_to_dict(racc) for rid, racc in role_totals.items()},
        "groups": groups_out,
        "codeRows": code_rows_out,
    }


class _DirAccum:
    __slots__ = (
        "bytes",
        "child_dirs",
        "direct_files",
        "family_bytes",
        "family_files",
        "files",
        "ignored_bytes",
        "ignored_files",
        "loc",
        "mtime",
        "name",
        "path",
        "tracked_bytes",
        "tracked_files",
        "tracked_loc",
    )

    def __init__(self, path: str, name: str) -> None:
        self.path = path
        self.name = name
        self.files = 0
        self.bytes = 0
        self.loc = 0
        self.tracked_files = 0
        self.tracked_bytes = 0
        self.tracked_loc = 0
        self.ignored_files = 0
        self.ignored_bytes = 0
        self.mtime: int | None = None
        self.family_bytes: Counter[str] = Counter()
        self.family_files: Counter[str] = Counter()
        self.child_dirs: dict[str, _DirAccum] = {}
        self.direct_files: list[dict[str, Any]] = []


def _build_dir_tree(
    repo_name: str,
    files: Sequence[Mapping[str, Any]],
    tracked_mtimes: Mapping[str, int | None],
    ignored_files: Sequence[tuple[str, int, int | None]],
    *,
    max_nodes: int = MAX_DIR_TREE_NODES,
) -> dict[str, Any]:
    """Build a bounded, conserved nested directory tree (`<= max_nodes` total nodes)."""
    root = _DirAccum("", repo_name)
    by_path: dict[str, _DirAccum] = {"": root}

    def _ensure_chain(dir_path: str) -> list[_DirAccum]:
        if not dir_path:
            return [root]
        chain = [root]
        cur = root
        accum = ""
        for part in dir_path.split("/"):
            accum = f"{accum}/{part}" if accum else part
            nxt = cur.child_dirs.get(part)
            if nxt is None:
                nxt = _DirAccum(accum, part)
                cur.child_dirs[part] = nxt
                by_path[accum] = nxt
            chain.append(nxt)
            cur = nxt
        return chain

    def _add_file(
        rel: str,
        size: int,
        loc: int,
        fam: str,
        cl: str,
        cd: str,
        mtime: int | None,
        gitignored: bool,
        file_idx: int | None,
    ) -> None:
        parent_dir = posixpath.dirname(rel)
        chain = _ensure_chain(parent_dir)
        for node in chain:
            node.files += 1
            node.bytes += size
            node.loc += loc
            if gitignored:
                node.ignored_files += 1
                node.ignored_bytes += size
            else:
                node.tracked_files += 1
                node.tracked_bytes += size
                node.tracked_loc += loc
            if mtime is not None and (node.mtime is None or mtime > node.mtime):
                node.mtime = mtime
            node.family_bytes[fam] += size
            node.family_files[fam] += 1
        chain[-1].direct_files.append(
            {
                "name": posixpath.basename(rel),
                "path": rel,
                "bytes": size,
                "loc": loc,
                "family": fam,
                "colorLight": cl,
                "colorDark": cd,
                "mtime": mtime,
                "gitignored": gitignored,
                "fileIndex": file_idx,
            }
        )

    for f in files:
        rel = str(f["path"])
        _add_file(
            rel,
            int(f["bytes"]),
            int(f["loc"]),
            str(f["family"]),
            str(f["colorLight"]),
            str(f["colorDark"]),
            tracked_mtimes.get(rel),
            False,
            int(f["i"]),
        )
    for rel, size, mtime in ignored_files:
        fam = _classify_tree_family(rel)
        fi = metabrowser_palette.MB_FAMILIES.get(fam, metabrowser_palette.MB_FAMILIES["other"])
        _add_file(rel, size, 0, fam, fi["light"], fi["dark"], mtime, True, None)

    # Phase 1: Select admitted directories up to max_dirs using priority heap.
    # Gitignored subtrees (e.g. node_modules, .venv, target) expand at most one level
    # of top-N immediate child folders so caches never crowd out tracked source directories.
    max_dirs = max(1, min(MAX_DIR_TREE_DIRS, max_nodes))
    admitted: set[str] = {""}
    heap: list[tuple[int, int, int, int, str, int]] = []

    def _is_ignored_dir(node: _DirAccum) -> bool:
        return bool(node.path and node.tracked_files == 0 and node.ignored_files > 0)

    def _push_children(parent: _DirAccum, depth: int, ignored_depth: int) -> None:
        if ignored_depth >= 1:
            return
        parent_ign = _is_ignored_dir(parent)
        children_iter = list(parent.child_dirs.values())
        if parent_ign:
            children_iter.sort(key=lambda c: (-c.bytes, -c.files, c.name))
            children_iter = children_iter[:MAX_DIR_TREE_IGNORED_CHILDREN]
        for child in children_iter:
            child_ign = _is_ignored_dir(child)
            next_ign_depth = (ignored_depth + 1) if parent_ign else 0
            is_ign = 1 if child_ign else 0
            depth_prio = 0 if depth == 1 else 1
            score = -(child.tracked_bytes * 4 + child.bytes)
            heapq.heappush(
                heap, (depth_prio, is_ign, score, -child.files, child.path, next_ign_depth)
            )

    _push_children(root, 1, 0)
    while heap and len(admitted) < max_dirs:
        _, _, _, _, cpath, ign_depth = heapq.heappop(heap)
        if cpath in admitted:
            continue
        admitted.add(cpath)
        cnode = by_path[cpath]
        cdepth = cpath.count("/") + 1
        _push_children(cnode, cdepth + 1, ign_depth)

    # Phase 2: Allocate topFiles slots across admitted directories within total max_nodes
    file_budget = max(0, max_nodes - len(admitted))
    admitted_order = sorted(
        (by_path[p] for p in admitted),
        key=lambda d: (
            0 if not d.path else d.path.count("/") + 1,
            0 if d.tracked_files > 0 else 1,
            -(d.tracked_bytes * 4 + d.bytes),
            d.path,
        ),
    )
    chosen_top_files: dict[str, list[dict[str, Any]]] = {}
    for dnode in admitted_order:
        if not dnode.direct_files or file_budget <= 0:
            chosen_top_files[dnode.path] = []
            continue
        depth = 0 if not dnode.path else dnode.path.count("/") + 1
        if _is_ignored_dir(dnode):
            cap = 4 if depth <= 1 else 2
        else:
            cap = 12 if depth <= 1 else (8 if depth <= 3 else 5)
        dnode.direct_files.sort(key=lambda x: (-int(x["bytes"]), -int(x["loc"]), str(x["name"])))
        take = min(cap, file_budget, len(dnode.direct_files))
        chosen_top_files[dnode.path] = dnode.direct_files[:take]
        file_budget -= take

    def _dominant_family(dnode: _DirAccum) -> tuple[str, str, str]:
        if dnode.family_bytes:
            dom = min(
                dnode.family_bytes.keys(),
                key=lambda k: (-dnode.family_bytes[k], -dnode.family_files[k], k),
            )
        elif dnode.family_files:
            dom = min(dnode.family_files.keys(), key=lambda k: (-dnode.family_files[k], k))
        else:
            dom = "other"
        fi = metabrowser_palette.MB_FAMILIES.get(dom, metabrowser_palette.MB_FAMILIES["other"])
        return (dom, fi["light"], fi["dark"])

    def _serialize(dnode: _DirAccum) -> dict[str, Any]:
        admitted_kids = sorted(
            (c for c in dnode.child_dirs.values() if c.path in admitted),
            key=lambda c: (-c.bytes, -c.files, c.name),
        )
        omitted_kids = [c for c in dnode.child_dirs.values() if c.path not in admitted]
        top_files = chosen_top_files.get(dnode.path, [])
        omitted_files = dnode.direct_files[len(top_files) :]

        rest: dict[str, int] | None = None
        if omitted_kids or omitted_files:
            r_dirs = len(omitted_kids)
            r_files = sum(c.files for c in omitted_kids) + len(omitted_files)
            r_bytes = sum(c.bytes for c in omitted_kids) + sum(
                int(x["bytes"]) for x in omitted_files
            )
            r_loc = sum(c.loc for c in omitted_kids) + sum(int(x["loc"]) for x in omitted_files)
            r_tf = sum(c.tracked_files for c in omitted_kids) + sum(
                1 for x in omitted_files if not x["gitignored"]
            )
            r_tb = sum(c.tracked_bytes for c in omitted_kids) + sum(
                int(x["bytes"]) for x in omitted_files if not x["gitignored"]
            )
            r_tl = sum(c.tracked_loc for c in omitted_kids) + sum(
                int(x["loc"]) for x in omitted_files if not x["gitignored"]
            )
            rest = {
                "dirs": r_dirs,
                "files": r_files,
                "bytes": r_bytes,
                "loc": r_loc,
                "trackedFiles": r_tf,
                "trackedBytes": r_tb,
                "trackedLoc": r_tl,
            }

        dom, cl, cd = _dominant_family(dnode)
        return {
            "name": dnode.name,
            "path": dnode.path,
            "files": dnode.files,
            "bytes": dnode.bytes,
            "loc": dnode.loc,
            "trackedFiles": dnode.tracked_files,
            "trackedBytes": dnode.tracked_bytes,
            "trackedLoc": dnode.tracked_loc,
            "ignoredFiles": dnode.ignored_files,
            "ignoredBytes": dnode.ignored_bytes,
            "mtime": dnode.mtime,
            "gitignored": bool(dnode.path and dnode.tracked_files == 0 and dnode.ignored_files > 0),
            "dominantFamily": dom,
            "colorLight": cl,
            "colorDark": cd,
            "children": [_serialize(c) for c in admitted_kids],
            "topFiles": top_files,
            "rest": rest,
        }

    return _serialize(root)


def _recency_tier_for(mtime: int | None, now_ts: int) -> tuple[str, int | None]:
    if mtime is None or mtime <= 0:
        return ("undated", None)
    age = max(0, now_ts - mtime)
    for tid, _lbl, limit in RECENCY_TIERS:
        if limit is not None and age <= limit:
            return (tid, age)
    return ("older", age)


def _build_recency(
    files: Sequence[Mapping[str, Any]],
    tracked_mtimes: Mapping[str, int | None],
    ignored_files: Sequence[tuple[str, int, int | None]],
    now_ts: int,
) -> dict[str, Any]:
    """Build MetaBrowser 6-tier OKLCH file-age freshness buckets + top 30 recent files."""
    # Anchor freshness to extraction time so future mtimes (e.g. bogus ignored artifacts)
    # never skew real files into "older". `_recency_tier_for` clamps `age = max(0, ref_ts - mtime)`.
    ref_ts = now_ts

    buckets: dict[str, list[int]] = {tid: [0, 0, 0, 0] for tid, _, _ in RECENCY_TIERS}
    recent_cands: list[dict[str, Any]] = []

    for f in files:
        rel = str(f["path"])
        size = int(f["bytes"])
        mt = tracked_mtimes.get(rel)
        tid, age = _recency_tier_for(mt, ref_ts)
        b = buckets[tid]
        b[0] += 1
        b[1] += size
        b[2] += 1
        b[3] += size
        if mt is not None and age is not None:
            recent_cands.append(
                {
                    "path": rel,
                    "name": str(f["name"]),
                    "dir": str(f["dir"]),
                    "mtime": mt,
                    "ageSec": age,
                    "tier": tid,
                    "bytes": size,
                    "loc": int(f["loc"]),
                    "family": str(f["family"]),
                    "colorLight": str(f["colorLight"]),
                    "colorDark": str(f["colorDark"]),
                    "fileIndex": int(f["i"]),
                }
            )

    for _rel, size, mt in ignored_files:
        tid, _age = _recency_tier_for(mt, ref_ts)
        b = buckets[tid]
        b[2] += 1
        b[3] += size

    recent_cands.sort(key=lambda r: (-int(r["mtime"]), str(r["path"])))
    return {
        "nowTs": ref_ts,
        "tiers": [
            {
                "id": tid,
                "label": lbl,
                "trackedFiles": buckets[tid][0],
                "trackedBytes": buckets[tid][1],
                "totalFiles": buckets[tid][2],
                "totalBytes": buckets[tid][3],
            }
            for tid, lbl, _ in RECENCY_TIERS
        ],
        "recentFiles": recent_cands[:MAX_RECENT_FILES],
    }


def _build_depth_profile(files: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """Build topological depth strata (`L0..Lmax`, up to 24 bins) grouped by top file families."""
    if not files:
        return {"labels": [], "totalFiles": [], "totalLoc": [], "series": []}
    max_layer = max(int(f["layerCode"]) for f in files)
    if max_layer < MAX_DEPTH_BINS:
        n_bins = max_layer + 1
        labels = [f"L{b}" for b in range(n_bins)]
    else:
        n_bins = MAX_DEPTH_BINS
        labels = [*(f"L{b}" for b in range(MAX_DEPTH_BINS - 1)), f"L{MAX_DEPTH_BINS - 1}+"]

    total_files = [0] * n_bins
    total_loc = [0] * n_bins
    fam_bins: dict[str, list[int]] = {}
    fam_totals: Counter[str] = Counter()

    for f in files:
        b = min(n_bins - 1, max(0, int(f["layerCode"])))
        floc = int(f["loc"])
        fam = str(f["family"])
        total_files[b] += 1
        total_loc[b] += floc
        arr = fam_bins.setdefault(fam, [0] * n_bins)
        arr[b] += floc
        fam_totals[fam] += floc

    ranked_fams = [fam for fam, tot in fam_totals.most_common() if tot > 0]
    top_fams = ranked_fams[:8]
    tail_fams = ranked_fams[8:]

    series: list[dict[str, Any]] = []
    for fam in top_fams:
        fi = metabrowser_palette.MB_FAMILIES.get(fam, metabrowser_palette.MB_FAMILIES["other"])
        series.append(
            {
                "id": fam,
                "label": fi["label"],
                "name": fi["label"],
                "colorLight": fi["light"],
                "colorDark": fi["dark"],
                "values": fam_bins[fam],
            }
        )
    if tail_fams:
        other_vals = [sum(fam_bins[fam][b] for fam in tail_fams) for b in range(n_bins)]
        fi_other = metabrowser_palette.MB_FAMILIES["other"]
        existing_other = next((s for s in series if s["id"] == "other"), None)
        if existing_other is not None:
            existing_other["values"] = [
                int(existing_other["values"][b]) + other_vals[b] for b in range(n_bins)
            ]
        else:
            series.append(
                {
                    "id": "other",
                    "label": "Other",
                    "name": "Other",
                    "colorLight": fi_other["light"],
                    "colorDark": fi_other["dark"],
                    "values": other_vals,
                }
            )
    return {
        "labels": labels,
        "totalFiles": total_files,
        "totalLoc": total_loc,
        "series": series,
    }


_FAILING_CONCLUSIONS = frozenset(
    {"FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"}
)
_PASSING_CONCLUSIONS = frozenset({"SUCCESS", "NEUTRAL", "SKIPPED"})
_PENDING_STATUSES = frozenset({"IN_PROGRESS", "QUEUED", "PENDING", "WAITING", "REQUESTED"})


def _map_pr_readiness(pr: Mapping[str, Any]) -> tuple[dict[str, str], dict[str, int]]:
    """Map one `gh pr list` JSON record into MetaBrowser readiness verdict, tone, and label."""
    rollup = _as_list(pr.get("statusCheckRollup")) or []
    passing = failing = pending = 0
    for item in rollup:
        if (chk := _as_dict(item)) is None:
            continue
        concl = str(chk.get("conclusion") or "").upper()
        status = str(chk.get("status") or "").upper()
        state = str(chk.get("state") or "").upper()
        if concl in _FAILING_CONCLUSIONS or state in {"FAILURE", "ERROR"}:
            failing += 1
        elif status in _PENDING_STATUSES or state in {"PENDING", "EXPECTED"}:
            pending += 1
        elif concl in _PASSING_CONCLUSIONS or state == "SUCCESS":
            passing += 1
        else:
            pending += 1
    checks = {
        "passing": passing,
        "failing": failing,
        "pending": pending,
        "total": passing + failing + pending,
    }

    is_draft = bool(pr.get("isDraft", False))
    review = str(pr.get("reviewDecision") or "").upper()
    if is_draft:
        readiness = {"verdict": "draft", "tone": "muted", "label": "Draft"}
    elif failing > 0:
        readiness = {"verdict": "checks_failing", "tone": "danger", "label": "Checks failing"}
    elif review == "CHANGES_REQUESTED":
        readiness = {"verdict": "changes_requested", "tone": "danger", "label": "Changes requested"}
    elif pending > 0:
        readiness = {"verdict": "checks_pending", "tone": "attention", "label": "Checks pending"}
    elif review == "REVIEW_REQUIRED":
        readiness = {"verdict": "review_required", "tone": "attention", "label": "Review required"}
    elif review == "APPROVED" or (passing > 0 and not review):
        readiness = {"verdict": "ready", "tone": "success", "label": "Ready to merge"}
    else:
        readiness = {"verdict": "checking", "tone": "attention", "label": "Checking"}
    return (readiness, checks)


def _attach_pr_stacks(
    pulls: list[dict[str, Any]],
    *,
    default_branch: str | None = None,
) -> list[dict[str, Any]]:
    """Detect chained `baseRefName -> headRefName` stacks across open PRs."""
    protected_heads: set[str] = {"main", "master"}
    if default_branch and default_branch.strip():
        protected_heads.add(default_branch.strip())

    by_head: dict[str, dict[str, Any]] = {}
    for pr in pulls:
        head = str(pr.get("headRefName") or "")
        base = str(pr.get("baseRefName") or "")
        if not head or head == base or head in protected_heads:
            continue
        if bool(pr.get("isCrossRepository")):
            continue
        if head not in by_head:
            by_head[head] = pr

    children_of: dict[int, list[dict[str, Any]]] = defaultdict(list)
    has_parent: set[int] = set()
    for pr in pulls:
        num = int(pr["number"])
        base = str(pr.get("baseRefName") or "")
        parent = by_head.get(base)
        if parent is not None and int(parent["number"]) != num:
            children_of[int(parent["number"])].append(pr)
            has_parent.add(num)

    stacks: list[dict[str, Any]] = []
    visited: set[int] = set()
    roots = sorted(
        (
            pr
            for pr in pulls
            if int(pr["number"]) not in has_parent and children_of.get(int(pr["number"]))
        ),
        key=lambda p: int(p["number"]),
    )
    for root in roots:
        rnum = int(root["number"])
        if rnum in visited:
            continue
        group_id = f"stack-{rnum}"
        members: list[int] = []
        queue: deque[tuple[dict[str, Any], int]] = deque([(root, 1)])
        while queue:
            cur, depth = queue.popleft()
            cnum = int(cur["number"])
            if cnum in visited:
                continue
            visited.add(cnum)
            cur["stackGroup"] = group_id
            cur["stackIndex"] = depth
            members.append(cnum)
            for child in sorted(children_of.get(cnum, ()), key=lambda p: int(p["number"])):
                if int(child["number"]) not in visited:
                    queue.append((child, depth + 1))
        if len(members) >= 2:
            stacks.append(
                {
                    "id": group_id,
                    "baseRef": str(root.get("baseRefName") or ""),
                    "pulls": members,
                    "count": len(members),
                }
            )
    return stacks


def _parse_github_pulls_payload(
    raw_items: Sequence[Any],
    *,
    default_branch: str | None = None,
    repo_owner: str | None = None,
) -> dict[str, Any]:
    """Normalize raw `gh pr list --json ...` items with readiness and native stack metadata."""
    pulls: list[dict[str, Any]] = []
    for raw in raw_items:
        if (item := _as_dict(raw)) is None:
            continue
        num = item.get("number")
        if not isinstance(num, int):
            continue
        author_obj = _as_dict(item.get("author"))
        author = (
            str(author_obj.get("login") or "unknown")
            if author_obj is not None
            else (str(item.get("author")) if isinstance(item.get("author"), str) else "unknown")
        )
        head_owner_obj = _as_dict(item.get("headRepositoryOwner"))
        head_owner = (
            str(head_owner_obj.get("login") or "")
            if head_owner_obj is not None
            else (
                str(item.get("headRepositoryOwner"))
                if isinstance(item.get("headRepositoryOwner"), str)
                else ""
            )
        )
        is_cross_repo = bool(item.get("isCrossRepository", False))
        if (
            not is_cross_repo
            and repo_owner
            and head_owner
            and head_owner.lower() != repo_owner.lower()
        ):
            is_cross_repo = True
        raw_labels = _as_list(item.get("labels")) or []
        labels: list[str] = []
        for lb in raw_labels:
            if isinstance(lb, str) and lb:
                labels.append(lb)
            elif (ld := _as_dict(lb)) is not None and isinstance(ld.get("name"), str):
                labels.append(ld["name"])
        readiness, checks = _map_pr_readiness(item)
        pulls.append(
            {
                "number": num,
                "title": str(item.get("title") or "")[:200],
                "author": author,
                "state": str(item.get("state") or "OPEN").upper(),
                "isDraft": bool(item.get("isDraft", False)),
                "createdAt": str(item.get("createdAt") or ""),
                "updatedAt": str(item.get("updatedAt") or ""),
                "additions": int(item.get("additions") or 0),
                "deletions": int(item.get("deletions") or 0),
                "changedFiles": int(item.get("changedFiles") or 0),
                "headRefName": str(item.get("headRefName") or ""),
                "baseRefName": str(item.get("baseRefName") or ""),
                "isCrossRepository": is_cross_repo,
                "headRepositoryOwner": head_owner,
                "labels": labels,
                "reviewDecision": str(item.get("reviewDecision") or ""),
                "url": str(item.get("url") or ""),
                "verdict": readiness["verdict"],
                "tone": readiness["tone"],
                "label": readiness["label"],
                "checks": checks,
                "stackGroup": None,
                "stackIndex": None,
            }
        )
    stacks = _attach_pr_stacks(pulls, default_branch=default_branch)
    return {"available": True, "pulls": pulls, "stacks": stacks}


def _fetch_github_pulls(
    repo_root: Path,
    full_name: str,
    remote_url: str = "",
    *,
    default_branch: str | None = None,
) -> dict[str, Any]:
    """Query open GitHub PRs via `gh pr list` (fail-soft with short timeout)."""
    offline: dict[str, Any] = {"available": False, "pulls": [], "stacks": []}
    if not shutil.which("gh") or not _is_github_target(full_name, remote_url):
        return offline
    fields = (
        "number,title,author,state,isDraft,createdAt,updatedAt,additions,deletions,"
        "changedFiles,headRefName,baseRefName,isCrossRepository,headRepositoryOwner,"
        "labels,reviewDecision,statusCheckRollup,url"
    )
    repo_owner = full_name.split("/", 1)[0]
    with contextlib.suppress(OSError, subprocess.SubprocessError, ValueError):
        proc = subprocess.run(
            [
                "gh",
                "pr",
                "list",
                "-R",
                full_name,
                "--limit",
                "25",
                "--state",
                "open",
                "--json",
                fields,
            ],
            cwd=repo_root,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=6.0,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            parsed = _as_list(json.loads(proc.stdout))
            if parsed is not None:
                return _parse_github_pulls_payload(
                    parsed,
                    default_branch=default_branch,
                    repo_owner=repo_owner,
                )
    return offline


def _extract_md_headings(text: str) -> list[dict[str, Any]]:
    """Extract Markdown H1-H3 headings skipping YAML frontmatter and fenced code blocks."""
    lines = text.splitlines()
    body_start = 0
    if lines and lines[0].strip() == "---":
        for li in range(1, min(len(lines), 40)):
            if lines[li].strip() == "---":
                body_start = li + 1
                break
    headings: list[dict[str, Any]] = []
    in_fence = False
    for li in range(body_start, len(lines)):
        s = lines[li].strip()
        if s.startswith(("```", "~~~")):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        if hm := _MD_HEADING_RE.match(s):
            headings.append({"level": len(hm.group(1)), "text": hm.group(2), "line": li + 1})
    return headings[:80]


def _resolve_readme(
    records: Sequence[fdu_graph.NativeFileRecord],
    texts: Mapping[str, str],
    metrics: Mapping[str, fdu_graph.NativeFileMetrics],
    path_to_idx: Mapping[str, int],
) -> dict[str, Any] | None:
    """Resolve root README matching MetaBrowser `folder_discovery.py` casing precedence."""
    root_readmes = [
        rec.rel_path
        for rec in records
        if "/" not in rec.rel_path and rec.rel_path.casefold() == "readme.md"
    ]
    if not root_readmes:
        return None
    chosen = next((cand for cand in _PREFERRED_README_NAMES if cand in root_readmes), None)
    if chosen is None:
        chosen = min(root_readmes)
    rec = next(r for r in records if r.rel_path == chosen)
    txt = texts.get(chosen)
    if txt is None:
        txt = _read_text_safe(rec.path, max_bytes=2_000_000) or ""
    met = metrics[chosen]
    return {
        "path": chosen,
        "name": posixpath.basename(chosen),
        "fileIndex": path_to_idx[chosen],
        "wordCount": len(txt.split()),
        "physicalLoc": met.physical_lines,
        "headings": _extract_md_headings(txt),
    }


def _build_collections(
    files: Sequence[Mapping[str, Any]],
    ignored_files: Sequence[tuple[str, int, int | None]],
    docs_catalog: Sequence[Mapping[str, Any]],
    texts: Mapping[str, str],
    entities_by_path: Mapping[str, Sequence[fdu_graph.NativeEntity]],
) -> dict[str, Any]:
    """Build conditional domain collection panels (only populated when detected)."""
    collections: dict[str, Any] = {}

    # 1. Softschema frontmatter contracts
    contracts: dict[str, list[str]] = defaultdict(list)
    for doc in docs_catalog:
        fm = _as_dict(doc.get("frontmatter"))
        if not fm:
            continue
        cid = str(fm.get("$schema") or fm.get("schema") or fm.get("type") or "").strip()
        if cid:
            contracts[cid].append(str(doc["path"]))
    if contracts:
        ranked_contracts = sorted(contracts.items(), key=lambda kv: (-len(kv[1]), kv[0]))
        collections["softschema"] = {
            "count": sum(len(ps) for _, ps in ranked_contracts),
            "contracts": [
                {"id": cid, "count": len(ps), "files": sorted(ps)[:25]}
                for cid, ps in ranked_contracts[:20]
            ],
        }

    # 2. Lean 4 collection (only when .lean / .hlean files exist)
    lean_files = [f for f in files if str(f["path"]).lower().endswith((".lean", ".hlean"))]
    if lean_files:
        lean_loc = 0
        lean_decls = 0
        lean_sorries = 0
        lean_axioms = 0
        for lf in lean_files:
            rel = str(lf["path"])
            lean_loc += int(lf["loc"])
            ents = entities_by_path.get(rel, ())
            raw_txt = texts.get(rel, "")
            stripped = _LEAN_LINE_COMMENT_RE.sub("", _LEAN_BLOCK_COMMENT_RE.sub("", raw_txt))
            if ents:
                lean_decls += len(ents)
                lean_axioms += sum(1 for e in ents if e.entity_kind == "axiom")
            else:
                lean_decls += len(_LEAN_DECL_RE.findall(stripped))
                lean_axioms += len(_LEAN_AXIOM_RE.findall(stripped))
            lean_sorries += len(_LEAN_SORRY_RE.findall(stripped))
        collections["lean"] = {
            "files": len(lean_files),
            "loc": lean_loc,
            "declarations": lean_decls,
            "sorries": lean_sorries,
            "axioms": lean_axioms,
        }

    # 3. AI-agent / tooling directories (.agents, .claude, .codex, .tbd, skills)
    agent_dirs: dict[str, list[int]] = {}

    def _tally_agent(rel: str, size: int) -> None:
        if "/" not in rel:
            return
        top = rel.split("/", 1)[0]
        if top in _AGENT_COLLECTION_DIRS:
            slot = agent_dirs.setdefault(top, [0, 0])
            slot[0] += 1
            slot[1] += size

    for f in files:
        _tally_agent(str(f["path"]), int(f["bytes"]))
    for rel, size, _mt in ignored_files:
        _tally_agent(rel, size)
    if agent_dirs:
        ordered_dirs = sorted(agent_dirs.items(), key=lambda kv: (-kv[1][0], kv[0]))
        collections["agents"] = {
            "files": sum(v[0] for _, v in ordered_dirs),
            "bytes": sum(v[1] for _, v in ordered_dirs),
            "dirs": [{"name": nm, "files": v[0], "bytes": v[1]} for nm, v in ordered_dirs],
        }

    return collections


def _select_symbols(entities: Sequence[fdu_graph.NativeEntity]) -> list[dict[str, Any]]:
    pref = {"function", "class", "interface", "type_alias", "struct", "trait", "enum", "method"}
    chosen = (
        sorted(entities, key=lambda e: (e.line_start, e.line_end, e.name))
        if len(entities) <= MAX_SYMBOLS_PER_FILE
        else sorted(
            sorted(
                entities,
                key=lambda e: (
                    0 if e.parent_native_key is None else 1,
                    0 if e.entity_kind in pref else 1,
                    e.line_start,
                    e.name,
                ),
            )[:MAX_SYMBOLS_PER_FILE],
            key=lambda e: (e.line_start, e.line_end, e.name),
        )
    )
    return [{"n": e.name, "k": e.entity_kind, "l": e.line_start, "e": e.line_end} for e in chosen]


def extract_dossier(
    repo_root: Path,
    *,
    overlay_path: Path | None = None,
    include_github: bool = False,
    content_mode: ContentMode = "full",
    include_deps: bool = False,
    deps_options: DepsOptions | None = None,
) -> dict[str, Any]:
    """Extract a complete `vizz.dossier/2` JSON-serializable orientation dossier."""
    if content_mode not in ("full", "none"):
        raise ValueError(f"Invalid content_mode {content_mode!r}; expected 'full' or 'none'")
    root = repo_root.resolve(strict=True)
    if not root.is_dir():
        raise FileNotFoundError(f"Repository root is not a directory: {root}")
    if (snapshot := fdu_graph.extract_native_snapshot(root)) is None:
        raise RuntimeError(f"fdu native snapshot extraction failed for {root}")

    records = snapshot.files
    rel_paths = [r.rel_path for r in records]
    path_to_idx = {rel: i for i, rel in enumerate(rel_paths)}
    taxonomy = profiles.resolve_taxonomy(rel_paths)

    texts: dict[str, str] = {}
    roles: dict[str, str] = {}
    tracked_mtimes: dict[str, int | None] = {}
    for rec in records:
        txt = ""
        if (
            posixpath.splitext(rec.rel_path.lower())[1] not in BINARY_EXTS
            and not _is_secret_path(rec.rel_path)
            and (loaded := _read_text_safe(rec.path)) is not None
        ):
            txt = texts[rec.rel_path] = loaded
        roles[rec.rel_path] = _classify_role(rec.rel_path, txt[:512])
        try:
            st = rec.path.stat()
            tracked_mtimes[rec.rel_path] = int(st.st_mtime) if st.st_mtime > 0 else None
        except OSError:
            tracked_mtimes[rec.rel_path] = None

    ignored_files, ignored_truncated, ignored_scanned = _scan_ignored_files(
        root, frozenset(rel_paths)
    )
    readme = _resolve_readme(records, texts, snapshot.metrics_by_path, path_to_idx)
    readme_rel = str(readme["path"]) if readme is not None else "README.md"

    git_hist, file_git, git_meta, recent_commits, shockwaves = _collect_git_data(root, taxonomy)
    packages, file_to_pkg, exported_all, maturin_bridges = _discover_packages(
        root, records, roles, texts, snapshot.metrics_by_path
    )
    # Capture measured repo description before overlay replaces package summaries
    full_name, remote_url = _parse_remote_url(str(git_meta["remoteUrl"]))
    repo_name = full_name.split("/")[-1] if full_name else root.name
    measured_desc = (
        next(
            (
                str(p["summary"])
                for p in packages
                if not p["private"] and p["name"] == repo_name and p["summary"]
            ),
            None,
        )
        or next((str(p["summary"]) for p in packages if not p["private"] and p["summary"]), None)
        or _extract_lead(texts.get(readme_rel, ""), readme_rel)
        or next(
            (str(p["summary"]) for p in packages if p["summary"] and p["ecosystem"] != "docs"), ""
        )
    )
    code_edges, doc_edges, private_piercings = _resolve_all_edges(
        snapshot, path_to_idx, roles, texts, file_to_pkg, maturin_bridges
    )

    n_files = len(records)
    locs = [snapshot.metrics_by_path[r.rel_path].line_counts()[0] for r in records]

    def _adj(elist: Sequence[Mapping[str, Any]]) -> tuple[list[set[int]], list[set[int]]]:
        oset: list[set[int]] = [set() for _ in range(n_files)]
        iset: list[set[int]] = [set() for _ in range(n_files)]
        for e in elist:
            oset[int(e["f"])].add(int(e["t"]))
            iset[int(e["t"])].add(int(e["f"]))
        return (oset, iset)

    code_out, code_in = _adj(code_edges)
    all_out, all_in = _adj([*code_edges, *doc_edges])
    doc_out, _ = _adj(doc_edges)

    code_cycles = sum(
        1 for c in graph_analysis.tarjan_scc(n_files, [sorted(s) for s in code_out]) if len(c) > 1
    )
    bw = graph_analysis.compute_bowtie_watershed(
        n_files, code_edges, locs, is_dag=(code_cycles == 0)
    )
    doc_sccs = graph_analysis.tarjan_scc(n_files, [sorted(s) for s in doc_out])
    doc_scc_of = [0] * n_files
    for cid, comp in enumerate(doc_sccs):
        for u in comp:
            doc_scc_of[u] = cid
    doc_cycles = sum(1 for c in doc_sccs if len(c) > 1)
    for de in doc_edges:
        cu, cv = doc_scc_of[int(de["f"])], doc_scc_of[int(de["t"])]
        de["cyc"] = 1 if (cu == cv and len(doc_sccs[cu]) > 1) else 0

    all_paths_set = set(rel_paths)
    files: list[dict[str, Any]] = []
    for i, rec in enumerate(records):
        rel, met = rec.rel_path, snapshot.metrics_by_path[rec.rel_path]
        loc, ploc, role, grp = (
            met.line_counts()[0],
            met.physical_lines,
            roles[rel],
            taxonomy.classify_path(rel),
        )
        fam = _classify_file_family(rel, rec.file_type or "")
        fi = metabrowser_palette.MB_FAMILIES.get(fam, metabrowser_palette.MB_FAMILIES["other"])
        ents, in_c, out_c = (
            snapshot.entities_by_path.get(rel, ()),
            len(code_in[i]),
            len(code_out[i]),
        )
        b_ts, m_ts, c_cnt = file_git.get(rel, (None, None, 0))
        rel_txt = texts.get(rel, "")
        is_wrap = role == "authored-source" and _is_wrapper_file(rel, rel_txt, ploc, all_paths_set)
        s_keys = (
            _extract_schema_keys(rel_txt, rel)
            if role in {"config-ci", "fixture"} or fi["grp"] == "data"
            else []
        )
        files.append(
            {
                "i": i,
                "path": rel,
                "name": posixpath.basename(rel),
                "dir": posixpath.dirname(rel),
                "packageId": file_to_pkg.get(rel),
                "group": grp,
                "zone": str(taxonomy.groups.get(grp, {}).get("zone", "")),
                "role": role,
                "category": fi["grp"],
                "family": fam,
                "colorLight": fi["light"],
                "colorDark": fi["dark"],
                "loc": loc,
                "physicalLoc": ploc,
                "bytes": rec.bytes,
                "symbolCount": len(ents),
                "symbols": _select_symbols(ents),
                "bar": _compute_symbol_barcode(ents, ploc, role),
                "inCode": in_c,
                "outCode": out_c,
                "inAll": len(all_in[i]),
                "outAll": len(all_out[i]),
                "wsiCode": bw["wsInCnt"][i],
                "wsoCode": bw["wsOutCnt"][i],
                "layerCode": bw["layers"][i],
                "shellCode": bw["shells"][i],
                "cycCode": bw["inCycle"][i],
                "tangleIndex": in_c * out_c,
                "bornTs": b_ts,
                "modTs": m_ts,
                "commits": c_cnt,
                "exported": rel in exported_all,
                "isWrapper": is_wrap,
                "isMonolith": role == "authored-source" and fi["grp"] == "code" and ploc >= 1000,
                "schemaKeys": s_keys,
                "maturity": None,
                "complexityBalance": None,
                "lead": _extract_lead(rel_txt, rel),
            }
        )

    overlay = _apply_overlay(overlay_path, root, str(git_meta["headSha"]), packages, files)

    rcnt: dict[str, list[int]] = {rid: [0, 0] for rid, *_ in ROLE_SPECS}
    lacc: dict[str, list[int]] = defaultdict(lambda: [0, 0, 0, 0, 0])
    for f in files:
        r, fl, fam = str(f["role"]), int(f["loc"]), str(f["family"])
        rcnt[r][0] += 1
        rcnt[r][1] += fl
        if r == "authored-source":
            lacc[fam][0] += 1
            lacc[fam][1] += fl
        elif r == "test":
            lacc[fam][2] += fl
        elif r == "generated-harness":
            lacc[fam][3] += fl
        elif r == "fixture":
            lacc[fam][4] += fl

    total_loc = sum(int(f["loc"]) for f in files)
    roles_out = [
        {
            "id": rid,
            "label": lbl,
            "files": rcnt[rid][0],
            "loc": rcnt[rid][1],
            "sharePct": round(100.0 * rcnt[rid][1] / max(1, total_loc), 1),
            "colorLight": cl,
            "colorDark": cd,
        }
        for rid, lbl, cl, cd in ROLE_SPECS
    ]
    auth_loc = max(1, rcnt["authored-source"][1])
    languages = sorted(
        (
            {
                "family": fam,
                "label": (
                    fi := metabrowser_palette.MB_FAMILIES.get(
                        fam, metabrowser_palette.MB_FAMILIES["other"]
                    )
                )["label"],
                "colorLight": fi["light"],
                "colorDark": fi["dark"],
                "authoredFiles": af,
                "authoredLoc": al,
                "testLoc": tl,
                "harnessLoc": hl,
                "fixtureLoc": fl,
                "sharePct": round(100.0 * al / auth_loc, 1),
            }
            for fam, (af, al, tl, hl, fl) in lacc.items()
            if af or tl or hl or fl
        ),
        key=lambda x: (
            -int(x["authoredLoc"]),
            -(int(x["testLoc"]) + int(x["harnessLoc"]) + int(x["fixtureLoc"])),
            str(x["family"]),
        ),
    )

    active_beads, closed_beads = _read_tbd_stats(root)
    kpis = {
        "totalFiles": n_files,
        "totalLoc": total_loc,
        "totalSymbols": sum(int(f["symbolCount"]) for f in files),
        "authoredSourceFiles": rcnt["authored-source"][0],
        "authoredSourceLoc": rcnt["authored-source"][1],
        "testFiles": rcnt["test"][0],
        "testLoc": rcnt["test"][1],
        "docFiles": rcnt["doc"][0],
        "docLoc": rcnt["doc"][1],
        "configFiles": rcnt["config-ci"][0],
        "configLoc": rcnt["config-ci"][1],
        "fixtureFiles": rcnt["fixture"][0],
        "fixtureLoc": rcnt["fixture"][1],
        "harnessFiles": rcnt["generated-harness"][0],
        "harnessLoc": rcnt["generated-harness"][1],
        "codeEdges": len(code_edges),
        "allEdges": len(code_edges) + len(doc_edges),
        "codeCycles": code_cycles,
        "docLinkCycles": doc_cycles,
        "commits": int(git_hist["totalCommits"]),
        "authors": len(git_hist["authors"]),
        "prMerges": int(git_meta["prMerges"]),
        "ciJobs": _count_ci_jobs(root),
        "activeBeads": active_beads,
        "closedBeads": closed_beads,
    }

    repo_meta: dict[str, Any] = {
        "name": repo_name,
        "fullName": full_name or repo_name,
        "description": measured_desc,
        "license": _detect_license(
            root, next((str(p["license"]) for p in packages if p.get("license")), None)
        ),
        "defaultBranch": str(git_meta["defaultBranch"]),
        "headSha": str(git_meta["headSha"]),
        "createdAt": _iso_utc(git_hist["firstCommitTs"]),
        "updatedAt": _iso_utc(git_hist["lastCommitTs"]),
        "visibility": "unknown",
        "url": remote_url,
        "social": {
            "available": False,
            "stars": None,
            "forks": None,
            "openIssues": None,
            "openPrs": None,
            "releases": int(git_meta["tagCount"]),
        },
    }
    github_pulls: dict[str, Any] = {"available": False, "pulls": [], "stacks": []}
    if include_github:
        if (gh := _fetch_github_meta(root, full_name, remote_url=remote_url)) is not None:
            repo_meta["visibility"] = str(gh.get("visibility") or "unknown").lower()
            for gk, rk in (
                ("description", "description"),
                ("url", "url"),
                ("createdAt", "createdAt"),
                ("pushedAt", "updatedAt"),
            ):
                if isinstance(gh.get(gk), str) and gh[gk]:
                    repo_meta[rk] = gh[gk]
            if (default_br := _as_dict(gh.get("defaultBranchRef"))) is not None and isinstance(
                default_br.get("name"), str
            ):
                repo_meta["defaultBranch"] = default_br["name"]
            issues_tbl = _as_dict(gh.get("issues")) or {}
            prs_tbl = _as_dict(gh.get("pullRequests")) or {}
            repo_meta["social"] = {
                "available": True,
                "stars": int(gh.get("stargazerCount") or 0),
                "forks": int(gh.get("forkCount") or 0),
                "openIssues": int(issues_tbl.get("totalCount") or 0),
                "openPrs": int(prs_tbl.get("totalCount") or 0),
                "releases": int(git_meta["tagCount"]),
            }
        github_pulls = _fetch_github_pulls(
            root,
            full_name,
            remote_url=remote_url,
            default_branch=str(repo_meta["defaultBranch"]),
        )

    now_dt = datetime.now(UTC)
    now_ts = int(now_dt.timestamp())
    seams = _build_seams(packages, files, code_edges, private_piercings, texts)
    docs_catalog = _build_docs_catalog(
        records, roles, texts, snapshot.metrics_by_path, doc_edges, packages
    )
    audit = _build_complexity_audit(packages, files, code_edges, private_piercings, texts)
    diagnostics = _build_diagnostics(kpis, packages, files, docs_catalog, audit, overlay, texts)
    annotations = _build_annotations(packages, files, docs_catalog, audit, kpis, overlay)
    population = _build_population(
        files,
        ignored_files,
        truncated=ignored_truncated,
        scanned_entries=ignored_scanned,
        metrics_by_path=snapshot.metrics_by_path,
    )
    loc_summary = _build_loc_summary(records, files, snapshot.metrics_by_path)
    dir_tree = _build_dir_tree(repo_name, files, tracked_mtimes, ignored_files)
    recency = _build_recency(files, tracked_mtimes, ignored_files, now_ts)
    depth_profile = _build_depth_profile(files)
    collections = _build_collections(
        files, ignored_files, docs_catalog, texts, snapshot.entities_by_path
    )

    dossier: dict[str, Any] = {
        "schema": SCHEMA_VERSION,
        "generatedAt": now_dt.isoformat().replace("+00:00", "Z"),
        "repo": repo_meta,
        "kpis": kpis,
        "languages": languages,
        "roles": roles_out,
        "population": population,
        "locSummary": loc_summary,
        "dirTree": dir_tree,
        "recency": recency,
        "gitHistory": git_hist,
        "recentCommits": recent_commits,
        "shockwaves": shockwaves,
        "depthProfile": depth_profile,
        "githubPulls": github_pulls,
        "readme": readme,
        "collections": collections,
        "packages": packages,
        "seams": seams,
        "profile": {
            "id": taxonomy.profile.id,
            "name": taxonomy.profile.name,
            "description": taxonomy.profile.description,
        },
        "zones": taxonomy.zones,
        "groups": taxonomy.groups,
        "files": files,
        "edges": {"code": code_edges, "doc": doc_edges},
        "docsCatalog": docs_catalog,
        "complexityAudit": audit,
        "annotations": annotations,
        "diagnostics": diagnostics,
        "overlay": overlay,
        "fileContentsGzB64": (
            _build_contents_gz_b64(
                records,
                texts,
                roles,
                docs_catalog,
                readme_path=str(readme["path"]) if readme is not None else None,
                files=files,
                packages=packages,
                annotations=annotations,
                recent_commits=recent_commits,
                recency=recency,
            )
            if content_mode == "full"
            else ""
        ),
    }
    if include_deps:
        from vizz import deps as deps_mod

        dossier["externalDeps"] = deps_mod.extract_deps(root, options=deps_options).to_dict()
    return dossier


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Extract a vizz.dossier/2 JSON orientation dossier."
    )
    parser.add_argument("repo_path", type=Path, help="Path to local repository or folder.")
    parser.add_argument("--out", type=Path, required=True, help="Output dossier JSON path.")
    parser.add_argument("--overlay", type=Path, default=None, help="Optional Tier 3 overlay JSON.")
    parser.add_argument(
        "--github",
        action=argparse.BooleanOptionalAction,
        default=False,
        help="Query read-only GitHub metadata via `gh` (default: --no-github).",
    )
    parser.add_argument(
        "--content-mode",
        choices=("full", "none"),
        default="full",
        help="Embed gzipped repo file archive ('full', default) or skip archive ('none').",
    )
    parser.add_argument(
        "--deps",
        action=argparse.BooleanOptionalAction,
        default=False,
        help="Embed cross-ecosystem external dependencies as externalDeps (default: --no-deps).",
    )
    parser.add_argument(
        "--deps-offline",
        action="store_true",
        help="Read lockfiles and local cache only for --deps; make zero network calls.",
    )
    parser.add_argument(
        "--deps-cache-dir",
        type=Path,
        default=None,
        help="Override local dependency cache directory when --deps is enabled.",
    )
    args = parser.parse_args(argv)
    if not args.deps and (args.deps_offline or args.deps_cache_dir is not None):
        parser.error("--deps-offline and --deps-cache-dir require --deps")
    deps_opts: DepsOptions | None = None
    if args.deps:
        from vizz.deps.models import DepsOptions as _DepsOptions

        deps_opts = _DepsOptions(
            offline=bool(args.deps_offline),
            cache_dir=args.deps_cache_dir.resolve() if args.deps_cache_dir is not None else None,
            use_cargo_metadata=False,
            use_local_git=False,
        )
    dossier = extract_dossier(
        args.repo_path,
        overlay_path=args.overlay,
        include_github=bool(args.github),
        content_mode=cast("ContentMode", args.content_mode),
        include_deps=bool(args.deps),
        deps_options=deps_opts,
    )
    args.out.parent.mkdir(parents=True, exist_ok=True)
    atomic_write.write_text_atomic(
        args.out,
        json.dumps(dossier, separators=(",", ":"), ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    k = dossier["kpis"]
    print(
        f"Wrote {args.out} ({dossier['repo']['fullName']} @ {dossier['repo']['headSha']}): {k['totalFiles']} files ({k['authoredSourceFiles']} source), {k['totalLoc']:,} LOC ({k['authoredSourceLoc']:,} source), {k['codeEdges']} code edges ({k['codeCycles']} code cycles, {k['docLinkCycles']} doc-link cycles), {len(dossier['diagnostics'])} diagnostics"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
