"""Hardened Git environment sanitization and commit history collection for vizz."""

from __future__ import annotations

import os
import subprocess
import sys
from collections import Counter
from collections.abc import Mapping
from pathlib import Path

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


def sanitized_git_env(extra_env: Mapping[str, str] | None = None) -> dict[str, str]:
    """Return a copy of ``os.environ`` stripped of git-repo override variables and
    isolated from host system/global git configs."""
    env = {k: v for k, v in os.environ.items() if k not in _GIT_ENV_STRIP}
    env["GIT_CONFIG_NOSYSTEM"] = "1"
    env["GIT_CONFIG_GLOBAL"] = "/dev/null"
    if extra_env:
        env.update(extra_env)
    return env


def safe_git_prefix(repo_root: Path) -> list[str]:
    """Build a hardened ``git`` CLI prefix immune to untrusted ``.git/config`` hooks
    and with C-style octal path quoting disabled for non-ASCII filenames."""
    return [
        "git",
        "--no-pager",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.quotepath=false",
        "-c",
        "gpg.program=/bin/false",
        "-c",
        "log.showSignature=false",
        "-c",
        "diff.external=",
        "-C",
        str(repo_root),
    ]


def collect_git_history(repo_root: Path) -> dict[str, tuple[int, int, int]]:
    """Return ``{rel_path: (born_ts, mod_ts, commit_count)}`` from real git history.

    Paths are relative to ``repo_root`` (stripping the subdirectory prefix when
    ``repo_root`` is nested inside a larger Git checkout). Returns an empty dict
    for non-Git directories and emits a warning on ``sys.stderr`` when ``git log``
    fails (including repositories with zero commits).
    """
    git_prefix = safe_git_prefix(repo_root)
    env = sanitized_git_env()
    try:
        probe = subprocess.run(
            [*git_prefix, "rev-parse", "--show-prefix"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=15,
            env=env,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        print(f"warning: git history probe failed for {repo_root}: {exc}", file=sys.stderr)
        return {}
    if probe.returncode != 0:
        return {}
    prefix = probe.stdout.rstrip("\r\n")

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
            encoding="utf-8",
            errors="replace",
            stderr=subprocess.PIPE,
            timeout=15,
            env=env,
        )
    except subprocess.CalledProcessError as exc:
        stderr_text = (exc.stderr or "").strip()
        detail = stderr_text.splitlines()[0] if stderr_text else str(exc)
        print(f"warning: git history unavailable for {repo_root}: {detail}", file=sys.stderr)
        return {}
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
