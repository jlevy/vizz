"""Bounded, zero-subprocess ``.gitignore``-aware repository directory walker and safe I/O helpers.

Prunes build/cache directories and gitignored paths (root and nested ``.gitignore``
plus ``.git/info/exclude``, including linked Git worktrees) *before* descending into
them, using an iterative linear-time glob matcher immune to regex backtracking (ReDoS).
Also provides repository-containment path and bounded file-read helpers.
"""

from __future__ import annotations

import os
import stat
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

MAX_LOCKFILE_BYTES: int = 64 * 1024 * 1024
MAX_GITIGNORE_BYTES: int = 1 * 1024 * 1024
MAX_GITIGNORE_RULES: int = 4096
_MAX_GIT_META_BYTES: int = 4096


def safe_contained_path(base: Path, rel: str, *, boundary: Path) -> Path | None:
    """Resolve ``base / rel`` and return it only if strictly contained within ``boundary``.

    Rejects NUL bytes, absolute paths (POSIX or Windows drive-prefixed), and any
    relative or symlink traversal resolving outside ``boundary.resolve()``.
    """
    if "\x00" in rel:
        return None
    if rel.startswith(("/", "\\")) or Path(rel).is_absolute():
        return None
    if len(rel) >= 2 and rel[1] == ":" and rel[0].isalpha():
        return None
    try:
        resolved_boundary = boundary.resolve()
        candidate = (base / rel).resolve()
    except (OSError, RuntimeError, ValueError):
        return None
    if not candidate.is_relative_to(resolved_boundary):
        return None
    return candidate


def read_contained_text(
    path: Path,
    *,
    boundary: Path,
    max_bytes: int = MAX_LOCKFILE_BYTES,
) -> str | None:
    """Read UTF-8 text from ``path`` if it resolves to a regular file inside ``boundary`` within ``max_bytes``."""
    if "\x00" in str(path):
        return None
    try:
        resolved_boundary = boundary.resolve()
        resolved_path = path.resolve()
    except (OSError, RuntimeError, ValueError):
        return None
    if not resolved_path.is_relative_to(resolved_boundary):
        return None
    try:
        st = resolved_path.stat()
    except OSError:
        return None
    if not stat.S_ISREG(st.st_mode) or st.st_size > max_bytes:
        return None
    try:
        with resolved_path.open("rb") as handle:
            raw = handle.read(max_bytes + 1)
    except OSError:
        return None
    if len(raw) > max_bytes:
        return None
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return None


# ── Linear-time gitignore glob matcher ────────────────────────────────────────
# Segment tokens:
#   - _ANY_DIRS: whole-segment '**' matching 0 or more path segments
#   - _ANY_SEG: matches any single path segment (used for trailing '/**' -> >=1 seg)
#   - tuple[_Atom, ...]: single-segment pattern (never crosses '/')


@dataclass(frozen=True, slots=True)
class _CharClass:
    negated: bool
    chars: frozenset[str]
    ranges: tuple[tuple[str, str], ...]

    def matches(self, ch: str) -> bool:
        hit = ch in self.chars or any(lo <= ch <= hi for lo, hi in self.ranges)
        return not hit if self.negated else hit


# Single-segment atoms:
#   "*" -> match 0+ chars in segment
#   "?" -> match any 1 char in segment
#   str (len == 1, or ("lit", ch)) -> literal char
@dataclass(frozen=True, slots=True)
class _Literal:
    ch: str


_STAR = "*"
_QMARK = "?"
_Atom = _Literal | _CharClass | str

_ANY_DIRS = "**"
_ANY_SEG = "*"
_SegToken = tuple[_Atom, ...] | str


@dataclass(frozen=True, slots=True)
class _GitignoreRule:
    negated: bool
    dir_only: bool
    anchored: bool
    segments: tuple[_SegToken, ...]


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


