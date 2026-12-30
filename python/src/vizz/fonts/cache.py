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
import hashlib
import json
import os
import re
import stat
import threading
from collections.abc import Generator
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import cache
from pathlib import Path
from typing import Final, Literal

from vizz.atomic_write import write_bytes_atomic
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
    MANIFEST_MAX_BYTES,
    SHA256_HEX_RE,
    Fontset,
    FontsetManifest,
    ResolvedFontFace,
    parse_fontset_file,
    parse_fontset_text,
    parse_manifest_dict,
    parse_metabrowser_manifest_yaml,
    read_bounded_file_bytes,
)

try:
    import fcntl
except ImportError:  # pragma: no cover - Windows fallback
    fcntl = None

BLOBS_DIRNAME: Final = "blobs"
INSTALLED_DIRNAME: Final = "installed"
MANIFESTS_DIRNAME: Final = "manifests"
LOCKS_DIRNAME: Final = "locks"
INSTALLED_SUFFIXES: Final[tuple[str, ...]] = (".fontset.json", ".fontset.yml", ".fontset.yaml")
_STORE_LOCK_NAME: Final = "_store.lock"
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


def _xdg_cache_home() -> Path:
    xdg = os.environ.get("XDG_CACHE_HOME")
    if xdg and xdg.strip():
        return Path(xdg).expanduser()
    return Path.home() / ".cache"


def default_vizz_font_cache() -> Path:
    """Return vizz's default writable font cache (`VIZZ_FONT_CACHE` or `~/.cache/vizz/fonts`)."""
    override = os.environ.get("VIZZ_FONT_CACHE")
    if override and override.strip():
        return Path(override).expanduser()
    return _xdg_cache_home() / "vizz" / "fonts"


def default_metabrowser_font_cache() -> Path:
    """Return MetaBrowser's font cache path for read-only blob reuse."""
    mb_cache = os.environ.get("METABROWSER_CACHE_DIR")
    if mb_cache and mb_cache.strip():
        return Path(mb_cache).expanduser() / "fonts"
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


def _ensure_private_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)
    if os.name == "posix":
        with contextlib.suppress(OSError):
            os.chmod(path, 0o700)


def _write_private_bytes(path: Path, data: bytes) -> None:
    _ensure_private_dir(path.parent)
    write_bytes_atomic(path, data)
    if os.name == "posix":
        with contextlib.suppress(OSError):
            os.chmod(path, 0o600)


def _is_regular_non_symlink(path: Path) -> bool:
    try:
        st = os.lstat(path)
    except OSError:
        return False
    return stat.S_ISREG(st.st_mode)


def _unlink_regular_non_symlink(path: Path) -> bool:
    if not _is_regular_non_symlink(path):
        return False
    try:
        os.unlink(path)
    except OSError:
        return False
    return True


def _list_regular_names(directory: Path) -> list[str]:
    if not directory.is_dir() or directory.is_symlink():
        return []
    out: list[str] = []
    try:
        entries = sorted(os.listdir(directory))
    except OSError:
        return []
    for name in entries:
        if _is_regular_non_symlink(directory / name):
            out.append(name)
    return out


@contextlib.contextmanager
def _named_lock(cache_dir: Path, lock_name: str) -> Generator[None, None, None]:
    locks_root = cache_dir / LOCKS_DIRNAME
    _ensure_private_dir(locks_root)
    key = (str(locks_root.resolve()), lock_name)
    with _IN_PROCESS_LOCKS_GUARD:
        thread_lock = _IN_PROCESS_LOCKS.setdefault(key, threading.Lock())
    with thread_lock:
        lock_file = locks_root / lock_name
        flags = os.O_CREAT | os.O_RDWR | getattr(os, "O_NOFOLLOW", 0)
        fd = os.open(lock_file, flags, 0o600)
        try:
            if fcntl is not None:
                fcntl.flock(fd, fcntl.LOCK_EX)
            yield
        finally:
            if fcntl is not None:
                with contextlib.suppress(OSError):
                    fcntl.flock(fd, fcntl.LOCK_UN)
            os.close(fd)


