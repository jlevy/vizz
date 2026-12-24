"""Write a file whole, or leave the old one in place.

A reader of a file written here sees the old contents or the new ones, never a torn file
under the final name, even after a crash or a container restart mid-write. The data goes
to a temporary beside the target, is flushed and synced, and is then renamed over the
target; on any failure the temporary is removed and the target is untouched.

Each function mirrors the call it replaces, so converting one changes nothing but
atomicity: text defaults to the same encoding and newline translation as ``open``, a
new file gets the permissions ``open`` would give it, a replaced file keeps its own, and
a symbolic link is written through rather than replaced. Mode ``"x"`` still refuses an
existing target, and publishes with a hard link so a racing writer cannot be clobbered.
On a filesystem without hard links (FAT, exFAT, some SMB mounts) it reserves the name
with an exclusive create and renames the temporary over the reservation instead: a race
is still refused, but between those two calls, or after a crash between them, the target
is an empty file.

An append-only file, such as a JSONL log, is the one exception to whole writes: it grows a
record at a time, so a crash can cut its last record short. ``complete_lines`` is how its
readers drop that torn record instead of failing on it or, worse, reading it as whole.
"""

from __future__ import annotations

import contextlib
import errno
import os
import secrets
import stat
from collections.abc import Generator
from typing import IO, Any

StrPath = str | os.PathLike[str]

_MODES = frozenset({"w", "wb", "wt", "x", "xb", "xt"})
_CREATE_ATTEMPTS = 64
# What ``link`` fails with on Linux and macOS where the filesystem has no hard links.
_NO_HARD_LINKS = frozenset({errno.EPERM, errno.ENOTSUP, errno.EOPNOTSUPP, errno.EXDEV})


def write_text_atomic(
    path: StrPath,
    data: str,
    encoding: str | None = None,
    errors: str | None = None,
    newline: str | None = None,
) -> None:
    """Replace ``path`` with ``data``, as ``Path.write_text`` would, but whole."""
    with open_atomic(path, "w", encoding=encoding, errors=errors, newline=newline) as output:
        output.write(data)


def write_bytes_atomic(path: StrPath, data: bytes) -> None:
    """Replace ``path`` with ``data``, as ``Path.write_bytes`` would, but whole."""
    with open_atomic(path, "wb") as output:
        output.write(data)


def complete_lines(path: StrPath, encoding: str | None = None) -> list[str]:
    """The newline-terminated lines of an append-only file, without a torn last record.

    Its writer ends every record with a newline, so a final line without one is a record
    a crash cut short, and it is dropped. Lines are returned without their newlines.
    """
    with open(path, encoding=encoding) as source:
        return source.read().split("\n")[:-1]


@contextlib.contextmanager
def open_atomic(
    path: StrPath,
    mode: str = "w",
    *,
    encoding: str | None = None,
    errors: str | None = None,
    newline: str | None = None,
) -> Generator[IO[Any], None, None]:
    """Yield a file that becomes ``path`` when the block completes without an exception.

    ``mode`` is one of ``w``, ``wb``, ``x`` and ``xb`` (``t`` allowed). The handle is a
    real file, so a child process may write to its descriptor. An exception inside the
    block removes the temporary and leaves ``path`` as it was. Mode ``x`` on a filesystem
    without hard links leaves ``path`` empty for a moment; see ``_publish_exclusive``.
    """
    if mode not in _MODES:
        raise ValueError(f"open_atomic writes a whole new file, not mode {mode!r}")
    exclusive = mode.startswith("x")
    if exclusive and os.path.lexists(path):
        raise FileExistsError(errno.EEXIST, os.strerror(errno.EEXIST), os.fspath(path))
    target = os.path.realpath(path) if os.path.islink(path) else os.fspath(path)

    descriptor, temporary = _create_temporary(target)
    try:
        if not exclusive:
            _keep_permissions(descriptor, target)
        binary = "b" in mode
        handle = os.fdopen(
            descriptor,
            "wb" if binary else "w",
            encoding=None if binary else encoding,
            errors=None if binary else errors,
            newline=None if binary else newline,
        )
    except BaseException:
        os.close(descriptor)
        _discard(temporary)
        raise

    try:
        with handle:
            yield handle
            handle.flush()
            os.fsync(handle.fileno())
        if exclusive:
            try:
                _publish_exclusive(temporary, target)
            finally:
                _discard(temporary)
        else:
            os.replace(temporary, target)
    except BaseException:
        _discard(temporary)
        raise


