#!/usr/bin/env python3
"""Extract complete multi-granularity dependency graph, Lean 4 entity anatomy,
and real 37k-PR git history from a local mathlib4 checkout.

Pure Python 3.12+ standard library. Works cleanly on a `--filter=blob:none`
blobless clone (reads HEAD .lean files + tree-only `git log --name-status`).
"""

from __future__ import annotations

import argparse
import base64
import bisect
import contextlib
import gzip
import json
import os
import posixpath
import re
import subprocess
import sys
import tempfile
import threading
import time
from collections import Counter, defaultdict
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from vizz.atlas_data import sanitized_git_env
from vizz.atomic_write import write_text_atomic


def _safe_git_prefix(repo_root: Path) -> list[str]:
    """Build hardened git CLI prefix blocking untrusted repository .git/config hooks
    and disabling C-style octal path quoting for non-ASCII filenames."""
    return [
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


# 6 Macro Mathematical Continents grouping all 32 Mathlib domains + companions
CONTINENTS: list[dict[str, Any]] = [
    {
        "id": "foundations",
        "label": "Foundations & Order",
        "short": "Foundations",
        "color": "#245d8f",
        "dark": "#75b3ef",
        "tier": 0,
        "areas": ["Logic", "Basic", "Order", "Data", "SetTheory", "ModelTheory", "Computability"],
    },
    {
        "id": "algebra",
        "label": "Algebra & Rings",
        "short": "Algebra",
        "color": "#b45309",
        "dark": "#f59e0b",
        "tier": 1,
        "areas": [
            "Algebra",
            "GroupTheory",
            "RingTheory",
            "LinearAlgebra",
            "FieldTheory",
            "RepresentationTheory",
        ],
    },
    {
        "id": "category",
        "label": "Category & Homology",
        "short": "Category",
        "color": "#6b35b6",
        "dark": "#b99ff5",
        "tier": 2,
        "areas": ["CategoryTheory", "AlgebraicTopology", "AlgebraicGeometry", "Condensed"],
    },
    {
        "id": "analysis",
        "label": "Topology & Analysis",
        "short": "Analysis",
        "color": "#0d7c66",
        "dark": "#4fd1b5",
        "tier": 3,
        "areas": [
            "Topology",
            "Analysis",
            "MeasureTheory",
            "Probability",
            "Dynamics",
            "InformationTheory",
        ],
    },
    {
        "id": "geometry",
        "label": "Geometry, Number & Discrete",
        "short": "Geom & Num",
        "color": "#be185d",
        "dark": "#f472b6",
        "tier": 4,
        "areas": ["Geometry", "NumberTheory", "Combinatorics"],
    },
    {
        "id": "meta",
        "label": "Tactics, Lean Meta & Tests",
        "short": "Tactics & Meta",
        "color": "#475569",
        "dark": "#94a3b8",
        "tier": 5,
        "areas": [
            "Tactic",
            "Lean",
            "Util",
            "Control",
            "MathlibTest",
            "Archive",
            "Counterexamples",
            "Testing",
            "Deprecated",
            "Other",
        ],
    },
]

AREA_TO_CONTINENT: dict[str, int] = {}
for _ci, _c in enumerate(CONTINENTS):
    for _a in _c["areas"]:
        AREA_TO_CONTINENT[_a] = _ci

# Entity classes (8 indices: 0..7)
ENTITY_META = [
    {"id": "theorem", "label": "Theorems", "short": "Thm", "color": "#b45309", "dark": "#f7ac77"},
    {"id": "lemma", "label": "Lemmas", "short": "Lem", "color": "#15803d", "dark": "#74d68c"},
    {"id": "def", "label": "Defs/Abbrev", "short": "Def", "color": "#1d4ed8", "dark": "#7fb0ff"},
    {"id": "struct", "label": "Structures", "short": "Str", "color": "#6b35b6", "dark": "#b99ff5"},
    {"id": "class", "label": "Typeclasses", "short": "Cls", "color": "#0e7490", "dark": "#67d4e8"},
    {
        "id": "instance",
        "label": "Instances",
        "short": "Inst",
        "color": "#be185d",
        "dark": "#f472b6",
    },
    {
        "id": "tactic",
        "label": "Tactics/Elab",
        "short": "Tac",
        "color": "#475569",
        "dark": "#94a3b8",
    },
    {"id": "doc", "label": "Docstrings", "short": "Doc", "color": "#0369a1", "dark": "#5ec2f7"},
]

# PR Commit conventional categories (7 indices: 0..6)
PR_KIND_META = [
    {"id": "feat", "label": "New Math (feat)", "color": "#15803d", "dark": "#74d68c"},
    {"id": "port", "label": "Lean 4 Port", "color": "#6b35b6", "dark": "#b99ff5"},
    {"id": "chore", "label": "Maintenance (chore)", "color": "#245d8f", "dark": "#75b3ef"},
    {"id": "refactor", "label": "Refactor / Split", "color": "#b45309", "dark": "#f59e0b"},
    {"id": "fix", "label": "Fixes (fix)", "color": "#be185d", "dark": "#f472b6"},
    {"id": "doc", "label": "Docs & Blueprint", "color": "#0e7490", "dark": "#67d4e8"},
    {"id": "other", "label": "Perf / Style / CI", "color": "#64748b", "dark": "#94a3b8"},
]

IMPORT_RE = re.compile(r"^\s*(?:public\s+)?(?:meta\s+)?import(?:\s+all)?\s+([A-Za-z0-9_.']+)")
DECL_RE = re.compile(
    r"^[ \t]*(?:(?:private|protected|noncomputable|unsafe|partial|scoped|local|meta)\s+)*"
    r"(?P<kw>theorem|lemma|def|abbrev|opaque|structure|inductive|class|instance|axiom|"
    r"macro|macro_rules|syntax|elab|elab_rules|simproc|dsimproc|command_elab|tactic_extension)"
    r"(?:\s+(?P<name>[A-Za-z_][A-Za-z0-9_.']*))?",
    re.MULTILINE,
)
DOC_BLOCK_RE = re.compile(r"/-[!-]")
SORRY_RE = re.compile(r"\bsorry\b")
PR_NUM_RE = re.compile(r"\(#(\d+)\)\s*$")


def classify_path_hierarchy(rel_posix: str) -> tuple[str, str, str, str]:
    """Return (area, pkg, subpkg, module_name) for a .lean path."""
    stem = rel_posix[:-5] if rel_posix.endswith(".lean") else rel_posix
    parts = stem.split("/")
    mod_name = ".".join(parts)
    if parts[0] == "Mathlib":
        if len(parts) == 1:
            return ("Basic", "Mathlib.Root", "Mathlib.Root", mod_name)
        area = parts[1]
        if len(parts) == 2:
            return (area, f"{area}.Root", f"{area}.Root", mod_name)
        pkg = f"{area}.{parts[2]}"
        subpkg = f"{area}.{parts[2]}.{parts[3]}" if len(parts) >= 4 else pkg
        return (area, pkg, subpkg, mod_name)
    top = parts[0]
    if top in {"MathlibTest", "Archive", "Counterexamples"}:
        pkg = f"{top}.{parts[1]}" if len(parts) >= 2 else top
        subpkg = f"{top}.{parts[1]}.{parts[2]}" if len(parts) >= 3 else pkg
        return (top, pkg, subpkg, mod_name)
    return ("Other", f"Other.{top}", f"Other.{top}", mod_name)


def classify_pr_subject(subj: str) -> int:
    s = subj.strip().lower()
    if s.startswith("feat"):
        if "port " in s or "[port]" in s or "port:" in s or "feat: port " in s:
            return 1
        return 0
    if "port" in s[:24] and (
        "mathlib" in s
        or "data." in s
        or "algebra." in s
        or "topology." in s
        or "analysis." in s
        or "order." in s
        or "category" in s
        or "ring" in s
        or "group" in s
        or "linear" in s
        or "number" in s
        or "measure" in s
        or "logic." in s
        or "set_theory" in s
        or "tactic" in s
        or "combinatorics" in s
        or "geometry" in s
        or "field" in s
        or "dynamics" in s
    ):
        return 1
    if s.startswith("chore"):
        return 2
    if s.startswith("refactor"):
        return 3
    if s.startswith("fix"):
        return 4
    if s.startswith("doc"):
        return 5
    return 6


_LEAN_CHAR_LIT_RE = re.compile(r"'(?:\\(?:x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4}|.)|[^'\\\n])'")


def _strip_lean_comments_preserving_newlines(text: str) -> str:
    """Strip nested Lean 4 block comments (/- ... -/) and -- line comments while preserving
    string literals and line breaks so declaration and sorry regexes never match docs."""
    out: list[str] = []
    n = len(text)
    i = 0
    depth = 0
    in_str = False
    escaped = False

    while i < n:
        ch = text[i]
        nxt = text[i + 1] if i + 1 < n else ""
        if depth > 0:
            if ch == "\n":
                out.append("\n")
                i += 1
            elif ch == "/" and nxt == "-":
                depth += 1
                out.append("  ")
                i += 2
            elif ch == "-" and nxt == "/":
                depth -= 1
                out.append("  ")
                i += 2
            else:
                out.append(" ")
                i += 1
            continue

        if in_str:
            out.append("\n" if ch == "\n" else " ")
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_str = False
            i += 1
            continue

        if ch == "-" and nxt == "-":
            # Line comment runs until newline; ignore any /- inside it
            while i < n and text[i] != "\n":
                out.append(" ")
                i += 1
            continue

        if ch == "/" and nxt == "-":
            depth = 1
            out.append("  ")
            i += 2
            continue

        # Skip Lean 4 character literals ('a', '\n', '"', '\x22', '\u0022') so '"' does not enter string mode
        if ch == "'" and (i == 0 or not (text[i - 1].isalnum() or text[i - 1] in ("_", "'"))):
            m_chr = _LEAN_CHAR_LIT_RE.match(text, i)
            if m_chr is not None:
                span = m_chr.end() - i
                out.append(" " * span)
                i = m_chr.end()
                continue

        if ch == '"':
            in_str = True
            out.append(" ")
            i += 1
            continue

        out.append(ch)
        i += 1

    return "".join(out)


def scan_lean_file(fpath: Path) -> tuple[int, int, list[int], int, int, list[str], list[list[Any]]]:
    """Return (loc, nbytes, ent_counts[8], axioms, sorries, imports, top_syms)."""
    try:
        raw = fpath.read_bytes()
    except OSError:
        return (0, 0, [0] * 8, 0, 0, [], [])
    nbytes = len(raw)
    text = raw.decode("utf-8", errors="replace").replace("\r\n", "\n").replace("\r", "\n")
    lines = text.split("\n")
    if lines and lines[-1] == "":
        lines.pop()
    loc = len(lines)

    code_only = _strip_lean_comments_preserving_newlines(text)
    code_lines = code_only.split("\n")

    imports: list[str] = []
    ents = [0] * 8
    axioms = 0
    sorries = 0
    syms: list[list[Any]] = []

    in_header = True
    for ln in code_lines:
        t = ln.strip()
        if not t:
            continue
        if in_header:
            if t == "module" or t.startswith("module ") or t.startswith("prelude"):
                pass
            else:
                im = IMPORT_RE.match(t)
                if im:
                    imports.append(im.group(1))
                else:
                    in_header = False
        if "sorry" in t and SORRY_RE.search(t):
            sorries += 1

    ents[7] = len(DOC_BLOCK_RE.findall(text))

    # Build newline offset index lazily over normalized LF code_only
    nl_offsets: list[int] | None = None

    def off_to_line(pos: int) -> int:
        nonlocal nl_offsets
        if nl_offsets is None:
            nl_offsets = [0]
            cur = 0
            for ln in code_lines:
                cur += len(ln) + 1
                nl_offsets.append(cur)
        return bisect.bisect_right(nl_offsets, pos)

    for m in DECL_RE.finditer(code_only):
        kw = m.group("kw")
        name = m.group("name") or ""
        if kw == "theorem":
            ki = 0
        elif kw == "lemma":
            ki = 1
        elif kw in {"def", "abbrev", "opaque"}:
            ki = 2
        elif kw in {"structure", "inductive"}:
            ki = 3
        elif kw == "class":
            ki = 4
        elif kw == "instance":
            ki = 5
        elif kw == "axiom":
            axioms += 1
            ki = 0
        else:
            ki = 6
        ents[ki] += 1
        if len(syms) < 16 and name and ki in {0, 2, 3, 4, 6}:
            ln_num = off_to_line(m.start())
            syms.append([ki, ln_num, name])

    return (loc, nbytes, ents, axioms, sorries, imports, syms)


def extract_git_history(
    repo_root: Path,
    head_file_ent_map: dict[str, tuple[int, list[int]]],
    area_avg_ents: dict[str, tuple[float, list[float]]],
    area_to_idx: dict[str, int],
    *,
    git_timeout_s: float = 300.0,
) -> tuple[dict[str, dict[str, int]], dict[str, Any]]:
    """Stream full tree-only first-parent git log to compute exact per-file
    birth/mod/PR churn and monotonic monthly Code River time series."""
    t0 = time.time()
    cmd = [
        *_safe_git_prefix(repo_root),
        "log",
        "--first-parent",
        "-m",
        "--no-show-signature",
        "--no-textconv",
        "--no-ext-diff",
        "--no-renames",
        "--reverse",
        "--format=@@@%ct|%s",
        "--name-status",
    ]
    with tempfile.SpooledTemporaryFile(
        max_size=262_144, mode="w+", encoding="utf-8", errors="replace"
    ) as stderr_file:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=stderr_file,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=sanitized_git_env(),
        )
        timed_out = threading.Event()

        def _kill_on_timeout() -> None:
            timed_out.set()
            with contextlib.suppress(OSError):
                proc.kill()

        timer = threading.Timer(git_timeout_s, _kill_on_timeout)
        timer.daemon = True
        timer.start()

        file_hist: dict[str, dict[str, int]] = {}
        alive_files: set[str] = set()
        monthly_commits: dict[str, int] = Counter()
        monthly_prs: dict[str, int] = Counter()
        monthly_pr_kinds: dict[str, list[int]] = defaultdict(lambda: [0] * len(PR_KIND_META))
        monthly_added: dict[str, int] = Counter()
        monthly_modified: dict[str, int] = Counter()
        monthly_deleted: dict[str, int] = Counter()
        monthly_alive_snap: dict[str, set[str]] = {}
        monthly_area_churn: dict[str, Counter[str]] = defaultdict(Counter)
        top_pr_bursts: list[tuple[int, str, str]] = []  # (files_touched, month, subject)

        cur_ts = 0
        high_water_month = ""
        cur_month = ""
        cur_is_pr = False
        cur_pr_kind = 6
        cur_subj = ""
        cur_touched = 0
        total_commits = 0
        total_prs = 0
        min_ts = 0
        max_ts = 0

        def finish_commit() -> None:
            nonlocal cur_touched
            if cur_touched >= 80 and cur_subj:
                top_pr_bursts.append((cur_touched, cur_month, cur_subj[:110]))
            cur_touched = 0

        try:
            stdout_pipe = proc.stdout
            if stdout_pipe is None:
                raise RuntimeError("git log stdout pipe unavailable")

            for line in stdout_pipe:
                line = line.rstrip("\n")
                if not line:
                    continue
                if line.startswith("@@@"):
                    finish_commit()
                    rest = line[3:]
                    bar = rest.find("|")
                    if bar < 0:
                        continue
                    ts = int(rest[:bar])
                    subj = rest[bar + 1 :]
                    if min_ts == 0 or ts < min_ts:
                        min_ts = ts
                    if ts > max_ts:
                        max_ts = ts
                    raw_month = datetime.fromtimestamp(ts, tz=UTC).strftime("%Y-%m")
                    # Monotonic monthly snapshots: never let an out-of-order committer date
                    # overwrite an earlier month with later-month files.
                    eff_month = raw_month if raw_month >= high_water_month else high_water_month
                    if high_water_month and eff_month > high_water_month:
                        monthly_alive_snap[high_water_month] = set(alive_files)
                    high_water_month = eff_month
                    cur_ts = ts
                    cur_month = eff_month
                    cur_subj = subj
                    cur_is_pr = bool(PR_NUM_RE.search(subj))
                    cur_pr_kind = classify_pr_subject(subj)
                    total_commits += 1
                    monthly_commits[eff_month] += 1
                    if cur_is_pr:
                        total_prs += 1
                        monthly_prs[eff_month] += 1
                    monthly_pr_kinds[eff_month][cur_pr_kind] += 1
                    continue

                tab = line.find("\t")
                if tab < 0:
                    continue
                status = line[:tab]
                rel = line[tab + 1 :].strip()
                if not rel.endswith(".lean"):
                    continue
                cur_touched += 1
                area, _, _, _ = classify_path_hierarchy(rel)
                monthly_area_churn[cur_month][area] += 1

                if status.startswith("A"):
                    alive_files.add(rel)
                    monthly_added[cur_month] += 1
                    rec = file_hist.get(rel)
                    if rec is None:
                        file_hist[rel] = {
                            "bt": cur_ts,
                            "mt": cur_ts,
                            "cm": 1,
                            "prs": 1 if cur_is_pr else 0,
                        }
                    else:
                        rec["bt"] = min(rec["bt"], cur_ts)
                        rec["mt"] = max(rec["mt"], cur_ts)
                        rec["cm"] += 1
                        if cur_is_pr:
                            rec["prs"] += 1
                elif status.startswith("D"):
                    alive_files.discard(rel)
                    monthly_deleted[cur_month] += 1
                else:
                    alive_files.add(rel)
                    monthly_modified[cur_month] += 1
                    rec = file_hist.get(rel)
                    if rec is None:
                        file_hist[rel] = {
                            "bt": cur_ts,
                            "mt": cur_ts,
                            "cm": 1,
                            "prs": 1 if cur_is_pr else 0,
                        }
                    else:
                        rec["bt"] = min(rec["bt"], cur_ts)
                        rec["mt"] = max(rec["mt"], cur_ts)
                        rec["cm"] += 1
                        if cur_is_pr:
                            rec["prs"] += 1

            finish_commit()
            if high_water_month:
                monthly_alive_snap[high_water_month] = set(alive_files)
            stdout_pipe.close()
            if timed_out.is_set():
                raise subprocess.TimeoutExpired(cmd, git_timeout_s)
            rc = proc.wait(timeout=max(1.0, git_timeout_s))
        finally:
            timer.cancel()
            if proc.stdout is not None and not proc.stdout.closed:
                proc.stdout.close()
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()

        stderr_file.seek(0)
        err_out = stderr_file.read().strip()

    if rc != 0:
        err_first = err_out.splitlines()[0] if err_out else f"exit code {rc}"
        if total_commits > 0:
            raise RuntimeError(
                f"git log aborted mid-stream after {total_commits} commits (rc={rc}): {err_first}"
            )
        print(
            f"  git log returned {rc} (continuing with empty git history): {err_first}",
            file=sys.stderr,
        )

    # Build ordered monthly Code River series!
    months = sorted(monthly_commits.keys())
    n_cont = len(CONTINENTS)
    n_ents = len(ENTITY_META)

    # Identify top 12 areas by HEAD file count for detailed Area River mode
    top_area_names = sorted(
        area_to_idx.keys(),
        key=lambda a: sum(1 for p in alive_files if classify_path_hierarchy(p)[0] == a),
        reverse=True,
    )[:12]
    top_area_map = {a: i for i, a in enumerate(top_area_names)}

    cont_files_ts: list[list[int]] = [[] for _ in range(n_cont)]
    cont_loc_ts: list[list[int]] = [[] for _ in range(n_cont)]
    top_area_files_ts: list[list[int]] = [[] for _ in range(len(top_area_names) + 1)]  # +1 Other
    ent_counts_ts: list[list[int]] = [[] for _ in range(n_ents)]
    pr_kinds_ts: list[list[int]] = [[] for _ in range(len(PR_KIND_META))]
    area_monthly_files: dict[str, list[int]] = {a: [] for a in area_to_idx}

    for m in months:
        snap = monthly_alive_snap.get(m, set())
        c_files = [0] * n_cont
        c_loc = [0.0] * n_cont
        ta_files = [0] * (len(top_area_names) + 1)
        e_tot = [0.0] * n_ents
        a_cnt: Counter[str] = Counter()

        for p in snap:
            area, _, _, _ = classify_path_hierarchy(p)
            ci = AREA_TO_CONTINENT.get(area, n_cont - 1)
            c_files[ci] += 1
            a_cnt[area] += 1
            tai = top_area_map.get(area, len(top_area_names))
            ta_files[tai] += 1

            exact = head_file_ent_map.get(p)
            if exact is not None:
                loc_v, ents_v = exact
                c_loc[ci] += loc_v
                for k in range(n_ents):
                    e_tot[k] += ents_v[k]
            else:
                avg_loc, avg_ents = area_avg_ents.get(
                    area, (160.0, [8.0, 12.0, 4.0, 0.8, 0.4, 2.5, 0.4, 5.0])
                )
                c_loc[ci] += avg_loc
                for k in range(n_ents):
                    e_tot[k] += avg_ents[k]

        for ci in range(n_cont):
            cont_files_ts[ci].append(c_files[ci])
            cont_loc_ts[ci].append(round(c_loc[ci]))
        for tai in range(len(top_area_names) + 1):
            top_area_files_ts[tai].append(ta_files[tai])
        for k in range(n_ents):
            ent_counts_ts[k].append(round(e_tot[k]))
        pk = monthly_pr_kinds[m]
        for k in range(len(PR_KIND_META)):
            pr_kinds_ts[k].append(pk[k])
        for a in area_to_idx:
            area_monthly_files[a].append(a_cnt[a])

    # Extract notable historical milestones automatically + key mathlib4 landmarks
    top_pr_bursts.sort(key=lambda x: -x[0])
    seen_m: set[str] = set()
    shockwaves: list[dict[str, Any]] = []
    for cnt, m, subj in top_pr_bursts:
        if m in seen_m or len(shockwaves) >= 10:
            continue
        seen_m.add(m)
        if m in months:
            shockwaves.append({"month": m, "idx": months.index(m), "files": cnt, "title": subj})
    shockwaves.sort(key=lambda x: x["idx"])

    # Peak PR month and peak port month
    peak_pr_month = max(months, key=lambda m: monthly_prs[m]) if months else ""
    peak_port_month = max(months, key=lambda m: monthly_pr_kinds[m][1]) if months else ""

    milestones: list[dict[str, Any]] = []
    if months:
        raw_milestones = [
            {"month": months[0], "label": "Mathlib4 Repo Genesis", "kind": "genesis"},
            {
                "month": peak_port_month,
                "label": f"Peak Lean 4 Port Wave ({monthly_pr_kinds[peak_port_month][1]} port PRs/mo)",
                "kind": "port",
            },
            {"month": "2023-07", "label": "Lean 3 → Lean 4 Port Complete", "kind": "milestone"},
            {
                "month": peak_pr_month,
                "label": f"Peak PR Velocity ({monthly_prs[peak_pr_month]} PRs/mo)",
                "kind": "peak",
            },
            {
                "month": months[-1],
                "label": f"Current HEAD ({len(alive_files):,} .lean files)",
                "kind": "head",
            },
        ]
        milestones = [
            {**ms, "idx": months.index(ms["month"])}
            for ms in raw_milestones
            if ms["month"] in months
        ]

    dt = time.time() - t0
    print(
        f"  git log processed {total_commits:,} commits ({total_prs:,} PRs) across {len(months)} months in {dt:.1f}s"
    )

    timeline = {
        "months": months,
        "minTs": min_ts,
        "maxTs": max_ts,
        "totalCommits": total_commits,
        "totalPrs": total_prs,
        "monthlyCommits": [monthly_commits[m] for m in months],
        "monthlyPrs": [monthly_prs[m] for m in months],
        "monthlyAdded": [monthly_added[m] for m in months],
        "monthlyModified": [monthly_modified[m] for m in months],
        "monthlyDeleted": [monthly_deleted[m] for m in months],
        "continentFiles": cont_files_ts,
        "continentLoc": cont_loc_ts,
        "topAreaNames": [*top_area_names, "Other Areas"],
        "topAreaFiles": top_area_files_ts,
        "entityCounts": ent_counts_ts,
        "prKindCounts": pr_kinds_ts,
        "areaMonthlyFiles": area_monthly_files,
        "milestones": milestones,
        "shockwaves": shockwaves,
    }
    return file_hist, timeline