def _split_pattern_segments(pattern: str) -> list[str]:
    """Split a gitignore pattern on '/' outside bracket character classes."""
    segs: list[str] = []
    buf: list[str] = []
    i = 0
    n = len(pattern)
    in_class = False
    while i < n:
        ch = pattern[i]
        if ch == "\\" and i + 1 < n:
            nxt = pattern[i + 1]
            if not in_class and nxt == "/":
                segs.append("".join(buf))
                buf = []
            else:
                buf.append(ch)
                buf.append(nxt)
            i += 2
            continue
        if in_class:
            buf.append(ch)
            if ch == "]":
                in_class = False
            i += 1
            continue
        if ch == "[":
            # Only treat as a bracket class if a closing ']' exists ahead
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
            if j < n:
                in_class = True
            buf.append(ch)
            i += 1
            continue
        if ch == "/":
            segs.append("".join(buf))
            buf = []
            i += 1
            continue
        buf.append(ch)
        i += 1
    segs.append("".join(buf))
    return segs


def _parse_char_class(pattern: str, start: int) -> tuple[_CharClass | None, int]:
    """Parse ``[...]`` starting at ``start`` (after '['). Returns ``(cls, next_idx)``."""
    n = len(pattern)
    j = start
    negated = False
    if j < n and pattern[j] in ("!", "^"):
        negated = True
        j += 1
    chars: list[str] = []
    ranges: list[tuple[str, str]] = []
    first = True
    while j < n:
        if pattern[j] == "]" and not first:
            return _CharClass(
                negated=negated,
                chars=frozenset(chars),
                ranges=tuple(ranges),
            ), j + 1
        first = False
        if pattern[j] == "\\" and j + 1 < n:
            ch = pattern[j + 1]
            j += 2
        else:
            ch = pattern[j]
            j += 1
        if j + 1 < n and pattern[j] == "-" and pattern[j + 1] != "]":
            j += 1  # consume '-'
            if pattern[j] == "\\" and j + 1 < n:
                hi = pattern[j + 1]
                j += 2
            else:
                hi = pattern[j]
                j += 1
            if ch <= hi:
                ranges.append((ch, hi))
        else:
            chars.append(ch)
    return None, start


def _compile_segment(raw_seg: str) -> tuple[_Atom, ...]:
    """Compile a single non-'**' path segment into linear-time glob atoms."""
    atoms: list[_Atom] = []
    i = 0
    n = len(raw_seg)
    while i < n:
        ch = raw_seg[i]
        if ch == "\\" and i + 1 < n:
            atoms.append(_Literal(raw_seg[i + 1]))
            i += 2
            continue
        if ch == "*":
            # Collapse consecutive '*' (including intra-segment '**' like pre**suf)
            while i < n and raw_seg[i] == "*":
                i += 1
            if not atoms or atoms[-1] != _STAR:
                atoms.append(_STAR)
            continue
        if ch == "?":
            atoms.append(_QMARK)
            i += 1
            continue
        if ch == "[":
            cls, next_i = _parse_char_class(raw_seg, i + 1)
            if cls is not None:
                atoms.append(cls)
                i = next_i
                continue
            atoms.append(_Literal("["))
            i += 1
            continue
        atoms.append(_Literal(ch))
        i += 1
    return tuple(atoms)


def _compile_pattern_segments(pattern: str) -> tuple[_SegToken, ...]:
    """Compile a gitignore pattern into segment tokens following Git's ``**`` rules."""
    raw_segs = _split_pattern_segments(pattern)
    tokens: list[_SegToken] = []
    last_idx = len(raw_segs) - 1
    for idx, seg in enumerate(raw_segs):
        if seg == "**":
            if idx == last_idx:
                # Bare '**' or trailing 'a/**' matches one or more segments
                tokens.append(_ANY_SEG)
                if not tokens or tokens[-1] != _ANY_DIRS:
                    tokens.append(_ANY_DIRS)
            else:
                # Leading '**/' or middle '/**/' matches zero or more segments
                if not tokens or tokens[-1] != _ANY_DIRS:
                    tokens.append(_ANY_DIRS)
        else:
            tokens.append(_compile_segment(seg))
    return tuple(tokens)


