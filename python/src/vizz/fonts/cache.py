"""Content-addressed local font cache with read-only MetaBrowser cache reuse.

Layout under `<font_cache_dir>/`:
- `blobs/<64-hex-sha256>.woff2` — immutable content-addressed WOFF2 binaries
- `installed/<id>.fontset.json` — materialized custom or overridden fontset definitions
- `manifests/<id>.json` — resolved blob mapping and `sources_digest` (vizz writes JSON;
  also reads MetaBrowser's `manifests/<id>.yml` read-only for zero-download reuse)
- `locks/<id>.lock` and `locks/_store.lock` — per-fontset and store-level locks

All writes go strictly into vizz's own cache root (never mutating MetaBrowser's cache).
"""

from __future__ import annotations

import contextlib
import errno
import hashlib
import json
import os
import re
import secrets
import stat
import sys
import threading
from collections.abc import Generator
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import cache
from pathlib import Path
from typing import Any, Final, Literal

from vizz.fonts.downloader import (
    MAX_FONT_FILE_BYTES,
    WOFF2_MAGIC,
    FetchBytesFn,
    download_fontset_faces,
)
from vizz.fonts.schema import (
    BUILTIN_FONTSET_IDS,
    DEFAULT_FONTSET_ID,
    FONTSET_DATA_DIR,
    FONTSET_ID_RE,
    FONTSET_MAX_BYTES,
    MANIFEST_MAX_BYTES,
    SHA256_HEX_RE,
    Fontset,
    FontsetManifest,
    ResolvedFontFace,
    parse_fontset_file,
    parse_fontset_text,
    parse_manifest_dict,
    parse_metabrowser_manifest_yaml,
)

fcntl: Any
try:
    import fcntl as _fcntl
except ImportError:  # pragma: no cover - Windows fallback
    fcntl = None
else:
    fcntl = _fcntl

msvcrt: Any
if sys.platform == "win32":  # pragma: no cover - Windows
    import msvcrt as _msvcrt

    msvcrt = _msvcrt
else:
    msvcrt = None

BLOBS_DIRNAME: Final = "blobs"
INSTALLED_DIRNAME: Final = "installed"
MANIFESTS_DIRNAME: Final = "manifests"
LOCKS_DIRNAME: Final = "locks"
INSTALLED_SUFFIXES: Final[tuple[str, ...]] = (".fontset.json", ".fontset.yml", ".fontset.yaml")
_STORE_LOCK_NAME: Final = "_store.lock"
_PRIVATE_DIR_MODE: Final = 0o700
_PRIVATE_FILE_MODE: Final = 0o600
_SHARED_BITS: Final = stat.S_IRWXG | stat.S_IRWXO
_BINARY_FLAG: Final[int] = getattr(os, "O_BINARY", 0)
_MAX_READ_OPENS: Final = 3
_LOCK_STABILIZE_ATTEMPTS: Final = 3

CACHEDIR_TAG_FILENAME: Final = "CACHEDIR.TAG"
# https://bford.info/cachedir/: backup and cleanup tools skip a directory holding a file
# with this name that begins with this signature.
CACHEDIR_TAG_SIGNATURE: Final = b"Signature: 8a477f597d28d172789f06886806bc55"
CACHEDIR_TAG_CONTENT: Final = (
    CACHEDIR_TAG_SIGNATURE + b"\n"
    b"# This file is a cache directory tag created by vizz.\n"
    b"# For information about cache directory tags, see https://bford.info/cachedir/\n"
)
_OPENTYPE_TAG_PAIR_RE: Final = re.compile(r'"([A-Za-z0-9 ]{4})"\s+([0-9]+)')
_SYSTEM_GENERIC_LABELS: Final[dict[str, str]] = {
    "-apple-system": "System sans",
    "system-ui": "System sans",
    "ui-serif": "System serif",
    "ui-monospace": "System mono",
}

FontsetStatus = Literal["system", "cached", "stale", "not_cached"]

_IN_PROCESS_LOCKS_GUARD = threading.Lock()
_IN_PROCESS_LOCKS: dict[tuple[str, str], threading.Lock] = {}


@dataclass(frozen=True, slots=True)
class FontsetEntry:
    """Resolved status of one fontset across packaged built-ins and local caches."""

    id: str
    label: str
    description: str
    builtin: bool
    status: FontsetStatus
    fontset: Fontset
    manifest: FontsetManifest | None
    cache_dir: Path | None
    cache_source: Literal["none", "vizz", "metabrowser", "explicit"]
    cached_bytes: int
    etag: str

    @property
    def role_summary(self) -> dict[str, str]:
        return format_fontset_role_summary(self.fontset)

    @property
    def css_url(self) -> str:
        return f"/api/fonts/fontsets/{self.id}.css?v={self.etag}"

    def to_api_dict(self) -> dict[str, object]:
        return {
            "id": self.id,
            "label": self.label,
            "description": self.description,
            "builtin": self.builtin,
            "status": self.status,
            "delivery": self.fontset.delivery,
            "cacheSource": self.cache_source,
            "cacheDir": str(self.cache_dir) if self.cache_dir is not None else None,
            "cachedBytes": self.cached_bytes,
            "etag": self.etag,
            "cssUrl": self.css_url,
            "roleSummary": self.role_summary,
            "fontset": self.fontset.to_dict(),
        }


@dataclass(frozen=True, slots=True)
class PullResult:
    """Outcome of :func:`pull_fontset`."""

    fontset_id: str
    status: FontsetStatus
    downloaded_bytes: int
    total_bytes: int
    face_count: int
    cache_dir: Path | None
    manifest_path: Path | None
    installed_path: Path | None
    swept_blobs: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class RemoveResult:
    """Outcome of :func:`remove_fontset`."""

    fontset_id: str
    removed_manifest: bool
    removed_installed: bool
    swept_blobs: tuple[str, ...]