def decode_fs_text(raw: str) -> str:
    """Recover valid UTF-8 text from POSIX ASCII-locale surrogateescape paths."""
    try:
        raw.encode("utf-8")
        return raw
    except UnicodeEncodeError:
        return raw.encode("utf-8", errors="surrogateescape").decode("utf-8", errors="replace")


def extract_mathlib4(repo_root: Path, out_json: Path, max_embed_files: int = 180) -> dict[str, Any]:
    t0 = time.time()
    root_resolved = repo_root.resolve(strict=True)
    git_env = sanitized_git_env()
    try:
        head_sha = subprocess.check_output(
            [*_safe_git_prefix(repo_root), "rev-parse", "--short", "HEAD"],
            text=True,
            stderr=subprocess.DEVNULL,
            env=git_env,
            timeout=15,
        ).strip()
    except (subprocess.SubprocessError, OSError):
        head_sha = "uncommitted"
    try:
        head_date = subprocess.check_output(
            [
                *_safe_git_prefix(repo_root),
                "log",
                "-1",
                "--no-show-signature",
                "--no-textconv",
                "--no-ext-diff",
                "--format=%cs",
            ],
            text=True,
            stderr=subprocess.DEVNULL,
            env=git_env,
            timeout=15,
        ).strip()
    except (subprocess.SubprocessError, OSError):
        head_date = "unknown"

    # 1. Discover all .lean files across Mathlib/, MathlibTest/, Archive/, Counterexamples/
    #    Skip symlinks and enforce strict containment inside repo_root.
    lean_files: list[tuple[str, Path]] = []
    walk_errors: list[str] = []

    def _on_walk_error(err: OSError) -> None:
        target = str(err.filename or err)
        walk_errors.append(target)
        print(
            f"warning: skipping unreadable directory {target}: {err.strerror or err}",
            file=sys.stderr,
        )

    scan_roots = ("Mathlib", "MathlibTest", "Archive", "Counterexamples")
    for sr in scan_roots:
        sr_path = repo_root / sr
        if sr_path.is_symlink() or not sr_path.is_dir():
            continue
        for cur_root, dirs, files in os.walk(sr_path, followlinks=False, onerror=_on_walk_error):
            cur_p = Path(cur_root)
            dirs[:] = sorted(
                d for d in dirs if not d.startswith(".") and not (cur_p / d).is_symlink()
            )
            for fn in sorted(files):
                if fn.endswith(".lean"):
                    fp = cur_p / fn
                    if fp.is_symlink():
                        continue
                    try:
                        resolved_fp = fp.resolve(strict=True)
                    except OSError:
                        continue
                    if not resolved_fp.is_relative_to(root_resolved):
                        continue
                    rel = decode_fs_text(fp.relative_to(repo_root).as_posix())
                    lean_files.append((rel, resolved_fp))
    # Note: omit auto-generated Mathlib.lean root barrel so every edge is a true mathematical import.

    print(f"Scanning {len(lean_files):,} .lean files in {repo_root} ({head_sha} @ {head_date})...")

    # 2. Scan every .lean file for LOC, entity anatomy, imports, and landmark declarations
    mod_to_idx: dict[str, int] = {}
    raw_files: list[dict[str, Any]] = []
    area_ent_sums: dict[str, list[float]] = defaultdict(lambda: [0.0] * 9)  # [loc, e0..e7]
    area_counts: Counter[str] = Counter()
    head_file_ent_map: dict[str, tuple[int, list[int]]] = {}

    for idx, (rel, fp) in enumerate(lean_files):
        area, pkg, subpkg, mod_name = classify_path_hierarchy(rel)
        loc, nbytes, ents, axioms, sorries, imports, syms = scan_lean_file(fp)
        mod_to_idx[mod_name] = idx
        head_file_ent_map[rel] = (loc, ents)
        area_counts[area] += 1
        area_ent_sums[area][0] += loc
        for k in range(8):
            area_ent_sums[area][k + 1] += ents[k]
        raw_files.append(
            {
                "i": idx,
                "p": rel,
                "resolved_fp": fp,
                "n": posixpath.basename(rel),
                "mod": mod_name,
                "area": area,
                "pkg": pkg,
                "subpkg": subpkg,
                "loc": loc,
                "b": nbytes,
                "ents": ents,
                "ax": axioms,
                "sor": sorries,
                "imports": imports,
                "syms": syms,
            }
        )

    n_files = len(raw_files)
    print(f"  parsed {n_files:,} modules in {time.time() - t0:.1f}s")

    # 3. Resolve exact Mathlib import DAG (import Mathlib.Foo.Bar -> file index)
    out_adj: list[list[int]] = [[] for _ in range(n_files)]
    in_adj: list[list[int]] = [[] for _ in range(n_files)]
    in_deg = [0] * n_files
    out_deg = [0] * n_files
    total_edges = 0

    for rf in raw_files:
        u: int = rf["i"]
        seen_t: set[int] = set()
        for imp in rf["imports"]:
            v = mod_to_idx.get(imp)
            if v is not None and v != u and v not in seen_t:
                seen_t.add(v)
                out_adj[u].append(v)
                in_adj[v].append(u)
                out_deg[u] += 1
                in_deg[v] += 1
                total_edges += 1

    # 4. Exact DAG Topological Depth (L0 = bedrock 0-import leaves -> Lmax = apex theorems)
    #    u imports v => u sits ABOVE v => depth[u] = max(depth[v] + 1)
    rem_deps = out_deg[:]
    queue = [i for i in range(n_files) if rem_deps[i] == 0]
    topo_order: list[int] = []
    depth = [0] * n_files
    qi = 0
    while qi < len(queue):
        v = queue[qi]
        qi += 1
        topo_order.append(v)
        dv = depth[v] + 1
        for u in in_adj[v]:
            if dv > depth[u]:
                depth[u] = dv
            rem_deps[u] -= 1
            if rem_deps[u] == 0:
                queue.append(u)
    max_depth = max(depth) if depth else 1

    # 5. Exact Transitive Watershed Blast Radius (how many downstream modules import v transitively!)
    #    Fast Kahn bitset pass on acyclic DAGs; Tarjan SCC condensation fallback when cycles exist.
    t_ws = time.time()
    cycle_files = 0
    if len(topo_order) == n_files:
        downstream_mask = [1 << i for i in range(n_files)]
        for v in reversed(topo_order):
            m = downstream_mask[v]
            for dep in out_adj[v]:
                downstream_mask[dep] |= m
        watershed_cnt = [downstream_mask[i].bit_count() - 1 for i in range(n_files)]
        downstream_mask.clear()
    else:
        # Iterative Tarjan SCC condensation so import cycles still yield exact depth & watersheds
        index_counter = 0
        indices = [-1] * n_files
        lowlink = [0] * n_files
        on_stack = [False] * n_files
        tarjan_stack: list[int] = []
        sccs: list[list[int]] = []
        scc_of = [-1] * n_files

        for start_v in range(n_files):
            if indices[start_v] != -1:
                continue
            call_stack: list[tuple[int, int]] = [(start_v, 0)]
            indices[start_v] = lowlink[start_v] = index_counter
            index_counter += 1
            tarjan_stack.append(start_v)
            on_stack[start_v] = True
            while call_stack:
                v, ei = call_stack[-1]
                if ei < len(out_adj[v]):
                    call_stack[-1] = (v, ei + 1)
                    w = out_adj[v][ei]
                    if indices[w] == -1:
                        indices[w] = lowlink[w] = index_counter
                        index_counter += 1
                        tarjan_stack.append(w)
                        on_stack[w] = True
                        call_stack.append((w, 0))
                    elif on_stack[w]:
                        if indices[w] < lowlink[v]:
                            lowlink[v] = indices[w]
                else:
                    call_stack.pop()
                    if call_stack:
                        parent = call_stack[-1][0]
                        if lowlink[v] < lowlink[parent]:
                            lowlink[parent] = lowlink[v]
                    if lowlink[v] == indices[v]:
                        cid = len(sccs)
                        comp: list[int] = []
                        while True:
                            w = tarjan_stack.pop()
                            on_stack[w] = False
                            scc_of[w] = cid
                            comp.append(w)
                            if w == v:
                                break
                        if len(comp) > 1:
                            cycle_files += len(comp)
                        sccs.append(comp)

        n_scc = len(sccs)
        scc_out: list[set[int]] = [set() for _ in range(n_scc)]
        scc_in: list[set[int]] = [set() for _ in range(n_scc)]
        for u in range(n_files):
            cu = scc_of[u]
            for v in out_adj[u]:
                cv = scc_of[v]
                if cu != cv:
                    scc_out[cu].add(cv)
                    scc_in[cv].add(cu)

        scc_rem = [len(scc_out[c]) for c in range(n_scc)]
        sq = [c for c in range(n_scc) if scc_rem[c] == 0]
        scc_topo: list[int] = []
        scc_depth = [0] * n_scc
        sqi = 0
        while sqi < len(sq):
            c = sq[sqi]
            sqi += 1
            scc_topo.append(c)
            dc = scc_depth[c] + 1
            for cu in scc_in[c]:
                if dc > scc_depth[cu]:
                    scc_depth[cu] = dc
                scc_rem[cu] -= 1
                if scc_rem[cu] == 0:
                    sq.append(cu)

        for u in range(n_files):
            depth[u] = scc_depth[scc_of[u]]
        max_depth = max(depth) if depth else 1

        scc_mask = [0] * n_scc
        for cid, comp in enumerate(sccs):
            m = 0
            for u in comp:
                m |= 1 << u
            scc_mask[cid] = m
        for cid in reversed(scc_topo):
            m = scc_mask[cid]
            for dep_c in scc_out[cid]:
                scc_mask[dep_c] |= m
        watershed_cnt = [scc_mask[scc_of[i]].bit_count() - 1 for i in range(n_files)]
        scc_mask.clear()
    print(
        f"  resolved {total_edges:,} DAG edges, topo {len(topo_order):,}/{n_files:,} (cycleFiles={cycle_files}), max depth L{max_depth}, exact transitive watersheds in {time.time() - t_ws:.2f}s"
    )

    # 6. Build Multi-Granularity Aggregations: Areas -> Packages -> Sub-Packages
    area_names = sorted(area_counts.keys(), key=lambda a: (-area_counts[a], a))
    area_to_idx = {a: i for i, a in enumerate(area_names)}
    area_avg_ents = {
        a: (
            area_ent_sums[a][0] / max(1, area_counts[a]),
            [area_ent_sums[a][k + 1] / max(1, area_counts[a]) for k in range(8)],
        )
        for a in area_names
    }

    # 7. Extract Full Real Git PR History & Code River Series
    file_hist, timeline = extract_git_history(
        repo_root, head_file_ent_map, area_avg_ents, area_to_idx
    )
    min_ts = timeline["minTs"]
    span_ts = max(1, timeline["maxTs"] - min_ts)

    # Assign normalized birth/mod times + PR churn to every file
    for rf in raw_files:
        fh = file_hist.get(rf["p"])
        if fh:
            rf["bt"] = round((fh["bt"] - min_ts) / span_ts, 4)
            rf["mt"] = round((fh["mt"] - min_ts) / span_ts, 4)
            rf["prs"] = fh["prs"]
            rf["cm"] = fh["cm"]
        else:
            rf["bt"] = 0.5
            rf["mt"] = 0.5
            rf["prs"] = 1
            rf["cm"] = 1

    # Build Areas table
    areas_out: list[dict[str, Any]] = []
    for ai, aname in enumerate(area_names):
        afiles = [rf for rf in raw_files if rf["area"] == aname]
        ci = AREA_TO_CONTINENT.get(aname, len(CONTINENTS) - 1)
        ents_sum = [sum(rf["ents"][k] for rf in afiles) for k in range(8)]
        depths_a: list[int] = [depth[int(rf["i"])] for rf in afiles]
        areas_out.append(
            {
                "i": ai,
                "id": aname,
                "label": aname,
                "cont": ci,
                "color": CONTINENTS[ci]["color"],
                "dark": CONTINENTS[ci]["dark"],
                "files": len(afiles),
                "loc": sum(rf["loc"] for rf in afiles),
                "decls": sum(ents_sum[:7]),
                "ents": ents_sum,
                "sorries": sum(rf["sor"] for rf in afiles),
                "prs": sum(rf["prs"] for rf in afiles),
                "avgDepth": round(sum(depths_a) / max(1, len(depths_a)), 1),
                "maxDepth": max(depths_a) if depths_a else 0,
                "maxWs": max((watershed_cnt[int(rf["i"])] for rf in afiles), default=0),
                "spark": timeline["areaMonthlyFiles"].get(aname, []),
            }
        )

    # Area <-> Area coupling matrix (directed: source area imports target area)
    area_edge_counts: Counter[tuple[int, int]] = Counter()
    for u, deps in enumerate(out_adj):
        ua = area_to_idx[raw_files[u]["area"]]
        for v in deps:
            va = area_to_idx[raw_files[v]["area"]]
            area_edge_counts[(ua, va)] += 1
    area_edges = [
        [ua, va, cnt]
        for (ua, va), cnt in sorted(area_edge_counts.items(), key=lambda kv: -kv[1])
        if ua != va
    ]

    # Build Packages table (Level 1: ~594 2nd-level packages!)
    pkg_groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for rf in raw_files:
        pkg_groups[rf["pkg"]].append(rf)
    pkg_names = sorted(pkg_groups.keys(), key=lambda pk: (-len(pkg_groups[pk]), pk))
    pkg_to_idx = {pk: i for i, pk in enumerate(pkg_names)}

    pkgs_out: list[dict[str, Any]] = []
    for pi, pk in enumerate(pkg_names):
        pfiles = pkg_groups[pk]
        ai = area_to_idx[pfiles[0]["area"]]
        ci = AREA_TO_CONTINENT.get(pfiles[0]["area"], len(CONTINENTS) - 1)
        ents_sum = [sum(rf["ents"][k] for rf in pfiles) for k in range(8)]
        p_depths: list[int] = [depth[int(rf["i"])] for rf in pfiles]
        p_ws: list[int] = [watershed_cnt[int(rf["i"])] for rf in pfiles]
        # Top landmark file inside package (for instant VizDoc drill!)
        top_f = max(
            pfiles,
            key=lambda r: float(watershed_cnt[int(r["i"])] * 2 + r["loc"] * 0.2 + r["prs"] * 8),
        )
        pkgs_out.append(
            {
                "i": pi,
                "id": pk,
                "short": pk.split(".", 1)[1] if "." in pk else pk,
                "a": ai,
                "c": ci,
                "files": len(pfiles),
                "loc": sum(rf["loc"] for rf in pfiles),
                "decls": sum(ents_sum[:7]),
                "ents": ents_sum,
                "prs": sum(rf["prs"] for rf in pfiles),
                "bt": round(min(rf["bt"] for rf in pfiles), 4),
                "mt": round(max(rf["mt"] for rf in pfiles), 4),
                "avgD": round(sum(p_depths) / max(1, len(p_depths)), 1),
                "maxWs": max(p_ws) if p_ws else 0,
                "inD": 0,
                "outD": 0,
                "topFile": top_f["i"],
            }
        )

    # Package <-> Package edges (keep top 2,500 cross-package directed highways for crisp Plate M2/M5 rendering!)
    pkg_edge_counts: Counter[tuple[int, int]] = Counter()
    for u, deps in enumerate(out_adj):
        up = pkg_to_idx[raw_files[u]["pkg"]]
        for v in deps:
            vp = pkg_to_idx[raw_files[v]["pkg"]]
            if up != vp:
                pkg_edge_counts[(up, vp)] += 1
    for (up, vp), cnt in pkg_edge_counts.items():
        pkgs_out[up]["outD"] += cnt
        pkgs_out[vp]["inD"] += cnt
    pkg_edges = [
        [up, vp, cnt]
        for (up, vp), cnt in sorted(pkg_edge_counts.items(), key=lambda kv: -kv[1])[:2800]
    ]

    # Build Sub-Packages table (Level 2)
    subpkg_groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for rf in raw_files:
        subpkg_groups[rf["subpkg"]].append(rf)
    subpkg_names = sorted(subpkg_groups.keys())
    subpkg_to_idx = {sp: i for i, sp in enumerate(subpkg_names)}
    subpkgs_out: list[dict[str, Any]] = [
        {
            "i": si,
            "id": sp,
            "p": pkg_to_idx[subpkg_groups[sp][0]["pkg"]],
            "a": area_to_idx[subpkg_groups[sp][0]["area"]],
            "files": len(subpkg_groups[sp]),
            "loc": sum(rf["loc"] for rf in subpkg_groups[sp]),
            "decls": sum(sum(rf["ents"][:7]) for rf in subpkg_groups[sp]),
            "prs": sum(rf["prs"] for rf in subpkg_groups[sp]),
            "maxWs": max(watershed_cnt[int(rf["i"])] for rf in subpkg_groups[sp]),
        }
        for si, sp in enumerate(subpkg_names)
    ]

    # Build Depth-Stratified Entity Anatomy Profile (for Plate M3: Bedrock L0 -> Apex Lmax ThemeRiver!)
    n_depth_bins = 28
    depth_entity_profile = [[0] * n_depth_bins for _ in range(len(ENTITY_META))]
    depth_file_profile = [0] * n_depth_bins
    depth_cont_profile = [[0] * n_depth_bins for _ in range(len(CONTINENTS))]
    for rf in raw_files:
        b = min(n_depth_bins - 1, int((depth[int(rf["i"])] / max(1, max_depth)) * n_depth_bins))
        depth_file_profile[b] += 1
        ci = AREA_TO_CONTINENT.get(rf["area"], len(CONTINENTS) - 1)
        depth_cont_profile[ci][b] += 1
        for k in range(len(ENTITY_META)):
            depth_entity_profile[k][b] += rf["ents"][k]

    # Select top landmark .lean files to embed FULL raw source text for VizDoc L1-L4 inspection!
    # Guarantee: top 80 highest-watershed core hubs + top 3 flagship files per area + top 25 highest-PR files!
    embed_indices: set[int] = set()
    by_ws = sorted(range(n_files), key=lambda i: -watershed_cnt[i])
    embed_indices.update(by_ws[:75])
    by_pr = sorted(range(n_files), key=lambda i: -int(raw_files[i]["prs"]))
    embed_indices.update(by_pr[:30])
    for aname in area_names:
        af: list[int] = [int(rf["i"]) for rf in raw_files if rf["area"] == aname]
        af.sort(
            key=lambda i: (
                -float(watershed_cnt[i] * 2 + raw_files[i]["loc"] * 0.5 + raw_files[i]["prs"] * 5)
            )
        )
        embed_indices.update(af[:3])
    # Cap cleanly to max_embed_files keeping highest watershed/area coverage
    ordered_embed = sorted(
        embed_indices,
        key=lambda i: (
            -float(watershed_cnt[i] * 3 + raw_files[i]["prs"] * 10 + raw_files[i]["loc"] * 0.1)
        ),
    )[:max_embed_files]
    embed_set = set(ordered_embed)

    content_archive: dict[str, str] = {}
    for i in ordered_embed:
        rel = raw_files[i]["p"]
        fp: Path = raw_files[i]["resolved_fp"]
        try:
            if fp.stat().st_size > 450_000:
                continue
            txt = fp.read_text(encoding="utf-8", errors="replace")
            if len(txt) <= 450_000:
                content_archive[rel] = txt
        except OSError:
            pass

    # Compact file records for ALL ~9,350 files!
    # Format per file: [i, p, aIdx, pIdx, spIdx, loc, decls, inD, outD, depth, ws, prs, bt, mt, ents8, hasFull, syms]
    files_compact: list[list[Any]] = []
    for rf in raw_files:
        i = int(rf["i"])
        files_compact.append(
            [
                i,
                rf["p"],
                area_to_idx[rf["area"]],
                pkg_to_idx[rf["pkg"]],
                subpkg_to_idx[rf["subpkg"]],
                rf["loc"],
                sum(rf["ents"][:7]),
                in_deg[i],
                out_deg[i],
                depth[i],
                watershed_cnt[i],
                rf["prs"],
                rf["bt"],
                rf["mt"],
                rf["ents"],
                1 if rf["p"] in content_archive else 0,
                rf["syms"][:10],
            ]
        )

    # Top 40 highest-watershed axiomatic chokepoint hubs with exact direct dependents/dependencies
    top_hubs: list[dict[str, Any]] = []
    for i in by_ws[:40]:
        rf = raw_files[i]
        top_hubs.append(
            {
                "i": i,
                "p": rf["p"],
                "mod": rf["mod"],
                "a": area_to_idx[rf["area"]],
                "pkg": pkg_to_idx[rf["pkg"]],
                "loc": rf["loc"],
                "decls": sum(rf["ents"][:7]),
                "depth": depth[i],
                "inD": in_deg[i],
                "outD": out_deg[i],
                "ws": watershed_cnt[i],
                "prs": rf["prs"],
                "ents": rf["ents"],
            }
        )

    # File-level edges ONLY for top 250 hubs & embedded files so hover chords work cleanly without bloating JSON!
    interesting = embed_set | set(by_ws[:150])
    hub_file_edges: list[list[int]] = []
    for u in interesting:
        for v in out_adj[u]:
            if v in interesting:
                hub_file_edges.append([u, v])

    total_ents = [sum(rf["ents"][k] for rf in raw_files) for k in range(8)]
    total_loc = sum(rf["loc"] for rf in raw_files)
    total_decls = sum(total_ents[:7])

    # Drop duplicate areaMonthlyFiles from timeline (already stored per area in areas_out[].spark)
    timeline_clean = {k: v for k, v in timeline.items() if k != "areaMonthlyFiles"}

    payload: dict[str, Any] = {
        "schema": "mathlib4-atlas/1",
        "repo": "leanprover-community/mathlib4",
        "headSha": head_sha,
        "headDate": head_date,
        "stats": {
            "files": n_files,
            "areas": len(areas_out),
            "packages": len(pkgs_out),
            "subpackages": len(subpkgs_out),
            "edges": total_edges,
            "loc": total_loc,
            "decls": total_decls,
            "ents": total_ents,
            "maxDepth": max_depth,
            "totalCommits": timeline["totalCommits"],
            "totalPrs": timeline["totalPrs"],
            "embeddedFiles": len(content_archive),
            "cycleFiles": cycle_files,
            "sorries": sum(rf["sor"] for rf in raw_files),
            "walkErrors": len(walk_errors),
        },
        "continents": CONTINENTS,
        "entityMeta": ENTITY_META,
        "prKindMeta": PR_KIND_META,
        "areas": areas_out,
        "areaEdges": area_edges,
        "packages": pkgs_out,
        "pkgEdges": pkg_edges,
        "subpackages": subpkgs_out,
        "files": files_compact,
        "topHubs": top_hubs,
        "hubEdges": hub_file_edges,
        "depthProfile": {
            "bins": n_depth_bins,
            "maxDepth": max_depth,
            "files": depth_file_profile,
            "entities": depth_entity_profile,
            "continents": depth_cont_profile,
        },
        "timeline": timeline_clean,
    }

    out_json.parent.mkdir(parents=True, exist_ok=True)
    raw_data = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    write_text_atomic(out_json, raw_data, encoding="utf-8")

    # Also write deterministic gzipped content archive beside it
    raw_arch = json.dumps(content_archive, separators=(",", ":"), ensure_ascii=False).encode(
        "utf-8"
    )
    arch_gz = gzip.compress(raw_arch, compresslevel=6, mtime=0)
    arch_path = out_json.with_suffix(".content.gz.b64")
    write_text_atomic(arch_path, base64.b64encode(arch_gz).decode("ascii"), encoding="utf-8")

    print(
        f"Extracted mathlib4 ({head_sha}): {n_files:,} files, {len(areas_out)} areas, "
        f"{len(pkgs_out)} pkgs, {len(subpkgs_out)} subpkgs, {total_edges:,} DAG edges, "
        f"{total_loc:,} LOC, {total_decls:,} decls, {timeline['totalPrs']:,} PRs "
        f"-> {len(raw_data) / 1024:.0f} KiB JSON + {len(arch_gz) / 1024:.0f} KiB gzipped sources ({len(content_archive)} files) "
        f"in {time.time() - t0:.1f}s"
    )
    return payload


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--max-embed", type=int, default=180)
    args = ap.parse_args()
    extract_mathlib4(args.repo, args.out, max_embed_files=args.max_embed)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