def _match_segment(atoms: tuple[_Atom, ...], text: str) -> bool:
    """Iterative O(N * M) two-pointer matcher for one path segment (zero backtracking blowup)."""
    pi = 0
    ti = 0
    pn = len(atoms)
    tn = len(text)
    star_pi = -1
    star_ti = 0

    while ti < tn:
        if pi < pn:
            atom = atoms[pi]
            if atom == _STAR:
                star_pi = pi
                star_ti = ti
                pi += 1
                continue
            if atom == _QMARK:
                pi += 1
                ti += 1
                continue
            if isinstance(atom, _Literal):
                if atom.ch == text[ti]:
                    pi += 1
                    ti += 1
                    continue
            elif isinstance(atom, _CharClass) and atom.matches(text[ti]):
                pi += 1
                ti += 1
                continue
        if star_pi != -1:
            star_ti += 1
            ti = star_ti
            pi = star_pi + 1
            continue
        return False

    while pi < pn and atoms[pi] == _STAR:
        pi += 1
    return pi == pn


def _match_segments(tokens: tuple[_SegToken, ...], path_segs: list[str]) -> bool:
    """Iterative O(N * M) two-pointer matcher across path segments."""
    pi = 0
    ti = 0
    pn = len(tokens)
    tn = len(path_segs)
    star_pi = -1
    star_ti = 0

    while ti < tn:
        if pi < pn:
            tok = tokens[pi]
            if tok == _ANY_DIRS:
                star_pi = pi
                star_ti = ti
                pi += 1
                continue
            if tok == _ANY_SEG:
                pi += 1
                ti += 1
                continue
            if isinstance(tok, tuple) and _match_segment(tok, path_segs[ti]):
                pi += 1
                ti += 1
                continue
        if star_pi != -1:
            star_ti += 1
            ti = star_ti
            pi = star_pi + 1
            continue
        return False

    while pi < pn and tokens[pi] == _ANY_DIRS:
        pi += 1
    return pi == pn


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
    elif line.startswith((r"\#", r"\!")):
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

    segments = _compile_pattern_segments(line)
    return _GitignoreRule(
        negated=negated,
        dir_only=dir_only,
        anchored=anchored,
        segments=segments,
    )


def _read_gitignore_file(
    path: Path,
    *,
    boundary: Path | None = None,
    max_rules: int = MAX_GITIGNORE_RULES,
) -> list[_GitignoreRule]:
    """Read up to ``MAX_GITIGNORE_BYTES`` / ``max_rules`` from a regular non-symlink ignore file."""
    if path.is_symlink():
        return []
    try:
        st = path.lstat()
    except OSError:
        return []
    if not stat.S_ISREG(st.st_mode):
        return []
    if boundary is not None:
        try:
            if not path.resolve().is_relative_to(boundary.resolve()):
                return []
        except (OSError, RuntimeError, ValueError):
            return []
    try:
        with path.open("rb") as handle:
            raw = handle.read(MAX_GITIGNORE_BYTES)
    except OSError:
        return []
    text = raw.decode("utf-8", errors="ignore")
    rules: list[_GitignoreRule] = []
    for raw_line in text.splitlines():
        if len(rules) >= max_rules:
            break
        parsed = _parse_gitignore_line(raw_line)
        if parsed is not None:
            rules.append(parsed)
    return rules


def _read_bounded_bytes(path: Path, max_bytes: int) -> bytes:
    """Read at most ``max_bytes`` from ``path`` without loading the entire file into memory."""
    with path.open("rb") as handle:
        return handle.read(max_bytes)


