"""Tier-2 direct registry enrichers for ``vizz.deps/1`` graphs.

Provides targeted, opt-in enrichment against:
- Cargo Sparse Index (``index.crates.io``) with ``ETag`` / ``304 Not Modified``
- PyPI wheel Core Metadata (``<wheel_url>.metadata`` immutable cache + 2-request HTTP
  ``Range`` ZIP Central Directory fallback), versioned JSON, and PEP 691 Simple API
- npm immutable single-version metadata (``/<enc_pkg>/<ver>``) and ``/<enc_pkg>/latest``

Zero third-party runtime dependencies — Python 3.12+ standard library only.
"""

from __future__ import annotations

import email.parser
import http.client
import json
import re
import struct
import urllib.parse
import zlib
from collections import defaultdict
from dataclasses import dataclass, field, replace
from typing import Any, cast

from vizz.deps.cache import DepsCache
from vizz.deps.http_pool import HttpResponse, RateLimitedHttpPool, is_non_public_host
from vizz.deps.models import DepNode, DepsGraph, DepsOptions
from vizz.deps.parsers_lean import (
    fetch_reservoir_json,
    resolve_lean_reservoir_scope_pkg,
    select_reservoir_build,
    select_reservoir_latest_version,
)
from vizz.deps.parsers_node import _matches_node_filter, _resolve_node_platform
from vizz.deps.parsers_python import _resolve_target_platform, _select_wheel
from vizz.deps.versions import (
    is_stable_pep440,
    is_stable_semver,
    pep440_sort_key,
    select_latest_pep440,
    select_latest_semver,
)

CARGO_SPARSE_INDEX_BASE = "https://index.crates.io"
PYPI_API_BASE = "https://pypi.org"
NPM_REGISTRY_BASE = "https://registry.npmjs.org"

TRUSTED_WHEEL_HOSTS: frozenset[str] = frozenset({"files.pythonhosted.org"})
PACKAGE_TTL_SECONDS = 3600.0
PYPI_SIMPLE_ACCEPT = "application/vnd.pypi.simple.v1+json"
RANGE_TAIL_BYTES = 65536
MAX_METADATA_BYTES = 4 * 1024 * 1024  # 4 MiB ceiling against crafted ZIP deflate bombs
MAX_ZIP_CD_BYTES = 16 * 1024 * 1024  # 16 MiB ceiling on ZIP Central Directory Range downloads
MAX_ZIP_COMP_METADATA_BYTES = MAX_METADATA_BYTES + 65536  # ceiling on compressed METADATA Range

_ZIP_EOCD_SIG = b"PK\x05\x06"
_ZIP64_LOCATOR_SIG = b"PK\x06\x07"
_ZIP64_EOCD_SIG = b"PK\x06\x06"
_ZIP_CD_SIG = b"PK\x01\x02"
_ZIP_LFH_SIG = b"PK\x03\x04"

_CONTENT_RANGE_RE = re.compile(r"^bytes\s+(\d+)-(\d+)/(\d+|\*)$", re.IGNORECASE)
_CARGO_CRATE_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*$")

_TROVE_LICENSE_MAP: dict[str, str] = {
    "MIT License": "MIT",
    "Apache Software License": "Apache-2.0",
    "BSD License": "BSD",
    "ISC License (ISCL)": "ISC",
    "Mozilla Public License 2.0 (MPL 2.0)": "MPL-2.0",
    "GNU General Public License v3 (GPLv3)": "GPL-3.0-only",
    "GNU General Public License v3 or later (GPLv3+)": "GPL-3.0-or-later",
    "GNU General Public License v2 (GPLv2)": "GPL-2.0-only",
    "GNU General Public License v2 or later (GPLv2+)": "GPL-2.0-or-later",
    "GNU Lesser General Public License v3 (LGPLv3)": "LGPL-3.0-only",
    "GNU Lesser General Public License v3 or later (LGPLv3+)": "LGPL-3.0-or-later",
    "GNU Affero General Public License v3 or later (AGPLv3+)": "AGPL-3.0-or-later",
    "Python Software Foundation License": "PSF-2.0",
    "Zero-Clause BSD (0BSD)": "0BSD",
    "The Unlicense (Unlicense)": "Unlicense",
}

_NETWORK_ERRORS: tuple[type[BaseException], ...] = (
    OSError,
    TimeoutError,
    http.client.HTTPException,
    json.JSONDecodeError,
    ValueError,
)


def _as_dict(value: Any) -> dict[str, Any] | None:
    if isinstance(value, dict):
        return cast(dict[str, Any], value)
    return None


def _as_list(value: Any) -> list[Any]:
    if isinstance(value, list):
        return cast(list[Any], value)
    return []


@dataclass(slots=True)
class Tier2Stats:
    """Telemetry summary returned by :func:`enrich_graph_tier2`."""

    cache_hits: int = 0
    http_calls: int = 0
    status_304: int = 0
    sizes_enriched: int = 0
    updates_checked: int = 0
    yanked_checked: int = 0
    range_zip_fallbacks: int = 0
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "cacheHits": self.cache_hits,
            "httpCalls": self.http_calls,
            "status304": self.status_304,
            "sizesEnriched": self.sizes_enriched,
            "updatesChecked": self.updates_checked,
            "yankedChecked": self.yanked_checked,
            "rangeZipFallbacks": self.range_zip_fallbacks,
            "warnings": list(self.warnings),
        }


def _append_warning(graph: DepsGraph, stats: Tier2Stats, message: str) -> None:
    stats.warnings.append(message)
    graph.warnings.append(message)


def _is_enrichable_node(node: DepNode) -> bool:
    """Return True if ``node`` represents a pinned external registry or Lean git package."""
    if node.is_workspace:
        return False
    if not node.version or node.version == "local":
        return False
    if node.ecosystem == "lean":
        return node.source_kind == "git"
    return node.source_kind == "registry"


def cargo_sparse_index_url(crate_name: str) -> str:
    """Compute the Cargo Sparse Index URL for ``crate_name``.

    Applies the exact Cargo index path hashing rule in lowercase while preserving
    literal hyphens (``-``) and underscores (``_``):
    - 1 char: ``1/<name>``
    - 2 chars: ``2/<name>``
    - 3 chars: ``3/<c1>/<name>``
    - 4+ chars: ``<c1><c2>/<c3><c4>/<name>``
    """
    lower = crate_name.strip().lower()
    if not lower or not _CARGO_CRATE_NAME_RE.match(lower):
        raise ValueError(f"Invalid Cargo crate name for sparse index URL: {crate_name!r}")
    length = len(lower)
    if length == 1:
        rel = f"1/{lower}"
    elif length == 2:
        rel = f"2/{lower}"
    elif length == 3:
        rel = f"3/{lower[0]}/{lower}"
    else:
        rel = f"{lower[:2]}/{lower[2:4]}/{lower}"
    return f"{CARGO_SPARSE_INDEX_BASE}/{rel}"


# ── ZIP HTTP Range Central Directory Reader (2-Request Wheel Metadata) ────────


def _parse_content_range(header_val: str | None) -> tuple[int, int, int | None] | None:
    if not header_val:
        return None
    m = _CONTENT_RANGE_RE.match(header_val.strip())
    if not m:
        return None
    start = int(m.group(1))
    end = int(m.group(2))
    total = None if m.group(3) == "*" else int(m.group(3))
    return start, end, total


def _find_zip_eocd(buf: bytes) -> tuple[int, int, int] | None:
    """Locate ZIP EOCD (and optional ZIP64 EOCD) returning ``(eocd_pos, cd_offset, cd_size)``."""
    search_end = len(buf)
    while search_end >= 22:
        pos = buf.rfind(_ZIP_EOCD_SIG, 0, search_end)
        if pos == -1:
            return None
        if pos + 22 <= len(buf):
            _sig, _disk, _cd_disk, _d_ent, _t_ent, cd_size, cd_offset, comment_len = struct.unpack(
                "<4sHHHHIIH", buf[pos : pos + 22]
            )
            if pos + 22 + comment_len == len(buf):
                if cd_offset == 0xFFFFFFFF or cd_size == 0xFFFFFFFF:
                    loc_pos = pos - 20
                    if loc_pos >= 0 and buf[loc_pos : loc_pos + 4] == _ZIP64_LOCATOR_SIG:
                        _lsig, _ldisk, _z64_offset, _ltotal = struct.unpack(
                            "<4sIQI", buf[loc_pos : loc_pos + 20]
                        )
                        z64_pos = buf.rfind(_ZIP64_EOCD_SIG, 0, loc_pos)
                        if z64_pos != -1 and z64_pos + 56 <= loc_pos:
                            (
                                _zsig,
                                _zsize,
                                _zvm,
                                _zvn,
                                _zdisk,
                                _zcd_disk,
                                _zd_ent,
                                _zt_ent,
                                z_cd_size,
                                z_cd_off,
                            ) = struct.unpack("<4sQHHIIQQQQ", buf[z64_pos : z64_pos + 56])
                            return pos, int(z_cd_off), int(z_cd_size)
                    return None
                return pos, int(cd_offset), int(cd_size)
        search_end = pos
    return None


