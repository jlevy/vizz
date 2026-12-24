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
        "GIT_CONFIG",
        "GIT_CONFIG_COUNT",
        "GIT_CONFIG_PARAMETERS",
        "GIT_EXTERNAL_DIFF",
        "GIT_PAGER",
        "GIT_SSH",
        "GIT_SSH_COMMAND",
        "GIT_SEQUENCE_EDITOR",
        "GIT_EDITOR",
        "GIT_EXEC_PATH",
        "GIT_NAMESPACE",
        "GIT_PREFIX",
        "GIT_SUPER_PREFIX",
        "GIT_CEILING_DIRECTORIES",
        "GIT_DISCOVERY_ACROSS_FILESYSTEM",
    }
)

_GIT_ENV_STRIP_PREFIXES: tuple[str, ...] = (
    "GIT_CONFIG_KEY_",
    "GIT_CONFIG_VALUE_",
)


def _should_strip_git_env(key: str) -> bool:
    return key in _GIT_ENV_STRIP or key.startswith(_GIT_ENV_STRIP_PREFIXES)


def sanitized_git_env(extra: Mapping[str, str] | None = None) -> dict[str, str]:
    """Return a copy of ``os.environ`` stripped of git-repo and config override
    variables and isolated from host system/global git configs."""
    env = {k: v for k, v in os.environ.items() if not _should_strip_git_env(k)}
    env["GIT_CONFIG_NOSYSTEM"] = "1"
    env["GIT_CONFIG_GLOBAL"] = os.devnull
    if extra:
        env.update(extra)
    return env


def safe_git_prefix(repo_root: Path) -> list[str]:
    """Build a hardened ``git`` CLI prefix immune to untrusted ``.git/config`` hooks,
    relative-diff / encoding overrides, and C-style octal path quoting."""
    disabled_program = os.devnull
    return [
        "git",
        "--no-pager",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.quotepath=false",
        "-c",
        "diff.relative=false",
        "-c",
        "i18n.logOutputEncoding=utf-8",
        "-c",
        f"gpg.program={disabled_program}",
        "-c",
        f"gpg.openpgp.program={disabled_program}",
        "-c",
        f"gpg.ssh.program={disabled_program}",
        "-c",
        f"gpg.x509.program={disabled_program}",
        "-c",
        "log.showSignature=false",
        "-c",
        "diff.external=",
        "-C",
        str(repo_root),
    ]


def _warn_stderr(message: str) -> None:
    """Write a warning to ``sys.stderr`` safely even under strict ASCII/C locales."""
    try:
        print(message, file=sys.stderr)
    except UnicodeEncodeError:
        safe = message.encode("ascii", errors="backslashreplace").decode("ascii")
        print(safe, file=sys.stderr)


def collect_git_history(
    repo_root: Path,
    timeout: float = 15.0,
) -> dict[str, tuple[int, int, int]]:
    """Return ``{rel_path: (born_ts, mod_ts, commit_count)}`` from real git history.

    Paths are relative to ``repo_root`` (stripping the subdirectory prefix when
    ``repo_root`` is nested inside a larger Git checkout). Returns an empty dict
    for non-Git directories or bare/``.git`` directories, and emits a warning on
    ``sys.stderr`` when ``git log`` fails (including repositories with zero commits).
    """
    if timeout <= 0:
        raise ValueError(f"timeout must be positive, got {timeout}")

    git_prefix = safe_git_prefix(repo_root)
    env = sanitized_git_env()
    try:
        probe = subprocess.run(
            [*git_prefix, "rev-parse", "--is-inside-work-tree", "--show-prefix"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            env=env,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        _warn_stderr(f"warning: git history probe failed for {repo_root}: {exc}")
        return {}
    if probe.returncode != 0:
        return {}

    inside_flag, _, prefix_rest = probe.stdout.partition("\n")
    if inside_flag.strip() != "true":
        return {}
    prefix = prefix_rest.rstrip("\r\n")

    try:
        out = subprocess.check_output(
            [
                *git_prefix,
                "log",
                "-z",
                "--no-show-signature",
                "--no-textconv",
                "--no-ext-diff",
                "--format=%x00COMMIT:%ct",
                "--name-only",
                "--",
                ".",
            ],
            text=True,
            encoding="utf-8",
            errors="replace",
            stderr=subprocess.PIPE,
            timeout=timeout,
            env=env,
        )
    except subprocess.CalledProcessError as exc:
        stderr_text = (exc.stderr or "").strip()
        detail = stderr_text.splitlines()[0] if stderr_text else str(exc)
        _warn_stderr(f"warning: git history unavailable for {repo_root}: {detail}")
        return {}
    except (OSError, subprocess.SubprocessError) as exc:
        _warn_stderr(f"warning: git history unavailable for {repo_root}: {exc}")
        return {}

    born: dict[str, int] = {}
    mod: dict[str, int] = {}
    cnt: Counter[str] = Counter()
    cur_ts: int | None = None
    expect_first_path = False

    # With `-z --format=%x00COMMIT:%ct --name-only`, each commit header is preceded by an
    # empty NUL-separated token (`""`), which can never occur as a real Git tree path,
    # followed by `COMMIT:<ct>`, and then the first path token begins with `\n`.
    tokens = out.split("\x00")
    i = 0
    n_tokens = len(tokens)
    while i < n_tokens:
        tok = tokens[i]
        if tok == "":
            if i + 1 < n_tokens and tokens[i + 1].startswith("COMMIT:"):
                raw_ts = tokens[i + 1][7:]
                try:
                    cur_ts = int(raw_ts)
                except ValueError:
                    cur_ts = None
                expect_first_path = True
                i += 2
                continue
            i += 1
            continue

        if cur_ts is not None:
            p = tok[1:] if (expect_first_path and tok.startswith("\n")) else tok
            expect_first_path = False
            p = p.rstrip("\r\n")
            if prefix and p.startswith(prefix):
                p = p[len(prefix) :]
            if p:
                cnt[p] += 1
                if p not in mod or cur_ts > mod[p]:
                    mod[p] = cur_ts
                if p not in born or cur_ts < born[p]:
                    born[p] = cur_ts
        i += 1

    return {p: (born[p], mod[p], cnt[p]) for p in cnt}
