#!/usr/bin/env python3
"""Repo-agnostic three-tier repository orientation dossier extractor (vizz.dossier/1)."""

from __future__ import annotations

import argparse
import ast
import base64
import contextlib
import fnmatch
import gzip
import hashlib
import json
import posixpath
import re
import shutil
import subprocess
import sys
import tomllib
from collections import Counter, defaultdict
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

try:
    from vizz import (
        atomic_write,
        fdu_graph,
        git_history,
        graph_analysis,
        metabrowser_palette,
        profiles,
    )
except ImportError:
    _py_src = Path(__file__).resolve().parents[2] / "python" / "src"
    if _py_src.is_dir():
        sys.path.insert(0, str(_py_src))
    from vizz import (
        atomic_write,
        fdu_graph,
        git_history,
        graph_analysis,
        metabrowser_palette,
        profiles,
    )

SCHEMA_VERSION = "vizz.dossier/1"
MAX_EMBED_BYTES = 512 * 1024
MAX_LOCKFILE_EMBED_BYTES = 256 * 1024
MAX_EMBED_TOTAL_BYTES = 10 * 1024 * 1024
MAX_SYMBOLS_PER_FILE = 120
MAX_PRIORITY_DOCS = 40
_MANIFEST_NAMES = frozenset({"Cargo.toml", "pyproject.toml", "package.json", "plugin.toml"})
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


def _parse_remote_url(raw_url: str) -> tuple[str, str]:
    url = raw_url.strip()
    for pat in (r"^git@([^:]+):(.+?)(?:\.git)?$", r"^https?://([^/]+)/(.+?)(?:\.git)?$"):
        if m := re.match(pat, url):
            slug = m.group(2).strip("/")
            return (slug, f"https://{m.group(1)}/{slug}")
    return ("", url)


