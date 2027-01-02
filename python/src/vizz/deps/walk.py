"""Bounded, zero-subprocess ``.gitignore``-aware repository directory walker.

Prunes build/cache directories and gitignored paths (root and nested ``.gitignore``
plus ``.git/info/exclude``) *before* descending into them, keeping lockfile and
supply-chain config discovery fast even when a repository contains large ignored
trees such as ``attic/`` or local scratch worktrees.
"""

from __future__ import annotations

import os
import re
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

DEFAULT_SKIP_DIRS: frozenset[str] = frozenset(
    {
        ".git",
        "node_modules",
        "target",
        ".venv",
        "venv",
        "dist",
        "build",
        "__pycache__",
        ".pytest_cache",
        ".mypy_cache",
        ".ruff_cache",
        ".tox",
        ".eggs",
        ".next",
        ".nuxt",
        ".lake",
    }
)


@dataclass(frozen=True, slots=True)
class _GitignoreRule:
    negated: bool
    dir_only: bool
    anchored: bool
    regex: re.Pattern[str]


def _strip_unescaped_trailing_spaces(line: str) -> str:
    end = len(line)
    while end > 0 and line[end - 1] == " ":
        bs = 0
        idx = end - 2
        while idx >= 0 and line[idx] == "\\":
            bs += 1
            idx -= 1
        if bs % 2 == 1:
            break
        end -= 1
    return line[:end]


def _glob_to_regex(pattern: str) -> re.Pattern[str]:
    """Translate a gitignore glob pattern into a compiled anchored regular expression."""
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
                # Handle **/ (zero or more directory segments)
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
                if pattern[j] == "\\" and j + 1 < n:
                    j += 2
                else:
                    j += 1
            if j >= n:
                out.append(re.escape("["))
                i += 1
            else:
                body = pattern[i + 1 : j]
                if body.startswith("!"):
                    body = "^" + body[1:]
                out.append(f"[{body}]")
                i = j + 1
            continue
        out.append(re.escape(ch))
        i += 1
    out.append("$")
    return re.compile("".join(out))


def _parse_gitignore_line(raw: str) -> _GitignoreRule | None:
    line = _strip_unescaped_trailing_spaces(raw.rstrip("\r\n"))
    if not line:
        return None
    if line.startswith("#"):
        return None

    negated = False
    if line.startswith("!"):
        negated = True
        line = line[1:]
    elif line.startswith(r"\#") or line.startswith(r"\!"):
        line = line[1:]

    if not line:
        return None

    dir_only = False
    if line.endswith("/") and not line.endswith(r"\/"):
        dir_only = True
        line = line.rstrip("/")
        if not line:
            return None

    anchored = line.startswith("/") or ("/" in line)
    if line.startswith("/"):
        line = line[1:]
    if not line:
        return None

    try:
        regex = _glob_to_regex(line)
    except re.error:
        return None
    return _GitignoreRule(negated=negated, dir_only=dir_only, anchored=anchored, regex=regex)


def _read_gitignore_file(path: Path) -> list[_GitignoreRule]:
    if not path.is_file():
        return []
    try:
        text = path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return []
    rules: list[_GitignoreRule] = []
    for raw in text.splitlines():
        parsed = _parse_gitignore_line(raw)
        if parsed is not None:
            rules.append(parsed)
    return rules


def _is_path_ignored(
    rel_posix: str,
    *,
    is_dir: bool,
    rule_stack: list[tuple[str, list[_GitignoreRule]]],
) -> bool:
    ignored = False
    for base_posix, rules in rule_stack:
        if base_posix:
            prefix = base_posix + "/"
            if not rel_posix.startswith(prefix):
                continue
            sub = rel_posix[len(prefix) :]
        else:
            sub = rel_posix
        if not sub:
            continue
        basename = sub.rsplit("/", 1)[-1]
        for rule in rules:
            if rule.dir_only and not is_dir:
                continue
            target = sub if rule.anchored else basename
            if rule.regex.match(target) is not None:
                ignored = not rule.negated
    return ignored


def walk_non_ignored_repo(
    root: Path,
    *,
    max_depth: int = 4,
    skip_dirs: frozenset[str] = DEFAULT_SKIP_DIRS,
) -> Iterator[tuple[Path, list[str]]]:
    """Yield ``(directory_path, sorted_non_ignored_filenames)`` up to ``max_depth``.

    Skips directories in ``skip_dirs`` and prunes directories ignored by root or
    nested ``.gitignore`` rules (plus ``.git/info/exclude``) before descending.
    Does not follow directory symlinks and spawns zero subprocesses.
    """
    resolved_root = root.resolve()
    if not resolved_root.exists() or not resolved_root.is_dir():
        return

    rules_by_dir: dict[str, list[tuple[str, list[_GitignoreRule]]]] = {}

    for dirpath, dirnames, filenames in os.walk(resolved_root, followlinks=False):
        cur = Path(dirpath)
        rel_obj = cur.relative_to(resolved_root)
        rel_parts = rel_obj.parts
        rel_cur = "" if not rel_parts else rel_obj.as_posix()

        if not rel_cur:
            root_rules: list[_GitignoreRule] = []
            exclude_file = resolved_root / ".git" / "info" / "exclude"
            root_rules.extend(_read_gitignore_file(exclude_file))
            root_rules.extend(_read_gitignore_file(resolved_root / ".gitignore"))
            stack: list[tuple[str, list[_GitignoreRule]]] = [("", root_rules)] if root_rules else []
            rules_by_dir[""] = stack
        else:
            parent_obj = cur.parent.relative_to(resolved_root)
            parent_rel = "" if not parent_obj.parts else parent_obj.as_posix()
            stack = list(rules_by_dir.get(parent_rel, []))
            local_rules = _read_gitignore_file(cur / ".gitignore")
            if local_rules:
                stack.append((rel_cur, local_rules))
            rules_by_dir[rel_cur] = stack

        depth = len(rel_parts)
        if depth >= max_depth:
            dirnames[:] = []
        else:
            kept_dirs: list[str] = []
            for dname in sorted(dirnames):
                if dname in skip_dirs:
                    continue
                d_rel = f"{rel_cur}/{dname}" if rel_cur else dname
                if stack and _is_path_ignored(d_rel, is_dir=True, rule_stack=stack):
                    continue
                kept_dirs.append(dname)
            dirnames[:] = kept_dirs

        kept_files: list[str] = []
        for fname in sorted(filenames):
            if stack:
                f_rel = f"{rel_cur}/{fname}" if rel_cur else fname
                if _is_path_ignored(f_rel, is_dir=False, rule_stack=stack):
                    continue
            kept_files.append(fname)

        yield cur, kept_files


__all__ = ["DEFAULT_SKIP_DIRS", "walk_non_ignored_repo"]