def _parse_zip64_extra(
    extra: bytes,
    *,
    need_uncomp: bool,
    need_comp: bool,
    need_offset: bool,
) -> tuple[int | None, int | None]:
    """Extract ZIP64 ``(comp_size, local_header_offset)`` from an extra field block."""
    pos = 0
    while pos + 4 <= len(extra):
        header_id, data_size = struct.unpack("<HH", extra[pos : pos + 4])
        pos += 4
        if pos + data_size > len(extra):
            break
        if header_id == 0x0001:
            sub = extra[pos : pos + data_size]
            sub_pos = 0
            comp_val: int | None = None
            off_val: int | None = None
            if need_uncomp and sub_pos + 8 <= len(sub):
                sub_pos += 8
            if need_comp and sub_pos + 8 <= len(sub):
                comp_val = struct.unpack("<Q", sub[sub_pos : sub_pos + 8])[0]
                sub_pos += 8
            if need_offset and sub_pos + 8 <= len(sub):
                off_val = struct.unpack("<Q", sub[sub_pos : sub_pos + 8])[0]
            return comp_val, off_val
        pos += data_size
    return None, None


def _find_dist_info_metadata_in_cd(cd_bytes: bytes) -> tuple[int, int, int, int] | None:
    """Scan Central Directory records for ``*.dist-info/METADATA``.

    Returns ``(local_header_offset, compressed_size, compression_method, fname_len)`` or ``None``.
    """
    pos = 0
    cd_len = len(cd_bytes)
    fallback_hit: tuple[int, int, int, int] | None = None
    while pos + 46 <= cd_len:
        if cd_bytes[pos : pos + 4] != _ZIP_CD_SIG:
            break
        (
            _sig,
            _ver_made,
            _ver_needed,
            _flags,
            comp_method,
            _mod_time,
            _mod_date,
            _crc32,
            comp_size,
            uncomp_size,
            fname_len,
            extra_len,
            comment_len,
            _disk_start,
            _int_attr,
            _ext_attr,
            local_offset,
        ) = struct.unpack("<4sHHHHHHIIIHHHHHII", cd_bytes[pos : pos + 46])

        fname_start = pos + 46
        extra_start = fname_start + fname_len
        next_pos = extra_start + extra_len + comment_len
        if next_pos > cd_len:
            break

        fname = cd_bytes[fname_start:extra_start].decode("utf-8", errors="replace")
        if comp_size == 0xFFFFFFFF or local_offset == 0xFFFFFFFF:
            z_comp, z_off = _parse_zip64_extra(
                cd_bytes[extra_start : extra_start + extra_len],
                need_uncomp=(uncomp_size == 0xFFFFFFFF),
                need_comp=(comp_size == 0xFFFFFFFF),
                need_offset=(local_offset == 0xFFFFFFFF),
            )
            if z_comp is not None:
                comp_size = z_comp
            if z_off is not None:
                local_offset = z_off
            if comp_size == 0xFFFFFFFF or local_offset == 0xFFFFFFFF:
                pos = next_pos
                continue

        parts = fname.split("/")
        if len(parts) == 2 and parts[0].endswith(".dist-info") and parts[1] == "METADATA":
            return int(local_offset), int(comp_size), int(comp_method), int(fname_len)
        if fallback_hit is None and fname.endswith(".dist-info/METADATA"):
            fallback_hit = (int(local_offset), int(comp_size), int(comp_method), int(fname_len))

        pos = next_pos
    return fallback_hit


def _is_safe_wheel_url(
    url: str,
    *,
    trusted_hosts: frozenset[str] = TRUSTED_WHEEL_HOSTS,
) -> bool:
    """Require HTTPS on an explicitly allowlisted public wheel host."""
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme.lower() != "https":
        return False
    raw_host = parsed.hostname or ""
    host = raw_host.strip().lower()
    if not host or host.endswith("."):
        return False
    allowed = {h.strip().lower() for h in trusted_hosts}
    if host not in allowed:
        return False
    return not is_non_public_host(host)


def _decompress_zip_entry(raw_data: bytes, comp_method: int) -> str | None:
    if comp_method == 0:
        if len(raw_data) > MAX_METADATA_BYTES:
            return None
        uncompressed = raw_data
    elif comp_method == 8:
        try:
            decomp = zlib.decompressobj(-15)
            uncompressed = decomp.decompress(raw_data, MAX_METADATA_BYTES + 1)
            if len(uncompressed) > MAX_METADATA_BYTES or decomp.unconsumed_tail:
                return None
            tail = decomp.flush()
            if len(uncompressed) + len(tail) > MAX_METADATA_BYTES:
                return None
            uncompressed += tail
        except zlib.error:
            return None
    else:
        return None
    return uncompressed.decode("utf-8", errors="replace")


def _extract_from_local_header(
    lfh_buf: bytes,
    *,
    comp_size: int,
    comp_method: int,
) -> tuple[str | None, int | None]:
    """Parse a ZIP Local File Header (``PK\\x03\\x04``) and decompress entry payload.

    Returns ``(decoded_text, data_start_offset)``. If the buffer is truncated before the
    end of compressed data, ``decoded_text`` is ``None`` and ``data_start_offset`` tells
    the caller where the compressed stream begins relative to the Local File Header.
    """
    if len(lfh_buf) < 30 or lfh_buf[:4] != _ZIP_LFH_SIG:
        return None, None
    (
        _sig,
        _ver_needed,
        _flags,
        _lfh_method,
        _mod_time,
        _mod_date,
        _crc32,
        _lfh_comp_size,
        _lfh_uncomp_size,
        lfh_fname_len,
        lfh_extra_len,
    ) = struct.unpack("<4sHHHHHIIIHH", lfh_buf[:30])
    data_start = 30 + lfh_fname_len + lfh_extra_len
    if data_start + comp_size > len(lfh_buf):
        return None, data_start
    raw_data = lfh_buf[data_start : data_start + comp_size]
    return _decompress_zip_entry(raw_data, comp_method), data_start