def _utc_now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _validate_env_cache_path(raw: str, env_name: str) -> Path:
    if any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in raw):
        raise ValueError(f"{env_name} must not contain control characters")
    stripped = raw.strip()
    if not stripped:
        raise ValueError(f"{env_name} must not be empty")
    path = Path(stripped).expanduser()
    if not path.is_absolute():
        raise ValueError(f"{env_name} must be an absolute path: {raw!r}")
    if ".." in path.parts:
        raise ValueError(f"{env_name} must not contain '..' segments: {raw!r}")
    return path


def _xdg_cache_home() -> Path:
    if "XDG_CACHE_HOME" in os.environ:
        return _validate_env_cache_path(os.environ["XDG_CACHE_HOME"], "XDG_CACHE_HOME")
    return Path.home() / ".cache"


def default_vizz_font_cache() -> Path:
    """Return vizz's default writable font cache (`VIZZ_FONT_CACHE` or `~/.cache/vizz/fonts`)."""
    if "VIZZ_FONT_CACHE" in os.environ:
        return _validate_env_cache_path(os.environ["VIZZ_FONT_CACHE"], "VIZZ_FONT_CACHE")
    return _xdg_cache_home() / "vizz" / "fonts"


def default_metabrowser_font_cache() -> Path:
    """Return MetaBrowser's font cache path for read-only blob reuse."""
    if "METABROWSER_CACHE_DIR" in os.environ:
        return (
            _validate_env_cache_path(os.environ["METABROWSER_CACHE_DIR"], "METABROWSER_CACHE_DIR")
            / "fonts"
        )
    return _xdg_cache_home() / "metabrowser" / "fonts"


def resolve_write_cache_dir(cache_dir: Path | None = None) -> Path:
    """Return the writable font cache directory for `vizz fonts pull` / `remove`."""
    return cache_dir.expanduser() if cache_dir is not None else default_vizz_font_cache()


def discover_read_cache_dirs(
    cache_dir: Path | None = None,
    *,
    include_metabrowser: bool = True,
) -> tuple[tuple[Path, Literal["explicit", "vizz", "metabrowser"]], ...]:
    """Return ordered `(cache_dir, source_tag)` pairs to search read-only for font blobs."""
    if cache_dir is not None:
        return ((cache_dir.expanduser(), "explicit"),)
    roots: list[tuple[Path, Literal["explicit", "vizz", "metabrowser"]]] = [
        (default_vizz_font_cache(), "vizz"),
    ]
    if include_metabrowser:
        mb_dir = default_metabrowser_font_cache()
        if mb_dir != roots[0][0]:
            roots.append((mb_dir, "metabrowser"))
    return tuple(roots)


def _format_feature_settings(raw: str) -> str:
    tokens: list[str] = []
    for match in _OPENTYPE_TAG_PAIR_RE.finditer(raw):
        tag, val = match.group(1).strip(), match.group(2)
        tokens.append(tag if val == "1" else f"{tag}={val}")
    return ", ".join(tokens) if tokens else raw


def _format_unicode_range_label(unicode_range: str) -> str:
    return "0\u20139" if unicode_range.strip().upper() == "U+0030-0039" else unicode_range.strip()


def format_fontset_role_summary(fontset: Fontset) -> dict[str, str]:
    """Return compact per-role display strings (`sans`, `serif`, `mono`) matching MetaBrowser."""
    summary: dict[str, str] = {}
    for role_name in ("sans", "serif", "mono"):
        role = fontset.roles.by_name(role_name)
        family = (
            _SYSTEM_GENERIC_LABELS.get(role.family, role.family)
            if fontset.delivery == "system"
            else role.family
        )
        notes: list[str] = []
        if fontset.delivery == "cached" and not role.has_remote_sources:
            notes.append("system")
        if role.size_adjust:
            notes.append(role.size_adjust)
        if role.stretch:
            notes.append(f"stretch {role.stretch}")
        if role.feature_settings:
            notes.append(_format_feature_settings(role.feature_settings))
        for override in role.overrides:
            parts = [override.family]
            if override.size_adjust:
                parts.append(override.size_adjust)
            if override.stretch:
                parts.append(f"stretch {override.stretch}")
            if override.feature_settings:
                parts.append(_format_feature_settings(override.feature_settings))
            notes.append(
                f"{_format_unicode_range_label(override.unicode_range)}: {' '.join(parts)}"
            )
        if role_name == "sans" and fontset.features.numerals == "proportional":
            notes.append("proportional digits")
        if role_name == "serif" and fontset.weights.prose_regular != 400:
            notes.append(f"w{fontset.weights.prose_regular}")
        if role_name == "mono" and fontset.weights.mono_regular != 400:
            notes.append(f"w{fontset.weights.mono_regular}")
        if role_name == "mono" and fontset.features.mono_ligatures:
            notes.append("ligatures")
        summary[role_name] = f"{family} ({'; '.join(notes)})" if notes else family
    return summary


@cache
def load_builtin_fontset_text(fontset_id: str) -> str:
    """Read raw packaged JSON text for a curated built-in fontset."""
    if fontset_id not in BUILTIN_FONTSET_IDS:
        raise KeyError(f"unknown built-in fontset: {fontset_id!r}")
    path = FONTSET_DATA_DIR / f"{fontset_id}.fontset.json"
    return path.read_text(encoding="utf-8")


@cache
def load_builtin_fontset(fontset_id: str) -> Fontset:
    """Parse and return one of the seven packaged curated built-in fontsets."""
    return parse_fontset_text(
        load_builtin_fontset_text(fontset_id), filename=f"{fontset_id}.fontset.json"
    )


class _EntryReplacedError(OSError):
    """Raised when a directory entry changed inode during verification so reads can retry."""


def _validate_entry_name(name: str) -> None:
    if "/" in name or "\\" in name or "\x00" in name or name in ("", ".", ".."):
        raise ValueError("directory entry name must be a single path component")


