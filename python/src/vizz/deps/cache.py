"""Idempotent, crash-safe file cache for cross-ecosystem dependency metadata."""

from __future__ import annotations

import contextlib
import hashlib
import json
import os
import re
import secrets
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

CACHE_SCHEMA_VERSION = "v1"
CACHE_ENVELOPE_VERSION = 1

CACHEDIR_TAG_CONTENT = (
    "Signature: 8a477f597d28d172789f06886806bc55\n"
    "# This file is a cache directory tag created by vizz.\n"
)

DEFAULT_NAMESPACES: tuple[str, ...] = (
    "immutable",
    "versions",
    "advisories",
    "advisories/osv",
    "packages",
    "projects",
)

_SAFE_KEY_RE = re.compile(r"[^A-Za-z0-9._-]+")
_SAFE_SEGMENT_RE = re.compile(r"^[A-Za-z0-9._-]+$")


def default_cache_dir(override: Path | None = None) -> Path:
    """Resolve the dependency cache root directory.

    Resolution order:
    1. Explicit ``override`` path if provided.
    2. ``VIZZ_DEPS_CACHE_DIR`` environment variable if set and non-empty.
    3. ``${XDG_CACHE_HOME:-~/.cache}/vizz/deps``.
    """
    if override is not None:
        return override.expanduser()
    env_dir = os.environ.get("VIZZ_DEPS_CACHE_DIR", "").strip()
    if env_dir:
        return Path(env_dir).expanduser()
    xdg = os.environ.get("XDG_CACHE_HOME", "").strip()
    base = Path(xdg).expanduser() if xdg else Path.home() / ".cache"
    return base / "vizz" / "deps"


def _validate_namespace_parts(namespace: str, ecosystem: str | None) -> tuple[str, ...]:
    raw_parts = [p for p in namespace.strip("/").split("/") if p]
    if not raw_parts:
        raise ValueError("Cache namespace must not be empty")
    for part in raw_parts:
        if part in (".", "..") or not _SAFE_SEGMENT_RE.match(part):
            raise ValueError(f"Unsafe cache namespace segment: {part!r}")
    if ecosystem is not None:
        eco = ecosystem.strip().lower()
        if not eco or eco in (".", "..") or not _SAFE_SEGMENT_RE.match(eco):
            raise ValueError(f"Unsafe cache ecosystem segment: {ecosystem!r}")
        raw_parts.append(eco)
    return tuple(raw_parts)


def cache_key_parts(key: str) -> tuple[str, str]:
    """Return ``(shard, filename)`` for a path-safe, case-collision-safe cache key."""
    safe = _SAFE_KEY_RE.sub("_", key).strip("._")[:80] or "entry"
    digest = hashlib.sha256(key.encode("utf-8")).hexdigest()
    return digest[:2], f"{safe}__{digest[:16]}.json"


@dataclass(frozen=True, slots=True)
class CacheEntry:
    """Envelope metadata and payload retrieved from :class:`DepsCache`."""

    data: Any
    fetched_at: float
    etag: str | None
    last_modified: str | None
    is_fresh: bool