def fetch_wheel_metadata_via_range(
    wheel_url: str,
    *,
    pool: RateLimitedHttpPool,
    trusted_hosts: frozenset[str] = TRUSTED_WHEEL_HOSTS,
) -> tuple[str | None, int]:
    """Fetch ``*.dist-info/METADATA`` from a remote ``.whl`` using 2 HTTP ``Range`` requests.

    Request 1 reads the last 64 KiB (``Range: bytes=-65536``, falling back to ``HEAD`` +
    explicit byte range when suffix ranges are unsupported) to parse the ZIP EOCD
    (``PK\\x05\\x06``) and Central Directory (``PK\\x01\\x02``).
    Request 2 reads the Local File Header (``PK\\x03\\x04``) and compressed payload of
    ``*.dist-info/METADATA`` and decompresses stored (0) or raw-deflate (8) bytes.

    Returns ``(metadata_text_or_none, bytes_transferred)``.
    """
    if not _is_safe_wheel_url(wheel_url, trusted_hosts=trusted_hosts):
        return None, 0

    bytes_transferred = 0

    def _charge(resp: HttpResponse) -> None:
        nonlocal bytes_transferred
        bytes_transferred += resp.wire_bytes if resp.wire_bytes > 0 else len(resp.body)

    # ── Request 1: tail 64 KiB for ZIP EOCD + Central Directory ────────────────
    try:
        resp1 = pool.request(
            "GET",
            wheel_url,
            headers={
                "Range": f"bytes=-{RANGE_TAIL_BYTES}",
                "Accept-Encoding": "identity",
            },
        )
    except _NETWORK_ERRORS:
        return None, bytes_transferred
    _charge(resp1)

    tail_bytes: bytes
    tail_start: int | None
    total_size: int | None

    if resp1.status == 206:
        tail_bytes = resp1.body
        cr = _parse_content_range(resp1.headers.get("content-range"))
        if cr is not None:
            tail_start, _end, total_size = cr
        else:
            tail_start = 0 if len(tail_bytes) < RANGE_TAIL_BYTES else None
            total_size = len(tail_bytes) if tail_start == 0 else None
    elif resp1.status == 200:
        tail_bytes = resp1.body
        tail_start = 0
        total_size = len(tail_bytes)
    elif resp1.status in (400, 416, 501):
        # Fallback when server does not support suffix ranges: HEAD -> explicit Range
        try:
            head_resp = pool.request(
                "HEAD",
                wheel_url,
                headers={"Accept-Encoding": "identity"},
            )
        except _NETWORK_ERRORS:
            return None, bytes_transferred
        _charge(head_resp)
        cl_raw = head_resp.headers.get("content-length")
        if head_resp.status != 200 or not cl_raw or not cl_raw.isdigit():
            return None, bytes_transferred
        total_size = int(cl_raw)
        if total_size <= 0:
            return None, bytes_transferred
        explicit_start = max(0, total_size - RANGE_TAIL_BYTES)
        explicit_end = total_size - 1
        try:
            resp1b = pool.request(
                "GET",
                wheel_url,
                headers={
                    "Range": f"bytes={explicit_start}-{explicit_end}",
                    "Accept-Encoding": "identity",
                },
            )
        except _NETWORK_ERRORS:
            return None, bytes_transferred
        _charge(resp1b)
        if resp1b.status == 206:
            tail_bytes = resp1b.body
            cr = _parse_content_range(resp1b.headers.get("content-range"))
            tail_start = cr[0] if cr is not None else explicit_start
            if cr is not None and cr[2] is not None:
                total_size = cr[2]
        elif resp1b.status == 200:
            tail_bytes = resp1b.body
            tail_start = 0
            total_size = len(tail_bytes)
        else:
            return None, bytes_transferred
    else:
        return None, bytes_transferred

    eocd_info = _find_zip_eocd(tail_bytes)
    if eocd_info is None:
        return None, bytes_transferred
    eocd_pos, cd_offset, cd_size = eocd_info
    if cd_offset < 0 or cd_size <= 0 or cd_size > MAX_ZIP_CD_BYTES:
        return None, bytes_transferred

    # Slice or fetch the Central Directory
    cd_bytes: bytes | None = None
    if tail_start is not None:
        cd_rel = cd_offset - tail_start
        if cd_rel >= 0 and cd_rel + cd_size <= len(tail_bytes):
            cd_bytes = tail_bytes[cd_rel : cd_rel + cd_size]
    elif cd_size <= eocd_pos:
        cd_bytes = tail_bytes[eocd_pos - cd_size : eocd_pos]

    if cd_bytes is None:
        cd_end = cd_offset + cd_size - 1
        try:
            cd_resp = pool.request(
                "GET",
                wheel_url,
                headers={
                    "Range": f"bytes={cd_offset}-{cd_end}",
                    "Accept-Encoding": "identity",
                },
            )
        except _NETWORK_ERRORS:
            return None, bytes_transferred
        _charge(cd_resp)
        if cd_resp.status == 200:
            if len(cd_resp.body) < cd_offset + cd_size:
                return None, bytes_transferred
            cd_bytes = cd_resp.body[cd_offset : cd_offset + cd_size]
        elif cd_resp.status == 206:
            if len(cd_resp.body) < cd_size:
                return None, bytes_transferred
            cd_bytes = cd_resp.body[:cd_size]
        else:
            return None, bytes_transferred

    meta_entry = _find_dist_info_metadata_in_cd(cd_bytes)
    if meta_entry is None:
        return None, bytes_transferred
    local_offset, comp_size, comp_method, fname_len = meta_entry
    max_comp = MAX_METADATA_BYTES if comp_method == 0 else MAX_ZIP_COMP_METADATA_BYTES
    if local_offset < 0 or comp_size < 0 or comp_size > max_comp or comp_method not in (0, 8):
        return None, bytes_transferred

    # If the Local File Header + payload is already contained in Request 1's buffer
    # (e.g. a small wheel < 64 KiB or 200 full-body response), extract without Request 2.
    if tail_start is not None and local_offset >= tail_start:
        rel_lfh = local_offset - tail_start
        if rel_lfh + 30 <= len(tail_bytes):
            text, _data_start = _extract_from_local_header(
                tail_bytes[rel_lfh:],
                comp_size=comp_size,
                comp_method=comp_method,
            )
            if text is not None:
                return text, bytes_transferred

    # ── Request 2: Local File Header + compressed METADATA payload ─────────────
    range_end = local_offset + 30 + fname_len + 1024 + comp_size
    if total_size is not None and total_size > 0:
        range_end = min(range_end, total_size - 1)
    try:
        resp2 = pool.request(
            "GET",
            wheel_url,
            headers={
                "Range": f"bytes={local_offset}-{range_end}",
                "Accept-Encoding": "identity",
            },
        )
    except _NETWORK_ERRORS:
        return None, bytes_transferred
    _charge(resp2)

    if resp2.status == 200:
        lfh_buf = resp2.body[local_offset:]
    elif resp2.status == 206:
        lfh_buf = resp2.body
    else:
        return None, bytes_transferred

    text, data_start = _extract_from_local_header(
        lfh_buf,
        comp_size=comp_size,
        comp_method=comp_method,
    )
    if text is not None:
        return text, bytes_transferred

    # Rare fallback: Local File Header had >1024 bytes of extra fields.
    if data_start is not None and 30 <= data_start <= 131_100 and 0 < comp_size <= max_comp:
        payload_start = local_offset + data_start
        payload_end = payload_start + comp_size - 1
        try:
            resp3 = pool.request(
                "GET",
                wheel_url,
                headers={
                    "Range": f"bytes={payload_start}-{payload_end}",
                    "Accept-Encoding": "identity",
                },
            )
        except _NETWORK_ERRORS:
            return None, bytes_transferred
        _charge(resp3)
        if resp3.status == 200 and len(resp3.body) >= payload_start + comp_size:
            raw_payload = resp3.body[payload_start : payload_start + comp_size]
            return _decompress_zip_entry(raw_payload, comp_method), bytes_transferred
        if resp3.status == 206 and len(resp3.body) >= comp_size:
            return _decompress_zip_entry(resp3.body[:comp_size], comp_method), bytes_transferred

    return None, bytes_transferred


# ── Python Core Metadata Parser (RFC 822 / PEP 639) ───────────────────────────


def _clean_meta_value(raw: str | None) -> str | None:
    if not raw:
        return None
    cleaned = raw.strip()
    if not cleaned or cleaned.upper() == "UNKNOWN":
        return None
    return cleaned


def resolve_pypi_licenses(
    license_expression: str | None,
    license_field: str | None,
    classifiers: list[str],
) -> list[str]:
    """Resolve PyPI licenses in priority order: PEP 639 -> legacy License -> classifiers."""
    expr = _clean_meta_value(license_expression)
    if expr:
        return [expr]
    legacy = _clean_meta_value(license_field)
    if legacy and "\n" not in legacy and len(legacy) <= 120:
        return [legacy]
    found: list[str] = []
    for clf in classifiers:
        if not clf.startswith("License ::"):
            continue
        parts = [p.strip() for p in clf.split("::") if p.strip()]
        if len(parts) < 2:
            continue
        tail = parts[-1]
        if tail == "OSI Approved":
            continue
        mapped = _TROVE_LICENSE_MAP.get(tail, tail)
        if mapped not in found:
            found.append(mapped)
    return found


def parse_core_metadata(text: str) -> dict[str, Any]:
    """Parse Python wheel/sdist Core Metadata (RFC 822) using stdlib ``email.parser``.

    Extracts PEP 639 ``license_expression``, legacy ``license``, ``classifiers``,
    ``requires_python``, ``requires_dist``, ``summary``, ``project_urls``, and
    resolved ``licenses``.
    """
    msg = email.parser.Parser().parsestr(text)

    name = _clean_meta_value(msg.get("Name"))
    version = _clean_meta_value(msg.get("Version"))
    license_expression = _clean_meta_value(msg.get("License-Expression"))
    license_field = _clean_meta_value(msg.get("License"))
    requires_python = _clean_meta_value(msg.get("Requires-Python"))
    summary = _clean_meta_value(msg.get("Summary"))

    classifiers = [c.strip() for c in msg.get_all("Classifier", []) if c.strip()]
    requires_dist = [r.strip() for r in msg.get_all("Requires-Dist", []) if r.strip()]

    project_urls: dict[str, str] = {}
    for entry in msg.get_all("Project-URL", []):
        if "," not in entry:
            continue
        label, url = entry.split(",", 1)
        label_clean = label.strip()
        url_clean = url.strip()
        if label_clean and url_clean:
            project_urls[label_clean] = url_clean
    home_page = _clean_meta_value(msg.get("Home-page"))
    if home_page and "Homepage" not in project_urls:
        project_urls["Homepage"] = home_page

    licenses = resolve_pypi_licenses(license_expression, license_field, classifiers)

    return {
        "name": name,
        "version": version,
        "license_expression": license_expression,
        "license": license_field,
        "classifiers": classifiers,
        "licenses": licenses,
        "requires_python": requires_python,
        "requires_dist": requires_dist,
        "summary": summary,
        "project_urls": project_urls,
    }


def _pick_source_repo(project_urls: dict[str, str]) -> str | None:
    if not project_urls:
        return None
    lower_map = {k.lower(): v for k, v in project_urls.items()}
    for key in ("repository", "source", "source code", "github", "homepage", "home"):
        val = lower_map.get(key)
        if val and val.startswith(("http://", "https://")):
            return val
    return None


# ── Cargo Sparse Index Tier-2 Enricher ────────────────────────────────────────


def parse_cargo_sparse_ndjson(text: str) -> list[dict[str, Any]]:
    """Parse Cargo Sparse Index NDJSON text into a list of entry dicts."""
    entries: list[dict[str, Any]] = []
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        try:
            parsed: Any = json.loads(line)
        except json.JSONDecodeError:
            continue
        doc = _as_dict(parsed)
        if doc is not None and isinstance(doc.get("vers"), str):
            entries.append(doc)
    return entries