def _posix_owner_checks() -> bool:
    return os.name == "posix" and hasattr(os, "getuid") and hasattr(os, "fchmod")


def _supports_dir_fd_traversal() -> bool:
    return (
        hasattr(os, "O_DIRECTORY") and hasattr(os, "O_NOFOLLOW") and os.open in os.supports_dir_fd
    )


def _write_all_fd(fd: int, data: bytes) -> None:
    view = memoryview(data)
    written = 0
    while written < len(view):
        written += os.write(fd, view[written:])


def _read_fd_bounded(fd: int, name: str, max_bytes: int) -> bytes:
    st = os.fstat(fd)
    if not stat.S_ISREG(st.st_mode):
        raise OSError(f"{name!r} is not a regular file")
    if st.st_size > max_bytes:
        raise ValueError(f"file {name!r} exceeds maximum size ({max_bytes} bytes)")
    chunks: list[bytes] = []
    remaining = max_bytes + 1
    while remaining > 0:
        chunk = os.read(fd, remaining)
        if not chunk:
            break
        chunks.append(chunk)
        remaining -= len(chunk)
    data = b"".join(chunks)
    if len(data) > max_bytes:
        raise ValueError(f"file {name!r} exceeds maximum size ({max_bytes} bytes)")
    return data


def _tighten_fd_mode(fd: int, st: os.stat_result) -> None:
    if not _posix_owner_checks():
        return
    if st.st_uid != os.getuid():
        raise PermissionError("cache entry is not owned by the current user")
    mode = stat.S_IMODE(st.st_mode)
    if mode & _SHARED_BITS:
        os.fchmod(fd, mode & ~_SHARED_BITS)


def _open_verified_subdir_fd(
    cache_dir: Path,
    subdir_name: str | None = None,
    *,
    create: bool = False,
) -> int | None:
    """Open *cache_dir* (and optional *subdir_name*) via pinned POSIX `dir_fd` traversal.

    Refuses symlinks and non-directories on both *cache_dir* and *subdir_name*. Returns an
    open directory descriptor on POSIX (caller must close) or ``None`` on platforms lacking
    `O_DIRECTORY`/`O_NOFOLLOW`/`dir_fd` after verifying path components via `os.lstat`.
    """
    if subdir_name is not None:
        _validate_entry_name(subdir_name)

    if not _supports_dir_fd_traversal():
        if create:
            try:
                st_base = os.lstat(cache_dir)
            except FileNotFoundError:
                cache_dir.mkdir(mode=_PRIVATE_DIR_MODE, parents=True, exist_ok=True)
            else:
                if stat.S_ISLNK(st_base.st_mode) or not stat.S_ISDIR(st_base.st_mode):
                    raise OSError(f"cache root {cache_dir} must be a real directory")
        else:
            if cache_dir.is_symlink():
                raise OSError(f"cache root {cache_dir} must not be a symlink")
            st_base = os.lstat(cache_dir)
            if stat.S_ISLNK(st_base.st_mode) or not stat.S_ISDIR(st_base.st_mode):
                raise NotADirectoryError(str(cache_dir))

        if subdir_name is not None:
            sub = cache_dir / subdir_name
            if sub.is_symlink():
                raise OSError(f"cache subdirectory {subdir_name!r} must not be a symlink")
            if create:
                try:
                    st_sub = os.lstat(sub)
                except FileNotFoundError:
                    sub.mkdir(mode=_PRIVATE_DIR_MODE, exist_ok=True)
                else:
                    if stat.S_ISLNK(st_sub.st_mode) or not stat.S_ISDIR(st_sub.st_mode):
                        raise NotADirectoryError(str(sub))
            else:
                st_sub = os.lstat(sub)
                if stat.S_ISLNK(st_sub.st_mode) or not stat.S_ISDIR(st_sub.st_mode):
                    raise NotADirectoryError(str(sub))
        return None

    dir_flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    if create:
        try:
            st_base = os.lstat(cache_dir)
        except FileNotFoundError:
            cache_dir.mkdir(mode=_PRIVATE_DIR_MODE, parents=True, exist_ok=True)
        else:
            if stat.S_ISLNK(st_base.st_mode) or not stat.S_ISDIR(st_base.st_mode):
                raise OSError(f"cache root {cache_dir} must be a real directory")

    dfd = os.open(cache_dir, dir_flags)
    try:
        st_cur = os.fstat(dfd)
        if not stat.S_ISDIR(st_cur.st_mode):
            raise NotADirectoryError(str(cache_dir))
        if create:
            _tighten_fd_mode(dfd, st_cur)
        if subdir_name is not None:
            if create:
                with contextlib.suppress(FileExistsError):
                    os.mkdir(subdir_name, _PRIVATE_DIR_MODE, dir_fd=dfd)
            next_fd = os.open(subdir_name, dir_flags, dir_fd=dfd)
            os.close(dfd)
            dfd = next_fd
            st_next = os.fstat(dfd)
            if not stat.S_ISDIR(st_next.st_mode):
                raise NotADirectoryError(subdir_name)
            if create:
                _tighten_fd_mode(dfd, st_next)
    except BaseException:
        os.close(dfd)
        raise
    return dfd