class DepsCache:
    """Versioned, sharded, atomic file cache rooted at ``<root>/v1/``."""

    def __init__(
        self,
        root: Path | None = None,
        *,
        clock_fn: Callable[[], float] = time.time,
    ) -> None:
        self.root = default_cache_dir(root)
        self.v1_dir = self.root / CACHE_SCHEMA_VERSION
        self._clock_fn = clock_fn
        self._init_lock = threading.Lock()
        self._initialized = False

    def _ensure_initialized(self) -> None:
        if self._initialized and (self.root / "CACHEDIR.TAG").exists():
            return
        with self._init_lock:
            self.v1_dir.mkdir(parents=True, exist_ok=True)
            for ns in DEFAULT_NAMESPACES:
                (self.v1_dir / ns).mkdir(parents=True, exist_ok=True)
            tag_path = self.root / "CACHEDIR.TAG"
            if not tag_path.exists():
                self._write_bytes_atomic(tag_path, CACHEDIR_TAG_CONTENT.encode("utf-8"))
            self._initialized = True

    def _write_bytes_atomic(self, path: Path, payload: bytes) -> None:
        """Write ``payload`` to a sibling temp file (O_EXCL) and atomically replace ``path``.

        Intentionally omits ``fsync`` because cache entries are regenerable.
        """
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp_path: Path | None = None
        try:
            for _ in range(8):
                tmp_name = (
                    f".{path.name}.tmp.{os.getpid()}.{threading.get_ident()}.{secrets.token_hex(6)}"
                )
                cand = path.parent / tmp_name
                try:
                    with open(cand, "xb") as handle:
                        tmp_path = cand
                        handle.write(payload)
                    break
                except FileExistsError:
                    continue
            else:
                raise FileExistsError(f"Could not allocate unique temp file beside {path}")
            assert tmp_path is not None
            os.replace(tmp_path, path)
        except BaseException:
            if tmp_path is not None:
                with contextlib.suppress(OSError):
                    tmp_path.unlink(missing_ok=True)
            raise

    def entry_path(self, namespace: str, key: str, *, ecosystem: str | None = None) -> Path:
        """Compute the exact on-disk path for ``(namespace, ecosystem, key)``."""
        parts = _validate_namespace_parts(namespace, ecosystem)
        shard, filename = cache_key_parts(key)
        return self.v1_dir.joinpath(*parts, shard, filename)

    def get(
        self,
        namespace: str,
        key: str,
        *,
        ecosystem: str | None = None,
        ttl_seconds: float | None = None,
        allow_stale: bool = False,
    ) -> CacheEntry | None:
        """Read a cached entry, returning ``None`` on miss, corruption, or expiry."""
        path = self.entry_path(namespace, key, ecosystem=ecosystem)
        try:
            raw = path.read_text(encoding="utf-8")
            parsed: Any = json.loads(raw)
        except (OSError, UnicodeDecodeError, json.JSONDecodeError):
            return None

        if not isinstance(parsed, dict):
            return None
        envelope = cast(dict[str, Any], parsed)
        if envelope.get("v") != CACHE_ENVELOPE_VERSION:
            return None
        if envelope.get("key") != key or "data" not in envelope:
            return None

        fetched_raw: Any = envelope.get("fetchedAt")
        if isinstance(fetched_raw, bool) or not isinstance(fetched_raw, (int, float)):
            return None
        fetched_at = float(fetched_raw)

        etag_raw: Any = envelope.get("etag")
        etag = etag_raw if isinstance(etag_raw, str) else None
        lm_raw: Any = envelope.get("lastModified")
        last_modified = lm_raw if isinstance(lm_raw, str) else None

        if ttl_seconds is None:
            is_fresh = True
        else:
            age = self._clock_fn() - fetched_at
            is_fresh = ttl_seconds > 0.0 and age <= ttl_seconds

        if not is_fresh and not allow_stale:
            return None

        return CacheEntry(
            data=envelope["data"],
            fetched_at=fetched_at,
            etag=etag,
            last_modified=last_modified,
            is_fresh=is_fresh,
        )

    def put(
        self,
        namespace: str,
        key: str,
        data: Any,
        *,
        ecosystem: str | None = None,
        etag: str | None = None,
        last_modified: str | None = None,
    ) -> Path:
        """Atomically persist ``data`` in the cache envelope and return its path."""
        self._ensure_initialized()
        path = self.entry_path(namespace, key, ecosystem=ecosystem)
        envelope: dict[str, Any] = {
            "v": CACHE_ENVELOPE_VERSION,
            "key": key,
            "fetchedAt": float(self._clock_fn()),
            "etag": etag,
            "lastModified": last_modified,
            "data": data,
        }
        encoded = json.dumps(envelope, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        self._write_bytes_atomic(path, encoded)
        return path

    def _classify_namespace(self, rel_dir_parts: tuple[str, ...]) -> str:
        if len(rel_dir_parts) == 0:
            return "root"
        first = rel_dir_parts[0]
        if len(rel_dir_parts) >= 2 and first == "advisories" and rel_dir_parts[1] == "osv":
            return "advisories/osv"
        return first

    def status(self) -> dict[str, Any]:
        """Return cache footprint statistics across all ``v1/`` namespaces."""
        total_files = 0
        total_bytes = 0
        namespaces: dict[str, dict[str, int]] = {}
        oldest_mtime: float | None = None
        newest_mtime: float | None = None

        if self.v1_dir.exists():
            for dirpath, _dirnames, filenames in os.walk(self.v1_dir):
                rel = Path(dirpath).relative_to(self.v1_dir)
                ns = self._classify_namespace(rel.parts)
                for fn in filenames:
                    if fn.startswith(".") or not fn.endswith(".json"):
                        continue
                    fp = Path(dirpath) / fn
                    try:
                        st = fp.stat()
                    except OSError:
                        continue
                    total_files += 1
                    total_bytes += st.st_size
                    bucket = namespaces.setdefault(ns, {"files": 0, "bytes": 0})
                    bucket["files"] += 1
                    bucket["bytes"] += st.st_size
                    mtime = float(st.st_mtime)
                    if oldest_mtime is None or mtime < oldest_mtime:
                        oldest_mtime = mtime
                    if newest_mtime is None or mtime > newest_mtime:
                        newest_mtime = mtime

        oldest_iso = (
            datetime.fromtimestamp(oldest_mtime, tz=UTC).isoformat().replace("+00:00", "Z")
            if oldest_mtime is not None
            else None
        )
        newest_iso = (
            datetime.fromtimestamp(newest_mtime, tz=UTC).isoformat().replace("+00:00", "Z")
            if newest_mtime is not None
            else None
        )

        return {
            "root": str(self.root),
            "schemaVersion": CACHE_SCHEMA_VERSION,
            "totalFiles": total_files,
            "totalBytes": total_bytes,
            "namespaces": dict(sorted(namespaces.items())),
            "oldestMtime": oldest_mtime,
            "newestMtime": newest_mtime,
            "oldestIso": oldest_iso,
            "newestIso": newest_iso,
        }

    def _sweep_empty_shard_dirs(self) -> None:
        if not self.v1_dir.exists():
            return
        preserved = {Path(ns).parts for ns in DEFAULT_NAMESPACES}
        for dirpath, _dirnames, _filenames in os.walk(self.v1_dir, topdown=False):
            current = Path(dirpath)
            if current == self.v1_dir:
                continue
            rel_parts = current.relative_to(self.v1_dir).parts
            if rel_parts in preserved:
                continue
            with contextlib.suppress(OSError):
                current.rmdir()

    def prune(self, older_than_seconds: float) -> dict[str, int]:
        """Remove cached JSON files older than ``older_than_seconds`` and sweep empty shards."""
        removed_files = 0
        removed_bytes = 0
        cutoff = self._clock_fn() - older_than_seconds
        remove_all = older_than_seconds <= 0.0

        if self.v1_dir.exists():
            for dirpath, _dirnames, filenames in os.walk(self.v1_dir):
                for fn in filenames:
                    if not fn.endswith(".json") and ".tmp." not in fn:
                        continue
                    fp = Path(dirpath) / fn
                    try:
                        st = fp.stat()
                    except OSError:
                        continue
                    if remove_all or st.st_mtime < cutoff:
                        try:
                            fp.unlink()
                        except OSError:
                            continue
                        if not fn.startswith("."):
                            removed_files += 1
                            removed_bytes += st.st_size
            self._sweep_empty_shard_dirs()

        return {"removedFiles": removed_files, "removedBytes": removed_bytes}

    def clear(self) -> dict[str, int]:
        """Remove all cached JSON entries under ``v1/`` while preserving ``CACHEDIR.TAG``."""
        removed_files = 0
        removed_bytes = 0

        if self.v1_dir.exists():
            for dirpath, _dirnames, filenames in os.walk(self.v1_dir):
                for fn in filenames:
                    if not fn.endswith(".json") and ".tmp." not in fn:
                        continue
                    fp = Path(dirpath) / fn
                    try:
                        size = fp.stat().st_size
                        fp.unlink()
                    except OSError:
                        continue
                    if not fn.startswith("."):
                        removed_files += 1
                        removed_bytes += size
            self._sweep_empty_shard_dirs()

        if self.root.exists():
            self._ensure_initialized()
        return {"removedFiles": removed_files, "removedBytes": removed_bytes}


__all__ = [
    "CACHEDIR_TAG_CONTENT",
    "CACHE_ENVELOPE_VERSION",
    "CACHE_SCHEMA_VERSION",
    "DEFAULT_NAMESPACES",
    "CacheEntry",
    "DepsCache",
    "cache_key_parts",
    "default_cache_dir",
]
