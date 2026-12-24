#!/usr/bin/env python3
"""Extract full-scale real fdu repository data (all active files, extracted symbols,
real categories code/data/doc/test, real git creation & modification timestamps & churn,
real Markdown document skeletons, real JSON/TOML/YAML data schema profiles,
Tarjan SCC / Bow-Tie shells, transitive watershed mass, and logical system boundaries)
plus a full-scale 210-file Lean 4 formalization repository."""

from __future__ import annotations

import json
import os
import random
import re
import subprocess
import sys
from collections import Counter, defaultdict, deque
from collections.abc import Mapping
from pathlib import Path
from typing import Any, TypedDict, cast

from vizz.metabrowser_palette import MB_FAMILIES, classify_mb_family

_GIT_ENV_STRIP: frozenset[str] = frozenset(
    {
        "GIT_DIR",
        "GIT_WORK_TREE",
        "GIT_INDEX_FILE",
        "GIT_COMMON_DIR",
        "GIT_OBJECT_DIRECTORY",
        "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    }
)


def sanitized_git_env(extra: Mapping[str, str] | None = None) -> dict[str, str]:
    """Return a copy of os.environ stripped of git-repo override variables and
    isolated from host system/global git configs."""
    env = {k: v for k, v in os.environ.items() if k not in _GIT_ENV_STRIP}
    env["GIT_CONFIG_NOSYSTEM"] = "1"
    env["GIT_CONFIG_GLOBAL"] = "/dev/null"
    if extra:
        env.update(extra)
    return env


HERE = Path(__file__).resolve().parent
FIXTURES = Path.cwd() / "fixtures"
REPO_ROOT = Path.cwd()

CODE_KIND_MAP = {
    "struct": 0,
    "enum": 0,
    "union": 0,
    "trait": 0,
    "interface": 0,
    "class": 0,
    "type_alias": 0,
    "impl": 1,
    "namespace": 1,
    "function": 2,
    "method": 2,
    "constructor": 2,
    "theorem": 2,
    "lemma": 2,
    "def": 2,
    "opaque": 2,
    "constant": 3,
    "axiom": 3,
    "field": 3,
}

DOC_TYPES = {"markdown", "text"}
DATA_TYPES = {"json", "jsonl", "yaml", "toml", "golden", "csv"}
CODE_TYPES = {
    "rust",
    "python",
    "typescript",
    "javascript",
    "c",
    "cpp",
    "shell",
    "html",
    "make",
    "swift",
    "lean",
}


def _categorize(file_type: str, is_test: bool, path: str) -> str:
    if is_test or "/tests/" in f"/{path}" or path.startswith("tests/") or "/test_" in path:
        return "test"
    if file_type in DOC_TYPES:
        return "doc"
    if file_type in DATA_TYPES:
        return "data"
    if file_type in CODE_TYPES:
        return "code"
    return "other"


def _resolve_contained_path(repo_root: Path, rel: str) -> Path | None:
    """Resolve a relative fixture path strictly inside repo_root, rejecting absolutes,
    parent traversal, NUL bytes, and symlinks anywhere along the path."""
    if not rel or "\x00" in rel:
        return None
    if rel.startswith(("/", "\\")) or (len(rel) >= 2 and rel[1] == ":"):
        return None
    rel_path = Path(rel)
    if rel_path.is_absolute():
        return None
    try:
        root_resolved = repo_root.resolve(strict=True)
    except OSError:
        return None
    cur = root_resolved
    for part in rel_path.parts:
        if part in ("", "."):
            continue
        if part == "..":
            return None
        cur = cur / part
        if cur.is_symlink():
            return None
    try:
        resolved = cur.resolve(strict=True)
    except OSError:
        return None
    if not resolved.is_relative_to(root_resolved):
        return None
    return resolved


def _collect_git_history(repo_root: Path = REPO_ROOT) -> dict[str, tuple[int, int, int]]:
    """Return {rel_path: (born_ts, mod_ts, commit_count)} from real git history."""
    git_prefix = [
        "git",
        "--no-pager",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.quotepath=false",
        "-c",
        "log.showSignature=false",
        "-c",
        "diff.external=",
        "-C",
        str(repo_root),
    ]
    env = sanitized_git_env()
    try:
        probe = subprocess.run(
            [*git_prefix, "rev-parse", "--show-prefix"],
            capture_output=True,
            text=True,
            timeout=15,
            env=env,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        print(f"warning: git history probe failed for {repo_root}: {exc}", file=sys.stderr)
        return {}
    if probe.returncode != 0:
        return {}
    prefix = probe.stdout.strip()

    try:
        out = subprocess.check_output(
            [
                *git_prefix,
                "log",
                "--no-show-signature",
                "--no-textconv",
                "--no-ext-diff",
                "--format=COMMIT %ct",
                "--name-only",
                "--",
                ".",
            ],
            text=True,
            stderr=subprocess.PIPE,
            timeout=15,
            env=env,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        print(f"warning: git history unavailable for {repo_root}: {exc}", file=sys.stderr)
        return {}

    born: dict[str, int] = {}
    mod: dict[str, int] = {}
    cnt: Counter[str] = Counter()
    cur_ts = 0
    for line in out.splitlines():
        if line.startswith("COMMIT "):
            try:
                cur_ts = int(line.split()[1])
            except (IndexError, ValueError):
                cur_ts = 0
        elif line.strip() and cur_ts:
            p = line.strip()
            if prefix and p.startswith(prefix):
                p = p[len(prefix) :]
            if not p:
                continue
            cnt[p] += 1
            if p not in mod or cur_ts > mod[p]:
                mod[p] = cur_ts
            if p not in born or cur_ts < born[p]:
                born[p] = cur_ts
    return {p: (born[p], mod[p], cnt[p]) for p in cnt}


def _clean_md_snippet(raw: str, limit: int = 58) -> str:
    s = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", raw.strip())
    s = s.replace("`", "").replace("**", "").replace("*", "")
    return s[:limit].strip()


def _extract_doc_skeleton(abs_path: Path, max_blocks: int = 54) -> list[list[int | str]] | None:
    """Extract real visual page rhythm from a Markdown/text file:
    [[blockType, lineStart, lineEnd, shortText], ...]
      0=H1, 1=H2, 2=H3, 3=paragraph, 4=codeFence, 5=table, 6=list, 7=image/diagram, 8=frontmatter
    """
    try:
        if not abs_path.is_file() or abs_path.stat().st_size > 650_000:
            return None
        lines = abs_path.read_text(encoding="utf-8", errors="ignore").splitlines()
    except OSError:
        return None
    if not lines:
        return None

    blocks: list[list[int | str]] = []
    start_idx = 1
    # Detect YAML frontmatter cleanly and capture important metadata keys for thumbnail header
    if lines[0].strip() == "---":
        fm_end = None
        fm_pairs: list[str] = []
        pri_keys = ("status", "verdict", "outcome", "date", "type", "bead", "regime")
        for j in range(1, min(len(lines), 80)):
            sj = lines[j].strip()
            if sj == "---":
                fm_end = j + 1
                break
            m = re.match(r"^([A-Za-z0-9_-]+):\s*(.+)$", sj)
            if m and m.group(1).lower() in pri_keys:
                val = m.group(2).strip().strip("'\"")[:22]
                if val:
                    fm_pairs.append(f"{m.group(1)}: {val}")
        if fm_end is not None:
            blocks.append([8, 1, fm_end, " · ".join(fm_pairs[:3]) or "frontmatter"])
            start_idx = fm_end + 1

    in_code = False
    code_start = start_idx
    code_lang = "code"
    para_start: int | None = None
    para_txt = ""
    table_start: int | None = None
    table_hdr = ""
    list_start: int | None = None
    list_txt = ""

    def flush_para(end_ln: int) -> None:
        nonlocal para_start, para_txt
        if para_start is not None:
            blocks.append([3, para_start, end_ln, para_txt])
            para_start = None
            para_txt = ""

    def flush_table(end_ln: int) -> None:
        nonlocal table_start, table_hdr
        if table_start is not None:
            blocks.append([5, table_start, end_ln, table_hdr or "table"])
            table_start = None
            table_hdr = ""

    def flush_list(end_ln: int) -> None:
        nonlocal list_start, list_txt
        if list_start is not None:
            blocks.append([6, list_start, end_ln, list_txt or "list"])
            list_start = None
            list_txt = ""

    for idx in range(start_idx, len(lines) + 1):
        s = lines[idx - 1].strip()
        if s.startswith("```"):
            flush_para(idx - 1)
            flush_table(idx - 1)
            flush_list(idx - 1)
            if not in_code:
                in_code = True
                code_start = idx
                code_lang = s[3:18].strip().lower() or "code"
            else:
                in_code = False
                if code_lang == "mermaid":
                    blocks.append([7, code_start, idx, "mermaid diagram"])
                else:
                    blocks.append([4, code_start, idx, code_lang])
            continue
        if in_code:
            continue
        if not s or (s.startswith("<!--") and s.endswith("-->")):
            flush_para(idx - 1)
            flush_table(idx - 1)
            flush_list(idx - 1)
            continue
        if s.startswith("!["):
            flush_para(idx - 1)
            flush_table(idx - 1)
            flush_list(idx - 1)
            m_img = re.match(r"!\[([^\]]*)\]", s)
            blocks.append(
                [7, idx, idx, m_img.group(1)[:42] if m_img and m_img.group(1) else "image"]
            )
        elif s.startswith("# "):
            flush_para(idx - 1)
            flush_table(idx - 1)
            flush_list(idx - 1)
            blocks.append([0, idx, idx, _clean_md_snippet(s[2:], 52)])
        elif s.startswith("## "):
            flush_para(idx - 1)
            flush_table(idx - 1)
            flush_list(idx - 1)
            blocks.append([1, idx, idx, _clean_md_snippet(s[3:], 52)])
        elif s.startswith("### "):
            flush_para(idx - 1)
            flush_table(idx - 1)
            flush_list(idx - 1)
            blocks.append([2, idx, idx, _clean_md_snippet(s[4:], 52)])
        elif s.startswith("|") and "|" in s[1:]:
            flush_para(idx - 1)
            flush_list(idx - 1)
            if table_start is None:
                table_start = idx
                cells = [c.strip() for c in s.strip("|").split("|") if c.strip()]
                table_hdr = " | ".join(cells[:4])[:56]
        elif s.startswith(("- ", "* ", "1. ", "2. ")):
            flush_para(idx - 1)
            flush_table(idx - 1)
            if list_start is None:
                list_start = idx
                list_txt = _clean_md_snippet(re.sub(r"^([-*]|\d+\.)\s+", "", s), 56)
        else:
            flush_table(idx - 1)
            flush_list(idx - 1)
            if para_start is None:
                para_start = idx
                para_txt = _clean_md_snippet(s, 58)

    n_ln = len(lines)
    flush_para(n_ln)
    flush_table(n_ln)
    flush_list(n_ln)
    if in_code:
        blocks.append([7 if code_lang == "mermaid" else 4, code_start, n_ln, code_lang])

    if len(blocks) > max_blocks:
        # Preserve frontmatter + H1/H2 headings + tables/images and evenly sample prose blocks
        pri = [b for b in blocks if b[0] in (0, 1, 8)]
        rest = [b for b in blocks if b[0] not in (0, 1, 8)]
        keep_pri = pri[:24]
        budget = max(12, max_blocks - len(keep_pri))
        step = max(1, len(rest) // budget)
        blocks = sorted(keep_pri + rest[::step][:budget], key=lambda b: int(b[1]))
    return blocks


def _extract_data_skeleton(abs_path: Path, ft: str) -> dict[str, Any] | None:
    """Extract real structural schema mnemonic for JSON / JSONL / TOML / YAML data files."""
    try:
        if not abs_path.is_file() or abs_path.stat().st_size > 400_000:
            return None
        txt = abs_path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return None
    lines = txt.splitlines()
    if ft == "json":
        try:
            obj: Any = json.loads(txt)
            if isinstance(obj, dict):
                obj_dict = cast("dict[Any, Any]", obj)
                keys = list(obj_dict.keys())[:10]
                arr_len = max(
                    (len(cast("list[Any]", v)) for v in obj_dict.values() if isinstance(v, list)),
                    default=0,
                )
                return {
                    "t": "json-obj",
                    "k": [str(k)[:22] for k in keys],
                    "n": len(obj_dict),
                    "r": arr_len or len(lines),
                }
            if isinstance(obj, list):
                obj_list = cast("list[Any]", obj)
                sample_keys: list[Any] = (
                    list(cast("dict[Any, Any]", obj_list[0]).keys())[:8]
                    if obj_list and isinstance(obj_list[0], dict)
                    else []
                )
                return {
                    "t": "json-arr",
                    "k": [str(k)[:22] for k in sample_keys],
                    "n": len(obj_list),
                    "r": len(obj_list),
                }
        except ValueError:
            pass
    if ft == "jsonl":
        jsonl_keys: list[Any] = []
        for ln in lines[:3]:
            try:
                parsed: Any = json.loads(ln)
                if isinstance(parsed, dict):
                    jsonl_keys = list(cast("dict[Any, Any]", parsed).keys())[:8]
                    break
            except ValueError:
                pass
        return {
            "t": "jsonl",
            "k": [str(k)[:22] for k in jsonl_keys],
            "n": len(lines),
            "r": len(lines),
        }
    if ft == "toml":
        secs = [m.group(1)[:22] for ln in lines for m in [re.match(r"^\s*\[+([^\]]+)\]+", ln)] if m]
        return {"t": "toml", "k": secs[:10], "n": len(secs), "r": len(lines)}
    if ft == "yaml":
        yaml_keys = [
            m.group(1)[:22] for ln in lines for m in [re.match(r"^([A-Za-z0-9_-]+):", ln)] if m
        ]
        return {"t": "yaml", "k": yaml_keys[:10], "n": len(yaml_keys), "r": len(lines)}
    return {"t": ft, "k": [], "n": 0, "r": len(lines)}


def _extract_doc_lead(abs_path: Path) -> str | None:
    """Extract the first real prose sentence (<=140 chars) from a Markdown/text file,
    skipping YAML frontmatter and headings, for higher-fidelity Level 2 thumbnails."""
    try:
        if not abs_path.is_file() or abs_path.stat().st_size > 650_000:
            return None
        lines = abs_path.read_text(encoding="utf-8", errors="ignore").splitlines()[:80]
    except OSError:
        return None
    in_fm = False
    in_code = False
    buf: list[str] = []
    for idx, raw in enumerate(lines):
        s = raw.strip()
        if idx == 0 and s == "---":
            in_fm = True
            continue
        if in_fm:
            if s == "---":
                in_fm = False
            continue
        if s.startswith("```"):
            in_code = not in_code
            continue
        if in_code:
            continue
        if not s:
            if buf:
                break
            continue
        if s.startswith(("#", "|", "<!--", ">", "![", "---")):
            if buf:
                break
            continue
        # Strip light Markdown links/backticks for crisp miniature rendering
        clean = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", s)
        clean = clean.replace("`", "").replace("**", "").replace("*", "")
        buf.append(clean)
        if sum(len(x) for x in buf) >= 135:
            break
    text = " ".join(buf).strip()
    return text[:140] if text else None


TEXT_ARCHIVE_TYPES = DOC_TYPES | DATA_TYPES | CODE_TYPES | {"css", "xml", "sql", "other"}
FULL_FILE_MAX_BYTES = 650_000
HUGE_FILE_PREFIX_BYTES = 200_000


def _read_full_text_for_archive(abs_path: Path, ft: str, cat: str) -> str | None:
    """Read complete UTF-8 text of a repository file for the gzipped full-content archive.

    Files <= 650 KiB (which includes 100% of Markdown docs, Rust crates including scan.rs
    and index.rs, Python/JS/TS scripts, and TOML/YAML configs) are embedded completely.
    Larger generated artifacts (> 650 KiB) include a clean 200 KiB line-aligned prefix.
    """
    if not abs_path.is_file():
        return None
    if ft not in TEXT_ARCHIVE_TYPES and cat not in ("doc", "code", "test", "data"):
        return None
    try:
        sz = abs_path.stat().st_size
        if sz == 0:
            return ""
        # Skip binary files cleanly by checking the first 2 KiB for NUL bytes
        with abs_path.open("rb") as fh:
            head = fh.read(2048)
            if b"\x00" in head:
                return None
            if sz <= FULL_FILE_MAX_BYTES:
                rest = fh.read()
                return (head + rest).decode("utf-8", errors="replace")
            rest = fh.read(max(0, HUGE_FILE_PREFIX_BYTES - len(head)))
            chunk = (head + rest).decode("utf-8", errors="replace")
            # Cut cleanly at last newline
            nl = chunk.rfind("\n")
            if nl > 0:
                chunk = chunk[:nl]
            return (
                f"{chunk}\n\n"
                f"── Truncated at {HUGE_FILE_PREFIX_BYTES // 1024} KiB of "
                f"{sz / 1024:,.1f} KiB large artifact ──"
            )
    except OSError:
        return None


def _synthesize_lean_full_text(f: dict[str, Any]) -> str:
    """Generate a rich, readable full Lean 4 module, blueprint chapter, or config file
    for the synthetic 210-file Lean 4 formalization dataset."""
    if f["cat"] == "doc" and f.get("doc"):
        out = [f"# {f['n'].replace('.md', '').replace('-', ' ').title()}", ""]
        out.append(
            f"Blueprint chapter covering `{f['p']}` ({f['loc']:,} lines, "
            f"in-degree {f['in']}, out-degree {f['out']})."
        )
        out.append("")
        for bt, l0, l1, txt in f["doc"]:
            if bt == 0:
                out.append(f"# {txt or f['n']}")
                out.append("")
            elif bt == 1:
                out.append(f"## {txt or 'Section'}")
                out.append("")
                out.append(
                    f"Formalizes the quantitative estimates and dependency obligations for "
                    f"**{txt or 'this section'}** (lines {l0}\u2013{l1}), linking upstream Mathlib "
                    f"measure theory primitives to the Carleson theorem proof frontier."
                )
                out.append("")
            elif bt == 2:
                out.append(f"### {txt or 'Detail'}")
                out.append("")
                out.append(
                    f"Proof note and lemma dependency checklist for `{txt or 'subsection'}`."
                )
                out.append("")
            elif bt == 4:
                out.append("```lean")
                out.append(f"-- Excerpt from {f['p']} (lines {l0}\u2013{l1})")
                out.append("theorem blueprint_step : True := by trivial")
                out.append("```")
                out.append("")
            elif bt == 5:
                out.append("| Statement | Lean Declaration | Status |")
                out.append("| --- | --- | --- |")
                out.append(f"| Main estimate | `{f['g']}.main_bound` | proved |")
                out.append(f"| Frontier link | `{f['g']}.frontier_step` | active |")
                out.append("")
        return "\n".join(out)

    if f["cat"] == "data" and f.get("dat"):
        keys = f["dat"].get("k") or ["name", "version", "dependencies"]
        if f["ft"] == "toml":
            lines = [f"# {f['p']} — Lake package manifest", ""]
            for k in keys:
                lines.extend([f"[{k}]", f'name = "{k}"', 'rev = "main"', ""])
            return "\n".join(lines)
        obj = {k: f"<{f['ft']}-entry:{idx + 1}>" for idx, k in enumerate(keys)}
        return json.dumps(
            {"file": f["p"], "rows": f["dat"].get("r", f["loc"]), "schema": obj}, indent=2
        )

    stem = f["n"].replace(".lean", "")
    lines = [
        "/-!",
        f"# {f['g']}.{stem}",
        "",
        f"Lean 4 formalization module (`{f['p']}` · {f['loc']:,} LOC · {f['sc']} declarations).",
        f"Subsystem: `{f['g']}` · Stratum: `L{f['l']}` · Status: `{f['st']}`.",
        "-/",
        "",
        "import Mathlib.MeasureTheory.Integral.Bochner",
        "import Mathlib.Analysis.Normed.Group.Basic",
        "",
        f"namespace {f['g']}.{stem}",
        "",
    ]
    syms_list: list[Any] = f.get("syms") or []
    for sym in syms_list:
        code, l0, l1, dname = sym[0], sym[1], sym[2], sym[3]
        if code == 5:
            lines.extend([f"-- Line {l0}", f"axiom {dname} : Prop", ""])
        elif code == 4:
            lines.extend(
                [
                    f"/-- Open proof obligation (`sorryAx` frontier at lines {l0}\u2013{l1}). -/",
                    f"theorem {dname} (X : Type*) [MetricSpace X] : True := by",
                    "  sorry -- open proof obligation blocking downstream Carleson theorems",
                    "",
                ]
            )
        elif code == 3:
            lines.extend(
                [
                    f"/-- Proved main theorem (lines {l0}\u2013{l1}). -/",
                    f"theorem {dname} (X : Type*) [MetricSpace X] [MeasureSpace X] :",
                    "    ∀ x : X, x = x := by",
                    "  intro x",
                    "  rfl",
                    "",
                ]
            )
        elif code == 0:
            lines.extend(
                [
                    f"structure {dname} (X : Type*) [MetricSpace X] where",
                    "  scale : \u2124",
                    "  center : X",
                    "",
                ]
            )
        elif code == 1:
            lines.extend([f"instance {dname} : Nonempty \u2115 := ⟨0⟩", ""])
        else:
            lines.extend(
                [
                    f"lemma {dname} (n : \u2115) : n ≤ n := by",
                    "  exact le_rfl",
                    "",
                ]
            )
    lines.append(f"end {f['g']}.{stem}")
    return "\n".join(lines)


def build_content_archive(
    datasets: dict[str, Any],
    *,
    repo_root: Path = REPO_ROOT,
) -> dict[str, str]:
    """Build a single deduplicated {content_key: full_text} map for lazy gzip decompression
    in the standalone offline atlas HTML."""
    archive: dict[str, str] = {}
    for ds_key in ("fdu_full", "fdu_crates"):
        ds = datasets.get(ds_key)
        if not ds:
            continue
        for f in ds.get("files", []):
            ck = f.get("ck") or f["p"]
            if ck in archive:
                continue
            abs_p = _resolve_contained_path(repo_root, ck)
            if abs_p is None:
                continue
            txt = _read_full_text_for_archive(abs_p, f.get("ft", ""), f.get("cat", ""))
            if txt is not None:
                archive[ck] = txt

    lean_ds = datasets.get("lean_full")
    if lean_ds:
        for f in lean_ds.get("files", []):
            ck = f.get("ck") or f"lean:{f['p']}"
            if ck not in archive:
                archive[ck] = _synthesize_lean_full_text(f)
    return archive


def _classify_fdu_subsystem(path: str, is_crates_only: bool) -> str:
    p = path[len("crates/") :] if path.startswith("crates/") else path
    if p.startswith("fdu-core/src/query/"):
        return "core/query"
    if p.startswith("fdu-core/src/content/"):
        return "core/content"
    if p.startswith("fdu-core/src/opened/"):
        return "core/opened"
    if any(
        p.startswith(x)
        for x in (
            "fdu-core/src/scan/",
            "fdu-core/src/classify/",
            "fdu-core/src/emit/",
            "fdu-core/src/counters/",
            "fdu-core/src/control/",
            "fdu-core/src/watch/",
            "fdu-core/src/report_format/",
        )
    ):
        return "core/pipeline"
    if p.startswith("fdu-core/src/"):
        return "core/engine"
    if p.startswith("fdu-core/"):
        return "core/tests"
    if p.startswith("fdu/"):
        return "fdu-cli"
    if p.startswith("fdu-py/"):
        return "fdu-py"
    if is_crates_only:
        return "core/engine"
    if path.startswith("tests/"):
        return "tests"
    if path.startswith("scripts/"):
        return "scripts"
    if path.startswith("packages/"):
        return "packages"
    if path.startswith("explorations/"):
        return "explorations"
    if path.startswith("docs/"):
        return "docs"
    return "root"


class _TopoResult(TypedDict):
    layers: list[int]
    inCycle: list[int]
    shells: list[str]
    hops: list[int]
    wsInCnt: list[int]
    wsInLoc: list[int]
    wsOutCnt: list[int]
    cycleEdgeCount: int
    nucleusCount: int


def _tarjan_bowtie_watershed(
    n_count: int,
    edges: list[dict[str, Any]],
    locs: list[int],
    is_dag: bool,
) -> _TopoResult:
    if n_count == 0:
        return {
            "layers": [],
            "inCycle": [],
            "shells": [],
            "hops": [],
            "wsInCnt": [],
            "wsInLoc": [],
            "wsOutCnt": [],
            "cycleEdgeCount": 0,
            "nucleusCount": 0,
        }

    out_adj: list[list[int]] = [[] for _ in range(n_count)]
    in_adj: list[list[int]] = [[] for _ in range(n_count)]
    for e in edges:
        u: int = e["f"]
        v: int = e["t"]
        if u != v:
            out_adj[u].append(v)
            in_adj[v].append(u)

    idx_counter = 0
    indices = [-1] * n_count
    lowlink = [0] * n_count
    on_stack = [False] * n_count
    tarjan_stack: list[int] = []
    sccs: list[list[int]] = []

    for start in range(n_count):
        if indices[start] != -1:
            continue
        call_stack: list[tuple[int, int]] = [(start, 0)]
        indices[start] = lowlink[start] = idx_counter
        idx_counter += 1
        tarjan_stack.append(start)
        on_stack[start] = True
        while call_stack:
            v, ei = call_stack[-1]
            if ei < len(out_adj[v]):
                call_stack[-1] = (v, ei + 1)
                w = out_adj[v][ei]
                if indices[w] == -1:
                    indices[w] = lowlink[w] = idx_counter
                    idx_counter += 1
                    tarjan_stack.append(w)
                    on_stack[w] = True
                    call_stack.append((w, 0))
                elif on_stack[w] and indices[w] < lowlink[v]:
                    lowlink[v] = indices[w]
            else:
                call_stack.pop()
                if call_stack:
                    pv = call_stack[-1][0]
                    if lowlink[v] < lowlink[pv]:
                        lowlink[pv] = lowlink[v]
                if lowlink[v] == indices[v]:
                    comp: list[int] = []
                    while True:
                        w = tarjan_stack.pop()
                        on_stack[w] = False
                        comp.append(w)
                        if w == v:
                            break
                    sccs.append(comp)

    scc_of = [0] * n_count
    scc_size = [len(c) for c in sccs]
    for cid, comp in enumerate(sccs):
        for u in comp:
            scc_of[u] = cid

    n_scc = len(sccs)
    comp_out: list[set[int]] = [set() for _ in range(n_scc)]
    comp_in: list[set[int]] = [set() for _ in range(n_scc)]
    cycle_edge_count = 0
    for e in edges:
        cu = scc_of[int(e["f"])]
        cv = scc_of[int(e["t"])]
        if cu == cv:
            e["cyc"] = 1 if scc_size[cu] > 1 else 0
            if e["cyc"]:
                cycle_edge_count += 1
        else:
            e["cyc"] = 0
            comp_out[cu].add(cv)
            comp_in[cv].add(cu)

    comp_layer = [-1] * n_scc
    indeg_out = [len(comp_out[c]) for c in range(n_scc)]
    q = deque([c for c in range(n_scc) if indeg_out[c] == 0])
    topo_order: list[int] = []
    for c in q:
        comp_layer[c] = 0
    while q:
        c = q.popleft()
        topo_order.append(c)
        for p in comp_in[c]:
            if comp_layer[p] < comp_layer[c] + 1:
                comp_layer[p] = comp_layer[c] + 1
            indeg_out[p] -= 1
            if indeg_out[p] == 0:
                q.append(p)
    for c in range(n_scc):
        if comp_layer[c] < 0:
            comp_layer[c] = 0

    comp_loc = [sum(locs[u] for u in comp) for comp in sccs]
    comp_cnt = [len(comp) for comp in sccs]

    drain_sets: list[set[int]] = [{c} for c in range(n_scc)]
    for c in reversed(topo_order):
        for dep in comp_out[c]:
            drain_sets[dep].update(drain_sets[c])

    prereq_sets: list[set[int]] = [{c} for c in range(n_scc)]
    for c in topo_order:
        for parent in comp_in[c]:
            prereq_sets[parent].update(prereq_sets[c])

    ws_in_cnt = [sum(comp_cnt[x] for x in drain_sets[scc_of[u]]) - 1 for u in range(n_count)]
    ws_in_loc = [sum(comp_loc[x] for x in drain_sets[scc_of[u]]) for u in range(n_count)]
    ws_out_cnt = [sum(comp_cnt[x] for x in prereq_sets[scc_of[u]]) - 1 for u in range(n_count)]

    nucleus: set[int] = set()
    if not is_dag:
        biggest_cid = max(range(n_scc), key=lambda c: scc_size[c])
        if scc_size[biggest_cid] >= 4:
            nucleus.update(sccs[biggest_cid])
        else:
            nucleus.update(
                sorted(
                    range(n_count), key=lambda u: ws_in_cnt[u] + len(in_adj[u]) * 3, reverse=True
                )[:16]
            )
    else:
        scored = sorted(
            range(n_count), key=lambda u: (ws_in_cnt[u] + 1) * (ws_out_cnt[u] + 1), reverse=True
        )
        nucleus.update(scored[: max(18, n_count // 10)])

    def bfs_hops(adj_list: list[list[int]]) -> dict[int, int]:
        dist: dict[int, int] = {}
        bq: deque[int] = deque()
        for u in nucleus:
            for nb in adj_list[u]:
                if nb not in nucleus and nb not in dist:
                    dist[nb] = 1
                    bq.append(nb)
        while bq:
            u = bq.popleft()
            for nb in adj_list[u]:
                if nb not in nucleus and nb not in dist:
                    dist[nb] = dist[u] + 1
                    bq.append(nb)
        return dist

    west_hop = bfs_hops(in_adj)
    east_hop = bfs_hops(out_adj)

    shells: list[str] = []
    hops: list[int] = []
    for u in range(n_count):
        if u in nucleus:
            shells.append("nucleus")
            hops.append(0)
        elif u in west_hop and u not in east_hop:
            shells.append("west")
            hops.append(west_hop[u])
        elif u in east_hop and u not in west_hop:
            shells.append("east")
            hops.append(east_hop[u])
        elif u in west_hop and u in east_hop:
            shells.append("west" if west_hop[u] <= east_hop[u] else "east")
            hops.append(min(west_hop[u], east_hop[u]))
        elif len(in_adj[u]) > 0 or len(out_adj[u]) > 0:
            shells.append("tendril")
            hops.append(2)
        else:
            shells.append("satellite")
            hops.append(3)

    return {
        "layers": [comp_layer[scc_of[u]] for u in range(n_count)],
        "inCycle": [1 if scc_size[scc_of[u]] > 1 else 0 for u in range(n_count)],
        "shells": shells,
        "hops": hops,
        "wsInCnt": ws_in_cnt,
        "wsInLoc": ws_in_loc,
        "wsOutCnt": ws_out_cnt,
        "cycleEdgeCount": cycle_edge_count,
        "nucleusCount": len(nucleus),
    }


def build_fdu_real_dataset(
    fixture_name: str,
    ds_id: str,
    title_prefix: str,
    is_crates_only: bool,
    git_hist: dict[str, tuple[int, int, int]],
    *,
    fixtures_dir: Path = FIXTURES,
    repo_root: Path = REPO_ROOT,
) -> dict[str, Any]:
    doc: dict[str, Any] = json.loads((fixtures_dir / fixture_name).read_text(encoding="utf-8"))
    nodes: list[dict[str, Any]] = doc["nodes"]
    raw_edges: list[dict[str, Any]] = doc["edges"]

    by_key = {n["key"]: n for n in nodes}
    file_nodes = [n for n in nodes if n["kind"] == "file"]

    syms_by_file: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for n in nodes:
        if n["kind"] == "entity" and n.get("file"):
            syms_by_file[n["file"]].append(n)
    for flist in syms_by_file.values():
        flist.sort(key=lambda s: ((s.get("lines") or [0])[0], s.get("name", "")))

    sub_meta = {
        "core/engine": {
            "label": "fdu-core/engine",
            "color": "#db7837",
            "tier": 2,
            "zone": "engine",
            "desc": "Core scan, index, opened state & engine contract",
        },
        "core/query": {
            "label": "fdu-core/query",
            "color": "#cc5121",
            "tier": 3,
            "zone": "engine",
            "desc": "Query request, selection, report & status",
        },
        "core/content": {
            "label": "fdu-core/content",
            "color": "#00999c",
            "tier": 1,
            "zone": "engine",
            "desc": "SLOC/markdown analysis, admission & sidecar cache",
        },
        "core/opened": {
            "label": "fdu-core/opened",
            "color": "#00a1ca",
            "tier": 2,
            "zone": "engine",
            "desc": "Progressive opened-root journal & paging",
        },
        "core/pipeline": {
            "label": "fdu-core/pipeline",
            "color": "#8367f2",
            "tier": 0,
            "zone": "engine",
            "desc": "Platform scanners, classifier, emitters & counters",
        },
        "core/tests": {
            "label": "fdu-core/tests",
            "color": "#9b5bb7",
            "tier": 4,
            "zone": "verify",
            "desc": "Integration tests, goldens & perf probes",
        },
        "fdu-cli": {
            "label": "fdu-cli",
            "color": "#467ced",
            "tier": 4,
            "zone": "surfaces",
            "desc": "Rust CLI presenter, progress & HTML delivery",
        },
        "fdu-py": {
            "label": "fdu-py",
            "color": "#0285d5",
            "tier": 4,
            "zone": "surfaces",
            "desc": "PyO3 Rust extension & typed Python package",
        },
        "tests": {
            "label": "tests/",
            "color": "#9055ce",
            "tier": 5,
            "zone": "verify",
            "desc": "End-to-end parity, release & fixture test suites",
        },
        "scripts": {
            "label": "scripts/",
            "color": "#5ab000",
            "tier": 4,
            "zone": "verify",
            "desc": "Supply-chain, build, QA & release automation",
        },
        "packages": {
            "label": "packages/",
            "color": "#cda600",
            "tier": 3,
            "zone": "surfaces",
            "desc": "Supporting TS/JS packages & CLI animation tools",
        },
        "explorations": {
            "label": "explorations/",
            "color": "#7574ee",
            "tier": 3,
            "zone": "evidence",
            "desc": "Benchmarks, replay probes & visualization prototypes",
        },
        "docs": {
            "label": "docs/",
            "color": "#0070b6",
            "tier": 5,
            "zone": "docs",
            "desc": "Architecture guides, specs, perf reports & evidence",
        },
        "root": {
            "label": "(repo root)",
            "color": "#6d767e",
            "tier": 5,
            "zone": "docs",
            "desc": "Top-level workspace manifests, Makefile & policies",
        },
    }

    zones = {
        "engine": {
            "label": "Engine Core (fdu-core)",
            "color": "#db7837",
            "rank": 0,
            "desc": "Pure Rust scanning, indexing, query & content analysis",
        },
        "surfaces": {
            "label": "Public Surfaces (CLI · Py · TS)",
            "color": "#0285d5",
            "rank": 1,
            "desc": "Thin presenters over the engine contract",
        },
        "verify": {
            "label": "Verification & Release Gates",
            "color": "#9055ce",
            "rank": 2,
            "desc": "Golden parity tests, integration suites & CI checks",
        },
        "evidence": {
            "label": "Benchmarks & Explorations",
            "color": "#7574ee",
            "rank": 3,
            "desc": "Paired perf harnesses, replay tools & viz prototypes",
        },
        "docs": {
            "label": "Architecture Docs & Evidence",
            "color": "#0070b6",
            "rank": 4,
            "desc": "Design principles, runbooks, specs & experiment data",
        },
    }

    file_nodes.sort(
        key=lambda n: (
            _classify_fdu_subsystem(n.get("path", ""), is_crates_only),
            n.get("path", ""),
        )
    )
    file_idx = {n["key"]: i for i, n in enumerate(file_nodes)}

    def owner_file_idx(key: str) -> int | None:
        if key in file_idx:
            return file_idx[key]
        n = by_key.get(key)
        if n and n.get("file") in file_idx:
            return file_idx[n["file"]]
        return None

    pair_w: Counter[tuple[int, int]] = Counter()
    pair_k: dict[tuple[int, int], Counter[str]] = defaultdict(Counter)
    for e in raw_edges:
        if e.get("resolution") != "resolved":
            continue
        ui, vi = owner_file_idx(e["from"]), owner_file_idx(e["to"])
        if ui is not None and vi is not None and ui != vi:
            w = int(e.get("count", 1) or 1)
            pair_w[(ui, vi)] += w
            pair_k[(ui, vi)][e.get("kind", "imports")] += w

    edges_out: list[dict[str, Any]] = []
    in_deg = [0] * len(file_nodes)
    out_deg = [0] * len(file_nodes)
    for (u, v), w in pair_w.items():
        pk = pair_k[(u, v)].most_common(1)[0][0]
        site = 0 if pk in ("uses_type", "implements", "extends") else 1
        edges_out.append({"f": u, "t": v, "w": w, "k": pk, "s": site, "cyc": 0})
        out_deg[u] += 1
        in_deg[v] += 1

    locs = [max(1, int(n.get("metrics", {}).get("code_lines", 0) or 0)) for n in file_nodes]
    topo = _tarjan_bowtie_watershed(len(file_nodes), edges_out, locs, is_dag=False)

    # Resolve real git timestamps & normalize to [0, 1] for timeline playback!
    core_prefix = ""
    if is_crates_only:
        if (repo_root / "crates").is_dir():
            core_prefix = "crates/"
        elif (repo_root / "src").is_dir():
            core_prefix = "src/"

    all_ts: list[int] = []
    raw_hist: list[tuple[int, int, int] | None] = []
    for fn in file_nodes:
        rel = fn.get("path", "")
        git_key = f"{core_prefix}{rel}" if core_prefix and not rel.startswith(core_prefix) else rel
        hrec = git_hist.get(git_key) or git_hist.get(rel)
        raw_hist.append(hrec)
        if hrec:
            all_ts.append(hrec[0])
            all_ts.append(hrec[1])
    min_ts = min(all_ts) if all_ts else 1
    max_ts = max(all_ts) if all_ts else 2
    span_ts = max(1, max_ts - min_ts)

    # Pick rich visual mnemonics for code files, ALL Markdown/text docs, and ALL data files
    syms_len = [len(syms_by_file.get(n["key"], [])) for n in file_nodes]
    code_detail = set(
        sorted(
            range(len(file_nodes)),
            key=lambda i: (syms_len[i] > 0, in_deg[i] + out_deg[i], syms_len[i], locs[i]),
            reverse=True,
        )[:220]
    )
    doc_detail = {
        i
        for i, n in enumerate(file_nodes)
        if (n.get("classification", {}).get("file_type") in DOC_TYPES)
    }
    data_detail = {
        i
        for i, n in enumerate(file_nodes)
        if (n.get("classification", {}).get("file_type") in DATA_TYPES)
    }

    files_out: list[dict[str, Any]] = []
    used_subs: set[str] = set()
    used_fams: set[str] = set()
    cat_counts: Counter[str] = Counter()
    total_syms = 0

    for i, fn in enumerate(file_nodes):
        rel = fn.get("path", fn["name"])
        sub = _classify_fdu_subsystem(rel, is_crates_only)
        used_subs.add(sub)
        ft = fn.get("classification", {}).get("file_type") or "other"
        fam = classify_mb_family(rel, ft)
        used_fams.add(fam)
        is_test = bool(fn.get("classification", {}).get("is_test"))
        cat = _categorize(ft, is_test, rel)
        cat_counts[cat] += 1

        flist = syms_by_file.get(fn["key"], [])
        total_syms += len(flist)

        kc = [0, 0, 0, 0, 0]
        max_line = max(locs[i], max(((s.get("lines") or [1, 1])[-1] for s in flist), default=1), 1)
        bins = [-1] * 20
        bin_pri = [0] * 20
        PRI = {0: 5, 4: 4, 1: 3, 3: 2, 2: 1}
        for s in flist:
            sname = s.get("name", "")
            ek = s.get("entity_kind", "function")
            code = (
                4
                if (sname.startswith("test_") or sname.startswith("Test"))
                else CODE_KIND_MAP.get(ek, 2)
            )
            kc[code] += 1
            ln = (s.get("lines") or [1])[0]
            bi = min(19, max(0, int(((ln - 1) / max_line) * 20)))
            if PRI[code] >= bin_pri[bi]:
                bins[bi] = code
                bin_pri[bi] = PRI[code]

        hrec = raw_hist[i]
        born_ts, mod_ts, commits = hrec if hrec else (min_ts + int(span_ts * 0.5), max_ts, 1)
        born_norm = round((born_ts - min_ts) / span_ts, 4)
        mod_norm = round((mod_ts - min_ts) / span_ts, 4)

        rec: dict[str, Any] = {
            "i": i,
            "n": fn["name"],
            "p": rel,
            "g": sub,
            "z": sub_meta[sub]["zone"],
            "cat": cat,
            "ft": ft,
            "fam": fam,
            "loc": locs[i],
            "b": int(fn.get("bytes", 0) or 0),
            "sc": len(flist),
            "kc": kc,
            "bar": bins,
            "in": in_deg[i],
            "out": out_deg[i],
            "l": topo["layers"][i],
            "cyc": topo["inCycle"][i],
            "sh": topo["shells"][i],
            "hp": topo["hops"][i],
            "wsi": topo["wsInCnt"][i],
            "wsl": topo["wsInLoc"][i],
            "wso": topo["wsOutCnt"][i],
            "st": "hotspot" if (commits >= 25 or locs[i] >= 3500 or in_deg[i] >= 25) else "normal",
            "ax": 0,
            "bt": born_norm,
            "mt": mod_norm,
            "cm": commits,
        }

        canonical_rel = (
            f"{core_prefix}{rel}" if core_prefix and not rel.startswith(core_prefix) else rel
        )
        if canonical_rel != rel:
            rec["ck"] = canonical_rel
        abs_p = _resolve_contained_path(repo_root, canonical_rel)
        if i in code_detail and flist:
            step = max(1, len(flist) // 95)
            rec["syms"] = [
                [
                    4
                    if s.get("name", "").startswith("test_")
                    else CODE_KIND_MAP.get(s.get("entity_kind", "function"), 2),
                    (s.get("lines") or [1])[0],
                    (s.get("lines") or [1, 1])[-1],
                    s.get("name", ""),
                ]
                for s in flist[::step][:100]
            ]
        elif i in doc_detail and abs_p is not None:
            dsk = _extract_doc_skeleton(abs_p)
            if dsk:
                rec["doc"] = dsk
            lead = _extract_doc_lead(abs_p)
            if lead:
                rec["lead"] = lead
        elif i in data_detail and abs_p is not None:
            dat = _extract_data_skeleton(abs_p, ft)
            if dat:
                rec["dat"] = dat

        files_out.append(rec)

    active_subs = {k: v for k, v in sub_meta.items() if k in used_subs}
    fam_counts = Counter(f["fam"] for f in files_out)
    fam_locs: Counter[str] = Counter()
    for f in files_out:
        fam_locs[f["fam"]] += f["loc"]
    top_types = [
        {"fam": fid, "count": cnt, "loc": fam_locs[fid]} for fid, cnt in fam_counts.most_common(12)
    ]
    ft_palette = {fid: MB_FAMILIES.get(fid, MB_FAMILIES["other"]) for fid in sorted(used_fams)}
    title = f"{title_prefix} ({len(files_out):,} Real Files · {total_syms:,} Symbols · Real Git History)"
    return {
        "id": ds_id,
        "title": title,
        "isDag": False,
        "timeSpan": {"minTs": min_ts, "maxTs": max_ts},
        "kindLabels": ["Type / Struct / Trait", "Impl / Mod", "Fn / Method", "Constant", "Test Fn"],
        # Metabrowser Highlight.js syntax palette (styles.css --color-syntax-*)
        "kindColors": ["#6b35b6", "#b92733", "#245d8f", "#a1550b", "#267842"],
        "kindColorsDark": ["#b99ff5", "#f1807d", "#81bbf2", "#f7ac77", "#85da9a"],
        # Metabrowser semantic file-type roles (--ft-code, --ft-jsonl, --ft-md, --ft-yaml, --ft-text)
        "catColors": {
            "code": "#3a8870",
            "test": "#695eba",
            "doc": "#0070b6",
            "data": "#d58239",
            "other": "#6d767e",
        },
        "catColorsDark": {
            "code": "#5bb99c",
            "test": "#9e96f8",
            "doc": "#2c98eb",
            "data": "#ee9b57",
            "other": "#a4acb7",
        },
        "ftPalette": ft_palette,
        "topTypes": top_types,
        "stats": {
            "files": len(files_out),
            "symbols": total_syms,
            "edges": len(edges_out),
            "loc": sum(locs),
            "cycleEdges": topo["cycleEdgeCount"],
            "nucleusCount": topo["nucleusCount"],
            "cats": dict(cat_counts),
            "sorryFiles": 0,
            "blockedFiles": 0,
            "sorryDecls": 0,
        },
        "zones": zones,
        "groups": active_subs,
        "files": files_out,
        "edges": edges_out,
    }


def build_lean_full_scale_dataset() -> dict[str, Any]:
    """Realistic 210-file / ~4,600-declaration Lean 4 formalization repo with
    blueprint docs, lake/config data files, proof timelines, and sorry fault propagation."""
    rng = random.Random(20261223)

    groups = {
        "Init.Core": {
            "label": "Init.Core",
            "color": "#6d767e",
            "tier": 0,
            "zone": "trusted",
            "desc": "Kernel axioms, Logic, Nat & Quotients",
        },
        "Mathlib.Algebra": {
            "label": "Mathlib.Algebra",
            "color": "#db7837",
            "tier": 1,
            "zone": "mathlib",
            "desc": "Groups, Rings, NormedFields & ENNReal",
        },
        "Mathlib.Topology": {
            "label": "Mathlib.Topology",
            "color": "#0285d5",
            "tier": 1,
            "zone": "mathlib",
            "desc": "Metric, Compact, Vitali & Doubling Spaces",
        },
        "Mathlib.MeasureTheory": {
            "label": "Mathlib.MeasureTheory",
            "color": "#00999c",
            "tier": 2,
            "zone": "mathlib",
            "desc": "Measures, Bochner/Lebesgue Integrals & Lp",
        },
        "Mathlib.Analysis": {
            "label": "Mathlib.Analysis",
            "color": "#8367f2",
            "tier": 3,
            "zone": "mathlib",
            "desc": "Fourier, Maximal, Calderón-Zygmund & Cotlar",
        },
        "Project.Grid": {
            "label": "Project.Grid",
            "color": "#00a1ca",
            "tier": 3,
            "zone": "infra",
            "desc": "Dyadic Grids, Cubes & Metric Doubling",
        },
        "Project.Tiles": {
            "label": "Project.Tiles",
            "color": "#d58239",
            "tier": 4,
            "zone": "infra",
            "desc": "Tile Structures, Oscillation & Holder Estimates",
        },
        "Project.Forest": {
            "label": "Project.Forest",
            "color": "#cc5121",
            "tier": 5,
            "zone": "frontier",
            "desc": "Tree Projections, Antichains & Forest Operators",
        },
        "Project.Main": {
            "label": "Project.Main",
            "color": "#dc2828",
            "tier": 6,
            "zone": "frontier",
            "desc": "Discrete, Metric & Classical Carleson Theorems",
        },
        "Blueprint.Docs": {
            "label": "blueprint/",
            "color": "#0070b6",
            "tier": 6,
            "zone": "blueprint",
            "desc": "LaTeX/Markdown blueprint chapters, manifest & axiom reports",
        },
    }

    zones = {
        "trusted": {
            "label": "Trusted Kernel & Axioms",
            "color": "#6d767e",
            "rank": 0,
            "desc": "Lean 4 kernel foundations (propext, choice, quot)",
        },
        "mathlib": {
            "label": "Mathlib Upstream Library",
            "color": "#467ced",
            "rank": 1,
            "desc": "Reusable proved algebra, topology, measure & analysis",
        },
        "infra": {
            "label": "Project Infrastructure",
            "color": "#d58239",
            "rank": 2,
            "desc": "Dyadic grids & tile machinery",
        },
        "frontier": {
            "label": "Active Proof Frontier & Targets",
            "color": "#dc2828",
            "rank": 3,
            "desc": "Forest/Antichain sorry frontier & Main Carleson Theorems",
        },
        "blueprint": {
            "label": "Blueprint Prose & Metadata",
            "color": "#0070b6",
            "rank": 4,
            "desc": "Informal math exposition, lakefile & axiom audit JSON",
        },
    }

    specs = [
        (
            "Init.Core",
            0,
            [
                "Prelude.lean",
                "Core.lean",
                "Classical.lean",
                "PropExt.lean",
                "Quot.lean",
                "NatBasic.lean",
                "FinsetBase.lean",
                "OrderBasic.lean",
                "LogicEquiv.lean",
                "WellFounded.lean",
            ],
        ),
        (
            "Mathlib.Algebra",
            1,
            [
                "GroupDefs.lean",
                "AddCommGroup.lean",
                "RingBasic.lean",
                "NormedRing.lean",
                "NormedField.lean",
                "ENNRealDefs.lean",
                "ENNRealArith.lean",
                "NNRealOrder.lean",
                "ComplexBasic.lean",
                "ComplexExp.lean",
                "ModuleSpan.lean",
                "LinearMap.lean",
                "InnerProduct.lean",
                "FinsetSum.lean",
                "BigOperators.lean",
                "PowerSeries.lean",
                "Polynomial.lean",
                "OrderedGroup.lean",
                "Archimedean.lean",
                "RealSqrt.lean",
                "FloorCeil.lean",
                "LogExp.lean",
                "IndicatorFn.lean",
                "Support.lean",
                "RingHom.lean",
            ],
        ),
        (
            "Mathlib.Topology",
            1,
            [
                "MetricSpace.lean",
                "PseudoMetric.lean",
                "Balls.lean",
                "Compactness.lean",
                "ContinuousMap.lean",
                "BorelSpace.lean",
                "SecondCountable.lean",
                "PolishSpace.lean",
                "VitaliCovering.lean",
                "Besicovitch.lean",
                "DoublingSpace.lean",
                "UniformSpace.lean",
                "CompleteSpace.lean",
                "Connected.lean",
                "FilterLimit.lean",
                "Semicontinuous.lean",
                "Lipschitz.lean",
                "HolderCont.lean",
                "MetricDiameter.lean",
                "CoveringNum.lean",
                "OpenSet.lean",
                "ClosedSet.lean",
                "CompactSupport.lean",
                "MetricProd.lean",
                "Embedding.lean",
            ],
        ),
        (
            "Mathlib.MeasureTheory",
            2,
            [
                "MeasurableSpace.lean",
                "OuterMeasure.lean",
                "MeasureDefs.lean",
                "LebesgueIntegral.lean",
                "BochnerIntegral.lean",
                "SimpleFunc.lean",
                "MonotoneConv.lean",
                "DominatedConv.lean",
                "FatouLemma.lean",
                "FubiniTonelli.lean",
                "ProdMeasure.lean",
                "LpSpaceDefs.lean",
                "MemLp.lean",
                "HolderIneq.lean",
                "MinkowskiIneq.lean",
                "WeakType.lean",
                "DistributionFn.lean",
                "LayerCake.lean",
                "Marcinkiewicz.lean",
                "RieszThorin.lean",
                "RadonNikodym.lean",
                "HaarMeasure.lean",
                "DoublingMeasure.lean",
                "AverageIntegral.lean",
                "VitaliMeasure.lean",
                "Chebyshev.lean",
                "LpComplete.lean",
                "DenseSimple.lean",
                "SignedMeasure.lean",
                "BorelRegular.lean",
            ],
        ),
        (
            "Mathlib.Analysis",
            3,
            [
                "HardyLittlewood.lean",
                "MaximalOperator.lean",
                "CalderonZygmund.lean",
                "CZDecomposition.lean",
                "SingularKernel.lean",
                "HilbertTransform.lean",
                "FourierDefs.lean",
                "FourierInversion.lean",
                "Plancherel.lean",
                "OscillatoryPhase.lean",
                "VanDerCorput.lean",
                "StationaryPhase.lean",
                "CotlarStein.lean",
                "TTStarBound.lean",
                "SchurTest.lean",
                "Khintchine.lean",
                "LittlewoodPaley.lean",
                "BMODefs.lean",
                "JohnNirenberg.lean",
                "SobolevEmbed.lean",
                "BumpFunction.lean",
                "PartitionOfUnity.lean",
                "Convolution.lean",
                "ApproximateId.lean",
                "TruncatedOp.lean",
                "ModulationInv.lean",
                "WavePacket.lean",
                "BesselIneq.lean",
                "Orthogonality.lean",
                "EnergyEstimate.lean",
            ],
        ),
        (
            "Project.Grid",
            3,
            [
                "GridStructure.lean",
                "DyadicCubes.lean",
                "CubeInclusion.lean",
                "SmallBoundary.lean",
                "GridPartition.lean",
                "ScaleSpacing.lean",
                "ParentChild.lean",
                "NeighborCubes.lean",
                "MeasureDecay.lean",
                "BallCovering.lean",
                "BoundaryLayer.lean",
                "CubeDensity.lean",
                "GridProjection.lean",
                "StopTimeCubes.lean",
                "GridAxioms.lean",
                "DyadicMaximal.lean",
                "CubeVolume.lean",
                "GridEmbedding.lean",
                "Subgrid.lean",
                "CubeTree.lean",
            ],
        ),
        (
            "Project.Tiles",
            4,
            [
                "TileStructure.lean",
                "TileOrder.lean",
                "FreqBalls.lean",
                "OscillationMetric.lean",
                "TileKernel.lean",
                "TileProjection.lean",
                "TileHolder.lean",
                "TileVanDerCorput.lean",
                "TileDensity.lean",
                "TileEnergy.lean",
                "TileSeparation.lean",
                "TileSupport.lean",
                "MassBound.lean",
                "OverlapCount.lean",
                "WavePacketTile.lean",
                "LocalOscillation.lean",
                "TileCovering.lean",
                "TileSumEstimate.lean",
                "ModulatedKernel.lean",
                "TileTruncation.lean",
                "TileOrthogonality.lean",
                "TileDecay.lean",
                "ScaleSeparation.lean",
                "SpatialDecay.lean",
                "FrequencyDecay.lean",
            ],
        ),
        (
            "Project.Forest",
            5,
            [
                "TreeDef.lean",
                "TreeProjection.lean",
                "TreeBound.lean",
                "CorrelationTrees.lean",
                "TreeSeparation.lean",
                "ForestDef.lean",
                "ForestUnion.lean",
                "ForestOperator.lean",
                "ForestRowBound.lean",
                "ForestColumnBound.lean",
                "AntichainDef.lean",
                "AntichainTileSum.lean",
                "AntichainOperator.lean",
                "AntichainDensity.lean",
                "AntichainMaximal.lean",
                "DensityDecomp.lean",
                "StoppingAlgorithm.lean",
                "TreeSelection.lean",
                "ExceptionSet.lean",
                "GlobalTreeSum.lean",
                "CrossTreeBound.lean",
                "AlmostOrthog.lean",
                "L2ForestBound.lean",
                "LpForestInterp.lean",
                "ForestAssembly.lean",
            ],
        ),
        (
            "Project.Main",
            6,
            [
                "DiscreteCarleson.lean",
                "MetricReduction.lean",
                "MetricCarleson.lean",
                "LinearizedCarleson.lean",
                "MaximalCarleson.lean",
                "ClassicalCarleson.lean",
                "FourierPartialSums.lean",
                "PointwiseAE.lean",
                "WalshCarleson.lean",
                "MainBlueprint.lean",
            ],
        ),
    ]

    sorry_files = {
        "TileHolder.lean": 2,
        "AntichainTileSum.lean": 3,
        "CorrelationTrees.lean": 1,
        "CrossTreeBound.lean": 2,
    }
    files_meta: list[dict[str, Any]] = []
    for gname, tier, fnames in specs:
        for fn in fnames:
            is_sorry = fn in sorry_files
            is_axiom_file = gname == "Init.Core" and fn in (
                "Prelude.lean",
                "Core.lean",
                "Classical.lean",
                "PropExt.lean",
                "Quot.lean",
            )
            base_loc = 180 if tier == 0 else 420 if tier <= 2 else 680 if tier <= 4 else 860
            loc = int(base_loc * (0.45 + rng.random() * 1.35))
            if fn in (
                "LebesgueIntegral.lean",
                "ForestOperator.lean",
                "TileStructure.lean",
                "DiscreteCarleson.lean",
                "HardyLittlewood.lean",
                "MetricCarleson.lean",
            ):
                loc = int(loc * 1.75)
            n_decls = max(4, int(loc / (22 + rng.random() * 16)))

            kc = [0, 0, 0, 0, 0, 0]
            bins = [-1] * 20
            bin_pri = [0] * 20
            PRI = {4: 6, 5: 5, 3: 4, 0: 3, 1: 2, 2: 1}
            decl_list: list[list[int | str]] = []
            sorry_rem = sorry_files.get(fn, 0)
            stem = fn.replace(".lean", "")
            for di in range(n_decls):
                frac = di / max(1, n_decls - 1)
                ln0 = max(1, int(frac * loc) + 1)
                ln1 = min(loc, ln0 + rng.randint(4, 32))
                if is_axiom_file and di < 3:
                    code = 5
                    dname = ["propext", "Classical.choice", "Quot.sound", "sorryAx", "funext"][
                        di % 5
                    ]
                elif sorry_rem > 0 and di >= n_decls - sorry_rem - 1 and di < n_decls - 1:
                    code = 4
                    sorry_rem -= 1
                    dname = f"{stem}_sorry_lemma_{di}"
                elif frac < 0.22:
                    code = 0
                    dname = f"{stem}Struct" if di == 0 else f"{stem}_def_{di}"
                elif frac < 0.34 and rng.random() < 0.5:
                    code = 1
                    dname = f"inst{stem}_{di}"
                elif frac > 0.84 or di == n_decls - 1:
                    code = 3
                    dname = f"{stem}_main_theorem" if di == n_decls - 1 else f"{stem}_thm_{di}"
                else:
                    code = 2
                    dname = f"{stem}_aux_{di}"
                kc[code] += 1
                bi = min(19, max(0, int(frac * 20)))
                if PRI[code] >= bin_pri[bi]:
                    bins[bi] = code
                    bin_pri[bi] = PRI[code]
                decl_list.append([code, ln0, ln1, dname])

            # Realistic formalization timeline: foundations proved early (0.0..0.3), project infra mid (0.3..0.7), frontier recent (0.7..1.0)!
            born_n = max(0.0, min(0.95, tier * 0.13 + rng.random() * 0.14))
            mod_n = max(
                born_n,
                min(
                    1.0,
                    born_n
                    + (0.28 if is_sorry else 0.15) * rng.random()
                    + (0.15 if tier >= 4 else 0.0),
                ),
            )
            commits = rng.randint(18, 52) if (is_sorry or tier >= 4) else rng.randint(2, 16)

            files_meta.append(
                {
                    "n": fn,
                    "p": f"{gname.replace('.', '/')}/{fn}",
                    "g": gname,
                    "cat": "code",
                    "ft": "lean",
                    "tier": tier,
                    "loc": loc,
                    "sc": n_decls,
                    "kc": kc,
                    "bar": bins,
                    "syms": decl_list[:100],
                    "hasSorry": is_sorry,
                    "isAxiom": is_axiom_file,
                    "bt": round(born_n, 4),
                    "mt": round(mod_n, 4),
                    "cm": commits,
                }
            )

    # Add 10 authentic Blueprint Docs & Data manifests so Code/Doc/Data axis works richly in Lean mode too!
    extra_docs = [
        (
            "overview.md",
            "doc",
            "markdown",
            420,
            [
                [0, 1, 1, "Carleson Formalization Blueprint"],
                [3, 5, 32, ""],
                [1, 35, 35, "1. Metric Space Reduction"],
                [5, 40, 68, "table"],
                [1, 80, 80, "2. Forest & Antichain Split"],
                [4, 95, 120, "lean"],
                [1, 160, 160, "3. Remaining Sorry Frontier"],
                [6, 170, 240, "list"],
                [3, 260, 410, ""],
            ],
        ),
        (
            "ch1_grid.md",
            "doc",
            "markdown",
            310,
            [
                [0, 1, 1, "Dyadic Grid Construction"],
                [3, 8, 70, ""],
                [1, 75, 75, "Small Boundary Property"],
                [4, 90, 130, "lean"],
                [1, 150, 150, "Doubling Estimates"],
                [3, 160, 300, ""],
            ],
        ),
        (
            "ch2_tiles.md",
            "doc",
            "markdown",
            540,
            [
                [0, 1, 1, "Tile Structures & Oscillation"],
                [3, 10, 95, ""],
                [1, 100, 100, "Van der Corput Bounds"],
                [5, 120, 175, "table"],
                [1, 190, 190, "Holder Continuity Lemmas"],
                [4, 210, 275, "lean"],
                [3, 290, 530, ""],
            ],
        ),
        (
            "ch3_forest.md",
            "doc",
            "markdown",
            690,
            [
                [0, 1, 1, "Forest Operator Estimates"],
                [3, 10, 120, ""],
                [1, 130, 130, "Tree Separation"],
                [4, 150, 230, "lean"],
                [1, 260, 260, "Antichain L2 Bound"],
                [5, 290, 360, "table"],
                [1, 390, 390, "Assembly into Discrete Carleson"],
                [3, 410, 680, ""],
            ],
        ),
        (
            "ch4_main.md",
            "doc",
            "markdown",
            280,
            [
                [0, 1, 1, "Pointwise Convergence a.e."],
                [3, 10, 90, ""],
                [1, 100, 100, "Metric → Classical Reduction"],
                [4, 120, 165, "lean"],
                [3, 180, 275, ""],
            ],
        ),
        (
            "lakefile.toml",
            "data",
            "toml",
            95,
            {
                "t": "toml",
                "k": ["package", "lean_lib", "require.mathlib", "lean_exe"],
                "n": 4,
                "r": 95,
            },
        ),
        (
            "lake-manifest.json",
            "data",
            "json",
            240,
            {
                "t": "json-obj",
                "k": ["version", "packagesDir", "packages", "name", "lakeDir"],
                "n": 5,
                "r": 14,
            },
        ),
        (
            "axiom-audit.json",
            "data",
            "json",
            480,
            {
                "t": "json-obj",
                "k": [
                    "target",
                    "propext",
                    "Classical.choice",
                    "Quot.sound",
                    "sorryAx",
                    "blocked_theorems",
                ],
                "n": 6,
                "r": 200,
            },
        ),
        (
            "blueprint-graph.json",
            "data",
            "json",
            1120,
            {
                "t": "json-obj",
                "k": ["nodes", "edges", "sorry_frontier", "proved_pct"],
                "n": 4,
                "r": 380,
            },
        ),
        (
            "sorry-timeline.jsonl",
            "data",
            "jsonl",
            185,
            {
                "t": "jsonl",
                "k": ["date", "commit", "proved_count", "sorry_count", "loc"],
                "n": 185,
                "r": 185,
            },
        ),
    ]
    for fn, cat, ft, loc, skel in extra_docs:
        rec: dict[str, Any] = {
            "n": fn,
            "p": f"blueprint/{fn}",
            "g": "Blueprint.Docs",
            "cat": cat,
            "ft": ft,
            "tier": 6,
            "loc": loc,
            "sc": 0,
            "kc": [0, 0, 0, 0, 0, 0],
            "bar": [-1] * 20,
            "syms": None,
            "hasSorry": False,
            "isAxiom": False,
            "bt": round(0.1 + rng.random() * 0.35, 4),
            "mt": round(0.82 + rng.random() * 0.18, 4),
            "cm": rng.randint(12, 40),
        }
        if cat == "doc":
            rec["doc"] = skel
        else:
            rec["dat"] = skel
        files_meta.append(rec)

    by_group: dict[str, list[int]] = defaultdict(list)
    for i, fm in enumerate(files_meta):
        by_group[fm["g"]].append(i)

    domain_deps = {
        "Init.Core": [],
        "Mathlib.Algebra": ["Init.Core"],
        "Mathlib.Topology": ["Init.Core", "Mathlib.Algebra"],
        "Mathlib.MeasureTheory": ["Mathlib.Algebra", "Mathlib.Topology"],
        "Mathlib.Analysis": ["Mathlib.MeasureTheory", "Mathlib.Topology", "Mathlib.Algebra"],
        "Project.Grid": ["Mathlib.Topology", "Mathlib.MeasureTheory"],
        "Project.Tiles": ["Project.Grid", "Mathlib.Analysis", "Mathlib.MeasureTheory"],
        "Project.Forest": ["Project.Tiles", "Mathlib.Analysis", "Project.Grid"],
        "Project.Main": ["Project.Forest", "Project.Tiles", "Mathlib.Analysis"],
        "Blueprint.Docs": ["Project.Main", "Project.Forest", "Project.Tiles"],
    }

    edges_out: list[dict[str, Any]] = []
    seen_pairs: set[tuple[int, int]] = set()
    for i, fm in enumerate(files_meta):
        g = fm["g"]
        siblings = [j for j in by_group[g] if j < i]
        if siblings and g != "Blueprint.Docs":
            picks = {siblings[-1]}
            if len(siblings) > 2:
                picks.add(siblings[0])
            if len(siblings) > 5 and rng.random() < 0.65:
                picks.add(siblings[rng.randint(1, len(siblings) - 2)])
            for j in picks:
                if (i, j) not in seen_pairs:
                    seen_pairs.add((i, j))
                    site = 0 if (j == siblings[0] or rng.random() < 0.42) else 1
                    edges_out.append(
                        {
                            "f": i,
                            "t": j,
                            "w": rng.randint(4, 28),
                            "k": "type_dep" if site == 0 else "proof_dep",
                            "s": site,
                            "cyc": 0,
                        }
                    )
        for dep_g in domain_deps[g]:
            cands = by_group[dep_g]
            k_pick = 2 if dep_g == domain_deps[g][0] else 1
            for _ in range(k_pick):
                r = rng.random()
                j = cands[0] if r < 0.34 else cands[min(len(cands) - 1, int((r**2.1) * len(cands)))]
                if (i, j) not in seen_pairs:
                    seen_pairs.add((i, j))
                    site = 0 if (j in cands[:4] or rng.random() < 0.45) else 1
                    edges_out.append(
                        {
                            "f": i,
                            "t": j,
                            "w": rng.randint(3, 45),
                            "k": "type_dep" if site == 0 else "proof_dep",
                            "s": site,
                            "cyc": 0,
                        }
                    )

    idx_by_name = {fm["n"]: i for i, fm in enumerate(files_meta)}
    for u_name, v_name, site, w in [
        ("ForestOperator.lean", "TileHolder.lean", 1, 24),
        ("ForestOperator.lean", "CorrelationTrees.lean", 1, 32),
        ("AntichainOperator.lean", "AntichainTileSum.lean", 1, 29),
        ("ForestAssembly.lean", "CrossTreeBound.lean", 1, 21),
        ("DiscreteCarleson.lean", "ForestOperator.lean", 1, 44),
        ("DiscreteCarleson.lean", "AntichainOperator.lean", 1, 38),
        ("DiscreteCarleson.lean", "ForestAssembly.lean", 1, 26),
        ("MetricCarleson.lean", "DiscreteCarleson.lean", 1, 48),
        ("ClassicalCarleson.lean", "MetricCarleson.lean", 1, 40),
        ("PointwiseAE.lean", "ClassicalCarleson.lean", 1, 36),
        ("MainBlueprint.lean", "PointwiseAE.lean", 0, 22),
    ]:
        u, v = idx_by_name[u_name], idx_by_name[v_name]
        if (u, v) not in seen_pairs:
            seen_pairs.add((u, v))
            edges_out.append(
                {
                    "f": u,
                    "t": v,
                    "w": w,
                    "k": "type_dep" if site == 0 else "proof_dep",
                    "s": site,
                    "cyc": 0,
                }
            )

    n_count = len(files_meta)
    locs: list[int] = [int(fm["loc"]) for fm in files_meta]
    in_deg, out_deg = [0] * n_count, [0] * n_count
    out_adj: list[list[int]] = [[] for _ in range(n_count)]
    for e in edges_out:
        u_idx = int(e["f"])
        v_idx = int(e["t"])
        out_deg[u_idx] += 1
        in_deg[v_idx] += 1
        out_adj[u_idx].append(v_idx)

    topo = _tarjan_bowtie_watershed(n_count, edges_out, locs, is_dag=True)

    ax_mask = [0] * n_count
    for i, fm in enumerate(files_meta):
        if fm["cat"] != "code":
            continue
        m = (
            1
            | (2 if fm["tier"] >= 1 else 0)
            | (4 if fm["tier"] >= 2 else 0)
            | (8 if fm["hasSorry"] else 0)
        )
        ax_mask[i] = m
    for i in sorted(range(n_count), key=lambda x: topo["layers"][x]):
        for dep in out_adj[i]:
            ax_mask[i] |= ax_mask[dep]

    files_out: list[dict[str, Any]] = []
    cat_counts: Counter[str] = Counter()
    sorry_files_c = 0
    blocked_files_c = 0
    total_sorry_d = 0
    for i, fm in enumerate(files_meta):
        cat_counts[fm["cat"]] += 1
        has_s = bool(fm["hasSorry"])
        blk = (not has_s) and bool(ax_mask[i] & 8) and fm["cat"] == "code"
        if has_s:
            sorry_files_c += 1
            total_sorry_d += int(fm["kc"][4])
        if blk:
            blocked_files_c += 1
        st = "sorry" if has_s else "blocked" if blk else "external" if fm["tier"] <= 2 else "proved"
        file_rec: dict[str, Any] = {
            "i": i,
            "n": fm["n"],
            "p": fm["p"],
            "g": fm["g"],
            "z": groups[fm["g"]]["zone"],
            "cat": fm["cat"],
            "ft": fm["ft"],
            "loc": fm["loc"],
            "b": fm["loc"] * 42,
            "sc": fm["sc"],
            "kc": fm["kc"],
            "bar": fm["bar"],
            "in": in_deg[i],
            "out": out_deg[i],
            "l": topo["layers"][i],
            "cyc": 0,
            "sh": topo["shells"][i],
            "hp": topo["hops"][i],
            "wsi": topo["wsInCnt"][i],
            "wsl": topo["wsInLoc"][i],
            "wso": topo["wsOutCnt"][i],
            "st": st,
            "ax": ax_mask[i],
            "bt": fm["bt"],
            "mt": fm["mt"],
            "cm": fm["cm"],
        }
        if fm.get("syms"):
            file_rec["syms"] = fm["syms"]
        if fm.get("doc"):
            file_rec["doc"] = fm["doc"]
        if fm.get("dat"):
            file_rec["dat"] = fm["dat"]
        file_rec["fam"] = classify_mb_family(fm["p"], fm["ft"])
        file_rec["ck"] = f"lean:{fm['p']}"
        if fm.get("doc"):
            file_rec["lead"] = (
                f"Blueprint chapter for {fm['n']} covering formal proofs and Mathlib dependencies."
            )
        files_out.append(file_rec)

    lean_used_fams = sorted({f["fam"] for f in files_out})
    lean_fam_counts = Counter(f["fam"] for f in files_out)
    lean_fam_locs: Counter[str] = Counter()
    for f in files_out:
        lean_fam_locs[f["fam"]] += f["loc"]
    lean_top_types = [
        {"fam": fid, "count": cnt, "loc": lean_fam_locs[fid]}
        for fid, cnt in lean_fam_counts.most_common(12)
    ]
    total_lean_decls = sum(fm["sc"] for fm in files_meta)
    return {
        "id": "lean_full",
        "title": f"Lean 4 Formalization Repo ({len(files_out):,} files · {total_lean_decls:,} declarations · Blueprint Docs & Axiom Data)",
        "isDag": True,
        "timeSpan": {"minTs": 1735689600, "maxTs": 1767139200},
        "kindLabels": [
            "Def / Struct / Class",
            "Instance",
            "Lemma",
            "Theorem",
            "Sorry (Open)",
            "Axiom",
        ],
        "kindColors": ["#245d8f", "#6b35b6", "#267842", "#a1550b", "#dc2828", "#626a71"],
        "kindColorsDark": ["#81bbf2", "#b99ff5", "#85da9a", "#f7ac77", "#ff7064", "#a4acb7"],
        "catColors": {
            "code": "#467ced",
            "test": "#695eba",
            "doc": "#0070b6",
            "data": "#d58239",
            "other": "#6d767e",
        },
        "catColorsDark": {
            "code": "#7da8ff",
            "test": "#9e96f8",
            "doc": "#2c98eb",
            "data": "#ee9b57",
            "other": "#a4acb7",
        },
        "ftPalette": {fid: MB_FAMILIES.get(fid, MB_FAMILIES["other"]) for fid in lean_used_fams},
        "topTypes": lean_top_types,
        "stats": {
            "files": len(files_out),
            "symbols": sum(fm["sc"] for fm in files_meta),
            "edges": len(edges_out),
            "loc": sum(locs),
            "cycleEdges": 0,
            "nucleusCount": topo["nucleusCount"],
            "cats": dict(cat_counts),
            "sorryFiles": sorry_files_c,
            "blockedFiles": blocked_files_c,
            "sorryDecls": total_sorry_d,
        },
        "zones": zones,
        "groups": groups,
        "files": files_out,
        "edges": edges_out,
    }


def build_all(
    *,
    fixtures_dir: Path = FIXTURES,
    repo_root: Path = REPO_ROOT,
) -> dict[str, Any]:
    git_hist = _collect_git_history(repo_root)
    repo_name = repo_root.resolve().name or "Repository"
    core_label = (
        f"{repo_name} Compiled Core — crates/"
        if (repo_root / "crates").is_dir()
        else f"{repo_name} Core — src/"
        if (repo_root / "src").is_dir()
        else f"{repo_name} Core"
    )
    return {
        "fdu_full": build_fdu_real_dataset(
            "fdu-repo.graph.json",
            "fdu_full",
            f"{repo_name} Full Repository",
            is_crates_only=False,
            git_hist=git_hist,
            fixtures_dir=fixtures_dir,
            repo_root=repo_root,
        ),
        "fdu_crates": build_fdu_real_dataset(
            "fdu-crates.graph.json",
            "fdu_crates",
            core_label,
            is_crates_only=True,
            git_hist=git_hist,
            fixtures_dir=fixtures_dir,
            repo_root=repo_root,
        ),
        "lean_full": build_lean_full_scale_dataset(),
    }