def _open_regular_in_dir_fd_once(
    dfd: int | None,
    dir_path: Path,
    leaf: str,
    flags: int,
    *,
    check_nlink: bool = True,
    repair_mode: bool = False,
) -> int:
    _validate_entry_name(leaf)
    open_flags = flags | _BINARY_FLAG
    if hasattr(os, "O_NOFOLLOW"):
        open_flags |= os.O_NOFOLLOW
    if hasattr(os, "O_NONBLOCK"):
        open_flags |= os.O_NONBLOCK

    pre_lstat: os.stat_result | None = None
    if dfd is not None and os.open in os.supports_dir_fd:
        fd = os.open(leaf, open_flags, _PRIVATE_FILE_MODE, dir_fd=dfd)
    else:
        target = dir_path / leaf
        if not hasattr(os, "O_NOFOLLOW"):
            try:
                pre_lstat = os.lstat(target)
            except FileNotFoundError:
                if not (flags & os.O_CREAT):
                    raise
            else:
                if stat.S_ISLNK(pre_lstat.st_mode):
                    raise OSError(f"{leaf!r} must not be a symbolic link")
                if not stat.S_ISREG(pre_lstat.st_mode):
                    raise OSError(f"{leaf!r} is not a regular file")
        fd = os.open(target, open_flags, _PRIVATE_FILE_MODE)

    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise OSError(f"{leaf!r} is not a regular file")
        if check_nlink and os.name == "posix" and st.st_nlink > 1:
            raise OSError(f"cache file {leaf!r} must not have multiple hard links")
        if pre_lstat is not None and (st.st_dev, st.st_ino) != (
            pre_lstat.st_dev,
            pre_lstat.st_ino,
        ):
            raise _EntryReplacedError(f"{leaf!r} was replaced while opening")
        if repair_mode:
            _tighten_fd_mode(fd, st)
    except BaseException:
        os.close(fd)
        raise
    return fd


def _open_regular_in_dir_fd_retry(
    dfd: int | None,
    dir_path: Path,
    leaf: str,
    flags: int,
    *,
    check_nlink: bool = True,
    repair_mode: bool = False,
) -> int:
    for attempt in range(_MAX_READ_OPENS):
        try:
            return _open_regular_in_dir_fd_once(
                dfd,
                dir_path,
                leaf,
                flags,
                check_nlink=check_nlink,
                repair_mode=repair_mode,
            )
        except _EntryReplacedError:
            if attempt + 1 == _MAX_READ_OPENS:
                raise
    raise AssertionError("unreachable")  # pragma: no cover


def _open_regular_in_subdir(
    cache_dir: Path,
    subdir_name: str,
    leaf: str,
    max_bytes: int,
) -> bytes:
    """Read at most *max_bytes* from regular file *leaf* under *cache_dir*/*subdir_name*.

    Pins *cache_dir* and *subdir_name* via POSIX `dir_fd` (`O_DIRECTORY | O_NOFOLLOW`) when
    supported, opens *leaf* with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK`, verifies `S_ISREG`
    and single hard link, and falls back safely to `is_symlink()` + `os.lstat` checks with
    bounded atomic-replacement retries on platforms without `dir_fd`/`O_NOFOLLOW`.
    """
    _validate_entry_name(subdir_name)
    _validate_entry_name(leaf)
    subdir_path = cache_dir / subdir_name
    dfd = _open_verified_subdir_fd(cache_dir, subdir_name)
    try:
        fd = _open_regular_in_dir_fd_retry(
            dfd,
            subdir_path,
            leaf,
            os.O_RDONLY,
            check_nlink=True,
        )
        try:
            return _read_fd_bounded(fd, leaf, max_bytes)
        finally:
            os.close(fd)
    finally:
        if dfd is not None:
            os.close(dfd)


def _stat_entry_in_dir_fd(dfd: int | None, dir_path: Path, name: str) -> os.stat_result:
    _validate_entry_name(name)
    if dfd is not None and os.stat in os.supports_dir_fd:
        return os.stat(name, dir_fd=dfd, follow_symlinks=False)
    return os.lstat(dir_path / name)


def _ensure_private_dir(path: Path) -> None:
    dfd = _open_verified_subdir_fd(path, create=True)
    if dfd is not None:
        os.close(dfd)


def _ensure_verified_subdir(cache_dir: Path, subdir_name: str) -> Path:
    dfd = _open_verified_subdir_fd(cache_dir, subdir_name, create=True)
    if dfd is not None:
        os.close(dfd)
    return cache_dir / subdir_name


def _write_private_bytes_in_subdir(
    cache_dir: Path,
    subdir_name: str | None,
    leaf: str,
    data: bytes,
) -> None:
    _validate_entry_name(leaf)
    target_dir = cache_dir if subdir_name is None else cache_dir / subdir_name
    tmp_name = f".{leaf}.{secrets.token_hex(8)}.tmp"
    flags = os.O_CREAT | os.O_EXCL | os.O_WRONLY | _BINARY_FLAG
    if hasattr(os, "O_NOFOLLOW"):
        flags |= os.O_NOFOLLOW
    dfd = _open_verified_subdir_fd(cache_dir, subdir_name, create=True)
    try:
        use_dir_fd = (
            dfd is not None
            and os.open in os.supports_dir_fd
            and os.unlink in os.supports_dir_fd
            and (os.replace in os.supports_dir_fd or os.rename in os.supports_dir_fd)
        )
        if use_dir_fd:
            assert dfd is not None
            fd = os.open(tmp_name, flags, _PRIVATE_FILE_MODE, dir_fd=dfd)
        else:
            fd = os.open(target_dir / tmp_name, flags, _PRIVATE_FILE_MODE)
        try:
            try:
                if _posix_owner_checks():
                    os.fchmod(fd, _PRIVATE_FILE_MODE)
                _write_all_fd(fd, data)
                os.fsync(fd)
            finally:
                os.close(fd)
            if use_dir_fd:
                assert dfd is not None
                os.replace(tmp_name, leaf, src_dir_fd=dfd, dst_dir_fd=dfd)
                with contextlib.suppress(OSError):
                    os.fsync(dfd)
            else:
                os.replace(target_dir / tmp_name, target_dir / leaf)
        except BaseException:
            with contextlib.suppress(OSError):
                if use_dir_fd:
                    assert dfd is not None
                    os.unlink(tmp_name, dir_fd=dfd)
                else:
                    os.unlink(target_dir / tmp_name)
            raise
    finally:
        if dfd is not None:
            os.close(dfd)