def _summarize_cargo_sparse(crate_lower: str, entries: list[dict[str, Any]]) -> dict[str, Any]:
    yanked_by_ver: dict[str, bool] = {}
    rust_ver_by_ver: dict[str, str] = {}
    pubtime_by_ver: dict[str, str] = {}
    non_yanked_versions: list[str] = []

    for entry in entries:
        ver_raw = entry.get("vers")
        if not isinstance(ver_raw, str) or not ver_raw.strip():
            continue
        ver = ver_raw.strip()
        yanked = bool(entry.get("yanked"))
        yanked_by_ver[ver] = yanked
        if not yanked:
            non_yanked_versions.append(ver)
        rv = entry.get("rust_version")
        if isinstance(rv, str) and rv.strip():
            rust_ver_by_ver[ver] = rv.strip()
        pt = entry.get("pubtime")
        if isinstance(pt, str) and pt.strip():
            pubtime_by_ver[ver] = pt.strip()

    latest_version = select_latest_semver(non_yanked_versions)
    return {
        "name": crate_lower,
        "latestVersion": latest_version,
        "yankedByVersion": yanked_by_ver,
        "rustVersionByVersion": rust_ver_by_ver,
        "pubtimeByVersion": pubtime_by_ver,
    }


def _enrich_cargo_tier2(
    nodes: list[DepNode],
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
    graph: DepsGraph,
    stats: Tier2Stats,
) -> None:
    if not nodes or not (options.check_updates or options.check_yanked):
        return

    by_crate: dict[str, list[DepNode]] = defaultdict(list)
    for node in nodes:
        by_crate[node.name.strip().lower()].append(node)

    summaries: dict[str, dict[str, Any]] = {}
    to_fetch: list[tuple[str, dict[str, Any] | None, str | None, str | None]] = []

    for crate_lower in sorted(by_crate):
        entry = cache.get(
            "packages",
            crate_lower,
            ecosystem="cargo",
            ttl_seconds=PACKAGE_TTL_SECONDS,
            allow_stale=True,
        )
        entry_data = _as_dict(entry.data) if entry is not None else None

        if options.offline:
            if entry_data is not None:
                stats.cache_hits += 1
                summaries[crate_lower] = entry_data
            continue

        if not options.refresh and entry is not None and entry.is_fresh and entry_data is not None:
            stats.cache_hits += 1
            summaries[crate_lower] = entry_data
            continue

        to_fetch.append(
            (
                crate_lower,
                entry_data,
                entry.etag if entry is not None else None,
                entry.last_modified if entry is not None else None,
            )
        )

    if to_fetch and pool is not None:

        def fetch_one(
            item: tuple[str, dict[str, Any] | None, str | None, str | None],
        ) -> tuple[str, dict[str, Any] | None, str | None, str | None, str | None]:
            crate_lower, stale_data, etag, last_mod = item
            try:
                url = cargo_sparse_index_url(crate_lower)
            except ValueError as exc:
                return crate_lower, stale_data, None, None, str(exc)

            req_headers: dict[str, str] = {}
            if etag:
                req_headers["If-None-Match"] = etag
            elif last_mod:
                req_headers["If-Modified-Since"] = last_mod

            try:
                resp = pool.request("GET", url, headers=req_headers)
            except _NETWORK_ERRORS as exc:
                return (
                    crate_lower,
                    stale_data,
                    None,
                    None,
                    f"Cargo sparse index fetch failed for {crate_lower}: {exc}",
                )

            if resp.status == 304 and stale_data is not None:
                new_etag = resp.headers.get("etag") or etag
                new_lm = resp.headers.get("last-modified") or last_mod
                return crate_lower, stale_data, new_etag, new_lm, None

            if resp.status == 200:
                entries = parse_cargo_sparse_ndjson(resp.body.decode("utf-8", errors="replace"))
                summary = _summarize_cargo_sparse(crate_lower, entries)
                return (
                    crate_lower,
                    summary,
                    resp.headers.get("etag"),
                    resp.headers.get("last-modified"),
                    None,
                )

            return (
                crate_lower,
                stale_data,
                None,
                None,
                f"Cargo sparse index returned HTTP {resp.status} for {crate_lower}",
            )

        for crate_lower, summary, new_etag, new_lm, warning in pool.map_tasks(
            fetch_one, to_fetch, max_workers=12
        ):
            if warning:
                _append_warning(graph, stats, warning)
            if summary is not None:
                summaries[crate_lower] = summary
                if warning is None:
                    cache.put(
                        "packages",
                        crate_lower,
                        summary,
                        ecosystem="cargo",
                        etag=new_etag,
                        last_modified=new_lm,
                    )

    for crate_lower, crate_nodes in by_crate.items():
        summary = summaries.get(crate_lower)
        if summary is None:
            continue
        latest_raw = summary.get("latestVersion")
        latest_ver = latest_raw if isinstance(latest_raw, str) and latest_raw else None
        yanked_map = _as_dict(summary.get("yankedByVersion")) or {}
        rv_map = _as_dict(summary.get("rustVersionByVersion")) or {}
        pt_map = _as_dict(summary.get("pubtimeByVersion")) or {}

        for node in crate_nodes:
            if options.check_updates:
                if latest_ver is not None:
                    node.latest_version = latest_ver
                    node.is_default = node.version == latest_ver
                stats.updates_checked += 1

            if options.check_yanked:
                if node.version in yanked_map:
                    node.yanked = bool(yanked_map[node.version])
                stats.yanked_checked += 1

            if not node.rust_version:
                rv = rv_map.get(node.version)
                if isinstance(rv, str) and rv:
                    node.rust_version = rv
            if not node.published_at:
                pt = pt_map.get(node.version)
                if isinstance(pt, str) and pt:
                    node.published_at = pt


# ── PyPI Tier-2 Enricher ──────────────────────────────────────────────────────


def _extract_version_from_pypi_filename(filename: str, norm_name: str) -> str | None:
    """Extract the version string from a PyPI wheel or sdist filename."""
    fn = filename.strip()
    if fn.endswith(".whl"):
        parts = fn[:-4].split("-")
        if len(parts) >= 5:
            return parts[1]
        return None
    for suffix in (".tar.gz", ".zip", ".tar.bz2", ".tar.xz", ".tgz"):
        if fn.endswith(suffix):
            stem = fn[: -len(suffix)]
            name_parts = [re.escape(part) for part in re.split(r"[-_.]+", norm_name) if part]
            if name_parts:
                prefix_re = "[-_.]+".join(name_parts)
                m = re.match(rf"^{prefix_re}-(.+)$", stem, re.IGNORECASE)
                if m:
                    return m.group(1)
            if "-" in stem:
                return stem.rsplit("-", 1)[1]
    return None


def summarize_pypi_simple(norm_name: str, doc: dict[str, Any]) -> dict[str, Any]:
    """Summarize a PyPI PEP 691 Simple API JSON document for shared cache storage."""
    raw_versions = [
        v.strip() for v in _as_list(doc.get("versions")) if isinstance(v, str) and v.strip()
    ]
    files = _as_list(doc.get("files"))
    has_non_yanked_file: dict[str, bool] = {}
    has_any_file: set[str] = set()

    for raw_file in files:
        fdoc = _as_dict(raw_file)
        if fdoc is None:
            continue
        fname = fdoc.get("filename")
        if not isinstance(fname, str) or not fname:
            continue
        ver = _extract_version_from_pypi_filename(fname, norm_name)
        if not ver:
            continue
        has_any_file.add(ver)
        yanked_val = fdoc.get("yanked")
        is_yanked = bool(yanked_val)
        if not is_yanked:
            has_non_yanked_file[ver] = True
        else:
            has_non_yanked_file.setdefault(ver, False)

    all_versions = raw_versions if raw_versions else sorted(has_any_file)
    candidates = [v for v in all_versions if v not in has_any_file or has_non_yanked_file.get(v)]
    latest_version = select_latest_pep440(candidates)
    yanked_by_ver = {ver: not ok for ver, ok in has_non_yanked_file.items()}

    return {
        "name": norm_name,
        "latestVersion": latest_version,
        "versions": all_versions,
        "yankedByVersion": yanked_by_ver,
    }


_summarize_pypi_simple = summarize_pypi_simple


def select_pypi_artifact(
    files: list[dict[str, Any]],
    *,
    target_platform: str | None,
) -> tuple[int | None, str | None, str | None]:
    """Select target-platform wheel (with sdist fallback), returning ``(size, wheel_url, upload_time)``."""
    os_fam, arch, prefer_musl = _resolve_target_platform(target_platform)
    wheel_entries = [u for u in files if str(u.get("packagetype") or "") == "bdist_wheel"]
    sdist_entries = [u for u in files if str(u.get("packagetype") or "") == "sdist"]
    selected = _select_wheel(wheel_entries, os_fam=os_fam, arch=arch, prefer_musl=prefer_musl)
    chosen = selected if selected is not None else (sdist_entries[0] if sdist_entries else None)
    if chosen is None:
        return None, None, None
    raw_sz = chosen.get("size")
    size_val = raw_sz if (not isinstance(raw_sz, bool) and isinstance(raw_sz, int)) else None
    raw_url = chosen.get("url")
    wheel_url = raw_url if isinstance(raw_url, str) and raw_url.endswith(".whl") else None
    raw_ut = chosen.get("upload_time_iso_8601") or chosen.get("upload_time")
    upload_time = raw_ut.strip() if isinstance(raw_ut, str) and raw_ut.strip() else None
    return size_val, wheel_url, upload_time