def _fetch_github_meta(repo_root: Path, full_name: str) -> dict[str, Any] | None:
    if not shutil.which("gh") or "/" not in full_name:
        return None
    fields = "stargazerCount,forkCount,issues,pullRequests,visibility,description,url,createdAt,pushedAt,defaultBranchRef"
    with contextlib.suppress(OSError, subprocess.SubprocessError, ValueError):
        proc = subprocess.run(
            ["gh", "repo", "view", full_name, "--json", fields],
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


def _collect_git_data(
    repo_root: Path, taxonomy: profiles.ResolvedTaxonomy
) -> tuple[dict[str, Any], dict[str, tuple[int, int, int]], dict[str, Any]]:
    empty: dict[str, Any] = {
        "totalCommits": 0,
        "firstCommitTs": None,
        "lastCommitTs": None,
        "bucketUnit": "none",
        "authors": [],
        "milestones": [],
        "river": {"labels": [], "series": [], "deltaSeries": [], "bucketCommits": []},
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
        return (empty, {}, meta)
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

    log_args = [
        "log",
        "--reverse",
        "-z",
        "--no-renames",
        "--no-show-signature",
        "--no-textconv",
        "--no-ext-diff",
        "--format=%x00COMMIT%x1f%h%x1f%ct%x1f%aN%x1f%P%x1f%s",
        "--numstat",
    ]
    if prefix:
        log_args.extend(["--full-history", "--", "."])
    log_out = _run_git(repo_root, log_args, timeout=25.0)
    if not log_out:
        return (empty, {}, meta)

    commits: list[tuple[str, int, str, list[str], str, dict[str, int], dict[str, int]]] = []
    author_counts: Counter[str] = Counter()
    born: dict[str, int] = {}
    mod: dict[str, int] = {}
    f_cnt: Counter[str] = Counter()
    pr_merges = 0
    cur_hdr: tuple[str, int, str, list[str], str] | None = None
    cur_deltas: defaultdict[str, int] = defaultdict(int)
    cur_churn: defaultdict[str, int] = defaultdict(int)
    expect_first = False

    tokens = log_out.split("\x00")
    i, n_tok = 0, len(tokens)
    while i < n_tok:
        tok = tokens[i]
        if tok == "" and i + 1 < n_tok and tokens[i + 1].startswith("COMMIT\x1f"):
            if cur_hdr is not None:
                commits.append((*cur_hdr, dict(cur_deltas), dict(cur_churn)))
            cur_deltas, cur_churn = defaultdict(int), defaultdict(int)
            parts = tokens[i + 1].split("\x1f", 5)
            if len(parts) == 6:
                ts = int(parts[2]) if parts[2].isdigit() else 0
                author, subject = parts[3] or "Unknown", parts[5].strip()
                cur_hdr = (parts[1], ts, author, [p for p in parts[4].split() if p], subject)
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
                    born[rel] = ts if rel not in born else min(born[rel], ts)
                    mod[rel] = ts if rel not in mod else max(mod[rel], ts)
                    add_n, del_n = (
                        (int(add_s) if add_s.isdigit() else 0),
                        (int(del_s) if del_s.isdigit() else 0),
                    )
                    if add_n or del_n:
                        grp = taxonomy.classify_path(rel)
                        cur_deltas[grp] += add_n - del_n
                        cur_churn[grp] += add_n + del_n
        i += 1
    if cur_hdr is not None:
        commits.append((*cur_hdr, dict(cur_deltas), dict(cur_churn)))
    if not (total := len(commits)):
        return (empty, {}, meta)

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
                key = dt.strftime("%m-%d")
            else:
                key = datetime.fromtimestamp((c[1] // step) * step, tz=UTC).strftime("%m-%d %H:00")
            buckets.setdefault(key, []).append(idx)
        return (list(buckets), list(buckets.values()))

    if span >= 90 * 86400:
        unit, labels, b_idxs = "month", *_time_buckets("month")
    elif span >= 14 * 86400:
        unit, labels, b_idxs = "week", *_time_buckets("week")
    elif span >= 7 * 86400:
        unit, labels, b_idxs = "day", *_time_buckets("day")
    else:
        l4, i4 = _time_buckets("4h", 4 * 3600)
        l2, i2 = _time_buckets("2h", 2 * 3600)
        if 8 <= len(l4) <= 20:
            unit, labels, b_idxs = "4h", l4, i4
        elif 8 <= len(l2) <= 20:
            unit, labels, b_idxs = "2h", l2, i2
        else:
            target = min(14, max(8, total)) if total >= 8 else max(1, total)
            bsz = max(1, (total + target - 1) // target)
            unit = "batch" if bsz > 1 else "commit"
            labels: list[str] = []
            b_idxs: list[list[int]] = []
            for st in range(0, total, bsz):
                en = min(total, st + bsz)
                tm = datetime.fromtimestamp(commits[en - 1][1], tz=UTC).strftime("%H:%M")
                labels.append(f"#{st + 1}-{en} · {tm}" if bsz > 1 else f"#{st + 1} · {tm}")
                b_idxs.append(list(range(st, en)))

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
        for idx, (sha, ts, _a, parents, subj, _d, _ch) in enumerate(commits)
        if idx == 0 or _PR_MERGE_RE.match(subj) or (pr_merges == 0 and len(parents) >= 2)
    ]
    if len(milestones) > 24:
        milestones = [milestones[0], *milestones[-23:]]

    running: Counter[str] = Counter()
    peak: Counter[str] = Counter()
    snaps: list[dict[str, int]] = []
    churn_snaps: list[dict[str, int]] = []
    for idxs in b_idxs:
        b_churn: Counter[str] = Counter()
        for ci in idxs:
            for grp, delta in commits[ci][5].items():
                running[grp] = max(0, running[grp] + delta)
                peak[grp] = max(peak[grp], running[grp])
            for grp, churn in commits[ci][6].items():
                b_churn[grp] += churn
        snaps.append(dict(running))
        churn_snaps.append(dict(b_churn))

    chosen_groups = [(gid, pk) for gid, pk in peak.most_common(8) if pk > 0]
    series: list[dict[str, Any]] = []
    delta_series: list[dict[str, Any]] = []
    for si, (gid, _pk) in enumerate(chosen_groups):
        gm = taxonomy.groups.get(gid, {})
        name = str(gm.get("label", gid))
        cl = str(gm.get("color", "#6d767e"))
        cd = _dark_color(cl, si)
        series.append(
            {
                "id": gid,
                "name": name,
                "colorLight": cl,
                "colorDark": cd,
                "values": [s.get(gid, 0) for s in snaps],
            }
        )
        delta_series.append(
            {
                "id": gid,
                "name": name,
                "colorLight": cl,
                "colorDark": cd,
                "values": [cs.get(gid, 0) for cs in churn_snaps],
            }
        )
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
                "deltaSeries": delta_series,
                "bucketCommits": bucket_commits,
            },
        },
        {p: (born[p], mod[p], f_cnt[p]) for p in f_cnt},
        meta,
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
    web_map: dict[str, list[int]] = defaultdict(list)
    for rel, fi in path_to_idx.items():
        if roles[rel] == "authored-source" and rel.lower().endswith((".js", ".css")):
            web_map[posixpath.basename(rel)].append(fi)
            if len(parts := rel.split("/")) >= 2:
                web_map["/".join(parts[-2:])].append(fi)

    def _resolve_web(ref: str) -> int | None:
        cleaned = ref.lstrip("/").removeprefix("assets/")
        cands = web_map.get(cleaned) or web_map.get(posixpath.basename(cleaned)) or []
        return next((ci for ci in cands if "/src/" in idx_to_path[ci]), cands[0]) if cands else None

    for rel, txt in texts.items():
        base, src_i, pkg_id = posixpath.basename(rel), path_to_idx[rel], file_to_pkg.get(rel, "")
        if base == "hatch_build.py" or (rel.endswith("_assets.py") and "typescript" in txt):
            if (
                ti := next(
                    (
                        path_to_idx[e]
                        for e in ("typescript/src/index.js", "typescript/src/vizdoc.js")
                        if e in path_to_idx
                    ),
                    None,
                )
            ) is not None:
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


def _build_contents_gz_b64(
    records: Sequence[fdu_graph.NativeFileRecord],
    texts: Mapping[str, str],
    roles: Mapping[str, str] | None = None,
    docs_catalog: Sequence[Mapping[str, Any]] | None = None,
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

    def _embed_sort_key(rec: fdu_graph.NativeFileRecord) -> tuple[int, int, int, int, str]:
        rel = rec.rel_path
        base = posixpath.basename(rel)
        role = role_map.get(rel, "authored-source")
        if ("/" not in rel and base not in LOCKFILE_NAMES) or (
            base in _MANIFEST_NAMES and role not in {"fixture", "generated-harness", "test"}
        ):
            return (0, 0, rel.count("/"), rec.bytes, rel)
        if rel in top_doc_rank:
            return (0, 1 + top_doc_rank[rel], rel.count("/"), rec.bytes, rel)
        prio = _EMBED_ROLE_PRIORITY.get(role, 4)
        return (prio, 0, rel.count("/"), rec.bytes, rel)

    ordered = sorted(records, key=_embed_sort_key)
    payload: dict[str, str] = {}
    used_bytes = 2  # JSON object braces "{}"
    for rec in ordered:
        rel, base = rec.rel_path, posixpath.basename(rec.rel_path)
        limit = MAX_LOCKFILE_EMBED_BYTES if base in LOCKFILE_NAMES else MAX_EMBED_BYTES
        if posixpath.splitext(base.lower())[1] in BINARY_EXTS or _is_secret_path(rel):
            continue
        is_priority_doc = rel in top_doc_rank
        if rec.bytes > limit and not is_priority_doc:
            continue
        if rec.bytes > limit:
            prefix_cap = max(1024, limit - 96)
            if (raw_txt := texts.get(rel)) is not None:
                prefix = raw_txt.encode("utf-8")[:prefix_cap].decode("utf-8", errors="ignore")
                if "\n" in prefix:
                    prefix = prefix.rsplit("\n", 1)[0]
                txt: str | None = prefix + "\n\n<!-- Truncated for offline dossier archive -->\n"
            else:
                txt = _read_text_prefix_safe(rec.path, max_bytes=prefix_cap)
        else:
            txt = texts.get(rel) if rel in texts else _read_text_safe(rec.path, max_bytes=limit)
        if txt is not None:
            entry_bytes = (
                len(json.dumps(rel, ensure_ascii=False).encode("utf-8"))
                + 1
                + len(json.dumps(txt, ensure_ascii=False).encode("utf-8"))
                + (1 if payload else 0)
            )
            if used_bytes + entry_bytes > MAX_EMBED_TOTAL_BYTES:
                continue
            payload[rel] = txt
            used_bytes += entry_bytes
    raw = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return base64.b64encode(gzip.compress(raw, compresslevel=6, mtime=0)).decode("ascii")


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
    repo_root: Path, *, overlay_path: Path | None = None, include_github: bool = False
) -> dict[str, Any]:
    """Extract a complete `vizz.dossier/1` JSON-serializable orientation dossier."""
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
    for rec in records:
        txt = ""
        if (
            posixpath.splitext(rec.rel_path.lower())[1] not in BINARY_EXTS
            and not _is_secret_path(rec.rel_path)
            and (loaded := _read_text_safe(rec.path)) is not None
        ):
            txt = texts[rec.rel_path] = loaded
        roles[rec.rel_path] = _classify_role(rec.rel_path, txt[:512])

    git_hist, file_git, git_meta = _collect_git_data(root, taxonomy)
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
        or _extract_lead(texts.get("README.md", ""), "README.md")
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
        fam = metabrowser_palette.classify_mb_family(rel, rec.file_type or "")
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
    if include_github and (gh := _fetch_github_meta(root, full_name)) is not None:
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

    seams = _build_seams(packages, files, code_edges, private_piercings, texts)
    docs_catalog = _build_docs_catalog(
        records, roles, texts, snapshot.metrics_by_path, doc_edges, packages
    )
    audit = _build_complexity_audit(packages, files, code_edges, private_piercings, texts)
    diagnostics = _build_diagnostics(kpis, packages, files, docs_catalog, audit, overlay, texts)
    annotations = _build_annotations(packages, files, docs_catalog, audit, kpis, overlay)

    return {
        "schema": SCHEMA_VERSION,
        "generatedAt": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "repo": repo_meta,
        "kpis": kpis,
        "languages": languages,
        "roles": roles_out,
        "gitHistory": git_hist,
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
        "fileContentsGzB64": _build_contents_gz_b64(records, texts, roles, docs_catalog),
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Extract a vizz.dossier/1 JSON orientation dossier."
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
    args = parser.parse_args(argv)
    dossier = extract_dossier(
        args.repo_path, overlay_path=args.overlay, include_github=bool(args.github)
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