def ensure_cachedir_tag(cache_dir: Path) -> None:
    """Create or repair `CACHEDIR.TAG` in *cache_dir* unless its signature prefix already matches."""
    _ensure_private_dir(cache_dir)
    dfd = _open_verified_subdir_fd(cache_dir)
    try:
        try:
            fd = _open_regular_in_dir_fd_retry(
                dfd,
                cache_dir,
                CACHEDIR_TAG_FILENAME,
                os.O_RDONLY,
                check_nlink=True,
                repair_mode=True,
            )
        except FileNotFoundError:
            _write_private_bytes_in_subdir(
                cache_dir, None, CACHEDIR_TAG_FILENAME, CACHEDIR_TAG_CONTENT
            )
            return
        try:
            chunks: list[bytes] = []
            remaining = len(CACHEDIR_TAG_SIGNATURE)
            while remaining > 0:
                chunk = os.read(fd, remaining)
                if not chunk:
                    break
                chunks.append(chunk)
                remaining -= len(chunk)
            existing = b"".join(chunks)
        finally:
            os.close(fd)
    finally:
        if dfd is not None:
            os.close(dfd)
    if existing != CACHEDIR_TAG_SIGNATURE:
        _write_private_bytes_in_subdir(cache_dir, None, CACHEDIR_TAG_FILENAME, CACHEDIR_TAG_CONTENT)


def _unlink_regular_non_symlink(path: Path) -> bool:
    leaf = path.name
    subdir = path.parent
    try:
        _validate_entry_name(leaf)
        dfd = _open_verified_subdir_fd(subdir.parent, subdir.name)
    except (OSError, ValueError):
        return False
    try:
        if dfd is not None and os.stat in os.supports_dir_fd and os.unlink in os.supports_dir_fd:
            st = os.stat(leaf, dir_fd=dfd, follow_symlinks=False)
            if not stat.S_ISREG(st.st_mode):
                return False
            os.unlink(leaf, dir_fd=dfd)
        else:
            st = os.lstat(path)
            if not stat.S_ISREG(st.st_mode):
                return False
            os.unlink(path)
    except OSError:
        return False
    finally:
        if dfd is not None:
            os.close(dfd)
    return True


def _list_regular_names(directory: Path) -> list[str]:
    try:
        dfd = _open_verified_subdir_fd(directory.parent, directory.name)
    except (OSError, ValueError):
        return []
    out: list[str] = []
    try:
        if dfd is not None and os.listdir in os.supports_fd and os.stat in os.supports_dir_fd:
            for name in sorted(os.listdir(dfd)):
                try:
                    st = os.stat(name, dir_fd=dfd, follow_symlinks=False)
                except OSError:
                    continue
                if stat.S_ISREG(st.st_mode):
                    out.append(name)
        else:
            for name in sorted(os.listdir(directory)):
                try:
                    st = os.lstat(directory / name)
                except OSError:
                    continue
                if stat.S_ISREG(st.st_mode):
                    out.append(name)
    except OSError:
        return []
    finally:
        if dfd is not None:
            os.close(dfd)
    return out


def _acquire_file_lock(fd: int) -> None:
    if fcntl is not None:
        fcntl.flock(fd, fcntl.LOCK_EX)
    elif msvcrt is not None:  # pragma: no cover - Windows
        while True:
            os.lseek(fd, 0, os.SEEK_SET)
            try:
                msvcrt.locking(fd, msvcrt.LK_LOCK, 1)
                return
            except OSError as error:
                if error.errno != errno.EDEADLK:
                    raise


def _release_file_lock(fd: int) -> None:
    if fcntl is not None:
        with contextlib.suppress(OSError):
            fcntl.flock(fd, fcntl.LOCK_UN)
    elif msvcrt is not None:  # pragma: no cover - Windows
        with contextlib.suppress(OSError):
            os.lseek(fd, 0, os.SEEK_SET)
            msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)


@contextlib.contextmanager
def _named_lock(cache_dir: Path, lock_name: str) -> Generator[None, None, None]:
    _validate_entry_name(lock_name)
    locks_root = _ensure_verified_subdir(cache_dir, LOCKS_DIRNAME)
    key = (str(locks_root.resolve()), lock_name)
    with _IN_PROCESS_LOCKS_GUARD:
        thread_lock = _IN_PROCESS_LOCKS.setdefault(key, threading.Lock())
    with thread_lock:
        fd: int | None = None
        last_error: OSError | None = None
        for _ in range(_LOCK_STABILIZE_ATTEMPTS):
            _ensure_verified_subdir(cache_dir, LOCKS_DIRNAME)
            open_dfd = _open_verified_subdir_fd(cache_dir, LOCKS_DIRNAME)
            try:
                candidate_fd = _open_regular_in_dir_fd_retry(
                    open_dfd,
                    locks_root,
                    lock_name,
                    os.O_CREAT | os.O_RDWR,
                    check_nlink=True,
                )
            finally:
                if open_dfd is not None:
                    os.close(open_dfd)
            locked = False
            try:
                _acquire_file_lock(candidate_fd)
                locked = True
                verify_dfd = _open_verified_subdir_fd(cache_dir, LOCKS_DIRNAME)
                try:
                    path_st = _stat_entry_in_dir_fd(verify_dfd, locks_root, lock_name)
                finally:
                    if verify_dfd is not None:
                        os.close(verify_dfd)
                fd_st = os.fstat(candidate_fd)
            except FileNotFoundError as error:
                last_error = error
                if locked:
                    _release_file_lock(candidate_fd)
                os.close(candidate_fd)
                continue
            except BaseException:
                if locked:
                    _release_file_lock(candidate_fd)
                os.close(candidate_fd)
                raise
            if path_st.st_dev == fd_st.st_dev and path_st.st_ino == fd_st.st_ino:
                fd = candidate_fd
                break
            _release_file_lock(candidate_fd)
            os.close(candidate_fd)
        if fd is None:
            raise OSError(f"could not stabilize font cache lock {lock_name!r}") from last_error
        try:
            yield
        finally:
            _release_file_lock(fd)
            os.close(fd)