@contextlib.contextmanager
def open_private_atomic_at(directory_fd: int, name: str) -> Generator[IO[bytes], None, None]:
    """Publish a new private file in an open directory, using an exclusive hard link.

    If the name changes during publication, refuse the result and leave it for the
    caller to inspect. The final name can belong to a concurrent writer.
    """
    if name in ("", ".", "..") or name != os.path.basename(name):
        raise ValueError("private publication needs a single leaf name")
    try:
        os.stat(name, dir_fd=directory_fd, follow_symlinks=False)
    except FileNotFoundError:
        pass
    else:
        raise FileExistsError(errno.EEXIST, os.strerror(errno.EEXIST), name)
    descriptor, temporary = _create_temporary(name, directory_fd=directory_fd, permissions=0o600)
    staged: os.stat_result | None = None

    def is_staged_inode(leaf: str) -> bool:
        if staged is None:
            return False
        try:
            visible = os.stat(leaf, dir_fd=directory_fd, follow_symlinks=False)
        except FileNotFoundError:
            return False
        return stat.S_ISREG(visible.st_mode) and os.path.samestat(staged, visible)

    def is_staged_file(leaf: str, *, max_links: int, empty_only: bool = False) -> bool:
        if staged is None:
            return False
        try:
            visible = os.stat(leaf, dir_fd=directory_fd, follow_symlinks=False)
        except FileNotFoundError:
            return False
        return (
            stat.S_ISREG(visible.st_mode)
            and os.path.samestat(staged, visible)
            and (stat.S_IMODE(visible.st_mode) & 0o077) == 0
            and 1 <= visible.st_nlink <= max_links
            and (not empty_only or visible.st_size == 0)
        )

    try:
        staged = os.fstat(descriptor)
        handle = os.fdopen(descriptor, "wb")
    except BaseException:
        try:
            # Before yield the staged file is empty and mode 0600; requiring those
            # invariants avoids unlinking a replacement that recycled the freed inode
            # on filesystems like ext4 when fdopen closed descriptor before failing.
            # If fstat failed before fdopen ran, descriptor is still open so our inode
            # cannot have been recycled; unlink before closing it.
            if staged is None or is_staged_file(temporary, max_links=1, empty_only=True):
                _discard(temporary, directory_fd=directory_fd)
        finally:
            try:
                os.close(descriptor)
            except OSError as close_error:
                if close_error.errno != errno.EBADF:
                    raise
        raise

    # Keep the inode alive through both checks. A non-following link alone can
    # publish a different inode if the staging name changes before publication.
    with handle:
        try:
            yield handle
            handle.flush()
            os.fsync(handle.fileno())
            if not is_staged_file(temporary, max_links=1):
                raise OSError(errno.EIO, "private staging file changed", temporary)
            os.link(
                temporary,
                name,
                src_dir_fd=directory_fd,
                dst_dir_fd=directory_fd,
                follow_symlinks=False,
            )
            if not is_staged_file(name, max_links=2):
                raise OSError(errno.EIO, "private publication changed", name)
        finally:
            # Do not unlink a replacement or a winning writer's final name.
            if is_staged_inode(temporary):
                _discard(temporary, directory_fd=directory_fd)


def _publish_exclusive(temporary: str, target: str) -> None:
    """Give ``temporary``'s file the name ``target``, failing if that name exists.

    A hard link fails when the name exists, so a writer that won a race keeps its file.
    A filesystem without hard links refuses the link itself; there the name is reserved
    with an exclusive create, which a race also fails, and the temporary is renamed over
    the reservation. Until the rename, and after a crash before it, the target is empty.
    The caller removes the temporary if it is still there.
    """
    try:
        os.link(temporary, target)
        return
    except OSError as error:
        if error.errno not in _NO_HARD_LINKS:
            raise
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0)
    os.close(os.open(target, flags, 0o666))
    try:
        os.replace(temporary, target)
    except BaseException:
        _discard(target)
        raise


def _create_temporary(
    target: str, *, directory_fd: int | None = None, permissions: int = 0o666
) -> tuple[int, str]:
    """Create a new temporary beside ``target``, as ``open`` would create the target."""
    directory, name = os.path.split(target)
    options = {} if directory_fd is None else {"dir_fd": directory_fd}
    for _ in range(_CREATE_ATTEMPTS):
        temporary = os.path.join(directory, f".{name}.tmp.{os.getpid()}.{secrets.token_hex(8)}")
        try:
            # 0o666 under the umask is what ``open`` gives a new file.
            flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0)
            return os.open(temporary, flags, permissions, **options), temporary
        except FileExistsError:
            continue
    raise FileExistsError(errno.EEXIST, "could not reserve a unique temporary", target)


def _keep_permissions(descriptor: int, target: str) -> None:
    """Give the temporary the permissions of the file it replaces, if there is one."""
    if not hasattr(os, "fchmod"):
        return
    try:
        existing = os.stat(target)
    except FileNotFoundError:
        return
    os.fchmod(descriptor, stat.S_IMODE(existing.st_mode))


def _discard(temporary: str, *, directory_fd: int | None = None) -> None:
    options = {} if directory_fd is None else {"dir_fd": directory_fd}
    with contextlib.suppress(FileNotFoundError):
        os.unlink(temporary, **options)