def blob_path(cache_dir: Path, sha256: str) -> Path:
    """Return `<cache_dir>/blobs/<sha256>.woff2` after validating the 64-hex digest."""
    if SHA256_HEX_RE.fullmatch(sha256) is None:
        raise ValueError("blob digest must be 64 lowercase hexadecimal characters")
    return cache_dir / BLOBS_DIRNAME / f"{sha256}.woff2"


def read_blob_bytes(cache_dir: Path, sha256: str) -> bytes:
    """Safely read one verified `.woff2` blob from `<cache_dir>/blobs/` without following symlinks."""
    path = blob_path(cache_dir, sha256)
    data = read_bounded_file_bytes(path, MAX_FONT_FILE_BYTES, nofollow=True)
    if len(data) < 4 or data[:4] != WOFF2_MAGIC:
        raise ValueError(f"cached blob {sha256}.woff2 is not a valid WOFF2 binary")
    return data


def read_manifest(cache_dir: Path, fontset_id: str) -> tuple[FontsetManifest, bytes] | None:
    """Read `manifests/<id>.json` (preferred) or MetaBrowser's `manifests/<id>.yml`."""
    if FONTSET_ID_RE.fullmatch(fontset_id) is None:
        return None
    mdir = cache_dir / MANIFESTS_DIRNAME
    if not mdir.is_dir() or mdir.is_symlink():
        return None

    json_path = mdir / f"{fontset_id}.json"
    if _is_regular_non_symlink(json_path):
        try:
            raw_bytes = read_bounded_file_bytes(json_path, MANIFEST_MAX_BYTES, nofollow=True)
            manifest = parse_manifest_dict(json.loads(raw_bytes.decode("utf-8")))
        except (OSError, UnicodeDecodeError, ValueError):
            return None
        if manifest.fontset_id == fontset_id:
            return manifest, raw_bytes
        return None

    yml_path = mdir / f"{fontset_id}.yml"
    if _is_regular_non_symlink(yml_path):
        try:
            raw_bytes = read_bounded_file_bytes(yml_path, MANIFEST_MAX_BYTES, nofollow=True)
            manifest = parse_metabrowser_manifest_yaml(raw_bytes.decode("utf-8"))
        except (OSError, UnicodeDecodeError, ValueError):
            return None
        if manifest.fontset_id == fontset_id:
            return manifest, raw_bytes
    return None


def manifest_blobs_present(cache_dir: Path, manifest: FontsetManifest) -> bool:
    """Return True when every `.woff2` blob referenced by *manifest* exists as a regular file."""
    bdir = cache_dir / BLOBS_DIRNAME
    if not bdir.is_dir() or bdir.is_symlink():
        return False
    return all(_is_regular_non_symlink(bdir / f"{face.sha256}.woff2") for face in manifest.faces)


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
            fs = parse_fontset_file(path, allow_loopback=allow_loopback, nofollow=True)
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
                inst_path = base / INSTALLED_DIRNAME / f"{fontset.id}.fontset.json"
                if not inst_path.is_file():
                    _write_private_bytes(
                        inst_path,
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
            bdir = base / BLOBS_DIRNAME
            mdir = base / MANIFESTS_DIRNAME
            idir = base / INSTALLED_DIRNAME
            _ensure_private_dir(bdir)
            _ensure_private_dir(mdir)
            _ensure_private_dir(idir)

            existing_blobs = set(_list_regular_names(bdir))
            new_bytes = 0
            resolved: list[ResolvedFontFace] = []
            for face in downloaded:
                blob_name = f"{face.sha256}.woff2"
                if force or blob_name not in existing_blobs:
                    _write_private_bytes(bdir / blob_name, face.data)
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
            mpath = mdir / f"{fontset.id}.json"
            _write_private_bytes(
                mpath,
                (json.dumps(new_manifest.to_dict(), indent=2, ensure_ascii=False) + "\n").encode(
                    "utf-8"
                ),
            )

            inst_path = None
            if materialize_installed or fontset.id not in BUILTIN_FONTSET_IDS:
                inst_path = idir / f"{fontset.id}.fontset.json"
                _write_private_bytes(
                    inst_path,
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
    if not base.exists():
        return RemoveResult(
            fontset_id=fontset_id,
            removed_manifest=False,
            removed_installed=False,
            swept_blobs=(),
        )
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