def blob_path(cache_dir: Path, sha256: str) -> Path:
    """Return `<cache_dir>/blobs/<sha256>.woff2` after validating the 64-hex digest."""
    if SHA256_HEX_RE.fullmatch(sha256) is None:
        raise ValueError("blob digest must be 64 lowercase hexadecimal characters")
    return cache_dir / BLOBS_DIRNAME / f"{sha256}.woff2"


def read_blob_bytes(cache_dir: Path, sha256: str) -> bytes:
    """Safely read one verified `.woff2` blob from `<cache_dir>/blobs/` without following symlinks."""
    if SHA256_HEX_RE.fullmatch(sha256) is None:
        raise ValueError("blob digest must be 64 lowercase hexadecimal characters")
    data = _open_regular_in_subdir(cache_dir, BLOBS_DIRNAME, f"{sha256}.woff2", MAX_FONT_FILE_BYTES)
    if len(data) < 4 or data[:4] != WOFF2_MAGIC:
        raise ValueError(f"cached blob {sha256}.woff2 is not a valid WOFF2 binary")
    return data


def read_manifest(cache_dir: Path, fontset_id: str) -> tuple[FontsetManifest, bytes] | None:
    """Read `manifests/<id>.json` (preferred) or MetaBrowser's `manifests/<id>.yml`."""
    if FONTSET_ID_RE.fullmatch(fontset_id) is None:
        return None

    try:
        raw_bytes: bytes | None = _open_regular_in_subdir(
            cache_dir, MANIFESTS_DIRNAME, f"{fontset_id}.json", MANIFEST_MAX_BYTES
        )
    except FileNotFoundError:
        raw_bytes = None
    except (OSError, ValueError):
        return None

    if raw_bytes is not None:
        try:
            manifest = parse_manifest_dict(json.loads(raw_bytes.decode("utf-8")))
        except (UnicodeDecodeError, ValueError):
            return None
        if manifest.fontset_id == fontset_id:
            return manifest, raw_bytes
        return None

    try:
        raw_bytes = _open_regular_in_subdir(
            cache_dir, MANIFESTS_DIRNAME, f"{fontset_id}.yml", MANIFEST_MAX_BYTES
        )
    except (OSError, ValueError):
        return None

    try:
        manifest = parse_metabrowser_manifest_yaml(raw_bytes.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return None
    if manifest.fontset_id == fontset_id:
        return manifest, raw_bytes
    return None


def manifest_blobs_present(cache_dir: Path, manifest: FontsetManifest) -> bool:
    """Return True when every `.woff2` blob referenced by *manifest* exists as a regular file."""
    bdir = cache_dir / BLOBS_DIRNAME
    try:
        dfd = _open_verified_subdir_fd(cache_dir, BLOBS_DIRNAME)
    except OSError:
        return False
    try:
        for face in manifest.faces:
            fd = _open_regular_in_dir_fd_retry(
                dfd,
                bdir,
                f"{face.sha256}.woff2",
                os.O_RDONLY,
                check_nlink=True,
            )
            os.close(fd)
    except OSError:
        return False
    finally:
        if dfd is not None:
            os.close(dfd)
    return True


def _referenced_blob_digests(cache_dir: Path) -> set[str]:
    digests: set[str] = set()
    mdir = cache_dir / MANIFESTS_DIRNAME
    for name in _list_regular_names(mdir):
        stem: str | None = None
        if name.endswith(".json"):
            stem = name[:-5]
        elif name.endswith(".yml"):
            stem = name[:-4]
        if stem is None or FONTSET_ID_RE.fullmatch(stem) is None:
            continue
        loaded = read_manifest(cache_dir, stem)
        if loaded is None:
            continue
        for face in loaded[0].faces:
            digests.add(face.sha256)
    return digests


def _sweep_unreferenced_blobs_unlocked(cache_dir: Path) -> tuple[str, ...]:
    bdir = cache_dir / BLOBS_DIRNAME
    keep = _referenced_blob_digests(cache_dir)
    swept: list[str] = []
    for name in _list_regular_names(bdir):
        if not name.endswith(".woff2"):
            continue
        digest = name[:-6]
        if SHA256_HEX_RE.fullmatch(digest) is None or digest in keep:
            continue
        if _unlink_regular_non_symlink(bdir / name):
            swept.append(digest)
    return tuple(swept)


def _compute_etag(def_bytes: bytes, manifest_bytes: bytes, status: FontsetStatus) -> str:
    h = hashlib.sha256()
    h.update(status.encode("ascii"))
    h.update(b"\0")
    h.update(def_bytes)
    h.update(b"\0")
    h.update(manifest_bytes)
    return h.hexdigest()[:16]


def _discover_installed_custom_fontsets(cache_dir: Path) -> dict[str, Path]:
    idir = cache_dir / INSTALLED_DIRNAME
    found: dict[str, Path] = {}
    for name in _list_regular_names(idir):
        for suffix in INSTALLED_SUFFIXES:
            if name.endswith(suffix):
                stem = name[: -len(suffix)]
                if FONTSET_ID_RE.fullmatch(stem) is not None and stem not in found:
                    found[stem] = idir / name
                break
    return found


def _build_entry(
    fontset: Fontset,
    *,
    builtin: bool,
    read_roots: tuple[tuple[Path, Literal["explicit", "vizz", "metabrowser"]], ...],
) -> FontsetEntry:
    def_bytes = json.dumps(fontset.to_dict(), sort_keys=True, separators=(",", ":")).encode("utf-8")
    if fontset.delivery == "system":
        return FontsetEntry(
            id=fontset.id,
            label=fontset.label,
            description=fontset.description,
            builtin=builtin,
            status="system",
            fontset=fontset,
            manifest=None,
            cache_dir=None,
            cache_source="none",
            cached_bytes=0,
            etag=_compute_etag(def_bytes, b"", "system"),
        )

    expected_digest = fontset.sources_digest()
    stale_fallback: (
        tuple[FontsetManifest, bytes, Path, Literal["explicit", "vizz", "metabrowser"]] | None
    ) = None

    for root_dir, source_tag in read_roots:
        loaded = read_manifest(root_dir, fontset.id)
        if loaded is None:
            continue
        manifest, m_bytes = loaded
        if not manifest_blobs_present(root_dir, manifest):
            continue
        if manifest.sources_digest == expected_digest:
            total = sum(face.size_bytes for face in manifest.faces)
            return FontsetEntry(
                id=fontset.id,
                label=fontset.label,
                description=fontset.description,
                builtin=builtin,
                status="cached",
                fontset=fontset,
                manifest=manifest,
                cache_dir=root_dir,
                cache_source=source_tag,
                cached_bytes=total,
                etag=_compute_etag(def_bytes, m_bytes, "cached"),
            )
        if stale_fallback is None:
            stale_fallback = (manifest, m_bytes, root_dir, source_tag)

    if stale_fallback is not None:
        manifest, m_bytes, root_dir, source_tag = stale_fallback
        total = sum(face.size_bytes for face in manifest.faces)
        return FontsetEntry(
            id=fontset.id,
            label=fontset.label,
            description=fontset.description,
            builtin=builtin,
            status="stale",
            fontset=fontset,
            manifest=manifest,
            cache_dir=root_dir,
            cache_source=source_tag,
            cached_bytes=total,
            etag=_compute_etag(def_bytes, m_bytes, "stale"),
        )

    return FontsetEntry(
        id=fontset.id,
        label=fontset.label,
        description=fontset.description,
        builtin=builtin,
        status="not_cached",
        fontset=fontset,
        manifest=None,
        cache_dir=None,
        cache_source="none",
        cached_bytes=0,
        etag=_compute_etag(def_bytes, b"", "not_cached"),
    )


def list_fontset_entries(
    *,
    cache_dir: Path | None = None,
    include_metabrowser: bool = True,
    allow_loopback: bool = False,
) -> tuple[FontsetEntry, ...]:
    """Return all 7 curated built-ins followed by any custom installed fontsets."""
    read_roots = discover_read_cache_dirs(cache_dir, include_metabrowser=include_metabrowser)
    entries: list[FontsetEntry] = []
    seen: set[str] = set()

    for fid in BUILTIN_FONTSET_IDS:
        fs = load_builtin_fontset(fid)
        entries.append(_build_entry(fs, builtin=True, read_roots=read_roots))
        seen.add(fid)

    # Custom installed fontsets discovered from vizz's cache (or explicit cache_dir).
    primary_root = read_roots[0][0]
    for custom_id, path in sorted(_discover_installed_custom_fontsets(primary_root).items()):
        if custom_id in seen:
            continue
        try:
            raw = _open_regular_in_subdir(
                primary_root, INSTALLED_DIRNAME, path.name, FONTSET_MAX_BYTES
            )
            fs = parse_fontset_text(
                raw.decode("utf-8-sig"), allow_loopback=allow_loopback, filename=path.name
            )
        except (OSError, UnicodeDecodeError, ValueError):
            continue
        if fs.id != custom_id:
            continue
        entries.append(_build_entry(fs, builtin=False, read_roots=read_roots))
        seen.add(custom_id)

    return tuple(entries)


def resolve_fontset(
    target: str | Path | None = None,
    *,
    cache_dir: Path | None = None,
    include_metabrowser: bool = True,
    allow_loopback: bool = False,
) -> FontsetEntry:
    """Resolve a fontset ID, local `.fontset.json`/`.yml` path, `VIZZ_FONTSET`, or default (`public`)."""
    raw_target: str
    if target is None:
        env_val = os.environ.get("VIZZ_FONTSET", "").strip()
        raw_target = env_val or DEFAULT_FONTSET_ID
    else:
        raw_target = str(target).strip() or DEFAULT_FONTSET_ID

    read_roots = discover_read_cache_dirs(cache_dir, include_metabrowser=include_metabrowser)
    candidate_path = Path(raw_target).expanduser()
    looks_like_file = (
        "/" in raw_target
        or "\\" in raw_target
        or raw_target.lower().endswith((".json", ".yml", ".yaml"))
        or candidate_path.is_file()
    )
    if looks_like_file:
        if not candidate_path.is_file():
            raise FileNotFoundError(f"fontset file not found: {raw_target}")
        fs = parse_fontset_file(candidate_path, allow_loopback=allow_loopback)
        return _build_entry(
            fs,
            builtin=fs.id in BUILTIN_FONTSET_IDS,
            read_roots=read_roots,
        )

    for entry in list_fontset_entries(
        cache_dir=cache_dir,
        include_metabrowser=include_metabrowser,
        allow_loopback=allow_loopback,
    ):
        if entry.id == raw_target:
            return entry

    available = ", ".join(BUILTIN_FONTSET_IDS)
    raise ValueError(f"unknown fontset {raw_target!r} (available: {available})")


def known_blob_digests(
    *,
    cache_dir: Path | None = None,
    include_metabrowser: bool = True,
) -> dict[str, Path]:
    """Map every manifest-referenced blob SHA-256 to the cache root that owns it."""
    mapping: dict[str, Path] = {}
    for entry in list_fontset_entries(cache_dir=cache_dir, include_metabrowser=include_metabrowser):
        if entry.manifest is None or entry.cache_dir is None:
            continue
        for face in entry.manifest.faces:
            mapping.setdefault(face.sha256, entry.cache_dir)
    return mapping


def pull_fontset(
    fontset: Fontset,
    *,
    cache_dir: Path | None = None,
    materialize_installed: bool = False,
    force: bool = False,
    allow_loopback: bool = False,
    fetch_bytes: FetchBytesFn | None = None,
) -> PullResult:
    """Download `.woff2` blobs for *fontset* into vizz's content-addressed local cache."""
    if fontset.delivery == "system":
        return PullResult(
            fontset_id=fontset.id,
            status="system",
            downloaded_bytes=0,
            total_bytes=0,
            face_count=0,
            cache_dir=None,
            manifest_path=None,
            installed_path=None,
        )

    base = resolve_write_cache_dir(cache_dir)
    _ensure_private_dir(base)
    ensure_cachedir_tag(base)

    with _named_lock(base, f"{fontset.id}.lock"):
        expected_digest = fontset.sources_digest()
        existing = read_manifest(base, fontset.id)
        if (
            not force
            and existing is not None
            and existing[0].sources_digest == expected_digest
            and manifest_blobs_present(base, existing[0])
        ):
            manifest = existing[0]
            inst_path: Path | None = None
            if materialize_installed:
                inst_name = f"{fontset.id}.fontset.json"
                inst_path = base / INSTALLED_DIRNAME / inst_name
                if inst_name not in set(_list_regular_names(base / INSTALLED_DIRNAME)):
                    _write_private_bytes_in_subdir(
                        base,
                        INSTALLED_DIRNAME,
                        inst_name,
                        (json.dumps(fontset.to_dict(), indent=2, ensure_ascii=False) + "\n").encode(
                            "utf-8"
                        ),
                    )
            return PullResult(
                fontset_id=fontset.id,
                status="cached",
                downloaded_bytes=0,
                total_bytes=sum(f.size_bytes for f in manifest.faces),
                face_count=len(manifest.faces),
                cache_dir=base,
                manifest_path=base / MANIFESTS_DIRNAME / f"{fontset.id}.json",
                installed_path=inst_path,
            )

        downloaded = download_fontset_faces(
            fontset,
            allow_loopback=allow_loopback,
            fetch_bytes=fetch_bytes,
        )

        with _named_lock(base, _STORE_LOCK_NAME):
            bdir = _ensure_verified_subdir(base, BLOBS_DIRNAME)
            mdir = _ensure_verified_subdir(base, MANIFESTS_DIRNAME)
            idir = _ensure_verified_subdir(base, INSTALLED_DIRNAME)

            existing_blobs = set(_list_regular_names(bdir))
            new_bytes = 0
            resolved: list[ResolvedFontFace] = []
            for face in downloaded:
                blob_name = f"{face.sha256}.woff2"
                if force or blob_name not in existing_blobs:
                    _write_private_bytes_in_subdir(base, BLOBS_DIRNAME, blob_name, face.data)
                    existing_blobs.add(blob_name)
                    new_bytes += len(face.data)
                resolved.append(
                    ResolvedFontFace(
                        role=face.role,
                        override_index=face.override_index,
                        weight=face.weight,
                        style=face.style,
                        unicode_range=face.unicode_range,
                        stretch=face.stretch,
                        sha256=face.sha256,
                        size_bytes=len(face.data),
                        source_url=face.source_url,
                    )
                )

            new_manifest = FontsetManifest(
                schema_version=1,
                fontset_id=fontset.id,
                sources_digest=expected_digest,
                pulled_at=_utc_now(),
                faces=tuple(resolved),
            )
            mname = f"{fontset.id}.json"
            mpath = mdir / mname
            _write_private_bytes_in_subdir(
                base,
                MANIFESTS_DIRNAME,
                mname,
                (json.dumps(new_manifest.to_dict(), indent=2, ensure_ascii=False) + "\n").encode(
                    "utf-8"
                ),
            )

            inst_path = None
            if materialize_installed or fontset.id not in BUILTIN_FONTSET_IDS:
                inst_name = f"{fontset.id}.fontset.json"
                inst_path = idir / inst_name
                _write_private_bytes_in_subdir(
                    base,
                    INSTALLED_DIRNAME,
                    inst_name,
                    (json.dumps(fontset.to_dict(), indent=2, ensure_ascii=False) + "\n").encode(
                        "utf-8"
                    ),
                )

            swept = _sweep_unreferenced_blobs_unlocked(base)

        return PullResult(
            fontset_id=fontset.id,
            status="cached",
            downloaded_bytes=new_bytes,
            total_bytes=sum(f.size_bytes for f in resolved),
            face_count=len(resolved),
            cache_dir=base,
            manifest_path=mpath,
            installed_path=inst_path,
            swept_blobs=swept,
        )


def remove_fontset(fontset_id: str, *, cache_dir: Path | None = None) -> RemoveResult:
    """Remove a fontset's manifest and installed JSON from vizz's cache and sweep orphan blobs."""
    if FONTSET_ID_RE.fullmatch(fontset_id) is None:
        raise ValueError(f"invalid fontset id: {fontset_id!r}")
    base = resolve_write_cache_dir(cache_dir)
    try:
        dfd = _open_verified_subdir_fd(base)
    except FileNotFoundError:
        return RemoveResult(
            fontset_id=fontset_id,
            removed_manifest=False,
            removed_installed=False,
            swept_blobs=(),
        )
    if dfd is not None:
        os.close(dfd)
    with _named_lock(base, f"{fontset_id}.lock"), _named_lock(base, _STORE_LOCK_NAME):
        removed_manifest = _unlink_regular_non_symlink(
            base / MANIFESTS_DIRNAME / f"{fontset_id}.json"
        )
        removed_installed = False
        for suffix in INSTALLED_SUFFIXES:
            if _unlink_regular_non_symlink(base / INSTALLED_DIRNAME / f"{fontset_id}{suffix}"):
                removed_installed = True
        swept = (
            _sweep_unreferenced_blobs_unlocked(base)
            if (removed_manifest or removed_installed)
            else ()
        )
    return RemoveResult(
        fontset_id=fontset_id,
        removed_manifest=removed_manifest,
        removed_installed=removed_installed,
        swept_blobs=swept,
    )