def _parse_pypi_version_json(doc: dict[str, Any]) -> dict[str, Any]:
    """Parse PyPI versioned JSON into a platform-independent cache record."""
    info = _as_dict(doc.get("info")) or {}
    urls = [u for raw in _as_list(doc.get("urls")) if (u := _as_dict(raw)) is not None]

    info_yanked = bool(info.get("yanked"))
    urls_yanked = bool(urls) and all(bool(u.get("yanked")) for u in urls)
    yanked = info_yanked or urls_yanked

    files: list[dict[str, Any]] = []
    for u in urls:
        raw_sz = u.get("size")
        size_int = raw_sz if (not isinstance(raw_sz, bool) and isinstance(raw_sz, int)) else None
        raw_ut = u.get("upload_time_iso_8601") or u.get("upload_time")
        ut_str = raw_ut.strip() if isinstance(raw_ut, str) and raw_ut.strip() else None
        files.append(
            {
                "packagetype": str(u.get("packagetype") or ""),
                "filename": str(u.get("filename") or ""),
                "url": str(u.get("url") or ""),
                "size": size_int,
                "upload_time": ut_str,
                "yanked": bool(u.get("yanked")),
            }
        )

    classifiers = [
        c.strip() for c in _as_list(info.get("classifiers")) if isinstance(c, str) and c.strip()
    ]
    lic_expr = info.get("license_expression")
    lic_field = info.get("license")
    licenses = resolve_pypi_licenses(
        lic_expr if isinstance(lic_expr, str) else None,
        lic_field if isinstance(lic_field, str) else None,
        classifiers,
    )

    project_urls: dict[str, str] = {}
    for k, v in (_as_dict(info.get("project_urls")) or {}).items():
        if isinstance(v, str) and v.strip():
            project_urls[str(k)] = v.strip()
    hp = info.get("home_page")
    if isinstance(hp, str) and hp.strip() and "Homepage" not in project_urls:
        project_urls["Homepage"] = hp.strip()

    req_py = _clean_meta_value(
        info.get("requires_python") if isinstance(info.get("requires_python"), str) else None
    )
    summary = _clean_meta_value(
        info.get("summary") if isinstance(info.get("summary"), str) else None
    )
    requires_dist = [
        r.strip() for r in _as_list(info.get("requires_dist")) if isinstance(r, str) and r.strip()
    ]

    return {
        "yanked": yanked,
        "requires_python": req_py,
        "files": files,
        "licenses": licenses,
        "summary": summary,
        "project_urls": project_urls,
        "requires_dist": requires_dist,
    }


def _apply_pypi_core_metadata(node: DepNode, meta: dict[str, Any]) -> None:
    rec_licenses = [
        lic for lic in _as_list(meta.get("licenses")) if isinstance(lic, str) and lic.strip()
    ]
    if rec_licenses and (not node.licenses or node.licenses == ["UNKNOWN"]):
        node.licenses = rec_licenses
    req_py = meta.get("requires_python")
    if isinstance(req_py, str) and req_py and not node.requires_python:
        node.requires_python = req_py
    summary = meta.get("summary")
    if isinstance(summary, str) and summary and not node.description:
        node.description = summary
    proj_urls = _as_dict(meta.get("project_urls"))
    if proj_urls is not None and not node.source_repo:
        str_urls = {k: v for k, v in proj_urls.items() if isinstance(v, str)}
        repo = _pick_source_repo(str_urls)
        if repo:
            node.source_repo = repo