def _resolve_git_exclude_paths(resolved_root: Path) -> list[Path]:
    """Locate ``info/exclude`` for normal ``.git/`` dirs and linked worktree ``.git`` files."""
    dot_git = resolved_root / ".git"
    if dot_git.is_symlink():
        return []
    if dot_git.is_dir():
        return [dot_git / "info" / "exclude"]
    if not dot_git.is_file():
        return []
    try:
        raw = _read_bounded_bytes(dot_git, _MAX_GIT_META_BYTES).decode("utf-8", errors="ignore")
    except OSError:
        return []
    gitdir_str: str | None = None
    for line in raw.splitlines():
        if line.startswith("gitdir:"):
            gitdir_str = line[len("gitdir:") :].strip()
            break
    if not gitdir_str or "\x00" in gitdir_str:
        return []
    gitdir_raw = Path(gitdir_str)
    gitdir = gitdir_raw if gitdir_raw.is_absolute() else (resolved_root / gitdir_raw)
    try:
        gitdir_resolved = gitdir.resolve()
    except (OSError, RuntimeError, ValueError):
        return []
    if not gitdir_resolved.is_dir():
        return []

    paths: list[Path] = []
    commondir_file = gitdir_resolved / "commondir"
    if commondir_file.is_file() and not commondir_file.is_symlink():
        try:
            cd_raw = (
                _read_bounded_bytes(commondir_file, _MAX_GIT_META_BYTES)
                .decode("utf-8", errors="ignore")
                .strip()
            )
        except OSError:
            cd_raw = ""
        if cd_raw and "\x00" not in cd_raw:
            cd_path = Path(cd_raw)
            common_dir = cd_path if cd_path.is_absolute() else (gitdir_resolved / cd_path)
            try:
                common_resolved = common_dir.resolve()
            except (OSError, RuntimeError, ValueError):
                common_resolved = None
            if common_resolved is not None and common_resolved.is_dir():
                paths.append(common_resolved / "info" / "exclude")

    gitdir_exclude = gitdir_resolved / "info" / "exclude"
    if gitdir_exclude not in paths:
        paths.append(gitdir_exclude)
    return paths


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
        sub_segs = sub.split("/")
        base_segs = [sub_segs[-1]]
        for rule in rules:
            if rule.dir_only and not is_dir:
                continue
            target_segs = sub_segs if rule.anchored else base_segs
            if _match_segments(rule.segments, target_segs):
                ignored = not rule.negated
    return ignored


def walk_non_ignored_repo(
    root: Path,
    *,
    max_depth: int = 4,
    skip_dirs: frozenset[str] = DEFAULT_SKIP_DIRS,
) -> Iterator[tuple[Path, list[str]]]:
    """Yield ``(directory_path, sorted_non_ignored_filenames)`` up to ``max_depth``.

    Skips directories in ``skip_dirs``, prunes directories ignored by root or nested
    ``.gitignore`` rules (plus ``.git/info/exclude`` and linked worktrees) before
    descending, skips all symlinked directories and symlinked files, and spawns zero
    subprocesses.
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
            for exclude_file in _resolve_git_exclude_paths(resolved_root):
                if len(root_rules) >= MAX_GITIGNORE_RULES:
                    break
                root_rules.extend(
                    _read_gitignore_file(
                        exclude_file,
                        max_rules=MAX_GITIGNORE_RULES - len(root_rules),
                    )
                )
            if len(root_rules) < MAX_GITIGNORE_RULES:
                root_rules.extend(
                    _read_gitignore_file(
                        resolved_root / ".gitignore",
                        boundary=resolved_root,
                        max_rules=MAX_GITIGNORE_RULES - len(root_rules),
                    )
                )
            stack: list[tuple[str, list[_GitignoreRule]]] = [("", root_rules)] if root_rules else []
            rules_by_dir[""] = stack
        else:
            parent_obj = cur.parent.relative_to(resolved_root)
            parent_rel = "" if not parent_obj.parts else parent_obj.as_posix()
            stack = list(rules_by_dir.get(parent_rel, []))
            local_rules = _read_gitignore_file(
                cur / ".gitignore",
                boundary=resolved_root,
            )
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
                if (cur / dname).is_symlink():
                    continue
                d_rel = f"{rel_cur}/{dname}" if rel_cur else dname
                if stack and _is_path_ignored(d_rel, is_dir=True, rule_stack=stack):
                    continue
                kept_dirs.append(dname)
            dirnames[:] = kept_dirs

        kept_files: list[str] = []
        for fname in sorted(filenames):
            if (cur / fname).is_symlink():
                continue
            if stack:
                f_rel = f"{rel_cur}/{fname}" if rel_cur else fname
                if _is_path_ignored(f_rel, is_dir=False, rule_stack=stack):
                    continue
            kept_files.append(fname)

        yield cur, kept_files


__all__ = [
    "DEFAULT_SKIP_DIRS",
    "MAX_GITIGNORE_BYTES",
    "MAX_GITIGNORE_RULES",
    "MAX_LOCKFILE_BYTES",
    "read_contained_text",
    "safe_contained_path",
    "walk_non_ignored_repo",
]