def _enrich_pypi_tier2(
    nodes: list[DepNode],
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
    graph: DepsGraph,
    stats: Tier2Stats,
) -> None:
    if not nodes or not (options.enrich_sizes or options.check_updates or options.check_yanked):
        return

    sized_purls: set[str] = set()

    # ── 1. Direct <wheel_url>.metadata (immutable) + 2-request HTTP Range ZIP fallback
    wheel_meta_results: dict[str, dict[str, Any]] = {}
    wheel_to_fetch: list[DepNode] = []

    if options.enrich_sizes:
        for node in nodes:
            if not node.wheel_url:
                continue
            cache_key = f"wheel-metadata:{node.wheel_url}"
            cached = cache.get("immutable", cache_key, ecosystem="pypi", ttl_seconds=None)
            cached_data = _as_dict(cached.data) if cached is not None else None
            if cached_data is not None and cached_data.get("found", True) is not False:
                stats.cache_hits += 1
                wheel_meta_results[node.purl] = cached_data
                continue
            if options.offline:
                continue
            wheel_to_fetch.append(node)

    if wheel_to_fetch and pool is not None:

        def fetch_wheel_meta(
            node: DepNode,
        ) -> tuple[DepNode, dict[str, Any] | None, bool, str | None]:
            assert node.wheel_url is not None
            if not _is_safe_wheel_url(node.wheel_url):
                return (
                    node,
                    None,
                    False,
                    f"Skipping unsafe wheel URL for {node.purl} (requires trusted HTTPS host)",
                )
            meta_url = f"{node.wheel_url}.metadata"
            try:
                resp = pool.request("GET", meta_url)
            except _NETWORK_ERRORS as exc:
                return node, None, False, f"PyPI wheel metadata fetch failed for {node.purl}: {exc}"

            if resp.status == 200 and resp.body:
                parsed = parse_core_metadata(resp.body.decode("utf-8", errors="replace"))
                parsed["found"] = True
                return node, parsed, False, None

            if resp.status == 404:
                range_text, _nbytes = fetch_wheel_metadata_via_range(node.wheel_url, pool=pool)
                if range_text is not None:
                    parsed = parse_core_metadata(range_text)
                    parsed["found"] = True
                    return node, parsed, True, None
                return (
                    node,
                    None,
                    False,
                    f"PyPI wheel metadata 404 and HTTP Range ZIP fallback failed for {node.purl}",
                )

            return (
                node,
                None,
                False,
                f"PyPI wheel metadata returned HTTP {resp.status} for {node.purl}",
            )

        for node, parsed, used_range, warning in pool.map_tasks(
            fetch_wheel_meta, wheel_to_fetch, max_workers=12
        ):
            if warning:
                _append_warning(graph, stats, warning)
            if used_range:
                stats.range_zip_fallbacks += 1
            if parsed is not None and node.wheel_url is not None:
                wheel_meta_results[node.purl] = parsed
                cache.put(
                    "immutable",
                    f"wheel-metadata:{node.wheel_url}",
                    parsed,
                    ecosystem="pypi",
                )

    for node in nodes:
        meta = wheel_meta_results.get(node.purl)
        if meta is not None:
            _apply_pypi_core_metadata(node, meta)
            if options.enrich_sizes and node.artifact_bytes is not None:
                if node.active_platform_bytes is None:
                    node.active_platform_bytes = node.artifact_bytes if node.active_platform else 0
                sized_purls.add(node.purl)

    # ── 2. PyPI versioned JSON (/pypi/<norm_name>/<ver>/json) with ETag/304 ────
    ver_records: dict[str, dict[str, Any]] = {}
    ver_to_fetch: list[tuple[DepNode, dict[str, Any] | None, str | None, str | None]] = []

    for node in nodes:
        need_ver_json = options.check_yanked or (
            options.enrich_sizes and (not node.wheel_url or node.artifact_bytes is None)
        )
        if not need_ver_json:
            continue
        cache_key = f"ver:{node.name}@{node.version}"
        entry = cache.get(
            "packages",
            cache_key,
            ecosystem="pypi",
            ttl_seconds=PACKAGE_TTL_SECONDS,
            allow_stale=True,
        )
        entry_data = _as_dict(entry.data) if entry is not None else None
        if options.offline:
            if entry_data is not None:
                stats.cache_hits += 1
                ver_records[node.purl] = entry_data
            continue
        if not options.refresh and entry is not None and entry.is_fresh and entry_data is not None:
            stats.cache_hits += 1
            ver_records[node.purl] = entry_data
            continue
        ver_to_fetch.append(
            (
                node,
                entry_data,
                entry.etag if entry is not None else None,
                entry.last_modified if entry is not None else None,
            )
        )

    if ver_to_fetch and pool is not None:

        def fetch_pypi_ver(
            item: tuple[DepNode, dict[str, Any] | None, str | None, str | None],
        ) -> tuple[DepNode, dict[str, Any] | None, str | None, str | None, str | None]:
            node, stale_data, etag, last_mod = item
            enc_name = urllib.parse.quote(node.name, safe="")
            enc_ver = urllib.parse.quote(node.version, safe="")
            url = f"{PYPI_API_BASE}/pypi/{enc_name}/{enc_ver}/json"
            req_headers: dict[str, str] = {}
            if etag:
                req_headers["If-None-Match"] = etag
            elif last_mod:
                req_headers["If-Modified-Since"] = last_mod
            try:
                resp = pool.request("GET", url, headers=req_headers)
            except _NETWORK_ERRORS as exc:
                return (
                    node,
                    stale_data,
                    None,
                    None,
                    f"PyPI versioned JSON fetch failed for {node.purl}: {exc}",
                )
            if resp.status == 304 and stale_data is not None:
                return (
                    node,
                    stale_data,
                    resp.headers.get("etag") or etag,
                    resp.headers.get("last-modified") or last_mod,
                    None,
                )
            if resp.status == 200 and resp.body:
                try:
                    raw_doc: Any = json.loads(resp.body.decode("utf-8"))
                except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                    return (
                        node,
                        stale_data,
                        None,
                        None,
                        f"PyPI versioned JSON decode failed for {node.purl}: {exc}",
                    )
                doc = _as_dict(raw_doc)
                if doc is not None:
                    parsed = _parse_pypi_version_json(doc)
                    return (
                        node,
                        parsed,
                        resp.headers.get("etag"),
                        resp.headers.get("last-modified"),
                        None,
                    )
            return (
                node,
                stale_data,
                None,
                None,
                f"PyPI versioned JSON returned HTTP {resp.status} for {node.purl}",
            )

        for node, rec, new_etag, new_lm, warning in pool.map_tasks(
            fetch_pypi_ver, ver_to_fetch, max_workers=10
        ):
            if warning:
                _append_warning(graph, stats, warning)
            if rec is not None:
                ver_records[node.purl] = rec
                if warning is None:
                    cache.put(
                        "packages",
                        f"ver:{node.name}@{node.version}",
                        rec,
                        ecosystem="pypi",
                        etag=new_etag,
                        last_modified=new_lm,
                    )

    for node in nodes:
        rec = ver_records.get(node.purl)
        if rec is None:
            continue
        _apply_pypi_core_metadata(node, rec)
        if options.check_yanked:
            node.yanked = bool(rec.get("yanked"))
            stats.yanked_checked += 1
        raw_files = rec.get("files")
        if isinstance(raw_files, list):
            file_dicts = [f for item in _as_list(raw_files) if (f := _as_dict(item)) is not None]
            raw_sz, w_url, pub = select_pypi_artifact(
                file_dicts, target_platform=options.target_platform
            )
        else:
            sz_cand = rec.get("size")
            raw_sz = (
                sz_cand if (not isinstance(sz_cand, bool) and isinstance(sz_cand, int)) else None
            )
            w_cand = rec.get("wheel_url")
            w_url = w_cand if isinstance(w_cand, str) and w_cand else None
            pub_cand = rec.get("published_at")
            pub = pub_cand if isinstance(pub_cand, str) and pub_cand else None
        if raw_sz is not None:
            if node.artifact_bytes is None:
                node.artifact_bytes = raw_sz
                node.active_platform_bytes = raw_sz if node.active_platform else 0
            if options.enrich_sizes:
                sized_purls.add(node.purl)
        if not node.wheel_url and w_url:
            node.wheel_url = w_url
        if not node.published_at and pub:
            node.published_at = pub

    stats.sizes_enriched += len(sized_purls)

    # ── 3. PyPI PEP 691 Simple API (/simple/<norm_name>/) for latestVersion ───
    if not options.check_updates:
        return

    by_pkg: dict[str, list[DepNode]] = defaultdict(list)
    for node in nodes:
        by_pkg[node.name].append(node)

    simple_summaries: dict[str, dict[str, Any]] = {}
    simple_to_fetch: list[tuple[str, dict[str, Any] | None, str | None, str | None]] = []

    for norm_name in sorted(by_pkg):
        cache_key = f"simple:{norm_name}"
        entry = cache.get(
            "packages",
            cache_key,
            ecosystem="pypi",
            ttl_seconds=PACKAGE_TTL_SECONDS,
            allow_stale=True,
        )
        entry_data = _as_dict(entry.data) if entry is not None else None
        if options.offline:
            if entry_data is not None:
                stats.cache_hits += 1
                simple_summaries[norm_name] = entry_data
            continue
        if not options.refresh and entry is not None and entry.is_fresh and entry_data is not None:
            stats.cache_hits += 1
            simple_summaries[norm_name] = entry_data
            continue
        simple_to_fetch.append(
            (
                norm_name,
                entry_data,
                entry.etag if entry is not None else None,
                entry.last_modified if entry is not None else None,
            )
        )

    if simple_to_fetch and pool is not None:

        def fetch_simple(
            item: tuple[str, dict[str, Any] | None, str | None, str | None],
        ) -> tuple[str, dict[str, Any] | None, str | None, str | None, str | None]:
            norm_name, stale_data, etag, last_mod = item
            enc_name = urllib.parse.quote(norm_name, safe="")
            url = f"{PYPI_API_BASE}/simple/{enc_name}/"
            req_headers: dict[str, str] = {"Accept": PYPI_SIMPLE_ACCEPT}
            if etag:
                req_headers["If-None-Match"] = etag
            elif last_mod:
                req_headers["If-Modified-Since"] = last_mod
            try:
                resp = pool.request("GET", url, headers=req_headers)
            except _NETWORK_ERRORS as exc:
                return (
                    norm_name,
                    stale_data,
                    None,
                    None,
                    f"PyPI Simple API fetch failed for {norm_name}: {exc}",
                )
            if resp.status == 304 and stale_data is not None:
                return (
                    norm_name,
                    stale_data,
                    resp.headers.get("etag") or etag,
                    resp.headers.get("last-modified") or last_mod,
                    None,
                )
            if resp.status == 200 and resp.body:
                try:
                    raw_doc: Any = json.loads(resp.body.decode("utf-8"))
                except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                    return (
                        norm_name,
                        stale_data,
                        None,
                        None,
                        f"PyPI Simple API decode failed for {norm_name}: {exc}",
                    )
                doc = _as_dict(raw_doc)
                if doc is not None:
                    summary = _summarize_pypi_simple(norm_name, doc)
                    return (
                        norm_name,
                        summary,
                        resp.headers.get("etag"),
                        resp.headers.get("last-modified"),
                        None,
                    )
            return (
                norm_name,
                stale_data,
                None,
                None,
                f"PyPI Simple API returned HTTP {resp.status} for {norm_name}",
            )

        for norm_name, summary, new_etag, new_lm, warning in pool.map_tasks(
            fetch_simple, simple_to_fetch, max_workers=10
        ):
            if warning:
                _append_warning(graph, stats, warning)
            if summary is not None:
                simple_summaries[norm_name] = summary
                if warning is None:
                    cache.put(
                        "packages",
                        f"simple:{norm_name}",
                        summary,
                        ecosystem="pypi",
                        etag=new_etag,
                        last_modified=new_lm,
                    )

    for norm_name, pkg_nodes in by_pkg.items():
        summary = simple_summaries.get(norm_name)
        if summary is None:
            continue
        latest_raw = summary.get("latestVersion")
        latest_ver = latest_raw if isinstance(latest_raw, str) and latest_raw else None
        for node in pkg_nodes:
            if latest_ver is not None:
                node.latest_version = latest_ver
                node.is_default = node.version == latest_ver
            stats.updates_checked += 1


# ── npm Tier-2 Enricher ───────────────────────────────────────────────────────


def _parse_npm_licenses(doc: dict[str, Any]) -> list[str]:
    licenses: list[str] = []
    lic = doc.get("license")
    if isinstance(lic, str) and lic.strip():
        licenses.append(lic.strip())
    elif isinstance(lic, dict):
        ltype = cast(dict[str, Any], lic).get("type")
        if isinstance(ltype, str) and ltype.strip():
            licenses.append(ltype.strip())
    if not licenses:
        for item in _as_list(doc.get("licenses")):
            if isinstance(item, str) and item.strip() and item.strip() not in licenses:
                licenses.append(item.strip())
            elif isinstance(item, dict):
                ltype = cast(dict[str, Any], item).get("type")
                if isinstance(ltype, str) and ltype.strip() and ltype.strip() not in licenses:
                    licenses.append(ltype.strip())
    return licenses


def _parse_npm_single_version(doc: dict[str, Any]) -> dict[str, Any]:
    dist = _as_dict(doc.get("dist")) or {}
    unpacked_raw = dist.get("unpackedSize")
    unpacked_size = (
        int(unpacked_raw)
        if not isinstance(unpacked_raw, bool) and isinstance(unpacked_raw, int)
        else None
    )
    file_count_raw = dist.get("fileCount")
    file_count = (
        int(file_count_raw)
        if not isinstance(file_count_raw, bool) and isinstance(file_count_raw, int)
        else None
    )

    scripts = _as_dict(doc.get("scripts")) or {}
    has_install_script = any(
        isinstance(scripts.get(hook), str) and bool(scripts[hook].strip())
        for hook in ("preinstall", "install", "postinstall")
    )

    dep_raw = doc.get("deprecated")
    deprecated = False
    deprecated_reason: str | None = None
    if isinstance(dep_raw, str) and dep_raw.strip():
        deprecated = True
        deprecated_reason = dep_raw.strip()
    elif dep_raw is True:
        deprecated = True

    desc_raw = doc.get("description")
    description = desc_raw.strip() if isinstance(desc_raw, str) and desc_raw.strip() else None

    os_list = [s for s in _as_list(doc.get("os")) if isinstance(s, str) and s.strip()]
    cpu_list = [s for s in _as_list(doc.get("cpu")) if isinstance(s, str) and s.strip()]

    return {
        "found": True,
        "unpackedSize": unpacked_size,
        "fileCount": file_count,
        "hasInstallScript": has_install_script,
        "deprecated": deprecated,
        "deprecatedReason": deprecated_reason,
        "licenses": _parse_npm_licenses(doc),
        "description": description,
        "os": os_list,
        "cpu": cpu_list,
    }


def _enrich_npm_tier2(
    nodes: list[DepNode],
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
    graph: DepsGraph,
    stats: Tier2Stats,
) -> None:
    if not nodes or not (options.enrich_sizes or options.check_updates):
        return

    # ── 1. Single-version endpoint GET /<enc_pkg>/<ver> (honors --refresh for deprecation)
    if options.enrich_sizes:
        size_records: dict[str, dict[str, Any]] = {}
        to_fetch_ver: list[tuple[DepNode, dict[str, Any] | None]] = []

        for node in nodes:
            cache_key = f"ver:{node.name}@{node.version}"
            cached = cache.get("immutable", cache_key, ecosystem="npm", ttl_seconds=None)
            cached_data = _as_dict(cached.data) if cached is not None else None
            valid_cached = (
                cached_data
                if (cached_data is not None and cached_data.get("found", True) is not False)
                else None
            )
            if options.offline:
                if valid_cached is not None:
                    stats.cache_hits += 1
                    size_records[node.purl] = valid_cached
                continue
            if not options.refresh and valid_cached is not None:
                stats.cache_hits += 1
                size_records[node.purl] = valid_cached
                continue
            to_fetch_ver.append((node, valid_cached))

        if to_fetch_ver and pool is not None:

            def fetch_npm_ver(
                item: tuple[DepNode, dict[str, Any] | None],
            ) -> tuple[DepNode, dict[str, Any] | None, str | None]:
                node, stale_data = item
                enc_pkg = urllib.parse.quote(node.name, safe="")
                enc_ver = urllib.parse.quote(node.version, safe="")
                url = f"{NPM_REGISTRY_BASE}/{enc_pkg}/{enc_ver}"
                try:
                    status, _headers, raw_doc = pool.get_json(url)
                except _NETWORK_ERRORS as exc:
                    return (
                        node,
                        stale_data,
                        f"npm single-version fetch failed for {node.purl}: {exc}",
                    )
                doc = _as_dict(raw_doc)
                if status == 200 and doc is not None:
                    return node, _parse_npm_single_version(doc), None
                return (
                    node,
                    stale_data,
                    f"npm single-version returned HTTP {status} for {node.purl}",
                )

            for node, rec, warning in pool.map_tasks(fetch_npm_ver, to_fetch_ver, max_workers=10):
                if warning:
                    _append_warning(graph, stats, warning)
                if rec is not None:
                    size_records[node.purl] = rec
                    if warning is None:
                        cache.put(
                            "immutable", f"ver:{node.name}@{node.version}", rec, ecosystem="npm"
                        )

        target_os, target_cpu = _resolve_node_platform(options.target_platform)
        for node in nodes:
            rec = size_records.get(node.purl)
            if rec is None:
                continue
            if not node.os_filter:
                node.os_filter = [s for s in _as_list(rec.get("os")) if isinstance(s, str)]
            if not node.cpu_filter:
                node.cpu_filter = [s for s in _as_list(rec.get("cpu")) if isinstance(s, str)]
            if node.os_filter or node.cpu_filter:
                node.active_platform = (
                    node.active_platform
                    and _matches_node_filter(node.os_filter, target_os)
                    and _matches_node_filter(node.cpu_filter, target_cpu)
                )
            raw_sz = rec.get("unpackedSize")
            if not isinstance(raw_sz, bool) and isinstance(raw_sz, int):
                node.artifact_bytes = raw_sz
                node.active_platform_bytes = raw_sz if node.active_platform else 0
                stats.sizes_enriched += 1
            if rec.get("hasInstallScript") is True:
                node.has_install_script = True
            if rec.get("deprecated") is True:
                node.deprecated = True
            dep_reason = rec.get("deprecatedReason")
            if isinstance(dep_reason, str) and dep_reason and not node.deprecated_reason:
                node.deprecated_reason = dep_reason
            rec_licenses = [
                lic for lic in _as_list(rec.get("licenses")) if isinstance(lic, str) and lic.strip()
            ]
            if rec_licenses and (not node.licenses or node.licenses == ["UNKNOWN"]):
                node.licenses = rec_licenses
            desc = rec.get("description")
            if isinstance(desc, str) and desc and not node.description:
                node.description = desc

    # ── 2. Lightweight /<enc_pkg>/latest check (1h TTL + ETag/304) ────────────
    if options.check_updates:
        by_pkg: dict[str, list[DepNode]] = defaultdict(list)
        for node in nodes:
            by_pkg[node.name].append(node)

        latest_records: dict[str, dict[str, Any]] = {}
        to_fetch_latest: list[tuple[str, dict[str, Any] | None, str | None, str | None]] = []

        for pkg_name in sorted(by_pkg):
            cache_key = f"latest:{pkg_name}"
            entry = cache.get(
                "packages",
                cache_key,
                ecosystem="npm",
                ttl_seconds=PACKAGE_TTL_SECONDS,
                allow_stale=True,
            )
            entry_data = _as_dict(entry.data) if entry is not None else None
            if options.offline:
                if entry_data is not None:
                    stats.cache_hits += 1
                    latest_records[pkg_name] = entry_data
                continue
            if (
                not options.refresh
                and entry is not None
                and entry.is_fresh
                and entry_data is not None
            ):
                stats.cache_hits += 1
                latest_records[pkg_name] = entry_data
                continue
            to_fetch_latest.append(
                (
                    pkg_name,
                    entry_data,
                    entry.etag if entry is not None else None,
                    entry.last_modified if entry is not None else None,
                )
            )

        if to_fetch_latest and pool is not None:

            def fetch_npm_latest(
                item: tuple[str, dict[str, Any] | None, str | None, str | None],
            ) -> tuple[str, dict[str, Any] | None, str | None, str | None, str | None]:
                pkg_name, stale_data, etag, last_mod = item
                enc_pkg = urllib.parse.quote(pkg_name, safe="")
                url = f"{NPM_REGISTRY_BASE}/{enc_pkg}/latest"
                req_headers: dict[str, str] = {}
                if etag:
                    req_headers["If-None-Match"] = etag
                elif last_mod:
                    req_headers["If-Modified-Since"] = last_mod
                try:
                    resp = pool.request("GET", url, headers=req_headers)
                except _NETWORK_ERRORS as exc:
                    return (
                        pkg_name,
                        stale_data,
                        None,
                        None,
                        f"npm /latest fetch failed for {pkg_name}: {exc}",
                    )
                if resp.status == 304 and stale_data is not None:
                    return (
                        pkg_name,
                        stale_data,
                        resp.headers.get("etag") or etag,
                        resp.headers.get("last-modified") or last_mod,
                        None,
                    )
                if resp.status == 200 and resp.body:
                    try:
                        raw_doc: Any = json.loads(resp.body.decode("utf-8"))
                    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                        return (
                            pkg_name,
                            stale_data,
                            None,
                            None,
                            f"npm /latest decode failed for {pkg_name}: {exc}",
                        )
                    doc = _as_dict(raw_doc)
                    ver = doc.get("version") if doc is not None else None
                    if isinstance(ver, str) and ver.strip():
                        return (
                            pkg_name,
                            {"latestVersion": ver.strip()},
                            resp.headers.get("etag"),
                            resp.headers.get("last-modified"),
                            None,
                        )
                return (
                    pkg_name,
                    stale_data,
                    None,
                    None,
                    f"npm /latest returned HTTP {resp.status} for {pkg_name}",
                )

            for pkg_name, rec, new_etag, new_lm, warning in pool.map_tasks(
                fetch_npm_latest, to_fetch_latest, max_workers=10
            ):
                if warning:
                    _append_warning(graph, stats, warning)
                if rec is not None:
                    latest_records[pkg_name] = rec
                    if warning is None:
                        cache.put(
                            "packages",
                            f"latest:{pkg_name}",
                            rec,
                            ecosystem="npm",
                            etag=new_etag,
                            last_modified=new_lm,
                        )

        for pkg_name, pkg_nodes in by_pkg.items():
            rec = latest_records.get(pkg_name)
            if rec is None:
                continue
            latest_raw = rec.get("latestVersion")
            latest_ver = latest_raw if isinstance(latest_raw, str) and latest_raw else None
            for node in pkg_nodes:
                if latest_ver is not None:
                    node.latest_version = latest_ver
                    node.is_default = node.version == latest_ver
                stats.updates_checked += 1


# ── Lean 4 Reservoir Tier-2 Enricher ──────────────────────────────────────────


def _enrich_lean_tier2(
    nodes: list[DepNode],
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
    graph: DepsGraph,
    stats: Tier2Stats,
    refreshed_reservoir: set[tuple[str, str, str]] | None = None,
) -> None:
    if not nodes or not (options.enrich_sizes or options.check_updates):
        return

    # Map lockfile -> root lean toolchain (falling back to first Lean root toolchain)
    root_tc_by_lockfile: dict[str, str] = {}
    default_root_tc: str | None = None
    for n in graph.nodes.values():
        if n.ecosystem == "lean" and n.is_root and n.lean_toolchain:
            if default_root_tc is None:
                default_root_tc = n.lean_toolchain
            for lf in n.lockfiles:
                root_tc_by_lockfile.setdefault(lf, n.lean_toolchain)

    pkg_targets: dict[tuple[str, str], tuple[str, str]] = {}
    node_pkg_key: dict[str, tuple[str, str]] = {}
    for node in nodes:
        pair = resolve_lean_reservoir_scope_pkg(node)
        if pair is None:
            continue
        owner, pkg = pair
        norm_key = (owner.lower(), pkg.lower())
        pkg_targets.setdefault(norm_key, (owner, pkg))
        node_pkg_key[node.purl] = norm_key

    if not pkg_targets:
        return

    fetch_items = [(k, pkg_targets[k][0], pkg_targets[k][1]) for k in sorted(pkg_targets)]

    # ── 1. Reservoir builds.json for archiveSize (multi-toolchain match) ──────
    if options.enrich_sizes:

        def _fetch_builds(
            item: tuple[tuple[str, str], str, str],
        ) -> tuple[tuple[str, str], dict[str, Any] | None, bool, str | None]:
            key, owner, pkg = item
            doc, was_hit, warn = fetch_reservoir_json(
                owner, pkg, "builds", cache=cache, pool=pool, options=options
            )
            return key, doc, was_hit, warn

        builds_results = (
            pool.map_tasks(_fetch_builds, fetch_items, max_workers=8)
            if pool is not None
            else [_fetch_builds(it) for it in fetch_items]
        )
        builds_by_key: dict[tuple[str, str], dict[str, Any]] = {}
        for key, doc, was_hit, warn in builds_results:
            if was_hit:
                stats.cache_hits += 1
            if warn:
                _append_warning(graph, stats, warn)
            if doc is not None:
                builds_by_key[key] = doc

        for node in nodes:
            key = node_pkg_key.get(node.purl)
            if key is None:
                continue
            bdoc = builds_by_key.get(key)
            if bdoc is None:
                continue
            node_root_tc = default_root_tc
            for lf in node.lockfiles:
                if lf in root_tc_by_lockfile:
                    node_root_tc = root_tc_by_lockfile[lf]
                    break
            chosen = select_reservoir_build(
                bdoc,
                rev=node.version,
                root_toolchain=node_root_tc,
            )
            if chosen is not None:
                raw_sz = chosen.get("archiveSize")
                if not isinstance(raw_sz, bool) and isinstance(raw_sz, int) and raw_sz >= 0:
                    node.artifact_bytes = raw_sz
                    node.active_platform_bytes = raw_sz if node.active_platform else 0
                    stats.sizes_enriched += 1

    # ── 2. Reservoir versions.json refresh for latestVersion / isDefault ──────
    if options.check_updates:
        already_refreshed: frozenset[tuple[str, str, str]] = (
            frozenset(refreshed_reservoir) if refreshed_reservoir is not None else frozenset()
        )
        no_refresh_opts = replace(options, refresh=False)

        def _fetch_versions(
            item: tuple[tuple[str, str], str, str],
        ) -> tuple[tuple[str, str], dict[str, Any] | None, bool, str | None]:
            key, owner, pkg = item
            v_opts = (
                no_refresh_opts if (key[0], key[1], "versions") in already_refreshed else options
            )
            doc, was_hit, warn = fetch_reservoir_json(
                owner, pkg, "versions", cache=cache, pool=pool, options=v_opts
            )
            return key, doc, was_hit, warn

        vers_results = (
            pool.map_tasks(_fetch_versions, fetch_items, max_workers=8)
            if pool is not None
            else [_fetch_versions(it) for it in fetch_items]
        )
        vers_by_key: dict[tuple[str, str], dict[str, Any]] = {}
        for key, doc, was_hit, warn in vers_results:
            if was_hit:
                stats.cache_hits += 1
            if warn:
                _append_warning(graph, stats, warn)
            if doc is not None:
                vers_by_key[key] = doc

        for node in nodes:
            key = node_pkg_key.get(node.purl)
            if key is None:
                continue
            vdoc = vers_by_key.get(key)
            if vdoc is None:
                continue
            latest_rev, _by_rev = select_reservoir_latest_version(vdoc)
            if latest_rev is not None:
                node.latest_version = latest_rev
                node.is_default = node.version == latest_rev
            stats.updates_checked += 1


# ── Public Orchestrator ───────────────────────────────────────────────────────


def enrich_graph_tier2(
    graph: DepsGraph,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
    refreshed_reservoir: set[tuple[str, str, str]] | None = None,
) -> Tier2Stats:
    """Enrich ``graph`` in place using Tier-2 direct registry endpoints.

    Runs only the requested flags (``options.enrich_sizes``, ``options.check_updates``,
    ``options.check_yanked``), strictly honors ``options.offline`` (0 HTTP calls), and
    bypasses TTLs on ``options.refresh`` while still sending ``If-None-Match`` on
    ``ETag``-capable endpoints.
    """
    stats = Tier2Stats()
    if not (options.enrich_sizes or options.check_updates or options.check_yanked):
        return stats

    enrichable = [node for node in graph.nodes.values() if _is_enrichable_node(node)]
    if not enrichable:
        return stats

    cargo_nodes = [n for n in enrichable if n.ecosystem == "cargo"]
    pypi_nodes = [n for n in enrichable if n.ecosystem == "pypi"]
    npm_nodes = [n for n in enrichable if n.ecosystem == "npm"]
    lean_nodes = [n for n in enrichable if n.ecosystem == "lean"]

    owned_pool = False
    active_pool: RateLimitedHttpPool | None = None
    if not options.offline:
        if pool is not None:
            active_pool = pool
        else:
            active_pool = RateLimitedHttpPool()
            owned_pool = True

    before_requests = active_pool.telemetry.requests if active_pool is not None else 0
    before_304 = active_pool.telemetry.status_304 if active_pool is not None else 0

    try:
        _enrich_cargo_tier2(
            cargo_nodes,
            cache=cache,
            pool=active_pool,
            options=options,
            graph=graph,
            stats=stats,
        )
        _enrich_pypi_tier2(
            pypi_nodes,
            cache=cache,
            pool=active_pool,
            options=options,
            graph=graph,
            stats=stats,
        )
        _enrich_npm_tier2(
            npm_nodes,
            cache=cache,
            pool=active_pool,
            options=options,
            graph=graph,
            stats=stats,
        )
        _enrich_lean_tier2(
            lean_nodes,
            cache=cache,
            pool=active_pool,
            options=options,
            graph=graph,
            stats=stats,
            refreshed_reservoir=refreshed_reservoir,
        )
    finally:
        if active_pool is not None:
            stats.http_calls = active_pool.telemetry.requests - before_requests
            stats.status_304 = active_pool.telemetry.status_304 - before_304
        if owned_pool and active_pool is not None:
            active_pool.close()

    return stats


__all__ = [
    "CARGO_SPARSE_INDEX_BASE",
    "MAX_METADATA_BYTES",
    "MAX_ZIP_CD_BYTES",
    "MAX_ZIP_COMP_METADATA_BYTES",
    "NPM_REGISTRY_BASE",
    "PACKAGE_TTL_SECONDS",
    "PYPI_API_BASE",
    "PYPI_SIMPLE_ACCEPT",
    "RANGE_TAIL_BYTES",
    "TRUSTED_WHEEL_HOSTS",
    "Tier2Stats",
    "cargo_sparse_index_url",
    "enrich_graph_tier2",
    "fetch_wheel_metadata_via_range",
    "is_stable_pep440",
    "is_stable_semver",
    "parse_cargo_sparse_ndjson",
    "parse_core_metadata",
    "pep440_sort_key",
    "resolve_pypi_licenses",
    "select_latest_pep440",
    "select_latest_semver",
    "select_pypi_artifact",
    "summarize_pypi_simple",
]
